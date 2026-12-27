/**
 * @file districtDetail.ts — street and building detail for the six urban districts, as data only.
 *
 * The urban buildings (world/urbanMasses.ts) have boxes, but no signs, facade trims or roof
 * equipment. This module derives that detail for one macro cell. The result is columns of rows. A
 * row is one box: a centre, a size and a yaw. A later task draws the rows. This module draws nothing.
 *
 * Box convention. A box of width w, depth d and yaw p has its width axis at (cos p, -sin p) and its
 * depth axis at (sin p, cos p). This is the convention of the urban masses.
 *
 * Density. Every candidate row is generated once, with a rank in (0, 1). Parapets have rank 0, and
 * they are always kept. At density d a row is kept when its rank is below d. So the rows at a lower
 * density are a subset of the rows at a higher density. Geometry never depends on density.
 *
 * Drops. A candidate is dropped when it intrudes on an avenue row, on a box of another building, on
 * another box of its own building, on the tour route, or inside the tour chasm trench. A drop does
 * not depend on density. The report counts the drops by reason.
 *
 * Pure and deterministic. The result depends only on the seed, the cell and the density. The code
 * reads no camera, no clock and no renderer.
 */
import { DeterministicRandom } from '@series-inc/rundot-syncplay';
import { deriveCityLayout, presentCityLayout } from './cityAuthority';
import { deriveAvenueBoxRows, isMassRouteBlocked, type SkyriverMass } from './cityGeometry';
import {
  SKYRIVER_DISTRICT_ARCHETYPES,
  type SkyriverDistrictArchetypeId,
  type SkyriverDistrictKit,
} from './districtField';
import { skyMath } from './pinnedMath';
import type { SkyriverSolidComponent } from './solidQuery';
import {
  CitySpatialGrid2D,
  URBAN_MACRO_CELL_M,
  deriveCityUrbanGrid,
  readUrbanGroundDeck,
  tourChasmDistanceM,
} from './urbanGrid';
import {
  deriveUrbanBuildingIndex,
  deriveUrbanBuildings,
  deriveUrbanMasses,
  urbanCellKey,
  type UrbanBuilding,
  type UrbanBuildingIndex,
} from './urbanMasses';
import {
  URBAN_DECK_INSET_M,
  URBAN_LAMP_HEIGHT_M,
  uniqueLampPositions,
  urbanLampPoints,
  urbanLotRects,
  type UrbanDeckFrame,
  type UrbanLampPoint,
  type UrbanLotRect,
  type UrbanStreetNumbers,
} from './urbanStreetLight';
import type { SkyriverWindowShade } from './windowShade';

// ---------------------------------------------------------------------------------------------
// Public types
// ---------------------------------------------------------------------------------------------

/** The class of a detail kind. A street row or a facade row touches a side face. A roof row rests on a top face. */
export type SkyriverDetailClass = 'street' | 'facade' | 'roof';

export type SkyriverDetailKindName =
  | 'shopfront' | 'awning' | 'blade-sign' | 'billboard'
  | 'ledge' | 'duct' | 'vent' | 'balcony' | 'planter' | 'terrace-light'
  | 'parapet' | 'roof-unit' | 'water-tank' | 'antenna' | 'beacon' | 'helipad' | 'roof-sign' | 'crane' | 'garden' | 'needle'
  | 'lamp-post' | 'lamp-head'
  // T12c: the signature parts of the six districts.
  | 'needle-crown' | 'terrace-rail' | 'terrace-lamp' | 'garden-edge' | 'tree' | 'garden-uplight' | 'vine'
  | 'stack' | 'gantry' | 'pipe' | 'atrium-band' | 'portal' | 'colonnade' | 'stall' | 'lantern' | 'lantern-string'
  | 'roof-edge-light'
  // T12f: the street side of the bases, and the parked fliers.
  | 'entrance' | 'shutter' | 'loading-door' | 'utility' | 'parked-flier'
  // T15b: the street tree of sky-gardens (a trunk row and a canopy row).
  | 'street-tree'
  // T15b: the post and bar of a terrace step rail, the steam of a stack, the warning light of a stack.
  | 'rail-post' | 'steam' | 'warning-light'
  // T15b: the green roof slab of sky-gardens (a planted top, not an edge).
  | 'green-roof';

export interface SkyriverDetailKind {
  /** The row index of this kind in the table. Stored in CellDetail.kind. */
  readonly id: number;
  readonly name: SkyriverDetailKindName;
  readonly class: SkyriverDetailClass;
  readonly emissive: boolean;
  /** True when an emissive kind may take no shade (255). Only a lamp head that its lamp state turns off. */
  readonly unlitAllowed?: boolean;
}

/** Why a candidate row was dropped. */
export type SkyriverDetailDropReason = 'avenue' | 'other-building' | 'own-building' | 'route' | 'chasm';

export interface CellDetailReport {
  /** Building ids in the cell, in index order. */
  readonly buildingIds: readonly number[];
  /** Candidate rows before any drop, at every density. Lamp rows count as two rows per lamp (pole and head). */
  readonly candidates: number;
  /** Candidate rows dropped, by reason. Counted over all candidates. */
  readonly dropped: Readonly<Record<SkyriverDetailDropReason, number>>;
  /** Candidate rows dropped, by the archetype index of their district, and by reason. */
  readonly droppedByDistrict: readonly Readonly<Record<SkyriverDetailDropReason, number>>[];
  /** Lamp posts (one per lamp position of the street light field) before any drop. */
  readonly lampPosts: number;
  /** Lamp posts dropped by a drop reason. */
  readonly lampPostsDropped: number;
  /** Lamp posts dropped by the cap of SKYRIVER_DETAIL_LAMP_POST_CAP, after the drops. */
  readonly lampPostsCapped: number;
  /** Candidate rows left after the drops and the cap. This is the row count at density 1. */
  readonly survivors: number;
}

/**
 * The detail rows of one macro cell, in columns. Every typed array has `rowCount` entries.
 * The wrapper object is frozen. The typed arrays are not frozen, because a typed array with
 * elements cannot be frozen; no code writes to them after derivation.
 */
export interface CellDetail {
  readonly seed: number;
  readonly cellX: number;
  readonly cellZ: number;
  readonly density: number;
  readonly rowCount: number;
  /** Row centre, world metres. Y is the height above zero. */
  readonly centreX: Float64Array;
  readonly centreY: Float64Array;
  readonly centreZ: Float64Array;
  /** Row size. Width is along the width axis of the yaw, depth along the depth axis. */
  readonly sizeWidth: Float64Array;
  readonly sizeHeight: Float64Array;
  readonly sizeDepth: Float64Array;
  readonly yawRad: Float64Array;
  /** The rank in (0, 1). Parapets have rank 0. A row is kept at density d when rank < d. */
  readonly rank: Float64Array;
  /** Index into SKYRIVER_DISTRICT_DETAIL_KINDS. */
  readonly kind: Uint8Array;
  /** Index into SKYRIVER_DETAIL_WINDOW_SHADE_ROWS, or 255 for a row that does not emit. */
  readonly shade: Uint8Array;
  /** Archetype index of the host building's district. */
  readonly districtIndex: Uint8Array;
  /**
   * Id of the host building, from deriveUrbanBuildingIndex. A lamp row has no building host: its host
   * is its ground deck, and this column holds SKYRIVER_DETAIL_DECK_HOST_ID.
   */
  readonly hostBuildingId: Uint32Array;
  /**
   * Index into deriveUrbanMasses(seed) of the stage box the row sits on or rests on. For a lamp row it is
   * the index of the ground deck mass.
   */
  readonly hostMassIndex: Uint32Array;
  /** A 32-bit seed for the row. It comes from the cell stream and is stable. */
  readonly rowSeed: Uint32Array;
  readonly report: CellDetailReport;
}

/** One row read back from CellDetail, for tests and for the later renderer. */
export interface SkyriverDetailRow {
  readonly index: number;
  readonly kind: SkyriverDetailKind;
  readonly centre: readonly [number, number, number];
  readonly size: readonly [number, number, number];
  readonly yawRad: number;
  readonly rank: number;
  readonly shade: number;
  readonly districtIndex: number;
  readonly hostBuildingId: number;
  readonly hostMassIndex: number;
  readonly rowSeed: number;
}

/** A named error for every loud failure in this module. The code is the message. */
export class SkyriverDetailError extends Error {
  readonly code: string;
  constructor(code: string) {
    super(code);
    this.name = 'SkyriverDetailError';
    this.code = code;
  }
}

// ---------------------------------------------------------------------------------------------
// Tables
// ---------------------------------------------------------------------------------------------

/** The detail kinds. The row index is the id. */
export const SKYRIVER_DISTRICT_DETAIL_KINDS: readonly SkyriverDetailKind[] = Object.freeze([
  { id: 0, name: 'shopfront', class: 'street', emissive: true },
  { id: 1, name: 'awning', class: 'street', emissive: false },
  { id: 2, name: 'blade-sign', class: 'street', emissive: true },
  { id: 3, name: 'billboard', class: 'street', emissive: true },
  { id: 4, name: 'ledge', class: 'facade', emissive: false },
  { id: 5, name: 'duct', class: 'facade', emissive: false },
  { id: 6, name: 'vent', class: 'facade', emissive: false },
  { id: 7, name: 'balcony', class: 'facade', emissive: false },
  { id: 8, name: 'planter', class: 'facade', emissive: false },
  { id: 9, name: 'terrace-light', class: 'facade', emissive: true },
  { id: 10, name: 'parapet', class: 'roof', emissive: false },
  { id: 11, name: 'roof-unit', class: 'roof', emissive: false },
  { id: 12, name: 'water-tank', class: 'roof', emissive: false },
  { id: 13, name: 'antenna', class: 'roof', emissive: false },
  { id: 14, name: 'beacon', class: 'roof', emissive: true },
  { id: 15, name: 'helipad', class: 'roof', emissive: false },
  { id: 16, name: 'roof-sign', class: 'roof', emissive: true },
  { id: 17, name: 'crane', class: 'roof', emissive: false },
  { id: 18, name: 'garden', class: 'roof', emissive: false },
  { id: 19, name: 'needle', class: 'roof', emissive: false },
  { id: 20, name: 'lamp-post', class: 'street', emissive: false },
  { id: 21, name: 'lamp-head', class: 'street', emissive: true, unlitAllowed: true },
  // T12c. The ids 22 to 38 come after the T7 kinds, so the old ids keep their values.
  // A structural signature part is dark. An emissive part takes a sign shade, or the lamp shade of its
  // district where its role says so (see the shade rule in commit()).
  { id: 22, name: 'needle-crown', class: 'roof', emissive: false },
  { id: 23, name: 'terrace-rail', class: 'roof', emissive: true },
  { id: 24, name: 'terrace-lamp', class: 'roof', emissive: true },
  { id: 25, name: 'garden-edge', class: 'roof', emissive: false },
  { id: 26, name: 'tree', class: 'roof', emissive: false },
  { id: 27, name: 'garden-uplight', class: 'roof', emissive: true },
  { id: 28, name: 'vine', class: 'facade', emissive: false },
  { id: 29, name: 'stack', class: 'roof', emissive: false },
  { id: 30, name: 'gantry', class: 'roof', emissive: false },
  { id: 31, name: 'pipe', class: 'facade', emissive: false },
  { id: 32, name: 'atrium-band', class: 'facade', emissive: true },
  { id: 33, name: 'portal', class: 'facade', emissive: true },
  { id: 34, name: 'colonnade', class: 'facade', emissive: false },
  { id: 35, name: 'stall', class: 'street', emissive: false },
  { id: 36, name: 'lantern', class: 'street', emissive: true },
  { id: 37, name: 'lantern-string', class: 'street', emissive: true },
  { id: 38, name: 'roof-edge-light', class: 'roof', emissive: true },
  // T12f. A lit entrance is an emissive panel with a frame (the shader draws the frame). The others are dark.
  // The lamp above a loading door, the foot light of a shutter, the status light of a utility box and the tail
  // lights of a parked flier are drawn in the shader, so they take no row.
  { id: 39, name: 'entrance', class: 'street', emissive: true },
  { id: 40, name: 'shutter', class: 'street', emissive: false },
  { id: 41, name: 'loading-door', class: 'street', emissive: false },
  { id: 42, name: 'utility', class: 'street', emissive: false },
  { id: 43, name: 'parked-flier', class: 'street', emissive: false },
  // T15b. A street tree: its trunk is a narrow row, and its canopy is a row whose shader carves the outline.
  { id: 44, name: 'street-tree', class: 'street', emissive: false },
  // T15b. A post or bar of a terrace rail (dark steel). A steam plume above a stack (lit). A red warning light on a stack top.
  { id: 45, name: 'rail-post', class: 'roof', emissive: false },
  { id: 46, name: 'steam', class: 'roof', emissive: true },
  { id: 47, name: 'warning-light', class: 'roof', emissive: true },
  // T15b. A green roof slab: a planted top, dark green and mottled.
  { id: 48, name: 'green-roof', class: 'roof', emissive: false },
]);

/**
 * The twelve palette rows, in the order of render/windowPalette.ts. The row index is the shade. The
 * world layer keeps its own copy of the order, so it never imports render code. The test checks it.
 */
export const SKYRIVER_DETAIL_WINDOW_SHADE_ROWS: readonly SkyriverWindowShade[] = Object.freeze([
  'ice-pale', 'ice-steel', 'azure', 'cyan', 'aqua', 'teal',
  'magenta', 'violet', 'rose', 'amber', 'sodium', 'sand-pale',
]);

/** A row that does not emit light has this shade. */
export const SKYRIVER_DETAIL_NO_SHADE = 255;
/**
 * The cell row limit at density 1. A cell above it throws. T12c: it was 1,600. The signature parts (crowns,
 * rails, gardens, stacks, atrium bands, stalls) raise the largest cell of seed 424242 above that. The limit is
 * now 3,200. The measured peak is in the T12c report.
 */
export const SKYRIVER_DETAIL_CELL_ROW_LIMIT = 3200;
/** The host id of a lamp row. Building ids are never this value; a lamp row hangs from its deck. */
export const SKYRIVER_DETAIL_DECK_HOST_ID = 0xffffffff;
/**
 * The most lamp posts of one cell. Lamp posts are essential (rank 0): every density keeps them. When a
 * cell has more lamp positions than this after the drops, the posts are chosen evenly along the list.
 * T7u: this was 160. A capped lamp keeps its pool in the street shader but has no pole and no head row, so
 * half the lamps of the largest cells had no head. The largest cell of seed 424242 holds 320 posts, and
 * its rows stay under SKYRIVER_DETAIL_CELL_ROW_LIMIT (1,470 rows). So the cap is the field size.
 */
export const SKYRIVER_DETAIL_LAMP_POST_CAP = 320;
/** A lamp post is a pole of this width and depth, metres. Its height is URBAN_LAMP_HEIGHT_M. */
const LAMP_POLE_WIDTH_M = 0.4;
/** A lamp head is a box of this width, depth and height, metres. It sits on top of its pole. */
const LAMP_HEAD_WIDTH_M = 0.8;
const LAMP_HEAD_HEIGHT_M = 0.5;
/** The share of sign rows that are dark (an off sign). The window reads it from the row seed. */
export const SKYRIVER_DETAIL_DARK_SIGN_SHARE = 0.12;
/** The dominant sign shade of a district takes this share of its sign rows, when it has more than one. */
const DOMINANT_SIGN_SHADE_SHARE = 0.6;

/** The kinds a district draws from its candidate budget. Parapets are not drawn. Each one is added to every exposed roof. */
type DrawKind =
  | 'shopfront' | 'blade-sign' | 'billboard' | 'roof-sign'
  | 'ledge' | 'duct' | 'balcony' | 'planter'
  | 'roof-unit' | 'water-tank' | 'antenna' | 'needle' | 'helipad' | 'crane' | 'garden';

/** One district's detail rules. The kit densities scale the weights. See drawScale. */
export interface DistrictDetailRule {
  /** Candidate draws per building, inclusive range. */
  readonly budget: readonly [number, number];
  /** Base draw weights. The kit scales the sign, shopfront and terrace weights. */
  readonly weights: Readonly<Partial<Record<DrawKind, number>>>;
  /** Chance of an awning over a shopfront. */
  readonly awningChance: number;
  /** Chance of a vent beside a duct. */
  readonly ventChance: number;
  /** Chance of a terrace light on a balcony. */
  readonly lightChance: number;
  /** Chance of a planter on a balcony. */
  readonly planterChance: number;
  /** The kinds that make the district's signature. */
  readonly signature: readonly SkyriverDetailKindName[];
}

export const SKYRIVER_DISTRICT_DETAIL_RULES: Readonly<Record<SkyriverDistrictArchetypeId, DistrictDetailRule>> = Object.freeze({
  // T12c. Each signature part is a fixed pass that runs before the budget draws. The `signature` list
  // names the kinds that make the district's skyline and street identity. DD-g reads it.
  // T12f: shopfront 3.0 -> 1.5. The street side now gives every neon base its lit frontage, so the budget keeps fewer
  // shopfronts above it. The rows of the cell limit and of the High capacity need the room.
  'neon-market': Object.freeze({
    budget: [30, 50] as const,
    weights: Object.freeze({ shopfront: 1.5, 'blade-sign': 1.2, billboard: 0.5, 'roof-sign': 0.4, ledge: 0.3, duct: 0.2, 'roof-unit': 0.5, 'water-tank': 0.3 }),
    awningChance: 0.6, ventChance: 0.3, lightChance: 0, planterChance: 0,
    signature: Object.freeze(['stall', 'lantern', 'lantern-string', 'blade-sign', 'billboard'] as const),
  }),
  'spire-core': Object.freeze({
    budget: [24, 40] as const,
    // T12c: duct 0.1 -> 0.05. Spire-core has fewer rows since its mast draw became the crown, so a duct of the
    // foundry signature took more than 5 % of its rows (DD-g). The duct is a foundry signature kind.
    weights: Object.freeze({ antenna: 2.5, helipad: 0.1, ledge: 0.1, duct: 0.05, shopfront: 0.6, 'blade-sign': 0.1, 'roof-unit': 0.5 }),
    awningChance: 0.5, ventChance: 0, lightChance: 0, planterChance: 0,
    signature: Object.freeze(['needle-crown', 'antenna'] as const),
  }),
  'foundry-docks': Object.freeze({
    budget: [28, 44] as const,
    weights: Object.freeze({ duct: 2.0, 'water-tank': 1.0, crane: 0.8, 'roof-unit': 0.6, ledge: 0.2, shopfront: 0.6, 'blade-sign': 0.1 }),
    awningChance: 0.3, ventChance: 0.7, lightChance: 0, planterChance: 0,
    signature: Object.freeze(['stack', 'gantry', 'pipe', 'duct', 'vent', 'crane'] as const),
  }),
  'velvet-terraces': Object.freeze({
    budget: [30, 50] as const,
    weights: Object.freeze({ balcony: 3.0, shopfront: 1.2, 'blade-sign': 0.25, 'roof-unit': 0.3, ledge: 0.1 }),
    awningChance: 0.6, ventChance: 0, lightChance: 0.8, planterChance: 0.05,
    signature: Object.freeze(['terrace-rail', 'terrace-lamp', 'balcony', 'terrace-light'] as const),
  }),
  'civic-arcology': Object.freeze({
    budget: [24, 40] as const,
    weights: Object.freeze({ helipad: 0.8, ledge: 2.0, shopfront: 0.6, billboard: 0.1, 'roof-unit': 1.5, 'water-tank': 0.2 }),
    awningChance: 0.8, ventChance: 0, lightChance: 0, planterChance: 0,
    signature: Object.freeze(['atrium-band', 'portal', 'colonnade', 'helipad'] as const),
  }),
  'sky-gardens': Object.freeze({
    budget: [26, 42] as const,
    weights: Object.freeze({ garden: 2.0, planter: 2.0, shopfront: 0.6, 'blade-sign': 0.3, 'roof-unit': 0.3, ledge: 0.1 }),
    awningChance: 0.4, ventChance: 0, lightChance: 0, planterChance: 0,
    signature: Object.freeze(['garden-edge', 'tree', 'garden-uplight', 'vine'] as const),
  }),
});

// ---------------------------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------------------------

const KIND: Readonly<Record<SkyriverDetailKindName, number>> = Object.freeze({
  shopfront: 0, awning: 1, 'blade-sign': 2, billboard: 3, ledge: 4, duct: 5, vent: 6, balcony: 7, planter: 8,
  'terrace-light': 9, parapet: 10, 'roof-unit': 11, 'water-tank': 12, antenna: 13, beacon: 14, helipad: 15,
  'roof-sign': 16, crane: 17, garden: 18, needle: 19, 'lamp-post': 20, 'lamp-head': 21,
  'needle-crown': 22, 'terrace-rail': 23, 'terrace-lamp': 24, 'garden-edge': 25, tree: 26, 'garden-uplight': 27,
  vine: 28, stack: 29, gantry: 30, pipe: 31, 'atrium-band': 32, portal: 33, colonnade: 34, stall: 35,
  lantern: 36, 'lantern-string': 37, 'roof-edge-light': 38,
  entrance: 39, shutter: 40, 'loading-door': 41, utility: 42, 'parked-flier': 43, 'street-tree': 44,
  'rail-post': 45, steam: 46, 'warning-light': 47, 'green-roof': 48,
});

const ROSE_SHADE = SKYRIVER_DETAIL_WINDOW_SHADE_ROWS.indexOf('rose');
// T15b. The cold white shade of a crown beacon.
const ICE_SHADE = SKYRIVER_DETAIL_WINDOW_SHADE_ROWS.indexOf('ice-pale');
const HALF_PI = Math.PI / 2;
const U32_SCALE = 4294967296;
const EPS = 1e-9;
/** Two boxes overlap by more than this on each of the three axes, the rows intrude. Metres. */
const INTRUSION_DEPTH_M = 0.5;
/** Two boxes that touch within this distance count as touching, not as overlapping. Metres. */
const TOP_TOLERANCE_M = 0.05;
/** The tour chasm trench half width. It matches the trench rule of world/urbanGrid.ts. Metres. */
const CHASM_TRENCH_HALF_WIDTH_M = 420;
/** A blade sign spans heights from this far above the deck. Metres. */
const BLADE_MIN_ABOVE_DECK_M = 12;
/** A blade sign spans heights up to this far above the deck. Metres. */
const BLADE_MAX_ABOVE_DECK_M = 120;
/** Attempts per candidate draw before the draw gives up. */
const ATTEMPTS_PER_DRAW = 3;

function fail(code: string): never {
  throw new SkyriverDetailError(code);
}

// Check the kind table once, when the module loads. A broken table stops the load.
for (const kind of SKYRIVER_DISTRICT_DETAIL_KINDS) {
  if (KIND[kind.name] !== kind.id) fail(`SKYRIVER_DETAIL_KIND_TABLE:${kind.name}`);
}
if (SKYRIVER_DISTRICT_DETAIL_KINDS.length !== Object.keys(KIND).length) fail('SKYRIVER_DETAIL_KIND_TABLE_COUNT');
if (ROSE_SHADE < 0 || ROSE_SHADE >= 12) fail('SKYRIVER_DETAIL_ROSE_SHADE');

// ---------------------------------------------------------------------------------------------
// Frames, boxes and faces
// ---------------------------------------------------------------------------------------------

/**
 * A building frame: the parcel centre and the building yaw. The building axes are a (across) and b
 * (along). a runs along (cos, -sin), and b runs along (sin, cos), both in world x and z.
 */
interface Frame {
  readonly cx: number;
  readonly cz: number;
  readonly yaw: number;
  readonly cos: number;
  readonly sin: number;
}

/** One stage box of a building, in the building frame. Half sizes are along a and b. */
interface BoxInfo {
  readonly massIndex: number;
  readonly stage: number;
  readonly a: number;
  readonly b: number;
  readonly hw: number;
  readonly hd: number;
  readonly y0: number;
  readonly top: number;
  /** True when no other box of the building covers the top face. */
  readonly exposed: boolean;
}

/** A face of a box. The normal and the tangent are unit vectors in the building frame. */
interface FaceDef {
  readonly nA: number;
  readonly nB: number;
  readonly tA: number;
  readonly tB: number;
  /** The row yaw is the frame yaw plus this offset. Its depth axis then points along the normal. */
  readonly yawOffset: number;
  /** True when the normal runs along a. Then the half size along the normal is hw. */
  readonly normalIsA: boolean;
}

const FACES: readonly FaceDef[] = Object.freeze([
  { nA: 1, nB: 0, tA: 0, tB: 1, yawOffset: HALF_PI, normalIsA: true },
  { nA: -1, nB: 0, tA: 0, tB: 1, yawOffset: -HALF_PI, normalIsA: true },
  { nA: 0, nB: 1, tA: 1, tB: 0, yawOffset: 0, normalIsA: false },
  { nA: 0, nB: -1, tA: 1, tB: 0, yawOffset: Math.PI, normalIsA: false },
]);

/** A world-space box: centre, size and yaw. It is the output shape of a row. */
interface Rect {
  readonly cx: number;
  readonly cy: number;
  readonly cz: number;
  readonly w: number;
  readonly h: number;
  readonly d: number;
  readonly yaw: number;
}

/** A world-space axis-aligned box. */
interface Aabb {
  readonly minX: number;
  readonly maxX: number;
  readonly minY: number;
  readonly maxY: number;
  readonly minZ: number;
  readonly maxZ: number;
}

function worldX(f: Frame, a: number, b: number): number {
  return f.cx + a * f.cos + b * f.sin;
}

function worldZ(f: Frame, a: number, b: number): number {
  return f.cz - a * f.sin + b * f.cos;
}

function halfNormal(box: BoxInfo, face: number): number {
  const def = FACES[face]!;
  return def.normalIsA ? box.hw : box.hd;
}

function halfTangent(box: BoxInfo, face: number): number {
  const def = FACES[face]!;
  return def.normalIsA ? box.hd : box.hw;
}

/** The sizes of the footprint, along a and b, for a box turned by a quarter turn or not. */
function footprintExtents(rotated: boolean, w: number, d: number): { readonly ea: number; readonly eb: number } {
  return rotated ? { ea: d / 2, eb: w / 2 } : { ea: w / 2, eb: d / 2 };
}

/** A rectangle on a face. The normal centre is measured from the box centre, along the normal. */
function faceRect(
  frame: Frame,
  box: BoxInfo,
  face: number,
  s: number,
  normalCentre: number,
  yBottom: number,
  tangentSize: number,
  height: number,
  normalSize: number,
): Rect {
  const def = FACES[face]!;
  const a = box.a + def.nA * normalCentre + def.tA * s;
  const b = box.b + def.nB * normalCentre + def.tB * s;
  return {
    cx: worldX(frame, a, b),
    cy: yBottom + height / 2,
    cz: worldZ(frame, a, b),
    w: tangentSize,
    h: height,
    d: normalSize,
    yaw: frame.yaw + def.yawOffset,
  };
}

/** A rectangle on a top face. The offsets are along a and b from the box centre. */
function topRect(frame: Frame, box: BoxInfo, sa: number, sb: number, rotated: boolean, w: number, d: number, h: number): Rect {
  const a = box.a + sa;
  const b = box.b + sb;
  return {
    cx: worldX(frame, a, b),
    cy: box.top + h / 2,
    cz: worldZ(frame, a, b),
    w,
    h,
    d,
    yaw: frame.yaw + (rotated ? HALF_PI : 0),
  };
}

/** A rectangle that stands on top of another rectangle. Its centre is over the host centre. */
function stackRect(frame: Frame, host: Rect, w: number, d: number, h: number): Rect {
  return {
    cx: host.cx,
    cy: host.cy + host.h / 2 + h / 2,
    cz: host.cz,
    w,
    h,
    d,
    yaw: frame.yaw,
  };
}

function rectAabb(r: Rect): Aabb {
  const c = skyMath.cos(r.yaw);
  const s = skyMath.sin(r.yaw);
  const ex = Math.abs((r.w / 2) * c) + Math.abs((r.d / 2) * s);
  const ez = Math.abs((r.w / 2) * s) + Math.abs((r.d / 2) * c);
  return {
    minX: r.cx - ex,
    maxX: r.cx + ex,
    minY: r.cy - r.h / 2,
    maxY: r.cy + r.h / 2,
    minZ: r.cz - ez,
    maxZ: r.cz + ez,
  };
}

function massAabb(mass: SkyriverMass): Aabb {
  return rectAabb({
    cx: mass.x,
    cy: mass.y0 + mass.height / 2,
    cz: mass.z,
    w: mass.width,
    h: mass.height,
    d: mass.depth,
    yaw: mass.yawRad ?? 0,
  });
}

/** True when two boxes overlap by more than INTRUSION_DEPTH_M on each of the three axes. */
function overlapsDeep(p: Aabb, q: Aabb): boolean {
  return Math.min(p.maxX, q.maxX) - Math.max(p.minX, q.minX) > INTRUSION_DEPTH_M
    && Math.min(p.maxY, q.maxY) - Math.max(p.minY, q.minY) > INTRUSION_DEPTH_M
    && Math.min(p.maxZ, q.maxZ) - Math.max(p.minZ, q.minZ) > INTRUSION_DEPTH_M;
}

/** The size rule: no row has two dimensions above 8 m while its third dimension is above 2.5 m. */
function assertSizeRule(rect: Rect): void {
  const dims = [rect.w, rect.h, rect.d];
  const long = dims.filter((v) => v > 8).length;
  const short = dims.filter((v) => v <= 8);
  if (long >= 2 && (short.length === 0 || short[0]! > 2.5)) {
    fail(`SKYRIVER_DETAIL_SIZE_RULE:${dims.map((v) => v.toFixed(3)).join('x')}`);
  }
}

function buildingFrame(building: UrbanBuilding): Frame {
  const yaw = building.yawRad;
  return { cx: building.centreX, cz: building.centreZ, yaw, cos: skyMath.cos(yaw), sin: skyMath.sin(yaw) };
}

/** The stage boxes of a building in its frame. Each box is marked exposed when no box covers its top. */
function buildingBoxes(building: UrbanBuilding, masses: readonly SkyriverMass[], frame: Frame): readonly BoxInfo[] {
  const raw = building.boxes.map((ref) => {
    const mass = masses[ref.massIndex];
    if (mass === undefined) fail(`SKYRIVER_DETAIL_MASS_INDEX:${building.id}:${ref.massIndex}`);
    if ((mass.yawRad ?? 0) !== building.yawRad) fail(`SKYRIVER_DETAIL_BOX_YAW:${building.id}:${ref.massIndex}`);
    const dx = mass.x - frame.cx;
    const dz = mass.z - frame.cz;
    return {
      massIndex: ref.massIndex,
      stage: ref.stage,
      a: dx * frame.cos - dz * frame.sin,
      b: dx * frame.sin + dz * frame.cos,
      hw: mass.width / 2,
      hd: mass.depth / 2,
      y0: mass.y0,
      top: mass.y0 + mass.height,
    };
  });
  return Object.freeze(raw.map((box, j) => {
    const covered = raw.some((other, k) => k !== j
      && other.top > box.top + TOP_TOLERANCE_M
      && other.y0 < box.top + TOP_TOLERANCE_M
      && Math.min(box.a + box.hw, other.a + other.hw) - Math.max(box.a - box.hw, other.a - other.hw) > TOP_TOLERANCE_M
      && Math.min(box.b + box.hd, other.b + other.hd) - Math.max(box.b - box.hd, other.b - other.hd) > TOP_TOLERANCE_M);
    return Object.freeze({ ...box, exposed: !covered });
  }));
}

// ---------------------------------------------------------------------------------------------
// Candidate generation
// ---------------------------------------------------------------------------------------------

/**
 * The shade rule of a row. A lamp row takes its shade from its lamp state.
 *   sign: one of the sign shades of the district kit (the first takes most rows, see pickSignShade).
 *   rail: one of the rose and violet rows of the kit (a terrace rail).
 *   lamp-shade: the lamp row of the district (the warm white of an atrium, a portal, a roof edge light).
 *   rose: the rose row (a beacon).
 */
type Role = 'sign' | 'rose' | 'none' | 'lamp' | 'rail' | 'lamp-shade' | 'ice';

/** The palette rows a row of one district can take. The rows come from the district kit. */
interface ShadeSet {
  /** The sign shades of the kit. A sign row takes one of them. */
  readonly sign: readonly number[];
  /** The rose and violet rows among the sign shades. A rail row takes one of them. */
  readonly rail: readonly number[];
  /** The lamp row of the kit. A lamp-shade row takes it. */
  readonly lamp: number;
}

/** The shade set of a lamp post, which takes its shade from its lamp state, not from this set. */
const NO_SHADES: ShadeSet = Object.freeze({ sign: Object.freeze([]), rail: Object.freeze([]), lamp: SKYRIVER_DETAIL_NO_SHADE });

/** A row before it is committed. It has a kind, a box, a host and a role. */
interface Pending {
  readonly kind: number;
  readonly rect: Rect;
  readonly hostMassIndex: number;
  readonly role: Role;
  readonly essential: boolean;
  /** The part this row belongs to. Rows of one part are kept or dropped together, and they share a rank. */
  readonly group?: number;
  /** The shade of a lamp row (role 'lamp'): a palette row, or NO_SHADE for an unlit head. */
  readonly lampShade?: number;
}

/**
 * A committed candidate: a row with its seed, its rank and its shade. A building row names its building.
 * A lamp row has no building: its host is its deck, and `building` is undefined.
 */
interface Candidate {
  readonly kind: number;
  readonly rect: Rect;
  readonly hostMassIndex: number;
  readonly building: UrbanBuilding | undefined;
  readonly districtIndex: number;
  readonly essential: boolean;
  readonly rank: number;
  readonly rowSeed: number;
  readonly shade: number;
  /** The part of the row, or NO_GROUP for a row that is its own part. */
  readonly group: number;
}

/** A row that is its own part. */
const NO_GROUP = -1;

/** The counter of part ids in one cell. A part id is unique within the cell. */
interface GroupCounter {
  next: number;
}

/** The state of one building while its candidates are drawn. */
interface Ctx {
  readonly random: DeterministicRandom;
  readonly frame: Frame;
  readonly boxes: readonly BoxInfo[];
  readonly exposed: readonly BoxInfo[];
  readonly lowest: readonly BoxInfo[];
  readonly groundY: number;
  readonly rule: DistrictDetailRule;
  readonly shades: ShadeSet;
  readonly building: UrbanBuilding;
  readonly archetypeId: SkyriverDistrictArchetypeId;
  readonly districtIndex: number;
  /** The rows of this building so far, as boxes. A new row must not overlap one of them. */
  readonly placed: Aabb[];
  /** The committed candidates of this building, in order. */
  readonly out: Candidate[];
  /** The part counter of the cell. A multi-row part takes the next id. */
  readonly groups: GroupCounter;
  /** The seed index, for the gap rays (T12f). */
  readonly index: SeedIndex;
  /** The deck of the building, or undefined when its deck has no box. */
  readonly deck: DeckRecord | undefined;
  /** The widest street face of the base stage: the face with the largest outward gap (T12f). */
  readonly streetFace: number;
  /** The outward gaps of the four faces of each lowest box, in the order of `lowest` (T12f). */
  readonly lowestGaps: readonly (readonly number[])[];
  /** T15g. The tops that took a green roof (placeGreenRoofs). A garden planter stands on a green roof of this set only. */
  readonly greened: Set<BoxInfo>;
  /** T15g. The bounds of the parapet rows in `placed`. A garden canopy does not test against them (see canopyFree). */
  readonly parapetBounds: Set<Aabb>;
}

type Placer = (ctx: Ctx) => readonly Pending[] | undefined;

function unit(random: DeterministicRandom): number {
  return random.nextUint32() / U32_SCALE;
}

function range(random: DeterministicRandom, lo: number, hi: number): number {
  return lo + (hi - lo) * unit(random);
}

/** A value in [-half, half]. The caller checks that half is not negative. */
function symmetric(random: DeterministicRandom, half: number): number {
  return range(random, -half, half);
}

function pickIndex(random: DeterministicRandom, count: number): number {
  if (count <= 0) fail('SKYRIVER_DETAIL_PICK_EMPTY');
  return Math.min(count - 1, Math.floor(unit(random) * count));
}

function pick<T>(random: DeterministicRandom, items: readonly T[]): T {
  return items[pickIndex(random, items.length)]!;
}

/**
 * A rectangle on a face, or undefined when it does not fit. A facade row must stay inside the face,
 * so its tangent range and its height range must lie inside the face and the box.
 */
function facadeRect(
  ctx: Ctx,
  box: BoxInfo,
  face: number,
  s: number,
  normalCentre: number,
  yBottom: number,
  tangentSize: number,
  height: number,
  normalSize: number,
): Rect | undefined {
  if (Math.abs(s) + tangentSize / 2 > halfTangent(box, face) + EPS) return undefined;
  if (yBottom < box.y0 - EPS || yBottom + height > box.top + EPS) return undefined;
  return faceRect(ctx.frame, box, face, s, normalCentre, yBottom, tangentSize, height, normalSize);
}

function pend(kind: SkyriverDetailKindName, rect: Rect, box: BoxInfo, role: Role, essential = false): Pending {
  return { kind: KIND[kind], rect, hostMassIndex: box.massIndex, role, essential };
}

function placeShopfront(ctx: Ctx): readonly Pending[] | undefined {
  if (ctx.lowest.length === 0) return undefined;
  const box = pick(ctx.random, ctx.lowest);
  const face = pickIndex(ctx.random, 4);
  const L = halfTangent(box, face);
  const hn = halfNormal(box, face);
  const tS = Math.min(range(ctx.random, 6, 14), 2 * L - 0.6);
  const h = range(ctx.random, 4, 6);
  const yb = ctx.groundY + range(ctx.random, 3, 8);
  if (tS < 6) return undefined;
  const s = symmetric(ctx.random, L - tS / 2);
  const shop = facadeRect(ctx, box, face, s, hn + 0.2, yb, tS, h, 0.4);
  if (shop === undefined) return undefined;
  const out: Pending[] = [pend('shopfront', shop, box, 'sign')];
  const dA = range(ctx.random, 2, 3);
  if (unit(ctx.random) < ctx.rule.awningChance) {
    const awning = facadeRect(ctx, box, face, s, hn + dA / 2, yb + h + 0.2, Math.min(tS + 1, 2 * L - 0.2), 0.3, dA);
    if (awning !== undefined) out.push(pend('awning', awning, box, 'none'));
  }
  return out;
}

function placeBlade(ctx: Ctx): readonly Pending[] | undefined {
  const box = pick(ctx.random, ctx.boxes);
  const face = pickIndex(ctx.random, 4);
  const L = halfTangent(box, face);
  const hn = halfNormal(box, face);
  const lo = Math.max(box.y0, ctx.groundY + BLADE_MIN_ABOVE_DECK_M);
  const hi = Math.min(box.top, ctx.groundY + BLADE_MAX_ABOVE_DECK_M);
  if (hi - lo < 8 || L < 0.2) return undefined;
  const h = Math.min(range(ctx.random, 8, 40), hi - lo);
  const yb = lo + unit(ctx.random) * (hi - lo - h);
  const nS = range(ctx.random, 1.2, 3);
  const s = symmetric(ctx.random, L - 0.2);
  const sign = facadeRect(ctx, box, face, s, hn + nS / 2, yb, 0.4, h, nS);
  return sign === undefined ? undefined : [pend('blade-sign', sign, box, 'sign')];
}

function placeBillboard(ctx: Ctx): readonly Pending[] | undefined {
  const box = pick(ctx.random, ctx.boxes);
  const face = pickIndex(ctx.random, 4);
  const L = halfTangent(box, face);
  const hn = halfNormal(box, face);
  const tS = Math.min(range(ctx.random, 12, 40), 2 * L - 1);
  const lo = Math.max(box.y0, ctx.groundY + 3);
  const room = box.top - lo;
  if (tS < 12 || room < 6) return undefined;
  const h = Math.min(range(ctx.random, 6, 20), room);
  const yb = lo + unit(ctx.random) * (room - h);
  const s = symmetric(ctx.random, L - tS / 2);
  const panel = facadeRect(ctx, box, face, s, hn + 0.3, yb, tS, h, 0.6);
  return panel === undefined ? undefined : [pend('billboard', panel, box, 'sign')];
}

function placeRoofSign(ctx: Ctx): readonly Pending[] | undefined {
  const box = pick(ctx.random, ctx.exposed);
  const face = pickIndex(ctx.random, 4);
  const L = halfTangent(box, face);
  const tS = Math.min(range(ctx.random, 8, 20), 2 * L - 1);
  const h = range(ctx.random, 4, 8);
  if (tS < 8) return undefined;
  const s = symmetric(ctx.random, L - tS / 2);
  // The panel stands 0.8 m in from the edge. Its footprint lies inside the top face.
  const panel = faceRect(ctx.frame, box, face, s, halfNormal(box, face) - 0.8, box.top, tS, h, 0.6);
  return [pend('roof-sign', panel, box, 'sign')];
}

function placeLedge(ctx: Ctx): readonly Pending[] | undefined {
  const box = pick(ctx.random, ctx.boxes);
  const face = pickIndex(ctx.random, 4);
  if (halfTangent(box, face) < 1) return undefined;
  // A joint ledge sits under the seam of the box above. A cornice sits under the roof edge.
  const yb = box.exposed ? box.top - 0.8 : box.top - 1.8;
  const ledge = facadeRect(ctx, box, face, 0, halfNormal(box, face) + 0.3, yb, 2 * halfTangent(box, face) - 0.2, 0.8, 0.6);
  return ledge === undefined ? undefined : [pend('ledge', ledge, box, 'none')];
}

function placeDuct(ctx: Ctx): readonly Pending[] | undefined {
  const box = pick(ctx.random, ctx.boxes);
  const face = pickIndex(ctx.random, 4);
  const L = halfTangent(box, face);
  const hn = halfNormal(box, face);
  if (L < 1) return undefined;
  const yb = Math.max(box.y0 + 0.5, ctx.groundY);
  const top = Math.min(box.top - 0.5, yb + range(ctx.random, 12, 60));
  const h = top - yb;
  if (h < 6) return undefined;
  const s = symmetric(ctx.random, L - 0.75);
  const duct = facadeRect(ctx, box, face, s, hn + 0.75, yb, 1.5, h, 1.5);
  if (duct === undefined) return undefined;
  const out: Pending[] = [pend('duct', duct, box, 'none')];
  const side = unit(ctx.random) < 0.5 ? -1 : 1;
  if (unit(ctx.random) < ctx.rule.ventChance) {
    const vent = facadeRect(ctx, box, face, s + side * 1.5, hn + 0.6, top - 1.5, 1.2, 1.0, 1.2);
    if (vent !== undefined) out.push(pend('vent', vent, box, 'none'));
  }
  return out;
}

function placeBalcony(ctx: Ctx): readonly Pending[] | undefined {
  const box = pick(ctx.random, ctx.boxes);
  const face = pickIndex(ctx.random, 4);
  const L = halfTangent(box, face);
  const hn = halfNormal(box, face);
  if (L < 3.5 || box.top - box.y0 < 3.2) return undefined;
  // T15g: a street balcony is 4 to 8 m wide and projects 2.5 m, the same as a step balcony (its lit outer edge is the shader).
  const W = Math.min(range(ctx.random, 4, 8), 2 * L - 1);
  const D = BALCONY_DEPTH_M;
  const yb = box.y0 + 1 + unit(ctx.random) * (box.top - box.y0 - 2.2);
  const s = symmetric(ctx.random, L - W / 2);
  const slab = facadeRect(ctx, box, face, s, hn + D / 2, yb, W, 0.4, D);
  if (slab === undefined) return undefined;
  const out: Pending[] = [pend('balcony', slab, box, 'none')];
  if (unit(ctx.random) < ctx.rule.lightChance) {
    const light = facadeRect(ctx, box, face, s - (W / 2 - 0.6), hn + 0.2, yb + 0.4, 0.4, 0.3, 0.4);
    if (light !== undefined) out.push(pend('terrace-light', light, box, 'sign'));
  }
  if (unit(ctx.random) < ctx.rule.planterChance) {
    const planter = facadeRect(ctx, box, face, s, hn + 0.45, yb + 0.4, W - 2, 0.9, 0.9);
    if (planter !== undefined) out.push(pend('planter', planter, box, 'none'));
  }
  return out;
}

function placePlanter(ctx: Ctx): readonly Pending[] | undefined {
  const box = pick(ctx.random, ctx.boxes);
  const face = pickIndex(ctx.random, 4);
  const L = halfTangent(box, face);
  const hn = halfNormal(box, face);
  const tS = range(ctx.random, 2, 4);
  const lo = box.y0 + 3;
  const hi = box.top - 1.5;
  if (tS > 2 * L || hi < lo) return undefined;
  const yb = range(ctx.random, lo, hi);
  const s = symmetric(ctx.random, L - tS / 2);
  const planter = facadeRect(ctx, box, face, s, hn + 0.45, yb, tS, 0.9, 0.9);
  return planter === undefined ? undefined : [pend('planter', planter, box, 'none')];
}

function placeRoofUnit(ctx: Ctx): readonly Pending[] | undefined {
  const box = pick(ctx.random, ctx.exposed);
  const rotated = unit(ctx.random) < 0.5;
  const w = range(ctx.random, 3, 8);
  const d = range(ctx.random, 3, 8);
  const h = range(ctx.random, 3, 8);
  const ext = footprintExtents(rotated, w, d);
  if (ext.ea > box.hw || ext.eb > box.hd) return undefined;
  const sa = symmetric(ctx.random, box.hw - ext.ea);
  const sb = symmetric(ctx.random, box.hd - ext.eb);
  return [pend('roof-unit', topRect(ctx.frame, box, sa, sb, rotated, w, d, h), box, 'none')];
}

function placeWaterTank(ctx: Ctx): readonly Pending[] | undefined {
  const box = pick(ctx.random, ctx.exposed);
  const w = range(ctx.random, 4, 7);
  const d = range(ctx.random, 4, 7);
  const h = range(ctx.random, 3, 5);
  if (w / 2 > box.hw || d / 2 > box.hd) return undefined;
  const sa = symmetric(ctx.random, box.hw - w / 2);
  const sb = symmetric(ctx.random, box.hd - d / 2);
  return [pend('water-tank', topRect(ctx.frame, box, sa, sb, false, w, d, h), box, 'none')];
}

/** A tall thin mast with a beacon at its top. The beacon stands on the mast top. */
function placeMast(ctx: Ctx, kind: 'antenna' | 'needle'): readonly Pending[] | undefined {
  const box = pick(ctx.random, ctx.exposed);
  const size = kind === 'antenna' ? 0.4 : range(ctx.random, 3, 5);
  const h = kind === 'antenna' ? range(ctx.random, 20, 60) : range(ctx.random, 60, 200);
  if (size / 2 > box.hw || size / 2 > box.hd) return undefined;
  const sa = symmetric(ctx.random, box.hw - size / 2);
  const sb = symmetric(ctx.random, box.hd - size / 2);
  const mast = topRect(ctx.frame, box, sa, sb, false, size, size, h);
  const beacon = stackRect(ctx.frame, mast, 0.8, 0.8, 0.8);
  return [pend(kind, mast, box, 'none'), pend('beacon', beacon, box, 'rose')];
}

function placeAntenna(ctx: Ctx): readonly Pending[] | undefined {
  return placeMast(ctx, 'antenna');
}

function placeNeedle(ctx: Ctx): readonly Pending[] | undefined {
  return placeMast(ctx, 'needle');
}

function placeHelipad(ctx: Ctx): readonly Pending[] | undefined {
  const box = pick(ctx.random, ctx.exposed);
  if (box.hw < 9 || box.hd < 9) return undefined;
  const sa = symmetric(ctx.random, box.hw - 9);
  const sb = symmetric(ctx.random, box.hd - 9);
  return [pend('helipad', topRect(ctx.frame, box, sa, sb, false, 18, 18, 0.4), box, 'none')];
}

/** A mast with a jib on top. The jib rests on the mast top. */
function placeCrane(ctx: Ctx): readonly Pending[] | undefined {
  const box = pick(ctx.random, ctx.exposed);
  if (box.hw < 1.5 || box.hd < 1.5) return undefined;
  const h = range(ctx.random, 25, 50);
  const sa = symmetric(ctx.random, box.hw - 0.9);
  const sb = symmetric(ctx.random, box.hd - 0.9);
  const mast = topRect(ctx.frame, box, sa, sb, false, 1.8, 1.8, h);
  const length = range(ctx.random, 18, 36);
  const rotated = unit(ctx.random) < 0.5;
  const jib: Rect = {
    cx: mast.cx,
    cy: mast.cy + mast.h / 2 + 1.0,
    cz: mast.cz,
    w: length,
    h: 2.0,
    d: 2.0,
    yaw: ctx.frame.yaw + (rotated ? HALF_PI : 0),
  };
  // The red warning lights are emissive tips in the shader: the mast top and the jib end face.
  return [pend('crane', mast, box, 'none'), pend('crane', jib, box, 'none')];
}

/** A low planting box on a roof with a tree on it. */
/**
 * T15g. The height of the green roof under a top face: GREEN_ROOF_HEIGHT_M when the top takes a green roof (sky-gardens,
 * and the inset rectangle is at least 4 m square), else 0. A garden planter stands on it.
 */
function greenRoofLift(ctx: Ctx, box: BoxInfo): number {
  return ctx.greened.has(box) ? GREEN_ROOF_HEIGHT_M : 0;
}

/**
 * T15g. True when a top takes a green roof: the inset rectangle is at least 4 m square, and no box of the building stands on
 * the top over that rectangle. A top that a box partly covers takes none, so the roof row always rests on an uncovered top.
 */
function greenRoofFits(ctx: Ctx, box: BoxInfo): boolean {
  const w = 2 * box.hw - 2 * GREEN_ROOF_INSET_M;
  const d = 2 * box.hd - 2 * GREEN_ROOF_INSET_M;
  if (w < 4 || d < 4) return false;
  // A podium below 8 m keeps its frontage clear (the green roof row would sit over the frontage bays, DD-w).
  if (box.top - ctx.groundY < FRONTAGE_BAND_TOP_M + 2) return false;
  return !ctx.boxes.some((other) => other !== box
    && other.y0 < box.top + SETBACK_TOLERANCE_M
    && other.top > box.top + SETBACK_TOLERANCE_M
    && Math.abs(other.a - box.a) < other.hw + w / 2 - SETBACK_TOLERANCE_M
    && Math.abs(other.b - box.b) < other.hd + d / 2 - SETBACK_TOLERANCE_M);
}

/**
 * T15g. A sky garden on an exposed top: a planter 4 to 10 m square and 0.8 m high, and one big canopy on it. The canopy is
 * 6 to 14 m wide, 6 to 8 m deep and 4 to 9 m tall. A canopy taller than 8 m is at most 8 m wide (DD-e). On a top with a green
 * roof, the planter stands on the green roof and inside its inset, so the planter rests on a roof row (DD-c). A garden takes
 * two rows: the planter and the canopy.
 */
function placeGarden(ctx: Ctx): readonly Pending[] | undefined {
  const box = pick(ctx.random, ctx.exposed);
  const pw = range(ctx.random, 4, 10);
  const pd = range(ctx.random, 4, 10);
  const lift = greenRoofLift(ctx, box);
  const inset = lift > 0 ? GREEN_ROOF_INSET_M : 0;
  if (pw / 2 > box.hw - inset || pd / 2 > box.hd - inset) return undefined;
  const sa = symmetric(ctx.random, box.hw - inset - pw / 2);
  const sb = symmetric(ctx.random, box.hd - inset - pd / 2);
  const planter = topRectAt(ctx.frame, box, sa, sb, false, pw, pd, box.top + lift, 0.8);
  const h = range(ctx.random, 4, 9);
  const w = h > 8 ? range(ctx.random, 6, 8) : range(ctx.random, 6, 14);
  const d = range(ctx.random, 6, 8);
  const canopy = topRectAt(ctx.frame, box, sa, sb, false, w, d, box.top + lift + 0.8, h);
  return [pend('garden', planter, box, 'none'), pend('tree', canopy, box, 'none')];
}

// ---------------------------------------------------------------------------------------------
// Signature parts (T12c). A part is one row or a few rows, and each row keeps the size rule. A part
// that overlaps a row of its building is not added. The parts run in a fixed order, before the
// budget draws. Their geometry is in the comments of each placer.
// ---------------------------------------------------------------------------------------------

// ---------------------------------------------------------------------------------------------
// The street side (T12f). The gap of each face, the entrances, the frontage bays, the utility boxes and the
// neon stalls. They run before the budget draws, from a fork of the building stream, so the budget rows keep
// their draws and their seeds.
// ---------------------------------------------------------------------------------------------

/** A face looks at a street or an alley when its outward gap is at least this long, metres. */
const STREET_GAP_MIN_M = 6;
/** The rays that measure a gap, as fractions of the half-width of the face. */
const STREET_RAY_FRACTIONS: readonly number[] = Object.freeze([-0.8, -0.4, 0, 0.4, 0.8]);
/** A gap ray that meets nothing reads this length, metres. */
const STREET_RAY_MAX_M = 400;
/** A face wider than this takes one entrance per ENTRANCE_SPACING_M of its length. */
const WIDE_FACE_M = 60;
const ENTRANCE_SPACING_M = 50;
/** The bay pitch, the wall left between two bay rows, the lift of a row above the deck, and the row heights. Metres. */
const BAY_PITCH_M = 6;
const BAY_GAP_M = 0.8;
const BAY_LIFT_M = 0.3;
/** The frontage band runs from the deck to this height, metres. Parts that run down the facade stop above it. */
const FRONTAGE_BAND_TOP_M = 6;
const BAY_HEIGHT_M = 5.4;
const SHUTTER_HEIGHT_M = 4.6;
const LOADING_HEIGHT_M = 4.2;
/** A utility box stands in the wall gap between two bays, with this footprint. The chance is per gap. */
const UTILITY_WIDTH_M = 0.7;
const UTILITY_DEPTH_M = 0.6;
const UTILITY_CHANCE = 0.15;
const CANOPY_DEPTH_M = 2.2;
/** A canopy stands at least this high above the deck, so it stays above the frontage band (its top is 5.7 m). */
const BAND_CANOPY_LIFT_M = 5.8;
/** The parked fliers: body size, centre distance out from the lot edge, the ends kept free, and the lamp clearance. */
const PARKED_LENGTH_M = 4.5;
const PARKED_WIDTH_M = 1.4;
const PARKED_HEIGHT_M = 1.9;
const PARKED_KERB_OFFSET_M = 1.7;
const PARKED_END_M = 3;
const PARKED_LAMP_CLEARANCE_M = 2;
/** Spacing along the kerb: neon-market and velvet-terraces (dense), and the other districts. Metres. */
const PARKED_SPACING_DENSE_M: readonly [number, number] = Object.freeze([20, 26]);
const PARKED_SPACING_OTHER_M: readonly [number, number] = Object.freeze([25, 30]);
/** A parked flier may not overlap a building box by more than this, on each axis. Metres. */
const PARKED_BUILDING_TOUCH_M = 0.05;

/** The bay shares of each district: lit, shutter and loading. They sum to 1. Foundry takes the most loading bays. */
export interface FrontageShares {
  readonly lit: number;
  readonly shutter: number;
  readonly loading: number;
}
export const SKYRIVER_FRONTAGE_SHARES: Readonly<Record<SkyriverDistrictArchetypeId, FrontageShares>> = Object.freeze({
  'neon-market': { lit: 0.7, shutter: 0.2, loading: 0.1 },
  'velvet-terraces': { lit: 0.5, shutter: 0.35, loading: 0.15 },
  'civic-arcology': { lit: 0.3, shutter: 0.45, loading: 0.25 },
  'sky-gardens': { lit: 0.3, shutter: 0.45, loading: 0.25 },
  'spire-core': { lit: 0.25, shutter: 0.45, loading: 0.3 },
  'foundry-docks': { lit: 0.15, shutter: 0.25, loading: 0.6 },
});

/** The outward normal of a face, in world x and z. */
function faceNormalXZ(frame: Frame, face: number): { readonly nx: number; readonly nz: number } {
  const def = FACES[face]!;
  return { nx: def.nA * frame.cos + def.nB * frame.sin, nz: -def.nA * frame.sin + def.nB * frame.cos };
}

/**
 * The first entry of a ray (px, pz) + t (dx, dz), t >= 0, into the footprint of an axis box, in metres. Infinity for no
 * entry. A ray that starts inside the box enters at 0.
 */
function rayEntryXZ(px: number, pz: number, dx: number, dz: number, box: Aabb): number {
  let tMin = -Infinity;
  let tMax = Infinity;
  if (Math.abs(dx) < EPS) {
    if (px < box.minX || px > box.maxX) return Infinity;
  } else {
    const t1 = (box.minX - px) / dx;
    const t2 = (box.maxX - px) / dx;
    tMin = Math.max(tMin, Math.min(t1, t2));
    tMax = Math.min(tMax, Math.max(t1, t2));
  }
  if (Math.abs(dz) < EPS) {
    if (pz < box.minZ || pz > box.maxZ) return Infinity;
  } else {
    const t1 = (box.minZ - pz) / dz;
    const t2 = (box.maxZ - pz) / dz;
    tMin = Math.max(tMin, Math.min(t1, t2));
    tMax = Math.min(tMax, Math.max(t1, t2));
  }
  if (tMax < Math.max(tMin, 0)) return Infinity;
  return Math.max(tMin, 0);
}

/** The distance from a point on the deck to the deck edge, along a ray. Zero when the point is off the deck. */
function deckExitM(px: number, pz: number, dx: number, dz: number, deck: DeckSquare): number {
  const half = deck.width / 2;
  let best = Infinity;
  if (dx > EPS) best = Math.min(best, (deck.cx + half - px) / dx);
  else if (dx < -EPS) best = Math.min(best, (deck.cx - half - px) / dx);
  if (dz > EPS) best = Math.min(best, (deck.cz + half - pz) / dz);
  else if (dz < -EPS) best = Math.min(best, (deck.cz - half - pz) / dz);
  return Math.max(0, best);
}

/**
 * The outward gap of one face of a box, in metres: the least distance from the face, measured outward, to another
 * building box of the seed or to the border of the deck. It is the least over five rays on the face. A face whose gap
 * is at least STREET_GAP_MIN_M looks at a street or an alley. The tests use the same rule.
 */
function faceGapM(index: SeedIndex, frame: Frame, box: BoxInfo, face: number, buildingId: number, deck: DeckSquare | undefined): number {
  const def = FACES[face]!;
  const hn = halfNormal(box, face);
  const { nx, nz } = faceNormalXZ(frame, face);
  let gap = STREET_RAY_MAX_M;
  for (const fraction of STREET_RAY_FRACTIONS) {
    const s = fraction * halfTangent(box, face);
    const a = box.a + def.nA * hn + def.tA * s;
    const b = box.b + def.nB * hn + def.tB * s;
    const px = worldX(frame, a, b);
    const pz = worldZ(frame, a, b);
    if (deck !== undefined) gap = Math.min(gap, deckExitM(px, pz, nx, nz, deck));
    const x0 = Math.min(px, px + nx * STREET_RAY_MAX_M);
    const x1 = Math.max(px, px + nx * STREET_RAY_MAX_M);
    const z0 = Math.min(pz, pz + nz * STREET_RAY_MAX_M);
    const z1 = Math.max(pz, pz + nz * STREET_RAY_MAX_M);
    index.urbanBoxes.forEachInAabb(x0, x1, z0, z1, (entry) => {
      if (entry.buildingId !== buildingId) gap = Math.min(gap, rayEntryXZ(px, pz, nx, nz, entry.aabb));
    });
  }
  return gap;
}

/** The gaps of the four faces of a box. */
function faceGapsOf(index: SeedIndex, frame: Frame, box: BoxInfo, buildingId: number, deck: DeckSquare | undefined): readonly number[] {
  return Object.freeze([0, 1, 2, 3].map((face) => faceGapM(index, frame, box, face, buildingId, deck)));
}

/** The face with the largest gap. A tie goes to the first face. */
function widestFaceOf(gaps: readonly number[]): number {
  let best = 0;
  for (let face = 1; face < gaps.length; face += 1) {
    if (gaps[face]! > gaps[best]! + EPS) best = face;
  }
  return best;
}

/** The deck record (with a deck box) whose square holds the centre of a building, or undefined. */
function deckOfBuilding(decks: readonly DeckRecord[], building: UrbanBuilding): DeckRecord | undefined {
  return decks.find((d) => Math.abs(building.centreX - d.cx) <= d.width / 2 && Math.abs(building.centreZ - d.cz) <= d.width / 2);
}

/** The deck square whose area holds the centre of a building, or undefined. The gap rays read its border. */
function squareOfBuilding(squares: readonly DeckSquare[], building: UrbanBuilding): DeckSquare | undefined {
  return squares.find((d) => Math.abs(building.centreX - d.cx) <= d.width / 2 && Math.abs(building.centreZ - d.cz) <= d.width / 2);
}

/** The lamp posts of each deck record, in world metres (one per lamp position). Pure, so it is cached per record. */
const lampPostCache = new WeakMap<DeckRecord, readonly { readonly x: number; readonly z: number }[]>();

/** The lamp posts of one deck, in world metres. One per lamp position of the deck. */
function lampPostsOfDeck(deck: DeckRecord): readonly { readonly x: number; readonly z: number }[] {
  const cached = lampPostCache.get(deck);
  if (cached !== undefined) return cached;
  const frame: UrbanDeckFrame = Object.freeze({ cxM: deck.cx, czM: deck.cz, widthM: deck.width, streetGrid: deck.streetGrid });
  const posts = Object.freeze(uniqueLampPositions(urbanLampPoints(frame)).map((p) => Object.freeze({ x: deck.cx + p.x, z: deck.cz + p.z })));
  lampPostCache.set(deck, posts);
  return posts;
}

/** The distance from a point to the footprint of a row (the flat rectangle of its width and depth), metres. */
function footprintDistanceM(r: Rect, x: number, z: number): number {
  const c = skyMath.cos(r.yaw);
  const s = skyMath.sin(r.yaw);
  const dx = x - r.cx;
  const dz = z - r.cz;
  const u = Math.abs(dx * c - dz * s) - r.w / 2;
  const v = Math.abs(dx * s + dz * c) - r.d / 2;
  return Math.hypot(Math.max(0, u), Math.max(0, v));
}

/**
 * Places one entrance on a face: a lit panel at the deck, with its canopy. The canopy stands above the frontage band
 * (6 m), so it takes no bay row. Returns true when the entrance is placed.
 */
function placeEntrance(ctx: Ctx, base: BoxInfo, face: number, s: number, width: number): boolean {
  const hn = halfNormal(base, face);
  const height = range(ctx.random, 4, 6);
  const door = facadeRect(ctx, base, face, s, hn + 0.25, ctx.groundY, width, height, 0.5);
  if (door === undefined) return false;
  const batch: Pending[] = [pend('entrance', door, base, 'lamp-shade', true)];
  const canopyWidth = Math.min(width + 2, 2 * halfTangent(base, face) - 0.2);
  const canopyLift = Math.max(height + 0.2, BAND_CANOPY_LIFT_M);
  const canopy = facadeRect(ctx, base, face, s, hn + CANOPY_DEPTH_M / 2, ctx.groundY + canopyLift, canopyWidth, 0.3, CANOPY_DEPTH_M);
  if (canopy !== undefined) batch.push(pend('awning', canopy, base, 'none', true));
  return tryPlace(ctx, batch);
}

/**
 * The bay slots of the entrances of one face. One entrance takes the middle slot first. When a part stands there,
 * the entrance takes the first or last slot. A wide face spreads its entrances over its slots. An entrance takes the
 * width of its slot, so it replaces the bay and leaves no gap in the band.
 */
function entranceSlotsOf(bays: number, count: number): readonly number[] {
  if (count <= 1) {
    const order = [Math.floor(bays / 2), 0, bays - 1];
    return [...new Set(order)];
  }
  const slots: number[] = [];
  for (let i = 0; i < count && i < bays; i += 1) slots.push(Math.floor(((i + 0.5) * bays) / count));
  return [...new Set(slots)];
}

/** One frontage bay on a face: a lit shopfront, a shutter, or a loading door. Its rows keep the wall above 6 m free. */
function placeBay(ctx: Ctx, base: BoxInfo, face: number, s: number, width: number, kind: 'lit' | 'shutter' | 'loading'): void {
  const hn = halfNormal(base, face);
  const yb = ctx.groundY + BAY_LIFT_M;
  if (kind === 'lit') {
    const row = facadeRect(ctx, base, face, s, hn + 0.2, yb, width, BAY_HEIGHT_M, 0.4);
    tryPlace(ctx, row === undefined ? undefined : [pend('shopfront', row, base, 'sign', true)]);
  } else if (kind === 'shutter') {
    const row = facadeRect(ctx, base, face, s, hn + 0.2, yb, width, SHUTTER_HEIGHT_M, 0.4);
    tryPlace(ctx, row === undefined ? undefined : [pend('shutter', row, base, 'none', true)]);
  } else {
    // T15g: a loading door fills its bay, as a shopfront and a shutter do (it was 5 m, which left a gap of 0.7 m in the frontage).
    const row = facadeRect(ctx, base, face, s, hn + 0.25, yb, width, LOADING_HEIGHT_M, 0.5);
    tryPlace(ctx, row === undefined ? undefined : [pend('loading-door', row, base, 'none', true)]);
  }
}

/** A utility box at the wall foot, in the gap between two bays. Its back sinks 0.3 m into the wall. */
function placeUtility(ctx: Ctx, base: BoxInfo, face: number, s: number): void {
  const hn = halfNormal(base, face);
  const height = range(ctx.random, 1, 1.4);
  const row = facadeRect(ctx, base, face, s, hn, ctx.groundY, UTILITY_WIDTH_M, height, UTILITY_DEPTH_M);
  tryPlace(ctx, row === undefined ? undefined : [pend('utility', row, base, 'none', false)]);
}

/**
 * The street side of the base stage, on every street-facing face: the entrances, a band of frontage bays from the
 * deck to 6 m, and the utility boxes in the gaps. The entrances take bay slots, so a face keeps its band. A face
 * shorter than one bay takes no bays; its primary face may still take one entrance.
 */
function appendGroundFloor(ctx: Ctx): void {
  const shares = SKYRIVER_FRONTAGE_SHARES[ctx.archetypeId];
  ctx.lowest.forEach((base, bi) => {
    const gaps = ctx.lowestGaps[bi]!;
    for (let face = 0; face < 4; face += 1) {
      if (gaps[face]! < STREET_GAP_MIN_M) continue;
      const half = halfTangent(base, face);
      const length = 2 * half;
      const primary = bi === 0 && face === ctx.streetFace;
      const entrances = length > WIDE_FACE_M ? Math.floor(length / ENTRANCE_SPACING_M) : primary ? 1 : 0;
      if (length < BAY_PITCH_M) {
        if (entrances > 0 && length - BAY_GAP_M >= 4) placeEntrance(ctx, base, face, 0, Math.min(8, length - BAY_GAP_M));
        continue;
      }
      const bays = Math.max(1, Math.round(length / BAY_PITCH_M));
      const pitch = length / bays;
      const width = pitch - BAY_GAP_M;
      const taken = new Set<number>();
      if (entrances > 0) {
        for (const k of entranceSlotsOf(bays, entrances)) {
          if (taken.size >= entrances) break;
          const s = -half + pitch * (k + 0.5);
          if (placeEntrance(ctx, base, face, s, Math.max(4, Math.min(8, width)))) taken.add(k);
        }
      }
      for (let k = 0; k < bays; k += 1) {
        const u = unit(ctx.random);
        const kind = u < shares.lit ? 'lit' : u < shares.lit + shares.shutter ? 'shutter' : 'loading';
        if (taken.has(k)) continue;
        placeBay(ctx, base, face, -half + pitch * (k + 0.5), width, kind);
      }
      for (let k = 0; k + 1 < bays; k += 1) {
        if (unit(ctx.random) < UTILITY_CHANCE) placeUtility(ctx, base, face, -half + pitch * (k + 1));
      }
    }
  });
}

/**
 * The stalls of neon-market: a booth on the deck in front of the widest street faces of the base, 3 m out from the
 * wall, with its canopy and a lantern. Booths stand 9 m apart. A booth that comes within 1.5 m of a lamp post is
 * not added. The stalls are deck rows: their host is the deck, and their rows are not building rows.
 */
function placeStalls(ctx: Ctx): void {
  if (ctx.archetypeId !== 'neon-market' || ctx.deck === undefined) return;
  const deck = ctx.deck;
  const base = ctx.lowest[0];
  const gaps = ctx.lowestGaps[0];
  if (base === undefined || gaps === undefined) return;
  const lamps = lampPostsOfDeck(deck);
  const faces = [0, 1, 2, 3]
    .filter((face) => gaps[face]! >= STREET_GAP_MIN_M)
    .sort((a, b) => gaps[b]! - gaps[a]!)
    .slice(0, STALL_FACES);
  for (const face of faces) {
    const def = FACES[face]!;
    const half = halfTangent(base, face);
    const hn = halfNormal(base, face);
    const count = Math.min(STALL_MAX_PER_FACE, Math.floor((2 * half) / STALL_SPACING_M));
    for (let k = 0; k < count; k += 1) {
      // The row is centred on the face, STALL_SPACING_M apart.
      const s = (k - (count - 1) / 2) * STALL_SPACING_M;
      const a = base.a + def.nA * (hn + STALL_OUT_M) + def.tA * s;
      const b = base.b + def.nB * (hn + STALL_OUT_M) + def.tB * s;
      const cx = worldX(ctx.frame, a, b);
      const cz = worldZ(ctx.frame, a, b);
      const yaw = ctx.frame.yaw + def.yawOffset;
      const booth: Rect = { cx, cy: deck.deckY + 1.4, cz, w: 3, h: 2.8, d: 3, yaw };
      const canopy: Rect = { cx, cy: deck.deckY + 2.95, cz, w: 3.6, h: 0.3, d: 4.0, yaw };
      // A lamp farther than 6 m on either axis is clear of the booth (its footprint is 3.6 m wide, the clearance 1.5 m).
      const clash = lamps.some((p) => Math.abs(p.x - cx) <= 6 && Math.abs(p.z - cz) <= 6
        && (footprintDistanceM(booth, p.x, p.z) < STREET_LAMP_CLEARANCE_M
          || footprintDistanceM(canopy, p.x, p.z) < STREET_LAMP_CLEARANCE_M));
      if (clash) continue;
      const group = ctx.groups.next++;
      // The booth shader draws the lit front (the lantern). A row per lantern is not needed.
      const rows: readonly (readonly [SkyriverDetailKindName, Rect, Role])[] = [
        ['stall', booth, 'none'],
        ['awning', canopy, 'none'],
      ];
      for (const [name, rect, role] of rows) {
        ctx.out.push(commit(ctx.random, ctx.shades, deck.districtIndex, { ...deckPending(name, rect, deck, role), group }, undefined));
      }
    }
    placeStallString(ctx, base, face, deck, gaps[face]!, hn);
  }
}

/** T15b. Street trees and planter beds of sky-gardens, on the widest street face of the base. */
const STREET_TREE_SPACING_MIN_M = 18;
const STREET_TREE_SPACING_MAX_M = 30;
const STREET_TREE_OUT_M = 3.0;
// T15g. The canopy is 6.5 m wide and 4.5 m tall, from 4.5 m to 9 m above the deck (the lit band of the street lamps).
const STREET_TREE_CANOPY_M = 6.5;
const STREET_TREE_CANOPY_BOTTOM_M = 4.5;
const STREET_TREE_CANOPY_TOP_M = 9.0;
const STREET_TREE_TRUNK_M = 0.4;
const STREET_TREE_EDGE_INSET_M = 2.4;
const STREET_BED_HEIGHT_M = 1.0;
const STREET_BED_PITCH_M = 6;
const STREET_BED_OUT_M = 2.25;
const STREET_BED_LENGTH_M = 5.0;
const STREET_BED_DEPTH_M = 1.5;

/**
 * T15b. Street trees of sky-gardens. On each base face that has a street gap of at least 6 m, the first tree stands on
 * the deck 3 m out from the wall. Each next tree stands 18 to 30 m further along the face. A tree that clashes with a
 * lamp post moves along the face, inside the same 18 to 30 m window, so the spacing rule holds for every pair of trees
 * on one face. A planter bed stands midway between two trees. A tree is two deck rows: a trunk (a narrow box) and a
 * canopy above it.
 */
function placeStreetTrees(ctx: Ctx): void {
  if (ctx.archetypeId !== 'sky-gardens' || ctx.deck === undefined) return;
  ctx.lowest.forEach((base, bi) => {
    const gaps = ctx.lowestGaps[bi];
    if (gaps === undefined) return;
    for (let face = 0; face < 4; face += 1) {
      if (gaps[face]! >= STREET_GAP_MIN_M) placeStreetTreesOnFace(ctx, ctx.deck!, base, face);
    }
  });
}

function placeStreetTreesOnFace(ctx: Ctx, deck: DeckRecord, base: BoxInfo, face: number): void {
  const def = FACES[face]!;
  const half = halfTangent(base, face);
  const hn = halfNormal(base, face);
  const yaw = ctx.frame.yaw + def.yawOffset;
  const lamps = lampPostsOfDeck(deck);
  const pointAt = (s: number): { readonly cx: number; readonly cz: number } => {
    const a = base.a + def.nA * (hn + STREET_TREE_OUT_M) + def.tA * s;
    const b = base.b + def.nB * (hn + STREET_TREE_OUT_M) + def.tB * s;
    return { cx: worldX(ctx.frame, a, b), cz: worldZ(ctx.frame, a, b) };
  };
  const canopyAt = (s: number): Rect => {
    const p = pointAt(s);
    return { cx: p.cx, cy: deck.deckY + STREET_TREE_CANOPY_BOTTOM_M, cz: p.cz, w: STREET_TREE_CANOPY_M, h: 1, d: STREET_TREE_CANOPY_M, yaw };
  };
  const clashes = (s: number): boolean => {
    const rect = canopyAt(s);
    return lamps.some((p) => Math.abs(p.x - rect.cx) <= 6 && Math.abs(p.z - rect.cz) <= 6
      && footprintDistanceM(rect, p.x, p.z) < STREET_LAMP_CLEARANCE_M);
  };
  const limit = half - STREET_TREE_EDGE_INSET_M;
  const treeAt: number[] = [];
  let last: number | undefined;
  let target = -half + STREET_TREE_EDGE_INSET_M + range(ctx.random, 0, 6);
  while (target <= limit) {
    const lo = last === undefined ? target : Math.max(target, last + STREET_TREE_SPACING_MIN_M);
    const hi = last === undefined ? limit : Math.min(limit, last + STREET_TREE_SPACING_MAX_M);
    let placed: number | undefined;
    for (let s = lo; s <= hi + EPS; s += 1) {
      if (!clashes(s)) {
        placed = s;
        break;
      }
    }
    if (placed === undefined) break;
    const group = ctx.groups.next++;
    const p = pointAt(placed);
    const trunk: Rect = { cx: p.cx, cy: deck.deckY + STREET_TREE_CANOPY_BOTTOM_M / 2, cz: p.cz, w: STREET_TREE_TRUNK_M, h: STREET_TREE_CANOPY_BOTTOM_M, d: STREET_TREE_TRUNK_M, yaw };
    const canopy: Rect = { ...canopyAt(placed), cy: deck.deckY + (STREET_TREE_CANOPY_BOTTOM_M + STREET_TREE_CANOPY_TOP_M) / 2, h: STREET_TREE_CANOPY_TOP_M - STREET_TREE_CANOPY_BOTTOM_M };
    for (const rect of [trunk, canopy]) {
      ctx.out.push(commit(ctx.random, ctx.shades, deck.districtIndex, { ...deckPending('street-tree', rect, deck, 'none'), group }, undefined));
    }
    treeAt.push(placed);
    last = placed;
    target = placed + range(ctx.random, STREET_TREE_SPACING_MIN_M, STREET_TREE_SPACING_MAX_M);
  }
  // T15b. Planter beds: a bed every 6 m along the face, 1.5 to 3 m out from the wall, where no tree stands within 4 m
  // and no lamp post clashes. A bed is 5 m along the face, 1.5 m deep and 1 m high.
  for (let s = -half + 3; s <= half - 3; s += STREET_BED_PITCH_M) {
    if (treeAt.some((t) => Math.abs(t - s) < 4)) continue;
    const a = base.a + def.nA * (hn + STREET_BED_OUT_M) + def.tA * s;
    const b = base.b + def.nB * (hn + STREET_BED_OUT_M) + def.tB * s;
    const bed: Rect = { cx: worldX(ctx.frame, a, b), cy: deck.deckY + STREET_BED_HEIGHT_M / 2, cz: worldZ(ctx.frame, a, b), w: STREET_BED_LENGTH_M, h: STREET_BED_HEIGHT_M, d: STREET_BED_DEPTH_M, yaw };
    if (lamps.some((p) => footprintDistanceM(bed, p.x, p.z) < STREET_LAMP_CLEARANCE_M)) continue;
    ctx.out.push(commit(ctx.random, ctx.shades, deck.districtIndex, { ...deckPending('garden-edge', bed, deck, 'none'), group: ctx.groups.next++ }, undefined));
  }
}

/** The lantern strings a neon-market cell takes from its stall faces. The rest of the cell's strings come from the alleys. */
const STALL_STRING_MAX_PER_CELL = 6;
/** The height of a stall string above its deck, metres (the lantern strings hang 8 to 14 m above the deck). */
const STALL_STRING_HEIGHT_M = 11;
/** The least span of a stall string, metres. */
const STALL_STRING_MIN_SPAN_M = 4;

/**
 * T12h. One lantern string across the street from a stall face: a thin wire from the face to the building on the far
 * side of the street, STALL_STRING_HEIGHT_M above the deck. Its two ends touch the two walls, as the lantern strings
 * of the alleys do. It is one thin row, and the shader draws a light every 2 m along it. The far wall must be a
 * building: the gap of the face must end before the deck border. At most STALL_STRING_MAX_PER_CELL of these strings
 * take one cell; the count is the lantern-string rows already in the cell.
 */
function placeStallString(ctx: Ctx, base: BoxInfo, face: number, deck: DeckRecord, gapM: number, hn: number): void {
  const stringsInCell = ctx.out.filter((c) => c.kind === KIND['lantern-string']).length;
  if (stringsInCell >= STALL_STRING_MAX_PER_CELL) return;
  const def = FACES[face]!;
  const { nx, nz } = faceNormalXZ(ctx.frame, face);
  const px = worldX(ctx.frame, base.a + def.nA * hn, base.b + def.nB * hn);
  const pz = worldZ(ctx.frame, base.a + def.nA * hn, base.b + def.nB * hn);
  const borderM = deckExitM(px, pz, nx, nz, deck);
  // Only faces that look along world x: the string then runs along x, as the alley strings do.
  if (Math.abs(nx) < 0.5 || !(gapM < borderM - 0.01) || gapM < STALL_STRING_MIN_SPAN_M) return;
  const rect: Rect = {
    cx: px + (nx * gapM) / 2,
    cy: deck.deckY + STALL_STRING_HEIGHT_M,
    cz: pz + (nz * gapM) / 2,
    w: gapM - 0.2,
    h: 0.12,
    d: 0.12,
    yaw: 0,
  };
  const group = ctx.groups.next++;
  ctx.out.push(commit(ctx.random, ctx.shades, deck.districtIndex, { ...deckPending('lantern-string', rect, deck, 'sign'), group }, undefined));
}

/** True when a parked flier stands clear: 2 m from every lamp post, and clear of every building box of the seed. */
function parkedClear(index: SeedIndex, rect: Rect, lamps: readonly { readonly x: number; readonly z: number }[]): boolean {
  for (const lamp of lamps) {
    // A lamp farther than 6 m on either axis is clear of a car (4.5 m long, 2 m clearance).
    if (Math.abs(lamp.x - rect.cx) > 6 || Math.abs(lamp.z - rect.cz) > 6) continue;
    if (footprintDistanceM(rect, lamp.x, lamp.z) < PARKED_LAMP_CLEARANCE_M) return false;
  }
  const aabb = rectAabb(rect);
  let hit = false;
  index.urbanBoxes.forEachInAabb(aabb.minX, aabb.maxX, aabb.minZ, aabb.maxZ, (entry) => {
    if (!hit && overlapsBy(aabb, entry.aabb, PARKED_BUILDING_TOUCH_M)) hit = true;
  });
  return !hit;
}

/**
 * The parked fliers of one deck: one row per car, along each outer lot edge (the street kerb of the deck). A car
 * stands 1.7 m out from its lot edge, with its long side along the kerb. Cars stand 15 to 20 m apart in neon-market
 * and velvet-terraces, and 25 to 30 m apart elsewhere. A car that stands within 2 m of a lamp post, or that meets a
 * building box, is not added.
 */
function placeParkedFliers(random: DeterministicRandom, deck: DeckRecord, index: SeedIndex, out: Candidate[]): void {
  const archetype = SKYRIVER_DISTRICT_ARCHETYPES[deck.districtIndex];
  if (archetype === undefined) fail(`SKYRIVER_DETAIL_DISTRICT:${deck.districtIndex}`);
  const dense = archetype.id === 'neon-market' || archetype.id === 'velvet-terraces';
  const spacing = dense ? PARKED_SPACING_DENSE_M : PARKED_SPACING_OTHER_M;
  const lots = urbanLotRects(deck.width + URBAN_DECK_INSET_M, deck.streetGrid);
  const minX = Math.min(...lots.map((lot) => lot.cx));
  const maxX = Math.max(...lots.map((lot) => lot.cx));
  const minZ = Math.min(...lots.map((lot) => lot.cz));
  const maxZ = Math.max(...lots.map((lot) => lot.cz));
  const lamps = lampPostsOfDeck(deck);
  const shades = shadeSetOf(deck.districtIndex);
  for (const lot of lots) {
    const edges: { readonly axis: 'x' | 'z'; readonly side: -1 | 1 }[] = [];
    if (lot.cx === minX) edges.push({ axis: 'x', side: -1 });
    if (lot.cx === maxX) edges.push({ axis: 'x', side: 1 });
    if (lot.cz === minZ) edges.push({ axis: 'z', side: -1 });
    if (lot.cz === maxZ) edges.push({ axis: 'z', side: 1 });
    for (const edge of edges) {
      const across = edge.side * (lot.halfM + PARKED_KERB_OFFSET_M);
      const yaw = edge.axis === 'x' ? HALF_PI : 0;
      const lotCx = deck.cx + lot.cx;
      const lotCz = deck.cz + lot.cz;
      let along = -lot.halfM + PARKED_END_M + range(random, 0, 2);
      while (along <= lot.halfM - PARKED_END_M) {
        const cx = lotCx + (edge.axis === 'x' ? across : along);
        const cz = lotCz + (edge.axis === 'x' ? along : across);
        const rect: Rect = { cx, cy: deck.deckY + PARKED_HEIGHT_M / 2, cz, w: PARKED_LENGTH_M, h: PARKED_HEIGHT_M, d: PARKED_WIDTH_M, yaw };
        if (parkedClear(index, rect, lamps)) {
          out.push(commit(random, shades, deck.districtIndex, deckPending('parked-flier', rect, deck, 'none'), undefined));
        }
        along += range(random, spacing[0], spacing[1]);
      }
    }
  }
}

/** The top of a parapet above its roof top, metres. A rail and a roof edge light rest on it. */
const PARAPET_TOP_M = 1.2;
/** The centre line of a parapet, measured in from its roof edge, metres. The parapet placer uses this. */
const PARAPET_CENTRE_INSET_M = 0.25;
/** A top face within this height of the roof top is the roof. Lower top faces are setbacks. Metres. */
const SETBACK_TOLERANCE_M = 0.05;
/** The share of buildings (not velvet) that get a roof edge light. */
const ROOF_EDGE_LIGHT_SHARE = 0.4;
/** The needle crown: its share of the building height, its least and its most height, and its ratio cap. */
const NEEDLE_SHARE_MIN = 0.35;
const NEEDLE_SHARE_MAX = 0.6;
const NEEDLE_MIN_M = 60;
const NEEDLE_MAX_M = 380;
const NEEDLE_RATIO_MAX = 0.6;
/** The gantry: the span is at most this, the legs are this thick, and the legs stand this far in from the edge. */
// T15g: the boom is 60 to 120 m long (was 20 to 80 m) and 4 m deep (the beam height). The boom is the span plus one leg
// width, so the span is at most 117.5 m.
const GANTRY_MAX_SPAN_M = 117.5;
const GANTRY_MIN_SPAN_M = 60;
const GANTRY_BEAM_HEIGHT_M = 4;
const GANTRY_LEG_M = 2.5;
const GANTRY_LEG_INSET_M = 2.1;
/** The stalls of a widest street face: the spacing along the face, and the centre distance out from the wall. */
const STALL_SPACING_M = 9;
const STALL_OUT_M = 3.0;
/** The number of street faces of a neon-market building that take a stall row (the widest first), and the most booths of a row. */
const STALL_FACES = 1;
const STALL_MAX_PER_FACE = 3;
/** The least gap from a stall to a lamp post (footprint to post centre), metres. */
const STREET_LAMP_CLEARANCE_M = 1.5;

/**
 * T12f. The share of the rows of a kind that a density keeps, for the kinds that are far less visible from the
 * street or from above: small boxes, small posts and planters, and the roof units. A row is kept when its rank is
 * below density times its share. The share of every other kind is 1. The rule keeps the density subsets (DD-f).
 */
const KIND_KEEP_SHARE: Readonly<Partial<Record<SkyriverDetailKindName, number>>> = Object.freeze({
  utility: 0.5,
  'terrace-lamp': 0.5,
  balcony: 0.6,
  'terrace-light': 0.6,
  planter: 0.5,
  'roof-unit': 0.5,
  'garden-uplight': 0.6,
});

/** The keep share of a kind (see KIND_KEEP_SHARE). Every kind without a share keeps all its rows at density 1. */
function keepShareOf(kind: number): number {
  const name = SKYRIVER_DISTRICT_DETAIL_KINDS[kind]!.name;
  return KIND_KEEP_SHARE[name] ?? 1;
}

/** The shade rows of one district: its sign shades, its rail rows, and its lamp row. */
function shadeSetOf(districtIndex: number): ShadeSet {
  const archetype = SKYRIVER_DISTRICT_ARCHETYPES[districtIndex];
  if (archetype === undefined) fail(`SKYRIVER_DETAIL_DISTRICT:${districtIndex}`);
  const names = archetype.kit.street.signShades;
  return Object.freeze({
    sign: Object.freeze(names.map((name) => shadeRowOfName(name))),
    rail: Object.freeze(names.filter((name) => name === 'rose' || name === 'violet').map((name) => shadeRowOfName(name))),
    lamp: shadeRowOfName(archetype.kit.ground.lampShade),
  });
}

/** A rectangle with its bottom at yBottom. The offsets sa and sb are along a and b from the box centre. */
function topRectAt(frame: Frame, box: BoxInfo, sa: number, sb: number, rotated: boolean, w: number, d: number, yBottom: number, h: number): Rect {
  const a = box.a + sa;
  const b = box.b + sb;
  return {
    cx: worldX(frame, a, b),
    cy: yBottom + h / 2,
    cz: worldZ(frame, a, b),
    w,
    h,
    d,
    yaw: frame.yaw + (rotated ? HALF_PI : 0),
  };
}

/**
 * A run along one edge of a top face. The run is `len` long along the edge and `thick` across it. Its centre
 * line lies `inset` metres in from the edge, and `s` moves it along the edge. Its bottom is yBottom.
 * The width of the row is along the tangent of the face, and its depth is along the normal.
 */
function edgeRect(frame: Frame, box: BoxInfo, face: number, s: number, inset: number, len: number, thick: number, yBottom: number, h: number): Rect {
  const def = FACES[face]!;
  const off = halfNormal(box, face) - inset;
  return topRectAt(frame, box, def.nA * off + def.tA * s, def.nB * off + def.tB * s, def.tA === 0, len, thick, yBottom, h);
}

/** The depth of the strip along an edge that a setback part needs free: a rail, a lamp, a garden band. Metres. */
const RAIL_DEPTH_M = 0.5;
const SETBACK_PART_DEPTH_M = 2.5;
/** A garden needs its trees (their crowns reach 2.8 m in) clear of the stage above. Metres. */
const GARDEN_DEPTH_M = 3.0;

/**
 * True when the strip along one edge of a top face is free, so no other box of the building covers it. The strip
 * is `depth` metres wide, measured in from the edge, and it runs along the whole edge. A box above the top face
 * that overlaps the strip covers the edge. A setback edge is free when the stage above does not reach it, and
 * the roof edges are free. The exposed flag is not used here, because a stage that stands partly on a lower top
 * face covers only part of it.
 */
function edgeFree(ctx: Ctx, box: BoxInfo, face: number, depth: number): boolean {
  const def = FACES[face]!;
  const centreOffset = halfNormal(box, face) - depth / 2;
  const a0 = box.a + def.nA * centreOffset;
  const b0 = box.b + def.nB * centreOffset;
  const ha = def.normalIsA ? depth / 2 : halfTangent(box, face);
  const hb = def.normalIsA ? halfTangent(box, face) : depth / 2;
  return !ctx.boxes.some((other) => other !== box
    && other.y0 < box.top + SETBACK_TOLERANCE_M
    && other.top > box.top + SETBACK_TOLERANCE_M
    && Math.abs(a0 - other.a) < ha + other.hw - SETBACK_TOLERANCE_M
    && Math.abs(b0 - other.b) < hb + other.hd - SETBACK_TOLERANCE_M);
}

/**
 * The front edge of a box for a setback part: the free face with the longest tangent, at least `minHalf` long
 * on its half side. Undefined when no face is free. A setback part is placed on the front edge only, which keeps
 * the row count of a building within the cell limit.
 */
function frontFaceOf(ctx: Ctx, box: BoxInfo, depth: number, minHalf: number): number | undefined {
  let best: number | undefined;
  for (let face = 0; face < 4; face += 1) {
    if (halfTangent(box, face) < minHalf || !edgeFree(ctx, box, face, depth)) continue;
    if (best === undefined || halfTangent(box, face) > halfTangent(box, best) + EPS) best = face;
  }
  return best;
}

/** The roof of a building: its highest exposed top face. The first one wins a tie. */
function roofOf(ctx: Ctx): BoxInfo {
  let roof: BoxInfo | undefined;
  for (const box of ctx.exposed) {
    if (roof === undefined || box.top > roof.top) roof = box;
  }
  if (roof === undefined) fail(`SKYRIVER_DETAIL_NO_ROOF:${ctx.building.id}`);
  return roof;
}


/**
 * T15g. Adds a part without the overlap test. The rows of a parapet are rotated boxes, and their axis-aligned bounds are large,
 * so the test refuses rows that do not touch the parapet. A caller uses this only when its rows lie inside the roof edge, which
 * it checks by its own geometry (the green roof, and the crown inside the parapets).
 */
function addPart(ctx: Ctx, batch: readonly Pending[]): void {
  const group = batch.length > 1 ? ctx.groups.next++ : NO_GROUP;
  for (const p of batch) {
    ctx.placed.push(rectAabb(p.rect));
    ctx.out.push(commit(ctx.random, ctx.shades, ctx.districtIndex, { ...p, group }, ctx.building));
  }
}

/**
 * Adds a part when none of its rows overlaps a row of this building. A part is all or nothing. Returns true
 * when the part was added.
 */
function tryPlace(ctx: Ctx, batch: readonly Pending[] | undefined, part?: number): boolean {
  if (batch === undefined || batch.length === 0) return false;
  const boxes = batch.map((p) => rectAabb(p.rect));
  for (const box of boxes) {
    if (ctx.placed.some((q) => overlapsBy(box, q, SAME_BUILDING_OVERLAP_M))) return false;
  }
  // A part of more than one row is one group: it is kept or dropped as a whole, and its rows share a rank.
  // A caller can name the group of a part that is placed in several calls (a garden band and its trees).
  const group = part ?? (batch.length > 1 ? ctx.groups.next++ : NO_GROUP);
  batch.forEach((p, i) => {
    ctx.placed.push(boxes[i]!);
    ctx.out.push(commit(ctx.random, ctx.shades, ctx.districtIndex, { ...p, group }, ctx.building));
  });
  return true;
}

/**
 * Spire crown (spire-core). Only the buildings of the crown set take a crown (see crownIdsOf): the tallest 40 % of the
 * spire-core buildings of the seed. T15g: the crown has three square tiers. Each tier is 28 to 30 % narrower than the one
 * below it (8, 5.6 and 4 m on a roof of 8 m or more, scaled down on a smaller roof). A tier 8 m wide or less keeps the size
 * rule (DD-e): the tiers are not wider, because a row over 8 m on two sides with a third above 2.5 m is not allowed. The tiers
 * stand 25 to 60 m high in all (4 times the top tier width). A needle of 30 to 80 m stands on the top tier, and a cold white beacon on its top.
 * The vertical fins of light are the lit corners of the tier rows, drawn in the shader. The crown rows are essential, and
 * the geometric drop rules do not drop them (see part-drops), so a tower of the crown set keeps its crown (DD-ad).
 */
const CROWN_TIER_WIDTHS_M: readonly number[] = Object.freeze([8, 5.6, 4]);
const CROWN_TIER_FRACTIONS: readonly number[] = Object.freeze([0.4, 0.33, 0.27]);
const CROWN_HEIGHT_PER_WIDTH = 2.5;
const CROWN_HEIGHT_MIN_M = 25;
const CROWN_HEIGHT_MAX_M = 60;
const CROWN_NEEDLE_MIN_M = 30;
const CROWN_NEEDLE_UPPER_MIN_M = 50;
const CROWN_NEEDLE_MAX_M = 80;
const CROWN_NEEDLE_WIDTH_M = 1.0;
const CROWN_BEACON_M = 0.8;
const CROWN_FIN_WIDTH_M = 1.0;
const CROWN_FIN_OUT_M = 0.2;
function placeNeedleCrown(ctx: Ctx): void {
  if (!ctx.index.crownIds.has(ctx.building.id)) return;
  const roof = roofOf(ctx);
  const topWidth = CROWN_TIER_WIDTHS_M[0]!;
  // T15g. The top tier stands 0.75 m in from the roof edge, so it clears the parapet (0.25 m in, 0.5 m thick).
  const scale = Math.min(1, (2 * Math.min(roof.hw, roof.hd) - 1.5) / topWidth);
  if (!(scale > 0)) fail(`SKYRIVER_DETAIL_CROWN_ROOF:${ctx.building.id}`);
  // T15g: the tiers stand CROWN_HEIGHT_PER_WIDTH times the tower width (the roof width), clamped to 25 .. 60 m. The needle is 50 to 80 m.
  const towerWidth = 2 * Math.min(roof.hw, roof.hd);
  const total = Math.min(Math.max(CROWN_HEIGHT_PER_WIDTH * towerWidth, CROWN_HEIGHT_MIN_M), CROWN_HEIGHT_MAX_M);
  const needle = range(ctx.random, CROWN_NEEDLE_UPPER_MIN_M, CROWN_NEEDLE_MAX_M);
  const batch: Pending[] = [];
  let y = roof.top;
  CROWN_TIER_WIDTHS_M.forEach((width, k) => {
    const h = total * CROWN_TIER_FRACTIONS[k]!;
    batch.push(pend('needle-crown', topRectAt(ctx.frame, roof, 0, 0, false, width * scale, width * scale, y, h), roof, 'none', true));
    y += h;
  });
  // T15g. Vertical fins of light: four 1 m rows on the corners of each tier, the full tier height. A fin stands on the top of
  // the tier below (or on the roof), so it rests on a host (DD-c). The fin is lit by the shader.
  let finBase = roof.top;
  CROWN_TIER_WIDTHS_M.forEach((width, k) => {
    const h = total * CROWN_TIER_FRACTIONS[k]!;
    const half = (width * scale) / 2;
    // A fin clears the parapet (its inner edge is 0.5 m in from the roof edge): 0.75 m more than its own reach.
    if (roof.hw >= half + CROWN_FIN_OUT_M + CROWN_FIN_WIDTH_M / 2 + 0.75 && roof.hd >= half + CROWN_FIN_OUT_M + CROWN_FIN_WIDTH_M / 2 + 0.75) {
      for (const sa of [-1, 1]) {
        for (const sb of [-1, 1]) {
          batch.push(pend('needle-crown', topRectAt(ctx.frame, roof, sa * (half + CROWN_FIN_OUT_M), sb * (half + CROWN_FIN_OUT_M), false, CROWN_FIN_WIDTH_M, CROWN_FIN_WIDTH_M, finBase, h), roof, 'none', true));
        }
      }
    }
    finBase += h;
  });
  batch.push(pend('needle-crown', topRectAt(ctx.frame, roof, 0, 0, false, CROWN_NEEDLE_WIDTH_M, CROWN_NEEDLE_WIDTH_M, y, needle), roof, 'none', true));
  y += needle;
  batch.push(pend('beacon', topRectAt(ctx.frame, roof, 0, 0, false, CROWN_BEACON_M, CROWN_BEACON_M, y, CROWN_BEACON_M), roof, 'ice', true));
  addPart(ctx, batch);
}

/**
 * T15g. The balcony slab of each terrace step (velvet-terraces). A step below the roof takes one slab on its front face: 2.5 m
 * deep, 0.4 m thick, and as wide as the step less 1 m. Its top is at the step top. Its outer edge is the lit strip (the shader).
 */
const BALCONY_DEPTH_M = 2.5;
const BALCONY_SHORT_DEPTH_M = 1.5;
const BALCONY_THICK_M = 0.4;
function placeStepBalconies(ctx: Ctx): void {
  const roofTop = roofOf(ctx).top;
  for (const box of ctx.boxes) {
    if (box.top >= roofTop - SETBACK_TOLERANCE_M) continue;
    // The front face first, then the other faces from the longest. A balcony that does not fit a face takes the next one.
    const front = frontFaceOf(ctx, box, RAIL_DEPTH_M, 3);
    const others = [0, 1, 2, 3].sort((a, b) => halfTangent(box, b) - halfTangent(box, a));
    const faces = front === undefined ? others : [front, ...others.filter((f) => f !== front)];
    // The projection is 2.5 m. A step with a neighbour within 2.5 m of every face takes a 1.5 m projection instead.
    let placed = false;
    for (const depth of [BALCONY_DEPTH_M, BALCONY_SHORT_DEPTH_M]) {
      for (const face of faces) {
        if (placed) break;
        const half = halfTangent(box, face);
        if (half < 1.5) continue;
        // T15g: the strip is 0.5 m shorter than the face (at least 80 % of it for a face of 2.5 m half-width or more).
        const slab = faceRect(ctx.frame, box, face, 0, halfNormal(box, face) + depth / 2, box.top - BALCONY_THICK_M, 2 * half - 0.5, BALCONY_THICK_M, depth);
        // A face whose balcony the drop rules would drop (a neighbour, the avenue, the route) is skipped at once.
        if (dropReasonOfRect(ctx.index, slab, ctx.building, box.massIndex) !== undefined) continue;
        // Essential: the step balcony is a signature row, so the balcony keep share (0.6) does not drop it (DD-ah).
        placed = tryPlace(ctx, [pend('balcony', slab, box, 'none', true)]);
      }
      if (placed) break;
    }
  }
}

/**
 * Terrace rails (velvet-terraces). On every edge of every exposed top face, a rail of 0.3 m section rests on
 * the parapet. The rail is a rose or violet row, and it is essential, so it shows at every quality step.
 */
function placeTerraceRails(ctx: Ctx): void {
  for (const box of ctx.boxes) {
    for (let face = 0; face < 4; face += 1) {
      if (!edgeFree(ctx, box, face, RAIL_DEPTH_M)) continue;
      const half = halfTangent(box, face);
      // An exposed top face has a parapet, and the rail rests on it. A partly covered setback has none.
      const bottom = box.exposed ? box.top + PARAPET_TOP_M : box.top;
      const rail = edgeRect(ctx.frame, box, face, 0, PARAPET_CENTRE_INSET_M, 2 * half - 0.5, 0.3, bottom, 0.3);
      tryPlace(ctx, [pend('terrace-rail', rail, box, 'rail', true)]);
    }
  }
}

/**
 * T15b. Terrace step rails (velvet-terraces). Each terrace step (a box below the roof top) gets a rail on its front edge: a
 * dark steel post every 2.5 m, a top bar 1.1 m above the step, and a warm strip of light under the bar. A step with no
 * free front edge takes no rail.
 */
const STEP_RAIL_POST_PITCH_M = 10;
const STEP_RAIL_HEIGHT_M = 1.1;
function placeStepRails(ctx: Ctx): void {
  const roofTop = roofOf(ctx).top;
  for (const box of ctx.boxes) {
    if (box.top >= roofTop - SETBACK_TOLERANCE_M) continue;
    const face = frontFaceOf(ctx, box, RAIL_DEPTH_M, 3);
    if (face === undefined) continue;
    const half = halfTangent(box, face);
    const parts: Pending[] = [];
    for (let s = -half + 1.25; s <= half - 1.25 + EPS; s += STEP_RAIL_POST_PITCH_M) {
      parts.push(pend('rail-post', edgeRect(ctx.frame, box, face, s, 0.4, 0.12, 0.12, box.top, STEP_RAIL_HEIGHT_M), box, 'none'));
    }
    // The bar rests on the post tops. The warm strip rests on the step top, at the foot of the rail (a roof row must rest on a top face).
    parts.push(pend('rail-post', edgeRect(ctx.frame, box, face, 0, 0.4, 2 * half - 0.5, 0.08, box.top + STEP_RAIL_HEIGHT_M, 0.08), box, 'none'));
    parts.push(pend('terrace-rail', edgeRect(ctx.frame, box, face, 0, 0.4, 2 * half - 0.5, 0.3, box.top, 0.06), box, 'lamp-shade', true));
    tryPlace(ctx, parts);
  }
}

/**
 * Terrace lamps (velvet-terraces). On each setback edge that is free, a warm post of 1.5 m stands on the top
 * face, 2 m in from the edge. The posts are 6 to 10 m apart.
 */
function placeTerraceLamps(ctx: Ctx): void {
  const roofTop = roofOf(ctx).top;
  for (const box of ctx.boxes) {
    if (box.top >= roofTop - SETBACK_TOLERANCE_M) continue;
    const face = frontFaceOf(ctx, box, SETBACK_PART_DEPTH_M, 4);
    if (face === undefined) continue;
    const half = halfTangent(box, face);
    for (let s = -half + 4; s <= half - 4; s += range(ctx.random, 6, 10)) {
      const post = edgeRect(ctx.frame, box, face, s, 2.0, 0.3, 0.3, box.top, 1.5);
      tryPlace(ctx, [pend('terrace-lamp', post, box, 'sign')]);
    }
  }
}

/**
 * T15b. Green roofs (sky-gardens). Each exposed top face takes one planted slab, 0.4 m high, inset 3 m from its edges. The
 * inset keeps the edge bands and their trees clear of it, so the slab and the edge rows are both placed. A slab that
 * overlaps another row of the building is not added.
 */
// T15g: the inset is 5.5 m (was 3 m). A garden canopy reaches 5.1 m in from its roof edge, so the two rows do not overlap.
const GREEN_ROOF_INSET_M = 5.5;
const GREEN_ROOF_HEIGHT_M = 0.4;
function placeGreenRoofs(ctx: Ctx): void {
  for (const box of ctx.exposed) {
    if (!greenRoofFits(ctx, box)) continue;
    const w = 2 * box.hw - 2 * GREEN_ROOF_INSET_M;
    const d = 2 * box.hd - 2 * GREEN_ROOF_INSET_M;
    if (tryPlace(ctx, [pend('green-roof', topRect(ctx.frame, box, 0, 0, false, w, d, GREEN_ROOF_HEIGHT_M), box, 'none', true)])) ctx.greened.add(box);
  }
}

/**
 * T15g. Garden canopies (sky-gardens). On every box whose top is at least 12 m by 12 m, 2 to 5 canopies stand at its edges.
 * A canopy is 6 to 14 m wide, 4 to 9 m tall and 6 to 8 m deep. It rests on the top face, and its outer part hangs 1 to 2.8 m
 * over the edge. Its centre stays inside the top (DD-c). A canopy over 8 m tall is at most 8 m wide (DD-e). The shader cuts its
 * outline with noise. On 40 % of the canopies, a vine hangs from the same edge down the face.
 */
const GARDEN_TOP_MIN_M = 12;
const GARDEN_CANOPY_DEPTH_M = 6;
const GARDEN_CANOPY_OVERHANG_MIN_M = 1;
const GARDEN_CANOPY_OVERHANG_MAX_M = 2.8;
const GARDEN_CANOPY_COUNT_MIN = 2;
const GARDEN_CANOPY_COUNT_MAX = 5;
const GARDEN_CANOPY_TRIES = 16;
const GARDEN_VINE_CHANCE = 0.4;
const GARDEN_VINE_MIN_M = 20;
const GARDEN_VINE_MAX_M = 60;
const GARDEN_VINE_WIDTH_MIN_M = 4;
const GARDEN_VINE_WIDTH_MAX_M = 10;

function placeGardenCanopies(ctx: Ctx): void {
  for (const box of ctx.boxes) {
    if (2 * box.hw < GARDEN_TOP_MIN_M || 2 * box.hd < GARDEN_TOP_MIN_M) continue;
    // A podium below 8 m keeps its frontage clear, as for a green roof (DD-w).
    if (box.top - ctx.groundY < FRONTAGE_BAND_TOP_M + 2) continue;
    // T15g: four or five canopies per top (the brief allows two to five). Four is the least that the planting footprint needs.
    const want = GARDEN_CANOPY_COUNT_MAX - pickIndex(ctx.random, 2);
    let have = 0;
    const firstFace = pickIndex(ctx.random, 4);
    for (let t = 0; t < GARDEN_CANOPY_TRIES && have < want; t += 1) {
      // The faces are tried in turn from a random first face, so a top gets canopies on its free faces.
      const face = (firstFace + t) % 4;
      if (!edgeFree(ctx, box, face, GARDEN_CANOPY_DEPTH_M)) continue;
      const h = range(ctx.random, 4, 9);
      const w = h > 8 ? range(ctx.random, 6, 8) : range(ctx.random, 6, 14);
      const half = halfTangent(box, face);
      if (half < w / 2 + 0.5) continue;
      const s = symmetric(ctx.random, half - w / 2 - 0.5);
      const overhang = range(ctx.random, GARDEN_CANOPY_OVERHANG_MIN_M, GARDEN_CANOPY_OVERHANG_MAX_M);
      const canopy = edgeRect(ctx.frame, box, face, s, GARDEN_CANOPY_DEPTH_M / 2 - overhang, w, GARDEN_CANOPY_DEPTH_M, box.top, h);
      if (!canopyFree(ctx, canopy)) continue;
      ctx.placed.push(rectAabb(canopy));
      ctx.out.push(commit(ctx.random, ctx.shades, ctx.districtIndex, pend('tree', canopy, box, 'none'), ctx.building));
      have += 1;
      if (unit(ctx.random) < GARDEN_VINE_CHANCE) placeGardenVine(ctx, box, face, s);
    }
  }
}

/**
 * T15g. A garden canopy is free when it overlaps no row of the building except the parapets. The parapet rows are rotated boxes,
 * and their bounds are large, so the bounds test would refuse every canopy on an edge (the canopy overhangs the parapet line).
 */
function canopyFree(ctx: Ctx, canopy: Rect): boolean {
  const box = rectAabb(canopy);
  return !ctx.placed.some((q) => !ctx.parapetBounds.has(q) && overlapsBy(box, q, SAME_BUILDING_OVERLAP_M));
}

/** T15g. A vine hangs from a canopy edge down its face: 4 to 10 m wide, 20 to 60 m long, 0.4 m proud. Its top is 0.5 m below the edge. */
function placeGardenVine(ctx: Ctx, box: BoxInfo, face: number, s: number): void {
  const half = halfTangent(box, face);
  const length = Math.min(range(ctx.random, GARDEN_VINE_MIN_M, GARDEN_VINE_MAX_M), box.top - 0.5 - (ctx.groundY + FRONTAGE_BAND_TOP_M + 1));
  if (length < GARDEN_VINE_MIN_M) return;
  const width = Math.min(range(ctx.random, GARDEN_VINE_WIDTH_MIN_M, GARDEN_VINE_WIDTH_MAX_M), 2 * (half - Math.abs(s)) - 1);
  if (width < GARDEN_VINE_WIDTH_MIN_M) return;
  const vine = facadeRect(ctx, box, face, s, halfNormal(box, face) + 0.2, box.top - 0.5 - length, width, length, 0.4);
  tryPlace(ctx, vine === undefined ? undefined : [pend('vine', vine, box, 'none')]);
}

/**
 * A chimney on the roof: 6 to 8 m square, 50 to 140 m high. It stands inside the roof edges. Its top carries a red warning
 * light (0.8 m). A plume rises above the light: 30 to 60 m wide, 1.5 m deep and 80 to 200 m tall (T15g). The plume leans
 * downwind in the shader, and its edges are soft. The stack is 8 m wide at most, because a row over 8 m on two sides with a
 * third above 2.5 m breaks DD-e. The four rows are one part.
 */
const STACK_WIDTH_MIN_M = 6;
const STACK_WIDTH_MAX_M = 8;
const STACK_HEIGHT_MIN_M = 50;
const STACK_HEIGHT_MAX_M = 140;
const PLUME_WIDTH_MIN_M = 30;
const PLUME_WIDTH_MAX_M = 60;
const PLUME_HEIGHT_MIN_M = 80;
const PLUME_HEIGHT_MAX_M = 200;
const PLUME_DEPTH_M = 1.5;
function stackRows(ctx: Ctx, roof: BoxInfo): readonly Pending[] | undefined {
  const width = range(ctx.random, STACK_WIDTH_MIN_M, STACK_WIDTH_MAX_M);
  const height = range(ctx.random, STACK_HEIGHT_MIN_M, STACK_HEIGHT_MAX_M);
  if (width / 2 > roof.hw || width / 2 > roof.hd) return undefined;
  const sa = symmetric(ctx.random, roof.hw - width / 2);
  const sb = symmetric(ctx.random, roof.hd - width / 2);
  const top = roof.top + height;
  const plumeWidth = range(ctx.random, PLUME_WIDTH_MIN_M, PLUME_WIDTH_MAX_M);
  const plumeHeight = range(ctx.random, PLUME_HEIGHT_MIN_M, PLUME_HEIGHT_MAX_M);
  return [
    pend('stack', topRectAt(ctx.frame, roof, sa, sb, false, width, width, roof.top, height), roof, 'none', true),
    pend('warning-light', topRectAt(ctx.frame, roof, sa, sb, false, 0.8, 0.8, top, 0.8), roof, 'lamp-shade', true),
    pend('steam', topRectAt(ctx.frame, roof, sa, sb, false, plumeWidth, PLUME_DEPTH_M, top + 0.8, plumeHeight), roof, 'lamp-shade', true),
  ];
}

/**
 * A portal crane on the roof. Two legs stand on the roof, one at each end of the span. A beam of 2.5 m section
 * spans the legs. The span is at most 80 m, and it is set by the roof width. The legs stand 2.1 m in from the
 * roof edge, so they clear the parapet.
 */
function gantryRows(ctx: Ctx, roof: BoxInfo, face: number): readonly Pending[] | undefined {
  // The beam runs along the face, at the inset from its roof edge, so the gantry stands over the face.
  const half = halfTangent(roof, face);
  const span = Math.min(GANTRY_MAX_SPAN_M, 2 * (half - GANTRY_LEG_INSET_M));
  if (span < GANTRY_MIN_SPAN_M || halfNormal(roof, face) < GANTRY_LEG_INSET_M + GANTRY_LEG_M / 2) return undefined;
  const legHeight = range(ctx.random, 18, 26);
  const legTop = roof.top + legHeight;
  // The legs stand at the ends of the span: the span is the gap between the legs, up to 80 m.
  const legs = [-1, 1].map((sign) => edgeRect(ctx.frame, roof, face, sign * span / 2, GANTRY_LEG_INSET_M, GANTRY_LEG_M, GANTRY_LEG_M, roof.top, legHeight));
  const beam = edgeRect(ctx.frame, roof, face, 0, GANTRY_LEG_INSET_M, span + GANTRY_LEG_M, GANTRY_LEG_M, legTop, GANTRY_BEAM_HEIGHT_M);
  return [pend('gantry', legs[0]!, roof, 'none', true), pend('gantry', legs[1]!, roof, 'none', true), pend('gantry', beam, roof, 'none', true)];
}

/**
 * A chimney or a gantry on the roof of a foundry building. The chimney is the first choice in 3 of 5 buildings.
 * When the first choice does not fit, the second is tried.
 */
function placeStackOrGantry(ctx: Ctx): void {
  const roof = roofOf(ctx);
  const face = ctx.streetFace;
  // T15g: a stack on about 25 % of the roofs of 20 m by 20 m or more. The other roofs take a gantry.
  const big = 2 * roof.hw >= STACK_ROOF_MIN_M && 2 * roof.hd >= STACK_ROOF_MIN_M;
  const stackFirst = unit(ctx.random) < STACK_ROOF_SHARE;
  if (big && stackFirst) {
    if (!tryPlace(ctx, stackRows(ctx, roof))) tryPlace(ctx, gantryRows(ctx, roof, face));
  } else if (!tryPlace(ctx, gantryRows(ctx, roof, face)) && big) {
    tryPlace(ctx, stackRows(ctx, roof));
  }
}

/** T15g. The roof size and the share of big roofs that take a stack (see placeStackOrGantry). */
const STACK_ROOF_MIN_M = 20;
const STACK_ROOF_SHARE = 0.25;

/** T15g. The section of a pipe of the pipe rack, metres (2 to 3 m across). */
const PIPE_SECTION_M = 2.2;
/**
 * A pipe rack on the main facade of the base stage (foundry-docks). Two or three pipes of 1.2 m section run along
 * the facade at 12, 18 and 24 m above the deck. Each pipe has brackets every 20 m. The pipes are rank-based.
 */
function placePipeRack(ctx: Ctx, base: BoxInfo): void {
  const face = ctx.streetFace;
  const half = halfTangent(base, face);
  const normal = halfNormal(base, face);
  const length = Math.min(2 * half - 4, 50);
  if (length < 20) return;
  const count = 2 + pickIndex(ctx.random, 2);
  for (let k = 0; k < count; k += 1) {
    // T15g: the pipes are 2.2 m across (2 to 3 m), at 10, 20 and 30 m above the deck.
    const y = ctx.groundY + 10 + 10 * k;
    const pipe = facadeRect(ctx, base, face, 0, normal + 0.6, y, length, PIPE_SECTION_M, PIPE_SECTION_M);
    if (pipe === undefined || !tryPlace(ctx, [pend('pipe', pipe, base, 'none')])) continue;
    for (let s = -length / 2 + 10; s <= length / 2 - 5; s += 20) {
      const bracket = facadeRect(ctx, base, face, s, normal + 0.5, y - 1.0, 0.8, 1.0, 1.0);
      tryPlace(ctx, bracket === undefined ? undefined : [pend('duct', bracket, base, 'none')]);
    }
  }
}

/**
 * The civic front (civic-arcology), for a building wider than 60 m. On the main facade of the base stage:
 * two or three atrium bands across the full width, a portal at the deck, and a colonnade of pillars at the base.
 */
function placeCivicFront(ctx: Ctx): void {
  const base = ctx.lowest[0];
  if (base === undefined) fail(`SKYRIVER_DETAIL_NO_BASE:${ctx.building.id}`);
  if (Math.max(2 * base.hw, 2 * base.hd) <= 60) return;
  const face = ctx.streetFace;
  const half = halfTangent(base, face);
  const normal = halfNormal(base, face);
  // Atrium bands: a warm white lit band across the full width, 5 to 9 m high, 0.5 m proud.
  const storeys = base.top - base.y0 >= 120 ? [0.3, 0.55, 0.8] : [0.4, 0.7];
  for (const share of storeys) {
    const bandHeight = range(ctx.random, 5, 9);
    const yBottom = base.y0 + share * (base.top - base.y0 - bandHeight);
    const band = facadeRect(ctx, base, face, 0, normal + 0.25, yBottom, 2 * half - 0.2, bandHeight, 0.5);
    tryPlace(ctx, band === undefined ? undefined : [pend('atrium-band', band, base, 'lamp-shade', true)]);
  }
  // Portal: a lit frame at the deck, 20 to 30 m wide and 25 to 40 m high, 0.6 m proud.
  const width = Math.min(range(ctx.random, 20, 30), 2 * half - 2);
  const height = range(ctx.random, 25, 40);
  const jambs = [-1, 1].map((sign) => facadeRect(ctx, base, face, sign * (width / 2 - 0.6), normal + 0.3, ctx.groundY, 1.2, height, 0.6));
  const lintel = facadeRect(ctx, base, face, 0, normal + 0.3, ctx.groundY + height - 1.2, width, 1.2, 0.6);
  const [jambLeft, jambRight] = jambs;
  if (jambLeft !== undefined && jambRight !== undefined && lintel !== undefined) {
    tryPlace(ctx, [
      pend('portal', jambLeft, base, 'lamp-shade', true),
      pend('portal', jambRight, base, 'lamp-shade', true),
      pend('portal', lintel, base, 'lamp-shade', true),
    ]);
  }
}

/**
 * Colonnade (civic-arcology), after the budget draws, so the storefronts of the base keep their places. Pillars of
 * 2 m, 16 to 24 m high, stand every 8 m along the base of the main facade, 1 m proud of it. A pillar that overlaps a
 * storefront or a portal row is not added, so a gap in the row is where a storefront stands.
 */
function placeColonnade(ctx: Ctx): void {
  const base = ctx.lowest[0];
  if (base === undefined || Math.max(2 * base.hw, 2 * base.hd) <= 60) return;
  const face = ctx.streetFace;
  const half = halfTangent(base, face);
  const normal = halfNormal(base, face);
  for (let s = -half + 4; s <= half - 4; s += 8) {
    const pillar = facadeRect(ctx, base, face, s, normal + 1.0, ctx.groundY, 2.0, range(ctx.random, 16, 24), 2.0);
    tryPlace(ctx, pillar === undefined ? undefined : [pend('colonnade', pillar, base, 'none')]);
  }
}

/**
 * Blade signs in the thirds of the height (neon-market), after the budget draws. A building above 40 m takes one blade
 * sign in each third, centred in that third, when no blade sign of the budget already stands in that third. The sign
 * is an ordinary blade-sign row, and it is essential.
 */
function placeBladeThirds(ctx: Ctx): void {
  const height = ctx.building.heightM;
  if (height <= 40) return;
  for (let third = 0; third < 3; third += 1) {
    const yc = ctx.groundY + (height * (third + 0.5)) / 3;
    const lo = ctx.groundY + (height * third) / 3;
    const hi = ctx.groundY + (height * (third + 1)) / 3;
    if (ctx.out.some((c) => c.kind === KIND['blade-sign'] && c.rect.cy >= lo && c.rect.cy <= hi)) continue;
    const host = ctx.boxes.find((box) => box.y0 <= yc && yc <= box.top);
    if (host === undefined) continue;
    for (let attempt = 0; attempt < 4; attempt += 1) {
      const face = pickIndex(ctx.random, 4);
      const half = halfTangent(host, face);
      const normal = halfNormal(host, face);
      const h = Math.min(range(ctx.random, 8, 14), host.top - host.y0 - 1);
      if (h < 8) break;
      const yBottom = Math.min(Math.max(yc - h / 2, host.y0), host.top - h);
      const depth = range(ctx.random, 1.2, 2.5);
      const sign = facadeRect(ctx, host, face, symmetric(ctx.random, Math.max(0, half - 0.5)), normal + depth / 2, yBottom, 0.4, h, depth);
      if (sign !== undefined && tryPlace(ctx, [pend('blade-sign', sign, host, 'sign', true)])) break;
    }
  }
}

/**
 * Roof edge lights (every district but velvet, on 40 % of the buildings). A thin dim line of the district lamp
 * colour rests on the parapet of the roof, on each edge.
 */
function placeRoofEdgeLight(ctx: Ctx): void {
  const share = unit(ctx.random);
  if (ctx.archetypeId === 'velvet-terraces' || share >= ROOF_EDGE_LIGHT_SHARE) return;
  const roof = roofOf(ctx);
  for (let face = 0; face < 4; face += 1) {
    const half = halfTangent(roof, face);
    const line = edgeRect(ctx.frame, roof, face, 0, PARAPET_CENTRE_INSET_M, 2 * half - 0.5, 0.15, roof.top + PARAPET_TOP_M, 0.15);
    tryPlace(ctx, [pend('roof-edge-light', line, roof, 'lamp-shade')]);
  }
}

/** Runs the signature passes of one building, in a fixed order. Each pass is by district. */
function appendSignatureParts(ctx: Ctx): void {
  switch (ctx.archetypeId) {
    case 'spire-core':
      placeNeedleCrown(ctx);
      break;
    case 'velvet-terraces':
      placeTerraceRails(ctx);
      placeStepRails(ctx);
      placeStepBalconies(ctx);
      placeTerraceLamps(ctx);
      break;
    case 'sky-gardens':
      placeGreenRoofs(ctx);
      placeGardenCanopies(ctx);
      break;
    case 'foundry-docks': {
      placeStackOrGantry(ctx);
      const base = ctx.lowest[0];
      if (base !== undefined) placePipeRack(ctx, base);
      break;
    }
    case 'civic-arcology':
      placeCivicFront(ctx);
      break;
  }
  placeRoofEdgeLight(ctx);
}

const PLACERS: Readonly<Record<DrawKind, Placer>> = Object.freeze({
  shopfront: placeShopfront,
  'blade-sign': placeBlade,
  billboard: placeBillboard,
  'roof-sign': placeRoofSign,
  ledge: placeLedge,
  duct: placeDuct,
  balcony: placeBalcony,
  planter: placePlanter,
  'roof-unit': placeRoofUnit,
  'water-tank': placeWaterTank,
  antenna: placeAntenna,
  needle: placeNeedle,
  helipad: placeHelipad,
  crane: placeCrane,
  garden: placeGarden,
});

/** The weight of a draw kind after the kit densities. The kit is read here and nowhere else. */
function drawScale(kind: DrawKind, kit: SkyriverDistrictKit): number {
  switch (kind) {
    case 'blade-sign':
    case 'billboard':
    case 'roof-sign':
      return kit.street.signDensity;
    case 'shopfront':
      return kit.street.shopfrontDensity;
    case 'balcony':
      return kit.street.terraceDensity;
    default:
      return 1;
  }
}

function drawWeights(rule: DistrictDetailRule, kit: SkyriverDistrictKit): readonly { readonly kind: DrawKind; readonly weight: number }[] {
  const out: { kind: DrawKind; weight: number }[] = [];
  for (const kind of Object.keys(rule.weights) as DrawKind[]) {
    const base = rule.weights[kind] ?? 0;
    const weight = base * drawScale(kind, kit);
    if (!(weight >= 0)) fail(`SKYRIVER_DETAIL_WEIGHT:${kind}`);
    if (weight > 0) out.push({ kind, weight });
  }
  if (out.length === 0) fail('SKYRIVER_DETAIL_WEIGHTS_EMPTY');
  return out;
}

function pickWeighted(random: DeterministicRandom, weights: readonly { readonly kind: DrawKind; readonly weight: number }[]): DrawKind {
  let total = 0;
  for (const entry of weights) total += entry.weight;
  const target = unit(random) * total;
  let acc = 0;
  for (const entry of weights) {
    acc += entry.weight;
    if (target < acc) return entry.kind;
  }
  return weights[weights.length - 1]!.kind;
}

/**
 * The shade of a sign row. The first shade of the kit takes DOMINANT_SIGN_SHADE_SHARE of the rows when
 * the kit has more than one shade. The others share the rest evenly. A one-shade kit gives its shade.
 */
function pickSignShade(random: DeterministicRandom, shades: readonly number[]): number {
  const first = shades[0];
  if (first === undefined) fail('SKYRIVER_DETAIL_SIGN_SHADES_EMPTY');
  if (shades.length === 1) return first;
  if (unit(random) < DOMINANT_SIGN_SHADE_SHARE) return first;
  return pick(random, shades.slice(1));
}

/** A rail takes one of the rose or violet rows of its district, uniformly. */
function pickRailShade(random: DeterministicRandom, rails: readonly number[]): number {
  if (rails.length === 0) fail('SKYRIVER_DETAIL_RAIL_SHADE');
  return pick(random, rails);
}

/** Commits a pending row. This draws the row seed and the rank, and it picks the shade. */
function commit(
  random: DeterministicRandom,
  shades: ShadeSet,
  districtIndex: number,
  pending: Pending,
  building: UrbanBuilding | undefined,
): Candidate {
  assertSizeRule(pending.rect);
  const kind = SKYRIVER_DISTRICT_DETAIL_KINDS[pending.kind];
  if (kind === undefined) fail(`SKYRIVER_DETAIL_KIND:${pending.kind}`);
  if (kind.emissive !== (pending.role !== 'none')) fail(`SKYRIVER_DETAIL_ROLE:${kind.name}:${pending.role}`);
  const rowSeed = random.nextUint32();
  const rank = pending.essential ? 0 : (random.nextUint32() + 0.5) / U32_SCALE;
  let shade = SKYRIVER_DETAIL_NO_SHADE;
  if (pending.role === 'sign') shade = pickSignShade(random, shades.sign);
  if (pending.role === 'rail') shade = pickRailShade(random, shades.rail);
  if (pending.role === 'lamp-shade') shade = shades.lamp;
  if (pending.role === 'rose') shade = ROSE_SHADE;
  if (pending.role === 'ice') shade = ICE_SHADE;
  if (pending.role === 'lamp') {
    if (pending.lampShade === undefined) fail(`SKYRIVER_DETAIL_LAMP_SHADE:${kind.name}`);
    shade = pending.lampShade;
  }
  return {
    kind: pending.kind,
    rect: pending.rect,
    hostMassIndex: pending.hostMassIndex,
    building,
    districtIndex,
    essential: pending.essential,
    group: pending.group ?? NO_GROUP,
    rank,
    rowSeed,
    shade,
  };
}

/** The most roof draws of each kind that one building takes. A draw over the cap adds nothing. */
const ROOF_DRAW_CAPS: Readonly<Partial<Record<DrawKind, number>>> = Object.freeze({
  antenna: 3, needle: 2, crane: 2, helipad: 1, 'water-tank': 3, 'roof-unit': 6, garden: 3, 'roof-sign': 3,
});

/** Two boxes overlap by more than the depth on each of the three axes. Used to keep a building's rows apart. */
function overlapsBy(p: Aabb, q: Aabb, depth: number): boolean {
  return Math.min(p.maxX, q.maxX) - Math.max(p.minX, q.minX) > depth
    && Math.min(p.maxY, q.maxY) - Math.max(p.minY, q.minY) > depth
    && Math.min(p.maxZ, q.maxZ) - Math.max(p.minZ, q.minZ) > depth;
}

/** The depth above which two rows of one building count as overlapping. Touching rows do not overlap. */
const SAME_BUILDING_OVERLAP_M = 0.25;

/**
 * T15g. A crown row: a needle-crown row, or the cold beacon of a crown (the ice shade, which only a crown takes).
 * These rows are exempt from the geometric drop rules (see part-drops).
 */
function isCrownRow(candidate: Candidate): boolean {
  return candidate.essential && (candidate.kind === KIND['needle-crown'] || (candidate.kind === KIND.beacon && candidate.shade === ICE_SHADE));
}

/**
 * T15g. A row that the geometric drop rules do not drop: a crown row, and a green roof slab. A green roof is the host of a garden
 * planter, so it must stay with it (DD-c). Both rows are essential.
 */
function isExemptRow(candidate: Candidate): boolean {
  return isCrownRow(candidate) || (candidate.essential && candidate.kind === KIND['green-roof']);
}

/** Appends every candidate of one building, in a fixed order. */
function appendBuildingCandidates(
  random: DeterministicRandom,
  building: UrbanBuilding,
  index: SeedIndex,
  out: Candidate[],
  groups: GroupCounter,
): void {
  const archetype = SKYRIVER_DISTRICT_ARCHETYPES[building.districtIndex];
  if (archetype === undefined) fail(`SKYRIVER_DETAIL_DISTRICT:${building.id}:${building.districtIndex}`);
  const kit = archetype.kit;
  const rule = SKYRIVER_DISTRICT_DETAIL_RULES[archetype.id];
  const frame = buildingFrame(building);
  const boxes = buildingBoxes(building, index.masses, frame);
  const lowestBoxes = boxes.filter((box) => box.stage === 1);
  const deckOfThis = deckOfBuilding(index.allDecks, building);
  const squareOfThis = squareOfBuilding(index.deckSquares, building);
  const lowestGaps = lowestBoxes.map((box) => faceGapsOf(index, frame, box, building.id, squareOfThis));
  const streetFace = lowestGaps[0] === undefined ? 0 : widestFaceOf(lowestGaps[0]);
  const ctx: Ctx = {
    random,
    frame,
    boxes,
    exposed: boxes.filter((box) => box.exposed),
    lowest: boxes.filter((box) => box.stage === 1),
    groundY: building.groundY,
    rule,
    shades: shadeSetOf(archetype.index),
    building,
    archetypeId: archetype.id,
    districtIndex: archetype.index,
    // Rows of this building, as boxes. A new row must not overlap one of them.
    placed: [],
    out,
    groups,
    index,
    deck: deckOfThis,
    streetFace,
    lowestGaps,
    greened: new Set<BoxInfo>(),
    parapetBounds: new Set<Aabb>(),
  };
  if (ctx.exposed.length === 0) fail(`SKYRIVER_DETAIL_NO_ROOF:${building.id}`);

  // Parapets: four thin boxes on each exposed top face. They are essential, so their rank is 0.
  for (const box of boxes) {
    if (!box.exposed) continue;
    for (let face = 0; face < 4; face += 1) {
      const rect = faceRect(frame, box, face, 0, halfNormal(box, face) - PARAPET_CENTRE_INSET_M, box.top, 2 * halfTangent(box, face) - 0.5, 1.2, 0.5);
      const bounds = rectAabb(rect);
      ctx.placed.push(bounds);
      ctx.parapetBounds.add(bounds);
      out.push(commit(random, ctx.shades, archetype.index, pend('parapet', rect, box, 'none', true), building));
    }
  }

  // The signature parts of the district (T12c), in a fixed order. They draw from a fork of the building stream, and
  // a fork does not advance it. So the budget draws below keep their sequence, and the rows that were there before
  // keep their row seeds (and so their atlas cells and their dark signs).
  appendSignatureParts({ ...ctx, random: random.fork(`skyriver.districtDetail.signature.${building.id}`) });

  // The street side (T12f): the entrances, the frontage bays, the utility boxes and the neon stalls. A fork of the
  // building stream, so the budget draws below keep their sequence.
  const ground = random.fork(`skyriver.districtDetail.ground.${building.id}`);
  appendGroundFloor({ ...ctx, random: ground });
  placeStalls({ ...ctx, random: ground });
  placeStreetTrees({ ...ctx, random: ground });

  // Budget draws. Each draw tries a few placements. A placement that overlaps a row of this building is
  // refused, and so is a draw past its roof cap. A draw that never fits adds nothing.
  const [minBudget, maxBudget] = rule.budget;
  const count = minBudget + Math.floor(unit(random) * (maxBudget - minBudget + 1));
  const weights = drawWeights(rule, kit);
  const drawsOfKind = new Map<DrawKind, number>();
  for (let i = 0; i < count; i += 1) {
    const kind = pickWeighted(random, weights);
    const cap = ROOF_DRAW_CAPS[kind];
    if (cap !== undefined && (drawsOfKind.get(kind) ?? 0) >= cap) continue;
    let added = false;
    for (let attempt = 0; attempt < ATTEMPTS_PER_DRAW && !added; attempt += 1) {
      added = tryPlace(ctx, PLACERS[kind](ctx));
    }
    if (added) drawsOfKind.set(kind, (drawsOfKind.get(kind) ?? 0) + 1);
  }
  if (archetype.id === 'civic-arcology') placeColonnade({ ...ctx, random: random.fork(`skyriver.districtDetail.colonnade.${building.id}`) });
  if (archetype.id === 'neon-market') placeBladeThirds({ ...ctx, random: random.fork(`skyriver.districtDetail.blade.${building.id}`) });
}

// ---------------------------------------------------------------------------------------------
// Per-seed indexes: the urban boxes, and the avenue rows
// ---------------------------------------------------------------------------------------------

interface UrbanBoxEntry {
  readonly buildingId: number;
  readonly aabb: Aabb;
}

/** A ground deck of the grid. Its lamp posts stand on the deck top at deckY. */
interface DeckRecord {
  readonly cx: number;
  readonly cz: number;
  readonly width: number;
  readonly deckY: number;
  readonly districtIndex: number;
  readonly streetGrid: UrbanStreetNumbers;
  /** Index into deriveUrbanMasses(seed) of the deck box. */
  readonly massIndex: number;
}

/** The square of a deck (all decks of the seed, with or without a deck box). The gap rays read the border from it. */
interface DeckSquare {
  readonly cx: number;
  readonly cz: number;
  readonly width: number;
}

interface SeedIndex {
  /** Every deck record of the seed that has a deck box, in deck order. */
  readonly allDecks: readonly DeckRecord[];
  /** Every deck square of the seed, with or without a deck box (the border of the gap rays). */
  readonly deckSquares: readonly DeckSquare[];
  readonly masses: readonly SkyriverMass[];
  readonly urbanBoxes: CitySpatialGrid2D<UrbanBoxEntry>;
  readonly avenue: CitySpatialGrid2D<Aabb>;
  /** The decks whose centre lies in a macro cell, keyed by urbanCellKey. */
  readonly decksByCell: ReadonlyMap<string, readonly DeckRecord[]>;
  /** Decks of the grid with no kept deck box (rejected by the route or avenue rule). */
  readonly decksWithoutBox: number;
  /** T15b. The building ids that carry a crown: the tallest 40 % of the spire-core buildings of the seed. */
  readonly crownIds: ReadonlySet<number>;
}

/**
 * T15b. The crown set. The spire-core buildings are sorted by height, tallest first. A tie goes to the lower mass index
 * of the building's lowest box. The first round(0.4 * count) buildings carry a crown.
 */
function crownIdsOf(buildings: readonly UrbanBuilding[]): ReadonlySet<number> {
  const spire = SKYRIVER_DISTRICT_ARCHETYPES.findIndex((a) => a.id === 'spire-core');
  if (spire < 0) fail('SKYRIVER_DETAIL_SPIRE_ARCHETYPE');
  const towers = buildings.filter((b) => b.districtIndex === spire);
  const massOf = (b: UrbanBuilding): number => {
    const first = b.boxes[0];
    if (first === undefined) fail(`SKYRIVER_DETAIL_NO_BOX:${b.id}`);
    return first.massIndex;
  };
  const ranked = [...towers].sort((a, b) => (b.heightM - a.heightM) || (massOf(a) - massOf(b)));
  const count = Math.round(ranked.length * 0.4);
  return new Set(ranked.slice(0, count).map((b) => b.id));
}

const seedIndexCache = new Map<number, SeedIndex>();

/**
 * The decks of the grid, each with the index of its deck box in the masses. A deck that the route or the
 * avenue rule rejected has no box, so the renderer draws no street on it. It gets no lamp posts, and it
 * is counted in `skipped`.
 */
function deckRecordsOf(seed: number, masses: readonly SkyriverMass[]): {
  readonly byCell: ReadonlyMap<string, readonly DeckRecord[]>;
  readonly all: readonly DeckRecord[];
  readonly squares: readonly DeckSquare[];
  readonly skipped: number;
} {
  const grid = deriveCityUrbanGrid(seed);
  const deckMassIndex = new Map<string, number>();
  for (let i = 0; i < masses.length; i += 1) {
    const mass = masses[i]!;
    if (mass.streetGrid === undefined) continue;
    const key = `${mass.x},${mass.z},${mass.width}`;
    if (!deckMassIndex.has(key)) deckMassIndex.set(key, i);
  }
  const byCell = new Map<string, DeckRecord[]>();
  const all: DeckRecord[] = [];
  const squares: DeckSquare[] = [];
  let skipped = 0;
  for (let di = 0; di < grid.deckCount; di += 1) {
    const deck = readUrbanGroundDeck(grid, di);
    squares.push({ cx: deck.cx, cz: deck.cz, width: deck.width });
    const massIndex = deckMassIndex.get(`${deck.cx},${deck.cz},${deck.width}`) ?? -1;
    if (massIndex < 0) {
      skipped += 1;
      continue;
    }
    const record: DeckRecord = Object.freeze({
      cx: deck.cx,
      cz: deck.cz,
      width: deck.width,
      deckY: deck.deckY,
      districtIndex: deck.districtIndex,
      streetGrid: deck.streetGrid,
      massIndex,
    });
    const key = urbanCellKey(Math.floor(deck.cx / URBAN_MACRO_CELL_M), Math.floor(deck.cz / URBAN_MACRO_CELL_M));
    const list = byCell.get(key);
    if (list === undefined) byCell.set(key, [record]);
    else list.push(record);
    all.push(record);
  }
  return { byCell, all, squares, skipped };
}

function seedIndexOf(seed: number): SeedIndex {
  const cached = seedIndexCache.get(seed);
  if (cached !== undefined) return cached;
  const masses = deriveUrbanMasses(seed);
  const urbanBoxes = new CitySpatialGrid2D<UrbanBoxEntry>();
  for (const building of deriveUrbanBuildings(seed)) {
    for (const ref of building.boxes) {
      const mass = masses[ref.massIndex];
      if (mass === undefined) fail(`SKYRIVER_DETAIL_MASS_INDEX:${building.id}:${ref.massIndex}`);
      const aabb = massAabb(mass);
      urbanBoxes.insertAabb({ buildingId: building.id, aabb }, aabb.minX, aabb.maxX, aabb.minZ, aabb.maxZ);
    }
  }
  // The avenue rows are the layout rows before the urban tail. They use their stored bounds.
  const avenue = new CitySpatialGrid2D<Aabb>();
  const rows: readonly SkyriverSolidComponent[] = deriveAvenueBoxRows(presentCityLayout(deriveCityLayout(seed)));
  for (const row of rows) {
    const aabb: Aabb = { minX: row.minX, maxX: row.maxX, minY: row.minY, maxY: row.maxY, minZ: row.minZ, maxZ: row.maxZ };
    avenue.insertAabb(aabb, aabb.minX, aabb.maxX, aabb.minZ, aabb.maxZ);
  }
  const decks = deckRecordsOf(seed, masses);
  const index: SeedIndex = { allDecks: decks.all, deckSquares: decks.squares, masses, urbanBoxes, avenue, decksByCell: decks.byCell, decksWithoutBox: decks.skipped, crownIds: crownIdsOf(deriveUrbanBuildings(seed)) };
  seedIndexCache.set(seed, index);
  return index;
}

/** The reason a candidate is dropped, or undefined when it stays. The order of the checks is fixed. */
function dropReason(index: SeedIndex, candidate: Candidate): SkyriverDetailDropReason | undefined {
  return dropReasonOfRect(index, candidate.rect, candidate.building, candidate.hostMassIndex);
}

/**
 * The drop reason of one box. `building` is the host building, or undefined for a row with no building
 * (a lamp row). `hostMassIndex` is the stage box the row sits on, and that box is not checked against
 * its own building.
 */
function dropReasonOfRect(
  index: SeedIndex,
  rect: Rect,
  building: UrbanBuilding | undefined,
  hostMassIndex: number,
): SkyriverDetailDropReason | undefined {
  const aabb = rectAabb(rect);
  let avenueHit = false;
  index.avenue.forEachInAabb(aabb.minX, aabb.maxX, aabb.minZ, aabb.maxZ, (row) => {
    if (!avenueHit && overlapsDeep(aabb, row)) avenueHit = true;
  });
  if (avenueHit) return 'avenue';
  // A lamp row has no building. Every building box is then another building for it.
  const own = building;
  let otherHit = false;
  index.urbanBoxes.forEachInAabb(aabb.minX, aabb.maxX, aabb.minZ, aabb.maxZ, (entry) => {
    if (!otherHit && entry.buildingId !== own?.id && overlapsDeep(aabb, entry.aabb)) otherHit = true;
  });
  if (otherHit) return 'other-building';
  if (own !== undefined) {
    for (const ref of own.boxes) {
      if (ref.massIndex === hostMassIndex) continue;
      const mass = index.masses[ref.massIndex];
      if (mass === undefined) fail(`SKYRIVER_DETAIL_MASS_INDEX:${own.id}:${ref.massIndex}`);
      if (overlapsDeep(aabb, massAabb(mass))) return 'own-building';
    }
  }
  const probe: SkyriverMass = {
    x: rect.cx,
    y0: rect.cy - rect.h / 2,
    z: rect.cz,
    width: rect.w,
    height: rect.h,
    depth: rect.d,
    tint: 0,
    yawRad: rect.yaw,
    layer: 0,
    anchorV: rect.cz,
    worldSpace: true,
  };
  if (isMassRouteBlocked(probe)) return 'route';
  if (tourChasmDistanceM(rect.cx, rect.cz) < CHASM_TRENCH_HALF_WIDTH_M) return 'chasm';
  return undefined;
}

// ---------------------------------------------------------------------------------------------
// Public derivation
// ---------------------------------------------------------------------------------------------

// ---------------------------------------------------------------------------------------------
// Deck parts (T12c). The stalls of the street-facing lot edges of neon-market, and the lantern strings across
// its alleys. A deck row has no building host. It sits on its deck, as a lamp post does.
// ---------------------------------------------------------------------------------------------

/** The largest gap between two buildings that a lantern string spans, metres. */
const ALLEY_STRING_MAX_GAP_M = 60;

/** A deck row: its kind, its box and its role. Its host is the deck, and it is not essential. */
function deckPending(kind: SkyriverDetailKindName, rect: Rect, deck: DeckRecord, role: Role): Pending {
  return { kind: KIND[kind], rect, hostMassIndex: deck.massIndex, role, essential: false };
}

/** The stage 1 box of a building, as a mass. Every accepted building has one. */
function baseMassOf(building: UrbanBuilding, masses: readonly SkyriverMass[]): SkyriverMass {
  const ref = building.boxes[0];
  if (ref === undefined || ref.stage !== 1) fail(`SKYRIVER_DETAIL_BASE_BOX:${building.id}`);
  const mass = masses[ref.massIndex];
  if (mass === undefined) fail(`SKYRIVER_DETAIL_MASS_INDEX:${building.id}:${ref.massIndex}`);
  return mass;
}

/**
 * The lantern strings (neon-market). A string of light points hangs across the alley between two buildings of
 * one row, 8 to 14 m above the deck. Its ends touch the two faces. Each building takes at most one string. A string
 * that passes within 1 m of a lamp post is not added.
 */
function appendAlleyStrings(
  random: DeterministicRandom,
  decks: readonly DeckRecord[],
  buildings: readonly UrbanBuilding[],
  masses: readonly SkyriverMass[],
  out: Candidate[],
): void {
  const linked = new Set<number>();
  for (const a of buildings) {
    if (linked.has(a.id)) continue;
    const deck = decks.find((d) => Math.abs(a.centreX - d.cx) <= d.width / 2 && Math.abs(a.centreZ - d.cz) <= d.width / 2);
    if (deck === undefined || SKYRIVER_DISTRICT_ARCHETYPES[deck.districtIndex]?.id !== 'neon-market') continue;
    const aMass = baseMassOf(a, masses);
    if ((aMass.yawRad ?? 0) !== 0) continue;
    for (const b of buildings) {
      if (b.id === a.id || b.districtIndex !== a.districtIndex) continue;
      const bMass = baseMassOf(b, masses);
      if ((bMass.yawRad ?? 0) !== 0) continue;
      const gap = bMass.x - bMass.width / 2 - (aMass.x + aMass.width / 2);
      if (!(gap > 1 && gap < ALLEY_STRING_MAX_GAP_M)) continue;
      const zLo = Math.max(aMass.z - aMass.depth / 2, bMass.z - bMass.depth / 2);
      const zHi = Math.min(aMass.z + aMass.depth / 2, bMass.z + bMass.depth / 2);
      if (zHi - zLo < 12) continue;
      const height = deck.deckY + range(random, 8, 14);
      if (aMass.y0 + aMass.height < height + 1 || bMass.y0 + bMass.height < height + 1) continue;
      const zc = (zLo + zHi) / 2;
      const xLo = aMass.x + aMass.width / 2;
      const xHi = bMass.x - bMass.width / 2;
      const clash = lampPostsOfDeck(deck).some((p) => p.x > xLo - 1 && p.x < xHi + 1 && Math.abs(p.z - zc) < 1);
      if (clash) continue;
      const rect: Rect = {
        cx: (xLo + xHi) / 2,
        cy: height,
        cz: zc,
        w: gap - 0.2,
        h: 0.12,
        d: 0.12,
        yaw: 0,
      };
      out.push(commit(random, shadeSetOf(deck.districtIndex), deck.districtIndex, deckPending('lantern-string', rect, deck, 'sign'), undefined));
      linked.add(a.id);
      break;
    }
  }
}

/** One deck unit of a cell: the parked fliers along the street kerb of one deck. */
function appendDeckFliers(random: DeterministicRandom, deck: DeckRecord, index: SeedIndex, out: Candidate[]): void {
  placeParkedFliers(random, deck, index, out);
}

/** The lantern strings of a cell: the neon-market alleys between two buildings. */
function appendDeckStrings(
  random: DeterministicRandom,
  decks: readonly DeckRecord[],
  buildings: readonly UrbanBuilding[],
  index: SeedIndex,
  out: Candidate[],
): void {
  appendAlleyStrings(random, decks, buildings, index.masses, out);
}

/** The palette rows of the lamp heads of one district: the lamp row, and the accent row. */
interface LampShadeRows {
  readonly lamp: number;
  readonly accent: number;
}

function shadeRowOfName(name: SkyriverWindowShade): number {
  const row = SKYRIVER_DETAIL_WINDOW_SHADE_ROWS.indexOf(name);
  if (row < 0) fail(`SKYRIVER_DETAIL_SHADE_NAME:${name}`);
  return row;
}

/**
 * The rows of a district's lamp heads. The lamp row is the kit's lamp shade, which is the row of the
 * district lamp colour in render/windowPalette.ts. The accent row is the kit's second sign shade, which is
 * the row of the accent lamp colour. A kit with one sign shade has that shade as its accent, and the
 * render layer takes the same colour there.
 */
function lampShadeRowsOf(districtIndex: number): LampShadeRows {
  const archetype = SKYRIVER_DISTRICT_ARCHETYPES[districtIndex];
  if (archetype === undefined) fail(`SKYRIVER_DETAIL_DISTRICT:${districtIndex}`);
  const shades = archetype.kit.street.signShades;
  const accent = shades[1] ?? shades[0];
  if (accent === undefined) fail(`SKYRIVER_DETAIL_SIGN_SHADES_EMPTY:${archetype.id}`);
  return Object.freeze({ lamp: shadeRowOfName(archetype.kit.ground.lampShade), accent: shadeRowOfName(accent) });
}

/** One lamp of the street light field, as two rows: its pole and its head. */
interface LampPair {
  readonly pole: Candidate;
  readonly head: Candidate;
  readonly districtIndex: number;
}

/**
 * The lamp posts of one deck. Every lamp position of the deck gives one pair of rows. The pole stands on the deck
 * top, and the head sits on the pole top. A head shows the lamp colour of its district, the accent colour for an
 * accent lamp, and no light (NO_SHADE) for an off lamp. The pairs are appended to `pairs`, in lamp order.
 */
function lampPairsOfDeck(deck: DeckRecord, random: DeterministicRandom, pairs: LampPair[]): void {
  const rows = lampShadeRowsOf(deck.districtIndex);
  const frame: UrbanDeckFrame = Object.freeze({ cxM: deck.cx, czM: deck.cz, widthM: deck.width, streetGrid: deck.streetGrid });
  for (const point of uniqueLampPositions(urbanLampPoints(frame))) {
    const x = deck.cx + point.x;
    const z = deck.cz + point.z;
    const pole: Rect = {
      cx: x, cy: deck.deckY + URBAN_LAMP_HEIGHT_M / 2, cz: z,
      w: LAMP_POLE_WIDTH_M, h: URBAN_LAMP_HEIGHT_M, d: LAMP_POLE_WIDTH_M, yaw: 0,
    };
    const head: Rect = {
      cx: x, cy: deck.deckY + URBAN_LAMP_HEIGHT_M + LAMP_HEAD_HEIGHT_M / 2, cz: z,
      w: LAMP_HEAD_WIDTH_M, h: LAMP_HEAD_HEIGHT_M, d: LAMP_HEAD_WIDTH_M, yaw: 0,
    };
    const poleRow = commit(random, NO_SHADES, deck.districtIndex, {
      kind: KIND['lamp-post'], rect: pole, hostMassIndex: deck.massIndex, role: 'none', essential: true,
    }, undefined);
    const headRow = commit(random, NO_SHADES, deck.districtIndex, {
      kind: KIND['lamp-head'], rect: head, hostMassIndex: deck.massIndex, role: 'lamp', essential: true,
      lampShade: lampHeadShade(point, rows),
    }, undefined);
    pairs.push({ pole: poleRow, head: headRow, districtIndex: deck.districtIndex });
  }
}

/** The shade of a lamp head: no light when the lamp is off, else the accent or the lamp row. */
function lampHeadShade(point: UrbanLampPoint, rows: LampShadeRows): number {
  if (!point.state.on) return SKYRIVER_DETAIL_NO_SHADE;
  return point.state.accent ? rows.accent : rows.lamp;
}

/** Keeps `cap` items of a list, spread evenly over its order. A list at or below the cap is kept whole. */
function evenlyChosen<T>(items: readonly T[], cap: number): readonly T[] {
  if (items.length <= cap) return items;
  return Array.from({ length: cap }, (_, i) => items[Math.floor((i * items.length) / cap)]!);
}

function assertDensity(density: number): void {
  if (!Number.isFinite(density) || density < 0 || density > 1) fail(`SKYRIVER_DETAIL_DENSITY:${String(density)}`);
}

function assertCellIndex(cellX: number, cellZ: number): void {
  if (!Number.isInteger(cellX) || !Number.isInteger(cellZ)) {
    fail(`SKYRIVER_DETAIL_CELL_INTEGER:${String(cellX)}:${String(cellZ)}`);
  }
}

/**
 * One cell derivation, run as steps. A step does one bounded unit of work. The steps run in the order of the
 * one-shot derivation, and each draws from the same random stream in the same order. So the finished detail is
 * the same whichever way the steps are run. The units are: one building, the deck parts, one lamp deck, a chunk of
 * drop tests, the part drops, a chunk of lamp drop tests, and the assembly.
 */
export interface CellDetailJob {
  /** Runs one unit of work. Returns true when the derivation has finished. */
  step(): boolean;
  /** The finished detail. Fails when step() has not returned true. */
  result(): CellDetail;
  /** The phase of the next unit, for diagnostics (see CELL_PHASES). */
  phaseName(): string;
}

/** The phases of a derivation, in order. The last one is 'done' and does no work. */
const CELL_PHASES = ['buildings', 'deck', 'lamps', 'candidate-drops', 'part-drops', 'lamp-drops', 'assemble', 'done'] as const;
type CellPhase = (typeof CELL_PHASES)[number];
/** The candidates that one drop step tests, and the lamp posts. A lamp post reads two boxes, so its step is shorter. */
const DROP_STEP_ROWS = 8;
const LAMP_DROP_STEP_POSTS = 4;

interface CellParams {
  readonly seed: number;
  readonly cellX: number;
  readonly cellZ: number;
  readonly density: number;
}

class CellDetailDerivation implements CellDetailJob {
  private phaseIndex = 0;
  private cursor = 0;
  private finished: CellDetail | undefined;
  private readonly cellBuildings: UrbanBuilding[] = [];
  private readonly candidates: Candidate[] = [];
  private readonly groups: GroupCounter = { next: 0 };
  private readonly lampPairs: LampPair[] = [];
  private readonly reasons: (SkyriverDetailDropReason | undefined)[] = [];
  private readonly survivors: Candidate[] = [];
  private readonly lampKept: LampPair[] = [];
  private lampPostsDropped = 0;
  private readonly dropped: Record<SkyriverDetailDropReason, number> = { avenue: 0, 'other-building': 0, 'own-building': 0, route: 0, chasm: 0 };
  private readonly droppedByDistrict = SKYRIVER_DISTRICT_ARCHETYPES.map(() => ({ avenue: 0, 'other-building': 0, 'own-building': 0, route: 0, chasm: 0 }));

  constructor(
    private readonly params: CellParams,
    private readonly index: SeedIndex,
    private readonly buildingIndex: UrbanBuildingIndex,
    private readonly ids: readonly number[],
    private readonly decks: readonly DeckRecord[],
    private readonly random: DeterministicRandom,
    private readonly deckRandom: DeterministicRandom,
  ) {}

  /** The number of units in the current phase. Read when the phase starts, so it sees the arrays of earlier phases. */
  private unitCount(): number {
    switch (CELL_PHASES[this.phaseIndex]) {
      case 'buildings': return this.ids.length;
      case 'deck': return this.decks.length + 1;
      case 'lamps': return this.decks.length;
      case 'candidate-drops': return Math.ceil(this.candidates.length / DROP_STEP_ROWS);
      case 'part-drops': return 1;
      case 'lamp-drops': return Math.ceil(this.lampPairs.length / LAMP_DROP_STEP_POSTS);
      case 'assemble': return 1;
      case 'done': return 0;
      default: return fail('SKYRIVER_DETAIL_JOB_PHASE');
    }
  }

  step(): boolean {
    if (CELL_PHASES[this.phaseIndex] === 'done') return true;
    while (this.cursor >= this.unitCount()) {
      this.phaseIndex += 1;
      this.cursor = 0;
      if (CELL_PHASES[this.phaseIndex] === 'done') return true;
    }
    this.runUnit();
    this.cursor += 1;
    return false;
  }

  result(): CellDetail {
    if (this.finished === undefined) fail(`SKYRIVER_DETAIL_JOB_NOT_DONE:${this.params.cellX}:${this.params.cellZ}`);
    return this.finished;
  }

  phaseName(): string {
    return CELL_PHASES[this.phaseIndex] ?? 'unknown';
  }

  private runUnit(): void {
    const phase: CellPhase = CELL_PHASES[this.phaseIndex]!;
    switch (phase) {
      case 'buildings': {
        const id = this.ids[this.cursor]!;
        const building = this.buildingIndex.byId.get(id);
        if (building === undefined) fail(`SKYRIVER_DETAIL_BUILDING_ID:${this.params.seed}:${id}`);
        this.cellBuildings.push(building);
        appendBuildingCandidates(this.random, building, this.index, this.candidates, this.groups);
        return;
      }
      case 'deck':
        // The deck parts draw from their own stream, so the building rows and the lamp rows keep their draws.
        // One unit per deck (its parked fliers), then one unit for the lantern strings of the cell.
        if (this.cursor < this.decks.length) appendDeckFliers(this.deckRandom, this.decks[this.cursor]!, this.index, this.candidates);
        else appendDeckStrings(this.deckRandom, this.decks, this.cellBuildings, this.index, this.candidates);
        return;
      case 'lamps':
        // The lamp posts come after the building rows, so the building rows keep their draws.
        lampPairsOfDeck(this.decks[this.cursor]!, this.random, this.lampPairs);
        return;
      case 'candidate-drops': {
        const from = this.cursor * DROP_STEP_ROWS;
        const to = Math.min(this.candidates.length, from + DROP_STEP_ROWS);
        for (let i = from; i < to; i += 1) this.reasons[i] = dropReason(this.index, this.candidates[i]!);
        return;
      }
      case 'part-drops': {
        // A part is kept whole. When one of its rows is dropped, every row of the part is dropped.
        // T15g. A crown row is exempt from the geometric drop rules, so every tower of the crown set keeps its crown (DD-ad).
        const exempt = (candidate: Candidate): boolean => isExemptRow(candidate);
        const partDrop = new Map<number, SkyriverDetailDropReason>();
        this.candidates.forEach((candidate, i) => {
          const reason = this.reasons[i];
          if (exempt(candidate)) return;
          if (reason !== undefined && candidate.group !== NO_GROUP && !partDrop.has(candidate.group)) partDrop.set(candidate.group, reason);
        });
        this.candidates.forEach((candidate, i) => {
          const reason = exempt(candidate) ? undefined : (this.reasons[i] ?? (candidate.group === NO_GROUP ? undefined : partDrop.get(candidate.group)));
          if (reason === undefined) {
            this.survivors.push(candidate);
          } else {
            this.dropped[reason] += 1;
            this.droppedByDistrict[candidate.districtIndex]![reason] += 1;
          }
        });
        return;
      }
      case 'lamp-drops': {
        // A lamp post is dropped when its pole or its head is dropped. Two rows go with each lamp post.
        const from = this.cursor * LAMP_DROP_STEP_POSTS;
        const to = Math.min(this.lampPairs.length, from + LAMP_DROP_STEP_POSTS);
        for (let p = from; p < to; p += 1) {
          const pair = this.lampPairs[p]!;
          const reason = dropReasonOfRect(this.index, pair.pole.rect, undefined, pair.pole.hostMassIndex)
            ?? dropReasonOfRect(this.index, pair.head.rect, undefined, pair.head.hostMassIndex);
          if (reason === undefined) {
            this.lampKept.push(pair);
          } else {
            this.lampPostsDropped += 1;
            this.dropped[reason] += 2;
            this.droppedByDistrict[pair.districtIndex]![reason] += 2;
          }
        }
        return;
      }
      case 'assemble':
        this.finished = this.assemble();
        return;
      case 'done':
        fail('SKYRIVER_DETAIL_JOB_DONE_UNIT');
    }
  }

  private assemble(): CellDetail {
    const { seed, cellX, cellZ, density } = this.params;
    // Essential lamp posts: the cap keeps the cap-count, spread evenly over the cell's lamp list.
    const lampChosen = evenlyChosen(this.lampKept, SKYRIVER_DETAIL_LAMP_POST_CAP);
    const lampPostsCapped = this.lampKept.length - lampChosen.length;
    for (const pair of lampChosen) this.survivors.push(pair.pole, pair.head);
    const survivors = this.survivors;

    if (survivors.length > SKYRIVER_DETAIL_CELL_ROW_LIMIT) {
      const byKind = new Map<string, number>();
      for (const candidate of survivors) {
        const name = SKYRIVER_DISTRICT_DETAIL_KINDS[candidate.kind]!.name;
        byKind.set(name, (byKind.get(name) ?? 0) + 1);
      }
      const summary = [...byKind.entries()].sort((a, b) => b[1] - a[1]).map(([name, n]) => `${name}=${n}`).join(',');
      fail(`SKYRIVER_DETAIL_CELL_ROW_LIMIT:${seed}:${cellX}:${cellZ}:${survivors.length}:${summary}`);
    }

    // A part has one rank, the lowest rank of its rows. So a part is kept whole at every density.
    const partRank = new Map<number, number>();
    for (const candidate of survivors) {
      if (candidate.group === NO_GROUP) continue;
      partRank.set(candidate.group, Math.min(partRank.get(candidate.group) ?? Infinity, candidate.rank));
    }
    const rankOf = (candidate: Candidate): number => (candidate.group === NO_GROUP ? candidate.rank : partRank.get(candidate.group)!);
    const kept = survivors.filter((candidate) => candidate.essential || rankOf(candidate) < density * keepShareOf(candidate.kind));
    const n = kept.length;
    const centreX = new Float64Array(n);
    const centreY = new Float64Array(n);
    const centreZ = new Float64Array(n);
    const sizeWidth = new Float64Array(n);
    const sizeHeight = new Float64Array(n);
    const sizeDepth = new Float64Array(n);
    const yawRad = new Float64Array(n);
    const rank = new Float64Array(n);
    const kind = new Uint8Array(n);
    const shade = new Uint8Array(n);
    const districtIndex = new Uint8Array(n);
    const hostBuildingId = new Uint32Array(n);
    const hostMassIndex = new Uint32Array(n);
    const rowSeed = new Uint32Array(n);
    kept.forEach((candidate, i) => {
      const r = candidate.rect;
      centreX[i] = r.cx;
      centreY[i] = r.cy;
      centreZ[i] = r.cz;
      sizeWidth[i] = r.w;
      sizeHeight[i] = r.h;
      sizeDepth[i] = r.d;
      yawRad[i] = r.yaw;
      rank[i] = rankOf(candidate);
      kind[i] = candidate.kind;
      shade[i] = candidate.shade;
      districtIndex[i] = candidate.districtIndex;
      hostBuildingId[i] = candidate.building?.id ?? SKYRIVER_DETAIL_DECK_HOST_ID;
      hostMassIndex[i] = candidate.hostMassIndex;
      rowSeed[i] = candidate.rowSeed;
    });

    const report: CellDetailReport = Object.freeze({
      buildingIds: Object.freeze([...this.ids]),
      candidates: this.candidates.length + 2 * this.lampPairs.length,
      dropped: Object.freeze({ ...this.dropped }),
      droppedByDistrict: Object.freeze(this.droppedByDistrict.map((entry) => Object.freeze(entry))),
      lampPosts: this.lampPairs.length,
      lampPostsDropped: this.lampPostsDropped,
      lampPostsCapped,
      survivors: survivors.length,
    });
    return Object.freeze({
      seed,
      cellX,
      cellZ,
      density,
      rowCount: n,
      centreX,
      centreY,
      centreZ,
      sizeWidth,
      sizeHeight,
      sizeDepth,
      yawRad,
      rank,
      kind,
      shade,
      districtIndex,
      hostBuildingId,
      hostMassIndex,
      rowSeed,
      report,
    });
  }
}

/**
 * The derivation of one macro cell, as steps (see CellDetailJob). The seed index is built here, on the first
 * call for a seed. A bad density or a bad cell index throws here.
 */
export function startCellDetailJob(seed: number, cellX: number, cellZ: number, density: number): CellDetailJob {
  assertDensity(density);
  assertCellIndex(cellX, cellZ);
  const index = seedIndexOf(seed);
  const buildingIndex = deriveUrbanBuildingIndex(seed);
  const key = urbanCellKey(cellX, cellZ);
  const ids = buildingIndex.byCell.get(key) ?? [];
  const random = new DeterministicRandom(seed).fork(`skyriver.districtDetail.cell.${cellX}.${cellZ}`);
  const deckRandom = new DeterministicRandom(seed).fork(`skyriver.districtDetail.deck.${cellX}.${cellZ}`);
  return new CellDetailDerivation({ seed, cellX, cellZ, density }, index, buildingIndex, ids, index.decksByCell.get(key) ?? [], random, deckRandom);
}

/**
 * The detail rows of one macro cell, at one density. A cell holds the buildings whose centre lies in
 * it. The rows of a building stay in its cell's list, even when a row reaches into a neighbour cell.
 */
export function deriveCellDetail(seed: number, cellX: number, cellZ: number, density: number): CellDetail {
  const job = startCellDetailJob(seed, cellX, cellZ, density);
  while (!job.step()) {
    // Each step is one unit of work. The loop runs the steps to the end.
  }
  return job.result();
}

/** One row of a cell, as a record. The index is the position in the cell columns. */
export function readCellDetailRow(detail: CellDetail, index: number): SkyriverDetailRow {
  if (!Number.isInteger(index) || index < 0 || index >= detail.rowCount) fail(`SKYRIVER_DETAIL_ROW_INDEX:${index}`);
  const kind = SKYRIVER_DISTRICT_DETAIL_KINDS[detail.kind[index]!];
  if (kind === undefined) fail(`SKYRIVER_DETAIL_KIND:${detail.kind[index]!}`);
  return Object.freeze({
    index,
    kind,
    centre: Object.freeze([detail.centreX[index]!, detail.centreY[index]!, detail.centreZ[index]!] as const),
    size: Object.freeze([detail.sizeWidth[index]!, detail.sizeHeight[index]!, detail.sizeDepth[index]!] as const),
    yawRad: detail.yawRad[index]!,
    rank: detail.rank[index]!,
    shade: detail.shade[index]!,
    districtIndex: detail.districtIndex[index]!,
    hostBuildingId: detail.hostBuildingId[index]!,
    hostMassIndex: detail.hostMassIndex[index]!,
    rowSeed: detail.rowSeed[index]!,
  });
}

/** The rows of one building in a cell, in row order. */
export function cellDetailRowsOfBuilding(detail: CellDetail, buildingId: number): readonly SkyriverDetailRow[] {
  const rows: SkyriverDetailRow[] = [];
  for (let i = 0; i < detail.rowCount; i += 1) {
    if (detail.hostBuildingId[i] === buildingId) rows.push(readCellDetailRow(detail, i));
  }
  return Object.freeze(rows);
}

const DIGEST_OFFSET_A = 0x811c9dc5;
const DIGEST_OFFSET_B = 0x9e3779b9;
const DIGEST_PRIME = 0x01000193;

function fnvUpdate(bytes: Uint8Array, state: number): number {
  let h = state;
  for (let i = 0; i < bytes.length; i += 1) {
    h = Math.imul(h ^ bytes[i]!, DIGEST_PRIME);
  }
  return h >>> 0;
}

/**
 * A stable 64-bit digest of every column of a cell, as 16 hex digits. Two lanes of FNV-1a run over
 * the same bytes with different offsets. The digest reads the bytes, so it is the same on every run.
 */
export function cellDetailDigest(detail: CellDetail): string {
  const columns: readonly ArrayBufferView[] = [
    detail.centreX, detail.centreY, detail.centreZ,
    detail.sizeWidth, detail.sizeHeight, detail.sizeDepth,
    detail.yawRad, detail.rank,
    detail.kind, detail.shade, detail.districtIndex,
    detail.hostBuildingId, detail.hostMassIndex, detail.rowSeed,
  ];
  let a = DIGEST_OFFSET_A;
  let b = DIGEST_OFFSET_B;
  const rowBytes = new Uint8Array(new Uint32Array([detail.rowCount]).buffer);
  a = fnvUpdate(rowBytes, a);
  b = fnvUpdate(rowBytes, b);
  for (const column of columns) {
    const bytes = new Uint8Array(column.buffer, column.byteOffset, column.byteLength);
    a = fnvUpdate(bytes, a);
    b = fnvUpdate(bytes, b);
  }
  return a.toString(16).padStart(8, '0') + b.toString(16).padStart(8, '0');
}
