/**
 * @file arteryLayout.ts — far-field flier streams: where the arteries run, how high each ribbon
 * flies, and which car flies where.
 *
 * This is presentation data. It is not part of the simulation, and no simulation module reads it.
 * The streams are decoration for the distance. The player never meets one of these cars: the render
 * fades every car inside 60 m of the camera to zero (T15c: 30 to 60 m; see render/arteryStreams.ts).
 *
 * Rules, all deterministic in (seed):
 *   1. An artery is a straight run along one street line. Street lines are the macro cell boundaries,
 *      every 640 m, so the line coordinate is a multiple of 640 m.
 *   2. For each of the six districts, the core is the district cell nearest to the centre of mass of
 *      its cells. The district takes the two x-lines and the two z-lines nearest the core. A line is
 *      a candidate when the district holds a run of at least 1000 m on it, within 1000 m of the core,
 *      clear of the avenue canyon.
 *   3. Four city lines (x = ±3200 m and z = ±3200 m) cross the whole urban grid.
 *   4. A line is cut where it passes closer than 700 m to the avenue canyon route. Pieces under 300 m
 *      are dropped. These cuts give the 29 candidate arteries.
 *   5. Each artery has two levels and a ribbon on each level. The street level flies 70 m above the
 *      district deck. The sky level flies above the roofs (rule 7). The sky level has three layers: the
 *      upper layer 30 m above the lower, and the third layer 60 m above the upper.
 *   6. A ribbon has six lanes at −45, −31, −17, +17, +31 and +45 m from the centre line. A street ribbon
 *      carries both directions: the −N lanes fly −1 and the +N lanes fly +1, so the inner lanes are 34 m
 *      apart. A sky layer is one-way: all its six lanes fly one sign. The lower and the third layers fly
 *      −1, and the upper layer flies +1. A ribbon profile is blocked at a sample when any of its six lanes
 *      has a gap of less than 20 m to a solid, or when any of its six lanes is closer than 700 m to the
 *      avenue canyon. The lift search and the envelope rules keep a blocked profile in the air where a
 *      height works. Where none works, the alpha falls to 0, and it ramps back over 120 m.
 *   7. The sky base height is the 90th percentile of the roof heights within 120 m of the artery, over
 *      a 800 m window along the artery, plus 80 m. It is held between the deck plus 260 m and the deck
 *      plus 1100 m. A slope limit of 3 m per 10 m carries it along the artery.
 *   8. The kept arteries are chosen by usable length (the mean of the three sky layers, alpha above 0.5)
 *      and by centrality to a district. The best two of each district are kept, and the four city lines.
 *      The total sky usable length must lie between 80 km and 120 km.
 *   9. The car table holds 120,000 cars. Each artery gets cars in proportion to its usable length. 15 %
 *      of the cars fly on the street level. The sky cars split 40 % lower, 40 % upper and 20 % third.
 *      A lane is one profile and one lateral lane. The cars of a lane sit on a jittered grid along the
 *      artery, so two neighbours are at least 14 m apart at the start. The cars of a lane share one speed,
 *      so the row keeps its gaps. The rows are sorted by a key. The eighths of a lane take turns, so every
 *      prefix takes the same count from each eighth, and inside an eighth the van der Corput order spreads
 *      the cars. A prefix is never a block from the start of a lane.
 *
 * Units: metres, seconds. Coordinates are world (x, z). Heights are world y.
 */
import { SKYRIVER_DISTRICT_ARCHETYPES, deriveCityDistrictField, queryDistrictFieldAt, type SkyriverCityDistrictField } from './districtField';
import { deriveBlockBoxes, deriveCitySolidQuery, deriveCitySolids } from './solids';
import type { SkyriverSolidComponent, SkyriverSolidQuery } from './solidQuery';
import { URBAN_GRID_HALF_EXTENT_M, URBAN_MACRO_CELL_M, tourChasmDistanceM } from './urbanGrid';
import { computeSha256HexBytes } from '../render/citySnapshotCodec';
import { ARTERY_JUNCTION_SEAL } from './arteryJunctionSeal';

/** Profile sample spacing, metres. */
export const ARTERY_SAMPLE_M = 10;
/**
 * Lateral offsets of the six lanes of a ribbon, metres, from −45 to +45. A car stores its lane as an
 * index into this list. A street car uses the sign of its lane as its direction.
 */
export const ARTERY_RIBBON_LATERALS_M: readonly number[] = Object.freeze([-45, -31, -17, 17, 31, 45]);
/** Lanes of one street ribbon. The largest lane count of any profile kind. */
export const ARTERY_LANE_COUNT = ARTERY_RIBBON_LATERALS_M.length;
/**
 * T15c. Lateral offsets of the five lanes of one sky bundle, metres. Neighbour lanes are 14 m apart. Each
 * sky layer is one bundle, so one sky layer reads as one band of light.
 */
export const ARTERY_SKY_LANE_LATERALS_M: readonly number[] = Object.freeze([-28, -14, 0, 14, 28]);
/** T15c. Height step between neighbour lanes of one sky bundle, metres. Lane k flies k × step above its layer base. */
export const ARTERY_SKY_LANE_STEP_M = 2.5;
/** T15c. Speed classes of a sky bundle. Lane k is in class floor(3k / lanes). Upper lanes are faster. */
export const ARTERY_SPEED_CLASS_COUNT = 3;
/** T15c. Smallest height distance between the layers of two different arteries at a crossing, metres. */
export const ARTERY_JUNCTION_MIN_M = 25;
/** T15c. Iteration limit of the junction pass. A failure here is an error, never a silent result. */
const ARTERY_JUNCTION_MAX_ITER = 200;
/** Height of the upper sky layer above the lower, metres. */
export const ARTERY_SKY_LAYER_STEP_M = 30;
/** Height of the third sky layer above the upper, metres. */
export const ARTERY_SKY_TOP_STEP_M = 60;
/** Street level base height above the district deck, metres. */
export const ARTERY_STREET_BASE_ALT_M = 70;
/** Sky base: roof percentile plus this many metres. */
export const ARTERY_SKY_ROOF_ALT_M = 80;
/** Sky base: lowest and highest height above the deck, metres. */
export const ARTERY_SKY_MIN_M = 260;
export const ARTERY_SKY_MAX_M = 1100;
/** Sky base: window along the artery for the roof percentile, metres. */
export const ARTERY_ROOF_WINDOW_M = 800;
/** Sky base: a building counts when it lies within this distance of the artery, metres. */
export const ARTERY_ROOF_RADIUS_M = 120;
/** Sky base: roof percentile. */
export const ARTERY_ROOF_QUANTILE = 0.9;
/** Sky base: slope limit, metres per metre (3 m per 10 m). */
export const ARTERY_SKY_SLOPE = 0.3;
/** Clearance a ribbon point needs to every solid, metres. */
export const ARTERY_GAP_NEED_M = 20;
/** Largest lift over an obstacle, metres. */
export const ARTERY_LIFT_MAX_M = 400;
/** Step of the lift search, metres. */
export const ARTERY_LIFT_STEP_M = 10;
/** Slope limit of the height envelope, metres per metre. 0.38 keeps every 10 m step under 4 m. */
export const ARTERY_RAMP_SLOPE = 0.38;
/** Alpha ramp length from a blocked sample, metres. */
export const ARTERY_ALPHA_RAMP_M = 120;
/** Usable length: alpha above this value. */
export const ARTERY_USABLE_ALPHA = 0.5;
/** Minimum distance of any ribbon lane from the avenue canyon route, metres. */
export const ARTERY_CANYON_CLEAR_M = 700;
/** Shortest artery kept, metres. */
export const ARTERY_MIN_LENGTH_M = 300;
/** Shortest district run that counts as a candidate, metres. */
export const ARTERY_DISTRICT_MIN_RUN_M = 1000;
/** A candidate line must pass within this distance of the district core, metres. */
export const ARTERY_DISTRICT_NEAR_M = 1000;
/** A city line sits at this many macro cells from the origin (±5 cells = ±3200 m). */
export const ARTERY_CITY_LINE_CELLS = 5;
/** Arteries kept per district. */
export const ARTERY_KEEP_PER_DISTRICT = 2;
/** The total sky usable length must lie in this range, km. */
export const ARTERY_USABLE_MIN_KM = 80;
export const ARTERY_USABLE_MAX_KM = 120;
/** Cars in the car table. This is the largest step. Each step uses a prefix of it. */
export const ARTERY_CAR_TOTAL = 120000;
/** Share of the cars on the street level. The sky level takes the rest, split by the three shares below. */
export const ARTERY_STREET_CAR_SHARE = 0.15;
/** Shares of the sky cars on the lower, upper and third layers. They sum to 1. */
export const ARTERY_SKY_LOWER_SHARE = 0.4;
export const ARTERY_SKY_UPPER_SHARE = 0.4;
export const ARTERY_SKY_TOP_SHARE = 0.2;
/** Smallest distance between two neighbours of one lane at the start, metres. */
export const ARTERY_LANE_SPACING_MIN_M = 14;
/**
 * Grid jitter of a lane. A car is shifted from its grid slot by at most this share of (spacing − minimum)
 * / 2. At 0.8, the neighbours stay at least the minimum apart.
 */
export const ARTERY_GRID_JITTER_SHARE = 0.8;
/** Base car speed on the sky level and on the street level, metres per second. */
export const ARTERY_SKY_SPEED_MS = 70;
export const ARTERY_STREET_SPEED_MS = 45;
/** Speed factor range around the base speed. */
export const ARTERY_SPEED_FACTOR_MIN = 0.85;
export const ARTERY_SPEED_FACTOR_MAX = 1.15;
/** Largest lateral and vertical car jitter, metres. */
export const ARTERY_JITTER_M = 3;
/** Length of the alpha fade at each artery end, metres. T15f: 400 m (was 150 m). A layer climbs at an artery end. */
export const ARTERY_END_FADE_M = 400;

/**
 * T15f. Weight of a car at distance p along an artery of length lengthM. It is 0 at either end, rises smoothly,
 * and is 1 at ARTERY_END_FADE_M or more from both ends. It uses the distance from the nearer end, so it never falls
 * as that distance grows. The vertex stage uses the same formula (GLSL smoothstep of min(p, lengthM - p)).
 */
export function arteryEndWeight(p: number, lengthM: number): number {
  const nearer = Math.min(p, lengthM - p);
  const t = Math.min(1, Math.max(0, nearer / ARTERY_END_FADE_M));
  return t * t * (3 - 2 * t);
}
/** T15c. A car is invisible at the first distance and fully drawn at the second, metres from the camera. */
export const ARTERY_NEAR_FADE_M: readonly [number, number] = Object.freeze([30, 60]);
/** Car seed below this value is an amber head light. Seeds below the second value are cyan. */
/**
 * T15c. Beacon classes by seed. Seeds below the first value carry an amber beacon, seeds below the second a
 * cyan beacon: 9.5 % of the cars carry a blinking beacon. The rest carry white or red lights only.
 */
export const ARTERY_AMBER_SEED_MAX = 0.065;
export const ARTERY_CYAN_SEED_MAX = 0.095;

/**
 * Profile kinds. Each artery has one profile of each kind, in this order. The lower and the third sky
 * layers fly −1. The upper sky layer flies +1. The street level has both directions.
 */
export const ARTERY_PROFILE_STREET = 0;
export const ARTERY_PROFILE_SKY_LOW = 1;
export const ARTERY_PROFILE_SKY_HIGH = 2;
export const ARTERY_PROFILE_SKY_TOP = 3;
export const ARTERY_PROFILE_COUNT = 4;
/** Lanes of one artery: one group per profile kind and lateral lane. */
const ARTERY_GROUP_COUNT = ARTERY_PROFILE_COUNT * ARTERY_LANE_COUNT;

/** Profile samples per line along the whole city line grid: index i maps to coordinate i * 10 m. */
const LINE_HALF_SAMPLES = URBAN_GRID_HALF_EXTENT_M / ARTERY_SAMPLE_M;
const LINE_HALF_CELLS = URBAN_GRID_HALF_EXTENT_M / URBAN_MACRO_CELL_M;
const LINE_STEP_COUNT = 2 * LINE_HALF_SAMPLES + 1;
/** Roof index bucket size, metres. */
const ROOF_BUCKET_M = 256;

/** One level of one artery: the height and alpha along the artery, for all six lanes at once. */
export interface ArteryProfile {
  /** ARTERY_PROFILE_STREET, ARTERY_PROFILE_SKY_LOW or ARTERY_PROFILE_SKY_HIGH. */
  readonly kind: number;
  /** Base height before the clearance lift, world y, metres. */
  readonly baseM: Float64Array;
  /** Ribbon height in world y, metres. */
  readonly heightM: Float64Array;
  /** Alpha, 0 to 1. Zero where no clear ribbon exists. */
  readonly alpha: Float64Array;
  /** Length where alpha is above ARTERY_USABLE_ALPHA, metres. */
  readonly usableM: number;
}

export interface Artery {
  readonly index: number;
  /** 'x': a line at constant x that runs along z. 'z': a line at constant z that runs along x. */
  readonly axis: 'x' | 'z';
  /** The constant coordinate of the line, metres. A multiple of 640. */
  readonly lineM: number;
  /** Start point, world x and z, metres. The artery runs from here along its direction. */
  readonly startX: number;
  readonly startZ: number;
  /** Unit direction of the artery, world x and z. Direction +1 flies along it. */
  readonly dirX: number;
  readonly dirZ: number;
  /** Length, metres. A multiple of 10. */
  readonly lengthM: number;
  /** Index of the last profile sample. Samples run 0 .. lastSample, one per 10 m. */
  readonly lastSample: number;
  /** True when the artery lies on a city line. */
  readonly city: boolean;
  /** Index of each district whose kept run lies on this artery. */
  readonly districtIndices: readonly number[];
  /** Deck height per sample, world y. */
  readonly deckM: Float64Array;
  /** 90th percentile roof height per sample, world y. Zero is never used: no building gives the deck. */
  readonly roofP90M: Float64Array;
  /** Sky base height per sample, world y, before the clearance lift. */
  readonly skyBaseM: Float64Array;
  /** Sky usable length: the mean of the three sky layers, metres. This is the length the layout counts. */
  readonly usableM: number;
  /** Street level usable length, metres. */
  readonly streetUsableM: number;
  /** Cars assigned to this artery. */
  readonly carCount: number;
  /** The four profiles: street, sky low, sky high, sky top. Indexed by the ARTERY_PROFILE_* constants. */
  readonly profiles: readonly [ArteryProfile, ArteryProfile, ArteryProfile, ArteryProfile];
}

/** The car table. Row k is the k-th car in prefix order. Columns are flat arrays. */
export interface ArteryCars {
  readonly count: number;
  /** Artery index. */
  readonly artery: Uint16Array;
  /** Profile kind: one of the ARTERY_PROFILE_* constants. */
  readonly profile: Uint8Array;
  /** Flight sign: +1 forward along the artery, -1 back. Fixed per sky layer. On the street, the sign of the lane. */
  readonly direction: Int8Array;
  /** Lateral lane: an index into ARTERY_RIBBON_LATERALS_M, 0 to 5. */
  readonly lane: Uint8Array;
  /** Start along the artery, metres, in [0, length). Cars of one lane sit on a grid. */
  readonly startM: Float64Array;
  /** Speed, metres per second. Every car of one lane has the same speed. */
  readonly speedMs: Float64Array;
  /** Appearance seed, 0 to 1. Seeds below ARTERY_AMBER_SEED_MAX are amber, below ARTERY_CYAN_SEED_MAX cyan. */
  readonly seed: Float64Array;
  readonly jitterLateralM: Float64Array;
  readonly jitterVerticalM: Float64Array;
}

export interface ArteryDistrictCore {
  readonly archetypeIndex: number;
  /** Core: the district cell centre nearest to the centre of mass. World x and z, metres. */
  readonly x: number;
  readonly z: number;
  /** Centre of mass of the district cells, metres. It can fall outside the district when the district has parts apart. */
  readonly centroidX: number;
  readonly centroidZ: number;
}

export interface ArteryLayout {
  readonly seed: number;
  readonly arteries: readonly Artery[];
  readonly cars: ArteryCars;
  readonly cores: readonly ArteryDistrictCore[];
  /** Number of candidate arteries before the selection (29 at seed 424242). */
  readonly candidateCount: number;
  /** Sum of kept artery lengths, metres. */
  readonly totalLengthM: number;
  /** Sum of kept sky usable lengths, metres. This is the total the 80 to 120 km rule checks. */
  readonly totalUsableM: number;
  /** Sum of kept street usable lengths, metres. */
  readonly totalStreetUsableM: number;
}

/** A named error for a broken rule. The message holds the rule name and the context. */
export class ArteryLayoutError extends Error {
  constructor(rule: string) {
    super(rule);
    this.name = 'ArteryLayoutError';
  }
}

function fail(rule: string): never {
  throw new ArteryLayoutError(rule);
}

/** Deterministic hash in [0, 1). Pure in its four integers. */
function unitHash(seed: number, artery: number, ordinal: number, salt: number): number {
  let h = Math.imul(seed ^ 0x9e3779b9, 0x85ebca6b);
  h = Math.imul(h ^ artery, 0xc2b2ae35);
  h = Math.imul(h ^ ordinal, 0x27d4eb2f);
  h = Math.imul(h ^ salt, 0x165667b1);
  h ^= h >>> 15;
  h = Math.imul(h, 0x2c1b3c6d);
  h ^= h >>> 12;
  h = Math.imul(h, 0x297a2d39);
  h ^= h >>> 15;
  return (h >>> 0) / 4294967296;
}

/** T15c. Lateral lanes of one profile kind, metres: six on the street, five in each sky bundle. */
export function arteryLaneLateralsM(kind: number): readonly number[] {
  if (kind === ARTERY_PROFILE_STREET) return ARTERY_RIBBON_LATERALS_M;
  if (kind === ARTERY_PROFILE_SKY_LOW || kind === ARTERY_PROFILE_SKY_HIGH || kind === ARTERY_PROFILE_SKY_TOP) {
    return ARTERY_SKY_LANE_LATERALS_M;
  }
  return fail(`ARTERY_PROFILE_KIND:${String(kind)}`);
}

/** T15c. Height of one lane above its profile base, metres. The street lanes share one height. */
export function arteryLaneHeightM(kind: number, lane: number): number {
  const count = arteryLaneLateralsM(kind).length;
  if (!Number.isInteger(lane) || lane < 0 || lane >= count) fail(`ARTERY_LANE_INDEX:${String(kind)}:${String(lane)}`);
  return kind === ARTERY_PROFILE_STREET ? 0 : lane * ARTERY_SKY_LANE_STEP_M;
}

/** Lateral offset of a car lane from the artery centre line, metres. */
export function arteryCarLateralM(kind: number, lane: number): number {
  const laterals = arteryLaneLateralsM(kind);
  if (!Number.isInteger(lane) || lane < 0 || lane >= laterals.length) fail(`ARTERY_LANE_INDEX:${String(kind)}:${String(lane)}`);
  return laterals[lane]!;
}

/** Flight sign of a sky layer: the upper layer flies +1, the lower and the third layers −1. */
export function arteryLayerFlight(kind: number): 1 | -1 {
  if (kind === ARTERY_PROFILE_SKY_HIGH) return 1;
  if (kind === ARTERY_PROFILE_SKY_LOW || kind === ARTERY_PROFILE_SKY_TOP) return -1;
  return fail(`ARTERY_LAYER_FLIGHT_NOT_SKY:${String(kind)}`);
}

/** Share of all cars on one profile kind. The sky kinds take the sky share split by layer. */
export function arteryLevelCarShare(kind: number): number {
  const sky = 1 - ARTERY_STREET_CAR_SHARE;
  switch (kind) {
    case ARTERY_PROFILE_STREET: return ARTERY_STREET_CAR_SHARE;
    case ARTERY_PROFILE_SKY_LOW: return sky * ARTERY_SKY_LOWER_SHARE;
    case ARTERY_PROFILE_SKY_HIGH: return sky * ARTERY_SKY_UPPER_SHARE;
    case ARTERY_PROFILE_SKY_TOP: return sky * ARTERY_SKY_TOP_SHARE;
    default: return fail(`ARTERY_PROFILE_KIND:${String(kind)}`);
  }
}

interface LineSpec {
  readonly axis: 'x' | 'z';
  /** Macro index m: the line coordinate is m * 640 m. */
  readonly m: number;
}

interface LineScan {
  readonly spec: LineSpec;
  /** Index i maps to along-line coordinate i * 10 m. */
  readonly clear: Uint8Array;
  readonly archetype: Int8Array;
}

/** A district candidate: one contiguous index run on one line. */
interface DistrictRun {
  readonly district: number;
  readonly first: number;
  readonly last: number;
}

/** Geometry of one candidate artery before its profiles are built. */
interface ArteryGeometry {
  readonly axis: 'x' | 'z';
  readonly lineM: number;
  readonly startX: number;
  readonly startZ: number;
  readonly dirX: number;
  readonly dirZ: number;
  readonly lengthM: number;
  readonly lastSample: number;
  readonly city: boolean;
  readonly districtIndices: readonly number[];
}

function pointAt(spec: LineSpec, i: number): { x: number; z: number } {
  const along = i * ARTERY_SAMPLE_M;
  const across = spec.m * URBAN_MACRO_CELL_M;
  return spec.axis === 'x' ? { x: across, z: along } : { x: along, z: across };
}

function scanLine(spec: LineSpec, field: SkyriverCityDistrictField): LineScan {
  const clear = new Uint8Array(LINE_STEP_COUNT);
  const archetype = new Int8Array(LINE_STEP_COUNT);
  for (let k = 0; k < LINE_STEP_COUNT; k += 1) {
    const i = k - LINE_HALF_SAMPLES;
    const p = pointAt(spec, i);
    clear[k] = tourChasmDistanceM(p.x, p.z) >= ARTERY_CANYON_CLEAR_M ? 1 : 0;
    archetype[k] = queryDistrictFieldAt(field, p.x, p.z).archetypeIndex;
  }
  return { spec, clear, archetype };
}

/**
 * The core of each district. The centre of mass of its macro cell centres is the first step. The
 * core is the district cell centre nearest to that point, so a district with parts apart still has
 * a core on the district.
 */
function districtCores(field: SkyriverCityDistrictField): ArteryDistrictCore[] {
  const count = SKYRIVER_DISTRICT_ARCHETYPES.length;
  const sumX = new Float64Array(count);
  const sumZ = new Float64Array(count);
  const cells = new Uint32Array(count);
  const members: Array<Array<{ x: number; z: number }>> = SKYRIVER_DISTRICT_ARCHETYPES.map(() => []);
  for (let ix = -LINE_HALF_CELLS; ix < LINE_HALF_CELLS; ix += 1) {
    for (let iz = -LINE_HALF_CELLS; iz < LINE_HALF_CELLS; iz += 1) {
      const x = (ix + 0.5) * URBAN_MACRO_CELL_M;
      const z = (iz + 0.5) * URBAN_MACRO_CELL_M;
      const k = queryDistrictFieldAt(field, x, z).archetypeIndex;
      sumX[k] = sumX[k]! + x;
      sumZ[k] = sumZ[k]! + z;
      cells[k] = cells[k]! + 1;
      members[k]!.push({ x, z });
    }
  }
  return SKYRIVER_DISTRICT_ARCHETYPES.map((archetype) => {
    const k = archetype.index;
    if (cells[k] === 0) fail(`ARTERY_DISTRICT_HAS_NO_CELLS:${archetype.id}`);
    const cx = sumX[k]! / cells[k]!;
    const cz = sumZ[k]! / cells[k]!;
    let best = members[k]![0]!;
    let bestD = Infinity;
    for (const cell of members[k]!) {
      const d = Math.hypot(cell.x - cx, cell.z - cz);
      if (d < bestD) {
        bestD = d;
        best = cell;
      }
    }
    return Object.freeze({ archetypeIndex: k, x: best.x, z: best.z, centroidX: cx, centroidZ: cz });
  });
}

/**
 * The run of one district on one line, around the point nearest the core. The run holds while the
 * district stays the same and the line stays clear of the canyon. Returns null when there is none,
 * or when the run is shorter than the candidate floor.
 */
function districtRunOn(scan: LineScan, district: number, along: number): DistrictRun | null {
  let best = -1;
  let bestDistance = Infinity;
  for (let k = 0; k < LINE_STEP_COUNT; k += 1) {
    if (scan.archetype[k] !== district || scan.clear[k] !== 1) continue;
    const distance = Math.abs(k - LINE_HALF_SAMPLES - along / ARTERY_SAMPLE_M);
    if (distance < bestDistance) {
      bestDistance = distance;
      best = k;
    }
  }
  if (best < 0) return null;
  if (bestDistance * ARTERY_SAMPLE_M > ARTERY_DISTRICT_NEAR_M) return null;
  const holds = (k: number): boolean => scan.archetype[k] === district && scan.clear[k] === 1;
  let first = best;
  while (first > 0 && holds(first - 1)) first -= 1;
  let last = best;
  while (last < LINE_STEP_COUNT - 1 && holds(last + 1)) last += 1;
  if ((last - first) * ARTERY_SAMPLE_M < ARTERY_DISTRICT_MIN_RUN_M) return null;
  return { district, first, last };
}

/** Lines of one axis, nearest to the core first. Ties go to the smaller macro index. */
function candidateLines(axis: 'x' | 'z', coordinateM: number): LineSpec[] {
  const lines: LineSpec[] = [];
  for (let m = -LINE_HALF_CELLS; m <= LINE_HALF_CELLS; m += 1) lines.push({ axis, m });
  lines.sort((a, b) => {
    const da = Math.abs(a.m * URBAN_MACRO_CELL_M - coordinateM);
    const db = Math.abs(b.m * URBAN_MACRO_CELL_M - coordinateM);
    return da !== db ? da - db : a.m - b.m;
  });
  return lines;
}

interface LinePieces {
  readonly spec: LineSpec;
  readonly mask: Uint8Array;
  readonly districts: Set<number>;
}

/** Chooses the district runs. Two lines per axis per district, nearest first. */
function chooseDistrictRuns(
  cores: readonly ArteryDistrictCore[],
  field: SkyriverCityDistrictField,
  scans: Map<string, LineScan>,
): Array<{ spec: LineSpec; run: DistrictRun }> {
  const picked: Array<{ spec: LineSpec; run: DistrictRun }> = [];
  const scanOf = (spec: LineSpec): LineScan => {
    const key = `${spec.axis}:${spec.m}`;
    const cached = scans.get(key);
    if (cached !== undefined) return cached;
    const scan = scanLine(spec, field);
    scans.set(key, scan);
    return scan;
  };
  for (const core of cores) {
    for (const axis of ['x', 'z'] as const) {
      const coordinate = axis === 'x' ? core.x : core.z;
      const along = axis === 'x' ? core.z : core.x;
      let accepted = 0;
      for (const spec of candidateLines(axis, coordinate)) {
        if (accepted >= 2) break;
        const run = districtRunOn(scanOf(spec), core.archetypeIndex, along);
        if (run === null) continue;
        picked.push({ spec, run });
        accepted += 1;
      }
      if (accepted < 2) fail(`ARTERY_DISTRICT_TWO_LINES:${core.archetypeIndex}:${axis}`);
    }
  }
  return picked;
}

/** The four city lines: x = ±5 cells and z = ±5 cells. Each crosses the whole grid. */
function cityLines(): LineSpec[] {
  const m = ARTERY_CITY_LINE_CELLS;
  return [
    { axis: 'x', m: -m },
    { axis: 'x', m },
    { axis: 'z', m: -m },
    { axis: 'z', m },
  ];
}

/** The candidate arteries from the kept runs, one per piece of each line. Geometry only. */
function buildArteryGeometry(
  picked: ReadonlyArray<{ spec: LineSpec; run: DistrictRun }>,
  scans: Map<string, LineScan>,
  field: SkyriverCityDistrictField,
): ArteryGeometry[] {
  const byLine = new Map<string, LinePieces>();
  const linePieces = (spec: LineSpec): LinePieces => {
    const key = `${spec.axis}:${spec.m}`;
    const found = byLine.get(key);
    if (found !== undefined) return found;
    const created: LinePieces = { spec, mask: new Uint8Array(LINE_STEP_COUNT), districts: new Set<number>() };
    byLine.set(key, created);
    return created;
  };
  for (const { spec, run } of picked) {
    const pieces = linePieces(spec);
    for (let k = run.first; k <= run.last; k += 1) pieces.mask[k] = 1;
    pieces.districts.add(run.district);
  }
  const cityKeys = new Set(cityLines().map((spec) => `${spec.axis}:${spec.m}`));
  for (const spec of cityLines()) {
    const pieces = linePieces(spec);
    const scan = scans.get(`${spec.axis}:${spec.m}`) ?? scanLine(spec, field);
    for (let k = 0; k < LINE_STEP_COUNT; k += 1) {
      if (scan.clear[k] === 1) pieces.mask[k] = 1;
    }
  }
  const lines = [...byLine.values()].sort((a, b) => {
    if (a.spec.axis !== b.spec.axis) return a.spec.axis === 'x' ? -1 : 1;
    return a.spec.m - b.spec.m;
  });
  const arteries: ArteryGeometry[] = [];
  for (const line of lines) {
    let k = 0;
    while (k < LINE_STEP_COUNT) {
      if (line.mask[k] !== 1) {
        k += 1;
        continue;
      }
      const first = k;
      while (k < LINE_STEP_COUNT && line.mask[k] === 1) k += 1;
      const last = k - 1;
      const lengthM = (last - first) * ARTERY_SAMPLE_M;
      if (lengthM < ARTERY_MIN_LENGTH_M) continue;
      const along0 = (first - LINE_HALF_SAMPLES) * ARTERY_SAMPLE_M;
      const across = line.spec.m * URBAN_MACRO_CELL_M;
      const startX = line.spec.axis === 'x' ? across : along0;
      const startZ = line.spec.axis === 'x' ? along0 : across;
      const dirX = line.spec.axis === 'x' ? 0 : 1;
      const dirZ = line.spec.axis === 'x' ? 1 : 0;
      arteries.push(Object.freeze({
        axis: line.spec.axis,
        lineM: across,
        startX,
        startZ,
        dirX,
        dirZ,
        lengthM,
        lastSample: Math.round(lengthM / ARTERY_SAMPLE_M),
        city: cityKeys.has(`${line.spec.axis}:${line.spec.m}`),
        districtIndices: Object.freeze([...line.districts].sort((a, b) => a - b)),
      }));
    }
  }
  return arteries;
}

// ---- roofs and the sky base -----------------------------------------------------------------

/** Buckets of the solid components by their world footprint. Broad phase only. */
interface RoofIndex {
  readonly components: readonly SkyriverSolidComponent[];
  readonly buckets: ReadonlyMap<number, readonly number[]>;
}

function bucketKey(cx: number, cz: number): number {
  return (cx + 8192) * 16384 + (cz + 8192);
}

function buildRoofIndex(components: readonly SkyriverSolidComponent[]): RoofIndex {
  const buckets = new Map<number, number[]>();
  components.forEach((c, id) => {
    const cx0 = Math.floor(c.minX / ROOF_BUCKET_M);
    const cx1 = Math.floor(c.maxX / ROOF_BUCKET_M);
    const cz0 = Math.floor(c.minZ / ROOF_BUCKET_M);
    const cz1 = Math.floor(c.maxZ / ROOF_BUCKET_M);
    for (let cx = cx0; cx <= cx1; cx += 1) {
      for (let cz = cz0; cz <= cz1; cz += 1) {
        const key = bucketKey(cx, cz);
        const list = buckets.get(key);
        if (list === undefined) buckets.set(key, [id]);
        else list.push(id);
      }
    }
  });
  return { components, buckets };
}

/** Components whose footprint lies within `radius` of (x, z). Each id appears once. */
function roofsNear(index: RoofIndex, x: number, z: number, radius: number): number[] {
  const found = new Set<number>();
  const cx0 = Math.floor((x - radius) / ROOF_BUCKET_M);
  const cx1 = Math.floor((x + radius) / ROOF_BUCKET_M);
  const cz0 = Math.floor((z - radius) / ROOF_BUCKET_M);
  const cz1 = Math.floor((z + radius) / ROOF_BUCKET_M);
  for (let cx = cx0; cx <= cx1; cx += 1) {
    for (let cz = cz0; cz <= cz1; cz += 1) {
      for (const id of index.buckets.get(bucketKey(cx, cz)) ?? []) {
        const c = index.components[id]!;
        const dx = Math.max(0, c.minX - x, x - c.maxX);
        const dz = Math.max(0, c.minZ - z, z - c.maxZ);
        if (Math.hypot(dx, dz) <= radius) found.add(id);
      }
    }
  }
  return [...found];
}

/** Nearest-rank quantile of a non-empty array. The array is sorted in place. */
function nearestRank(values: number[], quantile: number): number {
  values.sort((a, b) => a - b);
  const rank = Math.ceil(quantile * values.length) - 1;
  return values[Math.min(values.length - 1, Math.max(0, rank))]!;
}

/** Deck height per sample and the 90th percentile roof height per sample, world y. */
interface SkyInputs {
  readonly deckM: Float64Array;
  readonly roofP90M: Float64Array;
  /** Sky base, world y, after the envelope. Before the clearance lift. */
  readonly skyBaseM: Float64Array;
}

/**
 * The sky base of one artery. The target at each sample is the roof percentile plus 80 m, held
 * between the deck plus 260 m and the deck plus 1100 m. The envelope is the largest cone of slope
 * 3 m per sample under all targets, so the base never falls below its target and never changes by
 * more than 3 m per sample.
 */
function skyInputs(geom: ArteryGeometry, field: SkyriverCityDistrictField, roofs: RoofIndex): SkyInputs {
  const count = geom.lastSample + 1;
  const deckM = new Float64Array(count);
  const nearIds: number[][] = [];
  for (let i = 0; i < count; i += 1) {
    const s = i * ARTERY_SAMPLE_M;
    const x = geom.startX + geom.dirX * s;
    const z = geom.startZ + geom.dirZ * s;
    deckM[i] = queryDistrictFieldAt(field, x, z).archetype.kit.ground.groundDeckY;
    nearIds.push(roofsNear(roofs, x, z, ARTERY_ROOF_RADIUS_M));
  }
  const halfWindow = Math.round(ARTERY_ROOF_WINDOW_M / 2 / ARTERY_SAMPLE_M);
  const stamp = new Int32Array(roofs.components.length);
  const roofP90M = new Float64Array(count);
  const target = new Float64Array(count);
  let token = 0;
  for (let i = 0; i < count; i += 1) {
    token += 1;
    const roofs80: number[] = [];
    for (let j = Math.max(0, i - halfWindow); j <= Math.min(count - 1, i + halfWindow); j += 1) {
      for (const id of nearIds[j]!) {
        if (stamp[id] === token) continue;
        stamp[id] = token;
        roofs80.push(roofs.components[id]!.maxY);
      }
    }
    const deck = deckM[i]!;
    const p90 = roofs80.length > 0 ? nearestRank(roofs80, ARTERY_ROOF_QUANTILE) : deck;
    roofP90M[i] = p90;
    target[i] = Math.min(deck + ARTERY_SKY_MAX_M, Math.max(deck + ARTERY_SKY_MIN_M, p90 + ARTERY_SKY_ROOF_ALT_M));
  }
  const step = ARTERY_SKY_SLOPE * ARTERY_SAMPLE_M;
  const skyBaseM = Float64Array.from(target);
  for (let i = 1; i < count; i += 1) skyBaseM[i] = Math.max(skyBaseM[i]!, skyBaseM[i - 1]! - step);
  for (let i = count - 2; i >= 0; i -= 1) skyBaseM[i] = Math.max(skyBaseM[i]!, skyBaseM[i + 1]! - step);
  for (let i = 1; i < count; i += 1) skyBaseM[i] = Math.max(skyBaseM[i]!, skyBaseM[i - 1]! - step);
  return { deckM, roofP90M, skyBaseM };
}

// ---- ribbon profiles ------------------------------------------------------------------------

/** Centre line point of an artery at sample i. */
function centreAt(geom: ArteryGeometry, i: number): { x: number; z: number } {
  const s = i * ARTERY_SAMPLE_M;
  return { x: geom.startX + geom.dirX * s, z: geom.startZ + geom.dirZ * s };
}

/**
 * The smallest gap from any of the six lanes to a solid, at height y. Stops early once a lane is
 * below the need, because the rules only compare with the need.
 */
function ribbonGap(solids: SkyriverSolidQuery, geom: ArteryGeometry, i: number, y: number, kind: number): number {
  const c = centreAt(geom, i);
  const nx = -geom.dirZ;
  const nz = geom.dirX;
  const laterals = arteryLaneLateralsM(kind);
  let gap = Infinity;
  for (let lane = 0; lane < laterals.length; lane += 1) {
    const lateral = laterals[lane]!;
    // T15c. Each lane flies at its own height above the base: the bundle of a sky layer is checked lane by lane.
    const g = solids.gap(c.x + nx * lateral, y + arteryLaneHeightM(kind, lane), c.z + nz * lateral);
    if (g < gap) gap = g;
    if (gap < ARTERY_GAP_NEED_M) return gap;
  }
  return gap;
}

/** True when all lanes of the kind at sample i are at least the canyon distance away. */
function ribbonCanyonClear(geom: ArteryGeometry, i: number, kind: number): boolean {
  const c = centreAt(geom, i);
  const nx = -geom.dirZ;
  const nz = geom.dirX;
  for (const lateral of arteryLaneLateralsM(kind)) {
    if (tourChasmDistanceM(c.x + nx * lateral, c.z + nz * lateral) < ARTERY_CANYON_CLEAR_M) return false;
  }
  return true;
}

/** Coarse step of the lift search, metres. The fine step is ARTERY_LIFT_STEP_M. */
const ARTERY_LIFT_COARSE_M = 40;

/**
 * The lift at sample i, metres, or 0 when no lift up to the largest works. The search starts at the
 * last lift. A clear start walks down, and an unclear start walks up. The walk uses the coarse step
 * first and the fine step last, so each sample costs a handful of gap queries.
 */
function searchLift(solids: SkyriverSolidQuery, geom: ArteryGeometry, i: number, base: number, start: number, kind: number): number {
  const clear = (lift: number): boolean => ribbonGap(solids, geom, i, base + lift, kind) >= ARTERY_GAP_NEED_M;
  if (clear(start)) {
    let lift = start;
    while (lift - ARTERY_LIFT_COARSE_M >= 0 && clear(lift - ARTERY_LIFT_COARSE_M)) lift -= ARTERY_LIFT_COARSE_M;
    while (lift - ARTERY_LIFT_STEP_M >= 0 && clear(lift - ARTERY_LIFT_STEP_M)) lift -= ARTERY_LIFT_STEP_M;
    return lift;
  }
  let lift = Math.max(start, 0);
  do {
    lift += ARTERY_LIFT_COARSE_M;
  } while (lift <= ARTERY_LIFT_MAX_M && !clear(lift));
  if (lift > ARTERY_LIFT_MAX_M) return 0;
  while (lift - ARTERY_LIFT_STEP_M >= ARTERY_LIFT_STEP_M && clear(lift - ARTERY_LIFT_STEP_M)) lift -= ARTERY_LIFT_STEP_M;
  return lift;
}

/** Builds one profile: lift over obstacles, envelope, blocked samples, alpha ramp. */
function buildProfile(kind: number, geom: ArteryGeometry, baseM: Float64Array, solids: SkyriverSolidQuery): ArteryProfile {
  const count = geom.lastSample + 1;
  const target = new Float64Array(count);
  // 1 where the base is clear for the whole ribbon. Such a sample needs no second gap test while it
  // keeps its base height.
  const clearAtBase = new Uint8Array(count);
  let previousLift = 0;
  for (let i = 0; i < count; i += 1) {
    const base = baseM[i]!;
    if (ribbonGap(solids, geom, i, base, kind) >= ARTERY_GAP_NEED_M) {
      target[i] = base;
      clearAtBase[i] = 1;
      previousLift = 0;
      continue;
    }
    const lift = searchLift(solids, geom, i, base, previousLift, kind);
    if (lift === 0) {
      target[i] = base;
      previousLift = 0;
    } else {
      target[i] = base + lift;
      previousLift = lift;
    }
  }
  // Height envelope: the largest cone of slope ARTERY_RAMP_SLOPE under each target. Two passes.
  const step = ARTERY_RAMP_SLOPE * ARTERY_SAMPLE_M;
  const height = Float64Array.from(target);
  for (let i = 1; i < count; i += 1) height[i] = Math.max(height[i]!, height[i - 1]! - step);
  for (let i = count - 2; i >= 0; i -= 1) height[i] = Math.max(height[i]!, height[i + 1]! - step);
  // Blocked samples: a lane is closer than the canyon limit, or a lane gap at the final height is
  // below the need.
  const blocked = new Uint8Array(count);
  for (let i = 0; i < count; i += 1) {
    const keepsBase = clearAtBase[i] === 1 && height[i] === baseM[i];
    const clear = ribbonCanyonClear(geom, i, kind)
      && (keepsBase || ribbonGap(solids, geom, i, height[i]!, kind) >= ARTERY_GAP_NEED_M);
    blocked[i] = clear ? 0 : 1;
  }
  // Distance in metres from each sample to the nearest blocked sample. Two passes. No blocked sample
  // leaves the distance at Infinity, and the alpha is then 1 everywhere.
  const far = new Float64Array(count);
  for (let i = 0; i < count; i += 1) {
    if (blocked[i] === 1) far[i] = 0;
    else far[i] = i === 0 ? Infinity : far[i - 1]! + ARTERY_SAMPLE_M;
  }
  for (let i = count - 2; i >= 0; i -= 1) far[i] = Math.min(far[i]!, far[i + 1]! + ARTERY_SAMPLE_M);
  const alpha = new Float64Array(count);
  let usableSamples = 0;
  for (let i = 0; i < count; i += 1) {
    alpha[i] = blocked[i] === 1 ? 0 : Math.min(1, far[i]! / ARTERY_ALPHA_RAMP_M);
    if (alpha[i]! > ARTERY_USABLE_ALPHA) usableSamples += 1;
  }
  return Object.freeze({
    kind,
    baseM,
    heightM: height,
    alpha,
    usableM: usableSamples * ARTERY_SAMPLE_M,
  });
}

/** Candidate artery: its sky inputs and its three sky profiles. Ranking uses the sky usable length only. */
interface CandidateArtery {
  readonly geom: ArteryGeometry;
  readonly sky: SkyInputs;
  readonly low: ArteryProfile;
  readonly high: ArteryProfile;
  readonly top: ArteryProfile;
  readonly usableM: number;
}

function buildCandidate(geom: ArteryGeometry, field: SkyriverCityDistrictField, roofs: RoofIndex, solids: SkyriverSolidQuery): CandidateArtery {
  const sky = skyInputs(geom, field, roofs);
  const low = buildKindProfile(ARTERY_PROFILE_SKY_LOW, geom, sky, solids, 0);
  const high = buildKindProfile(ARTERY_PROFILE_SKY_HIGH, geom, sky, solids, 0);
  const top = buildKindProfile(ARTERY_PROFILE_SKY_TOP, geom, sky, solids, 0);
  return { geom, sky, low, high, top, usableM: (low.usableM + high.usableM + top.usableM) / 3 };
}

/**
 * One profile of one artery, with its base shifted by `shiftM` metres. The street base is the district deck plus
 * 70 m. The sky bases are the sky base plus the layer step. The shift is 0 unless the junction pass moves the layer.
 */
function buildKindProfile(kind: number, geom: ArteryGeometry, sky: SkyInputs, solids: SkyriverSolidQuery, shiftM: number): ArteryProfile {
  const skyBase = (step: number): Float64Array => Float64Array.from(sky.skyBaseM, (v) => v + step + shiftM);
  switch (kind) {
    case ARTERY_PROFILE_STREET:
      return buildProfile(kind, geom, Float64Array.from(sky.deckM, (v) => v + ARTERY_STREET_BASE_ALT_M + shiftM), solids);
    case ARTERY_PROFILE_SKY_LOW:
      return buildProfile(kind, geom, skyBase(0), solids);
    case ARTERY_PROFILE_SKY_HIGH:
      return buildProfile(kind, geom, skyBase(ARTERY_SKY_LAYER_STEP_M), solids);
    case ARTERY_PROFILE_SKY_TOP:
      return buildProfile(kind, geom, skyBase(ARTERY_SKY_LAYER_STEP_M + ARTERY_SKY_TOP_STEP_M), solids);
    default:
      return fail(`ARTERY_PROFILE_KIND:${String(kind)}`);
  }
}

/** T15c. A junction clash: two usable layers of two different arteries at one crossing, closer than the minimum. */
interface JunctionPair {
  readonly a: number;
  readonly ka: number;
  readonly b: number;
  readonly kb: number;
  /** Height of layer kb of artery b minus layer ka of artery a at the crossing, metres. */
  readonly dM: number;
}

/**
 * T15c. Visits every usable layer pair of two different arteries at each crossing. An x-line artery crosses a
 * z-line artery at one sample of each. The sample of a crossing is the nearest sample of each artery.
 */
function forEachJunctionPair(kept: readonly CandidateArtery[], sets: readonly (readonly ArteryProfile[])[], visit: (pair: JunctionPair) => void): void {
  for (let a = 0; a < kept.length; a += 1) {
    const ga = kept[a]!.geom;
    if (ga.axis !== 'x') continue;
    for (let b = 0; b < kept.length; b += 1) {
      const gb = kept[b]!.geom;
      if (gb.axis !== 'z') continue;
      const zIn = gb.lineM >= ga.startZ && gb.lineM <= ga.startZ + ga.lengthM;
      const xIn = ga.lineM >= gb.startX && ga.lineM <= gb.startX + gb.lengthM;
      if (!zIn || !xIn) continue;
      const sa = Math.round((gb.lineM - ga.startZ) / ARTERY_SAMPLE_M);
      const sb = Math.round((ga.lineM - gb.startX) / ARTERY_SAMPLE_M);
      for (let ka = 0; ka < ARTERY_PROFILE_COUNT; ka += 1) {
        const pa = sets[a]![ka]!;
        if (!(pa.alpha[sa]! > ARTERY_USABLE_ALPHA)) continue;
        for (let kb = 0; kb < ARTERY_PROFILE_COUNT; kb += 1) {
          const pb = sets[b]![kb]!;
          if (!(pb.alpha[sb]! > ARTERY_USABLE_ALPHA)) continue;
          visit({ a, ka, b, kb, dM: pb.heightM[sb]! - pa.heightM[sa]! });
        }
      }
    }
  }
}

/** T15c. The total shortfall of all junction pairs: the sum of the missing height, metres. Zero when none clashes. */
interface JunctionCost {
  readonly total: number;
  /** The first clashing pair in scan order, or null. */
  readonly first: JunctionPair | null;
}

function junctionCost(kept: readonly CandidateArtery[], sets: readonly (readonly ArteryProfile[])[]): JunctionCost {
  let total = 0;
  let first: JunctionPair | null = null;
  forEachJunctionPair(kept, sets, (pair) => {
    const short = ARTERY_JUNCTION_MIN_M - Math.abs(pair.dM);
    if (short <= 0) return;
    total += short;
    if (first === null) first = pair;
  });
  return { total, first };
}

/**
 * T15c. The base shifts of the junction pass, metres. The outer index is the kept artery. The inner index is the
 * ARTERY_PROFILE_* kind: street, sky low, sky high, sky top.
 */
export type ArteryJunctionShifts = readonly (readonly [number, number, number, number])[];

/** The four profiles of one kept artery: street, sky low, sky high, sky top. */
export type ArteryProfileSet = readonly [ArteryProfile, ArteryProfile, ArteryProfile, ArteryProfile];

/** T15c. Base shift steps the junction search tries for one layer, metres. */
const ARTERY_JUNCTION_STEPS_M: readonly number[] = Object.freeze([25, -25, 50, -50]);

/**
 * T15c. Part A of the junction pass: the search. It shifts the profile base of a layer of one of the two arteries of a
 * clashing pair. A shift is kept only when it lowers the total shortfall. The sky base of rule 7 is never changed. A
 * failure to clear every clash is an error. It returns the final shifts. Part B (profilesForShifts) builds the profiles.
 */
function searchJunctionShifts(kept: readonly CandidateArtery[], solids: SkyriverSolidQuery): ArteryJunctionShifts {
  const shifts = kept.map(() => [0, 0, 0, 0]);
  // A profile depends only on its owner's geometry and sky inputs, the solid query and the shift.
  // The search tries the same (owner, kind, shift) more than once, so each one is built once.
  const built: Map<string, ArteryProfile>[] = kept.map(() => new Map<string, ArteryProfile>());
  const profileOf = (owner: number, kind: number, shift: number): ArteryProfile => {
    const memo = built[owner]!;
    const key = `${kind}|${shift}`;
    const known = memo.get(key);
    if (known !== undefined) return known;
    const candidate = kept[owner]!;
    const profile = buildKindProfile(kind, candidate.geom, candidate.sky, solids, shift);
    memo.set(key, profile);
    return profile;
  };
  const sets: ArteryProfile[][] = kept.map((c, owner) => [
    profileOf(owner, ARTERY_PROFILE_STREET, 0),
    c.low,
    c.high,
    c.top,
  ]);
  let cost = junctionCost(kept, sets);
  for (let iter = 0; cost.total > 0; iter += 1) {
    const clash = cost.first;
    if (clash === null) fail('ARTERY_JUNCTION_NO_CLASH');
    if (iter >= ARTERY_JUNCTION_MAX_ITER) fail(`ARTERY_JUNCTION_UNRESOLVED:${String(clash.a)}:${String(clash.b)}`);
    let best: { owner: number; kind: number; shift: number; profile: ArteryProfile; cost: JunctionCost } | null = null;
    for (const owner of [clash.b, clash.a]) {
      const kind = owner === clash.b ? clash.kb : clash.ka;
      for (const step of ARTERY_JUNCTION_STEPS_M) {
        const shift = shifts[owner]![kind]! + step;
        const profile = profileOf(owner, kind, shift);
        const saved = sets[owner]![kind]!;
        sets[owner]![kind] = profile;
        const trial = junctionCost(kept, sets);
        sets[owner]![kind] = saved;
        if (trial.total < cost.total && (best === null || trial.total < best.cost.total)) {
          best = { owner, kind, shift, profile, cost: trial };
        }
      }
    }
    if (best === null) fail(`ARTERY_JUNCTION_STUCK:${String(clash.a)}:${String(clash.b)}:${cost.total.toFixed(1)}`);
    shifts[best.owner]![best.kind] = best.shift;
    sets[best.owner]![best.kind] = best.profile;
    cost = best.cost;
  }
  return Object.freeze(shifts.map((row) => Object.freeze([row[0]!, row[1]!, row[2]!, row[3]!] as const)));
}

/**
 * T15c. Part B of the junction pass: the four profiles of every kept artery for the given shifts. Each profile is
 * built once. A sky profile with shift 0 is the candidate's own profile, built from the same inputs. The total
 * shortfall is counted one time. A shortfall above 0 throws ARTERY_JUNCTION_SHIFTS_INVALID with the first clash.
 */
export function profilesForShifts(
  kept: readonly CandidateArtery[],
  solids: SkyriverSolidQuery,
  shifts: ArteryJunctionShifts,
): ArteryProfileSet[] {
  if (shifts.length !== kept.length) fail(`ARTERY_JUNCTION_SHIFTS_INVALID:COUNT:${String(shifts.length)}:${String(kept.length)}`);
  const sets: ArteryProfileSet[] = kept.map((candidate, owner) => {
    const row = shifts[owner]!;
    if (row.length !== ARTERY_PROFILE_COUNT) fail(`ARTERY_JUNCTION_SHIFTS_INVALID:ROW:${String(owner)}`);
    const withShift = (kind: number, reused: ArteryProfile): ArteryProfile => (
      row[kind] === 0 ? reused : buildKindProfile(kind, candidate.geom, candidate.sky, solids, row[kind]!)
    );
    return [
      buildKindProfile(ARTERY_PROFILE_STREET, candidate.geom, candidate.sky, solids, row[ARTERY_PROFILE_STREET]!),
      withShift(ARTERY_PROFILE_SKY_LOW, candidate.low),
      withShift(ARTERY_PROFILE_SKY_HIGH, candidate.high),
      withShift(ARTERY_PROFILE_SKY_TOP, candidate.top),
    ] as const;
  });
  const cost = junctionCost(kept, sets);
  if (cost.total > 0) {
    const clash = cost.first;
    if (clash === null) fail('ARTERY_JUNCTION_SHIFTS_INVALID:NO_CLASH_RECORD');
    fail(`ARTERY_JUNCTION_SHIFTS_INVALID:${String(clash.a)}:${String(clash.ka)}:${String(clash.b)}:${String(clash.kb)}:${clash.dM.toFixed(2)}`);
  }
  return sets;
}

/**
 * The sealed junction result of one seed: the signature of the kept candidates that the search read, and the
 * final shifts. The generated file src/world/arteryJunctionSeal.ts holds one of these for seed 424242.
 */
export interface ArteryJunctionSeal {
  readonly seed: number;
  readonly keptSignature: string;
  readonly shifts: ArteryJunctionShifts;
}

/** Options of deriveArteryLayout. */
export interface ArteryLayoutOptions {
  /**
   * 'use' (the default): take the sealed shifts when the seed and the kept signature match the seal. Any other
   * case runs the junction search. 'ignore': always run the junction search. Both give the same layout.
   */
  readonly junctionSeal?: 'use' | 'ignore';
}

const KEPT_SIGNATURE_TAG = 'SKYRIVER-ARTERY-JUNCTION-KEPT-V1\n';

/**
 * The signature of the kept candidates: the inputs that the junction search reads. It is the SHA-256 (the codec
 * digest computeSha256HexBytes) of these bytes, in this order:
 *   1. The ASCII bytes of the tag KEPT_SIGNATURE_TAG.
 *   2. The count of kept arteries, as one float64.
 *   3. For each kept artery, in kept order: its index, its axis (0 for 'x', 1 for 'z'), lineM, startX, startZ,
 *      dirX, dirZ, lengthM and lastSample, each as one float64. Then three arrays: deckM, roofP90M and skyBaseM.
 *      An array is its length as one float64, then each value as one float64.
 * One float64 is 8 bytes: IEEE 754 binary64, little-endian (DataView setFloat64 with littleEndian true). The
 * digest is 64 lowercase hex digits. The seal generator and the layout use this one function.
 */
export function keptSignatureOf(kept: readonly CandidateArtery[]): string {
  const words: number[] = [kept.length];
  kept.forEach((candidate, index) => {
    const g = candidate.geom;
    words.push(index, g.axis === 'x' ? 0 : 1, g.lineM, g.startX, g.startZ, g.dirX, g.dirZ, g.lengthM, g.lastSample);
    for (const values of [candidate.sky.deckM, candidate.sky.roofP90M, candidate.sky.skyBaseM]) {
      words.push(values.length);
      for (let i = 0; i < values.length; i += 1) words.push(values[i]!);
    }
  });
  const tag = new TextEncoder().encode(KEPT_SIGNATURE_TAG);
  const bytes = new Uint8Array(tag.length + words.length * 8);
  bytes.set(tag, 0);
  const view = new DataView(bytes.buffer);
  words.forEach((word, i) => view.setFloat64(tag.length + i * 8, word, true));
  return computeSha256HexBytes(bytes);
}

/** The seal applies only to its own seed, and only when the kept signature is the sealed one. Otherwise null. */
function sealedShiftsFor(seed: number, kept: readonly CandidateArtery[], seal: ArteryJunctionSeal | null): ArteryJunctionShifts | null {
  if (seal === null || seal.seed !== seed) return null;
  return keptSignatureOf(kept) === seal.keptSignature ? seal.shifts : null;
}

/**
 * The junction pass. With a matching seal it takes the sealed shifts (part B only). Otherwise it runs the search
 * (part A) and then part B. Part B checks the shifts in both cases.
 */
function resolveJunctions(
  seed: number,
  kept: readonly CandidateArtery[],
  solids: SkyriverSolidQuery,
  seal: ArteryJunctionSeal | null,
): ArteryProfileSet[] {
  const sealed = sealedShiftsFor(seed, kept, seal);
  return profilesForShifts(kept, solids, sealed ?? searchJunctionShifts(kept, solids));
}

/** Twin distance from a point to the centre line of a candidate, metres. */
function distanceToGeom(geom: ArteryGeometry, x: number, z: number): number {
  const length = geom.lengthM;
  const along = (x - geom.startX) * geom.dirX + (z - geom.startZ) * geom.dirZ;
  const t = Math.min(length, Math.max(0, along));
  const px = geom.startX + geom.dirX * t;
  const pz = geom.startZ + geom.dirZ * t;
  return Math.hypot(x - px, z - pz);
}

/** Centrality weight: 1 on the core, falling to 0.25 at the district limit. */
function centralWeight(distanceM: number): number {
  return Math.max(0.25, 1 - distanceM / ARTERY_DISTRICT_NEAR_M);
}

/**
 * The kept arteries. City lines are kept. Each district keeps its best two candidates, scored by
 * sky usable length times centrality. If the total exceeds the maximum, the lowest optional picks
 * are dropped while every district keeps two. A total below the minimum is an error.
 */
function selectCandidates(candidates: readonly CandidateArtery[], cores: readonly ArteryDistrictCore[]): Set<number> {
  const keep = new Set<number>();
  candidates.forEach((c, i) => {
    if (c.geom.city) keep.add(i);
  });
  const optional: Array<{ index: number; score: number; district: number; usableM: number; near: boolean }> = [];
  for (const core of cores) {
    const ranked = candidates
      .map((c, index) => ({ index, c }))
      .filter(({ c }) => c.geom.districtIndices.includes(core.archetypeIndex))
      .map(({ index, c }) => {
        const distanceM = distanceToGeom(c.geom, core.x, core.z);
        return {
          index,
          district: core.archetypeIndex,
          usableM: c.usableM,
          distanceM,
          score: c.usableM * centralWeight(distanceM),
        };
      })
      .sort((p, q) => q.score - p.score || p.index - q.index);
    if (ranked.length < ARTERY_KEEP_PER_DISTRICT) fail(`ARTERY_SELECT_DISTRICT_SHORT:${core.archetypeIndex}`);
    // T15c. The picks come from the candidates within ARTERY_DISTRICT_NEAR_M of the core first, by score. A far
    // candidate fills a pick only when fewer than the kept count lie near.
    const nearFirst = [
      ...ranked.filter((r) => r.distanceM <= ARTERY_DISTRICT_NEAR_M),
      ...ranked.filter((r) => r.distanceM > ARTERY_DISTRICT_NEAR_M),
    ];
    for (const r of nearFirst.slice(0, ARTERY_KEEP_PER_DISTRICT)) {
      optional.push({ ...r, near: r.distanceM <= ARTERY_DISTRICT_NEAR_M });
      keep.add(r.index);
    }
  }
  const totalKm = (): number => [...keep].reduce((sum, i) => sum + candidates[i]!.usableM, 0) / 1000;
  if (totalKm() > ARTERY_USABLE_MAX_KM) {
    const ordered = [...optional].sort((p, q) => p.score - q.score);
    for (const pick of ordered) {
      if (totalKm() <= ARTERY_USABLE_MAX_KM) break;
      if (candidates[pick.index]!.geom.city) continue;
      const left = [...keep].filter((i) => i !== pick.index && candidates[i]!.geom.districtIndices.includes(pick.district));
      if (left.length < ARTERY_KEEP_PER_DISTRICT) continue;
      // T15c. A near pick stays while fewer than the kept count of near arteries remain for its district.
      if (pick.near) {
        const core = cores.find((c) => c.archetypeIndex === pick.district);
        if (core === undefined) fail(`ARTERY_SELECT_NO_CORE:${String(pick.district)}`);
        const nearLeft = left.filter((i) => distanceToGeom(candidates[i]!.geom, core.x, core.z) <= ARTERY_DISTRICT_NEAR_M);
        if (nearLeft.length < ARTERY_KEEP_PER_DISTRICT) continue;
      }
      keep.delete(pick.index);
    }
  }
  const total = totalKm();
  if (total < ARTERY_USABLE_MIN_KM || total > ARTERY_USABLE_MAX_KM) {
    fail(`ARTERY_USABLE_TOTAL_OUT_OF_RANGE:${total.toFixed(2)}`);
  }
  return keep;
}

// ---- cars -----------------------------------------------------------------------------------

/**
 * Splits a total into whole parts in proportion to the weights. Largest remainder keeps the sum exact.
 * Ties go to the smaller index.
 */
function largestRemainder(total: number, weights: readonly number[]): number[] {
  const sum = weights.reduce((acc, w) => acc + w, 0);
  if (!(sum > 0)) fail('ARTERY_NO_WEIGHT');
  const exact = weights.map((w) => (total * w) / sum);
  const counts = exact.map((x) => Math.floor(x));
  let remainder = total - counts.reduce((acc, c) => acc + c, 0);
  const order = exact.map((x, i) => i).sort((a, b) => {
    const fa = exact[a]! - counts[a]!;
    const fb = exact[b]! - counts[b]!;
    return fb !== fa ? fb - fa : a - b;
  });
  for (let n = 0; remainder > 0 && n < order.length; n += 1) {
    const i = order[n]!;
    counts[i] = counts[i]! + 1;
    remainder -= 1;
  }
  if (remainder !== 0) fail('ARTERY_CAR_REMAINDER');
  return counts;
}

/** Speed of one lane, metres per second: the base speed of the profile times a factor from the lane hash. */
function laneSpeedMs(seed: number, artery: number, group: number, kind: number, lane: number): number {
  const base = kind === ARTERY_PROFILE_STREET ? ARTERY_STREET_SPEED_MS : ARTERY_SKY_SPEED_MS;
  const within = unitHash(seed, artery, group, 2);
  if (kind === ARTERY_PROFILE_STREET) {
    return base * (ARTERY_SPEED_FACTOR_MIN + (ARTERY_SPEED_FACTOR_MAX - ARTERY_SPEED_FACTOR_MIN) * within);
  }
  // T15c. A sky bundle has three speed classes by lane index. The class sets the band of the factor, so the upper
  // lanes are the faster ones. The hash places the lane inside its band.
  const lanes = arteryLaneLateralsM(kind).length;
  const speedClass = Math.floor((lane * ARTERY_SPEED_CLASS_COUNT) / lanes);
  const share = (speedClass + within) / ARTERY_SPEED_CLASS_COUNT;
  return base * (ARTERY_SPEED_FACTOR_MIN + (ARTERY_SPEED_FACTOR_MAX - ARTERY_SPEED_FACTOR_MIN) * share);
}

/**
 * Along-artery start of one car of a lane, metres. The lane has `count` slots evenly spaced over the
 * artery length. Slot k sits at a hashed phase plus k × spacing, shifted by a hashed amount within the
 * grid jitter. Two neighbours stay at least ARTERY_LANE_SPACING_MIN_M apart.
 */
function laneSlotStartM(seed: number, artery: number, group: number, slot: number, count: number, lengthM: number): number {
  const spacing = lengthM / count;
  if (spacing < ARTERY_LANE_SPACING_MIN_M) fail(`ARTERY_LANE_TOO_DENSE:${String(artery)}:${String(group)}:${spacing.toFixed(2)}`);
  const reach = (ARTERY_GRID_JITTER_SHARE * (spacing - ARTERY_LANE_SPACING_MIN_M)) / 2;
  const phase = unitHash(seed, artery, group, 7) * spacing;
  const shift = (2 * unitHash(seed, artery, group * 100000 + slot, 9) - 1) * reach;
  const raw = phase + slot * spacing + shift;
  return ((raw % lengthM) + lengthM) % lengthM;
}

/** A lane splits into this many equal parts along its length. Every prefix takes the same count from each. */
const LANE_PART_COUNT = 8;

/**
 * Van der Corput value of an index: the bits of the index, reversed, read as a binary fraction in [0, 1).
 * Two indices never share a value. A set of values below T spreads evenly over the indices.
 */
function vanDerCorput(index: number): number {
  if (!Number.isInteger(index) || index < 0) fail(`ARTERY_SLOT_INDEX:${String(index)}`);
  let rest = index;
  let weight = 0.5;
  let value = 0;
  while (rest > 0) {
    if (rest % 2 === 1) value += weight;
    weight /= 2;
    rest = Math.floor(rest / 2);
  }
  return value;
}

/**
 * The prefix keys of the cars of one lane, in (0, 1). The lane splits into LANE_PART_COUNT equal parts by
 * start position. The cars of a part take turns: the car of rank r in its part gets the key
 * (r + vdc(part) + 0.5 / 8) / W, where vdc is the van der Corput value of the part index and W is the
 * largest part size. So a prefix of the table takes the floor or the ceiling of its mean from every part.
 * A partial round takes parts spread over the lane, because the part order is the van der Corput order.
 * Inside a part the rank follows the van der Corput order of the car's index in the part, so the cars of
 * a prefix spread over the part, not a block from its start.
 */
function prefixKeysOfLane(starts: readonly number[], lengthM: number): number[] {
  const parts: number[][] = Array.from({ length: LANE_PART_COUNT }, () => []);
  starts.forEach((start, slot) => {
    parts[Math.min(LANE_PART_COUNT - 1, Math.floor((start / lengthM) * LANE_PART_COUNT))]!.push(slot);
  });
  const widest = Math.max(1, ...parts.map((members) => members.length));
  const keys = new Array<number>(starts.length).fill(0);
  parts.forEach((members, part) => {
    const order = members.map((_, i) => i).sort((p, q) => vanDerCorput(p) - vanDerCorput(q));
    order.forEach((i, rank) => {
      keys[members[i]!] = (rank + vanDerCorput(part) + 0.5 / LANE_PART_COUNT) / widest;
    });
  });
  return keys;
}

/**
 * The car table in prefix order. Each artery splits its cars over its groups (one group per profile
 * kind and lateral lane) by the level shares. A group of n cars takes slots 0 .. n − 1 on its lane, at
 * the start positions of laneSlotStartM. The row key of each car comes from prefixKeysOfLane. Ties keep
 * the order of artery, group and slot.
 */
function buildCars(seed: number, arteries: readonly Artery[], carCounts: readonly number[]): ArteryCars {
  // T15c. A group is one profile kind and one lane. A kind has as many lanes as its bundle holds; the rest are empty.
  const shares = Array.from({ length: ARTERY_GROUP_COUNT }, (_, g) => {
    const kind = Math.floor(g / ARTERY_LANE_COUNT);
    const lane = g % ARTERY_LANE_COUNT;
    const lanes = arteryLaneLateralsM(kind).length;
    return lane < lanes ? arteryLevelCarShare(kind) / lanes : 0;
  });
  const entries: Array<{ key: number; artery: number; group: number; slot: number; count: number; start: number }> = [];
  arteries.forEach((artery, a) => {
    const groupCounts = largestRemainder(carCounts[a]!, shares);
    groupCounts.forEach((count, group) => {
      const starts = Array.from({ length: count }, (_, slot) => laneSlotStartM(seed, a, group, slot, count, artery.lengthM));
      const keys = prefixKeysOfLane(starts, artery.lengthM);
      for (let slot = 0; slot < count; slot += 1) {
        entries.push({ key: keys[slot]!, artery: a, group, slot, count, start: starts[slot]! });
      }
    });
  });
  entries.sort((p, q) => p.key - q.key || p.artery - q.artery || p.group - q.group || p.slot - q.slot);
  const count = entries.length;
  if (count !== ARTERY_CAR_TOTAL) fail('ARTERY_CAR_COUNT');
  const cars: ArteryCars = {
    count,
    artery: new Uint16Array(count),
    profile: new Uint8Array(count),
    direction: new Int8Array(count),
    lane: new Uint8Array(count),
    startM: new Float64Array(count),
    speedMs: new Float64Array(count),
    seed: new Float64Array(count),
    jitterLateralM: new Float64Array(count),
    jitterVerticalM: new Float64Array(count),
  };
  for (let row = 0; row < count; row += 1) {
    const entry = entries[row]!;
    const kind = Math.floor(entry.group / ARTERY_LANE_COUNT);
    const lane = entry.group % ARTERY_LANE_COUNT;
    const ordinal = entry.group * 100000 + entry.slot;
    cars.artery[row] = entry.artery;
    cars.profile[row] = kind;
    cars.lane[row] = lane;
    cars.direction[row] = kind === ARTERY_PROFILE_STREET ? (arteryCarLateralM(kind, lane) < 0 ? -1 : 1) : arteryLayerFlight(kind);
    cars.startM[row] = entry.start;
    cars.speedMs[row] = laneSpeedMs(seed, entry.artery, entry.group, kind, lane);
    cars.seed[row] = unitHash(seed, entry.artery, ordinal, 3);
    cars.jitterLateralM[row] = (2 * unitHash(seed, entry.artery, ordinal, 4) - 1) * ARTERY_JITTER_M;
    // T15c. The lane height of a sky bundle is added here, so the shader keeps its one vertical term per car.
    cars.jitterVerticalM[row] = (2 * unitHash(seed, entry.artery, ordinal, 5) - 1) * ARTERY_JITTER_M + arteryLaneHeightM(kind, lane);
  }
  return Object.freeze(cars) as ArteryCars;
}

/**
 * T15c. Car count of each artery. The count is in proportion to the usable length (rule 9), but no artery holds more
 * cars than its densest lane allows: a lane keeps the mean gap ARTERY_LANE_SPACING_MIN_M, so a lane holds at most
 * length / gap cars. A capped artery gives its excess to the other arteries in proportion to their usable length
 * (water filling). The total is exact. The call fails when the caps cannot hold the total.
 */
function carCountsWithCapacity(kept: readonly Artery[], total: number): number[] {
  const caps = kept.map((artery) => {
    let cap = Infinity;
    for (const kind of [ARTERY_PROFILE_STREET, ARTERY_PROFILE_SKY_LOW, ARTERY_PROFILE_SKY_HIGH, ARTERY_PROFILE_SKY_TOP]) {
      const lanes = arteryLaneLateralsM(kind).length;
      const share = arteryLevelCarShare(kind);
      cap = Math.min(cap, ((artery.lengthM / ARTERY_LANE_SPACING_MIN_M) * lanes) / share);
    }
    // A margin of 1 % covers the rounding of the lane counts.
    return Math.floor(cap * 0.99);
  });
  const capacity = caps.reduce((sum, c) => sum + c, 0);
  if (capacity < total) fail(`ARTERY_CAR_CAPACITY:${String(capacity)}:${String(total)}`);
  const at = (lambda: number): number => kept.reduce((sum, a, i) => sum + Math.min(caps[i]!, lambda * a.usableM), 0);
  let lo = 0;
  let hi = 1;
  while (at(hi) < total) hi *= 2;
  for (let n = 0; n < 200; n += 1) {
    const mid = (lo + hi) / 2;
    if (at(mid) < total) lo = mid;
    else hi = mid;
  }
  const exact = kept.map((a, i) => Math.min(caps[i]!, hi * a.usableM));
  const counts = exact.map((x) => Math.floor(x));
  let remainder = total - counts.reduce((sum, c) => sum + c, 0);
  const order = exact.map((_, i) => i).sort((p, q) => {
    const fp = exact[p]! - counts[p]!;
    const fq = exact[q]! - counts[q]!;
    return fq !== fp ? fq - fp : p - q;
  });
  for (let n = 0; remainder > 0 && n < order.length; n += 1) {
    const i = order[n]!;
    if (counts[i]! >= caps[i]!) continue;
    counts[i] = counts[i]! + 1;
    remainder -= 1;
  }
  if (remainder !== 0) fail('ARTERY_CAR_REMAINDER');
  return counts;
}

// ---- layout ---------------------------------------------------------------------------------

const layoutCache = new Map<number, ArteryLayout>();

/** The candidates of one seed up to the selection: the cores, the candidate count, the kept candidates, and the solids. */
interface KeptPlan {
  readonly cores: readonly ArteryDistrictCore[];
  readonly candidateCount: number;
  readonly kept: readonly CandidateArtery[];
  readonly solids: SkyriverSolidQuery;
}

function keptPlanOf(seed: number): KeptPlan {
  const field = deriveCityDistrictField(seed);
  const solids: SkyriverSolidQuery = deriveCitySolidQuery(seed);
  const roofs = buildRoofIndex(deriveBlockBoxes(seed));
  const cores = districtCores(field);
  const scans = new Map<string, LineScan>();
  const picked = chooseDistrictRuns(cores, field, scans);
  const geoms = buildArteryGeometry(picked, scans, field);
  const candidates = geoms.map((geom) => buildCandidate(geom, field, roofs, solids));
  const keep = selectCandidates(candidates, cores);
  return {
    cores,
    candidateCount: candidates.length,
    kept: candidates.filter((_, i) => keep.has(i)),
    solids,
  };
}

/** The whole layout of one seed. The seal is used only when it is given (see resolveJunctions). */
function buildArteryLayout(seed: number, seal: ArteryJunctionSeal | null): ArteryLayout {
  const plan = keptPlanOf(seed);
  const cores = plan.cores;
  const keptCandidates = plan.kept;
  const profileSets = resolveJunctions(seed, keptCandidates, plan.solids, seal);
  const kept: Artery[] = [];
  keptCandidates.forEach((c, index) => {
    const profiles = profileSets[index]!;
    const usableM = (profiles[1].usableM + profiles[2].usableM + profiles[3].usableM) / 3;
    kept.push(Object.freeze({
      index,
      axis: c.geom.axis,
      lineM: c.geom.lineM,
      startX: c.geom.startX,
      startZ: c.geom.startZ,
      dirX: c.geom.dirX,
      dirZ: c.geom.dirZ,
      lengthM: c.geom.lengthM,
      lastSample: c.geom.lastSample,
      city: c.geom.city,
      districtIndices: c.geom.districtIndices,
      deckM: c.sky.deckM,
      roofP90M: c.sky.roofP90M,
      skyBaseM: c.sky.skyBaseM,
      usableM,
      streetUsableM: profiles[0].usableM,
      carCount: 0,
      profiles,
    }));
  });
  const counts = carCountsWithCapacity(kept, ARTERY_CAR_TOTAL);
  const cars = buildCars(seed, kept, counts);
  const sized = kept.map((artery, i) => Object.freeze({ ...artery, carCount: counts[i]! }));
  let totalLengthM = 0;
  let totalUsableM = 0;
  let totalStreetUsableM = 0;
  for (const artery of sized) {
    totalLengthM += artery.lengthM;
    totalUsableM += artery.usableM;
    totalStreetUsableM += artery.streetUsableM;
  }
  const layout: ArteryLayout = Object.freeze({
    seed,
    arteries: Object.freeze(sized),
    cars,
    cores: Object.freeze(cores),
    candidateCount: plan.candidateCount,
    totalLengthM,
    totalUsableM,
    totalStreetUsableM,
  });
  return layout;
}

/**
 * The artery layout for one seed. Pure and deterministic: the same seed gives the same arrays. With the
 * default option the result is cached per seed. Its arrays are never written after the first call.
 * The 'ignore' option runs the junction search and does not read or write the cache.
 */
export function deriveArteryLayout(seed: number, options: ArteryLayoutOptions = {}): ArteryLayout {
  const mode = options.junctionSeal ?? 'use';
  if (mode === 'ignore') return buildArteryLayout(seed, null);
  if (mode !== 'use') fail(`ARTERY_LAYOUT_OPTION:junctionSeal:${String(mode)}`);
  const cached = layoutCache.get(seed);
  if (cached !== undefined) return cached;
  const layout = buildArteryLayout(seed, ARTERY_JUNCTION_SEAL);
  layoutCache.set(seed, layout);
  return layout;
}

/**
 * Generator and test seam. Runs the junction search of one seed and returns the record that the seal file holds:
 * the kept signature and the final shifts. It does not read the seal.
 */
export function searchArteryJunctionSeal(seed: number): ArteryJunctionSeal {
  const plan = keptPlanOf(seed);
  return Object.freeze({
    seed,
    keptSignature: keptSignatureOf(plan.kept),
    shifts: searchJunctionShifts(plan.kept, plan.solids),
  });
}

/** Test seam. The layout of one seed with the given seal. Not cached. A seal that does not match runs the search. */
export function deriveArteryLayoutWithSealForTests(seed: number, seal: ArteryJunctionSeal): ArteryLayout {
  return buildArteryLayout(seed, seal);
}

/** Test seam. Part B alone: the profile sets of one seed for the given shifts. Throws when the shifts leave a clash. */
export function profilesForSeedShifts(seed: number, shifts: ArteryJunctionShifts): ArteryProfileSet[] {
  const plan = keptPlanOf(seed);
  return profilesForShifts(plan.kept, plan.solids, shifts);
}

/** Test hook. Drops the cached layouts, so a test can derive the same seed again and compare. */
export function clearArteryLayoutCacheForTests(): void {
  layoutCache.clear();
}

export interface PackedArteryMeta {
  readonly index: number;
  readonly axis: 'x' | 'z';
  readonly lineM: number;
  readonly startX: number;
  readonly startZ: number;
  readonly dirX: number;
  readonly dirZ: number;
  readonly lengthM: number;
  readonly lastSample: number;
  readonly city: boolean;
  readonly districtIndices: readonly number[];
  readonly usableM: number;
  readonly streetUsableM: number;
  readonly carCount: number;
  readonly profileUsableM: readonly [number, number, number, number];
}

export interface PackedArteryLayout {
  readonly seed: number;
  readonly solidsDigest: string;
  readonly candidateCount: number;
  readonly cores: readonly ArteryDistrictCore[];
  readonly arteries: readonly PackedArteryMeta[];
  readonly totalLengthM: number;
  readonly totalUsableM: number;
  readonly totalStreetUsableM: number;
  /** Flat concatenation of 15 Float64Arrays per artery (deckM, roofP90M, skyBaseM, then 4*(baseM, heightM, alpha)). */
  readonly profileData: Float64Array;
}

/** Build-time serializer: packs an ArteryLayout (excluding cars, which rebuild in ~40 ms). */
export function packArteryLayout(layout: ArteryLayout): PackedArteryLayout {
  const solids = deriveCitySolids(layout.seed);
  let totalDoubles = 0;
  for (const artery of layout.arteries) {
    totalDoubles += (artery.lastSample + 1) * 15;
  }
  const profileData = new Float64Array(totalDoubles);
  let offset = 0;
  const arteries: PackedArteryMeta[] = [];
  for (const a of layout.arteries) {
    const len = a.lastSample + 1;
    profileData.set(a.deckM, offset); offset += len;
    profileData.set(a.roofP90M, offset); offset += len;
    profileData.set(a.skyBaseM, offset); offset += len;
    for (let k = 0; k < 4; k += 1) {
      const p = a.profiles[k]!;
      profileData.set(p.baseM, offset); offset += len;
      profileData.set(p.heightM, offset); offset += len;
      profileData.set(p.alpha, offset); offset += len;
    }
    arteries.push(Object.freeze({
      index: a.index,
      axis: a.axis,
      lineM: a.lineM,
      startX: a.startX,
      startZ: a.startZ,
      dirX: a.dirX,
      dirZ: a.dirZ,
      lengthM: a.lengthM,
      lastSample: a.lastSample,
      city: a.city,
      districtIndices: Object.freeze([...a.districtIndices]),
      usableM: a.usableM,
      streetUsableM: a.streetUsableM,
      carCount: a.carCount,
      profileUsableM: Object.freeze([
        a.profiles[0].usableM,
        a.profiles[1].usableM,
        a.profiles[2].usableM,
        a.profiles[3].usableM,
      ] as const),
    }));
  }
  return Object.freeze({
    seed: layout.seed,
    solidsDigest: solids.digest,
    candidateCount: layout.candidateCount,
    cores: Object.freeze(layout.cores.map((c) => Object.freeze({ ...c }))),
    arteries: Object.freeze(arteries),
    totalLengthM: layout.totalLengthM,
    totalUsableM: layout.totalUsableM,
    totalStreetUsableM: layout.totalStreetUsableM,
    profileData,
  });
}

/** Installs a precomputed ArteryLayout after verifying it matches the active physical solids digest. */
export function installArteryLayout(packed: PackedArteryLayout): ArteryLayout {
  const solids = deriveCitySolids(packed.seed);
  if (packed.solidsDigest !== solids.digest) {
    fail(`ARTERY_LAYOUT_SEAL_SOLIDS:${packed.seed}:${packed.solidsDigest}:${solids.digest}`);
  }
  const kept: Artery[] = [];
  let offset = 0;
  for (const meta of packed.arteries) {
    const len = meta.lastSample + 1;
    const deckM = packed.profileData.slice(offset, offset + len); offset += len;
    const roofP90M = packed.profileData.slice(offset, offset + len); offset += len;
    const skyBaseM = packed.profileData.slice(offset, offset + len); offset += len;
    const profs: ArteryProfile[] = [];
    for (let k = 0; k < 4; k += 1) {
      const baseM = packed.profileData.slice(offset, offset + len); offset += len;
      const heightM = packed.profileData.slice(offset, offset + len); offset += len;
      const alpha = packed.profileData.slice(offset, offset + len); offset += len;
      profs.push(Object.freeze({
        kind: k,
        baseM,
        heightM,
        alpha,
        usableM: meta.profileUsableM[k]!,
      }));
    }
    kept.push(Object.freeze({
      index: meta.index,
      axis: meta.axis,
      lineM: meta.lineM,
      startX: meta.startX,
      startZ: meta.startZ,
      dirX: meta.dirX,
      dirZ: meta.dirZ,
      lengthM: meta.lengthM,
      lastSample: meta.lastSample,
      city: meta.city,
      districtIndices: Object.freeze([...meta.districtIndices]),
      deckM,
      roofP90M,
      skyBaseM,
      usableM: meta.usableM,
      streetUsableM: meta.streetUsableM,
      carCount: meta.carCount,
      profiles: Object.freeze(profs) as unknown as readonly [ArteryProfile, ArteryProfile, ArteryProfile, ArteryProfile],
    }));
  }
  if (offset !== packed.profileData.length) {
    fail(`ARTERY_LAYOUT_SEAL_LENGTH:${offset}:${packed.profileData.length}`);
  }
  const counts = kept.map((a) => a.carCount);
  const cars = buildCars(packed.seed, kept, counts);
  const layout: ArteryLayout = Object.freeze({
    seed: packed.seed,
    arteries: Object.freeze(kept),
    cars,
    cores: Object.freeze(packed.cores.map((c) => Object.freeze({ ...c }))),
    candidateCount: packed.candidateCount,
    totalLengthM: packed.totalLengthM,
    totalUsableM: packed.totalUsableM,
    totalStreetUsableM: packed.totalStreetUsableM,
  });
  layoutCache.set(packed.seed, layout);
  return layout;
}

/** A 64-bit digest of every number in the layout. Two equal layouts give equal digests. */
export function arteryLayoutDigest(layout: ArteryLayout): string {
  let lo = 0x811c9dc5;
  let hi = 0x1000193f;
  const mix = (word: number): void => {
    lo = Math.imul(lo ^ word, 0x01000193) >>> 0;
    hi = Math.imul(hi ^ (word + 0x9e3779b9), 0x01000193) >>> 0;
  };
  const floatBits = new DataView(new ArrayBuffer(8));
  const mixNumber = (value: number): void => {
    floatBits.setFloat64(0, value, true);
    mix(floatBits.getUint32(0, true));
    mix(floatBits.getUint32(4, true));
  };
  const mixArray = (values: ArrayLike<number>): void => {
    for (let i = 0; i < values.length; i += 1) mixNumber(values[i]!);
  };
  mixNumber(layout.seed);
  for (const artery of layout.arteries) {
    mixNumber(artery.lineM);
    mixNumber(artery.startX);
    mixNumber(artery.startZ);
    mixNumber(artery.dirX);
    mixNumber(artery.dirZ);
    mixNumber(artery.lengthM);
    mixNumber(artery.carCount);
    mixArray(artery.skyBaseM);
    for (const profile of artery.profiles) {
      mixArray(profile.heightM);
      mixArray(profile.alpha);
    }
  }
  mixArray(layout.cars.artery);
  mixArray(layout.cars.profile);
  mixArray(layout.cars.direction);
  mixArray(layout.cars.lane);
  mixArray(layout.cars.startM);
  mixArray(layout.cars.speedMs);
  mixArray(layout.cars.seed);
  mixArray(layout.cars.jitterLateralM);
  mixArray(layout.cars.jitterVerticalM);
  return (hi >>> 0).toString(16).padStart(8, '0') + (lo >>> 0).toString(16).padStart(8, '0');
}
