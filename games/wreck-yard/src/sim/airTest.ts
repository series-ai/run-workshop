import { meters, metersPerSecond, vec3 } from '@series-inc/rundot-syncplay/physics/3d';
import { makeVoxelSphere, type VoxelDims } from 'voxel-kit';
import { DT, VOXEL_SIZE } from './constants';
import { AIR_TEST } from './airTestSite';
import { clamp } from './math';
import { physicsBodyById, voxelStats, type OpenYardPhysicsWorld } from './physics';
import type { Spawn } from './presets';
import type { YardBody } from './state';

export interface FanState {
  readonly mode: 'off' | 'low' | 'high';
  readonly passes: number;
  readonly ballAbove: boolean;
}

export const INITIAL_FAN: FanState = { mode: 'off', passes: 0, ballAbove: false };
const WIND_SPEED: Readonly<Record<FanState['mode'], number>> = { off: 0, low: 3.9, high: 8.7 };
const BODY_LIMIT = 12;
/** The largest sideways headwind (m/s) that the column puts on a moving body. */
const SIDE_DRAG_SPEED = 0.25;
/** Air density (kg/m^3) used by Syncplay's applyBodyWind (windForce3). */
const AIR_DENSITY = 1.225;
/** Max wind acceleration (m/s^2) and explicit-Euler per-tick damping share so light voxel compounds never oscillate. */
const MAX_WIND_ACCEL = 35;
const WIND_EULER_DAMPING_LIMIT = 0.55;
const NEXT_MODE: Readonly<Record<FanState['mode'], FanState['mode']>> = { off: 'low', low: 'high', high: 'off' };

/**
 * Estimates effective wind-catching area across a body's collider leaves (accounting for multi-box
 * voxel compounds whose stacked boxes sum drag across internal layers) and returns an explicit-Euler-safe
 * `maxSpeed` for `applyBodyWind`.
 */
function stableWindMaxSpeed(body: YardBody, mass: number): number {
  const sx = body.dims.x * VOXEL_SIZE;
  const sy = body.dims.y * VOXEL_SIZE;
  const sz = body.dims.z * VOXEL_SIZE;
  const boxFace = Math.max(sx * sy, sy * sz, sz * sx, 0.01);
  const fullBox = voxelStats(body.voxels).occupiedCount === body.voxels.length;
  const layerFactor = fullBox ? 1 : 2;
  const effectiveArea = boxFace * layerFactor;
  const dragCoeff = (0.5 * AIR_DENSITY * effectiveArea * DT) / Math.max(mass, 1e-4);
  const stabilityCap = WIND_EULER_DAMPING_LIMIT / dragCoeff;
  const accelCap = Math.sqrt((MAX_WIND_ACCEL * DT) / dragCoeff);
  return clamp(Math.min(10, stabilityCap, accelCap), 0.8, 10);
}

export function pressFan(state: FanState): FanState {
  return { ...state, mode: NEXT_MODE[state.mode] };
}

function sample(id: string, label: string, material: YardBody['material'], dims: VoxelDims, voxels: Uint8Array, buoyancy: number, offset: readonly [number, number]): Spawn {
  return {
    body: { id, label, material, dims, voxels, buoyancy, motion: 'dynamic', anchorFaces: [], impactCooldownUntil: 0, heat: null },
    position: [AIR_TEST.x + offset[0], AIR_TEST.grilleY + dims.y * VOXEL_SIZE / 2 + 0.02, AIR_TEST.z + offset[1]],
    rotation: [0, 0, 0, 1],
  };
}

export function fanSpawns(): Spawn[] {
  const ball = { x: 8, y: 8, z: 8 };
  const panel = { x: 10, y: 2, z: 8 };
  const steel = { x: 9, y: 16, z: 9 };
  return [
    sample(AIR_TEST.ballId, 'Foam Test Ball', 'rubber', ball, makeVoxelSphere(ball, 3.6, 5), 1, [0, -0.15]),
    sample('air-test-panel', 'Wind Test Panel', 'wood', panel, new Uint8Array(panel.x * panel.y * panel.z).fill(6), 0.5, [-0.84, -0.38]),
    sample(AIR_TEST.blockId, 'Steel Test Weight', 'steel', steel, new Uint8Array(steel.x * steel.y * steel.z).fill(4), 0, [0.68, 0.74]),
  ];
}

const FIELD = {
  x: meters(AIR_TEST.x),
  y: meters(AIR_TEST.grilleY + AIR_TEST.fieldHeight / 2),
  z: meters(AIR_TEST.z),
  shape: { type: 'box', halfX: meters(AIR_TEST.fieldRadius), halfY: meters(AIR_TEST.fieldHeight / 2), halfZ: meters(AIR_TEST.fieldRadius) },
  hitStatics: false,
  hitDynamics: true,
  hitKinematics: false,
  hitSolids: true,
  hitSensors: false,
  hitTriggers: false,
  maxPortalDepth: 0,
} as const;

export function stepFan(physics: OpenYardPhysicsWorld, bodies: readonly YardBody[], state: FanState, _frame: number): FanState {
  if (state.mode === 'off') return state;
  const handled = new Set<string>();
  const hits = physics.world.overlap(FIELD);
  for (const hit of hits) {
    const key = hit.bodyKey;
    if (key === undefined || handled.has(key)) continue;
    const body = bodies.find((entry) => entry.id === key && entry.motion === 'dynamic');
    if (!body) continue;
    const id = physics.bodyIds.get(key);
    if (id === undefined) continue;
    handled.add(key);
    const { position, linearVelocity, mass } = physics.world.readMotion(physics.world.resolveBody(id));
    const dx = position.x - AIR_TEST.x;
    const dz = position.z - AIR_TEST.z;
    const radial = Math.hypot(dx, dz) / AIR_TEST.fieldRadius;
    const height = Math.max(0, position.y - AIR_TEST.grilleY) / AIR_TEST.fieldHeight;
    // Air speed decreases at the top and at the edge of the column.
    const edge = clamp((1 - radial) * 4, 0, 1);
    const speed = WIND_SPEED[state.mode] * edge * clamp(1 - 0.55 * radial * radial, 0, 1) * clamp(1 - height * height, 0, 1);
    if (speed > 0) {
      // The SDK drags a body toward the wind velocity. A sideways headwind above SIDE_DRAG_SPEED
      // would stop a body shot through the column, so the air moves sideways with the body beyond it.
      // A slow drift keeps its full drag, which holds a hovering body in the column.
      const sideways = Math.hypot(linearVelocity.x, linearVelocity.z);
      const carried = sideways > SIDE_DRAG_SPEED ? (sideways - SIDE_DRAG_SPEED) / sideways : 0;
      const wind = vec3(metersPerSecond, linearVelocity.x * carried - 0.35 * dz, speed, linearVelocity.z * carried + 0.35 * dx);
      physics.world.applyBodyWind(id, { wind, lift: 0.2, maxSpeed: metersPerSecond(stableWindMaxSpeed(body, mass)) });
    }
    if (handled.size >= BODY_LIMIT) break;
  }

  const ball = physicsBodyById(physics, AIR_TEST.ballId);
  const above = ball !== undefined && ball.y >= AIR_TEST.ringY;
  if (above === state.ballAbove) return state;
  const through = above && ball.vy > 0 && Math.hypot(ball.x - AIR_TEST.x, ball.z - AIR_TEST.z) < AIR_TEST.ringRadius;
  return { ...state, ballAbove: above, passes: state.passes + Number(through) };
}
