import { describe, expect, it } from 'vitest';
import { STORAGE } from './attractions';
import { FLOOR_Y, PLAYER_EYE_OFFSET, TICK_RATE } from './constants';
import { NEUTRAL_INPUT, TOOL } from './input';
import { addPhysicsBodies, makePhysicsBody, physicsStateBodyById, setPhysicsBodyVelocity } from './physics';
import { roadBarrelSpawn } from './roadCourse';
import { freezeSettledStorageRubble, isStorageBodyFrozen } from './rubbleFreeze';
import { detachStorageCells } from './storageRuntime';
import { STORAGE_CRATE_SPAWNS } from './storageStack';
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
  it('lets unsupported crates fall when they have low speed', () => {
    const sim = testSim();
    const crates = STORAGE_CRATE_SPAWNS.slice(0, 40).map(({ body, position, rotation }, index) => ({
      body,
      physics: makePhysicsBody(body, {
        position: [position[0], FLOOR_Y + 0.8 + (index % 2) * 1.1, position[2] + 10],
        rotation,
        linearVelocity: [0, 0, 0],
        angularVelocity: [0, 0, 0],
        sleeping: false,
      }),
    }));
    const bodies = crates.map((crate) => crate.body);
    sim.edit((physics) => addPhysicsBodies(physics, crates.map((crate) => crate.physics)));
    patchState(sim, (state) => ({ ...state, bodies: [...state.bodies, ...bodies] }));
    const firstId = crates[0]!.body.id;
    const initialY = physicsStateBodyById(sim.state.world, firstId)!.y;
    freezeSettledStorageRubble(sim.physics, sim.state.bodies, sim.state.players);
    for (let tick = 0; tick < 3; tick += 1) sim.step([NEUTRAL_INPUT]);
    expect(physicsStateBodyById(sim.state.world, firstId)!.y).toBeLessThan(initialY);
  });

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
    expect(sim.state.players[0]!.feedback?.result).toBe('punt');
    expect(isStorageBodyFrozen(sim.physics, puntTarget.b.id)).toBe(false);
    const launched = sim.state.world.bodies.filter((body) => body.id === puntTarget.b.id
      || body.id.startsWith(puntTarget.b.id + '-p'));
    expect(launched.some((body) => Math.hypot(body.vx, body.vy, body.vz) * TICK_RATE > 1)).toBe(true);

    let maxActiveOnPunt = sim.physics.world.readBodyActivityCounts().active;
    for (let tick = 0; tick < 30; tick += 1) {
      sim.step([NEUTRAL_INPUT]);
      maxActiveOnPunt = Math.max(maxActiveOnPunt, sim.physics.world.readBodyActivityCounts().active);
    }
    // Must NOT wake the entire 400+ crate pile.
    expect(maxActiveOnPunt).toBeLessThan(60);

    // Now torch a crate in the settled pile for 30 ticks.
    const torchTarget = candidates.slice(1).find(({ b }) => isStorageBodyFrozen(sim.physics, b.id))!;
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

  it('lets the debris settle after three blasts and replays the same result after restore', () => {
    const sim = testSim(4);
    const inputs = [NEUTRAL_INPUT, NEUTRAL_INPUT, NEUTRAL_INPUT, NEUTRAL_INPUT];
    const frontZ = STORAGE.center[2] + ((STORAGE.rows - 1) / 2) * STORAGE.spacing + STORAGE.size / 2 + 0.55;
    const sideX = STORAGE.center[0] + ((STORAGE.columns - 1) / 2) * STORAGE.spacing + STORAGE.size / 2 + 0.55;
    const addedBodies: typeof sim.state.bodies[number][] = [];
    const addedDrums: typeof sim.state.contraptions.drums[number][] = [];
    sim.edit((physics) => {
      for (const [id, pos, detonateAt] of [
        ['stress-drum-1', [STORAGE.center[0] - 2, FLOOR_Y + 1.2, frontZ], 22],
        ['stress-drum-2', [STORAGE.center[0] + 2, FLOOR_Y + 1.2, frontZ], 25],
        ['stress-drum-3', [sideX, FLOOR_Y + 1.5, STORAGE.center[2]], 28],
      ] as const) {
        const spawn = roadBarrelSpawn(id, pos);
        addPhysicsBodies(physics, [makePhysicsBody(spawn.body, {
          position: spawn.position,
          rotation: spawn.rotation,
          linearVelocity: [0, 0, 0],
          angularVelocity: [0, 0, 0],
        })]);
        addedBodies.push(spawn.body);
        addedDrums.push({ bodyId: id, damage: 100, detonateAt });
      }
    });
    patchState(sim, (state) => ({
      ...state,
      bodies: [...state.bodies, ...addedBodies],
      contraptions: { ...state.contraptions, drums: [...state.contraptions.drums, ...addedDrums] },
    }));

    for (let tick = 0; tick < 170; tick += 1) sim.step(inputs);
    expect(sim.physics.world.readCounters().awakeBodyCount).toBeLessThan(250);
    for (let tick = 170; tick < 280; tick += 1) sim.step(inputs);
    const midSave = sim.save();
    try {
      for (let tick = 0; tick < 40; tick += 1) sim.step(inputs);
      const expectedSave = sim.save();
      const expected = sim.commitment(expectedSave);
      sim.release(expectedSave);

      sim.restore(midSave);
      for (let tick = 0; tick < 40; tick += 1) sim.step(inputs);
      const replayedSave = sim.save();
      const replayed = sim.commitment(replayedSave);
      sim.release(replayedSave);
      expect(replayed).toEqual(expected);
    } finally {
      sim.release(midSave);
    }

    const storageBodies = sim.state.bodies.filter((b) => b.storageBay === 'storage');
    const frozenCount = storageBodies.filter((b) => isStorageBodyFrozen(sim.physics, b.id)).length;
    expect(sim.state.stats.explosions).toBe(3);
    expect(storageBodies.length).toBeGreaterThan(400);
    // Fast freezing of still rubble (RUBBLE_FREEZE.freezePerTick, quiescentLinearMps) keeps fewer bodies
    // awake. So later crate breaks use a finer LOD (CRATE_BREAK.mediumAwakeBodies) and make more pieces.
    // The stack collapse benchmark still does about 17% less physics work.
    expect(storageBodies.filter((body) => body.crateOrigin !== undefined && !body.crateShell).length).toBeLessThan(150);
    expect(sim.state.stats.fractures).toBeGreaterThan(10);
    expect(frozenCount).toBeGreaterThan(300);
    expect(sim.physics.world.readCounters().awakeBodyCount).toBeLessThan(100);
  });
});
