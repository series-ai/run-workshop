import { MathUtils, Quaternion, Vector3, type AnimationClip, type Object3D } from 'three'

interface ArmPose {
  shoulder: readonly [outward: number, pitch: number]
  wrist?: readonly [roll: number, pitch: number]
}

const CARRY: ArmPose = { shoulder: [8, 0] }
const POSES: Readonly<Record<string, Readonly<Record<string, ArmPose>>>> = {
  Idle_Loop: {
    held_bandage_roll: CARRY,
    held_cyber_flashbang: { shoulder: [10, 0] },
    held_cyber_grenade: { shoulder: [10, 0] },
    held_cyber_heavy_lmg: { shoulder: [10, 0] },
    held_cyber_launcher: { shoulder: [10, 0] },
    held_cyber_revolver: CARRY,
    held_cyber_shotgun: CARRY,
    held_cyber_sniper: CARRY,
    held_cyber_tactical_pistol: CARRY,
    held_cyberpunk_flux_fork: CARRY,
    held_cyberpunk_receipt_roller: CARRY,
    held_grappling_hook: CARRY,
    held_heavy_arbalest: CARRY,
    held_medieval_crown_mace: CARRY,
    held_medieval_thorn_dagger: CARRY,
    held_monsters_echo_fork: { shoulder: [4, -12] },
    held_monsters_seam_pick: { shoulder: [4, -12], wrist: [-12, 0] },
    held_monsters_wick_lamp: { shoulder: [6, 0] },
    held_pistol: CARRY,
    held_royal_orb: { shoulder: [12, 0] },
    held_school_chalk_pointer: { shoulder: [10, 0] },
    held_spyglass: CARRY,
    held_ww2_dispatch: CARRY,
    held_ww2_entry_stamp: CARRY,
    held_ww2_signal_paddle: CARRY,
    held_ww2_thermos: CARRY,
  },
  Walk_Loop: {
    held_cyber_flashbang: { shoulder: [10, 0] },
    held_cyber_grenade: { shoulder: [10, 0] },
    held_cyber_heavy_lmg: { shoulder: [10, 0] },
    held_cyber_launcher: { shoulder: [10, 0] },
    held_cyber_revolver: CARRY,
    held_cyber_shotgun: CARRY,
    held_cyber_sniper: CARRY,
    held_cyber_tactical_pistol: CARRY,
    held_medieval_watch_bell: CARRY,
    held_monsters_wick_lamp: CARRY,
    held_pistol_crossbow: CARRY,
    held_repeating_crossbow: CARRY,
    held_royal_orb: { shoulder: [12, 0] },
    held_school_chalk_pointer: { shoulder: [10, 0] },
    held_ww2_dispatch: CARRY,
    held_ww2_entry_stamp: CARRY,
  },
  Walk_Formal_Loop: {
    held_cyber_flashbang: { shoulder: [10, 0] },
    held_cyber_grenade: { shoulder: [10, 0] },
    held_cyberpunk_flux_fork: CARRY,
    held_cyberpunk_receipt_roller: CARRY,
    held_royal_orb: { shoulder: [12, 0] },
    held_school_chalk_pointer: { shoulder: [10, 0] },
    held_school_textbook: CARRY,
    held_space_raygun: CARRY,
    held_ww2_dispatch: CARRY,
  },
  Jog_Fwd_Loop: {
    held_cyber_flashbang: { shoulder: [12, 0] },
    held_cyber_grenade: { shoulder: [12, 0] },
    held_cyberpunk_pocket_beacon: { shoulder: [4, 0] },
    held_monsters_echo_fork: { shoulder: [4, 0], wrist: [0, -20] },
    held_monsters_seam_pick: { shoulder: [4, 24], wrist: [0, -35] },
    held_monsters_wick_lamp: { shoulder: [4, 0], wrist: [12, 0] },
    held_royal_orb: { shoulder: [14, 0] },
  },
  Sword_Attack: {
    held_troll_club: { shoulder: [4, 0], wrist: [12, 0] },
  },
}
const variants = new WeakMap<Object3D, WeakMap<AnimationClip, Map<string, AnimationClip>>>()

function turnTrack(clip: AnimationClip, restRig: Object3D, bone: string, roll: number, pitch: number): void {
  if (roll === 0 && pitch === 0) return
  const track = clip.tracks.find((candidate) => candidate.name === `${bone}.quaternion`)
  const parent = restRig.getObjectByName(bone)?.parent
  if (!track || !parent) return

  const restToParent = parent.getWorldQuaternion(new Quaternion()).invert()
  const forward = new Vector3(0, 0, 1).applyQuaternion(restToParent)
  const lateral = new Vector3(1, 0, 0).applyQuaternion(restToParent)
  const turn = new Quaternion().setFromAxisAngle(forward, MathUtils.degToRad(roll))
    .multiply(new Quaternion().setFromAxisAngle(lateral, MathUtils.degToRad(pitch)))
  const frame = new Quaternion()
  for (let offset = 0; offset < track.values.length; offset += 4) {
    frame.fromArray(track.values, offset).premultiply(turn).normalize().toArray(track.values, offset)
  }
}

/** Use the rest rig to add arm clearance without changing the hand socket or step timing. */
export function heldCarryClip(
  clip: AnimationClip,
  restRig: Object3D,
  heldLeft: string | null,
  heldRight: string | null,
): AnimationClip {
  const byItem = POSES[clip.name]
  const left = heldLeft ? byItem?.[heldLeft] : undefined
  const right = heldRight ? byItem?.[heldRight] : undefined
  if (!left && !right) return clip

  let byClip = variants.get(restRig)
  if (!byClip) variants.set(restRig, byClip = new WeakMap())
  let byPose = byClip.get(clip)
  if (!byPose) byClip.set(clip, byPose = new Map())
  const key = JSON.stringify([left, right])
  const existing = byPose.get(key)
  if (existing) return existing

  const variant = clip.clone()
  for (const [side, pose, direction] of [['l', left, 1], ['r', right, -1]] as const) {
    if (!pose) continue
    turnTrack(variant, restRig, `upperarm_${side}`, direction * pose.shoulder[0], pose.shoulder[1])
    if (pose.wrist) turnTrack(variant, restRig, `hand_${side}`, ...pose.wrist)
  }
  byPose.set(key, variant)
  return variant
}
