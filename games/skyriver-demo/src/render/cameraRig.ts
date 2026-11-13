/**
 * @file cameraRig.ts — the Skyriver chase camera, as a pure function of the frame it renders.
 *
 * Plan anchors (.plans/skyriver-syncplay-demo.html):
 *   R5 — "chase-cam smoothing is a pure function of (previous projection, current projection, alpha)
 *     with explicit reset on restore/rollback".
 *   P2-13 — pure chase-cam smoothing specified (no persistent smoothing accumulators).
 *   Visual target "Chase Cam — Red Shuttle" — the shuttle sits ahead in frame with its thrusters
 *     toward the camera, the city canyon opening up past it.
 *   A5 — "chase-cam shows no jump after simulated restore".
 *
 * WHY THERE IS NO SMOOTHING STATE
 * -------------------------------
 * The obvious way to write a chase cam is to keep a camera position and ease it toward a target each
 * frame. That is exactly what breaks under this engine: a rollback, a checkpoint hydration or a
 * replay seek moves the simulation discontinuously, and an eased camera would then sweep across the
 * seam — a visible jump whose length depends on how far the sim moved. Every value here is computed
 * from (previous projection, current projection, alpha) alone, so the pose after a restore is the
 * pose the same frame always had. "Reset on restore" is free because there is nothing to reset.
 *
 * The smoothing the look needs instead comes from interpolation (session.ts interpolates the two
 * projections, and snaps rather than sweeps when the tick gap is not 1) and from the boom geometry,
 * which trails the shuttle's own heading rather than chasing the camera's previous heading.
 *
 * Angles are in turns, matching the sim (src/sim/systems.ts).
 *
 * T2: the boom is no longer kept out of the city by a clamp on |x|. That clamp assumed the canyon
 * ran straight through the origin, which stopped being true when the city became a 12.8 km loop, and
 * it could only ever protect the camera from walls that happened to sit at |x| = 510. When the caller
 * hands over the authoritative component set the boom is *swept* instead: a radius-8 sphere travels
 * from the hull toward the final desired pose — after the boost shake, so the pose that is checked is
 * the pose that is drawn — and stops at the first exact contact. Shape-generation probes inside the
 * recipe have no access to solids (that would be a generation recursion), so they pass the named
 * no-solid planning path and keep the historical recipe limits.
 *
 * Every trigonometric value goes through world/pinnedMath.ts, because the recipe's route planner
 * calls this function and its output therefore reaches physical placement.
 */
import type { PerspectiveCamera } from 'three';

import type { SkyriverProjection } from '../sim/runtime';
import { interpolateSkyriverFlight } from '../sim/presentation';
import type { SkyriverCamera, SkyriverFlight } from '../sim/systems';
import { CHASM_BOUNDS, SKYRIVER_VISUAL_CORRIDOR } from '../sim/bounds';
import { SKYRIVER_ROOFLINE_MIN_M } from './flightConstants';
import { SKYRIVER_CAMERA_CONTACT_RADIUS_M } from '../world/contactRadii';
import {
  skyriverSolidQueryFor,
  type SkyriverSolidComponent,
  type SkyriverSolidQuery,
} from '../world/solidQuery';
import { skyMath } from '../world/pinnedMath';

const TURNS_TO_RADIANS = Math.PI * 2;

/** Boom length at cruise speed, metres. Far enough back to hold the whole shuttle in frame. */
export const CHASE_DISTANCE_M = 22;
/** Extra boom length at top speed. Acceleration reads as the city pulling away behind the craft. */
export const CHASE_SPEED_PULLBACK_M = 10;
/** Boom lift above the shuttle, metres. Puts the rear deck and its taillight strip in view. */
/** T7: craned up — the chase looks down on the shuttle and into the canyon below it. */
export const CHASE_HEIGHT_M = 10.5;
/**
 * How much of the shuttle's own climb angle the boom follows, 0..1.
 *
 * Below 1 the boom stays flatter than the craft, so a climb shows the thrusters and a dive shows the
 * canopy instead of the camera rigidly sitting on the flight axis. T6R lowered it from 0.55: at the
 * sim's 54-degree pitch limit the old boom pitched the view ~30 degrees up, over the roofline.
 */
export const CHASE_PITCH_FOLLOW = 0.2;
/**
 * T6R hard limits on the boom elevation, turns, after the orbit offset is added: about 20 degrees
 * down and 9 degrees up. Combined with the presented canyon walls (presentationLayout.ts) this keeps
 * every frame inside the chasm: walls on both sides, depth below, never a full-sky frame.
 */
/** T7-2: limit ~-12 degrees (was -20): the horizon holds the top 25-30% of the frame. */
export const CHASE_PITCH_MIN_TURNS = -0.034;
export const CHASE_PITCH_MAX_TURNS = 0.025;
/** Aim point ahead of the shuttle, metres, along the boom. */
export const CHASE_LOOK_AHEAD_M = 140;
/**
 * Aim point drop, metres. Tilts the view down into the canyon so the shuttle sits in the lower third
 * and the vanishing point sits ahead of and above it (the Neon Rain composition).
 */
/** T7: ~12 degrees more look-down than T6R-2 (aim drop 9 m -> 36 m at 140 m ahead, plus the crane). */
/**
 * T7-2: aim drop retuned with the crane so the view pitches ~12.5 degrees down: rivers and depth
 * below, horizon near the top 30%, crowned rooflines and the hazed sky band in the upper third.
 */
export const CHASE_LOOK_DOWN_M = 25;
/** T7-3: aim a few degrees higher than T7-2 so crowns and the sky band frame the winding view. */
export const CHASE_LOOK_DOWN_AUTOPILOT_M = 13;
/** T7-3: share of the craft's bank the camera follows (it leans into the turns with it). */
export const CHASE_BANK_FOLLOW = 0.55;
/** T7 boost drama: field-of-view widen at full boost, degrees, and camera shake amplitude, metres. */
export const CHASE_BOOST_FOV_DEG = 12;
export const CHASE_BOOST_SHAKE_M = 0.28;
export const CHASE_BASE_FOV_DEG = 62;
/**
 * T7 fly mode: the boom's heading is compressed toward the canyon axis by this factor on its
 * across-canyon component, so the vanishing point and both walls stay in frame while the pilot
 * crabs. Continuous everywhere; only a heading within a few degrees of dead-across still faces a wall.
 */
export const CHASE_FLY_YAW_COMPRESSION = 0.45;
/** T7 fly mode: when the wall ahead is nearer than this, metres, the boom lengthens (up to +14 m). */
export const CHASE_WALL_PULLBACK_RANGE_M = 380;

/** Camera limits follow all six flight limits. Allow space for the chase boom. */
const CHASE_VOLUME_MARGIN_M = 40;
export const CHASE_WORLD_BOUNDS = Object.freeze({
  minX: CHASM_BOUNDS.minX - CHASE_VOLUME_MARGIN_M,
  maxX: CHASM_BOUNDS.maxX + CHASE_VOLUME_MARGIN_M,
  minY: CHASM_BOUNDS.minY - CHASE_VOLUME_MARGIN_M,
  maxY: CHASM_BOUNDS.maxY + CHASE_VOLUME_MARGIN_M,
  minZ: CHASM_BOUNDS.minZ - CHASE_VOLUME_MARGIN_M,
  maxZ: CHASM_BOUNDS.maxZ + CHASE_VOLUME_MARGIN_M,
});
export const CHASE_MIN_ALTITUDE_M = CHASE_WORLD_BOUNDS.minY;
export const CHASE_MAX_ALTITUDE_M = CHASE_WORLD_BOUNDS.maxY;
export const CHASE_MAX_ABS_X_M = Math.max(-CHASE_WORLD_BOUNDS.minX, CHASE_WORLD_BOUNDS.maxX);

// The geometry planner keeps its historical recipe. Live flight uses the world limits.
const PLANNING_MIN_ALTITUDE_M = Math.max(12, SKYRIVER_VISUAL_CORRIDOR.minY - 40);
const PLANNING_MAX_ALTITUDE_M = SKYRIVER_ROOFLINE_MIN_M - 120;
const PLANNING_MAX_ABS_X_M = 425;

/** The chase camera's contact sphere, metres. Defined once in world/contactRadii.ts. */
export const CHASE_CAMERA_RADIUS_M = SKYRIVER_CAMERA_CONTACT_RADIUS_M;

/** Back-off along the boom after a contact, metres: keeps the stopped pose strictly clear. */
const CAMERA_CONTACT_BACKOFF_M = 0.05;

/**
 * Framing recovery after a boom contact.
 *
 * A contracted boom keeps the lens clear but can leave the craft mostly off-frame: measured at a
 * crown skim with orbitYaw 0.25, the boom falls to 6.68 m and 2967 of the hull's 4078 vertices
 * project outside a 390 by 844 viewport. The recovery looks for a nearby clear boom direction that
 * restores most of the nominal length, then widens the lens for whatever is left.
 *
 * The candidate list is fixed and ordered, so the work per frame is bounded and the result depends
 * only on this frame's arguments. No clock is read.
 */
/**
 * The reach a candidate needs before it carries full weight, as a share of the desired boom.
 *
 * This is a weight shoulder, not a gate. The old code used 0.72 as a hard branch: above it no
 * search ran and the short straight boom was kept with a widened lens, below it a deviated
 * direction was taken, so an arbitrarily small orbit change moved the lens and the zoom at once
 * (review UX-1). A shoulder cannot do that, because every candidate's influence rises and falls
 * continuously with its own reach.
 */
const CHASE_FRAMING_FULL_SHARE = 0.72;
/** Weight exponent. Higher prefers the longest clear direction more sharply, and stays continuous. */
const CHASE_FRAMING_WEIGHT_POWER = 6;
/** Angular falloff, turns: how fast a candidate loses weight for deviating from the pilot's view. */
const CHASE_FRAMING_DEVIATION_TURNS = 0.2;
const CHASE_FRAMING_MAX_FOV_DEG = 96;

/** Smoothstep on the unit interval. Zero slope at both ends, so a crossing adds no kink. */
function smoothUnit(value: number): number {
  const k = value < 0 ? 0 : value > 1 ? 1 : value;
  return k * k * (3 - 2 * k);
}
/** Yaw deviations, in turns. Symmetric, so no side is preferred by the order. */
const CHASE_FRAMING_YAW_TURNS: readonly number[] = Object.freeze([
  0, 0.06, -0.06, 0.13, -0.13, 0.25, -0.25,
]);
/**
 * The yaw set used at a steep pitch offset.
 *
 * A boom's azimuth span shrinks with cos(pitch): at 0.22 turns it is about 0.19 of the span it has
 * on the level, so the close yaw steps there land almost on top of each other. Dropping them keeps
 * the coverage and spends fewer sweeps. The set is fixed per pitch, so the work stays bounded and
 * the result still depends only on this frame's arguments.
 */
const CHASE_FRAMING_YAW_TURNS_STEEP: readonly number[] = Object.freeze([
  0, 0.12, -0.12, 0.25, -0.25,
]);
/** Pitch offset past which the steep yaw set is used, turns. */
const CHASE_FRAMING_STEEP_PITCH_TURNS = 0.1;
/**
 * Pitch offsets, in turns. An offset looks over or under an obstruction rather than through it.
 *
 * The set must be symmetric. It reached only 0.08 turns at first, which missed the crown: there the
 * clearest boom was 40 m almost straight up while the recovery held 6.48 m. Raising it to 0.22
 * turns fixed the crown and left the opposite case broken, because every offset was still zero or
 * positive. Measured on seed 424242 in free flight at (907.729675, 968.495386, -3013.398682) with
 * zero orbit, a trim member overhead stopped every candidate at about 6.1 m and cropped 2132 of
 * 4078 hull vertices at 390 by 844, while a sweep straight down was clear for the whole 28 m.
 *
 * So the offsets now go both ways. A camera cannot frame a 14.3 m hull from inside its own corner
 * reach at any lens, so a missing direction is a crop that no framing can undo.
 */
const CHASE_FRAMING_PITCH_TURNS: readonly number[] = Object.freeze([
  0, 0.05, -0.05, 0.12, -0.12, 0.22, -0.22,
]);
/**
 * Limit on the boom's own elevation after an offset, turns.
 *
 * A quarter turn is straight up or straight down. Past it the boom would wrap over vertical and the
 * yaw would read reversed, so the offset is clamped instead.
 */
const CHASE_FRAMING_PITCH_LIMIT_TURNS = 0.25;
/**
 * The boom a hull of reach R needs before a bounded lens can frame it, as a multiple of R.
 *
 * A lens inside the hull's own corner reach has part of the craft at or behind its own plane, and
 * then no finite field of view holds it. Twice the reach leaves the whole hull in front with room.
 */
const CHASE_FRAMING_BOOM_PER_REACH = 2;
/** Floor on the pilot direction's own weight, so the blend never loses its reference entirely. */
const CHASE_FRAMING_MIN_WEIGHT = 1e-4;
/**
 * Arc steps the escape may try between the blend and the longest clear candidate.
 *
 * A weighted mean of clear directions is not itself clear. The swept free space around a hull is not
 * convex, so the mean can land between two clear basins and sit against a solid. Measured on seed
 * 424242 in free flight at (919.729675, 970.495386, -3009.398682) with zero orbit, the blend stopped
 * at 12.0202 m with a lens gap of 0.0310 m and cropped 271 of 4078 vertices at 390 by 844, while one
 * of its own contributors was clear for 28 m straight down with a 19.2428 m gap.
 *
 * So the blend is checked, and when it is short the rig walks the arc toward that contributor and
 * takes the first step that actually reaches. Bounded, and every step is swept before it is used.
 */
const CHASE_FRAMING_ESCAPE_STEPS = 6;
/**
 * The candidate score: a bounded continuous clearance measure over the whole desired boom.
 *
 * A candidate used to be scored by its exact first-hit sweep reach. That reach steps the moment the
 * swept sphere goes from just missing a box to touching it, so the weights stepped with it and the
 * blend moved a finite amount for a vanishing orbit change. Measured on seed 424242 at the crown,
 * orbitYaw 0.3489611196221086 at orbitPitch 0.05 moved the lens 0.0798 m and the aim 0.4625 m for a
 * delta of 1e-10, with the final boom full length and clear on both sides. Lowering the weight
 * exponent only shrank that step; no exponent makes a stepped score continuous.
 *
 * So the score is a distance instead. Point-to-solid distance is 1-Lipschitz, so the smallest sample
 * distance along the boom, less half the sample spacing, is a conservative lower bound on the
 * clearance of the whole span, and it is continuous in the direction. The exact sweep still decides
 * the final boom; only the weights read this.
 */
const CHASE_CLEARANCE_SAMPLES = 6;
/**
 * Cap on a sampled distance, metres.
 *
 * `gap` collects components within one broad-phase cell of the sample, 256 m, and returns Infinity
 * when none is near. Capping far below that keeps the score exact for anything that could matter and
 * stops a component entering or leaving the cell window from stepping the score.
 */
const CHASE_CLEARANCE_CAP_M = 64;
/** Clearance at which a candidate reaches full weight, metres. It fades smoothly to zero at 0. */
const CHASE_CLEARANCE_MARGIN_M = 3;

/**
 * The named path a pure shape-generation probe uses.
 *
 * The recipe's route planner (world/cityGeometry.ts createCityRouteBlocker) calls the rig while it
 * is deciding where geometry may stand. It cannot be given solids, because the solids are derived
 * from the geometry it is still generating; naming the path makes that a declared contract rather
 * than an omitted argument.
 */
export const SKYRIVER_CAMERA_NO_SOLID_PLANNING = 'no-solid-planning';

/** What the rig may sweep against: the public component rows, a built query, or neither. */
export type SkyriverCameraAuthority =
  | readonly SkyriverSolidComponent[]
  | SkyriverSolidQuery
  | typeof SKYRIVER_CAMERA_NO_SOLID_PLANNING;

function fail(code: string): never {
  throw new Error(code);
}

/** True for a built query. `sweep` names the surface, so no cast is needed to narrow the union. */
function isSolidQuery(authority: SkyriverCameraAuthority): authority is SkyriverSolidQuery {
  return typeof authority === 'object' && authority !== null && 'sweep' in authority;
}

/**
 * Selects what the rig sweeps against.
 *
 * Only the named sentinel selects the planning path. An empty component array is a broken
 * invariant, not a request to plan without solids, so it is refused rather than quietly turned
 * into the no-solid clamps.
 */
function cameraQuery(authority: SkyriverCameraAuthority): SkyriverSolidQuery | null {
  if (authority === SKYRIVER_CAMERA_NO_SOLID_PLANNING) return null;
  if (isSolidQuery(authority)) return authority;
  if (authority.length === 0) fail('SKYRIVER_CAMERA_AUTHORITY_EMPTY');
  return skyriverSolidQueryFor(authority);
}

const cameraClearance = { x: 0, y: 0, z: 0 };

/** Speed band the pull-back is measured against (mirrors systems.ts SPEED_MIN/MAX_MPS). */
const SPEED_FLOOR_MPS = 40;
const SPEED_CEILING_MPS = 260;
/** Boost multiplier in systems.ts, so a boosted frame pulls back past the un-boosted ceiling. */
const BOOST_SPEED_HEADROOM = 1.8;

export interface SkyriverVec3 {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export interface SkyriverCameraPose {
  readonly position: SkyriverVec3;
  /** World point the camera looks at. */
  readonly target: SkyriverVec3;
  /** Boom length actually used this frame, metres. For the debug line. */
  readonly distance: number;
  /** T7: vertical field of view, degrees (absent on poses built before T7). */
  readonly fov?: number;
  /** T7-3: roll about the view axis, radians. */
  readonly roll?: number;
}

/** The writable form of a pose, for a caller that reuses one scratch object per frame. */
export interface SkyriverCameraPoseScratch {
  position: { x: number; y: number; z: number };
  target: { x: number; y: number; z: number };
  distance: number;
  /** T7: vertical field of view for this frame, degrees. */
  fov: number;
  /** T7-3: camera roll about the view axis, radians (banks into the turns). */
  roll: number;
}

/** T7 presentation-only effects, each a pure function of the frame's state. */
export interface SkyriverCameraEffects {
  /** 0..1 boost drama level (flightPresentation.ts boostVisual). */
  readonly boost: number;
  /** Continuous presentation time, seconds (tick + alpha), for the shake phase. */
  readonly time: number;
}

/**
 * Allocates a scratch pose.
 *
 * A scratch buffer is not smoothing state: nothing is read back out of it, so the pose written on
 * any frame depends only on that frame's arguments. Reusing one keeps the render loop
 * allocation-free, which is the same discipline T4's traffic update follows.
 */
export function createCameraPoseScratch(): SkyriverCameraPoseScratch {
  return {
    position: { x: 0, y: 0, z: 0 },
    target: { x: 0, y: 0, z: 0 },
    distance: CHASE_DISTANCE_M,
    fov: CHASE_BASE_FOV_DEG,
    roll: 0,
  };
}

function clamp(value: number, min: number, max: number): number {
  return value < min ? min : value > max ? max : value;
}

/** Normalized position in the speed band, including the boost headroom. */
function speedFactor(speed: number, boostT: number): number {
  const ceiling = SPEED_CEILING_MPS * (boostT > 0 ? BOOST_SPEED_HEADROOM : 1);
  return clamp((speed - SPEED_FLOOR_MPS) / (ceiling - SPEED_FLOOR_MPS), 0, 1);
}

/**
 * Writes the chase pose for one interpolated flight state.
 *
 * The boom sits behind the craft along (yaw + orbitYaw) and is lifted along world up, so the orbit
 * offsets the pilot accumulates are a rigid rotation of the boom rather than a re-aim of the camera.
 * In autopilot the sim drives those offsets from the steering axes; in free flight the sim relaxes
 * them back to zero (systems.ts), so the same expression serves both modes and the free-flight
 * camera settles behind the craft on its own.
 */
export function writeCameraPose(
  out: SkyriverCameraPoseScratch,
  flight: SkyriverFlight & {
    readonly cameraFreeFlightWeight?: number;
    readonly cameraSpeedMps?: number;
    readonly roll?: number;
    readonly evasionRoll?: number;
  },
  camera: SkyriverCamera,
  effects: SkyriverCameraEffects,
  authority: SkyriverCameraAuthority,
  hullReachM: number,
): SkyriverCameraPoseScratch {
  const solids = cameraQuery(authority);
  /*
   * The two arguments that decide what city this camera lives in have no defaults.
   *
   * They used to. Leaving them out gave the old corridor clamps with no sweep at all, which is the
   * defect the authority path exists to stop, and two callers were already falling into it silently.
   * So the planning path is now reached only by naming it, and a real authority must come with a
   * real hull reach or the call fails.
   */
  if (solids === null) {
    if (hullReachM !== 0) fail('SKYRIVER_CAMERA_PLANNING_REACH_NOT_ZERO');
  } else if (!(hullReachM > 0) || !Number.isFinite(hullReachM)) {
    fail('SKYRIVER_CAMERA_AUTHORITY_REACH_INVALID');
  }
  const freeFlightWeight = clamp(flight.cameraFreeFlightWeight ?? (flight.mode === 1 ? 1 : 0), 0, 1);
  const routeHeadingRad = flight.yaw * TURNS_TO_RADIANS;
  const freeHeadingRad = skyMath.atan2(
    skyMath.sin(routeHeadingRad) * CHASE_FLY_YAW_COMPRESSION,
    skyMath.cos(routeHeadingRad),
  );
  let headingRad = routeHeadingRad;
  if (freeFlightWeight >= 1) headingRad = freeHeadingRad;
  else if (freeFlightWeight > 0) {
    let headingDelta = freeHeadingRad - routeHeadingRad;
    headingDelta -= Math.round(headingDelta / TURNS_TO_RADIANS) * TURNS_TO_RADIANS;
    headingRad += headingDelta * freeFlightWeight;
  }
  const boomYawRad = headingRad + camera.orbitYaw * TURNS_TO_RADIANS;
  const boomPitchRad = clamp(
    flight.pitch * CHASE_PITCH_FOLLOW + camera.orbitPitch,
    CHASE_PITCH_MIN_TURNS,
    CHASE_PITCH_MAX_TURNS,
  ) * TURNS_TO_RADIANS;

  const boomCosPitch = skyMath.cos(boomPitchRad);
  // Same basis as the sim's kinematics (systems.ts): yaw 0 faces +Z, pitch lifts +Y.
  const boomX = skyMath.sin(boomYawRad) * boomCosPitch;
  const boomY = skyMath.sin(boomPitchRad);
  const boomZ = skyMath.cos(boomYawRad) * boomCosPitch;

  let distance = CHASE_DISTANCE_M
    + CHASE_SPEED_PULLBACK_M * speedFactor(flight.cameraSpeedMps ?? flight.speed, flight.boostT);
  // The corridor-only wall pull-back, kept for the planning sentinel alone.
  //
  // It measures the distance to a straight wall face at |x| = 510. The open city is a warped 12.8 km
  // loop, so that face does not exist: at the crown, x is about 2725 and the term only reads the
  // *sign* of the boom's across component. Crossing that sign added or removed its whole 14 m, which
  // moved the lens 14.000 m and the lens width 14.34 degrees for an orbit change of 1e-10
  // (independent witness camera-orbit-range-final-fit.json at orbitYaw -0.10342814686975907).
  //
  // On the authority path the boom is swept against the real components and the recovery blends over
  // real clear reach, which is the physical rule this term was approximating. So it is dropped there
  // and the recipe's own planning output is left exactly as it has always been.
  if (solids === null && freeFlightWeight > 0 && Math.abs(boomX) > 0.05) {
    // Distance to the inner wall face (|x| ~ 510) along the boom's heading.
    const wallAhead = ((Math.sign(boomX) * 510) - flight.x) / boomX;
    if (wallAhead < CHASE_WALL_PULLBACK_RANGE_M) {
      distance += Math.min(14, (CHASE_WALL_PULLBACK_RANGE_M - Math.max(wallAhead, 0)) * 0.05) * freeFlightWeight;
    }
  }

  out.distance = distance;
  const rawCameraX = flight.x - boomX * distance;
  // T7-5 descent framing: on a dive the boom drops with the craft instead of hanging above it, so the
  // shuttle keeps its size in frame rather than shrinking into a top-down view.
  const climb = skyMath.sin(flight.pitch * TURNS_TO_RADIANS);
  const descentDrop = Math.max(0, -climb) * distance * 0.6 * (1 - freeFlightWeight);
  const rawCameraY = flight.y - boomY * distance + CHASE_HEIGHT_M - descentDrop;
  const rawCameraZ = flight.z - boomZ * distance;
  if (solids === null) {
    // No-solid planning path: the old straight-corridor clamps, unchanged, so the recipe's route
    // planner keeps producing the poses it has always produced.
    const clampedCameraX = clamp(rawCameraX, -PLANNING_MAX_ABS_X_M, PLANNING_MAX_ABS_X_M);
    out.position.x = freeFlightWeight <= 0
      ? rawCameraX
      : freeFlightWeight >= 1
        ? clampedCameraX
        : rawCameraX + (clampedCameraX - rawCameraX) * freeFlightWeight;
    out.position.y = clamp(rawCameraY, PLANNING_MIN_ALTITUDE_M, PLANNING_MAX_ALTITUDE_M);
    out.position.z = rawCameraZ;
  } else {
    // D4: all six camera limits use the current flight volume and boom margin.
    // The final pose, with boost shake, still passes the full physical sweep below.
    out.position.x = clamp(rawCameraX, CHASE_WORLD_BOUNDS.minX, CHASE_WORLD_BOUNDS.maxX);
    out.position.y = clamp(rawCameraY, CHASE_WORLD_BOUNDS.minY, CHASE_WORLD_BOUNDS.maxY);
    out.position.z = clamp(rawCameraZ, CHASE_WORLD_BOUNDS.minZ, CHASE_WORLD_BOUNDS.maxZ);
  }

  // The aim runs along the *boom*, not along the craft's own heading.
  //
  // Measured, after a first version aimed down the flight axis: when the boom follows only part of
  // the climb angle (CHASE_PITCH_FOLLOW) but the aim follows all of it, the two diverge in
  // proportion to pitch, and at the sim's 0.15-turn pitch limit the shuttle slides off the bottom of
  // the frame entirely. Aiming along the boom makes the craft's screen position a constant of the
  // rig's geometry instead of a function of how steeply it happens to be climbing, and it gives the
  // orbit offsets their natural meaning: orbiting circles the shuttle rather than panning off it.
  out.target.x = flight.x + boomX * CHASE_LOOK_AHEAD_M;
  // T7-5: on climbs the aim lifts toward the skyline, so crowns and the haze band frame the view.
  const climbLift = Math.min(0.25, Math.max(0, climb)) * CHASE_LOOK_AHEAD_M * 0.55 * (1 - freeFlightWeight);
  const lookDown = freeFlightWeight <= 0
    ? CHASE_LOOK_DOWN_AUTOPILOT_M
    : freeFlightWeight >= 1
      ? CHASE_LOOK_DOWN_M
      : CHASE_LOOK_DOWN_AUTOPILOT_M + (CHASE_LOOK_DOWN_M - CHASE_LOOK_DOWN_AUTOPILOT_M) * freeFlightWeight;
  out.target.y = flight.y + boomY * CHASE_LOOK_AHEAD_M - lookDown + climbLift;
  const rollTurns = (flight.roll ?? 0) - (flight.evasionRoll ?? 0);
  out.roll = rollTurns * TURNS_TO_RADIANS * CHASE_BANK_FOLLOW;
  out.target.z = flight.z + boomZ * CHASE_LOOK_AHEAD_M;

  // Boost drama: a wider lens and a fine, fast shake. Both are pure functions of (boost, time).
  const boost = clamp(effects.boost, 0, 1);
  out.fov = CHASE_BASE_FOV_DEG + CHASE_BOOST_FOV_DEG * boost * boost * (3 - 2 * boost);
  if (boost > 0) {
    const t = effects.time;
    const amplitude = CHASE_BOOST_SHAKE_M * boost;
    out.position.x += amplitude * skyMath.sin(t * 37.1) * skyMath.sin(t * 5.3 + 1.1);
    out.position.y += amplitude * skyMath.sin(t * 43.7 + 2.0) * skyMath.sin(t * 6.1);
    out.target.y += amplitude * 2.2 * skyMath.sin(t * 29.3 + 0.7);
  }

  if (solids !== null) sweepBoom(out, flight.x, flight.y, flight.z, solids, hullReachM);
  return out;
}

/**
 * Sweeps the boom from the hull to its final desired pose and stops at the first exact contact.
 *
 * The hull is kept clear by the shuttle's own 14 m sphere, so a radius-8 sphere starting there is
 * always clear and the swept segment up to the stop point is clear with it. That is the property the
 * drawn frame needs: not merely "the camera is not inside something", but "nothing crossed between
 * the shuttle and the lens". The shake is already applied, so the pose that is checked is the pose
 * that is drawn, and the final push-out is a guard rather than a correction.
 */
/**
 * A conservative, continuous clearance of one boom direction over the whole desired length.
 *
 * Samples run from the camera radius out to the full length, so the shared space right at the hull
 * cannot flatten every candidate's score. The result is metres of room for the radius-8 sphere:
 * above zero the span admits it, below zero it does not.
 */
function boomClearance(
  hullX: number, hullY: number, hullZ: number,
  dirX: number, dirY: number, dirZ: number,
  length: number,
  solids: SkyriverSolidQuery,
): number {
  const first = CHASE_CAMERA_RADIUS_M;
  if (!(length > first)) return -CHASE_CLEARANCE_CAP_M;
  const step = (length - first) / (CHASE_CLEARANCE_SAMPLES - 1);
  let worst = CHASE_CLEARANCE_CAP_M;
  for (let sample = 0; sample < CHASE_CLEARANCE_SAMPLES; sample += 1) {
    const at = first + step * sample;
    const raw = solids.gap(hullX + dirX * at, hullY + dirY * at, hullZ + dirZ * at);
    const capped = raw > CHASE_CLEARANCE_CAP_M ? CHASE_CLEARANCE_CAP_M : raw;
    if (capped < worst) worst = capped;
  }
  // Half the spacing covers the dip a 1-Lipschitz distance can take between two samples.
  return worst - step * 0.5 - CHASE_CAMERA_RADIUS_M;
}

/** The clear length of one boom direction, swept from the hull. */
function clearBoomLength(
  hullX: number, hullY: number, hullZ: number,
  dirX: number, dirY: number, dirZ: number,
  length: number,
  solids: SkyriverSolidQuery,
): number {
  const contact = solids.sweep(hullX, hullY, hullZ,
    hullX + dirX * length, hullY + dirY * length, hullZ + dirZ * length, CHASE_CAMERA_RADIUS_M);
  if (contact === null) return length;
  const stop = Math.max(0, contact.fraction - CAMERA_CONTACT_BACKOFF_M / length);
  return length * stop;
}

/**
 * Sweeps the boom from the hull to the desired lens pose and keeps the craft in frame.
 *
 * An unobstructed boom is left exactly as it was computed. When the boom contacts, the rig looks
 * for a nearby clear direction, rotates the aim with it so the craft keeps its screen place, and
 * widens the lens for the length that is still missing. The candidate list is fixed and ordered,
 * so the work is bounded and the result depends only on this frame's arguments.
 */
function sweepBoom(
  out: SkyriverCameraPoseScratch,
  hullX: number,
  hullY: number,
  hullZ: number,
  solids: SkyriverSolidQuery,
  hullReachM: number,
): void {
  const dx = out.position.x - hullX;
  const dy = out.position.y - hullY;
  const dz = out.position.z - hullZ;
  const desired = Math.sqrt(dx * dx + dy * dy + dz * dz);
  if (!(desired > 0)) return;
  const dirX = dx / desired;
  const dirY = dy / desired;
  const dirZ = dz / desired;

  const straight = clearBoomLength(hullX, hullY, hullZ, dirX, dirY, dirZ, desired, solids);

  /*
   * ONE CONTINUOUS DIRECTION, NO BRANCHES
   * -------------------------------------
   * The pilot's own direction always carries weight 1. Every other candidate earns weight from two
   * continuous factors and nothing else:
   *
   *   need — how short the straight boom is, against both the obstruction and the hull's own
   *     framing floor. Exactly 0 once the straight boom is clear and framable, so an unobstructed
   *     frame reproduces the computed pose bit for bit and the candidates are not even swept.
   *   reach — every direction's own clear length, weighted by a power. Nothing is selected, so two
   *     directions of the same length contribute the same amount and cannot trade places.
   *
   * Both were branches before. `straight >= desired` returned early and skipped every candidate, and
   * `blendedReach > straight` chose between two finitely different directions at equal reach. Either
   * moved the lens and the zoom by a finite step as the orbit delta went to zero.
   *
   * WHAT CONTINUITY IS ACTUALLY GUARANTEED
   * --------------------------------------
   * Not a general property. `clearBoomLength` is a sphere sweep, and its reach steps when the sphere
   * goes from just missing a box to touching it, so the blend inherits that step. What is measured
   * is local: at each named gate the lens, the aim and the lens width all fall linearly to zero with
   * the orbit delta, about 1e-8 m at a delta of 1e-10 (orbitYaw -0.10342814686975907 and
   * -0.10332882676681035 and 0.2617770523404471). Over a refined sweep of the whole lawful orbit
   * range the worst adjacent step at a delta of 1e-6 turns was 7.4e-3 m. Steep in places, and finite
   * everywhere it was sampled.
   */
  /*
   * The need for a recovery, from the pilot direction's own continuous clearance.
   *
   * This read the exact sweep reach before, which steps. A clear pilot boom scores at or above the
   * margin and the need is exactly zero, so an unobstructed frame reproduces the computed pose bit
   * for bit and no candidate is sampled at all.
   */
  const framable = hullReachM * CHASE_FRAMING_BOOM_PER_REACH;
  const pilotClearance = boomClearance(hullX, hullY, hullZ, dirX, dirY, dirZ, desired, solids);
  const need = 1 - smoothUnit(pilotClearance / CHASE_CLEARANCE_MARGIN_M);

  const baseYaw = skyMath.atan2(dirX, dirZ);
  const clampedDirY = dirY < -1 ? -1 : dirY > 1 ? 1 : dirY;
  const basePitch = skyMath.asin(clampedDirY);
  /*
   * The pilot's own direction is weighted like every other, by its own reach. It used to carry
   * weight 1 whatever happened to it, which let a hopeless direction hold the blend: measured at the
   * crop orbit the straight boom reached 6.5 m of a 40 m clear best, and the blend still sat on it.
   *
   * Averaging also settles the equal-reach question. Nothing is selected, so two directions of the
   * same length contribute the same amount rather than one winning.
   */
  const pilotClearWeight = smoothUnit(pilotClearance / CHASE_CLEARANCE_MARGIN_M);
  const straightWeight = Math.max(
    Math.pow(pilotClearWeight, CHASE_FRAMING_WEIGHT_POWER), CHASE_FRAMING_MIN_WEIGHT,
  );
  let blendX = dirX * straightWeight;
  let blendY = dirY * straightWeight;
  let blendZ = dirZ * straightWeight;
  // The longest clear candidate, kept as the escape target for a blend that lands against a solid.
  let escapeX = dirX;
  let escapeY = dirY;
  let escapeZ = dirZ;
  let escapeClearance = pilotClearance;
  if (need > 0) {
    for (const pitchTurns of CHASE_FRAMING_PITCH_TURNS) {
      const yawSet = Math.abs(pitchTurns) >= CHASE_FRAMING_STEEP_PITCH_TURNS
        ? CHASE_FRAMING_YAW_TURNS_STEEP
        : CHASE_FRAMING_YAW_TURNS;
      for (const yawTurns of yawSet) {
        if (pitchTurns === 0 && yawTurns === 0) continue;
        const yaw = baseYaw + yawTurns * TURNS_TO_RADIANS;
        // Clamped, so a large offset cannot carry the boom past vertical.
        const pitchTurnsTotal = clamp(
          basePitch / TURNS_TO_RADIANS + pitchTurns,
          -CHASE_FRAMING_PITCH_LIMIT_TURNS,
          CHASE_FRAMING_PITCH_LIMIT_TURNS,
        );
        const pitch = pitchTurnsTotal * TURNS_TO_RADIANS;
        const cosPitch = skyMath.cos(pitch);
        const cx = skyMath.sin(yaw) * cosPitch;
        const cy = skyMath.sin(pitch);
        const cz = skyMath.cos(yaw) * cosPitch;
        /*
         * An exact pre-filter, not an approximation.
         *
         * When the swept sphere stops short of the full length, some point of the span is nearer a
         * solid than the camera radius, so the clearance measure below is negative and the weight is
         * exactly zero. Sweeping first therefore changes no result and skips the sampling for every
         * candidate that could not have contributed. It is what keeps the cost bounded: the measure
         * costs ten distance queries, and most candidates in a blocked frame never reach it.
         */
        if (clearBoomLength(hullX, hullY, hullZ, cx, cy, cz, desired, solids) < desired) continue;
        // The continuous clearance of the whole span, not an exact first-hit reach.
        const clearance = boomClearance(hullX, hullY, hullZ, cx, cy, cz, desired, solids);
        const clearWeight = smoothUnit(clearance / CHASE_CLEARANCE_MARGIN_M);
        if (clearWeight <= 0) continue;
        // The pilot's own direction is never deviated from more than it has to be.
        const deviation = Math.sqrt(yawTurns * yawTurns + pitchTurns * pitchTurns);
        const aimWeight = 1 / (1 + (deviation / CHASE_FRAMING_DEVIATION_TURNS) ** 2);
        // The escape target is the clearest candidate. Its only job is to give the checked walk a
        // direction to head for, and the walk sweeps every step, so a poor target costs a short boom
        // and never an unchecked pose.
        if (clearance > escapeClearance) {
          escapeClearance = clearance;
          escapeX = cx;
          escapeY = cy;
          escapeZ = cz;
        }
        const weight = need * aimWeight * Math.pow(clearWeight, CHASE_FRAMING_WEIGHT_POWER);
        blendX += cx * weight;
        blendY += cy * weight;
        blendZ += cz * weight;
      }
    }
  }

  // The blended direction is swept in its own right: a blend of clear directions is not clear.
  // When `need` is 0 the blend is exactly the straight direction, so this reproduces `straight`.
  let lensX = dirX;
  let lensY = dirY;
  let lensZ = dirZ;
  let best = straight;
  const blendLength = Math.sqrt(blendX * blendX + blendY * blendY + blendZ * blendZ);
  if (blendLength > 1e-9) {
    lensX = blendX / blendLength;
    lensY = blendY / blendLength;
    lensZ = blendZ / blendLength;
    best = need > 0
      ? clearBoomLength(hullX, hullY, hullZ, lensX, lensY, lensZ, desired, solids)
      : straight;

    /*
     * The checked escape.
     *
     * The blend is only a proposal. When it reaches less than the hull needs and one of its own
     * contributors reaches more, the rig walks the arc from the blend toward that contributor and
     * stops at the first step that is actually long enough. Every step is swept, so the pose that
     * leaves here has been measured, not assumed.
     */
    const target = framable > 0 ? framable : desired;
    if (need > 0 && best < target && escapeClearance > pilotClearance) {
      for (let step = 1; step <= CHASE_FRAMING_ESCAPE_STEPS; step += 1) {
        const k = step / CHASE_FRAMING_ESCAPE_STEPS;
        const ex = lensX + (escapeX - lensX) * k;
        const ey = lensY + (escapeY - lensY) * k;
        const ez = lensZ + (escapeZ - lensZ) * k;
        const el = Math.sqrt(ex * ex + ey * ey + ez * ez);
        if (el < 1e-9) continue;
        const nx = ex / el;
        const ny = ey / el;
        const nz = ez / el;
        const reach = clearBoomLength(hullX, hullY, hullZ, nx, ny, nz, desired, solids);
        if (reach > best) {
          best = reach;
          lensX = nx;
          lensY = ny;
          lensZ = nz;
          if (best >= target) break;
        }
      }
    }
    rotateAimOntoLens(out, hullX, hullY, hullZ, dirX, dirY, dirZ, lensX, lensY, lensZ);
  }

  out.position.x = hullX + lensX * best;
  out.position.y = hullY + lensY * best;
  out.position.z = hullZ + lensZ * best;
  out.distance = best;

  // A first guess at the lens width from the length that is missing. The exact requirement comes
  // from `fitCameraFraming`, which reads the real hull corners and the real viewport.
  if (best > 0 && best < desired) {
    const widened = out.fov * (desired / best);
    out.fov = widened > CHASE_FRAMING_MAX_FOV_DEG ? CHASE_FRAMING_MAX_FOV_DEG : widened;
  }

  checkLens(out, hullX, hullY, hullZ, solids);
}

/**
 * Turns the aim by the one rotation that takes the straight boom onto the chosen lens direction.
 *
 * The craft keeps its screen place when the aim turns with the lens. A single rotation about the
 * cross product of the two directions is continuous and degenerates to nothing as they converge, so
 * there is no pole case in a separate yaw and pitch decomposition.
 */
function rotateAimOntoLens(
  out: SkyriverCameraPoseScratch,
  hullX: number, hullY: number, hullZ: number,
  fromX: number, fromY: number, fromZ: number,
  toX: number, toY: number, toZ: number,
): void {
  const axX = fromY * toZ - fromZ * toY;
  const axY = fromZ * toX - fromX * toZ;
  const axZ = fromX * toY - fromY * toX;
  const axisLength = Math.sqrt(axX * axX + axY * axY + axZ * axZ);
  if (axisLength < 1e-9) return;
  const kx = axX / axisLength;
  const ky = axY / axisLength;
  const kz = axZ / axisLength;
  let cosA = fromX * toX + fromY * toY + fromZ * toZ;
  cosA = cosA < -1 ? -1 : cosA > 1 ? 1 : cosA;
  const sinA = axisLength;
  const aimX = out.target.x - hullX;
  const aimY = out.target.y - hullY;
  const aimZ = out.target.z - hullZ;
  // Rodrigues: v cosA + (k x v) sinA + k (k . v)(1 - cosA).
  const crossX = ky * aimZ - kz * aimY;
  const crossY = kz * aimX - kx * aimZ;
  const crossZ = kx * aimY - ky * aimX;
  const dot = kx * aimX + ky * aimY + kz * aimZ;
  out.target.x = hullX + aimX * cosA + crossX * sinA + kx * dot * (1 - cosA);
  out.target.y = hullY + aimY * cosA + crossY * sinA + ky * dot * (1 - cosA);
  out.target.z = hullZ + aimZ * cosA + crossZ * sinA + kz * dot * (1 - cosA);
}

/**
 * Final clearance at the drawn pose.
 *
 * The push-out runs after the sweep, so the moved lens and its boom are unchecked. The move is
 * taken only when the boom to the moved point sweeps clear; otherwise the swept stop point stands.
 */
function checkLens(
  out: SkyriverCameraPoseScratch,
  hullX: number, hullY: number, hullZ: number,
  solids: SkyriverSolidQuery,
): void {
  if (!solids.resolve(out.position.x, out.position.y, out.position.z, CHASE_CAMERA_RADIUS_M, cameraClearance)) return;
  const movedX = cameraClearance.x;
  const movedY = cameraClearance.y;
  const movedZ = cameraClearance.z;
  if (solids.sweep(hullX, hullY, hullZ, movedX, movedY, movedZ, CHASE_CAMERA_RADIUS_M) !== null) return;
  out.position.x = movedX;
  out.position.y = movedY;
  out.position.z = movedZ;
  const ex = movedX - hullX;
  const ey = movedY - hullY;
  const ez = movedZ - hullZ;
  out.distance = Math.sqrt(ex * ex + ey * ey + ez * ez);
}

/** The hull's 8 world corners, as x, y, z triples. render/shuttle.ts writes them. */
export type SkyriverFramingCorners = readonly number[];

/** What the framing fit measured and what it did about it. */
export interface SkyriverFramingWitness {
  /** Smallest vertical FOV whose frustum holds every corner at the final aim, degrees. */
  readonly requiredFovDeg: number;
  /** The same requirement at the caller's own aim, before any correction, degrees. */
  readonly composedFovDeg: number;
  /** What was actually written to the pose, degrees. */
  readonly appliedFovDeg: number;
  /** The widest corner's off-axis angle at the final aim, degrees. */
  readonly thetaMaxDeg: number;
  /** Which corner bound the fit, 0..7. */
  readonly cornerIndex: number;
  /** How far the aim was turned toward the hull centre, 0..1. Zero leaves the aim untouched. */
  readonly aimCorrection: number;
  /** Angle the aim actually moved, degrees. */
  readonly aimMovedDeg: number;
  readonly aspect: number;
  /** True when even a fully hull-centred aim cannot hold the hull inside the ceiling. */
  readonly clamped: boolean;
  readonly fits: boolean;
}

const FRAMING_CORNER_COUNT = 8;
const DEGREES_PER_RADIAN = 180 / Math.PI;
/** Bisection steps for the aim correction. Bounded, deterministic, and enough for 1e-4 of a turn. */
const FRAMING_AIM_STEPS = 12;

const framingAim = { x: 0, y: 0, z: 0 };

/**
 * The smallest vertical FOV whose frustum holds every corner, for one aim.
 *
 * The two screen axes are measured separately, in the camera's own basis, including its roll. An
 * inscribed cone would be conservative on both axes at once, which asks for far more lens than a
 * wide viewport needs and would turn the aim where nothing is actually cropped.
 *
 * The basis matches render/scene.ts: `lookAt` with world up, then `rotateZ(roll)`.
 */
function framingRequirement(
  out: SkyriverCameraPoseScratch,
  corners: SkyriverFramingCorners,
  aspect: number,
  ax: number, ay: number, az: number,
): { readonly fovDeg: number; readonly thetaMax: number; readonly cornerIndex: number; readonly behind: boolean } {
  // Camera basis. `back` is +z of the camera, so right = up_world x back, up = back x right.
  const bx = -ax;
  const by = -ay;
  const bz = -az;
  let rx = -bz;
  let ry = 0;
  let rz = bx;
  let rl = Math.sqrt(rx * rx + ry * ry + rz * rz);
  if (rl < 1e-9) {
    // Straight up or down: any horizontal right vector will do, chosen without a branch on sign.
    rx = 1; ry = 0; rz = 0; rl = 1;
  }
  rx /= rl; ry /= rl; rz /= rl;
  const ux = by * rz - bz * ry;
  const uy = bz * rx - bx * rz;
  const uz = bx * ry - by * rx;
  const roll = out.roll;
  const cosRoll = skyMath.cos(roll);
  const sinRoll = skyMath.sin(roll);
  const sx = rx * cosRoll + ux * sinRoll;
  const sy = ry * cosRoll + uy * sinRoll;
  const sz = rz * cosRoll + uz * sinRoll;
  const tx = -rx * sinRoll + ux * cosRoll;
  const ty = -ry * sinRoll + uy * cosRoll;
  const tz = -rz * sinRoll + uz * cosRoll;

  let tanNeeded = 0;
  let thetaMax = 0;
  let cornerIndex = 0;
  let behind = false;
  for (let corner = 0; corner < FRAMING_CORNER_COUNT; corner += 1) {
    const vx = corners[corner * 3]! - out.position.x;
    const vy = corners[corner * 3 + 1]! - out.position.y;
    const vz = corners[corner * 3 + 2]! - out.position.z;
    const depth = vx * ax + vy * ay + vz * az;
    const length = Math.sqrt(vx * vx + vy * vy + vz * vz);
    // A corner at the lens has no direction. It is inside any lens, so it binds nothing.
    if (!(length > 0)) continue;
    let cosTheta = depth / length;
    cosTheta = cosTheta < -1 ? -1 : cosTheta > 1 ? 1 : cosTheta;
    const theta = skyMath.acos(cosTheta);
    if (theta > thetaMax) { thetaMax = theta; cornerIndex = corner; }
    // At or behind the lens plane no finite lens holds the corner.
    if (depth <= 0) { behind = true; continue; }
    const across = Math.abs(vx * sx + vy * sy + vz * sz) / (depth * aspect);
    const along = Math.abs(vx * tx + vy * ty + vz * tz) / depth;
    const needed = across > along ? across : along;
    if (needed > tanNeeded) { tanNeeded = needed; cornerIndex = corner; }
  }
  if (behind) return { fovDeg: Infinity, thetaMax, cornerIndex, behind: true };
  return {
    fovDeg: 2 * skyMath.atan(tanNeeded) * DEGREES_PER_RADIAN,
    thetaMax, cornerIndex, behind: false,
  };
}

/**
 * Fits the lens and, only when it must, the aim, so the drawn hull holds the actual viewport.
 *
 * WHY THIS IS SEPARATE FROM THE SWEEP
 * -----------------------------------
 * The sweep owns clearance: it decides where the lens may stand. This owns framing: it decides how
 * wide the lens must be, and where it must look, once the lens stands there. Keeping them apart
 * means this can never move a lens the sweep proved clear, so the radius-8 clearance and the swept
 * clear boom survive it untouched.
 *
 * It runs last, after the caller's own aim adjustments, so the pose that is checked is the pose that
 * is drawn. The reveal lean in main.ts used to run after the old widening, which left the drawn aim
 * unchecked.
 *
 * HOW THE REQUIREMENT IS MEASURED
 * -------------------------------
 * The old code widened the vertical FOV by the boom's length shortfall and read neither the hull nor
 * the viewport. At 390 by 844 the aspect is 0.462, so the horizontal half-angle is only
 * atan(tan(fov/2) * 0.462) and a wide vertical lens buys almost no horizontal room: measured at
 * orbitYaw 0.35 the lens reached the 96 degree ceiling and still cropped 624 of 4078 hull vertices.
 *
 * So `framingRequirement` measures the two screen axes separately, in the camera's own basis and
 * including its roll. Each corner is projected onto the rolled right and up axes and divided by its
 * own depth, and the lens opens until both axes hold the worst corner. A single inscribed cone was
 * tried first and rejected: it is conservative on both axes at once, so it asked a wide viewport for
 * far more lens than it needed and turned the aim where nothing was cropped, which itself cropped 14
 * to 18 desktop vertices.
 *
 * WHEN THE CEILING IS NOT ENOUGH
 * ------------------------------
 * A wider lens is not the only lever. Turning the aim toward the hull's own directional centre
 * lowers the worst corner's demand without moving the lens at all. So when the requirement passes
 * the ceiling the aim is turned, by a bounded bisection over the blend factor.
 *
 * The bisection is not proved to find a minimum. It assumes the requirement falls as the aim turns
 * toward the hull centre, which holds in every case measured but is not established in general. What
 * the code does guarantee is checked, not assumed: the corner fit is re-measured at the chosen
 * factor, and the witness reports whether it actually fits. The correction is exactly zero whenever
 * the lens alone suffices, so an ordinary unblocked pose keeps its exact FOV and its exact aim.
 *
 * Only when a fully hull-centred aim still cannot hold the hull is the ceiling kept, and then the
 * witness says so with the exact numbers. That is a real geometry limit, not a silent crop.
 */
export function fitCameraFraming(
  out: SkyriverCameraPoseScratch,
  corners: SkyriverFramingCorners,
  aspect: number,
): SkyriverFramingWitness {
  if (corners.length < FRAMING_CORNER_COUNT * 3) fail('SKYRIVER_CAMERA_FRAMING_CORNERS');
  if (!(aspect > 0) || !Number.isFinite(aspect)) fail('SKYRIVER_CAMERA_FRAMING_ASPECT');

  const fx = out.target.x - out.position.x;
  const fy = out.target.y - out.position.y;
  const fz = out.target.z - out.position.z;
  const aimLength = Math.sqrt(fx * fx + fy * fy + fz * fz);
  if (!(aimLength > 0)) fail('SKYRIVER_CAMERA_FRAMING_AIM');
  const composedX = fx / aimLength;
  const composedY = fy / aimLength;
  const composedZ = fz / aimLength;

  const composed = framingRequirement(out, corners, aspect, composedX, composedY, composedZ);

  // The hull's own directional centre: the sum of the corner directions. Turning the aim onto this
  // minimises the widest corner angle, so it is the cheapest lever that keeps the lens still.
  let centreX = 0;
  let centreY = 0;
  let centreZ = 0;
  for (let corner = 0; corner < FRAMING_CORNER_COUNT; corner += 1) {
    const vx = corners[corner * 3]! - out.position.x;
    const vy = corners[corner * 3 + 1]! - out.position.y;
    const vz = corners[corner * 3 + 2]! - out.position.z;
    const length = Math.sqrt(vx * vx + vy * vy + vz * vz);
    if (!(length > 0)) continue;
    centreX += vx / length;
    centreY += vy / length;
    centreZ += vz / length;
  }
  const centreLength = Math.sqrt(centreX * centreX + centreY * centreY + centreZ * centreZ);

  /** Writes the aim at correction k into `framingAim` and returns its requirement. */
  const at = (k: number) => {
    if (k <= 0 || centreLength <= 1e-9) {
      framingAim.x = composedX;
      framingAim.y = composedY;
      framingAim.z = composedZ;
    } else {
      const bx = composedX * (1 - k) + (centreX / centreLength) * k;
      const by = composedY * (1 - k) + (centreY / centreLength) * k;
      const bz = composedZ * (1 - k) + (centreZ / centreLength) * k;
      const blend = Math.sqrt(bx * bx + by * by + bz * bz);
      if (blend <= 1e-9) {
        framingAim.x = composedX;
        framingAim.y = composedY;
        framingAim.z = composedZ;
      } else {
        framingAim.x = bx / blend;
        framingAim.y = by / blend;
        framingAim.z = bz / blend;
      }
    }
    return framingRequirement(out, corners, aspect, framingAim.x, framingAim.y, framingAim.z);
  };

  let correction = 0;
  let chosen = composed;
  if (composed.fovDeg > CHASE_FRAMING_MAX_FOV_DEG) {
    const full = at(1);
    if (full.fovDeg > CHASE_FRAMING_MAX_FOV_DEG) {
      // A fully hull-centred aim still cannot hold it. Keep the centred aim and the ceiling, and
      // report the exact witness instead of cropping without a word.
      correction = 1;
      chosen = full;
    } else {
      // The smallest correction that fits. Monotone in k, so the bisection is deterministic and the
      // answer moves continuously with the inputs.
      let lo = 0;
      let hi = 1;
      for (let step = 0; step < FRAMING_AIM_STEPS; step += 1) {
        const mid = (lo + hi) * 0.5;
        if (at(mid).fovDeg > CHASE_FRAMING_MAX_FOV_DEG) lo = mid; else hi = mid;
      }
      correction = hi;
      chosen = at(hi);
    }
    at(correction);
    out.target.x = out.position.x + framingAim.x * aimLength;
    out.target.y = out.position.y + framingAim.y * aimLength;
    out.target.z = out.position.z + framingAim.z * aimLength;
  }

  const wanted = out.fov > chosen.fovDeg ? out.fov : chosen.fovDeg;
  const applied = wanted > CHASE_FRAMING_MAX_FOV_DEG ? CHASE_FRAMING_MAX_FOV_DEG : wanted;
  out.fov = applied;

  let movedCos = composedX * framingAim.x + composedY * framingAim.y + composedZ * framingAim.z;
  if (correction <= 0) movedCos = 1;
  movedCos = movedCos < -1 ? -1 : movedCos > 1 ? 1 : movedCos;
  return Object.freeze({
    requiredFovDeg: chosen.fovDeg,
    composedFovDeg: composed.fovDeg,
    appliedFovDeg: applied,
    thetaMaxDeg: chosen.thetaMax * DEGREES_PER_RADIAN,
    cornerIndex: chosen.cornerIndex,
    aimCorrection: correction,
    aimMovedDeg: skyMath.acos(movedCos) * DEGREES_PER_RADIAN,
    aspect,
    clamped: chosen.fovDeg > CHASE_FRAMING_MAX_FOV_DEG,
    fits: chosen.fovDeg <= CHASE_FRAMING_MAX_FOV_DEG,
  });
}

/**
 * The pose for the frame between two projections — the R5 signature.
 *
 * Interpolation is delegated to session.ts so the camera and the HUD cannot disagree about where the
 * shuttle is this frame, and so the "snap, do not sweep, across a tick gap" rule lives in exactly
 * one place.
 *
 * The authority and the hull reach are explicit here for the same reason they are explicit on
 * `writeCameraPose`: this used to return an unswept, unframed pose without a word.
 */
export function cameraPoseAt(
  previous: SkyriverProjection,
  current: SkyriverProjection,
  alpha: number,
  effects: SkyriverCameraEffects,
  authority: SkyriverCameraAuthority,
  hullReachM: number,
  out: SkyriverCameraPoseScratch = createCameraPoseScratch(),
): SkyriverCameraPose {
  const blended = interpolateSkyriverFlight(previous, current, alpha);
  return writeCameraPose(out, blended.flight, blended.camera, effects, authority, hullReachM);
}

/**
 * Moves a three.js camera onto a pose.
 *
 * `three` is a type-only import: this touches only methods that already exist on the camera the
 * scene owns, so the rig stays loadable in node for a unit test.
 */
export function applyCameraPose(camera: PerspectiveCamera, pose: SkyriverCameraPose): void {
  camera.position.set(pose.position.x, pose.position.y, pose.position.z);
  camera.lookAt(pose.target.x, pose.target.y, pose.target.z);
  if (pose.roll !== undefined && pose.roll !== 0) camera.rotateZ(pose.roll);
  if (pose.fov !== undefined && Math.abs(camera.fov - pose.fov) > 1e-3) {
    camera.fov = pose.fov;
    camera.updateProjectionMatrix();
  }
}
