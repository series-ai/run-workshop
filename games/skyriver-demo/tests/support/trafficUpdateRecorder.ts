/**
 * @file trafficUpdateRecorder.ts — equivalence recorder for the traffic `update` (task T9a).
 *
 * It builds the traffic swarm the way the game does for seed 424242 (no GPU), drives `update`
 * with a fixed script of three camera paths and two quality steps, and hashes every output after
 * each frame. Hashes cover the raw bytes of every typed array on the traffic meshes, the mesh
 * draw state, the material uniforms and user data, and the public evidence values.
 *
 * The digests are compared with tests/fixtures/traffic-update-equivalence.json. That fixture is
 * recorded once, before any optimization, and is never regenerated afterwards.
 *
 * Sources of the values used here (T8n):
 *   - Options: src/main.ts skyriverAppTrafficOptions(seed), the game's own function.
 *   - Quality steps 'high' and 'low': src/main.ts SKYRIVER_QUALITY_STEPS, through trafficQualityForStep,
 *     the function the game uses. The quality carries the step's tour count (tourImpostors).
 *     Before T8n the values were copied here, without tourImpostors, so the Low step drew no tour rows.
 *
 * Each run also records the rows the step targets at the last frame (stats().impostorRows). These
 * values are not part of the digests. The equivalence test checks them against the step table.
 */
import * as THREE from 'three';
import { createHash } from 'node:crypto';
import {
  createSkyriverTraffic,
  type SkyriverTraffic,
} from '../../src/render/traffic';
import {
  SKYRIVER_QUALITY_STEPS,
  skyriverAppTrafficOptions,
  trafficQualityForStep,
  type SkyriverQualityStepSpec,
} from '../../src/main';
import type { SkyriverTrafficOptions, TrafficQuality, TrafficTime } from '../../src/render/trafficTypes';
import { TRAFFIC_WEB_SOURCE_COUNT } from '../../src/render/trafficWebs';
import {
  advanceState,
  createInitialState,
  createSkyriverSimConfig,
  type SkyriverSimConfig,
  type SkyriverState,
} from '../../src/sim/systems';
import { SKYRIVER_NEUTRAL_INPUT, type SkyriverInput } from '../../src/sim/input';
import { interpolatePlayerEvasion } from '../../src/sim/playerEvasion';

export const TRAFFIC_EQUIVALENCE_SEED = 424242;
export const TRAFFIC_EQUIVALENCE_FRAMES = 240;
export const TRAFFIC_EQUIVALENCE_DT_S = 1 / 60;
export const TRAFFIC_EQUIVALENCE_FIXTURE_SCHEMA = 'skyriver.traffic-update-equivalence.v1';

/** Sim tick rate, as in src/render/trafficTypes.ts. */
const TICK_HZ = 30;
/** Car ids below this value are CPU cars: maxCarCount, which is the High car count. */
const HIGH_CARS = 2400;
const EVIDENCE_INDEPENDENT_STRIDE = 50;
const EVIDENCE_INDEPENDENT_MARGIN = 20000;

export type EquivalencePathId = 'avenue-tour' | 'freefly-urban' | 'teleport-rewind';
export type EquivalenceQualityId = 'high-step' | 'low-step';

export const EQUIVALENCE_PATH_IDS: readonly EquivalencePathId[] = ['avenue-tour', 'freefly-urban', 'teleport-rewind'];
export const EQUIVALENCE_QUALITY_IDS: readonly EquivalenceQualityId[] = ['high-step', 'low-step'];

interface EquivalencePathSpec {
  readonly startMode: 'autopilot' | 'freefly';
  /** Render time of a frame, in seconds. */
  readonly timeS: (frame: number) => number;
  /** Player x offset in metres. A non-zero value is a teleport of the player, camera and anchor. */
  readonly teleportXM: (frame: number) => number;
  /** Held player input for the sim step that ends at `tick`. */
  readonly input: (tick: number) => SkyriverInput;
}

const FREEFLY_INPUT = (tick: number): SkyriverInput => ({
  ...SKYRIVER_NEUTRAL_INPUT,
  throttle: 0.5,
  yawRate: 0.3 * Math.sin(tick / 60),
  pitchRate: 0.1 * Math.cos(tick / 45),
  strafe: 0.2 * Math.sin(tick / 90),
  lift: 0.1 * Math.cos(tick / 70),
});

const PATHS: Record<EquivalencePathId, EquivalencePathSpec> = {
  'avenue-tour': {
    startMode: 'autopilot',
    timeS: frame => 10 + frame / 60,
    teleportXM: () => 0,
    input: () => SKYRIVER_NEUTRAL_INPUT,
  },
  'freefly-urban': {
    startMode: 'freefly',
    timeS: frame => 2 + frame / 60,
    teleportXM: () => 0,
    input: FREEFLY_INPUT,
  },
  'teleport-rewind': {
    startMode: 'autopilot',
    // Frames 0 to 119 run forward. Frame 120 steps back by 0.5 s. Then time runs forward again.
    timeS: frame => (frame < 120 ? 10 + frame / 60 : 11.5 + (frame - 120) / 60),
    // The player, camera and anchor jump by 2500 m from frame 80 to frame 119.
    teleportXM: frame => (frame >= 80 && frame < 120 ? 2500 : 0),
    input: () => SKYRIVER_NEUTRAL_INPUT,
  },
};

/** The step of SKYRIVER_QUALITY_STEPS that each quality id records. */
const QUALITY_STEP_ID: Readonly<Record<EquivalenceQualityId, SkyriverQualityStepSpec['id']>> = {
  'high-step': 'high',
  'low-step': 'low',
};

/** The production step table entry of a quality id. Throws when the table has no such step. */
export function equivalenceStepOf(id: EquivalenceQualityId): SkyriverQualityStepSpec {
  const step = SKYRIVER_QUALITY_STEPS.find(candidate => candidate.id === QUALITY_STEP_ID[id]);
  if (step === undefined) throw new Error(`TRAFFIC_RECORDER_STEP_MISSING: ${id}`);
  return step;
}

/** Rows the step targets at the last frame: web and tour rows, from stats().impostorRows. */
export interface TrafficUpdatePresentRows {
  readonly web: number;
  readonly tour: number;
}

export interface TrafficUpdateRunRecord {
  readonly path: EquivalencePathId;
  readonly quality: EquivalenceQualityId;
  readonly frameDigests: readonly string[];
  readonly runDigest: string;
  /** Not part of the digests. Read by the equivalence test against the step table. */
  readonly presentAtEnd: TrafficUpdatePresentRows;
}

export interface TrafficUpdateFixture {
  readonly schema: typeof TRAFFIC_EQUIVALENCE_FIXTURE_SCHEMA;
  readonly seed: number;
  readonly frames: number;
  readonly dtS: number;
  /** The label of the code that was recorded. The writer takes it from --commit. */
  readonly recordedFromCommit: string;
  /** Free text from the writer's --note flag. */
  readonly note: string;
  readonly runs: readonly TrafficUpdateRunRecord[];
}

/* ---------------------------------------------------------------------------------------------
 * Hashing. Every value is written with a type tag, so two values of different types cannot
 * produce the same bytes. Numbers are hashed as their 64-bit IEEE pattern, so -0 and NaN payloads
 * are distinct.
 * -------------------------------------------------------------------------------------------*/

const MAX_DEPTH = 24;
const numberScratch = new Float64Array(1);
const numberScratchBytes = new Uint8Array(numberScratch.buffer);

/**
 * SHA-256 with a byte buffer in front of it. The digest is the hash of the same byte stream that
 * createHash().update() would receive, in the same order. Only the number of native calls differs.
 */
class DigestSink {
  private readonly hash = createHash('sha256');
  private readonly buffer = new Uint8Array(1 << 16);
  private readonly encoder = new TextEncoder();
  private used = 0;

  private flush(): void {
    if (this.used > 0) this.hash.update(this.buffer.subarray(0, this.used));
    this.used = 0;
  }

  update(data: string | Uint8Array): void {
    const bytes = typeof data === 'string' ? this.encoder.encode(data) : data;
    if (bytes.length > this.buffer.length - this.used) {
      this.flush();
      if (bytes.length > this.buffer.length) {
        this.hash.update(bytes);
        return;
      }
    }
    this.buffer.set(bytes, this.used);
    this.used += bytes.length;
  }

  digest(encoding: 'hex'): string {
    this.flush();
    return this.hash.digest(encoding);
  }
}

function hashTag(h: DigestSink, tag: string): void {
  h.update(`${tag}|`);
}

function hashString(h: DigestSink, value: string): void {
  h.update(`s${value.length}:`);
  h.update(value);
}

function hashNumber(h: DigestSink, value: number): void {
  numberScratch[0] = value;
  h.update('n');
  h.update(numberScratchBytes);
}

function hashBytes(h: DigestSink, view: ArrayBufferView): void {
  hashTag(h, `bytes:${view.constructor.name}:${view.byteLength}`);
  h.update(new Uint8Array(view.buffer, view.byteOffset, view.byteLength));
}

function hashValue(h: DigestSink, value: unknown, depth: number): void {
  if (depth > MAX_DEPTH) throw new Error('TRAFFIC_RECORDER_DEPTH_EXCEEDED');
  if (value === null) { hashTag(h, 'null'); return; }
  if (value === undefined) { hashTag(h, 'undef'); return; }
  switch (typeof value) {
    case 'boolean': hashTag(h, value ? 'true' : 'false'); return;
    case 'number': hashNumber(h, value); return;
    case 'string': hashString(h, value); return;
    case 'function': hashTag(h, 'fn'); return;
    case 'bigint': throw new Error('TRAFFIC_RECORDER_BIGINT_UNSUPPORTED');
    case 'symbol': throw new Error('TRAFFIC_RECORDER_SYMBOL_UNSUPPORTED');
    case 'object': break;
  }
  if (ArrayBuffer.isView(value)) { hashBytes(h, value); return; }
  if (Array.isArray(value)) {
    hashTag(h, `arr:${value.length}`);
    for (const item of value) hashValue(h, item, depth + 1);
    return;
  }
  if (value instanceof THREE.Texture) {
    hashTag(h, 'texture');
    const image: unknown = value.image;
    if (typeof image === 'object' && image !== null && 'data' in image) {
      const data = (image as { readonly data: unknown }).data;
      if (ArrayBuffer.isView(data)) hashBytes(h, data);
    }
    return;
  }
  const record = value as Readonly<Record<string, unknown>>;
  const keys = Object.keys(record).sort();
  hashTag(h, `obj:${keys.length}`);
  for (const key of keys) {
    hashString(h, key);
    hashValue(h, record[key], depth + 1);
  }
}

/**
 * The route certificate is built once, when the impostor geometry is created. update() never
 * writes it. It holds about 81,000 objects, so it is hashed on the first and last frames only.
 */
const STATIC_ROUTE_CERTIFICATE_KEY = 'trafficRouteCertificate';

function hashUserData(h: DigestSink, userData: Readonly<Record<string, unknown>>, includeStatic: boolean): void {
  const keys = Object.keys(userData).sort();
  hashTag(h, `userData:${keys.length}`);
  for (const key of keys) {
    hashString(h, key);
    if (key === STATIC_ROUTE_CERTIFICATE_KEY && !includeStatic) {
      hashTag(h, 'static-skipped');
      continue;
    }
    hashValue(h, userData[key], 0);
  }
}

function hashGeometry(h: DigestSink, geometry: THREE.BufferGeometry, includeStatic: boolean): void {
  hashTag(h, 'geometry');
  hashValue(h, { start: geometry.drawRange.start, count: geometry.drawRange.count }, 0);
  hashUserData(h, geometry.userData, includeStatic);
  const names = Object.keys(geometry.attributes).sort();
  hashTag(h, `attrs:${names.length}`);
  for (const name of names) {
    const attribute = geometry.attributes[name];
    if (attribute === undefined) throw new Error('TRAFFIC_RECORDER_ATTRIBUTE_MISSING');
    hashString(h, name);
    hashValue(h, { itemSize: attribute.itemSize, normalized: attribute.normalized, count: attribute.count }, 0);
    hashValue(h, attribute instanceof THREE.BufferAttribute ? attribute.updateRanges : null, 0);
    hashBytes(h, attribute.array);
  }
  if (geometry.index !== null) {
    hashTag(h, 'index');
    hashBytes(h, geometry.index.array);
  }
}

function hashMaterial(h: DigestSink, material: THREE.Material): void {
  hashTag(h, `material:${material.type}`);
  hashValue(h, material.visible, 0);
  hashValue(h, material.opacity, 0);
  hashValue(h, material.userData, 0);
  if (material instanceof THREE.ShaderMaterial) hashValue(h, material.uniforms, 0);
}

function hashObject(h: DigestSink, object: THREE.Object3D, includeStatic: boolean): void {
  hashTag(h, `object:${object.type}`);
  hashString(h, object.name);
  hashValue(h, object.visible, 0);
  hashValue(h, object.matrix.elements, 0);
  hashValue(h, object.userData, 0);
  if (object instanceof THREE.InstancedMesh) {
    hashValue(h, object.count, 0);
    hashBytes(h, object.instanceMatrix.array);
    if (object.instanceColor !== null) hashBytes(h, object.instanceColor.array);
  }
  if (object instanceof THREE.Mesh || object instanceof THREE.Points || object instanceof THREE.LineSegments) {
    hashGeometry(h, object.geometry, includeStatic);
    const material: unknown = object.material;
    if (Array.isArray(material)) {
      for (const item of material) if (item instanceof THREE.Material) hashMaterial(h, item);
    } else if (material instanceof THREE.Material) {
      hashMaterial(h, material);
    }
  }
}

function hashTraffic(h: DigestSink, traffic: SkyriverTraffic, includeStatic: boolean): void {
  hashTag(h, `objects:${traffic.objects.length}`);
  for (const object of traffic.objects) hashObject(h, object, includeStatic);
  hashValue(h, traffic.stats(), 0);
  hashValue(h, traffic.nearestPassBy(), 0);
  hashValue(h, traffic.interactionStats(), 0);
}

function hashEvidence(h: DigestSink, traffic: SkyriverTraffic, frame: number, cpuCount: number): void {
  // Every CPU car, then a rotating subset of the independent sources. carEvidence can materialize
  // lazy state, so the order and the subset are fixed by the frame index.
  hashTag(h, 'evidence:cpu');
  for (let id = 0; id < cpuCount; id += 1) hashValue(h, traffic.carEvidence(id), 0);
  hashTag(h, 'evidence:independent');
  const end = cpuCount + TRAFFIC_WEB_SOURCE_COUNT + EVIDENCE_INDEPENDENT_MARGIN;
  for (let id = cpuCount + (frame % EVIDENCE_INDEPENDENT_STRIDE); id < end; id += EVIDENCE_INDEPENDENT_STRIDE) {
    hashValue(h, traffic.carEvidence(id), 0);
  }
}

/* ---------------------------------------------------------------------------------------------
 * Recording.
 * -------------------------------------------------------------------------------------------*/

function lerp(a: number, b: number, alpha: number): number {
  return a + (b - a) * alpha;
}

function simulateStates(config: SkyriverSimConfig, spec: EquivalencePathSpec, lastTick: number): readonly SkyriverState[] {
  const first = createInitialState(config);
  if (first.tick !== 0) throw new Error('TRAFFIC_RECORDER_INITIAL_TICK_NOT_ZERO');
  const states: SkyriverState[] = [first];
  for (let tick = 1; tick <= lastTick; tick += 1) {
    const previous = states[tick - 1];
    if (previous === undefined) throw new Error('TRAFFIC_RECORDER_STATE_MISSING');
    const next = advanceState(previous, [spec.input(tick)], config);
    if (next.tick !== tick) throw new Error('TRAFFIC_RECORDER_TICK_MISMATCH');
    states.push(next);
  }
  return states;
}

/** The quality the game sets for a step: trafficQualityForStep of the production table entry. */
function trafficQualityOf(id: EquivalenceQualityId): TrafficQuality {
  return trafficQualityForStep(equivalenceStepOf(id));
}

function createGameTraffic(seed: number): SkyriverTraffic {
  // The options of the game, from src/main.ts. The quality step is set after creation, as in the game.
  const options = skyriverAppTrafficOptions(seed) as SkyriverTrafficOptions;
  if (options.maxCarCount !== HIGH_CARS) throw new Error('TRAFFIC_RECORDER_HIGH_CAR_COUNT_DRIFT');
  if (options.cityWebCount !== TRAFFIC_WEB_SOURCE_COUNT) throw new Error('TRAFFIC_RECORDER_CITY_WEB_DRIFT');
  return createSkyriverTraffic(options);
}

/** Runs one path at one quality and returns the digest of every frame. */
export function recordTrafficUpdateRun(pathId: EquivalencePathId, qualityId: EquivalenceQualityId): TrafficUpdateRunRecord {
  const spec = PATHS[pathId];
  const config = createSkyriverSimConfig(TRAFFIC_EQUIVALENCE_SEED, spec.startMode);
  let lastTimeS = 0;
  for (let frame = 0; frame < TRAFFIC_EQUIVALENCE_FRAMES; frame += 1) lastTimeS = Math.max(lastTimeS, spec.timeS(frame));
  const lastTick = Math.floor(lastTimeS * TICK_HZ) + 2;
  const states = simulateStates(config, spec, lastTick);

  const traffic = createGameTraffic(TRAFFIC_EQUIVALENCE_SEED);
  traffic.setQuality(trafficQualityOf(qualityId));
  const cpuCount = HIGH_CARS;
  const camera = new THREE.PerspectiveCamera(68, 16 / 9, 1, 14000);
  const frameDigests: string[] = [];
  let presentAtEnd: TrafficUpdatePresentRows | null = null;
  try {
    for (let frame = 0; frame < TRAFFIC_EQUIVALENCE_FRAMES; frame += 1) {
      const timeS = spec.timeS(frame);
      const tickF = timeS * TICK_HZ;
      const tick = Math.floor(tickF);
      const alpha = tickF - tick;
      const a = states[tick];
      const b = states[tick + 1];
      if (a === undefined || b === undefined) throw new Error('TRAFFIC_RECORDER_STATE_OUT_OF_RANGE');

      const teleport = spec.teleportXM(frame);
      const dyaw0 = b.flight.yaw - a.flight.yaw;
      const yaw = a.flight.yaw + alpha * (dyaw0 - Math.round(dyaw0));
      const fx = lerp(a.flight.x, b.flight.x, alpha) + teleport;
      const fy = lerp(a.flight.y, b.flight.y, alpha);
      const fz = lerp(a.flight.z, b.flight.z, alpha);
      const speed = lerp(a.flight.speed, b.flight.speed, alpha);
      const vx = (b.flight.x - a.flight.x) * TICK_HZ;
      const vy = (b.flight.y - a.flight.y) * TICK_HZ;
      const vz = (b.flight.z - a.flight.z) * TICK_HZ;
      const evasion = interpolatePlayerEvasion(a.evasion, b.evasion, alpha);

      traffic.setAnchor(fx, fy, fz, yaw, speed);
      traffic.setPlayerMotion({
        timeS,
        position: { x: fx, y: fy, z: fz },
        velocity: { x: vx, y: vy, z: vz },
        radiusM: 14,
      });
      traffic.setEvasion(evasion, config.trafficForecast, timeS);

      const headingX = Math.sin(2 * Math.PI * yaw);
      const headingZ = Math.cos(2 * Math.PI * yaw);
      camera.position.set(fx - headingX * 120, fy + 25, fz - headingZ * 120);
      camera.lookAt(fx, fy, fz);
      camera.updateProjectionMatrix();
      camera.updateMatrixWorld(true);
      const projection = camera.projectionMatrix.elements;
      traffic.setPixelAngle(2 / (Number(projection[5]) * 900), 2 / (Number(projection[5]) * 720));
      traffic.setCameraFrame(camera.matrixWorldInverse.elements, camera.near, projection);

      const time: TrafficTime = { tick, alpha };
      traffic.update(time, camera.position);

      const h = new DigestSink();
      hashTag(h, `frame:${frame}`);
      hashTraffic(h, traffic, frame === 0 || frame === TRAFFIC_EQUIVALENCE_FRAMES - 1);
      hashEvidence(h, traffic, frame, cpuCount);
      frameDigests.push(h.digest('hex'));
    }
    const rows = traffic.stats().impostorRows;
    presentAtEnd = { web: rows.webPresent, tour: rows.tourPresent };
  } finally {
    traffic.dispose();
  }
  if (presentAtEnd === null) throw new Error('TRAFFIC_RECORDER_NO_FRAME');
  const runHash = new DigestSink();
  for (const digest of frameDigests) runHash.update(`${digest}\n`);
  return { path: pathId, quality: qualityId, frameDigests, runDigest: runHash.digest('hex'), presentAtEnd };
}
