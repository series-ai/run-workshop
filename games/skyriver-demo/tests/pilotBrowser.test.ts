import { createRequire } from 'node:module';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

interface PilotProof {
  readonly healthy: boolean;
  readonly healthyFrames: number;
  readonly caught: boolean;
  readonly manifestBound: boolean;
  readonly servedBound: boolean;
  readonly childExitCode: number;
  readonly contact: { readonly verdict: string; readonly failure: string; readonly images: readonly unknown[] };
}
const pilot: { proveShieldMutation(url: string, output: string): Promise<PilotProof> } =
  createRequire(import.meta.url)('../tools/render-evidence/pilot.cjs');

describe('Automated pilot landing gate', () => {
  it.skipIf(!process.env.SKYRIVER_LAB_URL)('rejects a built shield fault after a healthy continuous flight', async () => {
    const output = fileURLToPath(new URL(`../../../.plans/pilot/vitest-${randomUUID()}`, import.meta.url));
    const proof = await pilot.proveShieldMutation(process.env.SKYRIVER_LAB_URL!, output);
    expect(proof.healthyFrames, 'Continuous flight frame floor').toBeGreaterThanOrEqual(100);
    expect(proof.contact.images.length, 'Contact evidence frame floor').toBeGreaterThanOrEqual(2);
    expect(proof.healthy).toBe(true);
    expect(proof.caught).toBe(true);
    expect(proof.manifestBound).toBe(true);
    expect(proof.servedBound).toBe(true);
    expect(proof.childExitCode).toBe(1);
    expect(proof.contact.verdict).toBe('RED');
    expect(proof.contact.failure).toContain('PILOT_VISIBLE_SHIELD_PULSE');
  }, 390000);
});
