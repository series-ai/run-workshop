// @lab-runtime labGuards.test.ts#detects real uploaded city state mutations after updates
import { createHash } from 'node:crypto';
import { gunzipSync, gzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import fixture from './fixtures/r36-d3-legacy-input-migration.json';
import { legacyD3Input, parseLegacyD3InputMigration } from './support/legacyInputMigration';
import { SKYRIVER_TRIM_ANTENNA, SKYRIVER_TRIM_ROOF_PLANT } from '../src/render/city';

describe('D3 legacy input migration', () => {
  it('rejects a changed mass record even when its payload hash is updated', () => {
    const bad = structuredClone(fixture), row = bad.seeds[0]!;
    expect(bad.seeds.length, 'legacy migration seed count').toBeGreaterThan(0);
    const bytes = gunzipSync(Buffer.from(row.beforeR36Input.data, 'base64'));
    const input = JSON.parse(bytes.toString('utf8')) as { legacyWorld: Record<string, unknown>[] };
    input.legacyWorld[0]!.unapprovedProperty = true;
    const text = JSON.stringify(input);
    row.beforeR36Input.data = gzipSync(text).toString('base64');
    row.beforeR36Input.sha256 = createHash('sha256').update(text).digest('hex');
    const { freshCaptureProof: ignored, ...captured } = bad;
    bad.freshCaptureProof.canonicalFixtureSha256 = createHash('sha256').update(JSON.stringify(captured, null, 2) + '\n').digest('hex');
    expect(() => parseLegacyD3InputMigration(bad)).toThrow('whole-mass-reconstruction:0');
  });

  it('rejects an owner that has no verified historical occurrence', () => {
    expect(legacyD3Input(424242).oldSources.length, 'canonical legacy sources count').toBeGreaterThan(0);
    expect(() => legacyD3Input(424242).currentOwner(-1)).toThrow('unknown-owner');
  });

  it('rejects a new unsupported roof instead of inheriting another member allowance', () => {
    const migration = legacyD3Input(424242);
    expect(migration.oldSources.length, 'legacy old sources population').toBeGreaterThan(0);
    const source = migration.oldSources.find(source => [SKYRIVER_TRIM_ANTENNA, SKYRIVER_TRIM_ROOF_PLANT].includes(source.kind)
      && !migration.inheritedRoofIndices.has(source.sourceIndex));
    if (!source) throw new Error('D3_LEGACY_SUPPORTED_CONTROL_MISSING');
    const groups = new Map([['fault', { owner: migration.currentSources[source.sourceIndex]!.canonicalOwner, kind: source.kind, seedBits: source.seedBits,
      valid: [], invalid: [source.sourceIndex], invalidIdentities: [] }]]);
    expect(() => migration.supportGroups(groups)).toThrow(`new-roof-support-loss:${source.sourceIndex}`);
  });
});
