import { createImmutableImpostorWorldReader } from '../render/trafficStreams';
import { deriveTrafficParams } from '../sim/derive';
import { CANYON_LOOP_LENGTH_M, CANYON_TABLE_PITCH_M, warpCanyon } from '../render/canyonWarp';
import { trafficRenderProfile, TRAFFIC_APPEARANCE_PROFILES } from '../render/trafficAppearance';
import { TRAFFIC_VEHICLE_IDS, trafficClearanceBounds } from '../render/vehicles/vehicleCatalog';
import {
  STREAMS, STREAM_PATH_STEP_M, IMPOSTOR_PATHS, IMPOSTOR_WEB_PATH,
  cpuHopShare, newFlowSample, newCanyonPose, sampleStreamFlow, streamClass,
  streamPulseArc, evaluateCanyonPose, prepareCanyonGeometry, sampleWarpRow, renderTrafficModel,
  deriveIndependentAttributes, scatterRowOf,
  type FlowSample, type PreparedCanyonGeometry, type RenderTrafficModel, WARP_ROW, pathOfBakedRow,
} from '../render/trafficStreams';
import {
  trafficWebModel, trafficWebReachCell, trafficWebRecordOffset, TRAFFIC_WEB_SOURCE_COUNT,
} from '../render/trafficWebs';
import {
  deriveTrafficCorridorObstacles, placeFreeCarLateral, placeFreeCarWithinBounds, type TrafficCorridorObstacles,
} from '../render/trafficBlockClearance';
import { trafficMath as Math } from './trafficMath';
import { collectTrafficNeighborhood, neighborhoodWork, type TrafficNeighborhoodBackend,
  type TrafficNeighborhoodRequest, type TrafficNeighborhoodResult, type TrafficNeighborhoodRegion,
  type TrafficNeighborhoodWorkspace } from './trafficNeighborhood';

export const TRAFFIC_FORECAST_MAX_SENSED = 128;
export const TRAFFIC_FORECAST_CPU_COUNT = 2400;
export const TRAFFIC_FORECAST_TOUR_COUNT = 17600;
const TAU = Math.PI * 2;
const ESCORT_COUNT = 4;
const CHASE_COUNT = 110;
const HALF_CORRIDOR_M = 340;
const DERIVATIVE_STEP_S = 1 / 600;

export interface TrafficForecastPoint { x: number; y: number; z: number }

export interface TrafficForecastSample extends TrafficForecastPoint {
  id: number;
  vx: number;
  vy: number;
  vz: number;
  radiusM: number;
  /** Covers Float32 GPU arithmetic and position upload. This grows with the source clock. */
  errorM: number;
  /** Smooth-arc bound. `segmentErrorM` also covers the baked path table corners. */
  accelerationBoundMps2: number;
  sourceStream: number;
  sourceOrigin: number;
}

interface TrafficForecastMotionCore {
  readonly vx: number;
  readonly vy: number;
  readonly vz: number;
  readonly horizonS: number;
  readonly radiusM: number;
}

export type TrafficForecastMotion = TrafficForecastMotionCore & (
  | { readonly path?: undefined; readonly pathStepS?: undefined }
  | { readonly path: Float64Array; readonly pathStepS: number }
);

export interface TrafficForecastQuery {
  readonly count: number;
  readonly complete: boolean;
  readonly examined: number;
}

export interface TrafficForecast {
  readonly isolatedSourceId?: number;
  readonly cpuCount: number;
  readonly count: number;
  sample(id: number, timeS: number, out: TrafficForecastSample): void;
  position(id: number, timeS: number, out: TrafficForecastPoint): void;
  query(center: TrafficForecastPoint, radiusM: number, timeS: number,
    out: TrafficForecastSample[], motion?: TrafficForecastMotion): TrafficForecastQuery;
  radiusM(id: number): number;
  /** Inflation for one time segment, including a possible table corner inside the segment. */
  segmentErrorM(id: number, durationS: number, timeS: number): number;
  neighborhood(request: TrafficNeighborhoodRequest, workspace: TrafficNeighborhoodWorkspace): TrafficNeighborhoodResult;
}

export interface TrafficForecastOptions {
  readonly cpuCount?: number;
  readonly webCount?: number;
  readonly tourCount?: number;
}

export function newTrafficForecastSample(): TrafficForecastSample {
  return { id: -1, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, radiusM: 0, errorM: 0,
    accelerationBoundMps2: 0, sourceStream: -1, sourceOrigin: 0 };
}

function hash01(a: number, b: number): number {
  let h = Math.imul(a ^ 0x9e3779b9, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h ^ b, 0xc2b2ae35);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

function clamp(value: number, min: number, max: number): number {
  return value < min ? min : value > max ? max : value;
}

function profileReaches(): Float64Array {
  return Float64Array.from(TRAFFIC_VEHICLE_IDS, (id, profile) => {
    const bounds = trafficClearanceBounds(id);
    let reach = 0;
    for (let corner = 0; corner < 8; corner += 1) {
      const x = Math.fround((corner & 1) === 0 ? bounds.min[0] : bounds.max[0]);
      const y = Math.fround((corner & 2) === 0 ? bounds.min[1] : bounds.max[1]);
      const z = Math.fround((corner & 4) === 0 ? bounds.min[2] : bounds.max[2]);
      reach = Math.max(reach, Math.sqrt(x * x + y * y + z * z));
    }
    for (const lamp of [TRAFFIC_APPEARANCE_PROFILES[profile]!.front, TRAFFIC_APPEARANCE_PROFILES[profile]!.rear]) {
      const x = (lamp.kind === 'pair' ? Math.abs(lamp.centreXM) : 0) + lamp.widthM * 0.5;
      const y = Math.abs(lamp.yM) + lamp.heightM * 0.5;
      const z = Math.abs(lamp.zM) + 0.05;
      reach = Math.max(reach, Math.sqrt(x * x + y * y + z * z));
    }
    return reach;
  });
}

interface RowBound { x: number; y: number; dx: number; dy: number }

function flowSpeedBound(model: RenderTrafficModel): (flow: FlowSample) => number {
  const table = model.table;
  const rows: RowBound[] = [];
  for (let row = 0; row < WARP_ROW; row += 1) {
    const bound = { x: 0, y: 0, dx: 0, dy: 0 };
    for (let i = 0; i < table.width - 1; i += 1) {
      const at = (row * table.width + i) * 4;
      bound.x = Math.max(bound.x, Math.abs(table.data[at]!), Math.abs(table.data[at + 4]!));
      bound.y = Math.max(bound.y, Math.abs(table.data[at + 1]!), Math.abs(table.data[at + 5]!));
      bound.dx = Math.max(bound.dx, Math.abs(table.data[at + 4]! - table.data[at]!) / STREAM_PATH_STEP_M);
      bound.dy = Math.max(bound.dy, Math.abs(table.data[at + 5]! - table.data[at + 1]!) / STREAM_PATH_STEP_M);
    }
    rows.push(bound);
  }
  let centreRate = 0, frameRate = 0;
  for (let i = 0; i < table.width - 1; i += 1) {
    const at = (WARP_ROW * table.width + i) * 4;
    const dx = table.data[at + 4]! - table.data[at]!;
    const dz = table.data[at + 5]! - table.data[at + 1]!;
    centreRate = Math.max(centreRate, Math.sqrt(dx * dx + dz * dz) / STREAM_PATH_STEP_M);
    const c = table.data[at + 2]!, q = table.data[at + 3]!;
    const dc = table.data[at + 6]! - c, dq = table.data[at + 7]! - q;
    const t = clamp(-(c * dc + q * dq) / Math.max(1e-30, dc * dc + dq * dq), 0, 1);
    const minLength = Math.sqrt((c + dc * t) ** 2 + (q + dq * t) ** 2);
    frameRate = Math.max(frameRate, Math.sqrt(dc * dc + dq * dq) / (STREAM_PATH_STEP_M * minLength));
  }
  return (flow: FlowSample): number => {
    const a = rows[flow.bakedRowA]!, b = rows[flow.bakedRowB]!;
    const pathA = pathOfBakedRow(flow.bakedRowA), pathB = pathOfBakedRow(flow.bakedRowB);
    const stA = model.streams[pathA]!, stB = model.streams[pathB]!;
    const forkRate = (path: number): number => {
      let rate = 0;
      for (let bit = 0; bit < (model.forks[path]?.length ?? 0); bit += 1) {
        if ((flow.forkBits & (1 << bit)) !== 0) rate += 1.875 / model.forks[path]![bit]!.rampM;
      }
      return rate;
    };
    const fa = forkRate(pathA), fb = forkRate(pathB);
    const hop = flow.bakedRowA === flow.bakedRowB ? 0 : 1.875 / flow.hopRampM;
    const lateralV = Math.max(a.dx + 1.3 * stA.widthM * fa, b.dx + 1.3 * stB.widthM * fb)
      + (a.x + b.x + 0.8 * (stA.widthM + stB.widthM)) * hop;
    const verticalV = Math.max(a.dy + 6 * fa, b.dy + 6 * fb) + (a.y + b.y + 6) * hop;
    const along = Math.abs(flow.effectiveMps);
    const lateralT = Math.abs(flow.passAmplitudeM) * Math.PI / flow.passPeriodS + 1.2;
    const horizontal = (centreRate + HALF_CORRIDOR_M * frameRate + lateralV) * along + lateralT;
    const vertical = verticalV * along + 0.66;
    return Math.sqrt(horizontal * horizontal + vertical * vertical);
  };
}

function freeWarpSpeedBound(): { centreRate: number; headingRate: number } {
  const a = { x: 0, z: 0, heading: 0 }, b = { ...a };
  let centreRate = 0, headingRate = 0;
  for (let arc = 0; arc < CANYON_LOOP_LENGTH_M; arc += CANYON_TABLE_PITCH_M) {
    warpCanyon(0, arc, a); warpCanyon(0, arc + CANYON_TABLE_PITCH_M, b);
    centreRate = Math.max(centreRate, Math.sqrt((b.x - a.x) ** 2 + (b.z - a.z) ** 2) / CANYON_TABLE_PITCH_M);
    const delta = b.heading - a.heading;
    headingRate = Math.max(headingRate, Math.abs(delta - TAU * Math.round(delta / TAU)) / CANYON_TABLE_PITCH_M);
  }
  return { centreRate, headingRate };
}

interface CpuSource {
  readonly phase: number;
  readonly stream: number;
  readonly row: number;
  readonly appearance: number;
  readonly direction: number;
  readonly speed: number;
  readonly homeX: number;
  readonly homeY: number;
  readonly driftA: number;
  readonly driftW: number;
  readonly driftP: number;
  readonly climbA: number;
  readonly climbW: number;
  readonly climbP: number;
  readonly flow: FlowSample;
  readonly geometry: PreparedCanyonGeometry | null;
}

export interface TrafficFreeHome { readonly homeX: number; readonly homeY: number }

/** Keep the certified lateral placement. Search height only when that full loop has no gap. */
export function placeTrafficFreeHome(obstacles: TrafficCorridorObstacles, id: number,
  preferredX: number, driftM: number, preferredY: number, climbM: number, reachM: number,
  searchDirection: number): TrafficFreeHome {
  try {
    const homeX = placeFreeCarLateral(obstacles, id, preferredX, driftM, preferredY, climbM, reachM, searchDirection);
    return Object.freeze({ homeX: Math.fround(homeX), homeY: Math.fround(preferredY) });
  } catch (error) {
    if (!(error instanceof Error) || error.message !== `SKYRIVER_TRAFFIC_FREE_PLACEMENT_NONE:free-car:${id}`) throw error;
    return placeFreeCarWithinBounds(obstacles, id, preferredX, driftM, preferredY,
      120, 2600, climbM, reachM, searchDirection);
  }
}

const forecastCache = new Map<string, TrafficForecast>();

export interface TrafficForecastFreeHomesSeal {
  readonly seed: number;
  readonly cpuCount: number;
  readonly ownerDigest: string;
  readonly inputDigest: string;
  readonly homeX: Float32Array;
  readonly homeY: Float32Array;
}

const forecastFreeHomesSeals = new Map<string, TrafficForecastFreeHomesSeal>();

const forecastBitsView = new DataView(new ArrayBuffer(8));

function forecastFnvStep(hash: [number, number], word: number): void {
  hash[0] = Math.imul(hash[0] ^ word, 0x01000193) >>> 0;
  hash[1] = Math.imul(hash[1] ^ (word ^ 0x9e3779b9), 0x01000193) >>> 0;
}

function forecastHashF64(hash: [number, number], value: number): void {
  forecastBitsView.setFloat64(0, value, true);
  forecastFnvStep(hash, forecastBitsView.getUint32(0, true));
  forecastFnvStep(hash, forecastBitsView.getUint32(4, true));
}

function forecastHashString(hash: [number, number], text: string): void {
  forecastFnvStep(hash, text.length);
  for (let i = 0; i < text.length; i += 1) forecastFnvStep(hash, text.charCodeAt(i));
}

function forecastDigestHex(hash: readonly [number, number]): string {
  return (hash[1] >>> 0).toString(16).padStart(8, '0') + (hash[0] >>> 0).toString(16).padStart(8, '0');
}

/**
 * Installs precomputed free-car home placements for `createTrafficForecast`.
 * Bound by `ownerDigest` and the exact free-car input digest; any mismatch falls back to live search.
 */
export function installTrafficForecastFreeHomes(seal: TrafficForecastFreeHomesSeal): void {
  if (!Number.isInteger(seal.seed) || seal.seed < 0 || seal.seed > 0xffffffff
    || !Number.isInteger(seal.cpuCount) || seal.cpuCount < 1 || seal.cpuCount > 2400
    || !(seal.homeX instanceof Float32Array) || !(seal.homeY instanceof Float32Array)
    || seal.homeX.length !== seal.cpuCount || seal.homeY.length !== seal.cpuCount) {
    throw new Error('SKYRIVER_TRAFFIC_FORECAST_SEAL_INVALID');
  }
  const key = `${seal.seed}:${seal.cpuCount}`;
  forecastFreeHomesSeals.set(key, Object.freeze({
    seed: seal.seed,
    cpuCount: seal.cpuCount,
    ownerDigest: seal.ownerDigest,
    inputDigest: seal.inputDigest,
    homeX: new Float32Array(seal.homeX),
    homeY: new Float32Array(seal.homeY),
  }));
}

/** Build-time generator seam: derives the exact free-car placement seal for a seed. */
export function deriveTrafficForecastFreeHomesSeal(
  seed: number,
  cpuCount: number = TRAFFIC_FORECAST_CPU_COUNT,
): TrafficForecastFreeHomesSeal {
  const obstacles = deriveTrafficCorridorObstacles(seed);
  const reaches = profileReaches();
  const params = deriveTrafficParams(seed, cpuCount);
  const cumulative: number[] = [];
  let share = 0;
  for (const stream of STREAMS) { share += stream[9]!; cumulative.push(share); }
  const homeXOut = new Float32Array(cpuCount);
  const homeYOut = new Float32Array(cpuCount);
  const hash: [number, number] = [0x811c9dc5, 0x1000193f];
  forecastFnvStep(hash, seed);
  forecastFnvStep(hash, cpuCount);
  forecastHashString(hash, obstacles.ownerDigest);

  for (let id = 0; id < cpuCount; id += 1) {
    const h = (channel: number): number => hash01(id ^ (seed | 0), channel);
    const chase = id >= ESCORT_COUNT && id < ESCORT_COUNT + CHASE_COUNT;
    let stream = 255;
    if (chase) {
      if (h(0x41) < 0.8) stream = h(0x42) < 0.65 ? 0 : 1;
    } else if (id >= ESCORT_COUNT && h(0x41) < 0.85) {
      const pick = h(0x42) * share;
      stream = 0;
      while (stream < STREAMS.length - 1 && cumulative[stream]! <= pick) stream += 1;
    }
    if (stream !== 255) continue;
    const driftA = Math.fround(12 + h(0x31) * 50);
    const climbA = Math.fround(6 + h(0x34) * 34);
    let homeX = 0;
    let homeY = 0;
    if (chase) {
      homeX = (h(0x21) * 2 - 1) * 175;
      homeY = (h(0x22) * 2 - 1) * 70;
      if (Math.abs(homeX) < 35 && Math.abs(homeY) < 20) homeY = Math.sign(homeY || 1) * (20 + h(0x23) * 30);
      if (homeY < -10 && Math.abs(homeX) < 110) homeX = Math.sign(homeX || 1) * (110 + h(0x24) * 100);
    } else {
      homeX = (h(0x21) * 2 - 1) * Math.max(0, HALF_CORRIDOR_M - driftA - 18);
      const lowY = 120 + climbA + 18;
      const highY = 2600 - climbA - 18;
      homeY = lowY + Math.pow(h(0x22), 0.9) * (highY - lowY);
    }
    const variant = (Math.floor(hash01(id, 0x7e57) * 0x100000000) & 1) !== 0;
    const profile = trafficRenderProfile(params.archetype[id]!, variant, false);
    const scale = Math.fround(chase ? 3.2 + hash01(id, 0x4e8d) * 1.4 : 1.5 + hash01(id, 0x4e8d));
    const radius = reaches[profile]! * scale;
    homeX = Math.fround(homeX);
    homeY = Math.fround(homeY);
    const searchDirection = h(0x21) < 0.5 ? -1 : 1;
    forecastFnvStep(hash, id);
    forecastFnvStep(hash, chase ? 1 : 0);
    forecastFnvStep(hash, searchDirection < 0 ? 0 : 1);
    forecastHashF64(hash, homeX);
    forecastHashF64(hash, homeY);
    forecastHashF64(hash, driftA);
    forecastHashF64(hash, climbA);
    forecastHashF64(hash, radius);
    const placed = chase
      ? placeFreeCarWithinBounds(obstacles, id, homeX, driftA, homeY, 120, 2600, climbA, radius, searchDirection)
      : placeTrafficFreeHome(obstacles, id, homeX, driftA, homeY, climbA, radius, searchDirection);
    homeXOut[id] = Math.fround(placed.homeX);
    homeYOut[id] = Math.fround(placed.homeY);
  }
  return Object.freeze({
    seed,
    cpuCount,
    ownerDigest: obstacles.ownerDigest,
    inputDigest: forecastDigestHex(hash),
    homeX: homeXOut,
    homeY: homeYOut,
  });
}

/** One source set per session. It does not read renderer admission or avoidance state. */
interface StreamWarpRange {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

/** Bound the fixed warp centres over a guarded signed arc interval. */
function createStreamWarpRange(table: RenderTrafficModel['table']) {
  const width = table.width;
  if (!Number.isInteger(width) || width < 2 || width > 1048576
    || (width - 1) * STREAM_PATH_STEP_M !== CANYON_LOOP_LENGTH_M
    || table.data.length < (WARP_ROW + 1) * width * 4) return null;
  const base = WARP_ROW * width * 4;
  for (let i = 0; i < width; i += 1) {
    const at = base + i * 4;
    for (let axis = 0; axis < 4; axis += 1) {
      const value = table.data[at + axis]!;
      if (!Number.isFinite(value) || Math.abs(value) > (axis < 2 ? 1073741824 : 2)) return null;
    }
    if (i === width - 1) continue;
    if (Math.abs(table.data[at + 4]! - table.data[at]!) > 64
      || Math.abs(table.data[at + 5]! - table.data[at + 1]!) > 64) return null;
    const c = table.data[at + 2]!, s = table.data[at + 3]!;
    const dc = table.data[at + 6]! - c, ds = table.data[at + 7]! - s;
    const length2 = dc * dc + ds * ds;
    const u = length2 === 0 ? 0 : clamp(-(c * dc + s * ds) / length2, 0, 1);
    const x = c + dc * u, z = s + ds * u;
    if (x * x + z * z < 0.251) return null;
  }
  const minX: Float32Array[] = [], maxX: Float32Array[] = [];
  const minZ: Float32Array[] = [], maxZ: Float32Array[] = [];
  for (let span = 1, level = 0; span <= width; span *= 2, level += 1) {
    const x0 = new Float32Array(width), x1 = new Float32Array(width);
    const z0 = new Float32Array(width), z1 = new Float32Array(width);
    for (let i = 0; i < width; i += 1) {
      if (level === 0) {
        x0[i] = table.data[base + i * 4]!; x1[i] = x0[i]!;
        z0[i] = table.data[base + i * 4 + 1]!; z1[i] = z0[i]!;
      } else {
        const other = Math.min(width - 1, i + span / 2);
        x0[i] = Math.min(minX[level - 1]![i]!, minX[level - 1]![other]!);
        x1[i] = Math.max(maxX[level - 1]![i]!, maxX[level - 1]![other]!);
        z0[i] = Math.min(minZ[level - 1]![i]!, minZ[level - 1]![other]!);
        z1[i] = Math.max(maxZ[level - 1]![i]!, maxZ[level - 1]![other]!);
      }
    }
    minX.push(x0); maxX.push(x1); minZ.push(z0); maxZ.push(z1);
  }
  function include(first: number, last: number, out: StreamWarpRange): void {
    first = Math.max(0, first); last = Math.min(width - 1, last);
    const level = 31 - Math.clz32(last - first + 1), other = last + 1 - (1 << level);
    out.minX = Math.min(out.minX, minX[level]![first]!, minX[level]![other]!);
    out.maxX = Math.max(out.maxX, maxX[level]![first]!, maxX[level]![other]!);
    out.minZ = Math.min(out.minZ, minZ[level]![first]!, minZ[level]![other]!);
    out.maxZ = Math.max(out.maxZ, maxZ[level]![first]!, maxZ[level]![other]!);
  }
  return (start: number, end: number, out: StreamWarpRange): boolean => {
    if (!Number.isFinite(start) || !Number.isFinite(end) || start > end) return false;
    out.minX = Infinity; out.maxX = -Infinity; out.minZ = Infinity; out.maxZ = -Infinity;
    if (end - start >= CANYON_LOOP_LENGTH_M) {
      include(0, width - 1, out);
      return true;
    }
    const firstLap = Math.floor(start / CANYON_LOOP_LENGTH_M), lastLap = Math.floor(end / CANYON_LOOP_LENGTH_M);
    const first = Math.floor((start - firstLap * CANYON_LOOP_LENGTH_M) / STREAM_PATH_STEP_M) - 1;
    const last = Math.ceil((end - lastLap * CANYON_LOOP_LENGTH_M) / STREAM_PATH_STEP_M) + 1;
    if (firstLap === lastLap) include(first, last, out);
    else if (lastLap === firstLap + 1) { include(first, width - 1, out); include(0, last, out); }
    else return false;
    return Number.isFinite(out.minX) && Number.isFinite(out.maxX) && Number.isFinite(out.minZ) && Number.isFinite(out.maxZ);
  };
}

export function createTrafficForecast(seed: number, options: TrafficForecastOptions = {}): TrafficForecast {
  const cpuCount = options.cpuCount ?? TRAFFIC_FORECAST_CPU_COUNT;
  const webCount = options.webCount ?? TRAFFIC_WEB_SOURCE_COUNT;
  const tourCount = options.tourCount ?? TRAFFIC_FORECAST_TOUR_COUNT;
  if (!Number.isInteger(seed) || seed < 0 || seed > 0xffffffff
    || !Number.isInteger(cpuCount) || cpuCount < 1 || cpuCount > 2400
    || !Number.isInteger(webCount) || webCount < 0 || webCount > TRAFFIC_WEB_SOURCE_COUNT
    || !Number.isInteger(tourCount) || tourCount < 0 || tourCount > TRAFFIC_FORECAST_TOUR_COUNT) throw new Error('SKYRIVER_TRAFFIC_FORECAST_CONFIG');
  const cacheKey = `${seed}:${cpuCount}:${webCount}:${tourCount}`;
  const cached = forecastCache.get(cacheKey);
  if (cached !== undefined) return cached;
  const model = renderTrafficModel(seed);
  const webs = webCount > 0 ? trafficWebModel(seed) : null;
  const attributes = deriveIndependentAttributes(seed, webCount, tourCount, model, 'city');
  const count = cpuCount + attributes.count;
  const radii = new Float64Array(count);
  const acceleration = new Float64Array(count);
  const speeds = new Float64Array(count);
  const reaches = profileReaches();
  const params = deriveTrafficParams(seed, cpuCount);
  const streamSpeedBound = flowSpeedBound(model);
  const freeWarp = freeWarpSpeedBound();
  const obstacles = deriveTrafficCorridorObstacles(seed);
  const cumulative: number[] = [];
  let share = 0;
  for (const stream of STREAMS) { share += stream[9]!; cumulative.push(share); }
  const candidateSeal = forecastFreeHomesSeals.get(`${seed}:${cpuCount}`);
  let activeSeal: TrafficForecastFreeHomesSeal | null = null;
  if (candidateSeal !== undefined && candidateSeal.ownerDigest === obstacles.ownerDigest) {
    const hash: [number, number] = [0x811c9dc5, 0x1000193f];
    forecastFnvStep(hash, seed);
    forecastFnvStep(hash, cpuCount);
    forecastHashString(hash, obstacles.ownerDigest);
    for (let id = 0; id < cpuCount; id += 1) {
      const h = (channel: number): number => hash01(id ^ (seed | 0), channel);
      const chase = id >= ESCORT_COUNT && id < ESCORT_COUNT + CHASE_COUNT;
      let stream = 255;
      if (chase) {
        if (h(0x41) < 0.8) stream = h(0x42) < 0.65 ? 0 : 1;
      } else if (id >= ESCORT_COUNT && h(0x41) < 0.85) {
        const pick = h(0x42) * share;
        stream = 0;
        while (stream < STREAMS.length - 1 && cumulative[stream]! <= pick) stream += 1;
      }
      if (stream !== 255) continue;
      const driftA = Math.fround(12 + h(0x31) * 50);
      const climbA = Math.fround(6 + h(0x34) * 34);
      let hx = 0;
      let hy = 0;
      if (chase) {
        hx = (h(0x21) * 2 - 1) * 175;
        hy = (h(0x22) * 2 - 1) * 70;
        if (Math.abs(hx) < 35 && Math.abs(hy) < 20) hy = Math.sign(hy || 1) * (20 + h(0x23) * 30);
        if (hy < -10 && Math.abs(hx) < 110) hx = Math.sign(hx || 1) * (110 + h(0x24) * 100);
      } else {
        hx = (h(0x21) * 2 - 1) * Math.max(0, HALF_CORRIDOR_M - driftA - 18);
        const lowY = 120 + climbA + 18;
        const highY = 2600 - climbA - 18;
        hy = lowY + Math.pow(h(0x22), 0.9) * (highY - lowY);
      }
      const variant = (Math.floor(hash01(id, 0x7e57) * 0x100000000) & 1) !== 0;
      const profile = trafficRenderProfile(params.archetype[id]!, variant, false);
      const scale = Math.fround(chase ? 3.2 + hash01(id, 0x4e8d) * 1.4 : 1.5 + hash01(id, 0x4e8d));
      const radius = reaches[profile]! * scale;
      hx = Math.fround(hx);
      hy = Math.fround(hy);
      const searchDirection = h(0x21) < 0.5 ? -1 : 1;
      forecastFnvStep(hash, id);
      forecastFnvStep(hash, chase ? 1 : 0);
      forecastFnvStep(hash, searchDirection < 0 ? 0 : 1);
      forecastHashF64(hash, hx);
      forecastHashF64(hash, hy);
      forecastHashF64(hash, driftA);
      forecastHashF64(hash, climbA);
      forecastHashF64(hash, radius);
    }
    if (forecastDigestHex(hash) === candidateSeal.inputDigest) {
      activeSeal = candidateSeal;
    }
  }
  const sources: CpuSource[] = [];
  for (let id = 0; id < cpuCount; id += 1) {
    const h = (channel: number): number => hash01(id ^ (seed | 0), channel);
    const chase = id >= ESCORT_COUNT && id < ESCORT_COUNT + CHASE_COUNT;
    let stream = 255;
    if (chase) {
      if (h(0x41) < 0.8) stream = h(0x42) < 0.65 ? 0 : 1;
    } else if (id >= ESCORT_COUNT && h(0x41) < 0.85) {
      const pick = h(0x42) * share;
      stream = 0;
      while (stream < STREAMS.length - 1 && cumulative[stream]! <= pick) stream += 1;
    }
    let direction = h(0x11) < (chase ? 0.3 : 0.5) ? -1 : 1;
    let speed = Math.abs(params.speed[id]!) * 1.3 * (0.8 + 0.4 * h(0x25));
    let phase = params.phase[id]!;
    const row = stream === 255 ? 0 : Math.fround(h(0x43));
    const appearance = stream === 255 ? 0 : Math.fround((Math.fround(h(0x21) * 2 - 1) + 1) * 0.5);
    let homeX = 0;
    let homeY = 0;
    if (chase && stream === 255) {
      homeX = (h(0x21) * 2 - 1) * 175;
      homeY = (h(0x22) * 2 - 1) * 70;
      if (Math.abs(homeX) < 35 && Math.abs(homeY) < 20) homeY = Math.sign(homeY || 1) * (20 + h(0x23) * 30);
      if (homeY < -10 && Math.abs(homeX) < 110) homeX = Math.sign(homeX || 1) * (110 + h(0x24) * 100);
      speed = direction > 0 ? 90 + h(0x25) * 110 : 60 + h(0x25) * 80;
    }
    const flow = newFlowSample();
    if (stream !== 255) {
      const pulse = streamPulseArc(stream, STREAMS[stream]![8]!, phase);
      if (!chase) phase = Math.fround(pulse.arc);
      sampleStreamFlow(model, { path: stream, index: id, salt: model.carSalt, pulse: pulse.pulse,
        row, phase, appearanceSeed: appearance, hopShare: chase ? 0 : cpuHopShare(id), allowForks: !chase }, flow);
      flow.sampledCruiseMps = Math.fround(flow.sampledCruiseMps);
      flow.effectiveMps = Math.fround(flow.effectiveMps);
      flow.passAmplitudeM = Math.fround(flow.passAmplitudeM);
      flow.passPeriodS = Math.fround(flow.passPeriodS);
      flow.hopStartM = Math.fround(flow.hopStartM);
      flow.hopRampM = Math.fround(flow.hopRampM);
      flow.scatterRow = scatterRowOf(phase, appearance);
      direction = flow.direction;
      speed = flow.effectiveMps;
    }
    const driftA = Math.fround(12 + h(0x31) * 50);
    const driftW = Math.fround(TAU / (20 + h(0x32) * 20));
    const driftP = Math.fround(h(0x33) * TAU);
    const climbA = Math.fround(6 + h(0x34) * 34);
    const climbW = Math.fround(TAU / (20 + h(0x35) * 20));
    const climbP = Math.fround(h(0x36) * TAU);
    if (stream === 255 && !chase) {
      homeX = (h(0x21) * 2 - 1) * Math.max(0, HALF_CORRIDOR_M - driftA - 18);
      const lowY = 120 + climbA + 18;
      const highY = 2600 - climbA - 18;
      homeY = lowY + Math.pow(h(0x22), 0.9) * (highY - lowY);
    }
    const variant = (Math.floor(hash01(id, 0x7e57) * 0x100000000) & 1) !== 0;
    const profile = trafficRenderProfile(params.archetype[id]!, variant,
      !chase && stream !== 255 && streamClass(stream) === 'freight');
    const scale = Math.fround(chase ? 3.2 + hash01(id, 0x4e8d) * 1.4 : 1.5 + hash01(id, 0x4e8d));
    radii[id] = reaches[profile]! * scale;
    homeX = Math.fround(homeX); homeY = Math.fround(homeY);
    if (stream === 255) {
      if (activeSeal !== null) {
        homeX = Math.fround(activeSeal.homeX[id]!);
        homeY = Math.fround(activeSeal.homeY[id]!);
      } else {
        const searchDirection = h(0x21) < 0.5 ? -1 : 1;
        if (chase) {
          const placed = placeFreeCarWithinBounds(obstacles, id, homeX, driftA, homeY,
            120, 2600, climbA, radii[id]!, searchDirection);
          homeX = Math.fround(placed.homeX); homeY = Math.fround(placed.homeY);
        } else {
          const placed = placeTrafficFreeHome(obstacles, id, homeX, driftA, homeY, climbA, radii[id]!, searchDirection);
          homeX = Math.fround(placed.homeX); homeY = Math.fround(placed.homeY);
        }
      }
    }
    sources.push(Object.freeze({ phase, stream, row, appearance, direction, speed: Math.fround(speed),
      homeX, homeY, driftA, driftW, driftP, climbA, climbW, climbP, flow: Object.freeze(flow),
      geometry: stream === 255 ? null : prepareCanyonGeometry(model, flow, row, appearance) }));
    // The baked table has corners. A separate Lipschitz envelope handles those corners.
    acceleration[id] = 512;
    const horizontal = (freeWarp.centreRate + HALF_CORRIDOR_M * freeWarp.headingRate) * Math.abs(Math.fround(speed))
      + driftA * driftW;
    speeds[id] = stream !== 255 ? streamSpeedBound(flow)
      : Math.sqrt(horizontal * horizontal + (climbA * climbW) ** 2);
  }
  for (let i = 0; i < attributes.count; i += 1) {
    const packed = attributes.appearance[i]!;
    const profile = Math.floor(packed);
    radii[cpuCount + i] = reaches[profile]! * (packed - profile) * 8 + 0.05;
    acceleration[cpuCount + i] = 512;
    const sourcePath = attributes.streamArcPhaseSeed[i * 4]!;
    if (sourcePath < IMPOSTOR_PATHS.length) {
      const flow = newFlowSample();
      flow.path = sourcePath;
      flow.effectiveMps = attributes.flow[i * 4 + 1]!;
      flow.bakedRowA = Math.round(attributes.route[i * 4]!);
      flow.bakedRowB = Math.round(attributes.route[i * 4 + 1]!);
      flow.hopRampM = attributes.route[i * 4 + 3]!;
      flow.forkBits = sourcePath < STREAMS.length ? flow.bakedRowA % 4 : 0;
      const period = attributes.flow[i * 4 + 2]!;
      flow.passPeriodS = Math.abs(period);
      flow.passAmplitudeM = attributes.flow[i * 4 + 3]!;
      speeds[cpuCount + i] = streamSpeedBound(flow);
    }
    if (attributes.streamArcPhaseSeed[i * 4] === IMPOSTOR_WEB_PATH) {
      const at = trafficWebRecordOffset(Math.round(attributes.route[i * 4]!));
      const data = webs!.data;
      const rate = attributes.flow[i * 4 + 1]! / data[at + 3]!;
      const ramp = data[at + 15]! * 0.5;
      const fork = attributes.route[i * 4 + 1] === 0 ? 0 : 12 / (ramp * ramp);
      let a2 = 0, v2 = 0;
      for (let axis = 0; axis < 3; axis += 1) {
        const fundamental = Math.abs(data[at + 4 + axis]!);
        const harmonic = Math.abs(data[at + 8 + axis]!);
        const branch = Math.abs(data[at + 12 + axis]!);
        const a = rate * rate * (TAU * TAU * (fundamental + 4 * harmonic) + branch * fork);
        const v = Math.abs(rate) * (TAU * (fundamental + 2 * harmonic) + branch * 1.875 / ramp);
        a2 += a * a; v2 += v * v;
      }
      acceleration[cpuCount + i] = Math.sqrt(a2);
      speeds[cpuCount + i] = Math.sqrt(v2);
    }
  }
  const pose = newCanyonPose();
  const warp = { x: 0, z: 0, heading: 0 };
  const rowWarp = { x: 0, z: 0, cos: 0, sin: 0 };
  const before = { x: 0, y: 0, z: 0 };
  const after = { x: 0, y: 0, z: 0 };
  const point = { x: 0, y: 0, z: 0 };
  const readImmutableImpostor = createImmutableImpostorWorldReader(attributes);
  function position(id: number, timeS: number, out: TrafficForecastPoint): void {
    if (id >= cpuCount) { readImmutableImpostor(id - cpuCount, timeS, out); return; }
    const car = sources[id]!;
    const v = car.phase * CANYON_LOOP_LENGTH_M + car.direction * car.speed * timeS;
    if (car.stream !== 255) {
      evaluateCanyonPose(model, car.flow, v, timeS, car.phase, car.appearance, car.row, pose, car.geometry ?? undefined);
      sampleWarpRow(model.table, pose.wrappedM / STREAM_PATH_STEP_M, rowWarp);
      const lateral = clamp(pose.x, -HALF_CORRIDOR_M, HALF_CORRIDOR_M);
      out.x = rowWarp.x + lateral * rowWarp.cos;
      out.y = pose.y;
      out.z = rowWarp.z - lateral * rowWarp.sin;
      return;
    }
    const lateral = clamp(car.homeX + car.driftA * Math.sin(timeS * car.driftW + car.driftP),
      -HALF_CORRIDOR_M, HALF_CORRIDOR_M);
    warpCanyon(lateral, v, warp);
    out.x = warp.x;
    out.y = car.homeY + car.climbA * Math.sin(timeS * car.climbW + car.climbP);
    out.z = warp.z;
  }
  function checkId(id: number): void {
    if (!Number.isInteger(id) || id < 0 || id >= count) throw new Error('SKYRIVER_TRAFFIC_FORECAST_ID');
  }
  function errorM(id: number, timeS: number): number {
    // GPU path evaluation performs Float32 time, products and periodic reductions. The coefficient
    // reserves 32 rounded operations at the source speed ceiling plus 0.25 m for table/upload error.
    return 0.25 + Math.abs(timeS) * Math.max(640, speeds[id]!) / 524288;
  }
  function sample(id: number, timeS: number, out: TrafficForecastSample): void {
    checkId(id);
    position(id, timeS, out);
    position(id, timeS - DERIVATIVE_STEP_S, before);
    position(id, timeS + DERIVATIVE_STEP_S, after);
    out.id = id;
    out.vx = (after.x - before.x) / (DERIVATIVE_STEP_S * 2);
    out.vy = (after.y - before.y) / (DERIVATIVE_STEP_S * 2);
    out.vz = (after.z - before.z) / (DERIVATIVE_STEP_S * 2);
    out.radiusM = radii[id]!;
    out.errorM = errorM(id, timeS);
    out.accelerationBoundMps2 = acceleration[id]!;
    out.sourceStream = id < cpuCount ? sources[id]!.stream : attributes.streamArcPhaseSeed[(id - cpuCount) * 4]!;
    out.sourceOrigin = id < cpuCount ? sources[id]!.phase * CANYON_LOOP_LENGTH_M
      : attributes.streamArcPhaseSeed[(id - cpuCount) * 4 + 1]! * CANYON_LOOP_LENGTH_M;
  }
  const webStart = new Int32Array((webs?.curveCount ?? 0) + 1);
  const webRows = new Int32Array(webCount);
  if (webs !== null) {
    for (let i = 0; i < webCount; i += 1) webStart[Math.round(attributes.route[i * 4]!) + 1]! += 1;
    for (let curve = 0; curve < webs.curveCount; curve += 1) webStart[curve + 1]! += webStart[curve]!;
    const cursor = new Int32Array(webStart.subarray(0, webs.curveCount));
    for (let i = 0; i < webCount; i += 1) {
      const curve = Math.round(attributes.route[i * 4]!);
      webRows[cursor[curve]!] = i; cursor[curve]! += 1;
    }
  }
  const webBounds = new Float64Array((webs?.curveCount ?? 0) * 6);
  const webCurveReach = new Float64Array(webs?.curveCount ?? 0);
  const webCurveSpeed = new Float64Array(webs?.curveCount ?? 0);
  if (webs !== null) {
    for (let curve = 0; curve < webs.curveCount; curve += 1) {
      const at = trafficWebRecordOffset(curve);
      for (let axis = 0; axis < 3; axis += 1) {
        const radius = Math.abs(webs.data[at + 4 + axis]!) + Math.abs(webs.data[at + 8 + axis]!)
          + Math.abs(webs.data[at + 12 + axis]!) + webs.data[at + 16]! + 0.01;
        webBounds[curve * 6 + axis] = webs.data[at + axis]! - radius;
        webBounds[curve * 6 + axis + 3] = webs.data[at + axis]! + radius;
      }
    }
    for (let row = 0; row < webCount; row += 1) {
      const curve = Math.round(attributes.route[row * 4]!);
      webCurveReach[curve] = Math.max(webCurveReach[curve]!, radii[cpuCount + row]!);
      webCurveSpeed[curve] = Math.max(webCurveSpeed[curve]!, speeds[cpuCount + row]!);
    }
  }
  const curveStamp = new Uint32Array(webs?.curveCount ?? 0);
  let generation = 0;
  const result = { count: 0, complete: true, examined: 0 };
  let queryCenter: TrafficForecastPoint;
  let queryRadiusM = 0;
  let queryTimeS = 0;
  let queryOut: TrafficForecastSample[];
  let queryCapacity = 0;
  let queryMotion: TrafficForecastMotion | undefined;
  let queryMotionSpeed = 0;
  let playerMinVx = 0, playerMaxVx = 0, playerMinVy = 0, playerMaxVy = 0, playerMinVz = 0, playerMaxVz = 0;
  const intervalStart = new Float64Array(32);
  const intervalEnd = new Float64Array(32);
  const future = { x: 0, y: 0, z: 0 };
  let queryEndX = 0, queryEndY = 0, queryEndZ = 0;
  let queryCurveReach = 0, queryMinY = 0, queryMaxY = 0;
  const playerFuture = { x: 0, y: 0, z: 0 };
  function playerPosition(timeS: number): void {
    const motion = queryMotion!;
    if (motion.path === undefined) {
      playerFuture.x = queryCenter.x + motion.vx * timeS;
      playerFuture.y = queryCenter.y + motion.vy * timeS;
      playerFuture.z = queryCenter.z + motion.vz * timeS;
      return;
    }
    const last = motion.path.length / 3 - 1;
    const f = clamp(timeS / motion.pathStepS, 0, last);
    const index = Math.min(last - 1, Math.floor(f));
    const blend = f - index;
    const at = index * 3;
    playerFuture.x = motion.path[at]! + (motion.path[at + 3]! - motion.path[at]!) * blend;
    playerFuture.y = motion.path[at + 1]! + (motion.path[at + 4]! - motion.path[at + 1]!) * blend;
    playerFuture.z = motion.path[at + 2]! + (motion.path[at + 5]! - motion.path[at + 2]!) * blend;
  }
  function segmentTouchesBox(minX: number, minY: number, minZ: number,
    maxX: number, maxY: number, maxZ: number, padding: number): boolean {
    let enter = 0, exit = 1;
    let lo = minX - padding - queryCenter.x, hi = maxX + padding - queryCenter.x;
    if (queryEndX === 0) { if (lo > 0 || hi < 0) return false; }
    else {
      const a = lo / queryEndX, b = hi / queryEndX;
      enter = Math.max(enter, Math.min(a, b)); exit = Math.min(exit, Math.max(a, b));
      if (enter > exit) return false;
    }
    lo = minY - padding - queryCenter.y; hi = maxY + padding - queryCenter.y;
    if (queryEndY === 0) { if (lo > 0 || hi < 0) return false; }
    else {
      const a = lo / queryEndY, b = hi / queryEndY;
      enter = Math.max(enter, Math.min(a, b)); exit = Math.min(exit, Math.max(a, b));
      if (enter > exit) return false;
    }
    lo = minZ - padding - queryCenter.z; hi = maxZ + padding - queryCenter.z;
    if (queryEndZ === 0) { if (lo > 0 || hi < 0) return false; }
    else {
      const a = lo / queryEndZ, b = hi / queryEndZ;
      enter = Math.max(enter, Math.min(a, b)); exit = Math.min(exit, Math.max(a, b));
    }
    return enter <= exit;
  }
  function webCurveMayReach(curve: number): boolean {
    const horizon = queryMotion?.horizonS ?? 0;
    const padding = (queryMotion?.radiusM ?? queryRadiusM) + queryCurveReach + webCurveReach[curve]! + 0.25
      + Math.abs(queryTimeS + horizon) * Math.max(640, webCurveSpeed[curve]!) / 524288;
    const at = curve * 6;
    return segmentTouchesBox(webBounds[at]!, webBounds[at + 1]!, webBounds[at + 2]!,
      webBounds[at + 3]!, webBounds[at + 4]!, webBounds[at + 5]!, padding);
  }
  function mayReachMotion(id: number, relativeSpeed: number): boolean {
    const motion = queryMotion!;
    const clearance = motion.radiusM + radii[id]! + errorM(id, queryTimeS + motion.horizonS);
    let size = 1;
    intervalStart[0] = 0; intervalEnd[0] = motion.horizonS;
    while (size > 0) {
      size -= 1;
      const start = intervalStart[size]!, end = intervalEnd[size]!;
      const middle = (start + end) * 0.5;
      position(id, queryTimeS + middle, future);
      playerPosition(middle);
      const dx = future.x - playerFuture.x;
      const dy = future.y - playerFuture.y;
      const dz = future.z - playerFuture.z;
      const distance2 = dx * dx + dy * dy + dz * dz;
      if (distance2 <= clearance * clearance) return true;
      const limit = clearance + relativeSpeed * (end - start) * 0.5;
      if (distance2 > limit * limit) continue;
      // A conservative unresolved leaf remains a sensed candidate.
      if (end - start <= 1 / 30) return true;
      intervalStart[size] = middle; intervalEnd[size] = end;
      intervalStart[size + 1] = start; intervalEnd[size + 1] = middle;
      size += 2;
    }
    return false;
  }
  function consider(id: number, relativeSpeed = speeds[id]! + queryMotionSpeed): void {
    if (!result.complete) return;
    result.examined += 1;
    if (queryMotion === undefined) {
      position(id, queryTimeS, point);
      const dx = point.x - queryCenter.x, dy = point.y - queryCenter.y, dz = point.z - queryCenter.z;
      const limit = queryRadiusM + radii[id]! + errorM(id, queryTimeS);
      if (dx * dx + dy * dy + dz * dz > limit * limit) return;
    } else if (!mayReachMotion(id, relativeSpeed)) return;
    if (result.count === queryCapacity) { result.complete = false; return; }
    sample(id, queryTimeS, queryOut[result.count]!);
    result.count += 1;
  }
  const minYLevels: Float32Array[] = [];
  const maxYLevels: Float32Array[] = [];
  for (let span = 1, level = 0; span <= model.table.width; span *= 2, level += 1) {
    const low = new Float32Array(WARP_ROW * model.table.width);
    const high = new Float32Array(low.length);
    for (let row = 0; row < WARP_ROW; row += 1) {
      for (let i = 0; i < model.table.width; i += 1) {
        const at = row * model.table.width + i;
        if (level === 0) { low[at] = model.table.data[at * 4 + 1]!; high[at] = low[at]!; }
        else {
          const other = row * model.table.width + Math.min(model.table.width - 1, i + span / 2);
          low[at] = Math.min(minYLevels[level - 1]![at]!, minYLevels[level - 1]![other]!);
          high[at] = Math.max(maxYLevels[level - 1]![at]!, maxYLevels[level - 1]![other]!);
        }
      }
    }
    minYLevels.push(low); maxYLevels.push(high);
  }
  const rangeA = { min: 0, max: 0 }, rangeB = { min: 0, max: 0 };
  function tableYRange(row: number, startArc: number, endArc: number, out: { min: number; max: number }): void {
    const startLap = Math.floor(startArc / CANYON_LOOP_LENGTH_M);
    const endLap = Math.floor(endArc / CANYON_LOOP_LENGTH_M);
    const start = Math.max(0, Math.floor((startArc - startLap * CANYON_LOOP_LENGTH_M) / STREAM_PATH_STEP_M));
    const end = Math.min(model.table.width - 1, Math.ceil((endArc - endLap * CANYON_LOOP_LENGTH_M) / STREAM_PATH_STEP_M));
    const base = row * model.table.width;
    if (startLap !== endLap) {
      const tailLevel = 31 - Math.clz32(model.table.width - start);
      const headLevel = 31 - Math.clz32(end + 1);
      const t0 = base + start, t1 = base + model.table.width - (1 << tailLevel);
      const h0 = base, h1 = base + end + 1 - (1 << headLevel);
      out.min = Math.min(minYLevels[tailLevel]![t0]!, minYLevels[tailLevel]![t1]!, minYLevels[headLevel]![h0]!, minYLevels[headLevel]![h1]!);
      out.max = Math.max(maxYLevels[tailLevel]![t0]!, maxYLevels[tailLevel]![t1]!, maxYLevels[headLevel]![h0]!, maxYLevels[headLevel]![h1]!);
      return;
    }
    const level = 31 - Math.clz32(end - start + 1);
    const a = base + start, b = base + end + 1 - (1 << level);
    out.min = Math.min(minYLevels[level]![a]!, minYLevels[level]![b]!);
    out.max = Math.max(maxYLevels[level]![a]!, maxYLevels[level]![b]!);
  }
  interface GroupReach {
    readonly timeS: number; readonly horizonS: number; readonly radiusM: number;
    readonly minY: number; readonly maxY: number; readonly center: TrafficForecastPoint;
  }
  function altitudeMayReach(id: number, arc: number, along: number, flow: FlowSample | null,
    homeY: number, climb: number, group?: GroupReach): boolean {
    const horizon = group?.horizonS ?? queryMotion?.horizonS ?? 0;
    const end = arc + along * horizon;
    const startArc = Math.min(arc, end), endArc = Math.max(arc, end);
    let minY = homeY - climb, maxY = homeY + climb;
    if (flow !== null) {
      tableYRange(flow.bakedRowA, startArc, endArc, rangeA);
      if (flow.bakedRowB === flow.bakedRowA) { minY = rangeA.min - 14; maxY = rangeA.max + 14; }
      else {
        const startLap = Math.floor(startArc / CANYON_LOOP_LENGTH_M), endLap = Math.floor(endArc / CANYON_LOOP_LENGTH_M);
        const startWrapped = startArc - startLap * CANYON_LOOP_LENGTH_M;
        const endWrapped = endArc - endLap * CANYON_LOOP_LENGTH_M;
        const even = startLap % 2 === 0;
        const first = startLap === endLap && endWrapped <= flow.hopStartM;
        const last = startLap === endLap && startWrapped >= flow.hopStartM + flow.hopRampM;
        const onlyA = (first && even) || (last && !even);
        const onlyB = (first && !even) || (last && even);
        if (onlyA) { minY = rangeA.min - 14; maxY = rangeA.max + 14; }
        else {
          tableYRange(flow.bakedRowB, startArc, endArc, rangeB);
          minY = (onlyB ? rangeB.min : Math.min(rangeA.min, rangeB.min)) - 14;
          maxY = (onlyB ? rangeB.max : Math.max(rangeA.max, rangeB.max)) + 14;
        }
      }
    }
    const padding = (group ? 0 : queryMotion?.radiusM ?? queryRadiusM) + radii[id]! + errorM(id, (group?.timeS ?? queryTimeS) + horizon);
    return minY <= (group?.maxY ?? queryMaxY) + padding && maxY >= (group?.minY ?? queryMinY) - padding;
  }
  const ARC_BIN_M = 128;
  const arcBinCount = Math.ceil(CANYON_LOOP_LENGTH_M / ARC_BIN_M);
  const centreMinDx = new Float64Array(arcBinCount).fill(Infinity);
  const centreMaxDx = new Float64Array(arcBinCount).fill(-Infinity);
  const centreMinDz = new Float64Array(arcBinCount).fill(Infinity);
  const centreMaxDz = new Float64Array(arcBinCount).fill(-Infinity);
  const localFrameRate = new Float64Array(arcBinCount);
  const rowDxRate = new Float64Array(WARP_ROW * arcBinCount);
  const rowDyRate = new Float64Array(WARP_ROW * arcBinCount);
  const rowMaxX = new Float64Array(WARP_ROW);
  for (let row = 0; row <= WARP_ROW; row += 1) {
    for (let i = 0; i < model.table.width - 1; i += 1) {
      const at = (row * model.table.width + i) * 4;
      const bin = Math.min(arcBinCount - 1, Math.floor(i * STREAM_PATH_STEP_M / ARC_BIN_M));
      const dx = (model.table.data[at + 4]! - model.table.data[at]!) / STREAM_PATH_STEP_M;
      const dy = (model.table.data[at + 5]! - model.table.data[at + 1]!) / STREAM_PATH_STEP_M;
      if (row !== WARP_ROW) {
        const slot = row * arcBinCount + bin;
        rowDxRate[slot] = Math.max(rowDxRate[slot]!, Math.abs(dx));
        rowDyRate[slot] = Math.max(rowDyRate[slot]!, Math.abs(dy));
        rowMaxX[row] = Math.max(rowMaxX[row]!, Math.abs(model.table.data[at]!), Math.abs(model.table.data[at + 4]!));
      } else {
        centreMinDx[bin] = Math.min(centreMinDx[bin]!, dx); centreMaxDx[bin] = Math.max(centreMaxDx[bin]!, dx);
        centreMinDz[bin] = Math.min(centreMinDz[bin]!, dy); centreMaxDz[bin] = Math.max(centreMaxDz[bin]!, dy);
        const c = model.table.data[at + 2]!, q = model.table.data[at + 3]!;
        const dc = model.table.data[at + 6]! - c, dq = model.table.data[at + 7]! - q;
        const t = clamp(-(c * dc + q * dq) / Math.max(1e-30, dc * dc + dq * dq), 0, 1);
        const minLength = Math.sqrt((c + dc * t) ** 2 + (q + dq * t) ** 2);
        localFrameRate[bin] = Math.max(localFrameRate[bin]!, Math.sqrt(dc * dc + dq * dq) / (STREAM_PATH_STEP_M * minLength));
      }
    }
  }
  function localRelativeSpeed(id: number, arc: number, along: number, flow: FlowSample | null): number {
    const oldBound = speeds[id]! + queryMotionSpeed;
    if (queryMotion === undefined || flow === null) return oldBound;
    const end = arc + along * queryMotion.horizonS;
    const startArc = Math.min(arc, end), endArc = Math.max(arc, end);
    const first = Math.floor(startArc / ARC_BIN_M), last = Math.floor(endArc / ARC_BIN_M);
    let minDx = Infinity, maxDx = -Infinity, minDz = Infinity, maxDz = -Infinity;
    let frameRate = 0, xRate = 0, yRate = 0;
    let rowA = flow.bakedRowA, rowB = flow.bakedRowB;
    const startLap = Math.floor(startArc / CANYON_LOOP_LENGTH_M), endLap = Math.floor(endArc / CANYON_LOOP_LENGTH_M);
    const startWrapped = startArc - startLap * CANYON_LOOP_LENGTH_M;
    const endWrapped = endArc - endLap * CANYON_LOOP_LENGTH_M;
    const even = startLap % 2 === 0;
    const firstSide = startLap === endLap && endWrapped <= flow.hopStartM;
    const lastSide = startLap === endLap && startWrapped >= flow.hopStartM + flow.hopRampM;
    if ((firstSide && even) || (lastSide && !even)) rowB = rowA;
    else if ((firstSide && !even) || (lastSide && even)) rowA = rowB;
    for (let index = first; index <= last; index += 1) {
      const bin = ((index % arcBinCount) + arcBinCount) % arcBinCount;
      minDx = Math.min(minDx, centreMinDx[bin]!); maxDx = Math.max(maxDx, centreMaxDx[bin]!);
      minDz = Math.min(minDz, centreMinDz[bin]!); maxDz = Math.max(maxDz, centreMaxDz[bin]!);
      frameRate = Math.max(frameRate, localFrameRate[bin]!);
      xRate = Math.max(xRate, rowDxRate[rowA * arcBinCount + bin]!, rowDxRate[rowB * arcBinCount + bin]!);
      yRate = Math.max(yRate, rowDyRate[rowA * arcBinCount + bin]!, rowDyRate[rowB * arcBinCount + bin]!);
    }
    const pathA = pathOfBakedRow(rowA), pathB = pathOfBakedRow(rowB);
    const widthA = model.streams[pathA]!.widthM, widthB = model.streams[pathB]!.widthM;
    let forkRateA = 0, forkRateB = 0;
    for (let bit = 0; bit < 2; bit += 1) {
      if ((flow.forkBits & (1 << bit)) === 0) continue;
      const a = model.forks[pathA]?.[bit], b = model.forks[pathB]?.[bit];
      if (a !== undefined) forkRateA += 1.875 / a.rampM;
      if (b !== undefined) forkRateB += 1.875 / b.rampM;
    }
    xRate += Math.max(1.3 * widthA * forkRateA, 1.3 * widthB * forkRateB);
    yRate += 6 * Math.max(forkRateA, forkRateB);
    if (rowA !== rowB) {
      const hopRate = 1.875 / flow.hopRampM;
      xRate += (rowMaxX[rowA]! + rowMaxX[rowB]! + 3.4 * (widthA + widthB)) * hopRate;
      tableYRange(rowA, startArc, endArc, rangeA); tableYRange(rowB, startArc, endArc, rangeB);
      yRate += (Math.max(Math.abs(rangeB.max - rangeA.min), Math.abs(rangeA.max - rangeB.min)) + 28) * hopRate;
    }
    const lateral = Math.abs(along) * (HALF_CORRIDOR_M * frameRate + xRate)
      + Math.abs(flow.passAmplitudeM) * Math.PI / flow.passPeriodS + 1.2;
    const vertical = Math.abs(along) * yRate + 0.66;
    const vx0 = Math.min(minDx * along, maxDx * along) - lateral;
    const vx1 = Math.max(minDx * along, maxDx * along) + lateral;
    const vz0 = Math.min(minDz * along, maxDz * along) - lateral;
    const vz1 = Math.max(minDz * along, maxDz * along) + lateral;
    const rx = Math.max(Math.abs(vx0 - playerMaxVx), Math.abs(vx1 - playerMinVx));
    const ry = Math.max(Math.abs(-vertical - playerMaxVy), Math.abs(vertical - playerMinVy));
    const rz = Math.max(Math.abs(vz0 - playerMaxVz), Math.abs(vz1 - playerMinVz));
    return Math.min(oldBound, Math.sqrt(rx * rx + ry * ry + rz * rz));
  }
  const activeArcBins = new Uint8Array(arcBinCount);
  const hitArcBins = new Uint8Array(arcBinCount);
  let maximumAlongMps = 0, maximumRadiusM = 0, maximumSpeedBound = 640, centreSlope = 0;
  for (let id = 0; id < count; id += 1) {
    maximumRadiusM = Math.max(maximumRadiusM, radii[id]!);
    maximumSpeedBound = Math.max(maximumSpeedBound, speeds[id]!);
    if (id < cpuCount) maximumAlongMps = Math.max(maximumAlongMps, sources[id]!.speed);
    else if (id - cpuCount >= webCount) maximumAlongMps = Math.max(maximumAlongMps, attributes.flow[(id - cpuCount) * 4 + 1]!);
  }
  for (let i = 0; i < model.table.width - 1; i += 1) {
    const at = (WARP_ROW * model.table.width + i) * 4;
    centreSlope = Math.max(centreSlope, Math.sqrt((model.table.data[at + 4]! - model.table.data[at]!) ** 2
      + (model.table.data[at + 5]! - model.table.data[at + 1]!) ** 2) / STREAM_PATH_STEP_M);
  }
  function selectArcBins(): void {
    activeArcBins.fill(0); hitArcBins.fill(0);
    const horizon = queryMotion?.horizonS ?? 0;
    const endX = queryEndX;
    const endZ = queryEndZ;
    const length2 = endX * endX + endZ * endZ;
    const clockError = 0.25 + Math.abs(queryTimeS + horizon) * maximumSpeedBound / 524288;
    const limit = (queryMotion?.radiusM ?? queryRadiusM) + queryCurveReach + HALF_CORRIDOR_M + maximumRadiusM
      + centreSlope * ARC_BIN_M * 0.5 + clockError + 1;
    for (let bin = 0; bin < arcBinCount; bin += 1) {
      sampleWarpRow(model.table, (bin + 0.5) * ARC_BIN_M / STREAM_PATH_STEP_M, rowWarp);
      const dx = rowWarp.x - queryCenter.x, dz = rowWarp.z - queryCenter.z;
      const u = length2 === 0 ? 0 : clamp((dx * endX + dz * endZ) / length2, 0, 1);
      const rx = dx - endX * u, rz = dz - endZ * u;
      if (rx * rx + rz * rz <= limit * limit) hitArcBins[bin] = 1;
    }
    const expansion = Math.ceil(maximumAlongMps * horizon / ARC_BIN_M) + 1;
    for (let bin = 0; bin < arcBinCount; bin += 1) {
      if (hitArcBins[bin] === 0) continue;
      for (let offset = -expansion; offset <= expansion; offset += 1) {
        activeArcBins[(bin + offset + arcBinCount) % arcBinCount] = 1;
      }
    }
  }
  const queryFlow = newFlowSample();
  function canyonBroadPhase(id: number, wrapped: number, lap: number, flow: FlowSample | null,
    homeX: number, homeY: number, driftM: number, climbM: number, group?: GroupReach): boolean {
    sampleWarpRow(model.table, wrapped / STREAM_PATH_STEP_M, rowWarp);
    let lateral = homeX, vertical = homeY, spreadX = driftM, spreadY = climbM;
    if (flow !== null) {
      const f = wrapped / STREAM_PATH_STEP_M;
      const i0 = Math.min(model.table.width - 2, Math.max(0, Math.floor(f)));
      const fraction = f - i0;
      const a = (flow.bakedRowA * model.table.width + i0) * 4;
      const b = (flow.bakedRowB * model.table.width + i0) * 4;
      const u = clamp((wrapped - flow.hopStartM) / flow.hopRampM, 0, 1);
      const smooth = u * u * u * (u * (u * 6 - 15) + 10);
      const weight = lap % 2 === 0 ? smooth : 1 - smooth;
      const ax = model.table.data[a]! + (model.table.data[a + 4]! - model.table.data[a]!) * fraction;
      const ay = model.table.data[a + 1]! + (model.table.data[a + 5]! - model.table.data[a + 1]!) * fraction;
      const bx = model.table.data[b]! + (model.table.data[b + 4]! - model.table.data[b]!) * fraction;
      const by = model.table.data[b + 1]! + (model.table.data[b + 5]! - model.table.data[b + 1]!) * fraction;
      lateral = ax + (bx - ax) * weight;
      vertical = ay + (by - ay) * weight;
      const widthA = model.streams[pathOfBakedRow(flow.bakedRowA)]!.widthM;
      const widthB = model.streams[pathOfBakedRow(flow.bakedRowB)]!.widthM;
      // At most two fork windows contribute to the source's scatter offset.
      spreadX = 3.4 * Math.max(widthA, widthB) + Math.abs(flow.passAmplitudeM) + 3;
      spreadY = 14;
    }
    const guarded = clamp(lateral, -HALF_CORRIDOR_M, HALF_CORRIDOR_M);
    spreadX += Math.abs(lateral - guarded);
    const px = rowWarp.x + guarded * rowWarp.cos;
    const pz = rowWarp.z - guarded * rowWarp.sin;
    const center = group?.center ?? queryCenter;
    const dx = px - center.x, dy = vertical - center.y, dz = pz - center.z;
    const sensingRadius = group ? group.radiusM + speeds[id]! * group.horizonS
      : queryMotion === undefined ? queryRadiusM : queryMotion.radiusM + (speeds[id]! + queryMotionSpeed) * queryMotion.horizonS;
    const limit = sensingRadius + Math.sqrt(spreadX * spreadX + spreadY * spreadY)
      + radii[id]! + errorM(id, group?.timeS ?? queryTimeS) + 1;
    return dx * dx + dy * dy + dz * dz <= limit * limit;
  }
  function query(center: TrafficForecastPoint, radiusM: number, timeS: number,
    out: TrafficForecastSample[], motion?: TrafficForecastMotion): TrafficForecastQuery {
    if (!Number.isFinite(center.x) || !Number.isFinite(center.y) || !Number.isFinite(center.z)
      || !Number.isFinite(radiusM) || radiusM < 0 || !Number.isFinite(timeS)
      || (motion !== undefined && (!Number.isFinite(motion.vx) || !Number.isFinite(motion.vy)
        || !Number.isFinite(motion.vz) || !Number.isFinite(motion.horizonS) || !Number.isFinite(motion.radiusM)
        || motion.horizonS <= 0 || motion.horizonS > 10 || motion.radiusM < 0))) {
      throw new Error('SKYRIVER_TRAFFIC_FORECAST_QUERY');
    }
    queryMotion = motion;
    queryMotionSpeed = motion === undefined ? 0 : Math.sqrt(motion.vx * motion.vx + motion.vy * motion.vy + motion.vz * motion.vz);
    queryCenter = center; queryRadiusM = radiusM; queryTimeS = timeS; queryOut = out;
    queryEndX = (motion?.vx ?? 0) * (motion?.horizonS ?? 0);
    queryEndY = (motion?.vy ?? 0) * (motion?.horizonS ?? 0);
    queryEndZ = (motion?.vz ?? 0) * (motion?.horizonS ?? 0);
    playerMinVx = playerMaxVx = motion?.vx ?? 0;
    playerMinVy = playerMaxVy = motion?.vy ?? 0;
    playerMinVz = playerMaxVz = motion?.vz ?? 0;
    queryCurveReach = 0;
    queryMinY = Math.min(center.y, center.y + queryEndY);
    queryMaxY = Math.max(center.y, center.y + queryEndY);
    if (motion?.path !== undefined) {
      const points = motion.path.length / 3;
      if (!Number.isInteger(points) || points < 2 || points > 512 || !Number.isFinite(motion.pathStepS)
        || motion.pathStepS <= 0 || (points - 1) * motion.pathStepS + 1e-8 < motion.horizonS) {
        throw new Error('SKYRIVER_TRAFFIC_FORECAST_PATH');
      }
      const last = motion.path.length - 3;
      queryEndX = motion.path[last]! - center.x;
      queryEndY = motion.path[last + 1]! - center.y;
      queryEndZ = motion.path[last + 2]! - center.z;
      const length2 = queryEndX * queryEndX + queryEndY * queryEndY + queryEndZ * queryEndZ;
      for (let at = 0; at <= last; at += 3) {
        const px = motion.path[at]!, py = motion.path[at + 1]!, pz = motion.path[at + 2]!;
        if (!Number.isFinite(px) || !Number.isFinite(py) || !Number.isFinite(pz)) throw new Error('SKYRIVER_TRAFFIC_FORECAST_PATH');
        queryMinY = Math.min(queryMinY, py); queryMaxY = Math.max(queryMaxY, py);
        const dx = px - center.x, dy = py - center.y, dz = pz - center.z;
        const t = length2 === 0 ? 0 : clamp((dx * queryEndX + dy * queryEndY + dz * queryEndZ) / length2, 0, 1);
        queryCurveReach = Math.max(queryCurveReach, Math.sqrt((dx - queryEndX * t) ** 2
          + (dy - queryEndY * t) ** 2 + (dz - queryEndZ * t) ** 2));
        if (at !== 0) {
          const vx = (px - motion.path[at - 3]!) / motion.pathStepS;
          const vy = (py - motion.path[at - 2]!) / motion.pathStepS;
          const vz = (pz - motion.path[at - 1]!) / motion.pathStepS;
          queryMotionSpeed = Math.max(queryMotionSpeed, Math.sqrt(vx * vx + vy * vy + vz * vz));
          playerMinVx = Math.min(playerMinVx, vx); playerMaxVx = Math.max(playerMaxVx, vx);
          playerMinVy = Math.min(playerMinVy, vy); playerMaxVy = Math.max(playerMaxVy, vy);
          playerMinVz = Math.min(playerMinVz, vz); playerMaxVz = Math.max(playerMaxVz, vz);
        }
      }
    }
    queryCapacity = Math.min(TRAFFIC_FORECAST_MAX_SENSED, out.length);
    result.count = 0; result.complete = true; result.examined = 0;
    selectArcBins();
    // The small tour cohort stays in the canyon. This pass rejects by its baked centre before
    // evaluating drift, passing, forks or direction. The full city cohort uses its static reach index.
    for (let id = 0; id < cpuCount && result.complete; id += 1) {
      const car = sources[id]!;
      const arc = car.phase * CANYON_LOOP_LENGTH_M + car.direction * car.speed * timeS;
      const lap = Math.floor(arc / CANYON_LOOP_LENGTH_M);
      const wrapped = arc - lap * CANYON_LOOP_LENGTH_M;
      if (activeArcBins[Math.min(arcBinCount - 1, Math.floor(wrapped / ARC_BIN_M))] === 0) continue;
      if (!altitudeMayReach(id, arc, car.direction * car.speed, car.stream === 255 ? null : car.flow, car.homeY, car.climbA)) continue;
      if (!canyonBroadPhase(id, wrapped, lap, car.stream === 255 ? null : car.flow,
        car.homeX, car.homeY, car.driftA, car.climbA)) continue;
      consider(id, localRelativeSpeed(id, arc, car.direction * car.speed, car.stream === 255 ? null : car.flow));
    }
    for (let i = webCount; i < attributes.count && result.complete; i += 1) {
      const path = attributes.streamArcPhaseSeed[i * 4]!;
      if (path < IMPOSTOR_PATHS.length) {
        const arc = attributes.streamArcPhaseSeed[i * 4 + 1]! * CANYON_LOOP_LENGTH_M
          + IMPOSTOR_PATHS[path]![2]! * attributes.flow[i * 4 + 1]! * timeS;
        const lap = Math.floor(arc / CANYON_LOOP_LENGTH_M);
        const wrapped = arc - lap * CANYON_LOOP_LENGTH_M;
        if (activeArcBins[Math.min(arcBinCount - 1, Math.floor(wrapped / ARC_BIN_M))] === 0) continue;
        queryFlow.path = path;
        queryFlow.forkBits = path < STREAMS.length ? Math.round(attributes.route[i * 4]!) % 4 : 0;
        queryFlow.passPeriodS = Math.abs(attributes.flow[i * 4 + 2]!);
        queryFlow.bakedRowA = Math.round(attributes.route[i * 4]!);
        queryFlow.bakedRowB = Math.round(attributes.route[i * 4 + 1]!);
        queryFlow.hopStartM = attributes.route[i * 4 + 2]!;
        queryFlow.hopRampM = attributes.route[i * 4 + 3]!;
        queryFlow.passAmplitudeM = attributes.flow[i * 4 + 3]!;
        if (!altitudeMayReach(cpuCount + i, arc, IMPOSTOR_PATHS[path]![2]! * attributes.flow[i * 4 + 1]!, queryFlow, 0, 0)) continue;
        if (!canyonBroadPhase(cpuCount + i, wrapped, lap, queryFlow, 0, 0, 0, 0)) continue;
        consider(cpuCount + i, localRelativeSpeed(cpuCount + i, arc,
          IMPOSTOR_PATHS[path]![2]! * attributes.flow[i * 4 + 1]!, queryFlow));
      } else consider(cpuCount + i);
    }
    if (webs === null || !result.complete) return result;
    const cell = trafficWebReachCell(webs, center.x, center.y, center.z);
    const cells = webs.reachCells;
    const cx = cell % cells[0], cy = Math.floor(cell / cells[0]) % cells[1];
    const cz = Math.floor(cell / (cells[0] * cells[1]));
    const webRadiusM = motion === undefined ? radiusM : motion.radiusM + queryMotionSpeed * motion.horizonS;
    const reach = Math.ceil((webRadiusM + 64 + errorM(0, timeS)) / webs.reachCellM);
    generation = (generation + 1) >>> 0;
    if (generation === 0) { curveStamp.fill(0); generation = 1; }
    for (let z = Math.max(0, cz - reach); z <= Math.min(cells[2] - 1, cz + reach) && result.complete; z += 1) {
      for (let y = Math.max(0, cy - reach); y <= Math.min(cells[1] - 1, cy + reach) && result.complete; y += 1) {
        for (let x = Math.max(0, cx - reach); x <= Math.min(cells[0] - 1, cx + reach) && result.complete; x += 1) {
          const at = (z * cells[1] + y) * cells[0] + x;
          for (let n = webs.reachStart[at]!; n < webs.reachStart[at + 1]! && result.complete; n += 1) {
            const curve = webs.reachItems[n]!;
            if (curveStamp[curve] === generation) continue;
            curveStamp[curve] = generation;
            if (!webCurveMayReach(curve)) continue;
            const row = curve * 4;
            const limit = webRadiusM + webs.centreRadius[row + 3]! + 64 + errorM(0, timeS);
            const dx = webs.centreRadius[row]! - center.x;
            const dy = webs.centreRadius[row + 1]! - center.y;
            const dz = webs.centreRadius[row + 2]! - center.z;
            if (dx * dx + dy * dy + dz * dz > limit * limit) continue;
            for (let j = webStart[curve]!; j < webStart[curve + 1]! && result.complete; j += 1) consider(cpuCount + webRows[j]!);
          }
        }
      }
    }
    return result;
  }
  function segmentErrorM(id: number, durationS: number, timeS: number): number {
    checkId(id);
    const arcError = acceleration[id]! * durationS * durationS / 8;
    const tableError = id < cpuCount || attributes.streamArcPhaseSeed[(id - cpuCount) * 4] !== IMPOSTOR_WEB_PATH
      ? speeds[id]! * Math.abs(durationS) * 0.5 : 0;
    return errorM(id, timeS) + arcError + tableError;
  }
  const streamWarpRange = createStreamWarpRange(model.table);
  const streamWorldRange: StreamWarpRange = { minX: 0, maxX: 0, minZ: 0, maxZ: 0 };
  function streamWorldMayReach(id: number, arc: number, along: number, timeS: number, horizonS: number,
    minX: number, maxX: number, minZ: number, maxZ: number): boolean {
    if (streamWarpRange === null || !Number.isFinite(arc) || !Number.isFinite(along)
      || !Number.isFinite(timeS) || !Number.isFinite(horizonS) || horizonS < 0 || horizonS > 5
      || !Number.isFinite(minX) || !Number.isFinite(maxX) || !Number.isFinite(minZ) || !Number.isFinite(maxZ)
      || Math.abs(minX) > 1073741824 || Math.abs(maxX) > 1073741824
      || Math.abs(minZ) > 1073741824 || Math.abs(maxZ) > 1073741824) return true;
    const travel = along * horizonS, clockArc = along * timeS;
    if (!Number.isFinite(travel) || !Number.isFinite(clockArc)
      || Math.abs(arc) > 1073741824 || Math.abs(travel) > 1073741824 || Math.abs(clockArc) > 1073741824) return true;
    const end = arc + travel;
    const guard = 128 * Number.EPSILON * (Math.abs(arc) + 2 * Math.abs(clockArc) + Math.abs(travel) + CANYON_LOOP_LENGTH_M + 1) + 0.000001;
    if (!Number.isFinite(end) || !Number.isFinite(guard) || guard >= 1
      || !streamWarpRange(Math.min(arc, end) - guard, Math.max(arc, end) + guard, streamWorldRange)) return true;
    const padding = 341 + radii[id]! + segmentErrorM(id, 0, timeS)
      + Math.max(segmentErrorM(id, 1 / 30, timeS), segmentErrorM(id, 1 / 30, timeS + horizonS)) + 0.02;
    if (!Number.isFinite(padding) || padding < 341 || padding > 1073741824) return true;
    return streamWorldRange.maxX + padding >= minX && streamWorldRange.minX - padding <= maxX
      && streamWorldRange.maxZ + padding >= minZ && streamWorldRange.minZ - padding <= maxZ;
  }
  interface IndexedNeighborhoodState {
    counts: object; readonly cells: Set<number>; readonly curves: Set<number>;
  }
  const neighborhoodStates = new WeakMap<TrafficNeighborhoodWorkspace, IndexedNeighborhoodState>();
  interface RegionContext {
    timeS: number; center: TrafficForecastPoint; motion: TrafficForecastMotion;
    speed: number; endX: number; endY: number; endZ: number; reach: number; minY: number; maxY: number;
    minVx: number; maxVx: number; minVy: number; maxVy: number; minVz: number; maxVz: number;
  }
  const regionContexts = new WeakMap<TrafficNeighborhoodRegion, RegionContext>();
  function applyRegion(region: TrafficNeighborhoodRegion, timeS: number): void {
    const held = regionContexts.get(region);
    if (held && held.timeS === timeS) {
      queryCenter = held.center; queryMotion = held.motion; queryTimeS = timeS; queryRadiusM = region.radiusM;
      queryMotionSpeed = held.speed; queryEndX = held.endX; queryEndY = held.endY; queryEndZ = held.endZ;
      queryCurveReach = held.reach; queryMinY = held.minY; queryMaxY = held.maxY;
      playerMinVx = held.minVx; playerMaxVx = held.maxVx; playerMinVy = held.minVy; playerMaxVy = held.maxVy;
      playerMinVz = held.minVz; playerMaxVz = held.maxVz;
      return;
    }
    const path = region.path, last = region.steps * 3;
    queryCenter = { x: path[0]!, y: path[1]!, z: path[2]! };
    queryTimeS = timeS; queryRadiusM = region.radiusM;
    queryEndX = path[last]! - path[0]!; queryEndY = path[last + 1]! - path[1]!;
    queryEndZ = path[last + 2]! - path[2]!;
    queryMinY = queryMaxY = path[1]!; queryCurveReach = 0; queryMotionSpeed = 0;
    playerMinVx = playerMinVy = playerMinVz = Infinity;
    playerMaxVx = playerMaxVy = playerMaxVz = -Infinity;
    const length2 = queryEndX ** 2 + queryEndY ** 2 + queryEndZ ** 2;
    for (let at = 0; at <= last; at += 3) {
      queryMinY = Math.min(queryMinY, path[at + 1]!); queryMaxY = Math.max(queryMaxY, path[at + 1]!);
      const dx = path[at]! - path[0]!, dy = path[at + 1]! - path[1]!, dz = path[at + 2]! - path[2]!;
      const u = length2 ? clamp((dx * queryEndX + dy * queryEndY + dz * queryEndZ) / length2, 0, 1) : 0;
      queryCurveReach = Math.max(queryCurveReach, Math.sqrt((dx - u * queryEndX) ** 2
        + (dy - u * queryEndY) ** 2 + (dz - u * queryEndZ) ** 2));
      if (at) {
        const vx = (path[at]! - path[at - 3]!) * 30, vy = (path[at + 1]! - path[at - 2]!) * 30;
        const vz = (path[at + 2]! - path[at - 1]!) * 30;
        queryMotionSpeed = Math.max(queryMotionSpeed, Math.sqrt(vx * vx + vy * vy + vz * vz));
        playerMinVx = Math.min(playerMinVx, vx); playerMaxVx = Math.max(playerMaxVx, vx);
        playerMinVy = Math.min(playerMinVy, vy); playerMaxVy = Math.max(playerMaxVy, vy);
        playerMinVz = Math.min(playerMinVz, vz); playerMaxVz = Math.max(playerMaxVz, vz);
      }
    }
    queryMotion = { vx: 0, vy: 0, vz: 0, horizonS: region.steps / 30, radiusM: region.radiusM,
      path: path.subarray(0, last + 3), pathStepS: 1 / 30 };
    regionContexts.set(region, { timeS, center: queryCenter, motion: queryMotion,
      speed: queryMotionSpeed, endX: queryEndX, endY: queryEndY, endZ: queryEndZ, reach: queryCurveReach,
      minY: queryMinY, maxY: queryMaxY, minVx: playerMinVx, maxVx: playerMaxVx,
      minVy: playerMinVy, maxVy: playerMaxVy, minVz: playerMinVz, maxVz: playerMaxVz });
  }
  const backend: TrafficNeighborhoodBackend = {
    sample, position, radiusM: id => radii[id]!, segmentErrorM,
    visit(regions, timeS, workspace, candidate) {
      let held = neighborhoodStates.get(workspace);
      if (!held) { held = { counts: workspace.counts, cells: new Set(), curves: new Set() }; neighborhoodStates.set(workspace, held); }
      if (held.counts !== workspace.counts) { held.counts = workspace.counts; held.cells.clear(); held.curves.clear(); }
      const arcUnion = new Uint8Array(arcBinCount);
      let groupMinX = Infinity, groupMinY = Infinity, groupMinZ = Infinity;
      let groupMaxX = -Infinity, groupMaxY = -Infinity, groupMaxZ = -Infinity, groupSteps = 0;
      for (const region of regions) {
        workspace.counts.arcBinTests += arcBinCount;
        applyRegion(region, timeS); selectArcBins();
        for (let bin = 0; bin < arcBinCount; bin++) arcUnion[bin] ||= activeArcBins[bin]!;
        groupSteps = Math.max(groupSteps, region.steps);
        for (let point = 0; point <= region.steps; point++) {
          const at = point * 3, radius = region.radiusM;
          groupMinX = Math.min(groupMinX, region.path[at]! - radius); groupMaxX = Math.max(groupMaxX, region.path[at]! + radius);
          groupMinY = Math.min(groupMinY, region.path[at + 1]! - radius); groupMaxY = Math.max(groupMaxY, region.path[at + 1]! + radius);
          groupMinZ = Math.min(groupMinZ, region.path[at + 2]! - radius); groupMaxZ = Math.max(groupMaxZ, region.path[at + 2]! + radius);
        }
      }
      const group: GroupReach = { timeS, horizonS: groupSteps / 30, minY: groupMinY, maxY: groupMaxY,
        center: { x: (groupMinX + groupMaxX) * 0.5, y: (groupMinY + groupMaxY) * 0.5, z: (groupMinZ + groupMaxZ) * 0.5 },
        radiusM: Math.sqrt((groupMaxX - groupMinX) ** 2 + (groupMaxY - groupMinY) ** 2 + (groupMaxZ - groupMinZ) ** 2) * 0.5 };
      const canEnter = (id: number, arc: number, along: number, flow: FlowSample | null,
        homeX: number, homeY: number, drift: number, climb: number): boolean => {
        const lap = Math.floor(arc / CANYON_LOOP_LENGTH_M), wrapped = arc - lap * CANYON_LOOP_LENGTH_M;
        if (!arcUnion[Math.min(arcBinCount - 1, Math.floor(wrapped / ARC_BIN_M))]) return false;
        neighborhoodWork(workspace, 'boundsTests');
        if (!altitudeMayReach(id, arc, along, flow, homeY, climb, group)
          || !canyonBroadPhase(id, wrapped, lap, flow, homeX, homeY, drift, climb, group)) return false;
        if (flow === null) return true;
        neighborhoodWork(workspace, 'boundsTests');
        return streamWorldMayReach(id, arc, along, timeS, group.horizonS, groupMinX, groupMaxX, groupMinZ, groupMaxZ);
      };
      for (let id = 0; id < cpuCount && workspace.status === 'complete'; id++) {
        neighborhoodWork(workspace, 'sourceRowsVisited');
        const car = sources[id]!, along = car.direction * car.speed;
        if (canEnter(id, car.phase * CANYON_LOOP_LENGTH_M + along * timeS, along,
          car.stream === 255 ? null : car.flow, car.homeX, car.homeY, car.driftA, car.climbA)) candidate(id);
      }
      for (let i = webCount; i < attributes.count && workspace.status === 'complete'; i++) {
        neighborhoodWork(workspace, 'sourceRowsVisited');
        const id = cpuCount + i, path = attributes.streamArcPhaseSeed[i * 4]!;
        if (path < IMPOSTOR_PATHS.length) {
          const along = IMPOSTOR_PATHS[path]![2]! * attributes.flow[i * 4 + 1]!;
          const arc = attributes.streamArcPhaseSeed[i * 4 + 1]! * CANYON_LOOP_LENGTH_M + along * timeS;
          const lap = Math.floor(arc / CANYON_LOOP_LENGTH_M), wrapped = arc - lap * CANYON_LOOP_LENGTH_M;
          if (!arcUnion[Math.min(arcBinCount - 1, Math.floor(wrapped / ARC_BIN_M))]) continue;
          queryFlow.path = path; queryFlow.forkBits = path < STREAMS.length ? Math.round(attributes.route[i * 4]!) % 4 : 0;
          queryFlow.passPeriodS = Math.abs(attributes.flow[i * 4 + 2]!);
          queryFlow.bakedRowA = Math.round(attributes.route[i * 4]!); queryFlow.bakedRowB = Math.round(attributes.route[i * 4 + 1]!);
          queryFlow.hopStartM = attributes.route[i * 4 + 2]!; queryFlow.hopRampM = attributes.route[i * 4 + 3]!;
          queryFlow.passAmplitudeM = attributes.flow[i * 4 + 3]!;
          if (canEnter(id, arc, along, queryFlow, 0, 0, 0, 0)) candidate(id);
        } else candidate(id);
      }
      if (!webs || workspace.status !== 'complete') return;
      for (const region of regions) {
        let minX = Infinity, minY = Infinity, minZ = Infinity, maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
        for (let at = 0; at <= region.steps * 3; at += 3) {
          minX = Math.min(minX, region.path[at]!); maxX = Math.max(maxX, region.path[at]!);
          minY = Math.min(minY, region.path[at + 1]!); maxY = Math.max(maxY, region.path[at + 1]!);
          minZ = Math.min(minZ, region.path[at + 2]!); maxZ = Math.max(maxZ, region.path[at + 2]!);
        }
        const pad = region.radiusM + maximumRadiusM + errorM(0, timeS + region.steps / 30) + 1;
        const lo = trafficWebReachCell(webs, minX - pad, minY - pad, minZ - pad);
        const hi = trafficWebReachCell(webs, maxX + pad, maxY + pad, maxZ + pad), cells = webs.reachCells;
        const x0 = lo % cells[0], y0 = Math.floor(lo / cells[0]) % cells[1], z0 = Math.floor(lo / (cells[0] * cells[1]));
        const x1 = hi % cells[0], y1 = Math.floor(hi / cells[0]) % cells[1], z1 = Math.floor(hi / (cells[0] * cells[1]));
        for (let z = z0; z <= z1; z++) for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
          const cell = (z * cells[1] + y) * cells[0] + x;
          if (held.cells.has(cell)) continue;
          neighborhoodWork(workspace, 'cellVisits'); held.cells.add(cell);
          for (let n = webs.reachStart[cell]!; n < webs.reachStart[cell + 1]!; n++) {
            neighborhoodWork(workspace, 'curveVisits'); held.curves.add(webs.reachItems[n]!);
          }
        }
      }
      // New tubes also test curves which were loaded through an earlier tube's cells.
      for (const curve of held.curves) {
        let touches = false;
        for (const region of regions) {
          neighborhoodWork(workspace, 'boundsTests'); applyRegion(region, timeS);
          if (webCurveMayReach(curve)) { touches = true; break; }
        }
        if (!touches) continue;
        for (let n = webStart[curve]!; n < webStart[curve + 1]! && workspace.status === 'complete'; n++) {
          neighborhoodWork(workspace, 'sourceRowsVisited'); candidate(cpuCount + webRows[n]!);
        }
      }
    },
  };
  const forecast: TrafficForecast = Object.freeze({ cpuCount, count, sample, query,
    neighborhood: (request: TrafficNeighborhoodRequest, workspace: TrafficNeighborhoodWorkspace) => collectTrafficNeighborhood(backend, request, workspace),
    position(id: number, timeS: number, out: TrafficForecastPoint): void { checkId(id); position(id, timeS, out); },
    radiusM(id: number): number { checkId(id); return radii[id]!; },
    segmentErrorM,
  });
  forecastCache.set(cacheKey, forecast);
  return forecast;
}
