/**
 * @file writeTrafficUpdateFixture.ts — records the traffic update equivalence fixture (task T9a).
 *
 * Run from the tree that holds the code to record. The label and the note are required flags.
 * They are written into the fixture, and the writer refuses to merge runs with another label.
 * One call with no path records the three camera paths and the two quality steps (about 4 minutes):
 *   npx vite-node tests/support/writeTrafficUpdateFixture.ts --commit <label> --note "<text>"
 * A path can be given to record one path. The other runs of the fixture are kept only when their
 * label and note match the flags:
 *   npx vite-node tests/support/writeTrafficUpdateFixture.ts avenue-tour --commit <label> --note "<text>"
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

interface WriterArgs {
  readonly commit: string;
  readonly note: string;
  readonly pathFilter: EquivalencePathId | undefined;
}

/** Reads --commit, --note and an optional path. Throws for a missing, repeated or unknown flag. */
function parseArgs(argv: readonly string[]): WriterArgs {
  let commit: string | undefined;
  let note: string | undefined;
  let pathArg: string | undefined;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]!;
    if (arg === '--commit' || arg === '--note') {
      const value = argv[i + 1];
      if (value === undefined || value.startsWith('--')) throw new Error(`TRAFFIC_FIXTURE_FLAG_VALUE_MISSING: ${arg}`);
      if (arg === '--commit') {
        if (commit !== undefined) throw new Error('TRAFFIC_FIXTURE_FLAG_REPEATED: --commit');
        commit = value;
      } else {
        if (note !== undefined) throw new Error('TRAFFIC_FIXTURE_FLAG_REPEATED: --note');
        note = value;
      }
      i += 1;
    } else if (arg.startsWith('--')) {
      throw new Error(`TRAFFIC_FIXTURE_UNKNOWN_FLAG: ${arg}`);
    } else {
      if (pathArg !== undefined) throw new Error(`TRAFFIC_FIXTURE_PATH_REPEATED: ${arg}`);
      pathArg = arg;
    }
  }
  if (commit === undefined || commit.trim() === '') throw new Error('TRAFFIC_FIXTURE_COMMIT_FLAG_REQUIRED: --commit <label>');
  if (note === undefined || note.trim() === '') throw new Error('TRAFFIC_FIXTURE_NOTE_FLAG_REQUIRED: --note <text>');
  if (pathArg !== undefined && !(EQUIVALENCE_PATH_IDS as readonly string[]).includes(pathArg)) {
    throw new Error(`TRAFFIC_FIXTURE_UNKNOWN_PATH: ${pathArg}`);
  }
  return { commit, note, pathFilter: pathArg as EquivalencePathId | undefined };
}

const args = parseArgs(process.argv.slice(2));

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const outPath = resolve(projectRoot, 'tests', 'fixtures', 'traffic-update-equivalence.json');
if (!outPath.startsWith(projectRoot + sep)) throw new Error('TRAFFIC_FIXTURE_PATH_OUTSIDE_PROJECT');

const selected: readonly EquivalencePathId[] = args.pathFilter === undefined
  ? EQUIVALENCE_PATH_IDS
  : EQUIVALENCE_PATH_IDS.filter(id => id === args.pathFilter);

const recorded: TrafficUpdateRunRecord[] = [];
for (const path of selected) {
  for (const quality of EQUIVALENCE_QUALITY_IDS) {
    const started = Date.now();
    const run = recordTrafficUpdateRun(path, quality);
    console.log(
      `recorded ${path} ${quality} in ${Date.now() - started} ms, run digest ${run.runDigest}, `
      + `present rows web ${run.presentAtEnd.web} tour ${run.presentAtEnd.tour}`,
    );
    recorded.push(run);
  }
}

// Keep the runs of the paths that this call did not record, when a fixture already exists.
let kept: TrafficUpdateRunRecord[] = [];
if (existsSync(outPath)) {
  const previous = JSON.parse(readFileSync(outPath, 'utf8')) as TrafficUpdateFixture;
  if (previous.schema !== TRAFFIC_EQUIVALENCE_FIXTURE_SCHEMA) throw new Error('TRAFFIC_FIXTURE_SCHEMA_MISMATCH');
  kept = previous.runs.filter(run => !selected.includes(run.path));
  if (kept.length > 0 && (previous.recordedFromCommit !== args.commit || previous.note !== args.note)) {
    throw new Error('TRAFFIC_FIXTURE_MIXED_LABELS: the kept runs have another --commit or --note; record every path');
  }
}
const order = (run: TrafficUpdateRunRecord): number =>
  EQUIVALENCE_PATH_IDS.indexOf(run.path) * 10 + EQUIVALENCE_QUALITY_IDS.indexOf(run.quality);
const runs = [...kept, ...recorded].sort((a, b) => order(a) - order(b));

const fixture: TrafficUpdateFixture = {
  schema: TRAFFIC_EQUIVALENCE_FIXTURE_SCHEMA,
  seed: TRAFFIC_EQUIVALENCE_SEED,
  frames: TRAFFIC_EQUIVALENCE_FRAMES,
  dtS: TRAFFIC_EQUIVALENCE_DT_S,
  recordedFromCommit: args.commit,
  note: args.note,
  runs,
};

console.log(`writing fixture to ${outPath}`);
mkdirSync(dirname(outPath), { recursive: true });
writeFileSync(outPath, `${JSON.stringify(fixture, null, 2)}\n`, 'utf8');
console.log(`fixture written with ${runs.length} runs`);
