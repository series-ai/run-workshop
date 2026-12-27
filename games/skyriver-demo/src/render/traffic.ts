import { VEHICLE_FINISH_GLSL, VEHICLE_FINISH_MATERIALS } from './vehicles/vehicleFinish';
import { TRAFFIC_VEHICLE_IDS, TRAFFIC_RENDER_IDS, VEHICLE_PART, vehicleDefinition, trafficClearanceBounds } from './vehicles/vehicleCatalog';
import { createVehicleModel } from './vehicles/vehicleGeometry';
import { TrafficWingStreams } from './trafficWingStreams';
/**
 * @file traffic.ts — the Skyriver traffic (T4, reworked in T6R): thousands of free-flying vehicles
 * that read as crossing streams of light, in eight draw calls.
 *
 * Plan anchors (.plans/skyriver-syncplay-demo.html):
 *   R4 — ">= 2,000 flying vehicles as a street-free open-air swarm with Fifth Element altitude
 *     layers; 3 instanced archetypes + thruster quads; <= 4 traffic draw calls; transforms evaluated
 *     from float math at interpolated time tick + renderAlpha".
 *   Design "Sim <-> render split" — traffic is presentation-derived and never feeds simulation.
 *   Design "Performance" — quality tiers cars 2,400 -> 1,200 -> 600, presentation-only.
 *
 * T6R P0 "no light rivers". The T4 swarm flew every car on its own small orbit inside the 800 m
 * flight box, so the view was a uniform snow of grey/yellow pills with tiny glows on the nearest
 * 1,500. The approved Neon Rain bar is the opposite: dark vehicles whose head- and taillights form
 * long streams converging down the canyon at many altitudes, crossed by streams through the tower
 * gaps. This module now draws exactly that:
 *   - Rivers. Each car joins one river: most run along the canyon (z) in a tight lateral lane at one
 *     altitude, alternating direction; the rest cross the canyon (x) through the gaps between tower
 *     rows, high up and deep down. Cars bunch into platoons, so a river reads as a stream with gaps.
 *     Rivers wrap over a span far longer than the visible canyon and fade out at the wrap ends, so
 *     no car ever pops in front of the camera.
 *   - Dark hulls. The archetypes keep their silhouettes but carry dark paint; only the light patches
 *     stay bright. Hulls now take the shared altitude fog (T4 left it unwired, so they never hazed).
 *   - Light streaks. One additive draw holds a head streak (white) and a tail streak (red) per car.
 *     Each is a view-space capsule from the lamp backward along the velocity, length proportional
 *     to speed, with a pixel-size floor so a 3 m lamp 2 km away still covers ~2 px. Each lamp is
 *     directional: headlights show to the cars' front, taillights to their rear. Lights penetrate
 *     the haze further than concrete (a softer fog curve), which is what makes distant rivers read.
 * Draw calls: 6 hull batches + streaks + far lamps = 8.
 *
 * Street-free by construction: no ground plane, no road, no lane geometry. A "river" exists only as
 * the shared course of the cars on it. Rivers keep clear of the T6R skybridge altitudes, so no car
 * ever rides a structure.
 *
 * Per-car constants and render rows reuse typed arrays. Local response state has fixed limits.
 */
import { TrafficInteraction, newTrafficMotionResult, TRAFFIC_RESPONSE_STEP_S, type TrafficMotionResult } from './trafficInteraction';
import type { TrafficPlayerMotion, TrafficMotionEvidence } from './trafficTypes';
import type { PlayerEvasionPose } from '../sim/playerEvasion';
import { placeTrafficFreeHome, type TrafficForecast } from '../world/trafficForecast';
import { SKYRIVER_STRUCTURED_LIGHT_GLSL } from './structuredLight';
import { createFixtureLightUniforms, SKYRIVER_FIXTURE_LIGHT_GLSL } from './fixtureLighting';
import { createSkyriverVolumetricEnvironment, SKYRIVER_VOLUMETRIC_SURFACE_GLSL } from './volumetricLight';
import { createTrafficBlockField, writeTrafficBlockClearance } from './trafficBlockClearance';
import {
  certifyTrafficRoutes,
  createTrafficEscortClearance,
  deriveTrafficCorridorObstacles,
  placeFreeCarWithinBounds,
  trafficClearTubeFragments,
  trafficGpuLampBoxTube,
  trafficPathTableTube,
  trafficPathRowBounds,
  trafficWarpHeadingRangeRad,
  intervalProduct,
  trafficTubeCubeBlocker,
  TRAFFIC_CORRIDOR_FLOAT_MARGIN_M,
  trafficTubeBlocker,
  trafficTubeClearWithRefinement,
  trafficWarpTube,
  type TrafficCorridorObstacles,
  type TrafficGpuLampOrientationProof,
  type TrafficGpuLampTubeInput,
  type TrafficRouteForkRange,
  type TrafficRouteRowSlopeRange,
  type TrafficRouteCertificate,
  type TrafficRouteBlockerCheck,
  type TrafficRouteTube,
  type TrafficWorldPoint,
} from './trafficBlockClearance';
import {
  BufferAttribute,
  BufferGeometry,
  DynamicDrawUsage,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  InstancedMesh,
  Mesh,
  MeshBasicMaterial,
  ShaderMaterial,
  AdditiveBlending,
  DataTexture,
  DoubleSide,
  FloatType,
  NearestFilter,
  RGBAFormat,
  Vector2,
  Vector3,
  Vector4,
} from 'three';
import type { Object3D } from 'three';
import type { TrafficAdmissionBlockedReason, TrafficAdmissionEntryWitness, TrafficPassByState } from './trafficTypes';

import { deriveTrafficParams, TRAFFIC_ARCHETYPE_COUNT, TRAFFIC_MAX_CARS } from '../sim/derive';
import { SKYRIVER_TICK_RATE, SKYRIVER_VISUAL_CORRIDOR } from '../sim/systems';

import {
  SKYRIVER_EMISSIVE_GAIN,
  SKYRIVER_OUTPUT_APPLY_GLSL,
  SKYRIVER_OUTPUT_PARS_GLSL,
  applySkyriverFog,
  skyriverFogUniforms,
} from './atmosphere';
import { skyriverDeclareStageRole } from './stageRoles';
import { CANYON_LOOP_LENGTH_M, warpCanyon, type WarpOut } from './canyonWarp';
import { routeAltitude, routeLateral } from './routeProfile';
import {
  createCorridorProbeRing,
  CORRIDOR_PROBE_RING_GLSL,
  type CorridorProbeRing,
} from './structureMaterial.js';
import {
  IMPOSTORS_HIGH as SHARED_IMPOSTORS_HIGH,
  IMPOSTORS_MEDIUM as SHARED_IMPOSTORS_MEDIUM,
  IMPOSTORS_LOW as SHARED_IMPOSTORS_LOW,
  IMPOSTOR_INTENSITY as SHARED_IMPOSTOR_INTENSITY,
  TRAIL_MAX_CAR_LENGTHS as SHARED_TRAIL_MAX_CAR_LENGTHS,
  trafficRenderProfile,
  trafficDistanceDim,
  trafficThinFarAlpha,
  trafficTrailModeBaseWeight,
  trafficTrailModeProgress,
  trafficTrailModeWeights,
  trafficTrailWeightFromModeWeights,
  TRAFFIC_APPEARANCE_GLSL,
  TRAFFIC_IDENTITY_GLSL,
  trafficIndividuality,
  writeTrafficIdentityPoint,
  TRAFFIC_VEHICLE_ANCHORS_GLSL,
  packTrafficAppearance,
  TRAFFIC_APPEARANCE_PROFILES,
  TRAFFIC_CPU_LAMP_PICKUP_BAND_M,
  TRAFFIC_CPU_TRAIL_ATTRIBUTE_CUTOFF,
  TRAFFIC_CPU_TRAIL_PICKUP_BAND_M,
  TRAFFIC_FOG_PENETRATION,
  TRAFFIC_GPU_SEED_BRIGHTNESS_BASE,
  TRAFFIC_GPU_SEED_BRIGHTNESS_MULTIPLIER,
  TRAFFIC_GPU_SEED_BRIGHTNESS_SPAN,
  TRAFFIC_REAR_RUNNING_GAIN,
  TRAFFIC_REAR_BRAKE_GAIN,
  TRAFFIC_HULL_PRIMARY_LAMP_GAIN,
  TRAFFIC_LAMP_PHYSICAL_RADIUS_CEILING_SCALE,
  TRAFFIC_LAMP_FRUSTUM_MARGIN_CSS_PX,
  TRAFFIC_LAMP_KERNEL_CENTER_EPSILON,
  TRAFFIC_LAMP_KERNEL_CORE_SCALE,
  TRAFFIC_LAMP_KERNEL_CORE_SHARE,
  TRAFFIC_LAMP_KERNEL_CORE_WHITE_MIX,
  TRAFFIC_LAMP_KERNEL_LIMIT,
  TRAFFIC_LAMP_KERNEL_MIN_PIXEL_SIZE,
  TRAFFIC_LAMP_KERNEL_QUADRATIC_DENOMINATOR,
  TRAFFIC_LAMP_KERNEL_QUADRATIC_NUMERATOR,
  TRAFFIC_LAMP_KERNEL_QUARTIC_COEFFICIENT,
  TRAFFIC_LAMP_STREAK_BODY_EXPONENT,
  TRAFFIC_QUALITY_SETTINGS,
  TRAFFIC_STREAK_HEAD_WARM_RGB,
  TRAFFIC_STREAK_HEAD_WHITE_RGB,
  TRAFFIC_STREAK_TAIL_RGB,
  TRAFFIC_STREAK_TRAIL_WARM_RGB,
  TRAFFIC_DIRECTION_PITCH_CLAMP,
  TRAFFIC_TRAIL_SCREEN_CAP_REFINEMENTS,
  TRAFFIC_TRAIL_ALPHA,
  TRAFFIC_TRAIL_END_FADE_EXPONENT,
  TRAFFIC_TRAIL_END_WIDTH_SHARE,
  TRAFFIC_TRAIL_HEAD_FADE_EXPONENT,
  TRAFFIC_TRAIL_MAX_M,
  TRAFFIC_TRAIL_SECONDS,
  TRAFFIC_TRAIL_START_CSS_PIXEL_SCALE,
  TRAFFIC_TRAIL_START_RADIUS_M,
  TRAFFIC_TRAIL_TAIL_FADE_EXPONENT,
  TRAFFIC_TRAIL_WARM_FACING_BAND,
} from './trafficAppearance';
import { TRAFFIC_TICK_RATE_HZ, type TrafficCpuTwinEvidence, type TrafficImpostorRows } from './trafficTypes';
import {
  createImpostorTierTransition,
  HULL_DRAW_DISTANCE_M,
  IMPOSTOR_FAR_FALLOFF_BAND_M,
  IMPOSTOR_LIGHT_HANDOVER_BAND_M,
  IMPOSTOR_SUPPORT_TAPER_BAND,
  IMPOSTOR_TIER_FADE_S,
  impostorDrawnBound,
  impostorPrefixTarget,
  impostorRowPresent,
  sameImpostorStepTarget,
  trafficHullVisibility,
  trafficSameCarShares,
  writeSameCarLightLod,
  type ImpostorStepTarget,
  type SameCarLightLod,
  type SameCarShares,
} from './lightHandover';
import {
  FORK_RAMP_M,
  FORK_STREAM_COUNT,
  IMPOSTOR_PATHS,
  IMPOSTOR_WEB_PATH,
  IMPOSTOR_RINGS,
  LANE_ROW_0,
  STREAMS,
  STREAM_CORRIDOR_HALF_M,
  STREAM_PATH_ROWS,
  STREAM_PATH_SAMPLES,
  STREAM_DESCRIPTORS,
  STREAM_PATH_STEP_M,
  STREAM_PASS_MAX_M,
  STREAM_VARIANTS,
  WARP_ROW,
  bakedPathRow,
  carHops,
  cpuHopShare,
  deriveImpostorAttributes,
  deriveIndependentAttributes,
  evaluateCanyonPose,
  impostorPosition,
  impostorWorldPosition,
  loopCentroid,
  newCanyonPose,
  newFlowSample,
  pathOfBakedRow,
  renderTrafficModel,
  sampleStreamFlow,
  streamClass,
  streamPulseArc,
  sampleStreamPath,
  sampleWarpRow,
  scatterRowOf,
  forkBump,
  quintic,
  quinticRate,
  type FlowInput,
  type ImpostorAttributes,
  type RenderTrafficModel,
} from './trafficStreams';
import {
  TRAFFIC_WEB_CELL_COUNT,
  TRAFFIC_WEB_CLASS_COUNT,
  TRAFFIC_WEB_FLOAT32_DRIFT_ALLOWANCE_M,
  trafficWebReachCell,
  TRAFFIC_WEB_CURVES_PER_ROW,
  TRAFFIC_WEB_ROUTE_CLASS,
  TRAFFIC_WEB_SEGMENTS,
  TRAFFIC_WEB_TEXELS_PER_CURVE,
  trafficWebModel,
  trafficWebTube,
} from './trafficWebs';
import type {
  SkyriverTraffic,
  SkyriverTrafficOptions,
  TrafficBounds,
  TrafficCarEvidence,
  TrafficPoint,
  TrafficQuality,
  TrafficStats,
  TrafficTime,
  TrafficTrailMode,
} from './trafficTypes';

export { TRAFFIC_TICK_RATE_HZ } from './trafficTypes';
export type {
  SkyriverTraffic,
  SkyriverTrafficOptions,
  TrafficBounds,
  TrafficCarEvidence,
  TrafficPoint,
  TrafficQuality,
  TrafficStats,
  TrafficTime,
} from './trafficTypes';

const TAU = Math.PI * 2;

interface TrafficSourceBinding {
  readonly family: string;
  readonly carrier: string;
  readonly sourceCount: number;
  readonly tubeCount: number;
  readonly motionTerms: readonly string[];
}

interface TrafficRingProof {
  readonly ringId: number;
  readonly footprintKind: 'gpu-lamp-oriented-box';
  readonly minimumY: number;
  readonly lampReachM: number;
  readonly maximumComponentY: number;
  readonly marginM: number;
}

/** One certified city web: its own clearance accounting over the complete owner set. */
interface TrafficWebProof {
  readonly curveId: number;
  readonly footprintKind: 'gpu-lamp-world-cube';
  readonly cell: number;
  readonly centre: readonly [number, number, number];
  readonly radii: readonly [number, number, number];
  readonly lengthM: number;
  readonly boundRadiusM: number;
  readonly arcTubeCount: number;
  readonly sourceCount: number;
  readonly reachM: number;
  readonly declaredReachM: number;
  /** Reach the whole-curve envelope was proven with: the ceiling plus the float32 drift allowance. */
  readonly provenReachM: number;
  readonly spreadM: number;
  readonly classIndex: number;
  readonly className: string;
  /** Fixed car profile and physical scale of a compact class, or null for the seeded appearance. */
  readonly profile: number | null;
  readonly scale: number | null;
}

interface TrafficRouteBoundaryCertificate extends TrafficRouteCertificate {
  readonly schema: 'skyriver-traffic-routes-v1';
  readonly bindings: readonly TrafficSourceBinding[];
  readonly rings: readonly TrafficRingProof[];
  readonly webs: readonly TrafficWebProof[];
  readonly webVolume: Readonly<{
    curveCount: number;
    textureWidth: number;
    textureHeight: number;
    classCurveCounts: readonly number[];
    populatedCells: number;
    cellCount: number;
    componentCount: number;
    ownerDigest: string;
    segmentsPerCurve: number;
  }>;
  readonly escortFollow: Readonly<{ speedMps: number; marginM: number; sourceCount: number }>;
  readonly chaseLateralShifts: readonly Readonly<{ sourceId: number; shiftM: number }>[];
  readonly chaseFreeFallbackHomes: readonly Readonly<{
    sourceId: number;
    originalHomeX: number;
    originalHomeY: number;
    placedHomeX: number;
    placedHomeY: number;
  }>[];
  readonly cpuFreeHomes: readonly Readonly<{
    sourceId: number;
    originalHomeX: number;
    originalHomeY: number;
    placedHomeX: number;
    placedHomeY: number;
    driftM: number;
    climbM: number;
  }>[];
}

interface TrafficRouteCacheEntry {
  readonly identity: readonly ArrayLike<number>[];
  readonly homeX: Float32Array;
  readonly homeY: Float32Array;
  readonly chaseFreeHomeX: Float32Array;
  readonly chaseFreeHomeY: Float32Array;
  readonly chaseLateralShiftM: Float32Array;
  readonly boundary: TrafficRouteBoundaryCertificate;
}

interface TrafficGpuTubeSourceBounds {
  readonly lateralMinM: number;
  readonly lateralMaxM: number;
  readonly lateralAMinM?: number;
  readonly lateralAMaxM?: number;
  readonly lateralBMinM?: number;
  readonly lateralBMaxM?: number;
  readonly reachM: number;
  readonly startM?: number;
  readonly endM?: number;
  readonly scaleM: number;
  readonly alongMps: number;
  readonly passRateAbsMps: number;
  readonly rowAOffset: TrafficGpuSourceOffset;
  readonly rowBOffset: TrafficGpuSourceOffset;
}

interface TrafficGpuSourceOffset {
  readonly rowLatM: number;
  readonly forkDeltaLatM: number;
  readonly rowVertM: number;
  readonly forkDeltaVertM: number;
}

interface TrafficGpuSourceOffsetRange {
  readonly rowLatM: readonly [number, number];
  readonly forkDeltaLatM: readonly [number, number];
  readonly rowVertM: readonly [number, number];
  readonly forkDeltaVertM: readonly [number, number];
}

interface TrafficGpuTubeGroupBounds {
  readonly lateralMinM: number;
  readonly lateralMaxM: number;
  readonly lateralAMinM?: number;
  readonly lateralAMaxM?: number;
  readonly lateralBMinM?: number;
  readonly lateralBMaxM?: number;
  readonly reachM: number;
  readonly startM?: number;
  readonly endM?: number;
  readonly scaleRangeM: readonly [number, number];
  readonly alongSpeedRangeMps: readonly [number, number];
  readonly passRateAbsMps: number;
  readonly rowAOffset: TrafficGpuSourceOffsetRange;
  readonly rowBOffset: TrafficGpuSourceOffsetRange;
}

const trafficRouteCache = new WeakMap<RenderTrafficModel, Map<string, TrafficRouteCacheEntry>>();

export interface TrafficRouteSealSummary {
  readonly tubeCount: number;
  readonly tubeDigest: string;
  readonly routeClasses: readonly Readonly<{ routeClass: string; tubeCount: number }>[];
  readonly footprints: readonly Readonly<{
    footprintKind: 'cpu-hull-cube' | 'gpu-lamp-oriented-box' | 'gpu-lamp-world-cube';
    lampSide?: 'front' | 'rear';
    tubeCount: number;
  }>[];
  readonly candidatePairCount: number;
  readonly excludedPairCount: number;
}

export interface TrafficRouteSeal {
  readonly seed: number;
  readonly maxCarCount: number;
  readonly independentCapacity: number;
  readonly ownerDigest: string;
  readonly componentCount: number;
  readonly identityDigest: string;
  readonly homeX: Float32Array;
  readonly homeY: Float32Array;
  readonly chaseFreeHomeX: Float32Array;
  readonly chaseFreeHomeY: Float32Array;
  readonly chaseLateralShiftM: Float32Array;
  readonly routes: TrafficRouteSealSummary;
}

const sealedTrafficRoutes = new Map<string, TrafficRouteSeal>();
let lastCapturedTrafficRouteSeal: TrafficRouteSeal | null = null;
let captureNextTrafficRouteSeal = false;
const trafficSealF64 = new Float64Array(1);
const trafficSealU32 = new Uint32Array(trafficSealF64.buffer);

function hashTrafficRouteIdentity(
  identity: readonly ArrayLike<number>[],
  seed: number,
  maxCarCount: number,
  independentCapacity: number,
  ownerDigest: string,
  componentCount: number,
): string {
  let h0 = 0x811c9dc5;
  let h1 = 0x1000193f;
  const step = (word: number): void => {
    h0 = Math.imul(h0 ^ word, 0x01000193) >>> 0;
    h1 = Math.imul(h1 ^ (word ^ 0x9e3779b9), 0x01000193) >>> 0;
  };
  step(seed);
  step(maxCarCount);
  step(independentCapacity);
  step(componentCount);
  step(ownerDigest.length);
  for (let i = 0; i < ownerDigest.length; i += 1) step(ownerDigest.charCodeAt(i));
  step(identity.length);
  for (let a = 0; a < identity.length; a += 1) {
    const arr = identity[a]!;
    const len = arr.length;
    step(len);
    if (arr instanceof Float32Array) {
      const u32 = new Uint32Array(arr.buffer, arr.byteOffset, len);
      for (let i = 0; i < len; i += 1) {
        const w = u32[i]!;
        h0 = Math.imul(h0 ^ w, 0x01000193) >>> 0;
        h1 = Math.imul(h1 ^ (w ^ 0x9e3779b9), 0x01000193) >>> 0;
      }
    } else if (arr instanceof Uint8Array) {
      for (let i = 0; i < len; i += 1) {
        const w = arr[i]!;
        h0 = Math.imul(h0 ^ w, 0x01000193) >>> 0;
        h1 = Math.imul(h1 ^ (w ^ 0x9e3779b9), 0x01000193) >>> 0;
      }
    } else {
      for (let i = 0; i < len; i += 1) {
        trafficSealF64[0] = arr[i]!;
        const w0 = trafficSealU32[0]!;
        const w1 = trafficSealU32[1]!;
        h0 = Math.imul(h0 ^ w0, 0x01000193) >>> 0;
        h1 = Math.imul(h1 ^ (w0 ^ 0x9e3779b9), 0x01000193) >>> 0;
        h0 = Math.imul(h0 ^ w1, 0x01000193) >>> 0;
        h1 = Math.imul(h1 ^ (w1 ^ 0x9e3779b9), 0x01000193) >>> 0;
      }
    }
  }
  return (h1 >>> 0).toString(16).padStart(8, '0') + (h0 >>> 0).toString(16).padStart(8, '0');
}

/** Installs a precomputed traffic route placement and certificate summary for a seed/capacity pair. */
export function installTrafficRouteSeal(seal: TrafficRouteSeal): void {
  if (!Number.isInteger(seal.seed) || !Number.isInteger(seal.maxCarCount) || !Number.isInteger(seal.independentCapacity)
    || seal.homeX.length !== seal.maxCarCount || seal.homeY.length !== seal.maxCarCount
    || seal.chaseFreeHomeX.length !== seal.maxCarCount || seal.chaseFreeHomeY.length !== seal.maxCarCount
    || seal.chaseLateralShiftM.length !== seal.maxCarCount) {
    throw new Error('SKYRIVER_TRAFFIC_ROUTE_SEAL_INVALID');
  }
  const key = `${seal.seed}:${seal.maxCarCount}:${seal.independentCapacity}`;
  sealedTrafficRoutes.set(key, Object.freeze({
    ...seal,
    homeX: new Float32Array(seal.homeX),
    homeY: new Float32Array(seal.homeY),
    chaseFreeHomeX: new Float32Array(seal.chaseFreeHomeX),
    chaseFreeHomeY: new Float32Array(seal.chaseFreeHomeY),
    chaseLateralShiftM: new Float32Array(seal.chaseLateralShiftM),
  }));
}

/** Build-time generator seam: runs unsealed traffic route placement & certification and extracts its seal. */
export function deriveTrafficRouteSealForBuild(options: SkyriverTrafficOptions): TrafficRouteSeal {
  const prevCaptured = lastCapturedTrafficRouteSeal;
  lastCapturedTrafficRouteSeal = null;
  captureNextTrafficRouteSeal = true;
  try {
    const built = createSkyriverTraffic(options);
    built.dispose();
    if (lastCapturedTrafficRouteSeal === null) {
      throw new Error('SKYRIVER_TRAFFIC_ROUTE_SEAL_NOT_CAPTURED');
    }
    return lastCapturedTrafficRouteSeal;
  } finally {
    captureNextTrafficRouteSeal = false;
    lastCapturedTrafficRouteSeal = prevCaptured;
  }
}
interface TrafficGpuCarrierSlice {
  readonly rowBounds: ReturnType<typeof trafficPathRowBounds>;
  readonly warpHeadingRangeRad: readonly [number, number];
  readonly forkRange: TrafficRouteForkRange;
}
const gpuCarrierSliceCache = new WeakMap<RenderTrafficModel, Map<string, TrafficGpuCarrierSlice>>();
const TRAFFIC_ESCORT_FOLLOW_SPEED_MPS = 360;
const NO_TRAFFIC_SOURCE_IDS: readonly number[] = Object.freeze([]);

function trafficIdentityMatches(a: readonly ArrayLike<number>[], b: readonly ArrayLike<number>[]): boolean {
  if (a.length !== b.length) return false;
  for (let array = 0; array < a.length; array += 1) {
    const left = a[array]!;
    const right = b[array]!;
    if (left.length !== right.length) return false;
    for (let i = 0; i < left.length; i += 1) if (left[i] !== right[i]) return false;
  }
  return true;
}

function trafficHullOriginReach(bounds: ArrayLike<number>): number {
  let reach = 0;
  for (let corner = 0; corner < 8; corner += 1) {
    const x = bounds[(corner & 1) === 0 ? 0 : 3]!;
    const y = bounds[(corner & 2) === 0 ? 1 : 4]!;
    const z = bounds[(corner & 4) === 0 ? 2 : 5]!;
    reach = Math.max(reach, Math.hypot(x, y, z));
  }
  return reach;
}

function trafficLampOriginReach(profile: (typeof TRAFFIC_APPEARANCE_PROFILES)[number]): number {
  let reach = 0;
  for (const lamp of [profile.front, profile.rear]) {
    const side = lamp.kind === 'pair' ? Math.abs(lamp.centreXM) : 0;
    const x = side + lamp.widthM * 0.5;
    const y = Math.abs(lamp.yM) + lamp.heightM * 0.5;
    const z = Math.abs(lamp.zM) + 0.05;
    reach = Math.max(reach, Math.hypot(x, y, z));
  }
  return reach;
}

// This bound encloses every world-axis lamp box corner.
function trafficLampBoxOriginReach(profile: (typeof TRAFFIC_APPEARANCE_PROFILES)[number]): number {
  let reach = 0;
  for (const lamp of [profile.front, profile.rear]) {
    const halfWidth = (lamp.kind === 'pair' ? Math.abs(lamp.centreXM) : 0) + lamp.widthM * 0.5;
    const halfHeight = lamp.heightM * 0.5;
    reach = Math.max(reach, Math.hypot(lamp.zM, lamp.yM) + halfWidth + halfHeight);
  }
  return reach;
}

function trafficStreamLateralEnvelope(path: number): number {
  const stream = STREAM_DESCRIPTORS[path]!;
  const spacing = stream.widthM / Math.max(1, stream.rows - 1);
  return stream.widthM * 0.5 + spacing * 0.3 + STREAM_PASS_MAX_M + 3;
}

function sumRange(a: readonly [number, number], b: readonly [number, number]): readonly [number, number] {
  return [a[0] + b[0], a[1] + b[1]];
}

function frozenRange(value: readonly [number, number]): readonly [number, number] {
  return Object.freeze([value[0], value[1]]);
}

function subtractRange(a: readonly [number, number], b: readonly [number, number]): readonly [number, number] {
  return [a[0] - b[1], a[1] - b[0]];
}

function sharedWeightBlendRange(
  a: readonly [number, number],
  b: readonly [number, number],
  weight: readonly [number, number],
): readonly [number, number] {
  const atMin = [(1 - weight[0]) * a[0] + weight[0] * b[0],
    (1 - weight[0]) * a[1] + weight[0] * b[1]];
  const atMax = [(1 - weight[1]) * a[0] + weight[1] * b[0],
    (1 - weight[1]) * a[1] + weight[1] * b[1]];
  return [Math.min(...atMin, ...atMax), Math.max(...atMin, ...atMax)];
}

function scalarRange(values: readonly number[]): readonly [number, number] {
  if (values.length === 0 || !values.every(Number.isFinite)) throw new Error('SKYRIVER_TRAFFIC_RANGE_EMPTY');
  return [Math.min(...values), Math.max(...values)];
}

function positiveQuinticRateRange(uStart: number, uEnd: number, rampM: number): readonly [number, number] {
  if (!(rampM > 0)) throw new Error('SKYRIVER_TRAFFIC_RATE_RAMP_INVALID');
  const start = Math.max(0, uStart);
  const end = Math.min(1, uEnd);
  if (start > end) return [0, 0];
  const first = quinticRate(start) / rampM;
  const last = quinticRate(end) / rampM;
  const peak = start <= 0.5 && end >= 0.5 ? 1.875 / rampM : 0;
  return [Math.min(first, last), Math.max(first, last, peak)];
}

function forkWeightAtRange(
  fork: RenderTrafficModel['forks'][number][number],
  arcStartM: number,
  arcEndM: number,
): readonly [number, number] {
  let minimum = Infinity;
  let maximum = -Infinity;
  for (const lap of [-1, 0, 1]) {
    const supportStart = fork.startM + lap * CANYON_LOOP_LENGTH_M;
    const supportEnd = supportStart + fork.lengthM;
    const start = Math.max(arcStartM, supportStart);
    const end = Math.min(arcEndM, supportEnd);
    if (start >= end) continue;
    const localStart = start - supportStart;
    const localEnd = end - supportStart;
    const atStart = forkBump(localStart, fork.lengthM, fork.rampM);
    const atEnd = forkBump(localEnd, fork.lengthM, fork.rampM);
    minimum = Math.min(minimum, atStart, atEnd);
    maximum = Math.max(maximum, atStart, atEnd);
    if (arcStartM <= supportStart || arcEndM >= supportEnd) minimum = Math.min(minimum, 0);
    if (start <= supportStart + fork.rampM && end >= supportStart + fork.rampM) maximum = 1;
    if (start <= supportEnd - fork.rampM && end >= supportEnd - fork.rampM) maximum = 1;
  }
  return Number.isFinite(minimum) ? [minimum, maximum] : [0, 0];
}

function forkRateAtRange(
  fork: RenderTrafficModel['forks'][number][number],
  arcStartM: number,
  arcEndM: number,
): readonly [number, number] {
  let minimum = 0;
  let maximum = 0;
  for (const lap of [-1, 0, 1]) {
    const supportStart = fork.startM + lap * CANYON_LOOP_LENGTH_M;
    const supportEnd = supportStart + fork.lengthM;
    const firstStart = Math.max(arcStartM, supportStart);
    const firstEnd = Math.min(arcEndM, supportStart + fork.rampM);
    if (firstStart < firstEnd) {
      const range = positiveQuinticRateRange((firstStart - supportStart) / fork.rampM,
        (firstEnd - supportStart) / fork.rampM, fork.rampM);
      minimum += range[0];
      maximum += range[1];
    }
    const lastStart = Math.max(arcStartM, supportEnd - fork.rampM);
    const lastEnd = Math.min(arcEndM, supportEnd);
    if (lastStart < lastEnd) {
      const positive = positiveQuinticRateRange((lastStart - (supportEnd - fork.rampM)) / fork.rampM,
        (lastEnd - (supportEnd - fork.rampM)) / fork.rampM, fork.rampM);
      minimum -= positive[1];
      maximum -= positive[0];
    }
  }
  return [minimum, maximum];
}

function gpuForkRange(
  model: RenderTrafficModel,
  row: number,
  arcStartM: number,
  arcEndM: number,
): TrafficRouteForkRange {
  const path = pathOfBakedRow(row);
  const bits = row % STREAM_VARIANTS;
  let weight: readonly [number, number] = [0, 0];
  let rate: readonly [number, number] = [0, 0];
  if (path < FORK_STREAM_COUNT) {
    const forks = model.forks[path]!;
    for (let forkIndex = 0; forkIndex < forks.length; forkIndex += 1) {
      if (((bits >> forkIndex) & 1) === 0) continue;
      weight = sumRange(weight, forkWeightAtRange(forks[forkIndex]!, arcStartM, arcEndM));
      rate = sumRange(rate, forkRateAtRange(forks[forkIndex]!, arcStartM, arcEndM));
    }
  }
  return Object.freeze({ row, weight: frozenRange(weight), rate: frozenRange(rate) });
}

function gpuCarrierSlice(
  model: RenderTrafficModel,
  row: number,
  interval: number,
  arcStartM: number,
  arcEndM: number,
): TrafficGpuCarrierSlice {
  let slices = gpuCarrierSliceCache.get(model);
  if (slices === undefined) {
    slices = new Map<string, TrafficGpuCarrierSlice>();
    gpuCarrierSliceCache.set(model, slices);
  }
  const key = `${row}:${interval}:${arcStartM}:${arcEndM}`;
  const cached = slices.get(key);
  if (cached !== undefined) return cached;
  const fractionStart = arcStartM / STREAM_PATH_STEP_M - interval;
  const fractionEnd = arcEndM / STREAM_PATH_STEP_M - interval;
  const slice: TrafficGpuCarrierSlice = Object.freeze({
    rowBounds: trafficPathRowBounds(model.table.data, model.table.width, row, interval, fractionStart, fractionEnd),
    warpHeadingRangeRad: trafficWarpHeadingRangeRad(model.table.data, model.table.width,
      WARP_ROW, interval, fractionStart, fractionEnd),
    forkRange: gpuForkRange(model, row, arcStartM, arcEndM),
  });
  slices.set(key, slice);
  return slice;
}

function gpuHopRanges(
  arcStartM: number,
  arcEndM: number,
  hopStartM: number,
  hopEndM: number,
  lapParity: 'even' | 'odd',
): Readonly<{ weight: readonly [number, number]; rate: readonly [number, number] }> {
  const rampM = hopEndM - hopStartM;
  if (!(rampM > 0)) throw new Error('SKYRIVER_TRAFFIC_GPU_HOP_RANGE_INVALID');
  const s0 = quintic(clamp((arcStartM - hopStartM) / rampM, 0, 1));
  const s1 = quintic(clamp((arcEndM - hopStartM) / rampM, 0, 1));
  const weight = lapParity === 'even' ? [s0, s1] as const : [1 - s1, 1 - s0] as const;
  const positiveRate = positiveQuinticRateRange((arcStartM - hopStartM) / rampM,
    (arcEndM - hopStartM) / rampM, rampM);
  return Object.freeze({
    weight: frozenRange(weight),
    rate: frozenRange(lapParity === 'even' ? positiveRate : [-positiveRate[1], -positiveRate[0]]),
  });
}

function offsetAxisRange(
  tableRange: readonly [number, number],
  rowBaseRange: readonly [number, number],
  scatterDeltaRange: readonly [number, number],
  forkWeightRange: readonly [number, number],
): readonly [number, number] {
  const sourceOffset = intervalProduct(scatterDeltaRange[0], scatterDeltaRange[1],
    forkWeightRange[0], forkWeightRange[1]);
  return [tableRange[0] + rowBaseRange[0] + sourceOffset[0],
    tableRange[1] + rowBaseRange[1] + sourceOffset[1]];
}

function rowDerivativeRange(
  tableSlope: readonly [number, number],
  scatterDelta: readonly [number, number],
  forkRate: readonly [number, number],
): readonly [number, number] {
  return sumRange(tableSlope, intervalProduct(scatterDelta[0], scatterDelta[1], forkRate[0], forkRate[1]));
}

function rangeQuotient(
  numerator: readonly [number, number],
  denominator: readonly [number, number],
): readonly [number, number] {
  if (denominator[0] <= 0 && denominator[1] >= 0) throw new Error('SKYRIVER_TRAFFIC_DIRECTION_SPEED_ZERO');
  const inverse = scalarRange([1 / denominator[0], 1 / denominator[1]]);
  return intervalProduct(numerator[0], numerator[1], inverse[0], inverse[1]);
}

function pitchRangeForRatios(
  lateral: readonly [number, number],
  vertical: readonly [number, number],
): readonly [number, number] {
  const lateralValues = [lateral[0], lateral[1]];
  const verticalValues = [vertical[0], vertical[1]];
  if (lateral[0] <= 0 && lateral[1] >= 0) lateralValues.push(0);
  if (vertical[0] <= 0 && vertical[1] >= 0) verticalValues.push(0);
  const angles: number[] = [];
  for (const q of lateralValues) for (const v of verticalValues) {
    angles.push(Math.atan2(v, Math.sqrt(1 + q * q)));
  }
  const padding = 1e-5;
  return frozenRange([Math.min(...angles) - padding, Math.max(...angles) + padding]);
}

function gpuLampOrientationProof(
  model: RenderTrafficModel,
  interval: number,
  arcStartM: number,
  arcEndM: number,
  pathRows: readonly number[],
  bounds: TrafficGpuTubeGroupBounds,
  lapParity?: 'even' | 'odd',
): Omit<TrafficGpuLampOrientationProof, 'originBounds'> {
  const carrierSlices = pathRows.map((row) => gpuCarrierSlice(model, row, interval, arcStartM, arcEndM));
  const rowBounds = carrierSlices.map((slice) => slice.rowBounds);
  const rowSlopes: TrafficRouteRowSlopeRange[] = pathRows.map((row, index) => Object.freeze({
    row,
    dxdv: frozenRange(rowBounds[index]!.dxdv),
    dydv: frozenRange(rowBounds[index]!.dydv),
  }));
  const forkRanges = carrierSlices.map((slice) => slice.forkRange);
  const warpHeadingRangeRad = carrierSlices[0]!.warpHeadingRangeRad;
  const sourceOffsets = [bounds.rowAOffset, bounds.rowBOffset];
  const dxRanges = pathRows.map((row, index) => rowDerivativeRange(rowBounds[index]!.dxdv,
    sourceOffsets[index]!.forkDeltaLatM, forkRanges[index]!.rate));
  const dyRanges = pathRows.map((row, index) => rowDerivativeRange(rowBounds[index]!.dydv,
    sourceOffsets[index]!.forkDeltaVertM, forkRanges[index]!.rate));
  let hopWeightRange: readonly [number, number] = [0, 0];
  let hopRateRange: readonly [number, number] = [0, 0];
  let dxdvRange = dxRanges[0]!;
  let dydvRange = dyRanges[0]!;
  if (pathRows.length === 2) {
    if (lapParity === undefined) throw new Error('SKYRIVER_TRAFFIC_GPU_HOP_PARITY_MISSING');
    const hop = gpuHopRanges(arcStartM, arcEndM, bounds.startM!, bounds.endM!, lapParity);
    hopWeightRange = hop.weight;
    hopRateRange = hop.rate;
    const offsetA = offsetAxisRange(rowBounds[0]!.x, bounds.rowAOffset.rowLatM,
      bounds.rowAOffset.forkDeltaLatM, forkRanges[0]!.weight);
    const offsetB = offsetAxisRange(rowBounds[1]!.x, bounds.rowBOffset.rowLatM,
      bounds.rowBOffset.forkDeltaLatM, forkRanges[1]!.weight);
    const offsetYA = offsetAxisRange(rowBounds[0]!.y, bounds.rowAOffset.rowVertM,
      bounds.rowAOffset.forkDeltaVertM, forkRanges[0]!.weight);
    const offsetYB = offsetAxisRange(rowBounds[1]!.y, bounds.rowBOffset.rowVertM,
      bounds.rowBOffset.forkDeltaVertM, forkRanges[1]!.weight);
    const dxBlend = sharedWeightBlendRange(dxRanges[0]!, dxRanges[1]!, hop.weight);
    const dyBlend = sharedWeightBlendRange(dyRanges[0]!, dyRanges[1]!, hop.weight);
    dxdvRange = sumRange(dxBlend, intervalProduct(...subtractRange(offsetB, offsetA), ...hop.rate));
    dydvRange = sumRange(dyBlend, intervalProduct(...subtractRange(offsetYB, offsetYA), ...hop.rate));
  }
  const passRateRangeMps = frozenRange([-bounds.passRateAbsMps, bounds.passRateAbsMps]);
  const driftRateRangeMps = frozenRange([-1.2, 1.2]);
  const bobRateRangeMps = frozenRange([-0.66, 0.66]);
  const lateralTimeRate = sumRange(passRateRangeMps, driftRateRangeMps);
  const acrossRange = sumRange(intervalProduct(dxdvRange[0], dxdvRange[1],
    bounds.alongSpeedRangeMps[0], bounds.alongSpeedRangeMps[1]), lateralTimeRate);
  const upRange = sumRange(intervalProduct(dydvRange[0], dydvRange[1],
    bounds.alongSpeedRangeMps[0], bounds.alongSpeedRangeMps[1]), bobRateRangeMps);
  const normalizedLateralRatio = rangeQuotient(acrossRange, bounds.alongSpeedRangeMps);
  const absoluteAlong = scalarRange(bounds.alongSpeedRangeMps.map(Math.abs));
  const normalizedVerticalRatio = rangeQuotient(upRange, absoluteAlong);
  const directionSign = bounds.alongSpeedRangeMps[0] > 0 ? 1
    : bounds.alongSpeedRangeMps[1] < 0 ? -1 : 0;
  if (directionSign === 0) throw new Error('SKYRIVER_TRAFFIC_DIRECTION_SIGN_RANGE');
  const yawTurn = directionSign > 0 ? 0 : Math.PI;
  const yawPadding = 1e-5;
  const yawRangeRad: readonly [number, number] = [
    warpHeadingRangeRad[0] + yawTurn + Math.atan(normalizedLateralRatio[0]) - yawPadding,
    warpHeadingRangeRad[1] + yawTurn + Math.atan(normalizedLateralRatio[1]) + yawPadding,
  ];
  const pitchRangeRad = pitchRangeForRatios(normalizedLateralRatio, normalizedVerticalRatio);
  return Object.freeze({
    warpHeadingRangeRad,
    rowSlopeRanges: Object.freeze(rowSlopes),
    forkWeightRanges: Object.freeze(forkRanges.map((range) => Object.freeze({ ...range }))),
    forkRateRanges: Object.freeze(forkRanges),
    hopWeightRange,
    hopRateRange,
    alongSpeedRangeMps: frozenRange(bounds.alongSpeedRangeMps),
    passRateRangeMps,
    driftRateRangeMps,
    bobRateRangeMps,
    normalizedLateralRatio: frozenRange(normalizedLateralRatio),
    normalizedVerticalRatio: frozenRange(normalizedVerticalRatio),
    yawRangeRad: frozenRange(yawRangeRad),
    pitchRangeRad: frozenRange(pitchRangeRad),
  });
}

function* trafficSourceTubes(
  model: RenderTrafficModel,
  obstacles: TrafficCorridorObstacles,
  source: {
    readonly homeX: Float32Array;
    readonly homeY: Float32Array;
    readonly chaseFreeHomeX: Float32Array;
    readonly chaseFreeHomeY: Float32Array;
    readonly drift: Float32Array;
    readonly climb: Float32Array;
    readonly reach: Float64Array;
    readonly stream: Uint8Array;
    readonly chase: Uint8Array;
    readonly phase: Float32Array;
    readonly appearance: Float32Array;
    readonly chaseLateralShiftM: Float32Array;
    readonly row: Float32Array;
    readonly pass: Float32Array;
    readonly routeA: Uint8Array;
    readonly routeB: Uint8Array;
    readonly hopStart: Float32Array;
    readonly hopRamp: Float32Array;
    readonly gpuPathLateralMin: Float64Array;
    readonly gpuPathLateralMax: Float64Array;
    readonly gpuPathReach: Float64Array;
    readonly gpuPathNativeIds: readonly (readonly number[])[];
    readonly gpuPathRecords: readonly ReadonlyMap<number, TrafficGpuTubeSourceBounds>[];
    readonly gpuHopLateralMin: Float64Array;
    readonly gpuHopLateralMax: Float64Array;
    readonly gpuHopReach: Float64Array;
    readonly gpuHopNativeIds: readonly (readonly number[])[];
    readonly gpuHopRecords: readonly ReadonlyMap<number, TrafficGpuTubeSourceBounds>[];
    readonly gpuHopStartMin: Float64Array;
    readonly gpuHopEndMax: Float64Array;
    readonly gpuWebNativeIds: readonly (readonly number[])[];
    readonly gpuWebReach: Float64Array;
    readonly escort3Reach: number;
    readonly gpuLampReach: number;
  },
  blockerCheck: TrafficRouteBlockerCheck = trafficTubeBlocker,
): Generator<TrafficRouteTube> {
  const { data, width } = model.table;
  const intervals = width - 1;
  const verticalEnvelope = 3 + 3 + 2;
  const streamRowCount = LANE_ROW_0;
  const allPathRowCount = WARP_ROW;
  const cpuRowLateralRange = (car: number, row: number): readonly [number, number] => {
    const path = pathOfBakedRow(row);
    const descriptor = STREAM_DESCRIPTORS[path]!;
    const spacing = descriptor.widthM / Math.max(1, descriptor.rows - 1);
    const subrow = Math.min(descriptor.rows - 1, Math.floor(source.row[car]! * descriptor.rows));
    const rowLateral = (subrow - (descriptor.rows - 1) * 0.5) * spacing
      + (source.appearance[car]! - 0.5) * spacing * 0.6;
    const scatter = scatterRowOf(source.phase[car]!, source.appearance[car]!);
    const scatterLateral = (scatter - 0.5) * descriptor.widthM;
    return [
      Math.min(rowLateral, scatterLateral) + Math.min(0, source.pass[car]!) - 3,
      Math.max(rowLateral, scatterLateral) + Math.max(0, source.pass[car]!) + 3,
    ];
  };
  const cpuFallbackRowLateralRange = (car: number, row: number): readonly [number, number] => {
    const path = pathOfBakedRow(row);
    const descriptor = STREAM_DESCRIPTORS[path]!;
    const spacing = descriptor.widthM / Math.max(1, descriptor.rows - 1);
    const subrow = Math.min(descriptor.rows - 1, Math.floor(source.row[car]! * descriptor.rows));
    const rowLateral = (subrow - (descriptor.rows - 1) * 0.5) * spacing
      + (source.appearance[car]! - 0.5) * spacing * 0.6;
    const forkBits = source.routeA[car]! % STREAM_VARIANTS;
    const forked = path < FORK_STREAM_COUNT && forkBits !== 0;
    const scatterLateral = forked
      ? (scatterRowOf(source.phase[car]!, source.appearance[car]!) - 0.5) * descriptor.widthM
      : rowLateral;
    return [
      Math.min(rowLateral, scatterLateral) + Math.min(0, source.pass[car]!) - 3,
      Math.max(rowLateral, scatterLateral) + Math.max(0, source.pass[car]!) + 3,
    ];
  };
  const hopWeightRange = (
    startM: number,
    endM: number,
    hopStartM: number,
    hopEndM: number,
    lapParity: 'even' | 'odd',
  ): readonly [number, number] => {
    const rampM = hopEndM - hopStartM;
    if (!(rampM > 0)) throw new Error(`SKYRIVER_TRAFFIC_HOP_RANGE_INVALID:${hopStartM}:${hopEndM}`);
    const s0 = quintic(clamp((startM - hopStartM) / rampM, 0, 1));
    const s1 = quintic(clamp((endM - hopStartM) / rampM, 0, 1));
    return lapParity === 'even' ? [s0, s1] : [1 - s1, 1 - s0];
  };
  const weightedLateralRange = (
    a: readonly [number, number],
    b: readonly [number, number],
    weights: readonly [number, number],
  ): readonly [number, number] => {
    const atMin = [(1 - weights[0]) * a[0] + weights[0] * b[0],
      (1 - weights[0]) * a[1] + weights[0] * b[1]];
    const atMax = [(1 - weights[1]) * a[0] + weights[1] * b[0],
      (1 - weights[1]) * a[1] + weights[1] * b[1]];
    return [Math.min(...atMin, ...atMax), Math.max(...atMin, ...atMax)];
  };
  const tableTubeFragments = function* (
    interval: number,
    startM: number,
    endM: number,
    pathRows: readonly number[],
    lateralMinM: number,
    lateralMaxM: number,
    verticalMinM: number,
    verticalMaxM: number,
    reachM: number,
    routeClass: string,
    routeId: number,
    sourceIds: readonly number[] = NO_TRAFFIC_SOURCE_IDS,
    nativeIds: readonly number[] = NO_TRAFFIC_SOURCE_IDS,
    rowWeightRangeForArc?: (startM: number, endM: number) => readonly [number, number],
    lateralRangeForArc?: (startM: number, endM: number) => readonly [number, number],
    gpuLampInputForArc?: (startM: number, endM: number) => TrafficGpuLampTubeInput,
    lapParity?: 'even' | 'odd',
  ): Generator<TrafficRouteTube> {
    const build = (start: number, end: number): TrafficRouteTube => {
      const lateral = lateralRangeForArc?.(start, end) ?? [lateralMinM, lateralMaxM];
      const originTube = trafficPathTableTube(
        data, width, WARP_ROW, interval, pathRows, lateral[0], lateral[1],
        verticalMinM, verticalMaxM, reachM, routeClass, routeId,
        start / STREAM_PATH_STEP_M - interval, end / STREAM_PATH_STEP_M - interval,
        sourceIds, nativeIds, rowWeightRangeForArc?.(start, end), undefined, lapParity,
      );
      const lampInput = gpuLampInputForArc?.(start, end);
      return lampInput === undefined ? originTube : trafficGpuLampBoxTube(originTube, lampInput);
    };
    yield* trafficClearTubeFragments(obstacles, startM, endM, build, undefined, blockerCheck);
  };
  const splitGpuGroup = function* (
    routeClass: string,
    routeId: number,
    nativeIds: readonly number[],
    records: ReadonlyMap<number, TrafficGpuTubeSourceBounds>,
    build: (ids: readonly number[], bounds: TrafficGpuTubeGroupBounds) => Generator<TrafficRouteTube>,
  ): Generator<TrafficRouteTube> {
    let lateralMinM = Infinity;
    let lateralMaxM = -Infinity;
    let reachM = 0;
    let startM = Infinity;
    let endM = -Infinity;
    let scaleMinM = Infinity;
    let scaleMaxM = -Infinity;
    let alongMinMps = Infinity;
    let alongMaxMps = -Infinity;
    let passRateAbsMps = 0;
    const offsetMinMax = (): Record<'rowLatM' | 'forkDeltaLatM' | 'rowVertM' | 'forkDeltaVertM', [number, number]> => ({
      rowLatM: [Infinity, -Infinity], forkDeltaLatM: [Infinity, -Infinity],
      rowVertM: [Infinity, -Infinity], forkDeltaVertM: [Infinity, -Infinity],
    });
    const offsetA = offsetMinMax();
    const offsetB = offsetMinMax();
    const collectOffset = (
      target: ReturnType<typeof offsetMinMax>,
      value: TrafficGpuSourceOffset,
    ): void => {
      for (const key of ['rowLatM', 'forkDeltaLatM', 'rowVertM', 'forkDeltaVertM'] as const) {
        target[key][0] = Math.min(target[key][0], value[key]);
        target[key][1] = Math.max(target[key][1], value[key]);
      }
    };
    for (const id of nativeIds) {
      const bounds = records.get(id);
      if (bounds === undefined) throw new Error(`SKYRIVER_TRAFFIC_GPU_COHORT_SOURCE_MISSING:${routeClass}:${routeId}:${id}`);
      lateralMinM = Math.min(lateralMinM, bounds.lateralMinM);
      lateralMaxM = Math.max(lateralMaxM, bounds.lateralMaxM);
      reachM = Math.max(reachM, bounds.reachM);
      startM = Math.min(startM, bounds.startM ?? Infinity);
      endM = Math.max(endM, bounds.endM ?? -Infinity);
      scaleMinM = Math.min(scaleMinM, bounds.scaleM);
      scaleMaxM = Math.max(scaleMaxM, bounds.scaleM);
      alongMinMps = Math.min(alongMinMps, bounds.alongMps);
      alongMaxMps = Math.max(alongMaxMps, bounds.alongMps);
      passRateAbsMps = Math.max(passRateAbsMps, bounds.passRateAbsMps);
      collectOffset(offsetA, bounds.rowAOffset);
      collectOffset(offsetB, bounds.rowBOffset);
    }
    const offsetRange = (range: ReturnType<typeof offsetMinMax>): TrafficGpuSourceOffsetRange => Object.freeze({
      rowLatM: Object.freeze(range.rowLatM),
      forkDeltaLatM: Object.freeze(range.forkDeltaLatM),
      rowVertM: Object.freeze(range.rowVertM),
      forkDeltaVertM: Object.freeze(range.forkDeltaVertM),
    });
    const first = records.get(nativeIds[0]!)!;
    const summary: TrafficGpuTubeGroupBounds = Object.freeze({
      lateralMinM, lateralMaxM,
      lateralAMinM: first.lateralAMinM === undefined ? undefined : Math.min(...nativeIds.map((id) => records.get(id)!.lateralAMinM!)),
      lateralAMaxM: first.lateralAMaxM === undefined ? undefined : Math.max(...nativeIds.map((id) => records.get(id)!.lateralAMaxM!)),
      lateralBMinM: first.lateralBMinM === undefined ? undefined : Math.min(...nativeIds.map((id) => records.get(id)!.lateralBMinM!)),
      lateralBMaxM: first.lateralBMaxM === undefined ? undefined : Math.max(...nativeIds.map((id) => records.get(id)!.lateralBMaxM!)),
      reachM, startM, endM, scaleRangeM: [scaleMinM, scaleMaxM] as const,
      alongSpeedRangeMps: [alongMinMps, alongMaxMps] as const, passRateAbsMps,
      rowAOffset: offsetRange(offsetA), rowBOffset: offsetRange(offsetB),
    });
    const emitted: TrafficRouteTube[] = [];
    try {
      for (const tube of build(nativeIds, summary)) emitted.push(tube);
    } catch (error) {
      if (!(error instanceof Error) || !error.message.startsWith('SKYRIVER_TRAFFIC_ROUTE_BLOCKED:') || nativeIds.length < 2) {
        throw error;
      }
      const middle = Math.floor(nativeIds.length / 2);
      const splitOrder = [...nativeIds];
      if (routeClass === 'gpu-path-row') {
        splitOrder.sort((a, b) => {
          const left = records.get(a)!;
          const right = records.get(b)!;
          const lateralDifference = (left.lateralMinM + left.lateralMaxM) - (right.lateralMinM + right.lateralMaxM);
          if (lateralDifference !== 0) return lateralDifference;
          const leftVertical = left.rowAOffset.rowVertM + left.rowAOffset.forkDeltaVertM * 0.5;
          const rightVertical = right.rowAOffset.rowVertM + right.rowAOffset.forkDeltaVertM * 0.5;
          if (leftVertical !== rightVertical) return leftVertical - rightVertical;
          if (left.scaleM !== right.scaleM) return left.scaleM - right.scaleM;
          return a - b;
        });
      }
      const leftIds = Object.freeze(splitOrder.slice(0, middle).sort((a, b) => a - b));
      const rightIds = Object.freeze(splitOrder.slice(middle).sort((a, b) => a - b));
      yield* splitGpuGroup(routeClass, routeId, leftIds, records, build);
      yield* splitGpuGroup(routeClass, routeId, rightIds, records, build);
      return;
    }
    yield* emitted;
  };
  const warpTubeFragments = function* (
    startM: number,
    endM: number,
    lateralMinM: number,
    lateralMaxM: number,
    yMinM: number,
    yMaxM: number,
    reachM: number,
    routeClass: string,
    routeId: number,
    sourceIds: readonly number[] = NO_TRAFFIC_SOURCE_IDS,
    nativeIds: readonly number[] = NO_TRAFFIC_SOURCE_IDS,
    footprintKind: 'cpu-hull-cube' = 'cpu-hull-cube',
  ): Generator<TrafficRouteTube> {
    const build = (start: number, end: number): TrafficRouteTube => trafficWarpTube(
      start, end, lateralMinM, lateralMaxM, yMinM, yMaxM, reachM, routeClass, routeId,
      sourceIds, nativeIds, footprintKind,
    );
    yield* trafficClearTubeFragments(obstacles, startM, endM, build, undefined, blockerCheck);
  };

  type CpuFixedRowBounds = Readonly<{ lateralMinM: number; lateralMaxM: number; reachM: number }>;
  type CpuFixedRowSources = Map<number, CpuFixedRowBounds>;
  const cpuRowSourceBounds = new Map<number, CpuFixedRowSources>();
  for (let car = 0; car < source.stream.length; car += 1) {
    if (source.stream[car] === 255 || source.chase[car] === 1) continue;
    const rows = [source.routeA[car]!, source.routeB[car]!];
    for (let rowIndex = 0; rowIndex < rows.length; rowIndex += 1) {
      const row = rows[rowIndex]!;
      if (row >= streamRowCount || (rowIndex === 1 && row === rows[0])) continue;
      const [lateralMin, lateralMax] = cpuRowLateralRange(car, row);
      let group = cpuRowSourceBounds.get(row);
      if (group === undefined) {
        group = new Map();
        cpuRowSourceBounds.set(row, group);
      }
      group.set(car, Object.freeze({ lateralMinM: lateralMin, lateralMaxM: lateralMax, reachM: source.reach[car]! }));
    }
  }
  const emitCpuFixedRowGroup = function* (
    routeClass: string,
    routeId: number,
    row: number,
    group: CpuFixedRowSources,
    ids: readonly number[],
  ): Generator<TrafficRouteTube> {
    let lateralMinM = Infinity;
    let lateralMaxM = -Infinity;
    let reachM = 0;
    for (const id of ids) {
      const bounds = group.get(id)!;
      lateralMinM = Math.min(lateralMinM, bounds.lateralMinM);
      lateralMaxM = Math.max(lateralMaxM, bounds.lateralMaxM);
      reachM = Math.max(reachM, bounds.reachM);
    }
    const emitted: TrafficRouteTube[] = [];
    try {
      for (let interval = 0; interval < intervals; interval += 1) {
        for (const tube of tableTubeFragments(interval, interval * STREAM_PATH_STEP_M,
          (interval + 1) * STREAM_PATH_STEP_M, [row], lateralMinM, lateralMaxM,
          -verticalEnvelope, verticalEnvelope, reachM, routeClass, routeId, ids)) {
          emitted.push(tube);
        }
      }
    } catch (error) {
      if (!(error instanceof Error) || !error.message.startsWith('SKYRIVER_TRAFFIC_ROUTE_BLOCKED:') || ids.length < 2) {
        throw error;
      }
      const middle = Math.floor(ids.length / 2);
      yield* emitCpuFixedRowGroup(routeClass, routeId, row, group, Object.freeze(ids.slice(0, middle)));
      yield* emitCpuFixedRowGroup(routeClass, routeId, row, group, Object.freeze(ids.slice(middle)));
      return;
    }
    yield* emitted;
  };
  for (const [row, group] of [...cpuRowSourceBounds.entries()].sort(([a], [b]) => a - b)) {
    yield* emitCpuFixedRowGroup('cpu-stream-row', row, row, group, Object.freeze([...group.keys()]));
  }

  const chasePathRowSources = new Map<number, Map<number, CpuFixedRowSources>>();
  const chaseFlowInput: FlowInput = {
    path: 0, index: 0, salt: model.carSalt, pulse: 0, row: 0, phase: 0,
    appearanceSeed: 0, hopShare: 0, allowForks: false,
  };
  const chaseFlow = newFlowSample();
  for (let path = 0; path < STREAMS.length; path += 1) {
    const descriptor = STREAM_DESCRIPTORS[path]!;
    const spacing = descriptor.widthM / Math.max(1, descriptor.rows - 1);
    for (let car = 0; car < source.stream.length; car += 1) {
      if (source.chase[car] !== 1 || source.stream[car] === 255) continue;
      chaseFlowInput.path = path;
      chaseFlowInput.index = car;
      chaseFlowInput.pulse = Math.floor(source.phase[car]! * STREAMS[path]![8]!);
      chaseFlowInput.row = source.row[car]!;
      chaseFlowInput.phase = source.phase[car]!;
      chaseFlowInput.appearanceSeed = source.appearance[car]!;
      sampleStreamFlow(model, chaseFlowInput, chaseFlow);
      const row = chaseFlow.bakedRowA;
      if (chaseFlow.bakedRowB !== row) throw new Error(`SKYRIVER_TRAFFIC_CHASE_ROUTE_HOP_INVALID:${car}:${path}`);
      const rowIndex = Math.min(descriptor.rows - 1, Math.floor(source.row[car]! * descriptor.rows));
      const rowLateral = (rowIndex - (descriptor.rows - 1) * 0.5) * spacing
        + (source.appearance[car]! - 0.5) * spacing * 0.6;
      const lateralMin = rowLateral + source.chaseLateralShiftM[car]! + Math.min(0, chaseFlow.passAmplitudeM) - 3;
      const lateralMax = rowLateral + source.chaseLateralShiftM[car]! + Math.max(0, chaseFlow.passAmplitudeM) + 3;
      let rows = chasePathRowSources.get(path);
      if (rows === undefined) {
        rows = new Map();
        chasePathRowSources.set(path, rows);
      }
      let group = rows.get(row);
      if (group === undefined) {
        group = new Map();
        rows.set(row, group);
      }
      group.set(car, Object.freeze({ lateralMinM: lateralMin, lateralMaxM: lateralMax, reachM: source.reach[car]! }));
    }
  }

  for (const [path, rows] of [...chasePathRowSources.entries()].sort(([a], [b]) => a - b)) {
    for (const [row, group] of [...rows.entries()].sort(([a], [b]) => a - b)) {
      yield* emitCpuFixedRowGroup('cpu-chase-stream-row', path, row, group,
        Object.freeze([...group.keys()].sort((a, b) => a - b)));
    }
  }

  const chaseFallbackPathRowSources = new Map<number, Map<number, CpuFixedRowSources>>();
  for (let car = 0; car < source.stream.length; car += 1) {
    if (source.chase[car] !== 1 || source.stream[car] === 255) continue;
    const rowA = source.routeA[car]!;
    const rowB = source.routeB[car]!;
    const path = source.stream[car]!;
    if (rowA === rowB) {
      const [lateralMinM, lateralMaxM] = cpuFallbackRowLateralRange(car, rowA);
      let rows = chaseFallbackPathRowSources.get(path);
      if (rows === undefined) {
        rows = new Map();
        chaseFallbackPathRowSources.set(path, rows);
      }
      let group = rows.get(rowA);
      if (group === undefined) {
        group = new Map();
        rows.set(rowA, group);
      }
      group.set(car, Object.freeze({ lateralMinM, lateralMaxM, reachM: source.reach[car]! }));
      continue;
    }
    const sourceIds = Object.freeze([car]);
    const rows = [rowA, rowB];
    for (const row of rows) {
      const [lateralMin, lateralMax] = cpuFallbackRowLateralRange(car, row);
      for (let interval = 0; interval < intervals; interval += 1) {
        yield* tableTubeFragments(interval, interval * STREAM_PATH_STEP_M, (interval + 1) * STREAM_PATH_STEP_M,
          [row], lateralMin, lateralMax, -verticalEnvelope, verticalEnvelope,
          source.reach[car]!, 'cpu-chase-stream-fallback', path, sourceIds);
      }
    }
    const startM = source.hopStart[car]!;
    const endM = startM + source.hopRamp[car]!;
    const ranges: Array<readonly [number, number]> = endM <= CANYON_LOOP_LENGTH_M
      ? [[startM, endM]]
      : [[startM, CANYON_LOOP_LENGTH_M], [0, endM - CANYON_LOOP_LENGTH_M]];
    const lateralA = cpuFallbackRowLateralRange(car, rowA);
    const lateralB = cpuFallbackRowLateralRange(car, rowB);
    for (const lapParity of ['even', 'odd'] as const) for (const [start, end] of ranges) {
      const first = Math.max(0, Math.floor(start / STREAM_PATH_STEP_M));
      const last = Math.min(intervals - 1, Math.floor(Math.max(start, end - 1e-9) / STREAM_PATH_STEP_M));
      for (let interval = first; interval <= last; interval += 1) {
        const segmentStart = Math.max(start, interval * STREAM_PATH_STEP_M);
        const segmentEnd = Math.min(end, (interval + 1) * STREAM_PATH_STEP_M);
        const weightRange = (arcStart: number, arcEnd: number): readonly [number, number] =>
          hopWeightRange(arcStart, arcEnd, startM, endM, lapParity);
        const lateralRange = (arcStart: number, arcEnd: number): readonly [number, number] =>
          weightedLateralRange(lateralA, lateralB, weightRange(arcStart, arcEnd));
        yield* tableTubeFragments(interval, segmentStart, segmentEnd, [rowA, rowB],
          -CAR_CORRIDOR_HALF_M, CAR_CORRIDOR_HALF_M, -verticalEnvelope, verticalEnvelope,
          source.reach[car]!, 'cpu-chase-stream-fallback', path, sourceIds,
          NO_TRAFFIC_SOURCE_IDS, weightRange, lateralRange, undefined, lapParity);
      }
    }
  }

  for (const [path, rows] of [...chaseFallbackPathRowSources.entries()].sort(([a], [b]) => a - b)) {
    for (const [row, group] of [...rows.entries()].sort(([a], [b]) => a - b)) {
      yield* emitCpuFixedRowGroup('cpu-chase-stream-fallback', path, row, group,
        Object.freeze([...group.keys()].sort((a, b) => a - b)));
    }
  }

  for (let row = 0; row < allPathRowCount; row += 1) {
    for (let profileIndex = 0; profileIndex < TRAFFIC_APPEARANCE_PROFILES.length; profileIndex += 1) {
      const cohort = row * TRAFFIC_APPEARANCE_PROFILES.length + profileIndex;
      const nativeIds = source.gpuPathNativeIds[cohort]!;
      if (nativeIds.length === 0) continue;
      for (const lampSide of ['front', 'rear'] as const) {
        const profile = TRAFFIC_APPEARANCE_PROFILES[profileIndex]![lampSide];
        yield* splitGpuGroup('gpu-path-row', row, nativeIds, source.gpuPathRecords[cohort]!, (ids, bounds) => (function* () {
          for (let interval = 0; interval < intervals; interval += 1) {
            const lampInputForArc = (startM: number, endM: number): TrafficGpuLampTubeInput => ({
              lampSide,
              profile,
              scaleRangeM: bounds.scaleRangeM,
              orientationProof: gpuLampOrientationProof(model, interval, startM, endM, [row], bounds),
            });
            yield* tableTubeFragments(interval, interval * STREAM_PATH_STEP_M, (interval + 1) * STREAM_PATH_STEP_M,
              [row], bounds.lateralMinM, bounds.lateralMaxM, -verticalEnvelope, verticalEnvelope,
              0, 'gpu-path-row', row, NO_TRAFFIC_SOURCE_IDS, ids,
              undefined, undefined, lampInputForArc);
          }
        })());
      }
    }
  }

  for (let car = 0; car < source.stream.length; car += 1) {
    if (source.stream[car] === 255 || source.chase[car] === 1) continue;
    const rowA = source.routeA[car]!;
    const rowB = source.routeB[car]!;
    if (rowA === rowB || rowA >= streamRowCount || rowB >= streamRowCount) continue;
    const path = pathOfBakedRow(rowA);
    const routeId = path * STREAM_VARIANTS + (rowA % STREAM_VARIANTS);
    const startM = source.hopStart[car]!;
    const endM = startM + source.hopRamp[car]!;
    const ranges: Array<readonly [number, number]> = endM <= CANYON_LOOP_LENGTH_M
      ? [[startM, endM]]
      : [[startM, CANYON_LOOP_LENGTH_M], [0, endM - CANYON_LOOP_LENGTH_M]];
    const [latAMin, latAMax] = cpuRowLateralRange(car, rowA);
    const [latBMin, latBMax] = cpuRowLateralRange(car, rowB);
    const sourceIds = Object.freeze([car]);
    for (const lapParity of ['even', 'odd'] as const) for (const [start, end] of ranges) {
      const first = Math.max(0, Math.floor(start / STREAM_PATH_STEP_M));
      const last = Math.min(intervals - 1, Math.floor(Math.max(start, end - 1e-9) / STREAM_PATH_STEP_M));
      for (let interval = first; interval <= last; interval += 1) {
        const segmentStart = Math.max(start, interval * STREAM_PATH_STEP_M);
        const segmentEnd = Math.min(end, (interval + 1) * STREAM_PATH_STEP_M);
        const weightRange = (arcStart: number, arcEnd: number): readonly [number, number] =>
          hopWeightRange(arcStart, arcEnd, startM, endM, lapParity);
        const lateralRange = (arcStart: number, arcEnd: number): readonly [number, number] =>
          weightedLateralRange([latAMin, latAMax], [latBMin, latBMax], weightRange(arcStart, arcEnd));
        yield* tableTubeFragments(interval, segmentStart, segmentEnd, [rowA, rowB], -CAR_CORRIDOR_HALF_M, CAR_CORRIDOR_HALF_M,
          -verticalEnvelope, verticalEnvelope, source.reach[car]!, 'cpu-hop', routeId, sourceIds,
          NO_TRAFFIC_SOURCE_IDS, weightRange, lateralRange, undefined, lapParity);
      }
    }
  }

  for (let path = 0; path < model.hops.length; path += 1) {
    const hop = model.hops[path]!;
    for (let variant = 0; variant < STREAM_VARIANTS; variant += 1) {
      const rowA = hop.a * STREAM_VARIANTS + variant;
      const rowB = hop.b * STREAM_VARIANTS + variant;
      const lateral = Math.max(trafficStreamLateralEnvelope(hop.a), trafficStreamLateralEnvelope(hop.b));
      const routeId = path * STREAM_VARIANTS + variant;
      for (let profileIndex = 0; profileIndex < TRAFFIC_APPEARANCE_PROFILES.length; profileIndex += 1) {
        const cohort = routeId * TRAFFIC_APPEARANCE_PROFILES.length + profileIndex;
        const nativeIds = source.gpuHopNativeIds[cohort]!;
        if (nativeIds.length === 0) continue;
        const records = source.gpuHopRecords[cohort]!;
        const rangesByStartEnd = new Map<string, number[]>();
        for (const id of nativeIds) {
          const record = records.get(id)!;
          const key = `${record.startM}:${record.endM}`;
          const ids = rangesByStartEnd.get(key) ?? [];
          ids.push(id);
          rangesByStartEnd.set(key, ids);
        }
        for (const rangeIds of rangesByStartEnd.values()) {
          for (const lampSide of ['front', 'rear'] as const) {
            const lampProfile = TRAFFIC_APPEARANCE_PROFILES[profileIndex]![lampSide];
            yield* splitGpuGroup('gpu-hop', routeId, Object.freeze(rangeIds), records, (ids, bounds) => (function* () {
              const startM = bounds.startM!;
              const endM = bounds.endM!;
              const ranges: Array<readonly [number, number]> = endM <= CANYON_LOOP_LENGTH_M
                ? [[startM, endM]]
                : [[startM, CANYON_LOOP_LENGTH_M], [0, endM - CANYON_LOOP_LENGTH_M]];
              for (const lapParity of ['even', 'odd'] as const) for (const [start, end] of ranges) {
                const first = Math.max(0, Math.floor(start / STREAM_PATH_STEP_M));
                const last = Math.min(intervals - 1, Math.floor(Math.max(start, end - 1e-9) / STREAM_PATH_STEP_M));
                for (let interval = first; interval <= last; interval += 1) {
                  const segmentStart = Math.max(start, interval * STREAM_PATH_STEP_M);
                  const segmentEnd = Math.min(end, (interval + 1) * STREAM_PATH_STEP_M);
                  const weightRangeForArc = (arcStart: number, arcEnd: number): readonly [number, number] =>
                    hopWeightRange(arcStart, arcEnd, startM, endM, lapParity);
                  const lateralRangeForArc = (arcStart: number, arcEnd: number): readonly [number, number] => {
                    let lateralMin = Infinity;
                    let lateralMax = -Infinity;
                    for (const id of ids) {
                      const record = records.get(id)!;
                      const weights = hopWeightRange(arcStart, arcEnd, record.startM!, record.endM!, lapParity);
                      const sourceRange = weightedLateralRange(
                        [record.lateralAMinM!, record.lateralAMaxM!],
                        [record.lateralBMinM!, record.lateralBMaxM!],
                        weights,
                      );
                      lateralMin = Math.min(lateralMin, sourceRange[0]);
                      lateralMax = Math.max(lateralMax, sourceRange[1]);
                    }
                    return [lateralMin, lateralMax];
                  };
                  const lampInputForArc = (arcStartM: number, arcEndM: number): TrafficGpuLampTubeInput => ({
                    lampSide,
                    profile: lampProfile,
                    scaleRangeM: bounds.scaleRangeM,
                    orientationProof: gpuLampOrientationProof(model, interval, arcStartM, arcEndM, [rowA, rowB], bounds, lapParity),
                  });
                  yield* tableTubeFragments(interval, segmentStart, segmentEnd, [rowA, rowB],
                    -CAR_CORRIDOR_HALF_M, CAR_CORRIDOR_HALF_M,
                    -verticalEnvelope, verticalEnvelope, 0, 'gpu-hop', routeId, NO_TRAFFIC_SOURCE_IDS, ids,
                    weightRangeForArc, lateralRangeForArc, lampInputForArc, lapParity);
                }
              }
            })());
          }
        }
      }
    }
  }

  const lateralK = (TAU / CANYON_LOOP_LENGTH_M) * (150 * 5 + 30 * 11)
    + 180 * 0.85 * Math.sqrt(2 / Math.E) / 1100
    + 255 * Math.sqrt(2 / Math.E) / 1100;
  const altitudeK = (TAU / CANYON_LOOP_LENGTH_M) * (900 + 120 * 4);
  for (let car = 0; car < source.stream.length; car += 1) {
    if (source.chase[car] !== 1 || source.stream[car] !== 255) continue;
    const sourceIds = Object.freeze([car]);
    for (let interval = 0; interval < intervals; interval += 1) {
      const start = interval * STREAM_PATH_STEP_M;
      const end = start + STREAM_PATH_STEP_M;
      const mid = (start + end) * 0.5;
      const latMin = clamp(routeLateral(mid) - lateralK * 4 + source.homeX[car]! - source.drift[car]! * 0.6,
        -CAR_CORRIDOR_HALF_M, CAR_CORRIDOR_HALF_M);
      const latMax = clamp(routeLateral(mid) + lateralK * 4 + source.homeX[car]! + source.drift[car]! * 0.6,
        -CAR_CORRIDOR_HALF_M, CAR_CORRIDOR_HALF_M);
      const yMin = routeAltitude(mid) - altitudeK * 4 + source.homeY[car]! - source.climb[car]! * 0.6;
      const yMax = routeAltitude(mid) + altitudeK * 4 + source.homeY[car]! + source.climb[car]! * 0.6;
      yield* warpTubeFragments(start, end, latMin, latMax, yMin, yMax,
        source.reach[car]!, 'cpu-chase-free', car, sourceIds);
    }
  }

  for (let car = 0; car < source.stream.length; car += 1) {
    if (source.chase[car] !== 1 || source.stream[car] !== 255) continue;
    const sourceIds = Object.freeze([car]);
    for (let interval = 0; interval < intervals; interval += 1) {
      const start = interval * STREAM_PATH_STEP_M;
      const end = start + STREAM_PATH_STEP_M;
      yield* warpTubeFragments(start, end,
        source.chaseFreeHomeX[car]! - source.drift[car]!, source.chaseFreeHomeX[car]! + source.drift[car]!,
        source.chaseFreeHomeY[car]! - source.climb[car]!, source.chaseFreeHomeY[car]! + source.climb[car]!,
        source.reach[car]!, 'cpu-chase-free-fallback', car, sourceIds);
    }
  }

  const cpuFreeSourceBounds = new Map<number, CpuFixedRowBounds & {
    readonly verticalMinM: number;
    readonly verticalMaxM: number;
  }>();
  for (let car = 0; car < source.stream.length; car += 1) {
    if (source.stream[car] !== 255 || source.chase[car] === 1) continue;
    cpuFreeSourceBounds.set(car, Object.freeze({
      lateralMinM: source.homeX[car]! - source.drift[car]!,
      lateralMaxM: source.homeX[car]! + source.drift[car]!,
      verticalMinM: source.homeY[car]! - source.climb[car]!,
      verticalMaxM: source.homeY[car]! + source.climb[car]!,
      reachM: source.reach[car]!,
    }));
  }
  const spreadMortonBits = (value: number): number => {
    let bits = value & 0xffff;
    bits = (bits | (bits << 8)) & 0x00ff00ff;
    bits = (bits | (bits << 4)) & 0x0f0f0f0f;
    bits = (bits | (bits << 2)) & 0x33333333;
    bits = (bits | (bits << 1)) & 0x55555555;
    return bits >>> 0;
  };
  const cpuFreeEntries = [...cpuFreeSourceBounds.entries()];
  const minHomeX = Math.min(...cpuFreeEntries.map(([, bounds]) => (bounds.lateralMinM + bounds.lateralMaxM) * 0.5));
  const maxHomeX = Math.max(...cpuFreeEntries.map(([, bounds]) => (bounds.lateralMinM + bounds.lateralMaxM) * 0.5));
  const minHomeY = Math.min(...cpuFreeEntries.map(([, bounds]) => (bounds.verticalMinM + bounds.verticalMaxM) * 0.5));
  const maxHomeY = Math.max(...cpuFreeEntries.map(([, bounds]) => (bounds.verticalMinM + bounds.verticalMaxM) * 0.5));
  const mortonCoordinate = (value: number, minimum: number, maximum: number): number => maximum > minimum
    ? Math.max(0, Math.min(0xffff, Math.round((value - minimum) * 0xffff / (maximum - minimum)))) : 0;
  const cpuFreeSpatialMembers = cpuFreeEntries.map(([car, bounds]) => {
    const x = mortonCoordinate((bounds.lateralMinM + bounds.lateralMaxM) * 0.5, minHomeX, maxHomeX);
    const y = mortonCoordinate((bounds.verticalMinM + bounds.verticalMaxM) * 0.5, minHomeY, maxHomeY);
    return { car, bounds, key: (spreadMortonBits(x) | (spreadMortonBits(y) << 1)) >>> 0 };
  }).sort((a, b) => a.key - b.key || a.car - b.car);
  const emitCpuFreeCohort = function* (
    members: readonly (typeof cpuFreeSpatialMembers)[number][],
  ): Generator<TrafficRouteTube> {
    let lateralMinM = Infinity;
    let lateralMaxM = -Infinity;
    let verticalMinM = Infinity;
    let verticalMaxM = -Infinity;
    let reachM = 0;
    for (const member of members) {
      lateralMinM = Math.min(lateralMinM, member.bounds.lateralMinM);
      lateralMaxM = Math.max(lateralMaxM, member.bounds.lateralMaxM);
      verticalMinM = Math.min(verticalMinM, member.bounds.verticalMinM);
      verticalMaxM = Math.max(verticalMaxM, member.bounds.verticalMaxM);
      reachM = Math.max(reachM, member.bounds.reachM);
    }
    const sourceIds = Object.freeze(members.map((member) => member.car).sort((a, b) => a - b));
    const routeId = sourceIds[0]!;
    const emitted: TrafficRouteTube[] = [];
    try {
      for (let interval = 0; interval < intervals; interval += 1) {
        const start = interval * STREAM_PATH_STEP_M;
        const end = start + STREAM_PATH_STEP_M;
        for (const tube of warpTubeFragments(start, end,
          lateralMinM, lateralMaxM, verticalMinM, verticalMaxM,
          reachM, 'cpu-free', routeId, sourceIds)) {
          emitted.push(tube);
        }
      }
    } catch (error) {
      if (!(error instanceof Error) || !error.message.startsWith('SKYRIVER_TRAFFIC_ROUTE_BLOCKED:') || members.length < 2) {
        throw error;
      }
      const middle = Math.floor(members.length / 2);
      yield* emitCpuFreeCohort(members.slice(0, middle));
      yield* emitCpuFreeCohort(members.slice(middle));
      return;
    }
    yield* emitted;
  };
  const cpuFreeCohortSize = 8;
  for (let start = 0; start < cpuFreeSpatialMembers.length; start += cpuFreeCohortSize) {
    yield* emitCpuFreeCohort(cpuFreeSpatialMembers.slice(start, start + cpuFreeCohortSize));
  }

  // T4 city webs. Every arc of every certified curve that carries an uploaded source is replayed
  // here with that curve's actual sources and actual reach, so the certificate accounts for the new
  // world-space routes against the complete owner set exactly as it does for the canyon routes.
  if (source.gpuWebNativeIds.length > 0) {
    const webs = trafficWebModel(model.seed);
    if (webs.curveCount !== source.gpuWebNativeIds.length) {
      throw new Error(`SKYRIVER_TRAFFIC_WEB_MODEL_MISMATCH:${webs.curveCount}:${source.gpuWebNativeIds.length}`);
    }
    for (const curve of webs.curves) {
      const nativeIds = source.gpuWebNativeIds[curve.id]!;
      if (nativeIds.length === 0) continue;
      for (let segment = 0; segment < TRAFFIC_WEB_SEGMENTS; segment += 1) {
        yield trafficWebTube(curve, segment, nativeIds, source.gpuWebReach[curve.id]!);
      }
    }
  }

  const escortSourceIds = Object.freeze([ESCORT_COUNT - 1]);
  for (let interval = 0; interval < intervals; interval += 1) {
    const start = interval * STREAM_PATH_STEP_M;
    const end = start + STREAM_PATH_STEP_M;
    const mid = (start + end) * 0.5;
    const yMin = routeAltitude(mid) - altitudeK * 4 + ESCORTS[13]! - 1.2;
    const yMax = routeAltitude(mid) + altitudeK * 4 + ESCORTS[13]! + 1.2;
    yield* warpTubeFragments(start, end, ESCORTS[12]!, ESCORTS[12]!, yMin, yMax,
      source.escort3Reach, 'cpu-escort3', ESCORT_COUNT - 1, escortSourceIds);
  }
}

/** Per-archetype triangle ceiling from the brief. Exceeding it is a build error, not a warning. */
const MAX_TRIANGLES_PER_ARCHETYPE = 800;

/** Six hull batches and the two shared light batches. */
const RENDER_ARCHETYPES = TRAFFIC_APPEARANCE_PROFILES.length;
/**
 * Rows in one world-cohort upload page, and the largest number of world page spans one attribute may
 * declare in a frame. The page size is fixed, so finding the touched pages is one pass over the
 * touched rows with no sort; the span bound keeps the driver call count small when a teleport or a
 * tier change touches rows all over the block.
 */
const TWIN_PAGE_ROWS = 1024;
/**
 * Bytes, not calls, are the measured submit cost, so the bound is set above the worst traced frame
 * (15 pages) instead of forcing a fold that would widen every span.
 */
const TWIN_WORLD_SPAN_MAX = 24;

const TRAFFIC_DRAW_CALLS = RENDER_ARCHETYPES + 2;

/**
 * R18 GPU impostor traffic: per-tier counts (set from the measured frame-time curve, see the R18
 * report), and the band where they take over from the CPU cars: impostors fade in and the CPU cars'
 * lights fade out across one shared distance band, so far traffic hands over without a seam.
 */
export const IMPOSTORS_HIGH = SHARED_IMPOSTORS_HIGH;
export const IMPOSTORS_MEDIUM = SHARED_IMPOSTORS_MEDIUM;
export const IMPOSTORS_LOW = SHARED_IMPOSTORS_LOW;
/**
 * Impostors fade in over the shared band; the CPU cars' lights use its exact complement. Their hulls
 * are drawn to 1.3 km either way, so the mid range carries bodies while lights hand over smoothly.
 * Measured (R18): the chase frame is ~50-65% wall surface at 0.7-1.5 km, so the air the camera can
 * see traffic in is mostly the corridor in front of those walls; impostors start at 450 m to fill it.
 */
/** Impostor tier change: the larger set stays drawn while the difference fades, seconds. */
const IMPOSTOR_FADE_S = IMPOSTOR_TIER_FADE_S;

/**
 * The plan's quality tiers (Design "Performance": cars 2,400 -> 1,200 -> 600). T6R: every active car
 * now carries its light streaks — the streak batch is one cheap instanced draw, and a car without its
 * lights is exactly the "unlit pill" the review rejected — so the light budget equals the car count.
 */
export const TRAFFIC_QUALITY_TIERS: {
  readonly high: TrafficQuality;
  readonly medium: TrafficQuality;
  readonly low: TrafficQuality;
} = TRAFFIC_QUALITY_SETTINGS;

/**
 * T7-3 traffic model: actual cars, not light ribbons. The reference footage's traffic is a volume
 * of small angular vehicles at every height, each drifting, climbing and banking on its own, read
 * as dark silhouettes with head/tail light dots. Ribbons (rivers) are gone. Each car now has:
 *   - a home in canyon space: its own lateral position across the corridor and altitude (a
 *     continuous spread, no layers or lanes), and its own direction (random per car, so no stream
 *     of one colour ever forms);
 *   - organic motion: slow lateral drift and climb/dive sines of its own amplitude and period, with
 *     heading, pitch and bank derived from that motion;
 *   - speed along the canyon; the city loop wraps, so a car simply circles the city.
 * With random direction per car, continuous lateral/vertical spread and the winding sightline, the
 * volume cannot line up into parallel bands (the zero-road gate), by construction.
 * A chase band of CHASE_COUNT cars lives in a window around the shuttle at its own altitude, so
 * real bodies always pass close by.
 */
/** Corridor half-width cars use, metres (inner terraces stand at |x| >= 405, grime annexes 372). */
const CAR_CORRIDOR_HALF_M = 340;
const CAR_MIN_Y_M = 120;
/** Under the skybridges (>= 2700 m): no car ever meets a structure. */
const CAR_MAX_Y_M = 2600;
const DRIFT_MIN_M = 12;
const DRIFT_SPAN_M = 50;
/** R21: a free car's drift and climb sines run on a 20-40 s period (its heading preference). */
const FREE_DRIFT_PERIOD_MIN_S = 20;
const FREE_DRIFT_PERIOD_SPAN_S = 20;
const CLIMB_MIN_M = 6;
const CLIMB_SPAN_M = 34;
const SPEED_SCALE = 1.3;
/** Chase band: cars streaming past the shuttle within a window around it. */
/** T7-4: more and bigger neighbours, so passing them reads as passing cars. */
const CHASE_COUNT = 110;
const CHASE_SIZE_MIN = 3.2;
const CHASE_SIZE_SPAN = 1.4;
/**
 * R15: the window must divide the loop length. The route's canyon coordinate wraps by a whole loop
 * at the lap's halfway point; with a 1400 m window that shifted every close car ~200 m in one frame.
 */
const CHASE_WINDOW_M = CANYON_LOOP_LENGTH_M / 9;
const CHASE_FADE_M = 160;
/**
 * R11 established traffic patterns. Cars belong to STREAMS — flight corridors, not drawn lanes:
 * each stream holds one direction around the city on its own altitude shelf, follows the canyon's
 * winding (it lives in canyon space), meanders slowly across the corridor and wobbles ±10-20 m in
 * height, and carries its cars in 2-4 loose sub-rows. Density pulses along it (clumps and gaps,
 * like real traffic). Stream pairs swap shelves at three interchanges, where they cross at distinct
 * altitudes (merge/branch points). Each car holds the stream's heading with a small personal jink,
 * surges ±40 m around its clump (speed varies inside the stream's band) and drifts a few metres in
 * its row. The pattern is carried by the flow, not by geometry: no crisp rows, no even spacing.
 * The stream table itself (and its R18 GPU twin) lives in trafficStreams.ts.
 * R21 replaces the longitudinal surge with per-car band speeds, convoys and a lateral passing
 * offset, and adds the seeded fork and course-change network. The model owns all of it.
 */
const STREAM_SHARE = 0.85;
const CHASE_STREAM_SHARE = 0.8;
/** Personal jink: heading wobble amplitude, radians (~3 degrees). */
const JINK_RAD = 0.055;

/** Escort streaks are this fraction of a car's. */
const ESCORT_STREAK_SCALE = 0.5;
/** Inset from the corridor walls for escorts, metres. */
const WALL_MARGIN_M = 18;

/** Escort cars: [lateral, lift, forward mean, forward swing] in metres, shuttle frame. */
const ESCORT_COUNT = 4;
const ESCORTS: readonly number[] = Object.freeze([
  // T7-2: every escort flies level with or above the shuttle and off its line. A light trail
  // under the shuttle projects straight down the frame toward the camera and reads as a lane line.
  -38, 8, 60, 38,
  48, 5, 30, 26,
  -78, 26, 150, 70,
  88, 18, 0, 0,
]);

/** Per-car size jitter, so a batch of identical hulls does not read as a clone army. */
/** T7-3: bigger bodies (vans and buses in the reference) so silhouettes read at chase distance. */
const SIZE_MIN_SCALE = 1.5;
const SIZE_SCALE_SPAN = 1.0;

/** Distance dimming of the hull tint: far hulls sink into the haze. */


/**
 * R16 light trails: a modest additive smear behind every car, length ~0.45 s of travel capped at
 * 60 m, low alpha so bloom integrates it. Red seen from behind, warm white seen from the front.
 */
/** R18 impostor sprite brightness before the emissive gain (bloom A/B tuned). */
export const IMPOSTOR_INTENSITY = SHARED_IMPOSTOR_INTENSITY;
const TRAIL_SECONDS = TRAFFIC_TRAIL_SECONDS;
const TRAIL_MAX_M = TRAFFIC_TRAIL_MAX_M;
const TRAIL_ALPHA = TRAFFIC_TRAIL_ALPHA;
/**
 * R17 rods, not lines (cycle-7: long thin trails re-read as lane lines). A trail is at most this many
 * of its own car's lengths (so on screen it can never outrun 2 car lengths at any distance), its
 * width tapers from the lamp to this share at the end, and its alpha fades to zero along it.
 */
export const TRAIL_MAX_CAR_LENGTHS = SHARED_TRAIL_MAX_CAR_LENGTHS;
export const TRAIL_END_WIDTH_SHARE = TRAFFIC_TRAIL_END_WIDTH_SHARE;
/** Legacy length reference in metres. Rendered trails use the actual profile length. */
export const TRAFFIC_CAR_LENGTH_M = 4.9;
/** 'near' tier: trails on cars inside this camera distance (faded over the last 200 m). */

function fail(code: string): never {
  throw new Error(code);
}

function clamp(value: number, min: number, max: number): number {
  if (value < min) return min;
  if (value > max) return max;
  return value;
}

/* ------------------------------------------------------------------------------------------------
 * Local hash and value noise.
 *
 * Presentation-only, and deliberately not the sim's deterministic math: this never reaches state, so
 * it must be cheap rather than cross-engine exact. Math.imul keeps the mixing in int32 lanes.
 * ---------------------------------------------------------------------------------------------- */

/** Mixes two integers to a float in [0, 1). */
function hash01(a: number, b: number): number {
  let h = Math.imul(a ^ 0x9e3779b9, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h ^ b, 0xc2b2ae35);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}


/* ------------------------------------------------------------------------------------------------
 * Procedural low-poly archetype geometry.
 *
 * Built in code from plain quads and triangles: no loaders, no addons, no assets. Faces carry baked
 * directional shading and emissive light patches in the vertex colour attribute, so the hulls read
 * as solid shapes and their lights read as lights under an unlit material — which keeps traffic
 * independent of whatever lighting rig T3 installs.
 * ---------------------------------------------------------------------------------------------- */

function trafficVehicleGeometry(type: number): BufferGeometry {
  const id = TRAFFIC_VEHICLE_IDS[type]!;
  const geometry = createVehicleModel(id, 'traffic').geometry;
  const triangles = (geometry.index?.count ?? geometry.getAttribute('position').count) / 3;
  if (triangles === 0) fail('SKYRIVER_TRAFFIC_EMPTY_ARCHETYPE: ' + id);
  if (triangles > MAX_TRIANGLES_PER_ARCHETYPE) fail('SKYRIVER_TRAFFIC_ARCHETYPE_OVER_BUDGET: ' + id + ' ' + String(triangles));
  return geometry;
}

/* ------------------------------------------------------------------------------------------------
 * Light streak batch: one instanced draw, two capsules (head, tail) per car.
 * ---------------------------------------------------------------------------------------------- */

const STREAK_VERTEX = /* glsl */ `
attribute vec2 aCorner;      // x: 0 lamp end, 1 trail end; y: side -1..1
attribute float aLamp;       // 0 head pair, 1 tail pair, 4 trail
attribute vec3 aCarPos;
attribute vec4 aCarDir;      // xyz unit velocity, w speed (m/s)
attribute vec4 aCarFade;     // fade, physical scale, warmth, trail weight
attribute vec2 aCarDrive;    // thrust, brake
attribute vec2 aCarShape;    // actual hull type, bank radians
attribute vec2 aCarAppearance;
attribute vec4 aWingLeft1;
attribute vec4 aWingLeft2;
attribute vec4 aWingRight1;
attribute vec4 aWingRight2;
attribute vec3 aCarLod;      // x=1, y=1 when impostor owns lamp kernels (trail-only), z=permanentID

uniform float uPixelAngle;   // inverse vertical focal length, per drawing-buffer pixel
uniform float uCssPixelAngle; // inverse vertical focal length, per CSS pixel
uniform float uTime;
uniform float uTrailSeconds;
uniform float uTrailMax;
uniform float uTrailCarLengths;
uniform float uTrailEndWidth;

varying vec2 vCapsule;       // x along in radius units, y across -1..1
varying float vLengthR;      // capsule body length in radius units
varying float vLamp;
varying vec2 vPairOffset;
varying float vWarm;
varying float vIntensity;
varying vec2 vIdentity;

#include <fog_pars_vertex>
${TRAFFIC_APPEARANCE_GLSL}
${TRAFFIC_IDENTITY_GLSL}
${TRAFFIC_VEHICLE_ANCHORS_GLSL}

void main() {
  vec3 dir = normalize(aCarDir.xyz);
  float speed = aCarDir.w;
  // Two segments per wing retain observed world positions through a turn.
  if (aLamp > 6.5 && aLamp < 10.5) {
    bool leftWing = aLamp < 8.5;
    float segment = mod(aLamp - 7.0, 2.0);
    vec4 first = leftWing ? aWingLeft1 : aWingRight1;
    vec4 second = leftWing ? aWingLeft2 : aWingRight2;
    if (second.w < .5 || aCarFade.x < .001) { gl_Position=vec4(2.0,2.0,2.0,1.0);return; }
    vec3 baseRight=normalize(vec3(dir.z,0.0,-dir.x));
    vec3 baseUp=normalize(cross(dir,baseRight));
    float cb=cos(aCarShape.y),sb=sin(aCarShape.y);
    vec3 rightW=baseRight*cb+baseUp*sb,upW=baseUp*cb-baseRight*sb;
    vec3 local=trafficIdentityDeform(aCarAppearance,trafficVehicleAnchor(aCarShape.x,leftWing?-1.0:1.0,true),0.0,0.0);
    vec3 root=aCarPos+(rightW*local.x+upW*local.y+dir*local.z)*aCarFade.y;
    vec3 start=segment<.5?root:first.xyz,end=segment<.5?first.xyz:second.xyz;
    vec4 startV=viewMatrix*vec4(start,1.0),endV=viewMatrix*vec4(end,1.0);
    vec2 delta=endV.xy-startV.xy;float len=length(delta);
    float radius=max(aCarFade.y*.035,-startV.z*uPixelAngle*.30);
    vec2 axis=len>1e-5?delta/len:vec2(0.0,1.0),side=vec2(-axis.y,axis.x);
    vec4 v=mix(startV,endV,aCorner.x);v.xy+=side*aCorner.y*radius;
    vLengthR=len/radius;vCapsule=vec2(aCorner.x*vLengthR,aCorner.y);
    vLamp=7.0+segment;vPairOffset=vec2(0.0);vWarm=0.0;vIdentity=aCarAppearance;
    float distanceM=length(cameraPosition-aCarPos);
    vIntensity=aCarFade.x*(1.0-smoothstep(120.0,180.0,distanceM))*.45;
    #ifdef USE_FOG
      vFogDepth=-v.z;vSkyFogHeight=start.y;
    #endif
    gl_Position=projectionMatrix*v;return;
  }
  // Control jets share the streak batch and the accepted bank of the near hull.
  if ( aLamp > 4.5 && aLamp < 6.5 ) {
    float turn = clamp( -aCarShape.y / 0.35, -1.0, 1.0 );
    float distanceM = length( cameraPosition - aCarPos );
    if ( abs( turn ) < 0.04 || distanceM > 180.0 || aCarFade.x < 0.001 ) {
      gl_Position = vec4( 2.0, 2.0, 2.0, 1.0 );
      return;
    }
    float engineSide = aLamp < 5.5 ? -1.0 : 1.0;
    vec3 baseRight = normalize( vec3( dir.z, 0.0, -dir.x ) );
    vec3 baseUp = normalize( cross( dir, baseRight ) );
    float cb = cos( aCarShape.y ), sb = sin( aCarShape.y );
    vec3 rightW = baseRight * cb + baseUp * sb;
    vec3 upW = baseUp * cb - baseRight * sb;
    vec3 local = trafficIdentityDeform(aCarAppearance, trafficVehicleAnchor(aCarShape.x, engineSide, false), 0.0, 0.0);
    vec3 root = aCarPos + (rightW * local.x + upW * local.y + dir * local.z) * aCarFade.y;
    float jetLength = aCarFade.y * ( 0.35 + abs( turn ) * 0.80 );
    vec3 endW = root - dir * jetLength + rightW * turn * jetLength * 0.20;
    vec4 startV = viewMatrix * vec4( root, 1.0 );
    vec4 endV = viewMatrix * vec4( endW, 1.0 );
    vec2 delta = endV.xy - startV.xy;
    float radius = max( aCarFade.y * 0.10, -startV.z * uPixelAngle * 0.6 );
    float len = length( delta );
    vec2 axis = len > 1e-5 ? delta / len : vec2( 0.0, 1.0 );
    vec2 side = vec2( -axis.y, axis.x );
    vec4 v = mix( startV, endV, aCorner.x );
    v.xy += axis * ( aCorner.x * 2.0 - 1.0 ) * radius + side * aCorner.y * radius;
    vLengthR = len / radius;
    vCapsule = vec2( mix( -1.0, vLengthR + 1.0, aCorner.x ), aCorner.y );
    vLamp = 5.0;
    vPairOffset = vec2( 0.0 ); vWarm = 0.0;
    vIdentity = aCarAppearance;
    vIntensity = aCarFade.x * abs( turn ) * ( 1.0 - engineSide * turn * 0.5 )
      * ( 1.0 - smoothstep( 120.0, 180.0, distanceM ) ) * 0.35;
    #ifdef USE_FOG
      vFogDepth = -v.z;
      vSkyFogHeight = root.y;
    #endif
    gl_Position = projectionMatrix * v;
    return;
  }
  // Lamp 4 is acceleration exhaust. It retains the longitudinal drive gate.
  bool isTrail = aLamp > 3.5;
  if ( !isTrail && aCarLod.y > 0.5 ) {
    gl_Position = vec4( 2.0, 2.0, 2.0, 1.0 );
    return;
  }
  if ( isTrail && (aCarDrive.x <= 0.001 || aCarFade.w <= ${TRAFFIC_CPU_TRAIL_ATTRIBUTE_CUTOFF.toFixed(3)}) ) {
    // No trail this tier: a degenerate vertex outside the clip volume (no fragments, no fill).
    gl_Position = vec4( 2.0, 2.0, 2.0, 1.0 );
    return;
  }
  float kind = isTrail ? 4.0 : mod( aLamp, 2.0 );
  bool head = kind < 0.5;
  float lampSide = 0.0;
  float scale = aCarFade.y;
  float type = aCarShape.x;
  if (!trafficLampInView(aCarPos, type, scale, uCssPixelAngle, isTrail ? uTrailMax : 0.0)) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    return;
  }
  vec3 lamp;
  vec4 v0;
  mat2 lampFootprint;
  vec2 lampHalfSize;
  vec2 pairOffset;
  float lampGain;
  bool lampVisible = trafficLampKernel(aCarPos, dir, aCarShape.y, type, scale, head, lampSide,
    uCssPixelAngle, lamp, v0, lampFootprint, lampHalfSize, pairOffset, lampGain);
  if (!isTrail && !lampVisible) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    return;
  }
  if (isTrail) {
    vec3 baseRight=normalize(vec3(dir.z,0.0,-dir.x));vec3 baseUp=normalize(cross(dir,baseRight));
    float cb=cos(aCarShape.y),sb=sin(aCarShape.y);
    vec3 rightW=baseRight*cb+baseUp*sb,upW=baseUp*cb-baseRight*sb;
    vec3 local=trafficIdentityDeform(aCarAppearance,trafficVehicleAnchor(type,aLamp<4.5?-1.0:1.0,false),0.0,0.0);
    lamp=aCarPos+(rightW*local.x+upW*local.y+dir*local.z)*scale;
    v0 = viewMatrix * vec4(lamp, 1.0);
    vPairOffset = vec2(0.0);
  } else {
    vPairOffset = inverse(lampFootprint) * pairOffset;
  }
  float accelThrust = aCarDrive.x;
  float trailDrive = accelThrust;
  float trail = isTrail
    ? min( speed * 0.035, min( 8.0, 0.8 * trafficCarLength(type) * scale ) ) * accelThrust
    : 0.0;
  vec3 tailEnd = lamp - dir * trail;
  vec4 v1 = viewMatrix * vec4(tailEnd, 1.0);
  if ( isTrail ) {
    // R17: the cap is on screen. A trail nearer the camera than its car projects longer than its
    // world length suggests, so it is shortened until its projected length is at most
    // uTrailCarLengths times the car's own projected length (two refinement steps).
    vec4 ch = viewMatrix * vec4( aCarPos + dir * trafficLampShape(type, true).w * scale, 1.0 );
    vec4 ct = viewMatrix * vec4( aCarPos + dir * trafficLampShape(type, false).w * scale, 1.0 );
    float carScreen = length( ch.xy / max( - ch.z, 1.0 ) - ct.xy / max( - ct.z, 1.0 ) );
    for ( int k = 0; k < ${TRAFFIC_TRAIL_SCREEN_CAP_REFINEMENTS}; k ++ ) {
      float trailScreen = length( v0.xy / max( - v0.z, 1.0 ) - v1.xy / max( - v1.z, 1.0 ) );
      float limit = uTrailCarLengths * carScreen;
      if ( trailScreen > limit && trailScreen > 0.0 ) {
        trail *= limit / trailScreen;
        tailEnd = lamp - dir * trail;
        v1 = viewMatrix * vec4( tailEnd, 1.0 );
      }
    }
  }
  vec4 v;
  if (isTrail) {
    float startRadius = max(${TRAFFIC_TRAIL_START_RADIUS_M.toFixed(1)}, -v0.z * uCssPixelAngle * ${TRAFFIC_TRAIL_START_CSS_PIXEL_SCALE.toFixed(1)});
    float endRadius = startRadius * uTrailEndWidth;
    vec2 delta = v1.xy - v0.xy;
    float len = length(delta);
    vec2 axis = len > 1e-4 ? delta / len : vec2(0.0, -1.0);
    vec2 side = vec2(-axis.y, axis.x);
    float end = aCorner.x;
    float radius = mix(startRadius, endRadius, end);
    v = mix(v0, v1, end);
    v.xy += axis * (end * 2.0 - 1.0) * radius + side * aCorner.y * radius;
    vLengthR = len / (0.5 * (startRadius + endRadius));
    vCapsule = vec2(mix(-1.0, vLengthR + 1.0, end), aCorner.y);
  } else {
    vec2 corner = vec2(aCorner.x * 2.0 - 1.0, aCorner.y);
    vec2 filterSize = abs(lampFootprint[0]) + abs(lampFootprint[1])
      + abs(pairOffset) + vec2(-v0.z * uPixelAngle * 0.5);
    vec2 local = corner * filterSize;
    vec2 uv = inverse(lampFootprint) * local;
    v = v0;
    v.xy += local;
    vLengthR = 0.0;
    vCapsule = uv;
  }
  vIdentity = aCarAppearance;
  vLamp = kind;
  vWarm = aCarFade.z;

  // Both lamp groups use the car's bearing. Close passes must not change their angular origin.
  vec3 toCar = cameraPosition - aCarPos;
  float carDistance = length(toCar);
  vec3 toCam = carDistance > 0.0 ? normalize(toCar) : vec3(0.0);
  float facing = dot( dir, toCam );
  // T7: the red tail trail reads from almost any angle (a long-exposure streak); the white head
  // lamp only toward the front, so crossing rivers read as red ribbons with white oncoming points.
  vIntensity = aCarFade.x * trafficLampFacingGain( facing, head );
  if ( isTrail ) {
    vec3 toTrail = cameraPosition - lamp;
    float trailDistance = length(toTrail);
    vec3 toTrailCam = trailDistance > 0.0 ? normalize(toTrail) : vec3(0.0);
    vWarm = 0.0;
    vIntensity = aCarFade.x * aCarFade.w * accelThrust;
  }
  if (!head && !isTrail) vIntensity *= ${TRAFFIC_REAR_RUNNING_GAIN.toFixed(2)} + ${(TRAFFIC_REAR_BRAKE_GAIN - TRAFFIC_REAR_RUNNING_GAIN).toFixed(2)} * aCarDrive.y;

  if (!isTrail) vIntensity *= lampGain;
  #ifdef USE_FOG
    vFogDepth = - v.z;
    vSkyFogHeight = lamp.y;
  #endif
  gl_Position = projectionMatrix * v;
}
`;

const LAMP_FILTER_GLSL = /* glsl */ `
// Integrate a compact smooth kernel over one pixel. No sample count changes with distance.
vec2 trafficLampPrimitive(vec2 u) {
  vec2 c = clamp(u, -${TRAFFIC_LAMP_KERNEL_LIMIT.toFixed(1)}, ${TRAFFIC_LAMP_KERNEL_LIMIT.toFixed(1)});
  vec2 c2 = c * c;
  return c * (1.0 - c2 * (${TRAFFIC_LAMP_KERNEL_QUADRATIC_NUMERATOR.toFixed(1)} / ${TRAFFIC_LAMP_KERNEL_QUADRATIC_DENOMINATOR.toFixed(1)})
    + c2 * c2 * ${TRAFFIC_LAMP_KERNEL_QUARTIC_COEFFICIENT.toFixed(1)});
}
float trafficBoxLamp(vec2 uv, vec2 halfPixel) {
  vec2 integral = (trafficLampPrimitive(uv + halfPixel) - trafficLampPrimitive(uv - halfPixel))
    / max(2.0 * halfPixel, vec2(${TRAFFIC_LAMP_KERNEL_MIN_PIXEL_SIZE.toExponential(0)}));
  return max(integral.x * integral.y, 0.0);
}
vec2 trafficFilteredLamp(vec2 uv) {
  vec2 dx = dFdx(uv);
  vec2 dy = dFdy(uv);
  vec2 halfPixel = 0.5 * sqrt(dx * dx + dy * dy);
  return vec2(trafficBoxLamp(uv, halfPixel), trafficBoxLamp(uv * ${TRAFFIC_LAMP_KERNEL_CORE_SCALE.toFixed(1)}, halfPixel * ${TRAFFIC_LAMP_KERNEL_CORE_SCALE.toFixed(1)}));
}
vec2 trafficLampPair(vec2 uv, vec2 offset) {
  // Mean contribution keeps overlapping sub-pixel lamps from doubling the peak.
  return 0.5 * (trafficFilteredLamp(uv - offset)
    + trafficFilteredLamp(uv + offset));
}
`;

const STREAK_FRAGMENT = /* glsl */ `
uniform float uTime;
${TRAFFIC_IDENTITY_GLSL}
uniform float uIntensity;
uniform float uFogPenetration;
uniform float uTrailAlpha;

varying vec2 vCapsule;
varying float vLengthR;
varying float vLamp;
varying vec2 vPairOffset;
varying float vWarm;
varying float vIntensity;
varying vec2 vIdentity;

#include <fog_pars_fragment>
${SKYRIVER_OUTPUT_PARS_GLSL}
${LAMP_FILTER_GLSL}

void main() {
  float x = vCapsule.x;
  float along = clamp( x, 0.0, vLengthR );
  float dist = length( vec2( x - along, vCapsule.y ) );
  float support = 1.0 - smoothstep( ${IMPOSTOR_SUPPORT_TAPER_BAND[0].toFixed(2)}, ${IMPOSTOR_SUPPORT_TAPER_BAND[1].toFixed(2)}, dist );
  float body = exp( - dist * dist * ${TRAFFIC_LAMP_STREAK_BODY_EXPONENT.toFixed(1)} ) * support;
  float core = exp( - dist * dist * 10.0 );
  if (vLamp < 3.5) {
    vec2 filtered = trafficLampPair(vCapsule, vPairOffset);
    body = filtered.x;
    core = filtered.y;
  }
  if (vLamp > 6.5) {
    float t=(vLamp-7.0+along/max(vLengthR,.001))*.5;
    float fade=pow(max(0.0,1.0-t),1.25);
    vec3 air=vec3(.32,.46,.53)*body;
    #ifdef USE_FOG
      air*=pow(max(1.0-skyriverFogFactor(),0.0),uFogPenetration);
    #endif
    gl_FragColor=vec4(air*vIntensity*uIntensity*fade,1.0);return;
  }
  // Short blue control jets do not use the acceleration exhaust signal.
  if ( vLamp > 4.5 ) {
    float tail = 1.0 - smoothstep( 0.10, 1.0, along / max( vLengthR, 0.001 ) );
    vec3 controlColor = vec3( 0.06, 0.38, 0.72 ) * body + vec3( 0.32, 0.65, 0.90 ) * core;
    #ifdef USE_FOG
      controlColor *= pow( max( 1.0 - skyriverFogFactor(), 0.0 ), uFogPenetration );
    #endif
    gl_FragColor = vec4( controlColor * vIntensity * uIntensity * tail, 1.0 );
    return;
  }
  // Brightest at the lamp, fading down the trail.
  float t = vLengthR > 0.0 ? along / vLengthR : 0.0;
  // max(): with fast-math division t can land a hair above 1, and pow(negative) is NaN.
  // Head: a white-to-bright gradient that stays lit most of its length; tail: a red falloff.
  float trail = pow( max( 1.0 - t, 0.0 ), vLamp < 0.5 ? ${TRAFFIC_TRAIL_HEAD_FADE_EXPONENT.toFixed(1)} : ${TRAFFIC_TRAIL_TAIL_FADE_EXPONENT.toFixed(1)} );

  // R14: express streams burn pure white, freight mixes amber; tails are red everywhere.
  vec3 headColor = mix( vec3( ${TRAFFIC_STREAK_HEAD_WHITE_RGB.map((value) => value.toFixed(2)).join(', ')} ), vec3( ${TRAFFIC_STREAK_HEAD_WARM_RGB.map((value) => value.toFixed(2)).join(', ')} ), vWarm );
  vec3 tailColor = vec3( ${TRAFFIC_STREAK_TAIL_RGB.map((value) => value.toFixed(3)).join(', ')} );
  vec3 lampColor = vLamp < 0.5 ? headColor : tailColor;
  lampColor = trafficIdentityLampColor(vIdentity, lampColor, uTime);
  vec3 color = ( lampColor * body + mix( lampColor, vec3( 1.0 ), ${TRAFFIC_LAMP_KERNEL_CORE_WHITE_MIX.toFixed(1)} ) * core * ${TRAFFIC_LAMP_KERNEL_CORE_SHARE.toFixed(1)} ) * trail;
  if ( vLamp > 3.5 ) {
    // Acceleration exhaust stays red from every view.
    vec3 trailColor = tailColor;
    color = trailColor * body * pow( max( 1.0 - t, 0.0 ), ${TRAFFIC_TRAIL_END_FADE_EXPONENT.toFixed(1)} ) * uTrailAlpha;
  }

  gl_FragColor = vec4( color * ( vIntensity * uIntensity ), 1.0 );

${SKYRIVER_OUTPUT_APPLY_GLSL}
  #ifdef USE_FOG
    // Lights carry further through the rain than the concrete they pass: a softened fog curve.
    gl_FragColor.rgb *= pow( max( 1.0 - skyriverFogFactor(), 0.0 ), uFogPenetration );
  #endif
}
`;

/* ------------------------------------------------------------------------------------------------
 * R18 GPU cars: separate front and rear lamp kernels per car. Read position from the baked path
 * path table (trafficStreams.ts; impostorPosition is the CPU mirror — keep the two in step). Each
 * instance carries only (stream, arc offset, phase, seed) and a sub-row; update() advances uTime.
 * Two fixed-profile quads share each logical instance. Type and scale stay fixed per car.
 * ---------------------------------------------------------------------------------------------- */

const IMPOSTOR_VERTEX = /* glsl */ `
attribute vec2 aCorner;      // x: group edge 0/1; y: side -1..1
attribute float aLamp;      // non-instanced selector: 0 front profile, 1 rear profile
attribute vec4 aImp;         // logical path, arc offset 0..1, phase 0..1, appearance seed 0..1
attribute vec4 aFlow;        // sub-row, effective speed m/s, signed pass period s, pass amplitude m
attribute vec4 aRoute;       // baked row A, baked row B, hop start m, hop ramp m
attribute float aAppearance; // type + physical scale / 8, scale in [1, 6]
attribute float aFromAlpha;  // captured tier alpha at start of retarget
attribute mat4 aTwinPose;    // exact CPU hull matrix per permanent ID
attribute vec4 aTwinState;   // CPU twin state: x=hull, y=twin, z=sum, w=carID
attribute vec4 aTwinLight;   // warmth, bank, thrust, brake

uniform sampler2D uPaths;    // 8 streams x 4 variants, then 6 lanes, then the canyon warp row
uniform vec4 uStreamA[ NSTREAMS ]; // direction, nominal speed, sub-rows, width
uniform vec4 uForkSpan[ NFORKS ];  // fork 0 (start m, length m), fork 1 (start m, length m)
uniform vec4 uForkRamp[ NFORKS ];  // fork 0 ramp m, fork 1 ramp m, spare, spare
uniform vec4 uRingA[ NRINGS ];     // radius, altitude, direction, speed
uniform vec4 uRingB[ NRINGS ];     // sub-rows, width, radial meander, wobble
uniform float uRingLobes[ NRINGS ];
uniform vec2 uRingCentre;
uniform sampler2D uWebs;     // one row per city web: four texels of curve parameters
uniform float uTime;
uniform float uLoop;
uniform float uPathStep;
uniform float uPathLast;
uniform float uCorridor;
uniform float uPixelAngle;
uniform float uCssPixelAngle;
uniform vec2 uFarFalloff;    // brightness fades over [x, y] metres from the camera
uniform float uFadeFrom;     // kept for legacy / probe compatibility
uniform float uFadeK;        // tier crossfade progress 0..1
uniform float uTargetCount;  // present independent rows (web plus tour): the count older tiers used
uniform float uTourTarget;   // tour rows present: the first uTourTarget rows of the tour block
uniform float uWebCohortCount; // rows from this index on are tour rows
uniform float uCpuTwinCount;

varying vec2 vCoreUv;
varying vec2 vPairOffset;
varying float vHead;
varying float vWarm;
varying float vIntensity;
varying vec2 vIdentity;

#include <fog_pars_vertex>
${TRAFFIC_APPEARANCE_GLSL}


vec4 pathAt( int row, float f ) {
  float i0 = min( floor( f ), uPathLast - 1.0 );
  float fr = f - i0;
  vec4 a = texelFetch( uPaths, ivec2( int( i0 ), row ), 0 );
  vec4 b = texelFetch( uPaths, ivec2( int( i0 ) + 1, row ), 0 );
  return mix( a, b, fr );
}

// R21 smooth ramps. The quintic has zero first and second derivative at both ends, so a branch or a
// course change starts and ends without a kink (trafficStreams.quintic is the same function).
float quintic( float u ) {
  float c = clamp( u, 0.0, 1.0 );
  return c * c * c * ( 10.0 - 15.0 * c + 6.0 * c * c );
}

float quinticRate( float u ) {
  if ( u <= 0.0 || u >= 1.0 ) return 0.0;
  float k = 1.0 - u;
  return 30.0 * u * u * k * k;
}

float forkBump( float d, float len, float ramp ) {
  if ( len <= 0.0 || d <= 0.0 || d >= len ) return 0.0;
  return quintic( d / ramp ) * ( 1.0 - quintic( ( d - len + ramp ) / ramp ) );
}

float forkBumpRate( float d, float len, float ramp ) {
  if ( len <= 0.0 || d <= 0.0 || d >= len ) return 0.0;
  return ( quinticRate( d / ramp ) / ramp ) * ( 1.0 - quintic( ( d - len + ramp ) / ramp ) )
    - quintic( d / ramp ) * ( quinticRate( ( d - len + ramp ) / ramp ) / ramp );
}

// One path's canyon offset for one car: the baked centre and slopes, the car's own sub-row, and the
// merge re-scatter. The re-scatter dissolves the sub-row structure across a branch using a
// decorrelated phase and restores it exactly at both ends of the support, so a branch never reads as
// a copy of the main line's rows and the join stays continuous.
void pathOffset( int bakedRow, int stream, int forkBits, float row, float seed, float scatter,
    float p, float f, out vec4 off ) {
  vec4 c = pathAt( bakedRow, f );
  vec4 st = uStreamA[ stream ];
  float rows = st.z;
  float spacing = st.w / max( 1.0, rows - 1.0 );
  float rowIndex = min( rows - 1.0, floor( row * rows ) );
  float rowLat = ( rowIndex - ( rows - 1.0 ) * 0.5 ) * spacing + ( seed - 0.5 ) * spacing * 0.6;
  float rowVert = mod( rowIndex, 2.0 ) < 0.5 ? - 3.0 : 3.0;
  float scatterLat = ( scatter - 0.5 ) * st.w;
  float scatterVert = ( scatter - 0.5 ) * 6.0;
  float bump = 0.0;
  float rate = 0.0;
  if ( stream < NFORKS && forkBits != 0 ) {
    vec4 span = uForkSpan[ stream ];
    vec4 ramp = uForkRamp[ stream ];
    if ( ( forkBits & 1 ) != 0 ) {
      float d = mod( p - span.x, uLoop );
      bump += forkBump( d, span.y, ramp.x );
      rate += forkBumpRate( d, span.y, ramp.x );
    }
    if ( ( forkBits & 2 ) != 0 ) {
      float d = mod( p - span.z, uLoop );
      bump += forkBump( d, span.w, ramp.y );
      rate += forkBumpRate( d, span.w, ramp.y );
    }
  }
  off.x = c.x + rowLat + ( scatterLat - rowLat ) * bump;
  off.y = c.y + rowVert + ( scatterVert - rowVert ) * bump;
  off.z = c.z + ( scatterLat - rowLat ) * rate;
  off.w = c.w + ( scatterVert - rowVert ) * rate;
}

// SKYRIVER_WEB_ZERO_LIGHT_GATE
// Skip a curve only when every pose has zero far brightness.
// The stored sphere contains the full curve and source spread.
// Add both float margins before the range test.
bool webCurveBeyondZeroLight( int curve ) {
  int webRow = curve / WEB_CURVES_PER_ROW;
  int webColumn = ( curve - webRow * WEB_CURVES_PER_ROW ) * WEB_TEXELS_PER_CURVE;
  vec3 centre = texelFetch( uWebs, ivec2( webColumn, webRow ), 0 ).xyz;
  float radius = texelFetch( uWebs, ivec2( webColumn + 4, webRow ), 0 ).w;
  vec3 toCentre = cameraPosition - centre;
  float limit = uFarFalloff.y + radius + ${(TRAFFIC_WEB_FLOAT32_DRIFT_ALLOWANCE_M + TRAFFIC_CORRIDOR_FLOAT_MARGIN_M).toFixed(1)};
  return dot( toCentre, toCentre ) > limit * limit;
}

// City web (trafficWebs.ts, world space). The CPU mirror is evaluateTrafficWebPose: same Float32
// curve record, same arc, same quintic fork ramp. Keep the two in step.
void webPose( int curve, out vec3 pos, out vec3 dir, out float arcM ) {
  // WEB_CURVES_PER_ROW records share one texture row, so the texture stays inside every device's
  // extent limit. trafficWebs.trafficWebRecordOffset is the same arithmetic in float units.
  int webRow = curve / WEB_CURVES_PER_ROW;
  int webColumn = ( curve - webRow * WEB_CURVES_PER_ROW ) * WEB_TEXELS_PER_CURVE;
  vec4 w0 = texelFetch( uWebs, ivec2( webColumn, webRow ), 0 );
  vec4 w1 = texelFetch( uWebs, ivec2( webColumn + 1, webRow ), 0 );
  vec4 w2 = texelFetch( uWebs, ivec2( webColumn + 2, webRow ), 0 );
  vec4 w3 = texelFetch( uWebs, ivec2( webColumn + 3, webRow ), 0 );
  vec4 w4 = texelFetch( uWebs, ivec2( webColumn + 4, webRow ), 0 );
  float lengthM = w0.w;
  float speed = aFlow.y;
  float direction = aRoute.z;
  float forkBits = aRoute.y;
  // Wrapped before it reaches the trigonometry: every term of the curve is periodic in u, and an
  // unwrapped u grows with render time until its float32 step is coarser than the curve itself.
  float u = fract( aImp.y + direction * speed * uTime / lengthM );
  float theta = 6.28318530718 * u;
  float sin1 = sin( theta );
  float cos1 = cos( theta );
  // Double-angle identities, the same two forms the CPU mirror uses.
  float sin2 = 2.0 * sin1 * cos1;
  float cos2 = 1.0 - 2.0 * sin1 * sin1;
  float sinY = sin( theta + w1.w );
  float cosY = cos( theta + w1.w );
  float len = w3.w;
  float ramp = len * 0.5;
  float d = fract( u - w2.w );
  float bump = forkBits == 0.0 ? 0.0 : forkBump( d, len, ramp );
  float rate = forkBits == 0.0 ? 0.0 : forkBumpRate( d, len, ramp );
  // Per-car spread around the centreline: constant in time, so it changes no derivative, and the
  // certified arc envelopes carry it on every axis. The class declares it per curve in texel 4, so
  // a narrow route spreads its cars by metres and a sweeping one by a dozen.
  vec3 spread = ( vec3( aImp.w, aFlow.x, aImp.z ) - 0.5 ) * 2.0 * w4.x;
  pos = vec3(
    w0.x + w1.x * cos1 + w2.x * cos2 + w3.x * bump,
    w0.y + w1.y * sinY + w2.y * sin2 + w3.y * bump,
    w0.z + w1.z * sin1 + w2.z * sin2 + w3.z * bump ) + spread;
  vec3 slope = vec3(
    - 6.28318530718 * w1.x * sin1 - 2.0 * 6.28318530718 * w2.x * sin2 + w3.x * rate,
    6.28318530718 * w1.y * cosY + 2.0 * 6.28318530718 * w2.y * cos2 + w3.y * rate,
    6.28318530718 * w1.z * cos1 + 2.0 * 6.28318530718 * w2.z * cos2 + w3.z * rate );
  dir = normalize( slope ) * direction;
  arcM = u * lengthM;
}

void ringPose( int ring, out vec3 pos, out vec3 dir, out float arcM ) {
  // R18 air-traffic ring, world space (trafficStreams.impostorPosition's ring branch). Unchanged by
  // R21: the rings keep logical path ids 14..19, their surge, and their normalized population.
  vec4 ra = uRingA[ ring ];
  vec4 rb = uRingB[ ring ];
  float row = aFlow.x;
  float phase = aImp.z;
  float seed = aImp.w;
  float speed = ra.w * ( 0.9 + 0.2 * row );
  float surge = 110.0 * sin( uTime * ( 0.3 + 0.25 * row ) + phase * 97.0 );
  float theta = ( aImp.y * 6.28318530718 * ra.x + ra.z * speed * uTime + surge ) / ra.x;
  float rows = rb.x;
  float rowIndex = min( rows - 1.0, floor( row * rows ) );
  float spacing = rb.y / max( 1.0, rows - 1.0 );
  float rowOffset = ( rowIndex - ( rows - 1.0 ) * 0.5 ) * spacing + ( seed - 0.5 ) * spacing * 0.6;
  float fr = float( ring );
  float r = ra.x + rb.z * sin( uRingLobes[ ring ] * theta + fr * 1.7 ) + rowOffset;
  pos = vec3( uRingCentre.x + r * cos( theta ),
    ra.y + rb.w * sin( 3.0 * theta + fr * 2.3 ) + ( mod( rowIndex, 2.0 ) < 0.5 ? - 12.0 : 12.0 ) + ( fract( seed * 7.3 ) - 0.5 ) * 30.0 + 6.0 * sin( uTime * 0.33 + phase * 17.0 ),
    uRingCentre.y + r * sin( theta ) );
  dir = vec3( - sin( theta ), 0.0, cos( theta ) ) * ra.z;
  arcM = theta * ra.x;
}

void main() {
  vec3 pos;
  vec3 dir;
  float canyonArcM = 0.0;
  bool isTwin = float( gl_InstanceID ) < uCpuTwinCount;
  bool hasNearPose = !isTwin && aTwinPose[3].w > 0.5;

  if ( isTwin || hasNearPose ) {
    if ( isTwin && aTwinState.y <= 0.0 ) {
      gl_Position = vec4( 2.0, 2.0, 2.0, 1.0 );
      return;
    }
    pos = aTwinPose[3].xyz;
    vec3 fwd = aTwinPose[2].xyz;
    float fwdLen = length( fwd );
    dir = fwdLen > 1e-4 ? fwd / fwdLen : vec3( 0.0, 0.0, 1.0 );
  } else {
    int k = int( aImp.x + 0.5 );
    float row = aFlow.x;
    float phase = aImp.z;
    float seed = aImp.w;
    if ( k >= NSTREAMS + NRINGS ) {
      // CPU twins and near poses cannot reach this branch.
      if ( webCurveBeyondZeroLight( int( aRoute.x + 0.5 ) ) ) {
        gl_Position = vec4( 2.0, 2.0, 2.0, 1.0 );
        return;
      }
      webPose( int( aRoute.x + 0.5 ), pos, dir, canyonArcM );
    } else if ( k >= NSTREAMS ) {
      ringPose( k - NSTREAMS, pos, dir, canyonArcM );
    } else {
      vec4 st = uStreamA[ k ];
      float speed = aFlow.y;
      float q = aImp.y * uLoop + st.x * speed * uTime;
      float lapIndex = floor( q / uLoop );
      float p = q - lapIndex * uLoop;
      canyonArcM = q;
      float f = p / uPathStep;
      int rowA = int( aRoute.x + 0.5 );
      int rowB = int( aRoute.y + 0.5 );
      int streamB = rowB < LANE_ROW_0 ? rowB / NVARIANTS : rowB - LANE_ROW_0 + NFORKS;
      int forkBits = k < NFORKS ? rowA - k * NVARIANTS : 0;
      float scatter = fract( aImp.z * 41.7 + aImp.w * 17.3 );
      float u = ( p - aRoute.z ) / aRoute.w;
      float s = quintic( u );
      float sRate = quinticRate( u ) / aRoute.w;
      bool evenLap = mod( lapIndex, 2.0 ) < 0.5;
      float hopW = evenLap ? s : 1.0 - s;
      float hopRate = evenLap ? sRate : - sRate;
      vec4 offA;
      pathOffset( rowA, k, forkBits, row, seed, scatter, p, f, offA );
      vec4 offB = offA;
      if ( rowB != rowA ) pathOffset( rowB, streamB, forkBits, row, seed, scatter, p, f, offB );
      float passPeriod = abs( aFlow.z );
      float passAmp = aFlow.z < 0.0 ? - aFlow.w : aFlow.w;
      float passArg = 6.28318530718 * ( uTime / passPeriod + phase );
      float passSin = sin( passArg * 0.5 );
      float pass = passAmp * passSin * passSin;
      float passRate = passAmp * ( 3.14159265359 / passPeriod ) * sin( passArg );
      float driftArg = uTime * 0.4 + phase * 31.0;
      float bobArg = uTime * 0.33 + phase * 17.0;
      float x = offA.x + ( offB.x - offA.x ) * hopW + pass + 3.0 * sin( driftArg );
      float y = offA.y + ( offB.y - offA.y ) * hopW + ( fract( seed * 7.3 ) - 0.5 ) * 6.0 + 2.0 * sin( bobArg );
      float dxdv = offA.z + ( offB.z - offA.z ) * hopW + ( offB.x - offA.x ) * hopRate;
      float dydv = offA.w + ( offB.w - offA.w ) * hopW + ( offB.y - offA.y ) * hopRate;
      x = clamp( x, - uCorridor, uCorridor );
      vec4 w = pathAt( WARP_ROW, f );
      vec2 h = normalize( w.zw );
      pos = vec3( w.x + x * h.x, y, w.y - x * h.y );
      float along = st.x * speed;
      float across = dxdv * along + passRate + 1.2 * cos( driftArg );
      float up = dydv * along + 0.66 * cos( bobArg );
      dir = normalize( vec3( along * h.y + across * h.x, up, along * h.x - across * h.y ) );
    }
  }

  vec3 toCam = cameraPosition - pos;
  float dist = length( toCam );
  bool head = aLamp < 0.5;
  float type = floor(aAppearance);
  float scale = fract(aAppearance) * 8.0;
  if (!trafficLampInView(pos, type, scale, uCssPixelAngle, 0.0)) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    return;
  }
  float lampSide = 0.0;
  float end = aCorner.x;
  vec3 lamp;
  vec4 v0;
  mat2 lampFootprint;
  vec2 halfSize;
  vec2 pairOffset;
  float lampGain;
  float bank = isTwin || hasNearPose ? aTwinLight.y : 0.0;
  if (!trafficLampKernel(pos, dir, bank, type, scale, head, lampSide,
    uCssPixelAngle, lamp, v0, lampFootprint, halfSize, pairOffset, lampGain)) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    return;
  }
  vec3 toCar = cameraPosition - pos;
  float facing = dot(dir, toCar / max(length(toCar), 1.0));
  vec2 filterSize = abs(lampFootprint[0]) + abs(lampFootprint[1]) + abs(pairOffset)
    + vec2(-v0.z * uPixelAngle * 0.5);
  vec2 local = vec2(end * 2.0 - 1.0, aCorner.y) * filterSize;
  vec4 vv = v0;
  vv.xy += local;
  vCoreUv = inverse(lampFootprint) * local;
  vPairOffset = inverse(lampFootprint) * pairOffset;

  vIdentity = vec2(aAppearance, aImp.w);
  vHead = head ? 1.0 : 0.0;
  vWarm = isTwin || hasNearPose ? aTwinLight.x : 0.0;

  if ( isTwin ) {
    vIntensity = aTwinState.y * lampGain * trafficLampFacingGain(facing, head);
    if ( vIntensity <= 0.0 ) {
      gl_Position = vec4( 2.0, 2.0, 2.0, 1.0 );
      return;
    }
  } else {
    float localID = float( gl_InstanceID ) - uCpuTwinCount;
    // Same rule as impostorRowPresent (lightHandover.ts). Web rows lead; tour rows follow.
    bool rowPresent = localID < uWebCohortCount ? localID < uTargetCount - uTourTarget : localID - uWebCohortCount < uTourTarget;
    float toAlpha = rowPresent ? 1.0 : 0.0;
    float tierPresence = mix( aFromAlpha, toAlpha, uFadeK );
    float farBrightness = 1.0 - smoothstep( uFarFalloff.x, uFarFalloff.y, dist );
    if ( hasNearPose ) {
      tierPresence = aTwinState.x + aTwinState.y;
      farBrightness = 1.0;
    }
    float seed = aImp.w;
    vIntensity = (${TRAFFIC_GPU_SEED_BRIGHTNESS_BASE.toFixed(2)} + ${TRAFFIC_GPU_SEED_BRIGHTNESS_SPAN.toFixed(1)} * fract(seed * ${TRAFFIC_GPU_SEED_BRIGHTNESS_MULTIPLIER.toFixed(1)})) * lampGain
      * trafficLampFacingGain(facing, head) * tierPresence * farBrightness;
    // Add both shares on the same lamp row. The hull and its lamp use one pose.
    // Independent cars have no hull replacement. Retain their lamps at every near distance.
    // Remove a tier instance only after its intensity reaches zero.
    if ( vIntensity <= 0.0 ) {
      gl_Position = vec4( 2.0, 2.0, 2.0, 1.0 );
      return;
    }
  }

  if ( !head ) vIntensity *= ${TRAFFIC_REAR_RUNNING_GAIN.toFixed(2)} + ${(TRAFFIC_REAR_BRAKE_GAIN - TRAFFIC_REAR_RUNNING_GAIN).toFixed(2)} * ((isTwin || hasNearPose) ? aTwinLight.w : 0.0);

  #ifdef USE_FOG
    vFogDepth = - vv.z;
    vSkyFogHeight = lamp.y;
  #endif
  gl_Position = projectionMatrix * vv;
}
`;

const IMPOSTOR_FRAGMENT = /* glsl */ `
uniform float uTime;
${TRAFFIC_IDENTITY_GLSL}
uniform float uIntensity;
uniform float uFogPenetration;

varying vec2 vCoreUv;
varying vec2 vPairOffset;
varying float vHead;
varying float vWarm;
varying float vIntensity;
varying vec2 vIdentity;

#include <fog_pars_fragment>
${SKYRIVER_OUTPUT_PARS_GLSL}
${LAMP_FILTER_GLSL}

void main() {
  vec2 filtered = trafficLampPair(vCoreUv, vPairOffset);
  vec3 headColor = mix(vec3(${TRAFFIC_STREAK_HEAD_WHITE_RGB.map((value) => value.toFixed(2)).join(', ')}), vec3(${TRAFFIC_STREAK_HEAD_WARM_RGB.map((value) => value.toFixed(2)).join(', ')}), vWarm);
  vec3 tailColor = vec3(${TRAFFIC_STREAK_TAIL_RGB.map((value) => value.toFixed(3)).join(', ')});
  vec3 lampColor = mix(tailColor, headColor, vHead);
  lampColor = trafficIdentityLampColor(vIdentity, lampColor, uTime);
  vec3 color = lampColor * filtered.x + mix(lampColor, vec3(1.0), ${TRAFFIC_LAMP_KERNEL_CORE_WHITE_MIX.toFixed(1)}) * filtered.y * ${TRAFFIC_LAMP_KERNEL_CORE_SHARE.toFixed(1)};
  gl_FragColor = vec4( color * ( vIntensity * uIntensity ), 1.0 );
${SKYRIVER_OUTPUT_APPLY_GLSL}
  #ifdef USE_FOG
    gl_FragColor.rgb *= pow( max( 1.0 - skyriverFogFactor(), 0.0 ), uFogPenetration );
  #endif
}
`;

/**
 * The impostor vertex source and the two names a GPU probe needs, exported read-only so a test or a
 * transform-feedback probe can check them without adding a production draw.
 *   - `IMPOSTOR_POSITION_ANCHOR_GLSL` occurs exactly once, after both position branches.
 *   - `IMPOSTOR_CANYON_ARC_GLSL` names the nominal canyon progress variable in scope there: the
 *     unwrapped signed canyon arc in metres, which advances at exactly the car's effective speed.
 */
export const IMPOSTOR_VERTEX_GLSL = IMPOSTOR_VERTEX;
export const IMPOSTOR_POSITION_ANCHOR_GLSL = 'vec3 toCam = cameraPosition - pos;';
export const IMPOSTOR_CANYON_ARC_GLSL = 'canyonArcM';

/** What a permanent car index is: its role in the swarm and the stream it belongs to. */
export type CarRole = 'escort' | 'chase-stream' | 'chase-free' | 'stream' | 'free';

export interface CarPlan {
  role: CarRole;
  /** Stream index, initial cohort rank for 'chase-stream', or 255 for a free car. */
  stream: number;
}

const carPlanShares = STREAMS.reduce<number[]>((acc, st) => { acc.push((acc[acc.length - 1] ?? 0) + st[9]!); return acc; }, []);

/**
 * The permanent role and stream of one car index. Pure in (seed, car) — no tier, no time — so a
 * quality change cannot alter its role or stream, and the hop census below is exact rather than sampled.
 */
export function carTrafficPlan(seed: number, car: number, out: CarPlan): void {
  const h = (k: number): number => hash01(car ^ (seed | 0), k);
  if (car < ESCORT_COUNT) { out.role = 'escort'; out.stream = 255; return; }
  if (car < ESCORT_COUNT + CHASE_COUNT) {
    if (h(0x41) < CHASE_STREAM_SHARE) { out.role = 'chase-stream'; out.stream = h(0x42) < 0.65 ? 0 : 1; return; }
    out.role = 'chase-free';
    out.stream = 255;
    return;
  }
  if (h(0x41) < STREAM_SHARE) {
    const pick = h(0x42) * carPlanShares[carPlanShares.length - 1]!;
    let stream = 0;
    while (stream < STREAMS.length - 1 && carPlanShares[stream]! <= pick) stream += 1;
    out.role = 'stream';
    out.stream = stream;
    return;
  }
  out.role = 'free';
  out.stream = 255;
}

export interface HopCensus {
  readonly carCount: number;
  /** Normal stream cars in this tier. Escorts and the R15 sticky chase band are excluded. */
  readonly streamCars: number;
  readonly hopCars: number;
  readonly share: number;
}

/**
 * R21 course-change census for one tier. The hop decision depends only on the car index and the
 * seed's salt, so this reports exactly what the renderer does.
 */
export function trafficHopCensus(seed: number, carCount: number): HopCensus {
  const model = renderTrafficModel(seed);
  const plan: CarPlan = { role: 'free', stream: 255 };
  let streamCars = 0;
  let hopCars = 0;
  for (let car = 0; car < carCount; car += 1) {
    carTrafficPlan(seed, car, plan);
    if (plan.role !== 'stream') continue;
    streamCars += 1;
    if (carHops(car, model.carSalt, cpuHopShare(car))) hopCars += 1;
  }
  return { carCount, streamCars, hopCars, share: streamCars === 0 ? 0 : hopCars / streamCars };
}

function carIdentitySeed(seed: number, car: number): number {
  return Math.fround(hash01(car ^ (seed | 0), 0x63f1));
}

function buildImpostorGeometry(
  model: RenderTrafficModel,
  cpuTwinCount: number,
  attrs: ImpostorAttributes,
  renderArchetypes: ArrayLike<number>,
  sizeScales: ArrayLike<number>,
  cohorts: Readonly<{ webCohortCount: number; tourCapacity: number }>,
): InstancedBufferGeometry {
  const totalCount = cpuTwinCount + attrs.count;
  const geometry = new InstancedBufferGeometry();
  // The position attribute is omitted to fit the WebGL attribute limit.
  geometry.setAttribute('aCorner', new BufferAttribute(new Float32Array([
    0, -1, 0, 1, 1, 1, 1, -1,
    0, -1, 0, 1, 1, 1, 1, -1,
  ]), 2));
  geometry.setAttribute('aLamp', new BufferAttribute(new Float32Array([0, 0, 0, 0, 1, 1, 1, 1]), 1));
  geometry.setIndex([0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7]);


  const impArray = new Float32Array(totalCount * 4);
  impArray.set(attrs.streamArcPhaseSeed, cpuTwinCount * 4);
  for (let car = 0; car < cpuTwinCount; car += 1) {
    impArray[car * 4 + 3] = carIdentitySeed(model.seed, car);
  }
  geometry.setAttribute('aImp', new InstancedBufferAttribute(impArray, 4));

  const flowArray = new Float32Array(totalCount * 4);
  flowArray.set(attrs.flow, cpuTwinCount * 4);
  geometry.setAttribute('aFlow', new InstancedBufferAttribute(flowArray, 4));

  const routeArray = new Float32Array(totalCount * 4);
  routeArray.set(attrs.route, cpuTwinCount * 4);
  geometry.setAttribute('aRoute', new InstancedBufferAttribute(routeArray, 4));

  const appearanceArray = new Float32Array(totalCount);
  for (let car = 0; car < cpuTwinCount; car += 1) {
    appearanceArray[car] = renderArchetypes[car]! + sizeScales[car]! / 8.0;
  }
  appearanceArray.set(attrs.appearance, cpuTwinCount);
  geometry.setAttribute('aAppearance', new InstancedBufferAttribute(appearanceArray, 1));

  const fromAlphaArray = new Float32Array(totalCount);
  const fromAlphaAttr = new InstancedBufferAttribute(fromAlphaArray, 1);
  fromAlphaAttr.setUsage(DynamicDrawUsage);
  geometry.setAttribute('aFromAlpha', fromAlphaAttr);

  const twinPoseArray = new Float32Array(totalCount * 16);
  const twinPoseAttr = new InstancedBufferAttribute(twinPoseArray, 16);
  twinPoseAttr.setUsage(DynamicDrawUsage);
  geometry.setAttribute('aTwinPose', twinPoseAttr);

  const twinStateArray = new Float32Array(totalCount * 4);
  for (let car = 0; car < cpuTwinCount; car += 1) {
    twinStateArray[car * 4 + 3] = car;
  }
  const twinStateAttr = new InstancedBufferAttribute(twinStateArray, 4);
  twinStateAttr.setUsage(DynamicDrawUsage);
  geometry.setAttribute('aTwinState', twinStateAttr);

  const twinLightArray = new Float32Array(totalCount * 4);
  const twinLightAttr = new InstancedBufferAttribute(twinLightArray, 4);
  twinLightAttr.setUsage(DynamicDrawUsage);
  geometry.setAttribute('aTwinLight', twinLightAttr);

  geometry.userData.cpuTwinCount = cpuTwinCount;
  geometry.userData.impostorPlacement = attrs.placement;
  // The submitted target equation: instanceCount = cpuTwinCount + webCohortCount + tour budget,
  // where the permanent web cohort leads the independent block and the tour cohort fades behind it.
  geometry.userData.webCohortCount = cohorts.webCohortCount;
  geometry.userData.tourCapacity = cohorts.tourCapacity;
  geometry.userData.independentCapacity = cohorts.webCohortCount + cohorts.tourCapacity;
  geometry.userData.uploadGeneration = 0;
  geometry.instanceCount = 0;
  return geometry;
}

function buildStreakGeometry(capacity: number): InstancedBufferGeometry {
  const corner: number[] = [];
  const lamp: number[] = [];
  const index: number[] = [];
  // Lamp pairs, acceleration exhaust, and two control jets share this draw.
  for (const l of [0, 1, 4, 5, 6, 7, 8, 9, 10, 11]) {
    const base = corner.length / 2;
    for (const [end, side] of [[0, -1], [0, 1], [1, 1], [1, -1]] as const) {
      corner.push(end, side);
      lamp.push(l);
    }
    index.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  const geometry = new InstancedBufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array((corner.length / 2) * 3), 3));
  geometry.setAttribute('aCorner', new BufferAttribute(new Float32Array(corner), 2));
  geometry.setAttribute('aLamp', new BufferAttribute(new Float32Array(lamp), 1));
  geometry.setIndex(index);
  const pos = new InstancedBufferAttribute(new Float32Array(capacity * 3), 3);
  const dir = new InstancedBufferAttribute(new Float32Array(capacity * 4), 4);
  const fade = new InstancedBufferAttribute(new Float32Array(capacity * 4), 4);
  const lod = new InstancedBufferAttribute(new Float32Array(capacity * 3), 3);
  const shape = new InstancedBufferAttribute(new Float32Array(capacity * 2), 2);
  pos.setUsage(DynamicDrawUsage);
  dir.setUsage(DynamicDrawUsage);
  fade.setUsage(DynamicDrawUsage);
  lod.setUsage(DynamicDrawUsage);
  shape.setUsage(DynamicDrawUsage);
  geometry.setAttribute('aCarPos', pos);
  geometry.setAttribute('aCarDir', dir);
  geometry.setAttribute('aCarFade', fade);
  geometry.setAttribute('aCarLod', lod);
  geometry.setAttribute('aCarShape', shape);
  const drive = new InstancedBufferAttribute(new Float32Array(capacity * 2), 2);
  drive.setUsage(DynamicDrawUsage);
  geometry.setAttribute('aCarDrive', drive);
  const appearance = new InstancedBufferAttribute(new Float32Array(capacity * 2), 2);
  appearance.setUsage(DynamicDrawUsage);
  geometry.setAttribute('aCarAppearance', appearance);
  for(const name of ['aWingLeft1','aWingLeft2','aWingRight1','aWingRight2']) {
    const history=new InstancedBufferAttribute(new Float32Array(capacity*4),4);
    history.setUsage(DynamicDrawUsage);geometry.setAttribute(name,history);
  }
  geometry.instanceCount = 0;
  return geometry;
}

/** Resolves either accepted time form to continuous seconds. */
function secondsOf(time: TrafficTime): number {
  const seconds = typeof time === 'number' ? time : (time.tick + time.alpha) / TRAFFIC_TICK_RATE_HZ;
  if (!Number.isFinite(seconds)) fail('SKYRIVER_TRAFFIC_TIME_INVALID');
  return seconds;
}

function assertQuality(quality: TrafficQuality, maxCarCount: number): void {
  if (!Number.isInteger(quality.carCount) || quality.carCount < 1) {
    fail('SKYRIVER_TRAFFIC_TIER_CARS_INVALID');
  }
  if (quality.carCount > maxCarCount) fail('SKYRIVER_TRAFFIC_TIER_OVER_MAX');
  if (!Number.isInteger(quality.thrusterBudget) || quality.thrusterBudget < 0) {
    fail('SKYRIVER_TRAFFIC_TIER_GLOW_INVALID');
  }
  if (quality.thrusterBudget > quality.carCount) fail('SKYRIVER_TRAFFIC_TIER_GLOW_OVER_CARS');
  if (quality.totalImpostors !== undefined && (!Number.isFinite(quality.totalImpostors) || quality.totalImpostors < 0)) {
    fail('SKYRIVER_TRAFFIC_TIER_TOTAL_IMPOSTORS_INVALID');
  }
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

/**
 * Builds the traffic.
 *
 * Everything that costs real work happens here, once: the seeded parameter derivation, the river
 * assignment, the archetype geometry and the instance buffers. After this, a frame costs one
 * arithmetic pass over the active cars.
 */
export function createSkyriverTraffic(options: SkyriverTrafficOptions): SkyriverTraffic {
  if (TRAFFIC_TICK_RATE_HZ !== SKYRIVER_TICK_RATE) {
    // A silent mismatch here would make interpolated traffic drift against the shuttle.
    fail('SKYRIVER_TRAFFIC_TICK_RATE_MISMATCH');
  }

  const maxCarCount = options.maxCarCount ?? options.quality.carCount;
  if (!Number.isInteger(maxCarCount) || maxCarCount < 1 || maxCarCount > TRAFFIC_MAX_CARS) {
    fail('SKYRIVER_TRAFFIC_MAX_CARS_INVALID');
  }
  assertQuality(options.quality, maxCarCount);

  // The swarm flows in the straight canyon stretch, which is the visual corridor rather than the
// flyable volume; those were one constant until T2 split them (src/sim/bounds.ts).
  const bounds: TrafficBounds = options.bounds ?? SKYRIVER_VISUAL_CORRIDOR;
  const laneMinX = bounds.minX + WALL_MARGIN_M;
  const laneMaxX = bounds.maxX - WALL_MARGIN_M;
  if (laneMaxX <= laneMinX) fail('SKYRIVER_TRAFFIC_BOUNDS_TOO_SMALL');

  const params = deriveTrafficParams(options.seed, maxCarCount);
  /**
   * R21: one seed-owned traffic model. It holds the seeded fork and course-change network and the
   * baked path table, and both populations read it — the CPU cars below and the GPU impostors — so
   * they fly exactly the same corridors. The simulation never sees it.
   */
  const model = renderTrafficModel(options.seed);
  const blockField = createTrafficBlockField(options.seed);
  const blockClearance = { y: 0, dYdx: 0, dYdy: 1, dYdz: 0 };
  const routeObstacles = deriveTrafficCorridorObstacles(options.seed);

  const seedSalt = options.seed | 0;

  // ---- Per-car constants. Indexed by global car index, so a tier change recomputes nothing.
  const carHomeX = new Float32Array(maxCarCount);
  const carHomeY = new Float32Array(maxCarCount);
  const chaseFreeHomeX = new Float32Array(maxCarCount);
  const chaseFreeHomeY = new Float32Array(maxCarCount);
  const carPhase = new Float32Array(maxCarCount);
  const carSpeed = new Float32Array(maxCarCount);
  const carDirection = new Float32Array(maxCarCount);
  const carDriftA = new Float32Array(maxCarCount);
  const carDriftW = new Float32Array(maxCarCount);
  const carDriftP = new Float32Array(maxCarCount);
  const carClimbA = new Float32Array(maxCarCount);
  const carClimbW = new Float32Array(maxCarCount);
  const carClimbP = new Float32Array(maxCarCount);
  const sizeScale = new Float32Array(maxCarCount);
  /** R11: stream index per car, or 255 for a free floater. Chase cars use it as a nearest-stream rank. */
  const carStream = new Uint8Array(maxCarCount).fill(255);
  const carRow = new Float32Array(maxCarCount);
  /** R12: 40% of express cars drop out beyond ~1 km, breaking the distant white dot-chains. */
  const carThinFar = new Uint8Array(maxCarCount);
  /** R14: headlamp warmth 0 (white) .. 1 (amber). */
  const carWarm = new Float32Array(maxCarCount);
  /**
   * R21 per-car flow, from the shared model. A stream car's speed is its own sample inside its class
   * band, not the stream's nominal speed, and its route records the branch it took and the course
   * change it makes once a lap. Every value is a function of the permanent car index, so an admitted car keeps its route. New cohorts can receive a hidden presentation phase offset.
   */
  const carCruiseMps = new Float32Array(maxCarCount);
  const carEffectiveMps = new Float32Array(maxCarCount);
  const carConvoy = new Uint8Array(maxCarCount);
  const carPassAmpM = new Float32Array(maxCarCount);
  const carPassPeriodS = new Float32Array(maxCarCount);
  const carForkBits = new Uint8Array(maxCarCount);
  const carRouteA = new Uint8Array(maxCarCount);
  const carRouteB = new Uint8Array(maxCarCount);
  const carHopStartM = new Float32Array(maxCarCount);
  const carHopRampM = new Float32Array(maxCarCount);
  /** Appearance seed 0..1: the sub-row jitter and the merge re-scatter read it. */
  const carAppearance = new Float32Array(maxCarCount);
  const tintR = new Float32Array(maxCarCount);
  const tintG = new Float32Array(maxCarCount);
  const tintB = new Float32Array(maxCarCount);

  /** Density pulse per stream car, so its convoy is shared with the rest of its clump. */
  const carFlowInput: FlowInput = { path: 0, index: 0, salt: 0, pulse: 0, row: 0, phase: 0, appearanceSeed: 0, hopShare: 0, allowForks: true };
  const carFlowScratch = newFlowSample();
  const carPlan: CarPlan = { role: 'free', stream: 255 };

  const renderArchetype = new Uint8Array(maxCarCount);
  const archetypeTotals = new Int32Array(RENDER_ARCHETYPES);
  for (let car = 0; car < maxCarCount; car += 1) {
    const archetype = params.archetype[car];
    if (archetype >= TRAFFIC_ARCHETYPE_COUNT) fail('SKYRIVER_TRAFFIC_ARCHETYPE_OUT_OF_RANGE');
    carTrafficPlan(options.seed, car, carPlan);
    const freight = carPlan.role === 'stream' && streamClass(carPlan.stream) === 'freight';
    const variant = (Math.floor(hash01(car, 0x7e57) * 0x100000000) & 1) !== 0;
    const render = trafficRenderProfile(archetype, variant, freight);
    renderArchetype[car] = render;
    archetypeTotals[render] = archetypeTotals[render] + 1;
  }
  // Car indices grouped by archetype, each group ascending, so tier N is a prefix of every group.
  const groupCars: Int32Array[] = [];
  for (let archetype = 0; archetype < RENDER_ARCHETYPES; archetype += 1) {
    groupCars.push(new Int32Array(archetypeTotals[archetype]));
  }
  const groupFill = new Int32Array(RENDER_ARCHETYPES);

  for (let car = 0; car < maxCarCount; car += 1) {
    const archetype = renderArchetype[car]!;
    const group = groupCars[archetype];
    group[groupFill[archetype]] = car;
    groupFill[archetype] = groupFill[archetype] + 1;

    const h = (k: number): number => hash01(car ^ seedSalt, k);
    const chase = car >= ESCORT_COUNT && car < ESCORT_COUNT + CHASE_COUNT;
    carDirection[car] = h(0x11) < (chase ? 0.3 : 0.5) ? -1 : 1;
    // One definition of a car's role and stream, shared with trafficHopCensus.
    carTrafficPlan(options.seed, car, carPlan);
    if (carPlan.role === 'chase-stream') {
      // Chase band: rank 0/1 selects the cohort streams bound at the first valid anchor.
      carStream[car] = carPlan.stream;
      carRow[car] = h(0x43);
      carHomeX[car] = (h(0x21) * 2 - 1);
      carHomeY[car] = (h(0x22) * 2 - 1);
      carSpeed[car] = 0;
    } else if (carPlan.role === 'chase-free') {
      // Free floaters near the shuttle, at offsets kept off its own line.
      let lateral = (h(0x21) * 2 - 1) * 175;
      let lift = (h(0x22) * 2 - 1) * 70;
      if (Math.abs(lateral) < 35 && Math.abs(lift) < 20) lift = Math.sign(lift || 1) * (20 + h(0x23) * 30);
      if (lift < -10 && Math.abs(lateral) < 110) lateral = Math.sign(lateral || 1) * (110 + h(0x24) * 100);
      carHomeX[car] = lateral;
      carHomeY[car] = lift;
      carSpeed[car] = carDirection[car] > 0 ? 90 + h(0x25) * 110 : 60 + h(0x25) * 80;
    } else if (carPlan.role === 'stream') {
      const st = STREAMS[carPlan.stream]!;
      carStream[car] = carPlan.stream;
      carThinFar[car] = st[5]! > 150 && h(0x51) < 0.4 ? 1 : 0;
      carDirection[car] = st[2]!;
      carRow[car] = h(0x43);
      carHomeX[car] = (h(0x21) * 2 - 1);
      carHomeY[car] = (h(0x22) * 2 - 1);
      // The R21 flow below replaces the stream's nominal speed with this car's own band sample.
      carSpeed[car] = st[5]!;
    } else if (carPlan.role === 'free' || carPlan.role === 'escort') {
      carSpeed[car] = Math.abs(params.speed[car]!) * SPEED_SCALE * (0.8 + 0.4 * h(0x25));
    }
    carPhase[car] = params.phase[car]!;
    if (carStream[car] !== 255) {
      // The sub-row jitter and the merge re-scatter read this as the car's appearance channel. The
      // 0.6 spacing factor reproduces the R11 jitter exactly: carHomeX is already in [-1, 1].
      carAppearance[car] = (carHomeX[car]! + 1) * 0.5;
    }
    if (carStream[car] !== 255) {
      // Density pulses: continuous periodic density modulation, one set per stream.
      const st = STREAMS[carStream[car]!]!;
      const pulses = st[8]!;
      const pulseSample = streamPulseArc(carStream[car]!, pulses, carPhase[car]!);
      const pulse = pulseSample.pulse;
      if (!chase) carPhase[car] = pulseSample.arc;
      // R21 flow: the class band, the convoy, the passing offset, the branch bits, and the course
      // change. The hop share follows the permanent index cohort, so the low tier (cars 0..599)
      // keeps fixed trajectories and the medium and high tiers both land near 15%.
      carFlowInput.path = carStream[car]!;
      carFlowInput.index = car;
      carFlowInput.salt = model.carSalt;
      carFlowInput.pulse = pulse;
      carFlowInput.row = carRow[car]!;
      carFlowInput.phase = carPhase[car]!;
      carFlowInput.appearanceSeed = carAppearance[car]!;
      carFlowInput.hopShare = chase ? 0 : cpuHopShare(car);
      carFlowInput.allowForks = !chase;
      sampleStreamFlow(model, carFlowInput, carFlowScratch);
      carCruiseMps[car] = carFlowScratch.sampledCruiseMps;
      carEffectiveMps[car] = carFlowScratch.effectiveMps;
      carConvoy[car] = carFlowScratch.convoy ? 1 : 0;
      carPassAmpM[car] = carFlowScratch.passAmplitudeM;
      carPassPeriodS[car] = carFlowScratch.passPeriodS;
      carForkBits[car] = carFlowScratch.forkBits;
      carRouteA[car] = carFlowScratch.bakedRowA;
      carRouteB[car] = carFlowScratch.bakedRowB;
      carHopStartM[car] = carFlowScratch.hopStartM;
      carHopRampM[car] = carFlowScratch.hopRampM;
      if (carRouteA[car] !== carRouteB[car]
        && carHopStartM[car]! + carHopRampM[car]! > CANYON_LOOP_LENGTH_M) {
        throw new Error(`SKYRIVER_TRAFFIC_CPU_HOP_CROSSES_LAP:${car}:${carHopStartM[car]}:${carHopRampM[car]}`);
      }
      carSpeed[car] = carFlowScratch.effectiveMps;
      carWarm[car] = carFlowScratch.kind === 'express'
        ? 0
        : carFlowScratch.kind === 'freight' ? (h(0x52) < 0.5 ? 1 : 0.15) : 0.25 * h(0x52);
    }
    carDriftA[car] = DRIFT_MIN_M + h(0x31) * DRIFT_SPAN_M;
    // R21: a free car's heading preference rotates on a 20-40 s period, so its slow weave reads as
    // a flying car choosing its line instead of a near-static offset.
    carDriftW[car] = TAU / (FREE_DRIFT_PERIOD_MIN_S + h(0x32) * FREE_DRIFT_PERIOD_SPAN_S);
    carDriftP[car] = h(0x33) * TAU;
    carClimbA[car] = CLIMB_MIN_M + h(0x34) * CLIMB_SPAN_M;
    carClimbW[car] = TAU / (FREE_DRIFT_PERIOD_MIN_S + h(0x35) * FREE_DRIFT_PERIOD_SPAN_S);
    carClimbP[car] = h(0x36) * TAU;
    if (carStream[car] === 255 && !chase) {
      // R21: each free car's home range is inset by its own drift amplitude and a wall margin, so
      // its analytic motion stays inside the corridor and no lateral clamp can snap it.
      const lateralRoom = Math.max(0, CAR_CORRIDOR_HALF_M - carDriftA[car]! - WALL_MARGIN_M);
      carHomeX[car] = (h(0x21) * 2 - 1) * lateralRoom;
      const lowY = CAR_MIN_Y_M + carClimbA[car]! + WALL_MARGIN_M;
      const highY = CAR_MAX_Y_M - carClimbA[car]! - WALL_MARGIN_M;
      carHomeY[car] = lowY + Math.pow(h(0x22), 0.9) * (highY - lowY);
    }
    sizeScale[car] = chase
      ? CHASE_SIZE_MIN + hash01(car, 0x4e8d) * CHASE_SIZE_SPAN
      : SIZE_MIN_SCALE + hash01(car, 0x4e8d) * SIZE_SCALE_SPAN;

    const identity = trafficIndividuality(packTrafficAppearance(renderArchetype[car]!, sizeScale[car]!), carIdentitySeed(model.seed, car));
    tintR[car] = identity.bodyRgb[0];
    tintG[car] = identity.bodyRgb[1];
    tintB[car] = identity.bodyRgb[2];
  }

  const cpuTwinCount = maxCarCount;
  const totalImpostorBudget = Math.max(cpuTwinCount, options.maxImpostors ?? options.quality.impostors);
  const impostorPlacement = options.impostorPlacement ?? 'city';
  /**
   * T4: the permanent city-web cohort, `options.cityWebCount` (default 0). It is additional to the
   * tour cohort, it exists only under city placement, and it is present at every tier, because a
   * tier prefix cannot shrink inside the submitted instance range: the permanent cohort leads the
   * block and the tour cohort fades behind it. Every original caller keeps its exact allocations.
   */
  const webCohortCount = options.cityWebCount ?? 0;
  if (!Number.isInteger(webCohortCount) || webCohortCount < 0) {
    throw new Error(`SKYRIVER_TRAFFIC_CITY_WEB_COUNT_INVALID:${webCohortCount}`);
  }
  // Sky placement is the original upper-ring population. It never carries city webs.
  if (webCohortCount > 0 && impostorPlacement !== 'city') {
    throw new Error(`SKYRIVER_TRAFFIC_CITY_WEB_PLACEMENT:${impostorPlacement}`);
  }
  const tourCapacity = totalImpostorBudget - cpuTwinCount;
  const independentCapacity = webCohortCount + tourCapacity;
  const independentAttrs = deriveIndependentAttributes(model.seed, webCohortCount, tourCapacity,
    model, impostorPlacement);
  const independentBodyColors = new Float32Array(independentCapacity * 3);
  for (let i = 0; i < independentCapacity; i += 1) {
    independentBodyColors.set(trafficIndividuality(independentAttrs.appearance[i]!, independentAttrs.streamArcPhaseSeed[i * 4 + 3]!).bodyRgb, i * 3);
  }
  const independentTotals = new Int32Array(RENDER_ARCHETYPES);
  for (const appearance of independentAttrs.appearance) independentTotals[Math.floor(appearance)]! += 1;

  // ---- Geometry, materials, meshes.
  const probeRing = options.probeRing ?? createCorridorProbeRing(options.seed);
  let currentTier: 'low' | 'medium' | 'high' = options.quality.carCount <= 600 ? 'low' : options.quality.carCount <= 1200 ? 'medium' : 'high';
  const carProbeL0 = { value: new Vector3(probeRing.globalL0[0], probeRing.globalL0[1], probeRing.globalL0[2]) };
  const carProbeL1 = { value: new Vector3(probeRing.globalL1[0], probeRing.globalL1[1], probeRing.globalL1[2]) };
  const carProbeTier = { value: currentTier === 'low' ? 0.0 : currentTier === 'medium' ? 1.0 : 2.0 };

  const trafficTime = { value: 0 };
  const nearestCarDistSq = new Float32Array(4);
  const nearestCarPosScale = new Float32Array(16);
  const nearestCarDirWarm = new Float32Array(16);
  const nearestCarBrakeGain = new Float32Array(4);
  const nearestCarLamps = { count: 0, posScale: nearestCarPosScale, dirWarm: nearestCarDirWarm, brakeGain: nearestCarBrakeGain };
  function considerNearestCarLamp(
    px: number,
    py: number,
    pz: number,
    f0: number,
    f1: number,
    f2: number,
    scaledFade: number,
    warmth: number,
  ): void {
    if (!anchorValid) return;
    const adx = px - anchor[0]!;
    const ady = py - anchor[1]!;
    const adz = pz - anchor[2]!;
    const anchorDistSq = adx * adx + ady * ady + adz * adz;
    if (anchorDistSq >= 19600 || (nearestCarLamps.count >= 4 && anchorDistSq >= nearestCarDistSq[nearestCarLamps.count - 1]!)) {
      return;
    }
    let insertAt = nearestCarLamps.count;
    while (insertAt > 0 && anchorDistSq < nearestCarDistSq[insertAt - 1]!) {
      insertAt -= 1;
    }
    if (nearestCarLamps.count < 4) nearestCarLamps.count += 1;
    for (let move = nearestCarLamps.count - 1; move > insertAt; move -= 1) {
      nearestCarDistSq[move] = nearestCarDistSq[move - 1]!;
      nearestCarBrakeGain[move] = nearestCarBrakeGain[move - 1]!;
      const dst = move * 4;
      const src = (move - 1) * 4;
      for (let c = 0; c < 4; c += 1) {
        nearestCarPosScale[dst + c] = nearestCarPosScale[src + c]!;
        nearestCarDirWarm[dst + c] = nearestCarDirWarm[src + c]!;
      }
    }
    nearestCarDistSq[insertAt] = anchorDistSq;
    nearestCarBrakeGain[insertAt] = TRAFFIC_REAR_RUNNING_GAIN + (TRAFFIC_REAR_BRAKE_GAIN - TRAFFIC_REAR_RUNNING_GAIN) * finalMotion.brake;
    const base = insertAt * 4;
    nearestCarPosScale[base] = px;
    nearestCarPosScale[base + 1] = py;
    nearestCarPosScale[base + 2] = pz;
    nearestCarPosScale[base + 3] = scaledFade;
    nearestCarDirWarm[base] = f0;
    nearestCarDirWarm[base + 1] = f1;
    nearestCarDirWarm[base + 2] = f2;
    nearestCarDirWarm[base + 3] = warmth;
  }
  let passByValid = false;
  const passBySnapshot = {
    carId: -1,
    distanceM: Infinity,
    rangeRateMps: 0,
    relativeSpeedMps: 0,
    panRight: 0,
  };
  function considerPassBy(
    carId: number,
    px: number,
    py: number,
    pz: number,
    vx: number,
    vy: number,
    vz: number,
  ): void {
    if (!anchorValid) return;
    const rx = px - anchor[0]!;
    const ry = py - anchor[1]!;
    const rz = pz - anchor[2]!;
    const distSq = rx * rx + ry * ry + rz * rz;
    if (distSq >= 25600 || distSq >= passBySnapshot.distanceM * passBySnapshot.distanceM) return;
    const dist = Math.sqrt(distSq);
    const avx = explicitPlayerMotion?.velocity.x ?? anchor[3]! * anchor[5]!;
    const avy = explicitPlayerMotion?.velocity.y ?? 0;
    const avz = explicitPlayerMotion?.velocity.z ?? anchor[4]! * anchor[5]!;
    const rvx = vx - avx;
    const rvy = vy - avy;
    const rvz = vz - avz;
    const relSpeed = Math.sqrt(rvx * rvx + rvy * rvy + rvz * rvz);
    if (relSpeed < 8) return;
    const invDist = dist > 1e-3 ? 1 / dist : 0;
    const rangeRate = (rx * rvx + ry * rvy + rz * rvz) * invDist;
    const rightDot = (-anchor[4]! * rx + anchor[3]! * rz) * invDist;
    passByValid = true;
    passBySnapshot.carId = carId;
    passBySnapshot.distanceM = dist;
    passBySnapshot.rangeRateMps = rangeRate;
    passBySnapshot.relativeSpeedMps = relSpeed;
    passBySnapshot.panRight = clamp(rightDot, -1, 1);
  }
  function nearestPassBy(): TrafficPassByState | null {
    if (!passByValid) return null;
    return {
      carId: passBySnapshot.carId,
      distanceM: passBySnapshot.distanceM,
      rangeRateMps: passBySnapshot.rangeRateMps,
      relativeSpeedMps: passBySnapshot.relativeSpeedMps,
      panRight: passBySnapshot.panRight,
    };
  }
  const fixtureLights = options.fixtureLights ?? createFixtureLightUniforms();
  const volumetricEnv = options.volumetricEnv ?? createSkyriverVolumetricEnvironment();
  const carMaterial = new MeshBasicMaterial({ vertexColors: true, fog: true });
  carMaterial.name = 'skyriver.traffic.hull';
  carMaterial.userData = { probeL0: carProbeL0, probeL1: carProbeL1, probeTier: carProbeTier, nearestCarLamps, fixtureLights, volumetricEnv };
  // T6R: the shared fog was never wired to the hulls, so distant cars stayed full-bright pills.
  applySkyriverFog(carMaterial);
  const fogCompile = carMaterial.onBeforeCompile;
  carMaterial.onBeforeCompile = (shader, renderer) => {
    fogCompile.call(carMaterial, shader, renderer);
    shader.uniforms.uTrafficGlassReflection = { value: 1 };
    shader.uniforms.uTime = trafficTime;
    shader.uniforms.uProbeL0 = carProbeL0;
    shader.uniforms.uProbeL1 = carProbeL1;
    shader.uniforms.uProbeTier = carProbeTier;
    Object.assign(shader.uniforms, fixtureLights);
    Object.assign(shader.uniforms, volumetricEnv.uniforms);
    shader.vertexShader = 'attribute float aPart;\nattribute float aCabin;\nvarying float vTrafficPart;\nvarying float vTrafficSurfaceShade;\nattribute vec2 aDrive;\nvarying vec2 vTrafficDrive;\nattribute vec2 aAppearance;\nvarying vec2 vTrafficAppearance;\nvarying vec3 vTrafficLocal;\nvarying vec3 vTrafficSourceColor;\nvarying float vTrafficLamp;\nvarying float vTrafficDim;\n' + TRAFFIC_IDENTITY_GLSL + '\nattribute float aGlass;\nvarying float vTrafficGlass;\nvarying vec3 vTrafficWorld;\nvarying vec3 vTrafficNormal;\nvarying vec3 vTrafficForward;\nvarying vec3 vTrafficRight;\n' + shader.vertexShader;
    shader.vertexShader = shader.vertexShader.replace('#include <begin_vertex>',
      `#include <begin_vertex>
vTrafficPart = aPart;
vTrafficSurfaceShade = .70 + .18 * max(0.0, normal.y) + .08 * max(0.0, normal.z);
vTrafficDrive = aDrive;
vTrafficGlass = aGlass;
vTrafficAppearance = aAppearance;
vTrafficLocal = position;
vTrafficSourceColor = color;
vTrafficLamp = step(0.9, max(color.r, max(color.g, color.b)));
vTrafficDim = 1.0;
#ifdef USE_INSTANCING_COLOR
vec3 identityBody = trafficIdentityBody(aAppearance);
vTrafficDim = max(instanceColor.r, max(instanceColor.g, instanceColor.b))
  / max(identityBody.r, max(identityBody.g, identityBody.b));
#endif
float fixedLamp = (1.0-step(.25,abs(aPart-${VEHICLE_PART.lamp.toFixed(1)})))
  +(1.0-step(.25,abs(aPart-${VEHICLE_PART.front.toFixed(1)})));
transformed = trafficIdentityDeform(aAppearance, transformed, min(fixedLamp,1.0), aCabin);
vec4 trafficWorld = vec4(transformed, 1.0);
vec3 trafficNormal = normal;
vec3 trafficFwd = vec3(0.0, 0.0, 1.0);
vec3 trafficRt = vec3(1.0, 0.0, 0.0);
#ifdef USE_INSTANCING
trafficWorld = instanceMatrix * trafficWorld;
trafficNormal = mat3(instanceMatrix) * trafficNormal;
trafficFwd = mat3(instanceMatrix) * trafficFwd;
trafficRt = mat3(instanceMatrix) * trafficRt;
#endif
vTrafficWorld = (modelMatrix * trafficWorld).xyz;
vTrafficNormal = normalize(mat3(modelMatrix) * trafficNormal);
vTrafficForward = normalize(mat3(modelMatrix) * trafficFwd);
vTrafficRight = normalize(mat3(modelMatrix) * trafficRt);`);
    shader.fragmentShader = `uniform float uTime;
varying float vTrafficPart;
varying float vTrafficSurfaceShade;
varying vec2 vTrafficDrive;
varying vec2 vTrafficAppearance;
varying vec3 vTrafficLocal;
varying vec3 vTrafficSourceColor;
varying float vTrafficLamp;
varying float vTrafficDim;
${TRAFFIC_IDENTITY_GLSL}
uniform float uTrafficGlassReflection;
uniform vec3 uProbeL0;
uniform vec3 uProbeL1;
uniform float uProbeTier;
varying float vTrafficGlass;
varying vec3 vTrafficWorld;
varying vec3 vTrafficNormal;
varying vec3 vTrafficForward;
varying vec3 vTrafficRight;
${SKYRIVER_STRUCTURED_LIGHT_GLSL}
${CORRIDOR_PROBE_RING_GLSL}
${SKYRIVER_FIXTURE_LIGHT_GLSL}
${SKYRIVER_VOLUMETRIC_SURFACE_GLSL}
${VEHICLE_FINISH_GLSL}
` + shader.fragmentShader;
    shader.fragmentShader = shader.fragmentShader.replace('#include <color_fragment>', `
#include <color_fragment>
vec3 carNormal = normalize(cross(dFdx(vTrafficWorld),dFdy(vTrafficWorld)));
vec3 carFwd = normalize(vTrafficForward);
vec3 carRt = normalize(vTrafficRight);
vec3 carUp = normalize(cross(carFwd,carRt));
vec3 toCamVec = cameraPosition - vTrafficWorld;
float carDistM = length(toCamVec);
float finishVisibility = 1.0-smoothstep(100.0,260.0,carDistM);
vec3 finishLocalNormal = vec3(dot(carNormal,carRt),dot(carNormal,carUp),dot(carNormal,carFwd));
VehicleFinishSample carFinish = vehicleFinish(vehicleFinishCoordinates(vTrafficLocal,floor(vTrafficAppearance.x)),
  finishLocalNormal,trafficIdentityChannel(vTrafficAppearance,14.0),vTrafficPart,finishVisibility,vehicleFinishRoofSlots(floor(vTrafficAppearance.x)));
carNormal = vehicleFinishNormal(carNormal,vTrafficWorld,carFinish.height);
float carSeamMask = carFinish.seam;
float carDecalMask = carFinish.accent;
float carArmorPlateMask = carFinish.vent;
vec3 surfaceAlbedo = trafficIdentityBody(vTrafficAppearance);
if (vTrafficLamp < 0.5 && vTrafficGlass < 0.5) {
  vec3 surface = surfaceAlbedo;
  if (abs(vTrafficPart - ${VEHICLE_PART.recess.toFixed(1)}) < .25) {
    surface = vec3(${VEHICLE_FINISH_MATERIALS.recess.map(n=>n.toFixed(8)).join(',')});carArmorPlateMask=1.0;
  }
  if (abs(vTrafficPart - ${VEHICLE_PART.cowl.toFixed(1)}) < .25) surface = vec3(${VEHICLE_FINISH_MATERIALS.polymer.map(n=>n.toFixed(8)).join(',')});
  if (abs(vTrafficPart - ${VEHICLE_PART.metal.toFixed(1)}) < .25) surface = vec3(${VEHICLE_FINISH_MATERIALS.metal.map(n=>n.toFixed(8)).join(',')});
  if (abs(vTrafficPart - ${VEHICLE_PART.core.toFixed(1)}) < .25) surface = vec3(.010,.034,.062)*(.4+vTrafficDrive.x);
  surfaceAlbedo=vehicleFinishAlbedo(surface,carFinish)*vTrafficSurfaceShade;
  diffuseColor.rgb=surfaceAlbedo*vehicleSurfaceIllumination(carNormal)*vTrafficDim;
}
if (vTrafficLamp > 0.5) diffuseColor.rgb = vTrafficSourceColor * vTrafficDim * ${TRAFFIC_HULL_PRIMARY_LAMP_GAIN.toFixed(2)};
// Rear patches use the same brake signal as the light kernels.
if (vTrafficLamp > 0.5 && vTrafficLocal.z < 0.0 && vTrafficSourceColor.r > vTrafficSourceColor.g * 2.0) {
  diffuseColor.rgb *= ${TRAFFIC_REAR_RUNNING_GAIN.toFixed(2)} + ${(TRAFFIC_REAR_BRAKE_GAIN - TRAFFIC_REAR_RUNNING_GAIN).toFixed(2)} * vTrafficDrive.y;
}
vec3 probeAmbient = corridorProbeAmbient( uProbeL0, uProbeL1, carNormal.y, uProbeTier );
diffuseColor.rgb += diffuseColor.rgb * probeAmbient * .85 * (1.0-vTrafficLamp);
float clearcoatFade = 1.0 - smoothstep(90.0, 340.0, carDistM);
if (vTrafficLamp < 0.5 && vTrafficGlass < 0.5 && clearcoatFade > 0.001) {
  vec3 carView = toCamVec / max(carDistM, 1e-4);
  vec3 carRefl = reflect(-carView, carNormal);
  float carGrazing = (vehicleGlassFresnel(carNormal,carView)-.04)/.96;
  float decalGloss = (1.0+carDecalMask*.35-carArmorPlateMask*.45)*(1.0-carSeamMask*.75);
  vec3 carClearcoat = vehicleClearcoat(carRefl,carGrazing,uProbeL0,vTrafficPart)*decalGloss*clearcoatFade;
  vec3 carFixturePool = fixtureSurfaceLight(vTrafficWorld,carNormal)*surfaceAlbedo*uEnvBeamGain
    * (.65+carGrazing*.22)*clearcoatFade;
  vec3 carHazeRim = uEnvDistrictTint*surfaceAlbedo*(uEnvScatterGain*.045*carGrazing*clearcoatFade);
  diffuseColor.rgb += carClearcoat + carFixturePool + carHazeRim;
}
if (vTrafficGlass > 0.5) {
  vec3 paneView = toCamVec / max(carDistM,1e-4);
  vec3 paneReflection = reflect(-paneView,carNormal);
  float paneFresnel = vehicleGlassFresnel(carNormal,paneView);
  diffuseColor.rgb = vec3(${VEHICLE_FINISH_MATERIALS.glass.map(n=>n.toFixed(8)).join(',')});
  diffuseColor.rgb += uTrafficGlassReflection*vehicleEnvironment(paneReflection,uProbeL0)*paneFresnel*clearcoatFade;
}
`);
  };
  const carDissolvePrev = carMaterial.onBeforeCompile;
  carMaterial.onBeforeCompile = (shader, renderer) => {
    carDissolvePrev.call(carMaterial, shader, renderer);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aFade;\nvarying float vHullFade;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n  vHullFade = aFade;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vHullFade;\nfloat skyriverIgn(vec2 p){ return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }')
      .replace('#include <dithering_fragment>', '#include <dithering_fragment>\n  if (vHullFade <= 0.0) discard;\n  if (skyriverIgn(gl_FragCoord.xy) > vHullFade) discard;');
  };
  carMaterial.customProgramCacheKey = () => 'skyriver-hull-planar-finish-v14';

  const archetypeLabels: readonly string[] = TRAFFIC_VEHICLE_IDS;
  const trianglesPerArchetype: number[] = [];
  const geometries: BufferGeometry[] = [];
  const hullLocalBounds: Float64Array[] = [];
  const meshes: InstancedMesh[] = [];
  const matrixArrays: Float32Array[] = [];
  const colorArrays: Float32Array[] = [];
  const hullFadeArrays: Float32Array[] = [];
  const hullAppearanceArrays: Float32Array[] = [];
  const hullDriveArrays: Float32Array[] = [];

  for (let archetype = 0; archetype < RENDER_ARCHETYPES; archetype += 1) {
    const label = archetypeLabels[archetype];
    const geometry = trafficVehicleGeometry(archetype);
    trianglesPerArchetype.push((geometry.index?.count ?? geometry.getAttribute('position').count) / 3);
    geometry.computeBoundingBox();
    const box = geometry.boundingBox;
    if (!box) throw new Error('SKYRIVER_TRAFFIC_HULL_BOUNDS_MISSING');
    hullLocalBounds.push(new Float64Array([box.min.x, box.min.y, box.min.z, box.max.x, box.max.y, box.max.z]));
    geometries.push(geometry);

    const capacity = Math.max(1, archetypeTotals[archetype]! + independentTotals[archetype]!);
    const hullFade = new InstancedBufferAttribute(new Float32Array(capacity), 1);
    hullFade.setUsage(DynamicDrawUsage);
    geometry.setAttribute('aFade', hullFade);
    const hullAppearance = new InstancedBufferAttribute(new Float32Array(capacity * 2), 2);
    hullAppearance.setUsage(DynamicDrawUsage);
    geometry.setAttribute('aAppearance', hullAppearance);
    const hullDrive = new InstancedBufferAttribute(new Float32Array(capacity * 2), 2);
    hullDrive.setUsage(DynamicDrawUsage);
    geometry.setAttribute('aDrive', hullDrive);
    hullDriveArrays.push(hullDrive.array as Float32Array);
    hullAppearanceArrays.push(hullAppearance.array as Float32Array);
    hullFadeArrays.push(hullFade.array as Float32Array);
    const mesh = new InstancedMesh(geometry, carMaterial, capacity);
    mesh.name = 'skyriver.traffic.' + label;
    // Every matrix changes per frame across the whole canyon.
    mesh.frustumCulled = false;
    mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    const instanceColor = new InstancedBufferAttribute(new Float32Array(capacity * 3), 3);
    instanceColor.setUsage(DynamicDrawUsage);
    mesh.instanceColor = instanceColor;
    mesh.count = 0;
    // R23 draw role, declared here where the hull material is built: opaque, depth-writing.
    skyriverDeclareStageRole(mesh, 'opaque');
    meshes.push(mesh);
    matrixArrays.push(mesh.instanceMatrix.array as Float32Array);
    colorArrays.push(instanceColor.array as Float32Array);
  }

  const streakCapacity = Math.max(1, maxCarCount + Math.min(independentCapacity, 512), options.maxThrusterBudget ?? options.quality.thrusterBudget);
  const streakGeometry = buildStreakGeometry(streakCapacity);
  const wingStreams = new TrafficWingStreams();
  streakGeometry.userData.wingStreams = wingStreams;
  const wingAttributes=['aWingLeft1','aWingLeft2','aWingRight1','aWingRight2'].map(name=>streakGeometry.getAttribute(name) as InstancedBufferAttribute);
  const wingArrays=wingAttributes.map(attribute=>attribute.array as Float32Array);
  const wingTipsScratch=new Float64Array(6),localWingScratch=new Float64Array(3);
  const cachedWingTips=new Float64Array((cpuTwinCount+independentCapacity)*6), wingTipsValid=new Uint8Array(cpuTwinCount+independentCapacity);
  function offerWingStream(id: number, row: number, distanceSq: number, type: number, packed: number, identitySeed: number, matrix: Float32Array, offset: number): void {
    if (distanceSq > 180 * 180)
      return;
    const tips = vehicleDefinition(TRAFFIC_VEHICLE_IDS[type]!).anchors.wingTips;
    for (let wing = 0; wing < 2; wing++) {
      const localAt = id * 6 + wing * 3;
      if (wingTipsValid[id] === 0) {
        writeTrafficIdentityPoint(packed, identitySeed, tips[wing]!, localWingScratch);
        cachedWingTips[localAt] = localWingScratch[0]!;
        cachedWingTips[localAt + 1] = localWingScratch[1]!;
        cachedWingTips[localAt + 2] = localWingScratch[2]!;
      }
      else {
        localWingScratch[0] = cachedWingTips[localAt]!;
        localWingScratch[1] = cachedWingTips[localAt + 1]!;
        localWingScratch[2] = cachedWingTips[localAt + 2]!;
      }
      const x = localWingScratch[0]!, y = localWingScratch[1]!, z = localWingScratch[2]!;
      wingTipsScratch[wing * 3] = matrix[offset]! * x + matrix[offset + 4]! * y + matrix[offset + 8]! * z + matrix[offset + 12]!;
      wingTipsScratch[wing * 3 + 1] = matrix[offset + 1]! * x + matrix[offset + 5]! * y + matrix[offset + 9]! * z + matrix[offset + 13]!;
      wingTipsScratch[wing * 3 + 2] = matrix[offset + 2]! * x + matrix[offset + 6]! * y + matrix[offset + 10]! * z + matrix[offset + 14]!;
    }
    wingTipsValid[id] = 1;
    wingStreams.offer(id, row, distanceSq, wingTipsScratch);
  }

  const streakMaterial = new ShaderMaterial({
    name: 'skyriver.traffic.streaks',
    vertexShader: STREAK_VERTEX,
    fragmentShader: STREAK_FRAGMENT,
    uniforms: {
      uTime: trafficTime,
      uPixelAngle: { value: 0.0012 },
      uCssPixelAngle: { value: 0.0012 },
      uTrailSeconds: { value: TRAIL_SECONDS },
      uTrailMax: { value: TRAIL_MAX_M },
      uTrailAlpha: { value: TRAIL_ALPHA },
      uTrailCarLengths: { value: TRAIL_MAX_CAR_LENGTHS },
      uTrailEndWidth: { value: TRAIL_END_WIDTH_SHARE },
      // T7: dense crossing ribbons overlap several trails per pixel; bloom supplies the glow.
      // R16: raised with the exposure trade (SKYRIVER_EMISSIVE_GAIN), so the lights hold their level.
      uIntensity: { value: IMPOSTOR_INTENSITY * SKYRIVER_EMISSIVE_GAIN },
      uFogPenetration: { value: TRAFFIC_FOG_PENETRATION },
      ...skyriverFogUniforms(),
    },
    transparent: true,
    blending: AdditiveBlending,
    depthWrite: false,
    depthTest: true,
    // The capsule is built in view space and its winding flips with the projected axis: never cull.
    side: DoubleSide,
    forceSinglePass: true,
    fog: true,
  });
  applySkyriverFog(streakMaterial);
  const streakMesh = new Mesh(streakGeometry, streakMaterial);
  streakMesh.name = 'skyriver.traffic.streaks';
  streakMesh.frustumCulled = false;
  // Additive light on top of the opaque city and hulls.
  streakMesh.renderOrder = 10;
  // R23 draw role: transparent additive, depthWrite false.
  skyriverDeclareStageRole(streakMesh, 'transparent');
  const streakPos = streakGeometry.getAttribute('aCarPos') as InstancedBufferAttribute;
  const streakDir = streakGeometry.getAttribute('aCarDir') as InstancedBufferAttribute;
  const streakFade = streakGeometry.getAttribute('aCarFade') as InstancedBufferAttribute;
  const streakLod = streakGeometry.getAttribute('aCarLod') as InstancedBufferAttribute;
  const streakPosArray = streakPos.array as Float32Array;
  const streakDirArray = streakDir.array as Float32Array;
  const streakFadeArray = streakFade.array as Float32Array;
  const streakLodArray = streakLod.array as Float32Array;
  const streakDrive = streakGeometry.getAttribute('aCarDrive') as InstancedBufferAttribute;
  const streakDriveArray = streakDrive.array as Float32Array;
  const streakShape = streakGeometry.getAttribute('aCarShape') as InstancedBufferAttribute;
  const streakShapeArray = streakShape.array as Float32Array;
  const streakAppearance = streakGeometry.getAttribute('aCarAppearance') as InstancedBufferAttribute;
  const streakAppearanceArray = streakAppearance.array as Float32Array;
  const sameCarSharesScratch: SameCarShares = { hull: 0, twin: 0, sum: 0 };

  // ---- R18 GPU impostor cars, on the R21 shared model with R44b CPU twin prefix.
  const table = model.table;
  const pathTexture = new DataTexture(table.data, table.width, table.height, RGBAFormat, FloatType);
  pathTexture.minFilter = NearestFilter;
  pathTexture.magFilter = NearestFilter;
  pathTexture.needsUpdate = true;
  // T4 city webs: one texture row of four texels per certified curve. The shader's webPose branch
  // and the CPU mirror read the same Float32 record, so neither can drift from the other.
  // The world model is built only for a caller that asked for the cohort. A default caller keeps
  // its old allocations and pays no full-volume search; the unused shader branch samples a 1 x 1
  // texture it never reads.
  const webModel = webCohortCount > 0 ? trafficWebModel(options.seed) : null;
  const webCurveCount = webModel?.curveCount ?? 0;
  const webTexture = webModel === null
    ? new DataTexture(new Float32Array(4), 1, 1, RGBAFormat, FloatType)
    : new DataTexture(webModel.data, webModel.textureWidth, webModel.textureHeight, RGBAFormat, FloatType);
  webTexture.minFilter = NearestFilter;
  webTexture.magFilter = NearestFilter;
  webTexture.needsUpdate = true;
  const impostorGeometry = buildImpostorGeometry(
    model,
    cpuTwinCount,
    independentAttrs,
    renderArchetype,
    sizeScale,
    { webCohortCount, tourCapacity },
  );
  const aTwinPoseAttr = impostorGeometry.getAttribute('aTwinPose') as InstancedBufferAttribute;
  const aTwinPoseArray = aTwinPoseAttr.array as Float32Array;
  const aTwinStateAttr = impostorGeometry.getAttribute('aTwinState') as InstancedBufferAttribute;
  const aTwinStateArray = aTwinStateAttr.array as Float32Array;
  const aTwinLightAttr = impostorGeometry.getAttribute('aTwinLight') as InstancedBufferAttribute;
  const aTwinLightArray = aTwinLightAttr.array as Float32Array;

  interface TwinRingSlot {
    readonly pose: InstancedBufferAttribute;
    readonly state: InstancedBufferAttribute;
    readonly light: InstancedBufferAttribute;
  }

  function createTwinRingAttribute(original: InstancedBufferAttribute): InstancedBufferAttribute {
    const attribute = new InstancedBufferAttribute(original.array, original.itemSize);
    attribute.setUsage(DynamicDrawUsage);
    attribute.name = original.name;
    return attribute;
  }

  const twinRing: readonly [TwinRingSlot, TwinRingSlot, TwinRingSlot] | null = webCohortCount > 0
    ? [
        { pose: aTwinPoseAttr, state: aTwinStateAttr, light: aTwinLightAttr },
        {
          pose: createTwinRingAttribute(aTwinPoseAttr),
          state: createTwinRingAttribute(aTwinStateAttr),
          light: createTwinRingAttribute(aTwinLightAttr),
        },
        {
          pose: createTwinRingAttribute(aTwinPoseAttr),
          state: createTwinRingAttribute(aTwinStateAttr),
          light: createTwinRingAttribute(aTwinLightAttr),
        },
      ]
    : null;
  let twinRingSlot = 0;

  const impostorMaterial = new ShaderMaterial({
    name: 'skyriver.traffic.impostors',
    vertexShader: IMPOSTOR_VERTEX,
    fragmentShader: IMPOSTOR_FRAGMENT,
    defines: {
      NSTREAMS: IMPOSTOR_PATHS.length,
      NRINGS: IMPOSTOR_RINGS.length,
      NFORKS: FORK_STREAM_COUNT,
      NVARIANTS: STREAM_VARIANTS,
      LANE_ROW_0: LANE_ROW_0,
      WARP_ROW: WARP_ROW,
      WEB_CURVES_PER_ROW: TRAFFIC_WEB_CURVES_PER_ROW,
      WEB_TEXELS_PER_CURVE: TRAFFIC_WEB_TEXELS_PER_CURVE,
    },
    uniforms: {
      uPaths: { value: pathTexture },
      uStreamA: { value: IMPOSTOR_PATHS.map((st) => new Vector4(st[2]!, st[5]!, st[3]!, st[4]!)) },
      uForkSpan: { value: model.forks.map((list) => new Vector4(list[0]!.startM, list[0]!.lengthM, list[1]?.startM ?? 0, list[1]?.lengthM ?? 0)) },
      uForkRamp: { value: model.forks.map((list) => new Vector4(list[0]!.rampM, list[1]?.rampM ?? FORK_RAMP_M, 0, 0)) },
      uRingA: { value: IMPOSTOR_RINGS.map((r) => new Vector4(r[0]!, r[1]!, r[2]!, r[5]!)) },
      uRingB: { value: IMPOSTOR_RINGS.map((r) => new Vector4(r[3]!, r[4]!, r[6]!, r[7]!)) },
      uRingLobes: { value: IMPOSTOR_RINGS.map((r) => r[8]!) },
      uRingCentre: { value: new Vector2(loopCentroid().x, loopCentroid().z) },
      uWebs: { value: webTexture },
      uTime: { value: 0 },
      uLoop: { value: CANYON_LOOP_LENGTH_M },
      uPathStep: { value: STREAM_PATH_STEP_M },
      uPathLast: { value: STREAM_PATH_SAMPLES },
      uCorridor: { value: STREAM_CORRIDOR_HALF_M },
      uPixelAngle: { value: 0.0012 },
      uCssPixelAngle: { value: 0.0012 },
      // The native evidence tools read the CPU hull band from this diagnostic value.
      uBand: { value: new Vector2(...IMPOSTOR_LIGHT_HANDOVER_BAND_M) },
      uFarFalloff: { value: new Vector2(...IMPOSTOR_FAR_FALLOFF_BAND_M) },
      uFadeFrom: { value: 0 },
      uFadeK: { value: 1 },
      uTargetCount: { value: 0 },
      uTourTarget: { value: 0 },
      uWebCohortCount: { value: webCohortCount },
      uCpuTwinCount: { value: cpuTwinCount },
      // Dim on purpose: tens of thousands of sub-pixel dots must integrate into the haze as light-river
      // texture, not bloom the sky into foam (the R12 sign-core lesson). Tuned in the R18 bloom A/B.
      uIntensity: { value: IMPOSTOR_INTENSITY * SKYRIVER_EMISSIVE_GAIN },
      uFogPenetration: { value: TRAFFIC_FOG_PENETRATION },
      ...skyriverFogUniforms(),
    },
    transparent: true,
    blending: AdditiveBlending,
    depthWrite: false,
    depthTest: true,
    side: DoubleSide,
    forceSinglePass: true,
    fog: true,
  });
  applySkyriverFog(impostorMaterial);
  const impostorMesh = new Mesh(impostorGeometry, impostorMaterial);
  impostorMesh.name = 'skyriver.traffic.impostors';
  impostorMesh.frustumCulled = false;
  impostorMesh.renderOrder = 9;
  // R23 draw role: transparent additive GPU impostors, depthWrite false.
  skyriverDeclareStageRole(impostorMesh, 'transparent');
  impostorMesh.visible = false;
  const impostorFromAlphaAttr = impostorGeometry.getAttribute('aFromAlpha') as InstancedBufferAttribute;
  const impostorFromAlphaArray = impostorFromAlphaAttr.array as Float32Array;
  const impostorTransition = createImpostorTierTransition(
    independentCapacity,
    0,
    IMPOSTOR_FADE_S,
    impostorFromAlphaArray.subarray(cpuTwinCount),
    webCohortCount,
  );
  let impostorTier = 0;
  let totalImpostorTier: number | undefined = options.quality.totalImpostors;
  let tourImpostorTier: number | undefined = options.quality.tourImpostors;
  let impostorOverride: number | null = null;
  let impostorPending = false;
  let pendingTarget: ImpostorStepTarget = { webCount: 0, tourCount: 0 };
  /**
   * 0..1: how far the CPU cars' far lights have handed over to the impostors. Follows the impostor
   * crossfade on a tier change (on/off), so the far lights never switch in one frame.
   */
  let impostorPresence = 0;
  /**
   * The target for a requested impostor count (the override, or the tier's single count). The web
   * cohort is fully present in this target. The tour cohort keeps a prefix of its block: the count
   * minus the CPU twins, or the count itself when it is below the twin count. The tour prefix is
   * capped at the tour capacity.
   */
  function independentBudgetOf(count: number): ImpostorStepTarget {
    const tour = count >= cpuTwinCount
      ? Math.min(tourCapacity, count - cpuTwinCount)
      : Math.min(tourCapacity, Math.max(0, count));
    return { webCount: webCohortCount, tourCount: tour };
  }
  /**
   * The target of a quality step with a total instance count. When the step gives its tour count,
   * the tour rows are that count and the web rows are the rest of the total (validated in setQuality).
   * Without a tour count, the total is one prefix of the block: web rows first, then tour rows.
   */
  function stepTargetOfTotal(total: number): ImpostorStepTarget {
    if (tourImpostorTier !== undefined) {
      return { webCount: Math.floor(total) - cpuTwinCount - tourImpostorTier, tourCount: tourImpostorTier };
    }
    const rows = Math.max(0, Math.min(independentCapacity, Math.floor(total) - cpuTwinCount));
    return impostorPrefixTarget(rows, webCohortCount);
  }
  function retargetImpostors(): void {
    let target: ImpostorStepTarget;
    if (impostorOverride === null && totalImpostorTier !== undefined) {
      target = stepTargetOfTotal(totalImpostorTier);
    } else {
      target = independentBudgetOf(impostorOverride ?? impostorTier);
    }
    if (sameImpostorStepTarget(target, impostorTransition.target)) {
      impostorPending = false;
      return;
    }
    if (impostorPending && sameImpostorStepTarget(target, pendingTarget)) return;
    pendingTarget = target;
    impostorPending = true;
  }
  function setImpostorCount(count: number | null): void {
    impostorOverride = count === null ? null : Math.max(0, Math.floor(count));
    retargetImpostors();
  }
  function applyImpostors(t: number): void {
    if (impostorPending) {
      if (impostorTransition.retargetStep(t, pendingTarget)) impostorFromAlphaAttr.needsUpdate = true;
      impostorPending = false;
    }
    const state = impostorTransition.evaluate(t);
    const u = impostorMaterial.uniforms;
    u.uTime!.value = t;
    u.uFadeK!.value = state.k;
    u.uTargetCount!.value = state.targetCount;
    u.uTourTarget!.value = state.target.tourCount;
    u.uFadeFrom!.value = state.targetCount;
    impostorGeometry.instanceCount = canonicalForecast?.isolatedSourceId === undefined
      ? cpuTwinCount + state.drawnCount : cpuTwinCount;
    impostorMesh.visible = true;
    impostorPresence = state.presence;
  }

  const objects: Object3D[] = [...meshes, streakMesh, impostorMesh];

  // T6R-2 escorts: the first ESCORT_COUNT cars fly with the shuttle (the anchor) instead of a
  // river, so the chase view always holds a few close vehicles with readable dark bodies and long
  // trails. Offsets are a pure function of time; the anchor is the presented shuttle pose.
  const anchor = new Float64Array(8); // x, y, z, forward x, forward z, speed, canyon v, canyon x
  let anchorValid = false;
  const escortSafePosition: TrafficWorldPoint[] = Array.from({ length: ESCORT_COUNT - 1 }, () => ({ x: 0, y: 0, z: 0 }));
  const escortSafeValid = new Uint8Array(ESCORT_COUNT - 1);
  const escortSafeTime = new Float64Array(ESCORT_COUNT - 1).fill(NaN);
  const escortGoal: TrafficWorldPoint = { x: 0, y: 0, z: 0 };
  const escortSource: TrafficWorldPoint = { x: 0, y: 0, z: 0 };
  function setAnchor(x: number, y: number, z: number, yawTurns: number, speed: number, canyonV = z, canyonX = x): void {
    anchor[0] = x;
    anchor[1] = y;
    anchor[2] = z;
    anchor[3] = Math.sin(yawTurns * TAU);
    anchor[4] = Math.cos(yawTurns * TAU);
    anchor[5] = speed;
    anchor[6] = canyonV;
    anchor[7] = canyonX;
    anchorValid = true;
  }
  const carWarp: WarpOut = { x: 0, z: 0, heading: 0 };
  const carWarpRow = { x: 0, z: 0, cos: 0, sin: 0 };
  const carPose = newCanyonPose();
  const carDir = { x: 0, z: 0 };

  // ---- Mutable tier state. Written by setQuality(), read by the hot loop.
  const groupActive = new Int32Array(RENDER_ARCHETYPES);
  let activeCars = 0;
  let streaksUsed = 0;


  // ---- R11 stream geometry: centre (x across, y) of stream k at canyon arc length v.
  const streamScratch = new Float64Array(3);
  // Dynamic near-shuttle reranking is removed. The first valid anchor binds the cohort.
  // Later altitude changes do not move its cars to other streams.
  const initialChaseStreams = new Int16Array([-1, -1]);
  function bindInitialChaseStreams(): void {
    if (!anchorValid || initialChaseStreams[0] !== -1) return;
    let first = -1;
    let second = -1;
    let firstDistance = Infinity;
    let secondDistance = Infinity;
    // Strict comparisons preserve the old stable stream-index order for equal scores.
    for (let k = 0; k < STREAMS.length; k++) {
      streamCentre(k, anchor[6]!, streamScratch);
      const distance = Math.abs(streamScratch[1]! - anchor[1]!)
        + Math.abs(streamScratch[0]! - anchor[7]!) * 0.3;
      if (distance < firstDistance) {
        second = first;
        secondDistance = firstDistance;
        first = k;
        firstDistance = distance;
      } else if (distance < secondDistance) {
        second = k;
        secondDistance = distance;
      }
    }
    if (first < 0 || second < 0) fail('SKYRIVER_TRAFFIC_STREAM_BINDING_INVALID');
    initialChaseStreams[0] = first;
    initialChaseStreams[1] = second;
  }

  // R44 Close-Range Fade Mini: coherent per-permanentID admission and continuous source motion.
  const admitted = new Uint8Array(maxCarCount);
  const initialPrefix = options.quality.carCount;
  // New organic cohorts keep this presentation offset. It is not restored to their old phase.
  const entryPhaseOffset = new Float64Array(maxCarCount);
  const entryWitness: (TrafficAdmissionEntryWitness | null)[] = Array.from({ length: maxCarCount }, () => null);
  const entryBlocked: (TrafficAdmissionBlockedReason | null)[] = Array.from({ length: maxCarCount }, () => null);
  const envelopeHidden = new Uint8Array(maxCarCount);
  const entryCandidateCount = new Uint8Array(maxCarCount);
  const prospectivePresence = new Float32Array(maxCarCount);
  const entryRetryAt = new Float64Array(maxCarCount).fill(-Infinity);
  const lastEntryAttemptTime = new Float64Array(maxCarCount).fill(NaN);
  let entryCandidateBudget = 256;
  const poseGeneration = new Float64Array(maxCarCount);
  const evidenceHullMatrix = new Float32Array(maxCarCount * 16);
  // The bulk prefix copy depends on this length. Fail at build time, not in a frame.
  if (evidenceHullMatrix.length !== cpuTwinCount * 16) fail('SKYRIVER_TRAFFIC_EVIDENCE_PREFIX_LENGTH');
  let currentPoseGeneration = 0;
  const envelopeRadius = new Float64Array(maxCarCount);
  const sourceSignedSpeed = new Float64Array(maxCarCount);
  const poseTime = new Float64Array(maxCarCount).fill(NaN);
  let requestedPrefix = options.quality.carCount;
  for (let c = 0; c < requestedPrefix; c += 1) {
    admitted[c] = 1;
  }

  const cameraView = new Float64Array(16);
  let cameraFrameBound = false;
  const cameraProjection = new Float64Array(16);
  let cameraProjectionBound = false;
  const cachedFrustumPlanes = new Float64Array(30);
  let cameraNearM = 1;
  let cssPixelAngle = 0.0012;
  const projectedCorners = new Float64Array(24);
  let projectionAllBehind = false;
  let projectionCrossesNear = false;
  const evidenceExtentCss = new Float64Array(maxCarCount);
  const evidenceAllBehind = new Uint8Array(maxCarCount);
  const evidenceCrossesNear = new Uint8Array(maxCarCount);
  const evidenceProjectionPending = new Uint8Array(maxCarCount);
  const evidenceMatrixPending = new Uint8Array(maxCarCount);
  const evidenceFx = new Float64Array(maxCarCount);
  const evidenceFy = new Float64Array(maxCarCount);
  const evidenceFz = new Float64Array(maxCarCount);
  const evidenceBank = new Float64Array(maxCarCount);
  function writeCpuHullMatrix(car: number, px: number, py: number, pz: number, fx: number, fy: number, fz: number, bank: number): void {
    const scale = sizeScale[car]!;
    const pitchY = clamp(fy, -TRAFFIC_DIRECTION_PITCH_CLAMP, TRAFFIC_DIRECTION_PITCH_CLAMP);
    const fl = Math.sqrt(1 + pitchY * pitchY);
    const f0 = fx / fl;
    const f1 = pitchY / fl;
    const f2 = fz / fl;
    const r0x = fz;
    const r0z = -fx;
    const u0x = f1 * r0z;
    const u0y = f2 * r0x - f0 * r0z;
    const u0z = -f1 * r0x;
    const cb = Math.cos(bank);
    const sb = Math.sin(bank);
    const rx = (r0x * cb + u0x * sb) * scale;
    const ry = (u0y * sb) * scale;
    const rz = (r0z * cb + u0z * sb) * scale;
    const ux = (u0x * cb - r0x * sb) * scale;
    const uy = (u0y * cb) * scale;
    const uz = (u0z * cb - r0z * sb) * scale;
    const carOffset = car * 16;
    evidenceHullMatrix[carOffset] = rx;
    evidenceHullMatrix[carOffset + 1] = ry;
    evidenceHullMatrix[carOffset + 2] = rz;
    evidenceHullMatrix[carOffset + 3] = 0;
    evidenceHullMatrix[carOffset + 4] = ux;
    evidenceHullMatrix[carOffset + 5] = uy;
    evidenceHullMatrix[carOffset + 6] = uz;
    evidenceHullMatrix[carOffset + 7] = 0;
    evidenceHullMatrix[carOffset + 8] = f0 * scale;
    evidenceHullMatrix[carOffset + 9] = f1 * scale;
    evidenceHullMatrix[carOffset + 10] = f2 * scale;
    evidenceHullMatrix[carOffset + 11] = 0;
    evidenceHullMatrix[carOffset + 12] = px;
    evidenceHullMatrix[carOffset + 13] = py;
    evidenceHullMatrix[carOffset + 14] = pz;
    evidenceHullMatrix[carOffset + 15] = 1;
    aTwinPoseArray.set(evidenceHullMatrix.subarray(carOffset, carOffset + 16), carOffset);
    evidenceMatrixPending[car] = 0;
  }
  interface HullProjectionFrame {
    readonly view: Float64Array;
    bound: boolean;
    nearM: number;
    pixelAngle: number;
  }
  const evidenceProjectionFrame: HullProjectionFrame = {
    view: new Float64Array(16), bound: false, nearM: 1, pixelAngle: cssPixelAngle,
  };
  const admittedTrailPolicy: TrafficTrailMode[] = Array.from({ length: maxCarCount }, () => options.quality.trails);

  function setCameraFrame(viewMatrix: ArrayLike<number>, nearM: number, projectionMatrix?: ArrayLike<number>): void {
    if (viewMatrix.length !== 16 || !Number.isFinite(nearM) || nearM <= 0) fail('SKYRIVER_TRAFFIC_CAMERA_FRAME_INVALID');
    if (projectionMatrix !== undefined && projectionMatrix.length !== 16) fail('SKYRIVER_TRAFFIC_CAMERA_PROJECTION_INVALID');
    for (let i = 0; i < 16; i++) {
      if (!Number.isFinite(viewMatrix[i]!)) fail('SKYRIVER_TRAFFIC_CAMERA_FRAME_INVALID');
      if (projectionMatrix !== undefined && !Number.isFinite(projectionMatrix[i]!)) fail('SKYRIVER_TRAFFIC_CAMERA_PROJECTION_INVALID');
    }
    const actualNear = projectionMatrix === undefined ? nearM : projectionMatrix[14]! / (projectionMatrix[10]! - 1);
    if (!(actualNear > 0) || !Number.isFinite(actualNear)) fail('SKYRIVER_TRAFFIC_CAMERA_PROJECTION_INVALID');
    for (let i = 0; i < 16; i++) {
      cameraView[i] = viewMatrix[i]!;
      if (projectionMatrix !== undefined) cameraProjection[i] = projectionMatrix[i]!;
    }
    if (projectionMatrix !== undefined) {
      for (let plane = 0; plane < 6; plane++) {
        const row = plane >> 1, sign = (plane & 1) === 0 ? 1 : -1, at = plane * 5;
        const a = cameraProjection[3]! + sign * cameraProjection[row]!;
        const b = cameraProjection[7]! + sign * cameraProjection[4 + row]!;
        const c = cameraProjection[11]! + sign * cameraProjection[8 + row]!;
        cachedFrustumPlanes[at] = a;
        cachedFrustumPlanes[at + 1] = b;
        cachedFrustumPlanes[at + 2] = c;
        cachedFrustumPlanes[at + 3] = cameraProjection[15]! + sign * cameraProjection[12 + row]!;
        cachedFrustumPlanes[at + 4] = Math.sqrt(a * a + b * b + c * c);
      }
    }
    cameraProjectionBound = projectionMatrix !== undefined;
    cameraNearM = actualNear;
    cameraFrameBound = true;
  }

  function projectedHullExtent(archetype: number, matrix: Float32Array, offset: number, scale: number, distanceM: number,
    frame?: HullProjectionFrame): number {
    const box = hullLocalBounds[archetype]!;
    const view = frame?.view ?? cameraView;
    const nearM = frame?.nearM ?? cameraNearM;
    const pixelAngle = frame?.pixelAngle ?? cssPixelAngle;
    projectionAllBehind = false;
    projectionCrossesNear = false;
    // Production binds the current camera frame. The sphere estimate supports callers without a camera frame.
    if (!(frame?.bound ?? cameraFrameBound)) {
      const diameter = Math.hypot(box[3]! - box[0]!, box[4]! - box[1]!, box[5]! - box[2]!) * scale;
      return diameter / (Math.max(distanceM, nearM) * pixelAngle);
    }
    let visibleCorners = 0;
    for (let c = 0; c < 8; c += 1) {
      const x = box[(c & 1) === 0 ? 0 : 3]!;
      const y = box[(c & 2) === 0 ? 1 : 4]!;
      const z = box[(c & 4) === 0 ? 2 : 5]!;
      const wx = matrix[offset]! * x + matrix[offset + 4]! * y + matrix[offset + 8]! * z + matrix[offset + 12]!;
      const wy = matrix[offset + 1]! * x + matrix[offset + 5]! * y + matrix[offset + 9]! * z + matrix[offset + 13]!;
      const wz = matrix[offset + 2]! * x + matrix[offset + 6]! * y + matrix[offset + 10]! * z + matrix[offset + 14]!;
      const vx = view[0]! * wx + view[4]! * wy + view[8]! * wz + view[12]!;
      const vy = view[1]! * wx + view[5]! * wy + view[9]! * wz + view[13]!;
      const vz = view[2]! * wx + view[6]! * wy + view[10]! * wz + view[14]!;
      projectedCorners[c * 3] = vx;
      projectedCorners[c * 3 + 1] = vy;
      projectedCorners[c * 3 + 2] = -vz;
      if (-vz >= nearM) visibleCorners += 1;
    }
    // A hidden box permits retirement. A near-plane crossing keeps full coverage without division.
    if (visibleCorners === 0) { projectionAllBehind = true; return 0; }
    if (visibleCorners !== 8) { projectionCrossesNear = true; return 6; }
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (let c = 0; c < 8; c += 1) {
      const divisor = projectedCorners[c * 3 + 2]! * pixelAngle;
      const x = projectedCorners[c * 3]! / divisor;
      const y = projectedCorners[c * 3 + 1]! / divisor;
      minX = Math.min(minX, x); maxX = Math.max(maxX, x);
      minY = Math.min(minY, y); maxY = Math.max(maxY, y);
    }
    return Math.max(maxX - minX, maxY - minY);
  }

  function materializeCpuProjectionEvidence(car: number): void {
    if (evidenceMatrixPending[car] === 1) {
      writeCpuHullMatrix(car, evidencePx[car]!, evidencePy[car]!, evidencePz[car]!, evidenceFx[car]!, evidenceFy[car]!, evidenceFz[car]!, evidenceBank[car]!);
    }
    if (evidenceProjectionPending[car] !== 1) return;
    // The saved view keeps diagnostics exact after a camera or pixel-angle change.
    evidenceExtentCss[car] = projectedHullExtent(renderArchetype[car]!, evidenceHullMatrix, car * 16,
      sizeScale[car]!, 0, evidenceProjectionFrame);
    evidenceAllBehind[car] = projectionAllBehind ? 1 : 0;
    evidenceCrossesNear[car] = projectionCrossesNear ? 1 : 0;
    evidenceProjectionPending[car] = 0;
  }

  const wholeEnvelopeBase = hullLocalBounds.map((box, profileIndex) => {
    const hullRadius = Math.hypot(Math.max(Math.abs(box[0]!), Math.abs(box[3]!)),
      Math.max(Math.abs(box[1]!), Math.abs(box[4]!)), Math.max(Math.abs(box[2]!), Math.abs(box[5]!)));
    const profile = TRAFFIC_APPEARANCE_PROFILES[profileIndex]!;
    const lampRadius = (lamp: typeof profile.front): number => Math.hypot(
      (lamp.kind === 'pair' ? lamp.centreXM : 0) + lamp.widthM * 0.5,
      Math.abs(lamp.yM) + lamp.heightM * 0.5, Math.abs(lamp.zM));
    const lampBound = Math.ceil(Math.max(lampRadius(profile.front), lampRadius(profile.rear))
      * TRAFFIC_LAMP_PHYSICAL_RADIUS_CEILING_SCALE) / TRAFFIC_LAMP_PHYSICAL_RADIUS_CEILING_SCALE;
    return { hullRadius, lampBound };
  });

  const hullOriginReach = TRAFFIC_VEHICLE_IDS.map(id => {
    const bounds = trafficClearanceBounds(id);
    return trafficHullOriginReach([...bounds.min.map(Math.fround), ...bounds.max.map(Math.fround)]);
  });
  const lampOriginReach = TRAFFIC_APPEARANCE_PROFILES.map((profile) => trafficLampOriginReach(profile));
  const lampBoxOriginReach = TRAFFIC_APPEARANCE_PROFILES.map((profile) => trafficLampBoxOriginReach(profile));
  const profileOriginReach = hullOriginReach.map((reach, profile) => Math.max(reach, lampOriginReach[profile]!));
  const carReach = new Float64Array(maxCarCount);
  const chaseCar = new Uint8Array(maxCarCount);
  for (let car = 0; car < maxCarCount; car += 1) {
    carReach[car] = profileOriginReach[renderArchetype[car]!]! * sizeScale[car]!;
    chaseCar[car] = car >= ESCORT_COUNT && car < ESCORT_COUNT + CHASE_COUNT ? 1 : 0;
  }
  let maximumGpuLampReach = 0;
  const chaseLateralShiftM = new Float32Array(maxCarCount);
  const chaseRouteSources: Array<readonly { path: number; row: number; lateralMinM: number; lateralMaxM: number }[]> =
    Array.from({ length: maxCarCount }, () => Object.freeze([]));
  const chasePlacementInput: FlowInput = {
    path: 0, index: 0, salt: model.carSalt, pulse: 0, row: 0, phase: 0,
    appearanceSeed: 0, hopShare: 0, allowForks: false,
  };
  const chasePlacementFlow = newFlowSample();
  for (let car = ESCORT_COUNT; car < maxCarCount && car < ESCORT_COUNT + CHASE_COUNT; car += 1) {
    if (carStream[car] === 255) continue;
    const routes: Array<{ path: number; row: number; lateralMinM: number; lateralMaxM: number }> = [];
    for (let path = 0; path < STREAMS.length; path += 1) {
      const descriptor = STREAM_DESCRIPTORS[path]!;
      const spacing = descriptor.widthM / Math.max(1, descriptor.rows - 1);
      chasePlacementInput.path = path;
      chasePlacementInput.index = car;
      chasePlacementInput.pulse = Math.floor(carPhase[car]! * STREAMS[path]![8]!);
      chasePlacementInput.row = carRow[car]!;
      chasePlacementInput.phase = carPhase[car]!;
      chasePlacementInput.appearanceSeed = carAppearance[car]!;
      sampleStreamFlow(model, chasePlacementInput, chasePlacementFlow);
      const row = chasePlacementFlow.bakedRowA;
      if (chasePlacementFlow.bakedRowB !== row) throw new Error(`SKYRIVER_TRAFFIC_CHASE_ROUTE_HOP_INVALID:${car}:${path}`);
      const rowIndex = Math.min(descriptor.rows - 1, Math.floor(carRow[car]! * descriptor.rows));
      const rowLateral = (rowIndex - (descriptor.rows - 1) * 0.5) * spacing
        + (carAppearance[car]! - 0.5) * spacing * 0.6;
      routes.push({
        path,
        row,
        lateralMinM: rowLateral + Math.min(0, chasePlacementFlow.passAmplitudeM) - 3,
        lateralMaxM: rowLateral + Math.max(0, chasePlacementFlow.passAmplitudeM) + 3,
      });
    }
    chaseRouteSources[car] = Object.freeze(routes.map((route) => Object.freeze(route)));
  }
  const chaseSourceId = (car: number): readonly number[] => Object.freeze([car]);
  const chaseShiftIsClear = (car: number, shiftM: number): boolean => {
    const sourceIds = chaseSourceId(car);
    for (const route of chaseRouteSources[car]!) {
      const lateralMin = route.lateralMinM + shiftM;
      const lateralMax = route.lateralMaxM + shiftM;
      for (let interval = 0; interval < model.table.width - 1; interval += 1) {
        const startM = interval * STREAM_PATH_STEP_M;
        const endM = startM + STREAM_PATH_STEP_M;
        const build = (start: number, end: number): TrafficRouteTube => trafficPathTableTube(
          model.table.data, model.table.width, WARP_ROW, interval, [route.row],
          lateralMin, lateralMax, -8, 8, carReach[car]!, 'cpu-chase-stream-row', route.path,
          start / STREAM_PATH_STEP_M - interval, end / STREAM_PATH_STEP_M - interval, sourceIds,
        );
        if (!trafficTubeClearWithRefinement(routeObstacles, startM, endM, build, undefined, trafficTubeCubeBlocker)) return false;
      }
    }
    return true;
  };
  const chaseShiftFirstBlocker = (car: number): string => {
    for (const route of chaseRouteSources[car]!) {
      const lateralMin = route.lateralMinM;
      const lateralMax = route.lateralMaxM;
      for (let interval = 0; interval < model.table.width - 1; interval += 1) {
        const build = (start: number, end: number): TrafficRouteTube => trafficPathTableTube(
          model.table.data, model.table.width, WARP_ROW, interval, [route.row],
          lateralMin, lateralMax, -8, 8, carReach[car]!, 'cpu-chase-stream-row', route.path,
          start / STREAM_PATH_STEP_M - interval, end / STREAM_PATH_STEP_M - interval, chaseSourceId(car),
        );
        const tube = build(interval * STREAM_PATH_STEP_M, (interval + 1) * STREAM_PATH_STEP_M);
        const blocker = trafficTubeCubeBlocker(routeObstacles, tube);
        if (blocker !== null) return `${route.path}:${blocker}:${interval * STREAM_PATH_STEP_M}`;
      }
    }
    return 'none';
  };
  chaseFreeHomeX.set(carHomeX);
  chaseFreeHomeY.set(carHomeY);
  const routeIdentity: ArrayLike<number>[] = [
    new Uint8Array(carStream),
    new Uint8Array(renderArchetype),
    new Float32Array(sizeScale),
    new Uint8Array(carRouteA),
    new Uint8Array(carRouteB),
    new Float32Array(carPassAmpM),
    new Float32Array(carRow),
    new Float32Array(carAppearance),
    new Float32Array(carPhase),
    new Float32Array(carHomeX),
    new Float32Array(carHomeY),
    new Float32Array(carDriftA),
    new Float32Array(carClimbA),
  ];
  const uploadedPathArray = (impostorGeometry.getAttribute('aImp') as InstancedBufferAttribute).array as Float32Array;
  const uploadedFlowArray = (impostorGeometry.getAttribute('aFlow') as InstancedBufferAttribute).array as Float32Array;
  const uploadedRouteArray = (impostorGeometry.getAttribute('aRoute') as InstancedBufferAttribute).array as Float32Array;
  const uploadedAppearanceArray = (impostorGeometry.getAttribute('aAppearance') as InstancedBufferAttribute).array as Float32Array;
  const gpuFirst = cpuTwinCount;
  routeIdentity.push(
    uploadedPathArray.slice(gpuFirst * 4, (gpuFirst + independentCapacity) * 4),
    uploadedFlowArray.slice(gpuFirst * 4, (gpuFirst + independentCapacity) * 4),
    uploadedRouteArray.slice(gpuFirst * 4, (gpuFirst + independentCapacity) * 4),
    uploadedAppearanceArray.slice(gpuFirst, gpuFirst + independentCapacity),
  );
  const gpuProfileCount = TRAFFIC_APPEARANCE_PROFILES.length;
  const gpuPathCohortCount = WARP_ROW * gpuProfileCount;
  const gpuHopRouteCount = model.hops.length * STREAM_VARIANTS;
  const gpuHopCohortCount = gpuHopRouteCount * gpuProfileCount;
  const gpuPathLateralMin = new Float64Array(gpuPathCohortCount).fill(Infinity);
  const gpuPathLateralMax = new Float64Array(gpuPathCohortCount).fill(-Infinity);
  const gpuPathReach = new Float64Array(gpuPathCohortCount);
  const gpuPathNativeIds: number[][] = Array.from({ length: gpuPathCohortCount }, () => []);
  const gpuPathRecords: Map<number, TrafficGpuTubeSourceBounds>[] = Array.from({ length: gpuPathCohortCount }, () => new Map());
  const gpuHopLateralMin = new Float64Array(gpuHopCohortCount).fill(Infinity);
  const gpuHopLateralMax = new Float64Array(gpuHopCohortCount).fill(-Infinity);
  const gpuHopReach = new Float64Array(gpuHopCohortCount);
  const gpuHopNativeIds: number[][] = Array.from({ length: gpuHopCohortCount }, () => []);
  const gpuHopRecords: Map<number, TrafficGpuTubeSourceBounds>[] = Array.from({ length: gpuHopCohortCount }, () => new Map());
  const gpuHopStartMin = new Float64Array(gpuHopCohortCount).fill(Infinity);
  const gpuHopEndMax = new Float64Array(gpuHopCohortCount).fill(-Infinity);
  const gpuSourceLateralRange = (
    row: number,
    phase: number,
    appearanceSeed: number,
    rowValue: number,
    passAmplitude: number,
  ): Readonly<{ lateral: readonly [number, number]; offset: TrafficGpuSourceOffset }> => {
    const path = pathOfBakedRow(row);
    const descriptor = STREAM_DESCRIPTORS[path]!;
    const spacing = descriptor.widthM / Math.max(1, descriptor.rows - 1);
    const rowIndex = Math.min(descriptor.rows - 1, Math.floor(rowValue * descriptor.rows));
    const rowLatM = (rowIndex - (descriptor.rows - 1) * 0.5) * spacing
      + (appearanceSeed - 0.5) * spacing * 0.6;
    const rowVertM = rowIndex % 2 === 0 ? -3 : 3;
    const scatterRow = scatterRowOf(phase, appearanceSeed);
    const scatterLat = (scatterRow - 0.5) * descriptor.widthM;
    const scatterVert = (scatterRow - 0.5) * 6;
    const forkBits = row % STREAM_VARIANTS;
    const forkCount = path < FORK_STREAM_COUNT ? model.forks[path]!.length : 0;
    const forkMask = (1 << forkCount) - 1;
    const forked = path < FORK_STREAM_COUNT && (forkBits & forkMask) !== 0;
    const forkDeltaLatM = forked ? scatterLat - rowLatM : 0;
    const forkDeltaVertM = forked ? scatterVert - rowVertM : 0;
    const low = rowLatM + Math.min(0, forkDeltaLatM);
    const high = rowLatM + Math.max(0, forkDeltaLatM);
    return Object.freeze({
      lateral: Object.freeze([
        low + Math.min(0, passAmplitude) - 3,
        high + Math.max(0, passAmplitude) + 3,
      ] as const),
      offset: Object.freeze({ rowLatM, forkDeltaLatM, rowVertM, forkDeltaVertM }),
    });
  };
  let gpuCanyonCount = 0;
  let gpuRingCount = 0;
  let gpuWebCount = 0;
  // Uploaded rows per class. An authored class with no row would mean a whole route family was
  // allocated and never flown, so it is a loud fault, not a silent one.
  const gpuWebClassCounts = new Array<number>(TRAFFIC_WEB_CLASS_COUNT).fill(0);
  const gpuWebNativeIdLists: number[][] = Array.from({ length: webCurveCount }, () => []);
  const gpuWebReach = new Float64Array(webCurveCount);
  for (let i = 0; i < independentCapacity; i += 1) {
    const sourceIndex = cpuTwinCount + i;
    const base = sourceIndex * 4;
    const path = uploadedPathArray[base]!;
    const webCurve = path === IMPOSTOR_WEB_PATH ? Math.round(uploadedRouteArray[base]!) : -1;
    if (path >= 0 && path < IMPOSTOR_PATHS.length) gpuCanyonCount += 1;
    else if (path >= IMPOSTOR_PATHS.length && path < IMPOSTOR_PATHS.length + IMPOSTOR_RINGS.length) gpuRingCount += 1;
    else if (path === IMPOSTOR_WEB_PATH) {
      if (webCurve < 0 || webCurve >= webCurveCount) {
        throw new Error(`SKYRIVER_TRAFFIC_WEB_CURVE_INVALID:${i}:${uploadedRouteArray[base]!}`);
      }
      const direction = uploadedRouteArray[base + 2]!;
      const forkBits = uploadedRouteArray[base + 1]!;
      const speed = uploadedFlowArray[base + 1]!;
      if ((direction !== 1 && direction !== -1) || (forkBits !== 0 && forkBits !== 1) || !(speed > 0)) {
        throw new Error(`SKYRIVER_TRAFFIC_WEB_MOTION_INVALID:${i}:${direction}:${forkBits}:${speed}`);
      }
      gpuWebCount += 1;
      gpuWebClassCounts[webModel!.curves[webCurve]!.classIndex]! += 1;
    }
    else throw new Error(`SKYRIVER_TRAFFIC_IMPOSTOR_PATH_INVALID:${i}:${path}`);
    const packedAppearance = uploadedAppearanceArray[sourceIndex]!;
    const profileIndex = Math.floor(packedAppearance);
    const physicalScale = (packedAppearance - profileIndex) * 8;
    if (profileIndex < 0 || profileIndex >= lampBoxOriginReach.length || !(physicalScale > 0) || !Number.isFinite(physicalScale)) {
      throw new Error(`SKYRIVER_TRAFFIC_IMPOSTOR_APPEARANCE_INVALID:${i}:${packedAppearance}`);
    }
    const reach = lampBoxOriginReach[profileIndex]! * physicalScale + 0.05;
    if (!Number.isFinite(reach)) throw new Error(`SKYRIVER_TRAFFIC_IMPOSTOR_REACH_INVALID:${i}:${reach}`);
    maximumGpuLampReach = Math.max(maximumGpuLampReach, reach);
    if (webCurve >= 0) {
      // Each curve was certified with its own class reach. An uploaded source that outgrew its
      // class would make the certificate a claim about a smaller car than the one being drawn.
      const declared = webModel!.curves[webCurve]!.maxSourceReachM;
      const hullReach = hullOriginReach[profileIndex]! * physicalScale;
      if (reach > declared || hullReach > declared) {
        throw new Error(`SKYRIVER_TRAFFIC_WEB_REACH_EXCEEDED:${i}:${webCurve}:${Math.max(reach, hullReach)}:${declared}`);
      }
      gpuWebNativeIdLists[webCurve]!.push(i);
      gpuWebReach[webCurve] = Math.max(gpuWebReach[webCurve]!, reach);
    }
    if (path >= IMPOSTOR_PATHS.length) continue;
    const rowA = Math.round(uploadedRouteArray[base]!);
    const rowB = Math.round(uploadedRouteArray[base + 1]!);
    const phase = uploadedPathArray[base + 2]!;
    const appearanceSeed = uploadedPathArray[base + 3]!;
    const rowValue = uploadedFlowArray[base]!;
    const signedPeriod = uploadedFlowArray[base + 2]!;
    const passAmplitude = signedPeriod < 0 ? -uploadedFlowArray[base + 3]! : uploadedFlowArray[base + 3]!;
    const speed = uploadedFlowArray[base + 1]!;
    const period = Math.abs(signedPeriod);
    if (!(period > 0) || !(speed > 0) || !Number.isFinite(period) || !Number.isFinite(speed)) {
      throw new Error(`SKYRIVER_TRAFFIC_IMPOSTOR_MOTION_INVALID:${i}:${speed}:${signedPeriod}`);
    }
    const rows = rowA === rowB ? [rowA] : [rowA, rowB];
    const rowRanges: Array<readonly [number, number]> = [];
    const rowOffsets: TrafficGpuSourceOffset[] = [];
    const directionA = STREAM_DESCRIPTORS[pathOfBakedRow(rowA)]!.direction;
    const directionB = STREAM_DESCRIPTORS[pathOfBakedRow(rowB)]!.direction;
    if (directionA !== directionB) throw new Error(`SKYRIVER_TRAFFIC_IMPOSTOR_HOP_DIRECTION_INVALID:${i}`);
    const alongMps = directionA * speed;
    const passRateAbsMps = Math.abs(passAmplitude) * 3.14159265359 / period;
    for (const row of rows) {
      if (!Number.isInteger(row) || row < 0 || row >= WARP_ROW) throw new Error(`SKYRIVER_TRAFFIC_IMPOSTOR_ROW_INVALID:${i}:${row}`);
      const sourceRange = gpuSourceLateralRange(row, phase, appearanceSeed, rowValue, passAmplitude);
      rowRanges.push(sourceRange.lateral);
      rowOffsets.push(sourceRange.offset);
      const cohort = row * gpuProfileCount + profileIndex;
      const ids = gpuPathNativeIds[cohort]!;
      if (ids.length === 0 || ids[ids.length - 1] !== i) ids.push(i);
      gpuPathLateralMin[cohort] = Math.min(gpuPathLateralMin[cohort]!, sourceRange.lateral[0]);
      gpuPathLateralMax[cohort] = Math.max(gpuPathLateralMax[cohort]!, sourceRange.lateral[1]);
      gpuPathReach[cohort] = Math.max(gpuPathReach[cohort]!, reach);
      gpuPathRecords[cohort]!.set(i, Object.freeze({
        lateralMinM: sourceRange.lateral[0], lateralMaxM: sourceRange.lateral[1], reachM: reach,
        scaleM: physicalScale, alongMps, passRateAbsMps, rowAOffset: sourceRange.offset, rowBOffset: sourceRange.offset,
      }));
    }
    if (rowA !== rowB) {
      const routePath = pathOfBakedRow(rowA);
      if (routePath < model.hops.length) {
        const routeId = routePath * STREAM_VARIANTS + (rowA % STREAM_VARIANTS);
        const cohort = routeId * gpuProfileCount + profileIndex;
        const ids = gpuHopNativeIds[cohort]!;
        if (ids.length === 0 || ids[ids.length - 1] !== i) ids.push(i);
        gpuHopLateralMin[cohort] = Math.min(gpuHopLateralMin[cohort]!, rowRanges[0]![0], rowRanges[1]![0]);
        gpuHopLateralMax[cohort] = Math.max(gpuHopLateralMax[cohort]!, rowRanges[0]![1], rowRanges[1]![1]);
        gpuHopReach[cohort] = Math.max(gpuHopReach[cohort]!, reach);
        const start = uploadedRouteArray[base + 2]!;
        const ramp = uploadedRouteArray[base + 3]!;
        const end = start + ramp;
        if (!Number.isFinite(start) || !Number.isFinite(ramp) || start < 0 || ramp <= 0 || end > CANYON_LOOP_LENGTH_M) {
          throw new Error(`SKYRIVER_TRAFFIC_IMPOSTOR_HOP_INVALID:${i}:${start}:${ramp}`);
        }
        gpuHopStartMin[cohort] = Math.min(gpuHopStartMin[cohort]!, start);
        gpuHopEndMax[cohort] = Math.max(gpuHopEndMax[cohort]!, end);
        gpuHopRecords[cohort]!.set(i, Object.freeze({
          lateralMinM: Math.min(rowRanges[0]![0], rowRanges[1]![0]),
          lateralMaxM: Math.max(rowRanges[0]![1], rowRanges[1]![1]),
          lateralAMinM: rowRanges[0]![0],
          lateralAMaxM: rowRanges[0]![1],
          lateralBMinM: rowRanges[1]![0],
          lateralBMaxM: rowRanges[1]![1],
          reachM: reach,
          startM: start,
          endM: end,
          scaleM: physicalScale,
          alongMps,
          passRateAbsMps,
          rowAOffset: rowOffsets[0]!,
          rowBOffset: rowOffsets[1]!,
        }));
      }
    }
  }
  let cacheByModel = trafficRouteCache.get(model);
  if (cacheByModel === undefined) {
    cacheByModel = new Map<string, TrafficRouteCacheEntry>();
    trafficRouteCache.set(model, cacheByModel);
  }
  const cacheKey = `${maxCarCount}:${independentCapacity}`;
  const cachedRoute = captureNextTrafficRouteSeal ? undefined : cacheByModel.get(cacheKey);
  let trafficRouteCertificate: TrafficRouteBoundaryCertificate;
  if (cachedRoute !== undefined && trafficIdentityMatches(cachedRoute.identity, routeIdentity)) {
    carHomeX.set(cachedRoute.homeX);
    carHomeY.set(cachedRoute.homeY);
    chaseFreeHomeX.set(cachedRoute.chaseFreeHomeX);
    chaseFreeHomeY.set(cachedRoute.chaseFreeHomeY);
    chaseLateralShiftM.set(cachedRoute.chaseLateralShiftM);
    trafficRouteCertificate = cachedRoute.boundary;
  } else {
    const cpuFreeOriginalHomeX = new Float32Array(carHomeX);
    const cpuFreeOriginalHomeY = new Float32Array(carHomeY);
    const sealKey = `${options.seed}:${maxCarCount}:${independentCapacity}`;
    const candidateSeal = captureNextTrafficRouteSeal ? undefined : sealedTrafficRoutes.get(sealKey);
    const identityDigest = (candidateSeal !== undefined || captureNextTrafficRouteSeal)
      ? hashTrafficRouteIdentity(
        routeIdentity, options.seed, maxCarCount, independentCapacity,
        routeObstacles.ownerDigest, routeObstacles.componentCount,
      )
      : '';
    const activeRouteSeal = (
      candidateSeal !== undefined
      && candidateSeal.ownerDigest === routeObstacles.ownerDigest
      && candidateSeal.componentCount === routeObstacles.componentCount
      && candidateSeal.identityDigest === identityDigest
    ) ? candidateSeal : null;

    if (activeRouteSeal !== null) {
      carHomeX.set(activeRouteSeal.homeX);
      carHomeY.set(activeRouteSeal.homeY);
      chaseFreeHomeX.set(activeRouteSeal.chaseFreeHomeX);
      chaseFreeHomeY.set(activeRouteSeal.chaseFreeHomeY);
      chaseLateralShiftM.set(activeRouteSeal.chaseLateralShiftM);
    } else {
      for (let car = ESCORT_COUNT; car < maxCarCount && car < ESCORT_COUNT + CHASE_COUNT; car += 1) {
        if (carStream[car] === 255 || chaseRouteSources[car]!.length === 0 || chaseShiftIsClear(car, 0)) continue;
        let meanLateral = 0;
        for (const route of chaseRouteSources[car]!) meanLateral += (route.lateralMinM + route.lateralMaxM) * 0.5;
        const direction = meanLateral > 0 ? -1 : meanLateral < 0 ? 1 : (hash01(car ^ seedSalt, 0x21) < 0.5 ? -1 : 1);
        let found = false;
        for (let step = 1; step <= 2048; step += 1) {
          const shiftM = Math.fround(direction * step / 16);
          if (!chaseShiftIsClear(car, shiftM)) continue;
          chaseLateralShiftM[car] = shiftM;
          found = true;
          break;
        }
        if (!found) throw new Error(`SKYRIVER_TRAFFIC_CHASE_SHIFT_NO_CLEAR_ROUTE:${car}:${chaseShiftFirstBlocker(car)}`);
      }
      for (let car = 0; car < maxCarCount; car += 1) {
        if (carStream[car] !== 255) continue;
        const preferred = carHomeX[car]!;
        const direction = hash01(car ^ seedSalt, 0x21) < 0.5 ? -1 : 1;
        if (chaseCar[car] === 1) {
          const placement = placeFreeCarWithinBounds(routeObstacles, car,
            chaseFreeHomeX[car]!, carDriftA[car]!, chaseFreeHomeY[car]!,
            CAR_MIN_Y_M, CAR_MAX_Y_M, carClimbA[car]!, carReach[car]!, direction);
          chaseFreeHomeX[car] = Math.fround(placement.homeX);
          chaseFreeHomeY[car] = Math.fround(placement.homeY);
        } else {
          const placement = placeTrafficFreeHome(routeObstacles, car, preferred, carDriftA[car]!,
            carHomeY[car]!, carClimbA[car]!, carReach[car]!, direction);
          carHomeX[car] = Math.fround(placement.homeX);
          carHomeY[car] = Math.fround(placement.homeY);
        }
      }
    }
    const chaseFreeFallbackHomes = Object.freeze(Array.from({ length: maxCarCount }, (_, sourceId) => sourceId)
      .filter((sourceId) => chaseCar[sourceId] === 1 && carStream[sourceId] === 255)
      .map((sourceId) => Object.freeze({
        sourceId,
        originalHomeX: carHomeX[sourceId]!,
        originalHomeY: carHomeY[sourceId]!,
        placedHomeX: chaseFreeHomeX[sourceId]!,
        placedHomeY: chaseFreeHomeY[sourceId]!,
      })));
    const cpuFreeHomes = Object.freeze(Array.from({ length: maxCarCount }, (_, sourceId) => sourceId)
      .filter((sourceId) => carStream[sourceId] === 255 && chaseCar[sourceId] !== 1)
      .map((sourceId) => Object.freeze({
        sourceId,
        originalHomeX: cpuFreeOriginalHomeX[sourceId]!,
        originalHomeY: cpuFreeOriginalHomeY[sourceId]!,
        placedHomeX: carHomeX[sourceId]!,
        placedHomeY: carHomeY[sourceId]!,
        driftM: carDriftA[sourceId]!,
        climbM: carClimbA[sourceId]!,
      })));

    const sourceSnapshot = Object.freeze({
      homeX: new Float32Array(carHomeX),
      homeY: new Float32Array(carHomeY),
      chaseFreeHomeX: new Float32Array(chaseFreeHomeX),
      chaseFreeHomeY: new Float32Array(chaseFreeHomeY),
      drift: new Float32Array(carDriftA),
      climb: new Float32Array(carClimbA),
      reach: new Float64Array(carReach),
      stream: new Uint8Array(carStream),
      chase: new Uint8Array(chaseCar),
      phase: new Float32Array(carPhase),
      appearance: new Float32Array(carAppearance),
      chaseLateralShiftM: new Float32Array(chaseLateralShiftM),
      row: new Float32Array(carRow),
      pass: new Float32Array(carPassAmpM),
      routeA: new Uint8Array(carRouteA),
      routeB: new Uint8Array(carRouteB),
      hopStart: new Float32Array(carHopStartM),
      hopRamp: new Float32Array(carHopRampM),
      gpuPathLateralMin,
      gpuPathLateralMax,
      gpuPathReach,
      gpuPathNativeIds: Object.freeze(gpuPathNativeIds.map((ids) => Object.freeze(ids))),
      gpuPathRecords: Object.freeze(gpuPathRecords),
      gpuHopLateralMin,
      gpuHopLateralMax,
      gpuHopReach,
      gpuHopNativeIds: Object.freeze(gpuHopNativeIds.map((ids) => Object.freeze(ids))),
      gpuHopRecords: Object.freeze(gpuHopRecords),
      gpuHopStartMin,
      gpuHopEndMax,
      gpuWebNativeIds: Object.freeze(gpuWebNativeIdLists.map((ids) => Object.freeze(ids))),
      gpuWebReach,
      escort3Reach: carReach[ESCORT_COUNT - 1]!,
      gpuLampReach: maximumGpuLampReach,
    });
    const maximumComponentY = routeObstacles.components.reduce((top, box) => Math.max(top, box.maxY), -Infinity);
    const rings: TrafficRingProof[] = IMPOSTOR_RINGS.map((ring, ringId) => {
      const minimumY = ring[1]! - Math.abs(ring[7]!) - 12 - 15 - 6;
      const marginM = minimumY - maximumGpuLampReach - maximumComponentY;
      if (marginM < 1) throw new Error(`SKYRIVER_TRAFFIC_RING_BLOCKED:gpu-ring:${ringId}:${maximumComponentY}`);
      return Object.freeze({ ringId, footprintKind: 'gpu-lamp-oriented-box', minimumY,
        lampReachM: maximumGpuLampReach, maximumComponentY, marginM });
    });
    if (webCohortCount > 0) {
      for (let webClass = 0; webClass < TRAFFIC_WEB_CLASS_COUNT; webClass += 1) {
        if (webModel!.classCurveCounts[webClass]! > 0 && gpuWebClassCounts[webClass] === 0) {
          throw new Error(`SKYRIVER_TRAFFIC_WEB_CLASS_UNFLOWN:${webClass}`);
        }
      }
    }
    const webProofs: TrafficWebProof[] = (webModel?.curves ?? [])
      .filter((curve) => gpuWebNativeIdLists[curve.id]!.length > 0)
      .map((curve) => Object.freeze({
        curveId: curve.id,
        footprintKind: 'gpu-lamp-world-cube' as const,
        cell: curve.cell,
        centre: Object.freeze([curve.cx, curve.cy, curve.cz]) as readonly [number, number, number],
        radii: Object.freeze([curve.rx, curve.ry, curve.rz]) as readonly [number, number, number],
        lengthM: curve.lengthM,
        boundRadiusM: curve.boundRadiusM,
        arcTubeCount: TRAFFIC_WEB_SEGMENTS,
        sourceCount: gpuWebNativeIdLists[curve.id]!.length,
        reachM: gpuWebReach[curve.id]!,
        declaredReachM: curve.maxSourceReachM,
        provenReachM: curve.provenReachM,
        spreadM: curve.spreadM,
        classIndex: curve.classIndex,
        className: curve.className,
        profile: curve.profile,
        scale: curve.scale,
      }));
    const routes: TrafficRouteCertificate = activeRouteSeal !== null
      ? Object.freeze({
        seed: routeObstacles.seed,
        componentCount: routeObstacles.componentCount,
        ownerIds: routeObstacles.ownerIds,
        ownerDigest: routeObstacles.ownerDigest,
        accounting: routeObstacles.accounting,
        tubeCount: activeRouteSeal.routes.tubeCount,
        tubeDigest: activeRouteSeal.routes.tubeDigest,
        routeClasses: activeRouteSeal.routes.routeClasses,
        footprints: activeRouteSeal.routes.footprints,
        candidatePairCount: activeRouteSeal.routes.candidatePairCount,
        excludedPairCount: activeRouteSeal.routes.excludedPairCount,
        overlapPairCount: 0 as const,
        forEachTube(visit: (tube: TrafficRouteTube, candidatePairCount: number) => void): void {
          const live = certifyTrafficRoutes(routeObstacles,
            (check) => trafficSourceTubes(model, routeObstacles, sourceSnapshot, check));
          if (live.tubeCount !== activeRouteSeal.routes.tubeCount || live.tubeDigest !== activeRouteSeal.routes.tubeDigest) {
            throw new Error('SKYRIVER_TRAFFIC_ROUTE_REPLAY_MISMATCH');
          }
          live.forEachTube(visit);
        },
      })
      : certifyTrafficRoutes(routeObstacles,
        (check) => trafficSourceTubes(model, routeObstacles, sourceSnapshot, check));
    if (captureNextTrafficRouteSeal) {
      lastCapturedTrafficRouteSeal = Object.freeze({
        seed: options.seed,
        maxCarCount,
        independentCapacity,
        ownerDigest: routeObstacles.ownerDigest,
        componentCount: routeObstacles.componentCount,
        identityDigest,
        homeX: new Float32Array(carHomeX),
        homeY: new Float32Array(carHomeY),
        chaseFreeHomeX: new Float32Array(chaseFreeHomeX),
        chaseFreeHomeY: new Float32Array(chaseFreeHomeY),
        chaseLateralShiftM: new Float32Array(chaseLateralShiftM),
        routes: Object.freeze({
          tubeCount: routes.tubeCount,
          tubeDigest: routes.tubeDigest,
          routeClasses: routes.routeClasses,
          footprints: routes.footprints,
          candidatePairCount: routes.candidatePairCount,
          excludedPairCount: routes.excludedPairCount,
        }),
      });
    }
    const tubeCount = (routeClass: string): number => routes.routeClasses.find((entry) => entry.routeClass === routeClass)?.tubeCount ?? 0;
    let cpuStreamCount = 0;
    let cpuChaseStreamCount = 0;
    let cpuChaseFreeCount = 0;
    let cpuFreeCount = 0;
    for (let car = 0; car < maxCarCount; car += 1) {
      if (carStream[car] !== 255) {
        if (chaseCar[car] === 1) cpuChaseStreamCount += 1;
        else cpuStreamCount += 1;
      } else if (chaseCar[car] === 1) cpuChaseFreeCount += 1;
      else cpuFreeCount += 1;
    }
    const binding = (
      family: string,
      carrier: string,
      sourceCount: number,
      routeClasses: readonly string[],
      motionTerms: readonly string[],
    ): TrafficSourceBinding => Object.freeze({
      family,
      carrier,
      sourceCount,
      tubeCount: routeClasses.reduce((count, routeClass) => count + tubeCount(routeClass), 0),
      motionTerms: Object.freeze([...motionTerms]),
    });
    trafficRouteCertificate = Object.freeze({
      ...routes,
      schema: 'skyriver-traffic-routes-v1',
      bindings: Object.freeze([
        binding('cpu-stream', 'Float32 table: evaluateCanyonPose and sampleWarpRow', cpuStreamCount,
          ['cpu-stream-row', 'cpu-hop'], ['baked row and fork centre', 'row and scatter within width/2 + 0.3 spacing',
            'pass <= 12 m', 'drift <= 3 m', 'vertical offsets <= 8 m', '8 m table intervals']),
        binding('cpu-chase-stream', 'Float32 table: evaluateCanyonPose and sampleWarpRow', cpuChaseStreamCount,
          ['cpu-chase-stream-row', 'cpu-chase-stream-fallback'], ['anchored: each of eight paths with fixed certified lateral shift',
            'unanchored: seed-selected path with zero shift', 'row and scatter within width/2 + 0.3 spacing',
            'pass <= 12 m', 'drift <= 3 m', 'vertical offsets <= 8 m', '8 m table intervals']),
        binding('gpu-canyon', 'Float32 table: pathAt and pathOffset', gpuCanyonCount,
          ['gpu-path-row', 'gpu-hop'], ['all 38 path rows', 'row and scatter within width/2 + 0.3 spacing',
            'front and rear lamp Box3 use bounded world-axis orientation',
            '1 m margin covers Float32 remainder', 'pass <= 12 m', 'drift <= 3 m',
            'vertical offsets <= 8 m', '8 m table intervals']),
        binding('cpu-chase-free', 'routeProfile and warpCanyon', cpuChaseFreeCount,
          ['cpu-chase-free', 'cpu-chase-free-fallback'], ['route lateral and altitude analytic bounds',
            'anchored home offsets stay seeded', '0.6 drift and climb when anchored',
            'full-loop fallback home may use a certified fixed placement']),
        binding('cpu-free', 'warpCanyon 4096-knot carrier', cpuFreeCount,
          ['cpu-free'], ['ordinary free cars plus all 4 unanchored escort fallbacks',
            'fixed home lateral and altitude', 'full drift and climb bands', '8 m forward intervals']),
        binding('cpu-escort3', 'routeAltitude and warpCanyon 4096-knot carrier', 1,
          ['cpu-escort3'], ['lateral 88 m', 'route altitude + 18 m', 'bob +/- 1.2 m', '8 m forward intervals']),
        binding('gpu-rings', 'GPU ringPose', gpuRingCount, [], ['radial meander', 'vertical wobble',
          'row parity +/- 12 m', 'seed jitter +/- 15 m', 'bob +/- 6 m']),
        binding('gpu-city-webs', 'Float32 web texture: GPU webPose and evaluateTrafficWebPose',
          gpuWebCount, [TRAFFIC_WEB_ROUTE_CLASS],
          ['closed world-space curve across the declared volume', 'second-harmonic deformation',
            'one quintic fork branch that merges back', `${TRAFFIC_WEB_SEGMENTS} exact arc envelopes per curve`,
            'world-axis cube footprint of the uploaded source reach']),
        binding('cpu-twins', 'uploaded CPU pose matrix', maxCarCount, [], ['same source pose as the CPU hull']),
        binding('anchor-escorts', 'full-AABB safe source centre and swept cube', ESCORT_COUNT - 1, [],
          ['nearest safe axis exit at initialization', 'goal is admitted before evidence and draw writes',
            `${TRAFFIC_ESCORT_FOLLOW_SPEED_MPS} m/s source speed bound`, 'full swept cube against all components']),
      ]),
      rings: Object.freeze(rings),
      webs: Object.freeze(webProofs),
      webVolume: Object.freeze({
        curveCount: webCurveCount,
        textureWidth: webTexture.image.width,
        textureHeight: webTexture.image.height,
        classCurveCounts: webModel?.classCurveCounts
          ?? Object.freeze(new Array<number>(TRAFFIC_WEB_CLASS_COUNT).fill(0)),
        populatedCells: webModel?.populatedCells ?? 0,
        cellCount: webModel?.cellCount ?? TRAFFIC_WEB_CELL_COUNT,
        componentCount: routeObstacles.componentCount,
        ownerDigest: routeObstacles.ownerDigest,
        segmentsPerCurve: TRAFFIC_WEB_SEGMENTS,
      }),
      chaseFreeFallbackHomes,
      cpuFreeHomes,
      escortFollow: Object.freeze({
        speedMps: TRAFFIC_ESCORT_FOLLOW_SPEED_MPS,
        marginM: 1,
        sourceCount: ESCORT_COUNT - 1,
      }),
      chaseLateralShifts: Object.freeze(Array.from(chaseLateralShiftM, (shiftM, sourceId) => ({ sourceId, shiftM }))
        .filter((entry) => entry.shiftM !== 0)
        .map((entry) => Object.freeze(entry))),
    });
    cacheByModel.set(cacheKey, Object.freeze({
      identity: Object.freeze(routeIdentity),
      homeX: new Float32Array(carHomeX),
      homeY: new Float32Array(carHomeY),
      chaseFreeHomeX: new Float32Array(chaseFreeHomeX),
      chaseFreeHomeY: new Float32Array(chaseFreeHomeY),
      chaseLateralShiftM: new Float32Array(chaseLateralShiftM),
      boundary: trafficRouteCertificate,
    }));
  }
  const escortClearance = createTrafficEscortClearance(options.seed);
  impostorGeometry.userData.trafficRouteCertificate = trafficRouteCertificate;

  const frustumPlaneNames = ['left', 'right', 'bottom', 'top', 'near', 'far'] as const;
  let hiddenEnvelopePlane: TrafficAdmissionEntryWitness['plane'] | null = null;
  let testedEnvelopeRadius = 0;

  /** This bound includes hulls, both lamp groups, maximum trail and screen filter/cap support. */
  function envelopeOutside(car: number, x: number, y: number, z: number): boolean {
    return profileEnvelopeOutside(renderArchetype[car]!, sizeScale[car]!, x, y, z);
  }

  function profileEnvelopeOutside(profile: number, scale: number, x: number, y: number, z: number): boolean {
    hiddenEnvelopePlane = null;
    if (!cameraFrameBound) { testedEnvelopeRadius = 0; return false; }
    const vx = cameraView[0]! * x + cameraView[4]! * y + cameraView[8]! * z + cameraView[12]!;
    const vy = cameraView[1]! * x + cameraView[5]! * y + cameraView[9]! * z + cameraView[13]!;
    const vz = cameraView[2]! * x + cameraView[6]! * y + cameraView[10]! * z + cameraView[14]!;
    const base = wholeEnvelopeBase[profile]!;
    const physical = Math.max(base.hullRadius * scale, base.lampBound * scale + TRAFFIC_TRAIL_MAX_M);
    const pixelMargin = Math.max(-vz + physical, cameraNearM) * cssPixelAngle
      * (TRAFFIC_LAMP_FRUSTUM_MARGIN_CSS_PX + TRAFFIC_TRAIL_START_CSS_PIXEL_SCALE);
    const radius = physical + Math.max(TRAFFIC_TRAIL_START_RADIUS_M, pixelMargin);
    testedEnvelopeRadius = radius;
    if (-vz + radius < cameraNearM) { hiddenEnvelopePlane = 'near'; return true; }
    if (!cameraProjectionBound) return false;
    for (let plane = 0; plane < 6; plane++) {
      const at = plane * 5;
      if (cachedFrustumPlanes[at]! * vx + cachedFrustumPlanes[at + 1]! * vy + cachedFrustumPlanes[at + 2]! * vz
        + cachedFrustumPlanes[at + 3]! < -radius * cachedFrustumPlanes[at + 4]!) {
        hiddenEnvelopePlane = frustumPlaneNames[plane]!;
        return true;
      }
    }
    return false;
  }

  // Preallocated per-permanentID evidence buffers.
  const evidencePx = new Float64Array(maxCarCount);
  const evidencePy = new Float64Array(maxCarCount);
  const evidencePz = new Float64Array(maxCarCount);
  const evidenceVisibility = new Float32Array(maxCarCount);
  const evidenceLampFade = new Float32Array(maxCarCount);
  const evidenceStream = new Int16Array(maxCarCount).fill(-1);
  const evidenceOriginM = new Float64Array(maxCarCount).fill(0);
  const carArchetypeSlot = new Int32Array(maxCarCount).fill(-1);
  const carStreakSlot = new Int32Array(maxCarCount).fill(-1);
  let currentSourceTimeS = 0;

  // Escort3 and Chase continuous route origins.
  let escort3OriginV = NaN;
  let escort3InitialT = 0;
  const chaseStreamChosen = new Int16Array(CHASE_COUNT).fill(-1);
  const chaseOriginV = new Float64Array(CHASE_COUNT).fill(NaN);
  const chaseSignedSpeedMps = new Float64Array(CHASE_COUNT);
  let lastSourceTimeS = -1e9;

  // ---- R15 tier transitions (glitch fix): a quality change no longer drops or adds 1,200 cars in one
  // frame. The larger set stays drawn for TIER_FADE_S while the cars beyond the smaller count fade.
  const TIER_FADE_S = IMPOSTOR_TIER_FADE_S;
  // R16 light trails: per-tier budget, crossfaded on a tier change like the car counts.
  let trailFrom: TrafficTrailMode = options.quality.trails;
  let trailTo: TrafficTrailMode = options.quality.trails;
  let trailChangeT = -1e9;
  let trailPending = false;
  let trailChanging = false;
  let trailsAllowed = true;
  const trailFromModeWeights = new Float32Array(3);
  const trailModeWeights = new Float32Array(3);
  const trailTargetModeWeights = new Float32Array(3);
  const initialTrailWeights = trafficTrailModeWeights(options.quality.trails);
  trailFromModeWeights.set(initialTrailWeights);
  trailModeWeights.set(initialTrailWeights);
  trailTargetModeWeights.set(initialTrailWeights);
  function applyTrailModeTransition(t: number): void {
    if (trailPending) {
      trailChangeT = t;
      trailPending = false;
      trailChanging = true;
    }
    const progress = trailChanging ? trafficTrailModeProgress(t - trailChangeT, TIER_FADE_S) : 1;
    for (let i = 0; i < 3; i += 1) {
      const from = trailFromModeWeights[i]!;
      const target = trailTargetModeWeights[i]!;
      trailModeWeights[i] = from * (1 - progress) + target * progress;
    }
    if (progress >= 1) {
      trailFrom = trailTo;
      trailChanging = false;
      trailFromModeWeights.set(trailTargetModeWeights);
    }
  }
  function trailWeight(car: number, cls: number, distanceSq: number): number {
    if (!trailsAllowed) return 0;
    return trafficTrailModeBaseWeight(admittedTrailPolicy[car]!, cls, distanceSq);
  }
  function setTrailsAllowed(allowed: boolean): void {
    trailsAllowed = allowed;
  }
  // R12 perf: each stream's centre line is baked once into a path table (8 m steps around the loop),
  // so a car costs one table lookup. R18: the table is shared with the GPU impostor cars
  // (trafficStreams.ts), so both populations fly exactly the same corridors. R21: the table now
  // holds four branch variants per stream and the analytic d/dv slopes.
  const mainRowSample = { cx: 0, cy: 0, sx: 0, sy: 0 };
  /** Main-variant centre (x, y) and lateral slope of stream k at v, for the chase-rank ranking. */
  function streamCentre(k: number, v: number, out: Float64Array): void {
    let w = v % CANYON_LOOP_LENGTH_M;
    if (w < 0) w += CANYON_LOOP_LENGTH_M;
    sampleStreamPath(model.table, bakedPathRow(k, 0), w / STREAM_PATH_STEP_M, mainRowSample);
    out[0] = mainRowSample.cx;
    out[1] = mainRowSample.cy;
    out[2] = mainRowSample.sx;
  }
  /** Loads a non-chase stream car's stored R21 flow back into the shared sample shape. */
  function loadCarFlow(car: number, out: typeof carFlowScratch): void {
    const path = carStream[car]!;
    out.path = path;
    out.kind = STREAM_DESCRIPTORS[path]!.kind;
    out.direction = STREAM_DESCRIPTORS[path]!.direction;
    out.sampledCruiseMps = carCruiseMps[car]!;
    out.convoy = carConvoy[car] === 1;
    out.convoyRatio = out.convoy ? carEffectiveMps[car]! / carCruiseMps[car]! : 1;
    out.effectiveMps = carEffectiveMps[car]!;
    out.passAmplitudeM = carPassAmpM[car]!;
    out.passPeriodS = carPassPeriodS[car]!;
    out.forkBits = carForkBits[car]!;
    out.bakedRowA = carRouteA[car]!;
    out.bakedRowB = carRouteB[car]!;
    out.hop = out.bakedRowB !== out.bakedRowA;
    out.hopTarget = out.hop ? pathOfBakedRow(out.bakedRowB) : path;
    out.hopStartM = carHopStartM[car]!;
    out.hopRampM = carHopRampM[car]!;
    out.scatterRow = scatterRowOf(carPhase[car]!, carAppearance[car]!);
  }

  function chooseOrganicEntry(car: number, t: number): boolean {
    entryCandidateCount[car] = 1;
    if (!cameraFrameBound) { entryBlocked[car] = 'camera-unbound'; return false; }
    if (car < ESCORT_COUNT + CHASE_COUNT) { entryBlocked[car] = 'anchor-cohort-entry-unsupported'; return false; }
    if (t < entryRetryAt[car]! && !(t < lastEntryAttemptTime[car]!)) return false;
    lastEntryAttemptTime[car] = t;
    const stream = carStream[car]! !== 255;
    if (stream) loadCarFlow(car, carFlowScratch);
    const speed = stream ? carFlowScratch.effectiveMps : carSpeed[car]!;
    const direction = stream ? carFlowScratch.direction : carDirection[car]!;
    const original = carPhase[car]! * CANYON_LOOP_LENGTH_M + direction * speed * t;
    // R50: the entry is the car's OWN current pose, never a relocated route point. The previous
    // search walked 16 route candidates and wrote a new entryPhaseOffset on success, which MOVED
    // the car to a hidden point: the continuity sweep caught it as a 9-10 m teleport in the same
    // frame as a 0 -> 1 presence snap (tests/trafficContinuitySweep.test.ts). Admission now happens
    // in place, and only when the car's own pose is hidden, so nothing appears in view and nothing
    // moves to appear hidden.
    const address = original + entryPhaseOffset[car]!;
    let x: number, y: number, z: number;
    if (stream) {
      evaluateCanyonPose(model, carFlowScratch, address, t, carPhase[car]!, carAppearance[car]!, carRow[car]!, carPose);
      sampleWarpRow(model.table, carPose.wrappedM / STREAM_PATH_STEP_M, carWarpRow);
      const lateral = clamp(carPose.x, -CAR_CORRIDOR_HALF_M, CAR_CORRIDOR_HALF_M);
      x = carWarpRow.x + lateral * carWarpRow.cos;
      z = carWarpRow.z - lateral * carWarpRow.sin;
      y = carPose.y;
    } else {
      const drift = carDriftA[car]! * Math.sin(t * carDriftW[car]! + carDriftP[car]!);
      const climb = carClimbA[car]! * Math.sin(t * carClimbW[car]! + carClimbP[car]!);
      warpCanyon(clamp(carHomeX[car]! + drift, -CAR_CORRIDOR_HALF_M, CAR_CORRIDOR_HALF_M), address, carWarp);
      x = carWarp.x; z = carWarp.z; y = carHomeY[car]! + climb;
    }
    writeTrafficBlockClearance(blockField, x, y, z, carReach[car]!, blockClearance);
    y = blockClearance.y;
    if (!envelopeOutside(car, Math.fround(x), Math.fround(y), Math.fround(z))) {
      // The car's own pose is in view: admitting it now would make it appear in front of the
      // operator. It waits until its own motion carries it out of view.
      entryBlocked[car] = 'own-pose-visible';
      entryRetryAt[car] = t + 0.25 + (car % 64) / 256;
      return false;
    }
    entryBlocked[car] = null;
    entryRetryAt[car] = -Infinity;
    entryWitness[car] = { timeS: t, addressM: address, position: [Math.fround(x), Math.fround(y), Math.fround(z)],
      radiusM: testedEnvelopeRadius, plane: hiddenEnvelopePlane!, candidateIndex: 0,
      viewMatrix: Array.from(cameraView), projectionMatrix: cameraProjectionBound ? Array.from(cameraProjection) : null };
    admitted[car] = 1;
    admittedTrailPolicy[car] = trailTo;
    return true;
  }

  function setQuality(quality: TrafficQuality): void {
    assertQuality(quality, maxCarCount);
    currentTier = quality.carCount <= 600 ? 'low' : quality.carCount <= 1200 ? 'medium' : 'high';
    carProbeTier.value = currentTier === 'low' ? 0.0 : currentTier === 'medium' ? 1.0 : 2.0;
    if (quality.thrusterBudget > streakCapacity) fail('SKYRIVER_TRAFFIC_TIER_GLOW_OVER_CAPACITY');

    requestedPrefix = quality.carCount;
    impostorTier = quality.impostors;
    totalImpostorTier = quality.totalImpostors;
    tourImpostorTier = quality.tourImpostors;
    if (tourImpostorTier !== undefined) {
      // The web rows are the total minus the CPU twins minus the tour rows. Both cohorts must fit.
      const webRows = (totalImpostorTier ?? 0) - cpuTwinCount - tourImpostorTier;
      if (totalImpostorTier === undefined || !Number.isInteger(tourImpostorTier) || tourImpostorTier < 0
        || tourImpostorTier > tourCapacity || webRows < 0 || webRows > webCohortCount) {
        fail('SKYRIVER_TRAFFIC_TIER_TOUR_IMPOSTORS_INVALID');
      }
    }
    retargetImpostors();
    if (quality.trails !== trailTo) {
      trailFrom = trailTo;
      trailTo = quality.trails;
      trailFromModeWeights.set(trailModeWeights);
      trailTargetModeWeights.set(trafficTrailModeWeights(quality.trails));
      trailChanging = true;
      trailPending = true;
    }
  }

  /**
   * Re-evaluates every active car: one wrap, one sine for the bob, one matrix write, and one streak
   * record. Allocates nothing.
   */
  interface CpuSourcePose {
    x: number; y: number; z: number;
    fx: number; fy: number; fz: number;
    direction: number; speed: number; streakSpeed: number; bank: number;
    sourceStream: number; sourceOrigin: number;
  }
  const cpuSource: CpuSourcePose = { x: 0, y: 0, z: 0, fx: 0, fy: 0, fz: 1,
    direction: 1, speed: 0, streakSpeed: 0, bank: 0, sourceStream: -1, sourceOrigin: 0 };
  const sampledCpuSource: CpuSourcePose = { ...cpuSource };
  let canonicalForecast: TrafficForecast | null = null;
  let canonicalEvasion: PlayerEvasionPose | null = null;
  let canonicalTimeS: number | undefined;
  const canonicalPoint = { x: 0, y: 0, z: 0 };
  function writeMeasuredCanonicalSource(car: number, position: TrafficWorldPoint, out: CpuSourcePose): void {
    const stream = carStream[car]!;
    out.x = position.x; out.y = position.y; out.z = position.z;
    out.direction = stream === 255 ? carDirection[car]! : STREAM_DESCRIPTORS[stream]!.direction;
    out.speed = stream === 255 ? carSpeed[car]! : carEffectiveMps[car]!;
    out.sourceStream = stream;
    out.sourceOrigin = carPhase[car]! * CANYON_LOOP_LENGTH_M + entryPhaseOffset[car]!;
    // Motion resolution writes these values before they are used.
    out.fx = out.fy = out.fz = out.bank = 0;
    out.streakSpeed = out.speed;
  }
  function evaluateCpuSource(car: number, t: number, followsAnchor: boolean, out: CpuSourcePose,
    acceptedPosition?: TrafficWorldPoint): void {
  let direction = carDirection[car]!;
  let speed = carSpeed[car]!;
  let streakSpeed = speed;
  let bank = 0;
  let sourceStream = -1;
  let sourceOrigin = 0;

  let px: number;
  let py: number;
  let pz: number;
  let fx: number;
  let fy = 0;
  let fz: number;

  if (car < ESCORT_COUNT - 1 && followsAnchor) {
    const e = car * 4;
    const lateral = ESCORTS[e]!;
    const lift = ESCORTS[e + 1]!;
    const forward = ESCORTS[e + 2]! + ESCORTS[e + 3]! * Math.sin(t * (0.13 + car * 0.04) + car * 1.7);
    const heading = 1;
    const ax = anchor[3]!;
    const az = anchor[4]!;
    px = anchor[0]! + ax * forward + az * lateral;
    py = anchor[1]! + lift + Math.sin(t * 0.9 + car) * 1.2;
    pz = anchor[2]! + az * forward - ax * lateral;
    escortGoal.x = px; escortGoal.y = py; escortGoal.z = pz;
    if (escortSafeValid[car] === 0) {
      escortClearance.place(px, py, pz, carReach[car]!, escortSource);
    } else {
      const elapsed = Math.abs(t - escortSafeTime[car]!);
      escortClearance.follow(escortSafePosition[car]!, escortGoal, carReach[car]!,
        TRAFFIC_ESCORT_FOLLOW_SPEED_MPS * elapsed, escortSource);
    }
    px = escortSource.x;
    py = escortSource.y;
    pz = escortSource.z;
    fx = ax * heading;
    fz = az * heading;
    bank = 0.12 * Math.sin(t * 0.6 + car);
    streakSpeed = anchor[5]! * ESCORT_STREAK_SCALE;
    sourceStream = -1;
    sourceOrigin = anchor[6]!;
  } else if (car === ESCORT_COUNT - 1 && followsAnchor) {
    if (isNaN(escort3OriginV)) {
      escort3OriginV = anchor[6]! + 520;
      escort3InitialT = t;
    }
    const v = escort3OriginV - 330 * (t - escort3InitialT);
    const lateral = ESCORTS[12]!;
    const lift = ESCORTS[13]!;
    warpCanyon(lateral, v, carWarp);
    px = carWarp.x;
    pz = carWarp.z;
    py = routeAltitude(v) + lift + Math.sin(t * 0.9 + car) * 1.2;
    const headingSin = Math.sin(carWarp.heading);
    const headingCos = Math.cos(carWarp.heading);
    fx = -headingSin;
    fz = -headingCos;
    fy = 0;
    bank = 0.12 * Math.sin(t * 0.6 + car);
    streakSpeed = 170 * ESCORT_STREAK_SCALE;
    sourceStream = -1;
    sourceOrigin = escort3OriginV;
  } else {
    // Organic motion in canyon space: drift across, climb/dive, travel along the loop.
    const driftArg = t * carDriftW[car]! + carDriftP[car]!;
    const climbArg = t * carClimbW[car]! + carClimbP[car]!;
    const isChase = car < ESCORT_COUNT + CHASE_COUNT && followsAnchor;
    const usesStream = carStream[car]! !== 255 && (followsAnchor || !isChase);
    const drift = usesStream ? 0 : carDriftA[car]! * Math.sin(driftArg);
    const driftRate = usesStream ? 0 : carDriftA[car]! * carDriftW[car]! * Math.cos(driftArg);
    const climb = usesStream ? 0 : carClimbA[car]! * Math.sin(climbArg);
    const climbRate = usesStream ? 0 : carClimbA[car]! * carClimbW[car]! * Math.cos(climbArg);
    let v: number;
    let x: number;
    let y: number;
    let inStream = false;
    let jink = 0;
    if (usesStream) {
      inStream = true;
      let k = carStream[car]!;
      if (isChase) {
        const chaseIdx = car - ESCORT_COUNT;
        if (chaseStreamChosen[chaseIdx] === -1) {
          const r = carStream[car]!;
          chaseStreamChosen[chaseIdx] = initialChaseStreams[r]!;
        }
        k = chaseStreamChosen[chaseIdx]!;
        carFlowInput.path = k;
        carFlowInput.index = car;
        carFlowInput.salt = model.carSalt;
        carFlowInput.pulse = Math.floor(carPhase[car]! * STREAMS[k]![8]!);
        carFlowInput.row = carRow[car]!;
        carFlowInput.phase = carPhase[car]!;
        carFlowInput.appearanceSeed = carAppearance[car]!;
        carFlowInput.hopShare = 0;
        carFlowInput.allowForks = false;
        sampleStreamFlow(model, carFlowInput, carFlowScratch);
      } else {
        loadCarFlow(car, carFlowScratch);
      }
      direction = carFlowScratch.direction;
      speed = carFlowScratch.effectiveMps;
      if (isChase) {
        const chaseIdx = car - ESCORT_COUNT;
        chaseSignedSpeedMps[chaseIdx] = direction * speed;
        if (isNaN(chaseOriginV[chaseIdx])) {
          const absolute0 = carPhase[car]! * CHASE_WINDOW_M + direction * speed * t;
          let rel0 = (absolute0 - anchor[6]! + CHASE_WINDOW_M * 0.5) % CHASE_WINDOW_M;
          if (rel0 < 0) rel0 += CHASE_WINDOW_M;
          rel0 -= CHASE_WINDOW_M * 0.5;
          chaseOriginV[chaseIdx] = anchor[6]! + rel0 - absolute0;
        }
        v = chaseOriginV[chaseIdx]! + carPhase[car]! * CHASE_WINDOW_M + direction * speed * t;
        sourceOrigin = chaseOriginV[chaseIdx]!;
      } else {
        v = carPhase[car]! * CANYON_LOOP_LENGTH_M + direction * speed * t + entryPhaseOffset[car]!;
        sourceOrigin = carPhase[car]! * CANYON_LOOP_LENGTH_M + entryPhaseOffset[car]!;
      }
      sourceStream = k;
      evaluateCanyonPose(model, carFlowScratch, v, t, carPhase[car]!, carAppearance[car]!, carRow[car]!, carPose);
      x = clamp(carPose.x + (isChase ? chaseLateralShiftM[car]! : 0), -CAR_CORRIDOR_HALF_M, CAR_CORRIDOR_HALF_M);
      y = carPose.y;
      jink = JINK_RAD * Math.sin(t * (0.5 + 0.4 * carRow[car]!) + carPhase[car]! * 53.0);
    } else if (isChase) {
      const chaseIdx = car - ESCORT_COUNT;
      chaseSignedSpeedMps[chaseIdx] = direction * speed;
      if (isNaN(chaseOriginV[chaseIdx])) {
        const absolute0 = carPhase[car]! * CHASE_WINDOW_M + direction * speed * t;
        let rel0 = (absolute0 - anchor[6]! + CHASE_WINDOW_M * 0.5) % CHASE_WINDOW_M;
        if (rel0 < 0) rel0 += CHASE_WINDOW_M;
        rel0 -= CHASE_WINDOW_M * 0.5;
        chaseOriginV[chaseIdx] = anchor[6]! + rel0 - absolute0;
      }
      v = chaseOriginV[chaseIdx]! + carPhase[car]! * CHASE_WINDOW_M + direction * speed * t;
      sourceOrigin = chaseOriginV[chaseIdx]!;
      sourceStream = 255;
      x = clamp(routeLateral(v) + carHomeX[car]! + drift * 0.6, -CAR_CORRIDOR_HALF_M, CAR_CORRIDOR_HALF_M);
      y = routeAltitude(v) + carHomeY[car]! + climb * 0.6;
    } else {
      v = carPhase[car]! * CANYON_LOOP_LENGTH_M + direction * speed * t + entryPhaseOffset[car]!;
      sourceOrigin = carPhase[car]! * CANYON_LOOP_LENGTH_M + entryPhaseOffset[car]!;
      sourceStream = carStream[car]!;
      const fallbackHome = chaseCar[car] === 1 && carStream[car] === 255;
      const homeX = fallbackHome ? chaseFreeHomeX[car]! : carHomeX[car]!;
      const homeY = fallbackHome ? chaseFreeHomeY[car]! : carHomeY[car]!;
      x = clamp(homeX + drift, -CAR_CORRIDOR_HALF_M, CAR_CORRIDOR_HALF_M);
      y = homeY + climb;
    }

    let headingCos: number;
    let headingSin: number;
    if (inStream) {
      sampleWarpRow(model.table, carPose.wrappedM / STREAM_PATH_STEP_M, carWarpRow);
      px = carWarpRow.x + x * carWarpRow.cos;
      pz = carWarpRow.z - x * carWarpRow.sin;
      headingCos = carWarpRow.cos;
      headingSin = carWarpRow.sin;
    } else {
      warpCanyon(x, v, carWarp);
      px = carWarp.x;
      pz = carWarp.z;
      headingCos = Math.cos(carWarp.heading);
      headingSin = Math.sin(carWarp.heading);
    }
    py = y;
    const along = direction * speed;
    const across = inStream ? (carPose.dxdv + Math.tan(jink)) * along + carPose.xRate : driftRate;
    const up = inStream ? carPose.dydv * along + carPose.yRate : climbRate;
    if (inStream) streakSpeed = speed;
    carDir.x = along * headingSin + across * headingCos;
    carDir.z = along * headingCos - across * headingSin;
    const horizontal = Math.sqrt(carDir.x * carDir.x + carDir.z * carDir.z) || 1;
    fx = carDir.x / horizontal;
    fz = carDir.z / horizontal;
    fy = up / Math.max(20, Math.abs(speed));
    bank = inStream
      ? clamp(jink * 3.0 * direction, -0.25, 0.25)
      : clamp((-carDriftA[car]! * carDriftW[car]! * carDriftW[car]! * Math.sin(driftArg)) / Math.max(20, speed) * 40 * direction, -0.45, 0.45);
  }
    out.x = px; out.y = py; out.z = pz;
    out.fx = fx; out.fy = fy; out.fz = fz;
    out.direction = direction; out.speed = speed; out.streakSpeed = streakSpeed; out.bank = bank;
    out.sourceStream = sourceStream; out.sourceOrigin = sourceOrigin;
    if (canonicalForecast !== null) {
      if (acceptedPosition === undefined) {
        canonicalForecast.position(car, t, canonicalPoint);
        acceptedPosition = canonicalPoint;
      }
      out.x = acceptedPosition.x; out.y = acceptedPosition.y; out.z = acceptedPosition.z;
    }
  }

  function sampleMotionSource(id: number, timeS: number, out: TrafficWorldPoint): void {
    if (canonicalForecast !== null) { canonicalForecast.position(id, timeS, out); return; }
    if (id < cpuTwinCount) {
      evaluateCpuSource(id, timeS, anchorValid && webCohortCount === 0, sampledCpuSource);
      out.x = sampledCpuSource.x; out.y = sampledCpuSource.y; out.z = sampledCpuSource.z;
    } else {
      impostorWorldPosition(independentAttrs, id - cpuTwinCount, timeS, out);
    }
  }
  const interaction = new TrafficInteraction(sampleMotionSource, escortClearance,
    cpuTwinCount + independentCapacity, cpuTwinCount);
  const finalMotion = newTrafficMotionResult();
  const baseMotionPoint: TrafficWorldPoint = { x: 0, y: 0, z: 0 };
  const motionEvidence = new Float64Array((cpuTwinCount + independentCapacity) * 16).fill(NaN);
  function readMotionEvidence(id: number): TrafficMotionEvidence | undefined {
    const isolatedId = canonicalForecast?.isolatedSourceId;
    if (isolatedId !== undefined && id !== isolatedId) return undefined;
    const at = id * 16;
    if (Number.isNaN(motionEvidence[at + 15]!)) return undefined;
    return { baseVelocity: [motionEvidence[at]!, motionEvidence[at + 1]!, motionEvidence[at + 2]!],
      velocity: [motionEvidence[at + 3]!, motionEvidence[at + 4]!, motionEvidence[at + 5]!],
      accelerationMps2: motionEvidence[at + 6]!, thrust: motionEvidence[at + 7]!, brake: motionEvidence[at + 8]!,
      routeTimeOffsetS: motionEvidence[at + 9]!, offset: [motionEvidence[at + 10]!, motionEvidence[at + 11]!, motionEvidence[at + 12]!],
      mode: motionEvidence[at + 13] === 0 ? 'cruise' : motionEvidence[at + 13] === 1 ? 'avoid' : 'recover',
      clearance: motionEvidence[at + 14] === 0 ? 'inactive' : motionEvidence[at + 14] === 2 ? 'blocked' : 'clear',
      stepTimeS: motionEvidence[at + 15]!, ...interaction.diagnostics(id) };
  }
  let explicitPlayerMotion: TrafficPlayerMotion | null = null;
  const playerQueryBounds = { x: 0, y: 0, z: 0, radiusM: 0 };
  let playerQueryValid = false;
  let lastPlayerQueryWindow = NaN;
  function setPlayerMotion(input: TrafficPlayerMotion | null): void {
    interaction.setPlayerMotion(input);
    explicitPlayerMotion = input;
    if (input === null) { playerQueryValid = false; lastPlayerQueryWindow = NaN; }
  }

  function setEvasion(evasion: PlayerEvasionPose | null, forecast?: TrafficForecast, timeS?: number): void {
    if (timeS !== undefined && !Number.isFinite(timeS)) fail('SKYRIVER_TRAFFIC_EVASION_TIME_INVALID');
    const acceptedForecast = evasion === null ? null : forecast ?? canonicalForecast;
    if (evasion !== null) {
      if (acceptedForecast === null) fail('SKYRIVER_TRAFFIC_EVASION_FORECAST_REQUIRED');
      if (acceptedForecast.cpuCount !== cpuTwinCount || acceptedForecast.count !== cpuTwinCount + independentCapacity) {
        fail('SKYRIVER_TRAFFIC_EVASION_FORECAST_MAPPING_MISMATCH');
      }
      const isolatedId = acceptedForecast.isolatedSourceId;
      if (isolatedId !== undefined && (!Number.isInteger(isolatedId) || isolatedId < 0 || isolatedId >= cpuTwinCount)) {
        fail('SKYRIVER_TRAFFIC_EVASION_ISOLATED_SOURCE_INVALID');
      }
    }
    const previousForecast = canonicalForecast;
    if (acceptedForecast?.isolatedSourceId !== previousForecast?.isolatedSourceId) {
      for (let car = 0; car < cpuTwinCount; car += 1) materializeCpuProjectionEvidence(car);
    }
    canonicalTimeS = timeS;
    canonicalEvasion = evasion;
    canonicalForecast = acceptedForecast;
    if (canonicalForecast !== previousForecast) independentPoseTimes.fill(NaN);
    interaction.setEvasion(evasion);
  }

  function update(time: TrafficTime, camera: TrafficPoint): void {
    const t = canonicalEvasion !== null && canonicalTimeS !== undefined ? canonicalTimeS : secondsOf(time);
    trafficTime.value = t;
    entryCandidateBudget = 256;
    currentPoseGeneration += 1;
    const camX = camera.x;
    const camY = camera.y;
    const camZ = camera.z;
    evidenceProjectionFrame.view.set(cameraView);
    evidenceProjectionFrame.bound = cameraFrameBound;
    evidenceProjectionFrame.nearM = cameraNearM;
    evidenceProjectionFrame.pixelAngle = cssPixelAngle;
    const isolatedId = canonicalForecast?.isolatedSourceId;
    // City traffic uses fixed routes. The anchor still selects local light probes.
    const followsAnchor = anchorValid && webCohortCount === 0;
    streaksUsed = 0;
    wingStreams.begin(t);
    if (webCohortCount === 0) bindInitialChaseStreams();
    if (lastSourceTimeS > -1e8 && t < lastSourceTimeS) {
      lastPlayerQueryWindow = NaN;
      const dt = lastSourceTimeS - t;
      if (!isNaN(escort3OriginV)) {
        escort3InitialT -= dt;
      }
      for (let i = 0; i < CHASE_COUNT; i += 1) {
        if (!isNaN(chaseOriginV[i]!)) {
          chaseOriginV[i] += chaseSignedSpeedMps[i]! * dt;
        }
      }
    }
    lastSourceTimeS = t;
    currentSourceTimeS = t;
    interaction.begin(t);
    if (canonicalEvasion === null) considerPlayerSources(t);
    else playerQueryValid = false;

    const focusV = anchorValid ? anchor[6]! : 0;
    const { L0, L1 } = probeRing.sampleL0L1(focusV, currentTier);
    carProbeL0.value.set(L0[0], L0[1], L0[2]);
    carProbeL1.value.set(L1[0], L1[1], L1[2]);

    applyTrailModeTransition(t);
    applyImpostors(t);

    for (let c = 0; c < cpuTwinCount; c += 1) {
      const o = c * 4;
      aTwinStateArray[o] = 0;
      aTwinStateArray[o + 1] = 0;
      aTwinStateArray[o + 2] = 0;
      aTwinStateArray[o + 3] = c;
    }

    carArchetypeSlot.fill(-1);
    carStreakSlot.fill(-1);
    nearestCarLamps.count = 0;
    nearestCarDistSq.fill(Infinity);
    passByValid = false;
    passBySnapshot.distanceM = Infinity;
    let totalActiveCars = 0;

    for (let archetype = 0; archetype < RENDER_ARCHETYPES; archetype += 1) {
      const group = groupCars[archetype];
      const matrices = matrixArrays[archetype];
      const colors = colorArrays[archetype];
      const hullFades = hullFadeArrays[archetype]!;
      let slot = 0;

      for (let i = 0; i < group.length; i += 1) {
        const car = group[i]!;
        const requested = isolatedId === undefined ? car < requestedPrefix : car === isolatedId;
        if (isolatedId !== undefined && car !== isolatedId) {
          admitted[car] = 0;
          entryBlocked[car] = null;
          evidenceVisibility[car] = 0; evidenceLampFade[car] = 0; prospectivePresence[car] = 0;
          poseGeneration[car] = 0;
          evidenceProjectionPending[car] = 0;
          evidenceMatrixPending[car] = 0;
          const row = car * 16;
          evidenceHullMatrix.fill(0, row, row + 16);
          aTwinLightArray.fill(0, car * 4, car * 4 + 4);
          continue;
        }
        if (isolatedId === car) admitted[car] = 1;
        let wasAdmitted = admitted[car] === 1;
        evidenceVisibility[car] = 0;
        evidenceLampFade[car] = 0;
        if (!wasAdmitted) {
          envelopeHidden[car] = 0;
          envelopeRadius[car] = 0;
          evidenceExtentCss[car] = 0;
          evidenceAllBehind[car] = 0;
          evidenceCrossesNear[car] = 0;
          evidenceProjectionPending[car] = 0;
          evidenceMatrixPending[car] = 0;
          prospectivePresence[car] = 0;
        }
        if (!requested && !wasAdmitted) { entryBlocked[car] = null; continue; }
        if (requested && !wasAdmitted) {
          if (!chooseOrganicEntry(car, t)) continue;
          wasAdmitted = true;
        }

        let measureMotion: boolean;
        if (canonicalForecast !== null && !followsAnchor) {
          canonicalForecast.position(car, t, canonicalPoint);
          measureMotion = Math.hypot(canonicalPoint.x - camX, canonicalPoint.y - camY, canonicalPoint.z - camZ) < HULL_DRAW_DISTANCE_M;
          if (measureMotion) writeMeasuredCanonicalSource(car, canonicalPoint, cpuSource);
          else evaluateCpuSource(car, t, followsAnchor, cpuSource, canonicalPoint);
        } else {
          evaluateCpuSource(car, t, followsAnchor, cpuSource);
          measureMotion = Math.hypot(cpuSource.x - camX, cpuSource.y - camY, cpuSource.z - camZ) < HULL_DRAW_DISTANCE_M;
        }
        const direction = cpuSource.direction;
        let speed = cpuSource.speed;
        let streakSpeed = cpuSource.streakSpeed;
        let bank = cpuSource.bank;
        const sourceStream = cpuSource.sourceStream;
        const sourceOrigin = cpuSource.sourceOrigin;
        let px = cpuSource.x, py = cpuSource.y, pz = cpuSource.z;
        let fx = cpuSource.fx, fy = cpuSource.fy, fz = cpuSource.fz;
        baseMotionPoint.x = px; baseMotionPoint.y = py; baseMotionPoint.z = pz;
        if (playerQueryValid && !(car < ESCORT_COUNT - 1 && followsAnchor)) {
          const dx = px - playerQueryBounds.x, dy = py - playerQueryBounds.y, dz = pz - playerQueryBounds.z;
          if (dx * dx + dy * dy + dz * dz < playerQueryBounds.radiusM * playerQueryBounds.radiusM) {
            interaction.consider(car, carReach[car]!, t);
          }
        }
        interaction.resolve(car, t, baseMotionPoint, finalMotion, measureMotion);
        px = finalMotion.x; py = finalMotion.y; pz = finalMotion.z;
        const fixedEscort = car < ESCORT_COUNT - 1 && followsAnchor;
        if (fixedEscort) {
          finalMotion.acceleration = 0;
          finalMotion.thrust = 0;
          finalMotion.brake = 0;
        }
        const actualSpeed = Math.hypot(finalMotion.vx, finalMotion.vy, finalMotion.vz);
        if ((measureMotion || interaction.has(car)) && !fixedEscort) {
          const horizontalSpeed = Math.max(0.01, Math.hypot(finalMotion.headingX, finalMotion.headingZ));
          fx = finalMotion.headingX / horizontalSpeed; fz = finalMotion.headingZ / horizontalSpeed;
          fy = finalMotion.headingY / horizontalSpeed;
          speed = actualSpeed; streakSpeed = actualSpeed;
        }
        if ((measureMotion || interaction.has(car)) && !fixedEscort) bank = finalMotion.bank;
        if (measureMotion || interaction.has(car)) interaction.writeEvidence(car, t, finalMotion, motionEvidence, baseMotionPoint);

        if (interaction.has(car) || entryPhaseOffset[car] !== 0 || followsAnchor || isolatedId !== undefined) {
          writeTrafficBlockClearance(blockField, px, py, pz, carReach[car]!, blockClearance);
          py = blockClearance.y;
          fy = blockClearance.dYdx * fx + blockClearance.dYdy * fy + blockClearance.dYdz * fz;
        }
        px = Math.fround(px);
        py = Math.fround(py);
        pz = Math.fround(pz);
        if (car < ESCORT_COUNT - 1) {
          const blockerId = escortClearance.blockerId(px, py, pz, carReach[car]!);
          if (blockerId !== null) fail(`SKYRIVER_TRAFFIC_ESCORT_SOURCE_UNSAFE:car=${car}:anchor=${anchorValid ? 1 : 0}:time=${t.toFixed(9)}:position=${px.toFixed(6)},${py.toFixed(6)},${pz.toFixed(6)}:reach=${carReach[car]!.toFixed(6)}:margin=1:blocker=${blockerId}`);
          const safe = escortSafePosition[car]!;
          safe.x = px; safe.y = py; safe.z = pz;
          escortSafeValid[car] = 1;
          escortSafeTime[car] = t;
        }
        const dx = px - camX;
        const dy = py - camY;
        const dz = pz - camZ;
        const distanceSq = dx * dx + dy * dy + dz * dz;
        const distanceM = Math.sqrt(distanceSq);

        poseTime[car] = t;
        poseGeneration[car] = currentPoseGeneration;
        sourceSignedSpeed[car] = car < ESCORT_COUNT - 1 && followsAnchor ? 0
          : car === ESCORT_COUNT - 1 && followsAnchor ? -330 : direction * cpuSource.speed;
        evidencePx[car] = Math.fround(px);
        evidencePy[car] = Math.fround(py);
        evidencePz[car] = Math.fround(pz);
        evidenceStream[car] = sourceStream;
        evidenceOriginM[car] = sourceOrigin;
        evidenceVisibility[car] = 0;
        evidenceLampFade[car] = 0;

        // R51: the presence gate is the conservative sphere estimate, validated against THREE.js's
        // frustum.intersectsSphere in tests/r39Vehicles.test.ts (the envelopeOutside equality holds).
        const outside = envelopeOutside(car, px, py, pz);
        envelopeHidden[car] = outside ? 1 : 0;
        envelopeRadius[car] = testedEnvelopeRadius;
        const scale = sizeScale[car]!;
        const carOffset = car * 16;
        let f0 = 0, f1 = 0, f2 = 1;
        let projectedExtent = 0;
        evidenceProjectionPending[car] = outside ? 1 : 0;
        if (outside) {
          evidenceFx[car] = fx;
          evidenceFy[car] = fy;
          evidenceFz[car] = fz;
          evidenceBank[car] = bank;
          evidenceMatrixPending[car] = 1;
        } else {
          const pitchY = clamp(fy, -TRAFFIC_DIRECTION_PITCH_CLAMP, TRAFFIC_DIRECTION_PITCH_CLAMP);
          const fl = Math.sqrt(1 + pitchY * pitchY);
          f0 = fx / fl;
          f1 = pitchY / fl;
          f2 = fz / fl;
          const r0x = fz;
          const r0z = -fx;
          const u0x = f1 * r0z;
          const u0y = f2 * r0x - f0 * r0z;
          const u0z = -f1 * r0x;
          const cb = Math.cos(bank);
          const sb = Math.sin(bank);
          const rx = (r0x * cb + u0x * sb) * scale;
          const ry = (u0y * sb) * scale;
          const rz = (r0z * cb + u0z * sb) * scale;
          const ux = (u0x * cb - r0x * sb) * scale;
          const uy = (u0y * cb) * scale;
          const uz = (u0z * cb - r0z * sb) * scale;
          evidenceHullMatrix[carOffset] = rx;
          evidenceHullMatrix[carOffset + 1] = ry;
          evidenceHullMatrix[carOffset + 2] = rz;
          evidenceHullMatrix[carOffset + 3] = 0;
          evidenceHullMatrix[carOffset + 4] = ux;
          evidenceHullMatrix[carOffset + 5] = uy;
          evidenceHullMatrix[carOffset + 6] = uz;
          evidenceHullMatrix[carOffset + 7] = 0;
          evidenceHullMatrix[carOffset + 8] = f0 * scale;
          evidenceHullMatrix[carOffset + 9] = f1 * scale;
          evidenceHullMatrix[carOffset + 10] = f2 * scale;
          evidenceHullMatrix[carOffset + 11] = 0;
          evidenceHullMatrix[carOffset + 12] = px;
          evidenceHullMatrix[carOffset + 13] = py;
          evidenceHullMatrix[carOffset + 14] = pz;
          evidenceHullMatrix[carOffset + 15] = 1;
          evidenceMatrixPending[car] = 0;
          projectedExtent = projectedHullExtent(archetype, evidenceHullMatrix, carOffset, scale, distanceM);
          evidenceExtentCss[car] = projectedExtent;
          evidenceAllBehind[car] = projectionAllBehind ? 1 : 0;
          evidenceCrossesNear[car] = projectionCrossesNear ? 1 : 0;
        }
        trafficSameCarShares(distanceM, wasAdmitted, projectedExtent, outside ? false : projectionAllBehind, outside, sameCarSharesScratch);
        const H = sameCarSharesScratch.hull;
        const T = sameCarSharesScratch.twin;
        const sum = sameCarSharesScratch.sum;

        prospectivePresence[car] = H;
        evidenceVisibility[car] = H;
        evidenceLampFade[car] = H;

        const stateOffset = car * 4;
        aTwinStateArray[stateOffset] = H;
        aTwinStateArray[stateOffset + 1] = T;
        aTwinStateArray[stateOffset + 2] = sum;
        aTwinStateArray[stateOffset + 3] = car;

        const lightOffset = car * 4;
        aTwinLightArray[lightOffset] = carWarm[car]!;
        aTwinLightArray[lightOffset + 1] = bank;
        aTwinLightArray[lightOffset + 2] = finalMotion.thrust;
        aTwinLightArray[lightOffset + 3] = finalMotion.brake;

        if (anchorValid && !(car < ESCORT_COUNT - 1 && followsAnchor)) {
          const travelSpeed = car === ESCORT_COUNT - 1 && followsAnchor ? 330 : Math.abs(speed);
          considerPassBy(car, px, py, pz, finalMotion.vx, finalMotion.vy, finalMotion.vz);
        }

        if (wasAdmitted && !requested && outside) { admitted[car] = 0; continue; }
        // Logical admission survives culling. The native buffers contain only positive visible rows.
        if (H <= 0 || outside) continue;

        considerNearestCarLamp(px, py, pz, f0, f1, f2, scale * H, carWarm[car]!);

        const hullOffset = slot * 16;
        for (let element = 0; element < 16; element += 1) {
          matrices[hullOffset + element] = evidenceHullMatrix[carOffset + element]!;
        }
        carArchetypeSlot[car] = slot;

        hullFades[slot] = H;
        hullDriveArrays[archetype]![slot * 2] = finalMotion.thrust;
        hullDriveArrays[archetype]![slot * 2 + 1] = finalMotion.brake;
        hullAppearanceArrays[archetype]![slot * 2] = uploadedAppearanceArray[car]!;
        hullAppearanceArrays[archetype]![slot * 2 + 1] = uploadedPathArray[car * 4 + 3]!;
        const distanceDim = trafficDistanceDim(distanceSq);
        const colorOffset = slot * 3;
        colors[colorOffset] = tintR[car] * distanceDim;
        colors[colorOffset + 1] = tintG[car] * distanceDim;
        colors[colorOffset + 2] = tintB[car] * distanceDim;

        const canDrawStreak = streaksUsed < streakCapacity;
        if (canDrawStreak) {
          carStreakSlot[car] = streaksUsed;
          streakDriveArray[streaksUsed * 2] = finalMotion.thrust;
          streakDriveArray[streaksUsed * 2 + 1] = finalMotion.brake;
          streakAppearanceArray[streaksUsed * 2] = uploadedAppearanceArray[car]!;
          streakAppearanceArray[streaksUsed * 2 + 1] = uploadedPathArray[car * 4 + 3]!;
          streakShapeArray[streaksUsed * 2] = archetype;
          streakShapeArray[streaksUsed * 2 + 1] = bank;
          const p = streaksUsed * 3;
          streakPosArray[p] = px;
          streakPosArray[p + 1] = py;
          streakPosArray[p + 2] = pz;
          const d = streaksUsed * 4;
          streakDirArray[d] = f0;
          streakDirArray[d + 1] = f1;
          streakDirArray[d + 2] = f2;
          streakDirArray[d + 3] = streakSpeed;
          const f4 = streaksUsed * 4;
          streakFadeArray[f4] = H;
          streakFadeArray[f4 + 1] = scale;
          streakFadeArray[f4 + 2] = carWarm[car]!;
          const cls = car < ESCORT_COUNT && followsAnchor ? 0 : carStream[car]! !== 255 ? 1 : 2;
          streakFadeArray[f4 + 3] = trailWeight(car, cls, distanceSq);
          const l3 = streaksUsed * 3;
          streakLodArray[l3] = 1;
          streakLodArray[l3 + 1] = 0;
          streakLodArray[l3 + 2] = car;
          offerWingStream(car,streaksUsed,distanceSq,archetype,uploadedAppearanceArray[car]!,uploadedPathArray[car*4+3]!,evidenceHullMatrix,carOffset);
          streaksUsed += 1;
        }

        slot += 1;
      }

      groupActive[archetype] = slot;
      meshes[archetype].count = slot;
      totalActiveCars += slot;

    }

    // One copy of the CPU twin prefix, after every archetype loop and before the independent pass.
    // Each posed car wrote its own 16 floats into the evidence matrix, and the evidence matrix is
    // exactly the prefix, so this writes the same values the per-car copy wrote. A car the loops
    // skipped keeps the values of the frame that last posed it, because nothing else writes the
    // prefix. The two arrays stay separate: the evidence is never aliased to the uploaded array.
    aTwinPoseArray.set(evidenceHullMatrix, 0);

    totalIndependentHulls = 0;
    uploadIndependentHulls(t, camX, camY, camZ);
    // After the native pass, because it appends its own hull rows. Only the drawn rows are uploaded:
    // the row capacity holds every car of every tier, and uploading all of it every frame was most
    // of the submit cost.
    for (let archetype = 0; archetype < RENDER_ARCHETYPES; archetype += 1) {
      uploadMeshRows(meshes[archetype]!, meshes[archetype]!.count);
    }
    activeCars = totalActiveCars + totalIndependentHulls;
    streakGeometry.instanceCount = streaksUsed;
    const wingRange=wingStreams.write(wingArrays);
    if(wingRange[1]>=wingRange[0])for(const attribute of wingAttributes){
      attribute.clearUpdateRanges();attribute.addUpdateRange(wingRange[0]*4,(wingRange[1]-wingRange[0]+1)*4);attribute.needsUpdate=true;
    }
    if (streaksUsed > 0) {
      for (const [attribute, stride] of [[streakPos, 3], [streakDir, 4], [streakFade, 4],
        [streakShape, 2], [streakLod, 3], [streakAppearance, 2], [streakDrive, 2]] as const) {
        attribute.clearUpdateRanges();
        attribute.addUpdateRange(0, streaksUsed * stride);
        attribute.needsUpdate = true;
      }
    }

    impostorGeometry.userData.uploadGeneration = currentPoseGeneration;
    if (twinRing !== null) {
      // A reused slot can be three frames old. Upload every row to clear old near states.
      const slot = twinRing[twinRingSlot]!;
      twinRingSlot = (twinRingSlot + 1) % 3;
      slot.pose.clearUpdateRanges();
      slot.pose.needsUpdate = true;
      slot.state.clearUpdateRanges();
      slot.state.needsUpdate = true;
      slot.light.clearUpdateRanges();
      slot.light.needsUpdate = true;
      impostorGeometry.setAttribute('aTwinPose', slot.pose);
      impostorGeometry.setAttribute('aTwinState', slot.state);
      impostorGeometry.setAttribute('aTwinLight', slot.light);
    } else {
      uploadTwinRanges();
    }
  }

  /**
   * Uploads the CPU twin prefix, a bounded set of world-cohort page spans, and one tour span. Every
   * row written this frame or cleared from last frame is inside a declared span, including rows
   * beyond `instanceCount`, so a row that leaves the submitted prefix and returns cannot bring a
   * stale pose or share back with it.
   *
   * Why pages. The world rows are in spatial order (trafficStreams.cityWebRowOrder), so the cars a
   * camera reaches sit in a few short row runs. One span from the lowest to the highest touched row
   * would still cover the block, because the tour cohort sits above the whole world prefix. Fixed
   * pages keep each run's own min and max instead, and the tour cohort gets its own single span.
   *
   * The call count is bounded without a sort and without merging runs against each other: if more
   * than `TWIN_WORLD_SPAN_MAX` pages are touched, neighbouring pages are folded in pairs until few
   * enough remain. Folding keeps each page's own min and max, so a coarse page still declares only
   * the rows between the first and last touched row inside it, never the whole page.
   */
  function uploadTwinRanges(): void {
    aTwinPoseAttr.clearUpdateRanges();
    aTwinStateAttr.clearUpdateRanges();
    aTwinLightAttr.clearUpdateRanges();
    let spans = 0;
    const declare = (firstRow: number, rowCount: number): void => {
      const first = cpuTwinCount + firstRow;
      aTwinPoseAttr.addUpdateRange(first * 16, rowCount * 16);
      aTwinStateAttr.addUpdateRange(first * 4, rowCount * 4);
      aTwinLightAttr.addUpdateRange(first * 4, rowCount * 4);
      spans += 1;
    };
    if (cpuTwinCount > 0) {
      // The CPU twin prefix starts at row 0, so it is declared directly, not through `declare`.
      aTwinPoseAttr.addUpdateRange(0, cpuTwinCount * 16);
      aTwinStateAttr.addUpdateRange(0, cpuTwinCount * 4);
      aTwinLightAttr.addUpdateRange(0, cpuTwinCount * 4);
      spans += 1;
    }
    let pages = twinPageCount;
    for (let page = 0; page < pages; page += 1) twinPageLow[page] = -1;
    let tourLow = independentCapacity;
    let tourHigh = -1;
    for (let n = 0; n < independentTouchedCount; n += 1) {
      const row = independentTouched[n]!;
      if (row >= webCohortCount) {
        if (row < tourLow) tourLow = row;
        if (row > tourHigh) tourHigh = row;
        continue;
      }
      const page = (row / TWIN_PAGE_ROWS) | 0;
      if (twinPageLow[page] === -1) {
        twinPageLow[page] = row;
        twinPageHigh[page] = row;
        continue;
      }
      if (row < twinPageLow[page]!) twinPageLow[page] = row;
      if (row > twinPageHigh[page]!) twinPageHigh[page] = row;
    }
    let touched = 0;
    for (let page = 0; page < pages; page += 1) if (twinPageLow[page] !== -1) touched += 1;
    while (touched > TWIN_WORLD_SPAN_MAX && pages > 1) {
      const folded = (pages + 1) >> 1;
      touched = 0;
      for (let page = 0; page < folded; page += 1) {
        const left = page * 2;
        const right = left + 1;
        const lowLeft = twinPageLow[left]!;
        const lowRight = right < pages ? twinPageLow[right]! : -1;
        if (lowLeft === -1 && lowRight === -1) {
          twinPageLow[page] = -1;
          continue;
        }
        const highLeft = twinPageHigh[left]!;
        const highRight = right < pages ? twinPageHigh[right]! : -1;
        twinPageLow[page] = lowLeft === -1 ? lowRight : lowRight === -1 ? lowLeft
          : lowLeft < lowRight ? lowLeft : lowRight;
        twinPageHigh[page] = lowLeft === -1 ? highRight : lowRight === -1 ? highLeft
          : highLeft > highRight ? highLeft : highRight;
        touched += 1;
      }
      pages = folded;
    }
    for (let page = 0; page < pages; page += 1) {
      const low = twinPageLow[page]!;
      if (low === -1) continue;
      declare(low, twinPageHigh[page]! - low + 1);
    }
    if (tourHigh >= 0) declare(tourLow, tourHigh - tourLow + 1);
    // An empty declaration list makes three upload the whole buffer, so the version only moves when
    // at least one span was declared.
    if (spans === 0) return;
    aTwinPoseAttr.needsUpdate = true;
    aTwinStateAttr.needsUpdate = true;
    aTwinLightAttr.needsUpdate = true;
  }

  /** Marks one hull mesh's drawn rows for upload. The rows above `count` are never drawn. */
  function uploadMeshRows(mesh: InstancedMesh, count: number): void {
    if (count <= 0) return;
    const drive = mesh.geometry.getAttribute('aDrive') as InstancedBufferAttribute;
    drive.clearUpdateRanges();
    drive.addUpdateRange(0, count * 2);
    drive.needsUpdate = true;
    const appearance = mesh.geometry.getAttribute('aAppearance') as InstancedBufferAttribute;
    appearance.clearUpdateRanges();
    appearance.addUpdateRange(0, count * 2);
    appearance.needsUpdate = true;
    const fade = mesh.geometry.getAttribute('aFade') as InstancedBufferAttribute;
    fade.clearUpdateRanges();
    fade.addUpdateRange(0, count);
    fade.needsUpdate = true;
    mesh.instanceMatrix.clearUpdateRanges();
    mesh.instanceMatrix.addUpdateRange(0, count * 16);
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor !== null) {
      mesh.instanceColor.clearUpdateRanges();
      mesh.instanceColor.addUpdateRange(0, count * 3);
      mesh.instanceColor.needsUpdate = true;
    }
  }

  /** Inverse vertical focal lengths per drawing-buffer pixel and CSS pixel. Call on resize. */
  function setPixelAngle(inverseFocalLengthBufferPx: number, inverseFocalLengthCssPx: number): void {
    if (!Number.isFinite(inverseFocalLengthCssPx) || inverseFocalLengthCssPx <= 0) {
      fail('SKYRIVER_TRAFFIC_PIXEL_ANGLE_INVALID');
    }
    cssPixelAngle = inverseFocalLengthCssPx;
    impostorMaterial.uniforms.uPixelAngle!.value = inverseFocalLengthBufferPx;
    streakMaterial.uniforms.uPixelAngle!.value = inverseFocalLengthBufferPx;
    impostorMaterial.uniforms.uCssPixelAngle!.value = inverseFocalLengthCssPx;
    streakMaterial.uniforms.uCssPixelAngle!.value = inverseFocalLengthCssPx;
  }

  function stats(): TrafficStats {
    let triangles = 0;
    for (let archetype = 0; archetype < RENDER_ARCHETYPES; archetype += 1) {
      triangles += trianglesPerArchetype[archetype] * groupActive[archetype];
    }
    triangles += streaksUsed * 20 + impostorGeometry.instanceCount * 4;
    const target = impostorTransition.target;
    return {
      activeCars,
      activeThrusters: streaksUsed,
      impostors: impostorGeometry.instanceCount,
      drawCalls: TRAFFIC_DRAW_CALLS,
      trianglesPerArchetype,
      trianglesDrawn: triangles,
      glowRadiusM: 0,
      impostorRows: {
        webPresent: target.webCount,
        tourPresent: target.tourCount,
        webTarget: target.webCount,
        tourTarget: target.tourCount,
        drawn: impostorGeometry.instanceCount - cpuTwinCount,
      },
    };
  }

  const independentSlots = new Int32Array(independentCapacity).fill(-1);
  const independentStreakSlots = new Int32Array(independentCapacity).fill(-1);
  const independentEvaluated = new Uint8Array(independentCapacity);
  const independentExtents = new Float32Array(independentCapacity);
  const independentOutside = new Uint8Array(independentCapacity);
  const independentBehind = new Uint8Array(independentCapacity);
  const independentCrossing = new Uint8Array(independentCapacity);
  const independentProjectionPending = new Uint8Array(independentCapacity);
  const independentPose = { x: 0, y: 0, z: 0, dx: 0, dy: 0, dz: 0 };
  const independentPoseTimes = new Float64Array(independentCapacity).fill(NaN);
  const independentPoseCache = new Float64Array(independentCapacity * 6);
  const independentWarp = { x: 0, z: 0, cos: 0, sin: 0 };
  /**
   * Per segment j of the warp row (from table point j to j + 1): 1 when the whole segment is beyond
   * the canyon warp limit from the camera. Any sampled warp point lies on its own segment, so a
   * source in such a segment fails the warp test below. Refilled by each uploadIndependentHulls call.
   */
  const warpSegmentFar = new Uint8Array(STREAM_PATH_SAMPLES);
  /** Keeps the flag exact against rounding: a segment must clear the limit by this many metres. */
  const WARP_SEGMENT_MARGIN_M = 0.01;
  /**
   * Lowest and highest altitude of each baked stream row over every table sample. A canyon source
   * takes its height from two rows, with fork and scatter offsets of at most 6 m per fork and a
   * jitter and bob term of at most 11 m, so a row band with that margin bounds every canyon pose.
   */
  const rowAltitudeLo = new Float64Array(STREAM_PATH_ROWS);
  const rowAltitudeHi = new Float64Array(STREAM_PATH_ROWS);
  for (let row = 0; row < STREAM_PATH_ROWS; row += 1) {
    const width = model.table.width;
    let lo = Infinity;
    let hi = -Infinity;
    for (let sample = 0; sample < width; sample += 1) {
      const y = model.table.data[(row * width + sample) * 4 + 1]!;
      if (y < lo) lo = y;
      if (y > hi) hi = y;
    }
    rowAltitudeLo[row] = lo;
    rowAltitudeHi[row] = hi;
  }
  let maxForksPerStream = 0;
  for (const streamForks of model.forks) maxForksPerStream = Math.max(maxForksPerStream, streamForks.length);
  // Row offset 3 m, scatter-minus-row offset up to 6 m per fork, jitter and bob up to 11 m, 1 m spare.
  const ALTITUDE_BAND_MARGIN_M = 3 + 6 * maxForksPerStream + 11 + 1;
  /**
   * True when the canyon source i sits at least HULL_DRAW_DISTANCE_M above or below the camera for
   * every time, by its two baked rows alone. The pose evaluation is then not needed for this frame.
   */
  function canyonAltitudeFar(i: number, camY: number): boolean {
    const rowA = Math.round(independentAttrs.route[i * 4]!);
    const rowB = Math.round(independentAttrs.route[i * 4 + 1]!);
    const lo = Math.min(rowAltitudeLo[rowA]!, rowAltitudeLo[rowB]!) - ALTITUDE_BAND_MARGIN_M;
    const hi = Math.max(rowAltitudeHi[rowA]!, rowAltitudeHi[rowB]!) + ALTITUDE_BAND_MARGIN_M;
    return lo - camY >= HULL_DRAW_DISTANCE_M || camY - hi >= HULL_DRAW_DISTANCE_M;
  }
  function markFarWarpSegments(camX: number, camZ: number): void {
    const data = model.table.data;
    const rowBase = WARP_ROW * model.table.width * 4;
    const limit = HULL_DRAW_DISTANCE_M + STREAM_CORRIDOR_HALF_M + 1 + WARP_SEGMENT_MARGIN_M;
    const limitSq = limit * limit;
    for (let j = 0; j < STREAM_PATH_SAMPLES; j += 1) {
      const ax = data[rowBase + j * 4]! - camX;
      const az = data[rowBase + j * 4 + 1]! - camZ;
      const vx = data[rowBase + (j + 1) * 4]! - camX - ax;
      const vz = data[rowBase + (j + 1) * 4 + 1]! - camZ - az;
      const vv = vx * vx + vz * vz;
      let nearestSq = ax * ax + az * az;
      if (vv > 0) {
        const along = -(ax * vx + az * vz) / vv;
        const s = along <= 0 ? 0 : along >= 1 ? 1 : along;
        const px = ax + vx * s;
        const pz = az + vz * s;
        nearestSq = px * px + pz * pz;
      }
      warpSegmentFar[j] = nearestSq > limitSq ? 1 : 0;
    }
  }
  /**
   * Camera-local admission of the city webs, one test per curve per frame. Thousands of sources
   * share a few hundred routes in view, so testing each source's own curve sphere repeated the same
   * distance test many times over. The stamp is the frame's own generation, so a curve is tested
   * when its first source is reached and read by every later source on it.
   */
  /**
   * Rows whose near pose and shares were written last frame. Only these need clearing, and only
   * these plus the rows written this frame need uploading: nearly every world row is far away and
   * unchanged, so a full-buffer upload per frame is the submit cost, not the traffic.
   */
  const independentActive = new Int32Array(independentCapacity);
  let independentActiveCount = 0;
  // Last frame's rows plus this frame's, so both fit without a guard.
  const independentTouched = new Int32Array(independentCapacity * 2);
  let independentTouchedCount = 0;
  /**
   * Upload pages over the world cohort: `twinPageLow[page]` is the lowest row touched inside the
   * page, or -1 when the page is clean. One pair of numbers a page, no row list and no sort.
   */
  const twinPageCount = Math.max(1, Math.ceil(webCohortCount / TWIN_PAGE_ROWS));
  const twinPageLow = new Int32Array(twinPageCount);
  const twinPageHigh = new Int32Array(twinPageCount);
  const webCurveStamp = new Int32Array(webCurveCount);
  const webCurveAdmitted = new Uint8Array(webCurveCount);
  let webCurveGeneration = 0;
  /**
   * The cars of each web curve, as one compacted list. With it a frame walks the curves a camera can
   * reach and then only their cars, instead of asking every uploaded row which curve it flies.
   */
  const webCarStart = new Int32Array(webCurveCount + 1);
  const webCarRows = new Int32Array(webCohortCount);
  for (let i = 0; i < webCohortCount; i += 1) {
    webCarStart[Math.round(independentAttrs.route[i * 4]!) + 1]! += 1;
  }
  for (let curve = 0; curve < webCurveCount; curve += 1) webCarStart[curve + 1]! += webCarStart[curve]!;
  {
    const cursor = new Int32Array(webCarStart.subarray(0, webCurveCount));
    for (let i = 0; i < webCohortCount; i += 1) {
      const curve = Math.round(independentAttrs.route[i * 4]!);
      webCarRows[cursor[curve]!] = i;
      cursor[curve]! += 1;
    }
  }

  function independentReach(i: number): number {
    const appearance = independentAttrs.appearance[i]!;
    const profile = Math.floor(appearance), scale = (appearance - profile) * 8;
    return profileOriginReach[profile]! * scale + 0.05;
  }
  function considerPlayerSources(t: number): void {
    const sampleTime = Math.floor((t + 1e-8) / TRAFFIC_RESPONSE_STEP_S) * TRAFFIC_RESPONSE_STEP_S;
    playerQueryValid = interaction.queryBounds(sampleTime, playerQueryBounds);
    if (!playerQueryValid) return;
    const queryWindow = Math.floor((t + 1e-8) * 10);
    if (queryWindow === lastPlayerQueryWindow) return;
    lastPlayerQueryWindow = queryWindow;
    const playerX = playerQueryBounds.x, playerY = playerQueryBounds.y, playerZ = playerQueryBounds.z;
    const radius = playerQueryBounds.radiusM;
    if (webCohortCount > 0) {
      const webs = webModel!;
      const cells = webs.reachCells;
      const cell = trafficWebReachCell(webs, playerX, playerY, playerZ);
      const cx = cell % cells[0], cy = Math.floor(cell / cells[0]) % cells[1], cz = Math.floor(cell / (cells[0] * cells[1]));
      const reach = Math.ceil(radius / webs.reachCellM);
      webCurveGeneration += 1;
      for (let z = Math.max(0, cz - reach); z <= Math.min(cells[2] - 1, cz + reach); z += 1) {
        for (let y = Math.max(0, cy - reach); y <= Math.min(cells[1] - 1, cy + reach); y += 1) {
          for (let x = Math.max(0, cx - reach); x <= Math.min(cells[0] - 1, cx + reach); x += 1) {
            const at = (z * cells[1] + y) * cells[0] + x;
            for (let n = webs.reachStart[at]!; n < webs.reachStart[at + 1]!; n += 1) {
              const curve = webs.reachItems[n]!;
              if (webCurveStamp[curve] === webCurveGeneration) continue;
              webCurveStamp[curve] = webCurveGeneration;
              const row = curve * 4;
              const limit = radius + webs.centreRadius[row + 3]! + 1;
              const dx = webs.centreRadius[row]! - playerX;
              const dy = webs.centreRadius[row + 1]! - playerY;
              const dz = webs.centreRadius[row + 2]! - playerZ;
              if (dx * dx + dy * dy + dz * dz > limit * limit) continue;
              for (let row = webCarStart[curve]!; row < webCarStart[curve + 1]!; row += 1) {
                const i = webCarRows[row]!;
                interaction.consider(cpuTwinCount + i, independentReach(i), t);
              }
            }
          }
        }
      }
    }
    for (let i = webCohortCount; i < independentCapacity; i += 1) {
      const path = independentAttrs.streamArcPhaseSeed[i * 4]!;
      if (path < IMPOSTOR_PATHS.length) {
        const arc = independentAttrs.streamArcPhaseSeed[i * 4 + 1]! * CANYON_LOOP_LENGTH_M
          + IMPOSTOR_PATHS[path]![2]! * independentAttrs.flow[i * 4 + 1]! * t;
        const wrapped = ((arc % CANYON_LOOP_LENGTH_M) + CANYON_LOOP_LENGTH_M) % CANYON_LOOP_LENGTH_M;
        sampleWarpRow(model.table, wrapped / STREAM_PATH_STEP_M, independentWarp);
        const dx = independentWarp.x - playerX, dz = independentWarp.z - playerZ;
        const limit = radius + STREAM_CORRIDOR_HALF_M + 1;
        if (dx * dx + dz * dz > limit * limit) continue;
      } else {
        const ring = IMPOSTOR_RINGS[path - IMPOSTOR_PATHS.length];
        if (ring !== undefined && Math.abs(playerY - ring[1]!) > radius + Math.abs(ring[7]!) + 60) continue;
      }
      interaction.consider(cpuTwinCount + i, independentReach(i), t);
    }
  }

  function sampleIndependentPose(i: number, t: number): void {
    const offset = i * 6;
    if (independentPoseTimes[i] === t) {
      independentPose.x = independentPoseCache[offset]!;
      independentPose.y = independentPoseCache[offset + 1]!;
      independentPose.z = independentPoseCache[offset + 2]!;
      independentPose.dx = independentPoseCache[offset + 3]!;
      independentPose.dy = independentPoseCache[offset + 4]!;
      independentPose.dz = independentPoseCache[offset + 5]!;
      return;
    }
    if (canonicalForecast !== null) {
      canonicalForecast.position(cpuTwinCount + i, t, independentPose);
      // Motion resolution supplies the heading before the pose is drawn.
      independentPose.dx = independentPose.dy = independentPose.dz = 0;
    } else impostorPosition(independentAttrs, i, t, independentPose);
    independentPoseCache[offset] = independentPose.x;
    independentPoseCache[offset + 1] = independentPose.y;
    independentPoseCache[offset + 2] = independentPose.z;
    independentPoseCache[offset + 3] = independentPose.dx;
    independentPoseCache[offset + 4] = independentPose.dy;
    independentPoseCache[offset + 5] = independentPose.dz;
    independentPoseTimes[i] = t;
  }

  /** Evaluates one independent source and uploads its pose, shares and hull row for this frame. */
  function uploadIndependentHull(
    i: number,
    t: number,
    camX: number,
    camY: number,
    camZ: number,
    presence: number,
  ): void {
    sampleIndependentPose(i, t);
    baseMotionPoint.x = independentPose.x; baseMotionPoint.y = independentPose.y; baseMotionPoint.z = independentPose.z;
    const permanentId = cpuTwinCount + i;
    interaction.consider(permanentId, independentReach(i), t);
    if (!interaction.has(permanentId)) {
      const dx = Math.fround(baseMotionPoint.x) - camX;
      const dy = Math.fround(baseMotionPoint.y) - camY;
      const dz = Math.fround(baseMotionPoint.z) - camZ;
      if (dx * dx + dy * dy + dz * dz >= HULL_DRAW_DISTANCE_M * HULL_DRAW_DISTANCE_M) return;
    }
    interaction.resolve(permanentId, t, baseMotionPoint, finalMotion, true);
    interaction.writeEvidence(permanentId, t, finalMotion, motionEvidence, baseMotionPoint);
    const px = Math.fround(finalMotion.x), py = Math.fround(finalMotion.y), pz = Math.fround(finalMotion.z);
    independentPose.dx = finalMotion.headingX;
    independentPose.dy = finalMotion.headingY;
    independentPose.dz = finalMotion.headingZ;
    const dxCam = px - camX;
    const dyCam = py - camY;
    const dzCam = pz - camZ;
    const distanceM = Math.sqrt(dxCam * dxCam + dyCam * dyCam + dzCam * dzCam);
    if (distanceM >= HULL_DRAW_DISTANCE_M && !interaction.has(permanentId)) return;
    const appearance = independentAttrs.appearance[i]!;
    const profile = Math.floor(appearance);
    const scale = (appearance - profile) * 8;
    const horizontal = Math.sqrt(independentPose.dx * independentPose.dx
      + independentPose.dz * independentPose.dz) || 1;
    const fx = independentPose.dx / horizontal, fz = independentPose.dz / horizontal;
    const pitch = independentPose.dy / horizontal;
    const length = Math.sqrt(1 + pitch * pitch);
    const f0 = fx / length, f1 = pitch / length, f2 = fz / length;
    const row = cpuTwinCount + i;
    const offset = row * 16;
    const bank = finalMotion.bank;
    const cb = Math.cos(bank), sb = Math.sin(bank);
    const ux = -f1 * fx, uy = 1 / length, uz = -f1 * fz;
    aTwinPoseArray[offset] = (fz * cb + ux * sb) * scale;
    aTwinPoseArray[offset + 1] = uy * sb * scale;
    aTwinPoseArray[offset + 2] = (-fx * cb + uz * sb) * scale;
    aTwinPoseArray[offset + 3] = 0;
    aTwinPoseArray[offset + 4] = (ux * cb - fz * sb) * scale;
    aTwinPoseArray[offset + 5] = uy * cb * scale;
    aTwinPoseArray[offset + 6] = (uz * cb + fx * sb) * scale;
    aTwinPoseArray[offset + 7] = 0;
    aTwinPoseArray[offset + 8] = f0 * scale;
    aTwinPoseArray[offset + 9] = f1 * scale;
    aTwinPoseArray[offset + 10] = f2 * scale;
    aTwinPoseArray[offset + 11] = 0;
    aTwinPoseArray[offset + 12] = px;
    aTwinPoseArray[offset + 13] = py;
    aTwinPoseArray[offset + 14] = pz;
    aTwinPoseArray[offset + 15] = 1;
    const outside = profileEnvelopeOutside(profile, scale, px, py, pz);
    independentOutside[i] = outside ? 1 : 0;
    let extent = 0;
    independentProjectionPending[i] = outside ? 1 : 0;
    if (!outside) {
      extent = projectedHullExtent(profile, aTwinPoseArray, offset, scale, distanceM);
      independentExtents[i] = extent;
      independentBehind[i] = projectionAllBehind ? 1 : 0;
      independentCrossing[i] = projectionCrossesNear ? 1 : 0;
    }
    independentEvaluated[i] = 1;
    trafficSameCarShares(distanceM, true, extent, outside ? false : projectionAllBehind, outside, sameCarSharesScratch);
    const hull = sameCarSharesScratch.hull * presence;
    const total = sameCarSharesScratch.sum * presence;
    const stateAt = row * 4;
    aTwinStateArray[stateAt] = hull;
    aTwinStateArray[stateAt + 1] = total - hull;
    aTwinStateArray[stateAt + 2] = total;
    aTwinStateArray[stateAt + 3] = row;
    independentActive[independentActiveCount] = i;
    independentActiveCount += 1;
    independentTouched[independentTouchedCount] = i;
    independentTouchedCount += 1;
    const speedMps = Math.hypot(finalMotion.vx, finalMotion.vy, finalMotion.vz);
    if (anchorValid) {
      considerPassBy(row, px, py, pz, finalMotion.vx, finalMotion.vy, finalMotion.vz);
    }
    const seed = independentAttrs.streamArcPhaseSeed[i * 4 + 3]!;
    const warmth = profile === TRAFFIC_RENDER_IDS.bus || profile === TRAFFIC_RENDER_IDS.flatbed ? 0.85 : profile === TRAFFIC_RENDER_IDS.van ? 0.35 : 0.12 * seed;
    aTwinLightArray[row * 4] = warmth;
    aTwinLightArray[row * 4 + 1] = bank;
    aTwinLightArray[row * 4 + 2] = finalMotion.thrust;
    aTwinLightArray[row * 4 + 3] = finalMotion.brake;
    if (hull <= 0) return;
    considerNearestCarLamp(px, py, pz, f0, f1, f2, scale * hull, warmth);
    const distanceSq = distanceM * distanceM;
    const slot = meshes[profile]!.count;
    const hullMatrices = matrixArrays[profile]!;
    const hullMatrixOffset = slot * 16;
    for (let element = 0; element < 16; element += 1) {
      hullMatrices[hullMatrixOffset + element] = aTwinPoseArray[offset + element]!;
    }
    hullFadeArrays[profile]![slot] = hull;
    hullDriveArrays[profile]![slot * 2] = finalMotion.thrust;
    hullDriveArrays[profile]![slot * 2 + 1] = finalMotion.brake;
    hullAppearanceArrays[profile]![slot * 2] = appearance;
    hullAppearanceArrays[profile]![slot * 2 + 1] = seed;
    const dim = trafficDistanceDim(distanceSq);
    const colourAt = slot * 3;
    const colours = colorArrays[profile]!;
    colours[colourAt] = dim * independentBodyColors[i * 3]!;
    colours[colourAt + 1] = dim * independentBodyColors[i * 3 + 1]!;
    colours[colourAt + 2] = dim * independentBodyColors[i * 3 + 2]!;
    meshes[profile]!.count += 1;
    groupActive[profile]! += 1;
    independentSlots[i] = slot;
    totalIndependentHulls += 1;
    const indTrailWeight = trailsAllowed ? trafficTrailModeBaseWeight(trailTo, 1, distanceSq) : 0;
    if (streaksUsed < streakCapacity && indTrailWeight > TRAFFIC_CPU_TRAIL_ATTRIBUTE_CUTOFF) {
      independentStreakSlots[i] = streaksUsed;
      streakDriveArray[streaksUsed * 2] = finalMotion.thrust;
      streakDriveArray[streaksUsed * 2 + 1] = finalMotion.brake;
      streakAppearanceArray[streaksUsed * 2] = appearance;
      streakAppearanceArray[streaksUsed * 2 + 1] = seed;
      streakShapeArray[streaksUsed * 2] = profile;
      streakShapeArray[streaksUsed * 2 + 1] = bank;
      const p = streaksUsed * 3;
      streakPosArray[p] = px;
      streakPosArray[p + 1] = py;
      streakPosArray[p + 2] = pz;
      const d = streaksUsed * 4;
      streakDirArray[d] = f0;
      streakDirArray[d + 1] = f1;
      streakDirArray[d + 2] = f2;
      streakDirArray[d + 3] = speedMps;
      const f4 = streaksUsed * 4;
      streakFadeArray[f4] = hull;
      streakFadeArray[f4 + 1] = scale;
      streakFadeArray[f4 + 2] = warmth;
      streakFadeArray[f4 + 3] = indTrailWeight;
      const l3 = streaksUsed * 3;
      streakLodArray[l3] = 1;
      streakLodArray[l3 + 1] = 1;
      streakLodArray[l3 + 2] = row;
      offerWingStream(permanentId,streaksUsed,distanceSq,profile,appearance,seed,aTwinPoseArray,offset);
      streaksUsed += 1;
    }
  }

  function uploadIndependentHulls(t: number, camX: number, camY: number, camZ: number): void {
    webCurveGeneration += 1;
    // Clear last frame's own rows. A row that was never written still holds its zeros, so nothing
    // stale can survive a teleport, a tier fade or a prefix recovery.
    independentTouchedCount = 0;
    for (let n = 0; n < independentActiveCount; n += 1) {
      const i = independentActive[n]!;
      const state = (cpuTwinCount + i) * 4;
      aTwinStateArray[state] = 0;
      aTwinStateArray[state + 1] = 0;
      aTwinStateArray[state + 2] = 0;
      aTwinStateArray[state + 3] = 0;
      aTwinPoseArray[(cpuTwinCount + i) * 16 + 15] = 0;
      aTwinLightArray[state] = 0;
      aTwinLightArray[state + 1] = 0;
      aTwinLightArray[state + 2] = 0;
      aTwinLightArray[state + 3] = 0;
      independentSlots[i] = -1;
      independentStreakSlots[i] = -1;
      independentEvaluated[i] = 0;
      independentTouched[independentTouchedCount] = i;
      independentTouchedCount += 1;
    }
    independentActiveCount = 0;
    const count = impostorGeometry.instanceCount - cpuTwinCount;
    if (canonicalForecast?.isolatedSourceId !== undefined) return;
    markFarWarpSegments(camX, camZ);
    const k = impostorMaterial.uniforms.uFadeK!.value as number;
    const target = impostorTransition.target;
    // Camera-local admission of the web cohort. The index lists a curve in every cell its own
    // bounding sphere touches, so the cells around the camera hold every curve within hull range.
    if (webCohortCount > 0) {
      const webs = webModel!;
      const cells = webs.reachCells;
      const base = trafficWebReachCell(webs, camX, camY, camZ);
      const cellX = base % cells[0];
      const cellY = Math.floor(base / cells[0]) % cells[1];
      const cellZ = Math.floor(base / (cells[0] * cells[1]));
      const reach = Math.ceil(HULL_DRAW_DISTANCE_M / webs.reachCellM);
      for (let iz = Math.max(0, cellZ - reach); iz <= Math.min(cells[2] - 1, cellZ + reach); iz += 1) {
        for (let iy = Math.max(0, cellY - reach); iy <= Math.min(cells[1] - 1, cellY + reach); iy += 1) {
          for (let ix = Math.max(0, cellX - reach); ix <= Math.min(cells[0] - 1, cellX + reach); ix += 1) {
            const cell = (iz * cells[1] + iy) * cells[0] + ix;
            const end = webs.reachStart[cell + 1]!;
            for (let slot = webs.reachStart[cell]!; slot < end; slot += 1) {
              const curve = webs.reachItems[slot]!;
              if (webCurveStamp[curve] === webCurveGeneration) continue;
              webCurveStamp[curve] = webCurveGeneration;
              const row = curve * 4;
              const limit = HULL_DRAW_DISTANCE_M + webs.centreRadius[row + 3]!;
              const dx = webs.centreRadius[row]! - camX;
              const dy = webs.centreRadius[row + 1]! - camY;
              const dz = webs.centreRadius[row + 2]! - camZ;
              if (dx * dx + dy * dy + dz * dz > limit * limit) continue;
              const last = webCarStart[curve + 1]!;
              for (let entry = webCarStart[curve]!; entry < last; entry += 1) {
                const i = webCarRows[entry]!;
                if (i >= count) continue;
                const presence = impostorFromAlphaArray[cpuTwinCount + i]! * (1 - k) + (impostorRowPresent(i, webCohortCount, target) ? k : 0);
                if (presence <= 0) continue;
                uploadIndependentHull(i, t, camX, camY, camZ, presence);
              }
            }
          }
        }
      }
    }
    interaction.forEachActive((id) => {
      const i = id - cpuTwinCount;
      if (i < 0 || i >= count || independentEvaluated[i] === 1) return;
      const presence = impostorFromAlphaArray[id]! * (1 - k) + (impostorRowPresent(i, webCohortCount, target) ? k : 0);
      uploadIndependentHull(i, t, camX, camY, camZ, presence);
    });
    for (let i = webCohortCount; i < count; i += 1) {
      if (independentEvaluated[i] === 1) continue;
      const path = independentAttrs.streamArcPhaseSeed[i * 4]!;
      const presence = impostorFromAlphaArray[cpuTwinCount + i]! * (1 - k) + (impostorRowPresent(i, webCohortCount, target) ? k : 0);
      if (presence <= 0) continue;
      if (path < IMPOSTOR_PATHS.length) {
        // Altitude prefilter, exact. With canonical evasion, consider() does nothing, and a source
        // that is not a participant returns at the distance test in uploadIndependentHull. Such a
        // source is beyond the hull distance for every pose, so the pose need not be evaluated.
        if (canonicalEvasion !== null && !interaction.has(cpuTwinCount + i) && canyonAltitudeFar(i, camY)) continue;
        // Prefilter, exact: the arc below is approximate to about 1e-9 samples, so the segments at
        // seg - 1 .. seg + 1 hold the exact warp point. Near the seam of the loop, the exact test runs.
        const approxArc = independentAttrs.streamArcPhaseSeed[i * 4 + 1]! * CANYON_LOOP_LENGTH_M
          + IMPOSTOR_PATHS[path]![2]! * independentAttrs.flow[i * 4 + 1]! * t;
        const approxWrapped = approxArc - Math.floor(approxArc / CANYON_LOOP_LENGTH_M) * CANYON_LOOP_LENGTH_M;
        const seg = Math.floor(approxWrapped / STREAM_PATH_STEP_M);
        if (seg >= 2 && seg <= STREAM_PATH_SAMPLES - 3) {
          if (warpSegmentFar[seg - 1] === 1 && warpSegmentFar[seg] === 1 && warpSegmentFar[seg + 1] === 1) continue;
        }
        // Clearance changes only Y. This horizontal bound includes every canyon lane.
        const arc = independentAttrs.streamArcPhaseSeed[i * 4 + 1]! * CANYON_LOOP_LENGTH_M
          + IMPOSTOR_PATHS[path]![2]! * independentAttrs.flow[i * 4 + 1]! * t;
        const wrapped = ((arc % CANYON_LOOP_LENGTH_M) + CANYON_LOOP_LENGTH_M) % CANYON_LOOP_LENGTH_M;
        sampleWarpRow(model.table, wrapped / STREAM_PATH_STEP_M, independentWarp);
        const warpX = independentWarp.x - camX;
        const warpZ = independentWarp.z - camZ;
        const warpLimit = HULL_DRAW_DISTANCE_M + STREAM_CORRIDOR_HALF_M + 1;
        if (warpX * warpX + warpZ * warpZ > warpLimit * warpLimit) continue;
      }
      uploadIndependentHull(i, t, camX, camY, camZ, presence);
    }
  }
  let totalIndependentHulls = 0;

  function independentEvidence(id: number): TrafficCarEvidence | null {
    const i = id - cpuTwinCount;
    if (i < 0 || i >= independentCapacity || !independentEvaluated[i]) return null;
    const offset = id * 16;
    const slot = independentSlots[i]!;
    const profile = Math.floor(independentAttrs.appearance[i]!);
    if (independentProjectionPending[i] === 1) {
      const scale = (independentAttrs.appearance[i]! - profile) * 8;
      // An outside envelope always has a bound view, so distance is unused here.
      independentExtents[i] = projectedHullExtent(profile, aTwinPoseArray, offset, scale, 0, evidenceProjectionFrame);
      independentBehind[i] = projectionAllBehind ? 1 : 0;
      independentCrossing[i] = projectionCrossesNear ? 1 : 0;
      independentProjectionPending[i] = 0;
    }
    const hull = aTwinStateArray[id * 4]!, twin = aTwinStateArray[id * 4 + 1]!, total = aTwinStateArray[id * 4 + 2]!;
    const matrix = Array.from(aTwinPoseArray.subarray(offset, offset + 16));
    const path = independentAttrs.streamArcPhaseSeed[i * 4]!;
    const web = path === IMPOSTOR_WEB_PATH
      ? webModel!.curves[Math.round(independentAttrs.route[i * 4]!)]! : null;
    const ring = web === null && path >= IMPOSTOR_PATHS.length
      ? IMPOSTOR_RINGS[path - IMPOSTOR_PATHS.length]! : null;
    const direction = web !== null ? independentAttrs.route[i * 4 + 2]!
      : ring === null ? IMPOSTOR_PATHS[path]![2]! : ring[2]!;
    const loopLengthM = web !== null ? web.lengthM
      : ring === null ? CANYON_LOOP_LENGTH_M : TAU * ring[0]!;
    return {
      carId: id, admissionPhase: total > 0 ? 'initial' : 'inactive', presentationPhaseOffsetM: 0,
      admissionBlockedReason: null, admissionEntryWitness: null, admissionCandidateCount: 0,
      admissionRetryAtS: null, prospectiveVisibility: hull, envelopeOutside: independentOutside[i] === 1,
      envelopeRadiusM: 0, sourceSignedSpeedMps: direction * independentAttrs.flow[i * 4 + 1]!,
      poseTimeS: currentSourceTimeS, poseEvaluated: true, prospectiveHullMatrix: matrix,
      drawn: slot >= 0, requested: impostorRowPresent(i, webCohortCount, impostorTransition.target), admitted: total > 0,
      hullMeshName: slot >= 0 ? meshes[profile]!.name : null, hullSlot: slot, streakSlot: independentStreakSlots[i]!,
      position: [matrix[12]!, matrix[13]!, matrix[14]!], physicalScale: (independentAttrs.appearance[i]! - profile) * 8,
      profileIndex: profile, visibility: hull, lampFade: total, sourceStream: independentAttrs.streamArcPhaseSeed[i * 4]!,
      sourceOriginM: independentAttrs.streamArcPhaseSeed[i * 4 + 1]! * loopLengthM,
      sourceTimeS: currentSourceTimeS, projectedExtentCssPx: independentExtents[i]!,
      allBehindNear: independentBehind[i] === 1, nearCrossing: independentCrossing[i] === 1,
      projectionMode: cameraFrameBound ? 'view-frame' : 'sphere-compatibility', trailMode: trailTo, trailModeWeight: independentStreakSlots[i]! >= 0 ? streakFadeArray[independentStreakSlots[i]! * 4 + 3]! : 0,
      motion: readMotionEvidence(id),
      cpu: { twinSlot: id, hullShare: hull, twinShare: twin, totalShare: total,
        uploadGeneration: currentPoseGeneration, twinPose: matrix, twinState: [hull, twin, total, id] },
    };
  }

  function carEvidence(permanentID: number): TrafficCarEvidence | null {
    if (!Number.isInteger(permanentID) || permanentID < 0) return null;
    if (permanentID >= cpuTwinCount) return independentEvidence(permanentID);
    const isolatedId = canonicalForecast?.isolatedSourceId;
    const req = isolatedId === undefined ? permanentID < requestedPrefix : permanentID === isolatedId;
    const adm = admitted[permanentID] === 1;
    const archetype = renderArchetype[permanentID]!;
    if (poseGeneration[permanentID] === currentPoseGeneration && currentPoseGeneration > 0
      && evidenceProjectionPending[permanentID] === 1) {
      materializeCpuProjectionEvidence(permanentID);
    }
    const hSlot = carArchetypeSlot[permanentID]!;
    const sSlot = carStreakSlot[permanentID]!;
    const meshName = hSlot >= 0 ? meshes[archetype]!.name : null;
    let pos: readonly [number, number, number];
    if (hSlot >= 0) {
      const offset = hSlot * 16;
      const m = matrixArrays[archetype]!;
      pos = [m[offset + 12]!, m[offset + 13]!, m[offset + 14]!];
    } else {
      pos = [evidencePx[permanentID]!, evidencePy[permanentID]!, evidencePz[permanentID]!];
    }
    const id = permanentID;
    const stateOffset = id * 4;
    const hShare = aTwinStateArray[stateOffset]!;
    const tShare = aTwinStateArray[stateOffset + 1]!;
    const totalShare = aTwinStateArray[stateOffset + 2]!;
    const twinPose = poseGeneration[id] === currentPoseGeneration && currentPoseGeneration > 0
      ? Array.from(aTwinPoseArray.subarray(id * 16, id * 16 + 16)) : null;
    const twinState = [hShare, tShare, totalShare, id];
    const cpuTwinEvidence: TrafficCpuTwinEvidence = {
      twinSlot: id,
      hullShare: hShare,
      twinShare: tShare,
      totalShare: totalShare,
      uploadGeneration: impostorGeometry.userData.uploadGeneration,
      twinPose,
      twinState,
    };
    return {
      carId: permanentID,
      admissionPhase: isolatedId !== undefined && id !== isolatedId ? 'inactive'
        : adm ? (entryWitness[id] !== null ? 'route-entry' : 'initial')
        : entryBlocked[id] !== null ? 'blocked' : entryWitness[id] !== null || id < initialPrefix ? 'retired' : 'inactive',
      presentationPhaseOffsetM: entryPhaseOffset[id]!,
      admissionBlockedReason: entryBlocked[id]!,
      admissionEntryWitness: entryWitness[id]!,
      admissionCandidateCount: entryCandidateCount[id]!,
      admissionRetryAtS: Number.isFinite(entryRetryAt[id]!) ? entryRetryAt[id]! : null,
      prospectiveVisibility: poseGeneration[id] === currentPoseGeneration && currentPoseGeneration > 0 ? prospectivePresence[id]! : null,
      envelopeOutside: poseGeneration[id] === currentPoseGeneration && currentPoseGeneration > 0 ? envelopeHidden[id] === 1 : null,
      envelopeRadiusM: envelopeRadius[id]!,
      sourceSignedSpeedMps: sourceSignedSpeed[id]!,
      poseTimeS: Number.isNaN(poseTime[id]!) ? null : poseTime[id]!,
      poseEvaluated: poseGeneration[id] === currentPoseGeneration && currentPoseGeneration > 0,
      prospectiveHullMatrix: poseGeneration[id] === currentPoseGeneration && currentPoseGeneration > 0
        ? Array.from(evidenceHullMatrix.subarray(id * 16, id * 16 + 16)) : null,
      drawn: hSlot >= 0,
      requested: req,
      admitted: adm,
      hullMeshName: meshName,
      hullSlot: hSlot,
      streakSlot: sSlot,
      position: pos,
      physicalScale: sizeScale[permanentID]!,
      profileIndex: archetype,
      visibility: evidenceVisibility[permanentID]!,
      lampFade: evidenceLampFade[permanentID]!,
      sourceStream: evidenceStream[permanentID]!,
      sourceOriginM: evidenceOriginM[permanentID]!,
      sourceTimeS: currentSourceTimeS,
      projectedExtentCssPx: evidenceExtentCss[id]!,
      allBehindNear: evidenceAllBehind[id] === 1,
      nearCrossing: evidenceCrossesNear[id] === 1,
      projectionMode: cameraFrameBound ? 'view-frame' : 'sphere-compatibility',
      trailMode: admittedTrailPolicy[id]!,
      trailModeWeight: sSlot >= 0 ? streakFadeArray[sSlot * 4 + 3]! : 0,
      motion: readMotionEvidence(id),
      cpu: cpuTwinEvidence,
    };
  }

  function dispose(): void {
    for (let archetype = 0; archetype < RENDER_ARCHETYPES; archetype += 1) {
      meshes[archetype].dispose();
      geometries[archetype].dispose();
    }
    streakGeometry.dispose();
    carMaterial.dispose();
    streakMaterial.dispose();
    if (twinRing !== null) {
      // Three frees only attached attributes when the geometry sends its dispose event.
      for (let slotIndex = 0; slotIndex < twinRing.length; slotIndex += 1) {
        const slot = twinRing[slotIndex]!;
        impostorGeometry.setAttribute(`_twinRingPose_${slotIndex}`, slot.pose);
        impostorGeometry.setAttribute(`_twinRingState_${slotIndex}`, slot.state);
        impostorGeometry.setAttribute(`_twinRingLight_${slotIndex}`, slot.light);
      }
    }
    impostorGeometry.dispose();
    impostorMaterial.dispose();
    pathTexture.dispose();
    webTexture.dispose();
  }

  setQuality(options.quality);

  return {
    objects,
    update,
    setQuality,
    setTrailsAllowed,
    setImpostorCount,
    setPixelAngle,
    setCameraFrame,
    setAnchor,
    setPlayerMotion,
    setEvasion,
    stats,
    interactionStats: () => interaction.stats(),
    nearestPassBy,
    carEvidence,
    dispose,
  };
}
