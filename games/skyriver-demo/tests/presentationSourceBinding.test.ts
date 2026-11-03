import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import legacy from './fixtures/r36-d3-legacy-input-migration.json';

interface SourceRow { path: string; sha256: string; byteLength: number; }
interface Manifest { records: SourceRow[]; digest: string; }
type JsonObject = Record<string, unknown>;
const require = createRequire(import.meta.url);
const binding: {
  assertPresentationDelta(before: unknown, current: unknown): unknown;
  assertHistoricalPresentationSourceBinding(before: unknown, digest: unknown, receipt?: unknown): string;
} = require('../tools/presentation-source-binding.cjs');
const snapshot: { computeSourceManifest(project: string): Manifest } = require('../tools/generate-city-snapshot.cjs');
const project = fileURLToPath(new URL('..', import.meta.url));
const PRIOR = '6b50ffcb621b29cbdc6c743d66f19e453c5ec307fdc28b0cc9c88aa253ad88d8';
const CURRENT = 'e0bb177022627fc8639fa7093a644f070f88688426645a150b0d056587cb3067';
const LAYOUT = 'd96d2886d8a9cdedff573a7f88c2def37654c4916b79df10ed13e9e933584a49';
const PHYSICAL_RESULT = 'ae6ce50aaa9543878588de4d118a30af4ebd200f68c1f3e1eafe04cf8f9553c7';
const CHANGED = [
  "node_modules/@series-inc/rundot-syncplay/dist/index.js",
  "node_modules/@series-inc/rundot-syncplay/dist/math.js",
  "node_modules/@series-inc/rundot-syncplay/dist/noise.js",
  "node_modules/@series-inc/rundot-syncplay/package.json",
  "package-lock.json",
  "package.json",
  "src/controls.ts",
  "src/main.ts",
  "src/render/atmosphere.ts",
  "src/render/city.ts",
  "src/render/citySnapshotSchema.ts",
  "src/render/districts.ts",
  "src/render/flightPresentation.ts",
  "src/render/renderLightSet.ts",
  "src/render/routeProfile.ts",
  "src/render/scene.ts",
  "src/render/shieldPulse.ts",
  "src/render/shuttle.ts",
  "src/render/signAtlas.ts",
  "src/render/signDesign.ts",
  "src/render/signMedia.ts",
  "src/render/signShaders.ts",
  "src/render/smog.ts",
  "src/render/structureMaterial.ts",
  "src/render/threeMipBloom.ts",
  "src/render/traffic.ts",
  "src/render/trafficAppearance.ts",
  "src/render/trafficAppearanceModel.ts",
  "src/render/trafficBlockClearance.ts",
  "src/render/trafficStreams.ts",
  "src/render/trafficTypes.ts",
  "src/render/trafficWebs.ts",
  "src/render/volumeFog.ts",
  "src/render/volumetricLight.ts",
  "src/sim/identity.ts",
  "src/sim/module-manifest.ts",
  "src/sim/presentation.ts",
  "src/sim/systemsCore.ts",
  "src/ui/hud.ts",
  "src/world/cityGeometry.ts",
  "src/world/flightBounds.ts",
  "src/world/solidQuery.ts"
];
const ADDED = [
  "src/audio/flightAudio.ts",
  "src/controller.ts",
  "src/diagnostics/frameTimeline.ts",
  "src/render/bokehOutputPass.ts",
  "src/render/fixtureLighting.ts",
  "src/render/lightFixtures.ts",
  "src/render/sandboxCity.ts",
  "src/render/signCampaignArt.ts",
  "src/render/signCaseGeometry.ts",
  "src/render/signDepthPass.ts",
  "src/render/thrustControl.ts",
  "src/render/trafficInteraction.ts",
  "src/render/trafficWingStreams.ts",
  "src/render/vehicles/playerVehicleAnchors.ts",
  "src/render/vehicles/vehicleCatalog.ts",
  "src/render/vehicles/vehicleFinish.ts",
  "src/render/vehicles/vehicleGeometry.ts",
  "src/render/vehicles/vehicleTypes.ts",
  "src/touch.ts",
  "src/world/greebleKit.ts"
];
const CENSUS_FLOORS = [
  ['legacySeedCount', 5], ['legacySourceCount', 69540],
  ['authoringSeedCount', 5], ['authoringInputCount', 64],
] as const;
const malformedCensuses = CENSUS_FLOORS.flatMap(([field, minimum]) => [
  { field, name: 'undefined', value: undefined },
  { field, name: 'null', value: null },
  { field, name: 'NaN', value: Number.NaN },
  { field, name: 'string', value: String(minimum) },
  { field, name: 'fraction', value: minimum + 0.5 },
  { field, name: 'negative', value: -1 },
  { field, name: 'infinity', value: Number.POSITIVE_INFINITY },
]);
const hash = (value: string | Uint8Array): string => createHash('sha256').update(value).digest('hex');

function object(value: unknown): JsonObject {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) throw Error('TEST_RECEIPT_OBJECT');
  return value as JsonObject;
}
function list(value: unknown): unknown[] {
  if (!Array.isArray(value)) throw Error('TEST_RECEIPT_ARRAY');
  return value;
}
function receipt(): JsonObject {
  return object(JSON.parse(readFileSync(new URL('./fixtures/touch-presentation-source-receipt.json', import.meta.url), 'utf8')));
}
function current(): Manifest {
  const saved = receipt();
  return { records: list(saved.currentManifest) as unknown as SourceRow[], digest: String(saved.currentDigest) };
}
function evidence(): JsonObject {
  const value = receipt();
  const proof = object(value.verification);
  expect(legacy.boundSourceFiles.length, 'LAB-PRESENTATION-PRIOR-SOURCE-POPULATION').toBeGreaterThanOrEqual(86);
  expect(current().records.length, 'LAB-PRESENTATION-CURRENT-SOURCE-POPULATION').toBeGreaterThanOrEqual(87);
  expect(list(proof.processResults).length, 'LAB-PRESENTATION-FRESH-PROCESS-POPULATION').toBeGreaterThanOrEqual(2);
  expect(proof.legacySeedCount, 'LAB-PRESENTATION-LEGACY-SEED-POPULATION').toBeGreaterThanOrEqual(5);
  expect(proof.legacySourceCount, 'LAB-PRESENTATION-LEGACY-SOURCE-POPULATION').toBeGreaterThanOrEqual(69540);
  expect(proof.authoringSeedCount, 'LAB-PRESENTATION-AUTHORING-SEED-POPULATION').toBeGreaterThanOrEqual(5);
  expect(proof.authoringInputCount, 'LAB-PRESENTATION-AUTHORING-INPUT-POPULATION').toBeGreaterThanOrEqual(64);
  return value;
}
function bind(value: unknown, rows: unknown = legacy.boundSourceFiles, digest: unknown = PRIOR): string {
  return binding.assertHistoricalPresentationSourceBinding(rows, digest, value);
}
function reseal(manifest: Manifest): Manifest {
  manifest.digest = hash(JSON.stringify(manifest.records));
  return manifest;
}
function rewriteResults(value: JsonObject, mutate: (result: JsonObject) => void): void {
  const proof = object(value.verification);
  for (const result of list(proof.processResults)) mutate(object(result));
  proof.resultSha256 = hash(JSON.stringify(list(proof.processResults)[0]));
}

describe('historical touch presentation source receipt', () => {
  it('binds the real source manifest to the exact historical predecessor', () => {
    const value = evidence();
    const manifest = current();
    expect(hash(JSON.stringify(legacy.boundSourceFiles))).toBe(PRIOR);
    expect(legacy.boundSourceManifestDigest).toBe(PRIOR);
    expect(manifest.digest).toBe(CURRENT);
    expect(manifest.records.length).toBe(106);
    expect(() => binding.assertPresentationDelta(legacy.boundSourceFiles, manifest)).not.toThrow();
    expect(bind(value)).toBe(PRIOR);
    expect(binding.assertHistoricalPresentationSourceBinding(legacy.boundSourceFiles, PRIOR)).toBe(PRIOR);
    expect(binding.assertHistoricalPresentationSourceBinding(manifest.records, manifest.digest)).toBe(CURRENT);
  });

  it('retains two equal process results with the complete physical census', () => {
    const value = evidence();
    const proof = object(value.verification);
    const results = list(proof.processResults);
    expect(proof.freshProcesses).toBe(2);
    expect(results.length).toBe(2);
    expect(results[0]).toEqual(results[1]);
    expect(proof.resultSha256).toBe(hash(JSON.stringify(results[0])));
    expect(proof.resultSha256).toBe(PHYSICAL_RESULT);
    expect(proof.physicalLayoutSignature).toBe(LAYOUT);
    for (const result of results) {
      const row = object(result);
      expect(row.layoutSignature).toBe(LAYOUT);
      expect(row.legacySeedCount, 'LAB-PRESENTATION-PROCESS-LEGACY-SEEDS').toBeGreaterThanOrEqual(5);
      expect(row.legacySourceCount, 'LAB-PRESENTATION-PROCESS-LEGACY-SOURCES').toBeGreaterThanOrEqual(69540);
      expect(row.authoringSeedCount, 'LAB-PRESENTATION-PROCESS-AUTHORING-SEEDS').toBeGreaterThanOrEqual(5);
      expect(row.authoringInputCount, 'LAB-PRESENTATION-PROCESS-AUTHORING-INPUTS').toBeGreaterThanOrEqual(64);
    }
  });

  it('declares the exact changed and added source paths', () => {
    const value = evidence();
    expect(value.schema).toBe('touch/presentation-source-successor/v1');
    expect(value.family).toBe('touch-controls');
    expect(value.priorDigest).toBe(PRIOR);
    expect(value.currentDigest).toBe(CURRENT);
    expect(value.currentRecordCount).toBe(106);
    const declaration = object(value.declaration);
    expect(declaration.family).toBe('touch-controls');
    expect(declaration.changedPaths).toEqual(CHANGED);
    expect(declaration.addedPaths).toEqual(ADDED);
    expect(declaration.removedPaths).toEqual([]);
    expect(declaration.unchangedCount).toBe(44);
    expect(value.currentManifest).toEqual(current().records);
  });

  it.each(CHANGED.concat(ADDED))('rejects an altered current receipt hash for %s', path => {
    const value = evidence();
    const row = list(value.currentManifest).map(object).find(row => row.path === path);
    if (!row) throw Error('TEST_CURRENT_SOURCE_MISSING:' + path);
    row.sha256 = '0'.repeat(64);
    expect(() => bind(value)).toThrow();
    expect(bind(receipt())).toBe(PRIOR);
  });

  it('rejects a stale digest for the actual current manifest rows', () => {
    evidence();
    const manifest = current();
    manifest.digest = '0'.repeat(64);
    expect(() => binding.assertPresentationDelta(legacy.boundSourceFiles, manifest)).toThrow();
  });

  it.each(['change', 'addition', 'removal'] as const)('rejects an undeclared simulation source %s', mutation => {
    evidence();
    const manifest = current();
    const index = manifest.records.findIndex(row => row.path === 'src/sim/systems.ts');
    if (index < 0) throw Error('TEST_REAL_SIMULATION_SOURCE_MISSING');
    if (mutation === 'change') manifest.records[index] = { ...manifest.records[index]!, sha256: '0'.repeat(64) };
    if (mutation === 'addition') manifest.records.push({ path: 'src/sim/undeclared.ts', sha256: '1'.repeat(64), byteLength: 1 });
    if (mutation === 'removal') manifest.records.splice(index, 1);
    expect(() => binding.assertPresentationDelta(legacy.boundSourceFiles, reseal(manifest))).toThrow();
  });

  it.each(['missing-change', 'missing-touch', 'missing-controller', 'duplicate-row', 'unsafe-path'] as const)('rejects an invalid source census: %s', mutation => {
    evidence();
    const manifest = current();
    if (mutation === 'missing-change') {
      const index = manifest.records.findIndex(row => row.path === CHANGED[0]);
      const previous = legacy.boundSourceFiles.find(row => row.path === CHANGED[0]);
      if (index < 0 || !previous) throw Error('TEST_REAL_CHANGED_SOURCE_MISSING');
      manifest.records[index] = { ...previous };
    }
    if (mutation === 'missing-touch') manifest.records = manifest.records.filter(row => row.path !== 'src/touch.ts');
    if (mutation === 'missing-controller') manifest.records = manifest.records.filter(row => row.path !== 'src/controller.ts');
    if (mutation === 'duplicate-row') manifest.records.push({ ...manifest.records[0]! });
    if (mutation === 'unsafe-path') manifest.records.push({ path: '../src/unsafe.ts', sha256: '1'.repeat(64), byteLength: 1 });
    expect(() => binding.assertPresentationDelta(legacy.boundSourceFiles, reseal(manifest))).toThrow();
  });

  it.each(['schema', 'family', 'priorDigest', 'currentDigest', 'currentRecordCount', 'currentManifest'] as const)(
    'rejects an altered receipt declaration: %s', field => {
      const value = evidence();
      if (field === 'schema' || field === 'family') value[field] = 'unapproved';
      if (field === 'priorDigest' || field === 'currentDigest') value[field] = '0'.repeat(64);
      if (field === 'currentRecordCount') value[field] = 86;
      if (field === 'currentManifest') value[field] = legacy.boundSourceFiles;
      expect(() => bind(value)).toThrow();
    });

  it.each(['family', 'changedPaths', 'addedPaths', 'removedPaths', 'unchangedCount'] as const)(
    'rejects an altered source declaration: %s', field => {
      const value = evidence();
      const declaration = object(value.declaration);
      if (field === 'family') declaration.family = 'unapproved';
      if (field === 'changedPaths') declaration.changedPaths = [...CHANGED, 'src/sim/input.ts'];
      if (field === 'addedPaths') declaration.addedPaths = [];
      if (field === 'removedPaths') declaration.removedPaths = ['src/sim/input.ts'];
      if (field === 'unchangedCount') declaration.unchangedCount = 64;
      expect(() => bind(value)).toThrow();
    });

  it.each(['empty-proof', 'one-process', 'empty-results', 'one-result', 'unequal-results', 'result-hash', 'layout', 'summary-count-mismatch', 'equal-bytes', 'equal-values'] as const)(
    'rejects weak physical evidence: %s', mutation => {
      const value = evidence();
      const proof = object(value.verification);
      if (mutation === 'empty-proof') value.verification = {};
      if (mutation === 'one-process') proof.freshProcesses = 1;
      if (mutation === 'empty-results') proof.processResults = [];
      if (mutation === 'one-result') list(proof.processResults).pop();
      if (mutation === 'unequal-results') object(list(proof.processResults)[1]).legacySourceCount = 69541;
      if (mutation === 'result-hash') proof.resultSha256 = '0'.repeat(64);
      if (mutation === 'layout') proof.physicalLayoutSignature = '0'.repeat(64);
      if (mutation === 'summary-count-mismatch') proof.legacySourceCount = Number(proof.legacySourceCount) + 1;
      if (mutation === 'equal-bytes') proof.equalBytes = false;
      if (mutation === 'equal-values') proof.equalValues = false;
      expect(() => bind(value)).toThrow();
    });

  it.each([
    ['legacySeedCount', 4], ['legacySourceCount', 69539],
    ['authoringSeedCount', 4], ['authoringInputCount', 63],
  ] as const)('rejects a weak %s census in the summary or both process results', (field, belowFloor) => {
    const summary = evidence();
    object(summary.verification)[field] = belowFloor;
    expect(() => bind(summary)).toThrow();
    const results = receipt();
    rewriteResults(results, row => { row[field] = belowFloor; });
    expect(() => bind(results)).toThrow();
  });

  it('rejects false process layout evidence after its result hash is updated', () => {
    const value = evidence();
    rewriteResults(value, row => { row.layoutSignature = '0'.repeat(64); });
    expect(() => bind(value)).toThrow();
  });

  it.each(malformedCensuses)('rejects $name in $field in the summary and rehashed process results', ({ field, value: malformed }) => {
    const summary = evidence();
    object(summary.verification)[field] = malformed;
    expect(() => bind(summary)).toThrow();
    const results = receipt();
    rewriteResults(results, row => { row[field] = malformed; });
    expect(() => bind(results)).toThrow();
  });

  it.each(CENSUS_FLOORS)('rejects a forged above-floor %s census with matching summary and process results', (field, minimum) => {
    const value = evidence();
    object(value.verification)[field] = minimum + 1;
    rewriteResults(value, row => { row[field] = minimum + 1; });
    expect(() => bind(value)).toThrow();
  });

  it('rejects a changed physical source inventory after both process results are rehashed', () => {
    const value = evidence();
    const proof = object(value.verification);
    const first = object(list(proof.processResults)[0]);
    expect(list(first.legacyRows).length, 'LAB-PRESENTATION-PHYSICAL-LEGACY-ROW-POPULATION').toBeGreaterThanOrEqual(5);
    rewriteResults(value, row => { object(list(row.legacyRows)[0]).sourceInventorySha256 = '0'.repeat(64); });
    expect(() => bind(value)).toThrow();
  });

  it('requires the exact process output hash without a newline', () => {
    const value = evidence();
    const proof = object(value.verification);
    proof.resultSha256 = hash(JSON.stringify(list(proof.processResults)[0]) + '\n');
    expect(() => bind(value)).toThrow();
  });

  it('rejects a different predecessor and changed historical source rows', () => {
    const value = evidence();
    expect(() => bind(value, legacy.boundSourceFiles, '0'.repeat(64))).toThrow();
    const before = structuredClone(legacy.boundSourceFiles);
    before[0]!.sha256 = '0'.repeat(64);
    expect(() => bind(value, before, hash(JSON.stringify(before)))).toThrow();
  });
});
