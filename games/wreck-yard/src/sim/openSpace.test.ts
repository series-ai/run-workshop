import { expect, it } from 'vitest';
import { meters } from '@series-inc/rundot-syncplay/physics/3d';
import { FLOOR_Y, PLAYER_HEIGHT, PLAYER_RADIUS } from './constants';
import { testSim } from './testSim';

const HALF = PLAYER_HEIGHT * 0.5 - PLAYER_RADIUS;

function staticBlockers(x: number, y: number, z: number): string[] {
  const sim = testSim();
  return sim.physics.world.overlap({
    x: meters(x), y: meters(y), z: meters(z),
    shape: { type: 'capsule', radius: meters(PLAYER_RADIUS), halfHeight: meters(HALF) },
    hitStatics: true, hitDynamics: false, hitTriggers: false, hitSensors: false, maxPortalDepth: 0,
  }).map((hit) => hit.bodyKey ?? String(hit.bodyId));
}

// The gantry crane has no mesh. Its legs, braces, and hook must not leave invisible colliders.
it.each([
  ['the old north crane leg', -13.5, -3.7],
  ['the old crane braces', -13.5, -1.5],
  ['the old south crane leg', -13.5, 0.7],
])('lets a standing player stand at %s, in front of the load test tower', (_name, x, z) => {
  expect(staticBlockers(x, FLOOR_Y + PLAYER_RADIUS + HALF + 0.06, z)).toEqual([]);
});

it('leaves no invisible hook over the middle of the yard', () => {
  expect(staticBlockers(3.5, FLOOR_Y + 3.2, -1.5)).toEqual([]);
});
