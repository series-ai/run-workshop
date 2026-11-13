import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
interface SourceRow { path: string; sha256: string; byteLength: number; }
interface PlaceBinding {
  id: string; purpose: 'club' | 'quiet-court'; hostId: number;
  floorRef: { sourceKind: number; sourceIndex: number };
  upperMassIndices: number[]; partCount: number; hasDisplay: boolean; hasEquipment: boolean;
}
interface Receipt {
  schema: string; stage: string; parentReceiptSha256: string; priorDigest: string; currentDigest: string;
  currentManifest: SourceRow[];
  declaration: Record<'changedPaths' | 'addedPaths' | 'removedPaths', string[]>;
  bindings: { payloadHash: string }[];
  historicalFixtures: { path: string; sha256: string }[];
  verification: {
    processResults: (Record<string, unknown> & { legacyRows: unknown[]; authoringRows: unknown[]; parts: number; placeBindings: PlaceBinding[]; placePartRoles: string[] })[];
    resultSha256: string;
    freshProcesses: number;
  };
}
const binding: {
  PROJECT: string;
  assertCityAttachmentSuccessor(value?: unknown): unknown;
  hash(value: string): string;
} = require('../tools/city-attachment-binding.cjs');
const source: { computeSourceManifest(project: string): { records: SourceRow[]; digest: string } }
  = require('../tools/generate-city-snapshot.cjs');
const presentation: { assertPresentationSourceBinding(rows: unknown, digest: unknown): string }
  = require('../tools/presentation-source-binding.cjs');
const receiptPath = new URL('./fixtures/city-study-physical-successor.json', import.meta.url);
function receipt(): Receipt {
  const value: unknown = JSON.parse(readFileSync(receiptPath, 'utf8'));
  const validated = binding.assertCityAttachmentSuccessor(value) as Receipt;
  expect(validated.currentManifest, 'real source population with transit, signs, evasion, and club holograms').toHaveLength(137);
  expect(validated.verification.processResults, 'real fresh process population').toHaveLength(2);
  expect(validated.verification.processResults[0]!.parts, 'real added physical population').toBe(250);
  return validated;
}
function rehash(value: ReturnType<typeof receipt>) {
  value.verification.processResults[1] = structuredClone(value.verification.processResults[0]!);
  value.verification.resultSha256 = binding.hash(JSON.stringify(value.verification.processResults[0]!));
}

describe('chained covered-link, terrace, and roof-place physical source successor', () => {

  it('keeps the exact terrace predecessor and its covered-link parent', () => {
    const bytes = readFileSync(new URL('./fixtures/city-terraces-physical-successor.json', import.meta.url));
    expect(binding.hash(bytes.toString('utf8'))).toBe('e14546b8733c252a076906896d2598d7fd10e2192cb55f905ba3f78cf12d9258');
    const predecessor = JSON.parse(bytes.toString('utf8')) as Receipt;
    expect(predecessor.schema).toBe('city-study/physical-successor/v2');
    expect(predecessor.stage).toBe('architectural-terraces');
    expect(predecessor.parentReceiptSha256).toBe('bb90037ee948a8896b0b1fc5cc66883085ace097aadd365d75452846853fe8b3');
  });

  it('binds the actual source and both sealed runtime artifacts', () => {
    const current = source.computeSourceManifest(binding.PROJECT);
    const saved = receipt();
    expect(current.records).toHaveLength(137);
    expect(saved.currentManifest).toEqual(current.records);
    expect(saved.currentDigest).toBe(current.digest);
    expect(binding.assertCityAttachmentSuccessor()).toEqual(saved);
    expect(presentation.assertPresentationSourceBinding(current.records, current.digest)).toBe(current.digest);
    expect(saved.verification.processResults[0]!.originalComponents).toBe(22112);
    expect(saved.verification.processResults[0]!.sites).toBe(8);
    expect(saved.verification.processResults[0]!.parts).toBe(250);
    expect(saved.verification.processResults[0]!.terracePrefixComponents).toBe(22362);
    expect(saved.verification.processResults[0]!.terraceSites).toBe(2);
    expect(saved.verification.processResults[0]!.terraceParts).toBe(18);
    expect(saved.verification.processResults[0]!.snapshotFamilies).toBe(17);
    expect(saved.historicalFixtures).toHaveLength(43);
    expect(saved.schema).toBe('city-study/physical-successor/v3');
    expect(saved.stage).toBe('architectural-roof-places');
    expect(saved.parentReceiptSha256).toBe('e14546b8733c252a076906896d2598d7fd10e2192cb55f905ba3f78cf12d9258');
    expect(saved.verification.processResults[0]!.placeFloorAdmission).toBe(true);
    expect(saved.verification.processResults[0]!.placeMediaAdmission).toBe(true);
    expect(saved.verification.processResults[0]!.replacedTerraceSites).toBe(3);
    expect(saved.verification.processResults[0]!.replacedTerraceParts).toBe(40);
  });

  it.each(['schema', 'stage', 'parentReceiptSha256', 'priorDigest', 'currentDigest'] as const)('rejects changed %s', key => {
    const changed = receipt();
    changed[key] = 'unapproved';
    expect(() => binding.assertCityAttachmentSuccessor(changed)).toThrow();
  });

  it.each(['changedPaths', 'addedPaths', 'removedPaths'] as const)('rejects an undeclared source scope: %s', key => {
    const changed = receipt();
    changed.declaration[key].push('src/sim/undeclared.ts');
    expect(() => binding.assertCityAttachmentSuccessor(changed)).toThrow();
  });

  it('rejects source row, artifact seal, and historical fixture mutations', () => {
    for (const alter of [
      (value: ReturnType<typeof receipt>) => { value.currentManifest[0]!.sha256 = '0'.repeat(64); },
      (value: ReturnType<typeof receipt>) => { value.bindings[0]!.payloadHash = '0'.repeat(64); },
      (value: ReturnType<typeof receipt>) => { value.historicalFixtures[0]!.sha256 = '0'.repeat(64); },
    ]) {
      const changed = receipt(); alter(changed);
      expect(() => binding.assertCityAttachmentSuccessor(changed)).toThrow();
    }
  });

  it.each(['priorLayoutSignature', 'originalPayloadHash', 'layoutSignature', 'payloadHash',
    'originalComponents', 'originalTrimCount', 'sites', 'parts', 'sourceStart', 'rootedSupport', 'admission',
    'terracePrefixComponents', 'terracePrefixSignature', 'previousPayloadHash', 'terraceSourceStart',
    'terraceSites', 'terraceParts', 'terraceSupport', 'terraceAdmission', 'snapshotFamilies',
    'placeBindings', 'placePartRoles', 'placeFloorAdmission', 'placeMediaAdmission',
    'replacedTerraceLayout', 'replacedTerracePayload', 'replacedTerraceSites', 'replacedTerraceParts'])(
    'rejects changed physical evidence after both process results are rehashed: %s', key => {
      const changed = receipt();
      const result = changed.verification.processResults[0]!;
      result[key] = typeof result[key] === 'number' ? result[key] + 1
        : typeof result[key] === 'boolean' ? false : '0'.repeat(64);
      rehash(changed);
      expect(() => binding.assertCityAttachmentSuccessor(changed)).toThrow();
    });

  it('rejects rehashed roof references, upper sources, quiet media, and slab claims', () => {
    const changes: ((value: Receipt) => void)[] = [
      value => { value.verification.processResults[0]!.placeBindings[0]!.floorRef.sourceKind = 1; },
      value => { value.verification.processResults[0]!.placeBindings[0]!.floorRef.sourceIndex += 1; },
      value => { value.verification.processResults[0]!.placeBindings[0]!.upperMassIndices[0]! += 1; },
      value => { value.verification.processResults[0]!.placeBindings[1]!.hasDisplay = true; },
      value => { value.verification.processResults[0]!.placeBindings[1]!.hasEquipment = true; },
      value => { value.verification.processResults[0]!.placePartRoles[0] = 'slab'; },
    ];
    for (const change of changes) {
      const changed = receipt(); change(changed); rehash(changed);
      expect(() => binding.assertCityAttachmentSuccessor(changed)).toThrow();
    }
  });

  it('rejects changed five-seed legacy and authoring results after rehashing', () => {
    for (const key of ['legacyRows', 'authoringRows']) {
      const changed = receipt();
      const rows = changed.verification.processResults[0]![key];
      if (!Array.isArray(rows)) throw Error('TEST_PROCESS_ROWS');
      rows.pop();
      rehash(changed);
      expect(() => binding.assertCityAttachmentSuccessor(changed)).toThrow();
    }
  });

  it('rejects a missing, different, or unsealed second process', () => {
    for (const alter of [
      (value: ReturnType<typeof receipt>) => { value.verification.processResults.pop(); },
      (value: ReturnType<typeof receipt>) => { value.verification.processResults[1]!.parts += 1; },
      (value: ReturnType<typeof receipt>) => { value.verification.resultSha256 = '0'.repeat(64); },
      (value: ReturnType<typeof receipt>) => { value.verification.freshProcesses = 1; },
    ]) {
      const changed = receipt(); alter(changed);
      expect(() => binding.assertCityAttachmentSuccessor(changed)).toThrow();
    }
  });
});
