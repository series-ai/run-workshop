import { describe, expect, it } from 'vitest';
import { createSkyriverTierManager, SKYRIVER_QUALITY_STEPS } from '../src/main';
import { SkyriverQualityTier as Tier } from '../src/render/scene';

function advanceLadder(
  manager: ReturnType<typeof createSkyriverTierManager>,
  durationMs: number,
  deltaFn: (index: number) => { dt: number; cpu: number },
): void {
  let elapsed = 0;
  let idx = 0;
  while (elapsed < durationMs) {
    const { dt, cpu } = deltaFn(idx++);
    manager.sample({ rawDeltaMs: dt, cpuMs: cpu });
    elapsed += dt;
  }
}

describe('qualityLadder (Task T4)', () => {
  it('preserves the hard invariant that rainStreaks is true across all 6 quality steps', () => {
    expect(SKYRIVER_QUALITY_STEPS.length).toBe(6);
    for (let i = 0; i < 6; i++) {
      const step = SKYRIVER_QUALITY_STEPS[i]!;
      expect(step.stepIndex).toBe(i);
      expect(step.rainStreaks).toBe(true);
      expect(step.dpr).toBeGreaterThan(0);
      expect(step.cars).toBeGreaterThan(0);
      expect(step.thrusterBudget).toBeGreaterThan(0);
      expect(step.totalImpostors).toBeGreaterThan(0);
    }
  });

  it('smoothly downgrades across steps on steady 55 FPS (missed 60 Hz vblank)', () => {
    const history: number[] = [];
    const manager = createSkyriverTierManager(Tier.High, () => {
      history.push(manager.stepIndex);
    });
    expect(manager.stepIndex).toBe(5);

    // After 6 seconds of steady 55 FPS (18.18 ms frame time, 11.5 ms CPU)
    advanceLadder(manager, 6000, () => ({ dt: 1000 / 55, cpu: 11.5 }));
    expect(manager.stepIndex).toBe(3);
    expect(manager.stepId).toBe('medium-high');
    expect(manager.tier).toBe(Tier.Medium);

    // After full 12 seconds, continues graceful degradation down to step 1
    advanceLadder(manager, 6000, () => ({ dt: 1000 / 55, cpu: 11.5 }));
    expect(manager.stepIndex).toBe(1);
    expect(manager.stepId).toBe('low-plus');
    expect(manager.tier).toBe(Tier.Low);
  });

  it('downgrades on 72 Hz with periodic 100 ms frame drops', () => {
    const manager = createSkyriverTierManager(Tier.High, () => {});
    expect(manager.stepIndex).toBe(5);

    // 72 Hz callbacks with a 100 ms stall every 72 callbacks
    advanceLadder(manager, 12000, (i) => ({
      dt: i % 72 === 71 ? 100 : 1000 / 72,
      cpu: i % 72 === 71 ? 28.0 : 6.5,
    }));

    // Should downgrade to at least step 2 (Medium)
    expect(manager.stepIndex).toBeLessThanOrEqual(2);
  });

  it('holds Step 2 on 60 Hz when CPU load is high (11.8 ms CPU, no headroom)', () => {
    const manager = createSkyriverTierManager(Tier.Medium, () => {});
    expect(manager.stepIndex).toBe(2);

    // 12 seconds of 60 Hz (16.67 ms) with 11.8 ms CPU (above 0.55 * vblank headroom)
    advanceLadder(manager, 12000, () => ({ dt: 1000 / 60, cpu: 11.8 }));

    // Must not falsely upgrade
    expect(manager.stepIndex).toBe(2);
    expect(manager.stepId).toBe('medium');
  });

  it('upgrades from Step 2 to Step 3 on 60 Hz when CPU has clear margin (4.5 ms CPU)', () => {
    const manager = createSkyriverTierManager(Tier.Medium, () => {});
    expect(manager.stepIndex).toBe(2);

    // 12 seconds of 60 Hz (16.67 ms) with 4.5 ms CPU (well below 0.55 * vblank headroom)
    advanceLadder(manager, 12000, () => ({ dt: 1000 / 60, cpu: 4.5 }));

    // Should have upgraded one step to Step 3
    expect(manager.stepIndex).toBe(3);
    expect(manager.stepId).toBe('medium-high');
  });

  it('supports pinStep and manual overrides', () => {
    const manager = createSkyriverTierManager(Tier.High, () => {});
    expect(manager.auto).toBe(true);

    manager.pinStep?.('low');
    expect(manager.auto).toBe(false);
    expect(manager.stepIndex).toBe(0);
    expect(manager.stepId).toBe('low');
    expect(manager.tier).toBe(Tier.Low);

    manager.pinStep?.(4);
    expect(manager.stepIndex).toBe(4);
    expect(manager.stepId).toBe('high-balanced');
    expect(manager.tier).toBe(Tier.High);

    manager.resumeAuto();
    expect(manager.auto).toBe(true);
  });
});
