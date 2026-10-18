import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';
import legacyFixture from './fixtures/r36-d3-legacy-input-migration.json';
import authoringFixture from './fixtures/r36-d3-authoring-input-migration.json';
import retainedFixture from './fixtures/r36-retained-c6-d3-migration.json';

type Receipt = typeof legacyFixture.freshCaptureProof.sourceRebindingReceipt;
type Stage = 'open-city-t3-s1' | 'open-city-t3-s2' | 'open-city-t3-s3' | 'open-city-t4-traffic-webs';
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
      expect(receipt.stage).toMatch(/^(open-city-t3-s[123]|open-city-t4-traffic-webs)$/);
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
