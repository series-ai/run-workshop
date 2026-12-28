import { makeVoxelSphere } from 'voxel-kit';
import { TICK_RATE } from './constants';
import { DROP_DIMS, DROP_HEIGHT, DROP_LANES, DROP_PAD_SIZE, DROP_REST_Y } from './dropTestSite';
import { IDENTITY_QUAT } from './math';
import { addPhysicsBodies, makePhysicsBody, physicsBodyById, removePhysicsBodies, type OpenYardPhysicsWorld } from './physics';
import type { Spawn } from './presets';
import { PROP_COLOR } from './props';
import type { YardBody } from './state';

type Rebound = { readonly kind: 'falling' }
  | { readonly kind: 'rising'; readonly peak: number }
  | { readonly kind: 'done'; readonly peak: number | null };

export type DropState = { readonly kind: 'ready' }
  | { readonly kind: 'measuring'; readonly startedAt: number; readonly rebounds: readonly [Rebound, Rebound] }
  | { readonly kind: 'result'; readonly peaks: readonly [number | null, number | null] };

const BALL_LABEL = 'Drop Test Ball';
export const INITIAL_DROP: DropState = { kind: 'ready' };

function paintBall(pad: typeof DROP_LANES[number]['material']): Uint8Array {
  const steel = pad === 'steel';
  const base = steel ? PROP_COLOR.orange : PROP_COLOR.teal;
  const stripe = steel ? PROP_COLOR.ink : PROP_COLOR.white;
  return makeVoxelSphere(DROP_DIMS, 4.85, base).map((cell, index) => {
    const axis = steel ? Math.floor(index / DROP_DIMS.x) % DROP_DIMS.y : index % DROP_DIMS.x;
    return cell && (axis === 4 || axis === 5) ? stripe : cell;
  });
}

export function dropSpawns(): Spawn[] {
  return DROP_LANES.map(({ id, material, x, z }) => ({
    body: { id, label: BALL_LABEL, dims: DROP_DIMS, voxels: paintBall(material), material: 'steel', motion: 'dynamic', buoyancy: 0.1,
      anchorFaces: [], impactCooldownUntil: 0, heat: null },
    position: [x, DROP_REST_Y + 0.01, z], rotation: IDENTITY_QUAT,
  }));
}

/** Reset both balls to the same height and let the solver drop them. */
export function pressDrop(physics: OpenYardPhysicsWorld, bodies: readonly YardBody[], _state: DropState, frame: number): {
  state: DropState;
  bodies: YardBody[];
  replacedIds: ReadonlySet<string>;
} {
  const replacedIds = new Set(bodies.filter((body) => body.label === BALL_LABEL).map((body) => body.id));
  const fresh = dropSpawns();
  const released = fresh.map(({ body, rotation, position: [x, , z] }) => makePhysicsBody(body, {
    position: [x, DROP_REST_Y + DROP_HEIGHT, z], rotation, linearVelocity: [0, 0, 0], angularVelocity: [0, 0, 0],
  }));
  if (replacedIds.size > 0) removePhysicsBodies(physics, [...replacedIds]);
  addPhysicsBodies(physics, released);
  return {
    state: { kind: 'measuring', startedAt: frame, rebounds: [{ kind: 'falling' }, { kind: 'falling' }] },
    bodies: [...bodies.filter((body) => !replacedIds.has(body.id)), ...fresh.map(({ body }) => body)],
    replacedIds,
  };
}

function observeRebound(physics: OpenYardPhysicsWorld, lane: typeof DROP_LANES[number], sample: Rebound, timedOut: boolean): Rebound {
  if (sample.kind === 'done') return sample;
  const ball = physicsBodyById(physics, lane.id);
  if (!ball || Math.hypot(ball.x - lane.x, ball.z - lane.z) > DROP_PAD_SIZE * 0.5) return { kind: 'done', peak: null };
  const height = Math.max(0, ball.y - DROP_REST_Y);
  if (sample.kind === 'rising') {
    const peak = Math.max(sample.peak, height);
    if (ball.vy <= 0 || timedOut) return { kind: 'done', peak };
    return { kind: 'rising', peak };
  }
  if (timedOut) return { kind: 'done', peak: null };
  if (ball.vy > 0 && height < DROP_HEIGHT * 0.5) return { kind: 'rising', peak: height };
  if (height < 0.018 && Math.abs(ball.vy) < 0.0002) return { kind: 'done', peak: 0 };
  return sample;
}

export function stepDrop(physics: OpenYardPhysicsWorld, _bodies: readonly YardBody[], state: DropState, frame: number): DropState {
  if (state.kind !== 'measuring') return state;
  const timedOut = frame - state.startedAt >= 4 * TICK_RATE;
  const steel = observeRebound(physics, DROP_LANES[0], state.rebounds[0], timedOut);
  const rubber = observeRebound(physics, DROP_LANES[1], state.rebounds[1], timedOut);
  if (steel.kind === 'done' && rubber.kind === 'done') return { kind: 'result', peaks: [steel.peak, rubber.peak] };
  if (steel === state.rebounds[0] && rubber === state.rebounds[1]) return state;
  return { ...state, rebounds: [steel, rubber] };
}
