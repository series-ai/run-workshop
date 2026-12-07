import { MathUtils, Quaternion, Vector3, type Object3D } from 'three'

interface SupportGripProfile {
  point: readonly [number, number, number]
  forward: number
  lift: number
}

const SUPPORT_GRIPS: Readonly<Record<string, SupportGripProfile | undefined>> = {
  held_apoc_assault_rifle: { point: [-0.014, 0.039, 0.222], forward: 0.18, lift: 0.07 },
  held_apoc_pump_shotgun: { point: [-0.014, 0.040, 0.286], forward: 0.11, lift: 0.20 },
  held_apoc_hunting_rifle: { point: [-0.014, 0.040, 0.235], forward: 0.15, lift: 0.22 },
}

export function supportGripProfile(itemId: string): SupportGripProfile | undefined {
  return SUPPORT_GRIPS[itemId]
}

function armFor(hand: Object3D) {
  const forearm = hand.parent
  const upper = forearm?.parent
  const parent = upper?.parent
  if (!forearm || !upper || !parent) {
    throw new Error('Support grip requires a hand, forearm, upper arm, and their parent')
  }
  return { parent, upper, forearm, hand }
}

function pointBone(bone: Object3D, parent: Object3D, current: Vector3, target: Vector3): void {
  const parentRotation = parent.getWorldQuaternion(new Quaternion())
  const turn = new Quaternion().setFromUnitVectors(current.normalize(), target.normalize())
  bone.quaternion.premultiply(parentRotation.clone().invert().multiply(turn).multiply(parentRotation))
}

function moveWrist(arm: ReturnType<typeof armFor>, goal: Vector3): void {
  const shoulder = arm.upper.getWorldPosition(new Vector3())
  const elbow = arm.forearm.getWorldPosition(new Vector3())
  const wrist = arm.hand.getWorldPosition(new Vector3())
  const handRotation = arm.hand.getWorldQuaternion(new Quaternion())
  const upperLength = elbow.distanceTo(shoulder)
  const forearmLength = wrist.distanceTo(elbow)
  const axis = goal.clone().sub(shoulder)
  const reach = MathUtils.clamp(axis.length(), Math.abs(upperLength - forearmLength) + 0.001,
    upperLength + forearmLength - 0.001)
  axis.normalize()
  const along = (upperLength ** 2 - forearmLength ** 2 + reach ** 2) / (2 * reach)
  const offset = Math.sqrt(Math.max(0, upperLength ** 2 - along ** 2))
  const bend = elbow.clone().sub(shoulder)
  bend.addScaledVector(axis, -bend.dot(axis)).normalize()
  const newElbow = shoulder.clone().addScaledVector(axis, along).addScaledVector(bend, offset)
  const newWrist = shoulder.clone().addScaledVector(axis, reach)

  pointBone(arm.upper, arm.parent, elbow.sub(shoulder), newElbow.clone().sub(shoulder))
  const movedElbow = arm.forearm.getWorldPosition(new Vector3())
  pointBone(arm.forearm, arm.upper, arm.hand.getWorldPosition(new Vector3()).sub(movedElbow), newWrist.sub(movedElbow))
  arm.hand.quaternion.copy(arm.forearm.getWorldQuaternion(new Quaternion()).invert().multiply(handRotation))
}

export function createSupportGrip(
  item: Object3D, rightHand: Object3D, leftHand: Object3D, palmOffset: Vector3, profile: SupportGripProfile,
) {
  const supportPoint = new Vector3(...profile.point)
  const right = armFor(rightHand)
  const left = armFor(leftHand)
  const bones = [right.upper, right.forearm, right.hand, left.upper, left.forearm, left.hand]
  const pose = bones.map((bone) => bone.quaternion.clone())
  let posed = false

  const restore = () => {
    if (!posed) return
    bones.forEach((bone, index) => bone.quaternion.copy(pose[index]!))
    posed = false
  }

  return {
    restore,
    apply(time: number, weight: number) {
      restore()
      const blend = weight * MathUtils.smoothstep(time, 0.18, 0.36)
      if (blend <= 0) return
      bones.forEach((bone, index) => pose[index]!.copy(bone.quaternion))
      posed = true

      const leftShoulder = left.upper.getWorldPosition(new Vector3())
      const leftElbow = left.forearm.getWorldPosition(new Vector3())
      const leftWrist = left.hand.getWorldPosition(new Vector3())
      const rightWrist = right.hand.getWorldPosition(new Vector3())
      const leftPalmDelta = left.hand.localToWorld(palmOffset.clone()).sub(leftWrist)
      const across = leftShoulder.clone().sub(right.upper.getWorldPosition(new Vector3())).normalize()
      const forward = new Vector3(0, 0, 1).applyQuaternion(item.getWorldQuaternion(new Quaternion()))
      forward.addScaledVector(across, -forward.dot(across)).normalize()
      const up = forward.clone().cross(across).normalize()
      // Clear the arm before the support hand moves across the body.
      const lift = weight * MathUtils.smoothstep(time, 0.18, 0.265)
      const clearance = forward.multiplyScalar(profile.forward * lift).addScaledVector(up, profile.lift * lift)
      const wristGoal = item.localToWorld(supportPoint.clone()).sub(leftPalmDelta).add(clearance)
      const towardShoulder = leftShoulder.clone().sub(wristGoal)
      const lateral = towardShoulder.dot(across)
      const otherAxesSq = towardShoulder.lengthSq() - lateral ** 2
      const reach = (leftShoulder.distanceTo(leftElbow) + leftElbow.distanceTo(leftWrist)) * 0.94
      const shift = Math.max(0, lateral - Math.sqrt(Math.max(0, reach ** 2 - otherAxesSq)))

      moveWrist(right, rightWrist.add(clearance).addScaledVector(across, shift * blend))
      const target = item.localToWorld(supportPoint.clone()).sub(leftPalmDelta)
      moveWrist(left, leftWrist.lerp(target, blend))
    },
  }
}
