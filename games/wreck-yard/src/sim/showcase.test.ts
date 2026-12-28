import { expect, it } from 'vitest';
import { BUTTONS, type ButtonId } from './contraptions';
import { NEUTRAL_INPUT } from './input';
import { patchPlayer, testSim } from './testSim';

it('runs the station controls in one room and resumes them from a snapshot', () => {
  const sim = testSim();
  const press = (id: ButtonId) => {
    const { base } = BUTTONS.find((button) => button.id === id)!;
    patchPlayer(sim, { x: base[0], y: base[1] + 0.4, z: base[2] + 1, vx: 0, vy: 0, vz: 0 });
    sim.step([NEUTRAL_INPUT]);
    const state = sim.step([{ ...NEUTRAL_INPUT, use: true }]);
    expect(state.players[0]!.feedback?.result).toBe('press');
    return state.showcase;
  };
  expect(press('crane').crane.phase).toBe('hoisting');
  expect(press('fan').fan.mode).toBe('low');
  expect(press('drop-test').drop.kind).toBe('measuring');
  expect(press('sort-line').sort.lane).toBe('north');
  const saved = sim.save();
  try {
    const packet = sim.snapshot(saved);
    const expected = sim.step([NEUTRAL_INPUT]);
    sim.restoreSnapshot(packet);
    expect(sim.state.showcase).toEqual(saved.state.showcase);
    const resumed = sim.step([NEUTRAL_INPUT]);
    expect(resumed.showcase).toEqual(expected.showcase);
    expect(resumed.world.bodies).toEqual(expected.world.bodies);
  } finally { sim.release(saved); }
});
