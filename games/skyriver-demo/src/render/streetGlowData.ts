/**
 * @file streetGlowData.ts — the street glow boxes of the urban ground decks. Pure, GL-free.
 *
 * One box stands on each ground deck. The box covers the deck footprint and reaches from the deck top
 * to `STREET_GLOW_HEIGHT_M` above it. The shader integrates the lamp light that a view ray meets inside
 * the box. The light falls off linearly with height, so it is highest at the deck and zero at the top.
 *
 * The weight of a deck is its lit-street density. A deck with no lot (a rim deck) has a weak glow.
 *
 * The TypeScript twin `streetGlowPathIntegral` and the GLSL `STREET_GLOW_PATH_GLSL` share one formula.
 * The test SG-d checks the twin against the analytic value and checks the key expressions of the GLSL.
 */
import { deriveCityUrbanGrid, readUrbanGroundDeck } from '../world/urbanGrid';
import type { UrbanStreetNumbers } from '../world/urbanStreetLight';
import { SKYRIVER_URBAN_DISTRICT_ID_BASE } from './districts';
import { SKYRIVER_RENDER_DISTRICT_STREET_LAMP_RGB } from './windowPalette';

/** Height of a glow box above its deck top, metres. The light is zero at this height. */
export const STREET_GLOW_HEIGHT_M = 110;

/** The lot count (lots per side squared) at which the lot term reaches 1. */
export const STREET_GLOW_FULL_LOT_COUNT = 9;

/** The lamp spacing at which the lamp term reaches 1, metres. Denser lamps give a stronger glow. */
export const STREET_GLOW_REFERENCE_LAMP_SPACING_M = 40;

/** Light gain of the glow, linear, per metre of path inside the box. Set by the T12g tuning. */
export const STREET_GLOW_GAIN = 0.0001;

/**
 * The near field. The glow fades in from `STREET_GLOW_NEAR_START_M` to `STREET_GLOW_NEAR_FULL_M` along the view ray,
 * measured from the camera to the glow face. A camera inside a box sees none of that box. The street lamps light
 * the near air already, so the glow must not add to a dark wall beside the camera.
 */
export const STREET_GLOW_NEAR_START_M = 60;
export const STREET_GLOW_NEAR_FULL_M = 300;

/** Linear RGB, the lamp colour of a district at unit luminance. */
export type StreetGlowRgb = readonly [number, number, number];

/** One glow box: one ground deck. Metres, world axes. */
export interface StreetGlowBox {
  readonly deckIndex: number;
  /** The archetype index of the deck's district (0 .. 5). */
  readonly districtIndex: number;
  readonly centreX: number;
  readonly centreZ: number;
  readonly halfWidthX: number;
  readonly halfDepthZ: number;
  /** The deck top. The box bottom. */
  readonly baseY: number;
  /** The lamp colour of the district, linear RGB at unit luminance. */
  readonly colour: StreetGlowRgb;
  /** Lit-street density of the deck, 0 .. 1. */
  readonly weight: number;
}

/** Axis-aligned box bounds, metres. */
export interface StreetGlowBounds {
  readonly minX: number;
  readonly minY: number;
  readonly minZ: number;
  readonly maxX: number;
  readonly maxY: number;
  readonly maxZ: number;
}

export interface StreetGlowVec3 {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

function fail(code: string): never {
  throw new Error(code);
}

function clamp01(value: number): number {
  return value < 0 ? 0 : value > 1 ? 1 : value;
}

function requireFinite(value: number, code: string): number {
  if (!Number.isFinite(value)) fail(code);
  return value;
}

/**
 * The lit-street density of a deck, 0 .. 1. The lot term is the lot count over the full count. The lamp
 * term is the lamp spacing against the reference spacing, capped at 1. Both read the deck's street numbers.
 */
export function streetGlowWeight(streetGrid: UrbanStreetNumbers): number {
  const lotsPerSide = requireFinite(streetGrid.lotsPerSide, 'STREET_GLOW_LOTS_NOT_FINITE');
  const lampSpacing = requireFinite(streetGrid.lampSpacingM, 'STREET_GLOW_LAMP_SPACING_NOT_FINITE');
  if (!(lampSpacing > 0)) fail('STREET_GLOW_LAMP_SPACING_RANGE');
  const lotTerm = clamp01((lotsPerSide * lotsPerSide) / STREET_GLOW_FULL_LOT_COUNT);
  const lampTerm = clamp01(STREET_GLOW_REFERENCE_LAMP_SPACING_M / lampSpacing);
  return lotTerm * lampTerm;
}

/** The bounds of one glow box. Pure. */
export function streetGlowBounds(box: StreetGlowBox): StreetGlowBounds {
  return {
    minX: box.centreX - box.halfWidthX,
    minY: box.baseY,
    minZ: box.centreZ - box.halfDepthZ,
    maxX: box.centreX + box.halfWidthX,
    maxY: box.baseY + STREET_GLOW_HEIGHT_M,
    maxZ: box.centreZ + box.halfDepthZ,
  };
}

/**
 * The glow boxes of one seed: one per ground deck, in deck order. Reads the urban grid of the seed.
 * Throws when a deck names a district that has no lamp colour.
 */
export function deriveStreetGlowBoxes(seed: number): readonly StreetGlowBox[] {
  const grid = deriveCityUrbanGrid(seed);
  const boxes: StreetGlowBox[] = [];
  for (let index = 0; index < grid.deckCount; index += 1) {
    const deck = readUrbanGroundDeck(grid, index);
    const colour = SKYRIVER_RENDER_DISTRICT_STREET_LAMP_RGB[SKYRIVER_URBAN_DISTRICT_ID_BASE + deck.districtIndex];
    if (colour === undefined) fail(`STREET_GLOW_DISTRICT_UNKNOWN:${deck.districtIndex}`);
    boxes.push({
      deckIndex: index,
      districtIndex: deck.districtIndex,
      centreX: requireFinite(deck.cx, 'STREET_GLOW_DECK_NOT_FINITE'),
      centreZ: requireFinite(deck.cz, 'STREET_GLOW_DECK_NOT_FINITE'),
      halfWidthX: requireFinite(deck.width, 'STREET_GLOW_DECK_NOT_FINITE') / 2,
      halfDepthZ: requireFinite(deck.depth, 'STREET_GLOW_DECK_NOT_FINITE') / 2,
      baseY: requireFinite(deck.deckY, 'STREET_GLOW_DECK_NOT_FINITE'),
      colour: [colour[0], colour[1], colour[2]],
      weight: streetGlowWeight(deck.streetGrid),
    });
  }
  return boxes;
}

/** Ray direction components smaller than this are replaced, so no division by zero occurs. Same in GLSL. */
const DIRECTION_EPSILON = 1e-6;

/**
 * The glow path integral of one view ray through one box: the integral of the height fall-off over the
 * part of the ray inside the box, in metres. The ray starts at `origin` (inside or outside the box) and
 * runs along `dir` (unit length). `tCap` is the distance of the opaque scene in front, along the ray.
 *
 * The height fall-off is `rho(y) = 1 - (y - boxMinY) / STREET_GLOW_HEIGHT_M`. The ray height is linear in
 * t, so the integral over [t0, t1] is `(t1 - t0) * (rho0 + rho1) / 2`. It is exact. Zero when the ray
 * misses the box, or when the scene stands in front of the box. Never negative.
 */
export function streetGlowPathIntegral(origin: StreetGlowVec3, dir: StreetGlowVec3, bounds: StreetGlowBounds, tCap: number): number {
  const dx = Math.abs(dir.x) < DIRECTION_EPSILON ? DIRECTION_EPSILON : dir.x;
  const dy = Math.abs(dir.y) < DIRECTION_EPSILON ? DIRECTION_EPSILON : dir.y;
  const dz = Math.abs(dir.z) < DIRECTION_EPSILON ? DIRECTION_EPSILON : dir.z;
  const ax = (bounds.minX - origin.x) / dx;
  const bx = (bounds.maxX - origin.x) / dx;
  const ay = (bounds.minY - origin.y) / dy;
  const by = (bounds.maxY - origin.y) / dy;
  const az = (bounds.minZ - origin.z) / dz;
  const bz = (bounds.maxZ - origin.z) / dz;
  const t0 = Math.max(Math.min(ax, bx), Math.min(ay, by), Math.min(az, bz), 0);
  const t1 = Math.min(Math.max(ax, bx), Math.max(ay, by), Math.max(az, bz), tCap);
  if (!(t1 > t0)) return 0;
  const rho0 = 1 - (origin.y + t0 * dir.y - bounds.minY) / STREET_GLOW_HEIGHT_M;
  const rho1 = 1 - (origin.y + t1 * dir.y - bounds.minY) / STREET_GLOW_HEIGHT_M;
  return (t1 - t0) * 0.5 * (rho0 + rho1);
}

/**
 * The GLSL twin of `streetGlowPathIntegral`. The same statements, in the same order. The test SG-d checks
 * that every entry of `STREET_GLOW_KEY_EXPRESSIONS` appears in this text.
 */
export const STREET_GLOW_PATH_GLSL = /* glsl */ `
#define STREET_GLOW_HEIGHT ${STREET_GLOW_HEIGHT_M.toFixed(1)}
float streetGlowPathIntegral( vec3 origin, vec3 dir, vec3 boxMin, vec3 boxMax, float tCap ) {
  vec3 safeDir = mix( dir, vec3( ${DIRECTION_EPSILON.toExponential(1)} ), step( abs( dir ), vec3( ${DIRECTION_EPSILON.toExponential(1)} ) ) );
  vec3 ta = ( boxMin - origin ) / safeDir;
  vec3 tb = ( boxMax - origin ) / safeDir;
  vec3 tLo = min( ta, tb );
  vec3 tHi = max( ta, tb );
  float t0 = max( max( tLo.x, tLo.y ), max( tLo.z, 0.0 ) );
  float t1 = min( min( tHi.x, tHi.y ), min( tHi.z, tCap ) );
  if ( t1 <= t0 ) return 0.0;
  float rho0 = 1.0 - ( origin.y + t0 * dir.y - boxMin.y ) / STREET_GLOW_HEIGHT;
  float rho1 = 1.0 - ( origin.y + t1 * dir.y - boxMin.y ) / STREET_GLOW_HEIGHT;
  return ( t1 - t0 ) * 0.5 * ( rho0 + rho1 );
}
`;

/** The key expressions of the GLSL function. The test SG-d checks each one against the shader text. */
export const STREET_GLOW_KEY_EXPRESSIONS: readonly string[] = Object.freeze([
  'float t0 = max( max( tLo.x, tLo.y ), max( tLo.z, 0.0 ) );',
  'float t1 = min( min( tHi.x, tHi.y ), min( tHi.z, tCap ) );',
  'if ( t1 <= t0 ) return 0.0;',
  'float rho0 = 1.0 - ( origin.y + t0 * dir.y - boxMin.y ) / STREET_GLOW_HEIGHT;',
  'float rho1 = 1.0 - ( origin.y + t1 * dir.y - boxMin.y ) / STREET_GLOW_HEIGHT;',
  'return ( t1 - t0 ) * 0.5 * ( rho0 + rho1 );',
]);
