import { pressCrane } from './scrapCrane';
import { pressFan } from './airTest';
import { pressDrop } from './dropTest';
import { pressSort } from './sortLine';
import { readShowcaseResults, stepShowcaseForces, type ShowcaseState } from './showcase';
import { resetLoadTest } from './loadTest';
import { STORAGE, type AttractionState } from './attractions';
import type { KinetixSeatState } from '@series-inc/rundot-syncplay/core/runtime';
import { applyPlayerSeats } from './playerSeats';
import { applyAttractionRequests, detachStorageCells, releasePendingStorage, startElevatorStep, finishElevatorStep, restackStorage, type StorageDetachOptions } from './storageRuntime';
import { STORAGE_CRATE_SPAWNS, STORAGE_STACK_ID, storageColumnIndex, storageCrateIndex, worldPointToStorageCell, type StorageCell } from './storageStack';
import { resolveUseTarget, type UseTarget } from './useTarget';
import { meters, metersPerSecond, newtonSeconds, vec3, type PhysicsContactData3D } from '@series-inc/rundot-syncplay/physics/3d';
import {
  DT,
  FLOOR_Y,
  GRAB_BREAK_DISTANCE,
  GRAB_FLOOR_CLEARANCE,
  GRAVITY_GUN_PUNT_RANGE,
  GRAVITY_GUN_PUNT_SPEED,
  HEAT,
  IMPACT_COOLDOWN_TICKS,
  TICK_RATE,
  MAX_RAY_DISTANCE,
  TORCH_RANGE,
  PLAYER_EYE_OFFSET,
  SHELL_PREFIX,
  THROW_BOOST,
  TORCH_INSET,
  TORCH_PULSE_TICKS,
  TORCH_RADIUS,
  TORCH_MAX_STROKE,
  VOXEL_SIZE,
  HIT_EVENT_THRESHOLD_MPS,
} from './constants';
import { WORLD_CATEGORY } from './cage';
import { fractureBody, fragmentVoxelBody, type FractureContact } from './fracture';
import { capturePowerLineJoints, reattachPowerLineJoints } from './powerLines';
import { nextLavaErosion } from './lava';
import { LAVA } from './liquidAssets';
import {
  BALLISTIC_DAMPING,
  BALLISTIC_TICKS,
  buttonAt,
  buttonTop,
  CATAPULT,
  catapultLaunchVelocity,
  CONVEYOR,
  DRUM_SPAWN,
  crossedHoop,
  buttonResetLeft,
  inCatapultBucket,
  MAX_DROPPED_DRUMS,
  nearHoop,
  type ButtonId,
} from './contraptions';
import { coolVoxels } from './heat';
import { waterEntry } from './water';
import { BLAST, blastDirection, blastFalloff, damageDrum, dentVoxels, EXPLOSION_SHOW_TICKS, FUEL_DRUM, hitDamage, scorchVoxels } from './fuelDrum';
import { fuelDrumPreset } from './props';
import { damageLamp, FLOODLIGHT, FLOODLIGHT_LENSES, floodlightLensByKey, lampHitDamage, lampsToRelight, LAMP_SHOW_TICKS, LIGHTS_OUT_TICKS, REPAIR_TICKS, wholeLamp } from './floodlights';
import { breakCrate, CRATE_BREAK, CRATE_BREAK_SHOW_TICKS, crateBreakLod, isBreakableCrate, type CrateBreakImpact } from './crateBreak';
import {
  allowedCrateCutFragments,
  applyCratePieceEdit,
  CRATE_PIECE_CAP,
  isCratePiece,
  preflightCrateBreak,
  pruneSplinterTimers,
  removeSplinterTimers,
  reservedWorldBodies,
  syncCratePieceOrder,
} from './cratePieceBudget';
import { collectImpacts, IMPACT_MIN_SPEED, keepImpacts, stepContacts } from './impacts';
import { SHELL_BOXES, shellBoxQuaternion } from './shell';
import type { ShellBox } from './setPieces';
import { stepBuggy } from './vehicle';
import { isRoadBarrel, resetRoadCar, stepRoadCourse, wreckRoadCar } from './roadRuntime';
import { ROAD } from './roadCourse';
import { stepPlayerFootMotion } from './movement';
import {
  beamBodySpace,
  beamEyeSpace,
  beamFollows,
  beamOpeningPoint,
  beamPath,
  behindEnd,
  portalEndCenter,
  RETURNS_PAIR_ID,
  routeAfterBodyCrossings,
  routeAfterEyeCrossing,
  toolPortalBlock,
  type PortalEndName,
} from './returns';
import { ANGLE_SCALE, LOOK_PITCH_LIMIT, TOOL, type Tool, type YardInput } from './input';
import { advanceHoldPoint, grabServo } from './grab';
import { add, clamp, dot, normalize, rotate, rotateInverse, scale, sub, type Vec3 } from './math';
import {
  addPhysicsBodies,
  halfExtents,
  voxelStats,
  isShell,
  launchPhysicsBody,
  makePhysicsBody,
  physicsBodyById,
  physicsBodyHandle,
  physicsBodyIds,
  bodyNameOf,
  poseOf,
  removePhysicsBodies,
  removePhysicsBody,
  fragmentizePhysicsBodies,
  replacePhysicsBody,
  shellBody,
  setPhysicsBodyLinearDamping,
  STORAGE_COLLIDER_SIDE_INSET,
  bodyLinearDamping,
  setPhysicsBodyVelocity,
  readDynamicBodyCenters,
  type OpenYardPhysicsWorld,
  type YardFragmentizeRequest,
  type YardPhysicsBody3D,
} from './physics';
import {
  createInitialPlayer,
  MAX_PAINT_MARKS,
  type ContraptionState,
  type FuelDrumState,
  type GrabState,
  type PaintMark,
  type PlayerState,
  type PlayerTool,
  type YardBody,
  type YardGameState,
  type YardStats,
  type ToolFeedback,
  type ToolResult,
} from './state';
import { beginPhase, endPhase, perfActive, perfCount } from '../perf/recorder';
import { freezeSettledStorageRubble, unfreezeStorageBodies, unfreezeStorageFromContacts, unfreezeStorageInRadius, unfreezeSupportedByMovingStorage } from './rubbleFreeze';
import { selectInlineCrateEvictions, selectSplinterRetirements, SPLINTER_CHECK_INTERVAL } from './splinterRetirement';

interface Hit {
  readonly bodyId: string;
  readonly distance: number;
  readonly point: Vec3;
  readonly normal: Vec3;
}

const HAMMER_REACH = 2.9;
const HAMMER_SPEED = 7;
/** Voxel carve radius and surface inset for a sledgehammer chunk whack. */
const HAMMER_RADIUS = 3.2;
const HAMMER_INSET = 0.85;
const HAMMER_IMPULSE_BOOST = 6.5;
const HAMMER_CHUNK_SPEED = 7.2;
const SPRAY_REACH = 8;
const SPRAY_PULSE_TICKS = 1;
const SOLVER_OVERFLOW_COLOR = 23;
const PAINT_SPACING = 0.085;
const ACTIVE_TOOL: Readonly<Record<Tool, PlayerTool>> = {
  [TOOL.hand]: 'gravity',
  [TOOL.torch]: 'torch',
  [TOOL.none]: 'gravity',
  [TOOL.hammer]: 'hammer',
  [TOOL.spray]: 'spray',
};

interface PendingFracture {
  readonly bodyId: string;
  readonly contact: FractureContact;
  readonly countsAsCut: boolean;
}

interface Working {
  showcase: ShowcaseState;
  attractions: AttractionState;
  readonly physics: OpenYardPhysicsWorld;
  bodies: YardBody[];
  players: PlayerState[];
  stats: YardStats;
  contraptions: ContraptionState;
  nextSerial: number;
  fractures: PendingFracture[];
  paint: readonly PaintMark[] | undefined;
  cratePieceOrder: readonly string[] | undefined;
  splinterTimers: YardGameState['splinterTimers'];
  /** The frame this step produces; stamps tool feedback. */
  readonly frame: number;
}

/** The first body, solid, or open aperture along the tool ray. */
type AimHit =
  | { readonly kind: 'body'; readonly body: YardBody; readonly hit: Hit }
  | { readonly kind: 'solid'; readonly point: Vec3; readonly normal: Vec3; readonly bodyId: string }
  | { readonly kind: 'portal'; readonly point: Vec3 }
  | { readonly kind: 'none'; readonly point: Vec3 };

interface AimRayOptions {
  /** Detach a hit fused storage crate (and its vertical column above) before returning it as a live body. */
  readonly detachFused?: boolean;
  /** Only detach fused crates within this distance (defaults to `maxDistance`). */
  readonly detachMaxDistance?: number;
  /** Whether newly detached crates wake immediately (default true; false for spray paint). */
  readonly wakeFused?: boolean;
}

function detachFusedCells(w: Working, cells: readonly StorageCell[], options?: StorageDetachOptions): void {
  if (cells.length === 0 && !options?.extraRemoveIds?.length) return;
  const result = detachStorageCells(w.physics, w.attractions, w.bodies, cells, options);
  w.attractions = result.attractions;
  w.bodies = result.bodies;
}

function aimRay(w: Working, origin: Vec3, direction: Vec3, maxDistance = MAX_RAY_DISTANCE, options?: AimRayOptions): AimHit {
  const end = add(origin, scale(direction, maxDistance));
  const portal = toolPortalBlock(w.physics.world, origin, end);
  if (portal && portal.distance <= 1e-5) return { kind: 'portal', point: portal.point };
  const hits = w.physics.world.raycast({
    x: meters(origin[0]), y: meters(origin[1]), z: meters(origin[2]),
    dx: direction[0], dy: direction[1], dz: direction[2],
    maxDistance: meters(portal?.distance ?? maxDistance),
    maxPortalDepth: 0,
    filter: { maskBits: WORLD_CATEGORY },
  });
  const first = hits[0];
  if (portal && (!first || first.distance >= portal.distance)) return { kind: 'portal', point: portal.point };
  if (!first) return { kind: 'none', point: end };
  const point: Vec3 = [first.point.x, first.point.y, first.point.z];
  const normal: Vec3 = [first.normal.x, first.normal.y, first.normal.z];
  const bodyId = bodyNameOf(first.bodyKey);
  if (bodyId === STORAGE_STACK_ID && options?.detachFused && first.distance <= (options.detachMaxDistance ?? maxDistance)) {
    const inside = sub(point, scale(normal, 0.04));
    const cell = worldPointToStorageCell(inside, w.attractions.storageHeights);
    if (cell) {
      detachFusedCells(w, [cell], { wake: options.wakeFused });
      const crateId = STORAGE_CRATE_SPAWNS[storageCrateIndex(cell.col, cell.row, cell.tier)]!.body.id;
      const body = findBody(w.bodies, crateId);
      if (body) {
        return {
          kind: 'body',
          body,
          hit: { bodyId: body.id, distance: first.distance, point, normal },
        };
      }
    }
  }
  const body = isShell(bodyId) ? undefined : findBody(w.bodies, bodyId);
  if (!body) return { kind: 'solid', point, normal, bodyId };
  return {
    kind: 'body',
    body,
    hit: { bodyId: body.id, distance: first.distance, point, normal },
  };
}

function toolFeedback(w: Working, result: ToolResult, point: Vec3): ToolFeedback {
  return { result, point, frame: w.frame };
}

/** Feedback for a gravity gun ray that found nothing it can act on. */
function refusal(w: Working, aim: AimHit): ToolFeedback {
  return aim.kind === 'none' ? toolFeedback(w, 'miss', aim.point) : toolFeedback(w, 'blocked', aim.kind === 'body' ? aim.hit.point : aim.point);
}

function worldToVoxel(body: YardBody, physics: YardPhysicsBody3D, worldPoint: Vec3): Vec3 {
  const pose = poseOf(physics);
  const local = rotateInverse(sub(worldPoint, pose.position), pose.rotation);
  return [
    local[0] / VOXEL_SIZE + (body.dims.x - 1) * 0.5,
    local[1] / VOXEL_SIZE + (body.dims.y - 1) * 0.5,
    local[2] / VOXEL_SIZE + (body.dims.z - 1) * 0.5,
  ];
}

/** Lowest approach speed (m/s) of a hit that the game reads. */
const MIN_HIT_SPEED = Math.min(IMPACT_MIN_SPEED, FUEL_DRUM.minHitSpeed, FLOODLIGHT.minHitSpeed, CRATE_BREAK.speed);
if (!(MIN_HIT_SPEED > HIT_EVENT_THRESHOLD_MPS)) {
  throw new Error(`WRECK_YARD_HIT_EVENT_THRESHOLD: world threshold ${HIT_EVENT_THRESHOLD_MPS} must be below the lowest read speed ${MIN_HIT_SPEED}`);
}

/** Index of each body id to its first position, per body list. A step replaces `w.bodies` instead of editing it. */
const BODY_INDEX = new WeakMap<readonly YardBody[], { readonly length: number; readonly rows: ReadonlyMap<string, number> }>();

/** Same result as `bodies.find((body) => body.id === id)`, without a scan on each call. */
function findBody(bodies: readonly YardBody[], id: string): YardBody | undefined {
  let index = BODY_INDEX.get(bodies);
  if (!index || index.length !== bodies.length) {
    const rows = new Map<string, number>();
    for (let row = 0; row < bodies.length; row += 1) {
      const key = bodies[row]!.id;
      if (!rows.has(key)) rows.set(key, row);
    }
    index = { length: bodies.length, rows };
    BODY_INDEX.set(bodies, index);
  }
  const row = index.rows.get(id);
  if (row === undefined) return undefined;
  const body = bodies[row]!;
  if (body.id !== id) throw new Error(`WRECK_YARD_BODY_LIST_EDITED: ${id} moved after the list was indexed`);
  return body;
}

function getPlayerRay(player: PlayerState): { origin: Vec3; direction: Vec3 } {
  const eye: Vec3 = [player.x, player.y + PLAYER_EYE_OFFSET, player.z];
  const sinY = Math.sin(player.yaw);
  const cosY = Math.cos(player.yaw);
  const sinP = Math.sin(player.pitch);
  const cosP = Math.cos(player.pitch);

  const dir: Vec3 = [-sinY * cosP, sinP, -cosY * cosP];
  return { origin: eye, direction: dir };
}

function stepPlayerMovement(player: PlayerState, input: YardInput, w: Working, buggy: YardPhysicsBody3D | undefined, useTarget: UseTarget | null): PlayerState {
  const yaw = input.yaw / ANGLE_SCALE;
  const pitch = clamp(input.pitch / ANGLE_SCALE, -LOOK_PITCH_LIMIT, LOOK_PITCH_LIMIT);

  // Check buggy vehicle interaction
  let ridingVehicle = Boolean(player.ridingVehicle);

  if (buggy) {
    if (useTarget?.kind === 'buggy') {
      ridingVehicle = true;
    } else if (ridingVehicle && (input.jetpack || useTarget?.kind === 'exit-buggy')) {
      ridingVehicle = false;
      const chassisYaw = Math.atan2(
        2 * (buggy.orientation.w * buggy.orientation.y + buggy.orientation.x * buggy.orientation.z),
        1 - 2 * (buggy.orientation.y * buggy.orientation.y + buggy.orientation.z * buggy.orientation.z),
      );
      // Cleanly dismount to driver's side of the buggy
      return {
        ...player,
        x: buggy.x + Math.cos(chassisYaw) * 1.8,
        y: buggy.y + 0.2,
        z: buggy.z - Math.sin(chassisYaw) * 1.8,
        vx: 0,
        vy: 0,
        vz: 0,
        grounded: true,
        ridingVehicle: false,
        wasSecondaryPressed: input.secondary,
      };
    }
  } else {
    ridingVehicle = false;
  }

  if (ridingVehicle && buggy) {
    return {
      ...player,
      x: buggy.x,
      y: buggy.y + 0.28,
      z: buggy.z + 0.12,
      vx: buggy.vx,
      vy: buggy.vy,
      vz: buggy.vz,
      yaw,
      pitch,
      grounded: true,
      fuel: 100,
      jetpackActive: false,
      activeTool: 'none' as PlayerTool,
      ridingVehicle: true,
      wasSecondaryPressed: input.secondary,
    };
  }

  const moved = stepPlayerFootMotion(w.physics.world, player, input);
  const activeTool = ACTIVE_TOOL[input.tool];
  const eyeCrossing = grabAfterEyeCrossing(player.grab, moved.portalEntered);

  return {
    ...player,
    x: moved.x,
    y: moved.y,
    z: moved.z,
    portalTeleports: (player.portalTeleports + (moved.portalEntered ? 1 : 0)) >>> 0,
    grab: eyeCrossing.grab,
    torch: moved.portalEntered ? null : player.torch,
    vx: moved.vx,
    vy: moved.vy,
    vz: moved.vz,
    yaw: moved.yaw,
    pitch: moved.pitch,
    grounded: moved.grounded,
    fuel: moved.fuel,
    jetpackActive: moved.jetpackActive,
    activeTool,
    feedback: eyeCrossing.lostAt !== null
      ? toolFeedback(w, 'blocked', portalEndCenter(eyeCrossing.lostAt))
      : (activeTool === 'hammer' || activeTool === 'spray') && player.activeTool !== activeTool ? null : player.feedback,
    ridingVehicle: false,
  };
}


function grabAim(body: YardBody, ray: { origin: Vec3; direction: Vec3 }, distance: number): Vec3 {
  const aim = add(ray.origin, scale(ray.direction, distance));
  const floorY = FLOOR_Y + halfExtents(body.dims)[1] + GRAB_FLOOR_CLEARANCE;
  return [aim[0], Math.max(aim[1], floorY), aim[2]];
}

/**
 * The player crossed a portal: the beam route changes, or the hold ends.
 * `lostAt` is the end the player came out of, where the blocked cue shows.
 */
function grabAfterEyeCrossing(grab: GrabState | null, entered: PortalEndName | null): { readonly grab: GrabState | null; readonly lostAt: PortalEndName | null } {
  if (!grab || entered === null) return { grab, lostAt: null };
  const route = routeAfterEyeCrossing(grab.portal, entered);
  return route.kind === 'lost' ? { grab: null, lostAt: route.cueAt } : { grab: { ...grab, portal: route.portal }, lostAt: null };
}

/** The aim point in the held body's space. */
function grabAimInBodySpace(w: Working, ray: { origin: Vec3; direction: Vec3 }, grab: GrabState): Vec3 {
  return beamBodySpace(grabAim(findBody(w.bodies, grab.bodyId)!, ray, grab.distance), grab.portal);
}

/**
 * The point where the beam breaks, or null. The beam must reach the held body
 * along its route. Each body-space hold point must be reachable straight or
 * through the route's end; a point beside the opening or behind a face blocks.
 */
function grabBeamBlock(w: Working, ray: { origin: Vec3 }, grab: GrabState, holdPoints: readonly Vec3[]): { readonly point: Vec3 } | null {
  const held = physicsBodyById(w.physics, grab.bodyId)!;
  const heldPoint: Vec3 = [held.x, held.y, held.z];
  const heldEye = beamEyeSpace(heldPoint, grab.portal);
  const toBody = beamPath(w.physics.world, ray.origin, heldEye);
  if (!beamFollows(toBody, grab.portal)) {
    if (toBody.kind !== 'clear') return toBody;
    // A routed beam that misses the opening breaks at the player's entry end, in view.
    return { point: grab.portal === null ? heldPoint : beamOpeningPoint(grab.portal, ray.origin, heldEye) };
  }
  for (const point of holdPoints) {
    const holdEye = beamEyeSpace(point, grab.portal);
    const toHold = beamPath(w.physics.world, ray.origin, holdEye);
    if (toHold.kind === 'blocked') return toHold;
    if (toHold.kind === 'through' && grab.portal !== null && toHold.end !== grab.portal) return toHold;
    // A routed hold point past the entry plane must pass through the opening, not beside it.
    if (toHold.kind === 'clear' && grab.portal !== null && behindEnd(grab.portal, holdEye)) {
      return { point: beamOpeningPoint(grab.portal, ray.origin, holdEye) };
    }
  }
  return null;
}

function shortestAngleDelta(from: number, to: number): number {
  let delta = (to - from) % (Math.PI * 2);
  if (delta > Math.PI) delta -= Math.PI * 2;
  else if (delta <= -Math.PI) delta += Math.PI * 2;
  return delta;
}

function stepHand(
  w: Working,
  input: YardInput,
  player: PlayerState,
  ray: { origin: Vec3; direction: Vec3 },
  previousYaw: number,
): PlayerState {
  const wasGrabbing = player.grab !== null;
  let grab = player.grab;
  if (grab && !findBody(w.bodies, grab.bodyId)) grab = null;
  let feedback = player.feedback;

  if (input.drop) {
    return { ...player, grab: null, torch: null, torchTicks: 0,
      wasPressed: input.pressed, wasSecondaryPressed: input.secondary };
  }

  if (grab) {
    const portal = grabBeamBlock(w, ray, grab, input.pressed ? [grabAimInBodySpace(w, ray, grab)] : []);
    if (portal) {
      return { ...player, grab: null, torch: null, torchTicks: 0,
        wasPressed: input.pressed, wasSecondaryPressed: input.secondary,
        feedback: toolFeedback(w, 'blocked', portal.point) };
    }
  }

  // Secondary action: Gravity Gun PUNT
  if (input.secondary && !player.wasSecondaryPressed) {
    let punt: { bodyId: string; point: Vec3 } | null = null;
    if (grab) {
      const held = physicsBodyById(w.physics, grab.bodyId)!;
      punt = { bodyId: grab.bodyId, point: [held.x, held.y, held.z] };
    } else {
      const aim = aimRay(w, ray.origin, ray.direction, MAX_RAY_DISTANCE, { detachFused: true, detachMaxDistance: GRAVITY_GUN_PUNT_RANGE });
      if (aim.kind === 'body' && aim.body.motion === 'dynamic' && aim.hit.distance <= GRAVITY_GUN_PUNT_RANGE) {
        punt = { bodyId: aim.body.id, point: aim.hit.point };
      } else {
        feedback = refusal(w, aim);
      }
    }
    if (punt) {
      unfreezeStorageBodies(w.physics, w.bodies, [punt.bodyId], { radius: 1.3 });
      const puntVel: Vec3 = [
        ray.direction[0] * GRAVITY_GUN_PUNT_SPEED * DT,
        (ray.direction[1] * GRAVITY_GUN_PUNT_SPEED + 2.0) * DT,
        ray.direction[2] * GRAVITY_GUN_PUNT_SPEED * DT,
      ];
      setPhysicsBodyVelocity(w.physics, punt.bodyId, puntVel);
      w.stats = { ...w.stats, throws: w.stats.throws + 1 };
      const punted = findBody(w.bodies, punt.bodyId);
      if (punted && drumOf(w, punt.bodyId)) {
        // A punt from range dents the drum where it hits; a punt of a held drum only adds damage.
        const dentAt = grab ? null : worldToVoxel(punted, physicsBodyById(w.physics, punt.bodyId)!, punt.point);
        hurtDrum(w, punt.bodyId, FUEL_DRUM.puntDamage, dentAt);
      }
      return {
        ...player,
        grab: null,
        torch: null,
        torchTicks: 0,
        wasPressed: input.pressed,
        wasSecondaryPressed: true,
        feedback: toolFeedback(w, 'punt', punt.point),
      };
    }
  }

  // Primary action: Gravity Gun LEVITATE / HOLD
  if (input.pressed && !player.wasPressed && !grab) {
    const aim = aimRay(w, ray.origin, ray.direction, MAX_RAY_DISTANCE, { detachFused: true });
    const physics = aim.kind === 'body' ? physicsBodyById(w.physics, aim.body.id) : undefined;
    if (aim.kind === 'body' && aim.body.motion === 'dynamic' && physics) {
      const distance = clamp(aim.hit.distance, 2.5, 6.0);
      const portal = toolPortalBlock(w.physics.world, ray.origin, add(ray.origin, scale(ray.direction, distance)));
      grab = {
        bodyId: aim.body.id,
        distance: portal ? Math.max(0, portal.distance - 0.01) : distance,
        target: [physics.x, physics.y, physics.z],
        targetVelocity: [0, 0, 0],
        portal: null,
      };
      const blocked = grabBeamBlock(w, ray, grab, [grabAimInBodySpace(w, ray, grab)]);
      if (blocked) {
        grab = null;
        feedback = toolFeedback(w, 'blocked', blocked.point);
      } else {
        unfreezeStorageBodies(w.physics, w.bodies, [aim.body.id], { radius: 0.9 });
        feedback = toolFeedback(w, 'grab', aim.hit.point);
      }
    } else {
      const button = aim.kind === 'solid' ? buttonAt(aim.point) : null;
      feedback = button ? pressButton(w, button) : refusal(w, aim);
    }
  }

  if (grab && input.pressed) {
    const hold = advanceHoldPoint({ point: grab.target, velocity: grab.targetVelocity }, grabAimInBodySpace(w, ray, grab));
    const portal = grabBeamBlock(w, ray, grab, [hold.point]);
    if (portal) {
      grab = null;
      feedback = toolFeedback(w, 'blocked', portal.point);
    } else {
      const physics = physicsBodyById(w.physics, grab.bodyId)!;
      const position: Vec3 = [physics.x, physics.y, physics.z];
      const gap = sub(hold.point, position);
      if (gap[0] * gap[0] + gap[1] * gap[1] + gap[2] * gap[2] > GRAB_BREAK_DISTANCE * GRAB_BREAK_DISTANCE) {
        // Release a body that stays too far from the hold point.
        grab = null;
      } else {
        const yawDelta = wasGrabbing ? shortestAngleDelta(previousYaw, player.yaw) : 0;
        const applied = grabServo(w.physics.world, physicsBodyHandle(w.physics, grab.bodyId), hold, [0, 0, 0], yawDelta);
        grab = applied ? { ...grab, target: hold.point, targetVelocity: hold.velocity } : null;
      }
    }
  } else if (grab && !input.pressed) {
    const physics = physicsBodyById(w.physics, grab.bodyId)!;
    setPhysicsBodyVelocity(w.physics, grab.bodyId, scale([physics.vx, physics.vy, physics.vz], THROW_BOOST));
    w.stats = { ...w.stats, throws: w.stats.throws + 1 };
    feedback = toolFeedback(w, 'throw', [physics.x, physics.y, physics.z]);
    grab = null;
  }

  return {
    ...player,
    grab,
    torch: null,
    torchTicks: 0,
    wasPressed: input.pressed,
    wasSecondaryPressed: input.secondary,
    feedback,
  };
}

function stepTorch(
  w: Working,
  input: YardInput,
  player: PlayerState,
  ray: { origin: Vec3; direction: Vec3 },
): PlayerState {
  if (!input.pressed) {
    return {
      ...player,
      grab: null,
      torch: null,
      torchTicks: 0,
      wasPressed: false,
      wasSecondaryPressed: input.secondary,
    };
  }

  // Water puts the flame out: it reaches only to the water surface, and not at all under water.
  const water = waterEntry(ray.origin, ray.direction, TORCH_RANGE);
  const aim: AimHit = water === 0
    ? { kind: 'none', point: ray.origin }
    : aimRay(w, ray.origin, ray.direction, water ?? TORCH_RANGE, { detachFused: true });
  if (aim.kind === 'none' && water !== null) {
    return {
      ...player,
      grab: null,
      torch: null,
      torchTicks: 0,
      wasPressed: true,
      wasSecondaryPressed: input.secondary,
      feedback: toolFeedback(w, 'quench', aim.point),
    };
  }
  if (aim.kind !== 'body') {
    // A wall or other static solid throws sparks without cutting; open air or anything
    // past TORCH_RANGE shows only the flame.
    if (aim.kind === 'solid') keepFlameHeat(w, aim.point);
    return {
      ...player,
      grab: null,
      torch: null,
      torchTicks: 0,
      wasPressed: true,
      wasSecondaryPressed: input.secondary,
      feedback: toolFeedback(w, aim.kind === 'none' ? 'miss' : 'scorch', aim.point),
    };
  }
  const { body, hit } = aim;
  unfreezeStorageBodies(w.physics, w.bodies, [body.id], { radius: 0 });
  const feedback = toolFeedback(w, 'cut', hit.point);

  const physics = physicsBodyById(w.physics, body.id)!;
  const pose = poseOf(physics);
  const localNormal = rotateInverse(hit.normal, pose.rotation);
  const surface = worldToVoxel(body, physics, hit.point);
  const point = sub(surface, scale(localNormal, TORCH_INSET));
  const sameBody = player.torch?.bodyId === body.id;
  const previous = sameBody ? player.torch!.prev : point;
  const delta = sub(point, previous);
  const prev = Math.hypot(...delta) <= TORCH_MAX_STROKE ? previous : point;
  const torchTicks = sameBody ? player.torchTicks + 1 : 1;

  if (drumOf(w, body.id)) {
    // The torch does not cut a drum: it heats it until it is lit.
    hurtDrum(w, body.id, FUEL_DRUM.torchDamagePerTick, null);
    if (torchTicks % TORCH_PULSE_TICKS === 0) {
      const heated = findBody(w.bodies, body.id)!;
      w.bodies = w.bodies.map((entry) => (entry.id === body.id
        ? { ...heated, voxels: scorchVoxels(heated.dims, heated.voxels, surface), heat: { frame: w.frame, at: surface } }
        : entry));
    }
    return {
      ...player,
      grab: null,
      torch: { bodyId: body.id, prev: point },
      torchTicks,
      wasPressed: true,
      wasSecondaryPressed: input.secondary,
      feedback,
    };
  }

  if (torchTicks % TORCH_PULSE_TICKS === 0) {
    w.fractures.push({
      bodyId: body.id,
      countsAsCut: true,
      contact: {
        start: prev,
        end: point,
        through: prev,
        throughEnd: point,
        radius: TORCH_RADIUS,
        worldPoint: hit.point,
        impulseBoost: 0,
      },
    });
    return {
      ...player,
      grab: null,
      torch: { bodyId: body.id, prev: point },
      torchTicks,
      wasPressed: true,
      wasSecondaryPressed: input.secondary,
      feedback,
    };
  }
  return {
    ...player,
    grab: null,
    torch: { bodyId: body.id, prev },
    torchTicks,
    wasPressed: true,
    wasSecondaryPressed: input.secondary,
    feedback,
  };
}

function clearToolActions(player: PlayerState, input: YardInput): PlayerState {
  return {
    ...player,
    grab: null,
    torch: null,
    torchTicks: 0,
    wasPressed: input.pressed,
    wasSecondaryPressed: input.secondary,
  };
}

function stepHammer(w: Working, input: YardInput, player: PlayerState, ray: ReturnType<typeof getPlayerRay>): PlayerState {
  const next = clearToolActions(player, input);
  if (!input.pressed || player.wasPressed) return next;
  const aim = aimRay(w, ray.origin, ray.direction, HAMMER_REACH, { detachFused: true });
  if (aim.kind !== 'body') return { ...next, feedback: refusal(w, aim) };
  const world = w.physics.world;
  if (aim.body.motion === 'dynamic') {
    unfreezeStorageBodies(w.physics, w.bodies, [aim.body.id], { radius: 1.4 });
  }
  const handle = physicsBodyHandle(w.physics, aim.body.id);
  const { mass } = world.readMotion(handle);
  if (aim.body.motion === 'dynamic') {
    world.applyImpulse(handle, vec3(newtonSeconds, ray.direction, mass * HAMMER_SPEED), vec3(meters, aim.hit.point));
  }
  const physics = physicsBodyById(w.physics, aim.body.id);
  if (isBreakableCrate(aim.body, w.frame) && !w.fractures.some((pending) => pending.bodyId === aim.body.id)) {
    smashCrates(w, [{ body: aim.body, at: aim.hit.point }], w.frame);
  } else if (drumOf(w, aim.body.id)) {
    const surface = physics ? worldToVoxel(aim.body, physics, aim.hit.point) : null;
    hurtDrum(w, aim.body.id, hitDamage(HAMMER_SPEED), surface);
  } else if (physics && !aim.body.crateShell && !w.fractures.some((pending) => pending.bodyId === aim.body.id)) {
    const pose = poseOf(physics);
    const localNormal = rotateInverse(aim.hit.normal, pose.rotation);
    const surface = worldToVoxel(aim.body, physics, aim.hit.point);
    const point = sub(surface, scale(localNormal, HAMMER_INSET));
    w.fractures.push({
      bodyId: aim.body.id,
      countsAsCut: false,
      contact: {
        start: point,
        end: point,
        through: point,
        throughEnd: point,
        radius: HAMMER_RADIUS,
        worldPoint: aim.hit.point,
        impulseBoost: HAMMER_IMPULSE_BOOST,
        strikeDirection: ray.direction,
        scorch: false,
        ejectChunk: (aim.body.storageBay
          ? (w.cratePieceOrder?.length ?? 0) + 1 <= CRATE_PIECE_CAP
            && reservedWorldBodies(w.physics.bodyIds.size, w.attractions, w.physics.bodyIds.has(STORAGE_STACK_ID)) + 1 <= CRATE_BREAK.bodyBudget
          : w.physics.bodyIds.size < CRATE_BREAK.bodyBudget)
          ? { normal: normalize(aim.hit.normal), speed: HAMMER_CHUNK_SPEED }
          : undefined,
      },
    });
  }
  return { ...next, feedback: toolFeedback(w, 'bash', aim.hit.point) };
}

function isPaintableSolid(bodyId: string): boolean {
  if (!isShell(bodyId) || bodyId === ROAD.magnetId || floodlightLensByKey(bodyId)) return false;
  const id = bodyId.slice(SHELL_PREFIX.length);
  return !id.includes('belt');
}

function stepSpray(w: Working, input: YardInput, player: PlayerState, ray: ReturnType<typeof getPlayerRay>): PlayerState {
  const next = clearToolActions(player, input);
  if (!input.pressed || (player.wasPressed && w.frame % SPRAY_PULSE_TICKS !== 0)) return next;
  const aim = aimRay(w, ray.origin, ray.direction, SPRAY_REACH, { detachFused: true, wakeFused: false });

  let targetBodyId: string | undefined;
  let position: Vec3;
  let normal: Vec3;
  let feedbackPoint: Vec3;

  if (aim.kind === 'solid' && isPaintableSolid(aim.bodyId)) {
    position = aim.point;
    normal = normalize(aim.normal);
    feedbackPoint = aim.point;
  } else if (aim.kind === 'body') {
    const view = physicsBodyById(w.physics, aim.body.id);
    if (!view) return { ...next, feedback: refusal(w, aim) };
    const pose = poseOf(view);
    const localNormal = normalize(rotateInverse(aim.hit.normal, pose.rotation));
    let localPos = rotateInverse(sub(aim.hit.point, pose.position), pose.rotation);
    // Intact storage crates have an inset X/Z box collider while rendering at full size;
    // push side marks outward to the visible crate face so they are never buried inside the mesh.
    const insetStorageCrate = aim.body.renderModel === 'shipping-crate'
      && aim.body.storageBay === 'storage'
      && voxelStats(aim.body.voxels).occupiedCount === aim.body.voxels.length;
    if (insetStorageCrate) {
      localPos = [
        localPos[0] + localNormal[0] * STORAGE_COLLIDER_SIDE_INSET,
        localPos[1],
        localPos[2] + localNormal[2] * STORAGE_COLLIDER_SIDE_INSET,
      ];
    }
    targetBodyId = aim.body.id;
    position = localPos;
    normal = localNormal;
    feedbackPoint = aim.hit.point;
  } else {
    return { ...next, feedback: refusal(w, aim) };
  }

  const marks = w.paint ?? [];
  for (let index = marks.length - 1; index >= 0; index -= 1) {
    const mark = marks[index]!;
    if (mark.slot !== player.slot) continue;
    if (mark.bodyId === targetBodyId
      && Math.hypot(...sub(mark.position, position)) < PAINT_SPACING
      && mark.normal[0] * normal[0] + mark.normal[1] * normal[1] + mark.normal[2] * normal[2] > 0.99) {
      return { ...next, feedback: toolFeedback(w, 'paint', feedbackPoint) };
    }
    break;
  }
  const nextMark: PaintMark = targetBodyId === undefined
    ? { position, normal, slot: player.slot }
    : { position, normal, slot: player.slot, bodyId: targetBodyId };
  w.paint = [...marks.slice(1 - MAX_PAINT_MARKS), nextMark];
  return { ...next, feedback: toolFeedback(w, 'paint', feedbackPoint) };
}

function prunePaintMarks(
  paint: readonly PaintMark[] | undefined,
  previousBodies: readonly YardBody[],
  currentBodies: readonly YardBody[],
  bodyIds: ReadonlyMap<string, unknown>,
): readonly PaintMark[] | undefined {
  if (!paint || paint.length === 0) return paint;
  let hasAttached = false;
  for (let i = 0; i < paint.length; i += 1) {
    if (paint[i]!.bodyId !== undefined) { hasAttached = true; break; }
  }
  if (!hasAttached) return paint;
  let changed = false;
  const kept: PaintMark[] = [];
  for (let i = 0; i < paint.length; i += 1) {
    const mark = paint[i]!;
    if (mark.bodyId === undefined) { kept.push(mark); continue; }
    if (!bodyIds.has(mark.bodyId)) { changed = true; continue; }
    if (previousBodies !== currentBodies) {
      const prev = previousBodies.find((b) => b.id === mark.bodyId);
      const curr = currentBodies.find((b) => b.id === mark.bodyId);
      if (!curr || (prev && (prev.dims.x !== curr.dims.x || prev.dims.y !== curr.dims.y || prev.dims.z !== curr.dims.z))) {
        changed = true;
        continue;
      }
    }
    kept.push(mark);
  }
  return changed ? kept : paint;
}

function stepPlayer(w: Working, slot: number, input: YardInput): PlayerState {
  const before = w.players[slot]!;
  const grabbedId = before.grab ? w.physics.bodyIds.get(before.grab.bodyId) : undefined;
  const torchedId = before.torch ? w.physics.bodyIds.get(before.torch.bodyId) : undefined;
  const player = stepPlayerActions(w, slot, input);
  // Tool references must not transfer to a replacement with the same key.
  return {
    ...player, wasUsePressed: input.use,
    grab: player.grab && player.grab.bodyId === before.grab?.bodyId && w.physics.bodyIds.get(player.grab.bodyId) !== grabbedId ? null : player.grab,
    torch: player.torch && player.torch.bodyId === before.torch?.bodyId && w.physics.bodyIds.get(player.torch.bodyId) !== torchedId ? null : player.torch,
  };
}

/** Use selects one object. The right mouse button punts. */
function stepPlayerActions(w: Working, slot: number, input: YardInput): PlayerState {
  const initial = w.players[slot] ?? createInitialPlayer(slot);
  const buggy = physicsBodyById(w.physics, 'vehicle-chassis');
  const useEdge = input.use && !initial.wasUsePressed;
  const target = useEdge ? resolveUseTarget(initial, w.players, buggy && [buggy.x, buggy.y, buggy.z], w.contraptions, w.frame) : null;
  if (target?.kind === 'restack') {
    const restacked = restackStorage(w.physics, w.attractions, w.bodies, w.players, w.frame);
    w.attractions = restacked.attractions;
    w.bodies = restacked.bodies;
    if (restacked.removedIds.size > 0) {
      w.cratePieceOrder = applyCratePieceEdit(w.cratePieceOrder, restacked.removedIds, []);
      w.splinterTimers = removeSplinterTimers(w.splinterTimers, restacked.removedIds);
    }
  }
  const moved = stepPlayerMovement(w.players[slot] ?? initial, input, w, buggy, target);
  if (target?.kind === 'button') {
    return { ...moved, wasPressed: input.pressed, wasSecondaryPressed: input.secondary, feedback: pressButton(w, target.id) };
  }
  if (moved.ridingVehicle) {
    return {
      ...moved,
      grab: null,
      torch: null,
      torchTicks: 0,
      wasPressed: input.pressed,
      wasSecondaryPressed: input.secondary,
    };
  }
  const ray = getPlayerRay(moved);

  switch (input.tool) {
    case TOOL.hand:
      return stepHand(w, input, moved, ray, initial.yaw);
    case TOOL.torch:
      return stepTorch(w, input, moved, ray);
    case TOOL.hammer:
      return stepHammer(w, input, moved, ray);
    case TOOL.spray:
      return stepSpray(w, input, moved, ray);
    case TOOL.none:
      return {
        ...moved,
        grab: null,
        torch: null,
        torchTicks: 0,
        wasPressed: input.pressed,
        wasSecondaryPressed: input.secondary,
      };
    default: {
      const unreachable: never = input.tool;
      throw new Error(`WRECK_YARD_TOOL_INVALID: ${String(unreachable)}`);
    }
  }
}

/**
 * Where a contact touches `body`, in voxel space and world space. The contact
 * point is shared by both bodies and can sit a few cm off this body's surface;
 * then it is projected onto this body along the contact normal.
 */
function contactOnBody(w: Working, body: YardBody, numericId: PhysicsContactData3D['bodyA'], contact: PhysicsContactData3D): { local: Vec3; worldPoint: Vec3 } | null {
  const physics = physicsBodyById(w.physics, body.id)!;
  let worldPoint: Vec3 = [contact.point.x, contact.point.y, contact.point.z];
  let local = worldToVoxel(body, physics, worldPoint);
  if (local.some((v, axis) => v < -1 || v > [body.dims.x, body.dims.y, body.dims.z][axis]!)) {
    const sign = numericId === contact.bodyA ? 1 : -1;
    const outward: Vec3 = [contact.normal.x * sign, contact.normal.y * sign, contact.normal.z * sign];
    const distance = Math.hypot(...halfExtents(body.dims)) + VOXEL_SIZE;
    const hit = w.physics.world.raycast({
      x: meters(physics.x + outward[0] * distance),
      y: meters(physics.y + outward[1] * distance),
      z: meters(physics.z + outward[2] * distance),
      dx: -outward[0], dy: -outward[1], dz: -outward[2],
      maxDistance: meters(distance * 2),
    }).find((entry) => entry.bodyId === numericId);
    if (!hit) return null;
    worldPoint = [hit.point.x, hit.point.y, hit.point.z];
    local = worldToVoxel(body, physics, worldPoint);
  }
  return { local, worldPoint };
}

/**
 * Hits damage fuel drums (a dent and damage) and nothing else: only the torch
 * and blasts change a voxel shape.
 */
function queueDrumHits(w: Working, contacts: readonly PhysicsContactData3D[], frame: number): void {
  for (const contact of contacts) {
    const speed = contact.approachSpeed;
    if (speed < FUEL_DRUM.minHitSpeed) continue;
    for (const [numericId, key] of [[contact.bodyA, contact.bodyKeyA], [contact.bodyB, contact.bodyKeyB]] as const) {
      const id = bodyNameOf(key);
      if (!drumOf(w, id)) continue;
      const body = findBody(w.bodies, id);
      if (!body || frame < body.impactCooldownUntil) continue;
      const carCrash = isRoadBarrel(id) && speed >= ROAD.crashSpeed
        && (contact.bodyKeyA === 'vehicle-chassis' || contact.bodyKeyB === 'vehicle-chassis');
      const damage = carCrash ? FUEL_DRUM.maxDamage : hitDamage(speed);
      if (damage <= 0) continue;
      hurtDrum(w, id, damage, contactOnBody(w, body, numericId, contact)?.local ?? null, carCrash ? ROAD.crashFuseTicks : FUEL_DRUM.fuseTicks);
      setImpactCooldown(w, id, frame);
    }
  }
}

/**
 * Hits from yard bodies damage the floodlight lenses. A lamp that takes damage
 * flickers. A lens at full damage breaks: it leaves the physics world, and the
 * state records the smash for the render and the sound.
 */
function hitFloodlights(w: Working, contacts: readonly PhysicsContactData3D[], frame: number): void {
  for (const contact of contacts) {
    if (contact.approachSpeed < FLOODLIGHT.minHitSpeed) continue;
    const keys = [contact.bodyKeyA, contact.bodyKeyB];
    const lensKey = keys.find((key) => floodlightLensByKey(key) !== undefined);
    const lens = floodlightLensByKey(lensKey);
    if (!lens) continue;
    const hitter = keys.some((key) => key !== undefined && key !== lensKey && findBody(w.bodies, bodyNameOf(key)) !== undefined);
    if (hitter) hurtLamp(w, lens.lampId, lampHitDamage(contact.approachSpeed), frame);
  }
}

/** Adds damage to one lamp. A lamp that breaks leaves the world; the fourth one starts lights out. */
function hurtLamp(w: Working, lampId: string, damage: number, frame: number): void {
  const lamp = w.contraptions.lamps.find((entry) => entry.lampId === lampId);
  if (!lamp) throw new Error(`WRECK_YARD_LAMP_UNKNOWN: ${lampId}`);
  const next = damageLamp(lamp, damage, frame);
  if (next === lamp) return;
  const lamps = w.contraptions.lamps.map((entry) => (entry.lampId === lampId ? next : entry));
  if (next.brokenAt === null) {
    w.contraptions = { ...w.contraptions, lamps };
    return;
  }
  const lens = FLOODLIGHT_LENSES.find((entry) => entry.lampId === lampId)!;
  removePhysicsBody(w.physics, `${SHELL_PREFIX}${lampId}`);
  const allOut = lamps.every((entry) => entry.brokenAt !== null);
  w.contraptions = {
    ...w.contraptions,
    lamps,
    lampSmashes: [...w.contraptions.lampSmashes, { lampId, at: lens.at, frame }],
    lightsOutUntil: allOut && w.contraptions.lightsOutUntil === null ? frame + LIGHTS_OUT_TICKS : w.contraptions.lightsOutUntil,
  };
  w.stats = { ...w.stats, lampsSmashed: w.stats.lampsSmashed + 1 };
}

/** True while a yard body is inside the space of a lens: the lens must not come back on top of it. */
function lensSpaceTaken(w: Working, box: ShellBox): boolean {
  const [qx, qy, qz, qw] = shellBoxQuaternion(box);
  const hits = w.physics.world.overlap({
    x: meters(box.center[0]), y: meters(box.center[1]), z: meters(box.center[2]),
    shape: { type: 'box', halfX: meters(box.size[0] / 2), halfY: meters(box.size[1] / 2), halfZ: meters(box.size[2] / 2) },
    orientation: { x: qx, y: qy, z: qz, w: qw },
    hitTriggers: false, hitSensors: false,
  });
  return hits.some((hit) => hit.bodyKey !== undefined && findBody(w.bodies, hit.bodyKey) !== undefined);
}

/**
 * Broken lamps come back: one at a time after REPAIR_TICKS, or all four when
 * lights out ends. A lamp with a body in its lens space waits for a later tick.
 * Lights out ends when the last lamp is back.
 */
function relightFloodlights(w: Working, frame: number): void {
  const boxes = lampsToRelight(w.contraptions, frame).map((lampId) => {
    const box = SHELL_BOXES.find((entry) => entry.id === lampId);
    if (!box) throw new Error(`WRECK_YARD_LAMP_SHELL_MISSING: ${lampId}`);
    return box;
  }).filter((box) => !lensSpaceTaken(w, box));
  if (boxes.length === 0 && !(w.contraptions.lightsOutUntil !== null && frame >= w.contraptions.lightsOutUntil)) return;
  addPhysicsBodies(w.physics, boxes.map(shellBody));
  const ids = boxes.map((box) => box.id);
  const lightsOutEnds = w.contraptions.lightsOutUntil !== null && frame >= w.contraptions.lightsOutUntil;
  const lamps = w.contraptions.lamps.map((lamp) => {
    // A lamp that comes back flickers on, as after a hit.
    if (ids.includes(lamp.lampId)) return { ...wholeLamp(lamp.lampId), flickerFrame: frame };
    // Lights out always ends on time. A lamp that a body still blocks is due for repair now,
    // so it tries again on each tick until its space is free.
    if (lightsOutEnds && lamp.brokenAt !== null) return { ...lamp, brokenAt: Math.min(lamp.brokenAt, frame - REPAIR_TICKS) };
    return lamp;
  });
  // relitFrame moves only when a lamp comes back: it starts the relamp sound.
  w.contraptions = { ...w.contraptions, lamps, lightsOutUntil: null, relitFrame: ids.length > 0 ? frame : w.contraptions.relitFrame };
}

/**
 * FRAGILE crates: a hard hit splits a whole storage crate into four pieces
 * (sim/crateBreak.ts). At most CRATE_BREAK.maxPerTick crates break in one tick,
 * and none break while the world is near its body budget.
 */
function breakCrates(w: Working, contacts: readonly PhysicsContactData3D[], frame: number): void {
  const targets: { readonly body: YardBody; readonly at: Vec3; readonly impact: CrateBreakImpact }[] = [];
  for (const contact of contacts) {
    if (contact.approachSpeed < CRATE_BREAK.speed) continue;
    const at: Vec3 = [contact.point.x, contact.point.y, contact.point.z];
    const normal: Vec3 = [contact.normal.x, contact.normal.y, contact.normal.z];
    const normalLen = Math.hypot(normal[0], normal[1], normal[2]);
    for (const key of [contact.bodyKeyA, contact.bodyKeyB]) {
      if (targets.length >= CRATE_BREAK.maxPerTick) break;
      const body = key === undefined ? undefined : findBody(w.bodies, bodyNameOf(key));
      if (!body || !isBreakableCrate(body, frame) || targets.some((target) => target.body.id === body.id)
        || w.fractures.some((pending) => pending.bodyId === body.id)) continue;
      const view = physicsBodyById(w.physics, body.id);
      if (!view) continue;
      const toBody = sub([view.x, view.y, view.z], at);
      const unitNormal = normalLen > 1e-6 ? scale(normal, 1 / normalLen) : normalize(toBody);
      const away = dot(unitNormal, toBody) >= 0 ? unitNormal : scale(unitNormal, -1);
      targets.push({ body, at, impact: { away, penetration: Math.max(0, contact.penetration) } });
    }
  }
  smashCrates(w, targets, frame);
}

/**
 * Detaches fused storage columns struck hard by dynamic bodies (e.g. buggy ram, punted prop, falling debris)
 * so the stack breaks apart smoothly on impact rather than feeling like a static wall.
 */
function detachStorageFromContacts(w: Working, contacts: readonly PhysicsContactData3D[]): void {
  if (!w.physics.bodyIds.has(STORAGE_STACK_ID)) return;
  const cells: StorageCell[] = [];
  let kick: StorageDetachOptions['kick'];
  for (const contact of contacts) {
    const keyA = contact.bodyKeyA ? bodyNameOf(contact.bodyKeyA) : undefined;
    const keyB = contact.bodyKeyB ? bodyNameOf(contact.bodyKeyB) : undefined;
    const stackIsA = keyA === STORAGE_STACK_ID;
    const stackIsB = keyB === STORAGE_STACK_ID;
    if (!stackIsA && !stackIsB) continue;
    const otherKey = stackIsA ? keyB : keyA;
    const minSpeed = otherKey === 'vehicle-chassis' ? 1.0 : 1.5;
    if (contact.approachSpeed < minSpeed) continue;
    const sign = stackIsA ? -1 : 1;
    const inside: Vec3 = [
      contact.point.x + contact.normal.x * 0.06 * sign,
      contact.point.y + contact.normal.y * 0.06 * sign,
      contact.point.z + contact.normal.z * 0.06 * sign,
    ];
    const cell = worldPointToStorageCell(inside, w.attractions.storageHeights);
    if (!cell) continue;
    const spread = contact.approachSpeed >= 4.0 ? 1 : 0;
    const tierDrop = contact.approachSpeed >= 6.0 ? 1 : 0;
    for (let dc = -spread; dc <= spread; dc += 1) {
      for (let dr = -spread; dr <= spread; dr += 1) {
        const col = cell.col + dc;
        const row = cell.row + dr;
        if (col < 0 || col >= STORAGE.columns || row < 0 || row >= STORAGE.rows) continue;
        cells.push({ col, row, tier: Math.max(0, cell.tier - tierDrop) });
      }
    }
    if (!kick && otherKey) {
      const other = physicsBodyById(w.physics, otherKey);
      if (other) {
        kick = {
          origin: [contact.point.x, contact.point.y, contact.point.z],
          velocityMps: [other.vx * TICK_RATE * 0.65, Math.max(0.8, other.vy * TICK_RATE * 0.4 + 1.2), other.vz * TICK_RATE * 0.65],
        };
      }
    }
  }
  if (cells.length > 0) detachFusedCells(w, cells, { wake: true, kick });
}

/**
 * Smashes breakable crates (sim/crateBreak.ts): a whole crate caves in at the face nearest
 * its `at` (world), and a shell bursts into its walls. Every piece enters the physics world
 * in one edit. No crate smashes while the world is at its body budget.
 */
function expectedCrateBreakFragments(parentIsPiece: boolean, lod: ReturnType<typeof crateBreakLod>): number {
  if (lod === 'chunky') return 2;
  if (lod === 'medium') return parentIsPiece ? 3 : 4;
  return parentIsPiece ? 5 : 7;
}

function smashCrates(
  w: Working,
  targets: readonly { readonly body: YardBody; readonly at: Vec3; readonly impact?: CrateBreakImpact }[],
  frame: number,
  options: { readonly awake?: number; readonly detailedLimit?: number } = {},
): { readonly smashed: number; readonly detailed: number } {
  if (targets.length === 0) return { smashed: 0, detailed: 0 };
  const requests: YardFragmentizeRequest[] = [];
  const evictedIds: string[] = [];
  const evictedSet = new Set<string>();
  const targetIdSet = new Set(targets.map((target) => target.body.id));
  const replacements = new Map<string, readonly YardBody[]>();
  const brokenIds = new Set<string>();
  const addedCrateBreaks: { readonly crateId: string; readonly at: Vec3; readonly frame: number }[] = [];

  let liveBodies = w.physics.bodyIds.size;
  let livePieces = w.cratePieceOrder?.length ?? 0;
  let awake = options.awake ?? w.physics.world.readCounters().awakeBodyCount;
  const hasStorageStack = w.physics.bodyIds.has(STORAGE_STACK_ID);
  const detailedLimit = options.detailedLimit ?? Infinity;
  let detailedUsed = 0;
  let nextSerial = w.nextSerial;
  let cratePieceOrder = w.cratePieceOrder;

  for (const { body, at, impact } of targets) {
    if (brokenIds.has(body.id) || evictedSet.has(body.id)) continue;
    const view = physicsBodyById(w.physics, body.id);
    if (!view) continue;
    const pose = poseOf(view);
    const hitVoxel = worldToVoxel(body, view, at);
    const lod = crateBreakLod(awake);
    const allowDetailed = lod === 'full' && detailedUsed < detailedLimit;
    const parentIsPiece = isCratePiece(body);

    const check = preflightCrateBreak({
      liveBodies,
      livePieces,
      attractions: w.attractions,
      hasStorageStack,
      parentIsPiece,
      fullFragmentCount: expectedCrateBreakFragments(parentIsPiece, lod),
      reducedFragmentCount: 1,
      allowFull: allowDetailed,
    });

    if (check.evictNeeded > 0) {
      const exclude = new Set<string>([...targetIdSet, ...evictedSet, ...brokenIds]);
      const newlyEvicted = selectInlineCrateEvictions(
        w.physics,
        w.bodies,
        cratePieceOrder,
        w.players,
        check.evictNeeded,
        exclude,
      );
      if (newlyEvicted.length < check.evictNeeded) continue;
      const newlyEvictedSet = new Set(newlyEvicted);
      for (const id of newlyEvicted) {
        evictedIds.push(id);
        evictedSet.add(id);
      }
      liveBodies -= newlyEvicted.length;
      livePieces -= newlyEvicted.length;
      cratePieceOrder = applyCratePieceEdit(cratePieceOrder, newlyEvictedSet, []);
      w.splinterTimers = removeSplinterTimers(w.splinterTimers, newlyEvictedSet);
    }

    const keepPhysicalSplinters = check.mode === 'full';
    const chosen = breakCrate(body, pose, hitVoxel, nextSerial, frame, impact, lod, keepPhysicalSplinters);
    if (keepPhysicalSplinters) detailedUsed += 1;
    nextSerial = chosen.nextSerial;
    const fragmentBodies = chosen.fragments.map((fragment) => fragment.body);
    replacements.set(body.id, fragmentBodies);
    brokenIds.add(body.id);
    addedCrateBreaks.push({ crateId: body.id, at, frame });
    requests.push({
      parentId: body.id,
      fragments: chosen.fragments.map((fragment) => ({ physics: fragment.physics, inheritMotion: fragment.inheritMotion })),
    });
    const bodyDelta = chosen.fragments.length - 1;
    const pieceDelta = chosen.fragments.length - (parentIsPiece ? 1 : 0);
    liveBodies += bodyDelta;
    livePieces += pieceDelta;
    awake += bodyDelta;
    cratePieceOrder = applyCratePieceEdit(cratePieceOrder, new Set([body.id]), fragmentBodies);
  }

  if (requests.length === 0) return { smashed: 0, detailed: 0 };

  const nextBodies: YardBody[] = [];
  for (const body of w.bodies) {
    if (evictedSet.has(body.id)) continue;
    const replacement = replacements.get(body.id);
    if (replacement) nextBodies.push(...replacement);
    else nextBodies.push(body);
  }
  w.bodies = nextBodies;
  w.cratePieceOrder = cratePieceOrder;
  w.nextSerial = nextSerial;
  w.contraptions = { ...w.contraptions, crateBreaks: [...w.contraptions.crateBreaks, ...addedCrateBreaks] };
  w.stats = { ...w.stats, fractures: w.stats.fractures + requests.length };
  const removed = new Set<string>([...brokenIds, ...evictedSet]);
  w.splinterTimers = removeSplinterTimers(w.splinterTimers, removed);
  releaseReplacedTools(w, removed);
  fragmentizePhysicsBodies(w.physics, requests, evictedIds.length > 0 ? evictedIds : undefined);
  return { smashed: requests.length, detailed: detailedUsed };
}

function retireSplinters(w: Working, inputs: readonly YardInput[]): void {
  if (w.frame % SPLINTER_CHECK_INTERVAL !== 0) return;
  const activePlayers = w.players.filter((player) => player.active);
  const viewUnknown = activePlayers.some((player) => player.ridingVehicle || inputs[player.slot]?.tool === TOOL.none);
  const { timers, removed } = selectSplinterRetirements(w.physics, w.bodies, activePlayers,
    viewUnknown ? null : activePlayers.map(getPlayerRay), w.splinterTimers, w.frame, w.cratePieceOrder);
  if (removed.length > 0) {
    removePhysicsBodies(w.physics, removed);
    const retired = new Set(removed);
    w.bodies = w.bodies.filter((body) => !retired.has(body.id));
    w.cratePieceOrder = applyCratePieceEdit(w.cratePieceOrder, retired, []);
    releaseReplacedTools(w, retired);
  }
  w.splinterTimers = timers;
  perfCount('sim.splintersRetired', removed.length);
}

/** Meters around the flame point that stay hot: the torch carve radius plus one voxel. */
const FLAME_HEAT_REACH = (TORCH_RADIUS + 1) * VOXEL_SIZE;

/**
 * A torch through a hole hits what is behind it, but its flame still touches
 * the rim: a hot body within FLAME_HEAT_REACH of the flame point stays hot.
 */
function keepFlameHeat(w: Working, point: Vec3): void {
  const near = w.physics.world.overlap({
    x: meters(point[0]), y: meters(point[1]), z: meters(point[2]),
    shape: { type: 'sphere', radius: meters(FLAME_HEAT_REACH) },
    hitTriggers: false, hitSensors: false,
  });
  const ids = new Set(near.map((hit) => bodyNameOf(hit.bodyKey)));
  w.bodies = w.bodies.map((body) => (body.heat && ids.has(body.id) ? { ...body, heat: { ...body.heat, frame: w.frame } } : body));
}

/** A scorch that has cooled for HEAT.burntSeconds turns burnt. Colors only: the collider stays. */
function coolBodies(w: Working): void {
  const coolTicks = Math.round(HEAT.burntSeconds * TICK_RATE);
  let next: YardBody[] | null = null;
  for (let index = 0; index < w.bodies.length; index += 1) {
    const body = w.bodies[index]!;
    if (body.heat && w.frame - body.heat.frame >= coolTicks) {
      if (!next) next = w.bodies.slice();
      next[index] = { ...body, voxels: coolVoxels(body.voxels), heat: null };
    }
  }
  if (next) w.bodies = next;
}

function setImpactCooldown(w: Working, id: string, frame: number): void {
  w.bodies = w.bodies.map((entry) => entry.id === id
    ? { ...entry, impactCooldownUntil: frame + IMPACT_COOLDOWN_TICKS }
    : entry);
}

function applyFractures(w: Working, frame: number): void {
  for (const pending of w.fractures) {
    const body = findBody(w.bodies, pending.bodyId);
    const physics = physicsBodyById(w.physics, pending.bodyId);
    if (!body || !physics) continue;
    const source = pending.countsAsCut ? body : { ...body, impactCooldownUntil: frame + IMPACT_COOLDOWN_TICKS };
    const result = fractureBody(source, poseOf(physics), pending.contact, w.nextSerial, frame);
    const remaining = result.fragments.reduce((sum, fragment) => sum + voxelStats(fragment.body.voxels).occupiedCount, 0);
    const sourceCount = voxelStats(source.voxels).occupiedCount;
    if (result.fragments.length <= 1 && remaining >= sourceCount) {
      // Nothing left to carve here, but a held torch keeps the spot hot.
      if (pending.contact.scorch !== false) {
        const at = scale(add(pending.contact.start, pending.contact.end), 0.5);
        w.bodies = w.bodies.map((entry) => (entry.id === pending.bodyId ? { ...entry, heat: { frame, at } } : entry));
        w.splinterTimers = removeSplinterTimers(w.splinterTimers, new Set([pending.bodyId]));
      }
      continue;
    }
    let keptFragments = result.fragments;
    if (source.storageBay !== undefined && result.fragments.length > 0) {
      const allowance = allowedCrateCutFragments({
        liveBodies: w.physics.bodyIds.size,
        livePieces: w.cratePieceOrder?.length ?? 0,
        attractions: w.attractions,
        hasStorageStack: w.physics.bodyIds.has(STORAGE_STACK_ID),
        parentIsPiece: isCratePiece(source),
        requestedFragments: result.fragments.length,
      });
      let maxFragments = allowance.maxFragments;
      if (maxFragments === 0 && allowance.evictNeededForPrimary > 0) {
        const evicted = selectInlineCrateEvictions(
          w.physics,
          w.bodies,
          w.cratePieceOrder,
          w.players,
          allowance.evictNeededForPrimary,
          new Set([pending.bodyId]),
        );
        if (evicted.length < allowance.evictNeededForPrimary) continue;
        removePhysicsBodies(w.physics, evicted);
        const evictedSet = new Set(evicted);
        w.bodies = w.bodies.filter((entry) => !evictedSet.has(entry.id));
        w.cratePieceOrder = applyCratePieceEdit(w.cratePieceOrder, evictedSet, []);
        w.splinterTimers = removeSplinterTimers(w.splinterTimers, evictedSet);
        releaseReplacedTools(w, evictedSet);
        maxFragments = 1;
      }
      if (maxFragments < result.fragments.length) {
        keptFragments = result.fragments.slice(0, maxFragments);
      }
    }
    perfCount('fracture.removedVoxels', sourceCount - remaining);
    perfCount('fracture.fragments', keptFragments.length);
    const editStart = beginPhase('fracture.edit');
    const capturedPowerJoints = capturePowerLineJoints(w.physics, pending.bodyId);
    w.nextSerial = keptFragments === result.fragments
      ? result.nextSerial
      : w.nextSerial + keptFragments.filter((fragment) => fragment.body.id !== pending.bodyId).length;
    const index = w.bodies.findIndex((entry) => entry.id === pending.bodyId);
    const fragmentBodies = keptFragments.map((fragment) => fragment.body);
    w.bodies = [...w.bodies.slice(0, index), ...fragmentBodies, ...w.bodies.slice(index + 1)];
    if (source.storageBay !== undefined || fragmentBodies.some(isCratePiece)) {
      const editRemoved = new Set([pending.bodyId]);
      w.cratePieceOrder = applyCratePieceEdit(w.cratePieceOrder, editRemoved, fragmentBodies);
      w.splinterTimers = removeSplinterTimers(w.splinterTimers, editRemoved);
    }
    const replacing = keptFragments.find((fragment) => fragment.body.id === pending.bodyId);
    const added = keptFragments.filter((fragment) => fragment.body.id !== pending.bodyId).map((fragment) => fragment.physics);
    if (replacing) replacePhysicsBody(w.physics, replacing.physics, added);
    else if (added.length > 0 && added.every((entry) => entry.body.kind === 'dynamic')) {
      fragmentizePhysicsBodies(w.physics, [{ parentId: pending.bodyId, fragments: added.map((physics) => ({ physics })) }]);
    } else {
      removePhysicsBody(w.physics, pending.bodyId);
      addPhysicsBodies(w.physics, added);
    }
    reattachPowerLineJoints(w.physics, capturedPowerJoints, keptFragments);
    endPhase('fracture.edit', editStart);
    w.stats = pending.countsAsCut
      ? { ...w.stats, torchCuts: w.stats.torchCuts + 1 }
      : { ...w.stats, fractures: w.stats.fractures + 1 };
    w.players = w.players.map((player) => ({
      ...player,
      grab: player.grab?.bodyId === pending.bodyId ? null : player.grab,
      torch: player.torch?.bodyId === pending.bodyId ? null : player.torch,
    }));
  }
  w.fractures = [];
}

function applyLava(w: Working): void {
  const erosion = nextLavaErosion(w.physics, w.bodies, w.frame);
  perfCount('lava.edits', erosion ? 1 : 0);
  if (!erosion) return;
  const { body, pose, voxels, at } = erosion;
  if (drumOf(w, body.id)) {
    hurtDrum(w, body.id, FUEL_DRUM.torchDamagePerTick * LAVA.pulseTicks, null);
    w.bodies = w.bodies.map((entry) => entry.id === body.id
      ? { ...entry, voxels: scorchVoxels(entry.dims, entry.voxels, at), heat: { frame: w.frame, at } }
      : entry);
    return;
  }
  const local: Vec3 = [
    (at[0] - (body.dims.x - 1) / 2) * VOXEL_SIZE,
    (at[1] - (body.dims.y - 1) / 2) * VOXEL_SIZE,
    (at[2] - (body.dims.z - 1) / 2) * VOXEL_SIZE,
  ];
  const result = fragmentVoxelBody(body, pose, voxels, { start: at, end: at, worldPoint: add(pose.position, rotate(local, pose.rotation)), impulseBoost: 0 }, w.nextSerial, w.frame);
  let keptFragments = result.fragments;
  if (body.storageBay !== undefined && result.fragments.length > 0) {
    const allowance = allowedCrateCutFragments({
      liveBodies: w.physics.bodyIds.size,
      livePieces: w.cratePieceOrder?.length ?? 0,
      attractions: w.attractions,
      hasStorageStack: w.physics.bodyIds.has(STORAGE_STACK_ID),
      parentIsPiece: isCratePiece(body),
      requestedFragments: result.fragments.length,
    });
    let maxFragments = allowance.maxFragments;
    if (maxFragments === 0 && allowance.evictNeededForPrimary > 0) {
      const evicted = selectInlineCrateEvictions(
        w.physics,
        w.bodies,
        w.cratePieceOrder,
        w.players,
        allowance.evictNeededForPrimary,
        new Set([body.id]),
      );
      if (evicted.length < allowance.evictNeededForPrimary) return;
      removePhysicsBodies(w.physics, evicted);
      const evictedSet = new Set(evicted);
      w.bodies = w.bodies.filter((entry) => !evictedSet.has(entry.id));
      w.cratePieceOrder = applyCratePieceEdit(w.cratePieceOrder, evictedSet, []);
      w.splinterTimers = removeSplinterTimers(w.splinterTimers, evictedSet);
      releaseReplacedTools(w, evictedSet);
      maxFragments = 1;
    }
    if (maxFragments < result.fragments.length) {
      keptFragments = result.fragments.slice(0, maxFragments);
    }
  }
  perfCount('lava.removedVoxels', erosion.removed);
  const index = w.bodies.findIndex((entry) => entry.id === body.id);
  const fragmentBodies = keptFragments.map((fragment) => fragment.body);
  w.bodies = [...w.bodies.slice(0, index), ...fragmentBodies, ...w.bodies.slice(index + 1)];
  if (body.storageBay !== undefined || fragmentBodies.some(isCratePiece)) {
    const editRemoved = new Set([body.id]);
    w.cratePieceOrder = applyCratePieceEdit(w.cratePieceOrder, editRemoved, fragmentBodies);
    w.splinterTimers = removeSplinterTimers(w.splinterTimers, editRemoved);
  }
  w.nextSerial = keptFragments === result.fragments
    ? result.nextSerial
    : w.nextSerial + keptFragments.filter((fragment) => fragment.body.id !== body.id).length;
  const replacing = keptFragments.find((fragment) => fragment.body.id === body.id);
  const additions = keptFragments.filter((fragment) => fragment.body.id !== body.id).map((fragment) => fragment.physics);
  if (replacing) replacePhysicsBody(w.physics, replacing.physics, additions);
  else if (additions.length > 0 && additions.every((entry) => entry.body.kind === 'dynamic')) {
    fragmentizePhysicsBodies(w.physics, [{ parentId: body.id, fragments: additions.map((physics) => ({ physics })) }]);
  } else {
    removePhysicsBody(w.physics, body.id);
    addPhysicsBodies(w.physics, additions);
  }
  if (keptFragments.length > 1) w.stats = { ...w.stats, fractures: w.stats.fractures + 1 };
  w.players = w.players.map((player) => ({
    ...player,
    grab: !replacing && player.grab?.bodyId === body.id ? null : player.grab,
    torch: player.torch?.bodyId === body.id ? null : player.torch,
  }));
}

/** Removes a body from the yard and lets go of it in every player's tools. */
function removeYardBody(w: Working, id: string): void {
  w.bodies = w.bodies.filter((body) => body.id !== id);
  removePhysicsBody(w.physics, id);
  const removed = new Set([id]);
  w.cratePieceOrder = applyCratePieceEdit(w.cratePieceOrder, removed, []);
  w.splinterTimers = removeSplinterTimers(w.splinterTimers, removed);
  w.players = w.players.map((player) => ({
    ...player,
    grab: player.grab?.bodyId === id ? null : player.grab,
    torch: player.torch?.bodyId === id ? null : player.torch,
  }));
}

function drumOf(w: Working, id: string): FuelDrumState | undefined {
  return w.contraptions.drums.find((drum) => drum.bodyId === id);
}

/** New voxels for a body; the collider is cooked again from them, at the same pose and velocity. */
function reshapeBody(w: Working, id: string, voxels: Uint8Array): void {
  const body = findBody(w.bodies, id);
  const physics = physicsBodyById(w.physics, id);
  if (!body || !physics) return;
  const next: YardBody = { ...body, voxels };
  w.bodies = w.bodies.map((entry) => (entry.id === id ? next : entry));
  replacePhysicsBody(w.physics, makePhysicsBody(next, poseOf(physics)));
}

/** Adds damage to a drum, and dents it at `dentAt` (voxel space) if given. */
function hurtDrum(w: Working, id: string, amount: number, dentAt: Vec3 | null, fuseTicks: number = FUEL_DRUM.fuseTicks): void {
  if (!drumOf(w, id)) return;
  w.contraptions = {
    ...w.contraptions,
    drums: w.contraptions.drums.map((drum) => (drum.bodyId === id ? damageDrum(drum, amount, w.frame, fuseTicks) : drum)),
  };
  const body = findBody(w.bodies, id);
  if (dentAt && body) reshapeBody(w, id, dentVoxels(body.dims, body.voxels, dentAt));
}

/** Ticks from a drum's spawn until it has left the belt and landed. */
const DRUM_DROP_TICKS = Math.ceil(((CONVEYOR.zEnd - DRUM_SPAWN[2]) / CONVEYOR.speed + 2.5) / DT);

function dropDrum(w: Working): void {
  const c = w.contraptions;
  if (buttonResetLeft('dropper', c, w.frame) > 0) return;
  let drums = c.drums.filter((drum) => findBody(w.bodies, drum.bodyId));
  while (drums.filter((drum) => !isRoadBarrel(drum.bodyId)).length >= MAX_DROPPED_DRUMS) {
    // The oldest drum that is not lit goes. A yard full of lit drums gets no more.
    const oldest = drums.find((drum) => !isRoadBarrel(drum.bodyId) && drum.detonateAt === null);
    if (!oldest) return;
    removeYardBody(w, oldest.bodyId);
    drums = drums.filter((drum) => drum !== oldest);
  }
  const preset = fuelDrumPreset();
  const id = `${FUEL_DRUM.idPrefix}${w.nextSerial}`;
  w.nextSerial += 1;
  // The fall from the belt would damage the drum: it is safe until it has landed.
  const body: YardBody = {
    id, label: FUEL_DRUM.label, material: 'steel', dims: preset.dims, voxels: preset.voxels, motion: 'dynamic', buoyancy: 0.3, anchorFaces: [],
    impactCooldownUntil: w.frame + DRUM_DROP_TICKS,
    heat: null,
  };
  w.bodies = [...w.bodies, body];
  addPhysicsBodies(w.physics, [makePhysicsBody(body, { position: DRUM_SPAWN, rotation: [0, 0, 0, 1], linearVelocity: [0, 0, 0], angularVelocity: [0, 0, 0] })]);
  w.contraptions = { ...w.contraptions, lastDropFrame: w.frame, drums: [...drums, { bodyId: id, damage: 0, detonateAt: null }] };
}

/** Lit drums whose fuse has run out explode; old explosions leave the state. */
interface BlastTickBudget {
  smashesRemaining: number;
  detailedRemaining: number;
  readonly simultaneousDrums: number;
}

const BLAST_BURST_DETAILED_SMASHES = 2;

function stepDrums(w: Working): void {
  const due = w.contraptions.drums.filter((drum) => drum.detonateAt !== null && drum.detonateAt <= w.frame);
  if (due.length > 0) {
    const budget: BlastTickBudget = {
      smashesRemaining: BLAST.crateSmashes,
      detailedRemaining: due.length > 1 ? BLAST_BURST_DETAILED_SMASHES : BLAST.crateSmashes,
      simultaneousDrums: due.length,
    };
    for (const drum of due) explodeDrum(w, drum.bodyId, budget);
  }
  w.contraptions = {
    ...w.contraptions,
    drums: w.contraptions.drums.filter((drum) => findBody(w.bodies, drum.bodyId)),
    explosions: w.contraptions.explosions.filter((entry) => w.frame - entry.frame <= EXPLOSION_SHOW_TICKS),
    lampSmashes: w.contraptions.lampSmashes.filter((entry) => w.frame - entry.frame <= LAMP_SHOW_TICKS),
    crateBreaks: w.contraptions.crateBreaks.filter((entry) => w.frame - entry.frame <= CRATE_BREAK_SHOW_TICKS),
  };
}

/**
 * The drum goes, and the blast reaches BLAST.radius: bodies get a push away
 * from it (impulse × falloff / mass, so light bodies fly further), bodies
 * close to it also break, other drums take damage, and players are thrown.
 */
function explodeDrum(w: Working, id: string, budget: BlastTickBudget): void {
  const physics = physicsBodyById(w.physics, id);
  if (!physics) return;
  const at: Vec3 = [physics.x, physics.y, physics.z];

  const detachStart = beginPhase('sim.blastDetach');
  const half = STORAGE.size / 2;
  const blastReaches = ([x, y, z]: Vec3) => Math.hypot(
    Math.max(0, Math.abs(x - at[0]) - half),
    Math.max(0, Math.abs(y - at[1]) - half),
    Math.max(0, Math.abs(z - at[2]) - half),
  ) < BLAST.radius;
  const blastCells: StorageCell[] = [];
  if (w.physics.bodyIds.has(STORAGE_STACK_ID)) {
    for (let row = 0; row < STORAGE.rows; row += 1) {
      for (let col = 0; col < STORAGE.columns; col += 1) {
        const height = w.attractions.storageHeights[storageColumnIndex(col, row)] ?? 0;
        for (let tier = 0; tier < height; tier += 1) {
          const spawn = STORAGE_CRATE_SPAWNS[storageCrateIndex(col, row, tier)]!;
          if (!blastReaches(spawn.position)) continue;
          blastCells.push({ col, row, tier });
          break;
        }
      }
    }
  }
  w.bodies = w.bodies.filter((body) => body.id !== id);
  releaseReplacedTools(w, new Set([id]));
  detachFusedCells(w, blastCells, { wake: false, extraRemoveIds: [id], blastReaches });
  endPhase('sim.blastDetach', detachStart);
  w.contraptions = {
    ...w.contraptions,
    drums: w.contraptions.drums.filter((drum) => drum.bodyId !== id),
    explosions: [...w.contraptions.explosions, { at, radius: BLAST.radius, frame: w.frame }],
  };
  w.stats = { ...w.stats, explosions: w.stats.explosions + 1 };

  const car = w.bodies.find((body) => body.id === 'vehicle-chassis');
  const chassis = physicsBodyById(w.physics, 'vehicle-chassis');
  if (car && chassis && Math.hypot(chassis.x - at[0], chassis.y - at[1], chassis.z - at[2])
    - Math.hypot(...halfExtents(car.dims)) * 0.5 < BLAST.radius * BLAST.shatterShare) wreckRoadCar(w, at);

  // The blast reaches the lamps too: a close one breaks a lens, and a far one makes it flicker.
  // Lamp frames use the frame that the step starts from, as hits do (w.frame is the next frame).
  for (const lens of FLOODLIGHT_LENSES) {
    const falloff = blastFalloff(Math.hypot(lens.at[0] - at[0], lens.at[1] - at[1], lens.at[2] - at[2]));
    if (falloff > 0) hurtLamp(w, lens.lampId, FLOODLIGHT.blastDamage * falloff, w.frame - 1);
  }

  const wakeStart = beginPhase('sim.blastWake');
  unfreezeStorageInRadius(w.physics, w.bodies, at, BLAST.radius + 0.5);
  endPhase('sim.blastWake', wakeStart);

  const explodeStart = beginPhase('sim.blastExplode');
  const report = w.physics.world.explodeWithReport({
    mode: 'velocity',
    position: vec3(meters, at[0], at[1], at[2]),
    radius: meters(BLAST.coreRadius),
    falloff: meters(BLAST.radius - BLAST.coreRadius),
    deltaSpeed: metersPerSecond(BLAST.deltaSpeed),
    maxSpeed: metersPerSecond(BLAST.maxSpeed),
    upwardBias: BLAST.upwardBias,
    maskBits: WORLD_CATEGORY,
  });
  endPhase('sim.blastExplode', explodeStart);

  const awakeAfterBlast = w.physics.world.readCounters().awakeBodyCount;
  const crates: { readonly body: YardBody; readonly reach: number }[] = [];
  for (const hit of report.affected) {
    if (hit.bodyKey === undefined) continue;
    const body = findBody(w.bodies, bodyNameOf(hit.bodyKey));
    if (!body || body.motion !== 'dynamic') continue;
    if (hit.deltaSpeed >= 8) w.physics.world.setBodyCcd(hit.bodyId, true);
    if (drumOf(w, body.id)) {
      hurtDrum(w, body.id, BLAST.drumDamage * hit.falloffFactor * hit.falloffFactor, null, FUEL_DRUM.chainFuseTicks);
    }
    const shatters = hit.distance < BLAST.radius * BLAST.shatterShare && !drumOf(w, body.id) && body.id !== 'vehicle-chassis';
    // A crate smashes like a crate (below). A crate piece only flies. Any other body gets a voxel crater.
    if (shatters && body.storageBay) { if (isBreakableCrate(body, w.frame)) crates.push({ body, reach: hit.distance }); }
    else if (shatters) queueBlastBreak(w, body, at);
  }

  // The nearest crates smash, sharing the per-tick blast smash allowance across simultaneous drums.
  // Equal hit distances tie-break by stable body ID. Under load, only the nearest targets get full detail.
  if (budget.smashesRemaining > 0 && crates.length > 0) {
    const smashStart = beginPhase('sim.blastSmash');
    const smashed = [...crates]
      .sort((a, b) => a.reach - b.reach || (a.body.id < b.body.id ? -1 : a.body.id > b.body.id ? 1 : 0))
      .slice(0, budget.smashesRemaining);
    const underLoad = budget.simultaneousDrums > 1 || awakeAfterBlast >= CRATE_BREAK.mediumAwakeBodies;
    const detailedLimit = underLoad
      ? Math.min(budget.detailedRemaining, BLAST_BURST_DETAILED_SMASHES)
      : budget.detailedRemaining;
    const result = smashCrates(w, smashed.map(({ body }) => ({ body, at })), w.frame, {
      awake: awakeAfterBlast,
      detailedLimit,
    });
    budget.smashesRemaining = Math.max(0, budget.smashesRemaining - result.smashed);
    budget.detailedRemaining = Math.max(0, budget.detailedRemaining - result.detailed);
    endPhase('sim.blastSmash', smashStart);
  }

  w.players = w.players.map((player) => {
    if (!player.active || player.ridingVehicle) return player;
    const center: Vec3 = [player.x, player.y + 0.5, player.z];
    const falloff = blastFalloff(Math.hypot(center[0] - at[0], center[1] - at[1], center[2] - at[2]));
    if (falloff <= 0) return player;
    // Player velocity is in m/s (stepPlayerMovement), unlike body views (m/tick).
    const push = scale(blastDirection(at, center), BLAST.playerSpeed * falloff);
    return { ...player, vx: player.vx + push[0], vy: player.vy + push[1], vz: player.vz + push[2], grounded: false };
  });
}

/** Breaks a body near the blast on the side that faces it. */
function queueBlastBreak(w: Working, body: YardBody, at: Vec3): void {
  if (w.fractures.some((pending) => pending.bodyId === body.id)) return;
  const view = physicsBodyById(w.physics, body.id)!;
  const toward = sub([view.x, view.y, view.z], at);
  const distance = Math.hypot(...toward);
  if (distance < 1e-6) return;
  const hit = w.physics.world.raycast({
    x: meters(at[0]), y: meters(at[1]), z: meters(at[2]),
    dx: toward[0] / distance, dy: toward[1] / distance, dz: toward[2] / distance,
    maxDistance: meters(distance + Math.hypot(...halfExtents(body.dims))),
    onlyBody: physicsBodyHandle(w.physics, body.id),
  })[0];
  if (!hit) return;
  const worldPoint: Vec3 = [hit.point.x, hit.point.y, hit.point.z];
  const local = worldToVoxel(body, view, worldPoint);
  w.fractures.push({
    bodyId: body.id,
    countsAsCut: false,
    contact: { start: local, end: local, through: local, throughEnd: local, radius: 2.4, worldPoint, impulseBoost: 2.5 },
  });
}

/** Launches every dynamic body in the catapult bucket at the hoop. */
function fireCatapult(w: Working): void {
  const c = w.contraptions;
  if (buttonResetLeft('catapult', c, w.frame) > 0) return;
  const launched: string[] = [];
  for (const body of w.bodies) {
    if (body.motion !== 'dynamic' || body.id === 'vehicle-chassis') continue;
    const physics = physicsBodyById(w.physics, body.id)!;
    if (!inCatapultBucket([physics.x, physics.y, physics.z])) continue;
    const from: Vec3 = [physics.x, physics.y + CATAPULT.launchLift, physics.z];
    launchPhysicsBody(w.physics, body.id, from, catapultLaunchVelocity(from), [3, 0, 1.5], BALLISTIC_DAMPING);
    launched.push(body.id);
  }
  // A held body leaves the gravity gun when it is launched.
  w.players = w.players.map((player) => (player.grab && launched.includes(player.grab.bodyId) ? { ...player, grab: null } : player));
  w.contraptions = {
    ...c,
    lastLaunchFrame: w.frame,
    ballistic: [
      ...c.ballistic.filter((entry) => !launched.includes(entry.bodyId)),
      ...launched.map((bodyId) => ({ bodyId, until: w.frame + BALLISTIC_TICKS })),
    ],
  };
}

function releaseReplacedTools(w: Working, ids: ReadonlySet<string>): void {
  w.players = w.players.map((player) => ({
    ...player,
    grab: player.grab && ids.has(player.grab.bodyId) ? null : player.grab,
    torch: player.torch && ids.has(player.torch.bodyId) ? null : player.torch,
  }));
}

function pressButton(w: Working, button: ButtonId): ToolFeedback {
  switch (button) {
    case 'dropper': dropDrum(w); break;
    case 'catapult': fireCatapult(w); break;
    case 'reset-car': resetRoadCar(w); break;
    case 'crane':
      w.showcase = { ...w.showcase, crane: pressCrane(w.physics, w.bodies, w.showcase.crane, w.frame) };
      break;
    case 'fan':
      w.showcase = { ...w.showcase, fan: pressFan(w.showcase.fan) };
      break;
    case 'drop-test': {
      const drop = pressDrop(w.physics, w.bodies, w.showcase.drop, w.frame);
      w.showcase = { ...w.showcase, drop: drop.state };
      w.bodies = drop.bodies;
      releaseReplacedTools(w, drop.replacedIds);
      break;
    }
    case 'sort-line':
      w.showcase = { ...w.showcase, sort: pressSort(w.physics, w.bodies, w.showcase.sort, w.frame) };
      break;
    case 'reset-tower': {
      const reset = resetLoadTest(w.physics, w.bodies);
      w.bodies = reset.bodies;
      releaseReplacedTools(w, reset.replacedIds);
      break;
    }
    default: {
      const unreachable: never = button;
      throw new Error(`WRECK_YARD_BUTTON_INVALID: ${String(unreachable)}`);
    }
  }
  return toolFeedback(w, 'press', buttonTop(button));
}

/** After the physics step: count dunks, give landed catapult bodies their damping back, and set off lit drums. */
function stepContraptions(w: Working, before: ReturnType<typeof readDynamicBodyCenters>): void {
  const explosions = w.stats.explosions;
  stepDrums(w);
  if (w.stats.explosions === explosions && w.attractions.pendingStorageCrates?.length) {
    const releaseStart = beginPhase('sim.storageRelease');
    const released = releasePendingStorage(
      w.physics,
      w.attractions,
      w.bodies,
      w.physics.world.readCounters().awakeBodyCount,
    );
    w.attractions = released.attractions;
    w.bodies = released.bodies;
    endPhase('sim.storageRelease', releaseStart);
  }
  for (const previous of before) {
    const now = physicsBodyById(w.physics, previous.id);
    if (now && crossedHoop(previous.position, [now.x, now.y, now.z])) {
      w.stats = { ...w.stats, dunks: w.stats.dunks + 1 };
    }
  }
  const c = w.contraptions;
  if (c.ballistic.some((entry) => entry.until <= w.frame || !findBody(w.bodies, entry.bodyId))) {
    for (const entry of c.ballistic) {
      // The body gets its own damping back: a loose tire keeps its lower damping (physics.ts bodyLinearDamping).
      const landed = entry.until <= w.frame ? findBody(w.bodies, entry.bodyId) : undefined;
      if (landed) setPhysicsBodyLinearDamping(w.physics, entry.bodyId, bodyLinearDamping(landed));
    }
    w.contraptions = { ...c, ballistic: c.ballistic.filter((entry) => entry.until > w.frame && findBody(w.bodies, entry.bodyId)) };
  }
}

/** Advances the live physics world one tick and returns the next yard state. */
export function stepYard(physics: OpenYardPhysicsWorld, state: YardGameState, inputs: readonly YardInput[], seats: readonly KinetixSeatState[] = []) {
  let phaseStart = beginPhase('sim.gameBefore');
  const worldFrame = Number(physics.world.info().frame);
  if (worldFrame !== state.frame) {
    throw new Error(`WRECK_YARD_WORLD_FRAME_MISMATCH: world ${worldFrame}, state ${state.frame}`);
  }
  const hoopBodies = readDynamicBodyCenters(physics, nearHoop);
  const w: Working = {
    physics,
    showcase: state.showcase,
    bodies: [...state.bodies],
    players: [...applyPlayerSeats(state.players, seats)],
    stats: state.stats,
    contraptions: state.contraptions,
    attractions: state.attractions,
    nextSerial: state.nextSerial,
    fractures: [],
    paint: state.paint,
    cratePieceOrder: syncCratePieceOrder(state.cratePieceOrder, state.bodies),
    splinterTimers: pruneSplinterTimers(state.splinterTimers, state.bodies),
    frame: state.frame + 1,
  };

  for (let slot = 0; slot < w.players.length; slot++) {
    if (!inputs[slot]) throw new Error(`WRECK_YARD_INPUT_MISSING: slot ${slot}`);
  }
  const requested = applyAttractionRequests(w.physics, w.attractions, w.bodies, w.players, inputs, w.frame);
  w.bodies = requested.bodies;
  w.attractions = requested.attractions;
  if (requested.removedIds.size > 0) {
    w.cratePieceOrder = applyCratePieceEdit(w.cratePieceOrder, requested.removedIds, []);
    w.splinterTimers = removeSplinterTimers(w.splinterTimers, requested.removedIds);
  }

  // Apply erosion before the solver processes the edited bodies.
  const lavaStart = beginPhase('sim.lava');
  applyLava(w);
  endPhase('sim.lava', lavaStart);
  const roadStart = beginPhase('sim.roadCourse');
  stepRoadCourse(w);
  endPhase('sim.roadCourse', roadStart);
  const playersStart = beginPhase('sim.players');
  for (let slot = 0; slot < w.players.length; slot += 1) {
    if (!w.players[slot]!.active) continue;
    const input = inputs[slot];
    if (!input) throw new Error(`WRECK_YARD_INPUT_MISSING: slot ${slot}`);
    const player = stepPlayer(w, slot, input);
    w.players[slot] = player;
  }

  endPhase('sim.players', playersStart);
  const stationStart = beginPhase('sim.stationForces');
  w.showcase = stepShowcaseForces(physics, w.bodies, w.showcase, w.frame);
  endPhase('sim.stationForces', stationStart);
  const driver = w.players.find((player) => player.active && player.ridingVehicle);
  const carInTransit = w.frame - w.contraptions.roadCourse.resetFrame < ROAD.releaseTick;
  const buggy = carInTransit ? undefined : stepBuggy(w.physics, driver ? inputs[driver.slot]! : undefined, state.buggyVehicle);
  w.attractions = startElevatorStep(w.physics, w.attractions, w.players);
  unfreezeSupportedByMovingStorage(w.physics, w.bodies);
  endPhase('sim.gameBefore', phaseStart);
  phaseStart = beginPhase('sim.nativeStep');
  const stepStart = beginPhase('sim.physicsStep');
  w.physics.world.step();
  endPhase('sim.physicsStep', stepStart);
  if (perfActive()) {
    const profile = w.physics.world.readStepProfile();
    perfCount('sim.broadphasePairs', profile.pairCount);
    perfCount('sim.contactManifolds', profile.manifoldCount);
    perfCount('sim.contactPoints', profile.contactPointCount);
    perfCount('sim.substeps', profile.substepCount);
    perfCount('sim.awakeBodies', profile.awakeBodyCount);
    perfCount('sim.awakeIslands', profile.awakeIslandCount);
    perfCount('sim.solverOverflow', profile.colorCounts[SOLVER_OVERFLOW_COLOR] ?? 0);
    perfCount('sim.ccdSweeps', profile.continuousSweepCount);
  }
  const latestStart = beginPhase('sim.physicsLatest');
  const contactEvents = w.physics.world.readContactEvents({
    begin: false,
    end: false,
    hit: true,
    minApproachSpeed: metersPerSecond(MIN_HIT_SPEED),
    includeManifolds: false,
  });
  endPhase('sim.physicsLatest', latestStart);
  const contacts = stepContacts(contactEvents);
  perfCount('sim.contacts', contacts.touching.length);
  endPhase('sim.nativeStep', phaseStart);
  phaseStart = beginPhase('sim.gameAfter');
  const stationResultStart = beginPhase('sim.stationResults');
  w.showcase = readShowcaseResults(physics, w.bodies, w.showcase, w.frame);
  endPhase('sim.stationResults', stationResultStart);
  w.attractions = finishElevatorStep(w.physics, w.attractions, w.players);
  stepContraptions(w, hoopBodies);

  // Carry holds across portal crossings and move riders to the post-step chassis position.
  const needsPortalCrossings = w.players.some((player) => player.active && (player.grab !== null || player.ridingVehicle))
    && (w.physics.world.portalPairs?.some((pair) => pair.open) ?? false);
  const portalCrossings = needsPortalCrossings ? w.physics.world.latest().portalCrossings : undefined;
  for (let slot = 0; slot < w.players.length; slot += 1) {
    const p = w.players[slot];
    if (!p?.active) continue;
    if (p?.grab) {
      const heldId = w.physics.bodyIds.get(p.grab.bodyId);
      const crossings = portalCrossings?.filter((entry) => entry.bodyId === heldId) ?? [];
      for (const crossing of crossings) {
        if (crossing.portalId !== RETURNS_PAIR_ID) throw new Error(`WRECK_YARD_UNKNOWN_PORTAL_PAIR_${crossing.portalId}`);
      }
      if (crossings.length > 0) {
        const route = routeAfterBodyCrossings(p.grab, crossings.map((crossing) => crossing.enteredEnd));
        if (route.kind === 'lost') {
          w.players[slot] = { ...p, grab: null, feedback: toolFeedback(w, 'blocked', portalEndCenter(route.end)) };
        } else {
          w.players[slot] = { ...p, grab: { ...p.grab, portal: route.portal, target: route.target } };
        }
      }
    }
    if (p?.ridingVehicle) {
      const chassis = physicsBodyById(w.physics, 'vehicle-chassis');
      if (chassis) {
        w.players[slot] = {
          ...p,
          portalTeleports: (p.portalTeleports + (portalCrossings?.some((crossing) => crossing.bodyId === w.physics.bodyIds.get('vehicle-chassis')) ? 1 : 0)) >>> 0,
          x: chassis.x,
          y: chassis.y + 0.28,
          z: chassis.z + 0.12,
          vx: chassis.vx,
          vy: chassis.vy,
          vz: chassis.vz,
        };
      }
    }
  }

  // Impacts name the bodies as the contacts saw them, before any of them breaks this tick.
  const impactsStart = beginPhase('sim.impacts');
  const impacts = collectImpacts(contacts.touching, (key) => (key === undefined ? undefined : findBody(w.bodies, key)), state.frame);
  detachStorageFromContacts(w, contacts.touching);
  unfreezeStorageFromContacts(w.physics, w.bodies, contacts.touching);
  queueDrumHits(w, contacts.touching, state.frame);
  hitFloodlights(w, contacts.touching, state.frame);
  relightFloodlights(w, state.frame);
  endPhase('sim.impacts', impactsStart);
  perfCount('sim.impacts', impacts.length);
  let workStart = beginPhase('sim.crateBreak');
  breakCrates(w, contacts.touching, state.frame);
  endPhase('sim.crateBreak', workStart);
  if (perfActive()) perfCount('torch.pendingCuts', w.fractures.reduce((sum, entry) => sum + Number(entry.countsAsCut), 0));
  const cutsBefore = w.stats.torchCuts;
  workStart = beginPhase('sim.fractures');
  applyFractures(w, state.frame);
  endPhase('sim.fractures', workStart);
  perfCount('torch.cuts', w.stats.torchCuts - cutsBefore);
  workStart = beginPhase('sim.cooling');
  coolBodies(w);
  const retireStart = beginPhase('sim.retire');
  retireSplinters(w, inputs);
  endPhase('sim.retire', retireStart);
  const freezeStart = beginPhase('sim.rubbleFreeze');
  freezeSettledStorageRubble(w.physics, w.bodies, w.players);
  endPhase('sim.rubbleFreeze', freezeStart);
  endPhase('sim.cooling', workStart);
  if (perfActive()) {
    perfCount('sim.hotBodies', w.bodies.reduce((sum, body) => sum + Number(body.heat !== null), 0));
    const { active, sleeping } = physics.world.readBodyActivityCounts();
    perfCount('sim.activeBodies', active);
    perfCount('sim.sleepingBodies', sleeping);
  }

  const paint = prunePaintMarks(w.paint, state.bodies, w.bodies, physics.bodyIds);
  const cratePieceOrder = syncCratePieceOrder(w.cratePieceOrder, w.bodies);
  const splinterTimers = pruneSplinterTimers(w.splinterTimers, w.bodies);
  const game: YardGameState = Object.freeze({
    showcase: w.showcase,
    frame: state.frame + 1,
    buggyWheels: w.physics.bodyIds.has('vehicle-chassis') ? buggy?.wheels ?? [] : [],
    buggyVehicle: w.physics.bodyIds.has('vehicle-chassis') ? buggy?.vehicle : undefined,
    bodies: w.bodies,
    bodyIds: physicsBodyIds(physics),
    players: w.players,
    stats: w.stats,
    contraptions: w.contraptions,
    impacts: keepImpacts(state.impacts, impacts, state.frame),
    ...(paint === undefined ? {} : { paint }),
    ...(splinterTimers === undefined ? {} : { splinterTimers }),
    ...(cratePieceOrder === undefined ? {} : { cratePieceOrder }),
    attractions: w.attractions,
    nextSerial: w.nextSerial,
  });
  endPhase('sim.gameAfter', phaseStart);
  return { game };
}
