import {
  kilograms, meters, metersPerSecond, newtonMeters, newtons, orientationHoldTorque3D, perSecond, radiansPerSecond, vec3,
  type PhysicsBodyHandle3D, type PhysicsJointId3D,
} from '@series-inc/rundot-syncplay/physics/3d';
import { FLOOR_Y, TICK_RATE, VOXEL_SIZE } from './constants';
import { clamp, IDENTITY_QUAT } from './math';
import { addPhysicsBodies, physicsBodyHandle, WORLD_FILTER, type OpenYardPhysicsWorld } from './physics';
import type { Spawn } from './presets';
import type { YardBody } from './state';

import { BIN_X, CRANE, MAGNET_HALF_HEIGHT, MAGNET_RADIUS, PICKUP_X, RAIL_Y, TRACK_Z } from './scrapCraneSite';

const ROPE_LENGTH = 1.15;
/** Minimum cable length so the rope goes slack over tall loads instead of jamming the magnet sideways. */
const MIN_ROPE_LENGTH = 0.15;
const PARK_Y = FLOOR_Y + 0.62 + MAGNET_HALF_HEIGHT + ROPE_LENGTH;
const TRAVEL_Y = RAIL_Y - 0.28;
const MAX_LOAD_KG = 3;
const MAX_MOVE_M_PER_S = 2.75;
/** Small gap below the magnet face so the welded load sits flush without fighting contact resolution. */
const MAGNET_LATCH_CLEARANCE = 0.008;
/** Maximum radial offset from the magnet center where a latched load attaches on the bottom face. */
const MAX_FACE_ATTACH_RADIUS = MAGNET_RADIUS * 0.85;
/** Deterministic sample offsets across the magnet face (center + inner ring + outer ring). */
const MAGNET_RAY_OFFSETS: readonly (readonly [number, number])[] = [
  [0, 0],
  ...Array.from({ length: 6 }, (_, i) => {
    const a = (i * Math.PI * 2) / 6;
    return [Math.cos(a) * MAGNET_RADIUS * 0.5, Math.sin(a) * MAGNET_RADIUS * 0.5] as const;
  }),
  ...Array.from({ length: 8 }, (_, i) => {
    const a = (i * Math.PI * 2) / 8;
    return [Math.cos(a) * MAGNET_RADIUS * 0.95, Math.sin(a) * MAGNET_RADIUS * 0.95] as const;
  }),
];
/** Additional sample ring around the pickup center in case the magnet is swinging or nudged aside. */
const PICKUP_ZONE_OFFSETS: readonly (readonly [number, number])[] = [
  [0, 0],
  ...Array.from({ length: 8 }, (_, i) => {
    const a = (i * Math.PI * 2) / 8;
    return [Math.cos(a) * 0.56, Math.sin(a) * 0.56] as const;
  }),
];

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
    minLength: meters(MIN_ROPE_LENGTH), maxLength: meters(ROPE_LENGTH),
    restLength: meters(ROPE_LENGTH),
  }));
}

function stabilizeUnloadedMagnet(physics: OpenYardPhysicsWorld): void {
  const { world } = physics;
  const magnet = physicsBodyHandle(physics, CRANE.magnetId);
  const motion = world.readMotion(magnet);
  const hold = orientationHoldTorque3D(
    motion.orientation,
    motion.angularVelocity,
    { x: 0, y: 0, z: 0, w: 1 },
    { stiffness: 6, damping: perSecond(1.8), maxTorque: newtonMeters(12) },
  );
  const spin = Math.hypot(motion.angularVelocity.x, motion.angularVelocity.y, motion.angularVelocity.z);
  if (hold.angle < 0.02 && spin < 0.02) return;
  world.applyForce(magnet, vec3(newtons, 0, 0, 0), hold.torque);
}

function latch(physics: OpenYardPhysicsWorld, metal: readonly YardBody[], magnet: PhysicsBodyHandle3D): CraneCargo | null {
  const { world } = physics;
  const anchor = physicsBodyHandle(physics, CRANE.anchorId);
  const anchorPos = world.readMotion(anchor).position;
  const motion = world.readMotion(magnet);
  const { position, orientation } = motion;
  // Cast from above tall loads down to the floor so thin plates and tall drums are both hit on their top surface.
  const rayStartY = Math.max(position.y, Math.min(anchorPos.y - 0.05, FLOOR_Y + 1.65));
  const maxDistance = meters(Math.max(MAGNET_HALF_HEIGHT + 0.25, rayStartY - FLOOR_Y + 0.05));
  const byId = new Map(metal.map((body) => [body.id, body]));

  type Candidate = {
    readonly cargo: YardBody;
    readonly bodyB: PhysicsBodyHandle3D;
    readonly point: NonNullable<ReturnType<typeof world.castRayClosest>>['point'];
    readonly distSq: number;
  };
  let best: Candidate | null = null;

  const probe = (x: number, z: number): Candidate | null => {
    const hit = world.castRayClosest({
      x: meters(x), y: meters(rayStartY), z: meters(z), dx: 0, dy: -1, dz: 0,
      maxDistance, excludeBody: magnet,
      filter: { maskBits: WORLD_FILTER.categoryBits }, hitTriggers: false, hitSensors: false, maxPortalDepth: 0,
    });
    if (!hit?.bodyKey) return null;
    const cargo = byId.get(hit.bodyKey);
    if (!cargo || cargo.material !== 'steel' || cargo.motion !== 'dynamic') return null;
    const bodyB = physicsBodyHandle(physics, cargo.id);
    if (world.readBody(bodyB).mass > MAX_LOAD_KG) return null;
    const dx = hit.point.x - position.x;
    const dz = hit.point.z - position.z;
    return { cargo, bodyB, point: hit.point, distSq: dx * dx + dz * dz };
  };

  const pickBetter = (current: Candidate | null, next: Candidate | null): Candidate | null => {
    if (!next) return current;
    if (!current) return next;
    if (next.distSq < current.distSq - 1e-6) return next;
    if (Math.abs(next.distSq - current.distSq) <= 1e-6) {
      if (next.point.y > current.point.y + 1e-6) return next;
      if (Math.abs(next.point.y - current.point.y) <= 1e-6 && next.cargo.id < current.cargo.id) return next;
    }
    return current;
  };

  for (const [ox, oz] of MAGNET_RAY_OFFSETS) best = pickBetter(best, probe(position.x + ox, position.z + oz));
  if (!best) {
    for (const [ox, oz] of PICKUP_ZONE_OFFSETS) best = pickBetter(best, probe(PICKUP_X + ox, TRACK_Z + oz));
  }
  if (!best) return null;

  const { cargo, bodyB, point } = best;
  const minMagnetY = point.y + MAGNET_HALF_HEIGHT + MAGNET_LATCH_CLEARANCE;
  const upY = 1 - 2 * (orientation.x * orientation.x + orientation.z * orientation.z);
  const needsLevelOrLift = upY < 0.98 || position.y < minMagnetY;
  if (needsLevelOrLift) {
    const targetY = Math.min(anchorPos.y - MIN_ROPE_LENGTH - MAGNET_HALF_HEIGHT, Math.max(position.y, minMagnetY));
    world.setBodyTransform(magnet, {
      position: vec3(meters, position.x, targetY, position.z),
      orientation: { x: 0, y: 0, z: 0, w: 1 },
    });
    world.setAngularVelocity(magnet, vec3(radiansPerSecond, 0, 0, 0));
  }
  const localHit = world.readBodyLocalPoint(magnet, point);
  const radial = Math.hypot(localHit.x, localHit.z);
  const scale = radial > MAX_FACE_ATTACH_RADIUS ? MAX_FACE_ATTACH_RADIUS / radial : 1;
  const anchorA = vec3(meters, localHit.x * scale, -MAGNET_HALF_HEIGHT - MAGNET_LATCH_CLEARANCE, localHit.z * scale);
  const anchorB = world.readBodyLocalPoint(bodyB, point);
  world.wakeBody(magnet);
  world.wakeBody(bodyB);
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
  const magnet = physicsBodyHandle(physics, CRANE.magnetId);
  const joint = cargoJoint(physics, cargo);
  if (joint) physics.world.edit((edit) => edit.removeJoint(joint));
  physics.world.wakeBody(magnet);
  if (physics.bodyIds.has(cargo.name)) physics.world.wakeBody(physicsBodyHandle(physics, cargo.name));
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
      stabilizeUnloadedMagnet(physics);
      return moveAnchor(physics, PICKUP_X, TRAVEL_Y) ? { phase: 'lowering' } : state;
    case 'lowering':
      stabilizeUnloadedMagnet(physics);
      return moveAnchor(physics, PICKUP_X, PARK_Y) ? INITIAL_CRANE : state;
    case 'pickup':
    case 'no-metal':
      stabilizeUnloadedMagnet(physics);
      return state;
    case 'release':
      return state;
  }
}
