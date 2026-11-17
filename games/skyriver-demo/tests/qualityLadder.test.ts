import { describe, expect, it } from 'vitest';
import {
  createSkyriverTierManager,
  SKYRIVER_LADDER_HOLD_MAX_MS,
  SKYRIVER_LADDER_HOLD_START_MS,
  SKYRIVER_QUALITY_STEPS,
} from '../src/main';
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

/* Machine models for the hold tests (L-g to L-l). A model maps the step the frame runs at to the
 * frame delta and the CPU time of that frame. The feed uses the step the ladder is at when the
 * frame starts. */

type LadderManager = ReturnType<typeof createSkyriverTierManager>;
interface ModelFrame { readonly dt: number; readonly cpu: number; }
type ModelFn = (stepIndex: number, elapsedMs: number) => ModelFrame;

/** 120 Hz frame time (8.33 ms) and CPU time that every step fits. */
const GOOD: ModelFrame = { dt: 1000 / 120, cpu: 6 };
/** A slow step: 18.5 ms frames and 15 ms CPU. Both the average and the CPU rule step it down. */
const BAD: ModelFrame = { dt: 18.5, cpu: 15 };

interface StepChange { readonly tMs: number; readonly from: number; readonly to: number; }
interface FrameRecord { readonly endMs: number; readonly dt: number; readonly step: number; }
interface ModelRun { readonly changes: StepChange[]; readonly frames: FrameRecord[]; }

function runModel(manager: LadderManager, durationMs: number, model: ModelFn, observe?: (m: LadderManager) => void): ModelRun {
  const changes: StepChange[] = [];
  const frames: FrameRecord[] = [];
  let elapsed = 0;
  while (elapsed < durationMs) {
    const from = manager.stepIndex;
    const frame = model(from, elapsed);
    manager.sample({ rawDeltaMs: frame.dt, cpuMs: frame.cpu });
    elapsed += frame.dt;
    frames.push({ endMs: elapsed, dt: frame.dt, step: from });
    if (manager.stepIndex !== from) changes.push({ tMs: elapsed, from, to: manager.stepIndex });
    observe?.(manager);
  }
  return { changes, frames };
}

function runEndMs(run: ModelRun): number {
  const last = run.frames[run.frames.length - 1];
  if (last === undefined) throw new Error('EMPTY_RUN');
  return last.endMs;
}

function changesBetween(run: ModelRun, fromMs: number, toMs: number): StepChange[] {
  return run.changes.filter((c) => c.tMs > fromMs && c.tMs <= toMs);
}

/** Share of the frame time (in ms) between fromMs and toMs that ran at a step of minStep or above. */
function shareAtOrAbove(run: ModelRun, minStep: number, fromMs: number, toMs: number): number {
  let total = 0;
  let at = 0;
  for (const frame of run.frames) {
    if (frame.endMs <= fromMs || frame.endMs > toMs) continue;
    total += frame.dt;
    if (frame.step >= minStep) at += frame.dt;
  }
  return total === 0 ? 0 : at / total;
}

interface LadderFeed { elapsedMs: number; maxBlockedMs: number; }

/**
 * Feeds frames until `shouldStop` returns true for a step change, or until maxMs passes. The hold
 * of the step before the sample is read first, so a failed step reports the hold it used.
 */
function feedLadder(
  manager: LadderManager,
  feed: LadderFeed,
  model: ModelFn,
  shouldStop: (from: number, to: number, holdBeforeMs: number) => boolean,
  maxMs: number,
): void {
  const limit = feed.elapsedMs + maxMs;
  while (feed.elapsedMs < limit) {
    const from = manager.stepIndex;
    const holdBeforeMs = manager.holdMsFor(from);
    const frame = model(from, feed.elapsedMs);
    manager.sample({ rawDeltaMs: frame.dt, cpuMs: frame.cpu });
    feed.elapsedMs += frame.dt;
    feed.maxBlockedMs = Math.max(feed.maxBlockedMs, manager.blockedMsRemaining);
    if (manager.stepIndex !== from && shouldStop(from, manager.stepIndex, holdBeforeMs)) return;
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

  it('L-a holds High on a 120 Hz display when one frame in three takes two refresh intervals', () => {
    const manager = createSkyriverTierManager(Tier.High, () => {});
    advanceLadder(manager, 12000, (i) => ({ dt: i % 3 === 2 ? 1000 / 60 : 1000 / 120, cpu: 6.0 }));
    expect(manager.stepIndex).toBe(5);
  });

  it('L-b holds High on a 120 Hz display with 7.5 ms of CPU time per frame', () => {
    const manager = createSkyriverTierManager(Tier.High, () => {});
    advanceLadder(manager, 12000, () => ({ dt: 1000 / 120, cpu: 7.5 }));
    expect(manager.stepIndex).toBe(5);
  });

  it('L-c steps down on a 120 Hz display when frames take 25 ms (below 60 fps)', () => {
    const manager = createSkyriverTierManager(Tier.High, () => {});
    advanceLadder(manager, 12000, () => ({ dt: 25, cpu: 20 }));
    expect(manager.stepIndex).toBeLessThanOrEqual(3);
  });

  it('L-d steps up from Medium on a 120 Hz display with 7 ms of CPU time per frame', () => {
    const manager = createSkyriverTierManager(Tier.Medium, () => {});
    advanceLadder(manager, 12000, () => ({ dt: 1000 / 120, cpu: 7.0 }));
    expect(manager.stepIndex).toBeGreaterThanOrEqual(3);
  });

  it('L-e reports a 60 fps budget and still reports the display estimate', () => {
    const manager = createSkyriverTierManager(Tier.High, () => {});
    advanceLadder(manager, 4000, () => ({ dt: 1000 / 120, cpu: 3.0 }));
    expect(manager.frameBudgetMs).toBeCloseTo(1000 / 60, 6);
    expect(manager.estimatedVblankMs).toBeCloseTo(1000 / 120, 6);
  });

  it('L-f steps down on a 60 Hz display when CPU time is 14 ms (above 80 % of the budget)', () => {
    const manager = createSkyriverTierManager(Tier.High, () => {});
    advanceLadder(manager, 12000, () => ({ dt: 1000 / 60, cpu: 14.0 }));
    expect(manager.stepIndex).toBeLessThan(5);
  });

  it('L-g settles at step 3 when steps 4 and 5 fail (holds stop the cycle of up and down steps)', () => {
    const manager = createSkyriverTierManager(Tier.High, () => {});
    expect(manager.stepIndex).toBe(5);

    const run = runModel(manager, 600_000, (step) => (step >= 4 ? BAD : GOOD));
    const endMs = runEndMs(run);
    const lastFiveMin = endMs - 300_000;

    expect(manager.stepIndex).toBe(3);
    const upsLast = changesBetween(run, lastFiveMin, endMs).filter((c) => c.to > c.from).length;
    const downsLast = changesBetween(run, lastFiveMin, endMs).filter((c) => c.to < c.from).length;
    expect(upsLast).toBeLessThanOrEqual(1);
    expect(downsLast).toBeLessThanOrEqual(1);

    const upsIntoFour = run.changes.filter((c) => c.to === 4 && c.from < 4).length;
    expect(upsIntoFour).toBeLessThanOrEqual(5);

    expect(shareAtOrAbove(run, 4, lastFiveMin, endMs)).toBeLessThanOrEqual(0.05);
  }, 120_000);

  it('L-h returns to step 5 after the load goes away at 200 s (no later than 700 s)', () => {
    const manager = createSkyriverTierManager(Tier.High, () => {});
    const run = runModel(manager, 900_000, (step, elapsedMs) =>
      elapsedMs < 200_000 && step >= 4 ? BAD : GOOD,
    );

    expect(manager.stepIndex).toBe(5);
    const arrivalsAtFive = run.changes.filter((c) => c.to === 5).map((c) => c.tMs);
    expect(arrivalsAtFive.length).toBeGreaterThan(0);
    const lastArrival = Math.max(...arrivalsAtFive);
    expect(lastArrival).toBeGreaterThan(200_000);
    expect(lastArrival).toBeLessThanOrEqual(700_000);
  }, 120_000);

  it('L-i reaches step 5 on a good machine in the time the constants give, with no hold', () => {
    const manager = createSkyriverTierManager(Tier.Medium, () => {});
    expect(manager.stepIndex).toBe(2);

    let blockSeen = false;
    const run = runModel(manager, 30_000, () => GOOD, (m) => {
      if (m.blockedStepAbove !== null || m.blockedMsRemaining !== 0) blockSeen = true;
    });

    // Window fill (2000 ms), three sustains (3 x 4000 ms) and two cooldowns (2 x 3000 ms) between the
    // start and the third step. The constants are TIER_WINDOW_MS, TIER_UPGRADE_SUSTAIN_MS and
    // TIER_COOLDOWN_MS in src/main.ts (not exported).
    const expectedFiveMs = 2000 + 3 * 4000 + 2 * 3000;
    const arrivalAtFive = run.changes.find((c) => c.to === 5);
    expect(arrivalAtFive).toBeDefined();
    expect(Math.abs(arrivalAtFive!.tMs - expectedFiveMs)).toBeLessThanOrEqual(1000);
    expect(run.changes.length).toBe(3);
    expect(blockSeen).toBe(false);
  }, 60_000);

  it('L-j does not change step more than twice in the last 300 s when steps 4 and 5 have spikes', () => {
    const manager = createSkyriverTierManager(Tier.High, () => {});
    let nextBurstMs = 5000;
    let burstLeft = 0;
    const run = runModel(manager, 600_000, (step, elapsedMs) => {
      if (elapsedMs >= nextBurstMs) {
        if (step >= 4) burstLeft = 12;
        nextBurstMs += 5000;
      }
      if (step >= 4 && burstLeft > 0) {
        burstLeft -= 1;
        return { dt: 40, cpu: GOOD.cpu };
      }
      return GOOD;
    });
    const endMs = runEndMs(run);
    expect(changesBetween(run, endMs - 300_000, endMs).length).toBeLessThanOrEqual(2);
  }, 120_000);

  it('L-k reset() clears the holds and leaves the clock running', () => {
    const manager = createSkyriverTierManager(Tier.High, () => {});
    runModel(manager, 100_000, (step) => (step >= 4 ? BAD : GOOD));

    expect(manager.blockedStepAbove).not.toBeNull();
    const clockBefore = manager.clockMs;

    manager.reset();

    expect(manager.blockedStepAbove).toBeNull();
    expect(manager.blockedMsRemaining).toBe(0);
    expect(manager.clockMs).toBe(clockBefore);
    expect(manager.holdMsFor(4)).toBe(SKYRIVER_LADDER_HOLD_START_MS);
    expect(manager.holdMsFor(5)).toBe(SKYRIVER_LADDER_HOLD_START_MS);
  }, 60_000);

  it('L-l caps a hold at 300 s, and a hold returns to 30 s after 60 s of trust at or above its step', () => {
    const manager = createSkyriverTierManager(Tier.High, () => {});
    const feed: LadderFeed = { elapsedMs: 0, maxBlockedMs: 0 };

    // Phase 1: steps 4 and 5 fail. Stop at the fourth failure of step 4.
    const holdsUsed: number[] = [];
    feedLadder(manager, feed, (step) => (step >= 4 ? BAD : GOOD), (from, to, holdBeforeMs) => {
      if (from === 4 && to === 3) holdsUsed.push(holdBeforeMs);
      return holdsUsed.length === 4;
    }, 900_000);
    expect(holdsUsed).toEqual([30_000, 60_000, 120_000, 240_000]);
    // The next hold would double 240 s to 480 s, and the cap is 300 s.
    expect(manager.holdMsFor(4)).toBe(SKYRIVER_LADDER_HOLD_MAX_MS);

    // Phase 2: every step is good for 400 s. The ladder reaches step 4 and stays at 4 or 5.
    // Step 4 has then been at or above with no down step for more than 60 s, so its hold is trusted.
    feedLadder(manager, feed, () => GOOD, () => false, 400_000);
    expect(manager.holdMsFor(4)).toBe(SKYRIVER_LADDER_HOLD_START_MS);

    // Phase 3: steps 4 and 5 fail again. The next failure of step 4 uses the start hold.
    let failHoldMs: number | null = null;
    feedLadder(manager, feed, (step) => (step >= 4 ? BAD : GOOD), (from, to, holdBeforeMs) => {
      if (from === 4 && to === 3) {
        failHoldMs = holdBeforeMs;
        return true;
      }
      return false;
    }, 200_000);
    expect(failHoldMs).toBe(SKYRIVER_LADDER_HOLD_START_MS);

    expect(feed.maxBlockedMs).toBeLessThanOrEqual(SKYRIVER_LADDER_HOLD_MAX_MS);
    for (let k = 0; k < SKYRIVER_QUALITY_STEPS.length; k++) {
      expect(manager.holdMsFor(k)).toBeLessThanOrEqual(SKYRIVER_LADDER_HOLD_MAX_MS);
    }
  }, 120_000);
});
