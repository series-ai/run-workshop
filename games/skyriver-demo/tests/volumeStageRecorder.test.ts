import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';
import legacyFixture from './fixtures/r36-d3-legacy-input-migration.json';
import authoringFixture from './fixtures/r36-d3-authoring-input-migration.json';
import retainedFixture from './fixtures/r36-retained-c6-d3-migration.json';

type Receipt = typeof legacyFixture.freshCaptureProof.sourceRebindingReceipt;
type Stage = 'open-city-t3-s1' | 'open-city-t3-s2' | 'open-city-t3-s3' | 'open-city-t4-traffic-webs'
  | 'controls-v2-rain-integration' | 'altitude-fog-continuity' | 'off-corridor-flow' | 'controller-rain-integration' | 'city-lighting-continuity' | 'world-rain-continuity' | 'world-facade-selection' | 'facade-work-budget';
interface StageLineage {
  stage: Stage;
  manifestDigest: string;
  legacyDigest: string;
  authoringDigest: string;
  retainedDigest: string;
  receipts: (Receipt | null | undefined)[];
}

const require = createRequire(import.meta.url);
interface SourceRow {
  path: string;
  sha256: string;
  byteLength: number;
}

const { assertStageLineage, assertSourceDelta } = require('../tools/record-volume-migrations.cjs') as {
  assertStageLineage: (input: StageLineage) => void;
  assertSourceDelta: (previousRows: SourceRow[], manifest: { digest: string; records: SourceRow[] },
    priorReceipt: Receipt | undefined, stage: Stage) => { paths: string[]; isRepeat: boolean };
};
const initialD3Digest = '5b4aa47159a0f6d7a5b6330b0e51e17fdff3d0faf90d112de9b9e89d8d19c039';
const { rebindAuthoringVerifier } = require('../tools/record-volume-migrations.cjs') as {
  rebindAuthoringVerifier: (contents: string, digest: string) => string;
};

describe('authoring verifier source binding', () => {
  it('changes only the source digest and keeps repeated binding stable', () => {
    const before = `const D3_SOURCE_DIGEST = '${initialD3Digest}';\nconst count = 64;\n`;
    const after = `const D3_SOURCE_DIGEST = '${legacyFixture.boundSourceManifestDigest}';\nconst count = 64;\n`;
    const rebound = rebindAuthoringVerifier(before, legacyFixture.boundSourceManifestDigest);
    const repeated = rebindAuthoringVerifier(after, legacyFixture.boundSourceManifestDigest);
    expect(rebound.length, 'LAB-VERIFIER-TEXT: rebound source text is present').toBeGreaterThanOrEqual(1);
    expect(repeated.length, 'LAB-REPEAT-TEXT: repeated source text is present').toBeGreaterThanOrEqual(1);
    expect(rebound).toBe(after);
    expect(repeated).toBe(after);
  });

  it('rejects missing or duplicate source digests', () => {
    const declaration = `const D3_SOURCE_DIGEST = '${initialD3Digest}';`;
    expect(() => rebindAuthoringVerifier('', initialD3Digest)).toThrow('one source digest');
    expect(() => rebindAuthoringVerifier(`${declaration}\n${declaration}`, initialD3Digest)).toThrow('one source digest');
  });

  it('rejects an invalid replacement digest', () => {
    expect(() => rebindAuthoringVerifier(`const D3_SOURCE_DIGEST = '${initialD3Digest}';`, 'invalid')).toThrow('Invalid authoring source digest');
  });
});
const s1Digest = legacyFixture.boundSourceManifestDigest;
const s2Digest = createHash('sha256').update('volume-stage-recorder-s2').digest('hex');
const s3Digest = createHash('sha256').update('volume-stage-recorder-s3').digest('hex');
const integrationPriorDigest = '082e4a7ebf811434ba13f9a95d5f9659e726df1572dfd78c1c988968fdfe1d14';
const integrationChangedPaths = ['src/main.ts', 'src/sim/module-manifest.ts', 'src/sim/systemsCore.ts'];
const integrationPaths = ['src/controls.ts', ...integrationChangedPaths].sort();

function integrationDelta() {
  const previousRows = [...integrationChangedPaths, 'src/world/cityGeometry.ts'].map(path => ({
    path, sha256: '1'.repeat(64), byteLength: 10,
  }));
  const records = previousRows.map(row => integrationChangedPaths.includes(row.path)
    ? { ...row, sha256: '2'.repeat(64), byteLength: 11 } : { ...row });
  records.push({ path: 'src/controls.ts', sha256: '3'.repeat(64), byteLength: 12 });
  const priorReceipt = structuredClone(legacyFixture.freshCaptureProof.sourceRebindingReceipt);
  priorReceipt.stage = 'open-city-t3-s2';
  priorReceipt.currentManifestDigest = integrationPriorDigest;
  return { previousRows, manifest: { digest: s3Digest, records }, priorReceipt };
}

function fixtureReceipts(): Receipt[] {
  return [
    structuredClone(legacyFixture.freshCaptureProof.sourceRebindingReceipt),
    structuredClone(authoringFixture.freshCaptureProof.sourceRebindingReceipt),
    structuredClone(retainedFixture.sourceRebindingReceipt),
  ];
}

function lineage(stage: Stage, previousStage: Stage, priorDigest: string, manifestDigest: string): StageLineage {
  const receipts = fixtureReceipts();
  for (const receipt of receipts) {
    receipt.stage = previousStage;
    receipt.currentManifestDigest = priorDigest;
  }
  return { stage, manifestDigest, legacyDigest: priorDigest, authoringDigest: priorDigest,
    retainedDigest: priorDigest, receipts };
}

describe('volume recorder control and contact source delta', () => {
  // @lab-companion volumeStageRecorder.test.ts#has three real receipt controls with a fixed schema and valid stage
  it('records the exact S2 control and contact delta with all four source paths', () => {
    const input = integrationDelta();
    const actual = assertSourceDelta(input.previousRows, input.manifest, input.priorReceipt, 'open-city-t3-s2');
    expect(actual.paths).toEqual(integrationPaths);
    expect(actual.isRepeat).toBe(false);
  });

  // @lab-companion volumeStageRecorder.test.ts#has three real receipt controls with a fixed schema and valid stage
  it.each(['open-city-t3-s1', 'open-city-t3-s3'] as const)('rejects the source addition at %s', stage => {
    const input = integrationDelta();
    expect(() => assertSourceDelta(input.previousRows, input.manifest, input.priorReceipt, stage)).toThrow();
  });

  // @lab-companion volumeStageRecorder.test.ts#has three real receipt controls with a fixed schema and valid stage
  it.each(['open-city-t3-s1', 'open-city-t3-s3'] as const)('rejects an integration with a prior %s receipt', stage => {
    const input = integrationDelta();
    input.priorReceipt.stage = stage;
    expect(() => assertSourceDelta(input.previousRows, input.manifest, input.priorReceipt, 'open-city-t3-s2')).toThrow();
  });

  // @lab-companion volumeStageRecorder.test.ts#has three real receipt controls with a fixed schema and valid stage
  it('rejects an integration with a different prior source digest', () => {
    const input = integrationDelta();
    input.priorReceipt.currentManifestDigest = s2Digest;
    expect(() => assertSourceDelta(input.previousRows, input.manifest, input.priorReceipt, 'open-city-t3-s2')).toThrow();
  });

  // @lab-companion volumeStageRecorder.test.ts#has three real receipt controls with a fixed schema and valid stage
  it('rejects an integration with no prior source receipt', () => {
    const input = integrationDelta();
    expect(() => assertSourceDelta(input.previousRows, input.manifest, undefined, 'open-city-t3-s2')).toThrow();
  });

  // @lab-companion volumeStageRecorder.test.ts#has three real receipt controls with a fixed schema and valid stage
  it.each(integrationChangedPaths)('rejects an integration without the declared change to %s', path => {
    const input = integrationDelta();
    const original = input.previousRows.find(row => row.path === path)!;
    input.manifest.records = input.manifest.records.map(row => row.path === path ? { ...original } : row);
    expect(() => assertSourceDelta(input.previousRows, input.manifest, input.priorReceipt, 'open-city-t3-s2')).toThrow();
  });

  // @lab-companion volumeStageRecorder.test.ts#has three real receipt controls with a fixed schema and valid stage
  it('rejects an integration with an extra changed source', () => {
    const input = integrationDelta();
    input.manifest.records.find(row => row.path === 'src/world/cityGeometry.ts')!.sha256 = '4'.repeat(64);
    expect(() => assertSourceDelta(input.previousRows, input.manifest, input.priorReceipt, 'open-city-t3-s2')).toThrow();
  });

  // @lab-companion volumeStageRecorder.test.ts#has three real receipt controls with a fixed schema and valid stage
  it('rejects an integration with an extra added source', () => {
    const input = integrationDelta();
    input.manifest.records.push({ path: 'src/extra.ts', sha256: '4'.repeat(64), byteLength: 12 });
    expect(() => assertSourceDelta(input.previousRows, input.manifest, input.priorReceipt, 'open-city-t3-s2')).toThrow();
  });

  // @lab-companion volumeStageRecorder.test.ts#has three real receipt controls with a fixed schema and valid stage
  it('rejects an integration with a different added source', () => {
    const input = integrationDelta();
    input.manifest.records.find(row => row.path === 'src/controls.ts')!.path = 'src/extra.ts';
    expect(() => assertSourceDelta(input.previousRows, input.manifest, input.priorReceipt, 'open-city-t3-s2')).toThrow();
  });

  // @lab-companion volumeStageRecorder.test.ts#has three real receipt controls with a fixed schema and valid stage
  it('rejects an integration with a removed source', () => {
    const input = integrationDelta();
    input.manifest.records = input.manifest.records.filter(row => row.path !== 'src/world/cityGeometry.ts');
    expect(() => assertSourceDelta(input.previousRows, input.manifest, input.priorReceipt, 'open-city-t3-s2')).toThrow();
  });

  // @lab-companion volumeStageRecorder.test.ts#has three real receipt controls with a fixed schema and valid stage
  it('keeps ordinary S2 source rebinding without source additions', () => {
    const input = integrationDelta();
    input.manifest.records = input.manifest.records.filter(row => row.path !== 'src/controls.ts');
    input.priorReceipt.currentManifestDigest = s2Digest;
    const actual = assertSourceDelta(input.previousRows, input.manifest, input.priorReceipt, 'open-city-t3-s2');
    expect(actual.paths).toEqual([...integrationChangedPaths].sort());
    expect(actual.isRepeat).toBe(false);
  });
});

const t4ControlsPriorDigest = '86a5fb3a8278c1cbdc90ec3bf55d170f7b74ca568a20690553147742fa3a57b0';
const t4ControlsPaths = [
  'src/controls.ts',
  'src/main.ts',
  'src/sim/identity.ts',
  'src/sim/input.ts',
  'src/sim/module-manifest.ts',
  'src/sim/session.ts',
  'src/sim/systemsCore.ts',
  'src/ui/hud.ts',
];
const t4ControlsManifestDigest = createHash('sha256').update('volume-stage-recorder-t4-controls').digest('hex');

function controlsDelta() {
  const previousRows = [...t4ControlsPaths, 'src/world/cityGeometry.ts'].map(path => ({
    path, sha256: '1'.repeat(64), byteLength: 10,
  }));
  const records = previousRows.map(row => t4ControlsPaths.includes(row.path)
    ? { ...row, sha256: '2'.repeat(64), byteLength: 11 } : { ...row });
  const priorReceipt = structuredClone(legacyFixture.freshCaptureProof.sourceRebindingReceipt);
  priorReceipt.stage = 'open-city-t4-traffic-webs';
  priorReceipt.currentManifestDigest = t4ControlsPriorDigest;
  return { previousRows, manifest: { digest: t4ControlsManifestDigest, records }, priorReceipt };
}

describe('volume recorder T4 controls integration source delta', () => {
  // @lab-companion volumeStageRecorder.test.ts#has three real receipt controls with a fixed schema and valid stage
  it('records the exact T4 controls integration delta with all eight source paths', () => {
    const input = controlsDelta();
    const actual = assertSourceDelta(input.previousRows, input.manifest, input.priorReceipt, 'open-city-t4-traffic-webs');
    expect(actual.paths.length, 'T4 controls population: eight changed paths').toBeGreaterThanOrEqual(8);
    expect(actual.paths).toEqual(t4ControlsPaths);
    expect(actual.isRepeat).toBe(false);
  });

  // @lab-companion volumeStageRecorder.test.ts#has three real receipt controls with a fixed schema and valid stage
  it('accepts an idempotent repeat of the T4 controls integration', () => {
    const input = controlsDelta();
    input.manifest.records = input.previousRows.map(row => ({ ...row }));
    input.priorReceipt.currentManifestDigest = input.manifest.digest;
    input.priorReceipt.sourceReboundPaths = [...t4ControlsPaths];
    const actual = assertSourceDelta(input.previousRows, input.manifest, input.priorReceipt, 'open-city-t4-traffic-webs');
    expect(actual.paths.length, 'T4 controls population: eight rebound paths on repeat').toBeGreaterThanOrEqual(8);
    expect(actual.paths).toEqual(t4ControlsPaths);
    expect(actual.isRepeat).toBe(true);
  });

  // @lab-companion volumeStageRecorder.test.ts#has three real receipt controls with a fixed schema and valid stage
  it.each(['open-city-t3-s1', 'open-city-t3-s2', 'open-city-t3-s3'] as const)('rejects the controls integration at %s', stage => {
    const input = controlsDelta();
    expect(() => assertSourceDelta(input.previousRows, input.manifest, input.priorReceipt, stage)).toThrow();
  });

  // @lab-companion volumeStageRecorder.test.ts#has three real receipt controls with a fixed schema and valid stage
  it.each(['open-city-t3-s1', 'open-city-t3-s2', 'open-city-t3-s3'] as const)('rejects an integration with a prior %s receipt', stage => {
    const input = controlsDelta();
    input.priorReceipt.stage = stage;
    expect(() => assertSourceDelta(input.previousRows, input.manifest, input.priorReceipt, 'open-city-t4-traffic-webs')).toThrow();
  });

  // @lab-companion volumeStageRecorder.test.ts#has three real receipt controls with a fixed schema and valid stage
  it('rejects an integration with a different prior source digest', () => {
    const input = controlsDelta();
    input.priorReceipt.currentManifestDigest = s2Digest;
    expect(() => assertSourceDelta(input.previousRows, input.manifest, input.priorReceipt, 'open-city-t4-traffic-webs')).toThrow();
  });

  // @lab-companion volumeStageRecorder.test.ts#has three real receipt controls with a fixed schema and valid stage
  it('rejects an integration with no prior source receipt', () => {
    const input = controlsDelta();
    expect(() => assertSourceDelta(input.previousRows, input.manifest, undefined, 'open-city-t4-traffic-webs')).toThrow();
  });

  // @lab-companion volumeStageRecorder.test.ts#has three real receipt controls with a fixed schema and valid stage
  it.each(t4ControlsPaths)('rejects an integration without the declared change to %s', path => {
    const input = controlsDelta();
    const original = input.previousRows.find(row => row.path === path)!;
    input.manifest.records = input.manifest.records.map(row => row.path === path ? { ...original } : row);
    expect(() => assertSourceDelta(input.previousRows, input.manifest, input.priorReceipt, 'open-city-t4-traffic-webs')).toThrow();
  });

  // @lab-companion volumeStageRecorder.test.ts#has three real receipt controls with a fixed schema and valid stage
  it('rejects an integration with an extra changed source', () => {
    const input = controlsDelta();
    input.manifest.records.find(row => row.path === 'src/world/cityGeometry.ts')!.sha256 = '4'.repeat(64);
    expect(() => assertSourceDelta(input.previousRows, input.manifest, input.priorReceipt, 'open-city-t4-traffic-webs')).toThrow();
  });

  // @lab-companion volumeStageRecorder.test.ts#has three real receipt controls with a fixed schema and valid stage
  it('rejects an integration with an extra added source', () => {
    const input = controlsDelta();
    input.manifest.records.push({ path: 'src/extra.ts', sha256: '4'.repeat(64), byteLength: 12 });
    expect(() => assertSourceDelta(input.previousRows, input.manifest, input.priorReceipt, 'open-city-t4-traffic-webs')).toThrow();
  });

  // @lab-companion volumeStageRecorder.test.ts#has three real receipt controls with a fixed schema and valid stage
  it('rejects an integration with a removed source', () => {
    const input = controlsDelta();
    input.manifest.records = input.manifest.records.filter(row => row.path !== 'src/world/cityGeometry.ts');
    expect(() => assertSourceDelta(input.previousRows, input.manifest, input.priorReceipt, 'open-city-t4-traffic-webs')).toThrow();
  });

  // @lab-companion volumeStageRecorder.test.ts#has three real receipt controls with a fixed schema and valid stage
  it('rejects an idempotent repeat with a divergent source digest', () => {
    const input = controlsDelta();
    input.manifest.records = input.previousRows.map(row => ({ ...row }));
    input.priorReceipt.currentManifestDigest = s2Digest;
    input.priorReceipt.sourceReboundPaths = [...t4ControlsPaths];
    expect(() => assertSourceDelta(input.previousRows, input.manifest, input.priorReceipt, 'open-city-t4-traffic-webs')).toThrow();
  });

  // @lab-companion volumeStageRecorder.test.ts#has three real receipt controls with a fixed schema and valid stage
  it('rejects an idempotent repeat with a divergent prior stage', () => {
    const input = controlsDelta();
    input.manifest.records = input.previousRows.map(row => ({ ...row }));
    input.priorReceipt.stage = 'open-city-t3-s2';
    input.priorReceipt.currentManifestDigest = input.manifest.digest;
    input.priorReceipt.sourceReboundPaths = [...t4ControlsPaths];
    expect(() => assertSourceDelta(input.previousRows, input.manifest, input.priorReceipt, 'open-city-t4-traffic-webs')).toThrow();
  });
});

describe('volume recorder stage lineage', () => {
  // @lab-companion volumeStageRecorder.test.ts#has three real receipt controls with a fixed schema and valid stage
  it('has three real receipt controls with a fixed schema and valid stage', () => {
    const receipts = fixtureReceipts();
    expect(receipts).toHaveLength(3);
    for (const receipt of receipts) {
      expect(receipt.schema).toBe('r36/t3-source-rebinding/v1');
      expect(receipt.stage).toMatch(/^(open-city-t3-s[123]|open-city-t4-traffic-webs|city-lighting-continuity|world-rain-continuity|world-facade-selection|facade-work-budget|controls-v2-rain-integration|altitude-fog-continuity|off-corridor-flow|controller-rain-integration)$/);
      expect(receipt.currentManifestDigest).toBe(s1Digest);
      expect(receipt.verification.freshProcesses).toBe(2);
      expect(receipt.verification.equalBytes).toBe(true);
      expect(receipt.verification.equalValues).toBe(true);
      expect(receipt.verification.physicalLayoutSignature).toBe('8eb64309695b5d05339f1446ef08665d6b41b50eb60f6c9ed7c330d015230333');
    }
    expect(authoringFixture.boundSourceManifestDigest).toBe(s1Digest);
    expect(retainedFixture.boundSourceManifestDigest).toBe(s1Digest);
    expect(s2Digest).not.toBe(s1Digest);
    expect(s3Digest).not.toBe(s2Digest);
  });

  // @lab-companion volumeStageRecorder.test.ts#has three real receipt controls with a fixed schema and valid stage
  it('accepts the original source exception for S1', () => {
    const input = lineage('open-city-t3-s1', 'open-city-t3-s1', initialD3Digest, s1Digest);
    input.retainedDigest = legacyFixture.freshCaptureProof.sourceRebindingReceipt.priorRetainedManifestDigest;
    input.receipts = [undefined, undefined, undefined];
    expect(() => assertStageLineage(input)).not.toThrow();
  });

  // @lab-companion volumeStageRecorder.test.ts#has three real receipt controls with a fixed schema and valid stage
  it.each([
    ['open-city-t3-s2', 'open-city-t3-s1', s1Digest, s2Digest],
    ['open-city-t3-s3', 'open-city-t3-s2', s2Digest, s3Digest],
  ] as const)('accepts %s after %s', (stage, previousStage, priorDigest, manifestDigest) => {
    expect(() => assertStageLineage(lineage(stage, previousStage, priorDigest, manifestDigest))).not.toThrow();
  });

  // @lab-companion volumeStageRecorder.test.ts#has three real receipt controls with a fixed schema and valid stage
  it.each(['open-city-t3-s1', 'open-city-t3-s2', 'open-city-t3-s3'] as const)(
    'accepts a deliberate source re-record of %s', stage => {
      expect(() => assertStageLineage(lineage(stage, stage, s1Digest, s2Digest))).not.toThrow();
    });

  // @lab-companion volumeStageRecorder.test.ts#has three real receipt controls with a fixed schema and valid stage
  it.each(['open-city-t3-s1', 'open-city-t3-s2', 'open-city-t3-s3'] as const)(
    'accepts an idempotent current-digest repeat of %s', stage => {
      expect(() => assertStageLineage(lineage(stage, stage, s2Digest, s2Digest))).not.toThrow();
    });

  // @lab-companion volumeStageRecorder.test.ts#has three real receipt controls with a fixed schema and valid stage
  it.each([0, 1, 2])('rejects missing receipt %i', index => {
    const input = lineage('open-city-t3-s2', 'open-city-t3-s1', s1Digest, s2Digest);
    input.receipts[index] = undefined;
    expect(() => assertStageLineage(input)).toThrow();
  });

  // @lab-companion volumeStageRecorder.test.ts#has three real receipt controls with a fixed schema and valid stage
  it('rejects a removed receipt rather than accepting the remaining receipts', () => {
    const input = lineage('open-city-t3-s2', 'open-city-t3-s1', s1Digest, s2Digest);
    input.receipts.splice(1, 1);
    expect(() => assertStageLineage(input)).toThrow();
  });

  // @lab-companion volumeStageRecorder.test.ts#has three real receipt controls with a fixed schema and valid stage
  it('rejects a null receipt', () => {
    const input = lineage('open-city-t3-s2', 'open-city-t3-s1', s1Digest, s2Digest);
    input.receipts[1] = null;
    expect(() => assertStageLineage(input)).toThrow();
  });

  // @lab-companion volumeStageRecorder.test.ts#has three real receipt controls with a fixed schema and valid stage
  it.each(['legacyDigest', 'authoringDigest', 'retainedDigest'] as const)(
    'rejects a divergent %s', field => {
      const input = lineage('open-city-t3-s2', 'open-city-t3-s1', s1Digest, s2Digest);
      input[field] = s3Digest;
      expect(() => assertStageLineage(input)).toThrow();
    });

  // @lab-companion volumeStageRecorder.test.ts#has three real receipt controls with a fixed schema and valid stage
  it.each([0, 1, 2])('rejects receipt %i with a digest that differs from the prior fixtures', index => {
    const input = lineage('open-city-t3-s2', 'open-city-t3-s1', s1Digest, s2Digest);
    input.receipts[index]!.currentManifestDigest = s2Digest;
    expect(() => assertStageLineage(input)).toThrow();
  });

  // @lab-companion volumeStageRecorder.test.ts#has three real receipt controls with a fixed schema and valid stage
  it.each([0, 1, 2])('rejects divergent receipt stage %i', index => {
    const input = lineage('open-city-t3-s2', 'open-city-t3-s1', s1Digest, s2Digest);
    input.receipts[index]!.stage = 'open-city-t3-s2';
    expect(() => assertStageLineage(input)).toThrow();
  });

  for (const index of [0, 1, 2]) {
    describe(`receipt ${index} verification`, () => {
      // @lab-companion volumeStageRecorder.test.ts#has three real receipt controls with a fixed schema and valid stage
      it('rejects a different receipt schema', () => {
        const input = lineage('open-city-t3-s2', 'open-city-t3-s1', s1Digest, s2Digest);
        input.receipts[index]!.schema = 'r36/t3-source-rebinding/v0';
        expect(() => assertStageLineage(input)).toThrow();
      });

      // @lab-companion volumeStageRecorder.test.ts#has three real receipt controls with a fixed schema and valid stage
      it('rejects missing verification evidence', () => {
        const input = lineage('open-city-t3-s2', 'open-city-t3-s1', s1Digest, s2Digest);
        Reflect.deleteProperty(input.receipts[index]!, 'verification');
        expect(() => assertStageLineage(input)).toThrow();
      });

      // @lab-companion volumeStageRecorder.test.ts#has three real receipt controls with a fixed schema and valid stage
      it('rejects evidence from only one fresh process', () => {
        const input = lineage('open-city-t3-s2', 'open-city-t3-s1', s1Digest, s2Digest);
        input.receipts[index]!.verification.freshProcesses = 1;
        expect(() => assertStageLineage(input)).toThrow();
      });

      // @lab-companion volumeStageRecorder.test.ts#has three real receipt controls with a fixed schema and valid stage
      it('rejects unequal capture bytes', () => {
        const input = lineage('open-city-t3-s2', 'open-city-t3-s1', s1Digest, s2Digest);
        input.receipts[index]!.verification.equalBytes = false;
        expect(() => assertStageLineage(input)).toThrow();
      });

      // @lab-companion volumeStageRecorder.test.ts#has three real receipt controls with a fixed schema and valid stage
      it('rejects unequal capture values', () => {
        const input = lineage('open-city-t3-s2', 'open-city-t3-s1', s1Digest, s2Digest);
        input.receipts[index]!.verification.equalValues = false;
        expect(() => assertStageLineage(input)).toThrow();
      });

      // @lab-companion volumeStageRecorder.test.ts#has three real receipt controls with a fixed schema and valid stage
      it('rejects a different physical layout signature', () => {
        const input = lineage('open-city-t3-s2', 'open-city-t3-s1', s1Digest, s2Digest);
        input.receipts[index]!.verification.physicalLayoutSignature = s2Digest;
        expect(() => assertStageLineage(input)).toThrow();
      });
    });
  }

  // @lab-companion volumeStageRecorder.test.ts#has three real receipt controls with a fixed schema and valid stage
  it('rejects S1 to S3 without an S2 receipt', () => {
    expect(() => assertStageLineage(lineage('open-city-t3-s3', 'open-city-t3-s1', s1Digest, s3Digest))).toThrow();
  });

  // @lab-companion volumeStageRecorder.test.ts#has three real receipt controls with a fixed schema and valid stage
  it('rejects a prior stage newer than the requested stage', () => {
    expect(() => assertStageLineage(lineage('open-city-t3-s2', 'open-city-t3-s3', s3Digest, s2Digest))).toThrow();
  });

  // @lab-companion volumeStageRecorder.test.ts#has three real receipt controls with a fixed schema and valid stage
  it('rejects the original source exception at S2', () => {
    const input = lineage('open-city-t3-s2', 'open-city-t3-s1', initialD3Digest, s2Digest);
    input.receipts = [undefined, undefined, undefined];
    expect(() => assertStageLineage(input)).toThrow();
  });

  // @lab-companion volumeStageRecorder.test.ts#has three real receipt controls with a fixed schema and valid stage
  it('rejects a current-digest repeat when receipt stages differ', () => {
    const input = lineage('open-city-t3-s2', 'open-city-t3-s2', s2Digest, s2Digest);
    input.receipts[2]!.stage = 'open-city-t3-s1';
    expect(() => assertStageLineage(input)).toThrow();
  });

  // @lab-companion volumeStageRecorder.test.ts#has three real receipt controls with a fixed schema and valid stage
  it('rejects stage advancement without a source change', () => {
    expect(() => assertStageLineage(lineage('open-city-t3-s2', 'open-city-t3-s1', s1Digest, s1Digest))).toThrow();
  });
  // @lab-companion volumeStageRecorder.test.ts#has three real receipt controls with a fixed schema and valid stage
  it('accepts traffic source rebinding after the fixed S2 stage', () => {
    expect(() => assertStageLineage(lineage('open-city-t4-traffic-webs', 'open-city-t3-s2', s2Digest, s3Digest))).not.toThrow();
    expect(() => assertStageLineage(lineage('open-city-t4-traffic-webs', 'open-city-t3-s1', s1Digest, s3Digest))).toThrow();
    expect(() => assertStageLineage(lineage('open-city-t4-traffic-webs', 'open-city-t3-s3', s3Digest, s2Digest))).toThrow();
    expect(() => assertStageLineage(lineage('open-city-t4-traffic-webs', 'open-city-t4-traffic-webs', s2Digest, s3Digest))).not.toThrow();
  });

  it('permits the new traffic module and rejects sim or bounds source changes at T4', () => {
    const { assertSourceDelta } = require('../tools/record-volume-migrations.cjs');
    const before = [{ path: 'src/main.ts', sha256: 'before', byteLength: 1 }];
    const records = [{ path: 'src/main.ts', sha256: 'after', byteLength: 2 },
      { path: 'src/render/trafficWebs.ts', sha256: 'new', byteLength: 3 }];
    const result = assertSourceDelta(before, { records }, null, 'open-city-t4-traffic-webs');
    expect(result.paths.length, 'T4 source population: changed main and new web module').toBe(2);
    expect(result.paths).toEqual(['src/main.ts', 'src/render/trafficWebs.ts']);
    for (const path of ['src/sim/bounds.ts', 'src/sim/derive.ts', 'src/world/flightBounds.ts']) {
      expect(() => assertSourceDelta(before, { records: [...records, { path, sha256: 'new', byteLength: 4 }] }, null, 'open-city-t4-traffic-webs')).toThrow();
      expect(() => assertSourceDelta([...before, { path, sha256: 'before', byteLength: 4 }], { records: [...records, { path, sha256: 'after', byteLength: 5 }] }, null, 'open-city-t4-traffic-webs')).toThrow();
    }
  });

});

const continuityStages = [
  { stage: 'city-lighting-continuity', predecessor: 'open-city-t4-traffic-webs', skipped: 'open-city-t3-s2',
    paths: ['src/render/atmosphere.ts', 'src/render/city.ts'] },
  { stage: 'world-rain-continuity', predecessor: 'city-lighting-continuity', skipped: 'open-city-t4-traffic-webs',
    paths: ['src/render/atmosphere.ts', 'src/render/city.ts', 'src/render/scene.ts', 'src/render/volumeFog.ts'] },
  { stage: 'world-facade-selection', predecessor: 'world-rain-continuity', skipped: 'city-lighting-continuity',
    paths: ['src/render/city.ts'] },
  { stage: 'facade-work-budget', predecessor: 'world-facade-selection', skipped: 'world-rain-continuity',
    paths: ['src/render/city.ts'] },
] as const;
type ContinuityCase = typeof continuityStages[number];

function continuityDelta(spec: ContinuityCase) {
  const previousRows = ['src/render/atmosphere.ts', 'src/render/city.ts', 'src/render/scene.ts',
    'src/render/volumeFog.ts', 'src/world/cityGeometry.ts'].map(path => ({ path, sha256: '1'.repeat(64), byteLength: 10 }));
  const records = previousRows.map(row => (spec.paths as readonly string[]).includes(row.path)
    ? { ...row, sha256: '2'.repeat(64), byteLength: 11 } : { ...row });
  const digest = createHash('sha256').update(`source-stage-${spec.stage}`).digest('hex');
  const priorReceipt = fixtureReceipts()[0]!;
  priorReceipt.stage = spec.predecessor;
  priorReceipt.currentManifestDigest = s3Digest;
  return { previousRows, manifest: { digest, records }, priorReceipt };
}

function assertContinuitySourcePopulation(input: ReturnType<typeof continuityDelta>): void {
  expect(input.previousRows.length, 'LAB-CONTINUITY-PRIOR-SOURCE-POPULATION').toBeGreaterThanOrEqual(5);
  expect(input.manifest.records.length, 'LAB-CONTINUITY-CURRENT-SOURCE-POPULATION').toBeGreaterThanOrEqual(4);
}

function assertContinuityReceiptPopulation(input: StageLineage): void {
  expect(input.receipts.length, 'LAB-CONTINUITY-RECEIPT-POPULATION').toBeGreaterThanOrEqual(3);
}

describe.each(continuityStages)('$stage source boundary', spec => {
  it('accepts exactly the declared source changes', () => {
    const input = continuityDelta(spec);
    assertContinuitySourcePopulation(input);
    const actual = assertSourceDelta(input.previousRows, input.manifest, input.priorReceipt, spec.stage);
    expect(actual.paths).toEqual([...spec.paths].sort());
    expect(actual.isRepeat).toBe(false);
  });

  it('rejects each missing declared source change', () => {
    for (const path of spec.paths) {
      const input = continuityDelta(spec);
      const original = input.previousRows.find(row => row.path === path)!;
      input.manifest.records = input.manifest.records.map(row => row.path === path ? { ...original } : row);
      assertContinuitySourcePopulation(input);
      expect(() => assertSourceDelta(input.previousRows, input.manifest, input.priorReceipt, spec.stage)).toThrow();
    }
  });

  it('rejects an extra changed source path', () => {
    const input = continuityDelta(spec);
    input.manifest.records.find(row => row.path === 'src/world/cityGeometry.ts')!.sha256 = '3'.repeat(64);
    assertContinuitySourcePopulation(input);
    expect(() => assertSourceDelta(input.previousRows, input.manifest, input.priorReceipt, spec.stage)).toThrow();
  });

  it('rejects a source addition', () => {
    const input = continuityDelta(spec);
    input.manifest.records.push({ path: 'src/render/extra.ts', sha256: '3'.repeat(64), byteLength: 12 });
    assertContinuitySourcePopulation(input);
    expect(() => assertSourceDelta(input.previousRows, input.manifest, input.priorReceipt, spec.stage)).toThrow();
  });

  it('rejects removal of any declared or unchanged source', () => {
    for (const removed of continuityDelta(spec).previousRows) {
      const input = continuityDelta(spec);
      input.manifest.records = input.manifest.records.filter(row => row.path !== removed.path);
      assertContinuitySourcePopulation(input);
      expect(() => assertSourceDelta(input.previousRows, input.manifest, input.priorReceipt, spec.stage)).toThrow();
    }
  });

  it('accepts its immediate predecessor receipts', () => {
    const input = lineage(spec.stage, spec.predecessor, s2Digest, s3Digest);
    assertContinuityReceiptPopulation(input);
    expect(() => assertStageLineage(input)).not.toThrow();
  });

  it('rejects receipts that skip its immediate predecessor', () => {
    const input = lineage(spec.stage, spec.skipped, s2Digest, s3Digest);
    assertContinuityReceiptPopulation(input);
    expect(() => assertStageLineage(input)).toThrow();
  });

  it('accepts a current-stage source re-record and matching digest repeat', () => {
    const rebound = lineage(spec.stage, spec.stage, s2Digest, s3Digest);
    const repeated = lineage(spec.stage, spec.stage, s3Digest, s3Digest);
    assertContinuityReceiptPopulation(rebound);
    assertContinuityReceiptPopulation(repeated);
    expect(() => assertStageLineage(rebound)).not.toThrow();
    expect(() => assertStageLineage(repeated)).not.toThrow();
  });

  it('retains the path receipt on an exact source repeat', () => {
    const input = continuityDelta(spec);
    input.previousRows = input.manifest.records.map(row => ({ ...row }));
    input.priorReceipt.stage = spec.stage;
    input.priorReceipt.currentManifestDigest = input.manifest.digest;
    input.priorReceipt.sourceReboundPaths = [...spec.paths];
    assertContinuitySourcePopulation(input);
    const actual = assertSourceDelta(input.previousRows, input.manifest, input.priorReceipt, spec.stage);
    expect(actual.paths).toEqual([...spec.paths]);
    expect(actual.isRepeat).toBe(true);
  });

  it.each(['receipt', 'stage', 'digest', 'paths'] as const)('rejects a source repeat with invalid %s evidence', fault => {
    const input = continuityDelta(spec);
    input.previousRows = input.manifest.records.map(row => ({ ...row }));
    input.priorReceipt.stage = spec.stage;
    input.priorReceipt.currentManifestDigest = input.manifest.digest;
    input.priorReceipt.sourceReboundPaths = [...spec.paths];
    assertContinuitySourcePopulation(input);
    if (fault === 'stage') input.priorReceipt.stage = spec.predecessor;
    if (fault === 'digest') input.priorReceipt.currentManifestDigest = s2Digest;
    if (fault === 'paths') Reflect.deleteProperty(input.priorReceipt, 'sourceReboundPaths');
    expect(() => assertSourceDelta(input.previousRows, input.manifest,
      fault === 'receipt' ? undefined : input.priorReceipt, spec.stage)).toThrow();
  });
});

interface DeclaredDeltaContext {
  stage: Stage;
  changedSorted: string[];
  added: string[];
  removed: string[];
}

interface DeclaredDeltaEntry {
  scope: 'delta' | 'stage';
  stage: Stage;
  previous?: Stage;
  paths?: readonly string[];
  priorDigest?: string;
  changedPaths?: readonly string[];
  addedPaths?: readonly string[];
  matches: (context: DeclaredDeltaContext) => boolean;
  validate: (context: DeclaredDeltaContext) => readonly string[];
}

const { DECLARED_DELTA_REGISTRY } = require('../tools/record-volume-migrations.cjs') as {
  DECLARED_DELTA_REGISTRY: Record<string, DeclaredDeltaEntry>;
};

const controlsV2PriorDigest = '0ccc4a59c53bc43100602fb44807fe8de8f61a609a04391f7c362a899beceef0';
const controlsV2ChangedPaths = ['src/controls.ts', 'src/main.ts', 'src/ui/hud.ts'];
const controlsV2AddedPath = 'src/render/mouseFlight.ts';
const controlsV2Paths = [...controlsV2ChangedPaths, controlsV2AddedPath].sort();
const controlsV2Digest = createHash('sha256').update('volume-recorder-controls-v2').digest('hex');
const protectedSimPaths = ['src/sim/systems.ts', 'src/sim/systemsCore.ts', 'src/sim/session.ts',
  'src/sim/input.ts', 'src/sim/identity.ts', 'src/sim/module-manifest.ts'];

function controlsV2Delta() {
  const previousRows = [...controlsV2ChangedPaths, ...protectedSimPaths, 'src/world/cityGeometry.ts'].map(path => ({
    path, sha256: '1'.repeat(64), byteLength: 10,
  }));
  const records = previousRows.map(row => controlsV2ChangedPaths.includes(row.path)
    ? { ...row, sha256: '2'.repeat(64), byteLength: 11 } : { ...row });
  records.push({ path: controlsV2AddedPath, sha256: '3'.repeat(64), byteLength: 12 });
  const priorReceipt = structuredClone(legacyFixture.freshCaptureProof.sourceRebindingReceipt);
  priorReceipt.stage = 'open-city-t4-traffic-webs';
  priorReceipt.currentManifestDigest = controlsV2PriorDigest;
  return { previousRows, manifest: { digest: controlsV2Digest, records }, priorReceipt };
}


const expectedRegistryFamilies = {
  'off-corridor-flow': {
    scope: 'stage', stage: 'off-corridor-flow', previous: 'controls-v2-rain-integration',
    priorDigest: '6b50ffcb621b29cbdc6c743d66f19e453c5ec307fdc28b0cc9c88aa253ad88d8',
    paths: ['src/render/traffic.ts', 'src/render/trafficAppearanceModel.ts', 'src/render/trafficWebs.ts'],
  },
  'controller-rain-integration': {
    scope: 'stage', stage: 'controller-rain-integration', previous: 'controls-v2-rain-integration',
    priorDigest: '6b50ffcb621b29cbdc6c743d66f19e453c5ec307fdc28b0cc9c88aa253ad88d8',
    changedPaths: ['src/controls.ts', 'src/main.ts', 'src/ui/hud.ts'],
    addedPaths: ['src/controller.ts'],
    paths: ['src/controller.ts', 'src/controls.ts', 'src/main.ts', 'src/ui/hud.ts'],
  },
  'controls-v2': {
    scope: 'delta', stage: 'open-city-t4-traffic-webs',
    priorDigest: controlsV2PriorDigest,
    changedPaths: controlsV2ChangedPaths, addedPaths: [controlsV2AddedPath], paths: controlsV2Paths,
  },
  'controls-v2-rain-integration': {
    scope: 'stage', stage: 'controls-v2-rain-integration', previous: 'open-city-t4-traffic-webs',
    priorDigest: '3c418b4f82e3290e9a3e6a2340a2c315fd4fbb21da154ad0d6960c16a4d4bb53',
    paths: ['src/render/atmosphere.ts', 'src/render/city.ts', 'src/render/scene.ts', 'src/render/volumeFog.ts'],
  },
  'altitude-fog-continuity': {
    scope: 'stage', stage: 'altitude-fog-continuity', previous: 'controls-v2-rain-integration',
    paths: ['src/render/volumeFog.ts'],
  },
  't4-controls': {
    scope: 'delta',
    stage: 'open-city-t4-traffic-webs',
    priorDigest: '86a5fb3a8278c1cbdc90ec3bf55d170f7b74ca568a20690553147742fa3a57b0',
    paths: ['src/controls.ts', 'src/main.ts', 'src/sim/identity.ts', 'src/sim/input.ts',
      'src/sim/module-manifest.ts', 'src/sim/session.ts', 'src/sim/systemsCore.ts', 'src/ui/hud.ts'],
  },
  'open-city-t3-s2-control-contact': {
    scope: 'delta',
    stage: 'open-city-t3-s2',
    priorDigest: '082e4a7ebf811434ba13f9a95d5f9659e726df1572dfd78c1c988968fdfe1d14',
    changedPaths: ['src/main.ts', 'src/sim/module-manifest.ts', 'src/sim/systemsCore.ts'],
    addedPaths: ['src/controls.ts'],
    paths: ['src/controls.ts', 'src/main.ts', 'src/sim/module-manifest.ts', 'src/sim/systemsCore.ts'],
  },
  'open-city-t3-s1': {
    scope: 'stage',
    stage: 'open-city-t3-s1',
    paths: ['src/render/cameraRig.ts', 'src/sim/bounds.ts', 'src/sim/module-manifest.ts', 'src/world/flightBounds.ts'],
  },
  'open-city-t3-s2': { scope: 'stage', stage: 'open-city-t3-s2' },
  'open-city-t3-s3': { scope: 'stage', stage: 'open-city-t3-s3' },
  'open-city-t4-traffic-webs': {
    scope: 'stage',
    stage: 'open-city-t4-traffic-webs', previous: 'open-city-t3-s2',
    paths: ['src/main.ts', 'src/render/traffic.ts', 'src/render/trafficBlockClearance.ts',
      'src/render/trafficStreams.ts', 'src/render/trafficTypes.ts', 'src/render/trafficWebs.ts'],
  },
  'city-lighting-continuity': {
    scope: 'stage',
    stage: 'city-lighting-continuity', previous: 'open-city-t4-traffic-webs',
    paths: ['src/render/atmosphere.ts', 'src/render/city.ts'],
  },
  'world-rain-continuity': {
    scope: 'stage',
    stage: 'world-rain-continuity', previous: 'city-lighting-continuity',
    paths: ['src/render/atmosphere.ts', 'src/render/city.ts', 'src/render/scene.ts', 'src/render/volumeFog.ts'],
  },
  'world-facade-selection': {
    scope: 'stage',
    stage: 'world-facade-selection', previous: 'world-rain-continuity', paths: ['src/render/city.ts'],
  },
  'facade-work-budget': {
    scope: 'stage',
    stage: 'facade-work-budget', previous: 'world-facade-selection', paths: ['src/render/city.ts'],
  },
  'controller-flight': {
    scope: 'delta', stage: 'world-rain-continuity',
    priorDigest: '79d90ef4026c50d07d23736bb95ecbc275d0cc553663e54150bfd33ff42495a0',
    changedPaths: ['src/controls.ts', 'src/main.ts', 'src/ui/hud.ts'],
    addedPaths: ['src/controller.ts'],
    paths: ['src/controller.ts', 'src/controls.ts', 'src/main.ts', 'src/ui/hud.ts'],
  },
} as const;

const expectedTrafficPaths = ['src/main.ts', 'src/render/traffic.ts', 'src/render/trafficBlockClearance.ts',
  'src/render/trafficStreams.ts', 'src/render/trafficTypes.ts', 'src/render/trafficWebs.ts'];

function declaredTrafficDelta(changedPath: string) {
  const previousRows = [...expectedTrafficPaths, 'src/world/cityGeometry.ts'].map(path => ({
    path, sha256: '1'.repeat(64), byteLength: 10,
  }));
  const records = previousRows.map(row => row.path === changedPath
    ? { ...row, sha256: '2'.repeat(64), byteLength: 11 } : { ...row });
  return { previousRows, manifest: { digest: s3Digest, records } };
}

describe('declared source delta registry', () => {
  // @lab-companion volumeStageRecorder.test.ts#has three real receipt controls with a fixed schema and valid stage
  it('accepts the controller source family and rejects a simulation source change', () => {
    const family = expectedRegistryFamilies['controller-flight'];
    const previousRows = [...family.changedPaths, 'src/sim/input.ts'].map(path => ({
      path, sha256: '1'.repeat(64), byteLength: 10,
    }));
    const records = previousRows.map(row => family.changedPaths.some(path => path === row.path)
      ? { ...row, sha256: '2'.repeat(64), byteLength: 11 } : row);
    records.push({ path: 'src/controller.ts', sha256: '3'.repeat(64), byteLength: 12 });
    const priorReceipt = { ...legacyFixture.freshCaptureProof.sourceRebindingReceipt,
      stage: family.stage, currentManifestDigest: family.priorDigest };
    const result = assertSourceDelta(previousRows, { digest: s3Digest, records }, priorReceipt, family.stage);
    expect(result.paths).toEqual(family.paths);
    expect(result.isRepeat).toBe(false);
    const changedSim = records.map(row => row.path === 'src/sim/input.ts'
      ? { ...row, sha256: '4'.repeat(64) } : row);
    expect(() => assertSourceDelta(previousRows, { digest: s3Digest, records: changedSim }, priorReceipt, family.stage)).toThrow();
    expect(() => assertSourceDelta(previousRows, { digest: s3Digest, records },
      { ...priorReceipt, currentManifestDigest: s2Digest }, family.stage)).toThrow();
  });

  // @lab-companion volumeStageRecorder.test.ts#has three real receipt controls with a fixed schema and valid stage
  it('contains every fixed source family and its declared data', () => {
    expect(Object.keys(DECLARED_DELTA_REGISTRY).sort()).toEqual(Object.keys(expectedRegistryFamilies).sort());
    for (const [name, expected] of Object.entries(expectedRegistryFamilies)) {
      const entry = DECLARED_DELTA_REGISTRY[name]!;
      expect(entry).toMatchObject(expected);
      expect(typeof entry.matches).toBe('function');
      expect(typeof entry.validate).toBe('function');
      expect(entry.paths).toEqual('paths' in expected ? expected.paths : undefined);
    }
  });

  // @lab-companion volumeStageRecorder.test.ts#has three real receipt controls with a fixed schema and valid stage
  it('selects a new exact delta appended after the existing T4 stage family', () => {
    const family = 'append-only-test-family';
    const stage = 'open-city-t4-traffic-webs';
    const paths = ['src/integration-append-only.ts'];
    const before = [...paths, 'src/undeclared.ts'].map(path => ({
      path, sha256: '1'.repeat(64), byteLength: 10,
    }));
    const records = before.map(row => row.path === paths[0]
      ? { ...row, sha256: '2'.repeat(64), byteLength: 11 } : { ...row });
    expect(Object.hasOwn(DECLARED_DELTA_REGISTRY, family)).toBe(false);
    try {
      DECLARED_DELTA_REGISTRY[family] = {
        scope: 'delta', stage, paths,
        matches: context => context.stage === stage
          && JSON.stringify(context.changedSorted) === JSON.stringify(paths),
        validate: context => {
          if (context.stage !== stage || context.added.length !== 0 || context.removed.length !== 0
            || JSON.stringify(context.changedSorted) !== JSON.stringify(paths)) {
            throw Error('The appended source family needs its exact delta.');
          }
          return [...paths];
        },
      };
      expect(Object.keys(DECLARED_DELTA_REGISTRY).at(-1)).toBe(family);
      const actual = assertSourceDelta(before, { digest: s3Digest, records }, undefined, stage);
      expect(actual.paths).toEqual(paths);
      expect(actual.isRepeat).toBe(false);
      const extraChange = records.map(row => row.path === 'src/undeclared.ts'
        ? { ...row, sha256: '3'.repeat(64), byteLength: 12 } : { ...row });
      expect(() => assertSourceDelta(before, { digest: s3Digest, records: extraChange }, undefined, stage)).toThrow();
      expect(() => assertSourceDelta(before, { digest: s3Digest, records }, undefined, 'world-rain-continuity')).toThrow();
    } finally {
      delete DECLARED_DELTA_REGISTRY[family];
    }
  });

  // @lab-companion volumeStageRecorder.test.ts#has three real receipt controls with a fixed schema and valid stage
  it('selects a new exact delta appended after the existing S2 contact family', () => {
    const family = 'append-only-s2-test-family';
    const stage = 'open-city-t3-s2';
    const changedPaths = ['src/integration-append-only.ts'];
    const addedPaths = ['src/integration-new.ts'];
    const paths = [...changedPaths, ...addedPaths];
    const before = changedPaths.map(path => ({ path, sha256: '1'.repeat(64), byteLength: 10 }));
    const records = [
      ...before.map(row => ({ ...row, sha256: '2'.repeat(64), byteLength: 11 })),
      ...addedPaths.map(path => ({ path, sha256: '3'.repeat(64), byteLength: 12 })),
    ];
    expect(Object.hasOwn(DECLARED_DELTA_REGISTRY, family)).toBe(false);
    try {
      DECLARED_DELTA_REGISTRY[family] = {
        scope: 'delta', stage, paths, changedPaths, addedPaths,
        matches: context => context.stage === stage
          && JSON.stringify(context.changedSorted) === JSON.stringify(changedPaths)
          && JSON.stringify(context.added) === JSON.stringify(addedPaths)
          && context.removed.length === 0,
        validate: context => {
          if (context.stage !== stage || context.removed.length !== 0
            || JSON.stringify(context.changedSorted) !== JSON.stringify(changedPaths)
            || JSON.stringify(context.added) !== JSON.stringify(addedPaths)) {
            throw Error('The appended S2 source family needs its exact delta.');
          }
          return [...paths];
        },
      };
      expect(Object.keys(DECLARED_DELTA_REGISTRY).at(-1)).toBe(family);
      const actual = assertSourceDelta(before, { digest: s3Digest, records }, undefined, stage);
      expect(actual.paths).toEqual(paths);
      expect(actual.isRepeat).toBe(false);
      const extraAddition = [...records, { path: 'src/undeclared.ts', sha256: '4'.repeat(64), byteLength: 13 }];
      expect(() => assertSourceDelta(before, { digest: s3Digest, records: extraAddition }, undefined, stage)).toThrow();
    } finally {
      delete DECLARED_DELTA_REGISTRY[family];
    }
  });

  // @lab-companion volumeStageRecorder.test.ts#has three real receipt controls with a fixed schema and valid stage
  it.each(expectedTrafficPaths)('accepts the declared T4 source change to %s', path => {
    const input = declaredTrafficDelta(path);
    const actual = assertSourceDelta(input.previousRows, input.manifest, undefined, 'open-city-t4-traffic-webs');
    expect(actual.paths).toEqual([path]);
    expect(actual.isRepeat).toBe(false);
  });

  // @lab-companion volumeStageRecorder.test.ts#has three real receipt controls with a fixed schema and valid stage
  it('accepts the declared new T4 traffic web source', () => {
    const input = declaredTrafficDelta('src/render/trafficWebs.ts');
    input.previousRows = input.previousRows.filter(row => row.path !== 'src/render/trafficWebs.ts');
    const actual = assertSourceDelta(input.previousRows, input.manifest, undefined, 'open-city-t4-traffic-webs');
    expect(actual.paths).toEqual(['src/render/trafficWebs.ts']);
    expect(actual.isRepeat).toBe(false);
  });

  // @lab-companion volumeStageRecorder.test.ts#has three real receipt controls with a fixed schema and valid stage
  it.each(expectedTrafficPaths.filter(path => path !== 'src/render/trafficWebs.ts'))(
    'rejects an undeclared T4 addition of the existing source %s', path => {
      const input = declaredTrafficDelta(path);
      input.previousRows = input.previousRows.filter(row => row.path !== path);
      expect(() => assertSourceDelta(input.previousRows, input.manifest, undefined, 'open-city-t4-traffic-webs')).toThrow();
    });

  // @lab-companion volumeStageRecorder.test.ts#has three real receipt controls with a fixed schema and valid stage
  it.each(expectedTrafficPaths)('rejects removal of declared T4 source %s', path => {
    const input = declaredTrafficDelta('src/main.ts');
    input.manifest.records = input.manifest.records.filter(row => row.path !== path);
    expect(() => assertSourceDelta(input.previousRows, input.manifest, undefined, 'open-city-t4-traffic-webs')).toThrow();
  });

  // @lab-companion volumeStageRecorder.test.ts#has three real receipt controls with a fixed schema and valid stage
  it.each(['open-city-t3-s1', 'open-city-t4-traffic-webs', 'city-lighting-continuity',
    'world-rain-continuity', 'world-facade-selection', 'facade-work-budget'] as const)(
    'rejects added removed and changed undeclared sources at %s', stage => {
      for (const fault of ['added', 'removed', 'changed'] as const) {
        const before = [{ path: 'src/undeclared.ts', sha256: '1'.repeat(64), byteLength: 10 }];
        const records = fault === 'removed' ? [] : [{ ...before[0]!, sha256: '2'.repeat(64), byteLength: 11 }];
        expect(() => assertSourceDelta(fault === 'added' ? [] : before,
          { digest: s3Digest, records }, undefined, stage)).toThrow();
      }
    });

  // @lab-companion volumeStageRecorder.test.ts#has three real receipt controls with a fixed schema and valid stage
  it.each(['open-city-t3-s2', 'open-city-t3-s3'] as const)(
    'keeps changed-only source rebinding at %s', stage => {
      const before = [{ path: 'src/ordinary-new-domain.ts', sha256: '1'.repeat(64), byteLength: 10 }];
      const records = [{ ...before[0]!, sha256: '2'.repeat(64), byteLength: 11 }];
      const actual = assertSourceDelta(before, { digest: s3Digest, records }, undefined, stage);
      expect(actual.paths).toEqual(['src/ordinary-new-domain.ts']);
      expect(actual.isRepeat).toBe(false);
    });

  // @lab-companion volumeStageRecorder.test.ts#has three real receipt controls with a fixed schema and valid stage
  it.each(['open-city-t3-s0', 'open-city-t3-s4', 'open-city-t4-traffic-webs-extra',
    'city-lighting-continuity-extra', 'unknown-stage', '__proto__', 'constructor'])(
    'rejects undeclared stage %s at source and lineage boundaries', unknownStage => {
      const stage = unknownStage as Stage;
      for (const fault of ['added', 'removed', 'changed', 'repeat'] as const) {
        const before = [{ path: 'src/undeclared.ts', sha256: '1'.repeat(64), byteLength: 10 }];
        const records = fault === 'removed' ? [] : before.map(row => fault === 'repeat'
          ? { ...row } : { ...row, sha256: '2'.repeat(64), byteLength: 11 });
        const priorReceipt = fixtureReceipts()[0]!;
        priorReceipt.stage = unknownStage;
        priorReceipt.currentManifestDigest = s3Digest;
        priorReceipt.sourceReboundPaths = ['src/undeclared.ts'];
        expect(() => assertSourceDelta(fault === 'added' ? [] : before,
          { digest: s3Digest, records }, priorReceipt, stage)).toThrow();
      }
      expect(() => assertStageLineage(lineage(stage, 'open-city-t3-s2', s2Digest, s3Digest))).toThrow();
    });
});

describe('volume recorder Controls V2 presentation source delta', () => {
  // @lab-companion volumeStageRecorder.test.ts#has three real receipt controls with a fixed schema and valid stage
  it('accepts only the declared three changed files and one new presentation module', () => {
    const input = controlsV2Delta();
    const result = assertSourceDelta(input.previousRows, input.manifest, input.priorReceipt, 'open-city-t4-traffic-webs');
    expect(result.paths.length, 'LAB-CONTROLS-V2-DECLARATION: four declared source paths').toBe(4);
    expect(result.paths).toEqual(controlsV2Paths);
    expect(result.isRepeat).toBe(false);
  });

  // @lab-companion volumeStageRecorder.test.ts#has three real receipt controls with a fixed schema and valid stage
  it.each(['open-city-t3-s1', 'open-city-t3-s2', 'open-city-t3-s3'] as const)('rejects the declaration at stage %s', stage => {
    const input = controlsV2Delta();
    expect(() => assertSourceDelta(input.previousRows, input.manifest, input.priorReceipt, stage)).toThrow();
  });

  // @lab-companion volumeStageRecorder.test.ts#has three real receipt controls with a fixed schema and valid stage
  it.each(['open-city-t3-s1', 'open-city-t3-s2', 'open-city-t3-s3'] as const)('rejects prior receipt stage %s', stage => {
    const input = controlsV2Delta();
    input.priorReceipt.stage = stage;
    expect(() => assertSourceDelta(input.previousRows, input.manifest, input.priorReceipt, 'open-city-t4-traffic-webs')).toThrow();
  });

  // @lab-companion volumeStageRecorder.test.ts#has three real receipt controls with a fixed schema and valid stage
  it('rejects the wrong prior digest or a missing prior receipt', () => {
    const input = controlsV2Delta();
    input.priorReceipt.currentManifestDigest = s2Digest;
    expect(() => assertSourceDelta(input.previousRows, input.manifest, input.priorReceipt, 'open-city-t4-traffic-webs')).toThrow();
    expect(() => assertSourceDelta(input.previousRows, input.manifest, undefined, 'open-city-t4-traffic-webs')).toThrow();
  });

  // @lab-companion volumeStageRecorder.test.ts#has three real receipt controls with a fixed schema and valid stage
  it.each(controlsV2ChangedPaths)('rejects an omitted change to %s', path => {
    const input = controlsV2Delta();
    const original = input.previousRows.find(row => row.path === path)!;
    input.manifest.records = input.manifest.records.map(row => row.path === path ? { ...original } : row);
    expect(() => assertSourceDelta(input.previousRows, input.manifest, input.priorReceipt, 'open-city-t4-traffic-webs')).toThrow();
  });

  // @lab-companion volumeStageRecorder.test.ts#has three real receipt controls with a fixed schema and valid stage
  it('rejects a missing or different new presentation module', () => {
    const missing = controlsV2Delta();
    missing.manifest.records = missing.manifest.records.filter(row => row.path !== controlsV2AddedPath);
    expect(() => assertSourceDelta(missing.previousRows, missing.manifest, missing.priorReceipt, 'open-city-t4-traffic-webs')).toThrow();
    const different = controlsV2Delta();
    different.manifest.records.find(row => row.path === controlsV2AddedPath)!.path = 'src/render/otherFlight.ts';
    expect(() => assertSourceDelta(different.previousRows, different.manifest, different.priorReceipt, 'open-city-t4-traffic-webs')).toThrow();
  });

  // @lab-companion volumeStageRecorder.test.ts#has three real receipt controls with a fixed schema and valid stage
  it('rejects an extra source addition, removal, or changed city source', () => {
    const added = controlsV2Delta();
    added.manifest.records.push({ path: 'src/render/trafficWebs.ts', sha256: '4'.repeat(64), byteLength: 13 });
    expect(() => assertSourceDelta(added.previousRows, added.manifest, added.priorReceipt, 'open-city-t4-traffic-webs')).toThrow();
    const removed = controlsV2Delta();
    removed.manifest.records = removed.manifest.records.filter(row => row.path !== 'src/world/cityGeometry.ts');
    expect(() => assertSourceDelta(removed.previousRows, removed.manifest, removed.priorReceipt, 'open-city-t4-traffic-webs')).toThrow();
    const changed = controlsV2Delta();
    changed.manifest.records.find(row => row.path === 'src/world/cityGeometry.ts')!.sha256 = '4'.repeat(64);
    expect(() => assertSourceDelta(changed.previousRows, changed.manifest, changed.priorReceipt, 'open-city-t4-traffic-webs')).toThrow();
  });

  // @lab-companion volumeStageRecorder.test.ts#has three real receipt controls with a fixed schema and valid stage
  it.each(protectedSimPaths)('rejects mutation of protected simulation source %s', path => {
    const input = controlsV2Delta();
    input.manifest.records.find(row => row.path === path)!.sha256 = '4'.repeat(64);
    expect(() => assertSourceDelta(input.previousRows, input.manifest, input.priorReceipt, 'open-city-t4-traffic-webs')).toThrow();
  });

  // @lab-companion volumeStageRecorder.test.ts#has three real receipt controls with a fixed schema and valid stage
  it('accepts an exact idempotent repeat and rejects a different repeat digest or stage', () => {
    const input = controlsV2Delta();
    input.previousRows = input.manifest.records.map(row => ({ ...row }));
    input.priorReceipt.currentManifestDigest = input.manifest.digest;
    input.priorReceipt.sourceReboundPaths = [...controlsV2Paths];
    const result = assertSourceDelta(input.previousRows, input.manifest, input.priorReceipt, 'open-city-t4-traffic-webs');
    expect(result.paths.length, 'LAB-CONTROLS-V2-REPEAT: four retained source paths').toBe(4);
    expect(result.paths).toEqual(controlsV2Paths);
    expect(result.isRepeat).toBe(true);
    input.priorReceipt.currentManifestDigest = controlsV2PriorDigest;
    expect(() => assertSourceDelta(input.previousRows, input.manifest, input.priorReceipt, 'open-city-t4-traffic-webs')).toThrow();
    input.priorReceipt.currentManifestDigest = input.manifest.digest;
    input.priorReceipt.stage = 'open-city-t3-s2';
    expect(() => assertSourceDelta(input.previousRows, input.manifest, input.priorReceipt, 'open-city-t4-traffic-webs')).toThrow();
  });
});
