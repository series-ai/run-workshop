/**
 * @file streetGlowData.ts — the street glow boxes of the urban ground decks. Pure, GL-free.
 *
 * One box stands on each ground deck. The box covers the deck footprint and reaches from the deck top
 * to `STREET_GLOW_HEIGHT_M` above it. The shader integrates the lamp light that a view ray meets inside
 * the box.
 *
 * Height (T12h): the density is (1 - h / H)^2, where h is the height above the deck top. It is 1 at the
 * deck and it reaches 0 at the top with zero slope, so the top of a box has no edge.
 *
 * Edges (T12h): on each OUTER side (a side with no neighbour deck), the density fades to zero over
 * `STREET_GLOW_EDGE_FADE_M`. A side shared with a neighbour deck keeps its full density, so two decks
 * side by side give one continuous band. A fade on a shared side would make a dark valley at every seam.
 *
 * The integral is a midpoint sum of `STREET_GLOW_SAMPLES` samples along the ray inside the box. The
 * TypeScript twin `streetGlowPathIntegral` and the GLSL `STREET_GLOW_PATH_GLSL` run the same statements.
 * The test SG-d checks the twin against the analytic values, the continuity across a shared side, and the
 * key expressions of the GLSL.
 *
 * The weight of a deck is its lit-street density. A deck with no lot (a rim deck) has a weak glow.
 *
 * The TypeScript twin `streetGlowPathIntegral` and the GLSL `STREET_GLOW_PATH_GLSL` share one formula.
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

/** T12h. The width of the edge fade on each outer side of a box, metres. Full density lies beyond it. */
export const STREET_GLOW_EDGE_FADE_M = 80;

/** T12h. Midpoint samples of the path integral. The same count in the GLSL loop. */
export const STREET_GLOW_SAMPLES = 12;

/**
 * T12h. Two decks are neighbours when the gap between their facing sides is at most this many metres (the
 * urban deck inset is 2 m) and their faces overlap by more than STREET_GLOW_NEIGHBOUR_OVERLAP_M.
 */
export const STREET_GLOW_NEIGHBOUR_GAP_M = 4;
export const STREET_GLOW_NEIGHBOUR_OVERLAP_M = 1;

/**
 * The near field. The glow fades in from `STREET_GLOW_NEAR_START_M` to `STREET_GLOW_NEAR_FULL_M` along the view ray,
 * measured from the camera to the glow face. A camera inside a box sees none of that box. The street lamps light
 * the near air already, so the glow must not add to a dark wall beside the camera.
 */
export const STREET_GLOW_NEAR_START_M = 60;
export const STREET_GLOW_NEAR_FULL_M = 300;

/** Linear RGB, the lamp colour of a district at unit luminance. */
export type StreetGlowRgb = readonly [number, number, number];

/** T12h. Which sides of a box are outer (true: no neighbour deck, so the density fades there). */
export interface StreetGlowSides {
  readonly posX: boolean;
  readonly negX: boolean;
  readonly posZ: boolean;
  readonly negZ: boolean;
}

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
  /** T12h. The outer sides: the density fades to zero over STREET_GLOW_EDGE_FADE_M on each of them. */
  readonly outerSides: StreetGlowSides;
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

/** The footprint of a box, for the neighbour test. */
interface StreetGlowFootprint {
  readonly minX: number;
  readonly maxX: number;
  readonly minZ: number;
  readonly maxZ: number;
}

/**
 * T12h. The sides of footprint i that touch a neighbour. A neighbour lies across the side at a gap of at most
 * STREET_GLOW_NEIGHBOUR_GAP_M, and its face overlaps this face by more than STREET_GLOW_NEIGHBOUR_OVERLAP_M.
 * Pure, O(n^2) over the boxes of one seed (about 1,300 decks, once per boot).
 */
export function streetGlowOuterSides(index: number, footprints: readonly StreetGlowFootprint[]): StreetGlowSides {
  const me = footprints[index];
  if (me === undefined) fail(`STREET_GLOW_FOOTPRINT_INDEX:${index}`);
  let posX = true;
  let negX = true;
  let posZ = true;
  let negZ = true;
  const overlapZ = (other: StreetGlowFootprint): number => Math.min(me.maxZ, other.maxZ) - Math.max(me.minZ, other.minZ);
  const overlapX = (other: StreetGlowFootprint): number => Math.min(me.maxX, other.maxX) - Math.max(me.minX, other.minX);
  footprints.forEach((other, j) => {
    if (j === index) return;
    const gapPosX = other.minX - me.maxX;
    if (gapPosX > 0 && gapPosX <= STREET_GLOW_NEIGHBOUR_GAP_M && overlapZ(other) > STREET_GLOW_NEIGHBOUR_OVERLAP_M) posX = false;
    const gapNegX = me.minX - other.maxX;
    if (gapNegX > 0 && gapNegX <= STREET_GLOW_NEIGHBOUR_GAP_M && overlapZ(other) > STREET_GLOW_NEIGHBOUR_OVERLAP_M) negX = false;
    const gapPosZ = other.minZ - me.maxZ;
    if (gapPosZ > 0 && gapPosZ <= STREET_GLOW_NEIGHBOUR_GAP_M && overlapX(other) > STREET_GLOW_NEIGHBOUR_OVERLAP_M) posZ = false;
    const gapNegZ = me.minZ - other.maxZ;
    if (gapNegZ > 0 && gapNegZ <= STREET_GLOW_NEIGHBOUR_GAP_M && overlapX(other) > STREET_GLOW_NEIGHBOUR_OVERLAP_M) negZ = false;
  });
  return { posX, negX, posZ, negZ };
}

/**
 * The glow boxes of one seed: one per ground deck, in deck order. Reads the urban grid of the seed.
 * Throws when a deck names a district that has no lamp colour.
 */
export function deriveStreetGlowBoxes(seed: number): readonly StreetGlowBox[] {
  const grid = deriveCityUrbanGrid(seed);
  const raw: Omit<StreetGlowBox, 'outerSides'>[] = [];
  for (let index = 0; index < grid.deckCount; index += 1) {
    const deck = readUrbanGroundDeck(grid, index);
    const colour = SKYRIVER_RENDER_DISTRICT_STREET_LAMP_RGB[SKYRIVER_URBAN_DISTRICT_ID_BASE + deck.districtIndex];
    if (colour === undefined) fail(`STREET_GLOW_DISTRICT_UNKNOWN:${deck.districtIndex}`);
    raw.push({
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
  const footprints: StreetGlowFootprint[] = raw.map((box) => ({
    minX: box.centreX - box.halfWidthX,
    maxX: box.centreX + box.halfWidthX,
    minZ: box.centreZ - box.halfDepthZ,
    maxZ: box.centreZ + box.halfDepthZ,
  }));
  return raw.map((box, index) => ({ ...box, outerSides: streetGlowOuterSides(index, footprints) }));
}

/** Ray direction components smaller than this are replaced, so no division by zero occurs. Same in GLSL. */
const DIRECTION_EPSILON = 1e-6;

/** The smoothstep of the edge fade: 0 at the side, 1 at STREET_GLOW_EDGE_FADE_M inside it. Same as GLSL smoothstep. */
function edgeSmooth(distanceM: number): number {
  const t = clamp01(distanceM / STREET_GLOW_EDGE_FADE_M);
  return t * t * (3 - 2 * t);
}

/**
 * T12h. The lateral density at point p: the product of the edge fades of the outer sides. A side that is not
 * outer contributes 1. Pure.
 */
export function streetGlowEdgeFade(p: StreetGlowVec3, bounds: StreetGlowBounds, outer: StreetGlowSides): number {
  let fade = 1;
  if (outer.posX) fade *= edgeSmooth(bounds.maxX - p.x);
  if (outer.negX) fade *= edgeSmooth(p.x - bounds.minX);
  if (outer.posZ) fade *= edgeSmooth(bounds.maxZ - p.z);
  if (outer.negZ) fade *= edgeSmooth(p.z - bounds.minZ);
  return fade;
}

/**
 * The glow path integral of one view ray through one box, in metres. The ray starts at `origin` (inside or
 * outside the box) and runs along `dir` (unit length). `tCap` is the distance of the opaque scene in front,
 * along the ray. `outer` gives the sides that fade.
 *
 * The integrand at a point is (1 - h / H)^2 times the edge fade of the point, where h is the height above the
 * box bottom. The integral is the midpoint sum of STREET_GLOW_SAMPLES samples over the part of the ray inside
 * the box. Zero when the ray misses the box, or when the scene stands in front of the box. Never negative.
 */
export function streetGlowPathIntegral(
  origin: StreetGlowVec3,
  dir: StreetGlowVec3,
  bounds: StreetGlowBounds,
  outer: StreetGlowSides,
  tCap: number,
): number {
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
  const dt = (t1 - t0) / STREET_GLOW_SAMPLES;
  let sum = 0;
  for (let i = 0; i < STREET_GLOW_SAMPLES; i += 1) {
    const t = t0 + (i + 0.5) * dt;
    const p = { x: origin.x + t * dir.x, y: origin.y + t * dir.y, z: origin.z + t * dir.z };
    const rho = clamp01(1 - (p.y - bounds.minY) / STREET_GLOW_HEIGHT_M);
    sum += rho * rho * streetGlowEdgeFade(p, bounds, outer);
  }
  return sum * dt;
}

/**
 * The GLSL twin of `streetGlowPathIntegral`. The same statements, in the same order. The test SG-d checks
 * that every entry of `STREET_GLOW_KEY_EXPRESSIONS` appears in this text.
 */
export const STREET_GLOW_PATH_GLSL = /* glsl */ `
#define STREET_GLOW_HEIGHT ${STREET_GLOW_HEIGHT_M.toFixed(1)}
#define STREET_GLOW_EDGE_FADE ${STREET_GLOW_EDGE_FADE_M.toFixed(1)}
#define STREET_GLOW_SAMPLES ${STREET_GLOW_SAMPLES}
float streetGlowPathIntegral( vec3 origin, vec3 dir, vec3 boxMin, vec3 boxMax, vec4 outer, float tCap ) {
  vec3 safeDir = mix( dir, vec3( ${DIRECTION_EPSILON.toExponential(1)} ), step( abs( dir ), vec3( ${DIRECTION_EPSILON.toExponential(1)} ) ) );
  vec3 ta = ( boxMin - origin ) / safeDir;
  vec3 tb = ( boxMax - origin ) / safeDir;
  vec3 tLo = min( ta, tb );
  vec3 tHi = max( ta, tb );
  float t0 = max( max( tLo.x, tLo.y ), max( tLo.z, 0.0 ) );
  float t1 = min( min( tHi.x, tHi.y ), min( tHi.z, tCap ) );
  if ( t1 <= t0 ) return 0.0;
  float dt = ( t1 - t0 ) / float( STREET_GLOW_SAMPLES );
  float sum = 0.0;
  for ( int i = 0; i < STREET_GLOW_SAMPLES; i ++ ) {
    vec3 p = origin + dir * ( t0 + ( float( i ) + 0.5 ) * dt );
    float rho = clamp( 1.0 - ( p.y - boxMin.y ) / STREET_GLOW_HEIGHT, 0.0, 1.0 );
    vec4 edge = vec4( boxMax.x - p.x, p.x - boxMin.x, boxMax.z - p.z, p.z - boxMin.z );
    vec4 fade = mix( vec4( 1.0 ), smoothstep( vec4( 0.0 ), vec4( STREET_GLOW_EDGE_FADE ), edge ), outer );
    sum += rho * rho * fade.x * fade.y * fade.z * fade.w;
  }
  return sum * dt;
}
`;

/** The key expressions of the GLSL function. The test SG-d checks each one against the shader text. */
export const STREET_GLOW_KEY_EXPRESSIONS: readonly string[] = Object.freeze([
  'float t0 = max( max( tLo.x, tLo.y ), max( tLo.z, 0.0 ) );',
  'float t1 = min( min( tHi.x, tHi.y ), min( tHi.z, tCap ) );',
  'if ( t1 <= t0 ) return 0.0;',
  'float dt = ( t1 - t0 ) / float( STREET_GLOW_SAMPLES );',
  'vec3 p = origin + dir * ( t0 + ( float( i ) + 0.5 ) * dt );',
  'float rho = clamp( 1.0 - ( p.y - boxMin.y ) / STREET_GLOW_HEIGHT, 0.0, 1.0 );',
  'vec4 edge = vec4( boxMax.x - p.x, p.x - boxMin.x, boxMax.z - p.z, p.z - boxMin.z );',
  'vec4 fade = mix( vec4( 1.0 ), smoothstep( vec4( 0.0 ), vec4( STREET_GLOW_EDGE_FADE ), edge ), outer );',
  'sum += rho * rho * fade.x * fade.y * fade.z * fade.w;',
  'return sum * dt;',
]);
