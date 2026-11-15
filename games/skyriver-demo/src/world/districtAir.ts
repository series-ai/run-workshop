/**
 * @file districtAir.ts — the air of each urban district, blended at a world point.
 *
 * Pure, GL-free, no Math.random. The renderer reads `districtAirAt` at the camera every frame, mixes
 * the result with the avenue air, and writes it through `districtAirUniforms`. Each district kit gives
 * these air values:
 *   - `fogTintRgb` (the fog chroma): linear RGB of the kit tint's hue at a saturation capped at
 *     `DISTRICT_FOG_SATURATION_CAP`. The GPU moves the fog chromaticity to it, at the fog luminance.
 *   - `fogDeckGain`: an ABSOLUTE deck strength, in the unit of the avenue deck
 *     (`DISTRICT_AIR_AVENUE_DECK_GAIN`, 0.45). The district multiplier is kit / 0.45, then clamped.
 *   - `smogScale`: a multiplier on the smog strength (1 = today's smog). See `districtSmogScaleAt`.
 *   - `smogDeckY`: the height of the district's ground deck, metres. The smog height rule reads it.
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

/** Linear RGB values. */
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
 * The gain on the kit tint's saturation, for the fog chroma. The chroma saturation is this gain times
 * the HSV saturation of the kit tint, capped at `DISTRICT_FOG_SATURATION_CAP`.
 */
export const SKYRIVER_DISTRICT_AIR_TINT_STRENGTH = 2.5;

/** The HSV saturation of the fog colour is at most this value (T12g planner limit). */
export const DISTRICT_FOG_SATURATION_CAP = 0.55;

/**
 * The smog scale that applies at every height is capped here. Any part of the district smog above this
 * scale is extra. The extra applies below `DISTRICT_SMOG_FULL_M` above the deck, and fades out by
 * `DISTRICT_SMOG_ZERO_M`, so the upper parts of the towers keep their contrast.
 */
export const DISTRICT_SMOG_BASE_CAP = 1.2;
export const DISTRICT_SMOG_FULL_M = 250;
export const DISTRICT_SMOG_ZERO_M = 500;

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
  /** The fog chroma, linear RGB. Its hue is the kit tint's hue. Its luminance is not used. */
  readonly fogTintRgb: DistrictAirTint;
  /** Multiplier on today's low fog deck strength, clamped to [0.6, 1.6]. */
  readonly fogDeckGain: number;
  /** Multiplier on today's smog strength, clamped to [0.6, 1.6]. Height rule: `districtSmogScaleAt`. */
  readonly smogScale: number;
  /** Height of the district's ground deck top, metres. The smog height rule counts from it. */
  readonly smogDeckY: number;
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

/** Hue of a linear RGB colour, degrees in [0, 360). 0 for a grey colour. */
export function airHueDegrees(colour: DistrictAirTint): number {
  const [r, g, b] = colour;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  if (!(d > 0)) return 0;
  let hue: number;
  if (max === r) hue = ((g - b) / d) % 6;
  else if (max === g) hue = (b - r) / d + 2;
  else hue = (r - g) / d + 4;
  hue *= 60;
  return hue < 0 ? hue + 360 : hue;
}

/** HSV to linear RGB. `hue` in degrees, `saturation` and `value` in [0, 1]. The maximum channel is `value`. */
export function hsvToRgb(hue: number, saturation: number, value: number): DistrictAirTint {
  requireFinite(hue, 'DISTRICT_AIR_HUE_NOT_FINITE');
  const s = clamp01(saturation);
  const v = clamp01(value);
  const h = (((hue % 360) + 360) % 360) / 60;
  const sector = Math.floor(h);
  const f = h - sector;
  const p = v * (1 - s);
  const q = v * (1 - s * f);
  const t = v * (1 - s * (1 - f));
  switch (sector) {
    case 0: return [v, t, p];
    case 1: return [q, v, p];
    case 2: return [p, v, t];
    case 3: return [p, q, v];
    case 4: return [t, p, v];
    case 5: return [v, p, q];
    default: fail('DISTRICT_AIR_HUE_SECTOR');
  }
}

/**
 * The fog chroma of one kit tint: the hue of the tint, at saturation
 * min(`DISTRICT_FOG_SATURATION_CAP`, `SKYRIVER_DISTRICT_AIR_TINT_STRENGTH` x the tint saturation). The
 * maximum channel is 1, so the luminance is set later, by the fog colour. Pure. Throws on a tint with a
 * channel that is not positive.
 */
export function kitFogChroma(tint: DistrictAirTint): DistrictAirTint {
  const [r, g, b] = tint;
  requireFinite(r, 'DISTRICT_AIR_TINT_NOT_FINITE');
  requireFinite(g, 'DISTRICT_AIR_TINT_NOT_FINITE');
  requireFinite(b, 'DISTRICT_AIR_TINT_NOT_FINITE');
  if (!(r > 0 && g > 0 && b > 0)) fail('DISTRICT_AIR_TINT_NOT_POSITIVE');
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const tintSaturation = (max - min) / max;
  const saturation = Math.min(DISTRICT_FOG_SATURATION_CAP, SKYRIVER_DISTRICT_AIR_TINT_STRENGTH * tintSaturation);
  return hsvToRgb(airHueDegrees(tint), saturation, 1);
}

/** The air values of one kit, after the gain clamp. Pure. */
export function districtKitAir(kit: SkyriverDistrictKit): DistrictAir {
  const raw = kitGainMultipliers(kit);
  return {
    fogTintRgb: kitFogChroma(kit.air.fogTintRgb),
    fogDeckGain: clampDistrictAirGain(raw.fogDeckGain),
    smogScale: clampDistrictAirGain(raw.smogScale),
    smogDeckY: requireFinite(kit.ground.groundDeckY, 'DISTRICT_AIR_DECK_NOT_FINITE'),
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
 * The smog scale at a height above the district deck. The base scale, capped at `DISTRICT_SMOG_BASE_CAP`,
 * applies at every height. The part above the cap fades out from `DISTRICT_SMOG_FULL_M` to
 * `DISTRICT_SMOG_ZERO_M` above the deck. At the deck the value is the scale itself. Pure.
 * The GPU twin is `skyriverSmogAt` in render/volumetricLight.ts.
 */
export function districtSmogScaleAt(smogScale: number, aboveDeckM: number): number {
  requireFinite(smogScale, 'DISTRICT_SMOG_SCALE_NOT_FINITE');
  requireFinite(aboveDeckM, 'DISTRICT_SMOG_HEIGHT_NOT_FINITE');
  const base = Math.min(smogScale, DISTRICT_SMOG_BASE_CAP);
  const extra = smogScale - base;
  const span = DISTRICT_SMOG_ZERO_M - DISTRICT_SMOG_FULL_M;
  const fade = 1 - smoothstep01((aboveDeckM - DISTRICT_SMOG_FULL_M) / span);
  return base + extra * fade;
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
  let deckY = 0;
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
    deckY += w * air.smogDeckY;
    total += w;
  });
  if (!(total > 0.999999 && total < 1.000001)) fail('DISTRICT_AIR_WEIGHT_SUM');
  return {
    fogTintRgb: [r, g, b],
    fogDeckGain: deck,
    smogScale: smog,
    smogDeckY: deckY,
    urbanWeight: urbanWeightAt(x, z),
  };
}

/**
 * The fog chroma and the other air values, mixed with the avenue air by `urbanWeight`. The chroma passes
 * through: the GPU applies the weight itself (`applyAirTint`), so the chroma is not mixed twice. The deck,
 * the smog and the deck height are mixed linearly. At weight 0 the deck and the smog are the avenue values.
 */
export function mixDistrictAir(avenue: DistrictAir, district: DistrictAir, urbanWeight: number): DistrictAir {
  const w = requireFinite(urbanWeight, 'DISTRICT_AIR_MIX_WEIGHT_NOT_FINITE');
  if (w < 0 || w > 1) fail('DISTRICT_AIR_MIX_WEIGHT_RANGE');
  const lerp = (a: number, b: number): number => a + (b - a) * w;
  return {
    fogTintRgb: district.fogTintRgb,
    fogDeckGain: lerp(avenue.fogDeckGain, district.fogDeckGain),
    smogScale: lerp(avenue.smogScale, district.smogScale),
    smogDeckY: lerp(avenue.smogDeckY, district.smogDeckY),
  };
}

/**
 * The uniform values that one air sample gives both fog paths. The analytic fog reads the chroma, the
 * weight and `analyticDeckGain`. The volume pass reads the chroma, the weight, `deckScale`, `smogScale`
 * and `smogDeckY`. One function, so the two paths cannot disagree about the air.
 */
export interface DistrictAirUniforms {
  /** `uSkyFogAirTint`: the fog chroma, linear RGB. Used with `fogWeight`. */
  readonly fogChromaRgb: DistrictAirTint;
  /** `uSkyFogAirWeight`: 0 at the avenue, 1 in the urban core. */
  readonly fogWeight: number;
  /** `uSkyFogDeckGain` (analytic fog): DISTRICT_AIR_AVENUE_DECK_GAIN x `deckScale`. */
  readonly analyticDeckGain: number;
  /** `uSkyFogDeckScale` (volume pass): the multiplier on the volume deck term. 1 is the avenue deck. */
  readonly deckScale: number;
  /** `uSkyFogSmogScale` (volume pass): the district smog scale before the height rule. 1 is the avenue smog. */
  readonly smogScale: number;
  /** `uSkyFogSmogDeckY` (volume pass): the district deck height the smog height rule counts from, metres. */
  readonly smogDeckY: number;
}

/** The avenue air: today's values. */
const AVENUE_DISTRICT_AIR: DistrictAir = { fogTintRgb: [1, 1, 1], fogDeckGain: 1, smogScale: 1, smogDeckY: 0 };

/**
 * The uniform values of one air sample: the mix with the avenue air by its `urbanWeight`, then the
 * unit of each value. At weight 0 the values are the avenue values. Pure.
 */
export function districtAirUniforms(air: DistrictAirSample): DistrictAirUniforms {
  const bound = mixDistrictAir(AVENUE_DISTRICT_AIR, air, air.urbanWeight);
  return {
    fogChromaRgb: bound.fogTintRgb,
    fogWeight: air.urbanWeight,
    analyticDeckGain: DISTRICT_AIR_AVENUE_DECK_GAIN * bound.fogDeckGain,
    deckScale: bound.fogDeckGain,
    smogScale: bound.smogScale,
    smogDeckY: bound.smogDeckY,
  };
}

/** Rec. 709 luminance of a linear RGB colour. */
export function airLuminance(colour: DistrictAirTint): number {
  return LUMA[0] * colour[0] + LUMA[1] * colour[1] + LUMA[2] * colour[2];
}

/**
 * The fog colour with the district chroma. At weight 0 the colour is returned unchanged, value for value.
 * At weight 1 the colour takes the chroma's hue and keeps its own luminance. Between, it mixes linearly.
 * The luminance is kept at every weight, because both ends keep it. This is the CPU twin of
 * `skyriverAirTinted` in the fog shader.
 */
export function applyAirTint(colour: DistrictAirTint, chroma: DistrictAirTint, weight: number): DistrictAirTint {
  const w = requireFinite(weight, 'DISTRICT_AIR_WEIGHT_NOT_FINITE');
  if (w < 0 || w > 1) fail('DISTRICT_AIR_WEIGHT_RANGE');
  if (w === 0) return colour;
  const yColour = airLuminance(colour);
  const yChroma = airLuminance(chroma);
  if (!(yChroma > LUMA_FLOOR)) fail('DISTRICT_AIR_CHROMA_DARK');
  const k = yColour / yChroma;
  const target: DistrictAirTint = [chroma[0] * k, chroma[1] * k, chroma[2] * k];
  return [
    colour[0] + (target[0] - colour[0]) * w,
    colour[1] + (target[1] - colour[1]) * w,
    colour[2] + (target[2] - colour[2]) * w,
  ];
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
