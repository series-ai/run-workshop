/**
 * @file trafficUpdateEquivalence.test.ts — bit-exact equivalence of the traffic `update` (task T9a).
 *
 * The fixture tests/fixtures/traffic-update-equivalence.json was recorded from commit 0b60dc58,
 * before any optimization, by tests/support/writeTrafficUpdateFixture.ts. It is never regenerated
 * after an optimization. This test records every run again and compares each frame digest with the
 * fixture. A changed digest means that the optimization changed an output.
 *
 * Each (path, quality) pair is its own test, so a run can be selected with `-t`.
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  EQUIVALENCE_PATH_IDS,
  EQUIVALENCE_QUALITY_IDS,
  TRAFFIC_EQUIVALENCE_FIXTURE_SCHEMA,
  TRAFFIC_EQUIVALENCE_FRAMES,
  recordTrafficUpdateRun,
  type TrafficUpdateFixture,
} from './support/trafficUpdateRecorder';

/** SHA-256 of tests/fixtures/traffic-update-equivalence.json, as recorded before the optimization. */
const FIXTURE_SHA256 = 'dfdf5c56e5c3c11177c9c6fcb8d2bc28670ae942020b4c558f73a435c66383ec';
const RUN_TIMEOUT_MS = 900000;

const fixtureUrl = new URL('./fixtures/traffic-update-equivalence.json', import.meta.url);
const fixtureText = readFileSync(fixtureUrl, 'utf8');
const fixture = JSON.parse(fixtureText) as TrafficUpdateFixture;

describe('traffic update equivalence (T9a)', () => {
  it('reads the fixture that was recorded before the optimization', () => {
    expect(createHash('sha256').update(fixtureText).digest('hex')).toBe(FIXTURE_SHA256);
    expect(fixture.schema).toBe(TRAFFIC_EQUIVALENCE_FIXTURE_SCHEMA);
    expect(fixture.frames).toBe(TRAFFIC_EQUIVALENCE_FRAMES);
    expect(fixture.recordedFromCommit).toBe('0b60dc58');
    expect(fixture.runs.length).toBe(EQUIVALENCE_PATH_IDS.length * EQUIVALENCE_QUALITY_IDS.length);
  });

  for (const path of EQUIVALENCE_PATH_IDS) {
    for (const quality of EQUIVALENCE_QUALITY_IDS) {
      it(`${path} at ${quality} matches every frame digest`, () => {
        const expected = fixture.runs.find(run => run.path === path && run.quality === quality);
        if (expected === undefined) throw new Error(`TRAFFIC_EQUIVALENCE_FIXTURE_RUN_MISSING: ${path} ${quality}`);
        expect(expected.frameDigests.length).toBe(TRAFFIC_EQUIVALENCE_FRAMES);

        const actual = recordTrafficUpdateRun(path, quality);
        expect(actual.frameDigests.length).toBe(TRAFFIC_EQUIVALENCE_FRAMES);
        const firstDifferingFrame = actual.frameDigests.findIndex((digest, frame) => digest !== expected.frameDigests[frame]);
        expect(firstDifferingFrame, 'first frame whose digest differs from the fixture').toBe(-1);
        expect(actual.runDigest).toBe(expected.runDigest);
      }, RUN_TIMEOUT_MS);
    }
  }
});
