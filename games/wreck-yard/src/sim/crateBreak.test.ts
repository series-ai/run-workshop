import { describe, expect, it } from 'vitest';
import { FLOOR_Y, IMPACT_COOLDOWN_TICKS, TICK_RATE } from './constants';
import { breakCrate, CRATE_BREAK, isBreakableCrate } from './crateBreak';
import { NEUTRAL_INPUT } from './input';
import { IDENTITY_QUAT } from './math';
import { physicsStateBodyById, setPhysicsBodyVelocity, voxelStats } from './physics';
import type { YardBody, YardState } from './state';
import { createCrateSpawns } from './storage';
import { replacePhysicsPose, testSim, type YardFixture } from './testSim';

const crate = (): YardBody => createCrateSpawns('storage')[0]!.body;
const pose = { position: [0, 1, 0] as const, rotation: IDENTITY_QUAT, linearVelocity: [0, -0.3, 0] as const, angularVelocity: [0, 0, 0] as const };

function runTicks(sim: YardFixture, ticks: number): YardState {
  let state = sim.state;
  for (let tick = 0; tick < ticks; tick += 1) state = sim.step([NEUTRAL_INPUT]);
  return state;
}

/** Drops the first returns crate from `height` (m) above the open floor at the yard centre. */
function dropCrate(sim: YardFixture, height: number): string {
  const id = sim.state.bodies.find((body) => body.storageBay === 'returns' && isBreakableCrate(body, sim.state.frame))!.id;
  const speed = Math.sqrt(2 * 9.81 * height);
  sim.edit((physics) => replacePhysicsPose(physics, id, { x: 4, y: FLOOR_Y + 0.6, z: 8, vx: 0, vy: -speed / TICK_RATE, vz: 0 }));
  return id;
}

describe('fragile crate break', () => {
  const filled = (body: YardBody, [x, y, z]: readonly [number, number, number]) =>
    body.voxels[x + y * body.dims.x + z * body.dims.x * body.dims.y] !== 0;

  it('caves in the hit face: an open five-sided shell and six boards that keep the faces, the bay, and the material', () => {
    const source = crate();
    const result = breakCrate(source, pose, [11.4, 6, 6], 7, 40);
    expect(result.fragments).toHaveLength(7);
    expect(result.nextSerial).toBe(14);
    const [shell, ...boards] = result.fragments.map((piece) => piece.body);
    expect(shell).toMatchObject({ crateShell: true, crateOrigin: [0, 0, 0], dims: { x: 12, y: 12, z: 12 } });
    // Hollow, open where it was hit, and closed on the other five sides.
    expect(filled(shell!, [6, 6, 6])).toBe(false);
    expect(filled(shell!, [11, 6, 6])).toBe(false);
    for (const wall of [[0, 6, 6], [6, 0, 6], [6, 11, 6], [6, 6, 0], [6, 6, 11]] as const) expect(filled(shell!, wall)).toBe(true);
    expect(isBreakableCrate(shell!, 40)).toBe(false);
    expect(isBreakableCrate(shell!, 40 + IMPACT_COOLDOWN_TICKS)).toBe(true);
    boards.forEach((board, row) => {
      expect(board).toMatchObject({ dims: { x: 1, y: 2, z: 12 }, crateOrigin: [11, 2 * row, 0], motion: 'dynamic' });
      const voxels = voxelStats(board.voxels).occupiedCount;
      // Splintered ends: a board loses a few voxels at its ends, never its middle.
      expect(voxels).toBeGreaterThanOrEqual(16);
      expect(voxels).toBeLessThanOrEqual(24);
      expect(filled(board, [0, 0, 6]) && filled(board, [0, 1, 6])).toBe(true);
      expect(isBreakableCrate(board, 1000)).toBe(false);
    });
    for (const body of [shell!, ...boards]) {
      expect(body).toMatchObject({ material: 'wood', storageBay: source.storageBay, crateFaces: source.crateFaces });
      expect(body.renderModel).toBeUndefined();
    }
    expect(new Set(result.fragments.map((piece) => piece.body.id)).size).toBe(7);
  });

  it('splits the face that the hit is nearest: a top hit makes boards along the top', () => {
    const boards = breakCrate(crate(), pose, [5, 11.7, 4], 0, 0).fragments.slice(1).map((piece) => piece.body);
    expect(boards.map((board) => board.crateOrigin)).toEqual([0, 1, 2, 3, 4, 5].map((row) => [0, 11, 2 * row]));
    for (const board of boards) expect(board.dims).toEqual({ x: 12, y: 1, z: 2 });
  });

  it('caves in the side nearest the hit, not the floor face, when a crate lands on its bottom', () => {
    // A bottom hit toward the +z side: the +z face opens, so the boards are not trapped under the shell.
    const boards = breakCrate(crate(), pose, [6, -0.4, 9.5], 0, 0).fragments.slice(1).map((piece) => piece.body);
    expect(boards.map((board) => board.crateOrigin)).toEqual([0, 1, 2, 3, 4, 5].map((row) => [0, 2 * row, 11]));
    // Upside down, the same crate face points up, so it is the one that caves in.
    const flipped = { ...pose, rotation: [1, 0, 0, 0] as const };
    const top = breakCrate(crate(), flipped, [6, -0.4, 9.5], 0, 0).fragments.slice(1).map((piece) => piece.body);
    expect(top.map((board) => board.crateOrigin)).toEqual([0, 1, 2, 3, 4, 5].map((row) => [0, 0, 2 * row]));
  });

  it('bursts a shell into its five wall panels, which keep every voxel and never break again', () => {
    const shell = breakCrate(crate(), pose, [6, 6, 11.5], 0, 0).fragments[0]!.body;
    const result = breakCrate(shell, pose, [6, 6, 0], 20, 100);
    expect(result.fragments).toHaveLength(5);
    expect(result.nextSerial).toBe(25);
    const total = result.fragments.reduce((sum, piece) => sum + voxelStats(piece.body.voxels).occupiedCount, 0);
    expect(total).toBe(voxelStats(shell.voxels).occupiedCount);
    for (const { body } of result.fragments) {
      expect(Math.min(body.dims.x, body.dims.y, body.dims.z)).toBe(1);
      expect(body.crateShell).toBeUndefined();
      expect(isBreakableCrate(body, 1000)).toBe(false);
    }
  });

  it('refuses a body that is not a whole crate or a shell', () => {
    const board = breakCrate(crate(), pose, [6, 6, 11.5], 0, 0).fragments[1]!.body;
    expect(() => breakCrate(board, pose, [1, 1, 0], 0, 0)).toThrow('WRECK_YARD_CRATE_NOT_BREAKABLE');
  });

  it('breaks a crate that falls 5 m onto the floor, and counts it as a break', () => {
    const sim = testSim(1);
    const id = dropCrate(sim, 5);
    const early = runTicks(sim, 5);
    expect(early.contraptions.crateBreaks.map((entry) => entry.crateId)).toEqual([id]);
    const state = runTicks(sim, 10);
    expect(physicsStateBodyById(state.world, id)).toBeUndefined();
    // The shell and the six boards of the face that hit the floor.
    expect(state.bodies.filter((body) => body.id.startsWith(`${id}-p`))).toHaveLength(7);
    expect(state.stats.fractures).toBe(1);
    // The break stays in the state for a few ticks, for the sound and the splinters.
    expect(state.contraptions.crateBreaks).toEqual([]);
  });

  it('keeps a crate whole after a 1 m fall', () => {
    const sim = testSim(1);
    const id = dropCrate(sim, 1);
    const state = runTicks(sim, 15);
    expect(physicsStateBodyById(state.world, id)).toBeDefined();
    expect(state.stats.fractures).toBe(0);
  });

  it('breaks at most CRATE_BREAK.maxPerTick crates in one tick when the whole stack is shoved hard', () => {
    const sim = testSim(1);
    runTicks(sim, 5);
    const bottom = sim.state.bodies.filter((body) => body.storageBay === 'storage').slice(0, 40).map((body) => body.id);
    sim.edit((physics) => { for (const id of bottom) setPhysicsBodyVelocity(physics, id, [0, 0, 12 / TICK_RATE]); });
    let before = sim.state.stats.fractures;
    let most = 0;
    for (let tick = 0; tick < 120; tick++) {
      const state = sim.step([NEUTRAL_INPUT]);
      most = Math.max(most, state.stats.fractures - before);
      before = state.stats.fractures;
    }
    expect(sim.state.stats.fractures).toBeGreaterThan(0);
    expect(most).toBeLessThanOrEqual(CRATE_BREAK.maxPerTick);
  });
});
