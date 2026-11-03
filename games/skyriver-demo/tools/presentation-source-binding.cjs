'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { computeSourceManifest } = require('./generate-city-snapshot.cjs');

const FAMILY = 'touch-controls';
const BASELINE_DIGEST = '6b50ffcb621b29cbdc6c743d66f19e453c5ec307fdc28b0cc9c88aa253ad88d8';
const EXACT_CHANGED_PATHS = ["node_modules/@series-inc/rundot-syncplay/dist/index.js","node_modules/@series-inc/rundot-syncplay/dist/math.js","node_modules/@series-inc/rundot-syncplay/dist/noise.js","node_modules/@series-inc/rundot-syncplay/package.json","package-lock.json","package.json","src/controls.ts","src/main.ts","src/render/atmosphere.ts","src/render/city.ts","src/render/citySnapshotSchema.ts","src/render/districts.ts","src/render/flightPresentation.ts","src/render/renderLightSet.ts","src/render/routeProfile.ts","src/render/scene.ts","src/render/shieldPulse.ts","src/render/shuttle.ts","src/render/signAtlas.ts","src/render/signDesign.ts","src/render/signMedia.ts","src/render/signShaders.ts","src/render/smog.ts","src/render/structureMaterial.ts","src/render/threeMipBloom.ts","src/render/traffic.ts","src/render/trafficAppearance.ts","src/render/trafficAppearanceModel.ts","src/render/trafficBlockClearance.ts","src/render/trafficStreams.ts","src/render/trafficTypes.ts","src/render/trafficWebs.ts","src/render/volumeFog.ts","src/render/volumetricLight.ts","src/sim/identity.ts","src/sim/module-manifest.ts","src/sim/presentation.ts","src/sim/systemsCore.ts","src/ui/hud.ts","src/world/cityGeometry.ts","src/world/flightBounds.ts","src/world/solidQuery.ts"];
const EXACT_ADDED_PATHS = ["src/audio/flightAudio.ts","src/controller.ts","src/diagnostics/frameTimeline.ts","src/render/bokehOutputPass.ts","src/render/fixtureLighting.ts","src/render/lightFixtures.ts","src/render/sandboxCity.ts","src/render/signCampaignArt.ts","src/render/signCaseGeometry.ts","src/render/signDepthPass.ts","src/render/thrustControl.ts","src/render/trafficInteraction.ts","src/render/trafficWingStreams.ts","src/render/vehicles/playerVehicleAnchors.ts","src/render/vehicles/vehicleCatalog.ts","src/render/vehicles/vehicleFinish.ts","src/render/vehicles/vehicleGeometry.ts","src/render/vehicles/vehicleTypes.ts","src/touch.ts","src/world/greebleKit.ts"];
const EXPECTED_CURRENT_RECORD_COUNT = 106;
const EXPECTED_LAYOUT_SIGNATURE = 'd96d2886d8a9cdedff573a7f88c2def37654c4916b79df10ed13e9e933584a49';
const EXPECTED_PAYLOAD_HASH = '74bc256c9355c78eab9cfc026db6fd7900dd3ca53f08ad31c25924a1d33a9250';
const EXPECTED_PHYSICAL_RESULT_HASH = 'ae6ce50aaa9543878588de4d118a30af4ebd200f68c1f3e1eafe04cf8f9553c7';
const EXPECTED_UNCHANGED_COUNT = 44;
const RECEIPT_SCHEMA = 'touch/presentation-source-successor/v1';
const RECEIPT_RELATIVE_PATH = 'tests/fixtures/touch-presentation-source-receipt.json';
const MIN_LEGACY_SEED_CENSUS = 5;
const MIN_LEGACY_SOURCE_INVENTORY_CENSUS = 69540;
const MIN_AUTHORING_SEED_CENSUS = 5;
const MIN_AUTHORING_INPUT_CENSUS = 64;

function sha256(data) {
  return crypto.createHash('sha256').update(data).digest('hex');
}

function validateManifestRow(row) {
  if (row === null || typeof row !== 'object' || Array.isArray(row)) {
    throw new Error('Manifest row must be an object.');
  }
  if (typeof row.path !== 'string' || row.path.length === 0) {
    throw new Error('Manifest row path must be a non-empty string.');
  }
  if (row.path.includes('..') || path.isAbsolute(row.path)) {
    throw new Error(`Manifest row path is unsafe: ${row.path}`);
  }
  if (typeof row.sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(row.sha256)) {
    throw new Error(`Manifest row sha256 must be 64 hex characters: ${row.path}`);
  }
  if (typeof row.byteLength !== 'number' || !Number.isInteger(row.byteLength) || row.byteLength < 0) {
    throw new Error(`Manifest row byteLength must be a non-negative integer: ${row.path}`);
  }
  return {
    path: row.path,
    sha256: row.sha256,
    byteLength: row.byteLength,
  };
}

function validateManifestRows(rows) {
  if (!Array.isArray(rows)) {
    throw new Error('Manifest rows must be an array.');
  }
  const seenPaths = new Set();
  const validated = [];
  for (const item of rows) {
    const row = validateManifestRow(item);
    if (seenPaths.has(row.path)) {
      throw new Error(`Duplicate manifest path: ${row.path}`);
    }
    seenPaths.add(row.path);
    validated.push(row);
  }
  return validated;
}

function validateCensusCount(value, minFloor, label) {
  if (typeof value !== 'number' || !Number.isInteger(value) || !Number.isFinite(value) || value < minFloor) {
    throw new Error(`Invalid census count for ${label}: expected integer >= ${minFloor}, got ${value}`);
  }
}

function assertPresentationDelta(beforeRows, currentManifest) {
  const beforeValidated = validateManifestRows(beforeRows);
  if (sha256(JSON.stringify(beforeValidated)) !== BASELINE_DIGEST) {
    throw new Error('Presentation predecessor must match the declared baseline.');
  }
  if (currentManifest === null || typeof currentManifest !== 'object' || Array.isArray(currentManifest)
      || typeof currentManifest.digest !== 'string' || !/^[0-9a-f]{64}$/.test(currentManifest.digest)) {
    throw new Error('Current manifest needs records and a SHA256 digest.');
  }
  const currentValidated = validateManifestRows(currentManifest.records);
  if (currentValidated.length !== EXPECTED_CURRENT_RECORD_COUNT
      || currentManifest.digest !== sha256(JSON.stringify(currentValidated))) {
    throw new Error('Current manifest count or digest does not match its records.');
  }

  const beforeMap = new Map(beforeValidated.map(r => [r.path, r]));
  const currentMap = new Map(currentValidated.map(r => [r.path, r]));

  const changed = [];
  for (const [p, curr] of currentMap.entries()) {
    if (beforeMap.has(p)) {
      const prev = beforeMap.get(p);
      if (curr.sha256 !== prev.sha256 || curr.byteLength !== prev.byteLength) {
        changed.push(p);
      }
    }
  }

  const added = [];
  for (const p of currentMap.keys()) {
    if (!beforeMap.has(p)) {
      added.push(p);
    }
  }

  const removed = [];
  for (const p of beforeMap.keys()) {
    if (!currentMap.has(p)) {
      removed.push(p);
    }
  }

  changed.sort();
  added.sort();
  removed.sort();

  const expectedChanged = [...EXACT_CHANGED_PATHS].sort();
  const expectedAdded = [...EXACT_ADDED_PATHS].sort();

  if (JSON.stringify(changed) !== JSON.stringify(expectedChanged)) {
    throw new Error(`Changed paths must match exactly: expected ${JSON.stringify(expectedChanged)}, got ${JSON.stringify(changed)}`);
  }

  if (JSON.stringify(added) !== JSON.stringify(expectedAdded)) {
    throw new Error(`Added paths must match exactly: expected ${JSON.stringify(expectedAdded)}, got ${JSON.stringify(added)}`);
  }

  if (removed.length !== 0) {
    throw new Error(`No files may be removed: found ${JSON.stringify(removed)}`);
  }

  for (const [p, prev] of beforeMap.entries()) {
    if (!expectedChanged.includes(p)) {
      const curr = currentMap.get(p);
      if (!curr) {
        throw new Error(`Unchanged file missing: ${p}`);
      }
      if (curr.sha256 !== prev.sha256 || curr.byteLength !== prev.byteLength) {
        throw new Error(`Unchanged file byte mismatch: ${p}`);
      }
    }
  }

  return {
    family: FAMILY,
    changedPaths: expectedChanged,
    addedPaths: expectedAdded,
    removedPaths: [],
    unchangedCount: beforeValidated.length - expectedChanged.length,
  };
}

function assertPresentationSourceBinding(boundRows, boundDigest, optionalReceiptForMutationTests) {
  if (typeof boundDigest !== 'string' || !/^[0-9a-f]{64}$/.test(boundDigest)) {
    throw new Error('Bound source manifest digest must be a 64 hex character string.');
  }
  const validatedBoundRows = validateManifestRows(boundRows);
  const computedBoundDigest = sha256(JSON.stringify(validatedBoundRows));
  if (computedBoundDigest !== boundDigest) {
    throw new Error(`Bound rows digest mismatch: expected ${boundDigest}, got ${computedBoundDigest}`);
  }

  const projectDir = path.resolve(__dirname, '..');
  const actualManifest = computeSourceManifest(projectDir);
  const actualRecords = validateManifestRows(actualManifest.records);
  const computedActualDigest = sha256(JSON.stringify(actualRecords));
  if (computedActualDigest !== actualManifest.digest) {
    throw new Error('Actual computed manifest digest mismatch.');
  }

  if (actualRecords.length !== EXPECTED_CURRENT_RECORD_COUNT) {
    throw new Error(`Actual manifest record count must be ${EXPECTED_CURRENT_RECORD_COUNT}, got ${actualRecords.length}`);
  }

  const nodeBindingPath = path.join(projectDir, 'src/data/node/city-snapshot-424242.binding.json');
  const browserBindingPath = path.join(projectDir, 'src/data/browser/city-snapshot-424242.binding.json');
  const nodeManifestPath = path.join(projectDir, 'src/data/node/source-manifest.json');
  const browserManifestPath = path.join(projectDir, 'src/data/browser/source-manifest.json');

  if (!fs.existsSync(nodeBindingPath) || !fs.existsSync(browserBindingPath)
      || !fs.existsSync(nodeManifestPath) || !fs.existsSync(browserManifestPath)) {
    throw new Error('Missing snapshot binding or source-manifest data files.');
  }

  const nodeBinding = JSON.parse(fs.readFileSync(nodeBindingPath, 'utf8'));
  const browserBinding = JSON.parse(fs.readFileSync(browserBindingPath, 'utf8'));
  const nodeManifest = JSON.parse(fs.readFileSync(nodeManifestPath, 'utf8'));
  const browserManifest = JSON.parse(fs.readFileSync(browserManifestPath, 'utf8'));

  if (nodeBinding.sourceManifestDigest !== actualManifest.digest) {
    throw new Error('Node snapshot binding does not match current source manifest digest.');
  }
  if (browserBinding.sourceManifestDigest !== actualManifest.digest) {
    throw new Error('Browser snapshot binding does not match current source manifest digest.');
  }
  if (nodeBinding.layoutSignature !== EXPECTED_LAYOUT_SIGNATURE || browserBinding.layoutSignature !== EXPECTED_LAYOUT_SIGNATURE) {
    throw new Error('Snapshot binding physical layout signature changed.');
  }
  if (nodeBinding.payloadHash !== EXPECTED_PAYLOAD_HASH || browserBinding.payloadHash !== EXPECTED_PAYLOAD_HASH) {
    throw new Error('Snapshot binding payload hash changed.');
  }

  const nodeManifestRows = validateManifestRows(nodeManifest);
  const browserManifestRows = validateManifestRows(browserManifest);
  if (sha256(JSON.stringify(nodeManifestRows)) !== actualManifest.digest) {
    throw new Error('Node source-manifest digest does not match actual manifest digest.');
  }
  if (sha256(JSON.stringify(browserManifestRows)) !== actualManifest.digest) {
    throw new Error('Browser source-manifest digest does not match actual manifest digest.');
  }

  if (boundDigest === actualManifest.digest) {
    if (JSON.stringify(validatedBoundRows) !== JSON.stringify(actualRecords)) {
      throw new Error('Fresh candidate bound rows do not match actual manifest records.');
    }
    return boundDigest;
  }

  if (boundDigest !== BASELINE_DIGEST) {
    throw new Error(`Predecessor bound digest ${boundDigest} does not match baseline ${BASELINE_DIGEST}`);
  }

  assertPresentationDelta(validatedBoundRows, actualManifest);

  let receipt;
  if (optionalReceiptForMutationTests !== undefined) {
    receipt = optionalReceiptForMutationTests;
  } else {
    const receiptFile = path.join(projectDir, RECEIPT_RELATIVE_PATH);
    if (!fs.existsSync(receiptFile)) {
      throw new Error(`Missing presentation source receipt: ${RECEIPT_RELATIVE_PATH}`);
    }
    receipt = JSON.parse(fs.readFileSync(receiptFile, 'utf8'));
  }

  if (receipt === null || typeof receipt !== 'object' || Array.isArray(receipt)) {
    throw new Error('Presentation source receipt must be an object.');
  }
  if (receipt.schema !== RECEIPT_SCHEMA) {
    throw new Error(`Receipt schema must be ${RECEIPT_SCHEMA}, got ${receipt.schema}`);
  }
  if (receipt.family !== FAMILY) {
    throw new Error(`Receipt family must be ${FAMILY}, got ${receipt.family}`);
  }
  if (receipt.priorDigest !== BASELINE_DIGEST) {
    throw new Error(`Receipt priorDigest must match baseline literal ${BASELINE_DIGEST}`);
  }
  if (receipt.priorDigest !== boundDigest) {
    throw new Error('Receipt priorDigest does not match boundDigest.');
  }
  if (receipt.priorDigest !== computedBoundDigest) {
    throw new Error('Receipt priorDigest does not match hash of bound rows.');
  }
  if (receipt.currentDigest !== actualManifest.digest) {
    throw new Error(`Receipt currentDigest must match actual manifest digest ${actualManifest.digest}`);
  }
  if (receipt.currentRecordCount !== EXPECTED_CURRENT_RECORD_COUNT) {
    throw new Error(`Receipt currentRecordCount must be ${EXPECTED_CURRENT_RECORD_COUNT}`);
  }
  if (receipt.currentRecordCount !== actualRecords.length) {
    throw new Error('Receipt currentRecordCount does not match actual records length.');
  }

  const receiptManifestRows = validateManifestRows(receipt.currentManifest);
  if (JSON.stringify(receiptManifestRows) !== JSON.stringify(actualRecords)) {
    throw new Error('Receipt currentManifest records do not match actual manifest records.');
  }
  if (sha256(JSON.stringify(receiptManifestRows)) !== actualManifest.digest) {
    throw new Error('Receipt currentManifest digest does not match actual manifest digest.');
  }

  const declaration = receipt.declaration;
  if (declaration === null || typeof declaration !== 'object' || Array.isArray(declaration)) {
    throw new Error('Receipt declaration must be an object.');
  }
  if (declaration.family !== FAMILY) {
    throw new Error(`Receipt declaration family must be ${FAMILY}`);
  }
  const declChanged = [...(declaration.changedPaths ?? [])].sort();
  const declAdded = [...(declaration.addedPaths ?? [])].sort();
  const declRemoved = [...(declaration.removedPaths ?? [])];
  if (JSON.stringify(declChanged) !== JSON.stringify([...EXACT_CHANGED_PATHS].sort())) {
    throw new Error('Receipt declaration changedPaths does not match exact changed paths.');
  }
  if (JSON.stringify(declAdded) !== JSON.stringify([...EXACT_ADDED_PATHS].sort())) {
    throw new Error('Receipt declaration addedPaths does not match exact added paths.');
  }
  if (declRemoved.length !== 0) {
    throw new Error('Receipt declaration removedPaths must be empty.');
  }
  if (typeof declaration.unchangedCount !== 'number' || declaration.unchangedCount !== EXPECTED_UNCHANGED_COUNT) {
    throw new Error(`Receipt declaration unchangedCount must be ${EXPECTED_UNCHANGED_COUNT}`);
  }

  const verification = receipt.verification;
  if (verification === null || typeof verification !== 'object' || Array.isArray(verification)) {
    throw new Error('Receipt verification must be an object.');
  }
  if (verification.freshProcesses !== 2) {
    throw new Error('Receipt verification freshProcesses must be 2.');
  }
  if (verification.equalBytes !== true || verification.equalValues !== true) {
    throw new Error('Receipt verification equalBytes and equalValues must be true.');
  }
  if (typeof verification.resultSha256 !== 'string' || !/^[0-9a-f]{64}$/.test(verification.resultSha256)) {
    throw new Error('Receipt verification resultSha256 must be 64 hex characters.');
  }
  if (verification.physicalLayoutSignature !== EXPECTED_LAYOUT_SIGNATURE) {
    throw new Error('Receipt verification physicalLayoutSignature mismatch.');
  }

  validateCensusCount(verification.legacySeedCount, MIN_LEGACY_SEED_CENSUS, 'verification.legacySeedCount');
  validateCensusCount(verification.legacySourceCount, MIN_LEGACY_SOURCE_INVENTORY_CENSUS, 'verification.legacySourceCount');
  validateCensusCount(verification.authoringSeedCount, MIN_AUTHORING_SEED_CENSUS, 'verification.authoringSeedCount');
  validateCensusCount(verification.authoringInputCount, MIN_AUTHORING_INPUT_CENSUS, 'verification.authoringInputCount');

  if (!Array.isArray(verification.processResults) || verification.processResults.length !== 2) {
    throw new Error('Receipt verification processResults must have length 2.');
  }
  if (JSON.stringify(verification.processResults[0]) !== JSON.stringify(verification.processResults[1])) {
    throw new Error('Receipt verification processResults outputs must be exactly equal.');
  }

  const p0 = verification.processResults[0];
  if (p0 === null || typeof p0 !== 'object' || Array.isArray(p0)) {
    throw new Error('Process result 0 must be an object.');
  }

  validateCensusCount(p0.legacySeedCount, MIN_LEGACY_SEED_CENSUS, 'processResults[0].legacySeedCount');
  validateCensusCount(p0.legacySourceCount, MIN_LEGACY_SOURCE_INVENTORY_CENSUS, 'processResults[0].legacySourceCount');
  validateCensusCount(p0.authoringSeedCount, MIN_AUTHORING_SEED_CENSUS, 'processResults[0].authoringSeedCount');
  validateCensusCount(p0.authoringInputCount, MIN_AUTHORING_INPUT_CENSUS, 'processResults[0].authoringInputCount');

  if (p0.layoutSignature !== EXPECTED_LAYOUT_SIGNATURE) {
    throw new Error('Process result layoutSignature mismatch.');
  }

  if (verification.legacySeedCount !== p0.legacySeedCount) {
    throw new Error('Summary legacySeedCount does not match process result.');
  }
  if (verification.legacySourceCount !== p0.legacySourceCount) {
    throw new Error('Summary legacySourceCount does not match process result.');
  }
  if (verification.authoringSeedCount !== p0.authoringSeedCount) {
    throw new Error('Summary authoringSeedCount does not match process result.');
  }
  if (verification.authoringInputCount !== p0.authoringInputCount) {
    throw new Error('Summary authoringInputCount does not match process result.');
  }
  if (verification.physicalLayoutSignature !== p0.layoutSignature) {
    throw new Error('Summary physicalLayoutSignature does not match process result.');
  }

  const p1 = verification.processResults[1];
  if (p1 === null || typeof p1 !== 'object' || Array.isArray(p1)) {
    throw new Error('Process result 1 must be an object.');
  }
  validateCensusCount(p1.legacySeedCount, MIN_LEGACY_SEED_CENSUS, 'processResults[1].legacySeedCount');
  validateCensusCount(p1.legacySourceCount, MIN_LEGACY_SOURCE_INVENTORY_CENSUS, 'processResults[1].legacySourceCount');
  validateCensusCount(p1.authoringSeedCount, MIN_AUTHORING_SEED_CENSUS, 'processResults[1].authoringSeedCount');
  validateCensusCount(p1.authoringInputCount, MIN_AUTHORING_INPUT_CENSUS, 'processResults[1].authoringInputCount');

  const expectedResultSha = sha256(JSON.stringify(p0));
  if (verification.resultSha256 !== expectedResultSha) {
    throw new Error('Receipt verification resultSha256 does not match processResults[0] hash.');
  }
  if (expectedResultSha !== EXPECTED_PHYSICAL_RESULT_HASH) {
    throw new Error('Fresh physical results differ from the historical source receipt.');
  }

  for (const row of actualRecords) {
    const fullPath = path.join(projectDir, row.path);
    if (!fs.existsSync(fullPath)) {
      throw new Error(`Current source file missing from disk: ${row.path}`);
    }
    const diskContent = fs.readFileSync(fullPath);
    if (diskContent.byteLength !== row.byteLength) {
      throw new Error(`Disk byteLength mismatch for ${row.path}: expected ${row.byteLength}, got ${diskContent.byteLength}`);
    }
    if (sha256(diskContent) !== row.sha256) {
      throw new Error(`Disk sha256 mismatch for ${row.path}: expected ${row.sha256}, got ${sha256(diskContent)}`);
    }
  }

  return boundDigest;
}

module.exports = {
  FAMILY,
  BASELINE_DIGEST,
  EXACT_CHANGED_PATHS,
  EXACT_ADDED_PATHS,
  EXPECTED_CURRENT_RECORD_COUNT,
  EXPECTED_LAYOUT_SIGNATURE,
  EXPECTED_PAYLOAD_HASH,
  EXPECTED_UNCHANGED_COUNT,
  RECEIPT_SCHEMA,
  RECEIPT_RELATIVE_PATH,
  MIN_LEGACY_SEED_CENSUS,
  MIN_LEGACY_SOURCE_INVENTORY_CENSUS,
  MIN_AUTHORING_SEED_CENSUS,
  MIN_AUTHORING_INPUT_CENSUS,
  validateManifestRow,
  validateManifestRows,
  assertPresentationDelta,
  assertPresentationSourceBinding,
};
