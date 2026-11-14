/**
 * @file layout.ts — the city lot layout: the raw seeded grid and the presented loop tiling.
 *
 * Plan anchors (.plans/open-city.html): D2/D8 — "raw layout must be derivable without solids;
 * geometry generation must not call deriveCitySolids".
 *
 * WHY THE LAYOUT CARRIES NO SOLIDS
 * --------------------------------
 * The authoritative physical set is derived *from* the drawn geometry (world/solids.ts), the drawn
 * geometry is derived from the presented layout (world/cityGeometry.ts), and the presented layout is
 * derived from the raw layout. Letting a layout carry the solid set would close that chain into a
 * recursion: generating a solid would need a layout that already contained solids. So
 * `SkyriverCityLayout` is lots only, and the solid set is a separate artifact keyed by the same seed.
 *
 * The raw grid moved here out of src/sim/derive.ts and the loop tiling out of
 * src/render/presentationLayout.ts, which now re-exports this module. Both halves are pure functions
 * of the seed, cached per seed, and route every physics-affecting trigonometric value through
 * world/pinnedMath.ts.
 */
import { DeterministicRandom, createDeterministicMath, fbm2D } from '@series-inc/rundot-syncplay';

import { SKYRIVER_VISUAL_CORRIDOR } from './corridor';
import { CANYON_LOOP_LENGTH_M, foldsInsideBend, intrudesOtherStretch, wrapCanyonV } from '../render/canyonWarp';
import { SKYRIVER_ROOFLINE_MIN_M } from '../render/flightConstants';
import { routeAltitude } from '../render/routeProfile';
import { skyMath } from './pinnedMath';
import type { SkyriverSolidComponent } from './solidQuery';
import { deriveCityUrbanGrid, type SkyriverUrbanGrid } from './urbanGrid';

export { SKYRIVER_ROOFLINE_MIN_M } from '../render/flightConstants';

const FIXED_SCALE = 1_000_000;
const math = createDeterministicMath(FIXED_SCALE);

/** Hard ceiling on the tower list. */
export const MAX_CITY_TOWERS = 6144;

/** Deep fog base level for the open city: no ground plane exists. */
export const SKYRIVER_CITY_VOID_BASE_Y = -2600;

/** Grid spacing between tower centres, metres. */
const CITY_CELL_M = 320;
/** Distance from the chasm centreline to the first column of towers. */
const CITY_WALL_OFFSET_M = 560;
const CITY_COLUMNS_PER_SIDE = 4;
const CITY_ROWS = 11;

const TOWER_MIN_FOOTPRINT_M = 120;
const TOWER_FOOTPRINT_SPAN_M = 120;
const TOWER_MIN_HEIGHT_M = 240;
const TOWER_MAX_HEIGHT_M = 1900;
/** Share of the height taken from the large-scale skyline noise; the rest is per-tower variation. */
const TOWER_SKYLINE_WEIGHT = 0.7;
const CITY_NOISE_OCTAVES = 4;
/** Grid-to-noise scale: one cell is this far across the noise field. */
const CITY_NOISE_STEP = 0.6;

/** Brutalist concretes, with two sparse neon-lit accents (plan R3: "sparse neon"). */
const TOWER_TINTS: readonly number[] = Object.freeze([
  0x8d8f91,
  0x7a7d80,
  0x696d71,
  0x9aa0a4,
  0x585c60,
  0x2e6f8e,
  0x8e3a63,
]);
const TOWER_TINT_WEIGHTS: readonly number[] = Object.freeze([22, 22, 20, 16, 14, 3, 3]);

export interface SkyriverTower {
  readonly x: number;
  readonly z: number;
  readonly width: number;
  readonly depth: number;
  readonly height: number;
  /** Packed 0xRRGGBB. Plain data: the renderer owns colour objects. */
  readonly tint: number;
  readonly worldSpace?: boolean;
  readonly yawRad?: number;
  readonly districtIndex?: number;
  readonly basinIndex?: number;
  readonly groundY?: number;
}

/**
 * City lots, raw or presented. Deliberately has no solid set: see the file comment. The recipe only
 * ever sees this shape, so geometry generation cannot ask for a solid.
 */
export interface SkyriverCityLayout {
  readonly seed: number;
  readonly cell: number;
  readonly maxHeight: number;
  readonly towers: readonly SkyriverTower[];
  readonly urbanGrid?: SkyriverUrbanGrid;
}

/**
 * The public layout: the lots plus the full authoritative physical component set.
 *
 * `boxes` is the complete component list, not a reduction of it — plan D2 names
 * `deriveCityLayout(seed).boxes`, `presentCityLayout(...).boxes` and the sim config as the three
 * consumers that must read one authority. world/cityAuthority.ts attaches it; this module cannot,
 * because the solid set is derived *from* the layout.
 */
export interface SkyriverAuthoritativeCityLayout extends SkyriverCityLayout {
  readonly boxes: readonly SkyriverSolidComponent[];
}

function fail(code: string): never {
  throw new Error(code);
}

function assertSeed(seed: number): void {
  if (!Number.isInteger(seed) || seed < 0 || seed > 0xffffffff) fail('SKYRIVER_SEED_INVALID');
}

function clamp(value: number, min: number, max: number): number {
  if (value < min) return min;
  if (value > max) return max;
  return value;
}

function pickTint(random: DeterministicRandom): number {
  const tint = random.weighted(TOWER_TINTS, TOWER_TINT_WEIGHTS);
  if (!Number.isInteger(tint) || tint < 0 || tint > 0xffffff) fail('SKYRIVER_CITY_TINT_INVALID');
  return tint;
}

const rawCache = new Map<number, SkyriverCityLayout>();

/**
 * The seeded lot grid: two walls of CITY_COLUMNS_PER_SIDE by CITY_ROWS lots, heights graded by one
 * fbm skyline plus per-lot variation.
 *
 * The corridor constant is the *visual* one (SKYRIVER_VISUAL_CORRIDOR), not the sim's flight bounds.
 * Those two were one value until the flight bounds grew to the whole loop; keeping them separate is
 * what stops the new bounds from pushing every raw lot kilometres out of the canyon.
 */
export function deriveRawCityLayout(seed: number): SkyriverCityLayout {
  assertSeed(seed);
  const cached = rawCache.get(seed);
  if (cached !== undefined) return cached;
  const random = new DeterministicRandom(seed).fork('skyriver.city');
  const towers: SkyriverTower[] = [];

  for (let side = 0; side < 2; side += 1) {
    const sign = side === 0 ? -1 : 1;
    for (let column = 0; column < CITY_COLUMNS_PER_SIDE; column += 1) {
      for (let row = 0; row < CITY_ROWS; row += 1) {
        const centreX = sign * (CITY_WALL_OFFSET_M + column * CITY_CELL_M);
        const centreZ = (row - (CITY_ROWS - 1) / 2) * CITY_CELL_M;

        const width = TOWER_MIN_FOOTPRINT_M + random.nextInt(0, TOWER_FOOTPRINT_SPAN_M);
        const depth = TOWER_MIN_FOOTPRINT_M + random.nextInt(0, TOWER_FOOTPRINT_SPAN_M);

        // Large-scale skyline: fbm over the grid, remapped from [-1, 1] to [0, 1].
        const noiseX = Math.round((side * CITY_COLUMNS_PER_SIDE + column) * CITY_NOISE_STEP * FIXED_SCALE);
        const noiseZ = Math.round(row * CITY_NOISE_STEP * FIXED_SCALE);
        const skyline = clamp((fbm2D(math, noiseX, noiseZ, seed, CITY_NOISE_OCTAVES) / FIXED_SCALE + 1) / 2, 0, 1);
        const variation = random.nextInt(0, 1000) / 1000;
        const grade = skyline * TOWER_SKYLINE_WEIGHT + variation * (1 - TOWER_SKYLINE_WEIGHT);
        const height = clamp(
          TOWER_MIN_HEIGHT_M + grade * (TOWER_MAX_HEIGHT_M - TOWER_MIN_HEIGHT_M),
          TOWER_MIN_HEIGHT_M,
          TOWER_MAX_HEIGHT_M,
        );

        // The corridor must stay clear: push the slab out if its half-width would intrude.
        const minimumCentre = SKYRIVER_VISUAL_CORRIDOR.maxX + width / 2;
        const x = Math.abs(centreX) < minimumCentre ? sign * minimumCentre : centreX;

        towers.push(Object.freeze({ x, z: centreZ, width, depth, height, tint: pickTint(random) }));
      }
    }
  }

  if (towers.length > MAX_CITY_TOWERS) fail('SKYRIVER_CITY_TOWER_OVERFLOW');
  const layout: SkyriverCityLayout = Object.freeze({
    seed,
    cell: CITY_CELL_M,
    maxHeight: TOWER_MAX_HEIGHT_M,
    towers: Object.freeze(towers),
  });
  rawCache.set(seed, layout);
  return layout;
}

// --- presented layout (the canyon as it is drawn) ------------------------------------------------

/**
 * R17 podium lots: inner-wall lots cut down to a podium (the wall face still clears the route by
 * PODIUM_ROUTE_CLEARANCE_M over the nearby stretch), their full height handed to the massing pass
 * (world/cityGeometry.ts), which raises a cluster or a stepped shaft from the podium. Down the canyon
 * the skyline becomes clusters of towers of different heights instead of one cliff edge. Keyed by
 * tower object.
 */
const podiumLots = new WeakMap<SkyriverTower, number>();
const PODIUM_SHARE = 0.45;
const PODIUM_ROUTE_CLEARANCE_M = 650;
const PODIUM_MIN_DROP_M = 400;

/** The full height a podium lot's towers rise back to (undefined for an ordinary lot). */
export function podiumLotHeight(tower: SkyriverTower): number | undefined {
  return podiumLots.get(tower);
}

/** Derived height range (TOWER_MIN/MAX_HEIGHT_M), used to recover each tower's grade. */
const DERIVED_MIN_HEIGHT_M = TOWER_MIN_HEIGHT_M;
const DERIVED_MAX_HEIGHT_M = TOWER_MAX_HEIGHT_M;
/** Derived grid (CITY_WALL_OFFSET_M / CITY_CELL_M), used to recover the column index. */
const DERIVED_WALL_OFFSET_M = CITY_WALL_OFFSET_M;

const INNER_SETBACK_M = 70;

/**
 * Height band per column, inner first: [floor, span]. Inner walls tall (the canyon), outer columns
 * step down, and the outermost carry the tallest spears (cityGeometry.ts adds those).
 */
const COLUMN_BANDS: readonly (readonly [number, number])[] = Object.freeze([
  [SKYRIVER_ROOFLINE_MIN_M, 1300],
  [2000, 1600],
  [1500, 1900],
  [900, 2300],
]);

/** R17: tallest outer spire the height yarn may raise, metres. */
const YARN_SPIRE_MAX_M = 6200;
export const SKYRIVER_PRESENTED_MAX_HEIGHT_M = Math.max(YARN_SPIRE_MAX_M, ...COLUMN_BANDS.map(([floor, span]) => floor + span));

/**
 * R17 height yarn and aspect variety (operator: "even plateaus", "near-square slabs dominate").
 * Each lot gets an irregular height ratio to its neighbours and, on the outer columns, a footprint
 * archetype: slender blades (1:4-1:6), wide-but-low plateau blocks, a few very tall spires, the rest
 * a broad scatter. The inner wall only ever rises (it is the canyon, and the signage reads its
 * heights); it keeps its floor above the route's highest climb. Hashed per lot, so pure per seed.
 */
function applyYarn(tower: SkyriverTower, column: number, v: number, r: number): SkyriverTower {
  const h = hash01(tower.x * 0.0091 + v * 0.0137 + r * 3.1 + 0.77);
  const k = hash01(h * 53.1 + v * 0.0021);
  if (column === 0) {
    // Inner wall: a quarter of the lots rise well clear of the plateau, a half a little, a quarter not.
    const rise = h < 0.25 ? 600 + k * 700 : h < 0.75 ? k * 320 : 0;
    return { ...tower, height: tower.height + rise };
  }
  if (h < 0.15) {
    // Wide-but-low plateau block.
    return { ...tower, width: tower.width * 1.35, depth: tower.depth * 1.3, height: Math.max(600, tower.height * (0.42 + 0.16 * k)) };
  }
  if (h < 0.3) {
    // Slender blade, 1:4 to 1:6, long along the canyon or across it.
    const long = Math.max(tower.width, tower.depth) * 1.15;
    const thin = long / (4 + 2 * k);
    const along = hash01(k * 17.3 + 1.1) < 0.6;
    return { ...tower, width: along ? thin : long, depth: along ? long : thin, height: tower.height * (1.1 + 0.3 * k) };
  }
  if (h < 0.37) {
    // A few very tall spires: 2-3x their neighbours on a narrow footprint.
    return { ...tower, width: tower.width * 0.5, depth: tower.depth * 0.5, height: Math.min(YARN_SPIRE_MAX_M, tower.height * (2.0 + 0.6 * k)) };
  }
  // The rest: an irregular scatter (no two neighbours at one height).
  return { ...tower, height: tower.height * (0.62 + 0.75 * k * k + 0.12 * hash01(k * 9.1)) };
}

function hash01(n: number): number {
  const s = skyMath.sin(n * 127.1 + 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

function columnOf(tower: SkyriverTower, cell: number): number {
  const column = Math.round((Math.abs(tower.x) - DERIVED_WALL_OFFSET_M) / cell);
  return Math.min(COLUMN_BANDS.length - 1, Math.max(0, column));
}

function regrade(tower: SkyriverTower, cell: number): number {
  const grade = Math.min(1, Math.max(0, (tower.height - DERIVED_MIN_HEIGHT_M) / (DERIVED_MAX_HEIGHT_M - DERIVED_MIN_HEIGHT_M)));
  const [floor, span] = COLUMN_BANDS[columnOf(tower, cell)]!;
  return floor + grade * span;
}

const presentedCache = new Map<number, SkyriverCityLayout>();

/** Pure: the same derived layout always yields the same presented layout. Cached per seed. */
export function presentRawCityLayout(layout: SkyriverCityLayout): SkyriverCityLayout {
  const cached = presentedCache.get(layout.seed);
  if (cached !== undefined && cached.towers.length > 0) return cached;

  const cell = layout.cell;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const tower of layout.towers) {
    minZ = Math.min(minZ, tower.z);
    maxZ = Math.max(maxZ, tower.z);
  }
  const derivedRows = Math.round((maxZ - minZ) / cell) + 1;
  const loopRows = Math.round(CANYON_LOOP_LENGTH_M / cell);
  if (Math.abs(loopRows * cell - CANYON_LOOP_LENGTH_M) > 1) throw new Error('SKYRIVER_LOOP_NOT_ROW_MULTIPLE');

  const towers: SkyriverTower[] = [];
  // Row r sits at v = (r - loopRows / 2) * cell, so the derived rows (centred on z = 0) land on
  // themselves and the free-flight box keeps its exact derived walls.
  for (let r = 0; r < loopRows; r += 1) {
    const v = wrapCanyonV((r - loopRows / 2) * cell);
    const derivedIndex = Math.round((v - minZ) / cell);
    let sourceZ: number;
    let cloned = false;
    if (derivedIndex >= 0 && derivedIndex < derivedRows) {
      sourceZ = minZ + derivedIndex * cell;
    } else {
      // Fold back and forth through the derived rows.
      const period = 2 * (derivedRows - 1);
      const k = ((derivedIndex % period) + period) % period;
      sourceZ = minZ + (k < derivedRows ? k : period - k) * cell;
      cloned = true;
    }
    for (const source of layout.towers) {
      if (Math.abs(source.z - sourceZ) > 0.5) continue;
      const sign = Math.sign(source.x) || 1;
      let tower: SkyriverTower = { ...source, z: v };
      if (cloned) {
        const h = hash01(source.x * 0.031 + v * 0.017 + r);
        const width = source.width * (0.85 + 0.3 * h);
        const minimumCentre = SKYRIVER_VISUAL_CORRIDOR.maxX + width / 2;
        tower = {
          ...tower,
          x: Math.abs(source.x) < minimumCentre ? sign * minimumCentre : source.x,
          width,
          depth: source.depth * (0.85 + 0.3 * hash01(h * 91.7 + r)),
          height: source.height * (0.9 + 0.2 * hash01(h * 13.1 + 7)),
        };
      }
      // R12: strongly varied slab widths along the canyon (0.6x-1.6x depth): narrow blades next to
      // broad plates, so the walls read as distinct shapes.
      const widthHash = hash01(tower.x * 0.0131 + v * 0.0071 + r * 1.7);
      const column = columnOf(tower, cell);
      tower = {
        ...tower,
        x: tower.x + sign * INNER_SETBACK_M,
        depth: tower.depth * (0.6 + 1.0 * widthHash * widthHash),
        height: regrade(tower, cell),
      };
      // The free-flight box keeps its exact walls (|v| < 650); everywhere else the skyline varies.
      let podiumFull: number | undefined;
      if (Math.abs(v) >= 650) {
        tower = applyYarn(tower, column, v, r);
        if (column === 0 && hash01(tower.x * 0.0057 + v * 0.0193 + r * 0.7 + 2.9) < PODIUM_SHARE) {
          let routeTop = 0;
          for (let dv = -450; dv <= 450; dv += 150) routeTop = Math.max(routeTop, routeAltitude(v + dv));
          const podium = Math.max(700, routeTop + PODIUM_ROUTE_CLEARANCE_M);
          if (podium < tower.height - PODIUM_MIN_DROP_M) {
            podiumFull = tower.height;
            tower = { ...tower, height: podium };
          }
        }
      }
      const half = Math.max(tower.width, tower.depth) * 0.5;
      if (Math.abs(tower.x) > 900 && intrudesOtherStretch(tower.x, tower.z, half)) continue;
      // T7-5: tighter S-bends — drop footprints that would fold back through a bend's centre.
      if (Math.abs(tower.x) > 600 && foldsInsideBend(tower.x, tower.z, half)) continue;
      if (podiumFull !== undefined) podiumLots.set(tower, podiumFull);
      towers.push(tower);
    }
  }

  const presented: SkyriverCityLayout = Object.freeze({
    seed: layout.seed,
    cell,
    maxHeight: SKYRIVER_PRESENTED_MAX_HEIGHT_M,
    towers: Object.freeze(towers),
    urbanGrid: deriveCityUrbanGrid(layout.seed),
  });
  presentedCache.set(layout.seed, presented);
  return presented;
}
