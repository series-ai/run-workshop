import { expect, it } from 'vitest';
import { STORAGE } from './attractions';
import { FLOOR_Y } from './constants';
import { BLAST } from './fuelDrum';
import { NEUTRAL_INPUT } from './input';
import { addPhysicsBodies, makePhysicsBody, voxelStats } from './physics';
import { roadBarrelSpawn } from './roadCourse';
import { createCrateSpawns } from './storage';
import { fixtureGameBytes, patchState, replacePhysicsPose, testSim } from './testSim';

it('smashes an isolated crate in full detail on an unpressured single drum blast', () => {
  const sim = testSim();
  for (let tick = 0; tick < 20; tick += 1) sim.step([NEUTRAL_INPUT]);
  const crate = createCrateSpawns('returns')[0]!.body;
  const crateBody = { ...crate, id: 'isolated-blast-crate' };
  const drum = sim.state.contraptions.drums[0]!;
  sim.edit((physics) => {
    addPhysicsBodies(physics, [makePhysicsBody(crateBody, {
      position: [8, FLOOR_Y + 0.5, 11],
      rotation: [0, 0, 0, 1],
      linearVelocity: [0, 0, 0],
      angularVelocity: [0, 0, 0],
    })]);
    replacePhysicsPose(physics, drum.bodyId, { x: 8, y: FLOOR_Y + 0.6, z: 12.1, vx: 0, vy: 0, vz: 0 });
  });
  patchState(sim, (s) => ({
    ...s,
    bodies: [...s.bodies, crateBody],
    contraptions: {
      ...s.contraptions,
      drums: s.contraptions.drums.map((d) => (d.bodyId === drum.bodyId ? { ...d, damage: 100, detonateAt: s.frame + 2 } : d)),
    },
  }));
  for (let tick = 0; tick < 4; tick += 1) sim.step([NEUTRAL_INPUT]);

  const pieces = sim.state.bodies.filter((body) => body.id.startsWith(`${crateBody.id}-p`));
  expect(pieces.filter((body) => body.crateShell)).toHaveLength(1);
  expect(pieces.filter((body) => !body.crateShell)).toHaveLength(6);
});

it('smashes the crates nearest a stack blast like crates under load without voxel craters', () => {
  const sim = testSim();
  for (let tick = 0; tick < 30; tick++) sim.step([NEUTRAL_INPUT]);
  const drum = sim.state.contraptions.drums[0]!;
  const front = STORAGE.center[2] + ((STORAGE.rows - 1) / 2) * STORAGE.spacing + STORAGE.size / 2 + 0.5;
  sim.edit((physics) => replacePhysicsPose(physics, drum.bodyId, { x: STORAGE.center[0], y: FLOOR_Y + 1.5, z: front, vx: 0, vy: 0, vz: 0 }));
  patchState(sim, (s) => ({ ...s, contraptions: { ...s.contraptions, drums: s.contraptions.drums.map((d) => (d.bodyId === drum.bodyId ? { ...d, damage: 100, detonateAt: s.frame + 3 } : d)) } }));
  for (let tick = 0; tick < 6; tick++) sim.step([NEUTRAL_INPUT]);

  const storage = sim.state.bodies.filter((body) => body.storageBay === 'storage');
  // A crate is whole, or a smashed piece that keeps its art. None is a cratered voxel chunk.
  const cratered = storage.filter((body) => body.crateOrigin === undefined && voxelStats(body.voxels).occupiedCount !== body.voxels.length);
  expect(cratered.map((body) => body.id)).toEqual([]);
  const shells = storage.filter((body) => body.crateShell);
  const splinters = storage.filter((body) => body.crateOrigin !== undefined && !body.crateShell);
  expect(shells.length).toBeGreaterThan(0);
  expect(shells.length).toBeLessThanOrEqual(BLAST.crateSmashes);
  expect(splinters.length).toBeLessThanOrEqual(12);
  expect(sim.state.contraptions.crateBreaks.length).toBeGreaterThanOrEqual(shells.length);
  expect(sim.physics.world.readCounters().awakeBodyCount).toBeLessThan(440);
});

it('shares the per-tick blast smash allowance across simultaneous drums and replays identically', () => {
  const runPair = () => {
    const sim = testSim(2);
    const frontZ = STORAGE.center[2] + ((STORAGE.rows - 1) / 2) * STORAGE.spacing + STORAGE.size / 2 + 0.55;
    const addedBodies: typeof sim.state.bodies[number][] = [];
    const addedDrums: typeof sim.state.contraptions.drums[number][] = [];
    sim.edit((physics) => {
      for (const [id, pos] of [
        ['simul-drum-a', [STORAGE.center[0] - 1.5, FLOOR_Y + 1.2, frontZ] as const],
        ['simul-drum-b', [STORAGE.center[0] + 1.5, FLOOR_Y + 1.2, frontZ] as const],
      ] as const) {
        const spawn = roadBarrelSpawn(id, pos);
        addPhysicsBodies(physics, [makePhysicsBody(spawn.body, {
          position: spawn.position, rotation: spawn.rotation, linearVelocity: [0, 0, 0], angularVelocity: [0, 0, 0],
        })]);
        addedBodies.push(spawn.body);
        addedDrums.push({ bodyId: id, damage: 100, detonateAt: 3 });
      }
    });
    patchState(sim, (s) => ({
      ...s,
      bodies: [...s.bodies, ...addedBodies],
      contraptions: { ...s.contraptions, drums: [...s.contraptions.drums, ...addedDrums] },
    }));
    const inputs = [NEUTRAL_INPUT, NEUTRAL_INPUT];
    for (let tick = 0; tick < 3; tick += 1) sim.step(inputs);
    return {
      explosions: sim.state.stats.explosions,
      crateBreaksOnBlastTick: sim.state.contraptions.crateBreaks.filter((entry) => entry.frame === 3).length,
      digest: sim.physics.world.digest(),
      bytes: fixtureGameBytes(sim.state),
      order: sim.state.cratePieceOrder,
    };
  };

  const a = runPair();
  const b = runPair();
  expect(a.explosions).toBe(2);
  expect(a.crateBreaksOnBlastTick).toBeGreaterThan(0);
  expect(a.crateBreaksOnBlastTick).toBeLessThanOrEqual(BLAST.crateSmashes);
  expect(a.digest).toBe(b.digest);
  expect(a.order).toEqual(b.order);
  expect(a.bytes).toEqual(b.bytes);
});

