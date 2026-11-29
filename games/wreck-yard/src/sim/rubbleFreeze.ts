import { metersPerSecond, vec3, type PhysicsBodyId3D, type PhysicsContactData3D } from '@series-inc/rundot-syncplay/physics/3d';
import { ELEVATOR } from './attractions';
import { FLOOR_Y, TANK } from './constants';
import { type Vec3 } from './math';
import { readBodyMotionSnapshots, type OpenYardPhysicsWorld } from './physics';
import type { PlayerState, YardBody } from './state';

/** Only freeze settled storage rubble once enough detached storage bodies exist to form a heavy pile. */
export const RUBBLE_FREEZE = {
  minStorageBodies: 40,
  /** Uses `setBodyType('static')`, which keeps neighbors asleep and preserves exact mass/shape/damping. */
  freezePerTick: 6,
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

function collectFrozenStorage(physics: OpenYardPhysicsWorld, bodies: readonly YardBody[]): FrozenEntry[] {
  const storageDynamic = new Set<string>();
  for (const body of bodies) {
    if (body.storageBay === 'storage' && body.motion === 'dynamic') storageDynamic.add(body.id);
  }
  if (storageDynamic.size === 0) return [];
  const snapshots = readBodyMotionSnapshots(physics);
  const frozen: FrozenEntry[] = [];
  for (const row of snapshots) {
    if (row.kind !== 'static' || !storageDynamic.has(row.id)) continue;
    frozen.push({ id: row.id, nativeId: row.nativeId, x: row.x, y: row.y, z: row.z });
  }
  return frozen;
}

function cascadeUpwardSupport(
  frozen: readonly FrozenEntry[],
  seeds: readonly { readonly x: number; readonly y: number; readonly z: number }[],
  unfreeze: Map<string, FrozenEntry>,
  limit = Infinity,
): void {
  const queue = seeds.map((s) => ({ x: s.x, y: s.y, z: s.z }));
  for (let head = 0; head < queue.length && unfreeze.size < limit; head += 1) {
    const cur = queue[head]!;
    for (const candidate of frozen) {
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
  for (const entry of ordered) {
    physics.world.setBodyType(entry.nativeId, 'dynamic');
  }
  return ordered;
}

/**
 * Amortized sleep-freeze for knocked-over storage rubble: converts sleeping detached storage crates
 * into static colliders (up to `freezePerTick` per tick) via `setBodyType('static')`, which keeps
 * neighboring sleeping crates asleep and preserves exact mass, inertia, shape, and hit events.
 */
export function freezeSettledStorageRubble(
  physics: OpenYardPhysicsWorld,
  bodies: readonly YardBody[],
  players: readonly PlayerState[],
): number {
  const eligible = new Set<string>();
  let storageCount = 0;
  for (const body of bodies) {
    if (body.storageBay !== 'storage' || body.motion !== 'dynamic') continue;
    storageCount += 1;
    if (body.heat === null) eligible.add(body.id);
  }
  if (storageCount < RUBBLE_FREEZE.minStorageBodies || eligible.size === 0) return 0;

  for (const player of players) {
    if (player.grab) eligible.delete(player.grab.bodyId);
    if (player.torch) eligible.delete(player.torch.bodyId);
  }

  const snapshots = readBodyMotionSnapshots(physics);
  const candidates: { readonly id: string; readonly nativeId: PhysicsBodyId3D }[] = [];
  for (const row of snapshots) {
    if (row.kind !== 'dynamic' || !row.sleeping || !eligible.has(row.id)) continue;
    if (inExcludedZone(row.x, row.y, row.z)) continue;
    candidates.push({ id: row.id, nativeId: row.nativeId });
  }
  if (candidates.length === 0) return 0;
  candidates.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const count = Math.min(candidates.length, RUBBLE_FREEZE.freezePerTick);
  for (let i = 0; i < count; i += 1) {
    physics.world.setBodyType(candidates[i]!.nativeId, 'static');
  }
  return count;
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
  const frozen = collectFrozenStorage(physics, bodies);
  if (frozen.length === 0) return 0;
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
    const snapshots = readBodyMotionSnapshots(physics);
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
  const frozen = collectFrozenStorage(physics, bodies);
  if (frozen.length === 0) return 0;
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
      frozen.push({ id: row.id, nativeId: row.nativeId, x: row.x, y: row.y, z: row.z });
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
  const frozen = collectFrozenStorage(physics, bodies);
  if (frozen.length === 0) return 0;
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
    const minSpeed = isVehicle ? 1.5 : 2.5;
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
