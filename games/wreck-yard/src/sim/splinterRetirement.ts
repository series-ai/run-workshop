/*
 * Removes settled crate debris safely and enforces the steady-state piece target (192)
 * and hard admission cap (256) in deterministic birth order.
 */
import type { PhysicsBodyId3D } from '@series-inc/rundot-syncplay/physics/3d';
import type { VoxelDims } from 'voxel-kit';
import { PLAYER_RADIUS, TICK_RATE, VOXEL_SIZE } from './constants';
import { CRATE_PIECE_TARGET, isCratePiece, syncCratePieceOrder } from './cratePieceBudget';
import { dot, sub, type Vec3 } from './math';
import { isCrateSplinter, readBodyMotionSnapshots, type BodyMotionSnapshot, type OpenYardPhysicsWorld } from './physics';
import { applyPortalTransform, RETURNS_OPENING, RETURNS_PAIR, RETURNS_PAIR_ID } from './returns';
import type { PlayerState, YardBody, YardGameState } from './state';

export const SPLINTER_CHECK_INTERVAL = 8;
const RETIRE_INTERVAL = 4 * SPLINTER_CHECK_INTERVAL;
const SETTLED_TICKS = 2 * TICK_RATE;
const HIDDEN_TICKS = TICK_RATE;
const MAX_REMOVALS = 24;
const NEAR_EYE_DISTANCE = 2.5;
const VIEW_PADDING = 0.25;
const MIN_SUPPORT_NORMAL_Y = 0.1;
const SETTLED_SPEED_SQ = 1e-4;
const SUPPORT_CELL_SIZE = 1.0;
const SUPPORT_HORIZ_TOL = 0.04;
const SUPPORT_VERT_TOL = 0.08;

interface View {
  readonly origin: Vec3;
  readonly direction: Vec3;
  readonly apertures?: readonly Vec3[];
}

interface WorldBounds {
  readonly id: string;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly ex: number;
  readonly ey: number;
  readonly ez: number;
}

function inView(view: View, center: Vec3, radius: number): boolean {
  const offset = sub(center, view.origin);
  if (!view.apertures) {
    return dot(offset, view.direction) >= -radius
      || dot(offset, offset) <= (NEAR_EYE_DISTANCE + radius) ** 2;
  }
  if (dot(offset, view.direction) < -radius) return false;
  // The yard's two portal planes are parallel to XY.
  const depth = Math.abs(offset[2]);
  return view.apertures.every(([x, y, z]) => {
    if (depth <= radius) return Math.abs(view.origin[2] - z) <= radius;
    const split = (z - view.origin[2]) / offset[2];
    return split >= 0 && split <= 1 + radius / depth
      && Math.abs(view.origin[0] + split * offset[0] - x) <= RETURNS_OPENING.width / 2 + radius
      && Math.abs(view.origin[1] + split * offset[1] - y) <= RETURNS_OPENING.height / 2 + radius;
  });
}

/** Conservative world-space AABB derived from absolute rotation matrix entries and local half dimensions. */
function worldBoundsOf(motion: BodyMotionSnapshot, dims: VoxelDims): WorldBounds {
  const hx = dims.x * VOXEL_SIZE * 0.5;
  const hy = dims.y * VOXEL_SIZE * 0.5;
  const hz = dims.z * VOXEL_SIZE * 0.5;
  const { qx, qy, qz, qw } = motion;
  const xx = qx * qx;
  const yy = qy * qy;
  const zz = qz * qz;
  const xy = qx * qy;
  const xz = qx * qz;
  const yz = qy * qz;
  const wx = qw * qx;
  const wy = qw * qy;
  const wz = qw * qz;
  const r00 = 1 - 2 * (yy + zz);
  const r01 = 2 * (xy - wz);
  const r02 = 2 * (xz + wy);
  const r10 = 2 * (xy + wz);
  const r11 = 1 - 2 * (xx + zz);
  const r12 = 2 * (yz - wx);
  const r20 = 2 * (xz - wy);
  const r21 = 2 * (yz + wx);
  const r22 = 1 - 2 * (xx + yy);
  return {
    id: motion.id,
    x: motion.x,
    y: motion.y,
    z: motion.z,
    ex: Math.abs(r00) * hx + Math.abs(r01) * hy + Math.abs(r02) * hz,
    ey: Math.abs(r10) * hx + Math.abs(r11) * hy + Math.abs(r12) * hz,
    ez: Math.abs(r20) * hx + Math.abs(r21) * hy + Math.abs(r22) * hz,
  };
}

function supportCellKey(ix: number, iz: number): number {
  return (ix + 4096) * 8192 + (iz + 4096);
}

/**
 * Spatial index of logical-dynamic bodies currently frozen as native static.
 * Two static bodies have zero native contacts, so removal passes query this index
 * to veto any piece that could support another frozen load (including rotated, offset,
 * or interior loads).
 */
function buildFrozenLoadIndex(
  snapshots: readonly BodyMotionSnapshot[],
  bodyById: ReadonlyMap<string, YardBody>,
): (candidate: WorldBounds) => boolean {
  const loads: WorldBounds[] = [];
  const cells = new Map<number, number[]>();
  for (const motion of snapshots) {
    if (motion.kind !== 'static') continue;
    const body = bodyById.get(motion.id);
    if (!body || body.motion !== 'dynamic') continue;
    const bounds = worldBoundsOf(motion, body.dims);
    const loadIndex = loads.length;
    loads.push(bounds);
    const x0 = Math.floor((bounds.x - bounds.ex - SUPPORT_HORIZ_TOL) / SUPPORT_CELL_SIZE);
    const x1 = Math.floor((bounds.x + bounds.ex + SUPPORT_HORIZ_TOL) / SUPPORT_CELL_SIZE);
    const z0 = Math.floor((bounds.z - bounds.ez - SUPPORT_HORIZ_TOL) / SUPPORT_CELL_SIZE);
    const z1 = Math.floor((bounds.z + bounds.ez + SUPPORT_HORIZ_TOL) / SUPPORT_CELL_SIZE);
    for (let ix = x0; ix <= x1; ix += 1) {
      for (let iz = z0; iz <= z1; iz += 1) {
        const key = supportCellKey(ix, iz);
        const bucket = cells.get(key);
        if (bucket) bucket.push(loadIndex);
        else cells.set(key, [loadIndex]);
      }
    }
  }
  if (loads.length === 0) return () => false;
  const visited = new Int32Array(loads.length);
  let stamp = 0;
  return (candidate: WorldBounds): boolean => {
    stamp += 1;
    const cBottom = candidate.y - candidate.ey;
    const cTop = candidate.y + candidate.ey;
    const x0 = Math.floor((candidate.x - candidate.ex) / SUPPORT_CELL_SIZE);
    const x1 = Math.floor((candidate.x + candidate.ex) / SUPPORT_CELL_SIZE);
    const z0 = Math.floor((candidate.z - candidate.ez) / SUPPORT_CELL_SIZE);
    const z1 = Math.floor((candidate.z + candidate.ez) / SUPPORT_CELL_SIZE);
    for (let ix = x0; ix <= x1; ix += 1) {
      for (let iz = z0; iz <= z1; iz += 1) {
        const bucket = cells.get(supportCellKey(ix, iz));
        if (!bucket) continue;
        for (const index of bucket) {
          if (visited[index] === stamp) continue;
          visited[index] = stamp;
          const load = loads[index]!;
          if (load.id === candidate.id) continue;
          if (
            Math.abs(load.x - candidate.x) > load.ex + candidate.ex + SUPPORT_HORIZ_TOL
            || Math.abs(load.z - candidate.z) > load.ez + candidate.ez + SUPPORT_HORIZ_TOL
          ) {
            continue;
          }
          const loadBottom = load.y - load.ey;
          const loadTop = load.y + load.ey;
          if (loadBottom > cTop + SUPPORT_VERT_TOL) continue;
          // Either the load rises above the candidate (resting on or leaning over it),
          // or it sits inside the candidate's cavity (e.g. a box inside an open shell).
          if (loadTop > cTop + 0.01 || loadBottom >= cBottom + 0.02) {
            return true;
          }
        }
      }
    }
    return false;
  };
}

function supportsActivePlayer(players: readonly PlayerState[], bounds: WorldBounds): boolean {
  for (const player of players) {
    if (!player.active || player.ridingVehicle) continue;
    const footY = player.y - PLAYER_RADIUS;
    if (
      Math.abs(player.x - bounds.x) <= bounds.ex + PLAYER_RADIUS + 0.1
      && Math.abs(player.z - bounds.z) <= bounds.ez + PLAYER_RADIUS + 0.1
      && footY >= bounds.y - bounds.ey - 0.05
      && footY <= bounds.y + bounds.ey + 0.2
    ) {
      return true;
    }
  }
  return false;
}

function readPortalStraddlingNativeIds(physics: OpenYardPhysicsWorld): ReadonlySet<PhysicsBodyId3D> {
  const straddlers = physics.world.latest().portalStraddlers;
  const ids = new Set<PhysicsBodyId3D>();
  if (straddlers) {
    for (const entry of straddlers) ids.add(entry.bodyId as PhysicsBodyId3D);
  }
  return ids;
}

function buildProtectedIds(players: readonly PlayerState[]): Set<string> {
  const protectedIds = new Set<string>();
  for (const player of players) {
    if (player.grab) protectedIds.add(player.grab.bodyId);
    if (player.torch) protectedIds.add(player.torch.bodyId);
  }
  return protectedIds;
}

function isSettledForRetirement(motion: BodyMotionSnapshot, body: YardBody): boolean {
  if (motion.teleported) return false;
  if (motion.kind === 'dynamic') {
    if (!motion.sleeping) return false;
    const speedSq = motion.vx ** 2 + motion.vy ** 2 + motion.vz ** 2;
    const spinSq = motion.wx ** 2 + motion.wy ** 2 + motion.wz ** 2;
    return speedSq <= SETTLED_SPEED_SQ && spinSq <= SETTLED_SPEED_SQ;
  }
  return motion.kind === 'static' && body.motion === 'dynamic';
}

function isSafeToRemove(
  physics: OpenYardPhysicsWorld,
  motion: BodyMotionSnapshot,
  body: YardBody,
  players: readonly PlayerState[],
  hasFrozenLoadAbove: (bounds: WorldBounds) => boolean,
): boolean {
  const supportsLiveBody = physics.world.bodyContactData(motion.nativeId).some((contact) =>
    contact.bodyA === motion.nativeId ? contact.normal.y > MIN_SUPPORT_NORMAL_Y : contact.normal.y < -MIN_SUPPORT_NORMAL_Y);
  if (supportsLiveBody) return false;
  if (physics.world.readBodyJoints(motion.nativeId).length > 0) return false;
  const bounds = worldBoundsOf(motion, body.dims);
  if (supportsActivePlayer(players, bounds)) return false;
  if (hasFrozenLoadAbove(bounds)) return false;
  return true;
}

export function selectSplinterRetirements(
  physics: OpenYardPhysicsWorld,
  bodies: readonly YardBody[],
  players: readonly PlayerState[],
  directViews: readonly View[] | null,
  previous: YardGameState['splinterTimers'],
  frame: number,
  cratePieceOrder?: readonly string[],
): { readonly timers: YardGameState['splinterTimers']; readonly removed: readonly string[] } {
  const bodyById = new Map<string, YardBody>();
  const pieces = new Map<string, YardBody>();
  for (const body of bodies) {
    bodyById.set(body.id, body);
    if (isCratePiece(body)) pieces.set(body.id, body);
  }
  if (pieces.size === 0) return { timers: undefined, removed: [] };

  const orderedIds = syncCratePieceOrder(cratePieceOrder, bodies) ?? [];
  const protectedIds = buildProtectedIds(players);
  const straddlingIds = readPortalStraddlingNativeIds(physics);

  const views = [...(directViews ?? [])];
  if (directViews && physics.world.portalPairs?.some((pair) => pair.open && pair.id === RETURNS_PAIR_ID)) {
    const { portalA, portalB } = RETURNS_PAIR;
    for (const view of directViews) {
      for (const [entry, exit] of [[portalA, portalB], [portalB, portalA]] as const) {
        const aperture: Vec3 = [exit.position.x, exit.position.y, exit.position.z];
        const origin = applyPortalTransform(view.origin, entry, exit);
        views.push({ ...view, origin, apertures: [aperture] });
        // Two crossings in opposite directions return to the direct view.
        views.push({ ...view, origin: applyPortalTransform(origin, entry, exit),
          apertures: [applyPortalTransform(aperture, entry, exit), aperture] });
      }
    }
  }

  const snapshots = readBodyMotionSnapshots(physics);
  const motionById = new Map<string, BodyMotionSnapshot>();
  for (const row of snapshots) motionById.set(row.id, row);

  const overTarget = orderedIds.length > CRATE_PIECE_TARGET;
  const canRetire = overTarget || frame % RETIRE_INTERVAL === 0;
  const hasFrozenLoadAbove = canRetire ? buildFrozenLoadIndex(snapshots, bodyById) : () => false;

  const timers = new Map<string, readonly [number, number | null]>();
  const settledRecords: {
    readonly id: string;
    readonly body: YardBody;
    readonly motion: BodyMotionSnapshot;
    readonly settledSince: number;
    readonly hiddenSince: number | null;
  }[] = [];

  for (const id of orderedIds) {
    const body = pieces.get(id);
    if (!body || body.heat !== null || protectedIds.has(id)) continue;
    const motion = motionById.get(id);
    if (!motion || straddlingIds.has(motion.nativeId)) continue;
    if (!isSettledForRetirement(motion, body)) continue;
    const { x, y, z } = body.dims;
    const radius = Math.hypot(x, y, z) * VOXEL_SIZE / 2 + VIEW_PADDING;
    const settledSince = previous?.[id]?.[0] ?? frame;
    // Orbit and chase cameras can see outside the shared player view.
    const visible = directViews === null || views.some((view) => inView(view, [motion.x, motion.y, motion.z], radius));
    const hiddenSince = visible ? null : previous?.[id]?.[1] ?? frame;
    timers.set(id, [settledSince, hiddenSince]);
    settledRecords.push({ id, body, motion, settledSince, hiddenSince });
  }

  const removed: string[] = [];
  const removedSet = new Set<string>();

  if (canRetire) {
    // Pass 1 (over-target pressure): retire oldest safe settled pieces (including visible/shells) until surplus or batch cap ends.
    if (overTarget) {
      const surplusBudget = Math.min(orderedIds.length - CRATE_PIECE_TARGET, MAX_REMOVALS);
      for (const record of settledRecords) {
        if (removed.length >= surplusBudget) break;
        if (frame - record.settledSince < SETTLED_TICKS) continue;
        if (!isSafeToRemove(physics, record.motion, record.body, players, hasFrozenLoadAbove)) continue;
        removed.push(record.id);
        removedSet.add(record.id);
        timers.delete(record.id);
      }
    }

    // Pass 2 (ordinary hidden splinter retirement): fill remaining removal slots in oldest-first order.
    for (const record of settledRecords) {
      if (removed.length >= MAX_REMOVALS) break;
      if (removedSet.has(record.id)) continue;
      if (!isCrateSplinter(record.body)) continue;
      if (record.hiddenSince === null) continue;
      if (frame - record.settledSince < SETTLED_TICKS || frame - record.hiddenSince < HIDDEN_TICKS) continue;
      if (!isSafeToRemove(physics, record.motion, record.body, players, hasFrozenLoadAbove)) continue;
      removed.push(record.id);
      removedSet.add(record.id);
      timers.delete(record.id);
    }
  }

  return { timers: timers.size ? Object.fromEntries(timers) : undefined, removed };
}

/**
 * Deterministically selects up to `needed` oldest safe settled crate pieces for inline eviction
 * when a new crate break or cut hits the 256-piece cap or 1,024-body ceiling.
 */
export function selectInlineCrateEvictions(
  physics: OpenYardPhysicsWorld,
  bodies: readonly YardBody[],
  cratePieceOrder: readonly string[] | undefined,
  players: readonly PlayerState[],
  needed: number,
  excludeIds?: ReadonlySet<string>,
): readonly string[] {
  if (needed <= 0) return [];
  const orderedIds = syncCratePieceOrder(cratePieceOrder, bodies);
  if (!orderedIds?.length) return [];

  const bodyById = new Map<string, YardBody>();
  for (const body of bodies) bodyById.set(body.id, body);

  const protectedIds = buildProtectedIds(players);
  const straddlingIds = readPortalStraddlingNativeIds(physics);
  const snapshots = readBodyMotionSnapshots(physics);
  const motionById = new Map<string, BodyMotionSnapshot>();
  for (const row of snapshots) motionById.set(row.id, row);
  const hasFrozenLoadAbove = buildFrozenLoadIndex(snapshots, bodyById);

  const evicted: string[] = [];
  for (const id of orderedIds) {
    if (evicted.length >= needed) break;
    if (excludeIds?.has(id) || protectedIds.has(id)) continue;
    const body = bodyById.get(id);
    if (!body || !isCratePiece(body) || body.heat !== null) continue;
    const motion = motionById.get(id);
    if (!motion || straddlingIds.has(motion.nativeId)) continue;
    if (!isSettledForRetirement(motion, body)) continue;
    if (!isSafeToRemove(physics, motion, body, players, hasFrozenLoadAbove)) continue;
    evicted.push(id);
  }
  return evicted;
}
