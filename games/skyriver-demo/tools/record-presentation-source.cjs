#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { computeSourceManifest } = require('./generate-city-snapshot.cjs');
const { freshVerification } = require('./record-volume-migrations.cjs');
const {
  FAMILY,
  BASELINE_DIGEST,
  EXACT_CHANGED_PATHS,
  EXACT_ADDED_PATHS,
  EXPECTED_CURRENT_RECORD_COUNT,
  EXPECTED_LAYOUT_SIGNATURE,
  RECEIPT_SCHEMA,
  RECEIPT_RELATIVE_PATH,
  assertPresentationDelta,
  assertPresentationSourceBinding,
} = require('./presentation-source-binding.cjs');

const PROJECT = path.resolve(__dirname, '..');
const FIXTURE_FILES = [
  'r36-d3-legacy-input-migration.json',
  'r36-d3-authoring-input-migration.json',
  'r36-retained-c6-d3-migration.json',
  'r41-d3-source-input-migration.json',
];

function sha256(data) {
  return crypto.createHash('sha256').update(data).digest('hex');
}

function fixturePath(name) {
  return path.join(PROJECT, 'tests/fixtures', name);
}

function readJson(filePath) {
  return JSON.parse(fs.readFileSync(filePath, 'utf8'));
}

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function proofExcludedHash(value, proofKey) {
  const copy = clone(value);
  delete copy[proofKey];
  return sha256(JSON.stringify(copy, null, 2) + '\n');
}

function buildCandidateFixtures(manifest) {
  const legacy = readJson(fixturePath('r36-d3-legacy-input-migration.json'));
  const authoring = readJson(fixturePath('r36-d3-authoring-input-migration.json'));
  const retained = readJson(fixturePath('r36-retained-c6-d3-migration.json'));

  const historicalLegacyEnvelopeSha256 = legacy.freshCaptureProof?.historicalCanonicalFixtureSha256
    || legacy.freshCaptureProof?.canonicalFixtureSha256;
  const historicalAuthoringEnvelopeSha256 = authoring.freshCaptureProof?.historicalCaptureSha256
    || authoring.freshCaptureProof?.captureSha256;

  const cityGeometrySha = manifest.records.find(row => row.path === 'src/world/cityGeometry.ts')?.sha256;
  if (!cityGeometrySha) {
    throw new Error('Current cityGeometry.ts is missing from the source manifest.');
  }

  const manifestRows = clone(manifest.records);

  for (const fixture of [legacy, authoring]) {
    fixture.boundSourceFiles = clone(manifestRows);
    fixture.boundSourceManifestDigest = manifest.digest;
    fixture.observer.sourceSha256 = cityGeometrySha;
  }
  legacy.observer.boundSourceFiles = clone(manifestRows);
  legacy.observer.boundSourceManifestDigest = manifest.digest;
  retained.boundSourceManifestDigest = manifest.digest;
  retained.boundSourceFileCount = manifest.records.length;
  retained.boundCitySourceSha256 = manifest.records.find(row => row.path === 'src/render/city.ts')?.sha256;
  retained.boundCityGeometrySourceSha256 = cityGeometrySha;

  legacy.freshCaptureProof.historicalCanonicalFixtureSha256 = historicalLegacyEnvelopeSha256;
  legacy.freshCaptureProof.canonicalFixtureSha256 = proofExcludedHash(legacy, 'freshCaptureProof');
  authoring.freshCaptureProof.historicalCaptureSha256 = historicalAuthoringEnvelopeSha256;
  authoring.freshCaptureProof.captureSha256Scope = 'Canonical source-rebound fixture envelope. The historical two-process capture remains identified by historicalCaptureSha256.';
  authoring.freshCaptureProof.captureSha256 = proofExcludedHash(authoring, 'freshCaptureProof');

  return { legacy, authoring, retained };
}

function buildReceiptObject(manifest, evidence) {
  if (evidence.resultSha256 !== sha256(JSON.stringify(evidence.processResults[0]))) {
    throw new Error('Fresh result hash does not match the process output.');
  }
  return {
    schema: RECEIPT_SCHEMA,
    family: FAMILY,
    priorDigest: BASELINE_DIGEST,
    currentDigest: manifest.digest,
    currentRecordCount: manifest.records.length,
    declaration: {
      family: FAMILY,
      changedPaths: [...EXACT_CHANGED_PATHS],
      addedPaths: [...EXACT_ADDED_PATHS],
      removedPaths: [],
      unchangedCount: manifest.records.length - EXACT_CHANGED_PATHS.length - EXACT_ADDED_PATHS.length,
    },
    currentManifest: clone(manifest.records),
    verification: {
      freshProcesses: evidence.freshProcesses,
      equalBytes: evidence.equalBytes,
      equalValues: evidence.equalValues,
      resultSha256: evidence.resultSha256,
      physicalLayoutSignature: evidence.physicalLayoutSignature,
      legacySeedCount: evidence.legacySeedCount,
      legacySourceCount: evidence.legacySourceCount,
      authoringSeedCount: evidence.authoringSeedCount,
      authoringInputCount: evidence.authoringInputCount,
      censusFloors: evidence.censusFloors,
      processResults: clone(evidence.processResults),
    },
  };
}

async function run(options = {}) {
  const checkOnly = Boolean(options.check);

  const initialHashes = new Map(
    FIXTURE_FILES.map(name => [name, sha256(fs.readFileSync(fixturePath(name)))])
  );

  const manifest = computeSourceManifest(PROJECT);
  if (manifest.records.length !== EXPECTED_CURRENT_RECORD_COUNT) {
    throw new Error(`Current manifest count must be ${EXPECTED_CURRENT_RECORD_COUNT}, got ${manifest.records.length}`);
  }

  const legacy = readJson(fixturePath('r36-d3-legacy-input-migration.json'));
  assertPresentationDelta(legacy.boundSourceFiles, manifest);

  const candidates = buildCandidateFixtures(manifest);
  const evidence = await freshVerification(candidates, EXPECTED_LAYOUT_SIGNATURE);

  if (evidence.physicalLayoutSignature !== EXPECTED_LAYOUT_SIGNATURE) {
    throw new Error('Physical layout signature mismatch from fresh verification.');
  }

  const receipt = buildReceiptObject(manifest, evidence);
  const receiptTarget = path.join(PROJECT, RECEIPT_RELATIVE_PATH);

  for (const name of FIXTURE_FILES) {
    const currentHash = sha256(fs.readFileSync(fixturePath(name)));
    if (currentHash !== initialHashes.get(name)) {
      throw new Error(`D3 fixture on disk was modified: ${name}`);
    }
  }

  const postManifest = computeSourceManifest(PROJECT);
  if (postManifest.digest !== manifest.digest) {
    throw new Error('Source manifest changed during receipt generation.');
  }
  assertPresentationSourceBinding(legacy.boundSourceFiles, legacy.boundSourceManifestDigest, receipt);
  if (checkOnly) {
    if (!fs.existsSync(receiptTarget) || JSON.stringify(readJson(receiptTarget)) !== JSON.stringify(receipt)) {
      throw new Error('Receipt does not match the fresh result.');
    }
  } else {
    fs.writeFileSync(receiptTarget, JSON.stringify(receipt, null, 2) + '\n');
  }

  return receipt;
}

if (require.main === module) {
  const args = process.argv.slice(2);
  if (args.length > 1 || (args.length === 1 && args[0] !== '--check')) {
    throw new Error('Use record-presentation-source.cjs [--check].');
  }
  const check = args.includes('--check');
  run({ check }).then(receipt => {
    console.log(JSON.stringify({
      schema: receipt.schema,
      family: receipt.family,
      currentDigest: receipt.currentDigest,
      currentRecordCount: receipt.currentRecordCount,
      status: check ? 'verified' : 'recorded',
    }, null, 2));
  }).catch(err => {
    console.error(err);
    process.exitCode = 1;
  });
}

module.exports = {
  buildCandidateFixtures,
  buildReceiptObject,
  run,
};
