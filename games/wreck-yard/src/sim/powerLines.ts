import {
  hertz,
  kilograms,
  meters,
  newtons,
  perSecond,
  vec3,
  type PhysicsBodyHandle3D,
  type PhysicsJoint3D,
  type PhysicsVector3D,
} from '@series-inc/rundot-syncplay/physics/3d';
import { makeEmptyVoxelField, stampBox, type VoxelDims } from 'voxel-kit';
import { FLOOR_Y, VOXEL_SIZE } from './constants';
import type { Fragment } from './fracture';
import { IDENTITY_QUAT, rotate, sub, type Vec3 } from './math';
import { addPhysicsBodies, physicsBodyHandle, WORLD_FILTER, type OpenYardPhysicsWorld, type YardPhysicsBodyInput3D } from './physics';
import { PROP_COLOR } from './props';
import type { YardBody } from './state';

export const POWER_LINE = {
  westPoleId: 'utility-pole-west',
  eastPoleId: 'utility-pole-east',
  westX: -6.6,
  eastX: -0.8,
  z: 5.0,
  /** Two parallel overhead cables attached to the front and back of each crossarm. */
  wireOffsetsZ: [-0.40, 0.40] as const,
  /** Continuous solid capsule segments per cable (zero collision gaps along the wire). */
  segmentCount: 10,
  segmentHalfSpan: 0.295,
  segmentRadius: 0.055,
  /** Prefix shared by every cable physics body so render and fracture hooks recognize them. */
  linkPrefix: 'power-line-',
  polePrefix: 'utility-pole-',
} as const;

export function powerLineLinkId(wireIndex: number, segmentIndex: number): string {
  return `${POWER_LINE.linkPrefix}${wireIndex}-link-${segmentIndex}`;
}

export const POWER_LINE_LINK_IDS: readonly (readonly string[])[] = POWER_LINE.wireOffsetsZ.map((_, wireIndex) =>
  Array.from({ length: POWER_LINE.segmentCount }, (__, segmentIndex) => powerLineLinkId(wireIndex, segmentIndex)),
);

const POLE_DIMS: VoxelDims = { x: 4, y: 44, z: 14 };
const POLE_HEIGHT_M = POLE_DIMS.y * VOXEL_SIZE;
const POLE_CENTER_Y = FLOOR_Y + POLE_HEIGHT_M * 0.5;
/** Local Y of the ceramic insulator tops on the crossarm (voxel y = 42.5 relative to center 22). */
const INSULATOR_LOCAL_Y = (42.5 - POLE_DIMS.y * 0.5) * VOXEL_SIZE;
const INSULATOR_WORLD_Y = POLE_CENTER_Y + INSULATOR_LOCAL_Y;
const POLE_SPAN_M = POWER_LINE.eastX - POWER_LINE.westX;
/** Capsule cylinder half-height so total capsule length (2*halfHeight + 2*radius) equals 2*segmentHalfSpan. */
const CAPSULE_HALF_HEIGHT_M = POWER_LINE.segmentHalfSpan - POWER_LINE.segmentRadius;
const WIRE_SAG_M = 0.90;
const JOINT_GAP_REST_M = 0.005;
const JOINT_GAP_MAX_M = 0.72;
const MACRO_SPRING_REST_M = POLE_SPAN_M + 0.12;
const MACRO_SPRING_MAX_M = 13.5;

/** Builds a wooden utility pole with a cut-guide base collar, steel-bracketed crossarm, and ceramic insulators. */
function makeUtilityPole(): { dims: VoxelDims; voxels: Uint8Array } {
  const dims = POLE_DIMS;
  const voxels = makeEmptyVoxelField(dims);
  // Timber shaft (4x4 voxels = 0.32 m square, 3.52 m tall)
  stampBox(voxels, dims, { x: 0, y: 0, z: 5 }, { x: 3, y: 43, z: 8 }, 2);
  // Concrete base footing ring (first 2 voxel rows)
  stampBox(voxels, dims, { x: 0, y: 0, z: 5 }, { x: 3, y: 1, z: 8 }, PROP_COLOR.grey);
  // Subtle mustard/ink utility band near torch height (0.48-0.72 m above floor)
  stampBox(voxels, dims, { x: 0, y: 6, z: 5 }, { x: 3, y: 6, z: 8 }, PROP_COLOR.ink);
  stampBox(voxels, dims, { x: 0, y: 7, z: 5 }, { x: 3, y: 7, z: 8 }, PROP_COLOR.mustard);
  stampBox(voxels, dims, { x: 0, y: 8, z: 5 }, { x: 3, y: 8, z: 8 }, PROP_COLOR.ink);
  // Crossarm timber (z = 0..13 = 1.12 m wide) + steel center collar
  stampBox(voxels, dims, { x: 0, y: 38, z: 0 }, { x: 3, y: 40, z: 13 }, 2);
  stampBox(voxels, dims, { x: 0, y: 38, z: 4 }, { x: 3, y: 40, z: 9 }, PROP_COLOR.metal);
  // Two ceramic insulators on top of the crossarm ends (z = 1..2 and z = 11..12)
  for (const z0 of [1, 11]) {
    stampBox(voxels, dims, { x: 1, y: 41, z: z0 }, { x: 2, y: 41, z: z0 + 1 }, PROP_COLOR.teal);
    stampBox(voxels, dims, { x: 1, y: 42, z: z0 }, { x: 2, y: 42, z: z0 + 1 }, PROP_COLOR.white);
  }
  return { dims, voxels };
}

export interface PowerLinePoleSpawn {
  readonly body: YardBody;
  readonly position: Vec3;
  readonly rotation: readonly [number, number, number, number];
}

/** Spawns the two fixed, torch-cuttable wooden utility poles standing in front of the yard spawn. */
export function powerLinePoleSpawns(): PowerLinePoleSpawn[] {
  const pole = makeUtilityPole();
  const make = (id: string, label: string, x: number): PowerLinePoleSpawn => ({
    body: {
      id,
      label,
      material: 'wood',
      dims: pole.dims,
      voxels: pole.voxels.slice(),
      motion: 'fixed',
      buoyancy: 0.28,
      anchorFaces: ['-y'],
      impactCooldownUntil: 0,
      heat: null,
    },
    position: [x, POLE_CENTER_Y, POWER_LINE.z],
    rotation: IDENTITY_QUAT,
  });
  return [
    make(POWER_LINE.westPoleId, 'Utility Pole West', POWER_LINE.westX),
    make(POWER_LINE.eastPoleId, 'Utility Pole East', POWER_LINE.eastX),
  ];
}

function catenaryPoint(t: number, wireZ: number): Vec3 {
  return [
    POWER_LINE.westX + POLE_SPAN_M * t,
    INSULATOR_WORLD_Y - WIRE_SAG_M * 4 * t * (1 - t),
    wireZ,
  ];
}

/**
 * Installs the bendy, colliding, spring-tensioned power lines between the two utility poles.
 * Each wire combines:
 * 1. A gapless chain of solid dynamic capsule segments joined end-to-end by tension-only Box3D
 *    distance springs (so dropped crates/barrels rest solidly on the cable instead of slipping
 *    through gaps between point spheres, while the wire still bends, sags, and whips in waves).
 * 2. A tension-only macro distance spring between the two pole insulators (so punting a felled
 *    pole stretches the cables and snaps/boings the pole back like a spring).
 */
export function installPowerLines(physics: OpenYardPhysicsWorld): void {
  const westPole = physicsBodyHandle(physics, POWER_LINE.westPoleId);
  const eastPole = physicsBodyHandle(physics, POWER_LINE.eastPoleId);
  const linkInputs: YardPhysicsBodyInput3D[] = [];

  for (let wireIndex = 0; wireIndex < POWER_LINE.wireOffsetsZ.length; wireIndex += 1) {
    const zOffset = POWER_LINE.wireOffsetsZ[wireIndex]!;
    const wireZ = POWER_LINE.z + zOffset;
    for (let i = 0; i < POWER_LINE.segmentCount; i += 1) {
      const a = catenaryPoint(i / POWER_LINE.segmentCount, wireZ);
      const b = catenaryPoint((i + 1) / POWER_LINE.segmentCount, wireZ);
      const cx = (a[0] + b[0]) * 0.5;
      const cy = (a[1] + b[1]) * 0.5;
      const cz = (a[2] + b[2]) * 0.5;
      // Box3D capsules align along local +Y; rotate around Z so local -Y -> west end, +Y -> east end.
      const angle = Math.atan2(b[1] - a[1], b[0] - a[0]) - Math.PI * 0.5;
      const halfAngle = angle * 0.5;
      linkInputs.push({
        id: powerLineLinkId(wireIndex, i),
        body: {
          kind: 'dynamic',
          position: vec3(meters, cx, cy, cz),
          orientation: { x: 0, y: 0, z: Math.sin(halfAngle), w: Math.cos(halfAngle) },
          material: 'rubber',
          shape: {
            type: 'capsule',
            radius: meters(POWER_LINE.segmentRadius),
            halfHeight: meters(CAPSULE_HALF_HEIGHT_M),
          },
          mass: kilograms(0.032),
          linearDamping: perSecond(0.55),
          angularDamping: perSecond(2.0),
          filter: WORLD_FILTER,
        },
      });
    }
  }

  addPhysicsBodies(physics, linkInputs);

  const westTipLocal = vec3(meters, 0, -POWER_LINE.segmentHalfSpan, 0);
  const eastTipLocal = vec3(meters, 0, POWER_LINE.segmentHalfSpan, 0);

  physics.world.edit((edit) => {
    for (let wireIndex = 0; wireIndex < POWER_LINE.wireOffsetsZ.length; wireIndex += 1) {
      const zOffset = POWER_LINE.wireOffsetsZ[wireIndex]!;
      const insulatorAnchor = vec3(meters, 0, INSULATOR_LOCAL_Y, zOffset);
      const firstSeg = physicsBodyHandle(physics, powerLineLinkId(wireIndex, 0));
      const lastSeg = physicsBodyHandle(physics, powerLineLinkId(wireIndex, POWER_LINE.segmentCount - 1));

      // Pin the two outer capsule tips directly onto the ceramic insulators.
      edit.createJoint({
        type: 'point',
        bodyA: westPole,
        bodyB: firstSeg,
        anchorA: insulatorAnchor,
        anchorB: westTipLocal,
        collideConnected: false,
      });
      edit.createJoint({
        type: 'point',
        bodyA: eastPole,
        bodyB: lastSeg,
        anchorA: insulatorAnchor,
        anchorB: eastTipLocal,
        collideConnected: false,
      });

      // Join consecutive capsule tips end-to-end with tight, tension-only elastic springs.
      for (let i = 0; i < POWER_LINE.segmentCount - 1; i += 1) {
        const a = physicsBodyHandle(physics, powerLineLinkId(wireIndex, i));
        const b = physicsBodyHandle(physics, powerLineLinkId(wireIndex, i + 1));
        edit.createJoint({
          type: 'distance',
          bodyA: a,
          bodyB: b,
          anchorA: eastTipLocal,
          anchorB: westTipLocal,
          restLength: meters(JOINT_GAP_REST_M),
          minLength: meters(0),
          maxLength: meters(JOINT_GAP_MAX_M),
          frequencyHz: hertz(16.0),
          dampingRatio: 0.4,
          lowerSpringForce: newtons(-14),
          upperSpringForce: newtons(0),
          collideConnected: false,
        });
      }

      // Macro pole-to-pole spring: slack while standing, stretches elastically and snaps a punted pole back.
      edit.createJoint({
        type: 'distance',
        bodyA: westPole,
        bodyB: eastPole,
        anchorA: insulatorAnchor,
        anchorB: insulatorAnchor,
        restLength: meters(MACRO_SPRING_REST_M),
        minLength: meters(0),
        maxLength: meters(MACRO_SPRING_MAX_M),
        frequencyHz: hertz(1.15),
        dampingRatio: 0.16,
        lowerSpringForce: newtons(-180),
        upperSpringForce: newtons(0),
        collideConnected: true,
      });
    }
  });
}

export interface CapturedPowerLineJoint {
  readonly kind: 'point' | 'distance';
  readonly fracturedWasA: boolean;
  readonly otherBodyId: string;
  readonly otherAnchor: PhysicsVector3D<typeof meters extends (v: number) => infer U ? U : never>;
  readonly worldAnchor: Vec3;
  readonly collideConnected: boolean;
  readonly distanceSpec?: {
    readonly restLength?: ReturnType<typeof meters>;
    readonly minLength?: ReturnType<typeof meters>;
    readonly maxLength?: ReturnType<typeof meters>;
    readonly frequencyHz?: ReturnType<typeof hertz>;
    readonly dampingRatio?: number;
    readonly lowerSpringForce?: ReturnType<typeof newtons>;
    readonly upperSpringForce?: ReturnType<typeof newtons>;
  };
}

function isPowerLinePartner(bodyId: string | undefined): boolean {
  return Boolean(bodyId && (bodyId.startsWith(POWER_LINE.linkPrefix) || bodyId.startsWith(POWER_LINE.polePrefix)));
}

function findBodyKeyByNumericId(physics: OpenYardPhysicsWorld, targetId: bigint): string | undefined {
  for (const [key, id] of physics.bodyIds) {
    if (id === targetId) return key;
  }
  return undefined;
}

/**
 * Captures power-line joints attached to a body about to be fractured/replaced so they can be
 * transferred onto whichever surviving fragment still contains the insulator attachment point.
 */
export function capturePowerLineJoints(physics: OpenYardPhysicsWorld, bodyId: string): CapturedPowerLineJoint[] {
  if (!bodyId.startsWith(POWER_LINE.polePrefix)) return [];
  const numericId = physics.bodyIds.get(bodyId);
  if (numericId === undefined) return [];
  const { world } = physics;
  const handle = world.resolveBody(numericId);
  const jointHandles = world.readBodyJoints(handle);
  if (jointHandles.length === 0) return [];

  const captured: CapturedPowerLineJoint[] = [];
  const toRemove: ReturnType<typeof world.readBodyJoints>[number][] = [];
  for (const jointHandle of jointHandles) {
    const joint: PhysicsJoint3D = world.readJoint(jointHandle);
    if (joint.type !== 'point' && joint.type !== 'distance') continue;
    const fracturedWasA = joint.bodyA === numericId;
    const fracturedWasB = joint.bodyB === numericId;
    if (!fracturedWasA && !fracturedWasB) continue;
    const otherNumericId = fracturedWasA ? joint.bodyB : joint.bodyA;
    const otherBodyId = (fracturedWasA ? joint.bodyKeyB : joint.bodyKeyA) ?? findBodyKeyByNumericId(physics, otherNumericId);
    if (!otherBodyId || !isPowerLinePartner(otherBodyId)) continue;
    const localAnchor = fracturedWasA ? joint.anchorA : joint.anchorB;
    const otherAnchor = fracturedWasA ? joint.anchorB : joint.anchorA;
    const worldPt = world.readBodyWorldPoint(handle, localAnchor);
    toRemove.push(jointHandle);
    captured.push({
      kind: joint.type,
      fracturedWasA,
      otherBodyId,
      otherAnchor,
      worldAnchor: [worldPt.x, worldPt.y, worldPt.z],
      collideConnected: joint.collideConnected,
      ...(joint.type === 'distance' ? {
        distanceSpec: {
          restLength: joint.restLength,
          minLength: joint.minLength,
          maxLength: joint.maxLength,
          frequencyHz: joint.frequencyHz,
          dampingRatio: joint.dampingRatio,
          lowerSpringForce: joint.lowerSpringForce,
          upperSpringForce: joint.upperSpringForce,
        },
      } : {}),
    });
  }
  if (toRemove.length > 0) {
    world.edit((edit) => {
      for (const jointHandle of toRemove) edit.removeJoint(jointHandle);
    });
  }
  return captured;
}

/** Minimum squared distance from a local point to any occupied voxel center of a fragment. */
function nearestOccupiedVoxelDistanceSq(body: YardBody, localPoint: Vec3): number {
  const { dims, voxels } = body;
  const halfX = dims.x * 0.5;
  const halfY = dims.y * 0.5;
  const halfZ = dims.z * 0.5;
  let best = Number.POSITIVE_INFINITY;
  for (let z = 0; z < dims.z; z += 1) {
    const dz = (z + 0.5 - halfZ) * VOXEL_SIZE - localPoint[2];
    const dz2 = dz * dz;
    if (dz2 >= best) continue;
    for (let y = 0; y < dims.y; y += 1) {
      const dy = (y + 0.5 - halfY) * VOXEL_SIZE - localPoint[1];
      const dyz2 = dy * dy + dz2;
      if (dyz2 >= best) continue;
      const rowBase = y * dims.x + z * dims.x * dims.y;
      for (let x = 0; x < dims.x; x += 1) {
        if (voxels[rowBase + x] === 0) continue;
        const dx = (x + 0.5 - halfX) * VOXEL_SIZE - localPoint[0];
        const d2 = dx * dx + dyz2;
        if (d2 < best) best = d2;
      }
    }
  }
  return best;
}

const MAX_REATTACH_DISTANCE_M = 0.45;

/**
 * Re-attaches captured power-line joints to the surviving fragment that still owns the insulator
 * voxels around each wire endpoint. If the insulator itself was torched away, the cable releases.
 */
export function reattachPowerLineJoints(
  physics: OpenYardPhysicsWorld,
  captured: readonly CapturedPowerLineJoint[],
  fragments: readonly Fragment[],
): void {
  if (captured.length === 0 || fragments.length === 0) return;
  const { world } = physics;
  const toCreate: Array<{
    readonly entry: CapturedPowerLineJoint;
    readonly fragmentHandle: PhysicsBodyHandle3D;
    readonly otherHandle: PhysicsBodyHandle3D;
    readonly newLocalAnchor: ReturnType<typeof world.readBodyLocalPoint>;
  }> = [];

  for (const entry of captured) {
    const otherNumeric = physics.bodyIds.get(entry.otherBodyId);
    if (otherNumeric === undefined) continue;
    const otherHandle = world.resolveBody(otherNumeric);

    let bestFragment: Fragment | null = null;
    let bestHandle: PhysicsBodyHandle3D | null = null;
    let bestDistSq = MAX_REATTACH_DISTANCE_M * MAX_REATTACH_DISTANCE_M;

    for (const fragment of fragments) {
      const fragNumeric = physics.bodyIds.get(fragment.body.id);
      if (fragNumeric === undefined) continue;
      const fragHandle = world.resolveBody(fragNumeric);
      const motion = world.readMotion(fragHandle);
      const invQuat: readonly [number, number, number, number] = [
        -motion.orientation.x,
        -motion.orientation.y,
        -motion.orientation.z,
        motion.orientation.w,
      ];
      const localPt = rotate(
        sub(entry.worldAnchor, [motion.position.x, motion.position.y, motion.position.z]),
        invQuat,
      );
      const distSq = nearestOccupiedVoxelDistanceSq(fragment.body, localPt);
      if (distSq < bestDistSq) {
        bestDistSq = distSq;
        bestFragment = fragment;
        bestHandle = fragHandle;
      }
    }

    if (!bestFragment || !bestHandle) continue;
    const newLocalAnchor = world.readBodyLocalPoint(
      bestHandle,
      vec3(meters, entry.worldAnchor[0], entry.worldAnchor[1], entry.worldAnchor[2]),
    );
    toCreate.push({ entry, fragmentHandle: bestHandle, otherHandle, newLocalAnchor });
  }

  if (toCreate.length === 0) return;
  world.edit((edit) => {
    for (const { entry, fragmentHandle, otherHandle, newLocalAnchor } of toCreate) {
      const bodyA = entry.fracturedWasA ? fragmentHandle : otherHandle;
      const bodyB = entry.fracturedWasA ? otherHandle : fragmentHandle;
      const anchorA = entry.fracturedWasA ? newLocalAnchor : entry.otherAnchor;
      const anchorB = entry.fracturedWasA ? entry.otherAnchor : newLocalAnchor;
      if (entry.kind === 'point') {
        edit.createJoint({
          type: 'point',
          bodyA,
          bodyB,
          anchorA,
          anchorB,
          collideConnected: entry.collideConnected,
        });
      } else if (entry.distanceSpec) {
        edit.createJoint({
          type: 'distance',
          bodyA,
          bodyB,
          anchorA,
          anchorB,
          collideConnected: entry.collideConnected,
          ...entry.distanceSpec,
        });
      }
    }
  });
}
