import { expect, it } from 'vitest';
import { kilograms, meters, metersPerSecond, vec3 } from '@series-inc/rundot-syncplay/physics/3d';
import { FLOOR_Y, SHELL_PREFIX } from './constants';
import { LOST_PROPERTY_BELT, LOST_PROPERTY_SOLIDS } from './lostProperty';
import { addPhysicsBodies, makeWorld, physicsBodyById, physicsBodyHandle, shellBody } from './physics';
import { INITIAL_SORT, installSort, pressSort, stepSort } from './sortLine';
import { SORT_BINS, SORT_SOLIDS } from './sortLineSite';

it('moves the gate and routes the same feed to opposite bins', () => {
  const physics = { world: makeWorld(), bodyIds: new Map() };
  const belt = LOST_PROPERTY_BELT;
  try {
    addPhysicsBodies(physics, [
      ...LOST_PROPERTY_SOLIDS.map(shellBody), ...SORT_SOLIDS.map(shellBody),
      shellBody({ id: 'test-floor', material: 'concrete', center: [-8, FLOOR_Y - 0.1, belt.center[2]], size: [10, 0.2, 8] }),
      { id: 'probe', body: {
        kind: 'dynamic', material: 'wood', mass: kilograms(1),
        shape: { type: 'box', halfX: meters(0.2), halfY: meters(0.2), halfZ: meters(0.2) },
        position: vec3(meters, belt.center[0] - 1.2, belt.center[1] + belt.size[1] / 2 + 0.21, belt.center[2]),
      } },
    ]);
    physics.world.setBodySurfaceVelocity(physicsBodyHandle(physics, `${SHELL_PREFIX}${belt.id}`), vec3(metersPerSecond, belt.surfaceVelocity));
    installSort(physics);
    const checkpoint = physics.world.captureCheckpoint();
    const run = (presses: number) => {
      physics.world.restoreCheckpoint(checkpoint);
      let state = INITIAL_SORT;
      for (let i = 0; i < presses; i++) state = pressSort(physics, [], state, 1);
      for (let frame = 1; frame <= 200; frame++) {
        state = stepSort(physics, [], state, frame);
        physics.world.step();
      }
      return physicsBodyById(physics, 'probe')!;
    };
    try {
      const open = run(0);
      const north = run(1);
      const south = run(2);
      expect(open.x).toBeGreaterThan(belt.center[0] + belt.size[0] / 2);
      expect(open.z).toBeCloseTo(belt.center[2]);
      expect(north.z).toBeLessThan(belt.center[2] - 0.75);
      expect(south.z).toBeGreaterThan(belt.center[2] + 0.75);
      for (const [index, probe] of [north, south].entries()) {
        const bin = SORT_BINS[index]!;
        expect(Math.abs(probe.x - bin.x)).toBeLessThan(1.15);
        expect(Math.abs(probe.z - bin.z)).toBeLessThan(0.725);
        expect(probe.y).toBeCloseTo(FLOOR_Y + 0.26, 1);
      }
    } finally { physics.world.releaseCheckpoint(checkpoint); }
  } finally { physics.world.dispose(); }
});
