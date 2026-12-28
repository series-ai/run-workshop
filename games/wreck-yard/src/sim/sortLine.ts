import { meters, metersPerSecond, radiansPerSecond, vec3 } from '@series-inc/rundot-syncplay/physics/3d';
import { makeVoxelBox } from 'voxel-kit';
import { DT, FLOOR_Y, VOXEL_SIZE } from './constants';
import { FEED_RACK, GATE_ANGLE, GATE_DOWN, GATE_UP, SORT_GATE, SORT_NEXT, type SortLane } from './sortLineSite';
import { clamp, IDENTITY_QUAT } from './math';
import { addPhysicsBodies, physicsBodyHandle, WORLD_FILTER, type OpenYardPhysicsWorld } from './physics';
import type { Spawn } from './presets';
import { PROP_COLOR } from './props';
import type { YardBody } from './state';

export interface SortState { readonly lane: SortLane; readonly moving: boolean }
export const INITIAL_SORT: SortState = { lane: 'open', moving: false };

export function sortSpawns(): Spawn[] {
  const dims = { x: 7, y: 7, z: 7 };
  const crate = makeVoxelBox(dims, { x: 0, y: 0, z: 0 }, { x: 6, y: 6, z: 6 }, PROP_COLOR.teal);
  const barrel = new Uint8Array(dims.x * dims.y * dims.z);
  for (let z = 0; z < dims.z; z++) for (let y = 0; y < dims.y; y++) for (let x = 0; x < dims.x; x++) {
    if ((x - 3) ** 2 + (z - 3) ** 2 <= 12) barrel[x + dims.x * (y + dims.y * z)] = y === 1 || y === 5 ? PROP_COLOR.ink : PROP_COLOR.mustard;
  }
  return [
    { id: 'sort-crate', label: 'Sort Line Crate', voxels: crate, material: 'wood' as const },
    { id: 'sort-barrel', label: 'Sort Line Barrel', voxels: barrel, material: 'steel' as const },
  ].map((piece, index) => ({
    body: { ...piece, dims, motion: 'dynamic', buoyancy: 0.2, anchorFaces: [], impactCooldownUntil: 0, heat: null },
    position: [FEED_RACK.center[0] + (index === 0 ? -0.45 : 0.45), FLOOR_Y + FEED_RACK.size[1] + dims.y * VOXEL_SIZE / 2 + 0.02, FEED_RACK.center[2]],
    rotation: IDENTITY_QUAT,
  }));
}

export function installSort(physics: OpenYardPhysicsWorld): void {
  const [x, y, z] = SORT_GATE.size;
  addPhysicsBodies(physics, [{ id: SORT_GATE.id, body: {
    kind: 'kinematic', material: 'steel', position: vec3(meters, SORT_GATE.x, GATE_UP, SORT_GATE.z),
    shape: { type: 'box', halfX: meters(x / 2), halfY: meters(y / 2), halfZ: meters(z / 2) }, filter: WORLD_FILTER,
  } }]);
}

export function pressSort(_physics: OpenYardPhysicsWorld, _bodies: readonly YardBody[], state: SortState, _frame: number): SortState {
  return { lane: SORT_NEXT[state.lane], moving: true };
}

/** The solver moves the gate during the step, so it can push items as it turns. */
export function stepSort(physics: OpenYardPhysicsWorld, _bodies: readonly YardBody[], state: SortState, _frame: number): SortState {
  if (!state.moving) return state;
  const world = physics.world;
  const gate = physicsBodyHandle(physics, SORT_GATE.id);
  const motion = world.readMotion(gate);
  const yError = (state.lane === 'open' ? GATE_UP : GATE_DOWN) - motion.position.y;
  const q = motion.orientation;
  const yaw = Math.atan2(2 * (q.w * q.y + q.x * q.z), 1 - 2 * (q.y * q.y + q.z * q.z));
  const yawError = GATE_ANGLE[state.lane] - yaw;
  const speed = Math.abs(yError) < 1e-4 ? 0 : clamp(yError / DT, -2.8, 2.8);
  const turn = Math.abs(yawError) < 1e-4 ? 0 : clamp(yawError / DT, -2.5, 2.5);
  world.setLinearVelocity(gate, vec3(metersPerSecond, 0, speed, 0));
  world.setAngularVelocity(gate, vec3(radiansPerSecond, 0, turn, 0));
  return speed === 0 && turn === 0 ? { lane: state.lane, moving: false } : state;
}
