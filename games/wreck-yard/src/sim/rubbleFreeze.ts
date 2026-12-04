import { metersPerSecond, vec3, type PhysicsBodyId3D, type PhysicsContactData3D } from '@series-inc/rundot-syncplay/physics/3d';
import { ELEVATOR } from './attractions';
import { FLOOR_Y, TANK } from './constants';
import { type Vec3 } from './math';
import { readBodyMotionSnapshots, type BodyMotionSnapshot, type OpenYardPhysicsWorld } from './physics';
import type { PlayerState, YardBody } from './state';

/*
 * TEMPORARY (Syncplay optimization item 2): this file does the job of Syncplay's
 * `updateSettledBodyFreeze3D` + `wakeSettledBodiesBeforeStep3D`. Benchmarked on
 * 6.0.0-rc.174 (`stackCollapse.perf.test.ts`): all tests passed, but Syncplay's helper
 * was 2.4x-4.4x slower in `cooling+freeze` (0.12ms -> 0.53ms settled, 0.62ms -> 1.47ms blast,
 * 2.58ms -> 5.51ms peak) and froze fewer crates during fall (109 vs 142) because Step A calls
 * `isBodyEnabled`/`readBodyJoints`/`bodyContactData` per sleeping candidate and defers
 * sleeping-on-sleeping supports to `pending`. Revisit once Syncplay closes those perf gaps.
 */

/** Only freeze settled storage rubble once enough detached storage bodies exist to form a heavy pile. */
export const RUBBLE_FREEZE = {
  minStorageBodies: 40,
  /**
   * Most bodies frozen per tick. One `setBodyTypes(..., 'static')` call freezes them, which keeps
   * neighbors asleep and preserves exact mass/shape/damping. The batch call is cheap, so awake,
   * dead-still rubble (which the solver still steps) goes static in a few ticks.
   */
  freezePerTick: 40,
  /** Most sleeping bodies frozen per tick. A sleeping body costs no solver time, so these freeze slowly. */
  freezeSleepingPerTick: 10,
  /** Start freezing still, supported rubble when enough of the pile is quiet. */
  minAwakeForQuiescentFreeze: 12,
  quiescentMinShare: 0.2,
  /** Maximum linear speed (m/s) for a supported storage body to qualify as dead-still quiescent rubble. */
  quiescentLinearMps: 0.08,
  /** Maximum angular speed (rad/s) for a supported storage body to qualify as dead-still quiescent rubble. */
  quiescentAngularRadPerSec: 0.12,
  /** Awake storage bodies faster than this (m/s) keep quiescent neighbors within `fastNeighborRadius` dynamic. */
  fastNeighborSpeedMps: 0.35,
  fastNeighborRadius: 1.5,
  /** Minimum upward component of a support contact normal. */
  supportNormalY: 0.2,
  /** Minimum speed (m/s) of a dynamic storage body before overhead frozen crates unfreeze pre-step. */
  movingSupportSpeedMps: 0.6,
  /** Horizontal half-width (m) and vertical reach (m) for overhead support cascading. */
  supportHalfSpan: 0.85,
  supportMinDy: 0.08,
  supportMaxDy: 1.25,
  /** Maximum bodies unfrozen in a single contact impact tick to avoid frame spikes. */
  maxContactUnfreezePerTick: 8,
} as const;

interface FrozenEntry {
  readonly id: string;
  readonly nativeId: PhysicsBodyId3D;
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

function bodyNameOf(key: string): string {
  return key.startsWith('body:') ? key.slice(5) : key;
}

function inExcludedZone(x: number, y: number, z: number): boolean {
  if (y <= FLOOR_Y - 0.5) return true;
  if (Math.abs(x - ELEVATOR.x) <= ELEVATOR.size[0] / 2 + 0.6
    && Math.abs(z - ELEVATOR.z) <= ELEVATOR.size[2] / 2 + 0.6) return true;
  if (Math.abs(x - TANK.center[0]) <= TANK.innerSize[0] / 2 + 0.5
    && Math.abs(z - TANK.center[2]) <= TANK.innerSize[2] / 2 + 0.5
    && y <= TANK.surfaceY + 0.6) return true;
  return false;
}

function readFrozenStorage(physics: OpenYardPhysicsWorld, bodies: readonly YardBody[]) {
  const storageDynamic = new Set<string>();
  for (const body of bodies) {
    if (body.storageBay === 'storage' && body.motion === 'dynamic') storageDynamic.add(body.id);
  }
  if (storageDynamic.size === 0) return null;
  const snapshots = readBodyMotionSnapshots(physics);
  const frozen: FrozenEntry[] = [];
  for (const row of snapshots) {
    if (row.kind !== 'static' || !storageDynamic.has(row.id)) continue;
    frozen.push(row);
  }
  return frozen.length ? { frozen, snapshots } : null;
}

/** Grid cell size (m) of the support index. Equal to the support half span, so a query reads 3 x 3 cells. */
const SUPPORT_CELL = RUBBLE_FREEZE.supportHalfSpan;

function supportCellKey(ix: number, iz: number): number {
  return (ix + 4096) * 8192 + (iz + 4096);
}

/**
 * Indexes frozen entries by x/z cell. A query returns the indices of every entry within the
 * support half span, in ascending array order, so the scan visits candidates in the same order
 * as a full scan of `frozen`.
 */
function buildSupportIndex(frozen: readonly FrozenEntry[]): (x: number, z: number) => number[] {
  const cells = new Map<number, number[]>();
  for (let index = 0; index < frozen.length; index += 1) {
    const entry = frozen[index]!;
    const key = supportCellKey(Math.floor(entry.x / SUPPORT_CELL), Math.floor(entry.z / SUPPORT_CELL));
    const cell = cells.get(key);
    if (cell) cell.push(index);
    else cells.set(key, [index]);
  }
  const span = RUBBLE_FREEZE.supportHalfSpan;
  return (x, z) => {
    const found: number[] = [];
    const x0 = Math.floor((x - span) / SUPPORT_CELL);
    const x1 = Math.floor((x + span) / SUPPORT_CELL);
    const z0 = Math.floor((z - span) / SUPPORT_CELL);
    const z1 = Math.floor((z + span) / SUPPORT_CELL);
    for (let ix = x0; ix <= x1; ix += 1) {
      for (let iz = z0; iz <= z1; iz += 1) {
        const cell = cells.get(supportCellKey(ix, iz));
        if (cell) for (const index of cell) found.push(index);
      }
    }
    return found.sort((a, b) => a - b);
  };
}

function cascadeUpwardSupport(
  frozen: readonly FrozenEntry[],
  seeds: readonly { readonly x: number; readonly y: number; readonly z: number }[],
  unfreeze: Map<string, FrozenEntry>,
  limit = Infinity,
): void {
  if (seeds.length === 0 || frozen.length === 0) return;
  const near = buildSupportIndex(frozen);
  const queue = seeds.map((s) => ({ x: s.x, y: s.y, z: s.z }));
  for (let head = 0; head < queue.length && unfreeze.size < limit; head += 1) {
    const cur = queue[head]!;
    for (const index of near(cur.x, cur.z)) {
      const candidate = frozen[index]!;
      if (unfreeze.has(candidate.id)) continue;
      const dy = candidate.y - cur.y;
      if (dy <= RUBBLE_FREEZE.supportMinDy || dy > RUBBLE_FREEZE.supportMaxDy) continue;
      if (Math.abs(candidate.x - cur.x) > RUBBLE_FREEZE.supportHalfSpan
        || Math.abs(candidate.z - cur.z) > RUBBLE_FREEZE.supportHalfSpan) continue;
      unfreeze.set(candidate.id, candidate);
      queue.push({ x: candidate.x, y: candidate.y, z: candidate.z });
      if (unfreeze.size >= limit) break;
    }
  }
}

function applyUnfreeze(physics: OpenYardPhysicsWorld, entries: Map<string, FrozenEntry>): FrozenEntry[] {
  if (entries.size === 0) return [];
  const ordered = [...entries.values()].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  physics.world.setBodyTypes(ordered.map((entry) => entry.nativeId), 'dynamic');
  return ordered;
}

function compareBodyIds(a: { readonly id: string }, b: { readonly id: string }): number {
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

/** Freeze sleeping rubble and supported rubble that stays awake in a large physics island. */
export function freezeSettledStorageRubble(
  physics: OpenYardPhysicsWorld,
  bodies: readonly YardBody[],
  players: readonly PlayerState[],
): number {
  const storage = new Set<string>();
  const eligible = new Set<string>();
  for (const body of bodies) {
    if (body.storageBay !== 'storage' || body.motion !== 'dynamic') continue;
    storage.add(body.id);
    if (body.heat === null) eligible.add(body.id);
  }
  if (storage.size < RUBBLE_FREEZE.minStorageBodies) return 0;
  for (const player of players) {
    if (player.grab) eligible.delete(player.grab.bodyId);
    if (player.torch) eligible.delete(player.torch.bodyId);
  }
  if (eligible.size === 0) return 0;

  const sleeping: BodyMotionSnapshot[] = [];
  const quiescent: BodyMotionSnapshot[] = [];
  const fastMovers: BodyMotionSnapshot[] = [];
  const supports = new Set<PhysicsBodyId3D>();
  let awakeStorageCount = 0;
  let quiescentStorageCount = 0;

  for (const row of readBodyMotionSnapshots(physics)) {
    if (row.kind === 'static') supports.add(row.nativeId);
    if (row.kind !== 'dynamic') continue;
    const inStorage = storage.has(row.id);
    const canFreeze = eligible.has(row.id) && !inExcludedZone(row.x, row.y, row.z);
    if (row.sleeping) {
      supports.add(row.nativeId);
      if (canFreeze) sleeping.push(row);
      continue;
    }
    if (inStorage) awakeStorageCount += 1;
    const speedSq = row.vx ** 2 + row.vy ** 2 + row.vz ** 2;
    const spinSq = row.wx ** 2 + row.wy ** 2 + row.wz ** 2;
    if (speedSq >= RUBBLE_FREEZE.fastNeighborSpeedMps ** 2) {
      fastMovers.push(row);
    } else if (inStorage && speedSq < RUBBLE_FREEZE.quiescentLinearMps ** 2
      && spinSq < RUBBLE_FREEZE.quiescentAngularRadPerSec ** 2) {
      quiescentStorageCount += 1;
      if (canFreeze) quiescent.push(row);
    }
  }

  sleeping.sort(compareBodyIds);
  const selected = sleeping.slice(0, RUBBLE_FREEZE.freezeSleepingPerTick);
  if (selected.length < RUBBLE_FREEZE.freezePerTick
    && awakeStorageCount >= RUBBLE_FREEZE.minAwakeForQuiescentFreeze
    && quiescentStorageCount >= awakeStorageCount * RUBBLE_FREEZE.quiescentMinShare) {
    // Freeze from the bottom up so each new static body has support.
    quiescent.sort((a, b) => a.y - b.y || compareBodyIds(a, b));
    for (const candidate of quiescent) {
      const nearFastMover = fastMovers.some((mover) => (candidate.x - mover.x) ** 2
        + (candidate.y - mover.y) ** 2 + (candidate.z - mover.z) ** 2 <= RUBBLE_FREEZE.fastNeighborRadius ** 2);
      if (nearFastMover) continue;
      const supported = physics.world.bodyContactData(candidate.nativeId).some((contact) =>
        contact.bodyA === candidate.nativeId
          ? contact.normal.y < -RUBBLE_FREEZE.supportNormalY && supports.has(contact.bodyB)
          : contact.normal.y > RUBBLE_FREEZE.supportNormalY && supports.has(contact.bodyA));
      if (!supported) continue;
      selected.push(candidate);
      supports.add(candidate.nativeId);
      if (selected.length >= RUBBLE_FREEZE.freezePerTick) break;
    }
  }

  if (selected.length > 0) physics.world.setBodyTypes(selected.map((candidate) => candidate.nativeId), 'static');
  return selected.length;
}

/**
 * Unfreezes the named storage bodies (if frozen), optional local neighbors within `radius`,
 * and any frozen storage crates stacked directly on top of them.
 */
export function unfreezeStorageBodies(
  physics: OpenYardPhysicsWorld,
  bodies: readonly YardBody[],
  seedIds: readonly string[],
  options: { readonly radius?: number } = {},
): number {
  if (seedIds.length === 0) return 0;
  const motion = readFrozenStorage(physics, bodies);
  if (!motion) return 0;
  const { frozen, snapshots } = motion;
  const radius = options.radius ?? 0;
  const seedSet = new Set(seedIds);
  const unfreeze = new Map<string, FrozenEntry>();
  const seeds: { x: number; y: number; z: number }[] = [];

  for (const entry of frozen) {
    if (seedSet.has(entry.id)) {
      unfreeze.set(entry.id, entry);
      seeds.push({ x: entry.x, y: entry.y, z: entry.z });
    }
  }
  if (seeds.length < seedSet.size) {
    for (const row of snapshots) {
      if (seedSet.has(row.id) && !unfreeze.has(row.id)) {
        seeds.push({ x: row.x, y: row.y, z: row.z });
      }
    }
  }
  if (seeds.length === 0) return 0;

  if (radius > 0) {
    const initialSeeds = [...seeds];
    for (const seed of initialSeeds) {
      for (const candidate of frozen) {
        if (unfreeze.has(candidate.id)) continue;
        const dy = candidate.y - seed.y;
        if (dy < -0.5 || dy > RUBBLE_FREEZE.supportMaxDy) continue;
        if (Math.hypot(candidate.x - seed.x, candidate.z - seed.z) <= radius) {
          unfreeze.set(candidate.id, candidate);
          seeds.push({ x: candidate.x, y: candidate.y, z: candidate.z });
        }
      }
    }
  }

  cascadeUpwardSupport(frozen, seeds, unfreeze);
  return applyUnfreeze(physics, unfreeze).length;
}

/** Unfreezes every frozen storage body inside a spherical blast radius plus overhead support. */
export function unfreezeStorageInRadius(
  physics: OpenYardPhysicsWorld,
  bodies: readonly YardBody[],
  center: Vec3,
  radius: number,
): number {
  const motion = readFrozenStorage(physics, bodies);
  if (!motion) return 0;
  const { frozen } = motion;
  const unfreeze = new Map<string, FrozenEntry>();
  const seeds: { x: number; y: number; z: number }[] = [];
  for (const candidate of frozen) {
    const dist = Math.hypot(candidate.x - center[0], candidate.y - center[1], candidate.z - center[2]);
    if (dist <= radius) {
      unfreeze.set(candidate.id, candidate);
      seeds.push({ x: candidate.x, y: candidate.y, z: candidate.z });
    }
  }
  if (seeds.length === 0) return 0;
  cascadeUpwardSupport(frozen, seeds, unfreeze);
  return applyUnfreeze(physics, unfreeze).length;
}

/**
 * Pre-step support check: if any awake dynamic storage body is moving fast beneath frozen crates
 * (e.g. a bottom-layer shove or pulled crate), unfreeze the vertical column resting on top of it
 * before `world.step()` so friction and gravity transfer cleanly without floating crates.
 */
export function unfreezeSupportedByMovingStorage(
  physics: OpenYardPhysicsWorld,
  bodies: readonly YardBody[],
): number {
  const storageDynamic = new Set<string>();
  for (const body of bodies) {
    if (body.storageBay === 'storage' && body.motion === 'dynamic') storageDynamic.add(body.id);
  }
  if (storageDynamic.size < RUBBLE_FREEZE.minStorageBodies) return 0;

  const snapshots = readBodyMotionSnapshots(physics);
  const frozen: FrozenEntry[] = [];
  const moving: { x: number; y: number; z: number }[] = [];
  for (const row of snapshots) {
    if (!storageDynamic.has(row.id)) continue;
    if (row.kind === 'static') {
      frozen.push(row);
    } else if (!row.sleeping) {
      const speedMps = Math.hypot(row.vx, row.vy, row.vz);
      if (speedMps >= RUBBLE_FREEZE.movingSupportSpeedMps) {
        moving.push({ x: row.x, y: row.y, z: row.z });
      }
    }
  }
  if (frozen.length === 0 || moving.length === 0) return 0;

  const unfreeze = new Map<string, FrozenEntry>();
  cascadeUpwardSupport(frozen, moving, unfreeze);
  return applyUnfreeze(physics, unfreeze).length;
}

/** Lowest approach speed (m/s) at which a hit unfreezes a frozen crate (the buggy's limit; other bodies need 2.5). */
const MIN_UNFREEZE_HIT_MPS = 1.5;

/**
 * Post-step hit unfreeze: when a dynamic body (buggy, thrown prop, wrecking ball, fast debris)
 * strikes a frozen storage crate, unfreeze the struck crate + local impact zone + overhead column
 * and impart a responsive velocity kick so the pile reacts smoothly on impact.
 */
export function unfreezeStorageFromContacts(
  physics: OpenYardPhysicsWorld,
  bodies: readonly YardBody[],
  contacts: readonly PhysicsContactData3D[],
): number {
  if (contacts.length === 0) return 0;
  // Most ticks no hit reaches a frozen crate. Check the hit bodies one by one before the full motion read.
  const hard = contacts.filter((contact) => contact.approachSpeed >= MIN_UNFREEZE_HIT_MPS);
  if (hard.length === 0) return 0;
  const storage = new Set<string>();
  for (const body of bodies) {
    if (body.storageBay === 'storage' && body.motion === 'dynamic') storage.add(body.id);
  }
  const frozenHit = (key: string | undefined) => {
    if (key === undefined) return false;
    const id = bodyNameOf(key);
    return storage.has(id) && isStorageBodyFrozen(physics, id);
  };
  if (!hard.some((contact) => frozenHit(contact.bodyKeyA) || frozenHit(contact.bodyKeyB))) return 0;
  const motion = readFrozenStorage(physics, bodies);
  if (!motion) return 0;
  const { frozen } = motion;
  const frozenById = new Map<string, FrozenEntry>();
  for (const entry of frozen) frozenById.set(entry.id, entry);

  const unfreeze = new Map<string, FrozenEntry>();
  const kicks = new Map<string, { vx: number; vy: number; vz: number }>();
  const seeds: { x: number; y: number; z: number }[] = [];

  for (const contact of contacts) {
    const keyA = contact.bodyKeyA ? bodyNameOf(contact.bodyKeyA) : undefined;
    const keyB = contact.bodyKeyB ? bodyNameOf(contact.bodyKeyB) : undefined;
    const entryA = keyA ? frozenById.get(keyA) : undefined;
    const entryB = keyB ? frozenById.get(keyB) : undefined;
    if (!entryA && !entryB) continue;
    const target = entryA ?? entryB!;
    const otherKey = entryA ? keyB : keyA;
    const isVehicle = otherKey === 'vehicle-chassis';
    const minSpeed = isVehicle ? MIN_UNFREEZE_HIT_MPS : 2.5;
    if (contact.approachSpeed < minSpeed) continue;

    if (!unfreeze.has(target.id)) {
      unfreeze.set(target.id, target);
      seeds.push({ x: target.x, y: target.y, z: target.z });
    }
    const radius = isVehicle || contact.approachSpeed >= 5.0 ? 1.2 : 0.8;
    for (const candidate of frozen) {
      if (unfreeze.size >= RUBBLE_FREEZE.maxContactUnfreezePerTick) break;
      if (unfreeze.has(candidate.id)) continue;
      const dy = candidate.y - target.y;
      if (dy < -0.5 || dy > RUBBLE_FREEZE.supportMaxDy) continue;
      if (Math.hypot(candidate.x - target.x, candidate.z - target.z) <= radius) {
        unfreeze.set(candidate.id, candidate);
        seeds.push({ x: candidate.x, y: candidate.y, z: candidate.z });
      }
    }

    const sign = entryA ? -1 : 1;
    const nx = contact.normal.x * sign;
    const ny = contact.normal.y * sign;
    const nz = contact.normal.z * sign;
    const nLen = Math.hypot(nx, ny, nz);
    if (nLen > 1e-4) {
      const kickSpeed = Math.min(contact.approachSpeed * (isVehicle ? 0.65 : 0.45), 7.5);
      kicks.set(target.id, {
        vx: (nx / nLen) * kickSpeed,
        vy: Math.max(0.4, (ny / nLen) * kickSpeed),
        vz: (nz / nLen) * kickSpeed,
      });
    }
    if (unfreeze.size >= RUBBLE_FREEZE.maxContactUnfreezePerTick) break;
  }

  if (unfreeze.size === 0) return 0;
  cascadeUpwardSupport(frozen, seeds, unfreeze, RUBBLE_FREEZE.maxContactUnfreezePerTick);
  const unfrozen = applyUnfreeze(physics, unfreeze);
  for (const entry of unfrozen) {
    const kick = kicks.get(entry.id);
    if (kick) {
      physics.world.setLinearVelocity(physics.world.resolveBody(entry.nativeId), vec3(metersPerSecond, kick.vx, kick.vy, kick.vz));
    }
  }
  return unfrozen.length;
}

/** Helper to check whether a detached storage crate is currently frozen static. */
export function isStorageBodyFrozen(physics: OpenYardPhysicsWorld, id: string): boolean {
  const nativeId = physics.bodyIds.get(id);
  if (nativeId === undefined) return false;
  return physics.world.readMotion(physics.world.resolveBody(nativeId)).kind === 'static';
}
