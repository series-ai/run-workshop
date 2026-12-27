/**
 * @file trafficUpdateEquivalence.test.ts — bit-exact equivalence of the traffic `update` (task T9a, fixture by T8n).
 *
 * The fixture tests/fixtures/traffic-update-equivalence.json holds the traffic output after the
 * Chisel vehicle refinish. The record uses the tour target of the step table (tour rows 5,000 at the Low step and 17,600 at the High
 * step). The recorder passes the step values through trafficQualityForStep.
 *
 * History of the fixture:
 *   - T8n recorded it at 8cab8f58. The T9a optimization (commit 2844c311) is in that code. Task T8n proved that
 *     it is exact: a reference tree without the optimization gave the same run and frame digests
 *     (.plans/skyriver-full-city/evidence/t8n/fixture-compare.txt).
 *   - The district air commit 217676ba changed the fog model of src/render/atmosphere.ts on purpose. The
 *     traffic update reads that model, so every frame digest moved. The 8cab8f58 fixture matched at 9574eb6a
 *     and did not match from 217676ba on. No traffic or simulation source file changed between 9574eb6a and
 *     236d272c (git diff is empty for src/render/traffic*.ts, src/render/lightHandover.ts and src/sim).
 *   - The planner recorded the fixture again at 236d272c. Superseded SHA-256 of the 8cab8f58 fixture:
 *     e60f85150e3bd138b075a87e4451ea498f75446872b5938c1a99ae0bd8a6d8e6.
 *   - The Chisel vehicle finish changed the paint in the geometry and instance color buffers.
 *     The new record has the same web and tour row counts on all six runs.
 * The fixture is written by tests/support/writeTrafficUpdateFixture.ts. Never record it again to make an
 * optimization pass. Record it again only for a change that alters the output on purpose, and state that
 * change in the history above and in the fixture note.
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

/** SHA-256 of the traffic record with Chisel vehicle paint. */
const FIXTURE_SHA256 = '9ee181977b1607446fefa82c7c72fec345a4163751be74c19e2cca55d57fe8f5';
const RUN_TIMEOUT_MS = 900000;
/** CPU twins: the first impostor rows of the block, one per CPU car (2,400 at High). */
const CPU_TWINS = 2400;

const fixtureUrl = new URL('./fixtures/traffic-update-equivalence.json', import.meta.url);
const fixtureText = readFileSync(fixtureUrl, 'utf8');
const fixture = JSON.parse(fixtureText) as TrafficUpdateFixture;

describe('traffic update equivalence (T9a)', () => {
  it('reads the Chisel paint record with the tour target', () => {
    expect(createHash('sha256').update(fixtureText).digest('hex')).toBe(FIXTURE_SHA256);
    expect(fixture.schema).toBe(TRAFFIC_EQUIVALENCE_FIXTURE_SCHEMA);
    expect(fixture.frames).toBe(TRAFFIC_EQUIVALENCE_FRAMES);
    expect(fixture.recordedFromCommit).toBe('chisel-vehicle-finish');
    expect(fixture.note).toContain('Chisel vehicle finish');
    expect(fixture.note).toContain('217676ba');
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
