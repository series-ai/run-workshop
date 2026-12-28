import { describe, expect, it } from 'vitest';
import { PLAYER_EYE_OFFSET, SHELL_PREFIX, TANK, TORCH_RANGE } from './constants';
import { NEUTRAL_INPUT, TOOL } from './input';
import { halfExtents, physicsStateBodyById, removePhysicsBodies, } from './physics';
import { replacePhysicsPose, aimFrom, testSim, type FixtureInput, type YardFixture } from './testSim';

type V = readonly [number, number, number];
const ray = (origin: V, target: V) => aimFrom(origin, [target[0] - origin[0], target[1] - origin[1], target[2] - origin[2]]);
const aimDown = ([x, y, z]: V, height: number) => aimFrom([x, y + height, z + height * 0.14], [0, -height, -height * 0.14]);
const settled = (): YardFixture => {
  const sim = testSim(1);
  for (let i = 0; i < 20; i += 1) sim.step([NEUTRAL_INPUT]);
  return sim;
};
const click = (sim: YardFixture, input: FixtureInput) => sim.step([input]);

describe('tool feedback', () => {
  it('reports a miss when the gravity gun ray hits nothing', () => {
    const state = click(settled(), { ...NEUTRAL_INPUT, tool: TOOL.hand, pressed: true, ...ray([5, 3, 8], [5, 30, 8]) });
    expect(state.players[0]!.grab).toBeNull();
    expect(state.players[0]!.feedback).toMatchObject({ result: 'miss', frame: state.frame });
  });

  it('reports blocked at the wall when the gravity gun hits static scenery', () => {
    const state = click(settled(), { ...NEUTRAL_INPUT, tool: TOOL.hand, pressed: true, ...ray([2, 0, 20], [2, 0, 30]) });
    const feedback = state.players[0]!.feedback!;
    expect(feedback.result).toBe('blocked');
    expect(feedback.point[2]).toBeCloseTo(25.7, 1);
  });

  it('does not grab a body through static scenery', () => {
    const sim = settled();
    const ball = physicsStateBodyById(sim.state.world, 'bowling-ball-1')!;
    // From below and beside the hopper platform, the ray passes through the platform first.
    const state = click(sim, { ...NEUTRAL_INPUT, tool: TOOL.hand, pressed: true, ...ray([ball.x, 1, ball.z + 4], [ball.x, ball.y, ball.z]) });
    expect(state.players[0]!.grab).toBeNull();
    expect(state.players[0]!.feedback!.result).toBe('blocked');
  });

  it('reports grab, then throw on release', () => {
    const sim = settled();
    const box = physicsStateBodyById(sim.state.world, 'ballast-box')!;
    const hold: FixtureInput = { ...NEUTRAL_INPUT, tool: TOOL.hand, pressed: true, ...aimDown([box.x, box.y, box.z], 6) };
    let state = click(sim, hold);
    expect(state.players[0]!.feedback!.result).toBe('grab');
    state = click(sim, { ...hold, pressed: false });
    expect(state.players[0]!.feedback!.result).toBe('throw');
  });

  it('reports blocked when a punt target is out of range', () => {
    const sim = settled();
    const start = sim.state;
    const box = physicsStateBodyById(start.world, 'ballast-box')!;
    const state = click(sim, { ...NEUTRAL_INPUT, tool: TOOL.hand, secondary: true, ...aimDown([box.x, box.y, box.z], 20) });
    expect(state.players[0]!.feedback!.result).toBe('blocked');
    expect(state.stats.throws).toBe(start.stats.throws);
  });

  it('scorches static scenery and cuts bodies with the torch', () => {
    // Both clicks start from the same settled yard.
    const sim = settled();
    const start = sim.save();
    const wall = click(sim, { ...NEUTRAL_INPUT, tool: TOOL.torch, pressed: true, ...ray([0, 0, 23.8], [0, 0, 30]) });
    expect(wall.players[0]!.feedback!.result).toBe('scorch');
    expect(wall.players[0]!.torch).toBeNull();
    const gantry = physicsStateBodyById(start.state.world, 'steel-gantry')!;
    sim.restore(start);
    sim.release(start);
    const body = click(sim, { ...NEUTRAL_INPUT, tool: TOOL.torch, pressed: true, ...aimDown([gantry.x + 0.2, gantry.y + 0.2, gantry.z], 2) });
    expect(body.players[0]!.feedback!.result).toBe('cut');
  });

  it('cuts a body 3.2 m away', () => {
    const sim = settled();
    const gantry = physicsStateBodyById(sim.state.world, 'steel-gantry')!;
    const reach = click(sim, { ...NEUTRAL_INPUT, tool: TOOL.torch, pressed: true, ...aimDown([gantry.x + 0.2, gantry.y + 0.2, gantry.z], 3.2) });
    expect(reach.players[0]!.feedback!.result).toBe('cut');
  });

  it('reaches only TORCH_RANGE: a body or wall farther away is a miss and is not cut', () => {
    // Both clicks start from the same settled yard.
    const sim = settled();
    const start = sim.save();
    const gantry = physicsStateBodyById(start.state.world, 'steel-gantry')!;
    const far = click(sim, { ...NEUTRAL_INPUT, tool: TOOL.torch, pressed: true, ...aimDown([gantry.x + 0.2, gantry.y + 0.2, gantry.z], 5) });
    expect(far.players[0]!.feedback!.result).toBe('miss');
    expect(far.players[0]!.torch).toBeNull();
    sim.restore(start);
    sim.release(start);
    const wall = click(sim, { ...NEUTRAL_INPUT, tool: TOOL.torch, pressed: true, ...ray([2, 0, 20], [2, 0, 30]) });
    expect(wall.players[0]!.feedback!.result).toBe('miss');
    expect(wall.players[0]!.feedback!.point[2]).toBeCloseTo(20 + TORCH_RANGE, 1);
  });

  it('does not burn under water: aimed into the tank, the flame stops at the surface and the sunken box is not cut', () => {
    const sim = settled();
    const box = sim.state.bodies.find((body) => body.id === 'ballast-box')!;
    const half = halfExtents(box.dims);
    sim.edit((physics) => {
      replacePhysicsPose(physics, 'ballast-box', { x: TANK.center[0], y: TANK.bottomY + half[1] + 0.02, z: TANK.center[2], vx: 0, vy: 0, vz: 0 });
      // The floats would sit above the water, where the torch does cut: move them out of the tank.
      replacePhysicsPose(physics, 'float-crate', { x: 6, y: 0, z: 11, vx: 0, vy: 0, vz: 0 });
      replacePhysicsPose(physics, 'float-drum', { x: 8, y: 0, z: 11, vx: 0, vy: 0, vz: 0 });
    });
    for (let i = 0; i < 30; i += 1) sim.step([NEUTRAL_INPUT]);
    const sunk = physicsStateBodyById(sim.state.world, 'ballast-box')!;
    expect(sunk.y + half[1]).toBeLessThan(TANK.surfaceY);
    const voxels = sim.state.bodies.find((body) => body.id === 'ballast-box')!.voxels;
    const down = { ...NEUTRAL_INPUT, tool: TOOL.torch, pressed: true, ...aimDown([sunk.x, sunk.y, sunk.z], TANK.surfaceY + 2.2 - sunk.y) };
    let state = sim.state;
    for (let i = 0; i < 12; i += 1) state = click(sim, down);
    expect(state.players[0]!.feedback!.result).toBe('quench');
    expect(state.players[0]!.feedback!.point[1]).toBeCloseTo(TANK.surfaceY, 2);
    expect(state.players[0]!.torch).toBeNull();
    expect(state.stats.torchCuts).toBe(0);
    expect(state.bodies.find((body) => body.id === 'ballast-box')!.voxels).toEqual(voxels);
  });

  it('only quenches when the nozzle is under water', () => {
    const sim = settled();
    // Make room for a submerged player capsule below the shallow tank.
    sim.edit((physics) => removePhysicsBodies(physics, [`${SHELL_PREFIX}tank-floor`, `${SHELL_PREFIX}floor`]));
    const inWater = [TANK.center[0], TANK.surfaceY - 0.3, TANK.center[2]] as const;
    const state = click(sim, { ...NEUTRAL_INPUT, tool: TOOL.torch, pressed: true, ...ray(inWater, [inWater[0] + 1, inWater[1], inWater[2]]) });
    const player = state.players[0]!;
    expect(player.feedback!.result).toBe('quench');
    expect(player.feedback!.point[1]).toBe(player.y + PLAYER_EYE_OFFSET);
  });
});
