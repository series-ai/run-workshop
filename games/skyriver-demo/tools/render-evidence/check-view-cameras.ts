// Camera check for city views files (T14).
//
// For each view, the camera position is tested with the game's own solid query for seed 424242
// (deriveCitySolidQuery, as in src/world/solids.ts). The gap is the signed distance to the nearest solid, in metres.
// A camera is outside solids when its gap is above 0. A camera with a gap at or below 0.5 m fails.
//
// Usage (from games/skyriver-demo):
//   node_modules/.bin/vite-node tools/render-evidence/check-view-cameras.ts [extra-views-file]
//
// The default views file (city-views.default.json, next to this script) is always checked. An extra views file
// may be given as the only argument. Its path is relative to the current folder, or absolute.
// Output: one line per view (name and gap in metres). Exit 0 when every camera has a gap above 0.5 m.
// Exit 1 when a camera fails. Exit 2 on a usage error or a bad views file. Nothing is written to disk.

import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deriveCitySolidQuery } from '../../src/world/solids';

const SEED = 424242;
const FAIL_AT_OR_BELOW_M = 0.5;
const HERE = dirname(fileURLToPath(import.meta.url));
const DEFAULT_VIEWS = resolve(HERE, 'city-views.default.json');

interface CameraRow {
  readonly file: string;
  readonly name: string;
  readonly gap: number;
}

function usage(message: string): never {
  console.error(`CAMERA_CHECK_USAGE: ${message}`);
  process.exit(2);
}

function badFile(path: string, message: string): never {
  console.error(`CAMERA_CHECK_BAD_FILE: ${path}: ${message}`);
  process.exit(2);
}

function readCameras(path: string): { name: string; position: [number, number, number] }[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(path, 'utf8'));
  } catch (err) {
    badFile(path, `cannot read or parse (${String(err)})`);
  }
  if (!Array.isArray(parsed)) badFile(path, 'top level is not an array');
  const out: { name: string; position: [number, number, number] }[] = [];
  const names = new Set<string>();
  for (const entry of parsed as unknown[]) {
    if (typeof entry !== 'object' || entry === null) badFile(path, 'a view is not an object');
    const v = entry as { name?: unknown; position?: unknown };
    if (typeof v.name !== 'string') badFile(path, 'a view has no string name');
    if (names.has(v.name)) badFile(path, `duplicate view name ${v.name}`);
    names.add(v.name);
    const p = v.position;
    if (!Array.isArray(p) || p.length !== 3 || !p.every((c) => typeof c === 'number' && Number.isFinite(c))) {
      badFile(path, `view ${v.name}: position is not three finite numbers`);
    }
    out.push({ name: v.name, position: [p[0] as number, p[1] as number, p[2] as number] });
  }
  return out;
}

const args = process.argv.slice(2);
if (args.length > 1) usage(`at most one extra views file; got ${args.length}`);
const files = [DEFAULT_VIEWS];
if (args.length === 1) {
  const extra = resolve(args[0]!);
  if (extra !== DEFAULT_VIEWS) files.push(extra);
}

const query = deriveCitySolidQuery(SEED);
const rows: CameraRow[] = [];
for (const file of files) {
  for (const view of readCameras(file)) {
    const [x, y, z] = view.position;
    rows.push({ file, name: view.name, gap: query.gap(x, y, z) });
  }
}

let failures = 0;
for (const row of rows) {
  const bad = row.gap <= FAIL_AT_OR_BELOW_M;
  if (bad) failures += 1;
  console.log(`${bad ? 'FAIL' : 'ok  '} ${row.name.padEnd(40)} gap ${row.gap.toFixed(2).padStart(9)} m  ${row.file}`);
}
console.log(`cameras ${rows.length}, failing (gap <= ${FAIL_AT_OR_BELOW_M} m): ${failures}`);
process.exit(failures === 0 ? 0 : 1);
