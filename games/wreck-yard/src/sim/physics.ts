import { STORAGE_ELEVATOR_CAR_FIXTURE } from './storageFixtures';
import { ELEVATOR } from './attractions';
import { createReturnsPair } from './returns';
import {
  cookVoxelBody,
  createPhysicsWorld3D,
  createVoxelChunk,
  initPhysics3D,
  kilograms,
  kilogramMetersSquared,
  kilogramsPerCubicMeter,
  meters,
  metersPerSecond,
  metersPerSecondSquared,
  perSecond,
  radiansPerSecond,
  vec3,
  type PhysicsBody3D,
  type PhysicsBodyHandle3D,
  type PhysicsBodyId3D,
  type PhysicsNamedBodyInput3D,
  type PhysicsFragmentInput3D,
  type PhysicsFragmentizeOptions3D,
  type PhysicsFluidId3D,
  type PhysicsFluidInput3D,
  type PhysicsFluidInteraction3D,
  type PhysicsBodyMotion3D,
  type PhysicsCompoundChild3D,
  type PhysicsShape3D,
  type PhysicsWorld3D,
  type PhysicsLatestOutputs3D,
  type PhysicsCheckpointView3D,
  type PortalStraddler3D,
  type VoxelCompoundShape,
} from '@series-inc/rundot-syncplay/physics/3d';
import type { VoxelDims } from 'voxel-kit';
import {
  ANGULAR_DAMPING,
  BUGGY_WHEEL_LAYOUT,
  GRAVITY,
  HIT_EVENT_THRESHOLD_MPS,
  LINEAR_DAMPING,
  PHYSICS_SUBSTEPS,
  SHELL_PREFIX,
  SHIPPING_CRATE_EDGE_VOXELS,
  TANK,
  TICK_RATE,
  VOXEL_SIZE,
} from './constants';
import { CAGE_CATEGORY, CAGE_PANELS, WHEEL_GUARD_CATEGORY, WORLD_CATEGORY, WORLD_LAYER } from './cage';
import { LIFT_DECK_MATERIAL, PHYSICS_MATERIALS, STACK_CRATE_MATERIAL, type PhysicsMaterialName } from './materials';
import { SHELL_BOXES, shellBoxQuaternion } from './shell';
import type { ShellBox } from './setPieces';
import { clamp, lerp, type Quat, type Vec3 } from './math';
import type { YardBody } from './state';
import { WATER_BOUNDS } from './water';
import { LAVA, LAVA_BOUNDS } from './liquidAssets';
import { ROAD } from './roadCourse';

await initPhysics3D();

export interface BodyPose {
  readonly sleeping?: boolean;
  readonly position: Vec3;
  readonly rotation: Quat;
  /** Meters per tick. */
  readonly linearVelocity: Vec3;
  /** Radians per tick. */
  readonly angularVelocity: Vec3;
}

export interface VoxelStats {
  readonly occupiedCount: number;
}

/**
 * A body for the yard world. It always names a world material (sim/materials.ts),
 * so each contact reports the material of both sides. The type rejects inline
 * friction and restitution.
 */
export interface YardPhysicsBodyInput3D {
  readonly id: string;
  readonly body: PhysicsNamedBodyInput3D & { readonly material: PhysicsMaterialName };
}

export interface YardPhysicsBody3D {
  readonly teleportCounter?: number;
  readonly id: string;
  readonly kind: PhysicsBody3D['kind'];
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly vx: number;
  readonly vy: number;
  readonly vz: number;
  readonly orientation: Readonly<{ x: number; y: number; z: number; w: number }>;
  readonly angularVel: Readonly<{ x: number; y: number; z: number }>;
}

export interface YardFluidInteraction {
  readonly bodyId: string;
  readonly submergedVolume: number;
  readonly totalForce: Readonly<{ x: number; y: number; z: number }>;
  readonly totalTorque: Readonly<{ x: number; y: number; z: number }>;
}

/** Body motion and physics events for one frame. */
export interface YardPhysicsWorldState {
  readonly portalStraddlers?: readonly { readonly bodyId: string; readonly pairId: number; readonly end: 'A' | 'B' }[];
  readonly frame: number;
  readonly bodies: readonly YardPhysicsBody3D[];
  readonly bodyIds: readonly (readonly [string, string])[];
  readonly fluidInteractions?: readonly YardFluidInteraction[];
}

export interface OpenYardPhysicsWorld {
  readonly world: PhysicsWorld3D;
  readonly bodyIds: Map<string, PhysicsBodyId3D>;
  readonly waterFluidId?: PhysicsFluidId3D;
}

interface BodyTopology {
  readonly ids: YardPhysicsWorldState['bodyIds'];
  readonly nativeNames: ReadonlyMap<PhysicsBodyId3D, string>;
}
interface ResolvedTopology {
  readonly entries: readonly (readonly [string, PhysicsBodyId3D])[];
  readonly nativeNames: ReadonlyMap<PhysicsBodyId3D, string>;
}
const bodyTopologies = new WeakMap<OpenYardPhysicsWorld, BodyTopology>();
const resolvedTopologies = new WeakMap<YardPhysicsWorldState['bodyIds'], ResolvedTopology>();

function resolvedTopology(bodyIds: YardPhysicsWorldState['bodyIds']): ResolvedTopology {
  const cached = resolvedTopologies.get(bodyIds);
  if (cached) return cached;
  const entries: (readonly [string, PhysicsBodyId3D])[] = [];
  const nativeNames = new Map<PhysicsBodyId3D, string>();
  for (const [name, rawId] of bodyIds) {
    const id = BigInt(rawId) as PhysicsBodyId3D;
    entries.push([name, id]);
    nativeNames.set(id, name);
  }
  const resolved: ResolvedTopology = { entries, nativeNames };
  resolvedTopologies.set(bodyIds, resolved);
  return resolved;
}

function bodyTopology(open: OpenYardPhysicsWorld): BodyTopology {
  const cached = bodyTopologies.get(open);
  if (cached) return cached;
  const names = [...open.bodyIds.keys()].sort();
  const ids = names.map((name) => [name, open.bodyIds.get(name)!.toString()] as const);
  const entries = names.map((name) => [name, open.bodyIds.get(name)!] as const);
  const nativeNames = new Map(entries.map(([name, id]) => [id, name]));
  resolvedTopologies.set(ids, { entries, nativeNames });
  const topology = { ids, nativeNames };
  bodyTopologies.set(open, topology);
  return topology;
}

/**
 * Logical checkpoint capacity for the runner. Keep its 256 saves and a
 * catch-up batch of up to 240 ticks, two import scratch slots, and one checksum pin.
 * TEMPORARY (Syncplay optimization item 6): the runner will calculate this from its own
 * settings. These numbers copy runner internals, so a runner change can make them wrong.
 */
export const CHECKPOINT_BUDGET = {
  maxLiveCheckpoints: 256 + 240 + 2 + 2,
  maxAdvanceBatch: 240,
  importScratch: 2,
} as const;

export const PHYSICS_CAPACITY = {
  bodies: 2048,
  joints: 256,
  fluids: 8,
  fluidInteractions: 4096,
  checkpoints: CHECKPOINT_BUDGET.maxLiveCheckpoints,
} as const;

export const WATER_FLUID_CONFIG: PhysicsFluidInput3D = {
  bounds: {
    minX: meters(WATER_BOUNDS.min[0]),
    minY: meters(WATER_BOUNDS.min[1]),
    minZ: meters(WATER_BOUNDS.min[2]),
    maxX: meters(WATER_BOUNDS.max[0]),
    maxY: meters(WATER_BOUNDS.max[1]),
    maxZ: meters(WATER_BOUNDS.max[2]),
  },
  surfacePlane: {
    normal: { x: 0, y: 1, z: 0 },
    offset: meters(TANK.surfaceY),
  },
  density: kilogramsPerCubicMeter(1),
  linearDragPerSecond: perSecond(2),
  angularDragPerSecond: perSecond(1),
  flowVelocity: vec3(metersPerSecond, 0, 0, 0),
  layer: WORLD_LAYER,
  mask: 0xffffffff,
};

export const LAVA_FLUID_CONFIG: PhysicsFluidInput3D = {
  ...WATER_FLUID_CONFIG,
  bounds: {
    minX: meters(LAVA_BOUNDS.min[0]), minY: meters(LAVA_BOUNDS.min[1]), minZ: meters(LAVA_BOUNDS.min[2]),
    maxX: meters(LAVA_BOUNDS.max[0]), maxY: meters(LAVA_BOUNDS.max[1]), maxZ: meters(LAVA_BOUNDS.max[2]),
  },
  surfacePlane: { normal: { x: 0, y: 1, z: 0 }, offset: meters(LAVA.surfaceY) },
  // Molten basalt is ~2.7x denser than water and very viscous, so crates, tires, and concrete
  // sit high on top of the surface and melt down into it rather than sinking to the basin floor.
  density: kilogramsPerCubicMeter(2.7),
  linearDragPerSecond: perSecond(14),
  angularDragPerSecond: perSecond(10),
};

const STATS_CACHE = new WeakMap<Uint8Array, VoxelStats>();

export function voxelStats(voxels: Uint8Array, _dims?: VoxelDims): VoxelStats {
  const cached = STATS_CACHE.get(voxels);
  if (cached) return cached;
  let occupiedCount = 0;
  for (let i = 0; i < voxels.length; i += 1) if (voxels[i] !== 0) occupiedCount += 1;
  const stats: VoxelStats = { occupiedCount };
  STATS_CACHE.set(voxels, stats);
  return stats;
}

export function toChunk(voxels: Uint8Array, dims: VoxelDims) {
  const chunk = createVoxelChunk(dims.x, dims.y, dims.z, meters(VOXEL_SIZE));
  chunk.occupancy.set(voxels);
  return chunk;
}

/**
 * Each side of a storage crate's box collider, in x and z, is this much shorter than the drawn crate
 * (0.025 m, so a 0.05 m gap between columns). Storage crates stand edge to edge. Box3D wakes a whole
 * island of touching bodies, so with no gap one torch cut wakes all 400 crates. A 0.02 m inset left
 * 140 crates awake after the torch. 0.025 m lets the bay sleep again. The y extent is not inset, so the
 * tiers still rest on each other. The render mesh keeps its full size.
 */
export const STORAGE_COLLIDER_SIDE_INSET = 0.025;
/**
 * The buggy's center of mass sits this far (m) below the cooked voxel tub center
 * of mass (which is already at -0.43 m from the solid belly pan), placing it near
 * the underside of the belly pan (-0.81 m) instead of dangling far below the chassis.
 * Keeping it inside the chassis/suspension envelope avoids inverted-pendulum body
 * lurch on turn-in while still preventing wheelies and nose-dives.
 */
export const BUGGY_CENTER_OF_MASS_DROP = 0.38;
/**
 * The cooked voxel inertia covers only the narrow central tub; the four wheels and
 * hubs sit outside at x = ±0.84 m. Scaling roll inertia (zz) reflects that outboard
 * track mass so turn-in rolls smoothly instead of snapping laterally.
 */
export const BUGGY_ROLL_INERTIA_SCALE = 2.2;

function originOffset(dims: VoxelDims) {
  return vec3(meters, -(dims.x - 1) * 0.5 * VOXEL_SIZE, -(dims.y - 1) * 0.5 * VOXEL_SIZE, -(dims.z - 1) * 0.5 * VOXEL_SIZE);
}

export function cookCenteredCollider(voxels: Uint8Array, dims: VoxelDims): VoxelCompoundShape {
  const cooked = cookVoxelBody(toChunk(voxels, dims), kilograms(1), { originOffset: originOffset(dims) });
  if (cooked.status !== 0) throw new Error('WRECK_YARD_VOXEL_BODY_EMPTY');
  return cooked.body.shape;
}

export function halfExtents(dims: VoxelDims): Vec3 {
  return [dims.x * VOXEL_SIZE * 0.5, dims.y * VOXEL_SIZE * 0.5, dims.z * VOXEL_SIZE * 0.5];
}

export function bodyMass(body: YardBody): number {
  const { occupiedCount } = voxelStats(body.voxels, body.dims);
  const densityScale = lerp(1.5, 0.45, Math.sqrt(clamp(body.buoyancy, 0, 1)));
  return Math.max(0.001, occupiedCount * VOXEL_SIZE * VOXEL_SIZE * VOXEL_SIZE * densityScale);
}

/**
 * Damping rates (1/s) of a whole loose tire. It keeps 0.995 of its speed and 0.99 of its
 * spin each tick (constants.ts gives the rule). Other bodies keep less (LINEAR_DAMPING and
 * ANGULAR_DAMPING), so a tire rolls farther.
 */
export const TIRE_DAMPING = { linear: 0.150471, angular: 0.301889 } as const;

/** The linear damping rate (1/s) that a body has when nothing (a catapult launch) changes it. */
export function bodyLinearDamping(body: YardBody): number {
  return body.collider === 'cylinder' ? TIRE_DAMPING.linear : LINEAR_DAMPING;
}

/** The angular damping rate (1/s) of a body. */
export function bodyAngularDamping(body: YardBody): number {
  return body.collider === 'cylinder' ? TIRE_DAMPING.angular : ANGULAR_DAMPING;
}

/** The default collision filter keeps yard bodies in the tool ray mask. */
export const WORLD_FILTER = { categoryBits: WORLD_CATEGORY } as const;
/** A shared negative group prevents contact between crate splinters. */
const CRATE_SPLINTER_FILTER = { ...WORLD_FILTER, groupIndex: -1 } as const;
const MAX_SPLINTER_VOXELS = SHIPPING_CRATE_EDGE_VOXELS ** 3 / 2;

export function isCrateSplinter(body: YardBody, occupiedCount?: number): boolean {
  return body.crateOrigin !== undefined && !body.crateShell
    && (occupiedCount ?? voxelStats(body.voxels).occupiedCount) <= MAX_SPLINTER_VOXELS;
}

/** Hole radius (m) of a loose tire (props.ts looseTirePreset). Its inertia is a thick ring, not a solid disc. */
const TIRE_HOLE_RADIUS = 0.2;

/** A cylinder around local y that rolls on its tread: the collider of a whole loose tire. */
function tireCollider(mass: number, radius: number, width: number) {
  const across = mass * (3 * (radius * radius + TIRE_HOLE_RADIUS * TIRE_HOLE_RADIUS) + width * width) / 12;
  return { status: 0, body: {
    shape: { type: 'cylinder' as const, radius: meters(radius), halfHeight: meters(width / 2) },
    mass: kilograms(mass),
    inertia: { xx: kilogramMetersSquared(across), yy: kilogramMetersSquared(mass * (radius * radius + TIRE_HOLE_RADIUS * TIRE_HOLE_RADIUS) / 2), zz: kilogramMetersSquared(across) },
    centerOfMass: vec3(meters, 0, 0, 0),
  } };
}

/**
 * Attaches four low-friction, zero-mass wheel guard cylinders to the buggy chassis collider so
 * wheels cannot ghost sideways through walls/props or sink deep into curbs/steps while driving.
 * Wheel suspension rays and aim rays exclude WHEEL_GUARD_CATEGORY so handling and targeting stay untouched.
 */
function withBuggyWheelGuards(shape: VoxelCompoundShape): PhysicsShape3D {
  const voxelChildren: PhysicsCompoundChild3D[] = shape.children.map((child) => ({
    shape: child.shape,
    offset: child.offset,
    filter: WORLD_FILTER,
  }));
  const guardY = BUGGY_WHEEL_LAYOUT.anchorY - BUGGY_WHEEL_LAYOUT.restLength + BUGGY_WHEEL_LAYOUT.guardCompression;
  // Rotate cylinder axis from local Y to local X (matching the wheel axle).
  const axleOrientation = { x: 0, y: 0, z: Math.SQRT1_2, w: Math.SQRT1_2 } as const;
  const wheelChildren: PhysicsCompoundChild3D[] = BUGGY_WHEEL_LAYOUT.x.flatMap((x) =>
    BUGGY_WHEEL_LAYOUT.z.map((z): PhysicsCompoundChild3D => ({
      shape: {
        type: 'cylinder' as const,
        radius: meters(BUGGY_WHEEL_LAYOUT.guardRadius),
        halfHeight: meters(BUGGY_WHEEL_LAYOUT.halfWidth),
      },
      offset: vec3(meters, x, guardY, z),
      orientation: axleOrientation,
      density: kilogramsPerCubicMeter(0),
      material: { friction: 0.02, restitution: 0.05 },
      filter: { categoryBits: WHEEL_GUARD_CATEGORY },
      enableHitEvents: false,
    })),
  );
  return {
    type: 'compound',
    children: [...voxelChildren, ...wheelChildren],
  };
}

export function makePhysicsBody(body: YardBody, pose: BodyPose): YardPhysicsBodyInput3D {
  const mass = bodyMass(body);
  const occupiedCount = voxelStats(body.voxels).occupiedCount;
  const fullCrate = body.renderModel === 'shipping-crate' && occupiedCount === body.voxels.length;
  const solidBox = occupiedCount === body.voxels.length && body.collider !== 'cylinder' && body.id !== 'vehicle-chassis';
  const [sx, sy, sz] = [body.dims.x * VOXEL_SIZE, body.dims.y * VOXEL_SIZE, body.dims.z * VOXEL_SIZE];
  // Any intact solid rectangular block has the same surface and inertia as a primitive box. Cuts use voxel colliders.
  const inset = fullCrate && body.storageBay === 'storage' ? STORAGE_COLLIDER_SIDE_INSET : 0;
  const cooked = solidBox ? { status: 0, body: {
    shape: { type: 'box' as const, halfX: meters(sx / 2 - inset), halfY: meters(sy / 2), halfZ: meters(sz / 2 - inset) },
    mass: kilograms(mass), inertia: { xx: kilogramMetersSquared(mass * (sy * sy + sz * sz) / 12), yy: kilogramMetersSquared(mass * (sx * sx + sz * sz) / 12), zz: kilogramMetersSquared(mass * (sx * sx + sy * sy) / 12) },
    centerOfMass: vec3(meters, 0, 0, 0),
  } } : body.collider === 'cylinder' ? tireCollider(mass, sx / 2, sy) : cookVoxelBody(toChunk(body.voxels, body.dims), kilograms(mass), { originOffset: originOffset(body.dims) });
  if (cooked.status !== 0) throw new Error(`WRECK_YARD_VOXEL_BODY_EMPTY: ${body.id}`);
  const shape: PhysicsShape3D = body.id === 'vehicle-chassis' && cooked.body.shape.type === 'voxel_compound'
    ? withBuggyWheelGuards(cooked.body.shape)
    : cooked.body.shape;
  const speedMps = Math.hypot(pose.linearVelocity[0], pose.linearVelocity[1], pose.linearVelocity[2]) * TICK_RATE;
  const thinFragment = !fullCrate && (Boolean(body.crateShell) || Math.min(body.dims.x, body.dims.y, body.dims.z) <= 2);
  return {
    id: body.id,
    body: {
      kind: body.motion === 'fixed' ? 'static' : 'dynamic',
      shape,
      position: vec3(meters, pose.position),
      linearVelocity: body.motion === 'fixed' ? vec3(metersPerSecond, 0, 0, 0) : vec3(metersPerSecond, pose.linearVelocity, TICK_RATE),
      orientation: { x: pose.rotation[0], y: pose.rotation[1], z: pose.rotation[2], w: pose.rotation[3] },
      angularVelocity: body.motion === 'fixed' ? vec3(radiansPerSecond, 0, 0, 0) : vec3(radiansPerSecond, pose.angularVelocity, TICK_RATE),
      mass: cooked.body.mass,
      inertia: body.id === 'vehicle-chassis'
        ? { ...cooked.body.inertia, zz: kilogramMetersSquared(cooked.body.inertia.zz * BUGGY_ROLL_INERTIA_SCALE) }
        : cooked.body.inertia,
      centerOfMass: body.id === 'vehicle-chassis'
        ? vec3(meters, cooked.body.centerOfMass.x, cooked.body.centerOfMass.y - BUGGY_CENTER_OF_MASS_DROP, cooked.body.centerOfMass.z)
        : cooked.body.centerOfMass,
      sleeping: pose.sleeping ?? (fullCrate && pose.linearVelocity.every((v) => v === 0) && pose.angularVelocity.every((v) => v === 0)),
      ccd: body.motion !== 'fixed' && (thinFragment || speedMps >= 8),
      // A whole loose tire keeps rolling: it has less damping than other bodies.
      linearDamping: perSecond(bodyLinearDamping(body)),
      angularDamping: perSecond(bodyAngularDamping(body)),
      // Storage and returns crates and their fragments have more friction than ordinary wood.
      material: body.storageBay ? STACK_CRATE_MATERIAL : body.material,
      filter: isCrateSplinter(body, occupiedCount) ? CRATE_SPLINTER_FILTER : WORLD_FILTER,
      // Impacts, drum dents, lamp hits and crate breaks read hit events (impacts.ts stepContacts).
      // Begin events stay off: a settling pile fires one for every resting contact.
      enableContactEvents: false,
      enableHitEvents: true,
    },
  };
}

/** The static physics body of one shell box. A repaired floodlight lens comes back through it. */
export function shellBody(box: ShellBox): YardPhysicsBodyInput3D {
  return {
    id: `${SHELL_PREFIX}${box.id}`,
    body: {
      kind: 'static' as const,
      position: vec3(meters, box.center),
      shape: { type: 'box' as const, halfX: meters(box.size[0] * 0.5), halfY: meters(box.size[1] * 0.5), halfZ: meters(box.size[2] * 0.5) },
      orientation: (([x, y, z, w]) => ({ x, y, z, w }))(shellBoxQuaternion(box)),
      material: box.material,
      filter: WORLD_FILTER,
    },
  };
}

export function shellBodies(): YardPhysicsBodyInput3D[] {
  const boxes = SHELL_BOXES.map(shellBody);
  // The cage is a steel mesh. It has its own category, so aim rays (query mask WORLD_CATEGORY) pass through it.
  const cage = CAGE_PANELS.map((panel): YardPhysicsBodyInput3D => ({
    id: `${SHELL_PREFIX}${panel.id}`,
    body: {
      kind: 'static' as const,
      position: vec3(meters, panel.center),
      shape: { type: 'box' as const, halfX: meters(panel.size[0] * 0.5), halfY: meters(panel.size[1] * 0.5), halfZ: meters(panel.size[2] * 0.5) },
      material: 'steel',
      filter: { categoryBits: CAGE_CATEGORY },
    },
  }));
  return [...boxes, ...cage];
}

export function makeWorld(): PhysicsWorld3D {
  return createPhysicsWorld3D({
    tickRate: TICK_RATE,
    // The yard sets its own gravity (13.5 m/s^2), so the Box3D default (-10) does not apply.
    initialGravity: vec3(metersPerSecondSquared, 0, -GRAVITY, 0),
    substeps: PHYSICS_SUBSTEPS,
    hitEventThreshold: metersPerSecond(HIT_EVENT_THRESHOLD_MPS),
    capacity: PHYSICS_CAPACITY,
    portalProxyCapacity: 256,
    materials: PHYSICS_MATERIALS,
  });
}

/** The body view contains only pose and motion. Syncplay retains its shape. */
function bodyView(id: string, physics: PhysicsBodyMotion3D): YardPhysicsBody3D {
  return {
    id,
    kind: physics.kind,
    x: physics.position.x,
    y: physics.position.y,
    z: physics.position.z,
    vx: physics.linearVelocity.x / TICK_RATE,
    vy: physics.linearVelocity.y / TICK_RATE,
    vz: physics.linearVelocity.z / TICK_RATE,
    orientation: physics.orientation,
    angularVel: {
      x: physics.angularVelocity.x / TICK_RATE,
      y: physics.angularVelocity.y / TICK_RATE,
      z: physics.angularVelocity.z / TICK_RATE,
    },
  };
}

/** Buffers for one native batch motion read. */
const MOTION_BATCH = {
  poses: new Float64Array(PHYSICS_CAPACITY.bodies * 7),
  velocities: new Float64Array(PHYSICS_CAPACITY.bodies * 6),
  ids: new BigUint64Array(PHYSICS_CAPACITY.bodies),
  status: new Uint8Array(PHYSICS_CAPACITY.bodies),
  teleports: new Uint32Array(PHYSICS_CAPACITY.bodies),
  keys: new Array<string | undefined>(PHYSICS_CAPACITY.bodies),
};

/** Bits 0 and 1 of the batch status byte identify the body kind. */
const BATCH_KINDS: readonly PhysicsBody3D['kind'][] = ['static', 'dynamic', 'kinematic'];

/** Reuse deeply-immutable body views across ticks when a sleeping/stationary body's bits are unchanged. */
const LAST_BATCH_VIEWS = new Map<string, YardPhysicsBody3D>();

/** The batch row of a body id. The batch lists ids in ascending order. */
function batchRow(id: PhysicsBodyId3D, count: number): number {
  const { ids } = MOTION_BATCH;
  let low = 0;
  let high = count - 1;
  while (low <= high) {
    const mid = (low + high) >> 1;
    const value = ids[mid]!;
    if (value === id) return mid;
    if (value < id) low = mid + 1;
    else high = mid - 1;
  }
  throw new Error(`WRECK_YARD_PHYSICS_BODY_MISSING: id ${id}`);
}

function batchBodyView(name: string, row: number): YardPhysicsBody3D {
  const { poses, velocities, status, teleports } = MOTION_BATCH;
  const kind = BATCH_KINDS[status[row]! & 0b11];
  if (kind === undefined) throw new Error(`WRECK_YARD_MOTION_STATUS_UNKNOWN: ${status[row]} for ${name}`);
  const p = row * 7;
  const v = row * 6;
  const teleportCounter = teleports[row]!;
  const x = poses[p]!;
  const y = poses[p + 1]!;
  const z = poses[p + 2]!;
  const ox = poses[p + 3]!;
  const oy = poses[p + 4]!;
  const oz = poses[p + 5]!;
  const ow = poses[p + 6]!;
  const vx = velocities[v]! / TICK_RATE;
  const vy = velocities[v + 1]! / TICK_RATE;
  const vz = velocities[v + 2]! / TICK_RATE;
  const ax = velocities[v + 3]! / TICK_RATE;
  const ay = velocities[v + 4]! / TICK_RATE;
  const az = velocities[v + 5]! / TICK_RATE;
  const prev = LAST_BATCH_VIEWS.get(name);
  if (prev
    && prev.teleportCounter === teleportCounter && prev.kind === kind
    && prev.x === x && prev.y === y && prev.z === z
    && prev.vx === vx && prev.vy === vy && prev.vz === vz
    && prev.orientation.x === ox && prev.orientation.y === oy && prev.orientation.z === oz && prev.orientation.w === ow
    && prev.angularVel.x === ax && prev.angularVel.y === ay && prev.angularVel.z === az) {
    return prev;
  }
  const view: YardPhysicsBody3D = {
    id: name,
    teleportCounter,
    kind,
    x,
    y,
    z,
    vx,
    vy,
    vz,
    orientation: { x: ox, y: oy, z: oz, w: ow },
    angularVel: { x: ax, y: ay, z: az },
  };
  if (LAST_BATCH_VIEWS.size > PHYSICS_CAPACITY.bodies * 2) LAST_BATCH_VIEWS.clear();
  LAST_BATCH_VIEWS.set(name, view);
  return view;
}

/** Builds the live world: the shell, the cage, the water, and `bodies`. */
export function createWorld(bodies: readonly YardPhysicsBodyInput3D[]) {
  const open: OpenYardPhysicsWorld = { world: makeWorld(), bodyIds: new Map() };
  let built = false;
  try {
    // The lift car is the one surface outside the yard materials: high friction and no bounce, so crates ride it.
    const elevatorBody: YardPhysicsBodyInput3D = {
      id: ELEVATOR.id,
      body: {
        kind: 'kinematic',
        position: vec3(meters, ELEVATOR.x, ELEVATOR.floors[0] - ELEVATOR.size[1] / 2, ELEVATOR.z),
        shape: {
          type: 'compound',
          children: [
            {
              shape: { type: 'box', halfX: meters(ELEVATOR.size[0] / 2), halfY: meters(ELEVATOR.size[1] / 2), halfZ: meters(ELEVATOR.size[2] / 2) },
              offset: vec3(meters, 0, 0, 0),
            },
            {
              shape: {
                type: 'box',
                halfX: meters(STORAGE_ELEVATOR_CAR_FIXTURE.size[0] / 2),
                halfY: meters(STORAGE_ELEVATOR_CAR_FIXTURE.size[1] / 2),
                halfZ: meters(STORAGE_ELEVATOR_CAR_FIXTURE.size[2] / 2),
              },
              offset: vec3(meters, STORAGE_ELEVATOR_CAR_FIXTURE.center),
            },
          ],
        },
        material: LIFT_DECK_MATERIAL,
        filter: WORLD_FILTER,
      },
    };
    addPhysicsBodies(open, [...shellBodies(), ...bodies, elevatorBody]);
    createReturnsPair(open.world);
    // Syncplay retains conveyor surface velocity in its checkpoints.
    for (const box of SHELL_BOXES) {
      if (!box.surfaceVelocity) continue;
      open.world.setBodySurfaceVelocity(physicsBodyHandle(open, `${SHELL_PREFIX}${box.id}`), vec3(metersPerSecond, box.surfaceVelocity));
    }
    const { created: { water } } = open.world.edit((edit) => ({
      water: edit.createFluid(WATER_FLUID_CONFIG),
      lava: edit.createFluid(LAVA_FLUID_CONFIG),
    }));
    addPhysicsBodies(open, [{ id: ROAD.magnetId, body: {
      kind: 'kinematic', material: 'steel', position: vec3(meters, ROAD.magnetPark),
      shape: { type: 'box', halfX: meters(ROAD.magnetSize[0] / 2), halfY: meters(ROAD.magnetSize[1] / 2), halfZ: meters(ROAD.magnetSize[2] / 2) },
      filter: WORLD_FILTER,
    } }]);
    built = true;
    return { ...open, waterFluidId: water.id };
  } finally {
    if (!built) open.world.dispose();
  }
}

/** After a restore: the body names must match the restored world. */
export function setBodyNames(open: OpenYardPhysicsWorld, bodyIds: YardPhysicsWorldState['bodyIds']): void {
  if (bodyTopologies.get(open)?.ids === bodyIds) return;
  const resolved = resolvedTopology(bodyIds);
  open.bodyIds.clear();
  for (const [name, id] of resolved.entries) open.bodyIds.set(name, id);
  bodyTopologies.set(open, { ids: bodyIds, nativeNames: resolved.nativeNames });
}

export function physicsBodyIds(open: OpenYardPhysicsWorld): YardPhysicsWorldState['bodyIds'] {
  return bodyTopology(open).ids;
}

interface BodyCenter {
  readonly id: string;
  readonly position: Vec3;
}

export interface BodyMotionSnapshot {
  readonly id: string;
  readonly nativeId: PhysicsBodyId3D;
  readonly kind: PhysicsBody3D['kind'];
  readonly sleeping: boolean;
  readonly teleported: boolean;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly qx: number;
  readonly qy: number;
  readonly qz: number;
  readonly qw: number;
  /** Linear velocity in meters per second. */
  readonly vx: number;
  readonly vy: number;
  readonly vz: number;
  /** Angular velocity in radians per second. */
  readonly wx: number;
  readonly wy: number;
  readonly wz: number;
}

/** Reads every keyed body's kind, sleep state, position, orientation, and linear/angular velocity in one batch call. */
export function readBodyMotionSnapshots(open: OpenYardPhysicsWorld, include?: Pick<ReadonlySet<string>, 'has'>): readonly BodyMotionSnapshot[] {
  const { poses, velocities, ids, status, teleports, keys } = MOTION_BATCH;
  const { count } = open.world.writeBodyMotionInto(poses, velocities, ids, status, teleports, keys);
  const out: BodyMotionSnapshot[] = [];
  for (let row = 0; row < count; row += 1) {
    const id = keys[row];
    if (id === undefined || (include && !include.has(id))) continue;
    const flags = status[row]!;
    const kind = BATCH_KINDS[flags & 0b11];
    if (kind === undefined) continue;
    const p = row * 7;
    const v = row * 6;
    out.push({
      id,
      nativeId: ids[row]! as PhysicsBodyId3D,
      kind,
      sleeping: (flags & 0x10) !== 0,
      teleported: teleports[row] !== 0,
      x: poses[p]!,
      y: poses[p + 1]!,
      z: poses[p + 2]!,
      qx: poses[p + 3]!,
      qy: poses[p + 4]!,
      qz: poses[p + 5]!,
      qw: poses[p + 6]!,
      vx: velocities[v]!,
      vy: velocities[v + 1]!,
      vz: velocities[v + 2]!,
      wx: velocities[v + 3]!,
      wy: velocities[v + 4]!,
      wz: velocities[v + 5]!,
    });
  }
  return out;
}

/** Reads positions for a gameplay check without constructing a render view. */
export function readDynamicBodyCenters(
  open: OpenYardPhysicsWorld,
  include: (x: number, y: number, z: number) => boolean,
): readonly BodyCenter[] {
  const { poses, velocities, ids, status, teleports, keys } = MOTION_BATCH;
  const { count } = open.world.writeBodyMotionInto(poses, velocities, ids, status, teleports, keys);
  const found: BodyCenter[] = [];
  for (let row = 0; row < count; row++) {
    if (BATCH_KINDS[status[row]! & 0b11] !== 'dynamic') continue;
    const offset = row * 7;
    const x = poses[offset]!;
    const y = poses[offset + 1]!;
    const z = poses[offset + 2]!;
    if (!include(x, y, z)) continue;
    const id = keys[row];
    if (id !== undefined) found.push({ id, position: [x, y, z] });
  }
  return found;
}

function waterInteractions(
  interactions: readonly PhysicsFluidInteraction3D[],
  waterFluidId: PhysicsFluidId3D | undefined,
): readonly YardFluidInteraction[] | undefined {
  const result: YardFluidInteraction[] = [];
  for (const item of interactions) {
    if (item.fluidId !== waterFluidId) continue;
    const bodyId = bodyNameOf(item.bodyKey);
    if (isShell(bodyId)) continue;
    const { submergedVolume, totalForce, totalTorque } = item;
    result.push({ bodyId, submergedVolume, totalForce, totalTorque });
  }
  return result.length > 0 ? result : undefined;
}

/** Read the solver outputs retained by Syncplay for this frame. */
export function readCheckpointWorld(
  view: Pick<PhysicsCheckpointView3D, 'writeBodyMotionInto'> & {
    fluidInteractions?: () => readonly PhysicsFluidInteraction3D[];
    portalStraddlers?: () => readonly PortalStraddler3D[];
    latest?: () => Pick<PhysicsLatestOutputs3D, 'portalStraddlers' | 'fluidInteractions'>;
  },
  bodyIds: YardPhysicsWorldState['bodyIds'],
  waterFluidId: PhysicsFluidId3D | undefined,
): YardPhysicsWorldState {
  const { count, frame } = view.writeBodyMotionInto(MOTION_BATCH.poses, MOTION_BATCH.velocities, MOTION_BATCH.ids, MOTION_BATCH.status, MOTION_BATCH.teleports);
  let fluidInteractionList: readonly PhysicsFluidInteraction3D[];
  let portalStraddlerList: readonly PortalStraddler3D[] | undefined;
  if (view.fluidInteractions && view.portalStraddlers) {
    fluidInteractionList = view.fluidInteractions();
    portalStraddlerList = view.portalStraddlers();
  } else {
    const latest = view.latest!();
    fluidInteractionList = latest.fluidInteractions;
    portalStraddlerList = latest.portalStraddlers;
  }
  const { entries, nativeNames } = resolvedTopology(bodyIds);
  const bodies = entries.map(([name, id]) => batchBodyView(name, batchRow(id, count)));
  const portalStraddlers = (portalStraddlerList ?? []).flatMap((entry) => {
    const bodyId = nativeNames.get(entry.bodyId as PhysicsBodyId3D);
    return bodyId === undefined ? [] : [{ bodyId, pairId: entry.pairId, end: entry.end }];
  });
  return {
    frame: Number(frame), bodies, bodyIds, portalStraddlers,
    fluidInteractions: waterInteractions(fluidInteractionList, waterFluidId),
  };
}

export function physicsBodyById(open: OpenYardPhysicsWorld, id: string): YardPhysicsBody3D | undefined {
  const numericId = open.bodyIds.get(id);
  if (numericId === undefined) return undefined;
  return bodyView(id, open.world.readMotion(open.world.resolveBody(numericId)));
}

export function fullPhysicsBodyById(open: OpenYardPhysicsWorld, id: string): PhysicsBody3D | undefined {
  const numericId = open.bodyIds.get(id);
  return numericId === undefined ? undefined : open.world.readBody(open.world.resolveBody(numericId));
}

export function physicsStateBodyById(state: YardPhysicsWorldState, id: string): YardPhysicsBody3D | undefined {
  return state.bodies.find((body) => body.id === id);
}

export function physicsBodyHandle(open: OpenYardPhysicsWorld, id: string): PhysicsBodyHandle3D {
  const numericId = open.bodyIds.get(id);
  if (numericId === undefined) throw new Error(`WRECK_YARD_PHYSICS_BODY_MISSING: ${id}`);
  return open.world.resolveBody(numericId);
}

/** The yard name on a hit, a contact, or a fluid interaction: every body's Syncplay key is its name (addPhysicsBodies). */
export function bodyNameOf(key: string | undefined): string {
  if (key === undefined) throw new Error('WRECK_YARD_BODY_KEY_MISSING');
  return key;
}

export function addPhysicsBodies(open: OpenYardPhysicsWorld, bodies: readonly YardPhysicsBodyInput3D[]): void {
  if (bodies.length === 0) return;
  createPhysicsBodies(open, bodies);
}

function createPhysicsBodies(
  open: OpenYardPhysicsWorld,
  bodies: readonly YardPhysicsBodyInput3D[],
  replacement?: YardPhysicsBodyInput3D,
): void {
  const created = open.world.edit((edit) => {
    if (replacement) edit.replaceBody(physicsBodyHandle(open, replacement.id), replacement.body);
    return bodies.map((entry) => ({ id: entry.id, body: edit.createBody({ ...entry.body, key: entry.id }) }));
  }).created;
  bodyTopologies.delete(open);
  for (const entry of created) open.bodyIds.set(entry.id, entry.body.id);
}

export function removePhysicsBodies(open: OpenYardPhysicsWorld, ids: readonly string[]): void {
  open.world.edit((edit) => { for (const id of ids) edit.removeBody(physicsBodyHandle(open, id)); });
  bodyTopologies.delete(open);
  for (const id of ids) open.bodyIds.delete(id);
}

/**
 * Removes `removeIds` and creates `add` in one world edit. Each Syncplay edit has a large
 * fixed cost (about 2.5 ms), so a blast that smashes six crates pays it once, not twelve times.
 */
export function swapPhysicsBodies(open: OpenYardPhysicsWorld, removeIds: readonly string[], add: readonly YardPhysicsBodyInput3D[]): void {
  if (removeIds.length === 0 && add.length === 0) return;
  const created = open.world.edit((edit) => {
    for (const id of removeIds) edit.removeBody(physicsBodyHandle(open, id));
    return add.map((entry) => ({ id: entry.id, body: edit.createBody({ ...entry.body, key: entry.id }) }));
  }).created;
  bodyTopologies.delete(open);
  for (const id of removeIds) open.bodyIds.delete(id);
  for (const entry of created) open.bodyIds.set(entry.id, entry.body.id);
}

export interface YardFragmentSpec {
  readonly physics: YardPhysicsBodyInput3D;
  /** When true, omit velocities so Syncplay inherits `v_parent + ω_parent × r` and `ω_parent`. */
  readonly inheritMotion?: boolean;
}

export interface YardFragmentizeRequest {
  readonly parentId: string;
  readonly fragments: readonly YardFragmentSpec[];
  readonly options?: PhysicsFragmentizeOptions3D;
}

function toPhysicsFragmentInput({ physics: { id, body }, inheritMotion }: YardFragmentSpec): PhysicsFragmentInput3D {
  return {
    key: id,
    shape: body.shape,
    position: body.position ?? vec3(meters, 0, 0, 0),
    ...(body.orientation !== undefined ? { orientation: body.orientation } : {}),
    ...(!inheritMotion && body.linearVelocity !== undefined ? { linearVelocity: body.linearVelocity } : {}),
    ...(!inheritMotion && body.angularVelocity !== undefined ? { angularVelocity: body.angularVelocity } : {}),
    ...(body.mass !== undefined ? { mass: body.mass } : {}),
    ...(body.inertia !== undefined ? { inertia: body.inertia } : {}),
    ...(body.centerOfMass !== undefined ? { centerOfMass: body.centerOfMass } : {}),
    ...(body.linearDamping !== undefined ? { linearDamping: body.linearDamping } : {}),
    ...(body.angularDamping !== undefined ? { angularDamping: body.angularDamping } : {}),
    ...(body.filter !== undefined ? { filter: body.filter } : {}),
    ...(body.ccd !== undefined ? { ccd: body.ccd } : {}),
    ...(body.enableContactEvents !== undefined ? { enableContactEvents: body.enableContactEvents } : {}),
    ...(body.enableHitEvents !== undefined ? { enableHitEvents: body.enableHitEvents } : {}),
    material: body.material,
  };
}

/**
 * Atomically replaces each parent body with its dynamic fragments in one Box3D edit using
 * Syncplay's native `world.fragmentizeBodies(...)`, preserving parent-velocity cross-product
 * inheritance for fragments with `inheritMotion: true`.
 */
export function fragmentizePhysicsBodies(
  open: OpenYardPhysicsWorld,
  requests: readonly YardFragmentizeRequest[],
  removeIds: readonly string[] = [],
): void {
  if (requests.length === 0) return;
  const nativeRequests = requests.map((request) => ({
    body: physicsBodyHandle(open, request.parentId),
    fragments: request.fragments.map(toPhysicsFragmentInput),
    ...(request.options ? { options: request.options } : {}),
  }));
  const created = removeIds.length === 0
    ? open.world.fragmentizeBodies(nativeRequests)
    : open.world.edit((edit) => {
      const fragments = nativeRequests.map((request) => edit.fragmentizeBody(request.body, request.fragments, request.options));
      for (const id of removeIds) edit.removeBody(physicsBodyHandle(open, id));
      return fragments;
    }).created;
  for (const id of removeIds) open.bodyIds.delete(id);
  bodyTopologies.delete(open);
  for (let i = 0; i < requests.length; i += 1) {
    const request = requests[i]!;
    open.bodyIds.delete(request.parentId);
    const handles = created[i]!;
    for (let j = 0; j < request.fragments.length; j += 1) {
      open.bodyIds.set(request.fragments[j]!.physics.id, handles[j]!.id);
    }
  }
}

export function removePhysicsBody(open: OpenYardPhysicsWorld, id: string): void {
  removePhysicsBodies(open, [id]);
}

/** Changes the shape and keeps the body ID. */
export function replacePhysicsBody(
  open: OpenYardPhysicsWorld,
  body: YardPhysicsBodyInput3D,
  fragments?: readonly YardPhysicsBodyInput3D[],
): void {
  if (fragments && fragments.length > 0) {
    createPhysicsBodies(open, fragments, body);
    return;
  }
  open.world.edit((edit) => edit.replaceBody(physicsBodyHandle(open, body.id), body.body));
}

/** Sets linear velocity in meters per tick and wakes the body. */
/** Speed (m/s) above which a dynamic body enables continuous collision to avoid tunneling into thin walls. */
const CCD_SPEED_THRESHOLD = 8;

export function setPhysicsBodyVelocity(open: OpenYardPhysicsWorld, id: string, velocity: Vec3): void {
  const handle = physicsBodyHandle(open, id);
  if (id.startsWith('shipping-storage-') && open.world.readMotion(handle).kind === 'static') {
    open.world.setBodyType(handle, 'dynamic');
  }
  if (Math.hypot(velocity[0], velocity[1], velocity[2]) * TICK_RATE >= CCD_SPEED_THRESHOLD) {
    open.world.setBodyCcd(handle, true);
  }
  open.world.setLinearVelocity(handle, vec3(metersPerSecond, velocity, TICK_RATE));
}

/**
 * Moves a body and sets its velocity (m/s), spin (rad/s), and linear damping rate (1/s).
 * The catapult uses it to launch a body without damping.
 */
export function launchPhysicsBody(open: OpenYardPhysicsWorld, id: string, position: Vec3, velocity: Vec3, spin: Vec3, linearDamping: number): void {
  const handle = physicsBodyHandle(open, id);
  const body = open.world.readMotion(handle);
  open.world.setBodyTransform(handle, {
    position: vec3(meters, position),
    orientation: body.orientation,
  });
  if (Math.hypot(velocity[0], velocity[1], velocity[2]) >= CCD_SPEED_THRESHOLD) {
    open.world.setBodyCcd(handle, true);
  }
  open.world.setLinearVelocity(handle, vec3(metersPerSecond, velocity));
  open.world.setAngularVelocity(handle, vec3(radiansPerSecond, spin));
  open.world.setBodyLinearDamping(handle, perSecond(linearDamping));
  open.world.wakeBody(handle);
}

export function setPhysicsBodyLinearDamping(open: OpenYardPhysicsWorld, id: string, linearDamping: number): void {
  const handle = physicsBodyHandle(open, id);
  open.world.setBodyLinearDamping(handle, perSecond(linearDamping));
}

export function isShell(bodyId: string): boolean {
  return bodyId.startsWith(SHELL_PREFIX);
}

export function poseOf(physics: YardPhysicsBody3D | PhysicsBody3D): BodyPose {
  if ('x' in physics) {
    return {
      position: [physics.x, physics.y, physics.z],
      rotation: [physics.orientation.x, physics.orientation.y, physics.orientation.z, physics.orientation.w],
      linearVelocity: [physics.vx, physics.vy, physics.vz],
      angularVelocity: [physics.angularVel.x, physics.angularVel.y, physics.angularVel.z],
    };
  }
  return {
    position: [physics.position.x, physics.position.y, physics.position.z],
    rotation: [physics.orientation.x, physics.orientation.y, physics.orientation.z, physics.orientation.w],
    linearVelocity: [
      physics.linearVelocity.x / TICK_RATE,
      physics.linearVelocity.y / TICK_RATE,
      physics.linearVelocity.z / TICK_RATE,
    ],
    angularVelocity: [
      physics.angularVelocity.x / TICK_RATE,
      physics.angularVelocity.y / TICK_RATE,
      physics.angularVelocity.z / TICK_RATE,
    ],
  };
}
