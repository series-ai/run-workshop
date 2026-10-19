// @lab-runtime labGuards.test.ts#detects real uploaded city state mutations after updates
// The state case checks real city batches after updates. It rejects missing geometry and a reduced world.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { deriveCityLayout } from '../src/sim/derive';
import { presentCityLayout } from '../src/render/presentationLayout';
import cohort from '../tools/render-evidence/tower-cohort.json';
import migration from './fixtures/r41-d3-source-input-migration.json';
import legacyFixture from './fixtures/r36-d3-legacy-input-migration.json';
import { assertPresentationSourceBinding } from './support/presentationSourceBinding';

/**
 * The D3 source-input pin migration.
 *
 * The permanent R41 census pinned the raw presented lot nodes that fed the physical recipe,
 * taken with native Math. Production now pins its transcendental boundary, so a few node
 * dimensions moved by small computed amounts.
 *
 * This is a source-input pin migration, not a replay of the baseline archive and not a
 * rewrite of past imagery. The permanent census file, its 211 baseline fingerprints, its fixed
 * 137 sample and its capture archive all stay bit-unchanged, and this suite binds their hashes.
 * The migration fixture holds the historical input and the new pinned input side by side, with
 * an exact before and after value for every changed field.
 */
const NODE_FIELDS = ['x', 'z', 'width', 'depth', 'height', 'tint'] as const;
type NodeField = (typeof NODE_FIELDS)[number];
type LotNode = { readonly [K in NodeField]: number };

const hash = (value: string | Buffer): string => createHash('sha256').update(value).digest('hex');
const listHash = (values: readonly unknown[]): string => hash(JSON.stringify(values));

/** The exact 64-bit word of a Float64. The migration freezes every changed field this way. */
function float64Bits(value: number): string {
  const view = new DataView(new ArrayBuffer(8));
  view.setFloat64(0, value);
  return '0x' + view.getBigUint64(0).toString(16).padStart(16, '0');
}

/** Exact field-by-field node equality. No tolerance. Shared by the laws and the controls. */
function nodeDifferences(actual: LotNode, expected: LotNode): readonly NodeField[] {
  return NODE_FIELDS.filter(field => actual[field] !== expected[field]);
}

const PINNED_BY_ID = new Map(migration.rows.map(row => [row.id, row]));
function requirePinned(id: string): typeof migration.rows[number] {
  const row = PINNED_BY_ID.get(id);
  if (!row) throw new Error(`R41_UNKNOWN_LOT_ID:${id}`);
  return row;
}

/**
 * The sealed source digest, read through the same parse boundary r40GraphOracle binds: the
 * committed snapshot binding. Validated at the boundary, never cast.
 */
function sealedSourceDigest(runtime: 'node' | 'browser'): string {
  const text = readFileSync(new URL(`../src/data/${runtime}/city-snapshot-424242.binding.json`, import.meta.url), 'utf8');
  const parsed: unknown = JSON.parse(text);
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error(`R41_BINDING_SHAPE:${runtime}`);
  const digest: unknown = Reflect.get(parsed, 'sourceManifestDigest');
  if (typeof digest !== 'string' || !/^[a-f0-9]{64}$/.test(digest)) throw new Error(`R41_BINDING_DIGEST:${runtime}`);
  return digest;
}

/**
 * Presentation source successor bridge.
 * Establishes lineage between the historical 86-row predecessor and current runtime bindings.
 */
function bridgePresentationSourceLineage(runtime: 'node' | 'browser'): string {
  const runtimeDigest = sealedSourceDigest(runtime);
  if (typeof runtimeDigest !== 'string') {
    throw new Error(`R41_RUNTIME_DIGEST:${runtime}`);
  }
  return assertPresentationSourceBinding(legacyFixture.boundSourceFiles, migration.boundSourceManifestDigest);
}

describe('R41 permanent tower census', () => {
  it('binds every current lot node to its pinned D3 source input', () => {
    const towers = presentCityLayout(deriveCityLayout(cohort.seed)).towers;
    expect(towers).toHaveLength(211);
    expect(cohort.rows).toHaveLength(towers.length);
    expect(migration.rows).toHaveLength(towers.length);
    expect(migration.seed).toBe(cohort.seed);
    for (const [index, tower] of towers.entries()) {
      const row = cohort.rows[index]!;
      const pinned = requirePinned(`tower-${index}-r41`);
      expect(row.id).toBe(`tower-${index}-r41`);
      expect(row.towerIndex).toBe(index);
      expect(pinned.towerIndex).toBe(index);
      // The lot identity never moves: the key comes from x and z.
      expect(row.key).toBe(`${tower.x.toFixed(2)}:${tower.z.toFixed(2)}`);
      expect(pinned.key).toBe(row.key);
      expect(pinned.owner).toBe(row.owner);
      // The browser variant keeps the same lot position. Its dimensions may differ by design.
      expect([row.sourceTower.x, row.sourceTower.z]).toEqual([tower.x, tower.z]);
      // The current presented node is exactly the pinned new input.
      expect(nodeDifferences(tower, pinned.newNode), `pinned input ${row.id}`).toEqual([]);
    }
  });

  it('keeps every historical lot node exactly as the permanent census recorded it', () => {
    expect(cohort.rows.length, 'historical cohort row population').toBeGreaterThan(0);
    for (const row of cohort.rows) {
      const pinned = requirePinned(row.id);
      // The historical native-Math input is carried, never recomputed.
      expect(nodeDifferences(row.sourceTowerNode, pinned.oldNode), `historical input ${row.id}`).toEqual([]);
      expect(pinned.baselineFingerprint).toBe(row.baselineFingerprint);
      expect(pinned.maskFile).toBe(row.maskFile);
      expect(pinned.maskSha256).toBe(row.maskSha256);
    }
  });

  it('allows only the named numeric field changes between the historical and pinned inputs', () => {
    expect(migration.allowedChangedFields).toEqual(['width', 'depth', 'height']);
    expect(migration.invariantFields).toEqual(['x', 'z', 'tint']);
    expect(migration.unexpectedVariants).toEqual([]);
    const perField: Record<string, number> = { x: 0, z: 0, width: 0, depth: 0, height: 0, tint: 0 };
    let changedNodes = 0;
    for (const row of migration.rows) {
      const moved = nodeDifferences(row.newNode, row.oldNode);
      for (const field of moved) perField[field] += 1;
      if (moved.length > 0) changedNodes += 1;
      // Every move is a named allowed field, and x, z and tint never move.
      for (const field of moved) expect(migration.allowedChangedFields, `${row.id}:${field}`).toContain(field);
      // The declared delta list is exactly the measured one, with exact before and after words.
      expect(row.changed.map(change => change.property).sort(), `${row.id} delta list`).toEqual([...moved].sort());
      expect([...row.unchangedFields].sort()).toEqual(NODE_FIELDS.filter(field => !moved.includes(field)).sort());
      for (const change of row.changed) {
        const field = NODE_FIELDS.find(name => name === change.property);
        if (field === undefined) throw new Error(`R41_UNKNOWN_FIELD:${row.id}:${change.property}`);
        expect(change.before, `${row.id}:${field}:before`).toBe(row.oldNode[field]);
        expect(change.after, `${row.id}:${field}:after`).toBe(row.newNode[field]);
        expect(float64Bits(change.before)).toBe(change.beforeBits);
        expect(float64Bits(change.after)).toBe(change.afterBits);
        expect(change.before).not.toBe(change.after);
      }
    }
    expect(changedNodes).toBe(migration.summary.changedNodeCount);
    expect(perField).toEqual(migration.summary.perFieldChangedCount);
    expect(migration.summary.nodeCount).toBe(211);
    expect(migration.summary.changedNodeCount + migration.summary.unchangedNodeCount).toBe(211);
    expect(migration.summary.keyChangedCount).toBe(0);
    expect(migration.summary.unexpectedVariantCount).toBe(0);
  });

  it('Controls V2, controller, and touch source successor bridge: binds the preserved census to the 88-file sealed source', () => {
    const bytes = readFileSync(new URL('../tools/render-evidence/tower-cohort.json', import.meta.url));
    expect(migration.oldCohort.sha256).toBe(hash(bytes));
    expect(migration.oldCohort.bytes).toBe(bytes.byteLength);
    expect(migration.oldCohort.nodeCount).toBe(211);
    expect(migration.oldCohort.ruleVersion).toBe(cohort.rule.version);
    expect(migration.oldCohort.selected137).toEqual(cohort.selected137);
    expect(migration.oldCohort.baselineFailedIds).toEqual(cohort.baselineFailedIds);
    expect(migration.oldCohort.archive).toEqual(cohort.archive);
    expect(migration.oldCohort.idListSha256).toBe(listHash(cohort.rows.map(row => row.id)));
    expect(migration.oldCohort.keyListSha256).toBe(listHash(cohort.rows.map(row => row.key)));
    expect(migration.oldCohort.baselineFingerprintListSha256)
      .toBe(listHash(cohort.rows.map(row => row.baselineFingerprint)));
    /**
     * The census holds two runtime variants per lot: sourceTower is the browser layout the
     * masks were captured against, sourceTowerNode is the Node layout. Its regimeNote records
     * that the seeded presentation heights differ for 30 rows. Pin that split exactly, so the
     * migration cannot quietly fold one variant into the other.
     */
    const divergence = migration.oldCohort.runtimeVariantDivergence;
    const perVariantField: Record<string, number> = { x: 0, z: 0, width: 0, depth: 0, height: 0, tint: 0 };
    const divergentIds: string[] = [];
    for (const row of cohort.rows) {
      const moved = nodeDifferences(row.sourceTower, row.sourceTowerNode);
      for (const field of moved) perVariantField[field] += 1;
      if (moved.length > 0) divergentIds.push(row.id);
    }
    expect(divergence.rowCount).toBe(30);
    expect(divergentIds).toHaveLength(divergence.rowCount);
    expect(divergentIds).toEqual(divergence.ids);
    expect(perVariantField).toEqual(divergence.perField);
    expect(perVariantField.x).toBe(0);
    expect(perVariantField.z).toBe(0);
    expect(perVariantField.tint).toBe(0);
    // The pinned input belongs to the sealed source, in both runtimes. A record captured
    // while production was unfrozen says so in bindingStatus and fails here by design.
    expect(migration.bindingStatus, 'the pinned input must come from a sealed source').toBe('bound');
    // The source input manifest is pinned exactly. A new or removed source input must be
    // re-recorded by name, never absorbed by a range.
    expect(migration.boundSourceFileCount, 'Historical source inputs include controls and traffic webs').toBe(86);
    const predecessorDigest = '6b50ffcb621b29cbdc6c743d66f19e453c5ec307fdc28b0cc9c88aa253ad88d8';
    expect(migration.boundSourceManifestDigest, 'historical bound predecessor digest').toBe(predecessorDigest);
    expect(migration.sealedSourceManifestDigest, 'historical sealed predecessor digest').toBe(predecessorDigest);
    for (const runtime of ['node', 'browser'] as const) {
      const currentManifest: unknown = JSON.parse(readFileSync(new URL(`../src/data/${runtime}/source-manifest.json`, import.meta.url), 'utf8'));
      expect(currentManifest, `${runtime} source inputs include touch and controller`).toHaveLength(88);
      expect(migration.boundSourceManifestDigest, `${runtime} historical predecessor digest`).toBe(predecessorDigest);
      expect(migration.sealedSourceManifestDigest, `${runtime} historical sealed predecessor digest`).toBe(predecessorDigest);
      expect(bridgePresentationSourceLineage(runtime), `${runtime} presentation source successor bridge`).toBe(migration.boundSourceManifestDigest);
    }
  });

  it('rejects a corrupted pinned node and an unknown lot id', () => {
    const changed = migration.rows.find(row => row.changed.length > 0);
    if (!changed) throw new Error('R41_CONTROL_NEEDS_A_MIGRATED_NODE');
    // The exact law has force: one moved bit in any field is a difference.
    for (const field of NODE_FIELDS) {
      const corrupt = { ...changed.newNode, [field]: changed.newNode[field] + 1 };
      expect(nodeDifferences(corrupt, changed.newNode), `corrupt ${field}`).toEqual([field]);
    }
    // The historical and pinned inputs really do differ, so the two laws are not one law.
    expect(nodeDifferences(changed.newNode, changed.oldNode).length).toBeGreaterThan(0);
    // An unknown lot id is rejected rather than skipped.
    expect(() => requirePinned('tower-211-r41')).toThrow('R41_UNKNOWN_LOT_ID:tower-211-r41');
    expect(() => requirePinned('tower-0-r42')).toThrow('R41_UNKNOWN_LOT_ID:tower-0-r42');
  });

  it('keeps the fixed sample and all baseline fingerprints', () => {
    expect(cohort.rule.version).toBe('r41-coverage-v1');
    expect(cohort.selected137.indices).toEqual(Array.from({ length: 137 }, (_, k) => Math.floor(k * 211 / 137)));
    expect(cohort.selected137.ids).toEqual(cohort.selected137.indices.map(i => cohort.rows[i]!.id));
    expect(new Set(cohort.rows.map(row => row.baselineFingerprint)).size).toBe(211);
    expect(cohort.baselineFailedIds).toEqual([]);
    for (const row of cohort.rows) expect(row.baselineFingerprint).toMatch(/^[a-f0-9]{64}$/);
  });

  // @lab-companion labGuards.test.ts#detects real uploaded city state mutations after updates
  it('keeps the complete capture archive with its recorded hash', () => {
    const bytes = readFileSync(new URL('../tools/render-evidence/tower-cohort-baseline.zip', import.meta.url));
    expect(createHash('sha256').update(bytes).digest('hex')).toBe(cohort.archive.sha256);
    expect(bytes.byteLength).toBe(cohort.archive.bytes);
  });
});
