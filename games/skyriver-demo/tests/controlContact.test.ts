import { describe, expect, it } from 'vitest';
import { keyboardSteerAxes, pointerSteerAxes, pointerOrbitDelta } from '../src/controls';
import { SKYRIVER_NEUTRAL_INPUT, quantizeAxis } from '../src/sim/input';
import { createSkyriverRunnerSession } from '../src/sim/session';
import { advanceState, createInitialState, createSkyriverSimConfig } from '../src/sim/systems';

describe('right-handed yaw controls', () => {
  it.each([-80, 80])('orbit pointer drag %s matches keyboard direction through the real session', async deltaX => {
    const session = createSkyriverRunnerSession(424242, 'autopilot');
    try {
      await session.start();
      const before = session.runner.getRenderState().current.camera.orbitYaw;
      const delta = pointerOrbitDelta(deltaX, 0);
      session.queueOrbitDelta(delta.x, delta.y);
      session.update(1000 / 30);
      const current = session.runner.getRenderState().current;
      const signed = current.camera.orbitYaw - before;
      expect(current.tick, 'LAB-ORBIT-TICK-FLOOR: real session tick').toBe(1);
      expect(Math.abs(signed), 'LAB-ORBIT-ANGLE-FLOOR: visible drag response').toBeGreaterThanOrEqual(0.001);
      expect(deltaX < 0 ? signed : -signed, 'Orbit yaw follows its screen direction').toBeGreaterThan(0);
    } finally { await session.dispose(); }
  });
  it.each([-80, 80])('pointer drag %s turns in its screen direction', deltaX => {
    const config = createSkyriverSimConfig(424242, 'freefly');
    const initial = createInitialState(config);
    const axes = pointerSteerAxes(deltaX, 0, 390, 844);
    const next = advanceState(initial, [{ ...SKYRIVER_NEUTRAL_INPUT, yawRate: quantizeAxis(axes.yaw) }], config);
    const delta = next.flight.yaw - initial.flight.yaw;
    const signed = delta - Math.round(delta);
    expect(next.tick, 'LAB-POINTER-TICK-FLOOR: real simulation tick').toBe(1);
    expect(Math.abs(signed), 'LAB-POINTER-ANGLE-FLOOR: visible steering response').toBeGreaterThanOrEqual(0.001);
    expect(deltaX < 0 ? signed : -signed, 'Pointer yaw follows its screen direction').toBeGreaterThan(0);
  });
  it.each(['freefly', 'autopilot'] as const)('A and arrows turn left; D and arrows turn right in %s', mode => {
    const config = createSkyriverSimConfig(424242, mode);
    const initial = createInitialState(config);
    for (const key of ['KeyA', 'ArrowLeft', 'KeyD', 'ArrowRight']) {
      const axes = keyboardSteerAxes([key]);
      const next = advanceState(initial, [{ ...SKYRIVER_NEUTRAL_INPUT, yawRate: axes.yaw }], config);
      const delta = mode === 'freefly' ? next.flight.yaw - initial.flight.yaw : next.camera.orbitYaw - initial.camera.orbitYaw;
      const signed = delta - Math.round(delta);
      expect(next.tick, 'LAB-YAW-TICK-FLOOR: real simulation tick').toBe(1);
      expect(Math.abs(signed), 'LAB-YAW-ANGLE-FLOOR: visible steering response').toBeGreaterThanOrEqual(0.003);
      if (key === 'KeyA' || key === 'ArrowLeft') expect(signed, `${key} increases yaw`).toBeGreaterThan(0);
      else expect(-signed, `${key} decreases yaw`).toBeGreaterThan(0);
    }
  });
});
