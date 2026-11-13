import { skyMath as Math } from '../world/pinnedMath';
import { deriveBlockBoxes, type SkyriverBlockBox } from '../sim/derive';
import { buildSkyriverSolidIndex, type SkyriverSolidIndex } from '../world/solidQuery';
import {
  CANYON_LOOP_LENGTH_M,
  CANYON_TABLE_PITCH_M,
  canyonHeading,
  warpCanyon,
  type WarpOut,
} from './canyonWarp';

export const TRAFFIC_CORRIDOR_FLOAT_MARGIN_M = 1;
export const TRAFFIC_CORRIDOR_HALF_M = 340;

export interface TrafficCorridorAccounting {
  readonly eligible: number;
}

/** The complete source geometry and its complete broad phase. */
export interface TrafficCorridorObstacles {
  readonly seed: number;
  readonly componentCount: number;
  readonly ownerIds: readonly number[];
  readonly ownerDigest: string;
  readonly accounting: TrafficCorridorAccounting;
  readonly components: readonly SkyriverBlockBox[];
  readonly index: SkyriverSolidIndex;
}

export interface TrafficWorldPoint {
  x: number;
  y: number;
  z: number;
}

/**
 * How a route tube's source footprint is bounded.
 *   - `cpu-hull-cube`: world-axis cube of the source reach around the bounded centre (CPU cars).
 *   - `gpu-lamp-oriented-box`: the canyon GPU lamp boxes, with their complete orientation proof.
 *   - `gpu-lamp-world-cube`: world-axis cube of the source reach around the bounded centre of a GPU
 *     car's route. The cube contains every hull corner and both lamp boxes at any orientation, so a
 *     world-space route needs no canyon heading proof to be certified (T4 city webs).
 */
export type TrafficRouteFootprintKind = 'cpu-hull-cube' | 'gpu-lamp-oriented-box' | 'gpu-lamp-world-cube';

export interface TrafficAxisBounds {
  readonly minX: number;
  readonly maxX: number;
  readonly minY: number;
  readonly maxY: number;
  readonly minZ: number;
  readonly maxZ: number;
}

export interface TrafficRouteRowSlopeRange {
  readonly row: number;
  readonly dxdv: readonly [number, number];
  readonly dydv: readonly [number, number];
}

export interface TrafficRouteForkRange {
  readonly row: number;
  readonly weight: readonly [number, number];
  readonly rate: readonly [number, number];
}

/** Inputs that prove the complete uploaded GPU lamp direction range. */
export interface TrafficGpuLampOrientationProof {
  readonly originBounds: TrafficAxisBounds;
  readonly warpHeadingRangeRad: readonly [number, number];
  readonly rowSlopeRanges: readonly TrafficRouteRowSlopeRange[];
  readonly forkWeightRanges: readonly TrafficRouteForkRange[];
  readonly forkRateRanges: readonly TrafficRouteForkRange[];
  readonly hopWeightRange: readonly [number, number];
  readonly hopRateRange: readonly [number, number];
  readonly alongSpeedRangeMps: readonly [number, number];
  readonly passRateRangeMps: readonly [number, number];
  readonly driftRateRangeMps: readonly [number, number];
  readonly bobRateRangeMps: readonly [number, number];
  readonly normalizedLateralRatio: readonly [number, number];
  readonly normalizedVerticalRatio: readonly [number, number];
  readonly yawRangeRad: readonly [number, number];
  readonly pitchRangeRad: readonly [number, number];
}

interface TrafficRouteTubeBase {
  readonly routeClass: string;
  readonly routeId: number;
  readonly lapParity?: 'even' | 'odd';
  readonly sourceIds: readonly number[];
  readonly nativeIds: readonly number[];
  readonly arcStartM: number;
  readonly arcEndM: number;
  readonly minX: number;
  readonly maxX: number;
  readonly minY: number;
  readonly maxY: number;
  readonly minZ: number;
  readonly maxZ: number;
  readonly reachM: number;
}

/** Bounds of the source centre over one complete interval. */
export type TrafficRouteTube = TrafficRouteTubeBase & (
  | Readonly<{ footprintKind: 'cpu-hull-cube' }>
  | Readonly<{ footprintKind: 'gpu-lamp-world-cube' }>
  | Readonly<{
    footprintKind: 'gpu-lamp-oriented-box';
    lampSide: 'front' | 'rear';
    orientationProof: TrafficGpuLampOrientationProof;
  }>
);

export interface TrafficPathRowBounds {
  readonly x: readonly [number, number];
  readonly y: readonly [number, number];
  readonly dxdv: readonly [number, number];
  readonly dydv: readonly [number, number];
}

export interface TrafficRouteClassCount {
  readonly routeClass: string;
  readonly tubeCount: number;
}

export interface TrafficRouteFootprintCount {
  readonly footprintKind: TrafficRouteFootprintKind;
  readonly lampSide?: 'front' | 'rear';
  readonly tubeCount: number;
}

export interface TrafficRouteCertificate {
  readonly seed: number;
  readonly componentCount: number;
  readonly ownerIds: readonly number[];
  readonly ownerDigest: string;
  readonly accounting: TrafficCorridorAccounting;
  readonly tubeCount: number;
  readonly tubeDigest: string;
  readonly routeClasses: readonly TrafficRouteClassCount[];
  readonly footprints: readonly TrafficRouteFootprintCount[];
  readonly candidatePairCount: number;
  readonly excludedPairCount: number;
  readonly overlapPairCount: 0;
  /** Replays the exact source tubes and full-index pair counts used by this certificate. */
  forEachTube(visit: (tube: TrafficRouteTube, candidatePairCount: number) => void): void;
}

export type TrafficRouteBlockerCheck = (
  obstacles: TrafficCorridorObstacles,
  tube: TrafficRouteTube,
  onTest?: (componentIndex: number) => void,
) => number | null;

export interface TrafficLateralDomain {
  readonly left: number;
  readonly right: number;
}

export interface TrafficEscortClearance {
  place(x: number, y: number, z: number, reachM: number, out: TrafficWorldPoint): TrafficWorldPoint;
  follow(
    from: TrafficWorldPoint,
    goal: TrafficWorldPoint,
    reachM: number,
    maxStepM: number,
    out: TrafficWorldPoint,
  ): TrafficWorldPoint;
  sweep(
    from: TrafficWorldPoint,
    goal: TrafficWorldPoint,
    reachM: number,
    maxStepM: number,
    out: TrafficWorldPoint,
  ): TrafficWorldPoint;
  isClear(x: number, y: number, z: number, reachM: number): boolean;
  blockerId(x: number, y: number, z: number, reachM: number): number | null;
}

interface ObstacleRuntime {
  readonly stamp: Int32Array;
  epoch: number;
}

/**
 * Component bounds packed flat, six numbers each, built once per owner set and cached.
 *
 * The point query runs once for every car every frame. Its candidate list is short — the measured
 * mean is under five components for a car-sized box — so the cost is per-query overhead, not scan: a
 * WeakMap lookup, a visitor closure, an epoch bump, a stamp write per candidate, and six property
 * loads on a frozen object per candidate. This array removes the property loads and lets the inner
 * loop stay on one typed array. The values are copied, so every comparison is on the same number
 * the component carries, and the memory is one flat array of 6 x componentCount, not a grid.
 */
const packedComponentBounds = new WeakMap<TrafficCorridorObstacles, Float64Array>();

/**
 * One-entry memo in front of the map. Production holds one owner set, so the identity test hits on
 * every query and the map lookup stays out of the per-car path. A miss falls back to the map.
 */
let lastBoundsOwner: TrafficCorridorObstacles | null = null;
let lastBounds: Float64Array | null = null;

function componentBounds(obstacles: TrafficCorridorObstacles): Float64Array {
  if (obstacles === lastBoundsOwner && lastBounds !== null) return lastBounds;
  const cached = packedComponentBounds.get(obstacles);
  if (cached !== undefined) {
    lastBoundsOwner = obstacles;
    lastBounds = cached;
    return cached;
  }
  const packed = new Float64Array(obstacles.componentCount * 6);
  for (let component = 0; component < obstacles.componentCount; component += 1) {
    const box = obstacles.components[component]!;
    const at = component * 6;
    packed[at] = box.minX;
    packed[at + 1] = box.maxX;
    packed[at + 2] = box.minY;
    packed[at + 3] = box.maxY;
    packed[at + 4] = box.minZ;
    packed[at + 5] = box.maxZ;
  }
  packedComponentBounds.set(obstacles, packed);
  lastBoundsOwner = obstacles;
  lastBounds = packed;
  return packed;
}

const obstacleCache = new Map<number, TrafficCorridorObstacles>();
const obstacleRuntime = new WeakMap<TrafficCorridorObstacles, ObstacleRuntime>();
const immutableTrafficObstacleAuthorities = new WeakSet<TrafficCorridorObstacles>();
const immutableTrafficTubes = new WeakSet<TrafficRouteTube>();
const floatBits = new DataView(new ArrayBuffer(8));
const EMPTY_SOURCE_IDS: readonly number[] = Object.freeze([]);
const validatedImmutableIdArrays = new WeakSet<readonly number[]>([EMPTY_SOURCE_IDS]);
const sourceCohortDigestCache = new WeakMap<readonly number[], number>();

interface TrafficTubeCheckResult {
  readonly obstacles: TrafficCorridorObstacles;
  readonly blockerId: number | null;
  readonly candidateComponentIndices: readonly number[];
}

function frozenRange(value: readonly [number, number]): readonly [number, number] {
  return Object.freeze([value[0], value[1]]);
}

function frozenPair(value: unknown): value is readonly [number, number] {
  return Array.isArray(value) && value.length === 2 && Object.isFrozen(value)
    && value.every((item) => typeof item === 'number');
}

function cacheableTrafficTube(tube: TrafficRouteTube): boolean {
  if (immutableTrafficTubes.has(tube)) return true;
  if (!Object.isFrozen(tube) || !Object.isFrozen(tube.sourceIds) || !Object.isFrozen(tube.nativeIds)) return false;
  if (tube.footprintKind === 'cpu-hull-cube' || tube.footprintKind === 'gpu-lamp-world-cube') {
    immutableTrafficTubes.add(tube);
    return true;
  }
  const proof = tube.orientationProof;
  const immutable = Object.isFrozen(proof) && Object.isFrozen(proof.originBounds)
    && frozenPair(proof.warpHeadingRangeRad) && frozenPair(proof.hopWeightRange)
    && frozenPair(proof.hopRateRange) && frozenPair(proof.alongSpeedRangeMps)
    && frozenPair(proof.passRateRangeMps) && frozenPair(proof.driftRateRangeMps)
    && frozenPair(proof.bobRateRangeMps) && frozenPair(proof.normalizedLateralRatio)
    && frozenPair(proof.normalizedVerticalRatio) && frozenPair(proof.yawRangeRad)
    && frozenPair(proof.pitchRangeRad) && Object.isFrozen(proof.rowSlopeRanges)
    && proof.rowSlopeRanges.every((row) => Object.isFrozen(row)
      && frozenPair(row.dxdv) && frozenPair(row.dydv))
    && Object.isFrozen(proof.forkWeightRanges)
    && proof.forkWeightRanges.every((fork) => Object.isFrozen(fork)
      && frozenPair(fork.weight) && frozenPair(fork.rate))
    && Object.isFrozen(proof.forkRateRanges)
    && proof.forkRateRanges.every((fork) => Object.isFrozen(fork)
      && frozenPair(fork.weight) && frozenPair(fork.rate));
  if (immutable) immutableTrafficTubes.add(tube);
  return immutable;
}

function fnvStep(hash: number, value: number): number {
  floatBits.setFloat64(0, value, false);
  const high = floatBits.getUint32(0, false);
  const low = floatBits.getUint32(4, false);
  // Keep the same eight bytes and the same order.
  let next = Math.imul(hash ^ (high >>> 24), 0x01000193) >>> 0;
  next = Math.imul(next ^ ((high >>> 16) & 255), 0x01000193) >>> 0;
  next = Math.imul(next ^ ((high >>> 8) & 255), 0x01000193) >>> 0;
  next = Math.imul(next ^ (high & 255), 0x01000193) >>> 0;
  next = Math.imul(next ^ (low >>> 24), 0x01000193) >>> 0;
  next = Math.imul(next ^ ((low >>> 16) & 255), 0x01000193) >>> 0;
  next = Math.imul(next ^ ((low >>> 8) & 255), 0x01000193) >>> 0;
  return Math.imul(next ^ (low & 255), 0x01000193) >>> 0;
}

/** Cache only frozen arrays with one own data property per slot. */
function hasInvalidSortedIds(ids: readonly number[]): boolean {
  if (validatedImmutableIdArrays.has(ids)) return false;
  const invalid = ids.some((id, index) => !Number.isInteger(id) || id < 0 || (index > 0 && ids[index - 1]! >= id));
  if (!invalid && Object.isFrozen(ids)) {
    for (let index = 0; index < ids.length; index += 1) {
      const element = Object.getOwnPropertyDescriptor(ids, index);
      if (element === undefined || !('value' in element)) return false;
    }
    validatedImmutableIdArrays.add(ids);
  }
  return invalid;
}

function sourceCohortDigest(ids: readonly number[]): number {
  if (Object.isFrozen(ids)) {
    const cached = sourceCohortDigestCache.get(ids);
    if (cached !== undefined) return cached;
    let cohort = fnvStep(0x811c9dc5, ids.length);
    for (const id of ids) cohort = fnvStep(cohort, id);
    sourceCohortDigestCache.set(ids, cohort);
    return cohort;
  }
  let cohort = fnvStep(0x811c9dc5, ids.length);
  for (const id of ids) cohort = fnvStep(cohort, id);
  return cohort;
}

function ownerDigest(boxes: readonly SkyriverBlockBox[]): string {
  let hash = 0x811c9dc5;
  for (const box of boxes) {
    hash = fnvStep(hash, box.id);
    hash = fnvStep(hash, box.minX);
    hash = fnvStep(hash, box.maxX);
    hash = fnvStep(hash, box.minY);
    hash = fnvStep(hash, box.maxY);
    hash = fnvStep(hash, box.minZ);
    hash = fnvStep(hash, box.maxZ);
  }
  return hash.toString(16).padStart(8, '0');
}

/** Keep every source component. Route fragments do not change owner counts. */
export function deriveTrafficCorridorObstacles(seed: number): TrafficCorridorObstacles {
  if (!Number.isInteger(seed) || seed < 0 || seed > 0xffffffff) throw new Error('SKYRIVER_SEED_INVALID');
  const cached = obstacleCache.get(seed);
  if (cached !== undefined) return cached;
  const components = deriveBlockBoxes(seed);
  if (components.length === 0) throw new Error('SKYRIVER_TRAFFIC_COMPONENTS_EMPTY');
  const ownerIds = Object.freeze(components.map((box) => box.id));
  const result: TrafficCorridorObstacles = Object.freeze({
    seed,
    componentCount: components.length,
    ownerIds,
    ownerDigest: ownerDigest(components),
    accounting: Object.freeze({ eligible: components.length }),
    components,
    index: buildSkyriverSolidIndex(components),
  });
  obstacleRuntime.set(result, { stamp: new Int32Array(components.length), epoch: 0 });
  if (Object.isFrozen(components) && Object.isFrozen(result.ownerIds) && Object.isFrozen(result.index)
    && components.every((box) => Object.isFrozen(box) && Object.isFrozen(box.matrix))) {
    immutableTrafficObstacleAuthorities.add(result);
  }
  obstacleCache.set(seed, result);
  return result;
}

function nextEpoch(runtime: ObstacleRuntime): number {
  runtime.epoch += 1;
  if (runtime.epoch >= 0x7ffffffe) {
    runtime.stamp.fill(0);
    runtime.epoch = 1;
  }
  return runtime.epoch;
}

function forEachIndexedComponent(
  obstacles: TrafficCorridorObstacles,
  minX: number,
  maxX: number,
  minZ: number,
  maxZ: number,
  visit: (box: SkyriverBlockBox, componentIndex: number) => boolean,
): boolean {
  const { index, components } = obstacles;
  const runtime = obstacleRuntime.get(obstacles);
  if (runtime === undefined) throw new Error('SKYRIVER_TRAFFIC_INDEX_RUNTIME_MISSING');
  const epoch = nextEpoch(runtime);
  const gx0 = Math.max(0, Math.min(index.cellsX - 1, Math.floor((minX - index.originX) / index.cellSizeM)));
  const gx1 = Math.max(0, Math.min(index.cellsX - 1, Math.floor((maxX - index.originX) / index.cellSizeM)));
  const gz0 = Math.max(0, Math.min(index.cellsZ - 1, Math.floor((minZ - index.originZ) / index.cellSizeM)));
  const gz1 = Math.max(0, Math.min(index.cellsZ - 1, Math.floor((maxZ - index.originZ) / index.cellSizeM)));
  for (let gz = gz0; gz <= gz1; gz += 1) {
    const row = gz * index.cellsX;
    for (let gx = gx0; gx <= gx1; gx += 1) {
      const cell = row + gx;
      for (let slot = index.cellStart[cell]!; slot < index.cellStart[cell + 1]!; slot += 1) {
        const componentIndex = index.cellItems[slot]!;
        if (runtime.stamp[componentIndex] === epoch) continue;
        runtime.stamp[componentIndex] = epoch;
        const box = components[componentIndex]!;
        if (box.maxX < minX || box.minX > maxX || box.maxZ < minZ || box.minZ > maxZ) continue;
        if (visit(box, componentIndex)) return true;
      }
    }
  }
  return false;
}

export function intervalProduct(aMin: number, aMax: number, bMin: number, bMax: number): readonly [number, number] {
  const a = aMin * bMin;
  const b = aMin * bMax;
  const c = aMax * bMin;
  const d = aMax * bMax;
  return [Math.min(a, b, c, d), Math.max(a, b, c, d)];
}

export function trigRange(minAngle: number, maxAngle: number, cosine: boolean): readonly [number, number] {
  if (maxAngle - minAngle >= Math.PI * 2) return [-1, 1];
  const fn = cosine ? Math.cos : Math.sin;
  let min = Math.min(fn(minAngle), fn(maxAngle));
  let max = Math.max(fn(minAngle), fn(maxAngle));
  const offset = cosine ? 0 : Math.PI * 0.5;
  const first = Math.ceil((minAngle - offset) / Math.PI);
  const last = Math.floor((maxAngle - offset) / Math.PI);
  for (let k = first; k <= last; k += 1) {
    const value = fn(offset + k * Math.PI);
    min = Math.min(min, value);
    max = Math.max(max, value);
  }
  return [min, max];
}

export function normalizeLinearComponentRange(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  component: 'x' | 'y',
): readonly [number, number] {
  const dx = bx - ax;
  const dy = by - ay;
  const lengthSqAt = (t: number): number => {
    const x = ax + dx * t;
    const y = ay + dy * t;
    return x * x + y * y;
  };
  const tMin = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / Math.max(1e-30, dx * dx + dy * dy)));
  if (lengthSqAt(tMin) <= 1e-12) throw new Error('SKYRIVER_TRAFFIC_HEADING_INTERVAL_ZERO');
  const candidates = [0, 1];
  const otherStart = component === 'x' ? ay : ax;
  const otherDelta = component === 'x' ? dy : dx;
  if (otherDelta !== 0) {
    const zero = -otherStart / otherDelta;
    if (zero > 0 && zero < 1) candidates.push(zero);
  }
  const values: number[] = [];
  for (const t of candidates) {
    const x = ax + dx * t;
    const y = ay + dy * t;
    const length = Math.hypot(x, y);
    values.push((component === 'x' ? x : y) / length);
  }
  return [Math.min(...values), Math.max(...values)];
}

function rangeAtLinearEndpoints(
  data: ArrayLike<number>,
  width: number,
  row: number,
  interval: number,
  component: number,
  fractionStart: number,
  fractionEnd: number,
): readonly [number, number] {
  const first = (row * width + interval) * 4 + component;
  const last = first + 4;
  const start = data[first]! + (data[last]! - data[first]!) * fractionStart;
  const end = data[first]! + (data[last]! - data[first]!) * fractionEnd;
  if (![start, end].every(Number.isFinite)) throw new Error('SKYRIVER_TRAFFIC_TABLE_VALUE_INVALID');
  return [Math.min(start, end), Math.max(start, end)];
}

/** Exact endpoint bounds for one linearly interpolated Float32 path-table row. */
export function trafficPathRowBounds(
  data: ArrayLike<number>,
  width: number,
  row: number,
  interval: number,
  fractionStart: number,
  fractionEnd: number,
): TrafficPathRowBounds {
  if (!Number.isInteger(width) || width < 2 || !Number.isInteger(row) || row < 0
    || !Number.isInteger(interval) || interval < 0 || interval + 1 >= width
    || ![fractionStart, fractionEnd].every(Number.isFinite)
    || fractionStart < 0 || fractionEnd > 1 || fractionStart >= fractionEnd) {
    throw new Error('SKYRIVER_TRAFFIC_PATH_ROW_RANGE_INVALID');
  }
  return Object.freeze({
    x: frozenRange(rangeAtLinearEndpoints(data, width, row, interval, 0, fractionStart, fractionEnd)),
    y: frozenRange(rangeAtLinearEndpoints(data, width, row, interval, 1, fractionStart, fractionEnd)),
    dxdv: frozenRange(rangeAtLinearEndpoints(data, width, row, interval, 2, fractionStart, fractionEnd)),
    dydv: frozenRange(rangeAtLinearEndpoints(data, width, row, interval, 3, fractionStart, fractionEnd)),
  });
}

/** Exact heading range of the normalized Float32 warp vector over one table fragment. */
export function trafficWarpHeadingRangeRad(
  data: ArrayLike<number>,
  width: number,
  warpRow: number,
  interval: number,
  fractionStart: number,
  fractionEnd: number,
): readonly [number, number] {
  if (!Number.isInteger(width) || width < 2 || !Number.isInteger(warpRow) || warpRow < 0
    || !Number.isInteger(interval) || interval < 0 || interval + 1 >= width
    || ![fractionStart, fractionEnd].every(Number.isFinite)
    || fractionStart < 0 || fractionEnd > 1 || fractionStart >= fractionEnd) {
    throw new Error('SKYRIVER_TRAFFIC_WARP_HEADING_RANGE_INVALID');
  }
  const first = (warpRow * width + interval) * 4 + 2;
  const last = first + 4;
  const at = (component: number, fraction: number): number =>
    data[first + component]! + (data[last + component]! - data[first + component]!) * fraction;
  const c0 = at(0, fractionStart);
  const s0 = at(1, fractionStart);
  const c1 = at(0, fractionEnd);
  const s1 = at(1, fractionEnd);
  const dx = c1 - c0;
  const dy = s1 - s0;
  const nearest = Math.max(0, Math.min(1, -(c0 * dx + s0 * dy) / Math.max(1e-30, dx * dx + dy * dy)));
  const minimumLength = Math.hypot(c0 + dx * nearest, s0 + dy * nearest);
  if (!(minimumLength > 1e-8) || ![c0, s0, c1, s1].every(Number.isFinite)) {
    throw new Error('SKYRIVER_TRAFFIC_WARP_HEADING_ZERO');
  }
  let start = Math.atan2(s0, c0);
  let end = Math.atan2(s1, c1);
  while (end - start > Math.PI) end -= Math.PI * 2;
  while (end - start < -Math.PI) end += Math.PI * 2;
  return frozenRange([Math.min(start, end), Math.max(start, end)]);
}

export interface TrafficGpuLampBoxProfile {
  readonly centreXM: number;
  readonly kind: 'pair' | 'bar';
  readonly yM: number;
  readonly zM: number;
  readonly widthM: number;
  readonly heightM: number;
}

export interface TrafficGpuLampTubeInput {
  readonly lampSide: 'front' | 'rear';
  readonly profile: TrafficGpuLampBoxProfile;
  readonly scaleRangeM: readonly [number, number];
  readonly orientationProof: Omit<TrafficGpuLampOrientationProof, 'originBounds'>;
}

function absoluteRange(range: readonly [number, number]): readonly [number, number] {
  const maximum = Math.max(Math.abs(range[0]), Math.abs(range[1]));
  const minimum = range[0] <= 0 && range[1] >= 0 ? 0 : Math.min(Math.abs(range[0]), Math.abs(range[1]));
  return [minimum, maximum];
}

/** Apply one proved forward and pitch interval to the full physical lamp Box3. */
export function trafficGpuLampBoxTube(
  originTube: TrafficRouteTube,
  input: TrafficGpuLampTubeInput,
): TrafficRouteTube {
  if (originTube.footprintKind !== 'cpu-hull-cube'
    || ![input.profile.centreXM, input.profile.yM, input.profile.zM, input.profile.widthM,
      input.profile.heightM, ...input.scaleRangeM].every(Number.isFinite)
    || input.profile.widthM <= 0 || input.profile.heightM <= 0
    || input.scaleRangeM[0] <= 0 || input.scaleRangeM[0] > input.scaleRangeM[1]
    || input.orientationProof.yawRangeRad[0] > input.orientationProof.yawRangeRad[1]
    || input.orientationProof.pitchRangeRad[0] > input.orientationProof.pitchRangeRad[1]) {
    throw new Error('SKYRIVER_TRAFFIC_GPU_LAMP_TUBE_INPUT_INVALID');
  }
  const yaw = input.orientationProof.yawRangeRad;
  const pitch = input.orientationProof.pitchRangeRad;
  const sinYaw = trigRange(yaw[0], yaw[1], false);
  const cosYaw = trigRange(yaw[0], yaw[1], true);
  const sinPitch = trigRange(pitch[0], pitch[1], false);
  const cosPitch = trigRange(pitch[0], pitch[1], true);
  const forwardX = intervalProduct(sinYaw[0], sinYaw[1], cosPitch[0], cosPitch[1]);
  const forwardY = sinPitch;
  const forwardZ = intervalProduct(cosYaw[0], cosYaw[1], cosPitch[0], cosPitch[1]);
  const rightX = cosYaw;
  const rightY: readonly [number, number] = [0, 0];
  const rightZ: readonly [number, number] = [-sinYaw[1], -sinYaw[0]];
  const upX = intervalProduct(-sinYaw[1], -sinYaw[0], sinPitch[0], sinPitch[1]);
  const upY = cosPitch;
  const upZ = intervalProduct(-cosYaw[1], -cosYaw[0], sinPitch[0], sinPitch[1]);
  const scale = input.scaleRangeM;
  const width = (input.profile.kind === 'pair' ? Math.abs(input.profile.centreXM) : 0) + input.profile.widthM * 0.5;
  const height = input.profile.heightM * 0.5;
  const scaledWidth = intervalProduct(scale[0], scale[1], width, width);
  const scaledHeight = intervalProduct(scale[0], scale[1], height, height);
  const centreAxis = (forward: readonly [number, number], up: readonly [number, number]): readonly [number, number] => {
    const forwardOffset = intervalProduct(scale[0], scale[1], input.profile.zM * forward[0], input.profile.zM * forward[1]);
    const upOffset = intervalProduct(scale[0], scale[1], input.profile.yM * up[0], input.profile.yM * up[1]);
    return [forwardOffset[0] + upOffset[0], forwardOffset[1] + upOffset[1]];
  };
  const extent = (
    right: readonly [number, number],
    up: readonly [number, number],
    forward: readonly [number, number],
  ): number => {
    const rightExtent = intervalProduct(scaledWidth[0], scaledWidth[1], ...absoluteRange(right));
    const upExtent = intervalProduct(scaledHeight[0], scaledHeight[1], ...absoluteRange(up));
    const forwardExtent = absoluteRange(forward)[1] * 0.05;
    return rightExtent[1] + upExtent[1] + forwardExtent;
  };
  const offsetX = centreAxis(forwardX, upX);
  const offsetY = centreAxis(forwardY, upY);
  const offsetZ = centreAxis(forwardZ, upZ);
  const extentX = extent(rightX, upX, forwardX);
  const extentY = extent(rightY, upY, forwardY);
  const extentZ = extent(rightZ, upZ, forwardZ);
  const originBounds: TrafficAxisBounds = Object.freeze({
    minX: originTube.minX, maxX: originTube.maxX,
    minY: originTube.minY, maxY: originTube.maxY,
    minZ: originTube.minZ, maxZ: originTube.maxZ,
  });
  const orientationProof: TrafficGpuLampOrientationProof = Object.freeze({
    ...input.orientationProof,
    originBounds,
  });
  return Object.freeze({
    ...originTube,
    footprintKind: 'gpu-lamp-oriented-box',
    lampSide: input.lampSide,
    orientationProof,
    minX: originTube.minX + offsetX[0] - extentX,
    maxX: originTube.maxX + offsetX[1] + extentX,
    minY: originTube.minY + offsetY[0] - extentY,
    maxY: originTube.maxY + offsetY[1] + extentY,
    minZ: originTube.minZ + offsetZ[0] - extentZ,
    maxZ: originTube.maxZ + offsetZ[1] + extentZ,
    reachM: 0,
  });
}

/** Bound one WARP_ROW interpolation and one or two path rows from the uploaded Float32 table. */
export function trafficPathTableTube(
  data: ArrayLike<number>,
  width: number,
  warpRow: number,
  interval: number,
  pathRows: readonly number[],
  lateralAddMinM: number,
  lateralAddMaxM: number,
  verticalAddMinM: number,
  verticalAddMaxM: number,
  reachM: number,
  routeClass: string,
  routeId: number,
  fractionStart = 0,
  fractionEnd = 1,
  sourceIds: readonly number[] = EMPTY_SOURCE_IDS,
  nativeIds: readonly number[] = EMPTY_SOURCE_IDS,
  rowBlendWeightRange?: readonly [number, number],
  footprintKind: 'cpu-hull-cube' = 'cpu-hull-cube',
  lapParity?: 'even' | 'odd',
): TrafficRouteTube {
  if (!Number.isInteger(width) || width < 2 || !Number.isInteger(warpRow) || warpRow < 0
    || !Number.isInteger(interval) || interval < 0 || interval + 1 >= width || pathRows.length === 0
    || ![lateralAddMinM, lateralAddMaxM, verticalAddMinM, verticalAddMaxM, reachM, fractionStart, fractionEnd].every(Number.isFinite)
    || lateralAddMinM > lateralAddMaxM || verticalAddMinM > verticalAddMaxM || reachM < 0
    || (rowBlendWeightRange !== undefined && (pathRows.length !== 2 || rowBlendWeightRange.length !== 2
      || !rowBlendWeightRange.every(Number.isFinite) || rowBlendWeightRange[0]! < 0
      || rowBlendWeightRange[1]! > 1 || rowBlendWeightRange[0]! > rowBlendWeightRange[1]!))
    || hasInvalidSortedIds(sourceIds)
    || hasInvalidSortedIds(nativeIds)) {
    throw new Error('SKYRIVER_TRAFFIC_TABLE_TUBE_INPUT_INVALID');
  }
  if (fractionStart < 0 || fractionEnd > 1 || fractionStart >= fractionEnd) {
    throw new Error('SKYRIVER_TRAFFIC_TABLE_TUBE_RANGE_INVALID');
  }
  const warp0 = (warpRow * width + interval) * 4;
  const warp1 = warp0 + 4;
  const at = (a: number, b: number, fraction: number): number => a + (b - a) * fraction;
  const warpStart = [0, 1, 2, 3].map((component) => at(data[warp0 + component]!, data[warp1 + component]!, fractionStart));
  const warpEnd = [0, 1, 2, 3].map((component) => at(data[warp0 + component]!, data[warp1 + component]!, fractionEnd));
  const baseXMin = Math.min(warpStart[0]!, warpEnd[0]!);
  const baseXMax = Math.max(warpStart[0]!, warpEnd[0]!);
  const baseZMin = Math.min(warpStart[1]!, warpEnd[1]!);
  const baseZMax = Math.max(warpStart[1]!, warpEnd[1]!);
  const cos = normalizeLinearComponentRange(warpStart[2]!, warpStart[3]!, warpEnd[2]!, warpEnd[3]!, 'x');
  const sin = normalizeLinearComponentRange(warpStart[2]!, warpStart[3]!, warpEnd[2]!, warpEnd[3]!, 'y');
  const rowRanges: Array<Readonly<{ latMin: number; latMax: number; yMin: number; yMax: number }>> = [];
  for (const row of pathRows) {
    if (!Number.isInteger(row) || row < 0) throw new Error('SKYRIVER_TRAFFIC_PATH_ROW_INVALID');
    const a = (row * width + interval) * 4;
    const b = a + 4;
    const latStart = at(data[a]!, data[b]!, fractionStart);
    const latEnd = at(data[a]!, data[b]!, fractionEnd);
    const yStart = at(data[a + 1]!, data[b + 1]!, fractionStart);
    const yEnd = at(data[a + 1]!, data[b + 1]!, fractionEnd);
    rowRanges.push(Object.freeze({
      latMin: Math.min(latStart, latEnd), latMax: Math.max(latStart, latEnd),
      yMin: Math.min(yStart, yEnd), yMax: Math.max(yStart, yEnd),
    }));
  }
  let centerLatMin: number;
  let centerLatMax: number;
  let centerYMin: number;
  let centerYMax: number;
  if (rowBlendWeightRange === undefined) {
    centerLatMin = Math.min(...rowRanges.map((range) => range.latMin));
    centerLatMax = Math.max(...rowRanges.map((range) => range.latMax));
    centerYMin = Math.min(...rowRanges.map((range) => range.yMin));
    centerYMax = Math.max(...rowRanges.map((range) => range.yMax));
  } else {
    const [weightMin, weightMax] = rowBlendWeightRange;
    const blendRange = (aMin: number, aMax: number, bMin: number, bMax: number): readonly [number, number] => {
      const atMinWeight = [(1 - weightMin) * aMin + weightMin * bMin,
        (1 - weightMin) * aMax + weightMin * bMax];
      const atMaxWeight = [(1 - weightMax) * aMin + weightMax * bMin,
        (1 - weightMax) * aMax + weightMax * bMax];
      return [Math.min(...atMinWeight, ...atMaxWeight), Math.max(...atMinWeight, ...atMaxWeight)];
    };
    [centerLatMin, centerLatMax] = blendRange(rowRanges[0]!.latMin, rowRanges[0]!.latMax,
      rowRanges[1]!.latMin, rowRanges[1]!.latMax);
    [centerYMin, centerYMax] = blendRange(rowRanges[0]!.yMin, rowRanges[0]!.yMax,
      rowRanges[1]!.yMin, rowRanges[1]!.yMax);
  }
  const latMin = Math.max(-TRAFFIC_CORRIDOR_HALF_M, Math.min(TRAFFIC_CORRIDOR_HALF_M, centerLatMin + lateralAddMinM));
  const latMax = Math.max(-TRAFFIC_CORRIDOR_HALF_M, Math.min(TRAFFIC_CORRIDOR_HALF_M, centerLatMax + lateralAddMaxM));
  const xOffset = intervalProduct(latMin, latMax, cos[0], cos[1]);
  const zOffset = intervalProduct(latMin, latMax, sin[0], sin[1]);
  const tableStepM = CANYON_LOOP_LENGTH_M / (width - 1);
  return Object.freeze({
    routeClass,
    footprintKind,
    routeId,
    ...(lapParity === undefined ? {} : { lapParity }),
    sourceIds,
    nativeIds,
    arcStartM: (interval + fractionStart) * tableStepM,
    arcEndM: (interval + fractionEnd) * tableStepM,
    minX: baseXMin + xOffset[0], maxX: baseXMax + xOffset[1],
    minY: centerYMin + verticalAddMinM, maxY: centerYMax + verticalAddMaxM,
    minZ: baseZMin - zOffset[1], maxZ: baseZMax - zOffset[0],
    reachM,
  });
}

const TRAFFIC_TUBE_REFINE_MAX_DEPTH = 12;

/** Split a blocked forward interval until its exact carrier bounds clear every full AABB. */
export function* trafficClearTubeFragments(
  obstacles: TrafficCorridorObstacles,
  startM: number,
  endM: number,
  build: (startM: number, endM: number) => TrafficRouteTube,
  maxDepth = TRAFFIC_TUBE_REFINE_MAX_DEPTH,
  testBlocker: (obstacles: TrafficCorridorObstacles, tube: TrafficRouteTube) => number | null = trafficTubeBlocker,
): Generator<TrafficRouteTube> {
  if (![startM, endM].every(Number.isFinite) || startM >= endM || !Number.isInteger(maxDepth) || maxDepth < 0) {
    throw new Error('SKYRIVER_TRAFFIC_TUBE_REFINE_INPUT_INVALID');
  }
  function* visit(start: number, end: number, depth: number): Generator<TrafficRouteTube> {
    const tube = build(start, end);
    const blocker = testBlocker(obstacles, tube);
    if (blocker === null) {
      yield tube;
      return;
    }
    if (depth >= maxDepth) {
      throw new Error(`SKYRIVER_TRAFFIC_ROUTE_BLOCKED:${tube.routeClass}:${tube.routeId}:${blocker}:${start.toFixed(6)}-${end.toFixed(6)}:sources=${tube.sourceIds.join(',')}:native=${tube.nativeIds.join(',')}:bounds=${tube.minX.toFixed(6)},${tube.maxX.toFixed(6)},${tube.minY.toFixed(6)},${tube.maxY.toFixed(6)},${tube.minZ.toFixed(6)},${tube.maxZ.toFixed(6)}:reach=${tube.reachM.toFixed(6)}`);
    }
    const middle = (start + end) * 0.5;
    yield* visit(start, middle, depth + 1);
    yield* visit(middle, end, depth + 1);
  }
  yield* visit(startM, endM, 0);
}

/** Return false only when a full AABB overlap remains after exact interval subdivision. */
export function trafficTubeClearWithRefinement(
  obstacles: TrafficCorridorObstacles,
  startM: number,
  endM: number,
  build: (startM: number, endM: number) => TrafficRouteTube,
  maxDepth = TRAFFIC_TUBE_REFINE_MAX_DEPTH,
  testBlocker: (obstacles: TrafficCorridorObstacles, tube: TrafficRouteTube) => number | null = trafficTubeBlocker,
): boolean {
  try {
    for (const _tube of trafficClearTubeFragments(obstacles, startM, endM, build, maxDepth, testBlocker)) { /* visit all fragments */ }
    return true;
  } catch (error) {
    if (error instanceof Error && error.message.startsWith('SKYRIVER_TRAFFIC_ROUTE_BLOCKED:')) return false;
    throw error;
  }
}

interface TrafficWarpCarrierBounds {
  readonly minX: number;
  readonly maxX: number;
  readonly minZ: number;
  readonly maxZ: number;
  readonly cos: readonly [number, number];
  readonly sin: readonly [number, number];
}

const TRAFFIC_FREE_PLACEMENT_STEP_M = 8;
const TRAFFIC_FREE_PLACEMENT_INTERVAL_COUNT = Math.round(CANYON_LOOP_LENGTH_M / TRAFFIC_FREE_PLACEMENT_STEP_M);
const trafficFreePlacementCarrierBounds: Array<TrafficWarpCarrierBounds | undefined> =
  new Array<TrafficWarpCarrierBounds | undefined>(TRAFFIC_FREE_PLACEMENT_INTERVAL_COUNT);

function computeTrafficWarpCarrierBounds(startM: number, endM: number): TrafficWarpCarrierBounds {
  const nodes = [startM];
  const first = Math.floor(startM / CANYON_TABLE_PITCH_M) + 1;
  const last = Math.ceil(endM / CANYON_TABLE_PITCH_M) - 1;
  for (let i = first; i <= last; i += 1) nodes.push(i * CANYON_TABLE_PITCH_M);
  nodes.push(endM);
  const world: WarpOut = { x: 0, z: 0, heading: 0 };
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  let minAngle = Infinity;
  let maxAngle = -Infinity;
  let previousAngle = 0;
  for (let i = 0; i < nodes.length; i += 1) {
    const v = nodes[i]!;
    warpCanyon(0, v, world);
    let heading = canyonHeading(v);
    if (i > 0) {
      while (heading - previousAngle > Math.PI) heading -= Math.PI * 2;
      while (heading - previousAngle < -Math.PI) heading += Math.PI * 2;
    }
    previousAngle = heading;
    minX = Math.min(minX, world.x);
    maxX = Math.max(maxX, world.x);
    minZ = Math.min(minZ, world.z);
    maxZ = Math.max(maxZ, world.z);
    minAngle = Math.min(minAngle, heading);
    maxAngle = Math.max(maxAngle, heading);
  }
  const cos = frozenRange(trigRange(minAngle, maxAngle, true));
  const sin = frozenRange(trigRange(minAngle, maxAngle, false));
  return Object.freeze({ minX, maxX, minZ, maxZ, cos, sin });
}

function trafficWarpCarrierBounds(startM: number, endM: number): TrafficWarpCarrierBounds {
  const slot = Math.round(startM / TRAFFIC_FREE_PLACEMENT_STEP_M);
  if (slot >= 0 && slot < TRAFFIC_FREE_PLACEMENT_INTERVAL_COUNT
    && startM === slot * TRAFFIC_FREE_PLACEMENT_STEP_M
    && endM === startM + TRAFFIC_FREE_PLACEMENT_STEP_M) {
    const cached = trafficFreePlacementCarrierBounds[slot];
    if (cached !== undefined) return cached;
    const bounds = computeTrafficWarpCarrierBounds(startM, endM);
    trafficFreePlacementCarrierBounds[slot] = bounds;
    return bounds;
  }
  return computeTrafficWarpCarrierBounds(startM, endM);
}

/** Bound the actual warpCanyon carrier over an interval. Its 4096 carrier knots are exact splits. */
export function trafficWarpTube(
  startM: number,
  endM: number,
  lateralMinM: number,
  lateralMaxM: number,
  yMinM: number,
  yMaxM: number,
  reachM: number,
  routeClass: string,
  routeId: number,
  sourceIds: readonly number[] = EMPTY_SOURCE_IDS,
  nativeIds: readonly number[] = EMPTY_SOURCE_IDS,
  footprintKind: 'cpu-hull-cube' = 'cpu-hull-cube',
): TrafficRouteTube {
  if (![startM, endM, lateralMinM, lateralMaxM, yMinM, yMaxM, reachM].every(Number.isFinite)
    || startM < 0 || endM > CANYON_LOOP_LENGTH_M || startM >= endM || lateralMinM > lateralMaxM
    || yMinM > yMaxM || reachM < 0
    || hasInvalidSortedIds(sourceIds)
    || hasInvalidSortedIds(nativeIds)) {
    throw new Error('SKYRIVER_TRAFFIC_WARP_TUBE_INPUT_INVALID');
  }
  const { minX, maxX, minZ, maxZ, cos, sin } = trafficWarpCarrierBounds(startM, endM);
  const xOffset = intervalProduct(lateralMinM, lateralMaxM, cos[0], cos[1]);
  const zOffset = intervalProduct(lateralMinM, lateralMaxM, sin[0], sin[1]);
  return Object.freeze({
    routeClass,
    footprintKind,
    routeId,
    sourceIds,
    nativeIds,
    arcStartM: startM,
    arcEndM: endM,
    minX: minX + xOffset[0], maxX: maxX + xOffset[1],
    minY: yMinM, maxY: yMaxM,
    minZ: minZ - zOffset[1], maxZ: maxZ - zOffset[0],
    reachM,
  });
}

function tubeBounds(tube: TrafficRouteTube): readonly [number, number, number, number, number, number] {
  const margin = tube.reachM + TRAFFIC_CORRIDOR_FLOAT_MARGIN_M;
  return [tube.minX - margin, tube.maxX + margin, tube.minY - margin, tube.maxY + margin,
    tube.minZ - margin, tube.maxZ + margin];
}

/** Test one complete route tube against indexed full component AABBs. */
export function trafficTubeOrientedBoxBlocker(
  obstacles: TrafficCorridorObstacles,
  tube: TrafficRouteTube,
  onTest?: (componentIndex: number) => void,
): number | null {
  const values = [tube.arcStartM, tube.arcEndM, tube.minX, tube.maxX, tube.minY, tube.maxY,
    tube.minZ, tube.maxZ, tube.reachM];
  if (tube.routeClass.length === 0 || tube.footprintKind !== 'gpu-lamp-oriented-box'
    || (tube.lampSide !== 'front' && tube.lampSide !== 'rear')
    || !Number.isInteger(tube.routeId) || !values.every(Number.isFinite)
    || tube.arcStartM > tube.arcEndM || tube.minX > tube.maxX || tube.minY > tube.maxY
    || tube.minZ > tube.maxZ || tube.reachM !== 0
    || (tube.routeClass === 'gpu-hop' ? tube.lapParity !== 'even' && tube.lapParity !== 'odd'
      : tube.routeClass === 'gpu-path-row' && tube.lapParity !== undefined)
    || tube.sourceIds.length !== 0 || tube.nativeIds.length === 0
    || hasInvalidSortedIds(tube.sourceIds)
    || hasInvalidSortedIds(tube.nativeIds)) {
    throw new Error('SKYRIVER_TRAFFIC_ROUTE_TUBE_INVALID');
  }
  const [minX, maxX, minY, maxY, minZ, maxZ] = tubeBounds(tube);
  let blocker: number | null = null;
  forEachIndexedComponent(obstacles, minX, maxX, minZ, maxZ, (box, componentIndex) => {
    onTest?.(componentIndex);
    if (box.maxX < minX || box.minX > maxX || box.maxY < minY || box.minY > maxY
      || box.maxZ < minZ || box.minZ > maxZ) return false;
    blocker = box.id;
    return true;
  });
  return blocker;
}

/** Use the axis-expanded source bound for free-car placement. */
export function trafficTubeCubeBlocker(
  obstacles: TrafficCorridorObstacles,
  tube: TrafficRouteTube,
  onTest?: (componentIndex: number) => void,
): number | null {
  const values = [tube.arcStartM, tube.arcEndM, tube.minX, tube.maxX, tube.minY, tube.maxY,
    tube.minZ, tube.maxZ, tube.reachM];
  if (tube.routeClass.length === 0 || tube.footprintKind !== 'cpu-hull-cube'
    || !Number.isInteger(tube.routeId) || !values.every(Number.isFinite)
    || tube.arcStartM > tube.arcEndM || tube.minX > tube.maxX || tube.minY > tube.maxY
    || tube.minZ > tube.maxZ || tube.reachM < 0
    || (tube.routeClass === 'cpu-hop' && tube.lapParity !== 'even' && tube.lapParity !== 'odd')
    || (tube.lapParity !== undefined && tube.lapParity !== 'even' && tube.lapParity !== 'odd')
    || (tube.routeClass !== 'cpu-hop' && tube.routeClass !== 'cpu-chase-stream-fallback' && tube.lapParity !== undefined)
    || hasInvalidSortedIds(tube.sourceIds)
    || hasInvalidSortedIds(tube.nativeIds)) {
    throw new Error('SKYRIVER_TRAFFIC_ROUTE_TUBE_INVALID');
  }
  const [minX, maxX, minY, maxY, minZ, maxZ] = tubeBounds(tube);
  let blocker: number | null = null;
  forEachIndexedComponent(obstacles, minX, maxX, minZ, maxZ, (box, componentIndex) => {
    onTest?.(componentIndex);
    if (box.maxY < minY || box.minY > maxY) return false;
    blocker = box.id;
    return true;
  });
  return blocker;
}

/**
 * Test one world-space GPU route tube. The footprint is the world-axis cube of the source reach, so
 * the bound holds for every orientation the car can take on the arc.
 */
export function trafficTubeWorldCubeBlocker(
  obstacles: TrafficCorridorObstacles,
  tube: TrafficRouteTube,
  onTest?: (componentIndex: number) => void,
): number | null {
  const values = [tube.arcStartM, tube.arcEndM, tube.minX, tube.maxX, tube.minY, tube.maxY,
    tube.minZ, tube.maxZ, tube.reachM];
  if (tube.routeClass.length === 0 || tube.footprintKind !== 'gpu-lamp-world-cube'
    || !Number.isInteger(tube.routeId) || !values.every(Number.isFinite)
    || tube.arcStartM > tube.arcEndM || tube.minX > tube.maxX || tube.minY > tube.maxY
    || tube.minZ > tube.maxZ || !(tube.reachM > 0) || tube.lapParity !== undefined
    || tube.sourceIds.length !== 0 || tube.nativeIds.length === 0
    || hasInvalidSortedIds(tube.nativeIds)) {
    throw new Error('SKYRIVER_TRAFFIC_ROUTE_TUBE_INVALID');
  }
  const [minX, maxX, minY, maxY, minZ, maxZ] = tubeBounds(tube);
  let blocker: number | null = null;
  forEachIndexedComponent(obstacles, minX, maxX, minZ, maxZ, (box, componentIndex) => {
    onTest?.(componentIndex);
    if (box.maxY < minY || box.minY > maxY) return false;
    blocker = box.id;
    return true;
  });
  return blocker;
}

/** Apply the exact footprint rule carried by each source route. */
export function trafficTubeBlocker(
  obstacles: TrafficCorridorObstacles,
  tube: TrafficRouteTube,
  onTest?: (componentIndex: number) => void,
): number | null {
  switch (tube.footprintKind) {
    case 'cpu-hull-cube': return trafficTubeCubeBlocker(obstacles, tube, onTest);
    case 'gpu-lamp-world-cube': return trafficTubeWorldCubeBlocker(obstacles, tube, onTest);
    case 'gpu-lamp-oriented-box': return trafficTubeOrientedBoxBlocker(obstacles, tube, onTest);
    default: throw new Error('SKYRIVER_TRAFFIC_ROUTE_FOOTPRINT_INVALID');
  }
}

/** Build a certificate-owned checker that replays exact candidates for one immutable authority. */
export function createTrafficRouteBlockerCheck(
  authority: TrafficCorridorObstacles,
): TrafficRouteBlockerCheck {
  const results = new WeakMap<TrafficRouteTube, TrafficTubeCheckResult>();
  return (obstacles, tube, onTest): number | null => {
    // World tubes have one check per certificate pass. Keep the exact check without a cache entry.
    if (tube.footprintKind === 'gpu-lamp-world-cube') return trafficTubeBlocker(obstacles, tube, onTest);
    if (obstacles !== authority || !immutableTrafficObstacleAuthorities.has(authority)
      || !cacheableTrafficTube(tube)) {
      return trafficTubeBlocker(obstacles, tube, onTest);
    }
    const cached = results.get(tube);
    if (cached !== undefined && cached.obstacles === obstacles) {
      for (const componentIndex of cached.candidateComponentIndices) onTest?.(componentIndex);
      return cached.blockerId;
    }
    const candidateComponentIndices: number[] = [];
    const blockerId = trafficTubeBlocker(obstacles, tube, (componentIndex) => {
      candidateComponentIndices.push(componentIndex);
      onTest?.(componentIndex);
    });
    results.set(tube, Object.freeze({
      obstacles,
      blockerId,
      candidateComponentIndices: Object.freeze(candidateComponentIndices),
    }));
    return blockerId;
  };
}

/** Certify every supplied forward interval against the full owner set. */
export function certifyTrafficRoutes(
  obstacles: TrafficCorridorObstacles,
  createRoutes: (check: TrafficRouteBlockerCheck) => Iterable<TrafficRouteTube>,
): TrafficRouteCertificate {
  const classCounts = new Map<string, number>();
  const footprintCounts = new Map<string, TrafficRouteFootprintCount>();
  let tubeCount = 0;
  let candidatePairCount = 0;
  let excludedPairCount = 0;
  let digest = 0x811c9dc5;
  const certify = (visit?: (tube: TrafficRouteTube, candidatePairCount: number) => void): void => {
    const check = createTrafficRouteBlockerCheck(obstacles);
    for (const tube of createRoutes(check)) {
        let testedPairs = 0;
        const blocker = check(obstacles, tube, () => { testedPairs += 1; });
        if (visit !== undefined) visit(tube, testedPairs);
        digest = fnvStep(digest, tube.routeId);
        digest = fnvStep(digest, tube.footprintKind === 'cpu-hull-cube' ? 0 : 1);
        digest = fnvStep(digest, tube.lapParity === undefined ? 0 : tube.lapParity === 'even' ? 1 : 2);
        if (tube.footprintKind === 'gpu-lamp-oriented-box') {
          digest = fnvStep(digest, tube.lampSide === 'front' ? 0 : 1);
          const proof = tube.orientationProof;
          for (const value of [
            ...proof.warpHeadingRangeRad, ...proof.hopWeightRange, ...proof.hopRateRange,
            ...proof.alongSpeedRangeMps, ...proof.passRateRangeMps, ...proof.driftRateRangeMps,
            ...proof.bobRateRangeMps, ...proof.normalizedLateralRatio, ...proof.normalizedVerticalRatio,
            ...proof.yawRangeRad, ...proof.pitchRangeRad,
            proof.originBounds.minX, proof.originBounds.maxX, proof.originBounds.minY, proof.originBounds.maxY,
            proof.originBounds.minZ, proof.originBounds.maxZ,
          ]) digest = fnvStep(digest, value);
          for (const row of proof.rowSlopeRanges) {
            digest = fnvStep(digest, row.row);
            for (const value of [...row.dxdv, ...row.dydv]) digest = fnvStep(digest, value);
          }
          for (const fork of [...proof.forkWeightRanges, ...proof.forkRateRanges]) {
            digest = fnvStep(digest, fork.row);
            for (const value of [...fork.weight, ...fork.rate]) digest = fnvStep(digest, value);
          }
        }
        digest = fnvStep(digest, tube.sourceIds.length);
        digest = fnvStep(digest, sourceCohortDigest(tube.sourceIds));
        digest = fnvStep(digest, tube.nativeIds.length);
        digest = fnvStep(digest, sourceCohortDigest(tube.nativeIds));
        for (const value of [tube.arcStartM, tube.arcEndM, tube.minX, tube.maxX, tube.minY,
          tube.maxY, tube.minZ, tube.maxZ, tube.reachM, testedPairs]) digest = fnvStep(digest, value);
        if (visit === undefined) {
          tubeCount += 1;
          classCounts.set(tube.routeClass, (classCounts.get(tube.routeClass) ?? 0) + 1);
          const lampSide = tube.footprintKind === 'gpu-lamp-oriented-box' ? tube.lampSide : undefined;
          const key = lampSide === undefined ? tube.footprintKind : `${tube.footprintKind}:${lampSide}`;
          const previous = footprintCounts.get(key);
          footprintCounts.set(key, Object.freeze({ footprintKind: tube.footprintKind, lampSide,
            tubeCount: (previous?.tubeCount ?? 0) + 1 }));
          candidatePairCount += testedPairs;
          excludedPairCount += obstacles.componentCount - testedPairs;
        }
        if (blocker !== null) throw new Error(`SKYRIVER_TRAFFIC_ROUTE_BLOCKED:${tube.routeClass}:${tube.routeId}:${blocker}`);
    }
  };
  certify();
  const certifiedDigest = digest.toString(16).padStart(8, '0');
  if (tubeCount === 0) throw new Error('SKYRIVER_TRAFFIC_ROUTE_CERTIFICATE_EMPTY');
  const routeClasses = [...classCounts.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([routeClass, count]) => Object.freeze({ routeClass, tubeCount: count }));
  const footprints = [...footprintCounts.values()]
    .sort((a, b) => a.footprintKind.localeCompare(b.footprintKind)
      || (a.lampSide ?? '').localeCompare(b.lampSide ?? ''));
  const forEachTube = (visit: (tube: TrafficRouteTube, candidatePairCount: number) => void): void => {
    digest = 0x811c9dc5;
    let observed = 0;
    const observe = (tube: TrafficRouteTube, testedPairs: number): void => {
      observed += 1;
      visit(tube, testedPairs);
    };
    certify(observe);
    if (observed !== tubeCount || digest.toString(16).padStart(8, '0') !== certifiedDigest) {
      throw new Error('SKYRIVER_TRAFFIC_ROUTE_REPLAY_MISMATCH');
    }
  };
  return Object.freeze({
    seed: obstacles.seed,
    componentCount: obstacles.componentCount,
    ownerIds: obstacles.ownerIds,
    ownerDigest: obstacles.ownerDigest,
    accounting: obstacles.accounting,
    tubeCount,
    tubeDigest: certifiedDigest,
    routeClasses: Object.freeze(routeClasses),
    footprints: Object.freeze(footprints),
    candidatePairCount,
    excludedPairCount,
    overlapPairCount: 0 as const,
    forEachTube,
  });
}

function freeCarRouteClear(
  obstacles: TrafficCorridorObstacles,
  carId: number,
  homeX: number,
  driftM: number,
  homeY: number,
  climbM: number,
  reachM: number,
): boolean {
  for (let interval = 0; interval < TRAFFIC_FREE_PLACEMENT_INTERVAL_COUNT; interval += 1) {
    const start = interval * TRAFFIC_FREE_PLACEMENT_STEP_M;
    const end = (interval + 1) * TRAFFIC_FREE_PLACEMENT_STEP_M;
    const build = (from: number, to: number): TrafficRouteTube => trafficWarpTube(from, to,
      homeX - driftM, homeX + driftM, homeY - climbM, homeY + climbM,
      reachM, 'free-car', carId);
    if (!trafficTubeClearWithRefinement(obstacles, start, end, build, TRAFFIC_TUBE_REFINE_MAX_DEPTH,
      trafficTubeCubeBlocker)) return false;
  }
  return true;
}

function searchFreeCarLateral(
  obstacles: TrafficCorridorObstacles,
  carId: number,
  preferredHomeX: number,
  driftM: number,
  homeY: number,
  climbM: number,
  reachM: number,
  searchDirection: number,
  preferredWasChecked: boolean,
): number {
  if (!Number.isInteger(carId) || ![preferredHomeX, driftM, homeY, climbM, reachM, searchDirection].every(Number.isFinite)
    || driftM < 0 || climbM < 0 || reachM < 0) throw new Error('SKYRIVER_TRAFFIC_FREE_PLACEMENT_INPUT_INVALID');
  const room = TRAFFIC_CORRIDOR_HALF_M - driftM - 18;
  if (room < 0 || Math.abs(preferredHomeX) > room + 1e-9) throw new Error('SKYRIVER_TRAFFIC_FREE_PLACEMENT_RANGE_INVALID');
  if (!preferredWasChecked && freeCarRouteClear(obstacles, carId, preferredHomeX, driftM, homeY, climbM, reachM)) {
    return preferredHomeX;
  }
  const direction = searchDirection < 0 ? -1 : 1;
  const steps = Math.ceil(room * 2);
  for (let step = 1; step <= steps; step += 1) {
    const near = preferredHomeX + direction * step;
    if (near >= -room && near <= room && freeCarRouteClear(obstacles, carId, near, driftM, homeY, climbM, reachM)) return near;
    const far = preferredHomeX - direction * step;
    if (far >= -room && far <= room && freeCarRouteClear(obstacles, carId, far, driftM, homeY, climbM, reachM)) return far;
  }
  throw new Error(`SKYRIVER_TRAFFIC_FREE_PLACEMENT_NONE:free-car:${carId}`);
}

function searchFreeCarLateralAtPitch(
  obstacles: TrafficCorridorObstacles,
  carId: number,
  preferredHomeX: number,
  driftM: number,
  homeY: number,
  climbM: number,
  reachM: number,
  searchDirection: number,
  pitchM: number,
): number {
  if (!Number.isInteger(carId)
    || ![preferredHomeX, driftM, homeY, climbM, reachM, searchDirection, pitchM].every(Number.isFinite)
    || driftM < 0 || climbM < 0 || reachM < 0 || pitchM <= 0) {
    throw new Error('SKYRIVER_TRAFFIC_FREE_PLACEMENT_INPUT_INVALID');
  }
  const room = TRAFFIC_CORRIDOR_HALF_M - driftM - 18;
  if (room < 0 || Math.abs(preferredHomeX) > room + 1e-9) {
    throw new Error('SKYRIVER_TRAFFIC_FREE_PLACEMENT_RANGE_INVALID');
  }
  const direction = searchDirection < 0 ? -1 : 1;
  const steps = Math.ceil(room * 2 / pitchM);
  const tested = new Set<number>();
  for (let step = 1; step <= steps; step += 1) {
    const near = Math.fround(preferredHomeX + direction * step * pitchM);
    if (near >= -room && near <= room && !tested.has(near)) {
      tested.add(near);
      if (freeCarRouteClear(obstacles, carId, near, driftM, homeY, climbM, reachM)) return near;
    }
    const far = Math.fround(preferredHomeX - direction * step * pitchM);
    if (far >= -room && far <= room && !tested.has(far)) {
      tested.add(far);
      if (freeCarRouteClear(obstacles, carId, far, driftM, homeY, climbM, reachM)) return far;
    }
  }
  throw new Error(`SKYRIVER_TRAFFIC_FREE_PLACEMENT_NONE:free-car:${carId}`);
}

/** Check and place one free car. Every candidate uses all forward loop intervals. */
export function placeFreeCarLateral(
  obstacles: TrafficCorridorObstacles,
  carId: number,
  preferredHomeX: number,
  driftM: number,
  homeY: number,
  climbM: number,
  reachM: number,
  searchDirection: number,
): number {
  return searchFreeCarLateral(obstacles, carId, preferredHomeX, driftM, homeY, climbM, reachM,
    searchDirection, false);
}

/** Keep a free source height when safe. Otherwise test the nearest safe fixed heights. */
export function placeFreeCarWithinBounds(
  obstacles: TrafficCorridorObstacles,
  carId: number,
  preferredHomeX: number,
  driftM: number,
  preferredHomeY: number,
  minHomeY: number,
  maxHomeY: number,
  climbM: number,
  reachM: number,
  searchDirection: number,
): Readonly<{ homeX: number; homeY: number }> {
  if (!Number.isInteger(carId)
    || ![preferredHomeX, driftM, preferredHomeY, minHomeY, maxHomeY,
      climbM, reachM, searchDirection].every(Number.isFinite)
    || driftM < 0 || climbM < 0 || reachM < 0 || minHomeY > maxHomeY) {
    throw new Error('SKYRIVER_TRAFFIC_FREE_PLACEMENT_BOUNDS_INVALID');
  }
  const room = TRAFFIC_CORRIDOR_HALF_M - driftM - 18;
  if (room < 0 || Math.abs(preferredHomeX) > room + 1e-9) {
    throw new Error('SKYRIVER_TRAFFIC_FREE_PLACEMENT_RANGE_INVALID');
  }
  const originalHomeX = Math.fround(preferredHomeX);
  const originalHomeY = Math.fround(preferredHomeY);
  const originalIsClear = freeCarRouteClear(obstacles, carId, originalHomeX, driftM,
    originalHomeY, climbM, reachM);
  if (originalIsClear) return Object.freeze({ homeX: originalHomeX, homeY: originalHomeY });
  if (originalHomeY >= minHomeY && originalHomeY <= maxHomeY) {
    try {
      const homeX = searchFreeCarLateral(obstacles, carId, originalHomeX, driftM, originalHomeY,
        climbM, reachM, searchDirection, true);
      return Object.freeze({ homeX, homeY: originalHomeY });
    } catch (error) {
      if (!(error instanceof Error) || !error.message.startsWith(`SKYRIVER_TRAFFIC_FREE_PLACEMENT_NONE:free-car:${carId}`)) {
        throw error;
      }
    }
  }

  const intervalCount = TRAFFIC_FREE_PLACEMENT_INTERVAL_COUNT;
  const relevant = new Set<number>();
  for (let interval = 0; interval < intervalCount; interval += 1) {
    const start = interval * TRAFFIC_FREE_PLACEMENT_STEP_M;
    const end = (interval + 1) * TRAFFIC_FREE_PLACEMENT_STEP_M;
    const tube = trafficWarpTube(start, end, -room - driftM, room + driftM, 0, 0,
      reachM, 'free-car-home-y', carId);
    const [minX, maxX, , , minZ, maxZ] = tubeBounds(tube);
    forEachIndexedComponent(obstacles, minX, maxX, minZ, maxZ, (_box, index) => {
      relevant.add(index);
      return false;
    });
  }

  const candidateSet = new Set<number>([Math.fround(minHomeY), Math.fround(maxHomeY)]);
  const verticalReach = climbM + reachM + TRAFFIC_CORRIDOR_FLOAT_MARGIN_M + 1 / 16;
  for (const index of relevant) {
    const box = obstacles.components[index]!;
    const below = Math.fround(box.minY - verticalReach);
    const above = Math.fround(box.maxY + verticalReach);
    if (below >= minHomeY && below <= maxHomeY) candidateSet.add(below);
    if (above >= minHomeY && above <= maxHomeY) candidateSet.add(above);
  }
  const preferred = Math.fround(Math.max(minHomeY, Math.min(maxHomeY, preferredHomeY)));
  const direction = searchDirection < 0 ? -1 : 1;
  const candidates = [...candidateSet]
    .filter((value) => value >= minHomeY && value <= maxHomeY)
    .sort((a, b) => Math.abs(a - preferred) - Math.abs(b - preferred)
      || Number(Math.sign(a - preferred) !== direction) - Number(Math.sign(b - preferred) !== direction)
      || a - b);
  for (const homeY of candidates) {
    if (homeY === Math.fround(preferredHomeY)) continue;
    try {
      const homeX = searchFreeCarLateralAtPitch(obstacles, carId, originalHomeX, driftM, homeY,
        climbM, reachM, searchDirection, 16);
      return Object.freeze({ homeX, homeY });
    } catch (error) {
      if (!(error instanceof Error) || !error.message.startsWith(`SKYRIVER_TRAFFIC_FREE_PLACEMENT_NONE:free-car:${carId}`)) {
        throw error;
      }
    }
  }
  for (const homeY of candidates) {
    if (homeY === Math.fround(preferredHomeY)) continue;
    try {
      const homeX = searchFreeCarLateral(obstacles, carId, originalHomeX, driftM, homeY,
        climbM, reachM, searchDirection, false);
      return Object.freeze({ homeX, homeY });
    } catch (error) {
      if (!(error instanceof Error) || !error.message.startsWith(`SKYRIVER_TRAFFIC_FREE_PLACEMENT_NONE:free-car:${carId}`)) {
        throw error;
      }
    }
  }
  throw new Error(`SKYRIVER_TRAFFIC_FREE_PLACEMENT_NONE:free-car:${carId}`);
}

/**
 * First component whose full box reaches the query box, or null.
 *
 * Same cells in the same order as `forEachIndexedComponent`, same slot order inside a cell, and the
 * same comparisons on the same numbers, so the component found is the one that enumerator finds.
 * The visit stamp is left out on purpose: it only prevented a component listed in two cells from
 * being examined twice, and a component that reaches the query box returns at its first cell either
 * way. A component examined twice is rejected twice, which is the same answer for less work.
 */
function pointBlocker(
  obstacles: TrafficCorridorObstacles,
  x: number,
  y: number,
  z: number,
  reachM: number,
): number | null {
  const radius = reachM + TRAFFIC_CORRIDOR_FLOAT_MARGIN_M;
  if (obstacles !== lastBoundsOwner && !immutableTrafficObstacleAuthorities.has(obstacles)) {
    let blocker: number | null = null;
    forEachIndexedComponent(obstacles, x - radius, x + radius, z - radius, z + radius, (box) => {
      if (y + radius < box.minY || y - radius > box.maxY) return false;
      blocker = box.id;
      return true;
    });
    return blocker;
  }
  const index = obstacles.index;
  const bounds = componentBounds(obstacles);
  const lowX = x - radius;
  const highX = x + radius;
  const lowY = y - radius;
  const highY = y + radius;
  const lowZ = z - radius;
  const highZ = z + radius;
  const gx0 = Math.max(0, Math.min(index.cellsX - 1, Math.floor((lowX - index.originX) / index.cellSizeM)));
  const gx1 = Math.max(0, Math.min(index.cellsX - 1, Math.floor((highX - index.originX) / index.cellSizeM)));
  const gz0 = Math.max(0, Math.min(index.cellsZ - 1, Math.floor((lowZ - index.originZ) / index.cellSizeM)));
  const gz1 = Math.max(0, Math.min(index.cellsZ - 1, Math.floor((highZ - index.originZ) / index.cellSizeM)));
  for (let gz = gz0; gz <= gz1; gz += 1) {
    const row = gz * index.cellsX;
    for (let gx = gx0; gx <= gx1; gx += 1) {
      const cell = row + gx;
      const end = index.cellStart[cell + 1]!;
      for (let slot = index.cellStart[cell]!; slot < end; slot += 1) {
        const component = index.cellItems[slot]!;
        const at = component * 6;
        if (highY < bounds[at + 2]! || lowY > bounds[at + 3]!) continue;
        if (bounds[at + 1]! < lowX || bounds[at]! > highX) continue;
        if (bounds[at + 5]! < lowZ || bounds[at + 4]! > highZ) continue;
        return obstacles.components[component]!.id;
      }
    }
  }
  return null;
}

function pointIsClear(
  obstacles: TrafficCorridorObstacles,
  x: number,
  y: number,
  z: number,
  reachM: number,
): boolean {
  return pointBlocker(obstacles, x, y, z, reachM) === null;
}

function axisBounds(box: SkyriverBlockBox, axis: number): readonly [number, number] {
  return axis === 0 ? [box.minX, box.maxX] : axis === 1 ? [box.minY, box.maxY] : [box.minZ, box.maxZ];
}

function axisPoint(point: TrafficWorldPoint, axis: number, value: number): TrafficWorldPoint {
  return axis === 0 ? { x: value, y: point.y, z: point.z }
    : axis === 1 ? { x: point.x, y: value, z: point.z }
      : { x: point.x, y: point.y, z: value };
}

function otherAxisOverlap(box: SkyriverBlockBox, point: TrafficWorldPoint, axis: number, radius: number): boolean {
  if (axis !== 0 && (point.x < box.minX - radius || point.x > box.maxX + radius)) return false;
  if (axis !== 1 && (point.y < box.minY - radius || point.y > box.maxY + radius)) return false;
  if (axis !== 2 && (point.z < box.minZ - radius || point.z > box.maxZ + radius)) return false;
  return true;
}

function safeAxisExits(
  obstacles: TrafficCorridorObstacles,
  point: TrafficWorldPoint,
  axis: number,
  reachM: number,
): readonly TrafficWorldPoint[] {
  const radius = reachM + TRAFFIC_CORRIDOR_FLOAT_MARGIN_M;
  const coordinate = axis === 0 ? point.x : axis === 1 ? point.y : point.z;
  const minX = axis === 0 ? obstacles.index.originX - radius : point.x - radius;
  const maxX = axis === 0 ? obstacles.index.originX + obstacles.index.cellsX * obstacles.index.cellSizeM + radius : point.x + radius;
  const minZ = axis === 2 ? obstacles.index.originZ - radius : point.z - radius;
  const maxZ = axis === 2 ? obstacles.index.originZ + obstacles.index.cellsZ * obstacles.index.cellSizeM + radius : point.z + radius;
  const intervals: Array<[number, number]> = [];
  forEachIndexedComponent(obstacles, minX - radius, maxX + radius, minZ - radius, maxZ + radius, (box) => {
    if (!otherAxisOverlap(box, point, axis, radius)) return false;
    const [min, max] = axisBounds(box, axis);
    const lo = min - radius;
    const hi = max + radius;
    intervals.push([lo, hi]);
    return false;
  });
  intervals.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const merged: Array<[number, number]> = [];
  for (const interval of intervals) {
    const last = merged[merged.length - 1];
    if (last !== undefined && interval[0] <= last[1]) {
      last[1] = Math.max(last[1], interval[1]);
    } else {
      merged.push([interval[0], interval[1]]);
    }
  }
  const containing = merged.find((range) => range[0] <= coordinate && coordinate <= range[1]) ?? null;
  if (containing === null) return [];
  const candidates = [
    axisPoint(point, axis, containing[0] - TRAFFIC_CORRIDOR_FLOAT_MARGIN_M),
    axisPoint(point, axis, containing[1] + TRAFFIC_CORRIDOR_FLOAT_MARGIN_M),
  ].map((candidate) => ({ x: Math.fround(candidate.x), y: Math.fround(candidate.y), z: Math.fround(candidate.z) }));
  return candidates.filter((candidate) => pointIsClear(obstacles, candidate.x, candidate.y, candidate.z, reachM));
}

function segmentAabbEntry(
  from: TrafficWorldPoint,
  to: TrafficWorldPoint,
  box: SkyriverBlockBox,
  radius: number,
): number | null {
  const start = [from.x, from.y, from.z];
  const delta = [to.x - from.x, to.y - from.y, to.z - from.z];
  const min = [box.minX - radius, box.minY - radius, box.minZ - radius];
  const max = [box.maxX + radius, box.maxY + radius, box.maxZ + radius];
  let enter = 0;
  let exit = 1;
  for (let axis = 0; axis < 3; axis += 1) {
    const d = delta[axis]!;
    if (d === 0) {
      if (start[axis]! < min[axis]! || start[axis]! > max[axis]!) return null;
      continue;
    }
    let a = (min[axis]! - start[axis]!) / d;
    let b = (max[axis]! - start[axis]!) / d;
    if (a > b) [a, b] = [b, a];
    enter = Math.max(enter, a);
    exit = Math.min(exit, b);
    if (enter > exit) return null;
  }
  return exit < 0 || enter > 1 ? null : Math.max(0, enter);
}

function segmentIsClear(
  obstacles: TrafficCorridorObstacles,
  from: TrafficWorldPoint,
  to: TrafficWorldPoint,
  reachM: number,
): boolean {
  const radius = reachM + TRAFFIC_CORRIDOR_FLOAT_MARGIN_M;
  const minX = Math.min(from.x, to.x) - radius;
  const maxX = Math.max(from.x, to.x) + radius;
  const minZ = Math.min(from.z, to.z) - radius;
  const maxZ = Math.max(from.z, to.z) + radius;
  let blocked = false;
  forEachIndexedComponent(obstacles, minX, maxX, minZ, maxZ, (box) => {
    if (segmentAabbEntry(from, to, box, radius) === null) return false;
    blocked = true;
    return true;
  });
  return !blocked;
}

function float32Ulp(value: number): number {
  const magnitude = Math.abs(value);
  return magnitude === 0 ? 2 ** -149 : 2 ** (Math.floor(Math.log2(magnitude)) - 23);
}

/** Use every full AABB for safe escort placement and swept following. */
export function createTrafficEscortClearance(seed: number): TrafficEscortClearance {
  const obstacles = deriveTrafficCorridorObstacles(seed);
  const isClear = (x: number, y: number, z: number, reachM: number): boolean => {
    if (![x, y, z, reachM].every(Number.isFinite) || reachM < 0) throw new Error('SKYRIVER_TRAFFIC_ESCORT_INPUT_INVALID');
    return pointIsClear(obstacles, x, y, z, reachM);
  };
  const blockerId = (x: number, y: number, z: number, reachM: number): number | null => {
    if (![x, y, z, reachM].every(Number.isFinite) || reachM < 0) throw new Error('SKYRIVER_TRAFFIC_ESCORT_INPUT_INVALID');
    return pointBlocker(obstacles, x, y, z, reachM);
  };
  const place = (x: number, y: number, z: number, reachM: number, out: TrafficWorldPoint): TrafficWorldPoint => {
    if (![x, y, z, reachM].every(Number.isFinite) || reachM < 0) throw new Error('SKYRIVER_TRAFFIC_ESCORT_INPUT_INVALID');
    const source = { x: Math.fround(x), y: Math.fround(y), z: Math.fround(z) };
    if (pointIsClear(obstacles, source.x, source.y, source.z, reachM)) {
      out.x = source.x; out.y = source.y; out.z = source.z;
      return out;
    }
    const candidates: Array<{ point: TrafficWorldPoint; distance: number; order: number }> = [];
    let order = 0;
    for (let axis = 0; axis < 3; axis += 1) {
      for (const point of safeAxisExits(obstacles, source, axis, reachM)) {
        candidates.push({ point, distance: Math.hypot(point.x - x, point.y - y, point.z - z), order });
        order += 1;
      }
    }
    candidates.sort((a, b) => a.distance - b.distance || a.order - b.order);
    const best = candidates[0]?.point;
    if (best === undefined) throw new Error('SKYRIVER_TRAFFIC_ESCORT_SAFE_EXIT_NONE:escort');
    out.x = best.x; out.y = best.y; out.z = best.z;
    return out;
  };
  const sweep = (
    from: TrafficWorldPoint,
    goal: TrafficWorldPoint,
    reachM: number,
    maxStepM: number,
    out: TrafficWorldPoint,
  ): TrafficWorldPoint => {
    if (![from.x, from.y, from.z, goal.x, goal.y, goal.z, reachM, maxStepM].every(Number.isFinite)
      || reachM < 0 || maxStepM < 0) throw new Error('SKYRIVER_TRAFFIC_ESCORT_INPUT_INVALID');
    if (!pointIsClear(obstacles, from.x, from.y, from.z, reachM)) throw new Error('SKYRIVER_TRAFFIC_ESCORT_START_UNSAFE');
    const destination = goal;
    const dx = destination.x - from.x;
    const dy = destination.y - from.y;
    const dz = destination.z - from.z;
    const distance = Math.hypot(dx, dy, dz);
    if (distance === 0 || maxStepM === 0) {
      out.x = from.x; out.y = from.y; out.z = from.z;
      return out;
    }
    const travel = Math.min(distance, maxStepM);
    const proposed = {
      x: from.x + dx * travel / distance,
      y: from.y + dy * travel / distance,
      z: from.z + dz * travel / distance,
    };
    const radius = reachM + TRAFFIC_CORRIDOR_FLOAT_MARGIN_M;
    let firstHit = Infinity;
    const minX = Math.min(from.x, proposed.x) - radius;
    const maxX = Math.max(from.x, proposed.x) + radius;
    const minZ = Math.min(from.z, proposed.z) - radius;
    const maxZ = Math.max(from.z, proposed.z) + radius;
    forEachIndexedComponent(obstacles, minX, maxX, minZ, maxZ, (box) => {
      const hit = segmentAabbEntry(from, proposed, box, radius);
      if (hit !== null && hit < firstHit) firstHit = hit;
      return false;
    });
    const maxUlp = Math.max(float32Ulp(from.x), float32Ulp(from.y), float32Ulp(from.z),
      float32Ulp(proposed.x), float32Ulp(proposed.y), float32Ulp(proposed.z));
    let retreatM = Math.max(1e-4, maxUlp * 2);
    let safeTravel = firstHit === Infinity ? travel : Math.max(0, travel * firstHit - retreatM);
    for (let attempt = 0; attempt < 32; attempt += 1) {
      const ratio = safeTravel / distance;
      const rounded = {
        x: Math.fround(from.x + dx * ratio),
        y: Math.fround(from.y + dy * ratio),
        z: Math.fround(from.z + dz * ratio),
      };
      if (Math.hypot(rounded.x - from.x, rounded.y - from.y, rounded.z - from.z) <= maxStepM
        && pointIsClear(obstacles, rounded.x, rounded.y, rounded.z, reachM)
        && segmentIsClear(obstacles, from, rounded, reachM)) {
        out.x = rounded.x; out.y = rounded.y; out.z = rounded.z;
        return out;
      }
      safeTravel = Math.max(0, safeTravel - retreatM);
      retreatM *= 2;
    }
    throw new Error('SKYRIVER_TRAFFIC_ESCORT_SWEEP_UNSAFE');
  };
  const follow: TrafficEscortClearance['follow'] = (from, goal, reachM, maxStepM, out) => {
    const destination: TrafficWorldPoint = { x: 0, y: 0, z: 0 };
    place(goal.x, goal.y, goal.z, reachM, destination);
    return sweep(from, destination, reachM, maxStepM, out);
  };
  return Object.freeze({ place, follow, sweep, isClear, blockerId });
}

/** The CPU field uses the same complete authority as the route certificate. */
export function createTrafficBlockField(seed: number): TrafficCorridorObstacles {
  return deriveTrafficCorridorObstacles(seed);
}

export interface TrafficBlockClearance {
  y: number;
  dYdx: number;
  dYdy: number;
  dYdz: number;
}

/** Check the certified CPU pose without a second change to its route. */
export function writeTrafficBlockClearance(
  field: TrafficCorridorObstacles,
  x: number,
  y: number,
  z: number,
  radiusM: number,
  out: TrafficBlockClearance,
): void {
  const blocker = pointBlocker(field, x, y, z, radiusM);
  if (blocker !== null) {
    throw new Error(`SKYRIVER_TRAFFIC_CERTIFIED_POSE_BLOCKED:position=${x},${y},${z}:reach=${radiusM}:blocker=${blocker}`);
  }
  out.y = y;
  out.dYdx = 0;
  out.dYdy = 1;
  out.dYdz = 0;
}
