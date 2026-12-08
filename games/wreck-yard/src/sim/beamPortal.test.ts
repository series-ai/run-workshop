import { describe, expect, it } from 'vitest';
import type { Vec3 } from './math';
import {
  beamBodySpace,
  beamEyeSpace,
  beamFollows,
  beamOpeningPoint,
  beamPath,
  inFrontOfEntry,
  nearestBeamPortal,
  nextBeamPortal,
  RETURNS_PAIR,
  portalEndCenter,
  routeAfterBodyCrossings,
  routeAfterEyeCrossing,
  throughPortal,
} from './returns';
import { testSim } from './testSim';

const A = RETURNS_PAIR.portalA.position;
const B = RETURNS_PAIR.portalB.position;

describe('gravity beam portal route', () => {
  it.each([
    [null, 'body', 'A', 'A'],
    [null, 'body', 'B', 'B'],
    ['B', 'body', 'A', null],
    ['A', 'body', 'B', null],
    ['A', 'body', 'A', 'lost'],
    [null, 'eye', 'A', 'B'],
    [null, 'eye', 'B', 'A'],
    ['A', 'eye', 'A', null],
    ['B', 'eye', 'B', null],
    ['A', 'eye', 'B', 'lost'],
  ] as const)('route %s, %s enters %s -> %s', (current, mover, entered, expected) => {
    expect(nextBeamPortal(current, { mover, entered })).toBe(expected);
  });

  it('cues a player crossing that needs a second hop at the end the player came out of', () => {
    expect(routeAfterEyeCrossing(null, 'A')).toEqual({ kind: 'held', portal: 'B' });
    expect(routeAfterEyeCrossing('A', 'A')).toEqual({ kind: 'held', portal: null });
    expect(routeAfterEyeCrossing('A', 'B')).toEqual({ kind: 'lost', cueAt: 'A' });
    expect(routeAfterEyeCrossing('B', 'A')).toEqual({ kind: 'lost', cueAt: 'B' });
    expect(portalEndCenter('A')).toEqual([A.x, A.y, A.z]);
  });

  it('applies every body crossing of one tick in order', () => {
    const target: Vec3 = [A.x, A.y, A.z + 0.5];
    expect(routeAfterBodyCrossings({ portal: null, target }, ['A', 'B'])).toEqual({
      kind: 'held', portal: null, target: throughPortal(throughPortal(target, 'A'), 'B'),
    });
    expect(routeAfterBodyCrossings({ portal: null, target }, ['A'])).toEqual({
      kind: 'held', portal: 'A', target: throughPortal(target, 'A'),
    });
    expect(routeAfterBodyCrossings({ portal: null, target }, ['A', 'A'])).toEqual({ kind: 'lost', end: 'A' });
    expect(routeAfterBodyCrossings({ portal: 'B', target }, [])).toEqual({ kind: 'held', portal: 'B', target });
  });

  it('routes the drawn beam through a point inside the opening', () => {
    const muzzle: Vec3 = [A.x, A.y, A.z - 2];
    expect(beamOpeningPoint('A', muzzle, [A.x, A.y, A.z + 2])).toEqual([A.x, A.y, A.z]);
    const beside = beamOpeningPoint('A', muzzle, [A.x + 20, A.y + 20, A.z + 2]);
    expect(beside[2]).toBeCloseTo(A.z, 9);
    expect(Math.abs(beside[0] - A.x)).toBeLessThan(RETURNS_PAIR.portalA.opening.width / 2);
    expect(Math.abs(beside[1] - A.y)).toBeLessThan(RETURNS_PAIR.portalA.opening.height / 2);
  });

  it('keeps the drawn curve control point in front of the entry plane', () => {
    // A faces -Z; B faces +Z. Points behind each plane move onto it.
    expect(inFrontOfEntry('A', [A.x, A.y, A.z + 0.5])[2]).toBeCloseTo(A.z, 9);
    expect(inFrontOfEntry('B', [B.x, B.y, B.z - 0.5])[2]).toBeCloseTo(B.z, 9);
    const front: Vec3 = [A.x + 1, A.y, A.z - 0.5];
    expect(inFrontOfEntry('A', front)).toBe(front);
  });

  it('maps points between eye space and body space', () => {
    const point: Vec3 = [A.x, A.y, A.z + 0.5];
    expect(beamBodySpace(point, 'A')).toEqual(throughPortal(point, 'A'));
    expect(beamEyeSpace(beamBodySpace(point, 'A'), 'A')).toEqual(point);
    expect(beamBodySpace(point, null)).toBe(point);
  });

  it('reads the beam path through, beside, and behind an opening', () => {
    const sim = testSim();
    const world = sim.physics.world;
    // A's front faces -Z. B's front faces +Z.
    const eyeA: Vec3 = [A.x, A.y, A.z - 2];
    expect(beamPath(world, eyeA, [A.x, A.y, A.z - 1])).toEqual({ kind: 'clear' });
    const throughA = beamPath(world, eyeA, [A.x, A.y, A.z + 1]);
    expect(throughA.kind).toBe('through');
    expect(beamFollows(throughA, 'A')).toBe(true);
    expect(beamFollows(throughA, null)).toBe(false);
    expect(beamPath(world, [A.x + 4, A.y, A.z - 2], [A.x + 4, A.y, A.z + 1])).toEqual({ kind: 'clear' });
    expect(beamPath(world, [A.x, A.y, A.z + 2], [A.x, A.y, A.z - 1]).kind).toBe('blocked');
    expect(beamPath(world, [B.x, B.y, B.z + 2], [B.x, B.y, B.z - 1]).kind).toBe('through');

    sim.edit((physics) => physics.world.edit((ops) => ops.setPortalOpen({ id: RETURNS_PAIR.id }, false)));
    expect(beamPath(world, eyeA, [A.x, A.y, A.z + 1])).toEqual({ kind: 'clear' });
  });

  it('draws the beam along the route with the nearest held body image', () => {
    const muzzle: Vec3 = [A.x, A.y, A.z - 1];
    expect(nearestBeamPortal(muzzle, [A.x, A.y, A.z - 3])).toBeNull();
    expect(nearestBeamPortal(muzzle, throughPortal([A.x, A.y, A.z + 1], 'A'))).toBe('A');
    const muzzleB: Vec3 = [B.x, B.y, B.z + 1];
    expect(nearestBeamPortal(muzzleB, throughPortal([B.x, B.y, B.z - 1], 'B'))).toBe('B');
  });
});
