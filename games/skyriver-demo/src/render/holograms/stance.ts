import * as THREE from 'three';
import { SIGNAL_CUES, type MotionMode, type SignalFrame } from './cadence';

type Stance = { x: number; z: number; yaw: number; left: number; right: number };
const STANCES: readonly Stance[] = [
  { x: -.30, z: .10, yaw: -.06, left: .065, right: -.04 },
  { x: .20, z: -.10, yaw: .05, left: -.055, right: .035 },
  { x: -.10, z: .25, yaw: -.02, left: .035, right: -.065 },
  { x: .30, z: .03, yaw: .10, left: -.045, right: .075 },
  { x: 0, z: -.15, yaw: .045, left: -.02, right: .05 },
  { x: -.20, z: -.15, yaw: -.07, left: .06, right: -.04 },
];
const NEUTRAL: Stance = { x: 0, z: 0, yaw: 0, left: 0, right: 0 };

export function stanceIndex(frame: SignalFrame, mode: MotionMode): number {
  if (mode === 'smooth') return -1;
  if (mode === 'held') return frame.pose;
  return frame.pose === SIGNAL_CUES[frame.cue]!.pose ? frame.cue : (frame.cue + SIGNAL_CUES.length - 1) % SIGNAL_CUES.length;
}

export function createStance(root: THREE.Object3D) {
  const left = root.getObjectByName('foot_l'), right = root.getObjectByName('foot_r');
  if (!(left instanceof THREE.Bone) || !(right instanceof THREE.Bone) || !left.parent || !right.parent) throw new Error('The stance layer needs both accepted foot joints.');
  const leftBase = left.quaternion.clone(), rightBase = right.quaternion.clone();
  const parentRotation = new THREE.Quaternion(), turn = new THREE.Quaternion(), axis = new THREE.Vector3();
  function turnFoot(foot: THREE.Bone, angle: number) {
    foot.parent!.getWorldQuaternion(parentRotation).invert();
    axis.set(0, 1, 0).applyQuaternion(parentRotation).normalize();
    foot.quaternion.premultiply(turn.setFromAxisAngle(axis, angle));
  }
  return {
    restore() { left.quaternion.copy(leftBase); right.quaternion.copy(rightBase); },
    apply(index: number, group: THREE.Group, origin: THREE.Vector3) {
      const stance = index < 0 ? NEUTRAL : STANCES[index]!;
      group.position.copy(origin); group.position.x += stance.x; group.position.z += stance.z;
      group.rotation.y = stance.yaw;
      root.updateWorldMatrix(true, true);
      leftBase.copy(left.quaternion); rightBase.copy(right.quaternion);
      turnFoot(left, stance.left); turnFoot(right, stance.right);
      root.updateWorldMatrix(true, true);
    },
    read() {
      return { left: left.getWorldPosition(new THREE.Vector3()).toArray(), right: right.getWorldPosition(new THREE.Vector3()).toArray(), leftRotation: left.getWorldQuaternion(new THREE.Quaternion()).toArray(), rightRotation: right.getWorldQuaternion(new THREE.Quaternion()).toArray() };
    },
  };
}
