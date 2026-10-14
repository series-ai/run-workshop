#!/usr/bin/env node
'use strict';
// Record a volume stage through D3. Keep all physical and pose fixtures strict.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');
const { computeSourceManifest } = require('./generate-city-snapshot.cjs');
const project = path.resolve(__dirname, '..');
const stage = process.argv[2];
if (process.argv.length !== 3 || !/^open-city-t3-s[123]$/.test(stage ?? '')) {
  throw Error('Use record-volume-stage.cjs open-city-t3-s1|open-city-t3-s2|open-city-t3-s3.');
}
const hash = file => crypto.createHash('sha256').update(fs.readFileSync(path.join(project, file))).digest('hex');
const read = name => JSON.parse(fs.readFileSync(path.join(project, 'tests/fixtures', name), 'utf8'));
const write = (name, value) => fs.writeFileSync(path.join(project, 'tests/fixtures', name), JSON.stringify(value, null, 2) + '\n');
function run(command, args) {
  const result = spawnSync(command, args, { cwd: project, stdio: 'inherit' });
  if (result.status !== 0) throw Error(`VOLUME_STAGE_COMMAND_FAILED:${command}:${result.status}`);
}
run('npx', ['vite-node', 'tests/generate-identity.ts']);
const baseline = read('r29-baseline.json');
for (const file of ['systems.ts', 'derive.ts', 'input.ts', 'runtime.ts', 'session.ts']) {
  if (!(file in baseline.simHashes)) throw Error('R29_SIM_HASH_POPULATION_CHANGED:' + file);
}
baseline.simHashes['bounds.ts'] = hash('src/sim/bounds.ts');
baseline.simHashes['systemsCore.ts'] = hash('src/sim/systemsCore.ts');
for (const file of Object.keys(baseline.simHashes)) baseline.simHashes[file] = hash('src/sim/' + file);
const camera = read('r29-camera-baseline.json');
if (camera.samples.length !== 64) throw Error('R29_CAMERA_SAMPLE_POPULATION_CHANGED');
camera.oracleSourceSha256 = hash('src/render/cameraRig.ts');
camera.volumeStage = stage;
const control = read('r29b-sim-control.json');
control.revision = stage;
control.procedure = 'D3';
for (const [key, file] of Object.entries({
  systemsSha256: 'sim/systems.ts', deriveSha256: 'sim/derive.ts', runtimeSha256: 'sim/runtime.ts',
  sessionSha256: 'sim/session.ts', identitySourceSha256: 'sim/identity.ts',
  systemsCoreSha256: 'sim/systemsCore.ts', presentationSha256: 'sim/presentation.ts', boundsSha256: 'sim/bounds.ts',
})) control[key] = hash('src/' + file);
for (const file of Object.keys(control.moduleSources)) control.moduleSources[file] = hash('src/' + file);
control.changes = [
  'Supersede the law free-flight box untouched by Open City T3 volume stages through D3.',
  'Grow the flight limits over the existing full physical city.',
  'Keep all drawn components in the collision set at every volume stage.',
  'Bind the camera policy and six world limits to the same volume stage.',
  'Keep the historical no-solid recipe camera separate from live camera limits.',
  'Keep the R29 canonical pose and contact samples at their exact recorded values.',
  'Re-seal identity and both snapshots. Re-bind the R41 census source manifest.',
];
run(process.execPath, ['tools/generate-city-snapshot.cjs', '--runtime', 'node', '--out', 'src/data/node']);
run(process.execPath, ['tools/generate-city-snapshot.cjs', '--runtime', 'browser', '--out', 'src/data/browser']);
const node = JSON.parse(fs.readFileSync(path.join(project, 'src/data/node/city-snapshot-424242.binding.json'), 'utf8'));
const browser = JSON.parse(fs.readFileSync(path.join(project, 'src/data/browser/city-snapshot-424242.binding.json'), 'utf8'));
const manifest = computeSourceManifest(project);
if (node.sourceManifestDigest !== manifest.digest || browser.sourceManifestDigest !== manifest.digest
  || node.layoutSignature !== browser.layoutSignature) {
  throw Error('VOLUME_STAGE_SNAPSHOT_AUTHORITY_MISMATCH');
}
const census = read('r41-d3-source-input-migration.json');
census.boundSourceManifestDigest = manifest.digest;
census.sealedSourceManifestDigest = manifest.digest;
census.boundSourceFileCount = manifest.records.length;
run(process.execPath, ['tools/record-volume-migrations.cjs', stage]);
const authoring = read('r36-d3-authoring-input-migration.json');
const rebindPin = (file, pattern, replacement) => {
  const location = path.join(project, file);
  const source = fs.readFileSync(location, 'utf8');
  if ((source.match(new RegExp(pattern.source, 'g')) || []).length !== 1) throw Error('VOLUME_STAGE_PIN_POPULATION_CHANGED:' + file);
  fs.writeFileSync(location, source.replace(pattern, replacement));
};
rebindPin('tests/support/towerCrownCarve.ts', /const D3_SOURCE_DIGEST = '[0-9a-f]{64}';/,
  `const D3_SOURCE_DIGEST = '${manifest.digest}';`);
rebindPin('tests/d3AuthoringInputMigration.test.ts', /captureSha256: '[0-9a-f]{64}'/,
  `captureSha256: '${authoring.freshCaptureProof.captureSha256}'`);
// Publish fixture records only after both snapshots pass the physical authority check.
write('r29-baseline.json', baseline);
write('r29b-sim-control.json', control);
write('r29-camera-baseline.json', camera);
write('r41-d3-source-input-migration.json', census);
console.log(JSON.stringify({ stage, procedure: 'D3', sourceManifestDigest: manifest.digest,
  sourceFileCount: manifest.records.length, physicalLayoutSignature: node.layoutSignature,
  note: 'The full deterministic and drawn-pose suites must pass before this stage can be committed.' }, null, 2));
