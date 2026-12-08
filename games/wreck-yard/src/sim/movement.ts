import { ELEVATOR } from './attractions';
import { returnsCrossing, type PortalEndName } from './returns';
import { clipVector3D, meters, solvePlanes3D, vec3 } from '@series-inc/rundot-syncplay/physics/3d';
import type { PhysicsCollisionPlane3D, PhysicsPlaneResult3D, PhysicsQueryView3D, PhysicsWorld3D } from '@series-inc/rundot-syncplay/physics/3d';
import {
  ARENA_EXTENT,
  DT,
  FLOOR_Y,
  JETPACK_FUEL_DRAIN,
  JETPACK_FUEL_RECHARGE,
  JETPACK_THRUST_XZ,
  JETPACK_THRUST_Y,
  PLAYER_GRAVITY,
  PLAYER_HEIGHT,
  PLAYER_MOVE_SPEED,
  PLAYER_RADIUS,
} from './constants';
import { clamp, lerp, type Vec3 } from './math';
import { ANGLE_SCALE, LOOK_PITCH_LIMIT, type YardInput } from './input';
import type { OpenYardPhysicsWorld } from './physics';
import type { PlayerState } from './state';

const HALF_HEIGHT = PLAYER_HEIGHT * 0.5 - PLAYER_RADIUS;

/** Highest edge the player can climb without the thruster (m). */
export const STEP_HEIGHT = 0.5;
const SKIN_WIDTH = 0.005;
const STEP_CAPSULE = { type: 'capsule', radius: meters(PLAYER_RADIUS + SKIN_WIDTH), halfHeight: meters(HALF_HEIGHT + SKIN_WIDTH) } as const;
const SOLID_QUERY = { hitTriggers: false, hitSensors: false, maxPortalDepth: 0 } as const;
const MOVER_FILTER = { hitTriggers: false, hitSensors: false } as const;
const MAX_SLOPE_RISE = 0.8;
const WALKABLE_NORMAL_Y = 1 / Math.sqrt(1 + MAX_SLOPE_RISE * MAX_SLOPE_RISE);

const CAST_MOVER = {
  center1: vec3(meters, 0, -HALF_HEIGHT, 0),
  center2: vec3(meters, 0, HALF_HEIGHT, 0),
  radius: meters(PLAYER_RADIUS + SKIN_WIDTH),
} as const;
const COLLIDE_MOVER = {
  center1: vec3(meters, 0, -HALF_HEIGHT, 0),
  center2: vec3(meters, 0, HALF_HEIGHT, 0),
  radius: meters(PLAYER_RADIUS + 2 * SKIN_WIDTH),
} as const;

const GROUND_SNAP_DOWN = 0.14;
const CARRY_PROBE_DEPTH = 0.04;
const CAST_MARGIN = 0.001;

const FLOOR_STANDING_CENTER_Y = FLOOR_Y + PLAYER_RADIUS + HALF_HEIGHT;

const MOVEMENT_BOUNDS = {
  minX: -ARENA_EXTENT + 1, maxX: ARENA_EXTENT - 1,
  minY: FLOOR_Y - 2, maxY: 40,
  minZ: -ARENA_EXTENT + 1, maxZ: ARENA_EXTENT - 1,
};

type PlayerPose = Pick<PlayerState, 'x' | 'y' | 'z' | 'grounded'>;

export type MovementQueryWorld = PhysicsQueryView3D & { readonly portalPairs?: PhysicsWorld3D['portalPairs'] };

export interface FootMotionState {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly vx: number;
  readonly vy: number;
  readonly vz: number;
  readonly grounded: boolean;
  readonly fuel: number;
}

export interface FootMotionResult extends FootMotionState {
  readonly yaw: number;
  readonly pitch: number;
  readonly jetpackActive: boolean;
  /** The Returns end that the player entered this tick, or null. */
  readonly portalEntered: PortalEndName | null;
}

/**
 * Pure single-tick on-foot movement shared by authoritative simulation and `local-only` prediction.
 * Uses only read-only spatial queries on `world` (`PhysicsQueryView3D`).
 */
export function stepPlayerFootMotion(
  world: MovementQueryWorld,
  player: FootMotionState,
  input: Pick<YardInput, 'yaw' | 'pitch' | 'moveX' | 'moveZ' | 'jetpack'>,
  returnsOpenWhenUnlisted = true,
): FootMotionResult {
  const yaw = input.yaw / ANGLE_SCALE;
  const pitch = clamp(input.pitch / ANGLE_SCALE, -LOOK_PITCH_LIMIT, LOOK_PITCH_LIMIT);

  const sinY = Math.sin(yaw);
  const cosY = Math.cos(yaw);
  const fwdX = -sinY;
  const fwdZ = -cosY;
  const rightX = cosY;
  const rightZ = -sinY;

  const inputLength = Math.max(1, Math.hypot(input.moveX, input.moveZ));
  const moveX = clamp(input.moveX ?? 0, -1, 1) / inputLength;
  const moveZ = clamp(input.moveZ ?? 0, -1, 1) / inputLength;

  const targetVx = (fwdX * moveZ + rightX * moveX) * PLAYER_MOVE_SPEED;
  const targetVz = (fwdZ * moveZ + rightZ * moveX) * PLAYER_MOVE_SPEED;

  let vx = player.vx;
  let vy = player.vy;
  let vz = player.vz;
  let fuel = player.fuel;
  let jetpackActive = false;

  if (input.jetpack && fuel > 0) {
    jetpackActive = true;
    vy = Math.min(vy + JETPACK_THRUST_Y * DT, 12.0);
    vx += (fwdX * moveZ + rightX * moveX) * JETPACK_THRUST_XZ * DT;
    vz += (fwdZ * moveZ + rightZ * moveX) * JETPACK_THRUST_XZ * DT;
    fuel = Math.max(0, fuel - JETPACK_FUEL_DRAIN);
  } else {
    vy = Math.max(vy - PLAYER_GRAVITY * DT, -24.0);
  }

  if (player.grounded) {
    if (moveX === 0 && moveZ === 0) {
      // Ground static friction: instantaneous stop, eliminates ice-skating slide
      vx *= 0.15;
      vz *= 0.15;
      if (Math.abs(vx) < 0.05) vx = 0;
      if (Math.abs(vz) < 0.05) vz = 0;
    } else {
      // Responsive ground traction
      vx = lerp(vx, targetVx, 0.6);
      vz = lerp(vz, targetVz, 0.6);
    }
  } else {
    // Air inertia
    vx = lerp(vx, targetVx, 0.08);
    vz = lerp(vz, targetVz, 0.08);
  }

  const moved = movePlayerInWorld(world, player, [vx, vy, vz], returnsOpenWhenUnlisted);
  const { x, y, z, grounded } = moved;
  [vx, vy, vz] = moved.velocity;
  if (grounded) fuel = Math.min(100, fuel + JETPACK_FUEL_RECHARGE);

  return {
    x,
    y,
    z,
    vx,
    vy,
    vz,
    yaw,
    pitch,
    grounded,
    fuel,
    jetpackActive,
    portalEntered: moved.portalEntered,
  };
}

/** Move with Box3D's plane-solving mover. A blocked grounded move can climb a low edge. */
export function movePlayer(physics: OpenYardPhysicsWorld, player: PlayerPose, velocity: Vec3) {
  return movePlayerInWorld(physics.world, player, velocity);
}

/** Move with Box3D's plane-solving mover using a read-only physics query view. */
export function movePlayerInWorld(
  world: MovementQueryWorld,
  player: PlayerPose,
  velocity: Vec3,
  returnsOpenWhenUnlisted = true,
) {
  const moved = moveOnSurfaces(world, player, velocity);
  const crossing = returnsCrossing(
    world,
    [player.x, player.y + HALF_HEIGHT, player.z],
    [moved.x, moved.y + HALF_HEIGHT, moved.z],
    moved.velocity,
    returnsOpenWhenUnlisted,
  );
  if (!crossing) return { ...moved, portalEntered: null };
  return { x: crossing.position[0], y: crossing.position[1] - HALF_HEIGHT, z: crossing.position[2], grounded: false, velocity: crossing.velocity,
    portalEntered: crossing.kind === 'crossed' ? crossing.entered : null };
}

function moveOnSurfaces(world: MovementQueryWorld, player: PlayerPose, velocity: Vec3) {
  const direct = moveWithMover(world, player, velocity);
  const dx = velocity[0] * DT;
  const dz = velocity[2] * DT;
  const wanted = Math.hypot(dx, dz);
  const moved = Math.hypot(direct.x - player.x, direct.z - player.z);
  if (!player.grounded || velocity[1] > 0 || wanted < 1e-4 || moved >= wanted * 0.9) return direct;

  const x = player.x + dx;
  const z = player.z + dz;
  if (x < MOVEMENT_BOUNDS.minX || x > MOVEMENT_BOUNDS.maxX || z < MOVEMENT_BOUNDS.minZ || z > MOVEMENT_BOUNDS.maxZ) return direct;
  const centerY = player.y + HALF_HEIGHT;
  const lift = STEP_HEIGHT + 2 * SKIN_WIDTH + 0.002;
  const up = world.shapeCast({
    ...SOLID_QUERY, shape: STEP_CAPSULE,
    x: meters(player.x), y: meters(centerY), z: meters(player.z),
    dx: 0, dy: 1, dz: 0, maxDistance: meters(lift),
  });
  if (up.some((hit) => hit.normal.y > 0.5 && hit.point.y > centerY)) return direct;

  const liftedY = centerY + lift;
  const forward = world.shapeCast({
    ...SOLID_QUERY, shape: STEP_CAPSULE,
    x: meters(player.x), y: meters(liftedY), z: meters(player.z),
    dx: dx / wanted, dy: 0, dz: dz / wanted, maxDistance: meters(wanted),
  });
  if (forward.length > 0) return direct;

  const landings = world.shapeCast({
    ...SOLID_QUERY, shape: STEP_CAPSULE,
    x: meters(x), y: meters(liftedY), z: meters(z),
    dx: 0, dy: -1, dz: 0, maxDistance: meters(lift + 0.02),
  });
  for (const hit of landings) {
    if (hit.normal.y >= 0 || hit.distance <= 0) continue;
    const y = liftedY - hit.distance + 0.001;
    const rise = y - centerY;
    if (rise > lift + 0.001) continue;
    if (hit.point.y - (centerY - HALF_HEIGHT - PLAYER_RADIUS) > STEP_HEIGHT + 0.005) continue;
    // A capsule corner normal is not the surface slope. Check the top face.
    const surface = world.raycast({
      ...SOLID_QUERY,
      x: meters(hit.point.x + hit.normal.x * 0.01), y: meters(hit.point.y + 0.02), z: meters(hit.point.z + hit.normal.z * 0.01),
      dx: 0, dy: -1, dz: 0, maxDistance: meters(0.04),
    })[0];
    if (!surface || surface.bodyId !== hit.bodyId || surface.normal.y < WALKABLE_NORMAL_Y) continue;
    const inside = world.overlap({ ...SOLID_QUERY, shape: STEP_CAPSULE, x: meters(x), y: meters(y), z: meters(z) });
    if (inside.length > 0) continue;
    return { x, y: y - HALF_HEIGHT, z, grounded: true, velocity: [velocity[0], 0, velocity[2]] as Vec3 };
  }
  return direct;
}

/** True when a mover contact rests on a walkable surface, promoting flat ledges hit by the capsule bottom. */
function isWalkableContact(world: MovementQueryWorld, x: number, centerY: number, z: number, hit: PhysicsPlaneResult3D): boolean {
  const n = hit.plane.normal;
  if (n.y >= WALKABLE_NORMAL_Y) return true;
  if (n.y < 0.5 || hit.point.y >= -HALF_HEIGHT) return false;
  const surface = world.raycast({
    ...SOLID_QUERY,
    onlyBody: world.resolveBody(hit.bodyId),
    x: meters(x + hit.point.x - n.x * 0.01),
    y: meters(centerY + hit.point.y + 0.02),
    z: meters(z + hit.point.z - n.z * 0.01),
    dx: 0, dy: -1, dz: 0, maxDistance: meters(0.05),
  })[0];
  return surface !== undefined && surface.normal.y >= WALKABLE_NORMAL_Y;
}

function toCollisionPlanes(hits: readonly PhysicsPlaneResult3D[]): PhysicsCollisionPlane3D[] {
  return hits.map((hit) => ({
    plane: hit.plane,
    pushLimit: meters(Number.MAX_VALUE),
    push: meters(0),
    clipVelocity: true,
  }));
}

type CachedCollideFn = (cx: number, cy: number, cz: number) => readonly PhysicsPlaneResult3D[];

const STATIC_MOVER_FILTER = {
  hitStatics: true,
  hitDynamics: false,
  hitKinematics: true,
  ...MOVER_FILTER,
} as const;

const DYNAMIC_MOVER_FILTER = {
  hitStatics: false,
  hitDynamics: true,
  hitKinematics: false,
  ...MOVER_FILTER,
} as const;

/**
 * Resolve any overlap caused by dynamic bodies moving into the capsule during physics step.
 * Static/kinematic geometry is always respected first and dynamic pushes are cast-clamped against
 * static/kinematic solids so falling stacks can never shove the player through a floor or wall.
 */
function depenetrate(
  world: MovementQueryWorld,
  collideAt: CachedCollideFn,
  x: number,
  centerY: number,
  z: number,
): { x: number; centerY: number; z: number } {
  for (let pass = 0; pass < 3; pass += 1) {
    const hits = collideAt(x, centerY, z);
    if (!hits.some((hit) => hit.plane.offset > SKIN_WIDTH + 1e-4)) break;

    let movedAny = false;

    // 1. Resolve static/kinematic overlaps first so floors, platforms, and walls stay inviolable.
    const staticHits = world.collideMover({
      origin: vec3(meters, x, centerY, z),
      mover: COLLIDE_MOVER,
      ...STATIC_MOVER_FILTER,
    });
    if (staticHits.some((hit) => hit.plane.offset > SKIN_WIDTH + 1e-4)) {
      const solvedStatic = solvePlanes3D(vec3(meters, 0, 0, 0), toCollisionPlanes(staticHits));
      const staticLen = Math.hypot(solvedStatic.delta.x, solvedStatic.delta.y, solvedStatic.delta.z);
      if (staticLen >= 1e-5) {
        x += solvedStatic.delta.x;
        centerY += solvedStatic.delta.y;
        z += solvedStatic.delta.z;
        movedAny = true;
      }
    }

    // 2. Resolve dynamic overlaps, clamping any displacement against static/kinematic geometry.
    const dynHits = world.collideMover({
      origin: vec3(meters, x, centerY, z),
      mover: COLLIDE_MOVER,
      ...DYNAMIC_MOVER_FILTER,
    });
    if (dynHits.some((hit) => hit.plane.offset > SKIN_WIDTH + 1e-4)) {
      const solvedDyn = solvePlanes3D(vec3(meters, 0, 0, 0), toCollisionPlanes(dynHits));
      const dx = solvedDyn.delta.x;
      const dy = solvedDyn.delta.y;
      const dz = solvedDyn.delta.z;
      const len = Math.hypot(dx, dy, dz);
      if (len >= 1e-5) {
        const fraction = world.castMover({
          origin: vec3(meters, x, centerY, z),
          mover: CAST_MOVER,
          translation: vec3(meters, dx, dy, dz),
          ...STATIC_MOVER_FILTER,
        });
        const moveFrac = fraction < 1 ? Math.max(0, fraction - CAST_MARGIN / len) : 1;
        if (moveFrac > 0) {
          x += dx * moveFrac;
          centerY += dy * moveFrac;
          z += dz * moveFrac;
          movedAny = true;
        }

        // If a falling dynamic body tried to crush the player downward into a static floor or
        // platform, slide horizontally out from under it (still clamped against static walls).
        if (fraction < 1 && dy < -1e-4) {
          let ex = 0;
          let ez = 0;
          let deepest = dynHits[0]!;
          for (const hit of dynHits) {
            if (hit.plane.offset > deepest.plane.offset) deepest = hit;
            if (hit.plane.offset > SKIN_WIDTH) {
              ex += hit.plane.normal.x * hit.plane.offset;
              ez += hit.plane.normal.z * hit.plane.offset;
            }
          }
          let eLen = Math.hypot(ex, ez);
          if (eLen < 1e-4) {
            const bodyPos = world.readMotion(world.resolveBody(deepest.bodyId)).position;
            ex = x - bodyPos.x;
            ez = z - bodyPos.z;
            eLen = Math.hypot(ex, ez);
            if (eLen < 1e-4) {
              ex = 1;
              ez = 0;
              eLen = 1;
            }
          }
          const escapeDist = Math.min(0.45, Math.max(0.15, deepest.plane.offset));
          const escX = (ex / eLen) * escapeDist;
          const escZ = (ez / eLen) * escapeDist;
          const escFrac = world.castMover({
            origin: vec3(meters, x, centerY, z),
            mover: CAST_MOVER,
            translation: vec3(meters, escX, 0, escZ),
            ...STATIC_MOVER_FILTER,
          });
          const safeEscFrac = escFrac < 1 ? Math.max(0, escFrac - CAST_MARGIN / escapeDist) : 1;
          if (safeEscFrac > 1e-4) {
            x += escX * safeEscFrac;
            z += escZ * safeEscFrac;
            movedAny = true;
          }
        }
      }
    }

    if (!movedAny) break;
  }
  return { x, centerY, z };
}

/** Horizontal carry from a moving dynamic body directly beneath the player's feet. */
function dynamicCarryVelocity(world: MovementQueryWorld, x: number, centerY: number, z: number): { vx: number; vz: number } {
  const probeY = centerY - CARRY_PROBE_DEPTH;
  const hits = world.collideMover({
    origin: vec3(meters, x, probeY, z),
    mover: COLLIDE_MOVER,
    hitStatics: false, hitDynamics: true, hitKinematics: false,
    ...MOVER_FILTER,
  });
  let best: PhysicsPlaneResult3D | undefined;
  for (const hit of hits) {
    if (!isWalkableContact(world, x, probeY, z, hit)) continue;
    if (!best || hit.plane.offset > best.plane.offset) best = hit;
  }
  if (!best) return { vx: 0, vz: 0 };
  const motion = world.readMotion(world.resolveBody(best.bodyId));
  return { vx: motion.linearVelocity.x, vz: motion.linearVelocity.z };
}

/** Smooth 3D move-and-slide for falling or sliding down steep unwalkable surfaces. */
function slideVertical(
  world: MovementQueryWorld,
  collideAt: CachedCollideFn,
  x: number,
  centerY: number,
  z: number,
  dy: number,
  vx: number,
  vy: number,
  vz: number,
): { x: number; centerY: number; z: number; vx: number; vy: number; vz: number; grounded: boolean } {
  let remX = 0;
  let remY = dy;
  let remZ = 0;
  let totalX = 0;
  let totalY = 0;
  let totalZ = 0;

  for (let iter = 0; iter < 3; iter += 1) {
    if (Math.hypot(remX, remY, remZ) < 1e-5) break;
    const hits = collideAt(x, centerY, z);
    const planes = toCollisionPlanes(hits);
    const solved = solvePlanes3D(vec3(meters, remX, remY, remZ), planes);
    const dx = solved.delta.x;
    const sy = solved.delta.y;
    const dz = solved.delta.z;
    const len = Math.hypot(dx, sy, dz);
    if (len < 1e-6) {
      const clipped = clipVector3D({ x: vx, y: vy, z: vz }, planes);
      vx = clipped.x;
      vy = clipped.y;
      vz = clipped.z;
      break;
    }
    const fraction = world.castMover({
      origin: vec3(meters, x, centerY, z),
      mover: CAST_MOVER,
      translation: vec3(meters, dx, sy, dz),
      ...MOVER_FILTER,
    });
    const moveFrac = fraction < 1 ? Math.max(0, fraction - CAST_MARGIN / len) : 1;
    x += dx * moveFrac;
    centerY += sy * moveFrac;
    z += dz * moveFrac;
    totalX += dx * moveFrac;
    totalY += sy * moveFrac;
    totalZ += dz * moveFrac;

    const clipped = clipVector3D({ x: vx, y: vy, z: vz }, planes);
    vx = clipped.x;
    vy = clipped.y;
    vz = clipped.z;

    if (fraction >= 1) break;
    const remain = 1 - moveFrac;
    remX = dx * remain;
    remY = sy * remain;
    remZ = dz * remain;
  }

  const endHits = collideAt(x, centerY, z);
  if (endHits.some((hit) => isWalkableContact(world, x, centerY, z, hit))) {
    return { x, centerY, z, vx, vy: 0, vz, grounded: true };
  }
  // Wedged stably in a V-notch between opposing tilted surfaces: settle instead of jittering.
  const hasUpwardSupport = endHits.some((hit) => hit.plane.normal.y > 0.15);
  if (hasUpwardSupport && dy < -0.005 && Math.hypot(totalX, totalY, totalZ) < 0.003) {
    return { x, centerY, z, vx: 0, vy: 0, vz: 0, grounded: true };
  }
  return { x, centerY, z, vx, vy, vz, grounded: false };
}

/** Move with Box3D's native collideMover / castMover / solvePlanes3D against exact oriented shapes. */
function moveWithMover(world: MovementQueryWorld, player: PlayerPose, velocity: Vec3) {
  let lastCx = NaN;
  let lastCy = NaN;
  let lastCz = NaN;
  let lastHits: readonly PhysicsPlaneResult3D[] = [];
  const collideAt: CachedCollideFn = (cx, cy, cz) => {
    if (cx === lastCx && cy === lastCy && cz === lastCz) return lastHits;
    lastHits = world.collideMover({ origin: vec3(meters, cx, cy, cz), mover: COLLIDE_MOVER, ...MOVER_FILTER });
    lastCx = cx;
    lastCy = cy;
    lastCz = cz;
    return lastHits;
  };

  let { x, centerY, z } = depenetrate(world, collideAt, player.x, player.y + HALF_HEIGHT, player.z);
  let vx = velocity[0];
  let vy = velocity[1];
  let vz = velocity[2];

  if (player.grounded && vy <= 0) {
    const carry = dynamicCarryVelocity(world, x, centerY, z);
    vx += carry.vx;
    vz += carry.vz;
  }

  // Phase 1: Horizontal move-and-slide. Walkable slopes lift naturally; steep slopes act as walls.
  let remX = vx * DT;
  let remZ = vz * DT;
  for (let iter = 0; iter < 4; iter += 1) {
    if (Math.hypot(remX, remZ) < 1e-5) break;
    const remLen = Math.hypot(remX, remZ);
    const dirX = remX / remLen;
    const dirZ = remZ / remLen;
    const hits = collideAt(x, centerY, z);
    const planes: PhysicsCollisionPlane3D[] = hits.map((hit) => {
      const n = hit.plane.normal;
      // Only climb true walkable slopes horizontally; vertical edges & steep faces act as walls
      // so ceiling-blocked ledges are handled by moveOnSurfaces with a headroom check.
      if (n.y > 0 && n.y < WALKABLE_NORMAL_Y && hit.plane.offset <= SKIN_WIDTH + 0.002) {
        const hLen = Math.hypot(n.x, n.z);
        if (hLen > 1e-4) {
          return {
            plane: { normal: { x: n.x / hLen, y: 0, z: n.z / hLen }, offset: meters(Math.min(hit.plane.offset, SKIN_WIDTH)) },
            pushLimit: meters(Number.MAX_VALUE),
            push: meters(0),
            clipVelocity: true,
          };
        }
      }
      // On a sharp box corner grazed head-on (e.g. a doorway jamb), use the flat front face
      // normal so the rounded capsule does not auto-steer sideways around a perpendicular wall.
      if (Math.abs(n.y) < 0.1 && -(n.x * dirX + n.z * dirZ) > 0.75) {
        const face = world.raycast({
          ...SOLID_QUERY,
          onlyBody: world.resolveBody(hit.bodyId),
          x: meters(x + hit.point.x - n.x * 0.01 - dirX * 0.04),
          y: meters(centerY + hit.point.y),
          z: meters(z + hit.point.z - n.z * 0.01 - dirZ * 0.04),
          dx: dirX, dy: 0, dz: dirZ, maxDistance: meters(0.08),
        })[0];
        if (face && Math.abs(face.normal.y) < 0.1 && -(face.normal.x * dirX + face.normal.z * dirZ) > 0.98) {
          return {
            plane: { normal: face.normal, offset: meters(Math.min(hit.plane.offset, SKIN_WIDTH)) },
            pushLimit: meters(Number.MAX_VALUE),
            push: meters(0),
            clipVelocity: true,
          };
        }
      }
      return {
        plane: hit.plane,
        pushLimit: meters(Number.MAX_VALUE),
        push: meters(0),
        clipVelocity: true,
      };
    });

    const solved = solvePlanes3D(vec3(meters, remX, 0, remZ), planes);
    const dx = solved.delta.x;
    const dy = Math.min(solved.delta.y, STEP_HEIGHT);
    const dz = solved.delta.z;
    const len = Math.hypot(dx, dy, dz);
    if (len < 1e-6) {
      const clipped = clipVector3D({ x: vx, y: 0, z: vz }, planes);
      vx = clipped.x;
      vz = clipped.z;
      break;
    }

    const fraction = world.castMover({
      origin: vec3(meters, x, centerY, z),
      mover: CAST_MOVER,
      translation: vec3(meters, dx, dy, dz),
      ...MOVER_FILTER,
    });
    const moveFrac = fraction < 1 ? Math.max(0, fraction - CAST_MARGIN / len) : 1;
    x += dx * moveFrac;
    centerY += dy * moveFrac;
    z += dz * moveFrac;

    const clipped = clipVector3D({ x: vx, y: 0, z: vz }, planes);
    vx = clipped.x;
    vz = clipped.z;

    if (fraction >= 1) break;
    const remain = 1 - moveFrac;
    remX = dx * remain;
    remZ = dz * remain;
  }

  // Phase 2: Vertical motion, landing, ground-snap, and steep-slope sliding.
  let grounded = false;
  const dy = vy * DT;
  if (dy > 0) {
    const fraction = world.castMover({
      origin: vec3(meters, x, centerY, z),
      mover: CAST_MOVER,
      translation: vec3(meters, 0, dy, 0),
      ...MOVER_FILTER,
    });
    const moveFrac = fraction < 1 ? Math.max(0, fraction - 0.002 / dy) : 1;
    centerY += dy * moveFrac;
    if (fraction < 1) vy = 0;
  } else {
    const startHits = collideAt(x, centerY, z);
    const startWalkable = startHits.some((hit) => isWalkableContact(world, x, centerY, z, hit));
    if (startWalkable) {
      grounded = true;
      vy = 0;
    } else if (startHits.some((hit) => hit.plane.normal.y > 0.05)) {
      const slid = slideVertical(world, collideAt, x, centerY, z, dy, vx, vy, vz);
      ({ x, centerY, z, vx, vy, vz, grounded } = slid);
    } else {
      const sweepDist = Math.max(-dy, player.grounded ? GROUND_SNAP_DOWN : 0.015);
      const fraction = world.castMover({
        origin: vec3(meters, x, centerY, z),
        mover: CAST_MOVER,
        translation: vec3(meters, 0, -sweepDist, 0),
        ...MOVER_FILTER,
      });
      if (fraction < 1) {
        const drop = sweepDist * fraction;
        const hitY = centerY - drop;
        const landHits = collideAt(x, hitY, z);
        const landWalkable = landHits.some((hit) => isWalkableContact(world, x, hitY, z, hit));
        if (landWalkable && (player.grounded || drop <= -dy + 0.015)) {
          centerY = hitY;
          grounded = true;
          vy = 0;
        } else if (drop <= -dy + 1e-4) {
          // Hit an unwalkable steep face mid-fall: slide smoothly down it with remaining fall.
          centerY = hitY;
          const remDy = dy + drop;
          if (remDy < -1e-5) {
            const slid = slideVertical(world, collideAt, x, centerY, z, remDy, vx, vy, vz);
            ({ x, centerY, z, vx, vy, vz, grounded } = slid);
          }
        } else {
          centerY += dy;
        }
      } else {
        centerY += dy;
      }
    }
  }

  ({ x, centerY, z } = depenetrate(world, collideAt, x, centerY, z));

  // Keep riding the elevator deck cleanly when it rises or descends under the player.
  const elevatorId = world.resolveKeyId(ELEVATOR.id);
  if (elevatorId !== undefined && vy <= 0) {
    const elevator = world.readMotion(world.resolveBody(elevatorId));
    const top = elevator.position.y + ELEVATOR.size[1] / 2;
    const overElevator = Math.abs(x - ELEVATOR.x) <= ELEVATOR.size[0] / 2
      && Math.abs(z - ELEVATOR.z) <= ELEVATOR.size[2] / 2;
    const feetY = centerY - HALF_HEIGHT - PLAYER_RADIUS;
    if (overElevator && player.y - PLAYER_RADIUS >= top - 0.08 && feetY <= top + 0.02) {
      centerY = top + PLAYER_RADIUS + HALF_HEIGHT + SKIN_WIDTH;
      vy = 0;
      grounded = true;
    }
  }

  // Arena bounds. Never let a player who started on or above the arena floor be pushed beneath it.
  const startedAboveFloor = player.y + HALF_HEIGHT >= FLOOR_STANDING_CENTER_Y - 0.05;
  const minCenterY = startedAboveFloor && world.resolveKeyId('shell:floor') !== undefined
    ? FLOOR_STANDING_CENTER_Y
    : MOVEMENT_BOUNDS.minY;
  if (x < MOVEMENT_BOUNDS.minX) { x = MOVEMENT_BOUNDS.minX; vx = Math.max(0, vx); }
  else if (x > MOVEMENT_BOUNDS.maxX) { x = MOVEMENT_BOUNDS.maxX; vx = Math.min(0, vx); }
  if (z < MOVEMENT_BOUNDS.minZ) { z = MOVEMENT_BOUNDS.minZ; vz = Math.max(0, vz); }
  else if (z > MOVEMENT_BOUNDS.maxZ) { z = MOVEMENT_BOUNDS.maxZ; vz = Math.min(0, vz); }
  if (centerY < minCenterY) { centerY = minCenterY; vy = Math.max(0, vy); grounded = true; }
  else if (centerY > MOVEMENT_BOUNDS.maxY) { centerY = MOVEMENT_BOUNDS.maxY; vy = Math.min(0, vy); }

  return {
    x, y: centerY - HALF_HEIGHT, z,
    grounded,
    velocity: [vx, vy, vz] as Vec3,
  };
}
