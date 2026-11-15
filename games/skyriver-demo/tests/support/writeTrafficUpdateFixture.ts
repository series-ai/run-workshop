/**
 * @file writeTrafficUpdateFixture.ts — records the traffic update equivalence fixture (task T9a).
 *
 * Run once, from the unoptimized tree. One camera path takes about 5 minutes, so the run is split
 * by path. Each call records the two quality steps of one path and merges them into the fixture:
 *   npx vite-node tests/support/writeTrafficUpdateFixture.ts avenue-tour
 *   npx vite-node tests/support/writeTrafficUpdateFixture.ts freefly-urban
 *   npx vite-node tests/support/writeTrafficUpdateFixture.ts teleport-rewind
 *
 * The output path is fixed in this file. It is not read from the command line. The fixture is
 * never regenerated after an optimization. A changed digest means the optimization is wrong.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  EQUIVALENCE_PATH_IDS,
  EQUIVALENCE_QUALITY_IDS,
  TRAFFIC_EQUIVALENCE_DT_S,
  TRAFFIC_EQUIVALENCE_FIXTURE_SCHEMA,
  TRAFFIC_EQUIVALENCE_FRAMES,
  TRAFFIC_EQUIVALENCE_SEED,
  recordTrafficUpdateRun,
  type EquivalencePathId,
  type TrafficUpdateFixture,
  type TrafficUpdateRunRecord,
} from './trafficUpdateRecorder';

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const outPath = resolve(projectRoot, 'tests', 'fixtures', 'traffic-update-equivalence.json');
if (!outPath.startsWith(projectRoot + sep)) throw new Error('TRAFFIC_FIXTURE_PATH_OUTSIDE_PROJECT');

const requested = process.argv[2];
const selected: readonly EquivalencePathId[] = requested === undefined
  ? EQUIVALENCE_PATH_IDS
  : EQUIVALENCE_PATH_IDS.filter(id => id === requested);
if (selected.length === 0) throw new Error(`TRAFFIC_FIXTURE_UNKNOWN_PATH: ${requested ?? ''}`);

const recorded: TrafficUpdateRunRecord[] = [];
for (const path of selected) {
  for (const quality of EQUIVALENCE_QUALITY_IDS) {
    const started = Date.now();
    const run = recordTrafficUpdateRun(path, quality);
    console.log(`recorded ${path} ${quality} in ${Date.now() - started} ms, run digest ${run.runDigest}`);
    recorded.push(run);
  }
}

// Keep the runs of the paths that this call did not record, when a fixture already exists.
let kept: TrafficUpdateRunRecord[] = [];
if (existsSync(outPath)) {
  const previous = JSON.parse(readFileSync(outPath, 'utf8')) as TrafficUpdateFixture;
  if (previous.schema !== TRAFFIC_EQUIVALENCE_FIXTURE_SCHEMA) throw new Error('TRAFFIC_FIXTURE_SCHEMA_MISMATCH');
  kept = previous.runs.filter(run => !selected.includes(run.path));
}
const order = (run: TrafficUpdateRunRecord): number =>
  EQUIVALENCE_PATH_IDS.indexOf(run.path) * 10 + EQUIVALENCE_QUALITY_IDS.indexOf(run.quality);
const runs = [...kept, ...recorded].sort((a, b) => order(a) - order(b));

const fixture: TrafficUpdateFixture = {
  schema: TRAFFIC_EQUIVALENCE_FIXTURE_SCHEMA,
  seed: TRAFFIC_EQUIVALENCE_SEED,
  frames: TRAFFIC_EQUIVALENCE_FRAMES,
  dtS: TRAFFIC_EQUIVALENCE_DT_S,
  recordedFromCommit: '0b60dc58',
  runs,
};

console.log(`writing fixture to ${outPath}`);
mkdirSync(dirname(outPath), { recursive: true });
writeFileSync(outPath, `${JSON.stringify(fixture, null, 2)}\n`, 'utf8');
console.log(`fixture written with ${runs.length} runs`);
