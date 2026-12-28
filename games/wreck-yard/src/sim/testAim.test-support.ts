import type { YardRender } from '../render/presentation';
import { PLAYER_EYE_OFFSET } from './constants';
import { ANGLE_SCALE, LOOK_PITCH_LIMIT, type YardInput } from './input';
import { clamp, type Vec3 } from './math';

export function lookAlong([x, y, z]: Vec3): Pick<YardInput, 'yaw' | 'pitch'> {
  const pitch = clamp(Math.atan2(y, Math.hypot(x, z)), -LOOK_PITCH_LIMIT, LOOK_PITCH_LIMIT);
  return {
    yaw: Math.round(Math.atan2(-x, -z) * ANGLE_SCALE),
    pitch: Math.round(pitch * ANGLE_SCALE),
  };
}

export function aimFromPlayer(position: Vec3, target: Vec3): Pick<YardInput, 'yaw' | 'pitch'> {
  return lookAlong([target[0] - position[0], target[1] - position[1] - PLAYER_EYE_OFFSET, target[2] - position[2]]);
}

export function aimAtBody(render: YardRender, bodyId: string): Pick<YardInput, 'yaw' | 'pitch'> {
  const player = render.players.find(({ slot }) => slot === render.localSlot)!;
  return aimFromPlayer(player.position, render.poses.get(bodyId)!.position);
}
