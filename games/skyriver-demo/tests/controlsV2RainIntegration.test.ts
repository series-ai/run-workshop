import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';
import legacyFixture from './fixtures/r36-d3-legacy-input-migration.json';

type Receipt = typeof legacyFixture.freshCaptureProof.sourceRebindingReceipt;
interface SourceRow { path: string; sha256: string; byteLength: number; }
interface Lineage {
  stage: string;
  manifestDigest: string;
  legacyDigest: string;
  authoringDigest: string;
  retainedDigest: string;
  receipts: (Receipt | null | undefined)[];
}
const { assertSourceDelta, assertStageLineage } = createRequire(import.meta.url)('../tools/record-volume-migrations.cjs') as {
  assertSourceDelta: (before: SourceRow[], manifest: { digest: string; records: SourceRow[] },
    receipt: Receipt | undefined, stage: string) => { paths: string[]; isRepeat: boolean };
  assertStageLineage: (input: Lineage) => void;
};
const stage = 'controls-v2-rain-integration';
const priorStage = 'open-city-t4-traffic-webs';
const priorDigest = '3c418b4f82e3290e9a3e6a2340a2c315fd4fbb21da154ad0d6960c16a4d4bb53';
const nextDigest = '9'.repeat(64);
const paths = ['src/render/atmosphere.ts', 'src/render/city.ts', 'src/render/scene.ts', 'src/render/volumeFog.ts'];
const protectedPaths = [...new Set([
  ...legacyFixture.boundSourceFiles.map(row => row.path).filter(path => path.startsWith('src/sim/')),
  'src/controls.ts', 'src/main.ts', 'src/ui/hud.ts', 'src/render/mouseFlight.ts',
])].sort();

function receipt(): Receipt {
  const value = structuredClone(legacyFixture.freshCaptureProof.sourceRebindingReceipt);
  value.stage = priorStage;
  value.currentManifestDigest = priorDigest;
  return value;
}

function delta() {
  const before = [...paths, ...protectedPaths].map(path => ({ path, sha256: '1'.repeat(64), byteLength: 10 }));
  const records = before.map(row => paths.includes(row.path)
    ? { ...row, sha256: '2'.repeat(64), byteLength: 11 } : { ...row });
  return { before, manifest: { digest: nextDigest, records }, prior: receipt() };
}

function lineage(): Lineage {
  return { stage, manifestDigest: nextDigest, legacyDigest: priorDigest, authoringDigest: priorDigest,
    retainedDigest: priorDigest, receipts: [receipt(), receipt(), receipt()] };
}

describe('controls V2 rain integration boundary', () => {
  it('has real prior receipt evidence and protected source rows', () => {
    const value = legacyFixture.freshCaptureProof.sourceRebindingReceipt;
    expect(legacyFixture.boundSourceFiles.length, 'LAB-INTEGRATION-SOURCE-POPULATION').toBeGreaterThan(80);
    expect(protectedPaths.length, 'LAB-INTEGRATION-PROTECTED-SOURCE-POPULATION').toBeGreaterThan(10);
    expect(value.verification.freshProcesses, 'LAB-INTEGRATION-FRESH-PROCESS-POPULATION').toBeGreaterThanOrEqual(2);
    expect(value.schema).toBe('r36/t3-source-rebinding/v1');
    expect(value.verification.physicalLayoutSignature).toBe('8eb64309695b5d05339f1446ef08665d6b41b50eb60f6c9ed7c330d015230333');
  });

  // @lab-companion controlsV2RainIntegration.test.ts#has real prior receipt evidence and protected source rows
  it('accepts exactly four changed render sources and the three prior receipts', () => {
    const input = delta();
    expect(assertSourceDelta(input.before, input.manifest, input.prior, stage)).toMatchObject({ paths, isRepeat: false });
    expect(() => assertStageLineage(lineage())).not.toThrow();
  });

  // @lab-companion controlsV2RainIntegration.test.ts#has real prior receipt evidence and protected source rows
  it.each(paths)('rejects a missing declared change to %s', path => {
    const input = delta();
    input.manifest.records = input.manifest.records.map(row => row.path === path
      ? { ...input.before.find(previous => previous.path === path)! } : row);
    expect(() => assertSourceDelta(input.before, input.manifest, input.prior, stage)).toThrow();
  });

  // @lab-companion controlsV2RainIntegration.test.ts#has real prior receipt evidence and protected source rows
  it.each(protectedPaths)('rejects a change to protected source %s', path => {
    const input = delta();
    input.manifest.records = input.manifest.records.map(row => row.path === path
      ? { ...row, sha256: '3'.repeat(64), byteLength: 12 } : row);
    expect(() => assertSourceDelta(input.before, input.manifest, input.prior, stage)).toThrow();
  });

  // @lab-companion controlsV2RainIntegration.test.ts#has real prior receipt evidence and protected source rows
  it.each(['extra-change', 'addition', 'removal', 'declared-addition'] as const)('rejects %s', fault => {
    const input = delta();
    if (fault === 'extra-change') {
      input.before.push({ path: 'src/undeclared.ts', sha256: '1'.repeat(64), byteLength: 10 });
      input.manifest.records.push({ path: 'src/undeclared.ts', sha256: '2'.repeat(64), byteLength: 11 });
    } else if (fault === 'addition') {
      input.manifest.records.push({ path: 'src/undeclared.ts', sha256: '2'.repeat(64), byteLength: 11 });
    } else if (fault === 'removal') {
      input.manifest.records = input.manifest.records.filter(row => row.path !== paths[0]);
    } else {
      input.before = input.before.filter(row => row.path !== paths[0]);
    }
    expect(() => assertSourceDelta(input.before, input.manifest, input.prior, stage)).toThrow();
  });

  // @lab-companion controlsV2RainIntegration.test.ts#has real prior receipt evidence and protected source rows
  it.each(['stage', 'digest', 'missing'] as const)('rejects an invalid prior receipt: %s', fault => {
    const input = delta();
    if (fault === 'stage') input.prior.stage = 'facade-work-budget';
    if (fault === 'digest') input.prior.currentManifestDigest = '8'.repeat(64);
    expect(() => assertSourceDelta(input.before, input.manifest, fault === 'missing' ? undefined : input.prior, stage)).toThrow();
  });

  // @lab-companion controlsV2RainIntegration.test.ts#has real prior receipt evidence and protected source rows
  it('accepts a repeat only with its exact current digest and stage', () => {
    const input = delta();
    input.prior.stage = stage;
    input.prior.currentManifestDigest = nextDigest;
    input.prior.sourceReboundPaths = paths;
    const before = structuredClone(input.manifest.records);
    expect(assertSourceDelta(before, input.manifest, input.prior, stage)).toMatchObject({ paths, isRepeat: true });
    input.prior.currentManifestDigest = priorDigest;
    expect(() => assertSourceDelta(before, input.manifest, input.prior, stage)).toThrow();
    input.prior.currentManifestDigest = nextDigest;
    input.prior.stage = priorStage;
    expect(() => assertSourceDelta(before, input.manifest, input.prior, stage)).toThrow();
  });

  // @lab-companion controlsV2RainIntegration.test.ts#has real prior receipt evidence and protected source rows
  it.each(['schema', 'processes', 'bytes', 'values', 'layout', 'missing', 'count', 'stage', 'digest', 'fixture-digest'] as const)(
    'rejects invalid prior lineage evidence: %s', fault => {
      const input = lineage();
      const value = input.receipts[1]!;
      if (fault === 'schema') value.schema = 'invalid';
      if (fault === 'processes') value.verification.freshProcesses = 1;
      if (fault === 'bytes') value.verification.equalBytes = false;
      if (fault === 'values') value.verification.equalValues = false;
      if (fault === 'layout') value.verification.physicalLayoutSignature = '8'.repeat(64);
      if (fault === 'missing') input.receipts[1] = undefined;
      if (fault === 'count') input.receipts.pop();
      if (fault === 'stage') value.stage = 'facade-work-budget';
      if (fault === 'digest') value.currentManifestDigest = nextDigest;
      if (fault === 'fixture-digest') input.retainedDigest = nextDigest;
      expect(() => assertStageLineage(input)).toThrow();
    });
});
