/**
 * @file routeProfile.ts — the autopilot route through the winding canyon, in canyon space (T7-3).
 *
 * Pure functions of v (along-canyon arc length, wrapping every CANYON_LOOP_LENGTH_M). The city
 * (hero sign heights, clearances), the traffic (chase band) and the flight presentation all read the
 * same profile, so they can never disagree about where the route runs.
 *
 *   lateral(v)  — the route snakes across the corridor on top of the canyon's own S-curves, so the
 *                 sightline keeps rotating (two overlapping sines, max ~28 degrees off the axis).
 *   altitude(v) — one deep dive and one big climb per lap, through all three strata:
 *                 LOW GRIME (< ~600 m), MID CITY, HIGH PRISTINE (> ~1800 m).
 */
import { CANYON_LOOP_LENGTH_M, canyonHeading, warpCanyon, type WarpOut } from './canyonWarp';
import { skyMath } from '../world/pinnedMath';

const L = CANYON_LOOP_LENGTH_M;
const TAU = Math.PI * 2;

/** Strata boundaries, metres. Shared with the facade and fog shaders (as literals there). */
export const STRATA_GRIME_TOP_M = 600;
export const STRATA_PRISTINE_BASE_M = 1800;

const LATERAL_A_M = 150;
const LATERAL_A_CYCLES = 5;
const LATERAL_B_M = 30;
const LATERAL_B_CYCLES = 11;

const ALTITUDE_MEAN_M = 1250;
const ALTITUDE_A_M = 900;
const ALTITUDE_B_M = 120;
const ALTITUDE_B_CYCLES = 4;
/** Phase so the lap starts mid-climb at ~1250 m through the free-flight stretch. */
const ALTITUDE_PHASE = 0;

/**
 * T7-5 grime pass: through the lap's low point the route swings out to hug the grime wall on the
 * outside of the canyon, ~150 m off its facade, so the parallax interiors show in actual play.
 */
export const GRIME_PASS_V_M = -0.25 * L;
const GRIME_PASS_SIDE = -1;
const GRIME_PASS_OFFSET_M = 255;
const GRIME_PASS_WIDTH_M = 1100;

function grimePass(v: number): number {
  let d = v - GRIME_PASS_V_M;
  d -= L * Math.round(d / L);
  return GRIME_PASS_SIDE * GRIME_PASS_OFFSET_M * skyMath.exp(-(d * d) / (GRIME_PASS_WIDTH_M * GRIME_PASS_WIDTH_M));
}


export function routeLateral(v: number): number {
  const p = (TAU * v) / L;
  const snake = LATERAL_A_M * skyMath.sin(p * LATERAL_A_CYCLES + 0.4) + LATERAL_B_M * skyMath.sin(p * LATERAL_B_CYCLES + 1.7);
  // The snake fades out through the grime pass so the hug is steady.
  let d = v - GRIME_PASS_V_M;
  d -= L * Math.round(d / L);
  const keep = 1 - 0.85 * skyMath.exp(-(d * d) / (GRIME_PASS_WIDTH_M * GRIME_PASS_WIDTH_M));
  return snake * keep + grimePass(v);
}

export function routeLateralSlope(v: number): number {
  const step = 2;
  return (routeLateral(v + step) - routeLateral(v - step)) / (2 * step);
}


export function routeAltitude(v: number): number {
  const p = (TAU * v) / L;
  return ALTITUDE_MEAN_M + ALTITUDE_A_M * skyMath.sin(p + ALTITUDE_PHASE) + ALTITUDE_B_M * skyMath.sin(p * ALTITUDE_B_CYCLES + 2.2);
}

export function routeAltitudeSlope(v: number): number {
  const p = (TAU * v) / L;
  const k = TAU / L;
  return ALTITUDE_A_M * k * skyMath.cos(p + ALTITUDE_PHASE) + ALTITUDE_B_M * ALTITUDE_B_CYCLES * k * skyMath.cos(p * ALTITUDE_B_CYCLES + 2.2);
}

/** Highest point the route reaches, metres (for clearances). */
export const ROUTE_MAX_ALTITUDE_M = ALTITUDE_MEAN_M + ALTITUDE_A_M + ALTITUDE_B_M;
export const ROUTE_MIN_ALTITUDE_M = ALTITUDE_MEAN_M - ALTITUDE_A_M - ALTITUDE_B_M;

// --- the drawn tour pose --------------------------------------------------------------------------

/**
 * T7-3 bank: roll, in turns, per unit of path curvature (1/m), and its cap. At the loop's tightest
 * S-bends (~1/800 m) plus the route's own snake this banks the craft ~20-25 degrees into the turn.
 * T7-5: soft-limited (tanh, never rail-hits a clamp) with a slow per-stretch variation.
 */
const BANK_TURNS_PER_CURVATURE = 46;
const BANK_MAX_TURNS = 0.1;
const BANK_VARIATION_CYCLES = 6;
const BANK_VARIATION_WAVELENGTH_M = L / BANK_VARIATION_CYCLES;
/** Arc-length step for the numeric heading derivative, metres. */
const CURVATURE_STEP_M = 12;

/** Heading of the route itself (canyon heading plus the snake's angle), radians. */
export function routeHeading(v: number): number {
  return canyonHeading(v) + skyMath.atan(routeLateralSlope(v));
}

export interface TrackPose {
  cutFade: number;
  v: number;
  lateral: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  roll: number;
}

export function emptyTrackPose(): TrackPose {
  return { cutFade: 0, v: 0, lateral: 0, x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0 };
}

const poseWarp: WarpOut = { x: 0, z: 0, heading: 0 };

function wrapRoute(value: number, period: number): number {
  const w = value % period;
  return w < 0 ? w + period : w;
}

function wrapTurns(turns: number): number {
  return turns - Math.round(turns);
}

/**
 * The tour pose at route arc length `uIn` (0 = the lap start).
 *
 * This moved out of render/flightPresentation.ts: it is the route, not a presentation of it. The
 * simulation now steers the craft along it in world coordinates, world/flightBounds.ts derives the
 * flyable volume from its sweep, and the clearance audit measures against it — none of which can
 * depend on a presenter. Pure, and routed through the pinned math, so every reader agrees bitwise.
 */
export function autopilotTrackPose(uIn: number, out: TrackPose): TrackPose {
  const trackLength = CANYON_LOOP_LENGTH_M;
  const v = wrapRoute(uIn + trackLength / 2, trackLength) - trackLength / 2;
  warpCanyon(routeLateral(v), v, poseWarp);
  const heading = routeHeading(v);
  // Bank into the turn: signed curvature of the route in the horizontal plane.
  let dh = routeHeading(v + CURVATURE_STEP_M) - routeHeading(v - CURVATURE_STEP_M);
  dh -= TAU * Math.round(dh / TAU);
  const curvature = dh / (2 * CURVATURE_STEP_M);
  const character = 0.7 + 0.3 * skyMath.sin((TAU * v) / BANK_VARIATION_WAVELENGTH_M + 0.8);
  const bank = BANK_MAX_TURNS * skyMath.tanh((-curvature * BANK_TURNS_PER_CURVATURE * character) / BANK_MAX_TURNS);
  const lateralSlope = routeLateralSlope(v);
  out.cutFade = 0;
  out.v = v;
  out.lateral = routeLateral(v);
  out.x = poseWarp.x;
  out.y = routeAltitude(v);
  out.z = poseWarp.z;
  // Sim basis: yaw 0 faces +Z, forward x = sin(yaw).
  out.yaw = wrapTurns(heading / TAU);
  out.pitch = skyMath.atan(routeAltitudeSlope(v) / Math.sqrt(1 + lateralSlope * lateralSlope)) / TAU;
  out.roll = bank;
  return out;
}

/** Route pitch in turns at v, without the rest of the pose. */
export function routePitch(v: number): number {
  const lateralSlope = routeLateralSlope(v);
  return skyMath.atan(routeAltitudeSlope(v) / Math.sqrt(1 + lateralSlope * lateralSlope)) / TAU;
}

/**
 * True three-dimensional length of the tour route, metres, and its ratio to the canyon arc length.
 *
 * `u` is canyon arc length, so a craft flying the route at V metres per second of real speed only
 * advances u at V / ratio: the lateral snake and the altitude profile make the flown path longer
 * than the loop. The old presenter advanced a drawn arc at the cruise rate directly and never had to
 * know this; the simulation flies the route, so it must, or every lap runs the ratio slow — measured
 * 72.2 s against the 66.4 s the tour has always taken.
 *
 * Pure and seed-independent: one 12800-sample sweep at module load, through the pinned math.
 */
export const SKYRIVER_ROUTE_3D_LENGTH_M = (() => {
  const here = emptyTrackPose();
  const next = emptyTrackPose();
  let length = 0;
  const step = 1;
  for (let u = 0; u < CANYON_LOOP_LENGTH_M; u += step) {
    autopilotTrackPose(u, here);
    autopilotTrackPose(u + step, next);
    const dx = next.x - here.x;
    const dy = next.y - here.y;
    const dz = next.z - here.z;
    length += Math.sqrt(dx * dx + dy * dy + dz * dz);
  }
  return length;
})();

export const SKYRIVER_ROUTE_LENGTH_RATIO = SKYRIVER_ROUTE_3D_LENGTH_M / CANYON_LOOP_LENGTH_M;
