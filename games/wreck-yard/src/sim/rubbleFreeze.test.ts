import { describe, expect, it } from 'vitest';
import { STORAGE } from './attractions';
import { FLOOR_Y, PLAYER_EYE_OFFSET, TICK_RATE } from './constants';
import { NEUTRAL_INPUT, TOOL } from './input';
import { physicsStateBodyById, setPhysicsBodyVelocity } from './physics';
import { isStorageBodyFrozen } from './rubbleFreeze';
import { detachStorageCells } from './storageRuntime';
import { aimFrom, patchPlayer, patchState, testSim, type YardFixture } from './testSim';

function knockOverAndSettle(sim: YardFixture): void {
  const cells = Array.from({ length: STORAGE.columns * STORAGE.rows }, (_, i) => ({
    col: i % STORAGE.columns,
    row: Math.floor(i / STORAGE.columns),
    tier: 0,
  }));
  let nextAttractions = sim.state.attractions;
  let nextBodies = [...sim.state.bodies];
  sim.edit((physics) => {
    const out = detachStorageCells(physics, nextAttractions, nextBodies, cells, { wake: true });
    nextAttractions = out.attractions;
    nextBodies = out.bodies;
    for (let i = 0; i < 200; i += 1) {
      const id = `shipping-storage-${i}`;
      if (physics.bodyIds.has(id)) {
        setPhysicsBodyVelocity(physics, id, [((i % 7) - 3) * 1.5 / TICK_RATE, 2 / TICK_RATE, 9 / TICK_RATE]);
      }
    }
  });
  patchState(sim, (state) => ({ ...state, attractions: nextAttractions, bodies: nextBodies }));
  for (let tick = 0; tick < 370; tick += 1) sim.step([NEUTRAL_INPUT]);
}

describe('settled storage rubble sleep-freeze', () => {
  it('freezes settled storage rubble and keeps island wakeups local on punt and torch', () => {
    const sim = testSim(1);
    knockOverAndSettle(sim);

    const storageBodies = sim.state.bodies.filter((b) => b.storageBay === 'storage');
    expect(storageBodies.length).toBeGreaterThan(300);
    const frozenCount = storageBodies.filter((b) => isStorageBodyFrozen(sim.physics, b.id)).length;
    expect(frozenCount).toBeGreaterThan(storageBodies.length * 0.8);

    // Pick a crate on the front edge of the settled pile and punt it.
    const candidates = storageBodies
      .map((b) => ({ b, p: physicsStateBodyById(sim.state.world, b.id)! }))
      .filter((e) => e.p && e.p.y > FLOOR_Y + 0.4)
      .sort((a, b) => b.p.z - a.p.z);
    const puntTarget = candidates[0]!;
    const puntEye = [puntTarget.p.x, puntTarget.p.y + 0.8, puntTarget.p.z + 2.4] as const;
    patchPlayer(sim, { x: puntEye[0], y: puntEye[1] - PLAYER_EYE_OFFSET, z: puntEye[2], vx: 0, vy: 0, vz: 0, grounded: true });
    sim.step([{
      ...NEUTRAL_INPUT,
      tool: TOOL.hand,
      secondary: true,
      ...aimFrom(puntEye, [puntTarget.p.x - puntEye[0], puntTarget.p.y - puntEye[1], puntTarget.p.z - puntEye[2]]),
    }]);

    let maxActiveOnPunt = 0;
    for (let tick = 0; tick < 30; tick += 1) {
      sim.step([NEUTRAL_INPUT]);
      maxActiveOnPunt = Math.max(maxActiveOnPunt, sim.physics.world.readBodyActivityCounts().active);
    }
    expect(isStorageBodyFrozen(sim.physics, puntTarget.b.id)).toBe(false);
    // Must NOT wake the entire 400+ crate pile.
    expect(maxActiveOnPunt).toBeLessThan(60);

    // Now torch a crate in the settled pile for 30 ticks.
    const torchTarget = candidates[Math.min(5, candidates.length - 1)]!;
    const p2 = physicsStateBodyById(sim.state.world, torchTarget.b.id)!;
    const torchEye = [p2.x, Math.max(FLOOR_Y + 1.4, p2.y + 0.5), p2.z + 2.1] as const;
    patchPlayer(sim, { x: torchEye[0], y: torchEye[1] - PLAYER_EYE_OFFSET, z: torchEye[2], vx: 0, vy: 0, vz: 0, grounded: true });
    const cutsBefore = sim.state.stats.torchCuts;
    let maxActiveOnTorch = 0;
    for (let tick = 0; tick < 30; tick += 1) {
      const cur = physicsStateBodyById(sim.state.world, torchTarget.b.id) ?? p2;
      sim.step([{
        ...NEUTRAL_INPUT,
        tool: TOOL.torch,
        pressed: true,
        ...aimFrom(torchEye, [cur.x - torchEye[0], cur.y - torchEye[1], cur.z - torchEye[2]]),
      }]);
      maxActiveOnTorch = Math.max(maxActiveOnTorch, sim.physics.world.readBodyActivityCounts().active);
    }
    expect(sim.state.stats.torchCuts).toBeGreaterThan(cutsBefore);
    expect(maxActiveOnTorch).toBeLessThan(80);
  });

  it('replays bit-identically across native checkpoint restore while freezing and unfreezing rubble', () => {
    const sim = testSim(1);
    knockOverAndSettle(sim);
    const saved = sim.save();
    try {
      for (let tick = 0; tick < 20; tick += 1) sim.step([NEUTRAL_INPUT]);
      const expectedSave = sim.save();
      const expected = sim.commitment(expectedSave);
      sim.release(expectedSave);

      sim.restore(saved);
      for (let tick = 0; tick < 20; tick += 1) sim.step([NEUTRAL_INPUT]);
      const replayedSave = sim.save();
      const replayed = sim.commitment(replayedSave);
      sim.release(replayedSave);

      expect(replayed).toEqual(expected);
    } finally {
      sim.release(saved);
    }
  });
});
