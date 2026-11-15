/**
 * @file districtAir.ts — the air of each urban district, blended at a world point.
 *
 * Pure, GL-free, no Math.random. The renderer reads `districtAirAt` at the camera every frame, mixes
 * the result with the avenue air, and writes it through `districtAirUniforms`. Each district kit holds
 * three air values:
 *   - `fogTintRgb`: per-channel linear RGB multipliers on the fog colour (about 0.84 .. 1.22).
 *   - `fogDeckGain`: an ABSOLUTE deck strength, in the unit of the avenue deck
 *     (`DISTRICT_AIR_AVENUE_DECK_GAIN`, 0.45). The district multiplier is kit / 0.45, then clamped.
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
 * The avenue fog deck strength, absolute. `kit.air.fogDeckGain` has the same unit, so a district's
 * deck multiplier is `kit value / DISTRICT_AIR_AVENUE_DECK_GAIN`, clamped to the planner limits. The
 * analytic fog and the volume deck both read this one value (see `SKYRIVER_FOG_DECK_GAIN` and
 * `SKYRIVER_VOLUME_FIELD.deckGain`).
 */
export const DISTRICT_AIR_AVENUE_DECK_GAIN = 0.45;

/**
 * The gain on the district tint, applied in `mixDistrictAir`. Per channel the tint is
 * `1 + strength * (kit tint - 1)`. 1 is the kit tint as is. The value is set by the T5f tuning.
 */
export const SKYRIVER_DISTRICT_AIR_TINT_STRENGTH = 2.5;

/** The lowest tint channel after the strength gain. */
export const DISTRICT_AIR_TINT_FLOOR = 0.2;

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

/** One kit multiplier that the gain clamp changed. `kitValue` is the multiplier before the clamp. */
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

/**
 * The deck and smog multipliers of one kit, before the gain clamp. The deck kit value is absolute, so
 * its multiplier is the kit value over the avenue deck strength. Pure.
 */
function kitGainMultipliers(kit: SkyriverDistrictKit): { readonly fogDeckGain: number; readonly smogScale: number } {
  return {
    fogDeckGain: requireFinite(kit.air.fogDeckGain, 'DISTRICT_AIR_GAIN_NOT_FINITE') / DISTRICT_AIR_AVENUE_DECK_GAIN,
    smogScale: requireFinite(kit.air.smogScale, 'DISTRICT_AIR_GAIN_NOT_FINITE'),
  };
}

/** The air values of one kit, after the gain clamp. Pure. */
export function districtKitAir(kit: SkyriverDistrictKit): DistrictAir {
  const [r, g, b] = kit.air.fogTintRgb;
  const raw = kitGainMultipliers(kit);
  return {
    fogTintRgb: [requireFinite(r, 'DISTRICT_AIR_TINT_NOT_FINITE'), requireFinite(g, 'DISTRICT_AIR_TINT_NOT_FINITE'), requireFinite(b, 'DISTRICT_AIR_TINT_NOT_FINITE')],
    fogDeckGain: clampDistrictAirGain(raw.fogDeckGain),
    smogScale: clampDistrictAirGain(raw.smogScale),
  };
}

/** Every kit multiplier that the gain clamp changes, for the report. Pure. */
export function districtAirClamps(): readonly DistrictAirClamp[] {
  const changes: DistrictAirClamp[] = [];
  for (const arch of SKYRIVER_DISTRICT_ARCHETYPES) {
    const raw = kitGainMultipliers(arch.kit);
    const keys = ['fogDeckGain', 'smogScale'] as const;
    for (const key of keys) {
      const kitValue = raw[key];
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
 * The district tint with the strength gain: per channel `1 + strength * (tint - 1)`, floored at
 * `DISTRICT_AIR_TINT_FLOOR`. A strength of 1 is the tint as is. Pure.
 */
export function strengthenAirTint(tint: DistrictAirTint, strength: number): DistrictAirTint {
  requireFinite(strength, 'DISTRICT_AIR_TINT_STRENGTH_NOT_FINITE');
  if (strength < 0) fail('DISTRICT_AIR_TINT_STRENGTH_RANGE');
  const channel = (c: number): number =>
    Math.max(DISTRICT_AIR_TINT_FLOOR, 1 + strength * (requireFinite(c, 'DISTRICT_AIR_TINT_NOT_FINITE') - 1));
  return [channel(tint[0]), channel(tint[1]), channel(tint[2])];
}

/** The avenue air: today's values. */
const AVENUE_DISTRICT_AIR: DistrictAir = { fogTintRgb: [1, 1, 1], fogDeckGain: 1, smogScale: 1 };

/**
 * The final air: the avenue air mixed with the district air by `urbanWeight`. The district tint takes
 * `SKYRIVER_DISTRICT_AIR_TINT_STRENGTH` first. With weight 0 it is exactly the avenue air, value for
 * value. Pure.
 */
export function mixDistrictAir(avenue: DistrictAir, district: DistrictAir, urbanWeight: number): DistrictAir {
  const w = requireFinite(urbanWeight, 'DISTRICT_AIR_MIX_WEIGHT_NOT_FINITE');
  if (w < 0 || w > 1) fail('DISTRICT_AIR_MIX_WEIGHT_RANGE');
  const tint = strengthenAirTint(district.fogTintRgb, SKYRIVER_DISTRICT_AIR_TINT_STRENGTH);
  const lerp = (a: number, b: number): number => a + (b - a) * w;
  return {
    fogTintRgb: [
      lerp(avenue.fogTintRgb[0], tint[0]),
      lerp(avenue.fogTintRgb[1], tint[1]),
      lerp(avenue.fogTintRgb[2], tint[2]),
    ],
    fogDeckGain: lerp(avenue.fogDeckGain, district.fogDeckGain),
    smogScale: lerp(avenue.smogScale, district.smogScale),
  };
}

/**
 * The uniform values that one air sample gives both fog paths. The analytic fog reads the tint and
 * `analyticDeckGain`. The volume pass reads the tint, `deckScale` and `smogScale`. One function, so
 * the two paths cannot disagree about the air.
 */
export interface DistrictAirUniforms {
  /** `uSkyFogAirTint`: linear RGB multiplier on the fog colour, the sky and the volume scatter. */
  readonly fogTintRgb: DistrictAirTint;
  /** `uSkyFogDeckGain` (analytic fog): DISTRICT_AIR_AVENUE_DECK_GAIN x `deckScale`. */
  readonly analyticDeckGain: number;
  /** `uSkyFogDeckScale` (volume pass): the multiplier on the volume deck term. 1 is the avenue deck. */
  readonly deckScale: number;
  /** `uSkyFogSmogScale` (volume pass): the multiplier on the volume density. 1 is the avenue smog. */
  readonly smogScale: number;
}

/**
 * The uniform values of one air sample: the mix with the avenue air by its `urbanWeight`, then the
 * unit of each value. At weight 0 the values are the avenue values. Pure.
 */
export function districtAirUniforms(air: DistrictAirSample): DistrictAirUniforms {
  const bound = mixDistrictAir(AVENUE_DISTRICT_AIR, air, air.urbanWeight);
  return {
    fogTintRgb: bound.fogTintRgb,
    analyticDeckGain: DISTRICT_AIR_AVENUE_DECK_GAIN * bound.fogDeckGain,
    deckScale: bound.fogDeckGain,
    smogScale: bound.smogScale,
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
