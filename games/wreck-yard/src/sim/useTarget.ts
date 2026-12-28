import { restackWithinReach } from './attractions';
import { withinBuggyMountRange } from './constants';
import { buttonResetLeft, buttonWithinReach, type ButtonId } from './contraptions';
import type { Vec3 } from './math';
import { ROAD } from './roadCourse';
import type { ContraptionState, PlayerState } from './state';

export type UseTarget =
  | { readonly kind: 'button'; readonly id: ButtonId }
  | { readonly kind: 'buggy' }
  | { readonly kind: 'exit-buggy' }
  | { readonly kind: 'restack' };

/** Select the object that will receive the next Use action. */
export function resolveUseTarget(
  player: PlayerState,
  players: readonly PlayerState[],
  buggyPosition: Vec3 | undefined,
  contraptions: ContraptionState,
  frame: number,
): UseTarget | null {
  if (!player.active) return null;
  if (player.ridingVehicle) return buggyPosition ? { kind: 'exit-buggy' } : null;
  const position: Vec3 = [player.x, player.y, player.z];
  if (restackWithinReach(position)) return { kind: 'restack' };
  const button = buttonWithinReach(position);
  if (button) return buttonResetLeft(button, contraptions, frame) > 0 ? null : { kind: 'button', id: button };
  if (!buggyPosition || !withinBuggyMountRange(position, buggyPosition)
    || frame - contraptions.roadCourse.resetFrame < ROAD.releaseTick) return null;
  const occupied = players.some((other) => other.active && other.slot !== player.slot && other.ridingVehicle);
  return occupied ? null : { kind: 'buggy' };
}
