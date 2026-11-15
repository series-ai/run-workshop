/**
 * @file trafficUpdateEquivalence.test.ts — bit-exact equivalence of the traffic `update` (task T9a, metadata by T8m).
 *
 * The fixture tests/fixtures/traffic-update-equivalence.json holds the output of the traffic code at
 * 376d3c97 with the stream fix T8e. The T9a optimization is in that code. Task T8m proved that this
 * optimization is exact: a reference tree without the optimization gives the same run and frame
 * digests (.plans/skyriver-full-city/evidence/t8m/fixture-compare.txt). The earlier fixture, recorded
 * at 0b60dc58 before the optimization, is kept as .plans/skyriver-full-city/evidence/t8m/old-fixture.json.
 * The fixture is written by tests/support/writeTrafficUpdateFixture.ts. Do not rewrite it for a
 * change that is meant to alter an output.
 *
 * This test records every run again and compares each frame digest with the fixture. A changed
 * digest means that a change altered an output of the traffic update.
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

/** SHA-256 of tests/fixtures/traffic-update-equivalence.json (metadata set by T8m). */
const FIXTURE_SHA256 = '5fa0e10865e69b21956a130de72911554d2ce3fd7f1d2fa4d28f07363cd6bc6f';
const RUN_TIMEOUT_MS = 900000;

const fixtureUrl = new URL('./fixtures/traffic-update-equivalence.json', import.meta.url);
const fixtureText = readFileSync(fixtureUrl, 'utf8');
const fixture = JSON.parse(fixtureText) as TrafficUpdateFixture;

describe('traffic update equivalence (T9a)', () => {
  it('reads the fixture recorded with the stream fix (T8m metadata)', () => {
    expect(createHash('sha256').update(fixtureText).digest('hex')).toBe(FIXTURE_SHA256);
    expect(fixture.schema).toBe(TRAFFIC_EQUIVALENCE_FIXTURE_SCHEMA);
    expect(fixture.frames).toBe(TRAFFIC_EQUIVALENCE_FRAMES);
    expect(fixture.recordedFromCommit).toBe('376d3c97+T8e-working-tree');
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
