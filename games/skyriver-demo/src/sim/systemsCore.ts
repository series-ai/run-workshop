/**
 * @file systemsCore.ts — Skyriver flight, camera and event systems as pure transforms on frozen state.
 *
 * Plan anchors (.plans/skyriver-syncplay-demo.html, .plans/open-city.html):
 *   Design "Runtime (P0 fix)" — state is frozen {tick, flight, camera, contactPath, eventSeq}
 *     objects; one tick produces a fresh frozen root with structural sharing, so the adapter can
 *     retain captures by reference (capturedStateIsDetached).
 *   Design "Sim ↔ render split" — shuttle pos/yaw/pitch/speed/mode/routeU/boostT/freeWeight and the
 *     camera orbit angles are the whole of the simulated, checksummed state.
 *   Design "Input semantics" — per-tick pulses (orbit delta, boost edge, mode toggle) are consumed
 *     exactly once; the free-fly stick position rides the persistent axes.
 *   D2 — one authoritative physical set; the simulated craft flies in world coordinates in every mode.
 *   D3 — contact determinism invariant: pure function of state + input + config, fixed component and
 *     face tie order, bounded collision iterations, 1e-6 quantization, post-quantization re-check,
 *     and a bounded contact motion path the renderer interpolates along.
 *
 * WHAT THE CRAFT FLIES, AND WHY IT CHANGED
 * ----------------------------------------
 * Until T2 the tour was a *presentation*. The simulation flew a seeded ~200 m ring of 24 waypoints
 * with no collision at all, and render/flightPresentation.ts drew the shuttle somewhere else
 * entirely: on the 12.8 km warp route, at its own tick-based arc length, joined to the sim pose by a
 * 75-tick visual blend. So the thing the player watched had no physical position, the thing the
 * physics moved was never drawn, and the shuttle flew through concrete because nothing it could
 * collide with was anywhere near it.
 *
 * Now there is one craft. `flight.x/y/z` is a world position in every mode, and both modes run the
 * same kinematics and the same collision-checked integration:
 *
 *   Tour  — `routeU` carries the lap at the fixed cruise rate, so the lap timing is unchanged, and
 *           the craft *pursues* the route pose a lookahead ahead of it with its own turn rates. It is
 *           steering, not a pose substitution, which is why entering and leaving the tour needs no
 *           blend: the pose is already continuous, and a free-to-tour toggle is a real steered join
 *           through collision-checked movement.
 *   Free  — the pilot steers, same integration.
 *
 * `freeWeight` is the one canonical interpolated camera-policy weight; it is state, not presenter
 * memory, so a rollback or a hydration reproduces the camera exactly.
 *
 * Determinism rules (plan Design, and the brief's constraints):
 *   - No wall-clock reads and no ambient entropy anywhere in this file.
 *   - Input and tour angles use integer trig. Contact angles use pinned atan2 for surface precision.
 *     Other transcendental functions use world/pinnedMath.ts. IEEE-754 + - * / and sqrt are exact, so the
 *     rest of the kinematics is plain float math.
 *   - Every float that lands in state is quantized to the 1e-6 grid, so the binary checkpoint codec
 *     in runtime.ts is lossless and a hydrated state resimulates bit-identically.
 */
import { DeterministicRandom, createDeterministicMath, isCadenceTick } from '@series-inc/rundot-syncplay';

import type { SkyriverInput } from './input';
import { EVASION_PLAN_CADENCE_TICKS, idlePlayerEvasion, type PlayerEvasionState, type PlayerEvasionCoordinator } from './playerEvasion';
import type { TrafficForecast } from '../world/trafficForecast';
import { CHASM_BOUNDS, SKYRIVER_TICK_RATE, SKYRIVER_START_MODES, SKYRIVER_VISUAL_CORRIDOR } from './bounds';
import { CANYON_LOOP_LENGTH_M } from '../render/canyonWarp';
import {
  SKYRIVER_ROUTE_LENGTH_RATIO,
  autopilotTrackPose,
  emptyTrackPose,
  type TrackPose,
} from '../render/routeProfile';
import { SKYRIVER_FLIGHT_BOUNDS } from '../world/flightBounds';
import type { SkyriverSpawn } from '../world/spawnParam';
import { SKYRIVER_SHUTTLE_CONTACT_RADIUS_M } from '../world/contactRadii';
import { skyMath } from '../world/pinnedMath';
import { skyriverSolidQueryFor, type SkyriverSolidComponent, type SkyriverSolidQuery } from '../world/solidQuery';

export { CHASM_BOUNDS, SKYRIVER_TICK_RATE, SKYRIVER_START_MODES, SKYRIVER_VISUAL_CORRIDOR } from './bounds';
export { SKYRIVER_FLIGHT_BOUNDS } from '../world/flightBounds';

/** Seconds per tick. One double constant, so every peer multiplies by the same bits. */
const DT = 1 / SKYRIVER_TICK_RATE;

/**
 * Fixed-point scale for the deterministic trig. One revolution == FIXED_SCALE, which gives
 * sub-millidegree angular resolution while staying far inside DeterministicMath's int32 range.
 */
const FIXED_SCALE = 1_000_000;

const math = createDeterministicMath(FIXED_SCALE);

/** State quantization grid (plan Design: "1e-6 quantization", mirroring the physics3d quantize rules). */
const STATE_QUANTUM = 1_000_000;

/** Bounded presentation-event tail. State size must not grow with tick count (plan Design, R6). */
export const MAX_EVENT_HISTORY = 64;

export const SKYRIVER_EVENT_MODE_CHANGE = 0;
export const SKYRIVER_EVENT_BOOST_START = 1;
export const SKYRIVER_EVENT_BOOST_END = 2;
export const SKYRIVER_EVENT_SHIELD_PULSE = 3;

export type SkyriverEventKind =
  | typeof SKYRIVER_EVENT_MODE_CHANGE
  | typeof SKYRIVER_EVENT_BOOST_START
  | typeof SKYRIVER_EVENT_BOOST_END
  | typeof SKYRIVER_EVENT_SHIELD_PULSE;

/** 0 = tour (the craft steers the seeded world route), 1 = free flight (the pilot steers). */
export type SkyriverMode = 0 | 1;

export type SkyriverStartMode = (typeof SKYRIVER_START_MODES)[number];

export interface SkyriverEvent {
  /** Monotonic id across the whole session; the stable half of the dedupe key. */
  readonly id: number;
  readonly tick: number;
  readonly kind: SkyriverEventKind;
  readonly value: number;
}

export interface SkyriverEventSeq {
  /** Total events emitted since tick 0. Survives the capped tail, so ids never repeat. */
  readonly emitted: number;
  /** The last MAX_EVENT_HISTORY events, oldest first. */
  readonly recent: readonly SkyriverEvent[];
}

export interface SkyriverFlight {
  /** World metres. In every mode: the tour is flown, not drawn somewhere else. */
  readonly x: number;
  readonly y: number;
  readonly z: number;
  /** Heading in turns, wrapped to [-0.5, 0.5). */
  readonly yaw: number;
  /** Climb angle in turns, clamped to +-PITCH_LIMIT_TURNS. */
  readonly pitch: number;
  /** Metres per second, before the boost multiplier. */
  readonly speed: number;
  readonly mode: SkyriverMode;
  /** Arc length of the tour carrier along the world route, in [0, CANYON_LOOP_LENGTH_M). */
  readonly routeU: number;
  /** Seconds of boost held, 0 when released. Doubles as the boost-edge latch. */
  readonly boostT: number;
  /**
   * Camera policy weight, 0..1: 0 is the route policy, 1 the free-flight corridor policy. Canonical
   * state rather than presenter memory, so a restore reproduces the camera it had.
   */
  readonly freeWeight: number;
}

export interface SkyriverCamera {
  /** Orbit offset in turns, wrapped to [-0.5, 0.5). */
  readonly orbitYaw: number;
  /** Orbit elevation in turns, clamped to +-ORBIT_PITCH_LIMIT_TURNS. */
  readonly orbitPitch: number;
}

/** One corner of the tick's deflected motion. See MAX_CONTACT_PATH. */
export interface SkyriverContactPoint {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  /** Share of the tick already spent when the craft reached this corner, in (0, 1]. */
  readonly t: number;
}

export interface SkyriverState {
  readonly evasion: PlayerEvasionState;
  readonly tick: number;
  readonly flight: SkyriverFlight;
  readonly camera: SkyriverCamera;
  /**
   * The corners the craft actually turned at inside this tick, oldest first, empty on a clear tick.
   *
   * A deflection makes the motion over one tick a polyline, and interpolating straight from the
   * previous position to this one would cut the corner — straight through the component that caused
   * the deflection. The renderer walks this path instead (sim/presentation.ts).
   */
  readonly contactPath: readonly SkyriverContactPoint[];
  /**
   * True when this tick cannot offer a safe swept polyline, so the frame must snap to this tick's
   * pose instead of interpolating toward it.
   *
   * Set for an overlap recovery and for a contact whose corner is not representable on the state
   * grid. Canonical: it travels through the codec and the projection, so a restore or a replay
   * draws the tick the same way.
   */
  readonly contactSnap: boolean;
  readonly eventSeq: SkyriverEventSeq;
}

/** The seeded ring that calibrates the tour's cruise rate. Bounded, precomputed. */
export interface SkyriverFlightPath {
  readonly count: number;
  readonly x: Float64Array;
  readonly y: Float64Array;
  readonly z: Float64Array;
  /** Chord length of segment i → i+1, floored so the arc-length division is always safe. */
  readonly segmentLength: Float64Array;
}

/** Everything a tick needs besides the previous state. Derived once from the session config. */
export interface SkyriverSimConfig {
  readonly trafficForecast: TrafficForecast;
  readonly evasionCoordinator: PlayerEvasionCoordinator;
  readonly evasionPrediction: Float64Array;
  readonly seed: number;
  readonly startMode: SkyriverMode;
  /**
   * The authoritative physical set: every drawn component, frozen, each carrying its exact uploaded
   * Float32 matrix and its world AABB. Plan D2 names this field as one of the three consumers that
   * must agree exactly with `deriveCityLayout(seed).boxes` and `presentCityLayout(...).boxes`.
   *
   * The rows are the authority the renderer uploads from and the camera rig sweeps against. They are
   * plain frozen data, so holding them cannot change what the simulation collides with.
   */
  readonly boxes: readonly SkyriverSolidComponent[];
  /**
   * The indexed query over exactly `boxes`. A broad-phase AABB must never become the thing a sphere
   * collides with, so the hot path goes through a surface that only offers `sweep`/`resolve`/`gap`.
   */
  readonly solids: SkyriverSolidQuery;
  /** Metres per second the tour carrier advances along the route. */
  readonly cruiseMps: number;
  /**
   * Free-flight start pose from `?spawn=`. Absent for the default start. When present, the initial
   * state takes its position and heading from here instead of the route's first point.
   */
  readonly spawn?: SkyriverSpawn;
}

interface NominalProjectionMemo {
  readonly solids: SkyriverSolidQuery;
  readonly boxes: readonly SkyriverSolidComponent[];
  readonly cruiseMps: number;
  readonly states: SkyriverState[];
  input: SkyriverInput | null;
  hits: number;
  misses: number;
  fullStateChecks: number;
  reusedIntegrations: number;
  newIntegrations: number;
  maxCachedStates: number;
  lastMissReason: 'cold' | 'clock' | 'input' | 'state' | 'dependencies' | null;
}
const nominalProjectionMemos = new WeakMap<SkyriverSimConfig, NominalProjectionMemo>();

/** Enroll only the config built with the immutable indexed city query. */
export function registerNominalProjectionMemo(config: SkyriverSimConfig): SkyriverSimConfig {
  if (nominalProjectionMemos.has(config)) return config;
  if (!Object.isFrozen(config) || !Object.isFrozen(config.boxes)
    || config.evasionPrediction.length !== 139 * 3
    || config.solids !== skyriverSolidQueryFor(config.boxes)
    || config.solids.components !== config.boxes
    || config.boxes.some(part => !Object.isFrozen(part) || !Object.isFrozen(part.matrix))) return config;
  nominalProjectionMemos.set(config, { solids: config.solids, boxes: config.boxes,
    cruiseMps: config.cruiseMps, states: [], input: null, hits: 0, misses: 0,
    fullStateChecks: 0, reusedIntegrations: 0, newIntegrations: 0,
    maxCachedStates: 0, lastMissReason: 'cold' });
  return config;
}

/** Read completed projection work. This does not change canonical state. */
export function nominalProjectionMemoEvidence(config: SkyriverSimConfig) {
  const memo = nominalProjectionMemos.get(config);
  return memo === undefined ? null : Object.freeze({ hits: memo.hits, misses: memo.misses,
    fullStateChecks: memo.fullStateChecks, reusedIntegrations: memo.reusedIntegrations,
    newIntegrations: memo.newIntegrations, cachedStates: memo.states.length,
    maxCachedStates: memo.maxCachedStates, lastMissReason: memo.lastMissReason });
}

/** Compare every own data property. Unsupported or excessive data gives a safe miss. */
function sameNominalProjectionData(left: unknown, right: unknown): boolean {
  let remaining = 4096;
  function equal(a: unknown, b: unknown): boolean {
    if (--remaining < 0) return false;
    if (typeof a !== 'object' || a === null || typeof b !== 'object' || b === null) return Object.is(a, b);
    const prototype = Object.getPrototypeOf(a);
    if (prototype !== Object.getPrototypeOf(b)
      || (prototype !== Object.prototype && prototype !== Array.prototype && prototype !== null)) return false;
    const keys = Reflect.ownKeys(a);
    if (keys.length !== Reflect.ownKeys(b).length) return false;
    for (const key of keys) {
      const x = Object.getOwnPropertyDescriptor(a, key), y = Object.getOwnPropertyDescriptor(b, key);
      if (x === undefined || y === undefined || !('value' in x) || !('value' in y) || !equal(x.value, y.value)) return false;
    }
    return true;
  }
  return equal(left, right);
}

function projectNominalFlight(start: SkyriverState, input: SkyriverInput, config: SkyriverSimConfig): void {
  const memo = nominalProjectionMemos.get(config), prediction = config.evasionPrediction, inputs = [input];
  let reason: NominalProjectionMemo['lastMissReason'] = 'cold';
  let reuse = false;
  if (memo !== undefined && memo.states.length === 139) {
    if (memo.solids !== config.solids || memo.boxes !== config.boxes || !Object.is(memo.cruiseMps, config.cruiseMps)) reason = 'dependencies';
    else if (start.tick !== memo.states[0]!.tick + 3) reason = 'clock';
    else if (!sameNominalProjectionData(input, memo.input)) reason = 'input';
    else {
      memo.fullStateChecks += 1;
      reuse = sameNominalProjectionData(start, memo.states[3]);
      reason = reuse ? null : 'state';
    }
  }
  let state = start;
  let first = 1;
  if (memo !== undefined && reuse) {
    memo.hits += 1;
    memo.states.copyWithin(0, 3);
    memo.states[0] = start;
    for (let sample = 0; sample <= 135; sample += 1) {
      const flight = memo.states[sample]!.flight;
      prediction[sample * 3] = flight.x;
      prediction[sample * 3 + 1] = flight.y;
      prediction[sample * 3 + 2] = flight.z;
    }
    state = memo.states[135]!;
    first = 136;
    memo.reusedIntegrations += 135;
  } else {
    prediction[0] = start.flight.x; prediction[1] = start.flight.y; prediction[2] = start.flight.z;
    if (memo !== undefined) {
      memo.misses += 1;
      memo.states.length = 0;
      memo.states.push(start);
    }
  }
  for (let sample = first; sample < prediction.length / 3; sample += 1) {
    state = advanceStateCore(state, inputs, config, false);
    prediction[sample * 3] = state.flight.x;
    prediction[sample * 3 + 1] = state.flight.y;
    prediction[sample * 3 + 2] = state.flight.z;
    if (memo !== undefined) memo.states[sample] = state;
  }
  if (memo !== undefined) {
    memo.newIntegrations += prediction.length / 3 - first;
    memo.maxCachedStates = Math.max(memo.maxCachedStates, memo.states.length);
    memo.input = Object.freeze({ ...input });
    memo.lastMissReason = reason;
  }
}

const PATH_WAYPOINTS = 24;
const PATH_MIN_RADIUS_M = 150;
const PATH_RADIUS_SPAN_M = 120;
const PATH_MIN_ALTITUDE_M = 260;
const PATH_ALTITUDE_SPAN_M = 900;
/** Lookahead along the ring used to read the tangent for yaw/pitch. */
const PATH_TANGENT_STEP = 0.02;

const SPEED_MIN_MPS = 40;
const SPEED_MAX_MPS = 260;
/** Fraction of the gap to the target speed closed per tick. */
const SPEED_LERP = 0.08;
const HOVER_SETTLE_LERP = 0.18;
const HOVER_SETTLE_ENTRY_SPEED_MPS = 10.2;
const HOVER_VTOL_ENTRY_SPEED_MPS = 25;
const HOVER_SNAP_ZERO_MPS = 0.2;
const BOOST_MULTIPLIER = 1.8;
export const SKYRIVER_BOOST_FULL_SECONDS = 4;
export const SKYRIVER_BOOST_TAPER_SECONDS = 1.2;
const BOOST_HOLD_MAX_SECONDS = 60;
export const SKYRIVER_LOW_SPEED_TURN_AGILITY_MAX = 1.65;
const LOW_SPEED_AGILITY_FLOOR_MPS = 20;
const LOW_SPEED_AGILITY_CEILING_MPS = 110;

/** Remaining boost fuel fraction in [0, 1] as a pure function of held boost seconds. */
export function skyriverBoostFuelRemaining(boostT: number): number {
  if (!(boostT > 0)) return 1;
  const capacity = SKYRIVER_BOOST_FULL_SECONDS + SKYRIVER_BOOST_TAPER_SECONDS;
  return clamp01(1 - boostT / capacity);
}

/** Smooth thrust multiplier: 1.8x for full tank burn, tapering to 1.0x when depleted. */
export function skyriverBoostMultiplier(boostT: number): number {
  if (!(boostT > 0)) return 1;
  if (boostT <= SKYRIVER_BOOST_FULL_SECONDS) return BOOST_MULTIPLIER;
  const over = boostT - SKYRIVER_BOOST_FULL_SECONDS;
  if (over >= SKYRIVER_BOOST_TAPER_SECONDS) return 1;
  const u = over / SKYRIVER_BOOST_TAPER_SECONDS;
  const smooth = u * u * (3 - 2 * u);
  return 1 + (BOOST_MULTIPLIER - 1) * (1 - smooth);
}

/** Speed-adaptive turn authority multiplier in free flight: 1.65x at hover/slow speed, 1.0x at cruise+. */
export function skyriverTurnAgilityAtSpeed(speedMps: number): number {
  if (speedMps >= LOW_SPEED_AGILITY_CEILING_MPS) return 1;
  if (speedMps <= LOW_SPEED_AGILITY_FLOOR_MPS) return SKYRIVER_LOW_SPEED_TURN_AGILITY_MAX;
  const u = (LOW_SPEED_AGILITY_CEILING_MPS - speedMps)
    / (LOW_SPEED_AGILITY_CEILING_MPS - LOW_SPEED_AGILITY_FLOOR_MPS);
  const smooth = u * u * (3 - 2 * u);
  return 1 + (SKYRIVER_LOW_SPEED_TURN_AGILITY_MAX - 1) * smooth;
}

const YAW_TURNS_PER_SECOND = 0.12;
/** Translation speed for strafe and lift in metres per second. */
export const TRANSLATION_SPEED_MPS = 45;
const CONTACT_SLIDE = Object.freeze({
  grazingSpeedShare: 0.65,
  headOnSpeedShare: 0.25,
  horizontalShare: 0.8,
  minimumSpeedMps: 10,
  outwardShare: 1e-5,
});
const PITCH_TURNS_PER_SECOND = 0.06;
const PITCH_LIMIT_TURNS = 0.15;

const ORBIT_YAW_TURNS_PER_SECOND = 0.2;
const ORBIT_PITCH_TURNS_PER_SECOND = 0.1;
const ORBIT_PITCH_LIMIT_TURNS = 0.2;
/** Per-tick decay of the orbit offset while the pilot is flying by hand. */
const ORBIT_DECAY = 0.9;

/**
 * R29 keeps the route pure while reducing the old 150 m/s steady autopilot presentation by 30%. The
 * tour carrier runs at this rate scaled by the loop-to-ring length ratio, so the lap takes exactly
 * as long as it did when the tour was drawn rather than flown.
 */
export const SKYRIVER_TOUR_PRESENTATION_SHARE = 0.7;
export const SKYRIVER_TOUR_REFERENCE_SPEED_MPS = 150;

/**
 * How far ahead of the carrier the craft aims while touring, as seconds of travel and in metres.
 *
 * A pure-pursuit aim converges with a time constant of about lookahead / speed, so a fixed number of
 * seconds keeps the same handling at cruise and under boost. The floor stops the aim collapsing onto
 * the craft at low speed, which would make the steering chatter.
 */
const TOUR_LOOKAHEAD_S = 0.95;
const TOUR_LOOKAHEAD_MIN_M = 60;
const TOUR_LOOKAHEAD_MAX_M = 260;
/**
 * Turn authority the tour autopilot flies with, turns per second.
 *
 * Higher than the pilot's YAW/PITCH_TURNS_PER_SECOND on purpose. Those are a handling limit for a
 * person on a stick; the tour is a machine following a route it already knows, and the route's own
 * altitude profile swings through 0.08 turns of pitch inside a few hundred metres. At the pilot's
 * 0.06 turns per second the craft needed 2.7 s to follow that, which showed up as a measured 280 m
 * of vertical cross-track error — more than the route's 229 m clearance margin. Free flight is
 * untouched.
 */
const TOUR_YAW_TURNS_PER_SECOND = 0.36;
const TOUR_PITCH_TURNS_PER_SECOND = 0.24;
/**
 * Rejoin authority: extra target speed per metre of cross-track error beyond a dead band.
 *
 * Two measured lessons are encoded here. Cross-track, not distance to the carrier: a pure-pursuit
 * craft sits one lookahead ahead of its carrier by design, and feeding that separation back as a
 * speed demand pins the throttle at the ceiling. And a dead band, because any standing speed demand
 * makes the tour cut its corners harder, which raises the error, which raises the demand — the lap
 * ran 54.6 s instead of its 66.4 s and the cross-track still peaked above 300 m. Inside the band the
 * tour simply holds cruise, which is what keeps each seed's lap exactly as long as it was when the
 * tour was drawn rather than flown.
 */
const TOUR_CATCHUP_GAIN = 0.6;
/** Cross-track error the tour tolerates at cruise before it asks for speed, metres. */
const TOUR_REJOIN_BAND_M = 120;
/** Ticks the camera policy weight takes to swing fully between the two modes. */
const FREE_WEIGHT_TICKS = 45;
const FREE_WEIGHT_RATE = 1 / FREE_WEIGHT_TICKS;

/** Flyer contact sphere (metres). One definition, shared with the camera rig and the audit. */
export const FLYER_COLLISION_RADIUS_M = SKYRIVER_SHUTTLE_CONTACT_RADIUS_M;

/** Bounded iterations for contact resolution, and therefore the contact path's bound. */
const MAX_COLLISION_ITERATIONS = 3;
export const MAX_CONTACT_PATH = MAX_COLLISION_ITERATIONS;

function fail(code: string): never {
  throw new Error(code);
}

/**
 * Snaps a float onto the 1e-6 state grid and collapses negative zero.
 *
 * Both halves matter for determinism: the grid makes the binary codec lossless, and folding -0 into
 * 0 keeps one canonical byte pattern per value, since -0 and 0 are numerically equal but hash apart.
 */
export function quantize(value: number): number {
  const scaled = Math.round(value * STATE_QUANTUM);
  if (!Number.isFinite(scaled) || Math.abs(scaled) > Number.MAX_SAFE_INTEGER) {
    fail('SKYRIVER_STATE_INVALID');
  }
  return scaled === 0 ? 0 : scaled / STATE_QUANTUM;
}

/** True when a value already sits exactly on the state grid. The codec's loud guard. */
export function isQuantized(value: number): boolean {
  return Number.isFinite(value) && quantize(value) === value;
}

function clamp(value: number, min: number, max: number): number {
  if (value < min) return min;
  if (value > max) return max;
  return value;
}

function clamp01(value: number): number {
  return value < 0 ? 0 : value > 1 ? 1 : value;
}

/** Wraps turns into [-0.5, 0.5) — one canonical representation per heading. */
function wrapSignedTurns(turns: number): number {
  return turns - Math.round(turns);
}

/** Wraps a route arc length into [0, CANYON_LOOP_LENGTH_M). */
export function wrapRouteU(u: number): number {
  const w = u % CANYON_LOOP_LENGTH_M;
  return w < 0 ? w + CANYON_LOOP_LENGTH_M : w;
}

function sinTurns(turns: number): number {
  return math.sinTurns(math.wrapPeriodic(Math.round(turns * FIXED_SCALE), 0, FIXED_SCALE)) / FIXED_SCALE;
}

function cosTurns(turns: number): number {
  return math.cosTurns(math.wrapPeriodic(Math.round(turns * FIXED_SCALE), 0, FIXED_SCALE)) / FIXED_SCALE;
}

/**
 * Signed turns of the direction (across, along), measured from +along towards +across.
 * Inputs are normalized first so the fixed-point conversion never approaches the int32 ceiling.
 */
function directionTurns(across: number, along: number): number {
  const length = Math.sqrt(across * across + along * along);
  if (length === 0) return 0;
  const fixedAcross = Math.round((across / length) * FIXED_SCALE);
  const fixedAlong = Math.round((along / length) * FIXED_SCALE);
  return math.atan2Signed(fixedAcross, fixedAlong) / FIXED_SCALE;
}

function assertSeed(seed: number): void {
  if (!Number.isInteger(seed) || seed < 0 || seed > 0xffffffff) fail('SKYRIVER_SEED_INVALID');
}

/**
 * Builds the seeded ring. It no longer carries the craft: its one remaining job is to set the tour's
 * cruise rate per seed (`skyriverTourCruiseMps`), which is what keeps each seed's lap time exactly
 * what it was before the tour became physical.
 */
export function deriveFlightPath(seed: number): SkyriverFlightPath {
  assertSeed(seed);
  const random = new DeterministicRandom(seed).fork('skyriver.path');
  const x = new Float64Array(PATH_WAYPOINTS);
  const y = new Float64Array(PATH_WAYPOINTS);
  const z = new Float64Array(PATH_WAYPOINTS);

  for (let index = 0; index < PATH_WAYPOINTS; index += 1) {
    const turns = index / PATH_WAYPOINTS;
    const radius = PATH_MIN_RADIUS_M + random.nextInt(0, PATH_RADIUS_SPAN_M);
    const altitude = PATH_MIN_ALTITUDE_M + random.nextInt(0, PATH_ALTITUDE_SPAN_M);
    x[index] = quantize(radius * sinTurns(turns));
    z[index] = quantize(radius * cosTurns(turns));
    y[index] = quantize(altitude);
  }

  const segmentLength = new Float64Array(PATH_WAYPOINTS);
  for (let index = 0; index < PATH_WAYPOINTS; index += 1) {
    const next = (index + 1) % PATH_WAYPOINTS;
    const dx = x[next]! - x[index]!;
    const dy = y[next]! - y[index]!;
    const dz = z[next]! - z[index]!;
    // Floored at 1 m: a degenerate segment must not divide the arc-length advance by ~0.
    segmentLength[index] = Math.max(1, Math.sqrt(dx * dx + dy * dy + dz * dz));
  }

  return Object.freeze({ count: PATH_WAYPOINTS, x, y, z, segmentLength });
}

/**
 * The tour's published arc rate for a seed: metres of canyon arc length per second.
 *
 * This is the number the old presenter advanced its drawn arc with, derived exactly as it was, so
 * every seed keeps its own lap length.
 */
export function skyriverTourArcMps(path: SkyriverFlightPath): number {
  let ringLength = 0;
  for (let index = 0; index < path.count; index += 1) ringLength += path.segmentLength[index]!;
  if (!(ringLength > 0)) fail('SKYRIVER_RING_DEGENERATE');
  return SKYRIVER_TOUR_PRESENTATION_SHARE * SKYRIVER_TOUR_REFERENCE_SPEED_MPS
    * CANYON_LOOP_LENGTH_M / ringLength;
}

/**
 * The tour's cruise speed for a seed: metres of real travel per second.
 *
 * The arc rate scaled by the route's own 3D length ratio, so flying this speed advances the lap at
 * exactly the arc rate and the lap takes exactly as long as it did when the tour was drawn.
 */
export function skyriverTourCruiseMps(path: SkyriverFlightPath): number {
  return skyriverTourArcMps(path) * SKYRIVER_ROUTE_LENGTH_RATIO;
}

export function startModeToMode(startMode: SkyriverStartMode): SkyriverMode {
  if (startMode === 'autopilot') return 0;
  if (startMode === 'freefly') return 1;
  return fail('SKYRIVER_START_MODE_INVALID');
}

/** Catmull-Rom through the four control points around the loop position, as plain float math. */
export function catmullRom(p0: number, p1: number, p2: number, p3: number, t: number): number {
  const t2 = t * t;
  const t3 = t2 * t;
  return 0.5 * ((2 * p1)
    + (-p0 + p2) * t
    + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2
    + (-p0 + 3 * p1 - 3 * p2 + p3) * t3);
}

export interface PathSample {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

function wrapPathT(t: number, count: number): number {
  const wrapped = t % count;
  return wrapped < 0 ? wrapped + count : wrapped;
}

export function samplePath(path: SkyriverFlightPath, t: number): PathSample {
  const count = path.count;
  const wrapped = wrapPathT(t, count);
  const index = Math.floor(wrapped);
  const local = wrapped - index;
  const i0 = (index - 1 + count) % count;
  const i1 = index % count;
  const i2 = (index + 1) % count;
  const i3 = (index + 2) % count;
  return {
    x: catmullRom(path.x[i0]!, path.x[i1]!, path.x[i2]!, path.x[i3]!, local),
    y: catmullRom(path.y[i0]!, path.y[i1]!, path.y[i2]!, path.y[i3]!, local),
    z: catmullRom(path.z[i0]!, path.z[i1]!, path.z[i2]!, path.z[i3]!, local),
  };
}

/** Scratch poses. Written then read inside one call, so they carry nothing between ticks. */
const anchorPose: TrackPose = emptyTrackPose();
const carrierPose: TrackPose = emptyTrackPose();
const aimPose: TrackPose = emptyTrackPose();
/** Unit route tangent at the carrier. Written then read inside one tick. */
const tourTangent = { x: 0, y: 0, z: 0 };

/**
 * Route arc length nearest a world point, metres.
 *
 * A coarse sweep of the whole loop followed by a bounded refinement: the loop is closed and the
 * route snakes, so a local solve can settle on the wrong stretch. Ties resolve to the lower arc
 * length, which keeps it a pure function. Used only on a mode edge, never per tick.
 */
export function nearestRouteU(x: number, y: number, z: number): number {
  const coarseStep = 32;
  let bestU = 0;
  let bestDistance = Number.POSITIVE_INFINITY;
  for (let u = 0; u < CANYON_LOOP_LENGTH_M; u += coarseStep) {
    autopilotTrackPose(u, anchorPose);
    const dx = anchorPose.x - x;
    const dy = anchorPose.y - y;
    const dz = anchorPose.z - z;
    const distance = dx * dx + dy * dy + dz * dz;
    if (distance < bestDistance) {
      bestDistance = distance;
      bestU = u;
    }
  }
  let step = coarseStep / 2;
  for (let pass = 0; pass < 6; pass += 1) {
    for (const side of [-1, 1] as const) {
      const u = wrapRouteU(bestU + side * step);
      autopilotTrackPose(u, anchorPose);
      const dx = anchorPose.x - x;
      const dy = anchorPose.y - y;
      const dz = anchorPose.z - z;
      const distance = dx * dx + dy * dy + dz * dz;
      if (distance < bestDistance) {
        bestDistance = distance;
        bestU = u;
      }
    }
    step /= 2;
  }
  return wrapRouteU(bestU);
}

/** Widest refinement step, metres, and the number of halvings. 128 m down to 1 m in eight passes. */
const ROUTE_REFINE_STEP_M = 128;
const ROUTE_REFINE_PASSES = 8;

/**
 * Refines the craft's own route coordinate from a nearby starting guess.
 *
 * The tour needs the arc length of the route point the craft is actually beside, because that is what
 * the lookahead is measured from. Advancing the carrier by the tangential component of the craft's
 * motion was measured to be wrong: a craft cutting the inside of a bend covers route arc faster than
 * its tangential step says, so the carrier fell up to 378 m behind, the effective lookahead stretched
 * by the same amount, and the cut widened to 231 m. Projecting instead keeps the reference under the
 * craft whatever it does.
 *
 * Bounded and pure: sixteen route samples at fixed step sizes, never moving backwards, so a tick's
 * work does not depend on how far the craft has strayed.
 */
export function refineRouteU(fromU: number, x: number, y: number, z: number): number {
  let bestU = fromU;
  autopilotTrackPose(bestU, anchorPose);
  let bestDistance = squaredTo(anchorPose, x, y, z);
  let step = ROUTE_REFINE_STEP_M;
  for (let pass = 0; pass < ROUTE_REFINE_PASSES; pass += 1) {
    for (let side = -1; side <= 1; side += 2) {
      const u = wrapRouteU(bestU + side * step);
      autopilotTrackPose(u, anchorPose);
      const distance = squaredTo(anchorPose, x, y, z);
      if (distance < bestDistance) {
        bestDistance = distance;
        bestU = u;
      }
    }
    step /= 2;
  }
  // The lap never rewinds: a deflection that pushes the craft back up the route holds the reference.
  let delta = bestU - fromU;
  delta -= CANYON_LOOP_LENGTH_M * Math.round(delta / CANYON_LOOP_LENGTH_M);
  return delta < 0 ? fromU : wrapRouteU(bestU);
}

function squaredTo(pose: TrackPose, x: number, y: number, z: number): number {
  const dx = pose.x - x;
  const dy = pose.y - y;
  const dz = pose.z - z;
  return dx * dx + dy * dy + dz * dz;
}

/**
 * The start pose. The default is the route's first point. A spawn replaces it with the spawn
 * position and heading, level, at the same cruise speed. Free flight is the only mode a spawn may use.
 */
function startPose(config: SkyriverSimConfig): Pick<TrackPose, 'x' | 'y' | 'z' | 'yaw' | 'pitch'> {
  autopilotTrackPose(0, carrierPose);
  if (config.spawn === undefined) return carrierPose;
  if (config.startMode !== 1) fail('SKYRIVER_SPAWN_MODE');
  // yawDeg is degrees. The state stores heading in turns, one turn being 360 degrees.
  return { x: config.spawn.x, y: config.spawn.y, z: config.spawn.z, yaw: config.spawn.yawDeg / 360, pitch: 0 };
}

export function createInitialState(config: SkyriverSimConfig): SkyriverState {
  const start = startPose(config);

  return Object.freeze({
    tick: 0,
    evasion: idlePlayerEvasion(),
    flight: Object.freeze({
      x: quantize(start.x),
      y: quantize(clamp(start.y, SKYRIVER_FLIGHT_BOUNDS.minY, SKYRIVER_FLIGHT_BOUNDS.maxY)),
      z: quantize(start.z),
      yaw: quantize(wrapSignedTurns(start.yaw)),
      pitch: quantize(clamp(start.pitch, -PITCH_LIMIT_TURNS, PITCH_LIMIT_TURNS)),
      speed: quantize(clamp(config.cruiseMps, SPEED_MIN_MPS, SPEED_MAX_MPS)),
      mode: config.startMode,
      routeU: 0,
      boostT: 0,
      freeWeight: config.startMode === 1 ? 1 : 0,
    }),
    camera: Object.freeze({ orbitYaw: 0, orbitPitch: 0 }),
    contactPath: Object.freeze([]) as readonly SkyriverContactPoint[],
    contactSnap: false,
    eventSeq: Object.freeze({ emitted: 0, recent: Object.freeze([]) as readonly SkyriverEvent[] }),
  });
}

/** Collects the tick's edge events, then folds them into the bounded tail in one pass. */
function appendEvents(
  previous: SkyriverEventSeq,
  tick: number,
  pending: readonly { readonly kind: SkyriverEventKind; readonly value: number }[],
): SkyriverEventSeq {
  if (pending.length === 0) return previous;

  const recent = [...previous.recent];
  let emitted = previous.emitted;
  for (const entry of pending) {
    recent.push(Object.freeze({ id: emitted, tick, kind: entry.kind, value: quantize(entry.value) }));
    emitted += 1;
  }
  // The tail is the bound that keeps checkpoint bytes flat over a ten-minute run.
  const tail = recent.length > MAX_EVENT_HISTORY ? recent.slice(recent.length - MAX_EVENT_HISTORY) : recent;
  return Object.freeze({ emitted, recent: Object.freeze(tail) as readonly SkyriverEvent[] });
}

/** The stable dedupe key the presentation layer feeds to DeterministicEventRecords (R2). */
export function skyriverEventDedupeKey(event: SkyriverEvent): string {
  return `skyriver:${event.kind}:${event.id}`;
}

interface ContactResolution {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
  readonly pitch: number;
  readonly speed: number;
  readonly shieldPulse: boolean;
  readonly path: readonly SkyriverContactPoint[];
  /** The tick cannot offer a safe swept polyline. See SkyriverState.contactSnap. */
  readonly snap: boolean;
}

/**
 * Integrates one tick of motion against the authoritative solid set.
 *
 * The craft advances along its forward vector; each swept step is tested as a sphere of
 * FLYER_COLLISION_RADIUS_M against the exact component shapes, and a contact deflects the forward
 * vector along the contacted surface and toward horizontal. Bounded to
 * MAX_COLLISION_ITERATIONS, so the work per tick is bounded whatever the geometry does.
 *
 * Every corner the craft turns at is recorded, because the renderer has to follow the same polyline:
 * a straight interpolation from the previous position to the resolved one would cut the corner and
 * pass through the very component that deflected it.
 */
function resolveFlightContact(
  startX: number,
  startY: number,
  startZ: number,
  initialForwardX: number,
  initialForwardY: number,
  initialForwardZ: number,
  initialYaw: number,
  initialPitch: number,
  initialSpeed: number,
  boostGain: number,
  solids: SkyriverSolidQuery,
  driftX = 0,
  driftY = 0,
  driftZ = 0,
  wasSnapped = false,
  hasPilotDemand = false,
): ContactResolution {
  let curX = startX;
  let curY = startY;
  let curZ = startZ;
  let fwdX = initialForwardX;
  let fwdY = initialForwardY;
  let fwdZ = initialForwardZ;
  let curYaw = initialYaw;
  let curPitch = initialPitch;
  let curSpeed = initialSpeed;
  let curDriftX = driftX;
  let curDriftY = driftY;
  let curDriftZ = driftZ;
  let remainingDt = DT;
  let shieldPulse = false;
  let snap = false;
  let hasPrevNormal = false;
  let prevNx = 0;
  let prevNy = 0;
  let prevNz = 0;
  const path: SkyriverContactPoint[] = [];

  for (let iter = 0; iter < MAX_COLLISION_ITERATIONS && remainingDt > 1e-6; iter += 1) {
    const hasDrift = curDriftX !== 0 || curDriftY !== 0 || curDriftZ !== 0;
    let moveDirX = fwdX;
    let moveDirY = fwdY;
    let moveDirZ = fwdZ;
    let stepDist: number;

    if (hasDrift) {
      const effSpeed = curSpeed * boostGain;
      const vx = fwdX * effSpeed + curDriftX;
      const vy = fwdY * effSpeed + curDriftY;
      const vz = fwdZ * effSpeed + curDriftZ;
      const motionSpeed = Math.sqrt(vx * vx + vy * vy + vz * vz);
      if (motionSpeed > 1e-9) {
        moveDirX = vx / motionSpeed;
        moveDirY = vy / motionSpeed;
        moveDirZ = vz / motionSpeed;
        stepDist = motionSpeed * remainingDt;
      } else {
        stepDist = 0;
      }
    } else {
      stepDist = curSpeed * boostGain * remainingDt;
    }

    const targetX = clamp(curX + moveDirX * stepDist, SKYRIVER_FLIGHT_BOUNDS.minX, SKYRIVER_FLIGHT_BOUNDS.maxX);
    const targetY = clamp(curY + moveDirY * stepDist, SKYRIVER_FLIGHT_BOUNDS.minY, SKYRIVER_FLIGHT_BOUNDS.maxY);
    const targetZ = clamp(curZ + moveDirZ * stepDist, SKYRIVER_FLIGHT_BOUNDS.minZ, SKYRIVER_FLIGHT_BOUNDS.maxZ);

    const hit = solids.sweep(curX, curY, curZ, targetX, targetY, targetZ, FLYER_COLLISION_RADIUS_M);
    if (hit === null) {
      curX = targetX;
      curY = targetY;
      curZ = targetZ;
      remainingDt = 0;
      break;
    }

    shieldPulse = true;

    // An overlapping start has fraction 0, so it is not a corner. Push the centre out and continue
    // from the cleared point. The motion from the overlapping point to the cleared point was never
    // swept, so this tick gives up its polyline and snaps instead.
    if (hit.interior) {
      snap = true;
      if (solids.resolve(curX, curY, curZ, FLYER_COLLISION_RADIUS_M, contactClearance)) {
        curX = contactClearance.x;
        curY = contactClearance.y;
        curZ = contactClearance.z;
      }
      // A bounded resolve can return while still wedged. Stop either way and let the caller check
      // the final gap.
      break;
    }

    curX = hit.x;
    curY = hit.y;
    curZ = hit.z;
    const normalX = hit.nx;
    const normalY = hit.ny;
    const normalZ = hit.nz;
    remainingDt *= (1 - hit.fraction);

    // A corner is recorded only when its t is representable and ordered. When it is not, the
    // polyline cannot continue: keep the safe prefix and stop here, or snap when there is no
    // prefix. Two spatially different corners can share one grid value, so an unrepresentable
    // corner is never dropped silently.
    const cornerT = quantize(clamp01(1 - remainingDt / DT));
    const previousT = path.length === 0 ? 0 : path[path.length - 1]!.t;
    const unrepresentable = !(cornerT > previousT) || cornerT > 1;
    if (unrepresentable) {
      const last = path[path.length - 1];
      if (last === undefined) snap = true;
      else {
        curX = last.x;
        curY = last.y;
        curZ = last.z;
      }
    } else path.push(Object.freeze({
      x: quantize(curX),
      y: quantize(curY),
      z: quantize(curZ),
      t: cornerT,
    }));

    // Project onto the surface. Blend with its horizontal tangent to reduce pitch.
    const dot = moveDirX * normalX + moveDirY * normalY + moveDirZ * normalZ;
    const incidence = clamp01(-dot);
    let tangentX = moveDirX - dot * normalX;
    let tangentY = moveDirY - dot * normalY;
    let tangentZ = moveDirZ - dot * normalZ;
    const tangentLength = Math.sqrt(tangentX * tangentX + tangentY * tangentY + tangentZ * tangentZ);
    const horizontalNormalLength = Math.sqrt(normalX * normalX + normalZ * normalZ);
    const horizontalMoveLength = Math.sqrt(moveDirX * moveDirX + moveDirZ * moveDirZ);
    let levelX = horizontalNormalLength > 1e-6
      ? normalZ / horizontalNormalLength
      : (horizontalMoveLength > 1e-6 ? moveDirX / horizontalMoveLength : 0);
    let levelZ = horizontalNormalLength > 1e-6
      ? -normalX / horizontalNormalLength
      : (horizontalMoveLength > 1e-6 ? moveDirZ / horizontalMoveLength : 1);
    if (tangentLength > 1e-6) {
      tangentX /= tangentLength;
      tangentY /= tangentLength;
      tangentZ /= tangentLength;
      if (levelX * tangentX + levelZ * tangentZ < 0) {
        levelX = -levelX;
        levelZ = -levelZ;
      }
    } else {
      // A head-on hit has no incoming tangent. The normal fixes the fallback direction.
      tangentX = levelX;
      tangentY = 0;
      tangentZ = levelZ;
    }
    // Multi-plane corner / ledge deflection: if sliding into a second plane, align along the 3D crease or outward bisector
    if (hasPrevNormal && levelX * prevNx + levelZ * prevNz < 0) {
      levelX = -levelX;
      levelZ = -levelZ;
    }
    fwdX = tangentX * (1 - CONTACT_SLIDE.horizontalShare) + levelX * CONTACT_SLIDE.horizontalShare;
    fwdY = tangentY * (1 - CONTACT_SLIDE.horizontalShare);
    fwdZ = tangentZ * (1 - CONTACT_SLIDE.horizontalShare) + levelZ * CONTACT_SLIDE.horizontalShare;
    const sustainEscape = wasSnapped || hasPilotDemand || initialSpeed < 120;
    const outwardBias = (unrepresentable && snap && sustainEscape) ? 0.028 : CONTACT_SLIDE.outwardShare;
    fwdX += normalX * outwardBias;
    fwdY += normalY * outwardBias;
    fwdZ += normalZ * outwardBias;
    if (hasPrevNormal && (fwdX * prevNx + fwdY * prevNy + fwdZ * prevNz) < 0.02) {
      const creaseX = prevNy * normalZ - prevNz * normalY;
      const creaseY = prevNz * normalX - prevNx * normalZ;
      const creaseZ = prevNx * normalY - prevNy * normalX;
      const creaseHoriz = Math.sqrt(creaseX * creaseX + creaseZ * creaseZ);
      if (creaseHoriz > 0.35) {
        const sign = (creaseX * fwdX + creaseY * fwdY + creaseZ * fwdZ) >= 0 ? 1 : -1;
        fwdX = (creaseX * sign) / creaseHoriz + (prevNx + normalX) * 0.08;
        fwdY = clamp((creaseY * sign) / creaseHoriz, -0.35, 0.35) + (prevNy + normalY) * 0.05;
        fwdZ = (creaseZ * sign) / creaseHoriz + (prevNz + normalZ) * 0.08;
      } else {
        fwdX = levelX * 0.72 + (prevNx + normalX) * 0.28;
        fwdY = (prevNy + normalY) * 0.12;
        fwdZ = levelZ * 0.72 + (prevNz + normalZ) * 0.28;
      }
    }
    prevNx = normalX;
    prevNy = normalY;
    prevNz = normalZ;
    hasPrevNormal = true;
    const length = Math.sqrt(fwdX * fwdX + fwdY * fwdY + fwdZ * fwdZ);
    if (length > 1e-6) {
      fwdX /= length;
      fwdY /= length;
      fwdZ /= length;
    } else {
      fwdX = 0;
      fwdY = 0;
      fwdZ = 1;
    }

    curYaw = wrapSignedTurns(skyMath.atan2(fwdX, fwdZ) / (2 * Math.PI));
    curPitch = clamp(
      skyMath.atan2(fwdY, Math.sqrt(fwdX * fwdX + fwdZ * fwdZ)) / (2 * Math.PI),
      -PITCH_LIMIT_TURNS,
      PITCH_LIMIT_TURNS,
    );

    // Stronger normal impacts remove more speed. Keep contact motion above zero unless hovering.
    const speedShare = CONTACT_SLIDE.grazingSpeedShare
      - (CONTACT_SLIDE.grazingSpeedShare - CONTACT_SLIDE.headOnSpeedShare) * incidence * incidence;
    const slideFloor = initialSpeed < CONTACT_SLIDE.minimumSpeedMps ? 0 : CONTACT_SLIDE.minimumSpeedMps;
    curSpeed = Math.max(slideFloor, curSpeed * speedShare);

    // Drop translation for remaining iterations of this tick.
    curDriftX = 0;
    curDriftY = 0;
    curDriftZ = 0;

    if (unrepresentable && (!snap || !sustainEscape)) break;
  }

  // A snapped tick is drawn at its own pose, so a partial polyline would never be walked.
  if (snap) path.length = 0;

  // The contract, checked here and not only in the codec: at most MAX_CONTACT_PATH corners, each
  // t on the state grid, strictly increasing, positive and at most 1.
  if (path.length > MAX_CONTACT_PATH) fail('SKYRIVER_STATE_INVALID: contact path overflow');
  for (let at = 0; at < path.length; at += 1) {
    const corner = path[at]!;
    const before = at === 0 ? 0 : path[at - 1]!.t;
    if (!(corner.t > before) || corner.t > 1) fail('SKYRIVER_STATE_INVALID: contact path order');
    if (quantize(corner.t) !== corner.t) fail('SKYRIVER_STATE_INVALID: contact path quantum');
  }

  return {
    x: curX,
    y: curY,
    z: curZ,
    yaw: curYaw,
    pitch: curPitch,
    speed: curSpeed,
    shieldPulse,
    path: Object.freeze(path) as readonly SkyriverContactPoint[],
    snap,
  };
}

/** Turns `from` toward `to` by at most `rate` turns, on the short arc. */
function turnToward(from: number, to: number, rate: number): number {
  const delta = wrapSignedTurns(to - from);
  return from + clamp(delta, -rate, rate);
}

/**
 * Advances one 30 Hz tick and returns a fresh frozen root.
 *
 * Slot 0 is the pilot: v1 is single-seat (the plan's non-goals exclude networked rooms), and
 * reading exactly one slot keeps "a mode toggle is consumed exactly once" unambiguous.
 */
export function advanceState(
  state: SkyriverState, inputs: readonly SkyriverInput[], config: SkyriverSimConfig,
): SkyriverState {
  return advanceStateCore(state, inputs, config, true);
}

function advanceStateCore(
  state: SkyriverState, inputs: readonly SkyriverInput[], config: SkyriverSimConfig, coordinateTraffic: boolean,
): SkyriverState {
  const input = inputs[0];
  if (input === undefined) fail('SKYRIVER_INPUT_MISSING');

  const tick = state.tick + 1;
  const acceptedFlight = state.flight;
  // The route controller follows the current nominal course while assist owns its offset.
  const flight = state.evasion.phase === 'idle' ? acceptedFlight : { ...acceptedFlight,
    x: acceptedFlight.x - state.evasion.x, y: acceptedFlight.y - state.evasion.y, z: acceptedFlight.z - state.evasion.z };
  const pending: { readonly kind: SkyriverEventKind; readonly value: number }[] = [];

  // Mode: the toggle is a per-tick pulse, so one tick flips the mode at most once.
  let mode: SkyriverMode = flight.mode;
  let routeU = flight.routeU;
  if (input.modeToggle) {
    mode = mode === 0 ? 1 : 0;
    if (mode === 0) {
      // Re-anchor the *carrier* onto the nearest stretch of the route. The craft does not move: it
      // steers to the carrier from wherever it is, which is what makes a free-to-tour join a real
      // collision-checked movement rather than a teleport or a visual sweep.
      routeU = nearestRouteU(flight.x, flight.y, flight.z);
    }
    pending.push({ kind: SKYRIVER_EVENT_MODE_CHANGE, value: mode });
  }

  // Boost: boostT is both the fuel clock and the edge latch, so no extra "was held" flag is needed.
  // In free flight, brake suppresses boost. Autopilot behavior does not change.
  const boostHeld = input.boost && !(mode === 1 && input.brake);
  let boostT: number;
  if (boostHeld) {
    boostT = Math.min(flight.boostT + DT, BOOST_HOLD_MAX_SECONDS);
    if (flight.boostT === 0) pending.push({ kind: SKYRIVER_EVENT_BOOST_START, value: flight.speed });
  } else {
    boostT = 0;
    if (flight.boostT > 0) pending.push({ kind: SKYRIVER_EVENT_BOOST_END, value: flight.boostT });
  }
  const boostGain = boostHeld && boostT > 0 ? skyriverBoostMultiplier(boostT) : 1;

  let yaw: number;
  let pitch: number;
  let targetSpeed: number;
  let orbitYaw = state.camera.orbitYaw;
  let orbitPitch = state.camera.orbitPitch;
  let freeWeight = flight.freeWeight;

  if (mode === 0) {
    // Tour: the craft pursues the route a lookahead ahead of the carrier. The carrier itself is
    // advanced at the end of the tick by how far the craft actually travelled *along* the route, not
    // by a clock.
    //
    // A clock-driven carrier was measured to be unstable: losing ground at one of the loop's 640 m
    // bends left a lag the craft could only close at 67 m/s, the lag fed the catch-up term, the extra
    // speed made the next bend harder, and two laps of neutral input reached 1.4 km of tracking error
    // and a shield contact. Tying the carrier to real progress removes the runaway by construction —
    // the target cannot leave without the craft — and keeps the lap time at the cruise rate whenever
    // the craft is actually flying it.
    // The reference is the route point the craft is beside, refined from last tick's value.
    routeU = refineRouteU(routeU, flight.x, flight.y, flight.z);
    autopilotTrackPose(routeU, carrierPose);
    const carrierCosPitch = cosTurns(carrierPose.pitch);
    tourTangent.x = sinTurns(carrierPose.yaw) * carrierCosPitch;
    tourTangent.y = sinTurns(carrierPose.pitch);
    tourTangent.z = cosTurns(carrierPose.yaw) * carrierCosPitch;
    const lookahead = clamp(flight.speed * TOUR_LOOKAHEAD_S, TOUR_LOOKAHEAD_MIN_M, TOUR_LOOKAHEAD_MAX_M);
    autopilotTrackPose(routeU + lookahead, aimPose);

    const aimX = aimPose.x - flight.x;
    const aimY = aimPose.y - flight.y;
    const aimZ = aimPose.z - flight.z;
    const desiredYaw = wrapSignedTurns(directionTurns(aimX, aimZ));
    const desiredPitch = clamp(
      directionTurns(aimY, Math.sqrt(aimX * aimX + aimZ * aimZ)),
      -PITCH_LIMIT_TURNS,
      PITCH_LIMIT_TURNS,
    );
    yaw = wrapSignedTurns(turnToward(flight.yaw, desiredYaw, TOUR_YAW_TURNS_PER_SECOND * DT));
    pitch = clamp(
      turnToward(flight.pitch, desiredPitch, TOUR_PITCH_TURNS_PER_SECOND * DT),
      -PITCH_LIMIT_TURNS,
      PITCH_LIMIT_TURNS,
    );

    // Cross-track error: how far the craft sits off the route, with the along-route separation (which
    // is the lookahead, by design) taken out.
    const offX = flight.x - carrierPose.x;
    const offY = flight.y - carrierPose.y;
    const offZ = flight.z - carrierPose.z;
    const along = offX * tourTangent.x + offY * tourTangent.y + offZ * tourTangent.z;
    const crossX = offX - along * tourTangent.x;
    const crossY = offY - along * tourTangent.y;
    const crossZ = offZ - along * tourTangent.z;
    const cross = Math.sqrt(crossX * crossX + crossY * crossY + crossZ * crossZ);
    const rejoin = Math.max(0, cross - TOUR_REJOIN_BAND_M);
    targetSpeed = clamp(config.cruiseMps + TOUR_CATCHUP_GAIN * rejoin, SPEED_MIN_MPS, SPEED_MAX_MPS);

    // The sticks orbit the chase camera instead of steering.
    orbitYaw = wrapSignedTurns(orbitYaw + input.yawRate * ORBIT_YAW_TURNS_PER_SECOND * DT);
    orbitPitch = clamp(
      orbitPitch + input.pitchRate * ORBIT_PITCH_TURNS_PER_SECOND * DT,
      -ORBIT_PITCH_LIMIT_TURNS,
      ORBIT_PITCH_LIMIT_TURNS,
    );
    freeWeight = clamp01(freeWeight - FREE_WEIGHT_RATE);
  } else {
    // Free flight: low-speed agility boosts turn authority at hover/approach speeds.
    const turnAgility = skyriverTurnAgilityAtSpeed(flight.speed);
    yaw = wrapSignedTurns(flight.yaw + input.yawRate * YAW_TURNS_PER_SECOND * turnAgility * DT);
    pitch = clamp(
      flight.pitch + input.pitchRate * PITCH_TURNS_PER_SECOND * turnAgility * DT,
      -PITCH_LIMIT_TURNS,
      PITCH_LIMIT_TURNS,
    );
    const hasTranslation = input.strafe !== 0 || input.lift !== 0;
    const isTurning = input.yawRate !== 0 || input.pitchRate !== 0;
    const hoverSettling = input.brake && (
      flight.speed < CONTACT_SLIDE.minimumSpeedMps
      || (!isTurning && flight.speed <= HOVER_SETTLE_ENTRY_SPEED_MPS)
      || (hasTranslation && flight.speed <= HOVER_VTOL_ENTRY_SPEED_MPS)
    );
    targetSpeed = input.brake
      ? (hoverSettling ? 0 : CONTACT_SLIDE.minimumSpeedMps)
      : SPEED_MIN_MPS + ((input.throttle + 1) / 2) * (SPEED_MAX_MPS - SPEED_MIN_MPS);
    orbitYaw = wrapSignedTurns(orbitYaw * ORBIT_DECAY);
    orbitPitch = orbitPitch * ORBIT_DECAY;
    freeWeight = clamp01(freeWeight + FREE_WEIGHT_RATE);
  }

  // Speed approaches its target; sustained brake settles cleanly into a 0 m/s VTOL hover.
  const hoverTarget = mode === 1 && input.brake && targetSpeed === 0;
  const speedRate = hoverTarget ? HOVER_SETTLE_LERP : SPEED_LERP;
  const rawSpeed = flight.speed + (targetSpeed - flight.speed) * speedRate;
  const speed = hoverTarget
    ? (rawSpeed < HOVER_SNAP_ZERO_MPS ? 0 : clamp(rawSpeed, 0, SPEED_MAX_MPS))
    : clamp(rawSpeed, CONTACT_SLIDE.minimumSpeedMps, SPEED_MAX_MPS);
  const effectiveSpeed = speed * boostGain;

  // Use the pinned angle profile for motion and for the stored contact heading.
  const cosPitch = skyMath.cos(pitch * 2 * Math.PI);
  const forwardX = skyMath.sin(yaw * 2 * Math.PI) * cosPitch;
  const forwardY = skyMath.sin(pitch * 2 * Math.PI);
  const forwardZ = skyMath.cos(yaw * 2 * Math.PI) * cosPitch;

  // Free flight translation velocity.
  let driftX = 0;
  let driftY = 0;
  let driftZ = 0;
  if (mode === 1) {
    if (input.strafe !== 0) {
      const cosYaw = skyMath.cos(yaw * 2 * Math.PI);
      const sinYaw = skyMath.sin(yaw * 2 * Math.PI);
      const strafeSpeed = input.strafe * TRANSLATION_SPEED_MPS;
      driftX = -cosYaw * strafeSpeed;
      driftZ = sinYaw * strafeSpeed;
    }
    if (input.lift !== 0) {
      driftY = input.lift * TRANSLATION_SPEED_MPS;
    }
  }

  // One integration law for both modes, always collision-checked against the authoritative set.
  const hasPilotDemand = mode === 1 && (
    input.yawRate !== 0 ||
    input.pitchRate !== 0 ||
    input.strafe !== 0 ||
    input.lift !== 0
  );
  if (coordinateTraffic && isCadenceTick(tick, EVASION_PLAN_CADENCE_TICKS)) {
    const predictionInput = { ...input, modeToggle: false };
    const predictionState: SkyriverState = { ...state, flight, evasion: idlePlayerEvasion() };
    projectNominalFlight(predictionState, predictionInput, config);
  }
  const evasion = coordinateTraffic ? config.evasionCoordinator.step(state.evasion, {
    tick, x: acceptedFlight.x, y: acceptedFlight.y, z: acceptedFlight.z,
    vx: forwardX * effectiveSpeed + driftX, vy: forwardY * effectiveSpeed + driftY, vz: forwardZ * effectiveSpeed + driftZ,
    manual: hasPilotDemand, solids: config.solids, forecast: config.trafficForecast,
    nominalPath: config.evasionPrediction,
  }) : state.evasion;
  const evasionDriftX = (evasion.x - state.evasion.x) / DT;
  const evasionDriftY = (evasion.y - state.evasion.y) / DT;
  const evasionDriftZ = (evasion.z - state.evasion.z) / DT;
  const contact = resolveFlightContact(
    acceptedFlight.x,
    acceptedFlight.y,
    acceptedFlight.z,
    forwardX,
    forwardY,
    forwardZ,
    yaw,
    pitch,
    speed,
    boostGain,
    config.solids,
    driftX + evasionDriftX,
    driftY + evasionDriftY,
    driftZ + evasionDriftZ,
    state.contactSnap,
    hasPilotDemand,
  );

  yaw = contact.yaw;
  pitch = contact.pitch;
  if (contact.shieldPulse) {
    pending.push({ kind: SKYRIVER_EVENT_SHIELD_PULSE, value: quantize(effectiveSpeed) });
  }


  let finalX = quantize(clamp(contact.x, SKYRIVER_FLIGHT_BOUNDS.minX, SKYRIVER_FLIGHT_BOUNDS.maxX));
  let finalY = quantize(clamp(contact.y, SKYRIVER_FLIGHT_BOUNDS.minY, SKYRIVER_FLIGHT_BOUNDS.maxY));
  let finalZ = quantize(clamp(contact.z, SKYRIVER_FLIGHT_BOUNDS.minZ, SKYRIVER_FLIGHT_BOUNDS.maxZ));

  // Post-quantization clearance: the 1e-6 snap can move the centre back inside a surface it had just
  // cleared, so the clearance is re-established *after* the snap and then re-quantized.
  let contactSnap = contact.snap;
  const cleared = clearanceScratch;
  if (config.solids.resolve(finalX, finalY, finalZ, FLYER_COLLISION_RADIUS_M, cleared)) {
    const movedX = quantize(clamp(cleared.x, SKYRIVER_FLIGHT_BOUNDS.minX, SKYRIVER_FLIGHT_BOUNDS.maxX));
    const movedY = quantize(clamp(cleared.y, SKYRIVER_FLIGHT_BOUNDS.minY, SKYRIVER_FLIGHT_BOUNDS.maxY));
    const movedZ = quantize(clamp(cleared.z, SKYRIVER_FLIGHT_BOUNDS.minZ, SKYRIVER_FLIGHT_BOUNDS.maxZ));
    // The push-out runs after the sweep, so the move itself is unchecked. A sweep from the
    // pre-resolve point reports interior whenever that point overlaps, which is the case that made
    // resolve move it, so a sweep cannot grade this move. Decide on the gap at each end and keep
    // whichever point is clear. Taking the moved point gives up the polyline, so the tick snaps.
    const preGap = config.solids.gap(finalX, finalY, finalZ);
    const movedGap = config.solids.gap(movedX, movedY, movedZ);
    if (preGap < FLYER_COLLISION_RADIUS_M) {
      if (!(movedGap >= FLYER_COLLISION_RADIUS_M)) fail('SKYRIVER_STATE_INVALID: flyer buried');
      finalX = movedX;
      finalY = movedY;
      finalZ = movedZ;
      contactSnap = true;
    } else if (movedGap >= FLYER_COLLISION_RADIUS_M) {
      finalX = movedX;
      finalY = movedY;
      finalZ = movedZ;
      contactSnap = true;
    }
  }

  // A snapped tick must end somewhere clear, or the frame would draw a buried flyer.
  if (contactSnap && !(config.solids.gap(finalX, finalY, finalZ) >= FLYER_COLLISION_RADIUS_M)) {
    fail('SKYRIVER_STATE_INVALID: flyer buried');
  }

  const nextFlight: SkyriverFlight = Object.freeze({
    x: finalX,
    y: finalY,
    z: finalZ,
    yaw: quantize(yaw),
    pitch: quantize(pitch),
    speed: quantize(contact.speed),
    mode,
    routeU: quantize(routeU),
    boostT: quantize(boostT),
    freeWeight: quantize(freeWeight),
  });

  const nextCamera: SkyriverCamera = Object.freeze({
    orbitYaw: quantize(orbitYaw),
    orbitPitch: quantize(orbitPitch),
  });

  if (contact.path.length > MAX_CONTACT_PATH) fail('SKYRIVER_STATE_INVALID: contact path overflow');

  return Object.freeze({
    tick,
    evasion,
    flight: nextFlight,
    // Structural sharing: an edge-free tick reuses the previous camera and event branches.
    camera: sameCamera(state.camera, nextCamera) ? state.camera : nextCamera,
    contactPath: contactSnap || contact.path.length === 0 ? EMPTY_CONTACT_PATH : contact.path,
    contactSnap,
    eventSeq: appendEvents(state.eventSeq, tick, pending),
  });
}

const EMPTY_CONTACT_PATH: readonly SkyriverContactPoint[] = Object.freeze([]);
const clearanceScratch = { x: 0, y: 0, z: 0 };
/** Separate scratch: the interior push-out runs inside the same tick as the end-of-tick one. */
const contactClearance = { x: 0, y: 0, z: 0 };

function sameCamera(left: SkyriverCamera, right: SkyriverCamera): boolean {
  return left.orbitYaw === right.orbitYaw && left.orbitPitch === right.orbitPitch;
}
