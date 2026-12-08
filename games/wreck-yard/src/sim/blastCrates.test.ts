import { expect, it } from 'vitest';
import { STORAGE } from './attractions';
import { FLOOR_Y } from './constants';
import { BLAST } from './fuelDrum';
import { NEUTRAL_INPUT } from './input';
import { voxelStats } from './physics';
import { patchState, replacePhysicsPose, testSim } from './testSim';

it('smashes the crates nearest a blast like crates, and carves no voxel craters into the stack', () => {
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
  expect(shells.length).toBeGreaterThan(0);
  expect(shells.length).toBeLessThanOrEqual(BLAST.crateSmashes);
  expect(storage.filter((body) => body.crateOrigin !== undefined && !body.crateShell).length).toBeGreaterThanOrEqual(shells.length * 6);
});

