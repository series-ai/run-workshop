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
  MAX_CONTACT_PATH,
  type SkyriverFlight,
} from '../sim/systemsCore';
import {
  CANYON_LOOP_LENGTH_M, canyonBendApexes, unwarpCanyon, warpCanyon,
  type UnwarpOut, type WarpOut,
} from './canyonWarp';
import { SKYRIVER_ROOFLINE_MIN_M, SKYRIVER_SHOWCASE_BEND_V, SHUTTLE_WAKE_SAMPLE_COUNT } from './flightConstants';
import { SHUTTLE_WING_TIPS_LOCAL } from './vehicles/playerVehicleAnchors';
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
import { SKYRIVER_PERIODIC_SPANS } from '../world/flightBounds';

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
  readonly historyPoints: Float64Array;
  readonly historyDistances: Float64Array;
  readonly historyLeft: Float64Array;
  readonly historyRight: Float64Array;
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
    historyPoints: new Float64Array((120 * (MAX_CONTACT_PATH + 1) + 1) * 3),
    historyDistances: new Float64Array(120 * (MAX_CONTACT_PATH + 1) + 1),
    historyLeft: new Float64Array((120 * (MAX_CONTACT_PATH + 1) + 1) * 3),
    historyRight: new Float64Array((120 * (MAX_CONTACT_PATH + 1) + 1) * 3),
    lengthM: SHUTTLE_WAKE_CRUISE_LENGTH_M,
    rootWidthM: SHUTTLE_WAKE_CRUISE_WIDTH_M,
    tailWidthM: SHUTTLE_WAKE_TAIL_WIDTH_M,
  };
}

/** Transform both wing tips with the same YXZ order as the drawn hull. */
function writeWingPair(
  x: number, y: number, z: number, yawTurns: number, pitchTurns: number, rollTurns: number,
  left: Float32Array | Float64Array, right: Float32Array | Float64Array, offset: number,
): void {
  const yaw = yawTurns * TAU, pitch = pitchTurns * TAU, roll = rollTurns * TAU;
  const cp = skyMath.cos(pitch), sp = skyMath.sin(pitch), cy = skyMath.cos(yaw), sy = skyMath.sin(yaw);
  const cr = skyMath.cos(roll), sr = skyMath.sin(roll);
  for (let wing = 0; wing < 2; wing += 1) {
    const point = SHUTTLE_WING_TIPS_LOCAL[wing]!;
    const rzX = point[0] * cr - point[1] * sr, rzY = point[0] * sr + point[1] * cr;
    const rxY = rzY * cp + point[2] * sp, rxZ = -rzY * sp + point[2] * cp;
    const target = wing === 0 ? left : right;
    target[offset] = x + rzX * cy + rxZ * sy;
    target[offset + 1] = y + rxY;
    target[offset + 2] = z - rzX * sy + rxZ * cy;
  }
}

/** Past bank is derived from accepted heading. The current rendered bank is welded at the root. */
function acceptedBank(state: SkyriverRenderState, out: WorldWakeSamples): number {
  const flight = state.current.flight, weight = Math.max(0, Math.min(1, flight.freeWeight));
  if(weight<1)autopilotTrackPose(flight.routeU, out.track);
  const ticks = state.current.tick - state.previous.tick;
  const rate = ticks > 0 ? wrapTurns(flight.yaw - state.previous.flight.yaw) * 30 / ticks : 0;
  const freeBank = -Math.max(-1, Math.min(1, rate / .12)) * .09;
  return (weight<1?out.track.roll:0) * (1 - weight) + freeBank * weight;
}

/** Sample accepted centers and distinct wing paths. Future replay rows are excluded. */
function sampleAcceptedWake(
  pose: ShuttleWakePose, history: readonly SkyriverRenderState[], beforeTick: number, out: WorldWakeSamples,
): void {
  const points = out.historyPoints, distances = out.historyDistances;
  const left = out.historyLeft, right = out.historyRight;
  points[0] = pose.x; points[1] = pose.y; points[2] = pose.z; distances[0] = 0;
  writeWingPair(pose.x, pose.y, pose.z, pose.yaw, pose.pitch * (pose.drawPitchShare ?? SHUTTLE_DRAW_PITCH_SHARE), pose.roll, left, right, 0);
  let count = 1, total = 0, frames = 0, lastTick = beforeTick;
  const append = (x: number, y: number, z: number, yaw: number, pitch: number, bank: number): void => {
    const previous = (count - 1) * 3;
    const px = points[previous]!, py = points[previous + 1]!, pz = points[previous + 2]!;
    x -= Math.round((x - px) / SKYRIVER_PERIODIC_SPANS.spanX) * SKYRIVER_PERIODIC_SPANS.spanX;
    z -= Math.round((z - pz) / SKYRIVER_PERIODIC_SPANS.spanZ) * SKYRIVER_PERIODIC_SPANS.spanZ;
    total += Math.hypot(x - px, y - py, z - pz);
    const at = count * 3;
    points[at] = x; points[at + 1] = y; points[at + 2] = z;
    const rootShare = smoothstep01(total / SHUTTLE_WAKE_WELD_BLEND_M);
    const roll = pose.roll + wrapTurns(bank - pose.roll) * rootShare;
    writeWingPair(x, y, z, yaw, pitch, roll, left, right, at);
    distances[count++] = total;
  };
  for (let index = history.length - 1; index >= 0 && frames < 120; index -= 1) {
    const row = history[index]!, state = row.current;
    if (state.tick >= beforeTick) continue;
    if (lastTick - state.tick > 1) break;
    lastTick = state.tick;
    const flight = state.flight, bank = acceptedBank(row, out);
    const pitch = flight.pitch * skyriverShuttleDrawPitchShare(flight.freeWeight);
    append(flight.x, flight.y, flight.z, flight.yaw, pitch, bank);
    frames += 1;
    if (state.contactSnap || total >= out.lengthM) break;
    for (let corner = state.contactPath.length - 1; corner >= 0; corner -= 1) {
      const point = state.contactPath[corner]!;
      append(point.x, point.y, point.z, flight.yaw, pitch, bank);
    }
    if (total >= out.lengthM) break;
  }
  out.lengthM = Math.min(out.lengthM, total);
  let segment = 1;
  for (let sample = 0; sample < SHUTTLE_WAKE_SAMPLE_COUNT; sample += 1) {
    const target = out.lengthM * sample / (SHUTTLE_WAKE_SAMPLE_COUNT - 1);
    while (segment < count - 1 && distances[segment]! < target) segment += 1;
    const start = Math.max(0, segment - 1), end = Math.min(segment, count - 1);
    const span = distances[end]! - distances[start]!, weight = span > 1e-8 ? (target - distances[start]!) / span : 0;
    for (let axis = 0; axis < 3; axis += 1) {
      const a = start * 3 + axis, b = end * 3 + axis, at = sample * 3 + axis;
      out.centers[at] = points[a]! + (points[b]! - points[a]!) * weight;
      out.leftCenters[at] = left[a]! + (left[b]! - left[a]!) * weight;
      out.rightCenters[at] = right[a]! + (right[b]! - right[a]!) * weight;
    }
  }
}

/** Wing streams follow accepted history. Calls without history use the route or heading. */
export function sampleWorldWake(
  pose: ShuttleWakePose, time: number, out: WorldWakeSamples,
  history?: readonly SkyriverRenderState[], beforeTick = Infinity,
): void {
  const boost = Math.min(1, Math.max(0, pose.boostVisual));
  out.lengthM = SHUTTLE_WAKE_CRUISE_LENGTH_M + (SHUTTLE_WAKE_BOOST_LENGTH_M - SHUTTLE_WAKE_CRUISE_LENGTH_M) * boost;
  out.rootWidthM = SHUTTLE_WAKE_CRUISE_WIDTH_M + (SHUTTLE_WAKE_BOOST_WIDTH_M - SHUTTLE_WAKE_CRUISE_WIDTH_M) * boost;
  out.tailWidthM = SHUTTLE_WAKE_TAIL_WIDTH_M;
  const drawPitch = pose.pitch * (pose.drawPitchShare ?? SHUTTLE_DRAW_PITCH_SHARE);
  writeWingPair(pose.x, pose.y, pose.z, pose.yaw, drawPitch, pose.roll, out.roots[0], out.roots[1], 0);
  if (history !== undefined) sampleAcceptedWake(pose, history, beforeTick, out);
  else {
    const yaw = pose.yaw * TAU, pitch = drawPitch * TAU;
    const fx = skyMath.sin(yaw) * skyMath.cos(pitch), fy = skyMath.sin(pitch), fz = skyMath.cos(yaw) * skyMath.cos(pitch);
    const trackWeight = Math.max(0, Math.min(1, pose.wakeTrackWeight));
    for (let sample = 0; sample < SHUTTLE_WAKE_SAMPLE_COUNT; sample += 1) {
      const distance = out.lengthM * sample / (SHUTTLE_WAKE_SAMPLE_COUNT - 1), at = sample * 3;
      const freeX = pose.x - fx * distance, freeY = pose.y - fy * distance, freeZ = pose.z - fz * distance;
      out.freeCenters[at] = freeX; out.freeCenters[at + 1] = freeY; out.freeCenters[at + 2] = freeZ;
      if (trackWeight > 0) autopilotTrackPose(pose.wakeTrackV - distance, out.track);
      const rx = trackWeight > 0 ? out.track.x : freeX, ry = trackWeight > 0 ? out.track.y : freeY, rz = trackWeight > 0 ? out.track.z : freeZ;
      out.routeCenters[at] = rx; out.routeCenters[at + 1] = ry; out.routeCenters[at + 2] = rz;
      const gap = Math.hypot(rx - freeX, ry - freeY, rz - freeZ);
      const share = gap > 0 ? Math.min(trackWeight, WAKE_ROUTE_BLEND_MAX_OFFSET_M / gap) : trackWeight;
      const x = sample === 0 ? pose.x : freeX + (rx - freeX) * share;
      const y = sample === 0 ? pose.y : freeY + (ry - freeY) * share;
      const z = sample === 0 ? pose.z : freeZ + (rz - freeZ) * share;
      out.centers[at] = x; out.centers[at + 1] = y; out.centers[at + 2] = z;
      const turnShare = sample === 0 ? 0 : trackWeight * smoothstep01(distance / SHUTTLE_WAKE_WELD_BLEND_M);
      writeWingPair(x, y, z, pose.yaw + wrapTurns(out.track.yaw - pose.yaw) * turnShare,
        drawPitch + (out.track.pitch * SHUTTLE_DRAW_PITCH_SHARE - drawPitch) * turnShare,
        pose.roll + wrapTurns(out.track.roll - pose.roll) * turnShare, out.leftCenters, out.rightCenters, at);
    }
  }
  for (let sample = 0; sample < SHUTTLE_WAKE_SAMPLE_COUNT; sample += 1) {
    const at = sample * 3, before = Math.max(0, sample - 1) * 3, after = Math.min(SHUTTLE_WAKE_SAMPLE_COUNT - 1, sample + 1) * 3;
    for (let ribbon = 0; ribbon < 3; ribbon += 1) {
      const centers = ribbon === 0 ? out.centers : ribbon === 1 ? out.leftCenters : out.rightCenters;
      const tangents = ribbon === 0 ? out.tangents : ribbon === 1 ? out.leftTangents : out.rightTangents;
      let x = centers[before]! - centers[after]!, y = centers[before + 1]! - centers[after + 1]!, z = centers[before + 2]! - centers[after + 2]!;
      const length = Math.hypot(x, y, z);
      if (length > 1e-8) { x /= length; y /= length; z /= length; }
      else { x = skyMath.sin(pose.yaw * TAU); y = 0; z = skyMath.cos(pose.yaw * TAU); }
      tangents[at] = x; tangents[at + 1] = y; tangents[at + 2] = z;
    }
  }
  void time;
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
