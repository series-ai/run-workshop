import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { FLOOR_Y, PLAYER_RADIUS } from '../sim/constants';
import { ROBOT_SLOTS } from './avatars/robotSlots';
import { avatarFootY } from './PlayerAvatars';
import type { PlayerRenderPose } from './presentation';
import { toolMuzzleAndAim } from './toolMuzzle';

describe('PlayerAvatars grounding', () => {
  it('places a standing robot root directly on FLOOR_Y instead of floating by PLAYER_RADIUS', () => {
    const standingSimY = FLOOR_Y + PLAYER_RADIUS;
    expect(avatarFootY(standingSimY)).toBeCloseTo(FLOOR_Y, 6);
  });

  it('aligns third-person tool muzzle height with the grounded robot hand', () => {
    const camera = new THREE.PerspectiveCamera();
    const muzzle = new THREE.Vector3();
    const aim = new THREE.Vector3();
    const scratch = { right: new THREE.Vector3(), up: new THREE.Vector3() };

    for (let slot = 0; slot < ROBOT_SLOTS.length; slot += 1) {
      const player: PlayerRenderPose = {
        slot,
        position: [0, FLOOR_Y + PLAYER_RADIUS, 0],
        yaw: 0,
        pitch: 0,
        fuel: 1,
        activeTool: 'torch',
        jetpackActive: false,
        grabbing: null,
        ridingVehicle: false,
        feedback: null,
        grounded: true,
      };
      toolMuzzleAndAim(player, false, camera, muzzle, aim, scratch, 'torch');
      expect(muzzle.y).toBeCloseTo(FLOOR_Y + ROBOT_SLOTS[slot]!.toolGrip[1], 6);
    }
  });
});
