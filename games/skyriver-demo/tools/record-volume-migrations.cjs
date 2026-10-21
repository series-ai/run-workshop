#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');
const { computeSourceManifest } = require('./generate-city-snapshot.cjs');

const PROJECT = path.resolve(__dirname, '..');
const EXPECTED_LAYOUT_SIGNATURE = '8eb64309695b5d05339f1446ef08665d6b41b50eb60f6c9ed7c330d015230333';
const EXPECTED_STAGE_SOURCE_PATHS = [
  'src/render/cameraRig.ts',
  'src/sim/bounds.ts',
  'src/sim/module-manifest.ts',
  'src/world/flightBounds.ts',
];
const CONTROL_CONTACT_S2_DIGEST = '082e4a7ebf811434ba13f9a95d5f9659e726df1572dfd78c1c988968fdfe1d14';
const CONTROL_CONTACT_CHANGED_PATHS = [
  'src/main.ts',
  'src/sim/module-manifest.ts',
  'src/sim/systemsCore.ts',
];
const CONTROL_CONTACT_ADDED_PATHS = ['src/controls.ts'];
const T4_STAGE = 'open-city-t4-traffic-webs';
const T4_SOURCE_PATHS = new Set([
  'src/main.ts', 'src/render/traffic.ts', 'src/render/trafficStreams.ts',
  'src/render/trafficTypes.ts', 'src/render/trafficBlockClearance.ts', 'src/render/trafficWebs.ts',
]);
const T4_CONTROLS_INTEGRATION_DIGEST = '86a5fb3a8278c1cbdc90ec3bf55d170f7b74ca568a20690553147742fa3a57b0';
const T4_CONTROLS_INTEGRATION_PATHS = [
  'src/controls.ts',
  'src/main.ts',
  'src/sim/identity.ts',
  'src/sim/input.ts',
  'src/sim/module-manifest.ts',
  'src/sim/session.ts',
  'src/sim/systemsCore.ts',
  'src/ui/hud.ts',
];
const CONTROLS_V2_PRIOR_DIGEST = '0ccc4a59c53bc43100602fb44807fe8de8f61a609a04391f7c362a899beceef0';
const CONTROLS_V2_CHANGED_PATHS = ['src/controls.ts', 'src/main.ts', 'src/ui/hud.ts'];
const CONTROLS_V2_ADDED_PATHS = ['src/render/mouseFlight.ts'];
const MIN_LEGACY_SEED_CENSUS = 5;
const MIN_LEGACY_SOURCE_INVENTORY_CENSUS = 69540;
const MIN_AUTHORING_SEED_CENSUS = 5;
const MIN_AUTHORING_INPUT_CENSUS = 64;
const LEGACY_FILE = 'r36-d3-legacy-input-migration.json';
const AUTHORING_FILE = 'r36-d3-authoring-input-migration.json';
const RETAINED_FILE = 'r36-retained-c6-d3-migration.json';
const sha256 = value => crypto.createHash('sha256').update(value).digest('hex');
const fixturePath = name => path.join(PROJECT, 'tests/fixtures', name);
const readJson = file => JSON.parse(fs.readFileSync(file, 'utf8'));
const writeJson = (file, value) => fs.writeFileSync(file, JSON.stringify(value, null, 2) + '\n');
const clone = value => JSON.parse(JSON.stringify(value));
const proofExcludedHash = (value, proofKey) => {
  const copy = clone(value);
  delete copy[proofKey];
  return sha256(JSON.stringify(copy, null, 2) + '\n');
};

function validateContinuityPaths(paths, { added, removed, changedSorted }) {
  if (added.length !== 0 || removed.length !== 0
    || (changedSorted.length !== 0 && JSON.stringify(changedSorted) !== JSON.stringify([...paths].sort()))) {
    throw Error('Continuity source rebinding needs the exact declared source paths.');
  }
  return changedSorted;
}

function createContinuityEntry(stage, previous, paths) {
  const sortedPaths = [...paths].sort();
  return {
    scope: 'stage',
    stage,
    previous,
    paths: sortedPaths,
    matches: ({ stage: currentStage }) => currentStage === stage,
    validate: context => validateContinuityPaths(sortedPaths, context),
  };
}

function validateOrdinaryPaths({ added, removed, changedSorted }) {
  if (added.length !== 0 || removed.length !== 0) {
    throw Error('Source rebinding saw undeclared source manifest additions or removals.');
  }
  return changedSorted;
}

const DECLARED_DELTA_REGISTRY = {
  'off-corridor-flow': {
    ...createContinuityEntry('off-corridor-flow', 'controls-v2-rain-integration',
      ['src/render/traffic.ts', 'src/render/trafficAppearanceModel.ts', 'src/render/trafficWebs.ts']),
    priorDigest: '6b50ffcb621b29cbdc6c743d66f19e453c5ec307fdc28b0cc9c88aa253ad88d8',
  },
  't4-controls': {
    scope: 'delta',
    stage: T4_STAGE,
    priorDigest: T4_CONTROLS_INTEGRATION_DIGEST,
    paths: T4_CONTROLS_INTEGRATION_PATHS,
    matches: ({ changedSorted }) => JSON.stringify(changedSorted) === JSON.stringify(T4_CONTROLS_INTEGRATION_PATHS),
    validate: ({ stage, priorReceipt, added, removed, changedSorted }) => {
      if (stage !== T4_STAGE
        || priorReceipt?.stage !== stage
        || priorReceipt?.currentManifestDigest !== T4_CONTROLS_INTEGRATION_DIGEST
        || added.length !== 0
        || removed.length !== 0) {
        throw Error('T4 controls integration permits only the declared controls sources.');
      }
      return changedSorted;
    },
  },
  'city-lighting-continuity': createContinuityEntry(
    'city-lighting-continuity',
    T4_STAGE,
    ['src/render/atmosphere.ts', 'src/render/city.ts'],
  ),
  'world-rain-continuity': createContinuityEntry(
    'world-rain-continuity',
    'city-lighting-continuity',
    ['src/render/atmosphere.ts', 'src/render/city.ts', 'src/render/scene.ts', 'src/render/volumeFog.ts'],
  ),
  'world-facade-selection': createContinuityEntry(
    'world-facade-selection',
    'world-rain-continuity',
    ['src/render/city.ts'],
  ),
  'facade-work-budget': createContinuityEntry(
    'facade-work-budget',
    'world-facade-selection',
    ['src/render/city.ts'],
  ),
  'open-city-t4-traffic-webs': {
    scope: 'stage',
    stage: T4_STAGE,
    previous: 'open-city-t3-s2',
    paths: [...T4_SOURCE_PATHS].sort(),
    matches: ({ stage }) => stage === T4_STAGE,
    validate: ({ added, removed, changedSorted }) => {
      if (removed.length !== 0 || added.some(name => name !== 'src/render/trafficWebs.ts')
        || changedSorted.some(name => !T4_SOURCE_PATHS.has(name))) {
        throw Error('T4 source rebinding permits only the declared traffic sources.');
      }
      return [...changedSorted, ...added].sort();
    },
  },
  'open-city-t3-s2-control-contact': {
    scope: 'delta',
    stage: 'open-city-t3-s2',
    priorDigest: CONTROL_CONTACT_S2_DIGEST,
    changedPaths: CONTROL_CONTACT_CHANGED_PATHS,
    addedPaths: CONTROL_CONTACT_ADDED_PATHS,
    paths: [...CONTROL_CONTACT_CHANGED_PATHS, ...CONTROL_CONTACT_ADDED_PATHS].sort(),
    matches: ({ stage, added, removed, changedSorted }) => stage === 'open-city-t3-s2'
      && removed.length === 0
      && JSON.stringify(added.slice().sort()) === JSON.stringify(CONTROL_CONTACT_ADDED_PATHS)
      && JSON.stringify(changedSorted) === JSON.stringify(CONTROL_CONTACT_CHANGED_PATHS),
    validate: ({ stage, priorReceipt, added, removed, changedSorted }) => {
      const isControlContactIntegration = stage === 'open-city-t3-s2'
        && priorReceipt?.stage === stage
        && priorReceipt?.currentManifestDigest === CONTROL_CONTACT_S2_DIGEST
        && removed.length === 0
        && JSON.stringify(added.slice().sort()) === JSON.stringify(CONTROL_CONTACT_ADDED_PATHS)
        && JSON.stringify(changedSorted) === JSON.stringify(CONTROL_CONTACT_CHANGED_PATHS);
      if (!isControlContactIntegration) {
        throw Error('Source rebinding saw undeclared source manifest additions or removals.');
      }
      return [...changedSorted, ...added].sort();
    },
  },
  'open-city-t3-s1': {
    scope: 'stage',
    stage: 'open-city-t3-s1',
    paths: [...EXPECTED_STAGE_SOURCE_PATHS].sort(),
    matches: ({ stage }) => stage === 'open-city-t3-s1',
    validate: ({ added, removed, changedSorted }) => {
      if (added.length !== 0 || removed.length !== 0) {
        throw Error('Source rebinding saw undeclared source manifest additions or removals.');
      }
      if (changedSorted.length !== 0
        && JSON.stringify(changedSorted) !== JSON.stringify([...EXPECTED_STAGE_SOURCE_PATHS].sort())) {
        throw Error('S1 source rebinding did not match its four declared source inputs.');
      }
      return changedSorted;
    },
  },
  'open-city-t3-s2': {
    scope: 'stage',
    stage: 'open-city-t3-s2',
    matches: ({ stage }) => stage === 'open-city-t3-s2',
    validate: validateOrdinaryPaths,
  },
  'open-city-t3-s3': {
    scope: 'stage',
    stage: 'open-city-t3-s3',
    matches: ({ stage }) => stage === 'open-city-t3-s3',
    validate: validateOrdinaryPaths,
  },
  'controls-v2': {
    scope: 'delta', stage: T4_STAGE, priorDigest: CONTROLS_V2_PRIOR_DIGEST,
    changedPaths: CONTROLS_V2_CHANGED_PATHS, addedPaths: CONTROLS_V2_ADDED_PATHS,
    paths: [...CONTROLS_V2_CHANGED_PATHS, ...CONTROLS_V2_ADDED_PATHS].sort(),
    matches: ({ stage, changedSorted }) => stage === T4_STAGE
      && JSON.stringify(changedSorted) === JSON.stringify(CONTROLS_V2_CHANGED_PATHS),
    validate: ({ stage, priorReceipt, added, removed, changedSorted }) => {
      if (stage !== T4_STAGE || priorReceipt?.stage !== stage
        || priorReceipt.currentManifestDigest !== CONTROLS_V2_PRIOR_DIGEST
        || removed.length !== 0
        || JSON.stringify(added.slice().sort()) !== JSON.stringify(CONTROLS_V2_ADDED_PATHS)) {
        throw Error('Controls V2 permits only its declared presentation sources.');
      }
      return [...changedSorted, ...added].sort();
    },
  },
  'controls-v2-rain-integration': {
    ...createContinuityEntry('controls-v2-rain-integration', T4_STAGE,
      ['src/render/atmosphere.ts', 'src/render/city.ts', 'src/render/scene.ts', 'src/render/volumeFog.ts']),
    priorDigest: '3c418b4f82e3290e9a3e6a2340a2c315fd4fbb21da154ad0d6960c16a4d4bb53',
  },
  'altitude-fog-continuity': createContinuityEntry(
    'altitude-fog-continuity',
    'controls-v2-rain-integration',
    ['src/render/volumeFog.ts'],
  ),
  'controller-flight': {
    scope: 'delta',
    stage: 'world-rain-continuity',
    priorDigest: '79d90ef4026c50d07d23736bb95ecbc275d0cc553663e54150bfd33ff42495a0',
    changedPaths: ['src/controls.ts', 'src/main.ts', 'src/ui/hud.ts'],
    addedPaths: ['src/controller.ts'],
    paths: ['src/controller.ts', 'src/controls.ts', 'src/main.ts', 'src/ui/hud.ts'],
    matches: ({ stage, added, removed, changedSorted }) => stage === 'world-rain-continuity'
      && removed.length === 0
      && JSON.stringify(added) === JSON.stringify(['src/controller.ts'])
      && JSON.stringify(changedSorted) === JSON.stringify(['src/controls.ts', 'src/main.ts', 'src/ui/hud.ts']),
    validate(context) {
      if (!this.matches(context)
        || context.priorReceipt?.stage !== this.stage
        || context.priorReceipt?.currentManifestDigest !== this.priorDigest) {
        throw Error('Controller flight needs the exact declared presentation source delta.');
      }
      return [...this.paths];
    },
  },
  'controller-rain-integration': {
    scope: 'stage',
    stage: 'controller-rain-integration',
    previous: 'controls-v2-rain-integration',
    priorDigest: '6b50ffcb621b29cbdc6c743d66f19e453c5ec307fdc28b0cc9c88aa253ad88d8',
    changedPaths: ['src/controls.ts', 'src/main.ts', 'src/ui/hud.ts'],
    addedPaths: ['src/controller.ts'],
    paths: ['src/controller.ts', 'src/controls.ts', 'src/main.ts', 'src/ui/hud.ts'],
    matches: ({ stage }) => stage === 'controller-rain-integration',
    validate({ added, removed, changedSorted }) {
      if (added.length === 0 && removed.length === 0 && changedSorted.length === 0) return [];
      if (removed.length !== 0
        || JSON.stringify(added) !== JSON.stringify(this.addedPaths)
        || JSON.stringify(changedSorted) !== JSON.stringify(this.changedPaths)) {
        throw Error('Controller integration needs the exact declared presentation source delta.');
      }
      return [...this.paths];
    },
  },
};

function parseStage(argv) {
  if (argv.length !== 1 || (!/^open-city-t3-s[123]$/.test(argv[0] || '') && argv[0] !== T4_STAGE
    && !DECLARED_DELTA_REGISTRY[argv[0]]?.previous)) {
    throw Error('Use a declared volume or continuity stage.');
  }
  return argv[0];
}

function assertSnapshotBinding(manifest) {
  const node = readJson(path.join(PROJECT, 'src/data/node/city-snapshot-424242.binding.json'));
  const browser = readJson(path.join(PROJECT, 'src/data/browser/city-snapshot-424242.binding.json'));
  if (node.sourceManifestDigest !== manifest.digest || browser.sourceManifestDigest !== manifest.digest) {
    throw Error('Both regenerated snapshots must bind the current source manifest.');
  }
  if (node.layoutSignature !== browser.layoutSignature || node.layoutSignature !== EXPECTED_LAYOUT_SIGNATURE) {
    throw Error('The canonical physical layout signature changed.');
  }
  return { node, browser };
}

function assertSourceDelta(previousRows, manifest, priorReceipt, stage) {
  const previous = new Map(previousRows.map(row => [row.path, row]));
  const current = new Map(manifest.records.map(row => [row.path, row]));
  const changed = [...current.keys()].filter(key => previous.has(key)
    && JSON.stringify(current.get(key)) !== JSON.stringify(previous.get(key)));
  const added = [...current.keys()].filter(key => !previous.has(key));
  const removed = [...previous.keys()].filter(key => !current.has(key));
  const changedSorted = changed.sort();
  const context = { stage, manifest, priorReceipt, changed, added, removed, changedSorted };
  const entries = Object.values(DECLARED_DELTA_REGISTRY);
  const entry = entries.find(candidate => candidate.scope === 'delta' && candidate.matches(context))
    || entries.find(candidate => candidate.scope === 'stage' && candidate.matches(context));
  if (!entry) {
    if (added.length || removed.length) {
      throw Error('Source rebinding saw undeclared source manifest additions or removals.');
    }
    throw Error('Use a declared volume or continuity stage.');
  }
  if (entry.scope === 'stage' && entry.priorDigest && changedSorted.length !== 0
    && (priorReceipt?.stage !== entry.previous || priorReceipt?.currentManifestDigest !== entry.priorDigest)) {
    throw Error('The integration needs its declared prior source receipt.');
  }
  const validatedPaths = entry.validate(context);
  if (validatedPaths.length === 0) {
    if (!priorReceipt || priorReceipt.stage !== stage || priorReceipt.currentManifestDigest !== manifest.digest
      || !Array.isArray(priorReceipt.sourceReboundPaths)) {
      throw Error('No new source changes exist and no matching source-rebind receipt proves an idempotent run.');
    }
    return { paths: priorReceipt.sourceReboundPaths, isRepeat: true, priorReceipt };
  }
  return { paths: validatedPaths, isRepeat: false, priorReceipt };
}


function assertObserver(source, observer, label) {
  const count = source.split(observer.anchor).length - 1;
  if (count !== 1 || observer.anchorOccurrences !== 1) throw Error(label + ' source observer anchor is not unique.');
  if (sha256(Buffer.from(source)) !== observer.sourceSha256) throw Error(label + ' observer source hash is stale.');
  if (observer.anchorSha256 && sha256(observer.anchor) !== observer.anchorSha256) throw Error(label + ' observer anchor hash is stale.');
}

// Three receipts prove each stage.
function assertStageLineage({ stage, manifestDigest, legacyDigest, authoringDigest, retainedDigest, receipts }) {
  const stageNumber = Number(/^open-city-t3-s([123])$/.exec(stage)?.[1]);
  const continuity = DECLARED_DELTA_REGISTRY[stage]?.previous ? DECLARED_DELTA_REGISTRY[stage] : null;
  if (!stageNumber && stage !== T4_STAGE && !continuity) throw Error('Invalid volume stage.');
  if (legacyDigest !== authoringDigest) throw Error('The D3 source fixtures have different manifests.');
  if (stageNumber === 1 && legacyDigest === '5b4aa47159a0f6d7a5b6330b0e51e17fdff3d0faf90d112de9b9e89d8d19c039') return;
  if (legacyDigest !== retainedDigest || receipts.length !== 3 || receipts.some(receipt => !receipt)) {
    throw Error('Three equal R36 source receipts are required.');
  }
  const previousStage = continuity?.previous ?? (stage === T4_STAGE ? 'open-city-t3-s2' : `open-city-t3-s${stageNumber - 1}`);
  const receiptStage = receipts[0].stage;
  if (receiptStage !== stage && receiptStage !== previousStage) throw Error('The volume stage skips its predecessor.');
  if (receipts.some(receipt => receipt.stage !== receiptStage || receipt.currentManifestDigest !== legacyDigest)) {
    throw Error('The three R36 receipts do not match the prior source stage.');
  }
  if (receipts.some(receipt => receipt.schema !== 'r36/t3-source-rebinding/v1'
    || receipt.verification?.freshProcesses !== 2 || receipt.verification.equalBytes !== true
    || receipt.verification.equalValues !== true
    || receipt.verification.physicalLayoutSignature !== EXPECTED_LAYOUT_SIGNATURE)) {
    throw Error('Each prior R36 receipt needs two equal physical source checks.');
  }
  if (manifestDigest === legacyDigest && receiptStage !== stage) throw Error('The next volume stage needs a source change.');
}

function rebindAuthoringVerifier(contents, digest, observerSha) {
  if (!/^[0-9a-f]{64}$/.test(digest)) throw Error('Invalid authoring source digest.');
  const pattern = /const D3_SOURCE_DIGEST = '[0-9a-f]{64}';/g;
  if ((contents.match(pattern) || []).length !== 1) throw Error('The authoring verifier needs one source digest.');
  let rebound = contents.replace(pattern, `const D3_SOURCE_DIGEST = '${digest}';`);
  if (observerSha !== undefined) {
    if (!/^[0-9a-f]{64}$/.test(observerSha)) throw Error('Invalid authoring observer sha.');
    const obsPattern = /observer\.sourceSha256 !== '[0-9a-f]{64}'/g;
    if ((rebound.match(obsPattern) || []).length === 1) {
      rebound = rebound.replace(obsPattern, `observer.sourceSha256 !== '${observerSha}'`);
    }
  }
  return rebound;
}

function candidateFixtures(manifest, stage, changedPaths) {
  const legacy = readJson(fixturePath(LEGACY_FILE));
  const authoring = readJson(fixturePath(AUTHORING_FILE));
  const retained = readJson(fixturePath(RETAINED_FILE));
  if (sha256(JSON.stringify(legacy.boundSourceFiles)) !== legacy.boundSourceManifestDigest
    || sha256(JSON.stringify(authoring.boundSourceFiles)) !== authoring.boundSourceManifestDigest) {
    throw Error('An existing D3 source manifest is invalid.');
  }
  if (proofExcludedHash(legacy, 'freshCaptureProof') !== legacy.freshCaptureProof.canonicalFixtureSha256) {
    throw Error('The historical legacy fixture checksum does not match its captured bytes.');
  }
  if (proofExcludedHash(authoring, 'freshCaptureProof') !== authoring.freshCaptureProof.captureSha256) {
    throw Error('The historical authoring fixture checksum does not match its captured bytes.');
  }

  const historicalLegacyEnvelopeSha256 = legacy.freshCaptureProof.historicalCanonicalFixtureSha256
    || legacy.freshCaptureProof.canonicalFixtureSha256;
  const historicalAuthoringEnvelopeSha256 = authoring.freshCaptureProof.historicalCaptureSha256
    || authoring.freshCaptureProof.captureSha256;
  const priorD3Digest = legacy.boundSourceManifestDigest;
  const previousRetainedDigest = retained.boundSourceManifestDigest;
  assertStageLineage({ stage, manifestDigest: manifest.digest, legacyDigest: priorD3Digest,
    authoringDigest: authoring.boundSourceManifestDigest, retainedDigest: previousRetainedDigest,
    receipts: [legacy.freshCaptureProof.sourceRebindingReceipt,
      authoring.freshCaptureProof.sourceRebindingReceipt, retained.sourceRebindingReceipt] });

  const sourceBytes = new Map(manifest.records.map(row => [row.path, fs.readFileSync(path.join(PROJECT, row.path))]));
  const cityGeometry = sourceBytes.get('src/world/cityGeometry.ts')?.toString('utf8');
  if (!cityGeometry) throw Error('Current cityGeometry.ts is missing from the source manifest.');
  assertObserver(cityGeometry, legacy.observer, 'Legacy');
  assertObserver(cityGeometry, authoring.observer, 'Authoring');
  const cityGeometrySha = manifest.records.find(row => row.path === 'src/world/cityGeometry.ts').sha256;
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

  const paths = changedPaths.paths;
  const sourceRebindCount = changedPaths.isRepeat ? changedPaths.priorReceipt.sourceRebindCount : paths.length;
  const receipt = {
    schema: 'r36/t3-source-rebinding/v1',
    stage,
    priorD3ManifestDigest: changedPaths.isRepeat ? changedPaths.priorReceipt.priorD3ManifestDigest : priorD3Digest,
    priorRetainedManifestDigest: changedPaths.isRepeat ? changedPaths.priorReceipt.priorRetainedManifestDigest : previousRetainedDigest,
    currentManifestDigest: manifest.digest,
    sourceRebindCount,
    sourceManifestRecordCount: manifest.records.length,
    sourceReboundPaths: clone(paths),
    idempotentRepeat: changedPaths.isRepeat,
    historicalCaptureProofRetained: true,
    verification: null,
    captureStatus: 'Metadata-only source rebind. No browser or GPU capture was made.',
  };
  return { legacy, authoring, retained, receipt, historicalLegacyEnvelopeSha256, historicalAuthoringEnvelopeSha256 };
}

async function verificationBundle(candidates, expectedSignature = EXPECTED_LAYOUT_SIGNATURE) {
  const esbuild = require(path.join(PROJECT, 'node_modules/esbuild'));
  const entry = `
    import { createHash } from 'node:crypto';
    import { deriveCityLayout } from './src/sim/derive.ts';
    import { presentCityLayout } from './src/render/presentationLayout.ts';
    import { deriveCityMasses, deriveLegacyTrimReconciliation, deriveTowerProfiles } from './src/world/cityGeometry.ts';
    import { cityLayoutAuthoritySignature } from './src/render/citySnapshotCodec.ts';
    import { legacyD3Input } from './tests/support/legacyInputMigration.ts';
    import { readD3AuthoringInput } from './tests/support/towerCrownCarve.ts';
    import authoringFixture from './tests/fixtures/r36-d3-authoring-input-migration.json';
    import legacyFixture from './tests/fixtures/r36-d3-legacy-input-migration.json';
    import censusFixture from './tests/fixtures/r41-d3-source-input-migration.json';
    const hash = value => createHash('sha256').update(value).digest('hex');
    const layoutSignature = cityLayoutAuthoritySignature(presentCityLayout(deriveCityLayout(424242)));
    if (layoutSignature !== '${expectedSignature}') throw new Error('PHYSICAL_LAYOUT_SIGNATURE_CHANGED');
    const censusTowers = presentCityLayout(deriveCityLayout(censusFixture.seed)).towers;
    if (censusTowers.length !== 211 || censusFixture.rows.length !== 211) throw new Error('CENSUS_POPULATION_CHANGED');
    const censusFields = ['x', 'z', 'width', 'depth', 'height', 'tint'];
    for (const row of censusFixture.rows) {
      const tower = censusTowers[row.towerIndex];
      if (!tower || censusFields.some(field => tower[field] !== row.newNode[field])) throw new Error('CENSUS_PINNED_INPUT_CHANGED:' + row.id);
    }
    const legacyRows = [];
    for (const row of legacyFixture.seeds) {
      const layout = presentCityLayout(deriveCityLayout(row.seed));
      const migration = legacyD3Input(row.seed);
      const actual = deriveLegacyTrimReconciliation(layout).sourceInventory;
      migration.assertCurrentSources(actual);
      legacyRows.push({ seed: row.seed, sourceCount: actual.length, sourceInventorySha256: hash(JSON.stringify(actual)), oldInputSha256: row.historicalInput.sha256, beforeInputSha256: row.beforeR36Input.sha256 });
    }
    const authoringRows = [];
    for (const row of authoringFixture.rows) {
      const layout = presentCityLayout(deriveCityLayout(row.seed));
      const masses = deriveCityMasses(layout);
      const profiles = deriveTowerProfiles(layout);
      const eligibleProfiles = profiles.filter(item => item.eligibility.kind === 'eligible');
      if (eligibleProfiles.length !== row.authoringCount) throw new Error('AUTHORING_PROFILE_CENSUS:' + row.seed);
      for (const tower of row.towers) {
        const profile = profiles.find(item => item.towerIndex === tower.towerIndex);
        if (!profile || profile.eligibility.kind !== 'eligible' || !('stages' in profile)) throw new Error('AUTHORING_PROFILE_MISSING:' + row.seed + ':' + tower.towerIndex);
        const input = readD3AuthoringInput(row.seed, tower.towerIndex);
        if (!input || JSON.stringify(input) !== JSON.stringify(tower.input)) throw new Error('AUTHORING_INPUT_CHANGED:' + row.seed + ':' + tower.towerIndex);
        const sourceTower = layout.towers[tower.towerIndex];
        if (!sourceTower || profile.towerKey !== tower.towerKey || profile.materialOwner !== input.owner || sourceTower.z !== input.anchorV) {
          throw new Error('AUTHORING_PROFILE_BINDING_CHANGED:' + JSON.stringify({ seed: row.seed, towerIndex: tower.towerIndex,
            expectedKey: tower.towerKey, actualKey: profile.towerKey, expectedOwner: input.owner, actualOwner: profile.materialOwner,
            expectedAnchor: input.anchorV, actualAnchor: sourceTower?.z }));
        }
        const actualStageMembers = profile.stages.map(stage => stage.massIndices.filter(index => masses[index].supportRole !== 'yaw-roof-cap').length);
        if (actualStageMembers.some(count => count < 1)) throw new Error('AUTHORING_PROFILE_STAGE_MISSING:' + row.seed + ':' + tower.towerIndex);
        authoringRows.push({ seed: row.seed, towerIndex: tower.towerIndex, inputSha256: hash(JSON.stringify(input)),
          profileBindingSha256: hash(JSON.stringify({ towerKey: profile.towerKey, owner: profile.materialOwner, anchorV: sourceTower.z, actualStageMembers })),
          inputStageCount: input.stages.length, profileStageCount: profile.stages.length });
      }
    }
    const output = { layoutSignature, legacySeedCount: legacyRows.length, legacySourceCount: legacyRows.reduce((sum, row) => sum + row.sourceCount, 0), legacyRows,
      authoringSeedCount: authoringFixture.rows.length, authoringInputCount: authoringRows.length, authoringRows };
    console.log(JSON.stringify(output));
  `;
  const currentDigest = candidates.legacy.boundSourceManifestDigest;
  const plugin = {
    name: 'r36-source-rebind-candidate',
    setup(build) {
      build.onLoad({ filter: /r36-d3-legacy-input-migration\.json$/ }, () => ({ contents: JSON.stringify(candidates.legacy), loader: 'json' }));
      build.onLoad({ filter: /r36-d3-authoring-input-migration\.json$/ }, () => ({ contents: JSON.stringify(candidates.authoring), loader: 'json' }));
      build.onLoad({ filter: /towerCrownCarve\.ts$/ }, args => {
        const contents = fs.readFileSync(args.path, 'utf8');
        const next = rebindAuthoringVerifier(contents, currentDigest, candidates.authoring.observer.sourceSha256);
        return { contents: next, loader: 'ts', resolveDir: path.dirname(args.path) };
      });
    },
  };
  const result = await esbuild.build({
    stdin: { contents: entry, resolveDir: PROJECT, sourcefile: 'tools/record-volume-migrations-verify.ts', loader: 'ts' },
    bundle: true, packages: 'external', platform: 'node', format: 'esm', target: 'node20', write: false, logLevel: 'silent', plugins: [plugin],
  });
  return result.outputFiles[0].text;
}

async function freshVerification(candidates, expectedSignature = EXPECTED_LAYOUT_SIGNATURE) {
  const bundleFile = path.join(PROJECT, 'tests/support', `.r36-source-rebind-${process.pid}-${crypto.randomBytes(6).toString('hex')}.mjs`);
  try {
    fs.writeFileSync(bundleFile, await verificationBundle(candidates, expectedSignature));
    const runOnce = () => {
      const result = spawnSync(process.execPath, [bundleFile], {
        cwd: PROJECT,
        encoding: 'utf8',
        maxBuffer: 32 * 1024 * 1024,
        env: { ...process.env, NODE_PATH: path.join(PROJECT, 'node_modules') },
      });
      if (result.status !== 0) throw Error('Fresh source verification failed: ' + (result.stderr || result.stdout || result.error?.message));
      const line = result.stdout.trim();
      const parsed = JSON.parse(line);
      return { bytes: Buffer.from(line), parsed };
    };
    const first = runOnce();
    const second = runOnce();
    if (!first.bytes.equals(second.bytes) || JSON.stringify(first.parsed) !== JSON.stringify(second.parsed)) {
      throw Error('Two fresh source verification processes did not return equal bytes and values.');
    }
    const census = first.parsed;
    if (census.legacySeedCount < MIN_LEGACY_SEED_CENSUS
      || census.legacySourceCount < MIN_LEGACY_SOURCE_INVENTORY_CENSUS
      || census.authoringSeedCount < MIN_AUTHORING_SEED_CENSUS
      || census.authoringInputCount < MIN_AUTHORING_INPUT_CENSUS) {
      throw Error('Fresh source verification fell below its named legacy or authoring census floor.');
    }
    return {
      freshProcesses: 2,
      equalBytes: true,
      equalValues: true,
      resultSha256: sha256(first.bytes),
      physicalLayoutSignature: first.parsed.layoutSignature,
      legacySeedCount: first.parsed.legacySeedCount,
      legacySourceCount: first.parsed.legacySourceCount,
      authoringSeedCount: first.parsed.authoringSeedCount,
      authoringInputCount: first.parsed.authoringInputCount,
      censusFloors: {
        legacySeedCount: MIN_LEGACY_SEED_CENSUS,
        legacySourceInventoryCount: MIN_LEGACY_SOURCE_INVENTORY_CENSUS,
        authoringSeedCount: MIN_AUTHORING_SEED_CENSUS,
        authoringInputCount: MIN_AUTHORING_INPUT_CENSUS,
      },
      processResults: [first.parsed, second.parsed],
    };
  } finally {
    fs.rmSync(bundleFile, { force: true });
  }
}

function protectHistoricalRows(before, after) {
  const stripAllowed = (name, value) => {
    const copy = clone(value);
    if (name === 'legacy') {
      delete copy.boundSourceManifestDigest;
      delete copy.boundSourceFiles;
      delete copy.observer.sourceSha256;
      delete copy.observer.boundSourceManifestDigest;
      delete copy.observer.boundSourceFiles;
      delete copy.freshCaptureProof.canonicalFixtureSha256;
      delete copy.freshCaptureProof.historicalCanonicalFixtureSha256;
      delete copy.freshCaptureProof.sourceRebindingReceipt;
    } else if (name === 'authoring') {
      delete copy.boundSourceManifestDigest;
      delete copy.boundSourceFiles;
      delete copy.observer.sourceSha256;
      delete copy.freshCaptureProof.captureSha256;
      delete copy.freshCaptureProof.historicalCaptureSha256;
      delete copy.freshCaptureProof.captureSha256Scope;
      delete copy.freshCaptureProof.sourceRebindingReceipt;
    } else {
      delete copy.boundSourceManifestDigest;
      delete copy.boundSourceFileCount;
      delete copy.boundCitySourceSha256;
      delete copy.boundCityGeometrySourceSha256;
      delete copy.sourceRebindingReceipt;
    }
    return copy;
  };
  for (const name of ['legacy', 'authoring', 'retained']) {
    if (JSON.stringify(stripAllowed(name, before[name])) !== JSON.stringify(stripAllowed(name, after[name]))) {
      throw Error('A historical authority, numeric value, tolerance, geometry row, or migration assertion changed.');
    }
  }
}

async function main(argv) {
  const stage = parseStage(argv);
  const manifest = computeSourceManifest(PROJECT);
  const snapshot = assertSnapshotBinding(manifest);
  const legacyBefore = readJson(fixturePath(LEGACY_FILE));
  const authoringBefore = readJson(fixturePath(AUTHORING_FILE));
  const priorReceipt = legacyBefore.freshCaptureProof.sourceRebindingReceipt;
  const changedPaths = assertSourceDelta(legacyBefore.boundSourceFiles, manifest, priorReceipt, stage);
  const candidates = candidateFixtures(manifest, stage, changedPaths);
  const evidence = await freshVerification(candidates);
  if (evidence.physicalLayoutSignature !== snapshot.node.layoutSignature) throw Error('Fresh process layout does not match both regenerated snapshots.');

  candidates.receipt.verification = {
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
  };
  candidates.legacy.freshCaptureProof.sourceRebindingReceipt = clone(candidates.receipt);
  candidates.authoring.freshCaptureProof.sourceRebindingReceipt = clone(candidates.receipt);
  candidates.retained.sourceRebindingReceipt = clone(candidates.receipt);

  const before = {
    legacy: readJson(fixturePath(LEGACY_FILE)),
    authoring: readJson(fixturePath(AUTHORING_FILE)),
    retained: readJson(fixturePath(RETAINED_FILE)),
  };
  const after = { legacy: candidates.legacy, authoring: candidates.authoring, retained: candidates.retained };
  protectHistoricalRows(before, after);
  const verifierPath = path.join(PROJECT, 'tests/support/towerCrownCarve.ts');
  const verifier = rebindAuthoringVerifier(fs.readFileSync(verifierPath, 'utf8'), manifest.digest);
  const censusPath = fixturePath('r41-d3-source-input-migration.json');
  const census = readJson(censusPath);
  if (census.rows.length !== 211 || census.oldCohort.nodeCount !== 211 || census.summary.nodeCount !== 211) throw Error('The permanent census needs 211 nodes.');
  census.boundSourceManifestDigest = manifest.digest;
  census.sealedSourceManifestDigest = manifest.digest;
  census.boundSourceFileCount = manifest.records.length;
  census.sourceRebindingReceipt = clone(candidates.receipt);

  writeJson(fixturePath(LEGACY_FILE), candidates.legacy);
  writeJson(fixturePath(AUTHORING_FILE), candidates.authoring);
  writeJson(fixturePath(RETAINED_FILE), candidates.retained);
  fs.writeFileSync(verifierPath, verifier);
  writeJson(censusPath, census);
  console.log(JSON.stringify({ stage, sourceManifestDigest: manifest.digest, sourceManifestRecordCount: manifest.records.length,
    sourceRebindCount: candidates.receipt.sourceRebindCount, sourceReboundPaths: candidates.receipt.sourceReboundPaths,
    historicalLegacyEnvelopeSha256: candidates.historicalLegacyEnvelopeSha256,
    currentLegacyEnvelopeSha256: candidates.legacy.freshCaptureProof.canonicalFixtureSha256,
    historicalAuthoringCaptureSha256: candidates.historicalAuthoringEnvelopeSha256,
    currentAuthoringEnvelopeSha256: candidates.authoring.freshCaptureProof.captureSha256,
    verification: candidates.receipt.verification,
    note: 'The original capture receipts remain historical. The new receipt records source rebinding and two fresh source-derived checks.' }, null, 2));
}

module.exports = {
  DECLARED_DELTA_REGISTRY,
  assertStageLineage,
  assertSourceDelta,
  rebindAuthoringVerifier,
  freshVerification,
};
if (require.main === module) main(process.argv.slice(2)).catch(error => { console.error(error.stack || error); process.exitCode = 1; });
