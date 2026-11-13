import type { AcceptedActorOffsets } from '../world/trafficNeighborhood';
interface CorridorActor {
  readonly id: number;
  readonly startTick: number;
  readonly targetX: number;
  readonly targetY: number;
  readonly targetZ: number;
  readonly x: number;
  readonly y: number;
  readonly z: number;
}
/** Build canonical actor offsets without reading or querying the forecast. */
export function acceptedEvasionCorridors(actors: readonly CorridorActor[], tick: number, steps: 1 | 138, buffers: readonly Float64Array[], sample: (timeS: number, out: {
  p: number;
  v: number;
  a: number;
}) => void): AcceptedActorOffsets[] {
  const result: AcceptedActorOffsets[] = [];
  const pulse = { p: 0, v: 0, a: 0 };
  for (let row = 0; row < actors.length; row++) {
    const actor = actors[row]!, offsets = buffers[row]!;
    for (let point = 0; point <= steps; point++) {
      sample((tick - 1 - actor.startTick + point) / 30, pulse);
      offsets[point * 3] = actor.targetX * pulse.p;
      offsets[point * 3 + 1] = actor.targetY * pulse.p;
      offsets[point * 3 + 2] = actor.targetZ * pulse.p;
    }
    result.push({ id: actor.id, offsets, position: actor, remainingSteps: Math.max(0, actor.startTick + 138 - (tick - 1)) });
  }
  return result;
}
