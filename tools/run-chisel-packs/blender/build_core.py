"""Build run-chisel-core: the exact UAL1 rig, all clips, and the faceted bodies, heads and hair.

Usage (see scripts/build.ts):
  blender --background --factory-startup --python build_core.py -- --source <ual1-base.glb> --stage <dir> --meta <dir>
"""

import json
import math
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

import numpy as np  # noqa: E402
from mathutils import Vector  # noqa: E402

import polykit as pk  # noqa: E402
from polykit import X, Y, Z, V  # noqa: E402

PACK = 'core'
RIG_FILE = 'core-rig.glb'
HUMAN_HEIGHT_MULTIPLIER = json.loads((pk.CONTRACTS / 'data/human-scale.json').read_text())['heightMultiplier']


# --------------------------------------------------------------------------
# Bodies
# --------------------------------------------------------------------------

def build_body(part, body):
    ref = pk.BODIES[pk.BASE_BODY]
    torso_keys = pk.TORSO_KEYS[:-1]
    rings = [pk.torso_ring(body, key) for key in torso_keys]
    t_refs = [pk.torso_ring(ref, key) for key in torso_keys]
    armhole = pk.loft_sleeved_torso(part, rings, t_refs, torso_keys.index('chest'), 'skin', cap_start=True, cap_end=False,
              ring_skins=[pk.SKIN_TORSO] * len(rings),
              band_tags=['pelvis', 'pelvis', 'chest', 'chest', 'chest', 'chest', 'chest'])
    nb_y = body.torso['neck_base'].y - 0.004
    nb_ref_y = ref.torso['neck_base'].y - 0.004
    with part.tagged('neck'):
        # Extend neck_top cleanly inside the underside of the skull (100% SKIN_HEAD, tapered inset=0.92)
        # so the neck sockets seamlessly into every head/body pair with zero gap or collar flange.
        part.loft(
            [pk.neck_ring(body, 'neck_base', y=nb_y, inset=0.97),
             pk.neck_ring(body, 'neck_top', y=1.734, inset=0.92)],
            'skin',
            refs=[pk.neck_ring(ref, 'neck_base', y=nb_ref_y, inset=0.97),
                  pk.neck_ring(ref, 'neck_top', y=1.734, inset=0.92)],
            ring_skins=[pk.SKIN_TORSO, pk.SKIN_HEAD],
        )
    with part.mirrored():
        arm_skins = [
            pk.SKIN_TORSO,
            pk.SKIN_SHOULDER_CAP_L,
            pk.SKIN_ARM_L,
            pk.SKIN_ELBOW_HI_L,
            pk.SKIN_ELBOW_LO_L,
            pk.SKIN_ARM_L,
            pk.SKIN_FOREARM_END_L,
        ]
        with part.skinned(pk.SKIN_ARM_L):
            a_rings = [pk.arm_ring(body, index) for index in range(len(body.arm))]
            a_refs = [pk.arm_ring(ref, index) for index in range(len(body.arm))]
            a_rings[0], a_refs[0] = armhole
            part.loft(a_rings, 'skin', refs=a_refs, cap_start=False, cap_end=True,
                      ring_skins=arm_skins, band_tags=['upperarm'] * 3 + ['forearm'] * 3)
        pk.build_hand(part, body)
        with part.skinned(pk.SKIN_LEG_L):
            skins = [
                pk.SKIN_HIP_SOCKET_L,
                pk.SKIN_LEG_L,
                pk.SKIN_KNEE_HI_L,
                pk.SKIN_KNEE_LO_L,
                pk.SKIN_LEG_L,
                pk.SKIN_ANKLE_HI_L,
                pk.SKIN_ANKLE_L,
                pk.SKIN_ANKLE_IN_L,
            ]
            l_rings = [pk.leg_ring(body, index) for index in range(len(body.leg))]
            l_refs = [pk.leg_ring(ref, index) for index in range(len(body.leg))]
            part.loft(l_rings, 'skin', refs=l_refs, cap_start=False,
                      ring_skins=skins, band_tags=['thigh', 'thigh', 'shin', 'shin', 'shin', 'shin', 'shin'])
        pk.build_foot(part, body)


# --------------------------------------------------------------------------
# Heads
# --------------------------------------------------------------------------

def _morphed_head_shape(shape, jaw=0.0):
    if abs(jaw) < 1e-6:
        return shape
    out = dict(shape)
    cw, czf, czb = out['chin']
    out['chin'] = (cw + 0.011 * jaw, czf + 0.006 * jaw, czb)
    jw, jzf, jzb = out['jaw']
    out['jaw'] = (jw + 0.011 * jaw, jzf + 0.005 * jaw, jzb)
    kw, kzf, kzb = out['cheek']
    out['cheek'] = (kw + 0.004 * jaw, kzf + 0.002 * jaw, kzb)
    return out


def _face_ring(shape, key, y, *, zf_offset=0.0, sq=0.46, front_only_recess=0.0):
    """Sculpted Synty head station with crisp architectural front/cheek bevels inside HEAD_ENVELOPE."""
    w, zf, zb = shape[key]
    pts = pk.ring(V(0.0, y, pk.HEAD_Z), X, Z, w, zf + zf_offset, pk.HEAD_SIDES, rv_neg=zb,
                  squareness=sq, phase=math.pi / pk.HEAD_SIDES)
    if abs(front_only_recess) > 1e-6:
        # Recess ONLY the front orbital plane (cols 1, 2) + slight temple step (0, 3) so the side/back
        # of the skull stays completely smooth with zero wraparound stripe!
        for col, scale in ((1, 1.0), (2, 1.0), (0, 0.35), (3, 0.35)):
            p = pts[col]
            pts[col] = V(p.x, p.y, p.z + front_only_recess * scale)
    return pts


def _flush_quad(part, center, normal, up, width, height, offset, region, *, ao=0.0, taper_bottom=0.82):
    """Crisp 2-tri Synty almond-trapezoid eye plane tucked cleanly into the orbital shelf."""
    n = normal.normalized()
    u = (up - n * up.dot(n)).normalized()
    r = u.cross(n).normalized()
    hw, hh = width * 0.5, height * 0.5
    c = center + n * offset
    # Slightly wider upper lid + softly tapered lower lid reads immediately as an expressive Synty eye!
    pts = [
        c - r * (hw * taper_bottom) - u * hh,
        c + r * (hw * taper_bottom) - u * hh,
        c + r * hw + u * hh,
        c - r * hw + u * hh,
    ]
    v = [part.vert(p) for p in pts]
    inside = center - n * 0.03
    group = part.group()
    part.face((v[0], v[1], v[2]), region, group=group, away_from=inside, ao=ao)
    part.face((v[0], v[2], v[3]), region, group=group, away_from=inside, ao=ao)


def _front_bar(part, center, normal, up, width, height, depth, region, *, shrink=0.84, ao=0.0, outer_taper=0.72):
    """5-face sculpted brow bar: strong medial anchor tapering gracefully toward the outer temple."""
    n = normal.normalized()
    u = (up - n * up.dot(n)).normalized()
    r = u.cross(n).normalized()
    hw, hh = width * 0.5, height * 0.5
    hh_out = hh * outer_taper
    # In mirrored mode center.x > 0, so +r points toward the outer temple and -r points toward the glabella.
    base = [
        center - r * hw - u * hh,
        center + r * hw - u * hh_out,
        center + r * hw + u * hh_out,
        center - r * hw + u * hh,
    ]
    front = [
        center + n * depth - r * (hw * shrink) - u * (hh * shrink),
        center + n * (depth * 0.78) + r * (hw * shrink) - u * (hh_out * shrink),
        center + n * (depth * 0.78) + r * (hw * shrink) + u * (hh_out * shrink),
        center + n * depth - r * (hw * shrink) + u * (hh * shrink),
    ]
    part.loft([base, front], region, closed=True, cap_start=False, cap_end=True, ao=ao)


def _sculpted_ear(part, x_side, y_mid, z_mid, *, height=0.048, depth=0.028, out=0.015):
    """Tapered 4-facet swept-back low-poly ear wedge (6 tris/ear vs 12 tris rectangular box)."""
    hh = height * 0.5
    hd = depth * 0.5
    # Base attached flush to the side head plane, tilted slightly backward from lobe to helix.
    b_top = V(x_side, y_mid + hh, z_mid - hd * 0.25)
    b_front = V(x_side, y_mid + hh * 0.15, z_mid + hd * 0.72)
    b_lobe = V(x_side, y_mid - hh, z_mid + hd * 0.18)
    b_back = V(x_side, y_mid - hh * 0.08, z_mid - hd * 0.90)
    # Outer crest swept slightly back & narrower at the lobe.
    tip_hi = V(x_side + out, y_mid + hh * 0.62, z_mid - hd * 0.58)
    tip_lo = V(x_side + out * 0.62, y_mid - hh * 0.58, z_mid - hd * 0.34)
    inside = V(x_side - 0.02, y_mid, z_mid)
    vb = [part.vert(p) for p in (b_top, b_front, b_lobe, b_back)]
    vt_hi, vt_lo = part.vert(tip_hi), part.vert(tip_lo)
    group = part.group()
    # Front-inner concave concha catches subtle shadow; outer back catches rim light.
    part.face((vb[0], vb[1], vt_hi), 'skin', group=group, away_from=inside, ao=-0.12)
    part.face((vb[1], vb[2], vt_lo), 'skin', group=group, away_from=inside, ao=-0.14)
    part.face((vb[1], vt_lo, vt_hi), 'skin', group=group, away_from=inside, ao=-0.10)
    part.face((vb[0], vt_hi, vb[3]), 'skin', group=group, away_from=inside, ao=0.04)
    part.face((vb[3], vt_hi, vt_lo), 'skin', group=group, away_from=inside, ao=-0.02)
    part.face((vb[3], vt_lo, vb[2]), 'skin', group=group, away_from=inside, ao=-0.10)


def build_head(part, spec, *, jaw=0.0, nose=0.0, brow=0.0, smile=0.0, blink=0.0):
    shape = _morphed_head_shape(spec.shape, jaw)
    part.skin = pk.SKIN_HEAD
    is_soft = spec.style == 'soft'
    is_angular = spec.style == 'angular'
    is_stern = spec.style == 'stern'
    sq_face = 0.48 if is_soft else (0.37 if is_angular else (0.40 if is_stern else 0.42))
    orbit_recess = -0.009 if is_soft else (-0.014 if is_angular else (-0.013 if is_stern else -0.011))

    # Compact Synty 0.84 heroic head proportions with a real 3D recessed orbital shelf under the brow ridge
    # and a tucked throat plug strictly narrower than the chin (zero head-to-neck flange on slim necks!).
    # Crown at 1.982 keeps the 1.80 m adult reference contract well inside +-15 mm.
    y_plug = 1.710                   # tucked cleanly above neck_top entry, sloping inward under the chin
    y_chin = 1.728                   # compact Synty heroic face height (~254 mm total head height)
    y_jaw = 1.772
    y_cheek = 1.824                  # sculpted lit cheekbone shelf
    y_eye = 1.852                    # recessed orbital eye shelf
    y_brow = 1.882                   # overhanging architectural brow ridge
    y_upper = 1.946
    y_crown = 1.982

    # Compact throat plug strictly inside chin so under-chin slopes smoothly inward onto neck_top.
    throat_shape = dict(shape)
    throat_shape['plug'] = (0.035, 0.039, 0.041) if (is_soft or is_angular) else (0.041, 0.044, 0.046)

    # Interpolate an orbital ring between cheek and brow, recessing ONLY the front eye shelf inward
    # so the overhanging brow ridge casts natural 3D shadow without banding the sides/back of the head.
    c_w, c_zf, c_zb = shape['cheek']
    b_w, b_zf, b_zb = shape['brow']
    eye_shape = dict(shape)
    eye_shape['eye'] = (
        c_w * 0.50 + b_w * 0.50,
        c_zf * 0.48 + b_zf * 0.52,
        c_zb * 0.50 + b_zb * 0.50,
    )
    rings = [
        _face_ring(throat_shape, 'plug', y_plug, sq=pk.HEAD_SQUARENESS),
        _face_ring(shape, 'chin', y_chin, sq=sq_face + 0.04),
        _face_ring(shape, 'jaw', y_jaw, sq=sq_face),
        _face_ring(shape, 'cheek', y_cheek, sq=sq_face),
        _face_ring(eye_shape, 'eye', y_eye, sq=sq_face, front_only_recess=orbit_recess),
        _face_ring(shape, 'brow', y_brow, sq=sq_face + 0.02),
        _face_ring(shape, 'upper', y_upper, sq=pk.HEAD_SQUARENESS),
        _face_ring(shape, 'crown', y_crown, sq=pk.HEAD_SQUARENESS),
    ]
    # Clean per-band AO: deep under-chin shadow + subtle crown lift; let the 3D orbital shelf carve the eye shadow!
    part.loft(
        rings, 'skin', cap_start=True, cap_end=True,
        band_ao=[-0.18, -0.02, 0.04, 0.0, -0.04, 0.03, 0.05],
    )

    # Helper for exact front-plane Z on our sculpted 8-station face mask.
    face_plane = math.cos(math.pi / pk.HEAD_SIDES) ** sq_face
    face_stations = [
        (y_plug, throat_shape['plug'][1] * face_plane),
        (y_chin, shape['chin'][1] * face_plane),
        (y_jaw, shape['jaw'][1] * face_plane),
        (y_cheek, shape['cheek'][1] * face_plane),
        (y_eye, eye_shape['eye'][1] * face_plane + orbit_recess),
        (y_brow, shape['brow'][1] * face_plane),
        (y_upper, shape['upper'][1] * face_plane),
        (y_crown, shape['crown'][1] * face_plane),
    ]

    def face_front_z(y_val):
        if y_val <= face_stations[0][0]:
            return pk.HEAD_Z + face_stations[0][1]
        for (y0, z0), (y1, z1) in zip(face_stations, face_stations[1:]):
            if y_val <= y1:
                t = (y_val - y0) / max(y1 - y0, 1e-6)
                return pk.HEAD_Z + z0 + (z1 - z0) * t
        return pk.HEAD_Z + face_stations[-1][1]

    # Soft chiseled flat-bridge low-poly nose prism (6 tris: bright bridge facet, soft side planes, crisp shadow base).
    length, half_width, height = spec.nose
    length += 0.008 * nose
    half_width += 0.005 * nose
    height += 0.007 * nose
    base_y = y_cheek - 0.015
    top_y = base_y + height
    front_top = face_front_z(top_y) - 0.001
    front_base = face_front_z(base_y) - 0.002
    bw = half_width * 0.42
    top_l, top_r = V(bw, top_y, front_top), V(-bw, top_y, front_top)
    tip_l, tip_r = V(bw * 1.15, base_y + 0.006, front_base + length), V(-bw * 1.15, base_y + 0.006, front_base + length)
    base_l, base_r = V(half_width, base_y, front_base), V(-half_width, base_y, front_base)
    vtl, vtr, vpl, vpr, vbl, vbr = (part.vert(p) for p in (top_l, top_r, tip_l, tip_r, base_l, base_r))
    group = part.group()
    inside = V(0, base_y + height * 0.4, front_base - 0.025)
    # Soft lit flat nose bridge + angled side slopes + shadowed nose base
    part.face((vtl, vpl, vpr), 'skin', group=group, away_from=inside, ao=0.06)
    part.face((vtl, vpr, vtr), 'skin', group=group, away_from=inside, ao=0.06)
    part.face((vtl, vbl, vpl), 'skin', group=group, away_from=inside, ao=0.01)
    part.face((vtr, vpr, vbr), 'skin', group=group, away_from=inside, ao=0.01)
    part.face((vbl, vbr, vpr), 'skin', group=group, away_from=inside, ao=-0.14)
    part.face((vbl, vpr, vpl), 'skin', group=group, away_from=inside, ao=-0.14)

    # Eyes tucked inside the recessed orbital shelf + sculpted brows seated cleanly on the brow ridge.
    eye_w, eye_h, spacing, eye_y = spec.eye
    eye_h_eff = max(0.0025, eye_h * (1.0 - 0.84 * blink))
    eye_y_eff = eye_y - eye_h * 0.24 * blink
    brow_w, brow_h, brow_d, tilt = spec.brow
    tilt_eff = tilt + 0.34 * brow
    mouth_w, mouth_h, smile_base = spec.mouth
    eye_z = face_front_z(eye_y_eff) + 0.0012
    # Seat eyebrows tightly on the overhanging brow shelf directly above the eyes (Synty tight brow-eye read).
    brow_y = eye_y + eye_h * 0.5 + brow_h * 0.5 + 0.004 + 0.007 * brow
    brow_z = face_front_z(brow_y) - 0.001
    eye_tilt = 0.05 if is_soft else (0.03 if is_angular else (-0.04 if is_stern else 0.0))
    with part.mirrored():
        eye_up = V(-math.sin(eye_tilt), math.cos(eye_tilt), 0)
        _flush_quad(part, V(spacing, eye_y_eff, eye_z), Z, eye_up, eye_w, eye_h_eff, 0.0, 'eye', ao=-0.24)
        brow_up = V(-math.sin(tilt_eff), math.cos(tilt_eff), 0)
        _front_bar(part, V(spacing + 0.001, brow_y, brow_z), Z, brow_up, brow_w, brow_h, brow_d, 'hair',
                   shrink=0.82, ao=-0.16)
        ear_y = y_cheek + 0.010
        _sculpted_ear(part, pk.head_side_x(shape, ear_y) - 0.003, ear_y, pk.HEAD_Z - 0.006,
                      height=0.044 if (is_soft or is_angular) else 0.048,
                      out=0.013 if (is_soft or is_angular) else 0.016)

    def _add_flush_mouth():
        mouth_y = y_jaw + 0.008
        mouth_z = face_front_z(mouth_y) - 0.001
        half = (mouth_w + 0.012 * smile) * 0.5
        smile_eff = smile_base + 0.007 * smile
        mz_flush = mouth_z + 0.0020
        pts_m = [
            V(-half, mouth_y + smile_eff, mz_flush),
            V(-half * 0.45, mouth_y - mouth_h * 0.65, mz_flush),
            V(half * 0.45, mouth_y - mouth_h * 0.65, mz_flush),
            V(half, mouth_y + smile_eff, mz_flush),
            V(half * 0.45, mouth_y + mouth_h * 0.55, mz_flush),
            V(-half * 0.45, mouth_y + mouth_h * 0.55, mz_flush),
        ]
        vm = [part.vert(p) for p in pts_m]
        inside_m = V(0.0, mouth_y, mouth_z - 0.03)
        lip_ao = -0.36 if (is_soft or is_angular) else -0.30
        part.face((vm[0], vm[1], vm[5]), 'skin', away_from=inside_m, ao=lip_ao)
        part.face((vm[1], vm[2], vm[4]), 'skin', away_from=inside_m, ao=lip_ao)
        part.face((vm[1], vm[4], vm[5]), 'skin', away_from=inside_m, ao=lip_ao)
        part.face((vm[2], vm[3], vm[4]), 'skin', away_from=inside_m, ao=lip_ao)

    if spec.facial_hair == 'full_beard':
        # Full lush Synty blacksmith/king beard: wraps OUTSIDE the cheek/jaw skin contour up into
        # the sideburns (zero skin clipping!), widens boldly across the jaw, and tapers into a blunt
        # chiseled spade with an integrated cheek-to-cheek handlebar mustache.
        fz_jaw = face_front_z(y_jaw)
        fz_chin = face_front_z(y_chin)
        sx_cheek = shape['cheek'][0] * face_plane + 0.011
        sx_jaw = shape['jaw'][0] * face_plane + 0.013
        # 3-row open loft (4 columns -> 12 tris) + 3-tri closed underside = 15 tris total.
        beard_rings = [
            [V(-sx_cheek, y_cheek + 0.024, pk.HEAD_Z + 0.006),
             V(-0.048, y_jaw + 0.002, fz_jaw + 0.012),
             V(0.048, y_jaw + 0.002, fz_jaw + 0.012),
             V(sx_cheek, y_cheek + 0.024, pk.HEAD_Z + 0.006)],
            [V(-sx_jaw, y_jaw - 0.022, pk.HEAD_Z + 0.024),
             V(-0.052, y_chin - 0.010, fz_chin + 0.028),
             V(0.052, y_chin - 0.010, fz_chin + 0.028),
             V(sx_jaw, y_jaw - 0.022, pk.HEAD_Z + 0.024)],
            [V(-0.048, pk.HEAD_Y['plug'] - 0.020, fz_chin + 0.010),
             V(-0.020, pk.HEAD_Y['plug'] - 0.040, fz_chin + 0.026),
             V(0.020, pk.HEAD_Y['plug'] - 0.040, fz_chin + 0.026),
             V(0.048, pk.HEAD_Y['plug'] - 0.020, fz_chin + 0.010)],
        ]
        part.loft(beard_rings, 'hair', closed=False, cap_start=False, cap_end=False, toward=Z,
                  band_ao=[0.04, -0.04])
        back_chin = V(0.0, y_plug - 0.010, pk.HEAD_Z + 0.018)
        v_bot = [part.vert(p) for p in beard_rings[2]]
        v_back = part.vert(back_chin)
        inside_beard = V(0.0, y_chin + 0.010, fz_chin - 0.005)
        for a, b in zip(v_bot, v_bot[1:]):
            part.face((b, a, v_back), 'hair', away_from=inside_beard, ao=-0.18)

        my = y_jaw + 0.030 + 0.004 * smile
        mz = face_front_z(my)
        mw = sx_jaw * 0.82 + 0.006 * smile
        m_tail_z = fz_jaw - 0.011
        tail_dy = 0.005 * smile
        m_top = [
            V(-mw, my - 0.022 + tail_dy, m_tail_z - 0.006),
            V(-mw * 0.36, my + 0.011, mz - 0.001),
            V(mw * 0.36, my + 0.011, mz - 0.001),
            V(mw, my - 0.022 + tail_dy, m_tail_z - 0.006),
        ]
        m_mid = [
            V(-mw * 0.96, my - 0.029 + tail_dy, m_tail_z + 0.008),
            V(-mw * 0.32, my + 0.001, mz + 0.020),
            V(mw * 0.32, my + 0.001, mz + 0.020),
            V(mw * 0.96, my - 0.029 + tail_dy, m_tail_z + 0.008),
        ]
        m_bot = [
            V(-mw * 0.90, my - 0.042 + tail_dy, m_tail_z - 0.002),
            V(-mw * 0.28, my - 0.015, mz + 0.007),
            V(mw * 0.28, my - 0.015, mz + 0.007),
            V(mw * 0.90, my - 0.042 + tail_dy, m_tail_z - 0.002),
        ]
        part.loft([m_top, m_mid, m_bot], 'hair', closed=False, cap_start=False, cap_end=False,
                  toward=Z, band_ao=[0.08, -0.14])
    elif spec.facial_hair == 'mustache':
        # Crisp tailored officer/gentleman/chef chevron mustache (12 tris) + visible lower lip (4 tris).
        my = y_jaw + 0.024 + 0.004 * smile
        mz = face_front_z(my)
        mw = 0.046 + 0.007 * smile
        tail_dy = 0.006 * smile
        m_top = [
            V(-mw, my - 0.012 + tail_dy, mz - 0.010),
            V(-mw * 0.36, my + 0.008, mz + 0.001),
            V(mw * 0.36, my + 0.008, mz + 0.001),
            V(mw, my - 0.012 + tail_dy, mz - 0.010),
        ]
        m_mid = [
            V(-mw * 0.96, my - 0.017 + tail_dy, mz + 0.002),
            V(-mw * 0.32, my - 0.001, mz + 0.015),
            V(mw * 0.32, my - 0.001, mz + 0.015),
            V(mw * 0.96, my - 0.017 + tail_dy, mz + 0.002),
        ]
        m_bot = [
            V(-mw * 0.88, my - 0.025 + tail_dy, mz - 0.006),
            V(-mw * 0.28, my - 0.011, mz + 0.004),
            V(mw * 0.28, my - 0.011, mz + 0.004),
            V(mw * 0.88, my - 0.025 + tail_dy, mz - 0.006),
        ]
        part.loft([m_top, m_mid, m_bot], 'hair', closed=False, cap_start=False, cap_end=False,
                  toward=Z, band_ao=[0.08, -0.12])
        _add_flush_mouth()
    elif spec.facial_hair == 'trimmed_beard':
        # Close-cropped contoured jawline beard (9 tris) + neat trim mustache (12 tris) = 187 tris total!
        # Hugs the chin and jaw cleanly without hanging down like a medieval spade beard.
        fz_jaw = face_front_z(y_jaw)
        fz_chin = face_front_z(y_chin)
        sx_cheek = shape['cheek'][0] * face_plane + 0.008
        sx_jaw = shape['jaw'][0] * face_plane + 0.009
        tb_rings = [
            [V(-sx_cheek, y_cheek + 0.004, pk.HEAD_Z + 0.014),
             V(-0.045, y_jaw - 0.002, fz_jaw + 0.009),
             V(0.045, y_jaw - 0.002, fz_jaw + 0.009),
             V(sx_cheek, y_cheek + 0.004, pk.HEAD_Z + 0.014)],
            [V(-sx_jaw * 0.86, y_chin - 0.006, pk.HEAD_Z + 0.024),
             V(-0.040, y_chin - 0.014, fz_chin + 0.015),
             V(0.040, y_chin - 0.014, fz_chin + 0.015),
             V(sx_jaw * 0.86, y_chin - 0.006, pk.HEAD_Z + 0.024)],
        ]
        part.loft(tb_rings, 'hair', closed=False, cap_start=False, cap_end=False, toward=Z,
                  band_ao=[0.02])
        back_chin = V(0.0, y_plug + 0.002, pk.HEAD_Z + 0.020)
        v_bot = [part.vert(p) for p in tb_rings[1]]
        v_back = part.vert(back_chin)
        inside_tb = V(0.0, y_chin + 0.010, fz_chin - 0.005)
        for a, b in zip(v_bot, v_bot[1:]):
            part.face((b, a, v_back), 'hair', away_from=inside_tb, ao=-0.16)

        my = y_jaw + 0.024 + 0.004 * smile
        mz = face_front_z(my)
        mw = 0.050 + 0.006 * smile
        tail_dy = 0.005 * smile
        m_top = [
            V(-mw, my - 0.014 + tail_dy, mz - 0.012),
            V(-mw * 0.36, my + 0.007, mz + 0.001),
            V(mw * 0.36, my + 0.007, mz + 0.001),
            V(mw, my - 0.014 + tail_dy, mz - 0.012),
        ]
        m_mid = [
            V(-mw * 0.94, my - 0.019 + tail_dy, mz + 0.002),
            V(-mw * 0.32, my - 0.001, mz + 0.013),
            V(mw * 0.32, my - 0.001, mz + 0.013),
            V(mw * 0.94, my - 0.019 + tail_dy, mz + 0.002),
        ]
        m_bot = [
            V(-mw * 0.88, my - 0.026 + tail_dy, mz - 0.005),
            V(-mw * 0.28, my - 0.010, mz + 0.005),
            V(mw * 0.28, my - 0.010, mz + 0.005),
            V(mw * 0.88, my - 0.026 + tail_dy, mz - 0.005),
        ]
        part.loft([m_top, m_mid, m_bot], 'hair', closed=False, cap_start=False, cap_end=False,
                  toward=Z, band_ao=[0.06, -0.12])
    else:
        _add_flush_mouth()


# --------------------------------------------------------------------------
# Hair
# --------------------------------------------------------------------------

def _brow(offset=0.0):
    return pk.HEAD_Y['brow'] + offset


def _back_z(height, grow=0.0, shape=pk.HEAD_ENVELOPE):
    return pk.HEAD_Z - (pk.head_section(shape, height)[2] + grow) * pk.HEAD_PLANE


def _add_temple_locks(part, shape, *, y_top, y_bot, x_grow=0.015, z_front_shift=0.012, width=0.026, depth=0.014, ao=-0.04):
    """Mirrored tapered Synty temple/sideburn framing locks (6 tris/side = 12 tris total)."""
    with part.mirrored():
        sx = pk.head_side_x(shape, y_top, x_grow)
        sx_bot = pk.head_side_x(shape, y_bot, x_grow * 0.72)
        z_mid = pk.HEAD_Z + z_front_shift
        top_ring = [
            V(sx - depth * 0.6, y_top, z_mid + width * 0.55),
            V(sx + depth * 0.5, y_top, z_mid + width * 0.20),
            V(sx + depth * 0.4, y_top, z_mid - width * 0.55),
        ]
        bot_tip = V(sx_bot + depth * 0.15, y_bot, z_mid + width * 0.12)
        inside = V(0.0, (y_top + y_bot) * 0.5, z_mid - 0.02)
        vt = [part.vert(p) for p in top_ring]
        vb = part.vert(bot_tip)
        part.face((vt[0], vt[1], vb), 'hair', away_from=inside, ao=ao + 0.04)
        part.face((vt[1], vt[2], vb), 'hair', away_from=inside, ao=ao)
        part.face((vt[2], vt[0], vb), 'hair', away_from=inside, ao=ao - 0.06)


def _add_cheek_curtains(part, shape, *, y_top, y_bot, x_grow=0.015, z_front_shift=0.036, width=0.034, depth=0.014, ao=0.02):
    """Broad Synty faceted cheek-framing hair ribbons curving smoothly along the jawline (10 tris/pair)."""
    with part.mirrored():
        sx_hi = pk.head_side_x(shape, y_top, x_grow)
        sx_mid = pk.head_side_x(shape, (y_top + y_bot) * 0.5, x_grow * 0.88)
        sx_lo = pk.head_side_x(shape, y_bot, x_grow * 0.55)
        z_hi = pk.HEAD_Z + z_front_shift
        z_mid = z_hi + 0.008
        z_lo = z_hi + 0.004
        y_mid = y_top * 0.42 + y_bot * 0.58
        # Two front-facing sculpted ribbon planes tapering cleanly to a soft cheek-hugging point.
        r0 = [V(sx_hi - depth * 0.5, y_top, z_hi + width * 0.55),
              V(sx_hi + depth * 0.55, y_top, z_hi + width * 0.05),
              V(sx_hi + depth * 0.35, y_top, z_hi - width * 0.52)]
        r1 = [V(sx_mid - depth * 0.35, y_mid, z_mid + width * 0.46),
              V(sx_mid + depth * 0.45, y_mid, z_mid),
              V(sx_mid + depth * 0.20, y_mid, z_mid - width * 0.44)]
        tip = V(sx_lo + depth * 0.10, y_bot, z_lo + width * 0.06)
        part.loft([r0, r1], 'hair', closed=False, cap_start=False, tip_end=tip, toward=X, band_ao=[ao + 0.03, ao - 0.03])


def hair_short_part(part, shape=pk.HEAD_ENVELOPE):
    part.skin = pk.SKIN_HEAD
    part.covers = ['hair']
    pk.head_shell(part, 'hair', 0.016, front=_brow(-0.006), temple=_brow(-0.048), side=_brow(-0.090), back=_brow(-0.140),
                  top_lift=0.010, shape=shape)
    # Sculpted Synty nobleman side-swept hair crest: two layered chiseled directional hair waves (zero boxy loaf!).
    front = pk.head_front_z(shape, _brow(-0.002), 0.016)
    top = pk.HEAD_Y['crown']
    # Primary sweeping wave angling diagonally from left side-part across right brow and back over crown.
    part.loft([
        [V(-0.076, _brow(-0.004), front - 0.014), V(0.084, _brow(-0.022), front - 0.012),
         V(0.072, _brow(0.024), front - 0.018), V(-0.062, _brow(0.034), front - 0.020)],
        [V(-0.054, _brow(0.026), front + 0.008), V(0.066, _brow(0.012), front + 0.008),
         V(0.046, top + 0.018, front - 0.030), V(-0.040, top + 0.024, front - 0.028)],
        [V(-0.038, top + 0.010, pk.HEAD_Z - 0.012), V(0.044, top + 0.008, pk.HEAD_Z - 0.012),
         V(0.028, top + 0.020, pk.HEAD_Z - 0.034), V(-0.028, top + 0.022, pk.HEAD_Z - 0.034)],
    ], 'hair', cap_start=True, tip_end=V(0.004, top + 0.010, pk.HEAD_Z - 0.068), ao=0.05)
    # Secondary sculpted upper wave sweeping smoothly BACK over the crown (never poking forward!).
    part.prism(V(-0.024, _brow(0.026), front + 0.002), V(-0.012, top + 0.028, pk.HEAD_Z + 0.012),
               0.030, 0.008, 4, 'hair', up=Y, cap_start=False, ao=0.07)
    _add_temple_locks(part, shape, y_top=_brow(-0.016), y_bot=_brow(-0.096), x_grow=0.015, z_front_shift=0.028,
                      width=0.030, depth=0.014, ao=-0.02)


def hair_swept(part, shape=pk.HEAD_ENVELOPE):
    part.skin = pk.SKIN_HEAD
    part.covers = ['hair']
    pk.head_shell(part, 'hair', 0.017, front=_brow(-0.004), temple=_brow(-0.054), side=_brow(-0.098), back=_brow(-0.148),
                  top_lift=0.010, shape=shape)
    # Dynamic Synty diagonal side-swept fringe + tapered swept crown wave (zero flat loaf!).
    front = pk.head_front_z(shape, _brow(0.004), 0.017)
    top = pk.HEAD_Y['crown']
    rings = [
        [V(0.086, _brow(-0.028), front - 0.012), V(-0.072, _brow(0.008), front - 0.012),
         V(-0.058, _brow(0.040), front - 0.024), V(0.074, _brow(0.032), front - 0.024)],
        [V(0.066, _brow(0.022), front + 0.010), V(-0.056, _brow(0.032), front + 0.006),
         V(-0.044, top + 0.022, front - 0.024), V(0.050, top + 0.020, front - 0.024)],
        [V(0.048, top + 0.006, pk.HEAD_Z - 0.024), V(-0.046, top + 0.008, pk.HEAD_Z - 0.024),
         V(-0.032, top + 0.022, pk.HEAD_Z - 0.048), V(0.032, top + 0.020, pk.HEAD_Z - 0.048)],
    ]
    part.loft(rings, 'hair', cap_start=True, tip_end=V(0, top + 0.002, -0.088), ao=0.05)
    _add_temple_locks(part, shape, y_top=_brow(-0.020), y_bot=_brow(-0.112), x_grow=0.016, z_front_shift=0.028,
                      width=0.032, depth=0.015, ao=-0.02)
    for x, drop, lean in ((0.038, 0.100, 0.18), (-0.038, 0.100, -0.18)):
        base = V(x, _brow(-drop), _back_z(_brow(-drop), 0.012, shape=shape) + 0.014)
        part.prism(base, base + V(lean * 0.04, -0.044, -0.018), 0.024, 0.006, 4, 'hair', up=X, cap_start=False)


def hair_ponytail(part, shape=pk.HEAD_ENVELOPE):
    part.skin = pk.SKIN_HEAD
    part.covers = ['hair']
    pk.head_shell(part, 'hair', 0.015, front=_brow(-0.004), temple=_brow(-0.046), side=_brow(-0.086), back=_brow(-0.132),
                  top_lift=0.014, shape=shape)
    back = _back_z(_brow(0.008), 0.015, shape=shape)
    tie = _brow(0.010)
    part.prism(V(0, tie, back + 0.012), V(0, tie + 0.010, back - 0.028), 0.030, 0.026, 4, 'accent', up=X)
    path = [V(0, tie + 0.012, back - 0.024), V(0, tie - 0.046, back - 0.092), V(0, tie - 0.156, back - 0.100),
            V(0, tie - 0.264, back - 0.060)]
    part.tube(path, [0.030, 0.052, 0.044, 0.010], 4, 'hair', up=X, cap_start=True, cap_end=True)
    # Sleek Synty side-parted diagonal sweeping bang framing the forehead cleanly above both eyes.
    front = pk.head_front_z(shape, _brow(-0.002), 0.015)
    part.slab([
        V(-0.084, _brow(-0.024), front - 0.014),
        V(0.022, _brow(0.000), front - 0.008),
        V(0.082, _brow(-0.014), front - 0.014),
        V(0.070, _brow(0.032), front - 0.032),
        V(-0.070, _brow(0.034), front - 0.032),
    ], 0.009, 'hair', normal=V(-0.04, 0.14, 1), shrink=0.86, ao=0.03)
    # Broad faceted Synty cheek-framing ribbon locks hugging the jawline (zero skinny needle!).
    _add_cheek_curtains(part, shape, y_top=_brow(-0.018), y_bot=_brow(-0.148), x_grow=0.015, z_front_shift=0.036,
                        width=0.034, depth=0.014, ao=0.02)


def hair_bob(part, shape=pk.HEAD_ENVELOPE):
    part.skin = pk.SKIN_HEAD
    part.covers = ['hair']
    pk.head_shell(part, 'hair', 0.016, front=_brow(-0.006), temple=_brow(-0.114), side=_brow(-0.172), back=_brow(-0.184),
                  top_lift=0.012, flare=0.020, levels=(_brow(-0.112),), shape=shape)
    # Iconic Synty diagonal side-swept bang angling boldly across one brow (matches Fantasy Kingdom heroine!).
    front = pk.head_front_z(shape, _brow(-0.002), 0.016)
    part.slab([
        V(-0.086, _brow(-0.044), front - 0.014),
        V(0.030, _brow(0.000), front - 0.008),
        V(0.084, _brow(-0.018), front - 0.014),
        V(0.074, _brow(0.036), front - 0.030),
        V(-0.074, _brow(0.038), front - 0.030),
    ], 0.010, 'hair', normal=V(-0.06, 0.18, 1), shrink=0.86, ao=0.04)
    # Broad sculpted jaw-framing bob curtains hugging the cheekbones.
    _add_cheek_curtains(part, shape, y_top=_brow(-0.024), y_bot=_brow(-0.174), x_grow=0.016, z_front_shift=0.040,
                        width=0.038, depth=0.015, ao=0.02)


HAIR = {
    'hair_short_part': ('Short Part', hair_short_part),
    'hair_swept': ('Swept Quiff', hair_swept),
    'hair_ponytail': ('Ponytail', hair_ponytail),
    'hair_bob': ('Bob Cut', hair_bob),
}


# --------------------------------------------------------------------------
# Athletic Basewear
# --------------------------------------------------------------------------

def torso_core_tee(part, body):
    part.covers = ['chest', 'legs_waist']
    neck = body.torso['neck_base'].y
    torso_spec = [
        ('hips', 0.015, {'y': 1.074}),
        ('belt', 0.011),
        ('waist', 0.010),
        ('ribs', 0.011),
        ('chest', 0.012),
        ('shoulder', 0.011),
        ('neck_base', 0.006),
        ('neck_base', 0.008, {'y': neck + 0.016}),
    ]
    t_rings, t_refs = [], []
    for key, grow, *rest in torso_spec:
        extra = dict(rest[0]) if rest else {}
        if key == 'hips':
            t_rings.append(pk.hip_hem_torso_ring(body, extra.get('y', body.torso['hips'].y), grow, clearance=0.005))
        else:
            t_rings.append(pk.torso_ring(body, key, grow, **extra))
        t_refs.append(pk.torso_ring(body, key, 0.0, y=extra.get('y')))
    with part.skinned(pk.SKIN_TORSO):
        armhole = pk.loft_sleeved_torso(part, t_rings, t_refs, 4, 'primary',
                  band_regions=['primary', 'primary', 'primary', 'primary', 'primary', 'secondary', 'accent'],
                  band_ao=[-0.10, -0.02, 0.0, 0.04, 0.05, 0.04, 0.08])
        center, normal, _ = pk.facet(pk.torso_ring(body, 1.44, 0.022), 2)
        with part.anchored(pk.facet(pk.torso_ring(body, 1.44), 2)[0]):
            part.plate(center, normal, Y, 0.056, 0.038, 0.006, 'accent', corner=0.008, ao=0.06)

    sleeve_spec = [(0, 0.011), (1, 0.014), (2.0, 0.013), (2.08, 0.016), (2.08, 0.002), (1.90, 0.002)]
    s_skins = [
        pk.SKIN_TORSO if index <= 0.05
        else (pk.SKIN_SHOULDER_CAP_L if index <= 1.05 else pk.SKIN_ARM_L)
        for index, _ in sleeve_spec
    ]
    with part.mirrored(), part.skinned(pk.SKIN_ARM_L):
        s_rings = [pk.arm_ring(body, index, grow) for index, grow in sleeve_spec]
        s_refs = [pk.arm_ring(body, index, 0.0) for index, _ in sleeve_spec]
        s_rings[0], s_refs[0] = armhole
        part.loft(s_rings, 'primary', refs=s_refs, ring_skins=s_skins,
                  band_regions=['primary', 'primary', 'accent', 'primary', 'primary'],
                  band_ao=[0.0, 0.0, 0.05, -0.18, -0.18])


def legs_core_shorts(part, body):
    part.covers = ['pelvis', 'thigh', 'foot']
    pelvis_spec = [('crotch', 0.008), ('hips', 0.010), ('belt', 0.010), ('belt', 0.012, {'y': 1.168})]
    p_rings, p_refs = [], []
    for key, grow, *rest in pelvis_spec:
        extra = dict(rest[0]) if rest else {}
        p_rings.append(pk.torso_ring(body, key, grow, **extra))
        p_refs.append(pk.torso_ring(body, key, 0.0, y=extra.get('y')))
    cell_tags, start_cap_tag = pk.pelvis_cell_tags()
    with part.skinned(pk.SKIN_TORSO):
        part.loft(p_rings, 'secondary', refs=p_refs, cap_start=True,
                  band_regions=['secondary', 'secondary', 'accent'],
                  band_ao=[-0.06, -0.02, 0.04],
                  cell_tags=cell_tags, start_cap_tag=start_cap_tag)

    shorts_spec = [(0, 0.003), (1, 0.004), (1.60, 0.005), (1.74, 0.005), (1.74, 0.000), (2.0, 0.000)]
    shorts_skins = [pk.SKIN_HIP_SOCKET_L, pk.SKIN_LEG_L, pk.SKIN_LEG_L, pk.SKIN_LEG_L, pk.SKIN_LEG_L, pk.SKIN_KNEE_HI_L]
    with part.mirrored():
        with part.skinned(pk.SKIN_LEG_L):
            l_rings = [pk.leg_ring(body, index, grow) for index, grow in shorts_spec]
            l_refs = [pk.leg_ring(body, index, 0.0) for index, _ in shorts_spec]
            part.loft(l_rings, 'secondary', refs=l_refs, ring_skins=shorts_skins,
                      band_regions=['secondary', 'secondary', 'accent', 'secondary', 'skin'],
                      band_ao=[0.0, 0.0, 0.04, -0.18, 0.0])
            sock_spec = [(5.08, 0.008), (6.0, 0.007), (7.0, 0.006)]
            sock_rings = [pk.leg_ring(body, index, grow) for index, grow in sock_spec]
            sock_refs = [pk.leg_ring(body, index, 0.0) for index, _ in sock_spec]
            sock_skins = [pk.SKIN_ANKLE_HI_L, pk.SKIN_ANKLE_L, pk.SKIN_ANKLE_IN_L]
            part.loft(sock_rings, 'metal', refs=sock_refs, ring_skins=sock_skins, ao=0.10)
        pk.build_foot(part, body, 'primary', grow=0.009, sole=0.016, sole_region='metal', top=0.88, ao=0.02)


# --------------------------------------------------------------------------
# Grip sockets
# --------------------------------------------------------------------------

def three_euler_xyz(matrix):
    """Euler angles in the three.js 'XYZ' order for a 3x3 rotation matrix."""
    m = matrix
    y = math.asin(max(-1.0, min(1.0, m[0][2])))
    if abs(m[0][2]) < 0.9999999:
        return [math.atan2(-m[1][2], m[2][2]), y, math.atan2(-m[0][1], m[0][0])]
    return [math.atan2(m[2][1], m[1][1]), y, 0.0]


def canonical_sockets(rig):
    """Grip frame in hand bone space: handle along +Y, aim along +Z, origin at the palm centre (rule M3).

    In the T pose the item's +Y points forward (thumb side) and its +Z points away from the body.
    """
    sockets = {}
    for bone, side in (('hand_r', -1.0), ('hand_l', 1.0)):
        frame = rig.frame(bone)
        aim = V(side, 0, 0)
        handle = V(0, 0, 1)
        world = np.array([list(handle.cross(aim)), list(handle), list(aim)]).T
        local = np.array(frame.transposed()) @ world
        palm = frame.transposed() @ V(side * 0.090, -0.040, 0.004)
        sockets[bone] = {'bone': bone, 'palmOffset': [round(v, 4) for v in palm],
                         'rotationEuler': [round(v, 4) for v in three_euler_xyz(local.tolist())]}
    return sockets


def check_sockets(sockets):
    """The sockets of the rig contract must stay on the canonical grip frame that the held items use."""
    for bone, expected in sockets.items():
        contract = pk.RIG_CONTRACT['heldSockets'][bone]
        turn = max(abs(math.remainder(a - b, math.tau)) for a, b in zip(contract['rotationEuler'], expected['rotationEuler']))
        shift = max(abs(a - b) for a, b in zip(contract['palmOffset'], expected['palmOffset']))
        if turn > 0.02 or shift > 0.03:
            raise ValueError(f'contracts/data/ual1-rig.json heldSockets.{bone} is off the canonical grip frame. '
                             f'Expected about {expected}.')


# --------------------------------------------------------------------------
# Main
# --------------------------------------------------------------------------

def verify_core(path, rig, expected_clips, modified_clips=()):
    """Verify joints, inverse bind matrices, byte-exact UAL1 clips, and structural integrity of all clips."""
    modified = set(modified_clips)
    built = pk.Rig(path)
    built.check_contract()
    if not np.array_equal(built.inverse_bind, rig.inverse_bind):
        raise ValueError('The inverse bind matrices changed.')
    if built.clips != expected_clips or len(built.clips) != len(pk.RIG_CONTRACT['clips']):
        raise ValueError(f'The clip list changed: got {len(built.clips)}, expected {len(expected_clips)}.')
    source_joint = {node: joint for joint, node in enumerate(rig.joint_nodes)}
    for ours, theirs in zip(built.doc['animations'][:len(rig.doc['animations'])], rig.doc['animations']):
        if ours['name'] != theirs['name']:
            raise ValueError(f'{ours["name"]}: expected {theirs["name"]}.')
        if ours['name'] in modified:
            if not ours['channels']:
                raise ValueError(f'{ours["name"]}: modified clip has no channels.')
            continue
        if len(ours['channels']) != len(theirs['channels']):
            raise ValueError(f'{ours["name"]}: the channel count changed.')
        for mine, source in zip(ours['channels'], theirs['channels']):
            if (mine['target']['node'], mine['target']['path']) != (source_joint[source['target']['node']], source['target']['path']):
                raise ValueError(f'{ours["name"]}: a channel target changed.')
            for key in ('input', 'output'):
                _, a = pk.accessor_bytes(built.doc, built.bin, ours['samplers'][mine['sampler']][key])
                _, b = pk.accessor_bytes(rig.doc, rig.bin, theirs['samplers'][source['sampler']][key])
                if a != b:
                    raise ValueError(f'{ours["name"]}: clip sample bytes changed.')
    joint_count = len(built.joint_nodes)
    for clip in built.doc['animations']:
        for ch in clip['channels']:
            target_node = ch['target']['node']
            if target_node < 0 or target_node >= joint_count:
                raise ValueError(f'{clip["name"]}: invalid target node {target_node}')
            if ch['target']['path'] == 'rotation':
                arr = pk.accessor_array(built.doc, built.bin, clip['samplers'][ch['sampler']]['output'])
                if not np.all(np.isfinite(arr)):
                    raise ValueError(f'{clip["name"]}: non-finite quaternion sample')
    names = {node.get('name') for node in built.doc['nodes']}
    leaked = [name for name in names if name and name.startswith(('Jill_', 'Stage_', 'Club_', 'Work_'))]
    if leaked or len(built.doc['materials']) != 1 or built.doc.get('images') or built.doc.get('textures'):
        raise ValueError(f'Source meshes or materials leaked into the core rig: {leaked}')


def main():
    import argparse
    import retarget
    import tactical_anims
    import extra_anims

    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--source', type=Path, required=True)
    parser.add_argument('--stage', type=Path, required=True)
    parser.add_argument('--meta', type=Path, required=True)
    parser.add_argument('--ual2', type=Path, default=None)
    parser.add_argument('--kaykit-ranged', type=Path, default=None)
    argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    args = parser.parse_args(argv)

    rig = pk.Rig(args.source)
    rig.check_contract(check_clips=False)
    solver = pk.WeightSolver(rig)

    u1_state = retarget.Ual1SkeletonState(rig)
    fixed_clips = {clip['name']: clip for clip in retarget.fix_ual1_pistol_clips(u1_state, args.source)}
    sword_idle = retarget.fix_ual1_sword_idle_clip(u1_state, args.source)
    fixed_clips[sword_idle['name']] = sword_idle

    builder = pk.GlbBuilder()
    builder.add_rig(rig, with_clips=True, replace_clips=fixed_clips)

    ual2_path = args.ual2 or (args.source.parent / 'ual2-standard.glb')
    kaykit_path = args.kaykit_ranged or (args.source.parent / 'kaykit-combat-ranged.glb')
    if ual2_path.exists():
        for clip in retarget.retarget_ual2_clips(u1_state, ual2_path):
            builder.add_clip(clip)
    if kaykit_path.exists():
        for clip in retarget.retarget_kaykit_ranged_clips(u1_state, kaykit_path):
            builder.add_clip(clip)

    entries = []

    body_parts = {}
    for body in pk.BODIES.values():
        part = pk.Part(body.id)
        build_body(part, body)
        body_parts[body.id] = (body, part)
    athletic_mesh = None
    for body_id, (body, part) in body_parts.items():
        variants = {other_id: other_part for other_id, (_, other_part) in body_parts.items() if other_id != body_id}
        mesh = part.to_mesh(solver, variants)
        if body_id == 'body_athletic':
            athletic_mesh = mesh
        builder.add_mesh(mesh)
        entries.append(pk.part_entry(mesh, PACK, 'body', body.label, RIG_FILE))
    for clip in tactical_anims.build_tactical_shooter_clips(u1_state, athletic_mesh):
        builder.add_clip(clip)
    for clip in extra_anims.build_extra_action_clips(u1_state, athletic_mesh, args.source):
        builder.add_clip(clip)
    all_clip_names = [c['name'] for c in builder.doc.get('animations', ())]
    head_morph_axes = {
        'face_jaw': {'jaw': 1.0},
        'face_nose': {'nose': 1.0},
        'face_brow': {'brow': 1.0},
        'face_smile': {'smile': 1.0},
        'face_blink': {'blink': 1.0},
    }
    for spec in pk.HEADS.values():
        part = pk.Part(spec.id)
        build_head(part, spec)
        variants = {}
        for m_name, kwargs in head_morph_axes.items():
            other = pk.Part(spec.id)
            build_head(other, spec, **kwargs)
            variants[m_name] = other
        mesh = part.to_mesh(solver, variants)
        builder.add_mesh(mesh)
        entries.append(pk.part_entry(mesh, PACK, 'head', spec.label, RIG_FILE))
    for hair_id, (label, build) in HAIR.items():
        mesh = pk.build_head_skinned(hair_id, build, solver)
        builder.add_mesh(mesh)
        entries.append(pk.part_entry(mesh, PACK, 'hair', label, RIG_FILE))
    for slot, part_id, label, build in (
        ('torso', 'torso_core_tee', 'Athletic Tee', torso_core_tee),
        ('legs', 'legs_core_shorts', 'Athletic Shorts', legs_core_shorts),
    ):
        mesh = pk.build_skinned(part_id, build, solver)
        builder.add_mesh(mesh)
        entries.append(pk.part_entry(mesh, PACK, slot, label, RIG_FILE))

    path = pk.leaf_dir(args.stage, PACK, 'characters') / RIG_FILE
    size = builder.write(path)
    verify_core(path, rig, all_clip_names, modified_clips=fixed_clips.keys())

    default_props = {'height': HUMAN_HEIGHT_MULTIPLIER, 'legRatio': 0.93, 'armLength': 0.96, 'shoulderWidth': 1.07, 'torsoBulk': 1.05, 'waistScale': 1.0, 'headScale': 0.95, 'limbThickness': 1.06}
    core_presets = [
        {
            'id': 'core_athletic', 'pack': PACK, 'label': 'Core Athletic', 'rigId': 'ual1', 'clip': 'Idle_Loop',
            'body': 'body_athletic', 'head': 'head_hero', 'hair': 'hair_short_part', 'torso': 'torso_core_tee', 'legs': 'legs_core_shorts',
            'headwear': None, 'back': None, 'heldRight': None, 'heldLeft': None,
            'palette': {'skin': '#d8a67e', 'hair': '#4a2e1f', 'primary': '#3f6b8f', 'secondary': '#4a5568', 'accent': '#d9a441', 'metal': '#8a94a0', 'eye': '#2e5d8c'},
            'proportions': {**default_props, 'legRatio': 0.92},
        },
        {
            'id': 'core_heavy', 'pack': PACK, 'label': 'Core Heavy', 'rigId': 'ual1', 'clip': 'Walk_Loop',
            'body': 'body_heavy', 'head': 'head_stern', 'hair': 'hair_swept', 'torso': 'torso_core_tee', 'legs': 'legs_core_shorts',
            'headwear': None, 'back': None, 'heldRight': None, 'heldLeft': None,
            'palette': {'skin': '#bc8358', 'hair': '#25262b', 'primary': '#7c3f34', 'secondary': '#4a3d33', 'accent': '#d49d3b', 'metal': '#8a94a0', 'eye': '#63462c'},
            'proportions': {**default_props, 'legRatio': 0.92, 'shoulderWidth': 1.18, 'torsoBulk': 1.16, 'waistScale': 1.10, 'headScale': 0.94, 'limbThickness': 1.14},
        },
        {
            'id': 'core_slim', 'pack': PACK, 'label': 'Core Slim', 'rigId': 'ual1', 'clip': 'Jog_Fwd_Loop',
            'body': 'body_slim', 'head': 'head_cheerful', 'hair': 'hair_ponytail', 'torso': 'torso_core_tee', 'legs': 'legs_core_shorts',
            'headwear': None, 'back': None, 'heldRight': None, 'heldLeft': None,
            'palette': {'skin': '#ecc8aa', 'hair': '#a84f2b', 'primary': '#3f6b45', 'secondary': '#4f5565', 'accent': '#db6e48', 'metal': '#9ca3af', 'eye': '#346b4c'},
            'proportions': {**default_props, 'height': 0.96 * HUMAN_HEIGHT_MULTIPLIER, 'legRatio': 0.95, 'armLength': 0.97, 'shoulderWidth': 1.03, 'torsoBulk': 0.98, 'waistScale': 0.93, 'headScale': 0.95, 'limbThickness': 1.02},
        },
    ]

    args.meta.mkdir(parents=True, exist_ok=True)
    catalog = pk.pack_catalog(PACK, parts=entries, clips=all_clip_names, presets=core_presets, rig_model_path=RIG_FILE)
    (args.meta / 'core.json').write_text(json.dumps(catalog, indent=2) + '\n')
    sockets = canonical_sockets(rig)
    (args.meta / 'grip-sockets.json').write_text(json.dumps(sockets, indent=2) + '\n')
    check_sockets(sockets)

    print(f'CORE {path} {size} bytes, {len(rig.names)} joints, {len(all_clip_names)} clips')
    for entry in entries:
        print(f'  {entry["slot"]:9s} {entry["id"]:18s} {entry["triangles"]:5d} tris')


if __name__ == '__main__':
    main()
