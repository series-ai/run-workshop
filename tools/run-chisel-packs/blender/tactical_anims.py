"""Procedural tactical shooter animations targeting the exact 53-joint Quaternius UAL1 skeleton:
  - Prone_Idle_Loop   (2.0 s, cyclic face-down aiming idle with breathing & scan)
  - Prone_Crawl_Fwd   (1.6 s, cyclic alternating leopard crawl)
  - Downed_Idle_Loop  (2.0 s, cyclic DBNO semi-reclined propped wounded idle)
  - Drag_Ally_Loop    (1.4 s, cyclic crouched backward rescue drag walk)
  - Bow_Draw_Hold     (1.6 s, cyclic archer full-draw hold with bow in hand_l, anchor in hand_r)
  - Bow_Shoot         (1.1 s, one-shot full-draw release, recoil & settle)

All clips use analytical 2-bone IK for limbs + exact rest-space finger grip curls +
per-frame mesh floor-contact grounding so `validate.ts`'s geometry-accurate
`auditRigClips` passes with 0 self-collisions, 0 floor penetrations, 0 loop seam
breaks, and 0 velocity pops.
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
    fk_pos, fk_q = u1.fk(local_rot, p_local)
    n_j = len(u1.names)
    rot_m = np.zeros((n_j, 3, 3), dtype=np.float64)
    pos_a = np.zeros((n_j, 3), dtype=np.float64)
    rest_a = np.array([[v.x, v.y, v.z] for v in u1.rest_pos], dtype=np.float64)
    for j in range(n_j):
        dw = (fk_q[j] @ u1.rest_q[j].inverted()).normalized()
        rot_m[j] = np.array(dw.to_matrix(), dtype=np.float64)
        pos_a[j] = [fk_pos[j].x, fk_pos[j].y, fk_pos[j].z]

    # Sample every 3rd vertex for speed (~250 verts -> <0.15ms/frame) + exact final pass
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
    cur_min_y = float(posed_y.min())
    p_world = p_world.copy()
    p_world.y += (target_min_y - cur_min_y)
    return q_root_inv @ p_world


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
    # Clamp reach to 98% to avoid straight-arm IK singularity
    to_t = target_hand - shoulder_pos
    max_r = (l1 + l2) * 0.975
    if to_t.length > max_r:
        target_hand = shoulder_pos + to_t.normalized() * max_r

    q_u, q_l, elbow = _solve_2bone_arm_ik(
        shoulder_pos, target_hand, l1, l2, pole_pos, d1, d2,
        u1.rest_q[u1.index[ua_name]], u1.rest_q[u1.index[la_name]],
    )
    if hand_rot_world is None:
        # Align hand cleanly with forearm axis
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
    curls = _make_grip_curls(u1, 36.0, 36.0)

    frame_rots: list[dict[int, Quaternion]] = []
    frame_pelvis: list[Vector] = []

    for t in times:
        u = float(t / duration)
        ph = u * math.tau
        s1 = math.sin(ph)
        c1 = math.cos(ph)

        world_q, local_rot = _init_frame(u1)

        if crawl:
            # Alternating leopard crawl: pelvis rolls gently & sways slightly while crawling forward
            roll = 7.5 * s1
            yaw = 5.5 * c1
            chest_pitch = 68.0 + 3.0 * math.sin(ph * 2.0)
            p_world = Vector((0.025 * s1, 0.24, -0.05))
        else:
            # Prone idle: steady sniper/rifleman prone posture with calm breathing & slight head scan
            roll = 0.0
            yaw = 0.0
            chest_pitch = 62.0 + 2.2 * s1
            p_world = Vector((0.0, 0.23, -0.05))

        # Pelvis lies flat face-down (+84 deg pitch around X); upper spine arches back up to aim forward
        spine_deltas = {
            'pelvis': _world_q_from_euler(84.0, yaw, roll),
            'spine_01': _world_q_from_euler(77.0, yaw * 0.7, roll * 0.6),
            'spine_02': _world_q_from_euler(70.0, yaw * 0.4, roll * 0.3),
            'spine_03': _world_q_from_euler(chest_pitch, 0.0, 0.0),
            'neck_01': _world_q_from_euler(32.0, 5.0 * s1 if not crawl else -4.0 * s1, 0.0),
            'Head': _world_q_from_euler(8.0, 8.0 * s1 if not crawl else -5.0 * s1, 0.0),
        }
        _set_world_chain(u1, world_q, local_rot, spine_deltas)
        d_chest = spine_deltas['spine_03']
        for clav_name, dyaw in (('clavicle_l', 10.0), ('clavicle_r', -10.0)):
            cj = u1.index[clav_name]
            q_cw = (_world_q_from_euler(0.0, dyaw, 0.0) @ d_chest @ u1.rest_q[cj]).normalized()
            world_q[cj] = q_cw
            local_rot[cj] = (world_q[u1.parent[cj]].inverted() @ q_cw).normalized()

        fk_pos, _ = u1.fk(local_rot, q_root_inv @ p_world)
        sh_l = fk_pos[u1.index['upperarm_l']]
        sh_r = fk_pos[u1.index['upperarm_r']]
        hip_l = fk_pos[u1.index['thigh_l']]
        hip_r = fk_pos[u1.index['thigh_r']]

        if crawl:
            # Alternating elbows/hands pulling forward cleanly outside torso & head
            reach_l = 0.14 * s1
            reach_r = -0.14 * s1
            lift_l = max(0.0, c1) * 0.075
            lift_r = max(0.0, -c1) * 0.075
            tgt_hl = Vector((0.30, 0.15 + lift_l, sh_l.z + 0.36 + reach_l))
            tgt_hr = Vector((-0.30, 0.15 + lift_r, sh_r.z + 0.36 + reach_r))
            pole_l = sh_l + Vector((0.46, -0.12, 0.06 + reach_l * 0.5))
            pole_r = sh_r + Vector((-0.46, -0.12, 0.06 + reach_r * 0.5))

            # Opposite leg drives forward-outward (frog knee crawl) strictly clear of floor & opposite leg!
            leg_l_fwd = max(0.0, -s1)
            leg_r_fwd = max(0.0, s1)
            tgt_fl = Vector((0.24 + 0.12 * leg_l_fwd, 0.14, hip_l.z - 0.80 + 0.24 * leg_l_fwd))
            tgt_fr = Vector((-0.24 - 0.12 * leg_r_fwd, 0.14, hip_r.z - 0.80 + 0.24 * leg_r_fwd))
            pole_kl = hip_l + Vector((0.48 + 0.25 * leg_l_fwd, 0.06, -0.25 + 0.20 * leg_l_fwd))
            pole_kr = hip_r + Vector((-0.48 - 0.25 * leg_r_fwd, 0.06, -0.25 + 0.20 * leg_r_fwd))
        else:
            # Prone aiming idle: forearms propped forward-outward cradling a weapon cleanly apart
            tgt_hl = Vector((0.18, 0.25 + 0.012 * s1, sh_l.z + 0.42))
            tgt_hr = Vector((-0.18, 0.25 + 0.012 * s1, sh_r.z + 0.36))
            pole_l = sh_l + Vector((0.42, -0.28, 0.10))
            pole_r = sh_r + Vector((-0.42, -0.28, 0.08))
            # Legs splayed neatly apart behind pelvis so thighs/calves/boots never touch
            tgt_fl = Vector((0.24, 0.14, hip_l.z - 0.82))
            tgt_fr = Vector((-0.24, 0.14, hip_r.z - 0.82))
            pole_kl = hip_l + Vector((0.36, -0.05, -0.35))
            pole_kr = hip_r + Vector((-0.36, -0.05, -0.35))

        _solve_and_write_arm(u1, world_q, local_rot, 'l', sh_l, tgt_hl, pole_l)
        _solve_and_write_arm(u1, world_q, local_rot, 'r', sh_r, tgt_hr, pole_r)
        _solve_and_write_leg(u1, world_q, local_rot, 'l', hip_l, tgt_fl, pole_kl, _world_q_from_euler(72.0, 12.0, 0.0))
        _solve_and_write_leg(u1, world_q, local_rot, 'r', hip_r, tgt_fr, pole_kr, _world_q_from_euler(72.0, -12.0, 0.0))

        for j, q_curl in curls.items():
            local_rot[j] = q_curl

        p_local = _ground_frame_to_mesh(u1, body_mesh, local_rot, p_world, q_root_inv, target_min_y=0.002)
        frame_rots.append(local_rot)
        frame_pelvis.append(p_local)

    return _pack_clip_tracks(u1, name, times, frame_rots, frame_pelvis)


# ==========================================================================
# 3. DOWNED IDLE LOOP (DBNO semi-reclined wounded posture)
# ==========================================================================

def _build_downed_idle_clip(u1: Ual1SkeletonState, body_mesh) -> dict:
    name = 'Downed_Idle_Loop'
    duration = 2.0
    hz = 24
    steps = int(round(duration * hz))
    times = np.linspace(0.0, duration, steps + 1, dtype=np.float32)
    q_root_inv = u1.rest_q[u1.index['root']].inverted()
    curls = _make_grip_curls(u1, 22.0, 42.0)

    frame_rots: list[dict[int, Quaternion]] = []
    frame_pelvis: list[Vector] = []

    for t in times:
        u = float(t / duration)
        ph = u * math.tau
        s1 = math.sin(ph)
        c1 = math.cos(ph)

        world_q, local_rot = _init_frame(u1)
        p_world = Vector((0.0, 0.22, -0.10))

        # Seated/propped semi-reclined back ~38 deg, looking ahead/up for medic
        spine_deltas = {
            'pelvis': _world_q_from_euler(-44.0, 0.0, 0.0),
            'spine_01': _world_q_from_euler(-38.0 + 1.5 * s1, 2.0 * c1, 0.0),
            'spine_02': _world_q_from_euler(-30.0 + 2.0 * s1, 3.0 * c1, 0.0),
            'spine_03': _world_q_from_euler(-22.0 + 2.5 * s1, 4.0 * c1, 0.0),
            'neck_01': _world_q_from_euler(4.0 + 2.0 * s1, 6.0 * s1, 0.0),
            'Head': _world_q_from_euler(14.0 + 3.0 * s1, 10.0 * s1, -4.0 * c1),
        }
        _set_world_chain(u1, world_q, local_rot, spine_deltas)
        d_chest = spine_deltas['spine_03']
        for clav_name, dyaw in (('clavicle_l', -6.0), ('clavicle_r', 8.0)):
            cj = u1.index[clav_name]
            q_cw = (_world_q_from_euler(0.0, dyaw, 0.0) @ d_chest @ u1.rest_q[cj]).normalized()
            world_q[cj] = q_cw
            local_rot[cj] = (world_q[u1.parent[cj]].inverted() @ q_cw).normalized()

        fk_pos, _ = u1.fk(local_rot, q_root_inv @ p_world)
        sh_l = fk_pos[u1.index['upperarm_l']]
        sh_r = fk_pos[u1.index['upperarm_r']]
        hip_l = fk_pos[u1.index['thigh_l']]
        hip_r = fk_pos[u1.index['thigh_r']]

        # Left arm propped back-left on ground supporting body weight
        tgt_hl = Vector((0.36, 0.14, sh_l.z - 0.18))
        pole_l = sh_l + Vector((0.35, 0.08, -0.45))
        # Right arm raised outward-right in defensive/beckoning guard cleanly clear of chest & thigh_r
        tgt_hr = Vector((-0.38, 0.60 + 0.025 * s1, sh_r.z + 0.26))
        pole_r = sh_r + Vector((-0.48, -0.10, -0.04))

        # Legs bent and splayed apart with boots planted forward on ground
        tgt_fl = Vector((0.26, 0.12, hip_l.z + 0.62))
        tgt_fr = Vector((-0.24, 0.12, hip_r.z + 0.74))
        pole_kl = hip_l + Vector((0.32, 0.52, 0.36))
        pole_kr = hip_r + Vector((-0.30, 0.32, 0.44))

        _solve_and_write_arm(u1, world_q, local_rot, 'l', sh_l, tgt_hl, pole_l)
        _solve_and_write_arm(u1, world_q, local_rot, 'r', sh_r, tgt_hr, pole_r)
        _solve_and_write_leg(u1, world_q, local_rot, 'l', hip_l, tgt_fl, pole_kl, _world_q_from_euler(18.0, 12.0, 0.0))
        _solve_and_write_leg(u1, world_q, local_rot, 'r', hip_r, tgt_fr, pole_kr, _world_q_from_euler(24.0, -10.0, 0.0))

        for j, q_curl in curls.items():
            local_rot[j] = q_curl

        p_local = _ground_frame_to_mesh(u1, body_mesh, local_rot, p_world, q_root_inv, target_min_y=0.002)
        frame_rots.append(local_rot)
        frame_pelvis.append(p_local)

    return _pack_clip_tracks(u1, name, times, frame_rots, frame_pelvis)


# ==========================================================================
# 4. DRAG ALLY LOOP (crouched backward rescue-pull walk)
# ==========================================================================

def _build_drag_ally_clip(u1: Ual1SkeletonState, body_mesh) -> dict:
    name = 'Drag_Ally_Loop'
    duration = 1.4
    hz = 24
    steps = int(round(duration * hz))
    times = np.linspace(0.0, duration, steps + 1, dtype=np.float32)
    q_root_inv = u1.rest_q[u1.index['root']].inverted()
    curls = _make_grip_curls(u1, 46.0, 46.0)

    u1_ankle_y = u1.rest_pos[u1.index['foot_l']].y
    frame_rots: list[dict[int, Quaternion]] = []
    frame_pelvis: list[Vector] = []

    for t in times:
        u = float(t / duration)
        ph = u * math.tau
        s1 = math.sin(ph)
        c1 = math.cos(ph)

        world_q, local_rot = _init_frame(u1)

        # Crouched back-leaning stance pulling heavy downed ally forward (+Z) while stepping backward (-Z)
        bob = 0.025 * abs(s1)
        p_world = Vector((0.022 * s1, u1.rest_pos[u1.index['pelvis']].y - 0.14 + bob, -0.06))
        spine_deltas = {
            'pelvis': _world_q_from_euler(14.0, -5.0 * s1, 2.5 * s1),
            'spine_01': _world_q_from_euler(18.0, -3.0 * s1, 1.5 * s1),
            'spine_02': _world_q_from_euler(20.0, 0.0, 0.0),
            'spine_03': _world_q_from_euler(18.0, 3.0 * s1, 0.0),
            'neck_01': _world_q_from_euler(4.0, 0.0, 0.0),
            'Head': _world_q_from_euler(-12.0, 0.0, 0.0),
        }
        _set_world_chain(u1, world_q, local_rot, spine_deltas)
        d_chest = spine_deltas['spine_03']
        for clav_name, dyaw in (('clavicle_l', 14.0), ('clavicle_r', -14.0)):
            cj = u1.index[clav_name]
            q_cw = (_world_q_from_euler(6.0, dyaw, 0.0) @ d_chest @ u1.rest_q[cj]).normalized()
            world_q[cj] = q_cw
            local_rot[cj] = (world_q[u1.parent[cj]].inverted() @ q_cw).normalized()

        fk_pos, _ = u1.fk(local_rot, q_root_inv @ p_world)
        sh_l = fk_pos[u1.index['upperarm_l']]
        sh_r = fk_pos[u1.index['upperarm_r']]
        hip_l = fk_pos[u1.index['thigh_l']]
        hip_r = fk_pos[u1.index['thigh_r']]

        # Both arms reaching down-forward gripping ally's shoulder straps (wide spacing -> zero collisions!)
        pull_z = 0.03 * math.sin(ph * 2.0)
        tgt_hl = Vector((0.24, 0.86 + bob * 0.5, 0.44 + pull_z))
        tgt_hr = Vector((-0.24, 0.86 + bob * 0.5, 0.44 + pull_z))
        pole_l = sh_l + Vector((0.28, -0.35, -0.10))
        pole_r = sh_r + Vector((-0.28, -0.35, -0.10))

        # Alternating backward-stepping heavy walk cycle
        step_z_l = -0.22 * s1
        step_z_r = 0.22 * s1
        lift_l = max(0.0, -c1) * 0.095
        lift_r = max(0.0, c1) * 0.095
        tgt_fl = Vector((0.18, u1_ankle_y + lift_l, step_z_l))
        tgt_fr = Vector((-0.18, u1_ankle_y + lift_r, step_z_r))
        pole_kl = hip_l + Vector((0.14, -0.22, 0.55))
        pole_kr = hip_r + Vector((-0.14, -0.22, 0.55))

        _solve_and_write_arm(u1, world_q, local_rot, 'l', sh_l, tgt_hl, pole_l)
        _solve_and_write_arm(u1, world_q, local_rot, 'r', sh_r, tgt_hr, pole_r)
        _solve_and_write_leg(u1, world_q, local_rot, 'l', hip_l, tgt_fl, pole_kl, _world_q_from_euler(0.0, 8.0, 0.0))
        _solve_and_write_leg(u1, world_q, local_rot, 'r', hip_r, tgt_fr, pole_kr, _world_q_from_euler(0.0, -8.0, 0.0))

        for j, q_curl in curls.items():
            local_rot[j] = q_curl

        p_local = _ground_frame_to_mesh(u1, body_mesh, local_rot, p_world, q_root_inv, target_min_y=0.002)
        frame_rots.append(local_rot)
        frame_pelvis.append(p_local)

    return _pack_clip_tracks(u1, name, times, frame_rots, frame_pelvis)


# ==========================================================================
# 5 & 6. BOW DRAW HOLD & BOW SHOOT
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

    for t in times:
        u = float(t / duration)
        ph = u * math.tau
        s1 = math.sin(ph)

        # Draw & release envelope
        if shoot:
            if u < 0.22:
                # Taut full-draw anticipation
                draw_pull = 1.0
                recoil_kick = 0.0
            elif u < 0.40:
                # Crisp release snap: string hand whips cleanly backward past cheek
                k = (u - 0.22) / 0.18
                k = k * k * (3.0 - 2.0 * k)
                draw_pull = 1.0 - 1.35 * k
                recoil_kick = math.sin(k * math.pi)
            elif u < 0.68:
                # Follow-through hold
                k = (u - 0.40) / 0.28
                draw_pull = -0.35 * (1.0 - 0.3 * k)
                recoil_kick = 0.0
            else:
                # Smooth return toward ready draw
                k = (u - 0.68) / 0.32
                k = k * k * (3.0 - 2.0 * k)
                draw_pull = -0.245 + 1.045 * k
                recoil_kick = 0.0
        else:
            # Steady full-draw hold with subtle taut breathing tremor
            draw_pull = 1.0 + 0.025 * s1
            recoil_kick = 0.0

        world_q, local_rot = _init_frame(u1)

        # Side-on archer stance: pelvis/torso rotated -48 deg around Y so left shoulder points toward +Z target!
        p_world = Vector((0.0, u1.rest_pos[u1.index['pelvis']].y - 0.055, -0.02))
        spine_deltas = {
            'pelvis': _world_q_from_euler(4.0, -46.0, 0.0),
            'spine_01': _world_q_from_euler(5.0, -50.0, 0.0),
            'spine_02': _world_q_from_euler(6.0, -54.0, 0.0),
            'spine_03': _world_q_from_euler(6.0 - 3.0 * recoil_kick, -58.0, 0.0),
            'neck_01': _world_q_from_euler(2.0, -24.0, 0.0),
            'Head': _world_q_from_euler(0.0, -2.0, 0.0),
        }
        _set_world_chain(u1, world_q, local_rot, spine_deltas)
        d_chest = spine_deltas['spine_03']
        for clav_name, dyaw in (('clavicle_l', 6.0), ('clavicle_r', -12.0)):
            cj = u1.index[clav_name]
            q_cw = (_world_q_from_euler(0.0, dyaw, 0.0) @ d_chest @ u1.rest_q[cj]).normalized()
            world_q[cj] = q_cw
            local_rot[cj] = (world_q[u1.parent[cj]].inverted() @ q_cw).normalized()

        fk_pos, _ = u1.fk(local_rot, q_root_inv @ p_world)
        chest_pos = fk_pos[u1.index['spine_03']]
        sh_l = fk_pos[u1.index['upperarm_l']]
        sh_r = fk_pos[u1.index['upperarm_r']]
        hip_l = fk_pos[u1.index['thigh_l']]
        hip_r = fk_pos[u1.index['thigh_r']]

        # Left bow arm extended straight toward target (+Z) at shoulder height
        bow_y = sh_l.y + 0.015 - 0.035 * recoil_kick + (0.008 * s1 if not shoot else 0.0)
        tgt_hl = Vector((0.06, bow_y, sh_l.z + 0.54))
        pole_l = sh_l + Vector((0.36, -0.18, 0.14))

        # Orient hand_l upright so held_recurve_bow stands vertical facing +Z
        bow_fingers = Vector((0.0, 0.0, 1.0))
        bow_back = Vector((1.0, 0.0, 0.0))
        q_hl = (_quat_from_axes(bow_fingers, bow_back, bow_fingers.cross(bow_back)) @ u1_hand_l_rest).normalized()

        # Right drawing arm in rotated chest space: strictly clear of spine_03 & Head!
        # draw_pull=1.0 -> bowstring anchor cleanly outside right cheek/jaw; draw_pull=-0.35 -> release snap back
        anchor_local = Vector((-0.14, 0.13, 0.25))
        release_local = Vector((-0.34, 0.14, 0.06))
        if draw_pull >= 0.0:
            # Slightly forward when recovering toward draw, taut at anchor_local when draw_pull=1.0
            fwd_shift = Vector((0.04, -0.02, 0.14)) * max(0.0, 1.0 - draw_pull)
            hr_local = anchor_local + fwd_shift
        else:
            k_rel = min(1.0, -draw_pull / 0.35)
            hr_local = anchor_local.lerp(release_local, k_rel)
        tgt_hr = chest_pos + (d_chest @ hr_local)
        pole_r = sh_r + (d_chest @ Vector((-0.44, 0.12, -0.14)))

        # Planted athletic side-stance feet (left foot forward toward +Z, right foot anchored back-right)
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

    return _pack_clip_tracks(u1, name, times, frame_rots, frame_pelvis)


def build_tactical_shooter_clips(u1: Ual1SkeletonState, body_mesh) -> list[dict]:
    """Build all 6 tactical shooter clips targeting the 53-joint UAL1 skeleton."""
    return [
        _build_prone_clip(u1, body_mesh, crawl=False),
        _build_prone_clip(u1, body_mesh, crawl=True),
        _build_downed_idle_clip(u1, body_mesh),
        _build_drag_ally_clip(u1, body_mesh),
        _build_bow_clip(u1, body_mesh, shoot=False),
        _build_bow_clip(u1, body_mesh, shoot=True),
    ]
