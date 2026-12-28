import { expect, it } from 'vitest';
import { meters } from '@series-inc/rundot-syncplay/physics/3d';
import { ELEVATOR, STORAGE } from './attractions';
import { FLOOR_Y, TICK_RATE, VOXEL_SIZE } from './constants';
import { breakCrate, isBreakableCrate } from './crateBreak';
import { CRATE_PIECE_CAP, CRATE_PIECE_TARGET } from './cratePieceBudget';
import { NEUTRAL_INPUT, TOOL } from './input';
import { IDENTITY_QUAT, type Quat, type Vec3 } from './math';
import { addPhysicsBodies, makePhysicsBody, physicsBodyHandle, readBodyMotionSnapshots, removePhysicsBodies } from './physics';
import { createCrateSpawns } from './storage';
import { aimFrom, fixtureGameBytes, patchPlayer, patchState, replacePhysicsPose, testSim, type FixtureInput, type YardFixture } from './testSim';

function restingSplinter(sim: YardFixture, position: Vec3 = [9, FLOOR_Y + VOXEL_SIZE / 2, 8]) {
  const pose = { position, rotation: IDENTITY_QUAT, linearVelocity: [0, 0, 0], angularVelocity: [0, 0, 0] } as const;
  const source = createCrateSpawns('returns')[0]!.body;
  const { body } = breakCrate(source, pose, [6, 11.7, 4], 0, 0).fragments[1]!;
  sim.edit((physics) => addPhysicsBodies(physics, [makePhysicsBody(body, pose)]));
  patchState(sim, (state) => ({ ...state, bodies: [...state.bodies, body] }));
  return body.id;
}

const front = [9, 1.3, 13] as const;
const back = [9, 1.3, 3] as const;
const look = (eye: Vec3, z: number) => ({ ...NEUTRAL_INPUT, tool: TOOL.hand, ...aimFrom(eye, [0, -0.2, z]) });

it('keeps settled splinters in either player’s view and retires them after both look away', () => {
  const sim = testSim(2);
  const splinter = restingSplinter(sim);
  const present = () => sim.physics.bodyIds.has(splinter);
  const lookAway = [look(front, 1), look(back, -1)];
  const step = (ticks: number, inputs = lookAway) => {
    for (let tick = 0; tick < ticks; tick += 1) sim.step(inputs);
  };

  step(TICK_RATE * 4, [lookAway[0]!, look(back, 1)]);
  expect(sim.physics.world.readMotion(physicsBodyHandle(sim.physics, splinter)).sleeping).toBe(true);
  expect(present()).toBe(true);
  step(TICK_RATE / 2);
  expect(present()).toBe(true);
  const beforeRemoval = sim.save();
  const saved = sim.snapshot(beforeRemoval);
  sim.release(beforeRemoval);
  step(TICK_RATE);
  expect(present()).toBe(false);
  const digest = sim.physics.world.digest();
  const finalGame = fixtureGameBytes(sim.state);

  sim.restoreSnapshot(saved);
  step(TICK_RATE);
  expect(present()).toBe(false);
  expect(sim.physics.world.digest()).toBe(digest);
  expect(fixtureGameBytes(sim.state)).toEqual(finalGame);
});

it('keeps a splinter that supports a box even after it leaves view', () => {
  const sim = testSim();
  const splinter = restingSplinter(sim);
  const source = createCrateSpawns('returns')[0]!.body;
  const box = { ...source, id: 'splinter-test-box', dims: { x: 3, y: 3, z: 3 }, voxels: new Uint8Array(27).fill(2) };
  sim.edit((physics) => addPhysicsBodies(physics, [makePhysicsBody(box, {
    position: [9, FLOOR_Y + 2.5 * VOXEL_SIZE, 8], rotation: IDENTITY_QUAT,
    linearVelocity: [0, 0, 0], angularVelocity: [0, 0, 0],
  })]));
  patchState(sim, (state) => ({ ...state, bodies: [...state.bodies, box] }));
  const controls = [look(front, 1)];
  for (let tick = 0; tick < TICK_RATE * 4; tick += 1) sim.step(controls);
  expect(sim.physics.bodyIds.has(splinter)).toBe(true);
  expect(sim.physics.world.bodyContactData(physicsBodyHandle(sim.physics, splinter)).some(
    (contact) => contact.bodyKeyA === box.id || contact.bodyKeyB === box.id,
  )).toBe(true);
  expect(sim.state.splinterTimers?.[splinter]?.[1]).not.toBeNull();

  sim.edit((physics) => removePhysicsBodies(physics, [box.id]));
  patchState(sim, (state) => ({ ...state, bodies: state.bodies.filter((body) => body.id !== box.id) }));
  // Removing the box wakes the splinter. Give it time to sleep and reach a removal batch.
  for (let tick = 0; tick < TICK_RATE * 4; tick += 1) sim.step(controls);
  expect(sim.physics.bodyIds.has(splinter)).toBe(false);
});

it('keeps a frozen splinter under a frozen box after the solver drops their contact', () => {
  const sim = testSim();
  const splinter = restingSplinter(sim);
  const source = createCrateSpawns('returns')[0]!.body;
  const box = { ...source, id: 'frozen-splinter-test-box', dims: { x: 3, y: 3, z: 3 }, voxels: new Uint8Array(27).fill(2) };
  sim.edit((physics) => {
    addPhysicsBodies(physics, [makePhysicsBody(box, {
      position: [9, FLOOR_Y + 2.5 * VOXEL_SIZE, 8], rotation: IDENTITY_QUAT,
      linearVelocity: [0, 0, 0], angularVelocity: [0, 0, 0],
    })]);
    physics.world.setBodyType(physicsBodyHandle(physics, splinter), 'static');
    physics.world.setBodyType(physicsBodyHandle(physics, box.id), 'static');
  });
  patchState(sim, (state) => ({ ...state, bodies: [...state.bodies, box] }));
  expect(sim.physics.world.bodyContactData(physicsBodyHandle(sim.physics, splinter))).toHaveLength(0);
  const controls = [look(front, 1)];
  for (let tick = 0; tick < TICK_RATE * 4; tick += 1) sim.step(controls);
  expect(sim.physics.bodyIds.has(splinter)).toBe(true);
});

it('keeps debris that a player can see through the Returns portal', () => {
  const sim = testSim();
  const splinter = restingSplinter(sim, [-2, FLOOR_Y + VOXEL_SIZE / 2, 17]);
  const throughPortal = [look([7, 1.3, -16], -1)];
  for (let tick = 0; tick < TICK_RATE * 4; tick += 1) sim.step(throughPortal);
  expect(sim.physics.bodyIds.has(splinter)).toBe(true);
  expect(sim.state.splinterTimers?.[splinter]?.[1]).toBeNull();
  const away = [{ ...NEUTRAL_INPUT, tool: TOOL.hand, ...aimFrom([9, 1.3, 13], [1, 0, 0]) }];
  for (let tick = 0; tick < TICK_RATE * 2; tick += 1) sim.step(away);
  expect(sim.physics.bodyIds.has(splinter)).toBe(false);
});

it('keeps young debris and restarts the hidden timer after the free camera closes', () => {
  const sim = testSim();
  const splinter = restingSplinter(sim);
  const away = look(front, 1);
  const step = (ticks: number, input: FixtureInput = away) => {
    for (let tick = 0; tick < ticks; tick += 1) sim.step([input]);
  };
  step(TICK_RATE * 1.5);
  expect(sim.physics.bodyIds.has(splinter)).toBe(true);
  step(TICK_RATE * 3, { ...away, tool: TOOL.none });
  expect(sim.physics.bodyIds.has(splinter)).toBe(true);
  step(TICK_RATE / 2);
  expect(sim.physics.bodyIds.has(splinter)).toBe(true);
  step(TICK_RATE * 2);
  expect(sim.physics.bodyIds.has(splinter)).toBe(false);
});

it('retires 140 frozen storage splinters out of view within 300 ticks', () => {
  const sim = testSim(2);
  const sources = createCrateSpawns('storage');
  const splinters: ReturnType<typeof breakCrate>['fragments'][number]['body'][] = [];
  const physicsBodies: ReturnType<typeof makePhysicsBody>[] = [];
  const basePose = { position: [0, FLOOR_Y + VOXEL_SIZE / 2, 0] as Vec3, rotation: IDENTITY_QUAT, linearVelocity: [0, 0, 0] as Vec3, angularVelocity: [0, 0, 0] as Vec3 };
  // Find 140 clear floor cells in the negative-X half of the yard so every splinter is at rest and clear of props.
  const clearPositions: Vec3[] = [];
  for (let z = -15.5; z <= 8.5 && clearPositions.length < 140; z += 0.5) {
    for (let x = -20.5; x <= -2.5 && clearPositions.length < 140; x += 1.25) {
      const hits = sim.physics.world.overlap({
        x: meters(x), y: meters(FLOOR_Y + 0.5), z: meters(z),
        shape: { type: 'box', halfX: meters(0.55), halfY: meters(0.45), halfZ: meters(0.2) },
        hitStatics: true, hitDynamics: true, hitTriggers: true, hitSensors: true, maxPortalDepth: 0,
      });
      if (hits.length === 0) clearPositions.push([x, FLOOR_Y + VOXEL_SIZE / 2, z]);
    }
  }
  expect(clearPositions).toHaveLength(140);
  let serial = 0;
  for (let i = 0; i < 140; i += 1) {
    const source = sources[i % sources.length]!.body;
    const pos = clearPositions[i]!;
    const broken = breakCrate(source, basePose, [6, 11.7, 4], serial, 0);
    serial = broken.nextSerial;
    const body = { ...broken.fragments[1]!.body, id: `storage-splinter-${i}`, impactCooldownUntil: 0 };
    splinters.push(body);
    physicsBodies.push(makePhysicsBody(body, {
      position: pos,
      rotation: IDENTITY_QUAT,
      linearVelocity: [0, 0, 0],
      angularVelocity: [0, 0, 0],
    }));
  }
  sim.edit((physics) => addPhysicsBodies(physics, physicsBodies));
  patchState(sim, (state) => ({ ...state, bodies: [...state.bodies, ...splinters] }));
  const splinterIds = new Set(splinters.map((b) => b.id));
  const lookAway: FixtureInput[] = [
    { ...NEUTRAL_INPUT, tool: TOOL.hand, ...aimFrom([12, 1.3, 13], [1, 0, 0]) },
    { ...NEUTRAL_INPUT, tool: TOOL.hand, ...aimFrom([12, 1.3, 15], [1, 0, 0]) },
  ];

  // Settle first so rubbleFreeze freezes storage splinters to native static.
  for (let tick = 0; tick < 90; tick += 1) sim.step(lookAway);
  const afterSettle = readBodyMotionSnapshots(sim.physics, splinterIds);
  const frozenStaticCount = afterSettle.filter((row) => row.kind === 'static').length;
  expect(frozenStaticCount).toBeGreaterThanOrEqual(40);

  // Within 300 ticks total out of view, all 140 unprotected storage splinters must retire.
  for (let tick = 0; tick < 210; tick += 1) sim.step(lookAway);
  const survivors = [...splinterIds].filter((id) => sim.physics.bodyIds.has(id));
  expect(survivors).toHaveLength(0);
  expect(sim.physics.world.digest()).toBeTypeOf('bigint');
});

function findClearFloorSpots(sim: YardFixture, count: number): Vec3[] {
  const spots: Vec3[] = [];
  for (let z = -15.5; z <= 10.5 && spots.length < count; z += 0.42) {
    for (let x = -21.0; x <= 21.0 && spots.length < count; x += 1.2) {
      const hits = sim.physics.world.overlap({
        x: meters(x), y: meters(FLOOR_Y + 0.5), z: meters(z),
        shape: { type: 'box', halfX: meters(0.55), halfY: meters(0.45), halfZ: meters(0.18) },
        hitStatics: true, hitDynamics: true, hitTriggers: true, hitSensors: true, maxPortalDepth: 0,
      });
      if (hits.length === 0) spots.push([x, FLOOR_Y + VOXEL_SIZE / 2, z]);
    }
  }
  return spots;
}

function seedStorageSplinters(
  sim: YardFixture,
  count: number,
  options: { readonly heated?: boolean; readonly prefix?: string } = {},
): string[] {
  const sources = createCrateSpawns('storage');
  const spots = findClearFloorSpots(sim, count);
  expect(spots).toHaveLength(count);
  const basePose = { position: [0, FLOOR_Y + VOXEL_SIZE / 2, 0] as Vec3, rotation: IDENTITY_QUAT, linearVelocity: [0, 0, 0] as Vec3, angularVelocity: [0, 0, 0] as Vec3 };
  const bodies: ReturnType<typeof breakCrate>['fragments'][number]['body'][] = [];
  const physicsBodies: ReturnType<typeof makePhysicsBody>[] = [];
  const prefix = options.prefix ?? 'seeded-splinter';
  let serial = 0;
  for (let i = 0; i < count; i += 1) {
    const source = sources[i % sources.length]!.body;
    const broken = breakCrate(source, basePose, [6, 11.7, 4], serial, 0);
    serial = broken.nextSerial;
    const body = {
      ...broken.fragments[1]!.body,
      id: `${prefix}-${String(i).padStart(3, '0')}`,
      impactCooldownUntil: 0,
      ...(options.heated ? { heat: { frame: 0, at: [0, 0, 0] as Vec3 } } : {}),
    };
    bodies.push(body);
    physicsBodies.push(makePhysicsBody(body, {
      position: spots[i]!,
      rotation: IDENTITY_QUAT,
      linearVelocity: [0, 0, 0],
      angularVelocity: [0, 0, 0],
      sleeping: true,
    }));
  }
  sim.edit((physics) => addPhysicsBodies(physics, physicsBodies));
  patchState(sim, (state) => ({ ...state, bodies: [...state.bodies, ...bodies] }));
  return bodies.map((body) => body.id);
}

it('retires oldest over-target pieces every 8 ticks even in view, returning from 256 to 192 in 3 batches', () => {
  const sim = testSim(1);
  const seeded = seedStorageSplinters(sim, CRATE_PIECE_CAP);
  expect(sim.state.cratePieceOrder).toEqual(seeded);
  // Player looks directly at the yard so pieces stay in view.
  const lookAtPile: FixtureInput[] = [{ ...NEUTRAL_INPUT, tool: TOOL.hand, ...aimFrom([0, 2, 18], [0, -0.1, -1]) }];

  // Step through initial settle window (first check at frame 8 sets settledSince=8; eligible at frame 68 -> first over-target batch at frame 72).
  for (let tick = 0; tick < 64; tick += 1) sim.step(lookAtPile);
  expect(sim.state.cratePieceOrder).toHaveLength(CRATE_PIECE_CAP);

  // Over the next 3 eight-tick batches (frames 72, 80, 88), 64 oldest pieces retire (24 + 24 + 16).
  for (let tick = 0; tick < 24; tick += 1) sim.step(lookAtPile);
  expect(sim.state.cratePieceOrder).toHaveLength(CRATE_PIECE_TARGET);
  expect(sim.state.cratePieceOrder).toEqual(seeded.slice(CRATE_PIECE_CAP - CRATE_PIECE_TARGET));
});

it('evicts oldest safe piece inline when breaking a crate at the 256 cap, and rejects breaks when all 256 are protected', () => {
  const sim = testSim(1);
  const seeded = seedStorageSplinters(sim, CRATE_PIECE_CAP);
  const crateId = sim.state.bodies.find((body) => body.storageBay === 'returns' && isBreakableCrate(body, sim.state.frame))!.id;
  // Drop the intact returns crate hard onto the floor so it smashes at exact cap 256.
  sim.edit((physics) => replacePhysicsPose(physics, crateId, { x: 4, y: FLOOR_Y + 0.6, z: 8, vx: 0, vy: -10 / TICK_RATE, vz: 0 }));
  for (let tick = 0; tick < 12; tick += 1) sim.step([NEUTRAL_INPUT]);

  expect(sim.physics.bodyIds.has(crateId)).toBe(false);
  expect(sim.state.cratePieceOrder!.length).toBeLessThanOrEqual(CRATE_PIECE_CAP);
  // Oldest safe piece was evicted inline so the player could smash the crate without stalling.
  expect(sim.physics.bodyIds.has(seeded[0]!)).toBe(false);
  expect(sim.state.bodies.some((body) => body.id.startsWith(`${crateId}-p`))).toBe(true);

  // Now test an all-protected 256-piece pile: every piece is hot, so none may be evicted.
  const locked = testSim(1);
  seedStorageSplinters(locked, CRATE_PIECE_CAP, { heated: true });
  const targetId = locked.state.bodies.find((body) => body.storageBay === 'returns' && isBreakableCrate(body, locked.state.frame))!.id;
  const serialBefore = locked.state.nextSerial;
  const fracturesBefore = locked.state.stats.fractures;
  locked.edit((physics) => replacePhysicsPose(physics, targetId, { x: 4, y: FLOOR_Y + 0.6, z: 8, vx: 0, vy: -10 / TICK_RATE, vz: 0 }));
  for (let tick = 0; tick < 12; tick += 1) locked.step([NEUTRAL_INPUT]);

  // Intact crate survives uncorrupted, zero partial edits or serial increments, non-crate bodies untouched.
  expect(locked.physics.bodyIds.has(targetId)).toBe(true);
  expect(locked.state.cratePieceOrder).toHaveLength(CRATE_PIECE_CAP);
  expect(locked.state.nextSerial).toBe(serialBefore);
  expect(locked.state.stats.fractures).toBe(fracturesBefore);
  expect(locked.physics.bodyIds.has('vehicle-chassis')).toBe(true);
});

it('protects a frozen splinter under a rotated offset frozen crate and retires it once the load leaves and it settles', () => {
  const sim = testSim(1);
  const splinter = restingSplinter(sim, [9, FLOOR_Y + VOXEL_SIZE / 2, 8]);
  const source = createCrateSpawns('storage')[0]!.body;
  const yaw45: Quat = [0, Math.sin(Math.PI / 8), 0, Math.cos(Math.PI / 8)];
  const rotatedCrate = { ...source, id: 'rotated-frozen-load' };
  sim.edit((physics) => {
    addPhysicsBodies(physics, [makePhysicsBody(rotatedCrate, {
      position: [9.25, FLOOR_Y + VOXEL_SIZE + 6 * VOXEL_SIZE, 8.15],
      rotation: yaw45,
      linearVelocity: [0, 0, 0],
      angularVelocity: [0, 0, 0],
    })]);
    physics.world.setBodyType(physicsBodyHandle(physics, splinter), 'static');
    physics.world.setBodyType(physicsBodyHandle(physics, rotatedCrate.id), 'static');
  });
  patchState(sim, (state) => ({ ...state, bodies: [...state.bodies, rotatedCrate] }));
  const away = [look(front, 1)];
  for (let tick = 0; tick < TICK_RATE * 5; tick += 1) sim.step(away);
  expect(sim.physics.bodyIds.has(splinter)).toBe(true);

  // Remove the rotated load and thaw the splinter: timer resets on wake, then retires once settled out of view.
  sim.edit((physics) => {
    removePhysicsBodies(physics, [rotatedCrate.id]);
    physics.world.setBodyType(physicsBodyHandle(physics, splinter), 'dynamic');
    physics.world.wakeBody(physicsBodyHandle(physics, splinter));
  });
  patchState(sim, (state) => ({ ...state, bodies: state.bodies.filter((body) => body.id !== rotatedCrate.id) }));
  for (let tick = 0; tick < TICK_RATE * 5; tick += 1) sim.step(away);
  expect(sim.physics.bodyIds.has(splinter)).toBe(false);
});

it('replays bit-identically after mid-timer checkpoint restore across independent simulations', () => {
  const simA = testSim(2);
  seedStorageSplinters(simA, 60);
  const lookAway: FixtureInput[] = [
    { ...NEUTRAL_INPUT, tool: TOOL.hand, ...aimFrom([12, 1.3, 13], [1, 0, 0]) },
    { ...NEUTRAL_INPUT, tool: TOOL.hand, ...aimFrom([12, 1.3, 15], [1, 0, 0]) },
  ];
  for (let tick = 0; tick < 64; tick += 1) simA.step(lookAway);
  const save = simA.save();
  const snap = simA.snapshot(save);
  simA.release(save);

  const simB = testSim(2);
  simB.restoreSnapshot(snap);

  for (let tick = 0; tick < 160; tick += 1) {
    simA.step(lookAway);
    simB.step(lookAway);
  }
  expect(simA.state.cratePieceOrder).toEqual(simB.state.cratePieceOrder);
  expect(simA.state.splinterTimers).toEqual(simB.state.splinterTimers);
  expect(simA.physics.world.digest()).toBe(simB.physics.world.digest());
  expect(fixtureGameBytes(simA.state)).toEqual(fixtureGameBytes(simB.state));
  const finalA = simA.save();
  const finalB = simB.save();
  try {
    expect(simA.commitment(finalA)).toEqual(simB.commitment(finalB));
  } finally {
    simA.release(finalA);
    simB.release(finalB);
  }
});

it('preserves returns pieces and blocked-reset state, and clears only storage pieces on successful RESTACK', () => {
  const sim = testSim(1);
  const storageIds = seedStorageSplinters(sim, 6, { prefix: 'storage-reset-piece' });
  const returnsId = restingSplinter(sim, [9, FLOOR_Y + VOXEL_SIZE / 2, 8]);
  // Advance so timers populate for both bays.
  for (let tick = 0; tick < 16; tick += 1) sim.step([NEUTRAL_INPUT]);
  expect(sim.state.cratePieceOrder).toEqual([...storageIds, returnsId]);

  // Put a dynamic prop inside the storage bay to block RESTACK.
  const blocker = sim.state.bodies.find((body) => body.storageBay === 'returns' && isBreakableCrate(body, sim.state.frame))!.id;
  sim.edit((physics) => replacePhysicsPose(physics, blocker, { x: STORAGE.center[0], y: FLOOR_Y + 0.6, z: STORAGE.center[2] }));
  patchPlayer(sim, { x: ELEVATOR.resetButton[0], y: FLOOR_Y + 0.4, z: ELEVATOR.resetButton[2] + 0.8 });
  sim.step([{ ...NEUTRAL_INPUT, attraction: 5, attractionRequest: 1 }]);
  expect(sim.state.attractions.resetStatus).toBe('blocked');
  expect(sim.state.cratePieceOrder).toEqual([...storageIds, returnsId]);

  // Clear the blocker and issue a successful RESTACK.
  sim.edit((physics) => replacePhysicsPose(physics, blocker, { x: 10, y: FLOOR_Y + 0.6, z: 10 }));
  sim.step([{ ...NEUTRAL_INPUT, attraction: 5, attractionRequest: 2 }]);
  expect(sim.state.attractions.resetStatus).toBe('ready');
  expect(sim.state.cratePieceOrder).toEqual([returnsId]);
  for (const id of storageIds) {
    expect(sim.physics.bodyIds.has(id)).toBe(false);
    expect(sim.state.splinterTimers?.[id]).toBeUndefined();
  }
  expect(sim.physics.bodyIds.has(returnsId)).toBe(true);
});
