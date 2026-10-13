import { performance } from 'node:perf_hooks';
import { createSyncplaySession } from '@series-inc/rundot-syncplay';
import { describe, expect, it } from 'vitest';
import { createSkyriverIdentity } from '../src/sim/identity';
import { createSkyriverRuntime, type SkyriverProjection } from '../src/sim/runtime';
import { SKYRIVER_NEUTRAL_INPUT, type SkyriverInput } from '../src/sim/input';
import type { SkyriverState } from '../src/sim/systems';
import { formatModeBadge, formatModeHelpDesktop } from '../src/ui/hud';
import { formatLoadingElapsed, formatLoadingStep } from '../src/ui/loadingVeil';

describe('lab UI runtime input coverage', () => {
  it('uses session mode transitions and measured startup time in UI values', () => {
    const start = performance.now();
    const runtime = createSkyriverRuntime(createSkyriverIdentity(424242, 'autopilot'));
    const session = createSyncplaySession<SkyriverState, SkyriverInput, unknown, SkyriverProjection>(runtime,
      { playerCount: 1, defaultInput: SKYRIVER_NEUTRAL_INPUT, checksumMode: 'per-tick' });
    try {
      const elapsed = performance.now() - start;
      expect(elapsed, 'LAB-STARTUP-WORK: runtime construction took time').toBeGreaterThan(0);
      expect(formatLoadingElapsed(elapsed).length, 'LAB-STARTUP-READOUT: elapsed text is present').toBeGreaterThan(0);
      expect(formatLoadingStep(1), 'LAB-BOOT-PHASE: skyline phase is present').toContain('Step 2');
      const before = session.getState();
      expect(formatModeBadge(before.flight.mode), 'LAB-HUD-MODE: initial mode text is present').toContain('autopilot');
      session.setInput(0, { ...SKYRIVER_NEUTRAL_INPUT, modeToggle: true });
      session.stepFrames(1);
      const after = session.getState();
      expect(after.tick, 'LAB-SESSION-STEP: state advances').toBeGreaterThan(before.tick);
      expect(after.eventSeq.emitted, 'LAB-MODE-EVENT: mode transition emits an event').toBeGreaterThan(0);
      expect(formatModeBadge(after.flight.mode), 'LAB-HUD-MODE: changed mode text is present').toContain('free flight');
      expect(formatModeHelpDesktop(after.flight.mode).length, 'LAB-HUD-HELP: controls are present').toBeGreaterThan(0);
      expect(after.flight.mode).not.toBe(before.flight.mode);
    } finally { session.dispose(); }
  });
});
