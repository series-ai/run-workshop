import { meters, type PhysicsQueryView3D, type PhysicsWorld3D } from '@series-inc/rundot-syncplay/physics/3d';
import type { PortalRenderEnd3D, PortalRenderPair3D } from '@series-inc/rundot-syncplay/physics/3d';
import { FLOOR_Y } from './constants';
import { add, rotateInverse, scale, sub, type Vec3 } from './math';
import type { ShellBox } from './setPieces';

export const RETURNS_PAIR_ID = 1;
export const RETURNS_OPENING = { width: 5, height: 4.4 } as const;

const DOOR_Y = FLOOR_Y + 2.2;
export const RETURNS_FRAME = {
  parts: [
    { id: 'left-jamb', center: [-2.65, 0, 0] as const, size: [0.3, 4.9, 0.45] as const },
    { id: 'right-jamb', center: [2.65, 0, 0] as const, size: [0.3, 4.9, 0.45] as const },
    { id: 'header', center: [0, 2.35, 0] as const, size: [5.6, 0.3, 0.45] as const },
  ],
} as const;

/** One source for physics, visible views, and the player crossing transform. */
export const RETURNS_PAIR = {
  id: RETURNS_PAIR_ID,
  open: true,
  portalA: {
    position: { x: -2, y: DOOR_Y, z: 20 },
    rotation: { x: 0, y: 1, z: 0, w: 0 },
    opening: RETURNS_OPENING,
  },
  portalB: {
    position: { x: 7, y: DOOR_Y, z: -21 },
    rotation: { x: 0, y: 0, z: 0, w: 1 },
    opening: RETURNS_OPENING,
  },
} as const satisfies PortalRenderPair3D;

function yawOf(end: PortalRenderEnd3D): number {
  return 2 * Math.atan2(end.rotation.y, end.rotation.w);
}

function worldCenter(end: PortalRenderEnd3D, local: readonly [number, number, number]): [number, number, number] {
  const yaw = yawOf(end);
  const cosine = Math.cos(yaw);
  const sine = Math.sin(yaw);
  return [
    end.position.x + cosine * local[0] + sine * local[2],
    end.position.y + local[1],
    end.position.z - sine * local[0] + cosine * local[2],
  ];
}

function frameSolids(end: PortalRenderEnd3D, label: string): ShellBox[] {
  const yaw = yawOf(end);
  return RETURNS_FRAME.parts.map((part) => ({
    id: `returns-${label}-${part.id}`,
    center: worldCenter(end, part.center),
    size: [...part.size] as [number, number, number],
    rotation: [0, yaw, 0],
    material: 'steel',
  }));
}

export const RETURNS_SOLIDS: readonly ShellBox[] = Object.freeze([
  ...frameSolids(RETURNS_PAIR.portalA, 'delivery'),
  ...frameSolids(RETURNS_PAIR.portalB, 'returns'),
]);

function sameEnd(
  actual: { readonly position: { readonly x: number; readonly y: number; readonly z: number }; readonly rotation: { readonly x: number; readonly y: number; readonly z: number; readonly w: number }; readonly opening: { readonly width: number; readonly height: number } },
  expected: PortalRenderEnd3D,
): boolean {
  return actual.position.x === expected.position.x
    && actual.position.y === expected.position.y
    && actual.position.z === expected.position.z
    && actual.rotation.x === expected.rotation.x
    && actual.rotation.y === expected.rotation.y
    && actual.rotation.z === expected.rotation.z
    && actual.rotation.w === expected.rotation.w
    && actual.opening.width === expected.opening.width
    && actual.opening.height === expected.opening.height;
}

/** Adds the fixed pair once. Returns throw if another pair took id 1. */
export function createReturnsPair(world: PhysicsWorld3D): void {
  const pairs = world.portalPairs ?? [];
  const existing = pairs.find((pair) => pair.id === RETURNS_PAIR_ID);
  if (existing) {
    if (!sameEnd(existing.portalA, RETURNS_PAIR.portalA) || !sameEnd(existing.portalB, RETURNS_PAIR.portalB)) {
      throw new Error('WRECK_YARD_RETURNS_PAIR_ID_CONFLICT');
    }
    return;
  }
  if (pairs.length > 0) throw new Error('WRECK_YARD_RETURNS_PAIR_MUST_BE_FIRST');
  world.edit((ops) => ops.createPortalPair({
    portalA: RETURNS_PAIR.portalA,
    portalB: RETURNS_PAIR.portalB,
    open: RETURNS_PAIR.open,
  }));
}

const PLAYER_RADIUS = 0.4;
const PLAYER_HALF_HEIGHT = 0.5;
const PLAYER_CAPSULE = {
  type: 'capsule',
  radius: meters(PLAYER_RADIUS),
  halfHeight: meters(PLAYER_HALF_HEIGHT),
} as const;
const EXIT_CHECK = { hitTriggers: false, hitSensors: false, maxPortalDepth: 0 } as const;
const PLANE_EPSILON = 1e-5;
const OPENING_CLEARANCE = 0.02;
const EXIT_CAST_DISTANCE = 0.45;
const FLOOR_CONTACT_TOLERANCE = 0.02;

/** The first open aperture on a tool segment, from either face. */
export function toolPortalBlock(world: PhysicsWorld3D, start: Vec3, end: Vec3): { readonly distance: number; readonly point: Vec3 } | null {
  const travel = sub(end, start);
  let nearest = Infinity;
  for (const pair of world.portalPairs ?? []) {
    if (!pair.open) continue;
    for (const portal of [pair.portalA, pair.portalB]) {
      const rotation = [portal.rotation.x, portal.rotation.y, portal.rotation.z, portal.rotation.w] as const;
      const localStart = rotateInverse(sub(start, [portal.position.x, portal.position.y, portal.position.z]), rotation);
      const localTravel = rotateInverse(travel, rotation);
      if (Math.abs(localTravel[2]) <= PLANE_EPSILON) continue;
      const fraction = -localStart[2] / localTravel[2];
      if (fraction < 0 || fraction > 1 || fraction >= nearest) continue;
      if (Math.abs(localStart[0] + localTravel[0] * fraction) > portal.opening.width / 2
        || Math.abs(localStart[1] + localTravel[1] * fraction) > portal.opening.height / 2) continue;
      nearest = fraction;
    }
  }
  return nearest === Infinity ? null : {
    distance: Math.hypot(...travel) * nearest,
    point: add(start, scale(travel, nearest)),
  };
}

/** One end of the Returns pair. */
export type PortalEndName = 'A' | 'B';

export function linkedEnd(end: PortalEndName): PortalEndName {
  return end === 'A' ? 'B' : 'A';
}

function endState(end: PortalEndName): PortalRenderEnd3D {
  return end === 'A' ? RETURNS_PAIR.portalA : RETURNS_PAIR.portalB;
}

/** Carries a point that enters `end` to the space in front of its linked end. */
export function throughPortal(point: Vec3, end: PortalEndName): Vec3 {
  return applyPortalTransform(point, endState(end), endState(linkedEnd(end)));
}

/**
 * The gravity beam route: the end that the beam enters from its front face.
 * The held body is in front of the linked end. `null` means a straight beam.
 * A crossing that would need a second hop gives `'lost'`.
 */
export type BeamPortal = PortalEndName | null;

export function nextBeamPortal(
  current: BeamPortal,
  crossing: { readonly mover: 'body' | 'eye'; readonly entered: PortalEndName },
): BeamPortal | 'lost' {
  const { mover, entered } = crossing;
  if (mover === 'body') {
    if (current === null) return entered;
    return current === linkedEnd(entered) ? null : 'lost';
  }
  if (current === null) return linkedEnd(entered);
  return current === entered ? null : 'lost';
}

/**
 * Applies the held body's crossings of one tick, in order. A crossing that
 * needs a second hop ends the hold at the end it entered.
 */
export function routeAfterBodyCrossings(
  hold: { readonly portal: BeamPortal; readonly target: Vec3 },
  entered: readonly PortalEndName[],
): { readonly kind: 'held'; readonly portal: BeamPortal; readonly target: Vec3 } | { readonly kind: 'lost'; readonly end: PortalEndName } {
  let { portal, target } = hold;
  for (const end of entered) {
    const next = nextBeamPortal(portal, { mover: 'body', entered: end });
    if (next === 'lost') return { kind: 'lost', end };
    portal = next;
    target = throughPortal(target, end);
  }
  return { kind: 'held', portal, target };
}

/**
 * Applies a player crossing to the beam route. A crossing that needs a
 * second hop ends the hold; its cue shows at the end the player came out of.
 */
export function routeAfterEyeCrossing(
  portal: BeamPortal,
  entered: PortalEndName,
): { readonly kind: 'held'; readonly portal: BeamPortal } | { readonly kind: 'lost'; readonly cueAt: PortalEndName } {
  const next = nextBeamPortal(portal, { mover: 'eye', entered });
  return next === 'lost' ? { kind: 'lost', cueAt: linkedEnd(entered) } : { kind: 'held', portal: next };
}

/** The held body point as the eye sees it: before the beam's entry end. */
export function beamEyeSpace(point: Vec3, portal: BeamPortal): Vec3 {
  return portal === null ? point : throughPortal(point, linkedEnd(portal));
}

/** The eye-space point in the held body's space. */
export function beamBodySpace(point: Vec3, portal: BeamPortal): Vec3 {
  return portal === null ? point : throughPortal(point, portal);
}

interface OpeningCrossing {
  readonly end: PortalEndName;
  readonly front: boolean;
  readonly fraction: number;
  readonly point: Vec3;
}

function openingCrossings(world: PhysicsWorld3D, start: Vec3, end: Vec3): OpeningCrossing[] {
  const pair = (world.portalPairs ?? []).find((entry) => entry.id === RETURNS_PAIR_ID);
  if (!pair?.open) return [];
  const travel = sub(end, start);
  const crossings: OpeningCrossing[] = [];
  for (const [name, portal] of [['A', pair.portalA], ['B', pair.portalB]] as const) {
    const rotation = [portal.rotation.x, portal.rotation.y, portal.rotation.z, portal.rotation.w] as const;
    const localStart = rotateInverse(sub(start, [portal.position.x, portal.position.y, portal.position.z]), rotation);
    const localTravel = rotateInverse(travel, rotation);
    if (Math.abs(localTravel[2]) <= PLANE_EPSILON) continue;
    const fraction = -localStart[2] / localTravel[2];
    if (fraction < 0 || fraction > 1) continue;
    if (Math.abs(localStart[0] + localTravel[0] * fraction) > portal.opening.width / 2
      || Math.abs(localStart[1] + localTravel[1] * fraction) > portal.opening.height / 2) continue;
    crossings.push({ end: name, front: localTravel[2] < 0, fraction, point: add(start, scale(travel, fraction)) });
  }
  return crossings.sort((left, right) => left.fraction - right.fraction);
}

/**
 * How a straight beam from the eye reaches an eye-space target.
 * `through` enters one open end from its front face, and the part beyond the
 * linked end crosses no other opening. Every other aperture crossing blocks.
 */
export type BeamPath =
  | { readonly kind: 'clear' }
  | { readonly kind: 'through'; readonly end: PortalEndName; readonly point: Vec3 }
  | { readonly kind: 'blocked'; readonly point: Vec3 };

export function beamPath(world: PhysicsWorld3D, eye: Vec3, target: Vec3): BeamPath {
  const [first] = openingCrossings(world, eye, target);
  if (!first) return { kind: 'clear' };
  if (!first.front || first.fraction <= PLANE_EPSILON) return { kind: 'blocked', point: first.point };
  const exitStart = throughPortal(first.point, first.end);
  const beyond = openingCrossings(world, exitStart, throughPortal(target, first.end))
    .find((crossing) => crossing.fraction > PLANE_EPSILON);
  return beyond ? { kind: 'blocked', point: first.point } : { kind: 'through', end: first.end, point: first.point };
}

/** True when the beam reaches an eye-space target along the route `portal`. */
export function beamFollows(path: BeamPath, portal: BeamPortal): boolean {
  return path.kind === 'clear' ? portal === null : path.kind === 'through' && path.end === portal;
}

/** The center of an end's opening. */
export function portalEndCenter(end: PortalEndName): Vec3 {
  const { position } = endState(end);
  return [position.x, position.y, position.z];
}

/** True when a point is behind the plane of an end, measured from its front face. */
export function behindEnd(end: PortalEndName, point: Vec3): boolean {
  return signedDistance(endState(end), point) < 0;
}

/** Moves a point behind the entry end onto its plane. Other points do not move. */
export function inFrontOfEntry(entry: PortalEndName, point: Vec3): Vec3 {
  const end = endState(entry);
  const behind = signedDistance(end, point);
  if (behind >= 0) return point;
  const yaw = yawOf(end);
  return [point[0] - Math.sin(yaw) * behind, point[1], point[2] - Math.cos(yaw) * behind];
}

const BEAM_OPENING_MARGIN = 0.15;

/**
 * Where a drawn beam passes the entry end: the meeting point of the straight
 * segment with the entry plane, moved inside the opening. The simulation
 * checks the straight beam, so this point is normally inside already.
 */
export function beamOpeningPoint(entry: PortalEndName, from: Vec3, to: Vec3): Vec3 {
  const end = endState(entry);
  const fromSide = signedDistance(end, from);
  const toSide = signedDistance(end, to);
  const denominator = fromSide - toSide;
  const fraction = Math.abs(denominator) > PLANE_EPSILON ? Math.min(1, Math.max(0, fromSide / denominator)) : 0.5;
  const onLine = add(from, scale(sub(to, from), fraction));
  const yaw = yawOf(end);
  const cosine = Math.cos(yaw);
  const sine = Math.sin(yaw);
  const dx = onLine[0] - end.position.x;
  const dz = onLine[2] - end.position.z;
  const halfWidth = end.opening.width / 2 - BEAM_OPENING_MARGIN;
  const halfHeight = end.opening.height / 2 - BEAM_OPENING_MARGIN;
  const localX = Math.min(halfWidth, Math.max(-halfWidth, cosine * dx - sine * dz));
  const localY = Math.min(halfHeight, Math.max(-halfHeight, onLine[1] - end.position.y));
  return [end.position.x + cosine * localX, end.position.y + localY, end.position.z - sine * localX];
}

/**
 * The beam route for drawing: the route that puts the held body nearest the
 * muzzle. Each hop moves the body more than the beam can reach, so the
 * nearest image is the real route. It also covers a predicted local crossing.
 */
export function nearestBeamPortal(muzzle: Vec3, body: Vec3): BeamPortal {
  let best: BeamPortal = null;
  let bestDistance = Math.hypot(...sub(body, muzzle));
  for (const portal of ['A', 'B'] as const) {
    const distance = Math.hypot(...sub(beamEyeSpace(body, portal), muzzle));
    if (distance < bestDistance) {
      best = portal;
      bestDistance = distance;
    }
  }
  return best;
}

function signedDistance(end: PortalRenderEnd3D, point: Vec3): number {
  const yaw = yawOf(end);
  const normalX = Math.sin(yaw);
  const normalZ = Math.cos(yaw);
  return normalX * (point[0] - end.position.x)
    + normalZ * (point[2] - end.position.z);
}

function pointAtPlane(before: Vec3, after: Vec3, startDistance: number, endDistance: number): Vec3 | null {
  if (startDistance < -PLANE_EPSILON || endDistance >= -PLANE_EPSILON) return null;
  const fraction = startDistance / (startDistance - endDistance);
  return [
    before[0] + (after[0] - before[0]) * fraction,
    before[1] + (after[1] - before[1]) * fraction,
    before[2] + (after[2] - before[2]) * fraction,
  ];
}

function fitsOpening(end: PortalRenderEnd3D, point: Vec3): boolean {
  const yaw = yawOf(end);
  const dx = point[0] - end.position.x;
  const dz = point[2] - end.position.z;
  const localX = Math.cos(yaw) * dx - Math.sin(yaw) * dz;
  const halfHeight = PLAYER_RADIUS + PLAYER_HALF_HEIGHT;
  return Math.abs(localX) <= RETURNS_OPENING.width * 0.5 - PLAYER_RADIUS + OPENING_CLEARANCE
    && Math.abs(point[1] - end.position.y) <= RETURNS_OPENING.height * 0.5 - halfHeight + OPENING_CLEARANCE;
}

function blockedAtEntry(end: PortalRenderEnd3D, point: Vec3, velocity: Vec3): { readonly position: Vec3; readonly velocity: Vec3; readonly grounded: false } {
  const yaw = yawOf(end);
  const normal: Vec3 = [Math.sin(yaw), 0, Math.cos(yaw)];
  const normalSpeed = velocity[0] * normal[0] + velocity[2] * normal[2];
  const enteringSpeed = Math.min(normalSpeed, 0);
  return {
    position: [
      point[0] + normal[0] * (PLAYER_RADIUS + 0.005),
      point[1],
      point[2] + normal[2] * (PLAYER_RADIUS + 0.005),
    ],
    velocity: [
      velocity[0] - normal[0] * enteringSpeed,
      velocity[1],
      velocity[2] - normal[2] * enteringSpeed,
    ],
    grounded: false,
  };
}

function isFloorContact(
  hit: { readonly normal: { readonly y: number }; readonly point: { readonly y: number } },
  position: Vec3,
): boolean {
  const capsuleBottom = position[1] - PLAYER_RADIUS - PLAYER_HALF_HEIGHT;
  return hit.normal.y > 0.5
    && Math.abs(hit.point.y - FLOOR_Y) <= FLOOR_CONTACT_TOLERANCE
    && capsuleBottom >= FLOOR_Y - FLOOR_CONTACT_TOLERANCE;
}

type PortalQueryWorld = PhysicsQueryView3D & { readonly portalPairs?: PhysicsWorld3D['portalPairs'] };

function hasExitBlock(world: PortalQueryWorld, position: Vec3, travel: Vec3): boolean {
  const overlapping = world.overlap({
    ...EXIT_CHECK,
    shape: PLAYER_CAPSULE,
    x: meters(position[0]),
    y: meters(position[1]),
    z: meters(position[2]),
    orientation: { x: 0, y: 0, z: 0, w: 1 },
  });
  if (overlapping.some((hit) => !isFloorContact(hit, position))) return true;

  const distance = Math.hypot(travel[0], travel[1], travel[2]);
  if (distance <= PLANE_EPSILON) return false;
  const cast = world.shapeCast({
    ...EXIT_CHECK,
    shape: PLAYER_CAPSULE,
    x: meters(position[0]),
    y: meters(position[1]),
    z: meters(position[2]),
    dx: travel[0] / distance,
    dy: travel[1] / distance,
    dz: travel[2] / distance,
    maxDistance: meters(EXIT_CAST_DISTANCE),
    orientation: { x: 0, y: 0, z: 0, w: 1 },
  });
  return cast.some((hit) => !isFloorContact(hit, position));
}

export function applyPortalTransform(point: Vec3, entry: PortalRenderEnd3D, exit: PortalRenderEnd3D): Vec3 {
  // These two ends use inverse 180-degree Y rotations. Their linked transform
  // has no rotation, so player heading and velocity stay fixed.
  return [
    point[0] + exit.position.x - entry.position.x,
    point[1],
    point[2] + exit.position.z - entry.position.z,
  ];
}

/** Crosses a game-owned open frame and rejects an occupied native exit pose. */
export function returnsCrossing(
  world: PortalQueryWorld,
  beforeCenter: Vec3,
  afterCenter: Vec3,
  velocity: Vec3,
  returnsOpenWhenUnlisted = true,
): { readonly kind: 'crossed'; readonly entered: PortalEndName; readonly position: Vec3; readonly velocity: Vec3 }
  | { readonly kind: 'blocked'; readonly position: Vec3; readonly velocity: Vec3; readonly grounded: false }
  | null {
  const isOpen = world.portalPairs !== undefined
    ? world.portalPairs.some((pair) => pair.id === RETURNS_PAIR_ID && pair.open)
    : returnsOpenWhenUnlisted;
  if (!isOpen) return null;

  const candidates = [
    { name: 'A', entry: RETURNS_PAIR.portalA, exit: RETURNS_PAIR.portalB },
    { name: 'B', entry: RETURNS_PAIR.portalB, exit: RETURNS_PAIR.portalA },
  ] as const;

  for (const { name, entry, exit } of candidates) {
    const startDistance = signedDistance(entry, beforeCenter);
    const endDistance = signedDistance(entry, afterCenter);
    const crossing = pointAtPlane(beforeCenter, afterCenter, startDistance, endDistance);
    if (!crossing) continue;
    const localX = Math.cos(yawOf(entry)) * (crossing[0] - entry.position.x) - Math.sin(yawOf(entry)) * (crossing[2] - entry.position.z);
    if (Math.abs(localX) > RETURNS_OPENING.width / 2 + PLAYER_RADIUS
      || Math.abs(crossing[1] - entry.position.y) > RETURNS_OPENING.height / 2 + PLAYER_RADIUS + PLAYER_HALF_HEIGHT) continue;
    if (!fitsOpening(entry, crossing)) {
      return { kind: 'blocked', ...blockedAtEntry(entry, crossing, velocity) };
    }

    const position = applyPortalTransform(afterCenter, entry, exit);
    const travel: Vec3 = [afterCenter[0] - beforeCenter[0], afterCenter[1] - beforeCenter[1], afterCenter[2] - beforeCenter[2]];
    if (hasExitBlock(world, position, travel)) {
      return { kind: 'blocked', ...blockedAtEntry(entry, crossing, velocity) };
    }

    return { kind: 'crossed', entered: name, position, velocity };
  }
  return null;
}
