import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
interface SourceRow { path: string; sha256: string; byteLength: number; }
interface Receipt {
  schema: string; stage: string; priorDigest: string; currentDigest: string;
  currentManifest: SourceRow[];
  declaration: Record<'changedPaths' | 'addedPaths' | 'removedPaths', string[]>;
  bindings: { payloadHash: string }[];
  historicalFixtures: { path: string; sha256: string }[];
  verification: {
    processResults: (Record<string, unknown> & { legacyRows: unknown[]; authoringRows: unknown[]; parts: number })[];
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
  expect(validated.currentManifest, 'real source population with transit and sign helpers').toHaveLength(119);
  expect(validated.verification.processResults, 'real fresh process population').toHaveLength(2);
  expect(validated.verification.processResults[0]!.parts, 'real added physical population').toBe(250);
  return validated;
}
function rehash(value: ReturnType<typeof receipt>) {
  value.verification.processResults[1] = structuredClone(value.verification.processResults[0]!);
  value.verification.resultSha256 = binding.hash(JSON.stringify(value.verification.processResults[0]!));
}

describe('covered-link physical source successor', () => {
  it('binds the actual source and both sealed runtime artifacts', () => {
    const current = source.computeSourceManifest(binding.PROJECT);
    const saved = receipt();
    expect(current.records).toHaveLength(119);
    expect(saved.currentManifest).toEqual(current.records);
    expect(saved.currentDigest).toBe(current.digest);
    expect(binding.assertCityAttachmentSuccessor()).toEqual(saved);
    expect(presentation.assertPresentationSourceBinding(current.records, current.digest)).toBe(current.digest);
    expect(saved.verification.processResults[0]!.originalComponents).toBe(22112);
    expect(saved.verification.processResults[0]!.sites).toBe(8);
    expect(saved.verification.processResults[0]!.parts).toBe(250);
    expect(saved.historicalFixtures).toHaveLength(43);
  });

  it.each(['schema', 'stage', 'priorDigest', 'currentDigest'] as const)('rejects changed %s', key => {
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
    'originalComponents', 'originalTrimCount', 'sites', 'parts', 'sourceStart', 'rootedSupport', 'admission'])(
    'rejects changed physical evidence after both process results are rehashed: %s', key => {
      const changed = receipt();
      const result = changed.verification.processResults[0]!;
      result[key] = typeof result[key] === 'number' ? result[key] + 1
        : typeof result[key] === 'boolean' ? false : '0'.repeat(64);
      rehash(changed);
      expect(() => binding.assertCityAttachmentSuccessor(changed)).toThrow();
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
