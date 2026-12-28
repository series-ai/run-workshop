import type { AttractionState } from './attractions';
import type { YardBody, YardGameState } from './state';

/** Target steady-state count of live broken crate pieces across both bays (including shells). */
export const CRATE_PIECE_TARGET = 192;
/** Hard upper bound on live broken crate pieces admitted into the simulation. */
export const CRATE_PIECE_CAP = 256;
/** Lower keyed-body ceiling for crate-driven growth, leaving room below native capacity (2048). */
export const CRATE_BODY_BUDGET = 1024;

/** True for any broken crate piece (shells, boards, walls, and cut fragments) in either bay. Whole crates do not count. */
export function isCratePiece(body: Pick<YardBody, 'crateOrigin'>): boolean {
  return body.crateOrigin !== undefined;
}

/**
 * Reconciles the birth-ordered live crate piece list with `bodies`.
 * Surviving IDs keep their existing birth order; new piece IDs are appended in deterministic `bodies` order.
 */
export function syncCratePieceOrder(
  previous: readonly string[] | undefined,
  bodies: readonly YardBody[],
): readonly string[] | undefined {
  const live = new Set<string>();
  for (const body of bodies) {
    if (isCratePiece(body)) live.add(body.id);
  }
  if (live.size === 0) return undefined;
  const order: string[] = [];
  const seen = new Set<string>();
  if (previous) {
    for (const id of previous) {
      if (live.has(id) && !seen.has(id)) {
        seen.add(id);
        order.push(id);
      }
    }
  }
  for (const body of bodies) {
    if (isCratePiece(body) && !seen.has(body.id)) {
      seen.add(body.id);
      order.push(body.id);
    }
  }
  return order.length > 0 ? order : undefined;
}

/**
 * Updates birth-ordered live crate pieces after a single edit that removes `removedIds` and adds `addedBodies`
 * in deterministic result order. A surviving same-ID piece keeps its birth position; a whole crate that becomes
 * a piece gets appended at the end.
 */
export function applyCratePieceEdit(
  previous: readonly string[] | undefined,
  removedIds: ReadonlySet<string>,
  addedBodies: readonly YardBody[],
): readonly string[] | undefined {
  const addedPieceIds = new Set<string>();
  const addedPieces: string[] = [];
  for (const body of addedBodies) {
    if (!isCratePiece(body) || addedPieceIds.has(body.id)) continue;
    addedPieceIds.add(body.id);
    addedPieces.push(body.id);
  }
  const order: string[] = [];
  const seen = new Set<string>();
  if (previous) {
    for (const id of previous) {
      if (removedIds.has(id) && !addedPieceIds.has(id)) continue;
      if (!seen.has(id)) {
        seen.add(id);
        order.push(id);
      }
    }
  }
  for (const id of addedPieces) {
    if (!seen.has(id)) {
      seen.add(id);
      order.push(id);
    }
  }
  return order.length > 0 ? order : undefined;
}

/** Removes timers for bodies that are no longer live crate pieces. */
export function pruneSplinterTimers(
  timers: YardGameState['splinterTimers'],
  bodies: readonly YardBody[],
): YardGameState['splinterTimers'] {
  if (!timers) return undefined;
  const live = new Set<string>();
  for (const body of bodies) {
    if (isCratePiece(body)) live.add(body.id);
  }
  let changed = false;
  let kept = 0;
  for (const id of Object.keys(timers)) {
    if (live.has(id)) kept += 1;
    else changed = true;
  }
  if (!changed) return kept > 0 ? timers : undefined;
  if (kept === 0) return undefined;
  const next: Record<string, readonly [number, number | null]> = {};
  for (const [id, entry] of Object.entries(timers)) {
    if (live.has(id)) next[id] = entry;
  }
  return next;
}

/** Removes specific vanished IDs from `splinterTimers` while preserving surviving entries. */
export function removeSplinterTimers(
  timers: YardGameState['splinterTimers'],
  removedIds: ReadonlySet<string>,
): YardGameState['splinterTimers'] {
  if (!timers || removedIds.size === 0) return timers;
  let changed = false;
  let kept = 0;
  for (const id of Object.keys(timers)) {
    if (removedIds.has(id)) changed = true;
    else kept += 1;
  }
  if (!changed) return kept > 0 ? timers : undefined;
  if (kept === 0) return undefined;
  const next: Record<string, readonly [number, number | null]> = {};
  for (const [id, entry] of Object.entries(timers)) {
    if (!removedIds.has(id)) next[id] = entry;
  }
  return next;
}

/**
 * Counts currently live physics bodies plus still-fused and pending storage crates that can
 * materialize as separate bodies before a restack.
 */
export function reservedWorldBodies(
  liveBodyCount: number,
  attractions: AttractionState,
  hasStorageStack: boolean,
): number {
  let fused = 0;
  for (const height of attractions.storageHeights) fused += height;
  const pending = attractions.pendingStorageCrates?.length ?? 0;
  const stackCredit = fused > 0 && hasStorageStack ? 1 : 0;
  return liveBodyCount + pending + fused - stackCredit;
}

export interface CrateBreakPreflight {
  readonly mode: 'full' | 'reduced' | 'reject';
  /** Number of safe settled pieces to evict inline before committing the replacement. */
  readonly evictNeeded: number;
}

/**
 * Preflights a crate smash replacement against both the 256-piece cap and the 1,024 keyed-body budget.
 * Accounts for parent credit, pending storage cells, and still-fused storage crates.
 */
export function preflightCrateBreak(params: {
  readonly liveBodies: number;
  readonly livePieces: number;
  readonly attractions: AttractionState;
  readonly hasStorageStack: boolean;
  readonly parentIsPiece: boolean;
  readonly fullFragmentCount: number;
  readonly reducedFragmentCount: number;
  readonly allowFull: boolean;
}): CrateBreakPreflight {
  const reserved = reservedWorldBodies(params.liveBodies, params.attractions, params.hasStorageStack);
  const parentPieceCredit = params.parentIsPiece ? 1 : 0;

  if (params.allowFull) {
    const fullBodyDelta = params.fullFragmentCount - 1;
    const fullPieceDelta = params.fullFragmentCount - parentPieceCredit;
    if (
      params.livePieces + fullPieceDelta <= CRATE_PIECE_CAP
      && (fullBodyDelta <= 0 || reserved + fullBodyDelta <= CRATE_BODY_BUDGET)
    ) {
      return { mode: 'full', evictNeeded: 0 };
    }
  }

  const reducedBodyDelta = params.reducedFragmentCount - 1;
  const reducedPieceDelta = params.reducedFragmentCount - parentPieceCredit;
  const pieceOverflow = Math.max(0, params.livePieces + reducedPieceDelta - CRATE_PIECE_CAP);
  const bodyOverflow = reducedBodyDelta > 0 ? Math.max(0, reserved + reducedBodyDelta - CRATE_BODY_BUDGET) : 0;
  const evictNeeded = Math.max(pieceOverflow, bodyOverflow);
  return { mode: 'reduced', evictNeeded };
}

/**
 * Computes how many fragments from a non-smash crate fracture or lava cut fit within
 * the piece cap and body budget (returning 0 when even the primary fragment cannot fit).
 */
export function allowedCrateCutFragments(params: {
  readonly liveBodies: number;
  readonly livePieces: number;
  readonly attractions: AttractionState;
  readonly hasStorageStack: boolean;
  readonly parentIsPiece: boolean;
  readonly requestedFragments: number;
}): { readonly maxFragments: number; readonly evictNeededForPrimary: number } {
  if (params.requestedFragments === 0) return { maxFragments: 0, evictNeededForPrimary: 0 };
  const reserved = reservedWorldBodies(params.liveBodies, params.attractions, params.hasStorageStack);
  const parentPieceCredit = params.parentIsPiece ? 1 : 0;
  const pieceSlots = CRATE_PIECE_CAP - (params.livePieces - parentPieceCredit);
  const bodySlots = CRATE_BODY_BUDGET - (reserved - 1);
  // Replacing 1-for-1 (delta <= 0) never grows keyed body count, even if non-crate bodies pushed reserved over budget.
  const effectiveBodySlots = bodySlots < 1 ? 1 : bodySlots;
  const maxFragments = Math.max(0, Math.min(params.requestedFragments, pieceSlots, effectiveBodySlots));
  const evictNeededForPrimary = maxFragments >= 1 ? 0 : Math.max(0, 1 - pieceSlots);
  return { maxFragments, evictNeededForPrimary };
}
