import { meters, vec3, type PhysicsCompoundChild3D } from '@series-inc/rundot-syncplay/physics/3d';
import { STORAGE } from './attractions';
import { FLOOR_Y } from './constants';
import type { Vec3 } from './math';
import { STACK_CRATE_MATERIAL } from './materials';
import {
  STORAGE_COLLIDER_SIDE_INSET,
  WORLD_FILTER,
  type YardPhysicsBodyInput3D,
} from './physics';
import { createCrateSpawns, type CrateSpawn } from './storage';

/** Single static compound body representing all untouched fused storage crates (at most 40 column boxes). */
export const STORAGE_STACK_ID = 'storage-stack';

export const STORAGE_COLUMN_COUNT = STORAGE.columns * STORAGE.rows;

export const INITIAL_STORAGE_HEIGHTS: readonly number[] = Object.freeze(
  Array.from({ length: STORAGE_COLUMN_COUNT }, () => STORAGE.tiers),
);

/** Deterministic spawn table for all 400 storage bay crates, indexed by `(tier * rows + row) * columns + col`. */
export const STORAGE_CRATE_SPAWNS: readonly CrateSpawn[] = Object.freeze(createCrateSpawns('storage'));

export const STORAGE_CRATE_INDEX_BY_ID: ReadonlyMap<string, number> = new Map(
  STORAGE_CRATE_SPAWNS.map((spawn, index) => [spawn.body.id, index]),
);

export interface StorageCell {
  readonly col: number;
  readonly row: number;
  readonly tier: number;
}

export function storageColumnIndex(col: number, row: number): number {
  return row * STORAGE.columns + col;
}

export function storageCrateIndex(col: number, row: number, tier: number): number {
  return (tier * STORAGE.rows + row) * STORAGE.columns + col;
}

export function storageCrateCoords(index: number): StorageCell {
  const layer = STORAGE.columns * STORAGE.rows;
  const tier = Math.floor(index / layer);
  const rem = index - tier * layer;
  const row = Math.floor(rem / STORAGE.columns);
  const col = rem - row * STORAGE.columns;
  return { col, row, tier };
}

export function fusedStorageCrateCount(heights: readonly number[]): number {
  let total = 0;
  for (let i = 0; i < heights.length; i += 1) total += heights[i]!;
  return total;
}

export function isStorageCrateFused(heights: readonly number[] | undefined, crateId: string): boolean {
  if (!heights) return false;
  const index = STORAGE_CRATE_INDEX_BY_ID.get(crateId);
  if (index === undefined) return false;
  const { col, row, tier } = storageCrateCoords(index);
  return tier < (heights[storageColumnIndex(col, row)] ?? 0);
}

/**
 * Maps a world point inside (or on the surface of) the fused storage stack to an intact crate cell.
 * Clamps slightly when a grazing ray/contact lands on the outer skin of a fused column.
 */
export function worldPointToStorageCell(point: Vec3, heights: readonly number[]): StorageCell | null {
  const colF = (point[0] - STORAGE.center[0]) / STORAGE.spacing + (STORAGE.columns - 1) / 2;
  const rowF = (point[2] - STORAGE.center[2]) / STORAGE.spacing + (STORAGE.rows - 1) / 2;
  const col = Math.max(0, Math.min(STORAGE.columns - 1, Math.round(colF)));
  const row = Math.max(0, Math.min(STORAGE.rows - 1, Math.round(rowF)));
  if (Math.abs(colF - col) > 0.65 || Math.abs(rowF - row) > 0.65) return null;
  const colHeight = heights[storageColumnIndex(col, row)] ?? 0;
  if (colHeight <= 0) return null;
  const rawTier = Math.floor((point[1] - FLOOR_Y) / STORAGE.spacing);
  const tier = Math.max(0, Math.min(colHeight - 1, rawTier));
  return { col, row, tier };
}

/**
 * Builds the single static compound collider for all currently-fused storage columns.
 * Because detaching any crate always detaches every crate stacked above it (directed vertical support),
 * each intact column is always a single contiguous vertical box `[0 .. height - 1]`.
 */
export function buildStorageStackBody(heights: readonly number[]): YardPhysicsBodyInput3D | null {
  const halfXZ = STORAGE.size / 2 - STORAGE_COLLIDER_SIDE_INSET;
  const children: PhysicsCompoundChild3D[] = [];
  for (let row = 0; row < STORAGE.rows; row += 1) {
    for (let col = 0; col < STORAGE.columns; col += 1) {
      const height = heights[storageColumnIndex(col, row)] ?? 0;
      if (height <= 0) continue;
      const x = (col - (STORAGE.columns - 1) / 2) * STORAGE.spacing;
      const z = (row - (STORAGE.rows - 1) / 2) * STORAGE.spacing;
      const totalH = height * STORAGE.spacing;
      children.push({
        shape: { type: 'box', halfX: meters(halfXZ), halfY: meters(totalH / 2), halfZ: meters(halfXZ) },
        offset: vec3(meters, x, totalH / 2, z),
      });
    }
  }
  if (children.length === 0) return null;
  return {
    id: STORAGE_STACK_ID,
    body: {
      kind: 'static',
      position: vec3(meters, STORAGE.center[0], FLOOR_Y, STORAGE.center[2]),
      shape: { type: 'compound', children },
      material: STACK_CRATE_MATERIAL,
      filter: WORLD_FILTER,
      enableContactEvents: false,
      enableHitEvents: true,
    },
  };
}

/**
 * Computes the next column heights and deterministic list of newly-detached crate spawns
 * when `cells` are disturbed. For each affected column, every crate from the lowest hit tier
 * up to `currentHeight - 1` detaches together (directed vertical support).
 */
export function planStorageDetachment(
  heights: readonly number[],
  cells: readonly StorageCell[],
): { readonly nextHeights: readonly number[]; readonly detachedSpawns: readonly CrateSpawn[] } {
  if (cells.length === 0) return { nextHeights: heights, detachedSpawns: [] };
  const targetHeight = new Map<number, number>();
  for (const cell of cells) {
    if (cell.col < 0 || cell.col >= STORAGE.columns || cell.row < 0 || cell.row >= STORAGE.rows) continue;
    const colIdx = storageColumnIndex(cell.col, cell.row);
    const current = heights[colIdx] ?? 0;
    const clampedTier = Math.max(0, cell.tier);
    if (clampedTier >= current) continue;
    const prev = targetHeight.get(colIdx);
    if (prev === undefined || clampedTier < prev) targetHeight.set(colIdx, clampedTier);
  }
  if (targetHeight.size === 0) return { nextHeights: heights, detachedSpawns: [] };

  const nextHeights = [...heights];
  const detachedIndices: number[] = [];
  for (const [colIdx, nextH] of targetHeight) {
    const prevH = heights[colIdx]!;
    nextHeights[colIdx] = nextH;
    const row = Math.floor(colIdx / STORAGE.columns);
    const col = colIdx - row * STORAGE.columns;
    for (let tier = nextH; tier < prevH; tier += 1) {
      detachedIndices.push(storageCrateIndex(col, row, tier));
    }
  }
  detachedIndices.sort((a, b) => a - b);
  return {
    nextHeights: Object.freeze(nextHeights),
    detachedSpawns: detachedIndices.map((index) => STORAGE_CRATE_SPAWNS[index]!),
  };
}

/** Validates decoded `attractions.storageHeights` from untrusted snapshot bytes. */
export function assertStorageHeights(heights: unknown): asserts heights is readonly number[] {
  if (!Array.isArray(heights)
    || heights.length !== STORAGE_COLUMN_COUNT
    || !heights.every((h) => typeof h === 'number' && Number.isInteger(h) && h >= 0 && h <= STORAGE.tiers)) {
    throw new Error('WRECK_YARD_STATE_BYTES_INVALID: storage heights');
  }
}
