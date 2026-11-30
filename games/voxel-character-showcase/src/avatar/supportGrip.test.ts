import { Bone, Object3D, Vector3 } from 'three'
import { describe, expect, it } from 'vitest'
import { createCarbineSupportGrip } from './supportGrip'

function addArm(root: Object3D, shoulder: Vector3, elbow: Vector3, wrist: Vector3): Bone {
  const upper = new Bone()
  const forearm = new Bone()
  const hand = new Bone()
  upper.position.copy(shoulder)
  forearm.position.copy(elbow).sub(shoulder)
  hand.position.copy(wrist).sub(elbow)
  root.add(upper)
  upper.add(forearm)
  forearm.add(hand)
  return hand
}

function aimPose() {
  const root = new Object3D()
  const right = addArm(root, new Vector3(-0.23, 1.4, 0), new Vector3(-0.37, 1.12, 0.12), new Vector3(-0.27, 1.23, 0.31))
  const left = addArm(root, new Vector3(0.23, 1.4, 0), new Vector3(0.32, 1.1, 0.12), new Vector3(0.25, 1.23, 0.38))
  const rifle = new Object3D()
  right.add(rifle)
  const palmOffset = new Vector3(0, 0.04, 0.11)
  const grip = createCarbineSupportGrip(rifle, right, left, palmOffset)
  const wrist = () => left.getWorldPosition(new Vector3())
  const palm = () => left.localToWorld(palmOffset.clone())
  const handguard = () => rifle.localToWorld(new Vector3(-0.014, 0.039, 0.222))
  return { grip, wrist, palm, handguard }
}

describe('carbine support grip', () => {
  it('waits for the aim pose and respects the action weight', () => {
    const { grip, wrist } = aimPose()
    const original = wrist()
    grip.apply(0.1, 1)
    expect(wrist().distanceTo(original)).toBeLessThan(1e-6)
    grip.apply(0.8, 0)
    expect(wrist().distanceTo(original)).toBeLessThan(1e-6)
  })

  it('puts the palm on the handguard and restores the original pose after repeated updates', () => {
    const { grip, wrist, palm, handguard } = aimPose()
    const original = wrist()
    grip.apply(0.8, 1)
    expect(palm().distanceTo(handguard())).toBeLessThan(0.005)
    grip.apply(0.8, 1)
    grip.restore()
    expect(wrist().distanceTo(original)).toBeLessThan(1e-6)
  })

  it('reports an incomplete arm chain', () => {
    expect(() => createCarbineSupportGrip(new Object3D(), new Bone(), new Bone(), new Vector3()))
      .toThrow('Support grip requires a hand, forearm, upper arm, and their parent')
  })
})
