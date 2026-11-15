/**
 * @file districtAir.ts — the air of each urban district, blended at a world point.
 *
 * Pure, GL-free, no Math.random. The renderer reads `districtAirAt` at the camera every frame and
 * mixes the result with the avenue air. Each district kit holds three air values:
 *   - `fogTintRgb`: per-channel linear RGB multipliers on the fog colour (about 0.84 .. 1.22).
 *   - `fogDeckGain`: a multiplier on the low fog deck strength (1 = today's deck).
 *   - `smogScale`: a multiplier on the smog strength (1 = today's smog).
 *
 * The blend reads the basins and the warp of the district field. Each basin's weight is a smoothstep
 * of its score gap to the nearest basin, so every value is continuous across a district border.
 * The field's own two-basin query is not continuous (see `districtAirWeightsAt`).
 */
import { tourChasmDistanceM } from './urbanGrid';
import {
  deriveCityDistrictField,
  SKYRIVER_DISTRICT_ARCHETYPES,
  type SkyriverCityDistrictField,
  type SkyriverDistrictKit,
} from './districtField';
import { skyMath } from './pinnedMath';

/** Linear RGB multipliers. */
export type DistrictAirTint = readonly [number, number, number];

/** Lower and upper limit of the deck gain and the smog scale after the blend. */
export const DISTRICT_AIR_GAIN_MIN = 0.6;
export const DISTRICT_AIR_GAIN_MAX = 1.6;

/** `urbanWeight` is 0 inside this distance of the avenue canyon route, metres. */
export const DISTRICT_AIR_AVENUE_NEAR_M = 500;
/** `urbanWeight` is 1 beyond this distance of the avenue canyon route, metres. */
export const DISTRICT_AIR_URBAN_FAR_M = 1100;

/** Time constant of the renderer's ease toward the sampled air, seconds. */
export const DISTRICT_AIR_EASE_TIME_S = 1.5;

/**
 * Width of the district border blend, metres. A basin's weight falls from 1 to 0 over this score
 * gap to the nearest basin, so a point is fully inside its district where the gap is at least this
 * distance. The field's own two-basin blend spans 420 m. The wider ramp keeps each 20 m step under
 * 2 % of a kit range (see tests/districtAir.test.ts, DA-c).
 */
export const DISTRICT_AIR_BORDER_BLEND_M = 2200;

/** Rec. 709 luma weights. The same numbers as `SKYRIVER_LUMA` in render/districts.ts. */
const LUMA: DistrictAirTint = [0.2126, 0.7152, 0.0722];
/** The floor under the luminance divisor, so a black colour stays black. */
const LUMA_FLOOR = 1e-6;

/** The air one point takes from its district blend. */
export interface DistrictAir {
  readonly fogTintRgb: DistrictAirTint;
  /** Multiplier on today's low fog deck strength, clamped to [0.6, 1.6]. */
  readonly fogDeckGain: number;
  /** Multiplier on today's smog strength, clamped to [0.6, 1.6]. */
  readonly smogScale: number;
}

/** The blended district air at a point, and how far the point is from the avenue, 0 .. 1. */
export interface DistrictAirSample extends DistrictAir {
  readonly urbanWeight: number;
}

/** One kit value that the gain clamp changed. */
export interface DistrictAirClamp {
  readonly archetypeId: string;
  readonly key: 'fogDeckGain' | 'smogScale';
  readonly kitValue: number;
  readonly clampedValue: number;
}

function fail(code: string): never {
  throw new Error(code);
}

function requireFinite(value: number, code: string): number {
  if (!Number.isFinite(value)) fail(code);
  return value;
}

function clamp01(value: number): number {
  return value < 0 ? 0 : value > 1 ? 1 : value;
}

function smoothstep01(value: number): number {
  const c = clamp01(value);
  return c * c * (3 - 2 * c);
}

/** Clamps one gain or scale to the planner limit. Throws on a non-finite input. */
export function clampDistrictAirGain(value: number): number {
  requireFinite(value, 'DISTRICT_AIR_GAIN_NOT_FINITE');
  return Math.min(DISTRICT_AIR_GAIN_MAX, Math.max(DISTRICT_AIR_GAIN_MIN, value));
}

/** The air values of one kit, after the gain clamp. Pure. */
export function districtKitAir(kit: SkyriverDistrictKit): DistrictAir {
  const [r, g, b] = kit.air.fogTintRgb;
  return {
    fogTintRgb: [requireFinite(r, 'DISTRICT_AIR_TINT_NOT_FINITE'), requireFinite(g, 'DISTRICT_AIR_TINT_NOT_FINITE'), requireFinite(b, 'DISTRICT_AIR_TINT_NOT_FINITE')],
    fogDeckGain: clampDistrictAirGain(kit.air.fogDeckGain),
    smogScale: clampDistrictAirGain(kit.air.smogScale),
  };
}

/** Every kit value that the gain clamp changes, for the report. Pure. */
export function districtAirClamps(): readonly DistrictAirClamp[] {
  const changes: DistrictAirClamp[] = [];
  for (const arch of SKYRIVER_DISTRICT_ARCHETYPES) {
    const keys = ['fogDeckGain', 'smogScale'] as const;
    for (const key of keys) {
      const kitValue = arch.kit.air[key];
      const clampedValue = clampDistrictAirGain(kitValue);
      if (clampedValue !== kitValue) changes.push({ archetypeId: arch.id, key, kitValue, clampedValue });
    }
  }
  return changes;
}

/**
 * The warp of the district field, copied from `warpDistrictCoords` in districtField.ts. The field
 * keeps these constants private. `tests/districtAir.test.ts` (DA-h) checks that this copy and the
 * field's own query give the same basin at every sampled point.
 */
const WARP_FREQ_A = 0.00043;
const WARP_FREQ_B = 0.00079;
const WARP_FREQ_C = 0.00041;
const WARP_FREQ_D = 0.00083;

function warpedPoint(x: number, z: number, phases: readonly [number, number, number, number]): readonly [number, number] {
  const wx = x + 640 * skyMath.sin(z * WARP_FREQ_A + phases[0]) + 310 * skyMath.cos((x + z) * WARP_FREQ_B + phases[1]);
  const wz = z + 640 * skyMath.sin(x * WARP_FREQ_C + phases[2]) + 310 * skyMath.cos((x - z) * WARP_FREQ_D + phases[3]);
  return [wx, wz];
}

/**
 * The six district weights at a world point. Each basin has a weight from its own score gap to the
 * nearest basin: 1 at the nearest, 0 at `DISTRICT_AIR_BORDER_BLEND_M` further. The weights are
 * normalised per point and summed per district. Every weight is continuous everywhere.
 *
 * The field's own query blends only the two nearest basins. Its weight jumps where the second
 * and the third basin tie, so it is not continuous. This function has no such jump.
 */
export function districtAirWeightsAt(field: SkyriverCityDistrictField, x: number, z: number): readonly number[] {
  const [wx, wz] = warpedPoint(x, z, field.warpPhases);
  const scores = field.basins.map((basin) => {
    const dx = wx - basin.centerX;
    const dz = wz - basin.centerZ;
    return skyMath.sqrt(dx * dx + dz * dz) - basin.powerBias;
  });
  let nearest = Infinity;
  for (const score of scores) nearest = Math.min(nearest, score);
  const weights = SKYRIVER_DISTRICT_ARCHETYPES.map(() => 0);
  let total = 0;
  field.basins.forEach((basin, i) => {
    const gap = scores[i]! - nearest;
    const phi = gap >= DISTRICT_AIR_BORDER_BLEND_M ? 0 : smoothstep01(1 - gap / DISTRICT_AIR_BORDER_BLEND_M);
    weights[basin.archetypeIndex] = (weights[basin.archetypeIndex] ?? 0) + phi;
    total += phi;
  });
  if (!(total >= 1)) fail('DISTRICT_AIR_NEAREST_BASIN_MISSING');
  return weights.map((w) => w / total);
}

/** The planner ramp: 0 at 500 m from the avenue route, 1 at 1,100 m. A smoothstep between. */
export function urbanWeightAt(x: number, z: number): number {
  const distance = requireFinite(tourChasmDistanceM(x, z), 'DISTRICT_AIR_CHASM_NOT_FINITE');
  const span = DISTRICT_AIR_URBAN_FAR_M - DISTRICT_AIR_AVENUE_NEAR_M;
  return smoothstep01((distance - DISTRICT_AIR_AVENUE_NEAR_M) / span);
}

/**
 * The district air at a world point. The kit values are blended with the district weights. The
 * same seed and point always give the same values.
 */
export function districtAirAt(seed: number, x: number, z: number): DistrictAirSample {
  requireFinite(x, 'DISTRICT_AIR_X_NOT_FINITE');
  requireFinite(z, 'DISTRICT_AIR_Z_NOT_FINITE');
  const field = deriveCityDistrictField(seed);
  const weights = districtAirWeightsAt(field, x, z);
  let r = 0;
  let g = 0;
  let b = 0;
  let deck = 0;
  let smog = 0;
  let total = 0;
  SKYRIVER_DISTRICT_ARCHETYPES.forEach((arch, index) => {
    const w = weights[index] ?? 0;
    if (w === 0) return;
    const air = districtKitAir(arch.kit);
    r += w * air.fogTintRgb[0];
    g += w * air.fogTintRgb[1];
    b += w * air.fogTintRgb[2];
    deck += w * air.fogDeckGain;
    smog += w * air.smogScale;
    total += w;
  });
  if (!(total > 0.999999 && total < 1.000001)) fail('DISTRICT_AIR_WEIGHT_SUM');
  return {
    fogTintRgb: [r, g, b],
    fogDeckGain: deck,
    smogScale: smog,
    urbanWeight: urbanWeightAt(x, z),
  };
}

/**
 * The final air: the avenue air mixed with the district air by `urbanWeight`. With weight 0 it is
 * exactly the avenue air, value for value. Pure.
 */
export function mixDistrictAir(avenue: DistrictAir, district: DistrictAir, urbanWeight: number): DistrictAir {
  const w = requireFinite(urbanWeight, 'DISTRICT_AIR_MIX_WEIGHT_NOT_FINITE');
  if (w < 0 || w > 1) fail('DISTRICT_AIR_MIX_WEIGHT_RANGE');
  const lerp = (a: number, b: number): number => a + (b - a) * w;
  return {
    fogTintRgb: [
      lerp(avenue.fogTintRgb[0], district.fogTintRgb[0]),
      lerp(avenue.fogTintRgb[1], district.fogTintRgb[1]),
      lerp(avenue.fogTintRgb[2], district.fogTintRgb[2]),
    ],
    fogDeckGain: lerp(avenue.fogDeckGain, district.fogDeckGain),
    smogScale: lerp(avenue.smogScale, district.smogScale),
  };
}

/** Rec. 709 luminance of a linear RGB colour. */
export function airLuminance(colour: DistrictAirTint): number {
  return LUMA[0] * colour[0] + LUMA[1] * colour[1] + LUMA[2] * colour[2];
}

/**
 * Multiplies a linear colour by a tint, then rescales it so its luminance is unchanged. The tint
 * moves the chromaticity only. This is the CPU twin of `skyriverAirTinted` in the fog shader.
 * A tint of exactly 1 returns the colour unchanged.
 */
export function applyAirTint(colour: DistrictAirTint, tint: DistrictAirTint): DistrictAirTint {
  const tinted: DistrictAirTint = [colour[0] * tint[0], colour[1] * tint[1], colour[2] * tint[2]];
  const yTinted = airLuminance(tinted);
  if (!(yTinted > LUMA_FLOOR)) return colour;
  const k = airLuminance(colour) / yTinted;
  return [tinted[0] * k, tinted[1] * k, tinted[2] * k];
}

/**
 * One step of the ease from `current` toward `target`, after `dtS` seconds. It is the exact
 * solution of a first-order lag with time constant `timeS`, so it never overshoots, it is stable
 * for any step, and it reaches 1 - 1/e (63 %) of a step change after one time constant.
 */
export function easeToward(current: number, target: number, dtS: number, timeS: number = DISTRICT_AIR_EASE_TIME_S): number {
  requireFinite(current, 'DISTRICT_AIR_EASE_CURRENT_NOT_FINITE');
  requireFinite(target, 'DISTRICT_AIR_EASE_TARGET_NOT_FINITE');
  if (!(dtS >= 0)) fail('DISTRICT_AIR_EASE_DT');
  if (!(timeS > 0)) fail('DISTRICT_AIR_EASE_TIME');
  const alpha = 1 - Math.exp(-dtS / timeS);
  return current + (target - current) * alpha;
}
