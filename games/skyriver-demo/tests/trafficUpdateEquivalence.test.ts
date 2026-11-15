/**
 * @file trafficUpdateEquivalence.test.ts — bit-exact equivalence of the traffic `update` (task T9a, fixture by T8n).
 *
 * The fixture tests/fixtures/traffic-update-equivalence.json holds the output of the traffic code at
 * 8cab8f58 with the tour target of the step table (T8n: tour rows 5,000 / 7,500 / 10,000 / 14,000 at the
 * four lower steps). The recorder passes the step values through trafficQualityForStep, so the Low
 * runs hold 5,000 tour rows. Before T8n the Low runs held none (the recorder did not pass the tour count).
 * The T9a optimization (commit 2844c311) is in that code. Task T8n proved that it is exact with the
 * tour target: a reference tree without the optimization gives the same run and frame digests
 * (.plans/skyriver-full-city/evidence/t8n/fixture-compare.txt). The fixture of T8m, recorded before the
 * tour target reached the recorder, is kept as .plans/skyriver-full-city/evidence/t8m/final-fixture.json.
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
  equivalenceStepOf,
  recordTrafficUpdateRun,
  type TrafficUpdateFixture,
} from './support/trafficUpdateRecorder';

/** SHA-256 of tests/fixtures/traffic-update-equivalence.json (recorded at 8cab8f58 by T8n). */
const FIXTURE_SHA256 = 'e60f85150e3bd138b075a87e4451ea498f75446872b5938c1a99ae0bd8a6d8e6';
const RUN_TIMEOUT_MS = 900000;
/** CPU twins: the first impostor rows of the block, one per CPU car (2,400 at High). */
const CPU_TWINS = 2400;

const fixtureUrl = new URL('./fixtures/traffic-update-equivalence.json', import.meta.url);
const fixtureText = readFileSync(fixtureUrl, 'utf8');
const fixture = JSON.parse(fixtureText) as TrafficUpdateFixture;

describe('traffic update equivalence (T9a)', () => {
  it('reads the fixture recorded at 8cab8f58 with the tour target (T8n metadata)', () => {
    expect(createHash('sha256').update(fixtureText).digest('hex')).toBe(FIXTURE_SHA256);
    expect(fixture.schema).toBe(TRAFFIC_EQUIVALENCE_FIXTURE_SCHEMA);
    expect(fixture.frames).toBe(TRAFFIC_EQUIVALENCE_FRAMES);
    expect(fixture.recordedFromCommit).toBe('8cab8f58+T8n-working-tree');
    expect(fixture.note.length).toBeGreaterThan(0);
    expect(fixture.runs.length).toBe(EQUIVALENCE_PATH_IDS.length * EQUIVALENCE_QUALITY_IDS.length);
    // Every fixture run holds the rows of its step table entry (the tour target reached the recorder).
    for (const run of fixture.runs) {
      const step = equivalenceStepOf(run.quality);
      expect(run.presentAtEnd.tour, `${run.path} ${run.quality} tour rows`).toBe(step.tourImpostors);
      expect(run.presentAtEnd.web, `${run.path} ${run.quality} web rows`).toBe(
        step.totalImpostors - CPU_TWINS - step.tourImpostors,
      );
    }
  });

  for (const path of EQUIVALENCE_PATH_IDS) {
    for (const quality of EQUIVALENCE_QUALITY_IDS) {
      it(`${path} at ${quality} matches every frame digest`, () => {
        const expected = fixture.runs.find(run => run.path === path && run.quality === quality);
        if (expected === undefined) throw new Error(`TRAFFIC_EQUIVALENCE_FIXTURE_RUN_MISSING: ${path} ${quality}`);
        expect(expected.frameDigests.length).toBe(TRAFFIC_EQUIVALENCE_FRAMES);

        const actual = recordTrafficUpdateRun(path, quality);
        expect(actual.frameDigests.length).toBe(TRAFFIC_EQUIVALENCE_FRAMES);
        expect(actual.presentAtEnd, 'present rows at the last frame').toEqual(expected.presentAtEnd);
        const firstDifferingFrame = actual.frameDigests.findIndex((digest, frame) => digest !== expected.frameDigests[frame]);
        expect(firstDifferingFrame, 'first frame whose digest differs from the fixture').toBe(-1);
        expect(actual.runDigest).toBe(expected.runDigest);
      }, RUN_TIMEOUT_MS);
    }
  }
});
