/**
 * @file districtDetailWindow.ts — the window of district detail rows the renderer holds.
 *
 * This module has no WebGL. It reads the rows of each macro cell from the pure generator
 * (world/districtDetail.ts), packs them into the typed arrays that the instance attributes of
 * districtDetailMesh.ts read, and keeps the cell states that say which rows are in the buffer.
 *
 * Cell states. A macro cell that holds a building is `outside` (no rows), `pending` (in the queue)
 * or `active` (its rows are in the buffer). A cell with no building is never queued. A cell becomes
 * pending when its centre lies within the load radius of the camera, in x and z. An active cell
 * becomes outside when its centre lies beyond the drop radius (1.15 times the load radius). A
 * pending cell that leaves the load radius becomes outside again, with no generator call.
 *
 * Activation. One update makes at most one pending cell active. The nearest pending cell goes first.
 * The generator runs as steps (world/districtDetail.ts, CellDetailJob). One update runs steps until its
 * time budget is spent, and it always runs one step. A cell that is not finished stays pending, and the
 * next update continues it. When the last step is done, the rows are packed at the end of the used block,
 * and the cell becomes active in the same call. So no cell is drawn with part of its rows.
 * A cell whose rows do not fit stays pending. That refusal stops every farther cell in that update,
 * so the nearest cells keep priority. A cell with more rows than the whole capacity can never fit.
 * It stays pending and is skipped, so it never blocks the others.
 *
 * Budget. An update does at most DISTRICT_DETAIL_BUDGET_MS of step work, measured on the clock of the
 * window (default performance.now), plus one step. fillNow has no budget. A cell in progress keeps its
 * turn until it finishes, so a cell that starts loading is not replaced by a nearer one.
 *
 * Buffer scheme. The active cells own consecutive blocks of rows, from row 0 up to `rowsInUse`. A
 * removal compacts the buffer: the blocks slide down in order of their start row, and the rows left
 * after the last block are zeroed. So the buffer holds exactly the rows of the active cells, with no
 * holes, and `rowsInUse` is the mesh count.
 *
 * Overflow. `overflowRows` sums the row counts of the cells that were refused for capacity, each
 * cell counted once per tier. `overflowCells` counts those cells. A refusal never throws.
 *
 * Precision. Every packed value is a 32-bit float, so a packed value is `Math.fround` of the
 * generator value. The shade and kind are small integers, exact in a float.
 */
import {
  SKYRIVER_DISTRICT_DETAIL_KINDS,
  SKYRIVER_DETAIL_DARK_SIGN_SHARE,
  SKYRIVER_DETAIL_NO_SHADE,
  SKYRIVER_DETAIL_WINDOW_SHADE_ROWS,
  startCellDetailJob,
  type CellDetail,
  type CellDetailJob,
} from '../world/districtDetail';
import { HERO_HORIZONTAL_CELLS, HERO_VERTICAL_CELLS } from '../world/signAtlasLayout';
import { URBAN_MACRO_CELL_M } from '../world/urbanGrid';
import { deriveUrbanBuildingIndex } from '../world/urbanMasses';
import { SKYRIVER_RENDER_DISTRICT_COUNT, SKYRIVER_RENDER_DISTRICT_DECK_Y, SKYRIVER_URBAN_DISTRICT_ID_BASE } from './districts';
import type { AtlasRect, SignAtlasLayout } from './signAtlas';
import { SKYRIVER_RENDER_DISTRICT_STREET_LAMP_RGB, WINDOW_PALETTE_SOURCES } from './windowPalette';

/** A named error. The message is `DISTRICT_DETAIL_WINDOW:<code>`, and `code` holds the code. */
export class DistrictDetailWindowError extends Error {
  readonly code: string;
  constructor(code: string) {
    super(`DISTRICT_DETAIL_WINDOW:${code}`);
    this.name = 'DistrictDetailWindowError';
    this.code = code;
  }
}

function fail(code: string): never {
  throw new DistrictDetailWindowError(code);
}

export type DetailRgb = readonly [number, number, number];

/** The generator signature the window calls. The default is deriveCellDetail. */
export type CellDetailGenerator = (seed: number, cellX: number, cellZ: number, density: number) => CellDetail;

/** The look tables the packer reads. Each one is a fixed table of the render layer. */
export interface DetailLook {
  /** Linear palette colour of each shade row, 12 rows (the order of SKYRIVER_DETAIL_WINDOW_SHADE_ROWS). */
  readonly shadeRgb: readonly DetailRgb[];
  /** Unit-luminance lamp colour of each renderer district, by renderer id (11 entries). */
  readonly lampRgb: readonly DetailRgb[];
  /** Ground deck top of each renderer district, metres, by renderer id (11 entries). */
  readonly deckY: readonly number[];
}

/** The look of the render layer. Built from the palette and district tables of T5. */
export const DISTRICT_DETAIL_LOOK: DetailLook = Object.freeze({
  shadeRgb: Object.freeze(WINDOW_PALETTE_SOURCES.map((source) => source.primary)),
  lampRgb: SKYRIVER_RENDER_DISTRICT_STREET_LAMP_RGB,
  deckY: SKYRIVER_RENDER_DISTRICT_DECK_Y,
});

/**
 * The floats per row of each buffer. A row is one slot in every buffer.
 *   centre:   centre x, y, z (metres).
 *   size:     width, height, depth (metres), the box convention of world/districtDetail.ts.
 *   meta:     yaw (radians), kind index, shade row (255 for none), seed in [0, 1).
 *   lamp:     lamp colour r, g, b (linear, unit luminance), ground deck Y (metres).
 *   sign:     the atlas rectangle of the row, u0, v0, u1, v1 (the AtlasRect convention). Zero for a row
 *             with no atlas art. A sign row (blade, billboard, roof sign) and a shopfront band have one.
 *   district: renderer district id, then 1 for a dark sign and 0 otherwise.
 */
export const DISTRICT_DETAIL_FLOATS = Object.freeze({ centre: 3, size: 3, meta: 4, lamp: 4, sign: 4, district: 2 });

export interface DetailRowBuffers {
  /** Rows the buffers can hold. Every buffer has exactly this many rows. */
  readonly capacity: number;
  readonly centre: Float32Array;
  readonly size: Float32Array;
  readonly meta: Float32Array;
  readonly lamp: Float32Array;
  readonly sign: Float32Array;
  readonly district: Float32Array;
}

/** The kinds that draw atlas art. Blades are vertical. Billboards, roof signs and shopfronts are horizontal. */
const SIGN_KIND_ORIENTATION: Readonly<Partial<Record<number, 'vertical' | 'horizontal'>>> = Object.freeze({
  0: 'horizontal', 2: 'vertical', 3: 'horizontal', 16: 'horizontal',
});
const KIND_SHOPFRONT = 0;
const KIND_BLADE_SIGN = 2;
const KIND_BILLBOARD = 3;
const KIND_ROOF_SIGN = 16;
const SIGN_CELL_SALT = 0x51a7;
const SIGN_DARK_SALT = 0x6d61;
const U32_RANGE = 4294967296;

/**
 * A 32-bit hash of a row seed and a salt (the murmur3 finaliser). It is pure: the same inputs give the
 * same output on every run. The salt separates the uses of one row seed.
 */
export function detailRowHash(rowSeed: number, salt: number): number {
  let h = (rowSeed ^ Math.imul(salt, 0x9e3779b1)) >>> 0;
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
}

/**
 * The atlas rectangle of a row, from its kind and its row seed. A blade takes a vertical cell. A billboard,
 * a roof sign and a shopfront band take a horizontal cell. Other kinds take no cell (undefined).
 * The cells are the ordinary pool of the avenue signs: the hero cells keep their reserved brand text.
 * Vertical pool: from HERO_VERTICAL_CELLS + 1 to the end (the avenue banner pool). Horizontal pool: from
 * HERO_HORIZONTAL_CELLS to the end (the avenue strip pool).
 */
export function signAtlasRectOf(layout: SignAtlasLayout, kind: number, rowSeed: number): AtlasRect | undefined {
  const orientation = SIGN_KIND_ORIENTATION[kind];
  if (orientation === undefined) return undefined;
  if (orientation === 'vertical') {
    const start = HERO_VERTICAL_CELLS + 1;
    const count = layout.vertical.length - start;
    if (count <= 0) fail(`SIGN_ATLAS_VERTICAL_POOL:${layout.vertical.length}`);
    return layout.vertical[start + (detailRowHash(rowSeed, SIGN_CELL_SALT + kind) % count)];
  }
  const start = HERO_HORIZONTAL_CELLS;
  const count = layout.horizontal.length - start;
  if (count <= 0) fail(`SIGN_ATLAS_HORIZONTAL_POOL:${layout.horizontal.length}`);
  return layout.horizontal[start + (detailRowHash(rowSeed, SIGN_CELL_SALT + kind) % count)];
}

/**
 * The interior tone of a shopfront glass, from the row seed. The seed fraction is rowSeed / 2^32, in [0, 1).
 * Each tone takes one third of the shopfront rows: a warm white below SHOPFRONT_TONE_SPLIT.warmBelow, a cool
 * white below SHOPFRONT_TONE_SPLIT.coolBelow, and the district shade from there on. The shader in
 * districtDetailMesh.ts reads the same two split points.
 */
export type ShopfrontTone = 'warm' | 'cool' | 'district';

export const SHOPFRONT_TONE_SPLIT = Object.freeze({ warmBelow: 1 / 3, coolBelow: 2 / 3 });

export function shopfrontToneOf(seedFraction: number): ShopfrontTone {
  if (!(seedFraction >= 0 && seedFraction < 1)) fail(`SHOPFRONT_TONE_SEED:${String(seedFraction)}`);
  if (seedFraction < SHOPFRONT_TONE_SPLIT.warmBelow) return 'warm';
  if (seedFraction < SHOPFRONT_TONE_SPLIT.coolBelow) return 'cool';
  return 'district';
}

/** True for an off sign. A dark sign is a dark case with a faint border. The share is SKYRIVER_DETAIL_DARK_SIGN_SHARE. */
export function signRowIsDark(kind: number, rowSeed: number): boolean {
  if (kind !== KIND_BLADE_SIGN && kind !== KIND_BILLBOARD && kind !== KIND_ROOF_SIGN) return false;
  return detailRowHash(rowSeed, SIGN_DARK_SALT) / U32_RANGE < SKYRIVER_DETAIL_DARK_SIGN_SHARE;
}

/** The kind indices that draw atlas art, for the tests. */
export const DETAIL_SIGN_KINDS = Object.freeze({ shopfront: KIND_SHOPFRONT, bladeSign: KIND_BLADE_SIGN, billboard: KIND_BILLBOARD, roofSign: KIND_ROOF_SIGN });

/** One tier's window values. `capacity` is the row limit of the window. */
export interface DetailTier {
  readonly radiusM: number;
  readonly density: number;
  readonly capacity: number;
}

export type DetailCellState = 'outside' | 'pending' | 'active';

/** The drop radius is this factor times the load radius. */
export const DISTRICT_DETAIL_DROP_FACTOR = 1.15;

/** The step work of one update call, in milliseconds. One step may run past it (see the header). */
export const DISTRICT_DETAIL_BUDGET_MS = 3;

/** A clock in milliseconds. The window reads it for the budget; a test passes its own. */
export type DetailClock = () => number;

/** A generator job for one cell (see CellDetailJob). The default is startCellDetailJob. */
export type CellDetailJobFactory = (seed: number, cellX: number, cellZ: number, density: number) => CellDetailJob;

/** A job that does its whole work in its first step. It wraps a one-shot generator. */
function oneShotJob(run: () => CellDetail): CellDetailJob {
  let detail: CellDetail | undefined;
  return {
    step: () => {
      if (detail === undefined) detail = run();
      return true;
    },
    result: () => {
      if (detail === undefined) throw new DistrictDetailWindowError('JOB_NOT_DONE');
      return detail;
    },
    phaseName: () => 'one-shot',
  };
}

export interface DistrictDetailWindowOptions {
  readonly seed: number;
  /** The row limit the buffers are allocated for. It is the largest capacity of any tier. */
  readonly maxCapacity: number;
  readonly tier: DetailTier;
  /** The rectangles of the avenue sign atlas. The rows take their cells from it. */
  readonly signLayout: SignAtlasLayout;
  /** A one-shot generator. Each cell is generated in one step. Ignored when jobFactory is given. */
  readonly generator?: CellDetailGenerator;
  /** The generator of a cell as steps. The default is startCellDetailJob (the real generator). */
  readonly jobFactory?: CellDetailJobFactory;
  readonly look?: DetailLook;
  /** The time budget of one update, in milliseconds. The default is DISTRICT_DETAIL_BUDGET_MS. */
  readonly budgetMs?: number;
  /** The clock of the budget. The default is performance.now. */
  readonly clock?: DetailClock;
}

/** The cell that is loading (its steps run, and its rows are not packed yet). */
interface LoadingCell {
  readonly cell: number;
  readonly run: CellDetailJob;
}

/** The block of one active cell. `start` and `rows` are in rows of the buffers. */
export interface DetailActiveBlock {
  readonly cellX: number;
  readonly cellZ: number;
  readonly start: number;
  readonly rows: number;
}

export interface DetailWindowStats {
  readonly radiusM: number;
  readonly density: number;
  readonly capacity: number;
  readonly buildingCells: number;
  readonly activeCells: number;
  readonly pendingCells: number;
  readonly rowsInUse: number;
  readonly overflowRows: number;
  readonly overflowCells: number;
  /** True while one cell is loading (its generator steps are not all run). Its rows are not in the buffer. */
  readonly loading: boolean;
}

/** The rows of one changed range of the buffers, in rows. The end is exclusive. */
export interface DetailDirtyRange {
  readonly start: number;
  readonly end: number;
}

const STATE_OUTSIDE = 0;
const STATE_PENDING = 1;
const STATE_ACTIVE = 2;
const SHADE_COUNT = SKYRIVER_DETAIL_WINDOW_SHADE_ROWS.length;
const U32_SCALE = 4294967296;

interface CellList {
  readonly count: number;
  readonly cellX: Int32Array;
  readonly cellZ: Int32Array;
  readonly centreX: Float64Array;
  readonly centreZ: Float64Array;
}

/** The cells that hold a building, in the index order of the urban building index. */
function buildingCellList(seed: number): CellList {
  const index = deriveUrbanBuildingIndex(seed);
  const cellX: number[] = [];
  const cellZ: number[] = [];
  for (const key of index.byCell.keys()) {
    const parts = key.split(',');
    const x = Number(parts[0]);
    const z = Number(parts[1]);
    if (!Number.isInteger(x) || !Number.isInteger(z)) fail(`CELL_KEY:${key}`);
    cellX.push(x);
    cellZ.push(z);
  }
  const count = cellX.length;
  const centreX = new Float64Array(count);
  const centreZ = new Float64Array(count);
  for (let i = 0; i < count; i += 1) {
    centreX[i] = (cellX[i]! + 0.5) * URBAN_MACRO_CELL_M;
    centreZ[i] = (cellZ[i]! + 0.5) * URBAN_MACRO_CELL_M;
  }
  return Object.freeze({ count, cellX: Int32Array.from(cellX), cellZ: Int32Array.from(cellZ), centreX, centreZ });
}

function assertTier(tier: DetailTier, maxCapacity: number): void {
  if (!(tier.radiusM > 0)) fail(`TIER_RADIUS:${String(tier.radiusM)}`);
  if (!Number.isFinite(tier.density) || tier.density < 0 || tier.density > 1) fail(`TIER_DENSITY:${String(tier.density)}`);
  if (!Number.isInteger(tier.capacity) || tier.capacity < 1) fail(`TIER_CAPACITY:${String(tier.capacity)}`);
  if (tier.capacity > maxCapacity) fail(`TIER_CAPACITY_ABOVE_BUFFER:${tier.capacity}:${maxCapacity}`);
}

function assertLook(look: DetailLook): void {
  if (look.shadeRgb.length !== SHADE_COUNT) fail(`LOOK_SHADE_COUNT:${look.shadeRgb.length}`);
  if (look.lampRgb.length !== SKYRIVER_RENDER_DISTRICT_COUNT) fail(`LOOK_LAMP_COUNT:${look.lampRgb.length}`);
  if (look.deckY.length !== SKYRIVER_RENDER_DISTRICT_COUNT) fail(`LOOK_DECK_COUNT:${look.deckY.length}`);
}

function sameTier(a: DetailTier, b: DetailTier): boolean {
  return a.radiusM === b.radiusM && a.density === b.density && a.capacity === b.capacity;
}

export class DistrictDetailWindow {
  readonly seed: number;
  readonly buffers: DetailRowBuffers;
  private readonly look: DetailLook;
  private readonly signLayout: SignAtlasLayout;
  private readonly cells: CellList;
  private tierValue: DetailTier;

  /** Per cell: state, first row and row count while active, and the known row count (-1 = unknown). */
  private readonly state: Uint8Array;
  private readonly start: Int32Array;
  private readonly rows: Int32Array;
  private readonly known: Int32Array;
  private readonly refused: Uint8Array;
  private readonly dist2: Float64Array;
  private readonly removals: Int32Array;
  /** The active cells, by index into the cell list. Sorted by start row only during compaction. */
  private active: number[] = [];
  /** The one cell that is loading, or null. */
  private loading: LoadingCell | null = null;
  private readonly jobFactory: CellDetailJobFactory;
  private readonly budgetMs: number;
  private readonly clock: DetailClock;

  private used = 0;
  private overflowRows = 0;
  private overflowCells = 0;
  private dirty: { start: number; end: number } | null = null;

  constructor(options: DistrictDetailWindowOptions) {
    if (!Number.isInteger(options.maxCapacity) || options.maxCapacity < 1) {
      fail(`MAX_CAPACITY:${String(options.maxCapacity)}`);
    }
    assertTier(options.tier, options.maxCapacity);
    this.seed = options.seed;
    if (options.jobFactory !== undefined) {
      this.jobFactory = options.jobFactory;
    } else if (options.generator !== undefined) {
      const generator = options.generator;
      this.jobFactory = (seed, cellX, cellZ, density) => oneShotJob(() => generator(seed, cellX, cellZ, density));
    } else {
      this.jobFactory = startCellDetailJob;
    }
    this.budgetMs = options.budgetMs ?? DISTRICT_DETAIL_BUDGET_MS;
    if (!(this.budgetMs >= 0)) fail(`BUDGET_MS:${String(this.budgetMs)}`);
    this.clock = options.clock ?? (() => performance.now());
    this.look = options.look ?? DISTRICT_DETAIL_LOOK;
    assertLook(this.look);
    if (options.signLayout.vertical.length === 0 || options.signLayout.horizontal.length === 0) fail('SIGN_LAYOUT_EMPTY');
    this.signLayout = options.signLayout;
    this.tierValue = options.tier;
    const n = options.maxCapacity;
    this.buffers = Object.freeze({
      capacity: n,
      centre: new Float32Array(n * DISTRICT_DETAIL_FLOATS.centre),
      size: new Float32Array(n * DISTRICT_DETAIL_FLOATS.size),
      meta: new Float32Array(n * DISTRICT_DETAIL_FLOATS.meta),
      lamp: new Float32Array(n * DISTRICT_DETAIL_FLOATS.lamp),
      sign: new Float32Array(n * DISTRICT_DETAIL_FLOATS.sign),
      district: new Float32Array(n * DISTRICT_DETAIL_FLOATS.district),
    });
    this.cells = buildingCellList(options.seed);
    const cellCount = this.cells.count;
    this.state = new Uint8Array(cellCount);
    this.start = new Int32Array(cellCount);
    this.rows = new Int32Array(cellCount);
    this.known = new Int32Array(cellCount).fill(-1);
    this.refused = new Uint8Array(cellCount);
    this.dist2 = new Float64Array(cellCount);
    this.removals = new Int32Array(cellCount);
  }

  get tier(): DetailTier {
    return this.tierValue;
  }

  /** Rows in use. The buffers hold rows 0 .. rowsInUse() - 1. */
  rowsInUse(): number {
    return this.used;
  }

  /** The number of cells that hold a building. A cell with no building is never loaded. */
  buildingCellCount(): number {
    return this.cells.count;
  }

  stats(): DetailWindowStats {
    let active = 0;
    let pending = 0;
    for (let i = 0; i < this.cells.count; i += 1) {
      if (this.state[i] === STATE_ACTIVE) active += 1;
      else if (this.state[i] === STATE_PENDING) pending += 1;
    }
    return Object.freeze({
      radiusM: this.tierValue.radiusM,
      density: this.tierValue.density,
      capacity: this.tierValue.capacity,
      buildingCells: this.cells.count,
      activeCells: active,
      pendingCells: pending,
      rowsInUse: this.used,
      overflowRows: this.overflowRows,
      overflowCells: this.overflowCells,
      loading: this.loading !== null,
    });
  }

  /** The cell that is loading now, or undefined when none loads. */
  loadingCell(): { readonly cellX: number; readonly cellZ: number } | undefined {
    if (this.loading === null) return undefined;
    return { cellX: this.cells.cellX[this.loading.cell]!, cellZ: this.cells.cellZ[this.loading.cell]! };
  }

  /** The state of one building cell, or `undefined` for a cell that holds no building. */
  stateOf(cellX: number, cellZ: number): DetailCellState | undefined {
    const i = this.indexOfCell(cellX, cellZ);
    if (i < 0) return undefined;
    return this.stateName(this.state[i]!);
  }

  /** The active blocks, in buffer order (ascending start row). */
  activeBlocks(): readonly DetailActiveBlock[] {
    const order = [...this.active].sort((a, b) => this.start[a]! - this.start[b]!);
    return Object.freeze(order.map((i) => Object.freeze({
      cellX: this.cells.cellX[i]!,
      cellZ: this.cells.cellZ[i]!,
      start: this.start[i]!,
      rows: this.rows[i]!,
    })));
  }

  /** The rows that changed since the last call, in rows. Null when nothing changed. Clears the range. */
  takeDirtyRange(): DetailDirtyRange | null {
    const range = this.dirty;
    this.dirty = null;
    return range === null ? null : Object.freeze({ start: range.start, end: range.end });
  }

  /**
   * Switches to a new tier. The window clears: every cell goes outside, and the next updates load
   * the cells again, one per update. A tier equal to the current one changes nothing.
   */
  setTier(tier: DetailTier): void {
    assertTier(tier, this.buffers.capacity);
    if (sameTier(tier, this.tierValue)) return;
    this.tierValue = tier;
    this.state.fill(STATE_OUTSIDE);
    this.start.fill(0);
    this.rows.fill(0);
    this.known.fill(-1);
    this.refused.fill(0);
    this.active = [];
    this.used = 0;
    this.overflowRows = 0;
    this.overflowCells = 0;
    this.dirty = null;
    this.loading = null;
  }

  /**
   * Makes the window match the camera. The call runs at most the budget of step work (budgetMs), plus one step.
   * At most one pending cell becomes active in one call. Read the state with stats() or stateOf().
   */
  update(cameraX: number, cameraZ: number): void {
    this.advance(cameraX, cameraZ, this.budgetMs);
  }

  /**
   * Calls the update until no state changes and no cell is loading. Used at boot, so the window is full before
   * the first frame. It has no budget: each cell loads in one call.
   */
  fillNow(cameraX: number, cameraZ: number): void {
    const limit = 4 * this.cells.count + 8;
    for (let step = 0; step < limit; step += 1) {
      if (this.advance(cameraX, cameraZ, Infinity) === 0) return;
    }
    fail(`FILL_DID_NOT_SETTLE:${limit}`);
  }

  /** One call: the states follow the camera, then a load runs within the budget. Returns the number of changes. */
  private advance(cameraX: number, cameraZ: number, budgetMs: number): number {
    const changes = this.refresh(cameraX, cameraZ);
    return changes + this.loadWithin(this.clock() + budgetMs);
  }

  /** Moves every cell to the state its distance says. Returns the number of state changes. */
  private refresh(cameraX: number, cameraZ: number): number {
    const radius = this.tierValue.radiusM;
    const load2 = radius * radius;
    const drop = radius * DISTRICT_DETAIL_DROP_FACTOR;
    const drop2 = drop * drop;
    let changes = 0;
    let removed = 0;

    for (let i = 0; i < this.cells.count; i += 1) {
      const dx = this.cells.centreX[i]! - cameraX;
      const dz = this.cells.centreZ[i]! - cameraZ;
      const d2 = dx * dx + dz * dz;
      this.dist2[i] = d2;
      const st = this.state[i];
      if (st === STATE_ACTIVE) {
        if (d2 > drop2) {
          this.removals[removed] = i;
          removed += 1;
        }
      } else if (st === STATE_PENDING) {
        if (d2 > load2) {
          this.state[i] = STATE_OUTSIDE;
          changes += 1;
        }
      } else if (d2 <= load2) {
        this.state[i] = STATE_PENDING;
        changes += 1;
      }
    }

    if (removed > 0) {
      for (let r = 0; r < removed; r += 1) {
        const i = this.removals[r]!;
        this.state[i] = STATE_OUTSIDE;
        this.active.splice(this.active.indexOf(i), 1);
        changes += 1;
      }
      this.compact();
    }

    // A loading cell that left the load radius is dropped. Its steps are discarded, and no row of it is in the buffer.
    if (this.loading !== null && this.state[this.loading.cell] !== STATE_PENDING) this.loading = null;
    return changes;
  }

  /**
   * Runs the steps of the loading cell until the deadline (at least one step), and activates the cell when its
   * steps are done. Starts the nearest pending cell when none loads. Returns 1 when a cell became active, else 0.
   */
  private loadWithin(deadline: number): number {
    const capacity = this.tierValue.capacity;
    for (;;) {
      if (this.loading === null) {
        const i = this.nearestPending(capacity);
        if (i < 0) return 0;
        const known = this.known[i]!;
        if (known >= 0 && this.used + known > capacity) {
          this.markRefused(i);
          return 0;
        }
        this.loading = { cell: i, run: this.startJob(i) };
      }
      const loading = this.loading;
      let finished = false;
      do {
        finished = loading.run.step();
      } while (!finished && this.clock() < deadline);
      if (!finished) return 0;
      this.loading = null;
      const detail = loading.run.result();
      this.known[loading.cell] = detail.rowCount;
      if (detail.rowCount > capacity) {
        this.markRefused(loading.cell);
        continue;
      }
      if (this.used + detail.rowCount > capacity) {
        this.markRefused(loading.cell);
        return 0;
      }
      this.place(loading.cell, detail);
      return 1;
    }
  }

  private startJob(i: number): CellDetailJob {
    return this.jobFactory(this.seed, this.cells.cellX[i]!, this.cells.cellZ[i]!, this.tierValue.density);
  }

  /** The pending cell nearest to the camera, skipping cells the capacity can never hold. -1 for none. */
  private nearestPending(capacity: number): number {
    let best = -1;
    let bestD2 = Infinity;
    for (let i = 0; i < this.cells.count; i += 1) {
      if (this.state[i] !== STATE_PENDING) continue;
      const known = this.known[i]!;
      if (known > capacity) continue;
      const d2 = this.dist2[i]!;
      if (best < 0 || d2 < bestD2) {
        best = i;
        bestD2 = d2;
      }
    }
    return best;
  }

  private markRefused(i: number): void {
    if (this.refused[i] === 1) return;
    this.refused[i] = 1;
    this.overflowCells += 1;
    this.overflowRows += this.known[i]!;
  }

  /** Packs the rows of one cell at the end of the used block, and marks the cell active. */
  private place(i: number, detail: CellDetail): void {
    const first = this.used;
    this.packRows(detail, first);
    this.state[i] = STATE_ACTIVE;
    this.start[i] = first;
    this.rows[i] = detail.rowCount;
    this.known[i] = detail.rowCount;
    this.active.push(i);
    this.used = first + detail.rowCount;
    this.markDirty(first, this.used);
  }

  /** Slides the active blocks down in start-row order, then zeroes the rows past the new end. */
  private compact(): void {
    const oldUsed = this.used;
    this.active.sort((a, b) => this.start[a]! - this.start[b]!);
    let write = 0;
    let firstChanged = -1;
    for (const i of this.active) {
      const from = this.start[i]!;
      const n = this.rows[i]!;
      if (from !== write) {
        if (firstChanged < 0) firstChanged = write;
        this.moveRows(from, write, n);
        this.start[i] = write;
      }
      write += n;
    }
    if (oldUsed > write) {
      this.zeroRows(write, oldUsed);
      if (firstChanged < 0) firstChanged = write;
    }
    this.used = write;
    if (firstChanged >= 0) this.markDirty(firstChanged, oldUsed);
  }

  private markDirty(start: number, end: number): void {
    if (end <= start) return;
    if (this.dirty === null) {
      this.dirty = { start, end };
    } else {
      this.dirty = { start: Math.min(this.dirty.start, start), end: Math.max(this.dirty.end, end) };
    }
  }

  private indexOfCell(cellX: number, cellZ: number): number {
    for (let i = 0; i < this.cells.count; i += 1) {
      if (this.cells.cellX[i] === cellX && this.cells.cellZ[i] === cellZ) return i;
    }
    return -1;
  }

  private stateName(st: number): DetailCellState {
    if (st === STATE_ACTIVE) return 'active';
    if (st === STATE_PENDING) return 'pending';
    return 'outside';
  }

  private moveRows(from: number, to: number, count: number): void {
    const b = this.buffers;
    const f = DISTRICT_DETAIL_FLOATS;
    b.centre.copyWithin(to * f.centre, from * f.centre, (from + count) * f.centre);
    b.size.copyWithin(to * f.size, from * f.size, (from + count) * f.size);
    b.meta.copyWithin(to * f.meta, from * f.meta, (from + count) * f.meta);
    b.lamp.copyWithin(to * f.lamp, from * f.lamp, (from + count) * f.lamp);
    b.sign.copyWithin(to * f.sign, from * f.sign, (from + count) * f.sign);
    b.district.copyWithin(to * f.district, from * f.district, (from + count) * f.district);
  }

  private zeroRows(from: number, to: number): void {
    const b = this.buffers;
    const f = DISTRICT_DETAIL_FLOATS;
    b.centre.fill(0, from * f.centre, to * f.centre);
    b.size.fill(0, from * f.size, to * f.size);
    b.meta.fill(0, from * f.meta, to * f.meta);
    b.lamp.fill(0, from * f.lamp, to * f.lamp);
    b.sign.fill(0, from * f.sign, to * f.sign);
    b.district.fill(0, from * f.district, to * f.district);
  }

  /** Writes the rows of one cell at `first`. Every value is validated before it is written. */
  private packRows(detail: CellDetail, first: number): void {
    const n = detail.rowCount;
    if (first + n > this.buffers.capacity) fail(`PACK_CAPACITY:${first + n}:${this.buffers.capacity}`);
    const b = this.buffers;
    for (let j = 0; j < n; j += 1) {
      const s = first + j;
      const kindIndex = detail.kind[j]!;
      const kind = SKYRIVER_DISTRICT_DETAIL_KINDS[kindIndex];
      if (kind === undefined) fail(`KIND:${kindIndex}`);
      const shade = detail.shade[j]!;
      if (kind.emissive) {
        // A lamp head is the one emissive kind that may be unlit (NO_SHADE), when its lamp state is off.
        const unlit = kind.unlitAllowed === true && shade === SKYRIVER_DETAIL_NO_SHADE;
        if (!unlit && !(shade < SHADE_COUNT)) fail(`EMISSIVE_SHADE:${kind.name}:${shade}`);
      } else if (shade !== SKYRIVER_DETAIL_NO_SHADE) {
        fail(`STRUCTURAL_SHADE:${kind.name}:${shade}`);
      }
      const district = SKYRIVER_URBAN_DISTRICT_ID_BASE + detail.districtIndex[j]!;
      const lamp = this.look.lampRgb[district];
      const deck = this.look.deckY[district];
      if (lamp === undefined || deck === undefined) fail(`DISTRICT:${district}`);

      const c = s * DISTRICT_DETAIL_FLOATS.centre;
      b.centre[c] = Math.fround(detail.centreX[j]!);
      b.centre[c + 1] = Math.fround(detail.centreY[j]!);
      b.centre[c + 2] = Math.fround(detail.centreZ[j]!);

      const z = s * DISTRICT_DETAIL_FLOATS.size;
      b.size[z] = Math.fround(detail.sizeWidth[j]!);
      b.size[z + 1] = Math.fround(detail.sizeHeight[j]!);
      b.size[z + 2] = Math.fround(detail.sizeDepth[j]!);

      const m = s * DISTRICT_DETAIL_FLOATS.meta;
      b.meta[m] = Math.fround(detail.yawRad[j]!);
      b.meta[m + 1] = kindIndex;
      b.meta[m + 2] = shade;
      b.meta[m + 3] = Math.fround(detail.rowSeed[j]! / U32_SCALE);

      const l = s * DISTRICT_DETAIL_FLOATS.lamp;
      b.lamp[l] = lamp[0];
      b.lamp[l + 1] = lamp[1];
      b.lamp[l + 2] = lamp[2];
      b.lamp[l + 3] = deck;

      // The atlas rectangle. A row with no atlas art writes zeros, so an old value never survives.
      const sg = s * DISTRICT_DETAIL_FLOATS.sign;
      const rect = signAtlasRectOf(this.signLayout, kindIndex, detail.rowSeed[j]!);
      const uv = rect ?? [0, 0, 0, 0];
      b.sign[sg] = Math.fround(uv[0]);
      b.sign[sg + 1] = Math.fround(uv[1]);
      b.sign[sg + 2] = Math.fround(uv[2]);
      b.sign[sg + 3] = Math.fround(uv[3]);

      const dk = s * DISTRICT_DETAIL_FLOATS.district;
      b.district[dk] = district;
      b.district[dk + 1] = signRowIsDark(kindIndex, detail.rowSeed[j]!) ? 1 : 0;
    }
  }
}
