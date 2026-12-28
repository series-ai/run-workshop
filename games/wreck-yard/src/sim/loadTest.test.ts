import { expect, it } from 'vitest';
import { NEUTRAL_INPUT, TOOL } from './input';
import { physicsStateBodyById } from './physics';
import { aimFrom, patchPlayer, testSim } from './testSim';

it('holds the load until the player cuts a marked support and can reset the fixture', () => {
  const sim = testSim();
  for (let tick = 0; tick < 20; tick++) sim.step([NEUTRAL_INPUT]);
  const height = physicsStateBodyById(sim.state.world, 'load-test-weight')?.y;
  expect(height).toBeGreaterThan(2);
  for (let tick = 0; tick < 100; tick++) sim.step([NEUTRAL_INPUT]);
  expect(physicsStateBodyById(sim.state.world, 'load-test-weight')!.y).toBeCloseTo(height!, 1);
  const cut = { ...NEUTRAL_INPUT, tool: TOOL.torch, pressed: true, ...aimFrom([-16, 1.2, 1.7], [0, -1.1, -1.14]) };
  for (let tick = 0; tick < 12; tick++) sim.step([cut]);
  expect(sim.state.stats.torchCuts).toBeGreaterThan(0);
  for (let tick = 0; tick < 45; tick++) sim.step([NEUTRAL_INPUT]);
  const shifted = physicsStateBodyById(sim.state.world, 'load-test-weight')!;
  expect(shifted.y).toBeLessThan(height! - 0.2);
  patchPlayer(sim, { x: -14.4, y: -0.5, z: 3 });
  sim.step([{ ...NEUTRAL_INPUT, use: true }]);
  expect(physicsStateBodyById(sim.state.world, 'load-test-weight')!.y).toBeGreaterThan(height! - 0.1);
  expect(sim.state.bodies.filter((body) => body.label === 'Load Test Tower').map((body) => body.id)).toEqual(['destructible-tower']);
});
