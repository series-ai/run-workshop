import { expect, it } from 'vitest';
import { FLOOR_Y, TICK_RATE, VOXEL_SIZE } from './constants';
import { breakCrate } from './crateBreak';
import { NEUTRAL_INPUT, TOOL } from './input';
import { IDENTITY_QUAT, type Vec3 } from './math';
import { addPhysicsBodies, makePhysicsBody, physicsBodyHandle, removePhysicsBodies } from './physics';
import { createCrateSpawns } from './storage';
import { aimFrom, fixtureGameBytes, patchState, testSim, type FixtureInput, type YardFixture } from './testSim';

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
