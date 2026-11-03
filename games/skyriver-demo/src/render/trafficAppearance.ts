import { TRAFFIC_VEHICLE_IDS, TRAFFIC_RENDER_IDS, vehicleDefinition } from './vehicles/vehicleCatalog';
import type { VehiclePoint } from './vehicles/vehicleTypes';
import { VEHICLE_PAINTS, VEHICLE_PALETTE_GLSL } from './vehicles/vehicleFinish';
import { TRAFFIC_PROJECTION_GLSL } from './trafficProjection';
import type { TrafficQuality, TrafficTrailMode } from './trafficTypes';

/** Lamp dimensions in hull-local metres. Forward is +Z. This module needs no GL. */
export interface TrafficLampProfile {
  readonly kind: 'pair' | 'bar';
  /** Pair patch centres are +/- centreXM. A bar has one patch at x = 0. */
  readonly centreXM: number;
  readonly yM: number;
  readonly zM: number;
  /** Width of each source patch. */
  readonly widthM: number;
  readonly heightM: number;
  readonly strips: readonly { readonly offsetYM: number; readonly heightM: number }[];
}

export interface TrafficAppearanceProfile {
  readonly name: 'cab' | 'interceptor' | 'commuter' | 'van' | 'bus' | 'flatbed';
  readonly front: TrafficLampProfile;
  readonly rear: TrafficLampProfile;
}

export const TRAFFIC_APPEARANCE_PROFILES: readonly TrafficAppearanceProfile[] = Object.freeze(
  TRAFFIC_VEHICLE_IDS.map(id => {
    const definition = vehicleDefinition(id);
    return Object.freeze({ name: id, front: definition.lamps.front, rear: definition.lamps.rear });
  }),
);

/** Stable render routes. The simulation keeps its three archetypes. */
const PRIMARY_TRAFFIC_PROFILES = [TRAFFIC_RENDER_IDS.cab, TRAFFIC_RENDER_IDS.interceptor, TRAFFIC_RENDER_IDS.commuter] as const;
const VARIANT_TRAFFIC_PROFILES = [TRAFFIC_RENDER_IDS.van, TRAFFIC_RENDER_IDS.commuter, TRAFFIC_RENDER_IDS.bus] as const;

export function trafficRenderProfile(archetype: number, variant: boolean, freight: boolean): number {
  if (!Number.isInteger(archetype) || archetype < 0 || archetype >= PRIMARY_TRAFFIC_PROFILES.length) {
    throw new Error('SKYRIVER_TRAFFIC_ARCHETYPE_OUT_OF_RANGE');
  }
  return freight ? TRAFFIC_RENDER_IDS.flatbed : (variant ? VARIANT_TRAFFIC_PROFILES : PRIMARY_TRAFFIC_PROFILES)[archetype]!;
}

export const IMPOSTORS_HIGH = 20000;
export const IMPOSTORS_MEDIUM = 10000;
export const IMPOSTORS_LOW = 2000;
export const TRAFFIC_QUALITY_SETTINGS: {
  readonly high: TrafficQuality;
  readonly medium: TrafficQuality;
  readonly low: TrafficQuality;
} = Object.freeze({
  high: Object.freeze({ carCount: 2400, thrusterBudget: 2400, trails: 'all' as const, impostors: IMPOSTORS_HIGH }),
  medium: Object.freeze({ carCount: 1200, thrusterBudget: 1200, trails: 'streams' as const, impostors: IMPOSTORS_MEDIUM }),
  low: Object.freeze({ carCount: 600, thrusterBudget: 600, trails: 'near' as const, impostors: IMPOSTORS_LOW }),
});

/** Renderer values for traffic appearance. Keep GL-free models and shaders on this source. */
export const TRAFFIC_DISTANCE_DIM_RANGE_M = 900;
export const TRAFFIC_DISTANCE_DIM_FLOOR = 0.42;
export const TRAFFIC_DISTANCE_DIM_INV_RANGE_SQ = 1 / (TRAFFIC_DISTANCE_DIM_RANGE_M * TRAFFIC_DISTANCE_DIM_RANGE_M);
export const TRAFFIC_THIN_FAR_BAND_M = Object.freeze([900, 1150] as const);
export const TRAFFIC_CPU_LAMP_PICKUP_BAND_M = Object.freeze([140, 300] as const);
export const TRAFFIC_CPU_TRAIL_PICKUP_BAND_M = Object.freeze([30, 90] as const);
export const TRAFFIC_TRAIL_NEAR_FADE_BAND_M = Object.freeze([500, 700] as const);
/** Far trails taper before the hull handover band. The end matches the rendered cutoff. */
export const TRAFFIC_TRAIL_FAR_FADE_BAND_M = Object.freeze([700, 1300] as const);
export const TRAFFIC_TRAIL_FAR_FADE_END_LENGTH_SCALE = 0.02;
export const TRAFFIC_TRAIL_SECONDS = 0.45;
export const TRAFFIC_TRAIL_MAX_M = 60;
export const TRAFFIC_TRAIL_ALPHA = 0.25;
export const TRAIL_MAX_CAR_LENGTHS = 2;
export const TRAFFIC_TRAIL_END_WIDTH_SHARE = 0.3;
export const TRAFFIC_TRAIL_START_RADIUS_M = 0.6;
export const TRAFFIC_TRAIL_START_CSS_PIXEL_SCALE = 1.6;
export const TRAFFIC_TRAIL_SCREEN_CAP_REFINEMENTS = 2;
export const TRAFFIC_DIRECTION_PITCH_CLAMP = 0.35;
export const TRAFFIC_HULL_FADE_RAMP_END = 0.45;
export const TRAFFIC_TRAIL_END_ON_BAND = Object.freeze([0.72, 0.90] as const);
export const TRAFFIC_TRAIL_END_FADE_EXPONENT = 1.4;
export const TRAFFIC_TRAIL_HEAD_FADE_EXPONENT = 0.7;
export const TRAFFIC_TRAIL_TAIL_FADE_EXPONENT = 1.2;
export const TRAFFIC_TRAIL_WARM_FACING_BAND = Object.freeze([-0.2, 0.4] as const);
export const TRAFFIC_CPU_TRAIL_ATTRIBUTE_CUTOFF = 0.001;
export const TRAFFIC_GPU_IMPOSTOR_INTENSITY_CUTOFF = 0;
export const IMPOSTOR_INTENSITY = 1.7;
export const TRAFFIC_GPU_SEED_BRIGHTNESS_BASE = 0.55;
export const TRAFFIC_GPU_SEED_BRIGHTNESS_SPAN = 0.6;
export const TRAFFIC_GPU_SEED_BRIGHTNESS_MULTIPLIER = 29.7;
export const TRAFFIC_FOG_PENETRATION = 0.2;

export const TRAFFIC_HULL_PRIMARY_LAMP_GAIN = 0.9;
export const TRAFFIC_REAR_RUNNING_GAIN = 0.32;
export const TRAFFIC_REAR_BRAKE_GAIN = 1.35;
export const TRAFFIC_HULL_HEADLIGHT_RGB = Object.freeze([2.0, 2.15, 2.3] as const);
export const TRAFFIC_HULL_TAILLIGHT_RGB = Object.freeze([4.0, 0.3, 0.2] as const);
export const TRAFFIC_HULL_SIGN_RGB = Object.freeze([1.0, 0.72, 0.2] as const);
export const TRAFFIC_STREAK_HEAD_WHITE_RGB = Object.freeze([1.0, 0.97, 0.93] as const);
export const TRAFFIC_STREAK_HEAD_WARM_RGB = Object.freeze([1.0, 0.62, 0.22] as const);
export const TRAFFIC_STREAK_TAIL_RGB = Object.freeze([1.0, 0.07, 0.045] as const);
export const TRAFFIC_STREAK_TRAIL_WARM_RGB = Object.freeze([1.0, 0.86, 0.66] as const);

export const TRAFFIC_LAMP_KERNEL_LIMIT = 1;
export const TRAFFIC_LAMP_KERNEL_QUADRATIC_NUMERATOR = 2;
export const TRAFFIC_LAMP_KERNEL_QUADRATIC_DENOMINATOR = 3;
export const TRAFFIC_LAMP_KERNEL_QUARTIC_COEFFICIENT = 0.2;
export const TRAFFIC_LAMP_KERNEL_CORE_SCALE = 2.5;
export const TRAFFIC_LAMP_KERNEL_CORE_SHARE = 0.4;
export const TRAFFIC_LAMP_KERNEL_CORE_WHITE_MIX = 0.5;
export const TRAFFIC_LAMP_KERNEL_MIN_PIXEL_SIZE = 1e-5;
export const TRAFFIC_LAMP_FRUSTUM_MARGIN_CSS_PX = 3;
export const TRAFFIC_LAMP_PHYSICAL_RADIUS_CEILING_SCALE = 1e8;
export const TRAFFIC_LAMP_STREAK_BODY_EXPONENT = 1.6;
export const TRAFFIC_LAMP_KERNEL_CENTER_EPSILON = 1e-5;

export const TRAFFIC_LAMP_MIN_DIAMETER_PX = 1.3;
export const TRAFFIC_LAMP_FLOOR_BLEND_SHARE = 0.2;
export const TRAFFIC_LAMP_FLOOR_MIN_GAIN = 0.8;
export const TRAFFIC_LAMP_HEAD_FACING_BAND = Object.freeze([0.1, 0.7] as const);
export const TRAFFIC_LAMP_TAIL_FACING_BAND = Object.freeze([-0.85, 0.3] as const);

export function trafficAppearanceSmoothstep(edge0: number, edge1: number, value: number): number {
  const t = Math.min(1, Math.max(0, (value - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

export function trafficDistanceDim(distanceSq: number): number {
  return 1 - (1 - TRAFFIC_DISTANCE_DIM_FLOOR) * Math.min(1, distanceSq * TRAFFIC_DISTANCE_DIM_INV_RANGE_SQ);
}

export function trafficThinFarAlpha(distanceSq: number, thinFar: boolean): number {
  if (!thinFar) return 1;
  const startSq = TRAFFIC_THIN_FAR_BAND_M[0] * TRAFFIC_THIN_FAR_BAND_M[0];
  const endSq = TRAFFIC_THIN_FAR_BAND_M[1] * TRAFFIC_THIN_FAR_BAND_M[1];
  return 1 - trafficAppearanceSmoothstep(startSq, endSq, distanceSq);
}

export function trafficCpuTierProgress(timeS: number, changeTimeS: number, durationS: number): number {
  return Math.min(1, Math.max(0, (timeS - changeTimeS) / durationS));
}

/** Exponential trail-length taper. It reaches a small tail length at the end of the hull band. */
export function trafficTrailFarFade(distanceM: number): number {
  const [startM, endM] = TRAFFIC_TRAIL_FAR_FADE_BAND_M;
  if (distanceM <= startM) return 1;
  if (distanceM >= endM) return TRAFFIC_TRAIL_FAR_FADE_END_LENGTH_SCALE;
  const linear = (distanceM - startM) / (endM - startM);
  const progress = linear * linear * (3 - 2 * linear);
  return Math.exp(Math.log(TRAFFIC_TRAIL_FAR_FADE_END_LENGTH_SCALE) * progress);
}

/** Reduce trail intensity when the camera sees the car from behind. */
export function trafficTrailViewGain(facing: number): number {
  return 1 - trafficAppearanceSmoothstep(TRAFFIC_TRAIL_END_ON_BAND[0], TRAFFIC_TRAIL_END_ON_BAND[1], -facing);
}

export function trafficCpuTierFade(
  carIndex: number,
  fromCount: number,
  targetCount: number,
  progress: number,
  fromAlphaSnapshot?: ArrayLike<number>,
): number {
  const k = Math.min(1, Math.max(0, progress));
  if (fromAlphaSnapshot) {
    const from = Math.min(1, Math.max(0, fromAlphaSnapshot[carIndex] ?? 0));
    const target = carIndex < targetCount ? 1 : 0;
    return from * (1 - k) + target * k;
  }
  if (fromCount < 0 || carIndex < Math.min(fromCount, targetCount)) return 1;
  return targetCount > fromCount ? k : 1 - k;
}

export type TrafficTrailModeWeights = readonly [all: number, streams: number, near: number];

/** One-hot coefficients for the three trail modes. */
export function trafficTrailModeWeights(mode: TrafficTrailMode): TrafficTrailModeWeights {
  if (mode === 'all') return [1, 0, 0];
  if (mode === 'streams') return [0, 1, 0];
  return [0, 0, 1];
}

/** Applies captured mode coefficients to the current class and distance response. */
export function trafficTrailWeightFromModeWeights(
  weights: ArrayLike<number>,
  trailClass: number,
  distanceSq: number,
): number {
  const startM = TRAFFIC_TRAIL_NEAR_FADE_BAND_M[0];
  const endM = TRAFFIC_TRAIL_NEAR_FADE_BAND_M[1];
  const nearWeight = 1 - trafficAppearanceSmoothstep(startM * startM, endM * endM, distanceSq);
  return (weights[0] ?? 0) + (trailClass === 1 ? (weights[1] ?? 0) : 0) + (weights[2] ?? 0) * nearWeight;
}

export function trafficTrailModeBaseWeight(mode: TrafficTrailMode, trailClass: number, distanceSq: number): number {
  if (mode === 'all') return 1;
  if (mode === 'streams') return trailClass === 1 ? 1 : 0;
  const startM = TRAFFIC_TRAIL_NEAR_FADE_BAND_M[0];
  const endM = TRAFFIC_TRAIL_NEAR_FADE_BAND_M[1];
  return 1 - trafficAppearanceSmoothstep(startM * startM, endM * endM, distanceSq);
}

export function trafficTrailModeProgress(elapsedS: number, durationS: number): number {
  return trafficAppearanceSmoothstep(0, durationS, elapsedS);
}

export function trafficTrailModeFade(
  fromMode: TrafficTrailMode,
  targetMode: TrafficTrailMode,
  trailClass: number,
  distanceSq: number,
  progress: number,
  enabled: boolean,
  fromModeWeights?: ArrayLike<number>,
): number {
  if (!enabled) return 0;
  const target = trafficTrailModeBaseWeight(targetMode, trailClass, distanceSq);
  if (fromMode === targetMode && !fromModeWeights) return target;
  const source = fromModeWeights
    ? trafficTrailWeightFromModeWeights(fromModeWeights, trailClass, distanceSq)
    : trafficTrailModeBaseWeight(fromMode, trailClass, distanceSq);
  const boundedProgress = Math.min(1, Math.max(0, progress));
  return source * (1 - boundedProgress) + target * boundedProgress;
}

/** Shared facing gain for CPU and GPU lamps. The tail band reads the opposite direction. */
export function trafficLampFacingGain(facing: number, head: boolean): number {
  return head
    ? trafficAppearanceSmoothstep(TRAFFIC_LAMP_HEAD_FACING_BAND[0], TRAFFIC_LAMP_HEAD_FACING_BAND[1], facing)
    : trafficAppearanceSmoothstep(TRAFFIC_LAMP_TAIL_FACING_BAND[0], TRAFFIC_LAMP_TAIL_FACING_BAND[1], -facing);
}

/** Store type + scale / 8. Scale must be in [1, 6]. Fractions stay clear of integers. */
export function packTrafficAppearance(type: number, scale: number): number {
  if (!Number.isInteger(type) || type < 0 || type >= TRAFFIC_APPEARANCE_PROFILES.length || !Number.isFinite(scale) || scale < 1 || scale > 6) {
    throw new Error('SKYRIVER_TRAFFIC_APPEARANCE_INVALID');
  }
  return Math.fround(type + scale / 8);
}

/** Decode the uploaded Float32 scalar. Valid storage is [0.125, 5.75]. */
export function unpackTrafficAppearance(packed: number): { type: number; scale: number } {
  const type = Math.floor(packed);
  const scale = (packed - type) * 8;
  packTrafficAppearance(type, scale);
  return { type, scale };
}

/** One identity comes from the uploaded type and physical scale. */
export interface TrafficIndividuality {
  readonly bodyRgb: readonly [number, number, number];
  readonly trimRgb: readonly [number, number, number];
  readonly runningRgb: readonly [number, number, number];
  readonly silhouette: readonly [number, number, number];
  readonly marking: number;
  readonly special: number;
  readonly strobePhase: number;
  readonly lightPattern: number;
  readonly underglow: boolean;
}

const TRAFFIC_HUE_FAMILIES = [0.015, 0.075, 0.145, 0.34, 0.49, 0.59, 0.72, 0.88] as const;
const identityFract = (value: number): number => value - Math.floor(value);

function trafficIdentityChannel(packed: number, channel: number, identitySeed: number): number {
  const entropy = Math.min(16777215, Math.floor(identitySeed * 16777216));
  const low = entropy % 4096;
  const high = Math.floor(entropy / 4096);
  const seed = (Math.floor(identityFract(packed) * 1048576) + Math.floor(packed) * 997) % 4093;
  const mixed = (seed * (37 + channel * 2) + low * (71 + channel * 4)
    + high * (101 + channel * 6) + channel * 251) % 4093;
  return ((mixed * (97 + channel * 2) + channel * 199) % 4093) / 4093;
}

function trafficIdentityHsv(hue: number, saturation: number, value: number): readonly [number, number, number] {
  const component = (offset: number): number => value * (1 - saturation
    + saturation * Math.min(1, Math.max(0, Math.abs(identityFract(hue + offset) * 6 - 3) - 1)));
  return [component(0), component(2 / 3), component(1 / 3)];
}

/** Decode the Float32 appearance and seed used by the hull and its lamp twin. */
export function trafficIndividuality(packedAppearance: number, identitySeed = 0): TrafficIndividuality {
  const packed = Math.fround(packedAppearance);
  unpackTrafficAppearance(packed);
  const channel = (index: number): number => trafficIdentityChannel(packed, index, Math.fround(identitySeed));
  const family = Math.floor(channel(1) * TRAFFIC_HUE_FAMILIES.length);
  const hue = identityFract(TRAFFIC_HUE_FAMILIES[family]! + (channel(2) - 0.5) * 0.065);
  const special = channel(9) > 0.965 ? 1 + Math.floor(channel(10) * 3) : 0;
  const paintFamily = Math.floor(packed) === TRAFFIC_RENDER_IDS.cab ? 7
    : special === 1 ? 3 : special === 2 ? 5 : special === 3 ? 4
    : Math.floor(channel(1) * (VEHICLE_PAINTS.length - 1));
  const paint = VEHICLE_PAINTS[paintFamily]!.rgb;
  const paintValue = .82 + channel(4) * .30;
  const paintHue = special === 2 ? 0.125 : special === 3 ? 0.87 : hue;
  return {
    bodyRgb: [paint[0] * paintValue, paint[1] * paintValue, paint[2] * paintValue],
    trimRgb: trafficIdentityHsv(identityFract(paintHue + 0.08 + channel(5) * 0.38), 0.38 + channel(6) * 0.5, 0.8 + channel(7) * 0.5),
    runningRgb: trafficIdentityHsv(identityFract(hue + 0.17 + channel(8) * 0.55), 0.7, 1),
    silhouette: [0.8 + channel(11) * 0.2, 0.78 + channel(12) * 0.22, 0.86 + channel(13) * 0.14],
    marking: Math.floor(channel(14) * 4),
    special,
    strobePhase: channel(15),
    lightPattern: Math.floor(channel(16) * 3),
    underglow: channel(17) > 0.72,
  };
}

/** Apply the hull's identity deformation to a non-lamp anchor without allocating. */
export function writeTrafficIdentityPoint(packed: number, identitySeed: number, point: VehiclePoint, out: Float64Array, offset = 0, cabin = false): void {
  const type = Math.floor(packed), profile = TRAFFIC_APPEARANCE_PROFILES[type]!;
  const end = point[2] > 0 ? profile.front.zM : -profile.rear.zM;
  const interior = cabin ? 1
    : 1 - trafficAppearanceSmoothstep(.55, .92, Math.abs(point[2]) / end);
  out[offset] = point[0] * (1 + (.8 + trafficIdentityChannel(packed, 11, identitySeed) * .2 - 1) * interior);
  out[offset + 1] = point[1] * (1 + (.78 + trafficIdentityChannel(packed, 12, identitySeed) * .22 - 1) * interior);
  out[offset + 2] = point[2] * (1 + (.86 + trafficIdentityChannel(packed, 13, identitySeed) * .14 - 1) * interior);
}

/** Shared local anchor lookup for near effect shaders. */
export const TRAFFIC_VEHICLE_ANCHORS_GLSL = /* glsl */ `
vec3 trafficVehicleAnchor(float type, float side, bool wing) {
${TRAFFIC_VEHICLE_IDS.map((id, i) => {
  const anchors = vehicleDefinition(id).anchors;
  const vector = (p: VehiclePoint) => `vec3(${p.map(v => v.toFixed(9)).join(', ')})`;
  return `  if(type<${(i + .5).toFixed(1)}) { if(wing) return side<0.0?${vector(anchors.wingTips[0])}:${vector(anchors.wingTips[1])}; return side<0.0?${vector(anchors.rearRoots[0])}:${vector(anchors.rearRoots[1])}; }`;
}).join('\n')}
  return vec3(0.0);
}
`;

/** Keep lamp luminance constant while its running colour and phase change. */
export function trafficIdentityLampColor(packed: number, original: readonly [number, number, number], timeS = 0, identitySeed = 0): readonly [number, number, number] {
  const identity = trafficIndividuality(packed, identitySeed);
  const beat = identityFract(timeS * (0.65 + identity.lightPattern * 0.45) + identity.strobePhase);
  const pulse = identity.lightPattern === 0 ? 1 : 0.55 + 0.75 * (1 - trafficAppearanceSmoothstep(0.04, 0.16, beat));
  const share = 0.2 * pulse;
  const mixed = original.map((value, i) => value * (1 - share) + identity.runningRgb[i]! * share);
  const luma = (values: readonly number[]): number => values[0]! * 0.2126 + values[1]! * 0.7152 + values[2]! * 0.0722;
  const gain = luma(original) / Math.max(luma(mixed), 0.0001);
  return [mixed[0]! * gain, mixed[1]! * gain, mixed[2]! * gain];
}

/** Use this identity in every hull shader. The lamp kernel keeps its physical source. */
export const TRAFFIC_IDENTITY_GLSL = /* glsl */ `
float trafficIdentityChannel(vec2 packed, float channel) {
  float entropy = min(16777215.0, floor(packed.y * 16777216.0));
  float low = mod(entropy, 4096.0);
  float high = floor(entropy / 4096.0);
  float seed = mod(floor(fract(packed.x) * 1048576.0) + floor(packed.x) * 997.0, 4093.0);
  float mixed = mod(seed * (37.0 + channel * 2.0) + low * (71.0 + channel * 4.0)
    + high * (101.0 + channel * 6.0) + channel * 251.0, 4093.0);
  return mod(mixed * (97.0 + channel * 2.0) + channel * 199.0, 4093.0) / 4093.0;
}
vec3 trafficIdentityHsv(float hue, float saturation, float value) {
  vec3 wave = clamp(abs(fract(vec3(hue) + vec3(0.0, 2.0 / 3.0, 1.0 / 3.0)) * 6.0 - 3.0) - 1.0, 0.0, 1.0);
  return value * mix(vec3(1.0), wave, saturation);
}
float trafficIdentityHue(vec2 packed) {
  float family = floor(trafficIdentityChannel(packed, 1.0) * 8.0);
  float hue = 0.015;
${TRAFFIC_HUE_FAMILIES.map((hue, i) => `  if (family > ${(i - 0.5).toFixed(1)}) hue = ${hue.toFixed(3)};`).join('\n')}
  return fract(hue + (trafficIdentityChannel(packed, 2.0) - 0.5) * 0.065);
}
float trafficIdentitySpecial(vec2 packed) {
  return trafficIdentityChannel(packed, 9.0) > 0.965 ? 1.0 + floor(trafficIdentityChannel(packed, 10.0) * 3.0) : 0.0;
}
${VEHICLE_PALETTE_GLSL}
vec3 trafficIdentityBody(vec2 packed) {
  float special = trafficIdentitySpecial(packed);
  float family = floor(packed.x) == ${TRAFFIC_RENDER_IDS.cab.toFixed(1)} ? ${(VEHICLE_PAINTS.length-1).toFixed(1)}
    : special == 1.0 ? 3.0 : special == 2.0 ? 5.0 : special == 3.0 ? 4.0
    : floor(trafficIdentityChannel(packed, 1.0) * ${(VEHICLE_PAINTS.length - 1).toFixed(1)});
  float value = .82 + trafficIdentityChannel(packed, 4.0) * .30;
  return vehiclePaintPalette(family) * value;
}
vec3 trafficIdentityTrim(vec2 packed) {
  float special = trafficIdentitySpecial(packed);
  float hue = special == 2.0 ? 0.125 : special == 3.0 ? 0.87 : trafficIdentityHue(packed);
  return trafficIdentityHsv(fract(hue + 0.08 + trafficIdentityChannel(packed, 5.0) * 0.38),
    0.38 + trafficIdentityChannel(packed, 6.0) * 0.5, 0.8 + trafficIdentityChannel(packed, 7.0) * 0.5);
}
vec3 trafficIdentityRunning(vec2 packed) {
  return trafficIdentityHsv(fract(trafficIdentityHue(packed) + 0.17 + trafficIdentityChannel(packed, 8.0) * 0.55), 0.7, 1.0);
}
vec3 trafficIdentityShape(vec2 packed) {
  return vec3(0.8 + trafficIdentityChannel(packed, 11.0) * 0.2,
    0.78 + trafficIdentityChannel(packed, 12.0) * 0.22,
    0.86 + trafficIdentityChannel(packed, 13.0) * 0.14);
}
float trafficIdentityPulse(vec2 packed, float timeS) {
  float phase = trafficIdentityChannel(packed, 15.0);
  float pattern = floor(trafficIdentityChannel(packed, 16.0) * 3.0);
  float beat = fract(timeS * (0.65 + pattern * 0.45) + phase);
  float flash = 1.0 - smoothstep(0.04, 0.16, beat);
  return pattern < 0.5 ? 1.0 : 0.55 + 0.75 * flash;
}
vec3 trafficIdentityLampColor(vec2 packed, vec3 original, float timeS) {
  float share = 0.2 * trafficIdentityPulse(packed, timeS);
  vec3 mixed = mix(original, trafficIdentityRunning(packed), share);
  vec3 luma = vec3(0.2126, 0.7152, 0.0722);
  return mixed * dot(original, luma) / max(dot(mixed, luma), 0.0001);
}
vec3 trafficIdentityDeform(vec2 packed, vec3 local, float lamp, float cabin) {
  float type = floor(packed.x);
  float front = 1.0;
  float rear = -1.0;
${TRAFFIC_APPEARANCE_PROFILES.map((profile, i) => `  if (type > ${(i - 0.5).toFixed(1)}) { front = ${profile.front.zM.toFixed(9)}; rear = ${profile.rear.zM.toFixed(9)}; }`).join('\n')}
  float end = local.z > 0.0 ? front : -rear;
  float interior = cabin > .5 ? 1.0 : 1.0 - smoothstep(0.55, 0.92, abs(local.z) / end);
  // Keep cabin layers affine. Keep physical lamps fixed. Shrink body vertices inside the original bounds.
  return local * mix(vec3(1.0), trafficIdentityShape(packed), interior * (1.0 - lamp));
}

`;

function glslNumber(value: number): string {
  return value.toFixed(8);
}

/** Two kernels cover a bar. Their outer span equals the source bar width. */
export const TRAFFIC_APPEARANCE_GLSL = /* glsl */ `
float trafficTrailFarFade(float distanceM) {
  float progress = clamp((distanceM - ${TRAFFIC_TRAIL_FAR_FADE_BAND_M[0].toFixed(1)})
    / ${(TRAFFIC_TRAIL_FAR_FADE_BAND_M[1] - TRAFFIC_TRAIL_FAR_FADE_BAND_M[0]).toFixed(1)}, 0.0, 1.0);
  progress = progress * progress * (3.0 - 2.0 * progress);
  return exp(${Math.log(TRAFFIC_TRAIL_FAR_FADE_END_LENGTH_SCALE).toFixed(8)} * progress);
}
struct TrafficLampShape {
  vec4 dimensions;
  float y;
};
TrafficLampShape trafficLampProfile(float type, bool front) {
${TRAFFIC_APPEARANCE_PROFILES.map((profile, i) => {
  const shape = (lamp: TrafficLampProfile): string => `TrafficLampShape(vec4(${[lamp.kind === 'pair' ? lamp.centreXM : lamp.widthM / 4, lamp.kind === 'pair' ? lamp.widthM : lamp.widthM / 2, lamp.heightM, lamp.zM].map(glslNumber).join(', ')}), ${glslNumber(lamp.yM)})`;
  return `  if (type < ${glslNumber(i + 0.5)}) { if (front) return ${shape(profile.front)}; return ${shape(profile.rear)}; }`;
}).join('\n')}
  return TrafficLampShape(vec4(0.0), 0.0);
}
vec4 trafficLampShape(float type, bool front) {
  return trafficLampProfile(type, front).dimensions;
}
float trafficCarLength(float type) {
  return trafficLampShape(type, true).w - trafficLampShape(type, false).w;
}
float trafficLampFacingGain(float facing, bool head) {
  if (head) return smoothstep(${glslNumber(TRAFFIC_LAMP_HEAD_FACING_BAND[0])}, ${glslNumber(TRAFFIC_LAMP_HEAD_FACING_BAND[1])}, facing);
  return smoothstep(${glslNumber(TRAFFIC_LAMP_TAIL_FACING_BAND[0])}, ${glslNumber(TRAFFIC_LAMP_TAIL_FACING_BAND[1])}, -facing);
}
float trafficLampPhysicalRadius(float type, float scale) {
${TRAFFIC_APPEARANCE_PROFILES.map((profile, i) => {
  const radius = (lamp: TrafficLampProfile): number => Math.hypot(
    (lamp.kind === 'pair' ? lamp.centreXM : 0) + lamp.widthM / 2,
    Math.abs(lamp.yM) + lamp.heightM / 2, Math.abs(lamp.zM));
  const bound = Math.ceil(Math.max(radius(profile.front), radius(profile.rear)) * TRAFFIC_LAMP_PHYSICAL_RADIUS_CEILING_SCALE)
    / TRAFFIC_LAMP_PHYSICAL_RADIUS_CEILING_SCALE;
  return `  if (type < ${glslNumber(i + 0.5)}) return ${glslNumber(bound)} * scale;`;
}).join('\n')}
  return 0.0;
}
bool trafficLampOutsidePlane(vec4 plane, vec4 point, float radius) {
  return dot(plane, point) < -radius * length(plane.xyz);
}
bool trafficLampInView(vec3 pos, float type, float scale, float cssPixelScale, float extraM) {
  vec4 point = viewMatrix * vec4(pos, 1.0);
  float physicalRadius = trafficLampPhysicalRadius(type, scale) + extraM;
  // Bound the physical patches, pixel filter and trail cap before perspective expansion.
  float radius = physicalRadius + ${TRAFFIC_LAMP_FRUSTUM_MARGIN_CSS_PX.toFixed(1)} * cssPixelScale * max(-point.z + physicalRadius, 1.0);
  vec4 row0 = vec4(projectionMatrix[0][0], projectionMatrix[1][0], projectionMatrix[2][0], projectionMatrix[3][0]);
  vec4 row1 = vec4(projectionMatrix[0][1], projectionMatrix[1][1], projectionMatrix[2][1], projectionMatrix[3][1]);
  vec4 row2 = vec4(projectionMatrix[0][2], projectionMatrix[1][2], projectionMatrix[2][2], projectionMatrix[3][2]);
  vec4 row3 = vec4(projectionMatrix[0][3], projectionMatrix[1][3], projectionMatrix[2][3], projectionMatrix[3][3]);
  return !(trafficLampOutsidePlane(row3 + row0, point, radius)
    || trafficLampOutsidePlane(row3 - row0, point, radius)
    || trafficLampOutsidePlane(row3 + row1, point, radius)
    || trafficLampOutsidePlane(row3 - row1, point, radius)
    || trafficLampOutsidePlane(row3 + row2, point, radius)
    || trafficLampOutsidePlane(row3 - row2, point, radius));
}
${TRAFFIC_PROJECTION_GLSL}
bool trafficLampKernel(vec3 pos, vec3 forward, float bank, float type, float scale,
  bool front, float lampSide, float cssPixelScale, out vec3 lamp, out vec4 centre,
  out mat2 footprint, out vec2 halfSize, out vec2 pairOffset, out float lampGain) {
  vec3 right0 = normalize(vec3(forward.z, 0.0, -forward.x));
  vec3 up0 = cross(forward, right0);
  vec3 rightW = right0 * cos(bank) + up0 * sin(bank);
  vec3 upW = up0 * cos(bank) - right0 * sin(bank);
  TrafficLampShape profile = trafficLampProfile(type, front);
  vec4 shape = profile.dimensions;
  vec3 group = pos + scale * (forward * shape.w + upW * profile.y);
  lamp = group + rightW * lampSide * shape.x * scale;
  centre = viewMatrix * vec4(lamp, 1.0);
  vec3 rightV = mat3(viewMatrix) * rightW;
  vec3 upV = mat3(viewMatrix) * upW;
  float nearPlane = trafficProjectionNear();
  float sourceHalfWidth = (shape.x + shape.y * 0.5) * scale;
  float sourceHalfHeight = shape.z * scale * 0.5;
  // The physical patch bound is tested before any perspective division.
  if (centre.z - abs(rightV.z) * sourceHalfWidth - abs(upV.z) * sourceHalfHeight > -nearPlane) return false;
  float sourceClipFraction = trafficSourceNearFraction(centre, rightV * sourceHalfWidth, upV * sourceHalfHeight);
  bool rightVisible;
  bool upVisible;
  bool pairVisible;
  vec2 rightAnchor = trafficFiniteAnchor(centre, rightV * shape.y * scale * 0.5, vec2(1.0, 0.0), rightVisible);
  vec2 upAnchor = trafficFiniteAnchor(centre, upV * sourceHalfHeight, vec2(0.0, 1.0), upVisible);
  vec2 pairAnchor = trafficFiniteAnchor(centre, rightV * shape.x * scale, vec2(1.0, 0.0), pairVisible);
  float depth = max(-centre.z, nearPlane);
  // This is a bounded halo proxy, not a physical core or an occlusion claim.
  centre.z = -depth;
  float cssPixelM = depth * cssPixelScale;
  float floorSize = ${glslNumber(TRAFFIC_LAMP_MIN_DIAMETER_PX / 2)} * cssPixelM;
  mat2 basis = mat2(rightAnchor * depth, upAnchor * depth);
  mat2 source = trafficPsdRoot(basis * transpose(basis));
  footprint = trafficSpectralFloor(source, floorSize, ${glslNumber(TRAFFIC_LAMP_FLOOR_BLEND_SHARE)});
  halfSize = vec2(footprint[0][0], footprint[1][1]);
  pairOffset = pairAnchor * depth;
  float sourceRadius = 0.5 * (source[0][0] + source[1][1])
    + length(vec2(0.5 * (source[0][0] - source[1][1]), source[0][1]));
  float extent = sourceRadius / floorSize;
  lampGain = mix(${glslNumber(TRAFFIC_LAMP_FLOOR_MIN_GAIN)}, 1.0,
    smoothstep(${glslNumber(1 - TRAFFIC_LAMP_FLOOR_BLEND_SHARE)},
      ${glslNumber(1 + TRAFFIC_LAMP_FLOOR_BLEND_SHARE)}, extent));
  lampGain *= sourceClipFraction;
  return true;
}
`;
