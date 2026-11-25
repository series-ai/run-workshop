import {
  kilograms, meters, metersPerSecond, perSecond, vec3, type PhysicsBodyHandle3D, type PhysicsJointId3D,
} from '@series-inc/rundot-syncplay/physics/3d';
import { FLOOR_Y, TICK_RATE, VOXEL_SIZE } from './constants';
import { clamp, IDENTITY_QUAT } from './math';
import { addPhysicsBodies, physicsBodyHandle, WORLD_FILTER, type OpenYardPhysicsWorld } from './physics';
import type { Spawn } from './presets';
import type { YardBody } from './state';

import { BIN_X, CRANE, MAGNET_HALF_HEIGHT, MAGNET_RADIUS, PICKUP_X, RAIL_Y, TRACK_Z } from './scrapCraneSite';

const ROPE_LENGTH = 1.15;
const PARK_Y = FLOOR_Y + 0.62 + MAGNET_HALF_HEIGHT + ROPE_LENGTH;
const TRAVEL_Y = RAIL_Y - 0.28;
const MAX_LOAD_KG = 3;
const MAX_MOVE_M_PER_S = 2.75;
/** Small gap below the magnet face so the welded load sits flush without fighting contact resolution. */
const MAGNET_LATCH_CLEARANCE = 0.008;

type CraneCargo = {
  readonly name: string;
  readonly jointId: PhysicsJointId3D;
};

export type CraneState =
  | { readonly phase: 'pickup' | 'no-metal' | 'returning' | 'lowering' }
  | { readonly phase: 'hoisting' | 'traversing' | 'release'; readonly cargo: CraneCargo };

export const INITIAL_CRANE: CraneState = { phase: 'pickup' };

export function craneSpawns(): Spawn[] {
  function scrap(
    id: string, material: 'wood' | 'steel', size: [number, number, number], x: number, z: number, color: number,
  ): Spawn {
    const [sx, sy, sz] = size;
    const voxels = new Uint8Array(sx * sy * sz).fill(color);
    return {
      body: {
        id, label: material === 'wood' ? 'Wood Sample' : 'Crane Scrap', material, motion: 'dynamic',
        dims: { x: sx, y: sy, z: sz }, voxels, buoyancy: material === 'wood' ? 0.5 : 0.08,
        anchorFaces: [], impactCooldownUntil: 0, heat: null,
      },
      position: [x, FLOOR_Y + sy * VOXEL_SIZE / 2 + 0.01, z],
      rotation: IDENTITY_QUAT,
    };
  }
  return [
    scrap('crane-scrap-beam', 'steel', [6, 5, 27], PICKUP_X, TRACK_Z + 0.54, 4),
    scrap('crane-scrap-block', 'steel', [10, 5, 9], PICKUP_X, TRACK_Z - 1.2, 5),
    scrap('crane-wood-sample', 'wood', [9, 5, 9], PICKUP_X + 0.95, TRACK_Z + 0.45, 2),
  ];
}

export function installCrane(physics: OpenYardPhysicsWorld): void {
  addPhysicsBodies(physics, [
    { id: CRANE.anchorId, body: {
      kind: 'kinematic', position: vec3(meters, PICKUP_X, PARK_Y, TRACK_Z), material: 'steel',
      shape: { type: 'sphere', radius: meters(0.025) }, sensor: true,
      filter: { categoryBits: 1n, maskBits: 0n },
    } },
    { id: CRANE.magnetId, body: {
      kind: 'dynamic', position: vec3(meters, PICKUP_X, PARK_Y - ROPE_LENGTH - MAGNET_HALF_HEIGHT, TRACK_Z), material: 'steel',
      shape: { type: 'cylinder', radius: meters(MAGNET_RADIUS), halfHeight: meters(MAGNET_HALF_HEIGHT) },
      mass: kilograms(1.4), linearDamping: perSecond(0.95), angularDamping: perSecond(1.25), filter: WORLD_FILTER,
    } },
  ]);
  const bodyA = physicsBodyHandle(physics, CRANE.anchorId);
  const bodyB = physicsBodyHandle(physics, CRANE.magnetId);
  physics.world.edit((edit) => edit.createJoint({
    type: 'distance', bodyA, bodyB,
    anchorB: vec3(meters, 0, MAGNET_HALF_HEIGHT, 0),
    minLength: meters(ROPE_LENGTH), maxLength: meters(ROPE_LENGTH),
    restLength: meters(ROPE_LENGTH),
  }));
}

function latch(physics: OpenYardPhysicsWorld, metal: readonly YardBody[], magnet: PhysicsBodyHandle3D): CraneCargo | null {
  const { world } = physics;
  const { position } = world.readMotion(magnet);
  const hit = world.castRayClosest({
    x: position.x, y: position.y, z: position.z, dx: 0, dy: -1, dz: 0,
    maxDistance: meters(MAGNET_HALF_HEIGHT + 0.23), excludeBody: magnet,
    filter: { maskBits: WORLD_FILTER.categoryBits }, hitTriggers: false, hitSensors: false, maxPortalDepth: 0,
  });
  const cargo = metal.find((body) => body.id === hit?.bodyKey);
  if (!hit || !cargo || cargo.material !== 'steel' || cargo.motion !== 'dynamic') return null;
  const bodyB = physicsBodyHandle(physics, cargo.id);
  if (world.readBody(bodyB).mass > MAX_LOAD_KG) return null;
  const localHit = world.readBodyLocalPoint(magnet, hit.point);
  const anchorA = vec3(meters, localHit.x, -MAGNET_HALF_HEIGHT - MAGNET_LATCH_CLEARANCE, localHit.z);
  const anchorB = world.readBodyLocalPoint(bodyB, hit.point);
  const joint = world.edit((edit) => edit.createJoint({
    type: 'weld', bodyA: magnet, bodyB, anchorA, anchorB, collideConnected: true,
  })).created;
  return { name: cargo.id, jointId: joint.id };
}

function cargoJoint(physics: OpenYardPhysicsWorld, cargo: CraneCargo) {
  const magnet = physicsBodyHandle(physics, CRANE.magnetId);
  return physics.world.readBodyJoints(magnet).find((entry) => entry.id === cargo.jointId);
}

function release(physics: OpenYardPhysicsWorld, cargo: CraneCargo): void {
  const joint = cargoJoint(physics, cargo);
  if (joint) physics.world.edit((edit) => edit.removeJoint(joint));
}

export function pressCrane(physics: OpenYardPhysicsWorld, bodies: readonly YardBody[], state: CraneState, _frame: number): CraneState {
  switch (state.phase) {
    case 'pickup':
    case 'no-metal': {
      const cargo = latch(physics, bodies, physicsBodyHandle(physics, CRANE.magnetId));
      return cargo ? { phase: 'hoisting', cargo } : { phase: 'no-metal' };
    }
    case 'release':
      release(physics, state.cargo);
      return { phase: 'returning' };
    case 'hoisting':
    case 'traversing':
    case 'returning':
    case 'lowering':
      return state;
  }
}

function moveAnchor(physics: OpenYardPhysicsWorld, x: number, y: number): boolean {
  const { world } = physics;
  const anchor = physicsBodyHandle(physics, CRANE.anchorId);
  const { position } = world.readMotion(anchor);
  const dx = (x - position.x) * TICK_RATE;
  const dy = (y - position.y) * TICK_RATE;
  // Stop the carriage before entering the next phase.
  if (Math.abs(dx) < 0.001 && Math.abs(dy) < 0.001) {
    world.setLinearVelocity(anchor, vec3(metersPerSecond, 0, 0, 0));
    return true;
  }
  const speed = MAX_MOVE_M_PER_S;
  world.setLinearVelocity(anchor, vec3(metersPerSecond, clamp(dx, -speed, speed), clamp(dy, -speed, speed), 0));
  return false;
}

export function stepCrane(physics: OpenYardPhysicsWorld, _bodies: readonly YardBody[], state: CraneState, _frame: number): CraneState {
  if ('cargo' in state && !cargoJoint(physics, state.cargo)) return { phase: 'returning' };
  switch (state.phase) {
    case 'hoisting':
      return moveAnchor(physics, PICKUP_X, TRAVEL_Y) ? { phase: 'traversing', cargo: state.cargo } : state;
    case 'traversing':
      return moveAnchor(physics, BIN_X, TRAVEL_Y) ? { phase: 'release', cargo: state.cargo } : state;
    case 'returning':
      return moveAnchor(physics, PICKUP_X, TRAVEL_Y) ? { phase: 'lowering' } : state;
    case 'lowering':
      return moveAnchor(physics, PICKUP_X, PARK_Y) ? INITIAL_CRANE : state;
    case 'pickup':
    case 'no-metal':
    case 'release':
      return state;
  }
}
