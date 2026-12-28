import { describe, expect, it } from 'vitest';
import { meters } from '@series-inc/rundot-syncplay/physics/3d';
import { assertCrateBodyFields } from './codec';
import { STORAGE } from './attractions';
import { FLOOR_Y, GRAVITY_GUN_PUNT_SPEED, IMPACT_COOLDOWN_TICKS, TICK_RATE, VOXEL_SIZE } from './constants';
import { breakCrate, CRATE_BREAK, crateBreakLod, isBreakableCrate } from './crateBreak';
import { NEUTRAL_INPUT } from './input';
import { IDENTITY_QUAT, rotateInverse, sub, type Vec3 } from './math';
import { createWorld, fragmentizePhysicsBodies, makePhysicsBody, physicsStateBodyById, setPhysicsBodyVelocity, voxelStats } from './physics';
import { WORLD_CATEGORY } from './cage';
import type { YardBody, YardState } from './state';
import { createCrateSpawns } from './storage';
import { detachStorageCells } from './storageRuntime';
import { patchState, replacePhysicsPose, testSim, type YardFixture } from './testSim';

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
  it('lets splinters overlap while they still contact the floor and boxes and accept tool rays', () => {
    const parent = crate();
    const { fragments } = breakCrate(parent, pose, [11.4, 6, 6], 0, 0);
    const { crateOrigin: _origin, ...box } = fragments[1]!.body;
    const dims = { x: 6, y: 6, z: 6 };
    const voxels = new Uint8Array(6 ** 3).fill(1);
    const boxAt = (body: YardBody, x: number) => makePhysicsBody({ ...body, dims, voxels }, {
      ...pose, position: [x, FLOOR_Y + 0.25, 10], linearVelocity: [0, 0, 0],
    });
    const physics = createWorld([makePhysicsBody(parent, pose), boxAt({ ...box, id: 'ordinary-box' }, 0.64)]);
    const { world } = physics;
    try {
      fragmentizePhysicsBodies(physics, [{ parentId: parent.id, fragments: [
        { physics: boxAt({ ...fragments[1]!.body, id: 'splinter-a' }, 0) },
        { physics: boxAt({ ...fragments[2]!.body, id: 'splinter-b' }, 0.32) },
      ] }]);
      const contacts = new Set<string>();
      const hit = world.raycast({ x: meters(0), y: meters(2), z: meters(10), dx: 0, dy: -1, dz: 0,
        maxDistance: meters(4), filter: { maskBits: WORLD_CATEGORY } })[0];
      expect(hit?.bodyKey).toBe('splinter-a');
      for (let tick = 0; tick < 12; tick += 1) {
        world.step();
        for (const contact of world.contactData()) {
          if (contact.bodyKeyA && contact.bodyKeyB) contacts.add([contact.bodyKeyA, contact.bodyKeyB].sort().join('/'));
        }
      }
      expect(contacts).toContain('shell:floor/splinter-a');
      expect(contacts).toContain('ordinary-box/splinter-b');
      expect(contacts).not.toContain('splinter-a/splinter-b');
    } finally {
      world.dispose();
    }
  });

  it('keeps contact between crates with small cuts', () => {
    const parent = crate();
    const voxels = parent.voxels.slice();
    voxels[0] = 0;
    const { renderModel: _model, ...box } = parent;
    const notchedCrate: YardBody = {
      ...box,
      storageBay: 'storage',
      crateFaces: parent.crateFaces!,
      crateOrigin: [0, 0, 0],
      voxels,
    };
    const { world } = createWorld([0, 0.9].map((x, index) => makePhysicsBody({ ...notchedCrate, id: `box-${index}` }, {
      ...pose, position: [x, FLOOR_Y + 0.46, 10], linearVelocity: [0, 0, 0],
    })));
    try {
      world.step();
      expect(world.contactData().some(({ bodyKeyA, bodyKeyB }) =>
        (bodyKeyA === 'box-0' && bodyKeyB === 'box-1') || (bodyKeyA === 'box-1' && bodyKeyB === 'box-0'),
      )).toBe(true);
    } finally {
      world.dispose();
    }
  });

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

  it('removes an old piece in the same physics edit that breaks a crate', () => {
    const sim = testSim();
    const [source, oldPiece] = sim.state.bodies.filter((body) => body.storageBay === 'returns');
    const result = breakCrate(source!, pose, [6, 6, 11.5], 0, 0);
    sim.edit((physics) => {
      setPhysicsBodyVelocity(physics, source!.id, [0.2, 0, 0]);
      fragmentizePhysicsBodies(physics, [{ parentId: source!.id, fragments: result.fragments }], [oldPiece!.id]);
    });
    const live = sim.state.world.bodyIds.map(([id]) => id);
    expect(live).not.toContain(source!.id);
    expect(live).not.toContain(oldPiece!.id);
    expect(live).toEqual(expect.arrayContaining(result.fragments.map((fragment) => fragment.body.id)));
    expect(physicsStateBodyById(sim.state.world, result.fragments[0]!.body.id)!.vx).toBeCloseTo(0.2);
  });

  it('keeps a crate whole after a 1 m fall', () => {
    const sim = testSim(1);
    const id = dropCrate(sim, 1);
    const state = runTicks(sim, 15);
    expect(physicsStateBodyById(state.world, id)).toBeDefined();
    expect(state.stats.fractures).toBe(0);
  });

  it('scales cave-in and shell burst fragment counts across adaptive LOD tiers while preserving crate art invariants', () => {
    expect(crateBreakLod(0)).toBe('full');
    expect(crateBreakLod(CRATE_BREAK.mediumAwakeBodies)).toBe('medium');
    expect(crateBreakLod(CRATE_BREAK.chunkyAwakeBodies)).toBe('chunky');

    const source = crate();
    const medCave = breakCrate(source, pose, [11.4, 6, 6], 0, 10, undefined, 'medium');
    expect(medCave.fragments).toHaveLength(4);
    for (const { body } of medCave.fragments) expect(() => assertCrateBodyFields(body)).not.toThrow();

    const chunkyCave = breakCrate(source, pose, [11.4, 6, 6], 0, 10, undefined, 'chunky');
    expect(chunkyCave.fragments).toHaveLength(2);
    for (const { body } of chunkyCave.fragments) expect(() => assertCrateBodyFields(body)).not.toThrow();

    const shell = medCave.fragments[0]!.body;
    const shellVoxels = voxelStats(shell.voxels).occupiedCount;
    const medBurst = breakCrate(shell, pose, [0, 6, 6], 10, 40, undefined, 'medium');
    expect(medBurst.fragments).toHaveLength(3);
    expect(medBurst.fragments.reduce((sum, p) => sum + voxelStats(p.body.voxels).occupiedCount, 0)).toBe(shellVoxels);
    for (const { body } of medBurst.fragments) expect(() => assertCrateBodyFields(body)).not.toThrow();

    const chunkyBurst = breakCrate(shell, pose, [0, 6, 6], 20, 40, undefined, 'chunky');
    expect(chunkyBurst.fragments).toHaveLength(2);
    expect(chunkyBurst.fragments.reduce((sum, p) => sum + voxelStats(p.body.voxels).occupiedCount, 0)).toBe(shellVoxels);
    for (const { body } of chunkyBurst.fragments) expect(() => assertCrateBodyFields(body)).not.toThrow();

    const splinters = [...medCave.fragments.slice(1), ...chunkyCave.fragments.slice(1), ...medBurst.fragments, ...chunkyBurst.fragments];
    for (const fragment of splinters) expect(fragment.physics.body.filter?.groupIndex).toBeLessThan(0);
  });

  it('breaks at most CRATE_BREAK.maxPerTick crates in one tick when the whole stack is shoved hard', () => {
    const sim = testSim(1);
    const cells = Array.from({ length: STORAGE.columns * STORAGE.rows }, (_, i) => ({
      col: i % STORAGE.columns, row: Math.floor(i / STORAGE.columns), tier: 0,
    }));
    let nextAttractions = sim.state.attractions;
    let nextBodies = [...sim.state.bodies];
    sim.edit((physics) => {
      const out = detachStorageCells(physics, nextAttractions, nextBodies, cells, { wake: false });
      nextAttractions = out.attractions;
      nextBodies = out.bodies;
    });
    patchState(sim, (state) => ({ ...state, attractions: nextAttractions, bodies: nextBodies }));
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

  it('does not lodge crate splinters inside a hollow shipping container wall when punted at high speed', () => {
    for (const distance of [1.8, 2.05, 2.35]) {
      const sim = testSim(1);
      const containerId = 'container-iso-east';
      const containerBody = sim.state.bodies.find((body) => body.id === containerId)!;
      const container = physicsStateBodyById(sim.state.world, containerId)!;
      const crateId = sim.state.bodies.find((body) => body.storageBay === 'returns' && isBreakableCrate(body, sim.state.frame))!.id;
      const halfX = containerBody.dims.x * VOXEL_SIZE / 2;
      const halfY = containerBody.dims.y * VOXEL_SIZE / 2;
      const halfZ = containerBody.dims.z * VOXEL_SIZE / 2;
      // Place the crate west of the teal container and punt it straight into the side wall at 30 m/s.
      const startX = container.x - halfZ - distance;
      sim.edit((physics) => {
        replacePhysicsPose(physics, crateId, { x: startX, y: FLOOR_Y + 1.4, z: container.z });
        setPhysicsBodyVelocity(physics, crateId, [GRAVITY_GUN_PUNT_SPEED / TICK_RATE, 0, 0]);
      });
      const state = runTicks(sim, 90);
      const nowContainer = physicsStateBodyById(state.world, containerId)!;
      const cPos: Vec3 = [nowContainer.x, nowContainer.y, nowContainer.z];
      const cRot = [nowContainer.orientation.x, nowContainer.orientation.y, nowContainer.orientation.z, nowContainer.orientation.w] as const;
      const pieces = state.bodies.filter((body) => body.id.startsWith(`${crateId}-p`));
      expect(pieces.length, `crate broke at distance ${distance}`).toBeGreaterThan(0);
      for (const piece of pieces) {
        const view = physicsStateBodyById(state.world, piece.id);
        if (!view) continue;
        const local = rotateInverse(sub([view.x, view.y, view.z], cPos), cRot);
        const insideContainer = Math.abs(local[0]) < halfX && Math.abs(local[1]) < halfY && Math.abs(local[2]) < halfZ;
        expect(insideContainer, `${piece.id} embedded in container at local=${JSON.stringify(local)}`).toBe(false);
        // Also no splinter should hang stuck mid-wall off the floor after 3 seconds.
        const stuckOnWall = view.y > FLOOR_Y + 0.9 && Math.abs(local[2]) < halfZ + 0.45 && Math.abs(local[0]) < halfX + 0.45;
        expect(stuckOnWall, `${piece.id} stuck on container wall at y=${view.y.toFixed(2)}, local=${JSON.stringify(local)}`).toBe(false);
      }
    }
  });
});
