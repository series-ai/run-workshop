/**
 * @file runtime.ts — the Skyriver simulation as an installed Kinetix runtime.
 *
 * Follows the canonical immutable-state composition
 * (node_modules/@series-inc/rundot-syncplay/core/examples/compositions/immutable-counter-runtime.mjs):
 * module-level mutable reference to a frozen root, a fresh frozen root per tick, capture by
 * reference via capturedStateIsDetached, a binary serialize/hydrate codec, and projectState.
 *
 * Plan anchors (.plans/skyriver-syncplay-demo.html, .plans/open-city.html):
 *   Design "Runtime (P0 fix)" — build directly on createInstalledRuntimeAdapter; captureState returns
 *     the frozen root (capturedStateIsDetached → O(1) capture with structural sharing);
 *     serialize/hydrateState are a fixed-layout DataView codec with 1e-6 quantization and no JSON in
 *     the hot path; projectState emits a compact render projection. createDeterministicFrameRuntime
 *     is deliberately not used.
 *   R2 — input reaches the sim only through step(inputs); there is no side channel.
 *   R3 — free flight with mass invariant: shield event in encoder, decoder, projection.
 *   D2 — shield event kind accepted in codecs and presentation projection.
 *
 * API anchors (games/skyriver-demo/node_modules/@series-inc/rundot-syncplay):
 *   core/runtime.d.ts:169-174   — InstalledRuntimeAdapterBaseOptions { identity, sessionConfigBytes, step, decodeCommand? }.
 *   core/runtime.d.ts:216-225   — InstalledRuntimeAdapterLegacyCommonOptions { captureState, restoreState,
 *                                 frameOf, checksumBytes?, inspectState?, serializeState?, hydrateState?, projectState? }.
 *   core/runtime.d.ts:226-240   — capturedStateIsDetached lives on the legacy option union.
 *   core/runtime.d.ts:47-74     — KinetixRuntime, the ABI the session and runner consume.
 *
 * Two contracts from the adapter source shape this codec
 * (core/src/kinetix-runtime-adapter-utils.mjs):
 *   1. hydrateCheckpoint re-encodes the hydrated state and byte-compares it with the input
 *      (assertCanonicalStateBytes), so the codec must be exactly canonical.
 *   2. restoreSnapshot-then-resimulate must match the original run bit for bit, so the codec must be
 *      lossless rather than merely canonical. That is why every float in state already sits on the
 *      1e-6 grid (systems.ts quantize) instead of being rounded on the way out.
 */
import { createInstalledRuntimeAdapter } from '@series-inc/rundot-syncplay/core/runtime';
import { CANYON_LOOP_LENGTH_M } from '../render/canyonWarp';
import type { KinetixRuntimeIdentity } from '@series-inc/rundot-syncplay/core/runtime';

import {
  SKYRIVER_DETERMINISTIC_VERSION,
  decodeSkyriverSessionConfig,
} from './identity';
import { type SkyriverInput, decodeInput } from './input';
import { projectSkyriverState } from './presentation';
export { projectSkyriverState } from './presentation';
import {
  MAX_CONTACT_PATH,
  MAX_EVENT_HISTORY,
  SKYRIVER_EVENT_BOOST_END,
  SKYRIVER_EVENT_BOOST_START,
  SKYRIVER_EVENT_MODE_CHANGE,
  SKYRIVER_EVENT_SHIELD_PULSE,
  SKYRIVER_TICK_RATE,
  type SkyriverCamera,
  type SkyriverContactPoint,
  type SkyriverEvent,
  type SkyriverEventKind,
  type SkyriverFlight,
  type SkyriverMode,
  type SkyriverState,
  advanceState,
  createInitialState,
  createSkyriverSimConfig,
  isQuantized,
} from './systems';

/** 'SKYR'. A checkpoint from another game, or another codec revision, must not decode as Skyriver. */
const CHECKPOINT_MAGIC = 0x534b5952;
/**
 * v2: the flight state grew `routeU`, `freeWeight` and the bounded contact path, and an event's kind
 * went from a uint32 to a uint8.
 *
 * The byte budget is a hard ceiling of 1380 (the checkpoint-size invariant), and v1 spent all of it:
 * 20 header + 10 doubles + 64 events at 20 bytes each = 1380 exactly. An event kind only ever takes
 * one of four values, so three of its four bytes were always zero; dropping them frees 192 bytes at
 * a full event tail, which is what pays for the new floats:
 *
 *   header 20 + floats 23*8 = 184 + events 64*17 = 1088  ->  1292 bytes, 88 under the ceiling.
 */
const CHECKPOINT_VERSION = 2;

/** The hard checkpoint ceiling this codec is held under, bytes. */
export const SKYRIVER_CHECKPOINT_MAX_BYTES = 1380;

/**
 * Fixed header: magic, version, mode, event count, frame, total events emitted, contact-path length
 * and three reserved bytes.
 */
const HEADER_BYTES = 20;
const OFFSET_MAGIC = 0;
const OFFSET_VERSION = 4;
const OFFSET_MODE = 6;
const OFFSET_EVENT_COUNT = 7;
const OFFSET_FRAME = 8;
const OFFSET_EMITTED = 12;
const OFFSET_PATH_COUNT = 16;
/**
 * One fixed boolean byte, taken from the former reserved run: 0 or 1, nothing else.
 *
 * The header keeps its size, so every later offset and the buffer bound are unchanged. The two
 * bytes that are still reserved stay strictly zero.
 */
const OFFSET_CONTACT_SNAP = 17;
const OFFSET_RESERVED = 18;
const RESERVED_BYTES = 2;

/**
 * flight x,y,z,yaw,pitch,speed,routeU,boostT,freeWeight; camera orbitYaw,orbitPitch; then
 * MAX_CONTACT_PATH corners of x,y,z,t. The path slots are always present and always encoded, so the
 * layout is fixed and the canonical bytes for one state are unique: unused slots are exact zeros.
 */
const FLIGHT_FLOAT_COUNT = 9;
const CAMERA_FLOAT_COUNT = 2;
const PATH_FLOATS = 4;
const FLOAT_COUNT = FLIGHT_FLOAT_COUNT + CAMERA_FLOAT_COUNT + MAX_CONTACT_PATH * PATH_FLOATS;
const FLOAT_OFFSET = HEADER_BYTES;
const EVENT_OFFSET = FLOAT_OFFSET + FLOAT_COUNT * 8;
/** id and tick as uint32s, kind as a uint8, then the value as a double. */
const EVENT_BYTES = 17;

if (EVENT_OFFSET + MAX_EVENT_HISTORY * EVENT_BYTES > SKYRIVER_CHECKPOINT_MAX_BYTES) {
  throw new Error('SKYRIVER_CHECKPOINT_CEILING_EXCEEDED');
}

/** Big-endian throughout, matching the counter example's `view.setUint32(offset, value, false)`. */
const BIG_ENDIAN = false;

const UINT32_MAX = 0xffffffff;

export interface SkyriverProjection {
  readonly tick: number;
  readonly flight: SkyriverFlight;
  readonly camera: SkyriverCamera;
  /**
   * The corners this tick's motion turned at, oldest first; empty on a clear tick. The renderer
   * interpolates along it so a deflected tick is never drawn as a chord through the geometry.
   */
  readonly contactPath: readonly SkyriverContactPoint[];
  /**
   * True when this tick has no safe swept polyline, so the frame snaps to this tick's pose.
   * Canonical, not a presentation hint: it comes from the state and survives a restore.
   */
  readonly contactSnap: boolean;
  /** Present only on the tick the flight mode flipped. */
  readonly modeChanged?: boolean;
  /** Present only on a boost edge. */
  readonly boostEdge?: 'start' | 'end';
  /** Present only on a shield pulse contact deflection. */
  readonly shieldPulse?: boolean;
}

export interface SkyriverRuntimeOptions {
  readonly identity: KinetixRuntimeIdentity;
  readonly sessionConfigBytes: Uint8Array;
}

function fail(code: string): never {
  throw new Error(code);
}

function isUint32(value: number): boolean {
  return Number.isSafeInteger(value) && value >= 0 && value <= UINT32_MAX;
}

function isEventKind(value: number): value is SkyriverEventKind {
  return value === SKYRIVER_EVENT_MODE_CHANGE
    || value === SKYRIVER_EVENT_BOOST_START
    || value === SKYRIVER_EVENT_BOOST_END
    || value === SKYRIVER_EVENT_SHIELD_PULSE;
}

/**
 * Encodes a state to its canonical bytes.
 *
 * Every field is validated on the way out: a non-finite or off-grid float here is a simulation bug
 * that would otherwise surface as an unexplainable checksum mismatch on a peer.
 */
export function encodeSkyriverState(state: SkyriverState): Uint8Array {
  const { tick, flight, camera, eventSeq } = state;
  if (!isUint32(tick)) fail('SKYRIVER_STATE_INVALID: tick');
  if (flight.mode !== 0 && flight.mode !== 1) fail('SKYRIVER_STATE_INVALID: mode');
  if (!isUint32(eventSeq.emitted)) fail('SKYRIVER_STATE_INVALID: emitted');
  if (eventSeq.recent.length > MAX_EVENT_HISTORY) fail('SKYRIVER_STATE_INVALID: event history overflow');

  const path = state.contactPath;
  if (path.length > MAX_CONTACT_PATH) fail('SKYRIVER_STATE_INVALID: contact path overflow');
  if (typeof state.contactSnap !== 'boolean') fail('SKYRIVER_STATE_INVALID: contactSnap');
  // A snapped tick is drawn at its own pose, so it may not also carry a polyline.
  if (state.contactSnap && path.length !== 0) fail('SKYRIVER_STATE_INVALID: contactSnap path');
  if (flight.freeWeight < 0 || flight.freeWeight > 1) fail('SKYRIVER_STATE_INVALID: freeWeight');
  if (!(flight.routeU >= 0) || flight.routeU >= ROUTE_PERIOD_M) fail('SKYRIVER_STATE_INVALID: routeU');

  const floats: number[] = [
    flight.x,
    flight.y,
    flight.z,
    flight.yaw,
    flight.pitch,
    flight.speed,
    flight.routeU,
    flight.boostT,
    flight.freeWeight,
    camera.orbitYaw,
    camera.orbitPitch,
  ];
  for (let slot = 0; slot < MAX_CONTACT_PATH; slot += 1) {
    const corner = path[slot];
    if (corner === undefined) {
      floats.push(0, 0, 0, 0);
      continue;
    }
    // A corner must sit strictly inside the tick and after the one before it, or the renderer's walk
    // along the path would be ambiguous.
    const before = slot === 0 ? 0 : path[slot - 1]!.t;
    if (!(corner.t > before) || corner.t > 1) fail('SKYRIVER_STATE_INVALID: contact path order');
    floats.push(corner.x, corner.y, corner.z, corner.t);
  }
  if (floats.length !== FLOAT_COUNT) fail('SKYRIVER_STATE_INVALID: float count');
  for (const value of floats) {
    if (!isQuantized(value)) fail('SKYRIVER_STATE_INVALID: float is off the 1e-6 grid');
  }

  const bytes = new Uint8Array(EVENT_OFFSET + eventSeq.recent.length * EVENT_BYTES);
  const view = new DataView(bytes.buffer);
  view.setUint32(OFFSET_MAGIC, CHECKPOINT_MAGIC, BIG_ENDIAN);
  view.setUint16(OFFSET_VERSION, CHECKPOINT_VERSION, BIG_ENDIAN);
  view.setUint8(OFFSET_MODE, flight.mode);
  view.setUint8(OFFSET_EVENT_COUNT, eventSeq.recent.length);
  view.setUint32(OFFSET_FRAME, tick, BIG_ENDIAN);
  view.setUint32(OFFSET_EMITTED, eventSeq.emitted, BIG_ENDIAN);
  view.setUint8(OFFSET_PATH_COUNT, path.length);
  view.setUint8(OFFSET_CONTACT_SNAP, state.contactSnap ? 1 : 0);
  for (let byte = 0; byte < RESERVED_BYTES; byte += 1) view.setUint8(OFFSET_RESERVED + byte, 0);

  for (let index = 0; index < FLOAT_COUNT; index += 1) {
    view.setFloat64(FLOAT_OFFSET + index * 8, floats[index]!, BIG_ENDIAN);
  }

  for (let index = 0; index < eventSeq.recent.length; index += 1) {
    const event = eventSeq.recent[index]!;
    if (!isUint32(event.id) || !isUint32(event.tick)) fail('SKYRIVER_STATE_INVALID: event counter');
    if (!isEventKind(event.kind)) fail('SKYRIVER_STATE_INVALID: event kind');
    if (!isQuantized(event.value)) fail('SKYRIVER_STATE_INVALID: event value');
    const base = EVENT_OFFSET + index * EVENT_BYTES;
    view.setUint32(base, event.id, BIG_ENDIAN);
    view.setUint32(base + 4, event.tick, BIG_ENDIAN);
    view.setUint8(base + 8, event.kind);
    view.setFloat64(base + 9, event.value, BIG_ENDIAN);
  }

  return bytes;
}

/**
 * Decodes canonical bytes back to a frozen state.
 *
 * Rejects a wrong magic, a wrong codec version, a frame that disagrees with the caller, a truncated
 * or misaligned buffer, a non-zero reserved byte, a contact-snap byte that is not 0 or 1, and any
 * float that is not on the state grid.
 */
export function decodeSkyriverState(frame: number, bytes: Uint8Array): SkyriverState {
  if (bytes.byteLength < EVENT_OFFSET || (bytes.byteLength - EVENT_OFFSET) % EVENT_BYTES !== 0) {
    fail('SKYRIVER_CHECKPOINT_INVALID: length');
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint32(OFFSET_MAGIC, BIG_ENDIAN) !== CHECKPOINT_MAGIC) {
    fail('SKYRIVER_CHECKPOINT_INVALID: magic');
  }
  if (view.getUint16(OFFSET_VERSION, BIG_ENDIAN) !== CHECKPOINT_VERSION) {
    fail('SKYRIVER_CHECKPOINT_INVALID: version');
  }
  for (let byte = 0; byte < RESERVED_BYTES; byte += 1) {
    if (view.getUint8(OFFSET_RESERVED + byte) !== 0) fail('SKYRIVER_CHECKPOINT_INVALID: reserved');
  }

  const encodedFrame = view.getUint32(OFFSET_FRAME, BIG_ENDIAN);
  if (!isUint32(frame) || encodedFrame !== frame) fail('SKYRIVER_CHECKPOINT_FRAME_MISMATCH');

  const mode = view.getUint8(OFFSET_MODE);
  if (mode !== 0 && mode !== 1) fail('SKYRIVER_CHECKPOINT_INVALID: mode');
  const pathCount = view.getUint8(OFFSET_PATH_COUNT);
  if (pathCount > MAX_CONTACT_PATH) fail('SKYRIVER_CHECKPOINT_INVALID: contact path count');
  const eventCount = view.getUint8(OFFSET_EVENT_COUNT);
  if (eventCount > MAX_EVENT_HISTORY
    || eventCount !== (bytes.byteLength - EVENT_OFFSET) / EVENT_BYTES) {
    fail('SKYRIVER_CHECKPOINT_INVALID: event count');
  }

  const floats: number[] = [];
  for (let index = 0; index < FLOAT_COUNT; index += 1) {
    const value = view.getFloat64(FLOAT_OFFSET + index * 8, BIG_ENDIAN);
    if (!isQuantized(value)) fail('SKYRIVER_CHECKPOINT_INVALID: float is off the 1e-6 grid');
    floats.push(value);
  }

  const recent: SkyriverEvent[] = [];
  for (let index = 0; index < eventCount; index += 1) {
    const base = EVENT_OFFSET + index * EVENT_BYTES;
    const kind = view.getUint8(base + 8);
    if (!isEventKind(kind)) fail('SKYRIVER_CHECKPOINT_INVALID: event kind');
    const value = view.getFloat64(base + 9, BIG_ENDIAN);
    if (!isQuantized(value)) fail('SKYRIVER_CHECKPOINT_INVALID: event value');
    recent.push(Object.freeze({
      id: view.getUint32(base, BIG_ENDIAN),
      tick: view.getUint32(base + 4, BIG_ENDIAN),
      kind,
      value,
    }));
  }

  const freeWeight = floats[8]!;
  const routeU = floats[6]!;
  if (freeWeight < 0 || freeWeight > 1) fail('SKYRIVER_CHECKPOINT_INVALID: freeWeight');
  if (!(routeU >= 0) || routeU >= ROUTE_PERIOD_M) fail('SKYRIVER_CHECKPOINT_INVALID: routeU');

  const flight: SkyriverFlight = Object.freeze({
    x: floats[0]!,
    y: floats[1]!,
    z: floats[2]!,
    yaw: floats[3]!,
    pitch: floats[4]!,
    speed: floats[5]!,
    mode: mode as SkyriverMode,
    routeU,
    boostT: floats[7]!,
    freeWeight,
  });

  // The path slots are fixed-width, so a declared length shorter than MAX_CONTACT_PATH requires its
  // unused slots to be exact zeros; otherwise two different byte strings would decode to one state
  // and the adapter's canonical re-encode check would fail.
  const pathBase = FLIGHT_FLOAT_COUNT + CAMERA_FLOAT_COUNT;
  const contactPath: SkyriverContactPoint[] = [];
  for (let slot = 0; slot < MAX_CONTACT_PATH; slot += 1) {
    const base = pathBase + slot * PATH_FLOATS;
    const x = floats[base]!;
    const y = floats[base + 1]!;
    const z = floats[base + 2]!;
    const t = floats[base + 3]!;
    if (slot >= pathCount) {
      if (x !== 0 || y !== 0 || z !== 0 || t !== 0) fail('SKYRIVER_CHECKPOINT_INVALID: contact path slot');
      continue;
    }
    const before = slot === 0 ? 0 : contactPath[slot - 1]!.t;
    if (!(t > before) || t > 1) fail('SKYRIVER_CHECKPOINT_INVALID: contact path order');
    contactPath.push(Object.freeze({ x, y, z, t }));
  }

  const snapByte = view.getUint8(OFFSET_CONTACT_SNAP);
  if (snapByte !== 0 && snapByte !== 1) fail('SKYRIVER_CHECKPOINT_INVALID: contactSnap');
  const contactSnap = snapByte === 1;
  if (contactSnap && contactPath.length !== 0) fail('SKYRIVER_CHECKPOINT_INVALID: contactSnap path');

  return Object.freeze({
    tick: encodedFrame,
    flight,
    camera: Object.freeze({ orbitYaw: floats[9]!, orbitPitch: floats[10]! }),
    contactPath: Object.freeze(contactPath) as readonly SkyriverContactPoint[],
    contactSnap,
    eventSeq: Object.freeze({
      emitted: view.getUint32(OFFSET_EMITTED, BIG_ENDIAN),
      recent: Object.freeze(recent) as readonly SkyriverEvent[],
    }),
  });
}

/** Use the same route period as the simulation. */
const ROUTE_PERIOD_M = CANYON_LOOP_LENGTH_M;

/**
 * The checksum preimage: exactly the canonical checkpoint bytes.
 *
 * Using one encoding for both is what makes "serialize → hydrate preserves the checksum" a property
 * of the codec rather than a coincidence of two encoders agreeing.
 */
export function skyriverChecksumBytes(state: SkyriverState): Uint8Array {
  return encodeSkyriverState(state);
}

/**
 * Builds the Skyriver runtime for one session.
 *
 * The seed and start mode come from the session config bytes, so a replay or a peer rebuilds exactly
 * the same world from the same bytes.
 */
export function createSkyriverRuntime({ identity, sessionConfigBytes }: SkyriverRuntimeOptions) {
  // Own the bytes: the caller may reuse its buffer (the counter example copies for the same reason).
  const ownedConfigBytes = new Uint8Array(sessionConfigBytes);
  const sessionConfig = decodeSkyriverSessionConfig(ownedConfigBytes);

  if (identity.tickRate !== SKYRIVER_TICK_RATE) fail('SKYRIVER_IDENTITY_TICK_RATE_MISMATCH');
  if (identity.deterministicVersion !== SKYRIVER_DETERMINISTIC_VERSION) {
    fail('SKYRIVER_IDENTITY_VERSION_MISMATCH');
  }

  const simConfig = createSkyriverSimConfig(sessionConfig.seed, sessionConfig.startMode);
  let state = createInitialState(simConfig);

  return createInstalledRuntimeAdapter<SkyriverState, SkyriverInput, never, SkyriverProjection>({
    identity,
    sessionConfigBytes: ownedConfigBytes,
    captureState: () => state,
    restoreState: (restored) => { state = restored; },
    frameOf: (captured) => captured.tick,
    step: (inputs, commands) => {
      // The adapter rejects commands when decodeCommand is absent; this keeps the reason local.
      if (commands.length !== 0) fail('SKYRIVER_COMMANDS_UNSUPPORTED');
      state = advanceState(state, inputs.map((input) => decodeInput(input)), simConfig);
    },
    // Each tick produces a fresh frozen root, so a capture is retained by reference: O(1) capture
    // and the structural sharing a delta renderer depends on.
    capturedStateIsDetached: true,
    checksumBytes: skyriverChecksumBytes,
    serializeState: encodeSkyriverState,
    hydrateState: decodeSkyriverState,
    projectState: projectSkyriverState,
  });
}
