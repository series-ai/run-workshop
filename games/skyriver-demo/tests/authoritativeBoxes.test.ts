// @lab-runtime labGuards.test.ts#detects real uploaded city state mutations after updates
// The state case checks uploaded world geometry. Box counts and width guard common empty agreement here.
import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
// Texture stubs permit real instance uploads. They do not define physical geometry.
vi.mock('../src/render/signAtlas', async importOriginal => {
  const original = await importOriginal<typeof import('../src/render/signAtlas')>();
  return { ...original, createSignAtlas: () => ({ texture: new THREE.Texture(),
    vertical: Array.from({ length: 32 }, () => [0, 0, 1, 1] as const),
    horizontal: Array.from({ length: 16 }, () => [0, 0, 1, 1] as const), dispose() {} }) };
});
vi.mock('../src/render/interiorAtlas', async importOriginal => {
  const original = await importOriginal<typeof import('../src/render/interiorAtlas')>();
  return { ...original, createInteriorAtlas: () => ({ texture: new THREE.Texture(), dispose() {} }) };
});
vi.mock('../src/render/impostorAtlas', async importOriginal => {
  const original = await importOriginal<typeof import('../src/render/impostorAtlas')>();
  return { ...original, createImpostorAtlas: () => ({ texture: new THREE.Texture(), dispose() {} }) };
});
vi.mock('../src/render/signMedia', async importOriginal => {
  const original = await importOriginal<typeof import('../src/render/signMedia')>();
  return { ...original, createSignMediaAtlas: () => ({ ...original.deriveSignMediaLayout(), texture: new THREE.Texture(), dispose() {} }) };
});

import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { independentThreePlacement } from './support/independentThreePlacement';
import { SkyriverCity, deriveFarTowers } from '../src/render/city';
import { deriveRawCityLayout, presentRawCityLayout } from '../src/world/layout';
import { warpCanyon } from '../src/render/canyonWarp';
import { SkyriverDistrictColourSwitch } from '../src/render/districts';
import { skyriverQualityFor } from '../src/render/scene';
import { createHash } from 'node:crypto';
import { createSkyriverSimConfig, CHASM_BOUNDS } from '../src/sim/systems';
import { deriveCityLayout } from '../src/sim/derive';
import { presentCityLayout } from '../src/render/presentationLayout';
import { SkyriverQualityTier } from '../src/render/scene';
import { uploadedDrawnComponents, uploadedFarCardIdentities, indexedDrawnBoxes, drawnComponentGap, sweptDrawnSphereGap, nearestDrawnBox } from './support/drawnMassOracle';

function sha256(data: unknown): string {
  return createHash('sha256').update(JSON.stringify(data)).digest('hex');
}
function sourceName(value: unknown): 'tower' | 'trim' {
  if (value === 'tower' || value === 0) return 'tower';
  if (value === 'trim' || value === 1) return 'trim';
  throw new Error(`PHYSICAL_COMPONENT_SOURCE_KIND_INVALID:${String(value)}`);
}
function physicalRows(boxes: readonly unknown[]) {
  return boxes.map((value, index) => {
    if (typeof value !== 'object' || value === null) throw new Error(`PHYSICAL_COMPONENT_INVALID:${index}`);
    const row = value as Record<string, unknown>;
    const sourceKind = sourceName(row.sourceKind);
    if (!Number.isInteger(row.sourceIndex)
      || !Array.isArray(row.matrix) || row.matrix.length !== 16
      || row.matrix.some(n => typeof n !== 'number' || !Number.isFinite(n) || Math.fround(n) !== n))
      throw new Error(`PHYSICAL_COMPONENT_UPLOAD_METADATA_MISSING:${index}`);
    return { sourceKind, sourceIndex: row.sourceIndex, matrix: row.matrix };
  }).sort((a, b) => String(a.sourceKind).localeCompare(String(b.sourceKind)) || Number(a.sourceIndex) - Number(b.sourceIndex));
}

const matrixWord = new DataView(new ArrayBuffer(4));
function physicalDigest(rows: ReturnType<typeof physicalRows>): string {
  return sha256(rows.map(row => ({ sourceKind: row.sourceKind, sourceIndex: row.sourceIndex,
    matrixBits: row.matrix.map((value: number) => {
      matrixWord.setFloat32(0, value, true);
      return matrixWord.getUint32(0, true);
    }) })));
}

describe('T1 successor: physical solids equal actual full city instance uploads', () => {
  it.each([424242, 0, 2147483647, 4294967295])('matches every drawn affine component for seed %s', seed => {
    const boxes = createSkyriverSimConfig(seed, 'autopilot').boxes;
    const drawn = uploadedDrawnComponents(seed);
    expect(drawn.filter(row => row.sourceKind === 'tower').length).toBeGreaterThan(6000);
    expect(drawn.filter(row => row.sourceKind === 'trim').length).toBeGreaterThan(10000);
    expect(new Set(drawn.filter(row => row.sourceKind === 'trim').map(row => row.trimKind)).size).toBe(10);
    expect(boxes.length, 'Every retained tower, crown, ledge, fin, roof part and bridge member must be physical.').toBe(drawn.length);
    const expected = physicalRows(drawn), actual = physicalRows(boxes);
    expect(physicalDigest(actual)).toBe(physicalDigest(expected));
    expect(actual).toEqual(expected);
    expect(new Set(boxes.map(box => box.id)).size).toBe(boxes.length);
    const lookup = new Map(drawn.map(row => [`${row.sourceKind}:${row.sourceIndex}`, row]));
    for (const value of boxes) {
      const row = value as unknown as Record<string, unknown>, expected = lookup.get(`${sourceName(row.sourceKind)}:${row.sourceIndex}`)!;
      expect(Object.isFrozen(value)).toBe(true);
      expect(Object.isFrozen(row.matrix)).toBe(true);
      for (const bound of ['minX', 'maxX', 'minY', 'maxY', 'minZ', 'maxZ'] as const) expect(value[bound], `${row.sourceKind}:${row.sourceIndex}:${bound}`).toBe(expected[bound]);
    }
    expect(createSkyriverSimConfig(seed, 'freefly').boxes).toEqual(boxes);
    expect(deriveCityLayout(seed).boxes).toEqual(boxes);
    expect(presentCityLayout(deriveCityLayout(seed)).boxes).toEqual(boxes);
  }, 60000);

  it.each([424242, 0, 2147483647, 4294967295])('independently multiplies raw translation, Euler rotation and scale with Three.js for seed %s', seed => {
    const result = independentThreePlacement(presentRawCityLayout(deriveRawCityLayout(seed)), uploadedDrawnComponents(seed));
    const out = process.env.D2_THREE_PLACEMENT_OUT;
    if (out) { mkdirSync(out, { recursive: true }); writeFileSync(resolve(out, `${seed}-three-placement.json`), JSON.stringify({ seed, ...result }, null, 2) + '\n'); }
    expect(result.towers).toBeGreaterThan(6000); expect(result.trims).toBeGreaterThan(10000);
    expect(result.pivotedTowers).toBeGreaterThan(0); expect(result.spanAlong + result.spanAcross).toBeGreaterThan(0);
    // Only this mathematical placement check equates the two zero signs.
    // The complete upload digest above still checks every sign bit exactly.
    const zeroSignCounts = [
      { seed: 424242, localXToWorldZ: 73, localZToWorldX: 2 },
      { seed: 0, localXToWorldZ: 68, localZToWorldX: 2 },
      { seed: 2147483647, localXToWorldZ: 94, localZToWorldX: 2 },
      { seed: 4294967295, localXToWorldZ: 95, localZToWorldX: 3 },
    ].find(row => row.seed === seed)!;
    expect(result.signedZeros.every(row => row.actual === 0 && row.expected === 0 && row.actualBits === 0x80000000
      && row.expectedBits === 0 && (row.element === 2 || row.element === 8))).toBe(true);
    const originalZeroSigns = result.signedZeros.filter(row => row.sourceKind === 'tower' || row.sourceIndex < result.rawTrims);
    expect({ seed, localXToWorldZ: originalZeroSigns.filter(row => row.element === 2).length,
      localZToWorldX: originalZeroSigns.filter(row => row.element === 8).length }).toEqual(zeroSignCounts);
    expect(result.differences, `THREE_PLACEMENT:${seed}:maxULP=${result.maximumUlp}`).toEqual([]);
  }, 60000);

  it('keeps real attribute objects and capacity through repeated far representation changes', () => {
    const layout = presentCityLayout(deriveCityLayout(424242));
    const city = new SkyriverCity({ layout, quality: skyriverQualityFor(SkyriverQualityTier.High), colourSwitch: new SkyriverDistrictColourSwitch(true) });
    try {
      const tower = city.towerMesh, trim = city.trimMesh, cards = city.impostorMesh;
      const capture = () => [tower, trim, cards].map(mesh => ({ geometry: mesh.geometry, instanceMatrix: mesh.instanceMatrix,
        matrixArray: mesh.instanceMatrix.array, matrixCount: mesh.instanceMatrix.count,
        attributes: Object.entries(mesh.geometry.attributes).map(([name, attribute]) => ({ name, attribute, array: attribute.array, count: attribute.count })) }));
      const original = capture();
      const stable = () => capture().forEach((now, index) => {
        const old = original[index]!;
        expect(now.geometry).toBe(old.geometry); expect(now.instanceMatrix).toBe(old.instanceMatrix);
        expect(now.matrixArray).toBe(old.matrixArray); expect(now.matrixCount).toBe(old.matrixCount);
        expect(now.attributes.map(row => row.name)).toEqual(old.attributes.map(row => row.name));
        for (const row of now.attributes) {
          const before = old.attributes.find(old => old.name === row.name)!;
          expect(row.attribute, `${index}:${row.name}`).toBe(before.attribute);
          expect(row.array, `${index}:${row.name}:array`).toBe(before.array); expect(row.count).toBe(before.count);
        }
      });
      const trimIds = city.signMountEvidence().trims;
      expect(trimIds.length, 'LAB-WORLD-POPULATION: trim mounts').toBeGreaterThan(0);
      city.setFarMode('geometry');
      const full = city.signMountEvidence().towers;
      expect(full.length, 'LAB-WORLD-POPULATION: full tower mounts').toBeGreaterThan(0);
      const far = deriveFarTowers(layout).find(row => row.layer >= 2 && row.layer < 4);
      expect(far).toBeDefined();
      const near = warpCanyon(far!.x, far!.v, { x: 0, z: 0, heading: 0 });
      city.setFarMode('impostor');
      city.promoteFarRepresentation(1e9, 1e9, 1e9);
      const carded = city.signMountEvidence().towers;
      expect(carded.length, 'LAB-WORLD-POPULATION: carded tower mounts').toBeGreaterThan(0);
      expect(carded.length).toBeLessThan(full.length);
      const cardState = () => ({ count: cards.count, attributes: Array.from(cards.geometry.getAttribute('aCard').array).slice(0, cards.count * 4),
        matrices: Array.from(cards.instanceMatrix.array).slice(0, cards.count * 16) });
      const unpromotedCards = cardState();
      let expectedPromoted: readonly number[] | undefined, expectedPromotedCards: ReturnType<typeof cardState> | undefined;
      for (let repeat = 0; repeat < 3; repeat++) {
        city.promoteFarRepresentation(near.x, 700, near.z);
        const promoted = city.signMountEvidence().towers;
        expect(promoted.length).toBeGreaterThan(carded.length);
        expect(promoted.every(id => full.includes(id))).toBe(true);
        if (expectedPromoted === undefined) { expectedPromoted = promoted; expectedPromotedCards = cardState(); }
        expect(promoted).toEqual(expectedPromoted); expect(cardState()).toEqual(expectedPromotedCards); stable();
        city.promoteFarRepresentation(1e9, 1e9, 1e9);
        expect(city.signMountEvidence().towers).toEqual(carded); expect(cardState()).toEqual(unpromotedCards); stable();
        city.setFarMode('geometry'); expect(city.signMountEvidence().towers).toEqual(full); stable();
        city.setFarMode('impostor'); expect(city.signMountEvidence().towers).toEqual(carded); stable();
        expect(city.signMountEvidence().trims).toEqual(trimIds);
      }
    } finally { city.dispose(); }
  }, 60000);

  it('promotes canonical far geometry before a reachable approach in every tier', () => {
    const complete = uploadedDrawnComponents();
    const boxes = indexedDrawnBoxes();
    expect(complete.length, 'LAB-WORLD-POPULATION: canonical drawn components').toBeGreaterThan(0);
    expect(boxes.length, 'LAB-WORLD-POPULATION: indexed drawn boxes').toBeGreaterThan(0);
    let specimen: (typeof boxes)[number] | undefined, at: THREE.Vector3 | undefined;
    for (const box of boxes) {
      if (box.sourceKind !== 'tower' || (box.layer ?? 0) < 2 || (box.layer ?? 0) >= 4 || box.maxY < 800) continue;
      for (const sign of [-1, 1]) {
        const inverse = box.inverse.elements, normal = new THREE.Vector3(inverse[0]!, inverse[4]!, inverse[8]!).normalize().multiplyScalar(sign);
        const y = Math.max(box.minY + 30, Math.min(box.maxY - 30, 700));
        const point = new THREE.Vector3(sign * 0.5, (y - box.matrix[13]!) / box.matrix[5]!, 0)
          .applyMatrix4(new THREE.Matrix4().fromArray(box.matrix)).addScaledVector(normal, 14.5);
        if (point.x < CHASM_BOUNDS.minX + 14 || point.x > CHASM_BOUNDS.maxX - 14 || point.y < CHASM_BOUNDS.minY + 14
          || point.y > CHASM_BOUNDS.maxY - 14 || point.z < CHASM_BOUNDS.minZ + 14 || point.z > CHASM_BOUNDS.maxZ - 14) continue;
        if (nearestDrawnBox(boxes, point).gapM < 14.25) continue;
        specimen = box; at = point; break;
      }
      if (specimen) break;
    }
    expect(specimen, 'The existing physical flight volume must reach a clear approach to a canonical far structure.').toBeDefined();
    for (const tier of [SkyriverQualityTier.High, SkyriverQualityTier.Medium, SkyriverQualityTier.Low]) {
      const drawn = uploadedDrawnComponents(424242, tier, 'impostor', at!);
      expect(drawn.find(row => row.sourceKind === 'tower' && row.sourceIndex === specimen!.sourceIndex)?.matrix,
        `reachable canonical tower${specimen!.sourceIndex}:${tier}`).toEqual(specimen!.matrix);
      const full = new Map(complete.map(row => [`${row.sourceKind}:${row.sourceIndex}`, row.matrix]));
      for (const row of drawn) expect(row.matrix).toEqual(full.get(`${row.sourceKind}:${row.sourceIndex}`));
    }
  }, 60000);

  it('checks the independent oracle against actual uploaded faces and sphere sweeps', () => {
    const boxes = indexedDrawnBoxes();
    expect(boxes.length, 'LAB-WORLD-POPULATION: indexed drawn boxes').toBeGreaterThan(0);
    for (const box of [boxes[0]!, boxes.find(row => row.trimKind === 6)!, boxes.find(row => row.crown === 'split')!]) {
      const transform = new THREE.Matrix4().fromArray(box.matrix), inverse = box.inverse.elements;
      const center = new THREE.Vector3(0, 0, 0).applyMatrix4(transform);
      expect(drawnComponentGap(box, center)).toBeLessThan(0);
      const face = new THREE.Vector3(0.5, 0, 0).applyMatrix4(transform);
      const normal = new THREE.Vector3(inverse[0]!, inverse[4]!, inverse[8]!).normalize();
      const start = face.clone().addScaledVector(normal, 14);
      const end = new THREE.Vector3(0.5, 0, 0.15).applyMatrix4(transform).addScaledVector(normal, 14);
      expect(drawnComponentGap(box, face)).toBeCloseTo(0, 8);
      expect(drawnComponentGap(box, start)).toBeCloseTo(14, 8);
      expect(sweptDrawnSphereGap([box], start, end, 14)).toBeCloseTo(0, 8);
      expect(sweptDrawnSphereGap([box], start, center, 14)).toBe(-14);
    }
  }, 60000);

  it('keeps one complete physical set through every tier and far representation', () => {
    const boxes = createSkyriverSimConfig(424242, 'autopilot').boxes, physical = physicalRows(boxes);
    expect(boxes.length, 'LAB-WORLD-POPULATION: collision space is present').toBeGreaterThan(0);
    const keys = new Map(physical.map(row => [`${row.sourceKind}:${row.sourceIndex}`, row.matrix]));
    for (const tier of [SkyriverQualityTier.High, SkyriverQualityTier.Medium, SkyriverQualityTier.Low]) {
      for (const mode of ['geometry', 'impostor'] as const) {
        const drawn = physicalRows(uploadedDrawnComponents(424242, tier, mode));
        if (mode === 'geometry') expect(physicalDigest(drawn), tier).toBe(physicalDigest(physical));
        else {
          const keys = new Set(drawn.map(row => `${row.sourceKind}:${row.sourceIndex}`));
          const omitted = uploadedDrawnComponents(424242).filter(row => !keys.has(`${row.sourceKind}:${row.sourceIndex}`));
          const cards = uploadedFarCardIdentities(424242, tier);
          expect(omitted.length, 'Far cards must retain their complete underlying physical components.').toBeGreaterThan(0);
          for (const row of omitted) {
            expect(row.sourceKind).toBe('tower'); expect(row.layer).toBeGreaterThanOrEqual(2); expect(row.layer).toBeLessThan(4);
            expect(cards.some(card => card.ownerQ === row.ownerQ && card.layer === row.layer), `canonical card for tower${row.sourceIndex}`).toBe(true);
          }
          for (const card of cards) expect(omitted.some(row => row.ownerQ === card.ownerQ && row.layer === card.layer)).toBe(true);
        }
        for (const row of drawn) expect(row.matrix, `${tier}:${mode}:${row.sourceKind}:${row.sourceIndex}`).toEqual(keys.get(`${row.sourceKind}:${row.sourceIndex}`));
        expect(createSkyriverSimConfig(424242, 'freefly').boxes).toEqual(boxes);
      }
    }
  }, 60000);
});
