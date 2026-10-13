import { deriveBlockBoxes, type SkyriverBlockBox } from '../sim/derive';

export const TRAFFIC_BLOCK_CAPACITY = 64;
export const TRAFFIC_BLOCK_APPROACH_M = 2400;
const DEFICIT_SMOOTH_M = 16;
const BLEND_POWER = 32;

export interface TrafficBlockClearance {
  y: number;
  dYdx: number;
  dYdy: number;
  dYdz: number;
}

export interface TrafficBlockField {
  readonly boxes: readonly SkyriverBlockBox[];
  readonly extents: readonly (readonly [number, number, number, number])[];
  readonly roofs: readonly number[];
}

const fields = new Map<number, TrafficBlockField>();

export function createTrafficBlockField(seed: number): TrafficBlockField {
  const cached = fields.get(seed);
  if (cached) return cached;
  const boxes = deriveBlockBoxes(seed);
  if (boxes.length > TRAFFIC_BLOCK_CAPACITY) throw new Error('SKYRIVER_TRAFFIC_BLOCK_CAPACITY');
  const field: TrafficBlockField = {
    boxes,
    extents: Array.from({ length: TRAFFIC_BLOCK_CAPACITY }, (_, i) => {
      const box = boxes[i];
      return box ? [box.minX, box.maxX, box.minZ, box.maxZ] as const : [0, 0, 0, 0] as const;
    }),
    roofs: Array.from({ length: TRAFFIC_BLOCK_CAPACITY }, (_, i) => boxes[i]?.maxY ?? 0),
  };
  if (fields.size >= 16) fields.delete(fields.keys().next().value!);
  fields.set(seed, field);
  return field;
}

function support(distance: number): number {
  const u = Math.min(1, distance / TRAFFIC_BLOCK_APPROACH_M);
  return 1 - u * u * u * (10 - 15 * u + 6 * u * u);
}

function supportRate(distance: number): number {
  const u = distance / TRAFFIC_BLOCK_APPROACH_M;
  if (u <= 0 || u >= 1) return 0;
  return -30 * u * u * (1 - u) * (1 - u) / TRAFFIC_BLOCK_APPROACH_M;
}

function power32(value: number): number {
  const p2 = value * value;
  const p4 = p2 * p2;
  const p8 = p4 * p4;
  const p16 = p8 * p8;
  return p16 * p16;
}

/** Raise the full car envelope above each authoritative box on a continuous route. */
export function writeTrafficBlockClearance(
  field: TrafficBlockField,
  x: number,
  y: number,
  z: number,
  radiusM: number,
  out: TrafficBlockClearance,
): void {
  out.y = y;
  out.dYdx = 0;
  out.dYdy = 1;
  out.dYdz = 0;
  let maximum = 0;
  let sum = 0;
  let gradientX = 0;
  let gradientY = 0;
  let gradientZ = 0;
  for (const box of field.boxes) {
    const q = box.maxY + radiusM - y;
    if (q <= -DEFICIT_SMOOTH_M) continue;
    const deficit = q >= DEFICIT_SMOOTH_M ? q
      : (q + DEFICIT_SMOOTH_M) ** 2 / (4 * DEFICIT_SMOOTH_M);
    const deficitRate = q >= DEFICIT_SMOOTH_M ? 1
      : (q + DEFICIT_SMOOTH_M) / (2 * DEFICIT_SMOOTH_M);
    const xMin = box.minX - radiusM;
    const xMax = box.maxX + radiusM;
    const zMin = box.minZ - radiusM;
    const zMax = box.maxZ + radiusM;
    const xDistance = Math.max(xMin - x, x - xMax, 0);
    const zDistance = Math.max(zMin - z, z - zMax, 0);
    if (xDistance >= TRAFFIC_BLOCK_APPROACH_M || zDistance >= TRAFFIC_BLOCK_APPROACH_M) continue;
    const xWeight = support(xDistance);
    const zWeight = support(zDistance);
    const weight = xWeight * zWeight;
    const candidate = deficit * weight;
    if (candidate <= 0) continue;
    if (candidate > maximum) {
      const ratio = maximum / candidate;
      const scale32 = power32(ratio);
      const scale31 = ratio > 0 ? scale32 / ratio : 0;
      sum *= scale32;
      gradientX *= scale31;
      gradientY *= scale31;
      gradientZ *= scale31;
      maximum = candidate;
    }
    const ratio = candidate / maximum;
    const p32 = power32(ratio);
    const p31 = p32 / ratio;
    const xSign = x < xMin ? -1 : x > xMax ? 1 : 0;
    const zSign = z < zMin ? -1 : z > zMax ? 1 : 0;
    sum += p32;
    gradientX += p31 * deficit * supportRate(xDistance) * xSign * zWeight;
    gradientY -= p31 * deficitRate * weight;
    gradientZ += p31 * deficit * supportRate(zDistance) * zSign * xWeight;
  }
  if (maximum <= 0) return;
  out.y = y + maximum * Math.pow(sum, 1 / BLEND_POWER);
  const denominator = Math.pow(sum, (BLEND_POWER - 1) / BLEND_POWER);
  out.dYdx = gradientX / denominator;
  out.dYdy = 1 + gradientY / denominator;
  out.dYdz = gradientZ / denominator;
}

export const TRAFFIC_BLOCK_CLEARANCE_GLSL = /* glsl */ `
uniform vec4 uTrafficBlockExtents[${TRAFFIC_BLOCK_CAPACITY}];
uniform float uTrafficBlockRoofs[${TRAFFIC_BLOCK_CAPACITY}];
uniform int uTrafficBlockCount;

float trafficBlockSupport(float distanceM) {
  float u = clamp(distanceM / ${TRAFFIC_BLOCK_APPROACH_M.toFixed(1)}, 0.0, 1.0);
  return 1.0 - u * u * u * (10.0 - 15.0 * u + 6.0 * u * u);
}

float trafficBlockSupportRate(float distanceM) {
  float u = distanceM / ${TRAFFIC_BLOCK_APPROACH_M.toFixed(1)};
  if (u <= 0.0 || u >= 1.0) return 0.0;
  return -30.0 * u * u * (1.0 - u) * (1.0 - u) / ${TRAFFIC_BLOCK_APPROACH_M.toFixed(1)};
}

float trafficBlockPower32(float value) {
  float p2 = value * value;
  float p4 = p2 * p2;
  float p8 = p4 * p4;
  float p16 = p8 * p8;
  return p16 * p16;
}

vec4 trafficBlockClearance(vec3 positionM, float radiusM) {
  float maximumLift = 0.0;
  float sum = 0.0;
  vec3 gradient = vec3(0.0);
  for (int i = 0; i < ${TRAFFIC_BLOCK_CAPACITY}; i++) {
    if (i >= uTrafficBlockCount) break;
    float q = uTrafficBlockRoofs[i] + radiusM - positionM.y;
    if (q <= -${DEFICIT_SMOOTH_M.toFixed(1)}) continue;
    float deficit = q >= ${DEFICIT_SMOOTH_M.toFixed(1)} ? q
      : (q + ${DEFICIT_SMOOTH_M.toFixed(1)}) * (q + ${DEFICIT_SMOOTH_M.toFixed(1)}) / ${(4 * DEFICIT_SMOOTH_M).toFixed(1)};
    float deficitRate = q >= ${DEFICIT_SMOOTH_M.toFixed(1)} ? 1.0
      : (q + ${DEFICIT_SMOOTH_M.toFixed(1)}) / ${(2 * DEFICIT_SMOOTH_M).toFixed(1)};
    vec4 box = uTrafficBlockExtents[i];
    vec2 minimum = vec2(box.x, box.z) - radiusM;
    vec2 maximum = vec2(box.y, box.w) + radiusM;
    vec2 distanceM = max(max(minimum - positionM.xz, positionM.xz - maximum), vec2(0.0));
    if (distanceM.x >= ${TRAFFIC_BLOCK_APPROACH_M.toFixed(1)} || distanceM.y >= ${TRAFFIC_BLOCK_APPROACH_M.toFixed(1)}) continue;
    float xWeight = trafficBlockSupport(distanceM.x);
    float zWeight = trafficBlockSupport(distanceM.y);
    float weight = xWeight * zWeight;
    float candidate = deficit * weight;
    if (candidate <= 0.0) continue;
    if (candidate > maximumLift) {
      float ratio = maximumLift / candidate;
      float scale32 = trafficBlockPower32(ratio);
      float scale31 = ratio > 0.0 ? scale32 / ratio : 0.0;
      sum *= scale32;
      gradient *= scale31;
      maximumLift = candidate;
    }
    float ratio = candidate / maximumLift;
    float p32 = trafficBlockPower32(ratio);
    float p31 = p32 / ratio;
    vec2 side = vec2(positionM.x < minimum.x ? -1.0 : positionM.x > maximum.x ? 1.0 : 0.0,
      positionM.z < minimum.y ? -1.0 : positionM.z > maximum.y ? 1.0 : 0.0);
    sum += p32;
    gradient += p31 * vec3(deficit * trafficBlockSupportRate(distanceM.x) * side.x * zWeight,
      -deficitRate * weight,
      deficit * trafficBlockSupportRate(distanceM.y) * side.y * xWeight);
  }
  if (maximumLift <= 0.0) return vec4(positionM.y, 0.0, 1.0, 0.0);
  float lift = maximumLift * pow(sum, ${(1 / BLEND_POWER).toFixed(8)});
  gradient /= pow(sum, ${((BLEND_POWER - 1) / BLEND_POWER).toFixed(8)});
  return vec4(positionM.y + lift, gradient.x, 1.0 + gradient.y, gradient.z);
}
`;
