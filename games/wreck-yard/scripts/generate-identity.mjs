import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { deriveCustomRuntimeIdentity, kinetixRuntimeModuleManifest } from '@series-inc/rundot-syncplay/core';

const appRoot = resolve(import.meta.dirname, '..');
const repoRoot = resolve(appRoot, '../..');
const outputPath = resolve(appRoot, 'src/sim/identity.generated.json');
const lock = JSON.parse(readFileSync(resolve(appRoot, 'package-lock.json'), 'utf8'));
const syncplayVersion = lock.packages?.['node_modules/@series-inc/rundot-syncplay']?.version;
if (!syncplayVersion) throw new Error('WRECK_YARD_IDENTITY_VERSION_MISSING: install @series-inc/rundot-syncplay');

function sources(dirRelativeToRepo) {
  return readdirSync(resolve(repoRoot, dirRelativeToRepo))
    .filter((name) => /\.ts$/.test(name) && !/\.test(?:-support)?\.ts$/.test(name))
    .sort()
    .map((name) => `${dirRelativeToRepo}/${name}`);
}

// voxelAcceleration.ts feeds the renderer only; it is not simulation-reachable.
const modules = [
  ...sources('games/wreck-yard/src/sim').filter((path) => !path.endsWith('/testSim.ts')),
  ...sources('tools/voxel-kit/src').filter((path) => !path.endsWith('/voxelAcceleration.ts')),
];

const inputSchema = JSON.parse(readFileSync(resolve(appRoot, 'src/sim/input-schema.json'), 'utf8'));
const sessionConfigSchema = JSON.parse(readFileSync(resolve(appRoot, 'src/sim/session-schema.json'), 'utf8'));

const identity = deriveCustomRuntimeIdentity({
  tickRate: 30,
  inputSchema,
  stateSchema: { id: 'wreck-yard.game.v6' },
  runtimeModules: kinetixRuntimeModuleManifest(repoRoot, modules),
  deterministicVersion: `wreck-yard@1+syncplay@${syncplayVersion}`,
  sessionConfigSchema,
});

const output = `${JSON.stringify({ format: 'wreck-yard.identity.v1', runtimeIdentity: { ...identity, stateDigestDomain: "syncplay.state-report/2" } }, null, 2)}\n`;

if (process.argv.includes('--check')) {
  let current = '';
  try { current = readFileSync(outputPath, 'utf8'); } catch { current = ''; }
  if (current !== output) {
    console.error('WRECK_YARD_IDENTITY_DRIFT: run npm run identity:generate');
    process.exit(1);
  }
} else {
  writeFileSync(outputPath, output);
  console.log(`wrote ${outputPath}`);
}
