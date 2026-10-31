/**
 * @file flightPresentation.ts — where the shuttle is *drawn*, as a pure function of the sim state.
 *
 * T6R P0 "camera escapes the chasm". The sim's seeded autopilot ring (systems.ts deriveFlightPath)
 * is a ~200 m circle whose 24 waypoints alternate between ~330 m and ~1130 m altitude, often only
 * 50-100 m apart horizontally. Followed literally, the shuttle yo-yos at the 54-degree pitch limit
 * and spends half of every loop pointed across the canyon at a wall. systems.ts is frozen (it is a
 * hashed sim source), so the canyon run is a presentation mapping instead:
 *
 *   Autopilot — a pure tick-based arc runs at 70% of the old 150 m/s cruise presentation rate. The
 *   sim still owns its ring pose and speed. The draw route uses tick and alpha, so new presenters,
 *   rollback, and lap wrap agree.
 *
 *   Free flight — the sim pose is drawn as is. A 75-tick blend joins the frozen autopilot route to
 *   the sim ring pose. A second 75-tick blend joins a free-flight pose back to the clock route.
 *
 * The runner's per-tick mode events store source poses by tick, even when the display skips frames.
 * A caller-owned timeline epoch clears those records when the runner replaces its history. A restore
 * inside a transition still lacks its source event because the projection has no transition history.
 */
import type { SkyriverRenderState } from '../sim/session';
import {
  deriveFlightPath,
  SKYRIVER_BOOST_FULL_SECONDS,
  SKYRIVER_BOOST_TAPER_SECONDS,
  skyriverTourArcMps,
  type SkyriverFlight,
} from '../sim/systemsCore';
import {
  CANYON_LOOP_LENGTH_M, canyonBendApexes, unwarpCanyon, warpCanyon,
  type UnwarpOut, type WarpOut,
} from './canyonWarp';
import { SKYRIVER_ROOFLINE_MIN_M, SKYRIVER_SHOWCASE_BEND_V, SHUTTLE_NOZZLE_ROOTS_LOCAL, SHUTTLE_WAKE_SAMPLE_COUNT } from './flightConstants';
import {
  ROUTE_MAX_ALTITUDE_M,
  autopilotTrackPose,
  emptyTrackPose,
  routeAltitude,
  routeAltitudeSlope,
  routeHeading,
  routeLateral,
  routeLateralSlope,
  routePitch,
  type TrackPose,
} from './routeProfile';
// The tour pose lives with the route now (render/routeProfile.ts). Re-exported so every existing
// `flightPresentation` import of it keeps resolving.
export { autopilotTrackPose, emptyTrackPose, type TrackPose } from './routeProfile';
import { skyMath } from '../world/pinnedMath';

const TAU = Math.PI * 2;

/**
 * T7-3 bank: roll, in turns, per unit of path curvature (1/m), and its cap. At the loop's tightest
 * S-bends (~1/800 m) plus the route's own snake this banks the craft ~20-25 degrees into the turn.
 */
/** T7-5: soft-limited bank (tanh, never rail-hits a clamp) with a slow per-stretch variation. */
const BANK_TURNS_PER_CURVATURE = 46;
const BANK_MAX_TURNS = 0.1;
const BANK_VARIATION_WAVELENGTH_M = CANYON_LOOP_LENGTH_M / 6;
/** Arc-length step for the numeric heading derivative, metres. */
const CURVATURE_STEP_M = 12;

/** Free-flight hand-off easing, ticks (30 Hz). */
const HANDOFF_TICKS = 75;
const ROUTE_INGRESS_PROGRESS = 0.1;
const ROUTE_EGRESS_PROGRESS = 0.1;
/** Boost drama ramp-in seconds and release ticks (30 Hz). */
const BOOST_RAMP_S = 0.2;
const BOOST_RELEASE_TICKS = 18;
/** R29 keeps the route pure while reducing the old 150 m/s steady autopilot presentation by 30%. */
export const SKYRIVER_AUTOPILOT_PRESENTATION_SHARE = 0.7;
export const SKYRIVER_AUTOPILOT_REFERENCE_SPEED_MPS = 150;
/** main.ts uses this same shallow pitch on the hull and in the exhaust nozzle transform. */
export const SHUTTLE_DRAW_PITCH_SHARE = 0.45;
export const SHUTTLE_FREE_DRAW_PITCH_SHARE = 0.85;

/** Blends the drawn shuttle nose pitch from shallow tour framing (0.45) to agile free flight (0.85). */
export function skyriverShuttleDrawPitchShare(cameraFreeFlightWeight: number): number {
  const weight = cameraFreeFlightWeight < 0 ? 0 : cameraFreeFlightWeight > 1 ? 1 : cameraFreeFlightWeight;
  return SHUTTLE_DRAW_PITCH_SHARE + (SHUTTLE_FREE_DRAW_PITCH_SHARE - SHUTTLE_DRAW_PITCH_SHARE) * weight;
}
export const SHUTTLE_WAKE_CRUISE_LENGTH_M = 80;
export const SHUTTLE_WAKE_BOOST_LENGTH_M = 160;
export const SHUTTLE_WAKE_CRUISE_WIDTH_M = 2.5;
export const SHUTTLE_WAKE_BOOST_WIDTH_M = 4.5;
export const SHUTTLE_WAKE_TAIL_WIDTH_M = 0.5;
/** Blend the transformed nozzle into exact route samples over a short weld region. */
export const SHUTTLE_WAKE_WELD_BLEND_M = 15;
const WAKE_TURBULENCE_CYCLES = 23;
const WAKE_TURBULENCE_RATE = 2.7;
const WAKE_TURBULENCE_M = 0.12;
const WAKE_ROUTE_BLEND_MAX_OFFSET_M = 1;

if (ROUTE_MAX_ALTITUDE_M > SKYRIVER_ROOFLINE_MIN_M - 200) {
  throw new Error('SKYRIVER_ROUTE_ABOVE_ROOFLINE');
}

/** The drawn pose: a SkyriverFlight (so cameraRig consumes it unchanged) plus a cosmetic roll. */
export interface PresentedFlight extends SkyriverFlight {
  readonly roll: number;
  /**
   * T7: 0..1 boost drama level for the camera (FOV widen, shake). Ramps in over the first 0.4 s of
   * boost, and eases out over BOOST_RELEASE_TICKS after the sim drops boostT to 0 on release.
   */
  readonly boostVisual: number;
  /**
   * R12 landmark reveal: at a tight bend's entry, the world point of the bend's mega-tower body and a
   * 0..1 weight the camera leans its aim toward it by. 0 away from bend entries and in free flight.
   */
  readonly revealX: number;
  readonly revealZ: number;
  readonly revealWeight: number;
  /** Retired in T7-3 (the loop has no cuts); always 0. */
  readonly cutFade: number;
  /** T7-3: the pose in canyon space (v along the loop, x across). Free flight: the box is straight. */
  readonly canyonV: number;
  readonly canyonX: number;
  /** Route coordinate and blend weight for the wake during either flight-mode hand-off. */
  readonly wakeTrackV: number;
  readonly wakeTrackWeight: number;
  /** 0 uses the route camera X policy; 1 uses the free-flight corridor clamp. */
  readonly cameraFreeFlightWeight: number;
  /** Continuous speed input for camera boom sizing during a mode hand-off. */
  readonly cameraSpeedMps: number;
}

type MutablePresented = { -readonly [K in keyof PresentedFlight]: PresentedFlight[K] };

/** Minimal current render pose needed to sample the world-space exhaust. */
export interface ShuttleWakePose {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
  readonly pitch: number;
  readonly roll: number;
  readonly mode: number;
  readonly boostVisual: number;
  readonly canyonV: number;
  readonly wakeTrackV: number;
  readonly wakeTrackWeight: number;
  readonly drawPitchShare?: number;
}

/** Reusable arrays and scratch poses for 32 world-space wake samples. */
export interface WorldWakeSamples {
  readonly centers: Float32Array;
  readonly tangents: Float32Array;
  readonly leftCenters: Float32Array;
  readonly rightCenters: Float32Array;
  readonly leftTangents: Float32Array;
  readonly rightTangents: Float32Array;
  readonly routeCenters: Float32Array;
  readonly freeCenters: Float32Array;
  readonly track: TrackPose;
  readonly roots: readonly [Float64Array, Float64Array];
  lengthM: number;
  rootWidthM: number;
  tailWidthM: number;
}

export interface SkyriverFlightPresenter {
  /**
   * Starts a new simulation timeline. The epoch must increase after rollback, history replacement or
   * restore. A seek within the same history keeps its epoch.
   *
   * There is no transition history to clear any more — the simulation owns the mode join — so this
   * only resets the boost-release observation and re-arms the epoch guard.
   */
  resetTimeline(epoch: number): void;
  /**
   * Accepts an authoritative adjacent mode edge from the runner event callback.
   *
   * Kept in the interface because the runner's event wiring calls it, but a mode edge no longer
   * starts a presentation blend: `flight.freeWeight` is simulated state, so the camera policy swing
   * survives a rollback or a hydration without the presenter remembering anything.
   */
  observeModeEdge(state: Pick<SkyriverRenderState, 'previous' | 'current'>, epoch: number): void;
  /** Writes the drawn pose for this frame into an internal scratch object and returns it. */
  present(state: SkyriverRenderState, epoch: number): PresentedFlight;
  /** Route length, metres (for probes). */
  readonly trackLength: number;
  /** The tour's cruise rate for this seed, metres per second. */
  readonly autopilotSpeedMps: number;
}

/** Pure route distance for one simulation timestamp. The loop seam is exact. */
export function skyriverAutopilotArc(
  tick: number,
  alpha: number,
  speedMps: number,
  trackLength = CANYON_LOOP_LENGTH_M,
): number {
  const timeSeconds = (tick + alpha) / 30;
  return wrap(timeSeconds * speedMps, trackLength);
}

function wrap(value: number, period: number): number {
  const w = value % period;
  return w < 0 ? w + period : w;
}

function smoothstep01(x: number): number {
  const t = x < 0 ? 0 : x > 1 ? 1 : x;
  return t * t * (3 - 2 * t);
}

function wrapTurns(turns: number): number {
  return turns - Math.round(turns);
}

/** Heading of the route itself (canyon heading plus the snake's angle), radians. */
/** Allocate once and reuse for each frame's world-space exhaust update. */
export function createWorldWakeSamples(): WorldWakeSamples {
  const floats = SHUTTLE_WAKE_SAMPLE_COUNT * 3;
  return {
    centers: new Float32Array(floats),
    tangents: new Float32Array(floats),
    leftCenters: new Float32Array(floats),
    rightCenters: new Float32Array(floats),
    leftTangents: new Float32Array(floats),
    rightTangents: new Float32Array(floats),
    routeCenters: new Float32Array(floats),
    freeCenters: new Float32Array(floats),
    track: emptyTrackPose(),
    roots: [new Float64Array(3), new Float64Array(3)],
    lengthM: SHUTTLE_WAKE_CRUISE_LENGTH_M,
    rootWidthM: SHUTTLE_WAKE_CRUISE_WIDTH_M,
    tailWidthM: SHUTTLE_WAKE_TAIL_WIDTH_M,
  };
}

/**
 * Samples an analytic wake behind the presented pose. Autopilot points use the exact route mapping;
 * free flight uses the current forward tangent because past input is not available. The explicit
 * output buffer owns all scratch state, so rewinds and repeated calls need no frame history.
 */
export function sampleWorldWake(pose: ShuttleWakePose, time: number, out: WorldWakeSamples): void {
  const boost = Math.min(1, Math.max(0, pose.boostVisual));
  const lengthM = SHUTTLE_WAKE_CRUISE_LENGTH_M +
    (SHUTTLE_WAKE_BOOST_LENGTH_M - SHUTTLE_WAKE_CRUISE_LENGTH_M) * boost;
  out.lengthM = lengthM;
  out.rootWidthM = SHUTTLE_WAKE_CRUISE_WIDTH_M +
    (SHUTTLE_WAKE_BOOST_WIDTH_M - SHUTTLE_WAKE_CRUISE_WIDTH_M) * boost;
  out.tailWidthM = SHUTTLE_WAKE_TAIL_WIDTH_M;

  const pitchShare = pose.drawPitchShare ?? SHUTTLE_DRAW_PITCH_SHARE;
  const pitch = pose.pitch * pitchShare * TAU;
  const yaw = pose.yaw * TAU;
  const roll = pose.roll * TAU;
  const cp = skyMath.cos(pitch);
  const sp = skyMath.sin(pitch);
  const cy = skyMath.cos(yaw);
  const sy = skyMath.sin(yaw);
  const cr = skyMath.cos(roll);
  const sr = skyMath.sin(roll);
  // Match hull.rotation.order = 'YXZ', including the negative draw pitch in setPose().
  for (let nozzle = 0; nozzle < 2; nozzle += 1) {
    const [localX, localY, localZ] = SHUTTLE_NOZZLE_ROOTS_LOCAL[nozzle]!;
    const rzX = localX * cr - localY * sr;
    const rzY = localX * sr + localY * cr;
    const rxY = rzY * cp + localZ * sp;
    const rxZ = -rzY * sp + localZ * cp;
    const root = out.roots[nozzle]!;
    root[0] = pose.x + rzX * cy + rxZ * sy;
    root[1] = pose.y + rxY;
    root[2] = pose.z - rzX * sy + rxZ * cy;
  }

  const forwardX = skyMath.sin(yaw) * cp;
  const forwardY = sp;
  const forwardZ = skyMath.cos(yaw) * cp;
  const trackWeight = Math.min(1, Math.max(0, pose.wakeTrackWeight));
  const trackV = pose.wakeTrackV;
  const hasTrack = trackWeight > 0;
  const sampleLengthM = trackWeight > 0 && trackWeight < 1
    ? Math.max(0, lengthM - WAKE_ROUTE_BLEND_MAX_OFFSET_M)
    : lengthM;

  for (let i = 0; i < SHUTTLE_WAKE_SAMPLE_COUNT; i += 1) {
    const t = i / (SHUTTLE_WAKE_SAMPLE_COUNT - 1);
    const distance = sampleLengthM * t;
    const offset = i * 3;
    const freeX = pose.x - forwardX * distance;
    const freeY = pose.y - forwardY * distance;
    const freeZ = pose.z - forwardZ * distance;
    out.freeCenters[offset] = freeX;
    out.freeCenters[offset + 1] = freeY;
    out.freeCenters[offset + 2] = freeZ;

    if (hasTrack) {
      autopilotTrackPose(trackV - distance, out.track);
      out.routeCenters[offset] = out.track.x;
      out.routeCenters[offset + 1] = out.track.y;
      out.routeCenters[offset + 2] = out.track.z;
    } else {
      out.routeCenters[offset] = freeX;
      out.routeCenters[offset + 1] = freeY;
      out.routeCenters[offset + 2] = freeZ;
    }

    const routeDeltaX = out.routeCenters[offset]! - freeX;
    const routeDeltaY = out.routeCenters[offset + 1]! - freeY;
    const routeDeltaZ = out.routeCenters[offset + 2]! - freeZ;
    const routeGap = skyMath.hypot(routeDeltaX, routeDeltaY, routeDeltaZ);
    const boundedWeight = trackWeight > 0 && routeGap > 0
      ? Math.min(trackWeight, WAKE_ROUTE_BLEND_MAX_OFFSET_M / routeGap)
      : trackWeight;
    out.centers[offset] = i === 0 ? pose.x : freeX + routeDeltaX * boundedWeight;
    out.centers[offset + 1] = i === 0 ? pose.y : freeY + routeDeltaY * boundedWeight;
    out.centers[offset + 2] = i === 0 ? pose.z : freeZ + routeDeltaZ * boundedWeight;
  }

  for (let i = 0; i < SHUTTLE_WAKE_SAMPLE_COUNT; i += 1) {
    const current = i * 3;
    const before = (i === 0 ? 0 : i - 1) * 3;
    const after = (i === SHUTTLE_WAKE_SAMPLE_COUNT - 1 ? i : i + 1) * 3;
    let tx = out.centers[before]! - out.centers[after]!;
    let ty = out.centers[before + 1]! - out.centers[after + 1]!;
    let tz = out.centers[before + 2]! - out.centers[after + 2]!;
    let tangentLength = skyMath.hypot(tx, ty, tz) || 1;
    tx /= tangentLength;
    ty /= tangentLength;
    tz /= tangentLength;
    out.tangents[current] = tx;
    out.tangents[current + 1] = ty;
    out.tangents[current + 2] = tz;

    const t = i / (SHUTTLE_WAKE_SAMPLE_COUNT - 1);
    const distance = sampleLengthM * t;
    const horizontalLength = skyMath.hypot(tx, tz);
    const rightX = horizontalLength > 1e-4 ? tz / horizontalLength : skyMath.cos(yaw);
    const rightZ = horizontalLength > 1e-4 ? -tx / horizontalLength : -skyMath.sin(yaw);
    const arc = (hasTrack ? trackV : pose.canyonV) - distance;
    const phase = (TAU * WAKE_TURBULENCE_CYCLES * arc) / CANYON_LOOP_LENGTH_M + time * WAKE_TURBULENCE_RATE;
    const turbulence = skyMath.sin(phase) * WAKE_TURBULENCE_M * smoothstep01(distance / SHUTTLE_WAKE_WELD_BLEND_M);
    out.centers[current] += rightX * turbulence;
    out.centers[current + 2] += rightZ * turbulence;
  }

  const rootTangentX = out.tangents[0]!;
  const rootTangentY = out.tangents[1]!;
  const rootTangentZ = out.tangents[2]!;
  for (let i = 0; i < SHUTTLE_WAKE_SAMPLE_COUNT; i += 1) {
    const t = i / (SHUTTLE_WAKE_SAMPLE_COUNT - 1);
    const distance = lengthM * t;
    const current = i * 3;
    const weld = smoothstep01(distance / SHUTTLE_WAKE_WELD_BLEND_M);
    for (let nozzle = 0; nozzle < 2; nozzle += 1) {
      const centers = nozzle === 0 ? out.leftCenters : out.rightCenters;
      const roots = out.roots[nozzle]!;
      const rootX = roots[0]! - rootTangentX * distance;
      const rootY = roots[1]! - rootTangentY * distance;
      const rootZ = roots[2]! - rootTangentZ * distance;
      centers[current] = rootX + (out.centers[current]! - rootX) * weld;
      centers[current + 1] = rootY + (out.centers[current + 1]! - rootY) * weld;
      centers[current + 2] = rootZ + (out.centers[current + 2]! - rootZ) * weld;
    }
  }

  for (let i = 0; i < SHUTTLE_WAKE_SAMPLE_COUNT; i += 1) {
    const current = i * 3;
    const before = (i === 0 ? 0 : i - 1) * 3;
    const after = (i === SHUTTLE_WAKE_SAMPLE_COUNT - 1 ? i : i + 1) * 3;
    let tx = out.centers[before]! - out.centers[after]!;
    let ty = out.centers[before + 1]! - out.centers[after + 1]!;
    let tz = out.centers[before + 2]! - out.centers[after + 2]!;
    const centerLength = skyMath.hypot(tx, ty, tz) || 1;
    tx /= centerLength;
    ty /= centerLength;
    tz /= centerLength;
    out.tangents[current] = tx;
    out.tangents[current + 1] = ty;
    out.tangents[current + 2] = tz;

    for (let nozzle = 0; nozzle < 2; nozzle += 1) {
      const centers = nozzle === 0 ? out.leftCenters : out.rightCenters;
      const tangents = nozzle === 0 ? out.leftTangents : out.rightTangents;
      let ribbonX = centers[before]! - centers[after]!;
      let ribbonY = centers[before + 1]! - centers[after + 1]!;
      let ribbonZ = centers[before + 2]! - centers[after + 2]!;
      const ribbonLength = skyMath.hypot(ribbonX, ribbonY, ribbonZ) || 1;
      ribbonX /= ribbonLength;
      ribbonY /= ribbonLength;
      ribbonZ /= ribbonLength;
      tangents[current] = ribbonX;
      tangents[current + 1] = ribbonY;
      tangents[current + 2] = ribbonZ;
    }
  }
}

/**
 * The drawn pose for a frame.
 *
 * This used to be a mapping: it drew the shuttle on the warp route at its own tick-based arc length
 * while the simulation flew a seeded ring somewhere else, and blended between the two over 75 ticks
 * on a mode change. The simulation now flies the route itself, in world coordinates, so there is
 * nothing left to map — the position, heading and speed are read straight out of the interpolated
 * state. What remains here is presentation that has no physical meaning:
 *
 *   roll         — the bank into the turn, from the route's curvature at the carrier's arc length,
 *                  faded out as the camera policy swings to free flight.
 *   boostVisual  — the boost drama ramp, observed from boost edges.
 *   reveal       — the landmark the camera leans its aim toward at a bend entry.
 *   canyonV/X    — the craft's own position expressed in canyon space, for the traffic anchor and
 *                  the wake. Projected from the world position in both modes.
 */
export function createFlightPresenter(seed: number): SkyriverFlightPresenter {
  const trackLength = CANYON_LOOP_LENGTH_M;
  const autopilotSpeedMps = skyriverTourArcMps(deriveFlightPath(seed));

  const result: MutablePresented = {
    x: 0, y: 0, z: 0, yaw: 0, pitch: 0, speed: 0, mode: 0, routeU: 0, boostT: 0, freeWeight: 0,
    roll: 0, boostVisual: 0, cutFade: 0, canyonV: 0, canyonX: 0, wakeTrackV: 0, wakeTrackWeight: 1,
    revealX: 0, revealZ: 0, revealWeight: 0, cameraFreeFlightWeight: 0,
    cameraSpeedMps: autopilotSpeedMps,
  };
  const apexes = canyonBendApexes(900);
  const revealWarp: WarpOut = { x: 0, z: 0, heading: 0 };
  const poseA: TrackPose = emptyTrackPose();
  const projected: UnwarpOut = { v: 0, lateral: 0, distanceM: 0, residualM: 0, converged: true };
  // Observed like a mode edge: the tick a boost release was seen, dropped when the tick runs back.
  let boostEndTick: number | null = null;
  let timelineEpoch = -1;

  function requireTimelineEpoch(epoch: number): void {
    if (!Number.isSafeInteger(epoch) || epoch !== timelineEpoch) {
      throw new Error('SKYRIVER_PRESENTATION_TIMELINE_EPOCH_MISMATCH');
    }
  }

  function resetTimeline(epoch: number): void {
    if (!Number.isSafeInteger(epoch) || epoch <= timelineEpoch) {
      throw new Error('SKYRIVER_PRESENTATION_TIMELINE_EPOCH_MUST_INCREASE');
    }
    boostEndTick = null;
    timelineEpoch = epoch;
  }

  function observeModeEdge(state: Pick<SkyriverRenderState, 'previous' | 'current'>, epoch: number): void {
    requireTimelineEpoch(epoch);
    void state;
  }

  function boostVisualOf(state: SkyriverRenderState): number {
    const current = state.current;
    if (boostEndTick !== null && current.tick < boostEndTick) boostEndTick = null;
    if (state.flight.boostT > 0) {
      boostEndTick = null;
      const rampIn = Math.min(1, state.flight.boostT / BOOST_RAMP_S);
      if (state.flight.boostT <= SKYRIVER_BOOST_FULL_SECONDS) return rampIn;
      const over = state.flight.boostT - SKYRIVER_BOOST_FULL_SECONDS;
      if (over >= SKYRIVER_BOOST_TAPER_SECONDS) return 0;
      const u = over / SKYRIVER_BOOST_TAPER_SECONDS;
      return rampIn * (1 - u * u * (3 - 2 * u));
    }
    if (state.previous.flight.boostT > 0 && current.tick - state.previous.tick === 1) boostEndTick = current.tick;
    if (boostEndTick === null) return 0;
    const k = (current.tick - boostEndTick + state.alpha) / BOOST_RELEASE_TICKS;
    return k >= 1 ? 0 : 1 - k * k * (3 - 2 * k);
  }

  /**
   * The craft's world position in canyon space.
   *
   * The old solve started from world z. World z is not the loop's arc length, so it could settle on
   * a different stretch of the loop and report a district the craft is nowhere near. The exact
   * inverse in canyonWarp.ts chooses the stretch by a full deterministic scan instead.
   *
   * `hintV` is the carrier's own arc length. It is a branch hint only: it can settle a point that
   * lies almost exactly abeam of the centreline, and it can never pull the answer onto a route the
   * craft has been deflected away from.
   */
  function projectFreePoint(x: number, z: number, out: UnwarpOut, hintV?: number): void {
    unwarpCanyon(x, z, out, hintV);
  }

  function present(state: SkyriverRenderState, epoch: number): PresentedFlight {
    requireTimelineEpoch(epoch);
    const flight = state.flight;
    // The simulated pose, drawn as it is. No presenter-owned physical displacement remains.
    result.x = flight.x;
    result.y = flight.y;
    result.z = flight.z;
    result.yaw = flight.yaw;
    result.pitch = flight.pitch;
    result.speed = flight.speed;
    result.mode = flight.mode;
    result.routeU = flight.routeU;
    result.boostT = flight.boostT;
    result.freeWeight = flight.freeWeight;
    result.cutFade = 0;
    result.boostVisual = boostVisualOf(state);

    const tourWeight = 1 - Math.min(1, Math.max(0, flight.freeWeight));
    result.cameraFreeFlightWeight = 1 - tourWeight;
    result.cameraSpeedMps = flight.speed;

    // Bank: cosmetic, from the route's own curvature at the continuous projected arc length. Faded out
    // with the camera policy, so a pilot flying by hand is never rolled by a route they are not following.
    autopilotTrackPose(flight.routeU, poseA);

    // The actual interpolated world position is projected. In tour motion the carrier's arc length
    // is passed as a branch hint; in free flight there is no hint at all.
    projectFreePoint(flight.x, flight.z, projected, tourWeight > 0 ? poseA.v : undefined);
    if (tourWeight > 0) {
      autopilotTrackPose(projected.v, poseA);
    }
    result.canyonV = projected.v;
    result.canyonX = projected.lateral;
    result.wakeTrackV = projected.v;
    result.wakeTrackWeight = tourWeight;
    result.roll = poseA.roll * tourWeight;

    result.revealX = 0;
    result.revealZ = 0;
    result.revealWeight = 0;
    if (tourWeight <= 0) return result;

    // R13 reveal, measured at the carrier's arc length rather than a presenter clock.
    let best = 0;
    for (const apex of apexes) {
      let d = apex.v - poseA.v;
      d -= trackLength * Math.round(d / trackLength);
      const showcase = Math.abs(apex.v - SKYRIVER_SHOWCASE_BEND_V) < 1;
      const far = 2900;
      const hold = 2300;
      const end = 1000;
      const tail = 400;
      if (d <= end - tail || d > far) continue;
      const ease = smoothstep01((far - d) / (far - hold));
      const release = smoothstep01((d - (end - tail)) / tail);
      const weight = ease * release * (showcase ? 1 : 0.55) * tourWeight;
      if (weight > best) {
        best = weight;
        warpCanyon(apex.side * apex.radius * 0.995, apex.v, revealWarp);
        result.revealX = revealWarp.x;
        result.revealZ = revealWarp.z;
      }
    }
    result.revealWeight = best;
    return result;
  }

  return { resetTimeline, observeModeEdge, present, trackLength, autopilotSpeedMps };
}
