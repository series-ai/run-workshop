/*
 * Removes settled crate splinters that no player can see. TEMPORARY (Syncplay optimization
 * item 8): splinters are deterministic bodies now. Syncplay's cosmetic debris world takes only
 * structure fragments. When it takes any small body, splinters can move there.
 */
import { TICK_RATE, VOXEL_SIZE } from './constants';
import { dot, sub, type Vec3 } from './math';
import { isCrateSplinter, readBodyMotionSnapshots, type OpenYardPhysicsWorld } from './physics';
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

interface View {
  readonly origin: Vec3;
  readonly direction: Vec3;
  readonly apertures?: readonly Vec3[];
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

export function selectSplinterRetirements(
  physics: OpenYardPhysicsWorld,
  bodies: readonly YardBody[],
  players: readonly PlayerState[],
  directViews: readonly View[] | null,
  previous: YardGameState['splinterTimers'],
  frame: number,
): { readonly timers: YardGameState['splinterTimers']; readonly removed: readonly string[] } {
  const protectedIds = new Set<string>();
  for (const player of players) {
    if (player.grab) protectedIds.add(player.grab.bodyId);
    if (player.torch) protectedIds.add(player.torch.bodyId);
  }
  const candidates = new Map<string, YardBody>();
  for (const body of bodies) {
    if (body.heat === null && !protectedIds.has(body.id) && isCrateSplinter(body)) candidates.set(body.id, body);
  }
  if (candidates.size === 0) return { timers: undefined, removed: [] };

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

  const timers = new Map<string, readonly [number, number | null]>();
  const removed: string[] = [];
  const canRetire = frame % RETIRE_INTERVAL === 0;
  for (const motion of readBodyMotionSnapshots(physics, candidates)) {
    // Two frozen bodies have no native contact, even if one supports the other.
    if (motion.kind !== 'dynamic' || !motion.sleeping) continue;
    const { x, y, z } = candidates.get(motion.id)!.dims;
    const radius = Math.hypot(x, y, z) * VOXEL_SIZE / 2 + VIEW_PADDING;
    const settledSince = previous?.[motion.id]?.[0] ?? frame;
    // Orbit and chase cameras can see outside the shared player view.
    const visible = directViews === null || views.some((view) => inView(view, [motion.x, motion.y, motion.z], radius));
    const hiddenSince = visible ? null : previous?.[motion.id]?.[1] ?? frame;
    if (canRetire && hiddenSince !== null && frame - settledSince >= SETTLED_TICKS && frame - hiddenSince >= HIDDEN_TICKS
      && removed.length < MAX_REMOVALS) {
      const supportsBody = physics.world.bodyContactData(motion.nativeId).some((contact) =>
        contact.bodyA === motion.nativeId ? contact.normal.y > MIN_SUPPORT_NORMAL_Y : contact.normal.y < -MIN_SUPPORT_NORMAL_Y);
      if (!supportsBody) {
        removed.push(motion.id);
        continue;
      }
    }
    timers.set(motion.id, [settledSince, hiddenSince]);
  }
  return { timers: timers.size ? Object.fromEntries(timers) : undefined, removed };
}
