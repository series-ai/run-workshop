import { expect, it } from 'vitest';
import { INITIAL_FAN, fanSpawns, pressFan, stepFan } from './airTest';
import { AIR_TEST, FAN_SOLIDS } from './airTestSite';
import { addPhysicsBodies, makePhysicsBody, makeWorld, physicsBodyById, shellBody, type OpenYardPhysicsWorld } from './physics';

function simulateFan(active: boolean) {
  const world = makeWorld();
  const physics: OpenYardPhysicsWorld = { world, bodyIds: new Map() };
  try {
    const samples = fanSpawns();
    addPhysicsBodies(physics, [
      ...FAN_SOLIDS.map(shellBody),
      ...samples.map(({ body, position, rotation }) => makePhysicsBody(body, {
        position, rotation, linearVelocity: [0, 0, 0], angularVelocity: [0, 0, 0],
      })),
    ]);
    const bodies = samples.map(({ body }) => body);
    let state = active ? pressFan(pressFan(INITIAL_FAN)) : INITIAL_FAN;
    let ballPeak = -Infinity;
    let steelPeak = -Infinity;
    for (let frame = 1; frame <= 120; frame += 1) {
      state = stepFan(physics, bodies, state, frame);
      world.step();
      ballPeak = Math.max(ballPeak, physicsBodyById(physics, AIR_TEST.ballId)!.y);
      steelPeak = Math.max(steelPeak, physicsBodyById(physics, AIR_TEST.blockId)!.y);
    }
    return { ballPeak, steelPeak, passes: state.passes };
  } finally {
    world.dispose();
  }
}

it('uses wind to lift the foam ball through the ring while the steel block stays on the grille', () => {
  const off = simulateFan(false);
  const high = simulateFan(true);
  expect(off.ballPeak).toBeLessThan(AIR_TEST.ringY);
  expect(off.passes).toBe(0);
  expect(high.ballPeak).toBeGreaterThan(AIR_TEST.ringY);
  expect(high.passes).toBeGreaterThan(0);
  expect(high.steelPeak - off.steelPeak).toBeLessThan(0.12);
});

it('keeps the current ring pass when the fan speed changes', () => {
  const low = { ...INITIAL_FAN, mode: 'low', passes: 1, ballAbove: true } as const;
  expect(pressFan(low)).toEqual({ ...low, mode: 'high' });
});
