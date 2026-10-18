// @lab-runtime labGuards.test.ts#detects real uploaded city state mutations after updates
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import beforeArt from './fixtures/r36-resolved-art-before.json';
import migration from './fixtures/r36-d3-authoring-input-migration.json';
import { deriveCityLayout } from '../src/sim/derive';
import { presentCityLayout } from '../src/render/presentationLayout';
import { deriveCityMasses, deriveTowerProfiles } from '../src/world/cityGeometry';
import { independentApprovedStages, parseD3AuthoringInputMigration, readD3AuthoringInput, readD3ResolvedAuthoringTower, expectedD3TowerYaw } from './support/towerCrownCarve';

import { expectedTowerYaw as expectedNativeTowerYaw } from './support/towerProfileGeometry';

const hash = (value: string | Buffer) => createHash('sha256').update(value).digest('hex');
function recertify(value: typeof migration) {
  const { freshCaptureProof, ...captured } = value;
  value.freshCaptureProof.captureSha256 = hash(JSON.stringify(captured, null, 2) + '\n');
  return value;
}

describe('D3 authoring input migration keeps the old authority and independent fit law', () => {
  it('keeps the saved before bytes and binds two equal fresh input captures', () => {
    expect(migration.rows.length, 'authoring migration seed count').toBeGreaterThan(0);
    expect(hash(readFileSync(new URL('./fixtures/r36-resolved-art-before.json', import.meta.url))))
      .toBe('d196e2f0feff1d5fe5bbf086d493eba2569d1dfb42c6ddfbc9f54ddfb64f88a6');
    expect(migration.oldFixtureSha256).toBe('d196e2f0feff1d5fe5bbf086d493eba2569d1dfb42c6ddfbc9f54ddfb64f88a6');
    expect(migration.freshCaptureProof).toMatchObject({ freshProcesses: 2, equalBytes: true, equalValues: true,
      captureSha256: '54b23d5b7d5871fb0680a0806b9a542d13e305596165a9e7a884d52ec1170f5f' });
    expect(migration.rows.map(row => [row.seed, row.authoringCount, row.migratedCount]))
      .toEqual([[424242, 211, 13], [0, 208, 12], [2147483647, 211, 13], [4294967295, 213, 13], [20240917, 210, 13]]);
    expect(() => parseD3AuthoringInputMigration(migration)).not.toThrow();
  });

  it.each([
    { seed: 424242, towerIndex: 148, field: 4, previous: 149, current: 150 },
    { seed: 0, towerIndex: 188, field: 2, previous: 1564, current: 1647 },
    { seed: 2147483647, towerIndex: 191, field: 2, previous: 1348, current: 1419 },
    { seed: 20240917, towerIndex: 190, field: 2, previous: 1938, current: 2040 },
  ])('uses changed raw inputs for the real accepted fit at seed $seed tower $towerIndex', ({ seed, towerIndex, field, previous, current }) => {
      const layout = presentCityLayout(deriveCityLayout(seed)), masses = deriveCityMasses(layout);
      const row = deriveTowerProfiles(layout).find(row => row.towerIndex === towerIndex);
      if (!row || row.eligibility.kind !== 'eligible' || !('stages' in row)) throw new Error('D3_ACTUAL_PROFILE_MISSING');
      const approved = independentApprovedStages(row, masses, seed), input = readD3AuthoringInput(seed, towerIndex)!;
      expect(approved).toHaveLength(row.stages.length);
      const saved = beforeArt.rows.find(row => row.seed === seed)!.towers.find(row => row.towerIndex === towerIndex)!;
      const delta = migration.rows.find(row => row.seed === seed)!.towers.find(row => row.towerIndex === towerIndex)!;
      expect(delta.changes.length).toBeGreaterThan(0);
      expect(saved.stages[2]!.boxes[0]![field]).toBe(previous);
      expect(input.stages[2]!.boxes[0]![field]).toBe(current);
      expect(approved[2]![0]![field]).toBe(current);
    }, 60000);

  it('uses the changed lower owner, stage height and outer top without replacing the saved before state', () => {
    const lower = readD3ResolvedAuthoringTower(0, 9);
    expect(lower.stages.length, 'resolved authoring tower stage count').toBeGreaterThan(0);
    expect(lower.stages[0]!.actual.height).toBe(4243);
    expect(beforeArt.rows.find(row => row.seed === 0)!.towers.find(tower => tower.towerIndex === 9)!.stages[0]!.actual.height).toBe(4242);
    const wing = readD3ResolvedAuthoringTower(4294967295, 76);
    expect(wing.owner).toBe(0.5945301853280398);
    expect(wing.spine![6]).toBe(wing.owner);
    expect(beforeArt.rows.find(row => row.seed === 4294967295)!.towers.find(tower => tower.towerIndex === 76)!.owner).toBe(0.5945301853353158);
    const crown = readD3ResolvedAuthoringTower(424242, 9);
    expect(crown.crown.boxes[0]![2]).toBe(3574.388888829057);
    expect(crown.companions[0]![0]).toBe(-1305.7217706564934);
  });

  it('keeps the strict yaw rule in an isolated SDK realm and leaves native Math unchanged', () => {
    expect(migration.rows.length, 'authoring migration seed count').toBeGreaterThan(0);
    const tower = { x: -950, z: -4160 };
    expect(expectedD3TowerYaw(424242, tower, 170, false)).toBe(0.18240885154960088);
    expect(expectedNativeTowerYaw(424242, tower, 170, false)).toBe(0.18240885154991837);
    expect(migration.freshCaptureProof.nativeMathControl).toMatchObject({ unchangedSeeds: 5, unchangedTowers: 1053, changedFields: 0 });
  });

  it('rejects altered offset metadata even when the capture envelope is recertified', () => {
    expect(migration.rows.length, 'authoring migration seed count').toBeGreaterThan(0);
    const value = structuredClone(migration), row = value.rows.find(row => row.seed === 424242)!;
    const input = row.towers.find(row => row.towerIndex === 148)!;
    input.input.stages[1]!.offset!.parentSpanM += .0001;
    expect(() => parseD3AuthoringInputMigration(recertify(value))).toThrow('D3_AUTHORING_INPUT_DELTA');
  });

  it('rejects altered input bytes even when the capture envelope is recertified', () => {
    expect(migration.rows.length, 'authoring migration seed count').toBeGreaterThan(0);
    const value = structuredClone(migration), row = value.rows.find(row => row.seed === 424242)!;
    const input = row.towers.find(row => row.towerIndex === 148)!;
    input.input.stages[2]!.boxes[0]![4] = 149;
    expect(() => parseD3AuthoringInputMigration(recertify(value))).toThrow('D3_AUTHORING_INPUT_DELTA');
  });

  it('rejects a false before hash, a missing seed and a false change ledger', () => {
    expect(migration.rows.length, 'authoring migration seed count').toBeGreaterThan(0);
    const authority = structuredClone(migration); authority.oldFixtureSha256 = '0'.repeat(64);
    expect(() => parseD3AuthoringInputMigration(authority)).toThrow('D3_AUTHORING_INPUT_OLD_AUTHORITY');
    const missing = structuredClone(migration); missing.rows.pop();
    expect(() => parseD3AuthoringInputMigration(recertify(missing))).toThrow('D3_AUTHORING_INPUT_SEED_CENSUS');
    const ledger = structuredClone(migration); ledger.rows[0]!.towers[0]!.changes[0]!.delta += 1;
    expect(() => parseD3AuthoringInputMigration(recertify(ledger))).toThrow('D3_AUTHORING_INPUT_DELTA');
  });
});
