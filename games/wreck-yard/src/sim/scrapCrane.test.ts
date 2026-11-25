import { expect, onTestFinished, test } from 'vitest';
import { FLOOR_Y, VOXEL_SIZE } from './constants';
import { NEUTRAL_INPUT } from './input';
import { add, rotate, rotateInverse, sub, type Vec3 } from './math';
import { addPhysicsBodies, makePhysicsBody, makeWorld, physicsBodyById, removePhysicsBody, shellBody, type OpenYardPhysicsWorld } from './physics';
import { craneSpawns, INITIAL_CRANE, installCrane, pressCrane, stepCrane, type CraneState } from './scrapCrane';
import { CRANE, CRANE_SOLIDS } from './scrapCraneSite';
import { replacePhysicsPose, patchPlayer, testSim } from './testSim';

function craneFixture() {
  const physics: OpenYardPhysicsWorld = { world: makeWorld(), bodyIds: new Map() };
  onTestFinished(() => physics.world.dispose());
  const spawns = craneSpawns();
  addPhysicsBodies(physics, [
    shellBody({ id: 'test-floor', center: [-12, FLOOR_Y - 0.1, -6], size: [12, 0.2, 8], material: 'concrete' }),
    ...CRANE_SOLIDS.map(shellBody),
    ...spawns.map((spawn) => makePhysicsBody(spawn.body, {
      position: spawn.position, rotation: spawn.rotation, linearVelocity: [0, 0, 0], angularVelocity: [0, 0, 0],
    })),
  ]);
  installCrane(physics);
  const bodies = spawns.map(({ body }) => body);
  let frame = 0;
  let state: CraneState = INITIAL_CRANE;
  return {
    physics, bodies,
    get state() { return state; },
    press() { state = pressCrane(physics, bodies, state, frame); },
    step() { state = stepCrane(physics, bodies, state, ++frame); physics.world.step(); },
  };
}

test('the suspended magnet lifts a beam off center and lets it swing', () => {
  const fixture = craneFixture();
  const beam = () => physicsBodyById(fixture.physics, 'crane-scrap-beam')!;
  const initial = beam();
  fixture.press();
  expect(fixture.state.phase).toBe('hoisting');
  let tilt = 0;
  let swing = 0;
  let maxLocalY = -Infinity;
  const beamBody = fixture.bodies.find((b) => b.id === 'crane-scrap-beam')!;
  const half: Vec3 = [beamBody.dims.x * VOXEL_SIZE / 2, beamBody.dims.y * VOXEL_SIZE / 2, beamBody.dims.z * VOXEL_SIZE / 2];
  for (let frame = 0; frame < 150 && fixture.state.phase !== 'release'; frame++) {
    fixture.step();
    const b = beam();
    tilt = Math.max(tilt, Math.abs(b.orientation.x));
    const magnet = physicsBodyById(fixture.physics, CRANE.magnetId)!;
    const anchor = physicsBodyById(fixture.physics, CRANE.anchorId)!;
    swing = Math.max(swing, Math.abs(magnet.x - anchor.x));
    const mPos: Vec3 = [magnet.x, magnet.y, magnet.z];
    const mRot = [magnet.orientation.x, magnet.orientation.y, magnet.orientation.z, magnet.orientation.w] as const;
    const bPos: Vec3 = [b.x, b.y, b.z];
    const bRot = [b.orientation.x, b.orientation.y, b.orientation.z, b.orientation.w] as const;
    for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) {
      const worldCorner = add(bPos, rotate([sx * half[0], sy * half[1], sz * half[2]], bRot));
      const local = rotateInverse(sub(worldCorner, mPos), mRot);
      maxLocalY = Math.max(maxLocalY, local[1]);
    }
  }
  expect(tilt).toBeGreaterThan(0.15);
  expect(swing).toBeGreaterThan(0.15);
  // No corner of the beam may ever pass upward through the magnet's bottom face.
  expect(maxLocalY).toBeLessThanOrEqual(-CRANE.magnetHalfHeight + 0.015);
  expect(beam().y).toBeGreaterThan(initial.y + 1.3);
  expect(fixture.state.phase).toBe('release');
});

test('the magnet leaves wood in the pickup zone', () => {
  const fixture = craneFixture();
  removePhysicsBody(fixture.physics, 'crane-scrap-beam');
  replacePhysicsPose(fixture.physics, 'crane-wood-sample', { x: CRANE.pickupX, z: CRANE.trackZ });
  fixture.press();
  expect(fixture.state.phase).toBe('no-metal');
  fixture.step();
  expect(physicsBodyById(fixture.physics, CRANE.anchorId)!.vy).toBe(0);
});

test('the crane returns when the load that held the joint is replaced', () => {
  const fixture = craneFixture();
  fixture.press();
  fixture.step();
  expect(fixture.state.phase).toBe('hoisting');
  const beam = craneSpawns().find(({ body }) => body.id === 'crane-scrap-beam')!;
  removePhysicsBody(fixture.physics, beam.body.id);
  addPhysicsBodies(fixture.physics, [makePhysicsBody(beam.body, {
    position: beam.position, rotation: beam.rotation, linearVelocity: [0, 0, 0], angularVelocity: [0, 0, 0],
  })]);
  fixture.step();
  expect(fixture.state.phase).toBe('returning');
});

test('the crane lifts steel, releases it into the bin, and returns', () => {
  const sim = testSim();
  patchPlayer(sim, { x: -12.1, y: FLOOR_Y + 0.4, z: -8.9 });
  const cargo = () => physicsBodyById(sim.physics, 'crane-scrap-beam');
  expect(cargo()).toBeDefined();
  const start = cargo()!;
  sim.step([{ ...NEUTRAL_INPUT, use: true }]);
  let highest = start.y;
  for (let frame = 0; frame < 150; frame++) {
    sim.step([NEUTRAL_INPUT]);
    highest = Math.max(highest, cargo()!.y);
  }
  expect(highest).toBeGreaterThan(start.y + 1.3);
  expect(cargo()!.x).toBeGreaterThan(start.x + 3.5);

  sim.step([{ ...NEUTRAL_INPUT, use: true }]);
  for (let frame = 0; frame < 165; frame++) sim.step([NEUTRAL_INPUT]);
  expect(cargo()!.y).toBeLessThan(start.y + 0.5);
  expect(cargo()!.x).toBeGreaterThan(start.x + 3.5);
  expect(physicsBodyById(sim.physics, 'crane-magnet')!.x).toBeCloseTo(start.x, 0);
});

test('a room snapshot preserves the crane and its loaded joint', () => {
  const sim = testSim();
  patchPlayer(sim, { x: -12.1, y: FLOOR_Y + 0.4, z: -8.9 });
  sim.step([{ ...NEUTRAL_INPUT, use: true }]);
  for (let i = 0; i < 15; i++) sim.step([NEUTRAL_INPUT]);
  expect(sim.state.showcase?.crane.phase).toBe('hoisting');
  const save = sim.save();
  const advance = () => {
    for (let i = 0; i < 24; i++) sim.step([NEUTRAL_INPUT]);
    return {
      crane: sim.state.showcase?.crane,
      magnet: physicsBodyById(sim.physics, CRANE.magnetId),
      beam: physicsBodyById(sim.physics, 'crane-scrap-beam'),
    };
  };
  try {
    const bytes = sim.snapshot(save);
    const expected = advance();
    sim.restoreSnapshot(bytes);
    expect(advance()).toEqual(expected);
  } finally {
    sim.release(save);
  }
});
