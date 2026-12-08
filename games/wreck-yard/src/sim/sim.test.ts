import { describe, expect, it } from 'vitest';
import { NEUTRAL_INPUT, TOOL } from './input';
import { physicsStateBodyById } from './physics';
import { aimFrom, testSim, type FixtureInput, type YardFixture, type FixtureSnapshot } from './testSim';

function aim([x, y, z]: readonly [number, number, number], height: number) {
  const forward = height * 0.14;
  return aimFrom([x, y + height, z + forward], [0, -height, -forward]);
}

/**
 * 150 ticks that use most of the sim: props settle, the torch cuts the gantry
 * (fractures add bodies), and the gravity gun grabs, carries, and drops a box.
 */
function scriptedInputs(): readonly FixtureInput[] {
  const sim = testSim();
  const gantry = physicsStateBodyById(sim.state.world, 'steel-gantry')!;
  const ballast = physicsStateBodyById(sim.state.world, 'ballast-box')!;
  const inputs: FixtureInput[] = [];
  for (let tick = 0; tick < 150; tick += 1) {
    if (tick < 20) inputs.push(NEUTRAL_INPUT);
    else if (tick < 80) {
      const x = gantry.x - 1 + 0.6 * (tick - 20) / 59;
      inputs.push({ ...NEUTRAL_INPUT, tool: TOOL.torch, pressed: true, ...aimFrom([x, gantry.y + 0.36, gantry.z + 2], [0, 0, -1]) });
    }
    else if (tick < 130) inputs.push({ ...NEUTRAL_INPUT, tool: TOOL.hand, pressed: true, ...aim([ballast.x + Math.sin(tick / 12), ballast.y + 1.5, ballast.z], 6) });
    else inputs.push(NEUTRAL_INPUT);
  }
  return inputs;
}

/** Encoded saves at every 10th tick: the bytes that peers checksum and late joiners load. */
function run(stepOne: (sim: YardFixture, input: FixtureInput) => void): FixtureSnapshot[] {
  const sim = testSim();
  const out: FixtureSnapshot[] = [];
  for (const [tick, input] of scriptedInputs().entries()) {
    stepOne(sim, input);
    if (tick % 10 === 9) {
      const save = sim.save();
      out.push(sim.snapshot(save));
      sim.release(save);
    }
  }
  return out;
}

describe('YardFixture', () => {
  it('cuts the gantry in the scripted session, so the parity tests cover fractures', () => {
    const sim = testSim();
    const before = sim.state.bodies.length;
    for (const input of scriptedInputs()) sim.step([input]);
    expect(sim.state.stats.torchCuts + sim.state.stats.fractures).toBeGreaterThan(0);
    expect(sim.state.bodies.length).toBeGreaterThan(before);
  });

  // Peers that roll back step from a restored world; peers that do not step the
  // live world on. Any solver state outside the checkpoint would split them.
  it('a world restored from a native save before every tick matches a world that steps on', () => {
    const stepOn = run((sim, input) => { sim.step([input]); });
    const rollback = run((sim, input) => {
      const save = sim.save();
      sim.step([input]);
      sim.restore(save);
      sim.step([input]);
      sim.release(save);
    });
    expect(rollback).toEqual(stepOn);
  });

  it('a world loaded from encoded bytes before every tick matches a world that steps on', () => {
    const stepOn = run((sim, input) => { sim.step([input]); });
    const loaded = run((sim, input) => {
      const save = sim.save();
      const bytes = sim.snapshot(save);
      sim.release(save);
      const decoded = sim.importSnapshot(bytes);
      sim.restore(decoded);
      sim.release(decoded);
      sim.step([input]);
    });
    expect(loaded).toEqual(stepOn);
  });

  it('round trips a save through bytes', () => {
    const sim = testSim();
    for (const input of scriptedInputs().slice(0, 60)) sim.step([input]);
    const save = sim.save();
    const bytes = sim.snapshot(save);
    const decoded = sim.importSnapshot(bytes);
    try {
      expect(decoded.state.frame).toBe(save.state.frame);
      expect(sim.snapshot(decoded)).toEqual(bytes);
    } finally {
      sim.release(decoded);
      sim.release(save);
    }
  });

  it('rejects a released save', () => {
    const sim = testSim();
    const save = sim.save();
    sim.release(save);
    expect(() => sim.restore(save)).toThrow();
  });
});
