// @lab-runtime labGuards.test.ts#detects real uploaded city state mutations after updates
import { describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import * as C from '../src/render/city';
import { deriveCityLayout } from '../src/sim/derive';
import { presentCityLayout } from '../src/render/presentationLayout';
import before from './fixtures/r36-resolved-art-before.json';
import migration from './fixtures/r36-d3-authoring-input-migration.json';
import { readD3AuthoringInput, type SavedAuthoringInput } from './support/towerCrownCarve';
import { independentMassRoofBox } from './support/towerProfileGeometry';
import { readRetainedBridgeRecords, supportConflictQuery } from './support/retainedStructuralSupport';
import { verifiedSupportNonHostIds } from './support/legacyTrimFaceGeometry';
import { readArtVolumeBox, artVolumeBox, addedCellRoofBox, addedVolumeCells, addedVolumeConflicts } from './support/towerAddedVolume';

const SEEDS = [424242, 0, 2147483647, 4294967295, 20240917] as const;
function eligible(row: C.SkyriverTowerProfileRow): row is C.SkyriverEligibleTowerProfile { return row.eligibility.kind === 'eligible'; }
const owner = (mass: C.SkyriverMass) => mass.materialOwner ?? mass.building ?? C.buildingSeedOf(mass.x, mass.z);
function massAt(masses: readonly C.SkyriverMass[], index: number): C.SkyriverMass { const mass = masses[index]; if (!mass) throw new Error('R36_ART_OTHER_MASS_INDEX'); return mass; }
function recordApi(layout: ReturnType<typeof presentCityLayout>) {
  const api: unknown = Reflect.get(C, 'deriveRetainedMassSupportRecords'); if (typeof api !== 'function') throw new Error('R36_ART_SUPPORT_API');
  return readRetainedBridgeRecords(api(layout));
}
function originalUnion(saved: typeof before.rows[number]['towers'][number]) { return [...saved.stages.flatMap(stage => stage.boxes), ...saved.crown.boxes, ...saved.companions, ...(saved.spine === null ? [] : [saved.spine])].map(readArtVolumeBox); }
function authoringUnion(saved: SavedAuthoringInput) { return [...saved.stages.flatMap(stage => stage.boxes), ...saved.crown.boxes, ...saved.companions, ...(saved.spine === null ? [] : [saved.spine])].map(readArtVolumeBox); }
type VolumeViolation = { towerIndex: number; candidateMassIndex: number; blockerIndex: number; blockerLayer: number; cell: ReturnType<typeof addedVolumeCells>[number] };
// D3 records these historical-union cells. The pre-carve V2 input changes explain all 42 hits.
// Source geometry: c5b1ff4599ba901e7d6e448a5d774167a7db695da6f9052f25883e12a4d1ac72.
const HISTORICAL_D3_WITNESSES = [
  { seed: 424242, count: 6, sha256: '83047fa5156214ac5108876a3a4e2dd619abd05b1583bc0def2915031b1f9d30' },
  { seed: 0, count: 10, sha256: 'bda85c54e751504bad61aca8e57e16af1210fc5c730819baf99df741df326248' },
  { seed: 2147483647, count: 16, sha256: '3ed04cf9214523e78c51db9c9aed5eb3cd3f1949bd2b7302fd3a5214a39a01f4' },
  { seed: 4294967295, count: 2, sha256: '7a2ad417675e660211a943ba075d8486d3143ed7da9d01143bc0e2b26aa453fe' },
  { seed: 20240917, count: 8, sha256: '7716abfb058859c714f18daac53f27c2272edaa80495a728838a81abe428c6be' },
] as const;
function assertHistoricalWitnesses(seed: number, violations: readonly VolumeViolation[]): void {
  const expected = HISTORICAL_D3_WITNESSES.find(row => row.seed === seed);
  if (!expected) throw new Error('D3_HISTORICAL_WITNESS_SEED');
  expect(violations.length, 'Historical occupied cell population').toBeGreaterThan(0);
  expect(violations.length, 'D3 historical raw-input witness census').toBe(expected.count);
  expect(createHash('sha256').update(JSON.stringify(violations)).digest('hex'), 'D3 exact historical raw-input cells and blockers').toBe(expected.sha256);
  for (const hit of violations) {
    const record = migration.rows.find(row => row.seed === seed)!.towers.find(tower => tower.towerIndex === hit.towerIndex);
    expect(record, 'D3 changed cell needs a named raw-input record').toBeDefined();
    expect(record!.changes.some(change => change.unit === 'm' && /^(stages\.\d+\.boxes\.\d+|crown\.boxes\.\d+|companions\.\d+|spine)\.[0-5]$/.test(change.path)),
      'D3 changed cell needs a recorded geometry delta').toBe(true);
  }
}


describe('R36 D3 successor: independent added profile volume', () => {
  it.each(SEEDS)('checks every new stage and crown cell against actual other solids at seed %i', seed => {
    const layout = presentCityLayout(deriveCityLayout(seed)), masses = C.deriveCityMasses(layout), profiles = C.deriveTowerProfiles(layout), bridges = recordApi(layout);
    const verified = verifiedSupportNonHostIds(bridges, masses), actualBoxes = masses.map(independentMassRoofBox), query = supportConflictQuery(actualBoxes);
    const seedBefore = before.rows.find(row => row.seed === seed); if (!seedBefore) throw new Error('R36_ART_VOLUME_REFERENCE');
    const violations: VolumeViolation[] = [], historicalViolations: VolumeViolation[] = [];
    const audit: { towerIndex: number; cells: number; volumeM3: number; intentionalJoinIds: readonly number[] }[] = [];
    expect(profiles.filter(eligible)).toHaveLength(seedBefore.towers.length);
    for (const row of profiles.filter(eligible)) {
      const saved = seedBefore.towers.find(tower => tower.towerIndex === row.towerIndex); if (!saved) throw new Error('R36_ART_VOLUME_PROFILE_REFERENCE');
      const approved = readD3AuthoringInput(seed, row.towerIndex); if (!approved) throw new Error('R36_D3_VOLUME_OWNER_REFERENCE');
      expect([row.towerKey, row.materialOwner, layout.towers[row.towerIndex]!.z]).toEqual([saved.towerKey, approved.owner, saved.anchorV]);
      const own = new Set([...row.stages.flatMap(stage => stage.massIndices), ...row.crown.massIndices, ...row.companionMassIndices, ...(row.supportSpineIndex === null ? [] : [row.supportSpineIndex])]);
      const ledgeIds = masses.flatMap((mass, index) => mass.supportRole === 'yaw-span-ledge' && mass.supportHostMassIndex !== undefined && own.has(mass.supportHostMassIndex) ? [index] : []);
      const backingIds = masses.flatMap((mass, index) => mass.artBacking && own.has(mass.artBacking.hostMassIndex) ? [index] : []);
      for (const index of [...backingIds, ...ledgeIds]) own.add(index);
      const joins = bridges.filter(record => verified.has(record.supportMassIndex) && own.has(record.hostMassIndex)).map(record => record.supportMassIndex);
      const excluded = new Set([...own, ...joins]), currentUnion = authoringUnion(approved);
      const historicalUnion = originalUnion(saved).map(box => ({ ...box, owner: approved.owner }));
      let cells = 0, volumeM3 = 0;
      for (const index of [...row.stages.flatMap(stage => stage.massIndices), ...row.crown.massIndices, ...backingIds, ...ledgeIds]) {
        const mass = massAt(masses, index), candidate = artVolumeBox(mass, owner(mass));
        const added = addedVolumeCells(candidate, currentUnion), historicalAdded = addedVolumeCells(candidate, historicalUnion);
        cells += added.length; volumeM3 += added.reduce((sum, cell) => sum + cell.volumeM3, 0);
        for (const hit of addedVolumeConflicts(historicalAdded, query, excluded, actualBoxes)) historicalViolations.push({ towerIndex: row.towerIndex, candidateMassIndex: index, blockerIndex: hit.blockerIndex, blockerLayer: massAt(masses, hit.blockerIndex).layer ?? 0, cell: hit.cell });
        for (const hit of addedVolumeConflicts(added, query, excluded, actualBoxes)) violations.push({ towerIndex: row.towerIndex, candidateMassIndex: index, blockerIndex: hit.blockerIndex, blockerLayer: massAt(masses, hit.blockerIndex).layer ?? 0, cell: hit.cell });
      }
      audit.push({ towerIndex: row.towerIndex, cells, volumeM3, intentionalJoinIds: joins });
    }
    const out = process.env.R36_ADDED_VOLUME_OUT;
    if (out) { mkdirSync(out, { recursive: true }); writeFileSync(join(out, `${seed}-added-volume.json`), JSON.stringify({ seed, sourceAuthority: before.sourceSha256, currentInputCapture: migration.freshCaptureProof.captureSha256, historicalViolations, scope: 'Actual rotated footprint and cropped fixed-art backing minus the complete named D3 pre-carve input union. The unchanged historical union is graded separately against its exact 42 recorded cells and blockers. Exclude own final members and physically verified late bridges hosted by those members. Every other mass and layer remains a blocker.', audit, violations }, null, 2) + '\n'); }
    expect(actualBoxes.length, 'Other solid population').toBeGreaterThan(0);
    expect(audit.length, 'Audited tower population').toBeGreaterThan(0);
    assertHistoricalWitnesses(seed, historicalViolations);
    expect(violations).toEqual([]);
  });

  it('uses the named D3 owner frame and keeps every historical union geometry field', () => {
    for (const seed of SEEDS) {
      const saved = before.rows.find(row => row.seed === seed)!.towers.find(tower => tower.towerKey === 'tower:-630.00:-1600.00')!;
      const approved = readD3AuthoringInput(seed, saved.towerIndex)!;
      expect(saved.owner).toBe(0.5945301853353158);
      expect(approved.owner).toBe(0.5945301853280398);
      const historical = originalUnion(saved), currentFrame = historical.map(box => ({ ...box, owner: approved.owner }));
      expect(currentFrame.map(({ owner, ...geometry }) => geometry)).toEqual(historical.map(({ owner, ...geometry }) => geometry));
      expect(historical.every(box => box.owner === saved.owner)).toBe(true);
      expect(currentFrame.every(box => box.owner === approved.owner)).toBe(true);
      expect(addedVolumeCells(currentFrame[0]!, currentFrame)).toEqual([]);
    }
  });

  it('keeps exact named old and current geometry inputs and rejects unknown historical cells', () => {
    const old = before.rows.find(row => row.seed === 424242)!.towers.find(tower => tower.towerIndex === 148)!;
    const current = readD3AuthoringInput(424242, 148)!;
    expect(old.stages[3]!.boxes[0]).toEqual([964, 2555, 2121, 71, 101, 669.0967370373423, 0.6456497383187525, 2560]);
    expect(current.stages[3]!.boxes[0]).toEqual([964, 2555, 2121, 71, 102, 669.1939377727176, 0.6456497383187525, 2560]);
    expect(originalUnion(old).some(box => box.depth === 101 && box.y0 === 2121)).toBe(true);
    expect(authoringUnion(current).some(box => box.depth === 102 && box.y0 === 2121)).toBe(true);
    const source = { x: 0, z: 0, y0: 0, width: 2, depth: 2, height: 2, owner: current.owner, anchorV: 0 };
    const cell = addedVolumeCells(source, [])[0]!;
    const unknown = Array.from({ length: 6 }, () => ({ towerIndex: 148, candidateMassIndex: 5851, blockerIndex: 3401, blockerLayer: 0, cell }));
    expect(() => assertHistoricalWitnesses(424242, unknown)).toThrow('D3 exact historical raw-input cells and blockers');
  });

  it('keeps old occupancy but rejects new occupied cells independently of layer or owner', () => {
    const saved = before.rows[0]!.towers[0]!, old = originalUnion(saved), candidate = old[0]!;
    expect(addedVolumeCells(candidate, old)).toEqual([]);
    const grown = { ...candidate, width: candidate.width + 20 }, cells = addedVolumeCells(grown, old);
    expect(cells.length).toBeGreaterThan(0);
    const first = cells[0]!, blocker = addedCellRoofBox(first), query = supportConflictQuery([blocker]);
    const hits = addedVolumeConflicts(cells, query, new Set());
    expect(hits.some(hit => hit.blockerIndex === 0)).toBe(true);
    expect(addedVolumeConflicts(cells, query, new Set([0]))).toEqual([]);
    // Query boxes have no layer or owner filter.
    expect(query(addedCellRoofBox(first))).toEqual([0]);
  });

  it('partitions a two-box old union without removing its open gap', () => {
    const saved = before.rows[0]!.towers[0]!, actual = originalUnion(saved)[0]!;
    const candidate = { ...actual, x: 0, z: 0, y0: 0, width: 10, depth: 10, height: 10 };
    const old = [{ ...candidate, x: -3, width: 4 }, { ...candidate, x: 3, width: 4 }];
    const cells = addedVolumeCells(candidate, old);
    expect(cells.length, 'Open gap cell population').toBeGreaterThan(0);
    expect(cells.reduce((sum, cell) => sum + cell.volumeM3, 0)).toBe(200);
    expect(cells.every(cell => cell.x - cell.width / 2 >= -1 && cell.x + cell.width / 2 <= 1)).toBe(true);
    expect(addedVolumeCells(candidate, [...old, { ...candidate, width: 2 }])).toEqual([]);
  });
});


describe('yaw added-volume controls', () => {
  const source = { x: 0, z: 0, y0: 0, width: 10, depth: 10, height: 10, owner: 1, anchorV: 0 };
  it('detects a rotated wedge with unchanged source dimensions', () => {
    expect(addedVolumeCells(source, [source])).toEqual([]);
    const rotated = { ...source, yawRad: Math.PI / 4 };
    const cells = addedVolumeCells(rotated, [source]);
    expect(cells.length, 'Rotated wedge cell population').toBeGreaterThan(0);
    expect(cells.reduce((sum, cell) => sum + cell.volumeM3, 0)).toBeCloseTo(40 * (5 * Math.SQRT2 - 5) ** 2, 8);
    const blocker = addedCellRoofBox({ ...source, x: 6, z: 0, width: 0.2, depth: 0.2 });
    const query = supportConflictQuery([blocker]);
    expect(addedVolumeConflicts(cells, query, new Set(), [blocker]).map(hit => hit.blockerIndex)).toContain(0);
    expect(addedVolumeConflicts(cells, query, new Set([0]), [blocker])).toEqual([]);
  });
  it('preserves a corner pivot when the box turns by positive ninety degrees', () => {
    const cells = addedVolumeCells({ ...source, yawRad: Math.PI / 2, yawAnchor: { x: -5, z: -5 } }, [source]);
    expect(cells.reduce((sum, cell) => sum + cell.volumeM3, 0)).toBeCloseTo(1000, 8);
    expect(cells.every(cell => cell.z + cell.depth / 2 <= -5 + 1e-12)).toBe(true);
  });
  it('rejects AABB corner hits when the clipped footprint has no positive overlap', () => {
    const cells = addedVolumeCells({ ...source, width: 10, depth: 2, yawRad: Math.PI / 4 }, []);
    expect(cells.length, 'Clipped cell population').toBeGreaterThan(0);
    const cell = cells[0]!;
    expect(cell.volumeM3).toBeCloseTo(200, 8);
    const blocker = addedCellRoofBox({ ...source, x: 4, z: 4, width: 0.2, depth: 0.2 });
    const query = supportConflictQuery([blocker]);
    expect(query(addedCellRoofBox(cell))).toEqual([0]);
    expect(addedVolumeConflicts(cells, query, new Set(), [blocker])).toEqual([]);
    const inside = addedCellRoofBox({ ...source, x: 2, z: -2, width: 0.2, depth: 0.2 });
    expect(addedVolumeConflicts(cells, supportConflictQuery([inside]), new Set(), [inside])).toHaveLength(1);
  });
  it('excludes edge contact at the existing physical tolerance', () => {
    const cells = addedVolumeCells({ ...source, yawRad: Math.PI / 2 }, []);
    expect(cells.length, 'Edge contact cell population').toBeGreaterThan(0);
    const touching = addedCellRoofBox({ ...source, x: 6, width: 2 });
    expect(addedVolumeConflicts(cells, () => [0], new Set(), [touching])).toEqual([]);
  });
});
