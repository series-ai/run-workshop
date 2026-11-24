import { describe, expect, it } from 'vitest';
import { meters, vec3 } from '@series-inc/rundot-syncplay/physics/3d';
import { NEUTRAL_INPUT } from './input';
import { physicsBodyHandle } from './physics';
import { ROAD } from './roadCourse';
import { patchState, replacePhysicsPose, testSim, type YardFixture } from './testSim';

/** The worker heading home after a lost job, placed `west` meters west of its lane and facing +z. */
function returningWorker(west: number, lift = 0): YardFixture {
  const sim = testSim();
  for (let tick = 0; tick < 10; tick++) sim.step([NEUTRAL_INPUT]);
  patchState(sim, (state) => ({ ...state, contraptions: { ...state.contraptions, roadCourse: {
    ...state.contraptions.roadCourse,
    worker: { agent: { ...state.contraptions.roadCourse.worker.agent, state: 'return' }, job: null },
  } } }));
  sim.edit((physics) => {
    const handle = physicsBodyHandle(physics, ROAD.workerId);
    const body = physics.world.readMotion(handle);
    physics.world.setBodyTransform(handle, { position: vec3(meters, ROAD.laneX - west, body.position.y + lift, ROAD.workerHome[2]), orientation: { x: 0, y: 0, z: 0, w: 1 } });
    replacePhysicsPose(physics, ROAD.workerId, { vx: 0, vy: 0, vz: 0 });
  });
  return sim;
}

function worker(sim: YardFixture) {
  return sim.physics.world.readMotion(physicsBodyHandle(sim.physics, ROAD.workerId));
}

describe('road worker drive', () => {
  it('does not steer or turn itself in the air: it lands first, then drives on its treads', () => {
    const sim = returningWorker(5, 2.5);
    for (let tick = 0; tick < 12; tick++) {
      sim.step([NEUTRAL_INPUT]);
      const motion = worker(sim);
      expect(Math.hypot(motion.linearVelocity.x, motion.linearVelocity.z)).toBeLessThan(0.05);
      expect(Math.hypot(motion.angularVelocity.x, motion.angularVelocity.y, motion.angularVelocity.z)).toBeLessThan(0.05);
    }
  });

  it('faces the way it drives when it heads home from far away', () => {
    const sim = returningWorker(5);
    let moving = 0;
    for (let tick = 0; tick < 6 * 30; tick++) {
      sim.step([NEUTRAL_INPUT]);
      const motion = worker(sim);
      const speed = Math.hypot(motion.linearVelocity.x, motion.linearVelocity.z);
      if (speed < 0.3) continue;
      const { x, y, z, w } = motion.orientation;
      // The worker's front is its local +z.
      const forward = [2 * (x * z + w * y), 1 - 2 * (x * x + y * y)];
      const along = (forward[0]! * motion.linearVelocity.x + forward[1]! * motion.linearVelocity.z) / (Math.hypot(forward[0]!, forward[1]!) * speed);
      expect(along).toBeGreaterThan(0.9);
      moving += 1;
    }
    expect(moving).toBeGreaterThan(10);
  });
});
