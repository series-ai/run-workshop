/**
 * @file districtDetailWindow.test.ts — checks the district detail window of seed 424242.
 *
 * The checks run on the real generator (deriveCellDetail) and on the real building index. The one
 * injected generator (DW-g) throws a named error. No GPU is used. The expected rows are built here,
 * from the generator columns, with Math.fround for each 32-bit value. The window's own packing code
 * is not used to build an expected value.
 *
 * Precision. Every packed value is a 32-bit float. A packed value must equal Math.fround of the
 * generator value, exactly. The relative error of a stored value is at most 2^-24.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { SKYRIVER_QUALITY_STEPS } from '../src/main';
import { SKYRIVER_RENDER_DISTRICT_DECK_Y, SKYRIVER_URBAN_DISTRICT_ID_BASE } from '../src/render/districts';
import {
  DISTRICT_DETAIL_FLOATS,
  DistrictDetailWindow,
  signAtlasRectOf,
  signRowIsDark,
  DistrictDetailWindowError,
  DISTRICT_DETAIL_DROP_FACTOR,
  DETAIL_SIGN_KINDS,
  SHOPFRONT_TONE_SPLIT,
  shopfrontToneOf,
  type CellDetailJobFactory,
  type DetailTier,
  type DetailActiveBlock,
} from '../src/render/districtDetailWindow';
import { deriveSignAtlasLayout } from '../src/render/signAtlas';
import { SKYRIVER_RENDER_DISTRICT_STREET_LAMP_RGB } from '../src/render/windowPalette';
import { deriveCellDetail, startCellDetailJob, type CellDetail, type CellDetailJob } from '../src/world/districtDetail';
import { URBAN_MACRO_CELL_M } from '../src/world/urbanGrid';
import { deriveUrbanBuildingIndex } from '../src/world/urbanMasses';

const SEED = 424242;
const SIGN_LAYOUT = deriveSignAtlasLayout();
// T7s layout: centre 3, size 3, meta 4, lamp 4, sign 4 (atlas rectangle), district 2 (id, dark flag).
const FLOATS_PER_ROW = DISTRICT_DETAIL_FLOATS.centre + DISTRICT_DETAIL_FLOATS.size + DISTRICT_DETAIL_FLOATS.meta
  + DISTRICT_DETAIL_FLOATS.lamp + DISTRICT_DETAIL_FLOATS.sign + DISTRICT_DETAIL_FLOATS.district;
const HIGH: DetailTier = { radiusM: 2600, density: 1, capacity: 120000 };
const LOW: DetailTier = { radiusM: 1000, density: 0.25, capacity: 16000 };
/** The dense district camera: neon-market street (tour stop street-neon-market). */
const DENSE = { x: -9280, z: -9280 };
/** The building cells of seed 424242, from the urban building index. Set in beforeAll. */
let buildingCells: { cellX: number; cellZ: number; centreX: number; centreZ: number }[] = [];

interface Cell { readonly cellX: number; readonly cellZ: number }

function cellCentre(cell: Cell): { x: number; z: number } {
  return { x: (cell.cellX + 0.5) * URBAN_MACRO_CELL_M, z: (cell.cellZ + 0.5) * URBAN_MACRO_CELL_M };
}

function planarDistance(cell: Cell, x: number, z: number): number {
  const c = cellCentre(cell);
  return Math.hypot(c.x - x, c.z - z);
}

function cellKey(cell: Cell): string {
  return `${cell.cellX},${cell.cellZ}`;
}

function canonical<T extends Cell>(cells: readonly T[]): T[] {
  return [...cells].sort((a, b) => (a.cellX - b.cellX) || (a.cellZ - b.cellZ));
}

/** The building cells whose centre lies within `radius` of (x, z), in x and z. */
function cellsWithin(x: number, z: number, radius: number): Cell[] {
  return buildingCells
    .filter((c) => planarDistance(c, x, z) <= radius)
    .map((c) => ({ cellX: c.cellX, cellZ: c.cellZ }));
}

/** The expected 20 floats of each row of one generator cell, in the buffer order. */
function expectedRowFloats(detail: CellDetail): Float32Array {
  const out = new Float32Array(detail.rowCount * FLOATS_PER_ROW);
  for (let j = 0; j < detail.rowCount; j += 1) {
    const o = j * FLOATS_PER_ROW;
    const district = SKYRIVER_URBAN_DISTRICT_ID_BASE + detail.districtIndex[j]!;
    const lamp = SKYRIVER_RENDER_DISTRICT_STREET_LAMP_RGB[district]!;
    out[o] = Math.fround(detail.centreX[j]!);
    out[o + 1] = Math.fround(detail.centreY[j]!);
    out[o + 2] = Math.fround(detail.centreZ[j]!);
    out[o + 3] = Math.fround(detail.sizeWidth[j]!);
    out[o + 4] = Math.fround(detail.sizeHeight[j]!);
    out[o + 5] = Math.fround(detail.sizeDepth[j]!);
    out[o + 6] = Math.fround(detail.yawRad[j]!);
    out[o + 7] = detail.kind[j]!;
    out[o + 8] = detail.shade[j]!;
    out[o + 9] = Math.fround(detail.rowSeed[j]! / 4294967296);
    out[o + 10] = lamp[0];
    out[o + 11] = lamp[1];
    out[o + 12] = lamp[2];
    out[o + 13] = SKYRIVER_RENDER_DISTRICT_DECK_Y[district]!;
    const rect = signAtlasRectOf(SIGN_LAYOUT, detail.kind[j]!, detail.rowSeed[j]!);
    const uv = rect ?? [0, 0, 0, 0];
    for (let k = 0; k < 4; k += 1) out[o + 14 + k] = Math.fround(uv[k]!);
    out[o + 18] = district;
    out[o + 19] = signRowIsDark(detail.kind[j]!, detail.rowSeed[j]!) ? 1 : 0;
  }
  return out;
}

/** The 20 floats of each row of one block of the window, read from the buffers. */
function windowRowFloats(window: DistrictDetailWindow, block: DetailActiveBlock): Float32Array {
  const b = window.buffers;
  const out = new Float32Array(block.rows * FLOATS_PER_ROW);
  for (let j = 0; j < block.rows; j += 1) {
    const s = block.start + j;
    const o = j * FLOATS_PER_ROW;
    out.set(b.centre.subarray(s * 3, s * 3 + 3), o);
    out.set(b.size.subarray(s * 3, s * 3 + 3), o + 3);
    out.set(b.meta.subarray(s * 4, s * 4 + 4), o + 6);
    out.set(b.lamp.subarray(s * 4, s * 4 + 4), o + 10);
    out.set(b.sign.subarray(s * 4, s * 4 + 4), o + 14);
    out.set(b.district.subarray(s * 2, s * 2 + 2), o + 18);
  }
  return out;
}

/** A stable 64-bit digest over the bytes of a float array: two FNV-1a lanes, 16 hex digits. */
function digestFloats(values: Float32Array): string {
  const bytes = new Uint8Array(values.buffer, values.byteOffset, values.byteLength);
  let a = 0x811c9dc5;
  let b = 0x9e3779b9;
  for (let i = 0; i < bytes.length; i += 1) {
    a = Math.imul(a ^ bytes[i]!, 0x01000193) >>> 0;
    b = Math.imul(b ^ bytes[i]!, 0x01000193) >>> 0;
  }
  return a.toString(16).padStart(8, '0') + b.toString(16).padStart(8, '0');
}

/** The digest of the window's active rows, in canonical cell order. */
function windowDigest(window: DistrictDetailWindow): string {
  const blocks = canonical(window.activeBlocks());
  const parts = blocks.map((block) => windowRowFloats(window, block));
  return digestFloats(concat(parts));
}

/** The digest of the generator rows of the given cells, at one density, in canonical cell order. */
function generatorDigest(cells: readonly Cell[], density: number): { digest: string; rows: number } {
  const parts: Float32Array[] = [];
  let rows = 0;
  for (const cell of canonical(cells)) {
    const detail = deriveCellDetail(SEED, cell.cellX, cell.cellZ, density);
    rows += detail.rowCount;
    parts.push(expectedRowFloats(detail));
  }
  return { digest: digestFloats(concat(parts)), rows };
}

function concat(parts: readonly Float32Array[]): Float32Array {
  const total = parts.reduce((sum, p) => sum + p.length, 0);
  const out = new Float32Array(total);
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

/** The active cells of a window as cell records, in canonical order. */
function activeCells(window: DistrictDetailWindow): Cell[] {
  return canonical(window.activeBlocks().map((b) => ({ cellX: b.cellX, cellZ: b.cellZ })));
}

function expectSameCells(actual: readonly Cell[], expected: readonly Cell[]): void {
  expect(actual.map(cellKey)).toEqual(canonical(expected).map(cellKey));
}

/** Checks that the active blocks tile [0, rowsInUse) with no hole and no overlap. */
function expectDenseBlocks(window: DistrictDetailWindow): void {
  let next = 0;
  for (const block of window.activeBlocks()) {
    expect(block.start).toBe(next);
    next += block.rows;
  }
  expect(next).toBe(window.rowsInUse());
}

beforeAll(() => {
  const index = deriveUrbanBuildingIndex(SEED);
  buildingCells = [...index.byCell.keys()].map((key) => {
    const [a, b] = key.split(',').map(Number) as [number, number];
    const c = cellCentre({ cellX: a, cellZ: b });
    return { cellX: a, cellZ: b, centreX: c.x, centreZ: c.z };
  });
}, 180_000);

describe('districtDetailWindow (T7 stage 2)', () => {
  it('DW-a: a complete fill loads exactly the building cells within the load radius, with their rows', () => {
    const window = new DistrictDetailWindow({ signLayout: SIGN_LAYOUT, seed: SEED, maxCapacity: HIGH.capacity, tier: HIGH });
    window.fillNow(DENSE.x, DENSE.z);

    const expected = cellsWithin(DENSE.x, DENSE.z, HIGH.radiusM);
    expect(expected.length).toBeGreaterThan(5);
    expectSameCells(activeCells(window), expected);
    expect(window.stats().pendingCells).toBe(0);

    let rows = 0;
    for (const cell of expected) rows += deriveCellDetail(SEED, cell.cellX, cell.cellZ, HIGH.density).rowCount;
    expect(window.rowsInUse()).toBe(rows);
    expect(window.stats().rowsInUse).toBe(rows);
    expectDenseBlocks(window);
    expect(window.takeDirtyRange()).not.toBeNull();
  }, 180_000);

  it('DW-b: a cell between the load and drop radius stays active; beyond the drop radius it leaves and the buffer holds the rest', () => {
    const window = new DistrictDetailWindow({ signLayout: SIGN_LAYOUT, seed: SEED, maxCapacity: HIGH.capacity, tier: HIGH });
    window.fillNow(DENSE.x, DENSE.z);
    const before = activeCells(window);
    // Pick an active cell that lies well inside the window, and keep it in the frame of each move.
    const probe = before.find((c) => planarDistance(c, DENSE.x, DENSE.z) < 800)!;
    expect(probe).toBeDefined();
    const centre = cellCentre(probe);
    const R = HIGH.radiusM;
    const drop = R * DISTRICT_DETAIL_DROP_FACTOR;

    // Camera B: the probe centre lies at 1.07 R, between R and the drop radius 1.15 R.
    const bx = centre.x - R * 1.07;
    const bz = centre.z;
    expect(Math.hypot(bx - centre.x, bz - centre.z)).toBeCloseTo(R * 1.07, 6);
    window.fillNow(bx, bz);
    expect(window.stateOf(probe.cellX, probe.cellZ)).toBe('active');

    // Camera D: the dense spire-core street. The probe centre lies beyond the drop radius from it.
    const dx = -9280;
    const dz = -4160;
    window.fillNow(dx, dz);
    expect(Math.hypot(dx - centre.x, dz - centre.z)).toBeGreaterThan(drop);
    expect(window.stateOf(probe.cellX, probe.cellZ)).toBe('outside');

    // The buffer holds exactly the rows of the cells still active, in canonical order.
    const still = activeCells(window);
    expect(still.length).toBeGreaterThan(0);
    expectDenseBlocks(window);
    const got = generatorDigest(still, HIGH.density);
    expect(windowDigest(window)).toBe(got.digest);
    expect(window.rowsInUse()).toBe(got.rows);
  }, 180_000);

  it('DW-c: one update call makes at most one cell active', () => {
    // With no budget, one call finishes one cell (the T7 rule). The budget is tested in DW-l.
    const window = new DistrictDetailWindow({ signLayout: SIGN_LAYOUT, seed: SEED, maxCapacity: HIGH.capacity, tier: HIGH, budgetMs: Infinity });
    let previous = 0;
    for (let k = 0; k < 6; k += 1) {
      window.update(DENSE.x, DENSE.z);
      const active = window.stats().activeCells;
      expect(active - previous).toBeLessThanOrEqual(1);
      previous = active;
    }
    expect(previous).toBe(6);
    expect(window.stats().pendingCells).toBeGreaterThan(0);
    // With a zero budget, one call runs one step, and no call activates two cells.
    let now = 0;
    const slow = new DistrictDetailWindow({ signLayout: SIGN_LAYOUT, seed: SEED, maxCapacity: HIGH.capacity, tier: HIGH, budgetMs: 0, clock: () => now });
    let before = 0;
    for (let k = 0; k < 400; k += 1) {
      slow.update(DENSE.x, DENSE.z);
      const active = slow.stats().activeCells;
      expect(active - before).toBeLessThanOrEqual(1);
      before = active;
    }
    expect(before).toBeGreaterThan(0);
  }, 180_000);

  it('DW-d: a capacity of 500 keeps the nearest cells, counts overflow, and never throws', () => {
    const cap = 500;
    const window = new DistrictDetailWindow({ signLayout: SIGN_LAYOUT,
      seed: SEED,
      maxCapacity: HIGH.capacity,
      tier: { radiusM: HIGH.radiusM, density: 1, capacity: cap },
    });
    expect(() => window.fillNow(DENSE.x, DENSE.z)).not.toThrow();

    expect(window.rowsInUse()).toBeLessThanOrEqual(cap);
    expect(window.stats().overflowRows).toBeGreaterThan(0);
    expect(window.stats().overflowCells).toBeGreaterThan(0);
    expect(window.stats().pendingCells).toBeGreaterThan(0);
    expectDenseBlocks(window);

    // Strict nearest-first: walk the in-radius cells by distance. A cell larger than the capacity is
    // skipped. The first cell that does not fit stops the walk.
    const sorted = cellsWithin(DENSE.x, DENSE.z, HIGH.radiusM)
      .map((cell) => ({ cell, distance: planarDistance(cell, DENSE.x, DENSE.z), rows: deriveCellDetail(SEED, cell.cellX, cell.cellZ, 1).rowCount }))
      .sort((a, b) => a.distance - b.distance);
    const expected: Cell[] = [];
    let used = 0;
    for (const entry of sorted) {
      if (entry.rows > cap) continue;
      if (used + entry.rows > cap) break;
      used += entry.rows;
      expected.push(entry.cell);
    }
    expectSameCells(activeCells(window), expected);
    expect(window.rowsInUse()).toBe(used);
    expect(windowDigest(window)).toBe(generatorDigest(expected, 1).digest);
  }, 180_000);

  it('DW-e: high, then low, then high again: each refill matches the generator at its density and radius', () => {
    const window = new DistrictDetailWindow({ signLayout: SIGN_LAYOUT, seed: SEED, maxCapacity: HIGH.capacity, tier: HIGH });
    window.fillNow(DENSE.x, DENSE.z);
    expect(windowDigest(window)).toBe(generatorDigest(cellsWithin(DENSE.x, DENSE.z, HIGH.radiusM), HIGH.density).digest);

    window.setTier(LOW);
    expect(window.rowsInUse()).toBe(0);
    window.fillNow(DENSE.x, DENSE.z);
    const low = cellsWithin(DENSE.x, DENSE.z, LOW.radiusM);
    expectSameCells(activeCells(window), low);
    expect(windowDigest(window)).toBe(generatorDigest(low, LOW.density).digest);
    expect(window.rowsInUse()).toBe(generatorDigest(low, LOW.density).rows);

    window.setTier(HIGH);
    window.fillNow(DENSE.x, DENSE.z);
    const high = cellsWithin(DENSE.x, DENSE.z, HIGH.radiusM);
    expectSameCells(activeCells(window), high);
    expect(windowDigest(window)).toBe(generatorDigest(high, HIGH.density).digest);
  }, 180_000);

  it('DW-f: for one active cell, every packed value equals the generator value at 32-bit precision', () => {
    const window = new DistrictDetailWindow({ signLayout: SIGN_LAYOUT, seed: SEED, maxCapacity: HIGH.capacity, tier: HIGH });
    window.fillNow(DENSE.x, DENSE.z);
    const block = window.activeBlocks().find((b) => b.rows >= 40)!;
    expect(block).toBeDefined();
    const detail = deriveCellDetail(SEED, block.cellX, block.cellZ, HIGH.density);
    expect(detail.rowCount).toBe(block.rows);
    const b = window.buffers;
    for (let j = 0; j < detail.rowCount; j += 1) {
      const s = block.start + j;
      expect(b.centre[s * 3]).toBe(Math.fround(detail.centreX[j]!));
      expect(b.centre[s * 3 + 1]).toBe(Math.fround(detail.centreY[j]!));
      expect(b.centre[s * 3 + 2]).toBe(Math.fround(detail.centreZ[j]!));
      expect(b.size[s * 3]).toBe(Math.fround(detail.sizeWidth[j]!));
      expect(b.size[s * 3 + 1]).toBe(Math.fround(detail.sizeHeight[j]!));
      expect(b.size[s * 3 + 2]).toBe(Math.fround(detail.sizeDepth[j]!));
      expect(b.meta[s * 4]).toBe(Math.fround(detail.yawRad[j]!));
      expect(b.meta[s * 4 + 1]).toBe(detail.kind[j]!);
      expect(b.meta[s * 4 + 2]).toBe(detail.shade[j]!);
      // The relative error of a stored yaw is at most 2^-24.
      expect(Math.abs(b.meta[s * 4]! - detail.yawRad[j]!)).toBeLessThanOrEqual(Math.abs(detail.yawRad[j]!) * 2 ** -24 + 1e-12);
    }
    expect(windowRowFloats(window, block)).toEqual(expectedRowFloats(detail));
  }, 180_000);

  it('DW-g: the generator is injected; a generator error reaches the caller unchanged', () => {
    class InjectedFailure extends Error {
      readonly code = 'INJECTED_GENERATOR_FAILURE';
    }
    const failure = new InjectedFailure('INJECTED_GENERATOR_FAILURE');
    const window = new DistrictDetailWindow({ signLayout: SIGN_LAYOUT,
      seed: SEED,
      maxCapacity: HIGH.capacity,
      tier: HIGH,
      generator: () => {
        throw failure;
      },
    });
    let caught: unknown = null;
    try {
      window.update(DENSE.x, DENSE.z);
    } catch (error) {
      caught = error;
    }
    expect(caught).toBe(failure);
  }, 180_000);

  it('DW-g: a bad tier or buffer size throws a named error', () => {
    expect(() => new DistrictDetailWindow({ signLayout: SIGN_LAYOUT, seed: SEED, maxCapacity: 100, tier: HIGH })).toThrow(DistrictDetailWindowError);
    expect(() => new DistrictDetailWindow({ signLayout: SIGN_LAYOUT,
      seed: SEED,
      maxCapacity: HIGH.capacity,
      tier: { radiusM: 2600, density: 1.5, capacity: 100 },
    })).toThrow(DistrictDetailWindowError);
  }, 180_000);

  it('DW-h: two windows fed the same camera positions end with identical buffers and counters', () => {
    const path: { x: number; z: number }[] = [];
    // The steps are short (40 m and 20 m per call): a cell takes about ten calls to load, and a fast path would leave it first.
    for (let k = 0; k < 40; k += 1) path.push({ x: DENSE.x + k * 40, z: DENSE.z + k * 20 });
    // The clock is a counter, so the budget takes the same steps in both windows. A real clock would differ between them.
    let tickA = 0;
    let tickB = 0;
    const a = new DistrictDetailWindow({ signLayout: SIGN_LAYOUT, seed: SEED, maxCapacity: HIGH.capacity, tier: HIGH, clock: () => (tickA += 0.25) });
    const b = new DistrictDetailWindow({ signLayout: SIGN_LAYOUT, seed: SEED, maxCapacity: HIGH.capacity, tier: HIGH, clock: () => (tickB += 0.25) });
    let peakActive = 0;
    for (const p of path) {
      a.update(p.x, p.z);
      b.update(p.x, p.z);
      peakActive = Math.max(peakActive, a.stats().activeCells);
    }
    expect(a.rowsInUse()).toBe(b.rowsInUse());
    expect(a.stats()).toEqual(b.stats());
    expect(a.activeBlocks()).toEqual(b.activeBlocks());
    const pairs: [Float32Array, Float32Array][] = [
      [a.buffers.centre, b.buffers.centre],
      [a.buffers.size, b.buffers.size],
      [a.buffers.meta, b.buffers.meta],
      [a.buffers.lamp, b.buffers.lamp],
      [a.buffers.district, b.buffers.district],
    ];
    for (const [x, y] of pairs) {
      expect(x.length).toBe(y.length);
      expect(digestFloats(x)).toBe(digestFloats(y));
    }
    // With a budget, a far position may still be loading when the path ends. The path as a whole loads cells.
    expect(peakActive).toBeGreaterThan(0);
  }, 180_000);

  it('DW-i: the six steps carry the tier values, the values do not grow toward low, and the High capacity holds the largest fill', () => {
    expect(SKYRIVER_QUALITY_STEPS.length).toBe(6);
    const expectedSteps = [
      { radiusM: 1000, density: 0.25, capacity: 16000 },
      { radiusM: 1300, density: 0.40, capacity: 38000 },
      { radiusM: 1600, density: 0.55, capacity: 48000 },
      { radiusM: 1900, density: 0.70, capacity: 80000 },
      { radiusM: 2200, density: 0.85, capacity: 93000 },
      { radiusM: 2600, density: 1.0, capacity: 120000 },
    ];
    SKYRIVER_QUALITY_STEPS.forEach((step, i) => {
      expect({ radiusM: step.detailRadiusM, density: step.detailDensity, capacity: step.detailCapacity }).toEqual(expectedSteps[i]);
    });
    for (let i = 1; i < 6; i += 1) {
      const lower = SKYRIVER_QUALITY_STEPS[i - 1]!;
      const upper = SKYRIVER_QUALITY_STEPS[i]!;
      expect(lower.detailRadiusM).toBeLessThanOrEqual(upper.detailRadiusM);
      expect(lower.detailDensity).toBeLessThanOrEqual(upper.detailDensity);
      expect(lower.detailCapacity).toBeLessThanOrEqual(upper.detailCapacity);
    }

    // The largest fill: over a 320 m grid across the city, at density 1 and the High radius.
    const minX = Math.min(...buildingCells.map((c) => c.cellX));
    const maxX = Math.max(...buildingCells.map((c) => c.cellX));
    const minZ = Math.min(...buildingCells.map((c) => c.cellZ));
    const maxZ = Math.max(...buildingCells.map((c) => c.cellZ));
    const rowsOf = new Map<string, number>();
    for (const c of buildingCells) rowsOf.set(cellKey(c), deriveCellDetail(SEED, c.cellX, c.cellZ, 1).rowCount);
    let largest = 0;
    let at = { x: 0, z: 0 };
    for (let x = minX * URBAN_MACRO_CELL_M; x <= (maxX + 1) * URBAN_MACRO_CELL_M; x += 320) {
      for (let z = minZ * URBAN_MACRO_CELL_M; z <= (maxZ + 1) * URBAN_MACRO_CELL_M; z += 320) {
        let sum = 0;
        for (const c of buildingCells) {
          const dx = c.centreX - x;
          const dz = c.centreZ - z;
          if (dx * dx + dz * dz <= HIGH.radiusM * HIGH.radiusM) sum += rowsOf.get(cellKey(c))!;
        }
        if (sum > largest) {
          largest = sum;
          at = { x, z };
        }
      }
    }
    // The largest fill found, for the report. The assertion is the High capacity.
    expect(largest).toBeGreaterThan(0);
    expect(largest).toBeLessThanOrEqual(HIGH.capacity);
    expect(at).toBeDefined();
  }, 300_000);

  it('DW-j: over the city, a fill at every 640 m grid position loads every building cell in the load radius, with no overflow', () => {
    // The generator is pure, so a memo gives the same rows. It keeps the walk within the test time.
    const memo = new Map<string, CellDetail>();
    const generator = (seed: number, cellX: number, cellZ: number, density: number): CellDetail => {
      const key = `${seed},${cellX},${cellZ},${density}`;
      const hit = memo.get(key);
      if (hit !== undefined) return hit;
      const detail = deriveCellDetail(seed, cellX, cellZ, density);
      memo.set(key, detail);
      return detail;
    };
    // Planner rule: every quality step must hold its own largest fill. Lamp posts have rank 0, so they
    // do not thin with the density, and a lower step can overflow although High does not.
    const failures: string[] = [];
    let positions = 0;
    const stepTiers: DetailTier[] = SKYRIVER_QUALITY_STEPS.map((step) => ({
      radiusM: step.detailRadiusM, density: step.detailDensity, capacity: step.detailCapacity,
    }));
    for (const tier of stepTiers) {
    const window = new DistrictDetailWindow({ signLayout: SIGN_LAYOUT, seed: SEED, maxCapacity: HIGH.capacity, tier, generator });
    const minX = Math.min(...buildingCells.map((c) => c.cellX));
    const maxX = Math.max(...buildingCells.map((c) => c.cellX));
    const minZ = Math.min(...buildingCells.map((c) => c.cellZ));
    const maxZ = Math.max(...buildingCells.map((c) => c.cellZ));
    // Positions at the corners of the macro cells, 640 m apart. Rows are walked in a snake, so each step is short.
    let checkedCells = 0;
    let peakRows = 0;
    for (let k = minZ; k <= maxZ + 1; k += 1) {
      const forward = (k - minZ) % 2 === 0;
      for (let step = minX; step <= maxX + 1; step += 1) {
        const i = forward ? step : maxX + 1 - (step - minX);
        const x = i * URBAN_MACRO_CELL_M;
        const z = k * URBAN_MACRO_CELL_M;
        window.fillNow(x, z);
        positions += 1;
        const inRadius = cellsWithin(x, z, tier.radiusM);
        checkedCells += inRadius.length;
        for (const cell of inRadius) {
          if (window.stateOf(cell.cellX, cell.cellZ) !== 'active') {
            failures.push(`radius ${tier.radiusM} (${x},${z}) cell ${cell.cellX},${cell.cellZ} is ${String(window.stateOf(cell.cellX, cell.cellZ))}`);
          }
        }
        if (window.stats().overflowRows !== 0) failures.push(`radius ${tier.radiusM} (${x},${z}) overflowRows ${window.stats().overflowRows}`);
        peakRows = Math.max(peakRows, window.rowsInUse());
      }
    }
    // The report line: the positions walked, the cell checks, and the peak rows in use.
    console.log(`DW-j radius=${tier.radiusM} density=${tier.density} positions=${positions} cellChecks=${checkedCells} peakRows=${peakRows} capacity=${tier.capacity}`);
    expect(window.stats().overflowRows, `radius ${tier.radiusM}`).toBe(0);
    expect(window.stats().overflowCells, `radius ${tier.radiusM}`).toBe(0);
    peakRows = 0;
    }
    expect(positions).toBeGreaterThan(600);
    expect(failures.slice(0, 10)).toEqual([]);
  }, 900_000);

  it('DW-k: the shopfront tone follows the seed in thirds, and the realised shares over the city are one third each', () => {
    expect(shopfrontToneOf(0)).toBe('warm');
    expect(shopfrontToneOf(SHOPFRONT_TONE_SPLIT.warmBelow - 1e-9)).toBe('warm');
    expect(shopfrontToneOf(SHOPFRONT_TONE_SPLIT.warmBelow)).toBe('cool');
    expect(shopfrontToneOf(SHOPFRONT_TONE_SPLIT.coolBelow)).toBe('district');
    expect(() => shopfrontToneOf(1)).toThrow(DistrictDetailWindowError);
    expect(() => shopfrontToneOf(Number.NaN)).toThrow(DistrictDetailWindowError);

    const counts = { warm: 0, cool: 0, district: 0 };
    for (const c of buildingCells) {
      const detail = deriveCellDetail(SEED, c.cellX, c.cellZ, 1);
      for (let i = 0; i < detail.rowCount; i += 1) {
        if (detail.kind[i] !== DETAIL_SIGN_KINDS.shopfront) continue;
        counts[shopfrontToneOf(detail.rowSeed[i]! / 4294967296)] += 1;
      }
    }
    const total = counts.warm + counts.cool + counts.district;
    console.log(`DW-k shopfront rows=${total} warm=${counts.warm} cool=${counts.cool} district=${counts.district}`);
    expect(total).toBeGreaterThan(100);
    for (const share of [counts.warm / total, counts.cool / total, counts.district / total]) {
      expect(Math.abs(share - 1 / 3)).toBeLessThanOrEqual(0.05);
    }
  }, 300_000);
  it('DW-l: a time budget: one update runs at most the budget plus one step, and a loading cell holds no row in the buffer', () => {
    // Each generator step costs 1 ms of the test clock. The budget is 3 ms, so one call runs 3 steps.
    let now = 0;
    const costed: CellDetailJobFactory = (seed, cellX, cellZ, density) => {
      const job: CellDetailJob = startCellDetailJob(seed, cellX, cellZ, density);
      return { step: () => { now += 1; return job.step(); }, result: () => job.result(), phaseName: () => job.phaseName() };
    };
    const window = new DistrictDetailWindow({
      signLayout: SIGN_LAYOUT, seed: SEED, maxCapacity: HIGH.capacity, tier: HIGH, jobFactory: costed, budgetMs: 3, clock: () => now,
    });
    const calls: number[] = [];
    let multiCallCell = false;
    let loadingCalls = 0;
    let previousLoading: string | undefined;
    let previousCount = 0;
    for (let k = 0; k < 600; k += 1) {
      const start = now;
      window.update(DENSE.x, DENSE.z);
      const cost = now - start;
      calls.push(cost);
      expect(cost).toBeLessThanOrEqual(3 + 1);
      const loading = window.loadingCell();
      if (loading !== undefined) {
        loadingCalls += 1;
        // The loading cell is pending, and none of its rows is in the buffer.
        expect(window.stateOf(loading.cellX, loading.cellZ)).toBe('pending');
        expect(window.stats().loading).toBe(true);
        expect(activeCells(window).some((c) => cellKey(c) === cellKey(loading))).toBe(false);
        if (previousLoading === cellKey(loading)) multiCallCell = true;
        previousLoading = cellKey(loading);
      } else {
        expect(window.stats().loading).toBe(false);
        previousLoading = undefined;
      }
      // The drawn count is the sum of the active rows, so a loading cell adds nothing to it.
      const drawn = window.activeBlocks().reduce((sum, block) => sum + block.rows, 0);
      expect(drawn).toBe(window.rowsInUse());
      const count = window.stats().activeCells;
      expect(count - previousCount).toBeLessThanOrEqual(1);
      previousCount = count;
    }
    console.log(`DW-l calls=${calls.length} maxCost=${Math.max(...calls)} loadingCalls=${loadingCalls} active=${previousCount}`);
    expect(Math.max(...calls)).toBeLessThanOrEqual(4);
    expect(loadingCalls).toBeGreaterThan(0);
    expect(multiCallCell).toBe(true);
    expect(previousCount).toBeGreaterThan(0);
  }, 300_000);

  it('DW-m: after a 200-move camera path, the stepped load equals a one-shot load (buffer digest, counters, each cell against the generator)', () => {
    let now = 0;
    const costed: CellDetailJobFactory = (seed, cellX, cellZ, density) => {
      const job: CellDetailJob = startCellDetailJob(seed, cellX, cellZ, density);
      return { step: () => { now += 1; return job.step(); }, result: () => job.result(), phaseName: () => job.phaseName() };
    };
    const stepped = new DistrictDetailWindow({
      signLayout: SIGN_LAYOUT, seed: SEED, maxCapacity: HIGH.capacity, tier: HIGH, jobFactory: costed, budgetMs: 3, clock: () => now,
    });
    const oneShot = new DistrictDetailWindow({ signLayout: SIGN_LAYOUT, seed: SEED, maxCapacity: HIGH.capacity, tier: HIGH, budgetMs: Infinity });
    const snapshot = (w: DistrictDetailWindow): string => {
      const st = w.stats();
      return `${st.activeCells},${st.pendingCells},${st.rowsInUse},${st.overflowCells},${st.overflowRows}`;
    };
    // Each move is settled: the window is updated until no state changes and no cell loads.
    const settle = (w: DistrictDetailWindow, x: number, z: number): void => {
      for (let guard = 0; guard < 100_000; guard += 1) {
        const before = snapshot(w);
        w.update(x, z);
        if (w.loadingCell() === undefined && snapshot(w) === before) return;
      }
      throw new Error('DW-m: a move did not settle');
    };
    let seedWalk = 7;
    const rand = (): number => {
      seedWalk = (Math.imul(seedWalk, 1103515245) + 12345) >>> 0;
      return seedWalk / 4294967296;
    };
    let x = DENSE.x;
    let z = DENSE.z;
    for (let k = 0; k < 200; k += 1) {
      x += (rand() - 0.5) * 1400;
      z += (rand() - 0.5) * 1400;
      settle(stepped, x, z);
      settle(oneShot, x, z);
      expect(snapshot(stepped)).toBe(snapshot(oneShot));
    }
    expect(windowDigest(stepped)).toBe(windowDigest(oneShot));
    // Each active cell holds the rows of the generator, at the tier density.
    const active = activeCells(stepped);
    expect(active.length).toBeGreaterThan(0);
    expect(windowDigest(stepped)).toBe(generatorDigest(active, HIGH.density).digest);
    expectDenseBlocks(stepped);
    // The overflow counters match too. A camera path may exceed the High capacity at a dense spot: both windows then refuse the same cells.
    expect(stepped.stats().overflowRows).toBe(oneShot.stats().overflowRows);
    expect(stepped.stats().overflowCells).toBe(oneShot.stats().overflowCells);
  }, 900_000);

  it('DW-n: a camera jump, or a tier change, while a cell is half loaded drops the cell with no leak and no throw', () => {
    let now = 0;
    const costed: CellDetailJobFactory = (seed, cellX, cellZ, density) => {
      const job: CellDetailJob = startCellDetailJob(seed, cellX, cellZ, density);
      return { step: () => { now += 1; return job.step(); }, result: () => job.result(), phaseName: () => job.phaseName() };
    };
    const window = new DistrictDetailWindow({
      signLayout: SIGN_LAYOUT, seed: SEED, maxCapacity: HIGH.capacity, tier: HIGH, jobFactory: costed, budgetMs: 0, clock: () => now,
    });
    // One step per call: the first call starts the nearest cell and runs one of its steps.
    window.update(DENSE.x, DENSE.z);
    const loading = window.loadingCell();
    expect(loading).toBeDefined();
    expect(window.stats().loading).toBe(true);
    const rowsBefore = window.rowsInUse();
    // A camera jump far away: the loading cell leaves the load radius and is dropped.
    expect(() => window.update(DENSE.x + 1e6, DENSE.z + 1e6)).not.toThrow();
    expect(window.loadingCell()).toBeUndefined();
    expect(window.stats().loading).toBe(false);
    expect(window.stateOf(loading!.cellX, loading!.cellZ)).toBe('outside');
    expect(window.rowsInUse()).toBe(window.activeBlocks().reduce((sum, block) => sum + block.rows, 0));
    expect(rowsBefore).toBe(0);
    expectDenseBlocks(window);
    // Half loaded again, then a tier change: the loading cell is dropped and the window is empty.
    window.update(DENSE.x, DENSE.z);
    expect(window.loadingCell()).toBeDefined();
    window.setTier({ radiusM: 1000, density: 0.25, capacity: 9000 });
    expect(window.loadingCell()).toBeUndefined();
    expect(window.stats()).toMatchObject({ activeCells: 0, rowsInUse: 0, overflowRows: 0, loading: false });
    // The window then fills again, and its buffer matches the generator at the new tier.
    window.fillNow(DENSE.x, DENSE.z);
    expect(windowDigest(window)).toBe(generatorDigest(activeCells(window), 0.25).digest);
    expectDenseBlocks(window);
  }, 300_000);
});
