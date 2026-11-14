/**
 * @file structureMaterial.ts — Seeded material profiles, Float32 card codec,
 * combined Rec.709 material luminance bounds, and interior stage weight invariants.
 *
 * R25 structure material & interior stages.
 */

import { getFrameTimeline } from '../diagnostics/frameTimeline';
import { interiorDepthWeight, SKYRIVER_INTERIOR_FADE } from './interiorResponse.js';
import { CANYON_LOOP_LENGTH_M } from './canyonWarp.js';
import {
  deriveSkyriverDistrictModel,
  skyriverDistrictAt,
  skyriverDistrictUnitHue,
  skyriverInGreenGroup,
  type SkyriverDistrictModel,
} from './districts.js';

export const REC709_LUMINANCE_WEIGHTS = Object.freeze([0.2126, 0.7152, 0.0722] as const);

export const STRUCTURE_MATERIAL_GAIN_RANGE = Object.freeze([0.82, 1.18] as const);

/** Family separation is outside the residual weather and face guard. Mean family gain is one. */
export const STRUCTURE_MATERIAL_FAMILY_GAINS = Object.freeze([0.4, 0.9, 2.1, 0.6] as const);
/** Shared non-emissive base gain. Family ratios are unchanged. */
export const STRUCTURE_MATERIAL_BASE_GAIN = 0.65;
export const STRUCTURE_MATERIAL_COMBINED_GAIN_RANGE = Object.freeze([
  STRUCTURE_MATERIAL_GAIN_RANGE[0] * Math.min(...STRUCTURE_MATERIAL_FAMILY_GAINS) * STRUCTURE_MATERIAL_BASE_GAIN,
  STRUCTURE_MATERIAL_GAIN_RANGE[1] * Math.max(...STRUCTURE_MATERIAL_FAMILY_GAINS) * STRUCTURE_MATERIAL_BASE_GAIN,
] as const);

export const STRUCTURE_MATERIAL_FAMILIES = 4;

/** Cell pitches use units of 0.125 m. Pane widths use 1/1024 cell units. */
export const WINDOW_CELL_FAMILIES = Object.freeze([
  Object.freeze({ name: 'dense fine', widthBase: 36, widthStep: 2, heightBase: 30, heightStep: 2, paneWidthBase: 368, paneWidthStep: 8 }),
  Object.freeze({ name: 'wide sparse', widthBase: 72, widthStep: 5, heightBase: 36, heightStep: 2, paneWidthBase: 450, paneWidthStep: 8 }),
  Object.freeze({ name: 'tall narrow', widthBase: 36, widthStep: 2, heightBase: 56, heightStep: 4, paneWidthBase: 320, paneWidthStep: 8 }),
  Object.freeze({ name: 'medium grid', widthBase: 52, widthStep: 3, heightBase: 40, heightStep: 2, paneWidthBase: 404, paneWidthStep: 8 }),
] as const);

export interface WindowCellProfile {
  readonly family: number;
  readonly widthM: number;
  readonly heightM: number;
  /** Half extents in cell units. */
  readonly paneHalfWidth: number;
  readonly paneHalfHeight: number;
}

/** One owner controls every facade cell on its building. */
export function windowCellProfile(q: number): WindowCellProfile {
  const family = Math.floor(q / 16384);
  const row = WINDOW_CELL_FAMILIES[family]!;
  // The largest integer is 4,112,230, below the Float32 exact limit.
  const owner = ((q % 16384) * 251 + 97) % 16384;
  const widthChoice = owner % 5;
  const heightChoice = Math.floor(owner / 5) % 5;
  const paneChoice = Math.floor(owner / 25) % 5;
  const paneHalfWidth = (row.paneWidthBase + row.paneWidthStep * paneChoice) / 1024;
  return {
    family,
    widthM: (row.widthBase + row.widthStep * widthChoice) / 8,
    heightM: (row.heightBase + row.heightStep * heightChoice) / 8,
    paneHalfWidth,
    paneHalfHeight: Math.fround(Math.fround(0.41 * 0.29) / paneHalfWidth),
  };
}

/** The CPU table also defines the vertex shader profile. */
export const WINDOW_CELL_PROFILE_GLSL = /* glsl */ `
vec4 windowCellProfile( float q ) {
  float family = floor( q / 16384.0 );
  float owner = mod( mod( q, 16384.0 ) * 251.0 + 97.0, 16384.0 );
  float widthChoice = mod( owner, 5.0 );
  float heightChoice = mod( floor( owner / 5.0 ), 5.0 );
  float paneChoice = mod( floor( owner / 25.0 ), 5.0 );
  vec4 cell = vec4( 0.0 );
${WINDOW_CELL_FAMILIES.map((row, i) => `  ${i === 0 ? 'if' : 'else if'} ( family < ${(i + 0.5).toFixed(1)} ) {
    cell.x = ( ${row.widthBase}.0 + ${row.widthStep}.0 * widthChoice ) / 8.0;
    cell.y = ( ${row.heightBase}.0 + ${row.heightStep}.0 * heightChoice ) / 8.0;
    cell.z = ( ${row.paneWidthBase}.0 + ${row.paneWidthStep}.0 * paneChoice ) / 1024.0;
  }`).join('\n')}
  cell.w = ${Math.fround(0.41 * 0.29)} / cell.z;
  return cell;
}
`;

export interface StructureMaterialProfile {
  readonly family: number;
  readonly base: number;
  readonly weather: number;
  readonly edge: number;
  readonly faceBias: number;
  readonly chroma: readonly [number, number, number];
}

export interface CardCodecResult {
  readonly variant: number;
  readonly q: number;
}

export interface StageWeightsInput {
  readonly mode: string;
  readonly strength: number;
  readonly grazing: number;
  readonly isSide: number;
  readonly cellPixels: number;
  readonly viewDepth: number;
}

export interface StageWeightsResult {
  readonly s: number;
  readonly f: number;
}

function clamp01(x: number): number {
  return Math.min(1, Math.max(0, x));
}

function smooth(a: number, b: number, x: number): number {
  const k = clamp01((x - a) / (b - a));
  return k * k * (3 - 2 * k);
}

/** Quantize a Float32 owner seed into an integer q in [0, 65535]. */
export function quantize(seed32: number): number {
  const f32 = Math.fround(seed32);
  const clamped = Math.min(Math.max(f32, 0), 1 - 1 / 65536);
  return Math.floor(clamped * 65536);
}

/** Encode atlas variant (0..63) and quantized seed q (0..65535) into packed Float32. */
export function encodeCard(variant: number, q: number): number {
  return Math.fround(variant + (q + 0.5) / 65536);
}

/** Decode packed Float32 into integer atlas variant and quantized seed q. */
export function decodeCard(packed: number): CardCodecResult {
  const p = Math.fround(packed);
  const variant = Math.floor(p);
  const q = Math.floor((p - variant) * 65536);
  return { variant, q };
}

/** Weak family chroma vectors in linear Rec.709 space. */
const FAMILY_CHROMA: readonly (readonly [number, number, number])[] = Object.freeze([
  Object.freeze([0.95, 1.0, 1.05] as const),
  Object.freeze([0.9, 1.0, 1.15] as const),
  Object.freeze([1.12, 0.98, 0.82] as const),
  Object.freeze([0.92, 1.0, 1.2] as const),
]);

const FAMILY_EDGE_BASE = Object.freeze([1.0, 1.10, 0.90, 1.0] as const);


/** Hue directions and fixed chroma factors for non-emissive material. */
export const MATERIAL_CHROMA_FAMILIES = Object.freeze([
  Object.freeze({ hue: Object.freeze([0.08, 0.12, 1.5] as const), factor: 4.0 }),
  Object.freeze({ hue: Object.freeze([1.1, 0.8, 0.9] as const), factor: 2.0 }),
  Object.freeze({ hue: Object.freeze([0.84, 1.08, 0.83] as const), factor: 0.75 }),
  Object.freeze({ hue: Object.freeze([1.68, 0.94, 0.52] as const), factor: 1.5 }),
] as const);

/** RGB reconstruction can differ from retained Y by eight Float32 ULPs. */
export const MATERIAL_CHROMA_NEAR_ZERO_BOUND = 1e-12;

export interface MaterialChromaResult {
  readonly rgb: readonly [number, number, number];
  readonly retainedY: number;
}

const CHROMA_RB_WEIGHT = REC709_LUMINANCE_WEIGHTS[0] + REC709_LUMINANCE_WEIGHTS[2];

function materialChromaDirection(family: number): readonly [number, number] {
  const hue = MATERIAL_CHROMA_FAMILIES[family]!.hue;
  const u = hue[0] - hue[2];
  const v = hue[1] - (REC709_LUMINANCE_WEIGHTS[0] * hue[0]
    + REC709_LUMINANCE_WEIGHTS[2] * hue[2]) / CHROMA_RB_WEIGHT;
  const radius = Math.hypot(u, v);
  return [Math.fround(u / radius), Math.fround(v / radius)];
}

/** Rotate chroma while the retained Float32 Y stays unchanged. */
export function rotateMaterialChroma(
  base: readonly [number, number, number], family: number, protection: number,
): MaterialChromaResult {
  const retainedY = Math.fround(linearLuminance(base));
  if (protection >= 1 || retainedY <= MATERIAL_CHROMA_NEAR_ZERO_BOUND) {
    return { rgb: base, retainedY };
  }
  const u = base[0] - base[2];
  const v = base[1] - (REC709_LUMINANCE_WEIGHTS[0] * base[0]
    + REC709_LUMINANCE_WEIGHTS[2] * base[2]) / CHROMA_RB_WEIGHT;
  const direction = materialChromaDirection(family);
  const radius = Math.hypot(u, v) * MATERIAL_CHROMA_FAMILIES[family]!.factor;
  const weight = 1 - clamp01(protection);
  const rotatedU = u + (direction[0] * radius - u) * weight;
  const rotatedV = v + (direction[1] * radius - v) * weight;
  const delta = [
    REC709_LUMINANCE_WEIGHTS[2] / CHROMA_RB_WEIGHT * rotatedU - REC709_LUMINANCE_WEIGHTS[1] * rotatedV,
    CHROMA_RB_WEIGHT * rotatedV,
    -REC709_LUMINANCE_WEIGHTS[0] / CHROMA_RB_WEIGHT * rotatedU - REC709_LUMINANCE_WEIGHTS[1] * rotatedV,
  ] as const;
  const ceiling = Math.max(1, ...base);
  let gamut = 1;
  for (const channel of delta) {
    if (channel < 0) gamut = Math.min(gamut, retainedY / -channel);
    if (channel > 0) gamut = Math.min(gamut, (ceiling - retainedY) / channel);
  }
  return {
    rgb: [
      Math.fround(retainedY + delta[0] * gamut),
      Math.fround(retainedY + delta[1] * gamut),
      Math.fround(retainedY + delta[2] * gamut),
    ],
    retainedY,
  };
}

/** This chunk leaves the existing material profile and normalization unchanged. */
export const MATERIAL_CHROMA_GLSL = /* glsl */ `
vec3 rotateMaterialChroma( vec3 base, float family, float protection, out float retainedY ) {
  retainedY = dot( base, REC709_LUMA );
  if ( protection >= 1.0 || retainedY <= ${MATERIAL_CHROMA_NEAR_ZERO_BOUND} ) return base;
  vec2 uv = vec2( base.r - base.b,
    base.g - ( 0.2126 * base.r + 0.0722 * base.b ) / ${CHROMA_RB_WEIGHT} );
  vec2 direction = vec2( 0.0 );
  float factor = 1.0;
${MATERIAL_CHROMA_FAMILIES.map((row, i) => `  ${i === 0 ? 'if' : 'else if'} ( family < ${(i + 0.5).toFixed(1)} ) {
    direction = vec2( ${materialChromaDirection(i).join(', ')} );
    factor = ${row.factor.toFixed(2)};
  }`).join('\n')}
  vec2 rotated = mix( uv, direction * length( uv ) * factor, 1.0 - clamp( protection, 0.0, 1.0 ) );
  vec3 delta = vec3(
    ${REC709_LUMINANCE_WEIGHTS[2] / CHROMA_RB_WEIGHT} * rotated.x - 0.7152 * rotated.y,
    ${CHROMA_RB_WEIGHT} * rotated.y,
    -${REC709_LUMINANCE_WEIGHTS[0] / CHROMA_RB_WEIGHT} * rotated.x - 0.7152 * rotated.y );
  float ceiling = max( 1.0, max( base.r, max( base.g, base.b ) ) );
  float gamut = 1.0;
  for ( int i = 0; i < 3; i ++ ) {
    if ( delta[i] < 0.0 ) gamut = min( gamut, retainedY / -delta[i] );
    if ( delta[i] > 0.0 ) gamut = min( gamut, ( ceiling - retainedY ) / delta[i] );
  }
  return vec3( retainedY ) + delta * gamut;
}

float materialChromaProtection( vec3 base, vec3 total ) {
  float maximum = max( total.r, max( total.g, total.b ) );
  vec3 localLight = max( total - base, vec3( 0.0 ) );
  float lightMaximum = max( localLight.r, max( localLight.g, localLight.b ) );
  float lightRatio = lightMaximum / max( dot( base, REC709_LUMA ), 1e-6 );
  return max( smoothstep( 0.02, 0.04, maximum ), smoothstep( 0.1, 0.25, lightRatio ) );
}
`;

/** Pure material profile derived deterministically from quantized seed q. */
export function profile(q: number): StructureMaterialProfile {
  const family = q >>> 14;
  const low14 = q & 0x3fff;
  const sinB = Math.sin(low14 * 12.9898 + 78.233) * 43758.5453;
  const b = (sinB - Math.floor(sinB)) * 2 - 1;
  const sinW = Math.sin(low14 * 39.346 + 11.135) * 43758.5453;
  const w = (sinW - Math.floor(sinW)) * 2 - 1;
  const sinF = Math.sin(low14 * 73.156 + 45.197) * 43758.5453;
  const faceBias = (sinF - Math.floor(sinF)) * 2 - 1;
  const edge = Math.min(1.12, Math.max(0.88, FAMILY_EDGE_BASE[family]! + 0.04 * b));
  return {
    family,
    base: Math.min(1, Math.max(-1, b)),
    weather: Math.min(1, Math.max(-1, w)),
    edge,
    faceBias: Math.min(1, Math.max(-1, faceBias)),
    chroma: FAMILY_CHROMA[family]!,
  };
}

/** Linear Rec.709 luminance Y from RGB. */
export function linearLuminance(rgb: readonly [number, number, number]): number {
  return rgb[0] * REC709_LUMINANCE_WEIGHTS[0]
    + rgb[1] * REC709_LUMINANCE_WEIGHTS[1]
    + rgb[2] * REC709_LUMINANCE_WEIGHTS[2];
}

/**
 * Normalizes proposed material C1 so that its Rec.709 luminance matches
 * Y(C0) * gain, where gain = clamp(1 + 0.12*b + 0.04*w + 0.02*f, 0.82, 1.18).
 */
export function normalizeMaterial(
  c0: readonly [number, number, number],
  proposed: readonly [number, number, number],
  base: number,
  weather: number,
  face: number,
): [number, number, number] {
  const b = Math.max(-1, Math.min(1, base));
  const w = Math.max(-1, Math.min(1, weather));
  const f = Math.max(-1, Math.min(1, face));
  const gain = Math.max(0.82, Math.min(1.18, 1 + 0.12 * b + 0.04 * w + 0.02 * f));
  const y0 = linearLuminance(c0);
  if (y0 <= 0 || !Number.isFinite(y0)) return [0, 0, 0];
  const y1 = linearLuminance(proposed);
  if (y1 <= 0 || !Number.isFinite(y1)) {
    return [c0[0] * gain, c0[1] * gain, c0[2] * gain];
  }
  const scale = (y0 * gain) / y1;
  return [
    Math.max(0, proposed[0] * scale),
    Math.max(0, proposed[1] * scale),
    Math.max(0, proposed[2] * scale),
  ];
}

/** Apply the family gain and shared base gain to normalized non-emissive material. */
export function normalizeFamilyMaterial(
  c0: readonly [number, number, number], proposed: readonly [number, number, number],
  base: number, weather: number, face: number, family: number,
): [number, number, number] {
  if (!Number.isInteger(family) || family < 0 || family >= STRUCTURE_MATERIAL_FAMILIES) {
    throw new Error('SKYRIVER_STRUCTURE_MATERIAL_FAMILY_INVALID');
  }
  const normalized = normalizeMaterial(c0, proposed, base, weather, face);
  const gain = STRUCTURE_MATERIAL_FAMILY_GAINS[family]! * STRUCTURE_MATERIAL_BASE_GAIN;
  return [normalized[0] * gain, normalized[1] * gain, normalized[2] * gain];
}

/** Continuous monotonic interior stage weights: S for silhouette, F for furniture detail. */
export function stageWeights(input: StageWeightsInput): StageWeightsResult {
  const { mode, strength, grazing, isSide, cellPixels, viewDepth } = input;
  if (mode === 'off' || strength <= 0 || isSide <= 0 || grazing <= 0) {
    return { s: 0, f: 0 };
  }
  const band = mode === 'near' ? SKYRIVER_INTERIOR_FADE.near : SKYRIVER_INTERIOR_FADE.full;
  const dS = interiorDepthWeight(viewDepth, band[0], band[1]);
  const s = clamp01(strength * dS * grazing * isSide);
  if (s <= 0) {
    return { s: 0, f: 0 };
  }
  const dF = interiorDepthWeight(viewDepth, 0.4 * band[0], band[0]);
  const pF = smooth(4, 10, cellPixels);
  const f = clamp01(s * dF * pF);
  return { s, f };
}

/** GLSL routines implementing the shader-side structure material & stages. */
export const SKYRIVER_STRUCTURE_MATERIAL_GLSL = /* glsl */ `
const vec3 REC709_LUMA = vec3( 0.2126, 0.7152, 0.0722 );

float quantizeMaterialSeed( float seed32 ) {
  return floor( clamp( seed32, 0.0, 1.0 - 1.0 / 65536.0 ) * 65536.0 );
}

vec3 normalizeMaterial( vec3 c0, vec3 proposed, float b, float w, float f ) {
  float gain = clamp( 1.0 + 0.12 * b + 0.04 * w + 0.02 * f, 0.82, 1.18 );
  float y0 = dot( c0, REC709_LUMA );
  if ( y0 <= 0.0 ) return vec3( 0.0 );
  float y1 = dot( proposed, REC709_LUMA );
  if ( y1 <= 1e-12 ) return c0 * gain;
  return proposed * ( ( y0 * gain ) / y1 );
}

float structureFamilyGain(float family) {
${STRUCTURE_MATERIAL_FAMILY_GAINS.map((gain, i) => `  if (family < ${(i + 0.5).toFixed(1)}) return ${gain.toFixed(2)};`).join('\n')}
  return 1.0;
}
vec3 normalizeFamilyMaterial(vec3 c0, vec3 proposed, float b, float w, float f, float family) {
  return normalizeMaterial(c0, proposed, b, w, f) * (structureFamilyGain(family) * ${STRUCTURE_MATERIAL_BASE_GAIN.toFixed(2)});
}

void structureMaterialProfile( float q, float faceId, out float family, out float b, out float w, out float f, out float edge, out vec3 chroma ) {
  family = floor( q / 16384.0 );
  float low14 = mod( q, 16384.0 );
  float hashB = fract( sin( low14 * 12.9898 + 78.233 ) * 43758.5453 );
  b = hashB * 2.0 - 1.0;
  float hashW = fract( sin( low14 * 39.346 + 11.135 ) * 43758.5453 );
  w = hashW * 2.0 - 1.0;
  float hashF = fract( sin( low14 * 73.156 + 45.197 + faceId * 17.3 ) * 43758.5453 );
  f = hashF * 2.0 - 1.0;

  if ( family < 0.5 ) {
    chroma = vec3( ${FAMILY_CHROMA[0]!.join(', ')} );
    edge = clamp( 1.0 + 0.04 * b, 0.88, 1.12 );
  } else if ( family < 1.5 ) {
    chroma = vec3( ${FAMILY_CHROMA[1]!.join(', ')} );
    edge = clamp( 1.10 + 0.04 * b, 0.88, 1.12 );
  } else if ( family < 2.5 ) {
    chroma = vec3( ${FAMILY_CHROMA[2]!.join(', ')} );
    edge = clamp( 0.90 + 0.04 * b, 0.88, 1.12 );
  } else {
    chroma = vec3( ${FAMILY_CHROMA[3]!.join(', ')} );
    edge = clamp( 1.0 + 0.04 * b, 0.88, 1.12 );
  }
}
`;

export interface WindowPaneProfile {
  readonly family: number;
  readonly secondary: number;
  readonly bandFloors: 3 | 4;
  readonly corner: 0 | 1;
}

/** Return the pane grammar profile from the owner seed, apart from its material family. */
export function windowPaneProfile(q: number): WindowPaneProfile {
  // The largest intermediate is 4,112,230, below the Float32 exact integer limit.
  const owner = ((q % 16384) * 251 + 97) % 16384;
  const family = owner % 4;
  const secondary = (family + 1 + Math.floor(owner / 4) % 3) % 4;
  return {
    family,
    secondary,
    bandFloors: 3 + Math.floor(owner / 12) % 2 as 3 | 4,
    corner: Math.floor(owner / 24) % 2 as 0 | 1,
  };
}

/** This profile uses exact integer arithmetic on both CPU and GPU. */
export const WINDOW_PANE_PROFILE_GLSL = /* glsl */ `
vec4 windowPaneProfile( float q ) {
  float owner = mod( mod( q, 16384.0 ) * 251.0 + 97.0, 16384.0 );
  float family = mod( owner, 4.0 );
  float secondary = mod( family + 1.0 + mod( floor( owner / 4.0 ), 3.0 ), 4.0 );
  float bandFloors = 3.0 + mod( floor( owner / 12.0 ), 2.0 );
  float corner = mod( floor( owner / 24.0 ), 2.0 );
  return vec4( family, secondary, bandFloors, corner );
}
`;

/** R43c part 2: the vertical density gradient — lit floors thin and dim toward a seeded crown. */
export const WINDOW_DENSITY_GRADIENT = Object.freeze({
  /** Height fraction of a face where the crown thinning starts at its shallowest seed. */
  crownStartMin: 0.55,
  /** Seeded range of the crown start above its minimum. */
  crownStartRange: 0.3,
  /** Height fraction over which the lit share fades out at the crown. */
  crownFade: 0.22,
  /** Brightness factor at the very top of the fade (1 = no dimming). */
  crownDimFloor: 0.35,
});

/** Lit brightness factor within a facade face: 1 at the base, crownDimFloor at the very top. */
export function windowDensityTaper(heightFrac: number, seedHash: number): number {
  const g = WINDOW_DENSITY_GRADIENT;
  const t = Math.min(1, Math.max(0, (heightFrac - (g.crownStartMin + g.crownStartRange * seedHash)) / g.crownFade));
  return g.crownDimFloor + (1 - g.crownDimFloor) * (1 - t * t * (3 - 2 * t));
}

/** This mirror uses the same four constants as windowDensityTaper. */
export const WINDOW_DENSITY_GRADIENT_GLSL = /* glsl */ `
float windowDensityTaper( float heightFrac, float seedHash ) {
  float start = ${WINDOW_DENSITY_GRADIENT.crownStartMin} + ${WINDOW_DENSITY_GRADIENT.crownStartRange} * seedHash;
  float t = clamp( ( heightFrac - start ) / ${WINDOW_DENSITY_GRADIENT.crownFade}, 0.0, 1.0 );
  return ${WINDOW_DENSITY_GRADIENT.crownDimFloor} + ( 1.0 - ${WINDOW_DENSITY_GRADIENT.crownDimFloor} ) * ( 1.0 - t * t * ( 3.0 - 2.0 * t ) );
}
`;

/** R43c part 2: podium and base treatment — the lower floors form an active, brightly lit street-level podium. */
export const PODIUM_BASE_GRADIENT = Object.freeze({
  /** Height fraction of a face where the podium transition ends at its shallowest seed. */
  podiumStartMin: 0.06,
  /** Seeded range of the podium height above its minimum. */
  podiumStartRange: 0.08,
  /** Height fraction over which the podium transitions into the regular shaft. */
  podiumFade: 0.04,
  /** Activity and brightness boost factor at the very base of the podium. */
  podiumBoostFloor: 1.45,
});

/** Lit activity factor within a facade face: podiumBoostFloor at the base, falling smoothly to 1.0 above the podium. */
export function podiumBaseTaper(heightFrac: number, seedHash: number): number {
  const g = PODIUM_BASE_GRADIENT;
  const start = g.podiumStartMin + g.podiumStartRange * seedHash;
  const t = Math.min(1, Math.max(0, (heightFrac - start) / g.podiumFade));
  return 1.0 + (g.podiumBoostFloor - 1.0) * (1 - t * t * (3 - 2 * t));
}

/** This mirror uses the same four constants as podiumBaseTaper. */
export const PODIUM_BASE_GRADIENT_GLSL = /* glsl */ `
float podiumBaseTaper( float heightFrac, float seedHash ) {
  float start = ${PODIUM_BASE_GRADIENT.podiumStartMin} + ${PODIUM_BASE_GRADIENT.podiumStartRange} * seedHash;
  float t = clamp( ( heightFrac - start ) / ${PODIUM_BASE_GRADIENT.podiumFade}, 0.0, 1.0 );
  return 1.0 + ( ${PODIUM_BASE_GRADIENT.podiumBoostFloor} - 1.0 ) * ( 1.0 - t * t * ( 3.0 - 2.0 * t ) );
}
`;

/** R43c part 2: sky terraces at setbacks — an illuminated terrace band marking designed massing breaks. */
export const SKY_TERRACE_GRADIENT = Object.freeze({
  /** Height fraction of a face where the intermediate sky terrace band centers at shallowest seed. */
  terraceHeightMin: 0.38,
  /** Seeded range of the sky terrace center height above its minimum. */
  terraceHeightRange: 0.24,
  /** Half-height fraction of the illuminated sky terrace band. */
  terraceHalfWidth: 0.016,
  /** Extra illumination factor inside the sky terrace band. */
  terraceBoost: 1.4,
});

/** Extra luminance factor within a facade face: peaks at terraceBoost within the terrace band, 1.0 elsewhere. */
export function skyTerraceTaper(heightFrac: number, seedHash: number): number {
  const g = SKY_TERRACE_GRADIENT;
  const center = g.terraceHeightMin + g.terraceHeightRange * seedHash;
  const t = Math.min(1, Math.max(0, Math.abs(heightFrac - center) / g.terraceHalfWidth));
  return 1.0 + (g.terraceBoost - 1.0) * (1 - t * t * (3 - 2 * t));
}

/** This mirror uses the same four constants as skyTerraceTaper. */
export const SKY_TERRACE_GRADIENT_GLSL = /* glsl */ `
float skyTerraceTaper( float heightFrac, float seedHash ) {
  float center = ${SKY_TERRACE_GRADIENT.terraceHeightMin} + ${SKY_TERRACE_GRADIENT.terraceHeightRange} * seedHash;
  float t = clamp( abs( heightFrac - center ) / ${SKY_TERRACE_GRADIENT.terraceHalfWidth}, 0.0, 1.0 );
  return 1.0 + ( ${SKY_TERRACE_GRADIENT.terraceBoost} - 1.0 ) * ( 1.0 - t * t * ( 3.0 - 2.0 * t ) );
}
`;

/** R43c part 2: setback tiers — stepped massing breaks that give towers distinct volumetric tiers. */
export const SETBACK_TIERS_GRADIENT = Object.freeze({
  /** Height fraction of lower tier transition at shallowest seed. */
  tier1Base: 0.35,
  /** Seeded variation of the tier 1 transition height. */
  tier1Range: 0.10,
  /** Height fraction of upper tier transition at shallowest seed. */
  tier2Base: 0.70,
  /** Seeded variation of the tier 2 transition height. */
  tier2Range: 0.10,
  /** Half-width of the step transition between tiers. */
  stepHalfWidth: 0.02,
  /** Modulation factor for the lower tier (active, solid base). */
  lowerTierFactor: 1.15,
  /** Modulation factor for the mid tier (standard shaft). */
  midTierFactor: 1.0,
  /** Modulation factor for the upper tier (thinned crown setback). */
  upperTierFactor: 0.88,
});

/** Volumetric tier factor across a facade face: stepped values across setback tiers. */
export function setbackTiersTaper(heightFrac: number, seedHash: number): number {
  const g = SETBACK_TIERS_GRADIENT;
  const t1 = g.tier1Base + g.tier1Range * seedHash;
  const t2 = g.tier2Base + g.tier2Range * (1.0 - seedHash);
  const s1 = Math.min(1, Math.max(0, (heightFrac - (t1 - g.stepHalfWidth)) / (2 * g.stepHalfWidth)));
  const smooth1 = s1 * s1 * (3 - 2 * s1);
  const factor1 = g.lowerTierFactor + (g.midTierFactor - g.lowerTierFactor) * smooth1;
  const s2 = Math.min(1, Math.max(0, (heightFrac - (t2 - g.stepHalfWidth)) / (2 * g.stepHalfWidth)));
  const smooth2 = s2 * s2 * (3 - 2 * s2);
  return factor1 + (g.upperTierFactor - g.midTierFactor) * smooth2;
}

/** This mirror uses the same constants as setbackTiersTaper. */
export const SETBACK_TIERS_GRADIENT_GLSL = /* glsl */ `
float setbackTiersTaper( float heightFrac, float seedHash ) {
  float t1 = ${SETBACK_TIERS_GRADIENT.tier1Base.toFixed(2)} + ${SETBACK_TIERS_GRADIENT.tier1Range.toFixed(2)} * seedHash;
  float t2 = ${SETBACK_TIERS_GRADIENT.tier2Base.toFixed(2)} + ${SETBACK_TIERS_GRADIENT.tier2Range.toFixed(2)} * ( 1.0 - seedHash );
  float s1 = clamp( ( heightFrac - ( t1 - ${SETBACK_TIERS_GRADIENT.stepHalfWidth.toFixed(2)} ) ) / ( 2.0 * ${SETBACK_TIERS_GRADIENT.stepHalfWidth.toFixed(2)} ), 0.0, 1.0 );
  float smooth1 = s1 * s1 * ( 3.0 - 2.0 * s1 );
  float factor1 = ${SETBACK_TIERS_GRADIENT.lowerTierFactor.toFixed(2)} + ( ${SETBACK_TIERS_GRADIENT.midTierFactor.toFixed(2)} - ${SETBACK_TIERS_GRADIENT.lowerTierFactor.toFixed(2)} ) * smooth1;
  float s2 = clamp( ( heightFrac - ( t2 - ${SETBACK_TIERS_GRADIENT.stepHalfWidth.toFixed(2)} ) ) / ( 2.0 * ${SETBACK_TIERS_GRADIENT.stepHalfWidth.toFixed(2)} ), 0.0, 1.0 );
  float smooth2 = s2 * s2 * ( 3.0 - 2.0 * s2 );
  return factor1 + ( ${SETBACK_TIERS_GRADIENT.upperTierFactor.toFixed(2)} - ${SETBACK_TIERS_GRADIENT.midTierFactor.toFixed(2)} ) * smooth2;
}
`;

/** R43c part 2: shaft taper — a narrowing taper toward the top that gives towers visual height. */
export const SHAFT_TAPER_GRADIENT = Object.freeze({
  /** Height fraction where the shaft taper starts at shallowest seed. */
  taperStartMin: 0.18,
  /** Seeded range of the taper start height. */
  taperStartRange: 0.16,
  /** Minimum luminance factor at the very top of the shaft taper. */
  taperFloor: 0.72,
});

/** Continuous shaft taper factor across a facade face: 1.0 at base, falling smoothly to taperFloor at the top. */
export function shaftTaperFactor(heightFrac: number, seedHash: number): number {
  const g = SHAFT_TAPER_GRADIENT;
  const start = g.taperStartMin + g.taperStartRange * seedHash;
  const t = Math.min(1, Math.max(0, (heightFrac - start) / (1.0 - start)));
  return 1.0 - (1.0 - g.taperFloor) * (t * t * (3 - 2 * t));
}

/** This mirror uses the same constants as shaftTaperFactor. */
export const SHAFT_TAPER_GRADIENT_GLSL = /* glsl */ `
float shaftTaperFactor( float heightFrac, float seedHash ) {
  float start = ${SHAFT_TAPER_GRADIENT.taperStartMin} + ${SHAFT_TAPER_GRADIENT.taperStartRange} * seedHash;
  float t = clamp( ( heightFrac - start ) / ( 1.0 - start ), 0.0, 1.0 );
  return 1.0 - ( 1.0 - ${SHAFT_TAPER_GRADIENT.taperFloor} ) * ( t * t * ( 3.0 - 2.0 * t ) );
}
`;

/** R43c part 2: crown vocabulary — seeded roofline signatures with mechanical penthouse, stepped cap, or lantern lighting. */
export const CROWN_VOCABULARY_GRADIENT = Object.freeze({
  /** Height fraction where the crown signature begins. */
  crownZoneMin: 0.88,
  /** Seeded variation of the crown zone start height. */
  crownZoneRange: 0.05,
  /** Lantern crown boost factor (brightly illuminated lantern). */
  lanternBoost: 1.55,
  /** Stepped crown modulation factor. */
  steppedBoost: 1.25,
  /** Mechanical penthouse attenuation factor (recessed dark penthouse). */
  penthouseDim: 0.65,
});

/** Crown vocabulary factor across the upper roofline: distinct treatments seeded per tower. */
export function crownVocabularyTaper(heightFrac: number, seedHash: number): number {
  const g = CROWN_VOCABULARY_GRADIENT;
  const start = g.crownZoneMin + g.crownZoneRange * (seedHash % 0.5) * 2;
  const t = Math.min(1, Math.max(0, (heightFrac - start) / (1.0 - start)));
  const smooth = t * t * (3 - 2 * t);
  if (seedHash < 0.33) {
    return 1.0 + (g.lanternBoost - 1.0) * smooth;
  } else if (seedHash < 0.67) {
    const stepT = Math.min(1, Math.max(0, (heightFrac - (start + 0.04)) / (1.0 - start - 0.04)));
    const stepSmooth = stepT * stepT * (3 - 2 * stepT);
    return 1.0 + (g.steppedBoost - 1.0) * stepSmooth;
  } else {
    return 1.0 - (1.0 - g.penthouseDim) * smooth;
  }
}

/** This mirror uses the same constants as crownVocabularyTaper. */
export const CROWN_VOCABULARY_GRADIENT_GLSL = /* glsl */ `
float crownVocabularyTaper( float heightFrac, float seedHash ) {
  float start = ${CROWN_VOCABULARY_GRADIENT.crownZoneMin} + ${CROWN_VOCABULARY_GRADIENT.crownZoneRange} * mod( seedHash, 0.5 ) * 2.0;
  float t = clamp( ( heightFrac - start ) / ( 1.0 - start ), 0.0, 1.0 );
  float smoothT = t * t * ( 3.0 - 2.0 * t );
  if ( seedHash < 0.33 ) {
    return 1.0 + ( ${CROWN_VOCABULARY_GRADIENT.lanternBoost} - 1.0 ) * smoothT;
  } else if ( seedHash < 0.67 ) {
    float stepT = clamp( ( heightFrac - ( start + 0.04 ) ) / ( 1.0 - start - 0.04 ), 0.0, 1.0 );
    float stepSmooth = stepT * stepT * ( 3.0 - 2.0 * stepT );
    return 1.0 + ( ${CROWN_VOCABULARY_GRADIENT.steppedBoost} - 1.0 ) * stepSmooth;
  } else {
    return 1.0 - ( 1.0 - ${CROWN_VOCABULARY_GRADIENT.penthouseDim} ) * smoothT;
  }
}
`;

/** R43c part 2: fins and pilasters — vertical ribs at edges and bays providing edge separation and relief. */
export const FINS_PILASTERS_GRADIENT = Object.freeze({
  /** Relative edge width of corner pilasters across the facade face. */
  pilasterWidth: 0.035,
  /** Luminance / relief boost factor at edge pilasters. */
  pilasterBoost: 1.35,
  /** Base frequency of vertical fin ribs across bays. */
  bayFinFrequency: 12.0,
  /** Modulation amplitude of vertical bay fin ribs. */
  bayFinModulation: 0.15,
});

/** Fins and pilasters factor across facade width: edge pilasters and periodic bay ribs. */
export function finsPilastersTaper(uFrac: number, seedHash: number): number {
  const g = FINS_PILASTERS_GRADIENT;
  const edgeDist = Math.min(uFrac, 1.0 - uFrac);
  const pilasterT = Math.min(1, Math.max(0, edgeDist / g.pilasterWidth));
  const pilasterFactor = 1.0 + (g.pilasterBoost - 1.0) * (1 - pilasterT * pilasterT * (3 - 2 * pilasterT));
  const bayPhase = uFrac * g.bayFinFrequency * (1.0 + 0.5 * seedHash);
  const finRib = 1.0 + g.bayFinModulation * Math.cos(bayPhase * 2 * Math.PI);
  return pilasterFactor * finRib;
}

/** This mirror uses the same constants as finsPilastersTaper. */
export const FINS_PILASTERS_GRADIENT_GLSL = /* glsl */ `
float finsPilastersTaper( float uFrac, float seedHash ) {
  float edgeDist = min( uFrac, 1.0 - uFrac );
  float pilasterT = clamp( edgeDist / ${FINS_PILASTERS_GRADIENT.pilasterWidth.toFixed(3)}, 0.0, 1.0 );
  float pilasterFactor = 1.0 + ( ${FINS_PILASTERS_GRADIENT.pilasterBoost.toFixed(2)} - 1.0 ) * ( 1.0 - pilasterT * pilasterT * ( 3.0 - 2.0 * pilasterT ) );
  float bayPhase = uFrac * ${FINS_PILASTERS_GRADIENT.bayFinFrequency.toFixed(1)} * ( 1.0 + 0.5 * seedHash );
  float finRib = 1.0 + ${FINS_PILASTERS_GRADIENT.bayFinModulation.toFixed(2)} * cos( bayPhase * 6.2831853 );
  return pilasterFactor * finRib;
}
`;

/** One rectangular room belongs to each pane in a band and bay. */
export const WINDOW_PANE_GEOMETRY_GLSL = /* glsl */ `
struct WindowPane {
  vec2 uv;
  vec2 roomSize;
  vec2 bayId;
  vec2 roomId;
  float sd;
  float area;
};

WindowPane windowPaneGeometry(
  vec2 surf, vec2 cellSize, vec2 faceHalf, float floorWorldOffset, vec4 profile
) {
  const float area = 0.4756;
  float floorIndex = floor( ( surf.y + floorWorldOffset ) / cellSize.y );
  float bandIndex = floor( floorIndex / profile.z );
  float family = mod( bandIndex, 2.0 ) < 0.5 ? profile.x : profile.y;
  float bayWidth;
  if ( family < 0.5 ) bayWidth = clamp( 3.0 * cellSize.x, 2.0 * cellSize.y, 2.9 * cellSize.y );
  else if ( family < 1.5 ) bayWidth = clamp( cellSize.x, 0.8 * cellSize.y, 1.25 * cellSize.y );
  else if ( family < 2.5 ) bayWidth = clamp( cellSize.x, 0.7 * cellSize.y, 1.2 * cellSize.y );
  else bayWidth = clamp( cellSize.x, 0.59 * cellSize.y, 0.82 * cellSize.y );
  float bayX = floor( ( surf.x + faceHalf.x ) / bayWidth );
  float bayStart = bayX * bayWidth - faceHalf.x;
  float bayLocal = ( surf.x - bayStart ) / bayWidth;
  float paneId = 0.0;
  vec2 center = vec2( bayStart + 0.5 * bayWidth,
    ( floorIndex + 0.5 ) * cellSize.y - floorWorldOffset );
  vec2 size;
  if ( family < 0.5 ) {
    float paneShare;
    if ( bayLocal < 0.2 ) { paneShare = 0.2; center.x = bayStart + 0.1 * bayWidth; }
    else if ( bayLocal < 0.8 ) { paneShare = 0.6; paneId = 1.0; }
    else { paneShare = 0.2; paneId = 2.0; center.x = bayStart + 0.9 * bayWidth; }
    size = vec2( paneShare * bayWidth * area / 0.72, 0.72 * cellSize.y );
  } else if ( family < 1.5 ) {
    size = vec2( 0.97 * bayWidth, area / 0.97 * cellSize.y );
  } else if ( family < 2.5 ) {
    if ( mod( bayX, 2.0 ) < 0.5 ) {
      size = vec2( area / 0.86 * bayWidth, 0.86 * cellSize.y );
    } else {
      paneId = step( 0.5, fract( ( surf.y + floorWorldOffset ) / cellSize.y ) );
      center.y = ( floorIndex + 0.25 + 0.5 * paneId ) * cellSize.y - floorWorldOffset;
      size = vec2( area / 0.68 * bayWidth, 0.34 * cellSize.y );
    }
  } else {
    size = vec2( area / 0.89 * bayWidth, 0.89 * cellSize.y );
  }
  float cornerBay = step( faceHalf.x - 1.25 * bayWidth, abs( bayStart + 0.5 * bayWidth ) );
  if ( cornerBay > 0.5 && profile.w > 0.5 ) {
    center = vec2( bayStart + 0.5 * bayWidth, ( floorIndex + 0.5 ) * cellSize.y - floorWorldOffset );
    size = vec2( area / 0.8 * bayWidth, 0.8 * cellSize.y );
    paneId = 3.0;
  } else if ( cornerBay > 0.5 ) {
    float aspect = size.x / size.y;
    float stretch = min( 1.12, sqrt( 2.5 / aspect ) );
    size *= vec2( stretch, 1.0 / stretch );
  }
  WindowPane pane;
  vec2 local = surf - center;
  vec2 edge = abs( local ) - 0.5 * size;
  pane.uv = local / size + 0.5;
  pane.roomSize = size;
  pane.bayId = vec2( bayX, floorIndex );
  pane.roomId = vec2( bayX * 4.0 + paneId, floorIndex );
  pane.sd = ( length( max( edge, vec2( 0.0 ) ) ) + min( max( edge.x, edge.y ), 0.0 ) ) / cellSize.y;
  pane.area = area;
  return pane;
}
`;

/**
 * 1-D corridor probe ring constants.
 * Single source of truth for CPU and GPU evaluation.
 */
export const CORRIDOR_PROBE_CONSTANTS = Object.freeze({
  stationCount: 64,
  loopLengthM: CANYON_LOOP_LENGTH_M,
  stationSpacingM: CANYON_LOOP_LENGTH_M / 64,
  sunColor: Object.freeze([0.18, 0.22, 0.28] as const),
  sunAngle: 0.85,
  bounceScale: 0.55,
  shadowScale: 0.45,
  skyBaseColor: Object.freeze([0.014, 0.022, 0.044] as const),
  fogGlowBase: Object.freeze([0.004, 0.005, 0.007] as const),
  districtBaseGroundAlbedo: Object.freeze([0.012, 0.012, 0.014] as const),
  neonStripWeight: 0.045,
  districtSkyWeight: 0.25,
  lowAmbientScale: 0.4,
});

export interface CorridorProbeStation {
  readonly routeV: number;
  readonly districtId: number;
  readonly unitHue: readonly [number, number, number];
  readonly neonDensity: number;
  readonly skyColor: readonly [number, number, number];
  readonly groundColor: readonly [number, number, number];
  readonly fogGlow: readonly [number, number, number];
  /** Isotropic ambient term L0 (RGB). */
  readonly L0: readonly [number, number, number];
  /** Directional vertical ambient term L1 (RGB). */
  readonly L1: readonly [number, number, number];
}

export interface CorridorProbeRing {
  readonly stationCount: number;
  readonly loopLengthM: number;
  readonly stationSpacingM: number;
  readonly stations: readonly CorridorProbeStation[];
  readonly globalL0: readonly [number, number, number];
  readonly globalL1: readonly [number, number, number];
  sample(routeV: number, normalY: number, tier?: string): readonly [number, number, number];
  sampleL0L1(routeV: number, tier?: string): { readonly L0: readonly [number, number, number]; readonly L1: readonly [number, number, number] };
}

/** Project the sky gradient to zonal constants. Tops of hulls take the sky colour. */
export function evaluateAnalyticSkyTerm(
  unitHue: readonly [number, number, number],
  neonDensity: number,
): readonly [number, number, number] {
  const c = CORRIDOR_PROBE_CONSTANTS;
  const w = c.districtSkyWeight * neonDensity;
  return Object.freeze([
    c.skyBaseColor[0] * (1 - w) + unitHue[0] * w * 0.02,
    c.skyBaseColor[1] * (1 - w) + unitHue[1] * w * 0.02,
    c.skyBaseColor[2] * (1 - w) + unitHue[2] * w * 0.02,
  ]);
}

/** Evaluate ground bounce: sunColour * sunAngle * groundAlbedo * bounceScale * shadow. */
export function evaluateGroundBounceTerm(
  unitHue: readonly [number, number, number],
  neonDensity: number,
): readonly [number, number, number] {
  const c = CORRIDOR_PROBE_CONSTANTS;
  const neonFactor = c.neonStripWeight * neonDensity;
  const albedoR = c.districtBaseGroundAlbedo[0] + unitHue[0] * (0.015 + neonFactor);
  const albedoG = c.districtBaseGroundAlbedo[1] + unitHue[1] * (0.015 + neonFactor);
  const albedoB = c.districtBaseGroundAlbedo[2] + unitHue[2] * (0.015 + neonFactor);
  const factor = c.sunAngle * c.bounceScale * c.shadowScale;
  return Object.freeze([
    c.sunColor[0] * albedoR * factor,
    c.sunColor[1] * albedoG * factor,
    c.sunColor[2] * albedoB * factor,
  ]);
}

/** Evaluate one probe station along the corridor loop. */
export function evaluateProbeStation(
  routeV: number,
  model: SkyriverDistrictModel,
): CorridorProbeStation {
  const c = CORRIDOR_PROBE_CONSTANTS;
  const district = skyriverDistrictAt(model, routeV);
  const unitHue = skyriverDistrictUnitHue(district);
  let neonDensity = 0.5;
  if (district.name === "neon-market") neonDensity = 0.85;
  else if (district.name === "velvet-terraces") neonDensity = 0.72;
  else if (district.name === "foundry-docks") neonDensity = 0.65;
  else if (district.name === "spire-core") neonDensity = 0.45;
  else if (district.name === "civic-arcology") neonDensity = 0.55;
  else if (district.name === "sky-gardens") neonDensity = 0.5;
  if (skyriverInGreenGroup(model, district, routeV)) {
    neonDensity = Math.min(1.0, neonDensity + 0.25);
  }

  const skyColor = evaluateAnalyticSkyTerm(unitHue, neonDensity);
  const groundColor = evaluateGroundBounceTerm(unitHue, neonDensity);
  const fogGlow: readonly [number, number, number] = Object.freeze([
    c.fogGlowBase[0] * (0.8 + 0.2 * neonDensity),
    c.fogGlowBase[1] * (0.8 + 0.2 * neonDensity),
    c.fogGlowBase[2] * (0.8 + 0.2 * neonDensity),
  ]);

  const L0: readonly [number, number, number] = Object.freeze([
    0.5 * (skyColor[0] + groundColor[0]) + fogGlow[0],
    0.5 * (skyColor[1] + groundColor[1]) + fogGlow[1],
    0.5 * (skyColor[2] + groundColor[2]) + fogGlow[2],
  ]);
  const L1: readonly [number, number, number] = Object.freeze([
    0.5 * (skyColor[0] - groundColor[0]),
    0.5 * (skyColor[1] - groundColor[1]),
    0.5 * (skyColor[2] - groundColor[2]),
  ]);

  return Object.freeze({
    routeV,
    districtId: district.id,
    unitHue,
    neonDensity,
    skyColor,
    groundColor,
    fogGlow,
    L0,
    L1,
  });
}

/** Construct the 1-D corridor probe ring along the route loop. */
export function createCorridorProbeRing(seed = 424242): CorridorProbeRing {
  const c = CORRIDOR_PROBE_CONSTANTS;
  const model = deriveSkyriverDistrictModel(seed, c.loopLengthM);
  const stations: CorridorProbeStation[] = [];
  let sumL0R = 0, sumL0G = 0, sumL0B = 0;
  let sumL1R = 0, sumL1G = 0, sumL1B = 0;

  for (let i = 0; i < c.stationCount; i += 1) {
    const routeV = i * c.stationSpacingM;
    const station = evaluateProbeStation(routeV, model);
    stations.push(station);
    sumL0R += station.L0[0]; sumL0G += station.L0[1]; sumL0B += station.L0[2];
    sumL1R += station.L1[0]; sumL1G += station.L1[1]; sumL1B += station.L1[2];
  }

  const count = c.stationCount;
  const globalL0: readonly [number, number, number] = Object.freeze([
    sumL0R / count, sumL0G / count, sumL0B / count,
  ]);
  const globalL1: readonly [number, number, number] = Object.freeze([
    sumL1R / count, sumL1G / count, sumL1B / count,
  ]);

  function sampleL0L1(routeV: number, tier?: string) {
    const diagnostic = getFrameTimeline();
    const sampleStart = diagnostic.isEnabled() ? performance.now() : 0;
    try {
    if (tier === "low") {
      return { L0: globalL0, L1: globalL1 };
    }
    const loopM = c.loopLengthM;
    const normV = ((routeV % loopM) + loopM) % loopM;
    const s = normV / c.stationSpacingM;
    const i0 = Math.floor(s) % count;
    const i1 = (i0 + 1) % count;
    const alpha = s - Math.floor(s);
    const st0 = stations[i0]!;
    const st1 = stations[i1]!;
    const L0: readonly [number, number, number] = [
      st0.L0[0] * (1 - alpha) + st1.L0[0] * alpha,
      st0.L0[1] * (1 - alpha) + st1.L0[1] * alpha,
      st0.L0[2] * (1 - alpha) + st1.L0[2] * alpha,
    ];
    const L1: readonly [number, number, number] = [
      st0.L1[0] * (1 - alpha) + st1.L1[0] * alpha,
      st0.L1[1] * (1 - alpha) + st1.L1[1] * alpha,
      st0.L1[2] * (1 - alpha) + st1.L1[2] * alpha,
    ];
    return { L0, L1 };
    } finally {
      if (diagnostic.isEnabled()) diagnostic.addPhaseCost('probeRingCostMs', performance.now() - sampleStart);
    }
  }

  function sample(routeV: number, normalY: number, tier?: string): readonly [number, number, number] {
    const { L0, L1 } = sampleL0L1(routeV, tier);
    if (tier === "low") {
      // The low tier collapses to global ambient. Negative normalY bounce is gated to preserve the black floor.
      const skyPart = Math.max(0, normalY);
      return [
        Math.max(0, L0[0] * c.lowAmbientScale + L1[0] * skyPart),
        Math.max(0, L0[1] * c.lowAmbientScale + L1[1] * skyPart),
        Math.max(0, L0[2] * c.lowAmbientScale + L1[2] * skyPart),
      ];
    }
    return [
      Math.max(0, L0[0] + L1[0] * normalY),
      Math.max(0, L0[1] + L1[1] * normalY),
      Math.max(0, L0[2] + L1[2] * normalY),
    ];
  }

  return Object.freeze({
    stationCount: count,
    loopLengthM: c.loopLengthM,
    stationSpacingM: c.stationSpacingM,
    stations: Object.freeze(stations),
    globalL0,
    globalL1,
    sample,
    sampleL0L1,
  });
}

/** GLSL mirror for corridor probe ring evaluation. Generated from the same constants. */
export const CORRIDOR_PROBE_RING_GLSL = /* glsl */ `
const float PROBE_LOOP_M = ${CORRIDOR_PROBE_CONSTANTS.loopLengthM.toFixed(1)};
const float PROBE_STATIONS = ${CORRIDOR_PROBE_CONSTANTS.stationCount.toFixed(1)};
const float PROBE_SPACING_M = ${CORRIDOR_PROBE_CONSTANTS.stationSpacingM.toFixed(1)};
const vec3 PROBE_SUN_COLOR = vec3( ${CORRIDOR_PROBE_CONSTANTS.sunColor.join(", ")} );
const float PROBE_SUN_ANGLE = ${CORRIDOR_PROBE_CONSTANTS.sunAngle.toFixed(2)};
const float PROBE_BOUNCE_SCALE = ${CORRIDOR_PROBE_CONSTANTS.bounceScale.toFixed(2)};
const float PROBE_SHADOW_SCALE = ${CORRIDOR_PROBE_CONSTANTS.shadowScale.toFixed(2)};
const vec3 PROBE_SKY_BASE = vec3( ${CORRIDOR_PROBE_CONSTANTS.skyBaseColor.join(", ")} );
const vec3 PROBE_FOG_BASE = vec3( ${CORRIDOR_PROBE_CONSTANTS.fogGlowBase.join(", ")} );

vec3 corridorProbeSky( vec3 unitHue, float neonDensity ) {
  float w = ${CORRIDOR_PROBE_CONSTANTS.districtSkyWeight.toFixed(2)} * neonDensity;
  return PROBE_SKY_BASE * ( 1.0 - w ) + unitHue * ( w * 0.02 );
}

vec3 corridorProbeBounce( vec3 unitHue, float neonDensity ) {
  float neonFactor = ${CORRIDOR_PROBE_CONSTANTS.neonStripWeight.toFixed(3)} * neonDensity;
  vec3 albedo = vec3( ${CORRIDOR_PROBE_CONSTANTS.districtBaseGroundAlbedo.join(", ")} ) + unitHue * ( 0.015 + neonFactor );
  float factor = PROBE_SUN_ANGLE * PROBE_BOUNCE_SCALE * PROBE_SHADOW_SCALE;
  return PROBE_SUN_COLOR * albedo * factor;
}

vec3 corridorProbeAmbient( vec3 l0, vec3 l1, float normalY, float tier ) {
  if ( tier < 0.5 ) {
    return max( vec3( 0.0 ), l0 * ${CORRIDOR_PROBE_CONSTANTS.lowAmbientScale.toFixed(2)} + l1 * max( 0.0, normalY ) );
  }
  return max( vec3( 0.0 ), l0 + l1 * normalY );
}
`;
