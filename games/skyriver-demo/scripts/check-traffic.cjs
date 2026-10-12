'use strict';

const { existsSync } = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const project = path.resolve(__dirname, '..');
const suites = [
  'r39PopIdentity', 'r39Vehicles', 'flyerSize', 'flyerSizeFloor', 'trafficChase',
  'r30Lamps', 'r32PopDetector', 'approachClosureAcceptance', 'trafficImpostorTwins',
  'trafficCloseVisibility', 'trafficHullVisibility', 'trafficTierContinuity',
  'flyerContinuity', 'trafficProjectionClip', 'trafficFootprint', 'trafficAdmission',
].map(name => `tests/${name}.test.ts`);
for (const suite of suites) {
  if (!existsSync(path.join(project, suite))) throw Error(`Required traffic suite is absent: ${suite}`);
}
const result = spawnSync(process.platform === 'win32' ? 'npm.cmd' : 'npm',
  ['test', '--', ...suites, ...process.argv.slice(2)], { cwd: project, stdio: 'inherit' });
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
