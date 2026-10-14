/**
 * @file flightBounds.ts — the flyable volume, derived from the interactive city's own extent.
 *
 * Plan anchors (.plans/open-city.html): D2 "flight bounds must allow the existing world tour and
 * named near-city landmarks; derive limits from the existing interactive physical extent; do not
 * expand the rendered population".
 *
 * Everything here is a pure function of the loop mapping (render/canyonWarp.ts) and of the layout
 * constants the recipe already lays lots out with, so the bounds are seed-independent: the loop's
 * shape and the lot bands do not depend on the seed, only which lot lands where. That matters twice
 * over — the bounds cannot drift with a reseed, and the simulation can hold them as a constant
 * without pulling a city derivation into its module graph.
 *
 *   horizontally — the loop centreline's own world sweep, rounded outward to whole metres, widened
 *     by the canyon-space half-width the interactive city actually occupies. That reaches the near-
 *     city landmarks on both walls without asking for a single new drawn mass.
 *   vertically   — the old corridor floor (122 m, which the chase camera's minimum altitude is tied
 *     to) up to the presented lot ceiling plus the tallest crown kit the recipe can stack on a lot.
 *
 * WHY THE CEILING IS NOT THE ROUTE'S CEILING
 * ------------------------------------------
 * The first repair capped the volume just above the route (the roofline minus 120 m, 2380 m). The
 * route fits, but the crowns, split crowns, fins and skybridges — the parts a pilot threads, and the
 * parts the contact invariant is measured against — stand far above it, and so do the chase camera
 * poses that look down on them. A ceiling that excludes the geometry it is meant to protect is the
 * same defect as a collision set that excludes the city. So the ceiling comes from the drawn
 * population's own vertical extent instead.
 */
import { CANYON_LOOP_LENGTH_M, warpCanyon, type WarpOut } from '../render/canyonWarp';
import { autopilotTrackPose, type TrackPose } from '../render/routeProfile';
import { SKYRIVER_PRESENTED_MAX_HEIGHT_M } from './layout';
import { SKYRIVER_VISUAL_CORRIDOR } from './corridor';

/**
 * Canyon-space half-width of the interactive city, metres.
 *
 * The widest layer-0 population the recipe places is the far-spear band at
 * `|x| = 1950 + [0, 900)` with footprints up to 200 m across, so 1950 + 900 + 100. Measured on seed
 * 424242 the layer-0 canyon extent is -2945 .. 2651, which this bounds exactly.
 */
export const CITY_CANYON_HALF_WIDTH_M = 2950;

/**
 * Tallest crown kit the recipe stacks above a lot's own height, metres.
 *
 * The spear profile adds three stages of up to 310 m and a mast of up to 380 m
 * (world/cityGeometry.ts), which is the deepest stack any lot can carry.
 */
export const CROWN_KIT_MAX_M = 1400;

/** Sample pitch of the centreline sweep, metres. */
const SWEEP_STEP_M = 1;

export interface SkyriverBounds {
  readonly minX: number;
  readonly maxX: number;
  readonly minY: number;
  readonly maxY: number;
  readonly minZ: number;
  readonly maxZ: number;
}

export interface SkyriverRouteExtent extends SkyriverBounds {
  readonly samples: number;
}

function sweepCentreline(): SkyriverBounds {
  const warp: WarpOut = { x: 0, z: 0, heading: 0 };
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (let v = 0; v < CANYON_LOOP_LENGTH_M; v += SWEEP_STEP_M) {
    warpCanyon(0, v, warp);
    if (warp.x < minX) minX = warp.x;
    if (warp.x > maxX) maxX = warp.x;
    if (warp.z < minZ) minZ = warp.z;
    if (warp.z > maxZ) maxZ = warp.z;
  }
  return Object.freeze({ minX, maxX, minY: 0, maxY: 0, minZ, maxZ });
}

function sweepRoute(): SkyriverRouteExtent {
  const pose: TrackPose = { cutFade: 0, v: 0, lateral: 0, x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0 };
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  let samples = 0;
  for (let u = 0; u < CANYON_LOOP_LENGTH_M; u += SWEEP_STEP_M) {
    autopilotTrackPose(u, pose);
    samples += 1;
    if (pose.x < minX) minX = pose.x;
    if (pose.x > maxX) maxX = pose.x;
    if (pose.y < minY) minY = pose.y;
    if (pose.y > maxY) maxY = pose.y;
    if (pose.z < minZ) minZ = pose.z;
    if (pose.z > maxZ) maxZ = pose.z;
  }
  return Object.freeze({ samples, minX, maxX, minY, maxY, minZ, maxZ });
}

/** The loop centreline's world sweep. Exposed so a check can show where the bounds came from. */
export const SKYRIVER_CENTRELINE_EXTENT: SkyriverBounds = sweepCentreline();

/** The tour route's own world sweep. The bounds must contain it. */
export const SKYRIVER_ROUTE_EXTENT: SkyriverRouteExtent = sweepRoute();

/** The flyable ceiling, metres: the presented lot ceiling plus the tallest crown kit. */
export const SKYRIVER_FLIGHT_CEILING_M = SKYRIVER_PRESENTED_MAX_HEIGHT_M + CROWN_KIT_MAX_M;

/**
 * The flyable volume. Whole metres, so the limits are exactly representable and a clamp lands on a
 * value the 1e-6 state grid already holds.
 */
export const SKYRIVER_FLIGHT_BOUNDS: SkyriverBounds = Object.freeze({
  minX: Math.floor(SKYRIVER_CENTRELINE_EXTENT.minX) - CITY_CANYON_HALF_WIDTH_M,
  maxX: Math.ceil(SKYRIVER_CENTRELINE_EXTENT.maxX) + CITY_CANYON_HALF_WIDTH_M,
  minY: SKYRIVER_VISUAL_CORRIDOR.minY,
  maxY: SKYRIVER_FLIGHT_CEILING_M,
  minZ: Math.floor(SKYRIVER_CENTRELINE_EXTENT.minZ) - CITY_CANYON_HALF_WIDTH_M,
  maxZ: Math.ceil(SKYRIVER_CENTRELINE_EXTENT.maxZ) + CITY_CANYON_HALF_WIDTH_M,
});

// The bounds must contain the tour, or the simulation would clamp the craft off its own route.
if (SKYRIVER_ROUTE_EXTENT.minY < SKYRIVER_FLIGHT_BOUNDS.minY
  || SKYRIVER_ROUTE_EXTENT.maxY > SKYRIVER_FLIGHT_BOUNDS.maxY
  || SKYRIVER_ROUTE_EXTENT.minX < SKYRIVER_FLIGHT_BOUNDS.minX
  || SKYRIVER_ROUTE_EXTENT.maxX > SKYRIVER_FLIGHT_BOUNDS.maxX
  || SKYRIVER_ROUTE_EXTENT.minZ < SKYRIVER_FLIGHT_BOUNDS.minZ
  || SKYRIVER_ROUTE_EXTENT.maxZ > SKYRIVER_FLIGHT_BOUNDS.maxZ) {
  throw new Error('SKYRIVER_FLIGHT_BOUNDS_EXCLUDE_ROUTE');
}
// The ceiling must clear the tallest lot the layout can present, or its crown is unreachable.
if (SKYRIVER_FLIGHT_BOUNDS.maxY <= SKYRIVER_PRESENTED_MAX_HEIGHT_M) {
  throw new Error('SKYRIVER_FLIGHT_BOUNDS_EXCLUDE_CROWNS');
}

/** True when a world point is inside the flyable volume. */
export function insideFlightBounds(x: number, y: number, z: number): boolean {
  return x >= SKYRIVER_FLIGHT_BOUNDS.minX && x <= SKYRIVER_FLIGHT_BOUNDS.maxX
    && y >= SKYRIVER_FLIGHT_BOUNDS.minY && y <= SKYRIVER_FLIGHT_BOUNDS.maxY
    && z >= SKYRIVER_FLIGHT_BOUNDS.minZ && z <= SKYRIVER_FLIGHT_BOUNDS.maxZ;
}
