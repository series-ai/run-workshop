import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';
import legacyFixture from './fixtures/r36-d3-legacy-input-migration.json';
import authoringFixture from './fixtures/r36-d3-authoring-input-migration.json';
import retainedFixture from './fixtures/r36-retained-c6-d3-migration.json';

type Receipt = typeof legacyFixture.freshCaptureProof.sourceRebindingReceipt;
type Stage = 'open-city-t3-s1' | 'open-city-t3-s2' | 'open-city-t3-s3';
interface StageLineage {
  stage: Stage;
  manifestDigest: string;
  legacyDigest: string;
  authoringDigest: string;
  retainedDigest: string;
  receipts: (Receipt | null | undefined)[];
}

const require = createRequire(import.meta.url);
const { assertStageLineage } = require('../tools/record-volume-migrations.cjs') as {
  assertStageLineage: (input: StageLineage) => void;
};
const initialD3Digest = '5b4aa47159a0f6d7a5b6330b0e51e17fdff3d0faf90d112de9b9e89d8d19c039';
const s1Digest = legacyFixture.boundSourceManifestDigest;
const s2Digest = createHash('sha256').update('volume-stage-recorder-s2').digest('hex');
const s3Digest = createHash('sha256').update('volume-stage-recorder-s3').digest('hex');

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

describe('volume recorder stage lineage', () => {
  // @lab-companion volumeStageRecorder.test.ts#has three real receipt controls with a fixed schema and valid stage
  it('has three real receipt controls with a fixed schema and valid stage', () => {
    const receipts = fixtureReceipts();
    expect(receipts).toHaveLength(3);
    for (const receipt of receipts) {
      expect(receipt.schema).toBe('r36/t3-source-rebinding/v1');
      expect(receipt.stage).toMatch(/^open-city-t3-s[123]$/);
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
});
