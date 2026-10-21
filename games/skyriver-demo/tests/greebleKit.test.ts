// @lab-runtime labGuards.test.ts#detects real uploaded city state mutations after updates
// The state companion checks real city uploads after updates.
import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
// Only texture creation uses substitutes. The geometry and upload buffers stay real.
vi.mock('../src/render/signAtlas', async original => ({ ...await original<typeof import('../src/render/signAtlas')>(), createSignAtlas: () => ({ texture: new THREE.Texture(), vertical: Array.from({ length: 32 }, () => [0, 0, 1, 1] as const), horizontal: Array.from({ length: 16 }, () => [0, 0, 1, 1] as const), dispose() {} }) }));
vi.mock('../src/render/interiorAtlas', async original => ({ ...await original<typeof import('../src/render/interiorAtlas')>(), createInteriorAtlas: () => ({ texture: new THREE.Texture(), dispose() {} }) }));
vi.mock('../src/render/impostorAtlas', async original => ({ ...await original<typeof import('../src/render/impostorAtlas')>(), createImpostorAtlas: () => ({ texture: new THREE.Texture(), dispose() {} }) }));
vi.mock('../src/render/signMedia', async original => { const module = await original<typeof import('../src/render/signMedia')>(); return { ...module, createSignMediaAtlas: () => ({ ...module.deriveSignMediaLayout(), texture: new THREE.Texture(), dispose() {} }) }; });
import { GREEBLE_VOCABULARY, createGreeblePart } from '../src/world/greebleKit';
import { deriveCityGreebles, deriveCityMasses, deriveCityTrims, skyriverTrimSourceTermId, type SkyriverGreebleRecord } from '../src/world/cityGeometry';
import { deriveCityLayout } from '../src/sim/derive';
import { presentCityLayout } from '../src/render/presentationLayout';
import { SkyriverCity } from '../src/render/city';
import { SkyriverDistrictColourSwitch } from '../src/render/districts';
import { skyriverQualityFor, SkyriverQualityTier } from '../src/render/scene';
import { massRoofBox, trimRoofBox, uploadedRoofBox, roofBoxesConflict, roofFloatUlp } from './support/rooftopDetailsGeometry';

const CATEGORIES = [
  'panel-break', 'riser-pipe', 'duct-run', 'vent', 'window-hood', 'cable-run',
  'tank', 'silo', 'climate-unit', 'exhaust-stack', 'machinery-block', 'warning-beacon',
  'catwalk', 'grating', 'ladder', 'strut', 'service-door', 'billboard-frame',
] as const;
const SEEDS = [424242, 0, 2147483647, 4294967295] as const;
const PLACEMENTS = ['wall', 'roof', 'ledge', 'hanging'] as const;
const VARIANTS = [0, 1, 2] as const;

function tolerance(...values: number[]): number {
  return 4 * Math.max(Number.EPSILON, ...values.map(roofFloatUlp));
}

describe('Independent greeble vocabulary', () => {
  it('connects catwalk supports to the physical deck in every variant', () => {
    for (const variant of VARIANTS) {
      const boxes = createGreeblePart('catwalk', variant);
      const supports = boxes.filter(box => box.y < 0 && box.sz > 1);
      const decks = boxes.filter(box => box.sx > 3 && box.sy <= .1 && box.sz > 1);
      expect(supports.length, `LAB-CATWALK-SUPPORTS: variant ${variant} load support population`).toBeGreaterThanOrEqual(3);
      expect(decks.length, `LAB-CATWALK-DECKS: variant ${variant} horizontal deck population`).toBeGreaterThanOrEqual(1);
      for (const [index, support] of supports.entries()) {
        const connected = decks.some(deck => {
          const xOverlap = Math.min(support.x + support.sx / 2, deck.x + deck.sx / 2)
            - Math.max(support.x - support.sx / 2, deck.x - deck.sx / 2);
          const zOverlap = Math.min(support.z + support.sz / 2, deck.z + deck.sz / 2)
            - Math.max(support.z - support.sz / 2, deck.z - deck.sz / 2);
          return support.y + support.sy / 2 >= deck.y - deck.sy / 2 - 1e-9
            && support.y - support.sy / 2 <= deck.y + deck.sy / 2 + 1e-9
            && xOverlap > 0 && zOverlap > 0;
        });
        expect(connected, `catwalk variant ${variant} support ${index}: physical deck contact`).toBe(true);
      }
    }
  });

  it('provides the complete vocabulary and three distinct physical forms per category', () => {
    expect(GREEBLE_VOCABULARY.length, 'LAB-GREEBLE-VOCABULARY: declared parts').toBeGreaterThan(0);
    expect(GREEBLE_VOCABULARY.map(row => row.category).sort()).toEqual([...CATEGORIES].sort());
    expect([...new Set(GREEBLE_VOCABULARY.map(row => row.placement))].sort()).toEqual([...PLACEMENTS].sort());
    for (const row of GREEBLE_VOCABULARY) {
      expect(row.variants.length, `${row.category}: variant population`).toBeGreaterThan(0);
      expect(row.variants).toHaveLength(3);
      expect(new Set(row.variants).size).toBe(3);
      const forms: string[] = [];
      for (const variant of VARIANTS) {
        expect(typeof row.variants[variant]).toBe('string');
        expect(row.variants[variant].length, `${row.category}: variant name`).toBeGreaterThan(0);
        const boxes = createGreeblePart(row.category, variant);
        expect(boxes.length, `${row.category}/${variant}: physical box population`).toBeGreaterThan(0);
        for (const box of boxes) {
          expect([box.x, box.y, box.z, box.sx, box.sy, box.sz].every(Number.isFinite)).toBe(true);
          expect(Math.min(box.sx, box.sy, box.sz), `${row.category}/${variant}: physical volume`).toBeGreaterThan(0);
          const epsilon = tolerance(box.x, box.y, box.z, box.sx, box.sy, box.sz);
          if (row.placement === 'wall') expect(box.z - box.sz / 2, 'wall outward half-space').toBeGreaterThanOrEqual(-epsilon);
          if (row.placement === 'roof') expect(box.y - box.sy / 2, 'roof upper half-space').toBeGreaterThanOrEqual(-epsilon);
        }
        forms.push(JSON.stringify(boxes));
        expect(createGreeblePart(row.category, variant)).toEqual(boxes);
      }
      expect(new Set(forms).size, `${row.category}: distinct physical forms`).toBe(3);
    }
  });
});

describe('Independent real greeble geometry', () => {
  it('keeps the complete one-copy vocabulary within trim capacity at seed 4242', () => {
    const layout = presentCityLayout(deriveCityLayout(4242));
    const records = deriveCityGreebles(layout), trims = deriveCityTrims(layout);
    expect(records.length, 'LAB-GREEBLE-CAPACITY: physical component population').toBeGreaterThan(0);
    expect(records.length).toBe(481);
    const groups = new Set(records.map(row => row.groupId));
    expect(groups.size, 'LAB-GREEBLE-CAPACITY: complete assembly population').toBeGreaterThanOrEqual(54);
    expect(groups.size).toBe(54);
    expect(trims.count, 'LAB-GREEBLE-CAPACITY: real trim population').toBeGreaterThan(0);
    expect(trims.count).toBeLessThan(16000);
    for (const category of CATEGORIES) {
      const selected = records.filter(row => row.category === category);
      expect(selected.length, `${category}: capacity case physical population`).toBeGreaterThanOrEqual(3);
      expect([...new Set(selected.map(row => row.variant))].sort()).toEqual([0, 1, 2]);
      expect(new Set(selected.map(row => row.groupId)).size).toBe(3);
    }
    for (const region of ['lower', 'middle', 'upper'] as const) {
      const regionGroups = new Set(records.filter(row => row.region === region).map(row => row.groupId));
      expect(regionGroups.size, `LAB-GREEBLE-CAPACITY-DENSITY: ${region} facade groups`).toBeGreaterThanOrEqual(12);
    }
  }, 180000);

  it.each(SEEDS)('populates every category, variant, and facade region at seed %i', seed => {
    const layout = presentCityLayout(deriveCityLayout(seed));
    const records = deriveCityGreebles(layout), trims = deriveCityTrims(layout), masses = deriveCityMasses(layout);
    expect(records.length, 'LAB-GREEBLE-POPULATION: actual trim records').toBeGreaterThanOrEqual(54);
    expect(trims.count, 'LAB-GREEBLE-TRIMS: actual trim geometry').toBeGreaterThan(0);
    expect(masses.length, 'LAB-GREEBLE-HOSTS: final physical hosts').toBeGreaterThan(0);
    expect(new Set(records.map(row => row.trimIndex)).size).toBe(records.length);
    for (const category of CATEGORIES) {
      const selected = records.filter(row => row.category === category);
      expect(selected.length, `${category}: actual component population`).toBeGreaterThanOrEqual(3);
      expect([...new Set(selected.map(row => row.variant))].sort()).toEqual([...VARIANTS]);
    }
    for (const region of ['lower', 'middle', 'upper'] as const) {
      const groups = new Set(records.filter(row => row.region === region).map(row => row.groupId));
      expect(groups.size, `LAB-GREEBLE-DENSITY: ${region} facade groups`).toBeGreaterThanOrEqual(12);
    }
    const groups = new Map<string | number, typeof records[number][]>();
    for (const row of records) {
      const current = groups.get(row.groupId) ?? [];
      current.push(row); groups.set(row.groupId, current);
      const index = row.trimIndex, host = masses[row.supportMassIndex];
      expect(Number.isInteger(index)).toBe(true);
      expect(index).toBeGreaterThanOrEqual(0); expect(index).toBeLessThan(trims.count);
      expect(host).toBeDefined();
      expect(CATEGORIES).toContain(row.category);
      const entry = GREEBLE_VOCABULARY.find(item => item.category === row.category)!;
      expect(VARIANTS).toContain(row.variant); expect(row.placement).toBe(entry.placement);
      expect(trims.kind[index]).toBe(2);
      expect(skyriverTrimSourceTermId(trims.kind[index]!, trims.seedValue[index]!)).toBeNull();
      expect(trims.spanTo[index]).toBeNull();
      const owner = trims.owner[index]!;
      expect(owner).toBeDefined();
      expect(owner.x).toBe(host!.x); expect(owner.z).toBe(host!.z);
      expect(owner.anchorV).toBe(host!.anchorV ?? host!.z);
      expect(owner.width).toBe(host!.width); expect(owner.depth).toBe(host!.depth);
      expect([trims.cx[index], trims.cy[index], trims.cz[index], trims.sx[index], trims.sy[index], trims.sz[index]].every(Number.isFinite)).toBe(true);
      expect(Math.min(trims.sx[index]!, trims.sy[index]!, trims.sz[index]!), 'LAB-GREEBLE-VOLUME: actual component').toBeGreaterThan(0);
      expect(roofBoxesConflict(trimRoofBox(trims, index), massRoofBox(host!)), `${row.groupId}/${index}: host penetration`).toBe(false);
    }
    expect(groups.size, 'LAB-GREEBLE-GROUPS: actual assemblies').toBeGreaterThanOrEqual(54);
    for (const [groupId, group] of groups) {
      const first = group[0]!, host = masses[first.supportMassIndex]!;
      expect(group.length, `${groupId}: actual assembly components`).toBeGreaterThan(0);
      expect(new Set(group.map(row => JSON.stringify([row.category, row.variant, row.placement, row.supportMassIndex, row.region]))).size).toBe(1);
      const low = Math.min(...group.map(row => trims.cy[row.trimIndex]! - trims.sy[row.trimIndex]! / 2));
      const epsilon = tolerance(host.x, host.z, host.y0, host.height, host.width, host.depth,
        ...group.flatMap(row => [trims.cx[row.trimIndex]!, trims.cy[row.trimIndex]!, trims.cz[row.trimIndex]!]));
      if (first.placement === 'roof') {
        expect(first.region).toBe('roof');
        expect(Math.abs(low - host.y0 - host.height), `${groupId}: base on physical roof`).toBeLessThanOrEqual(epsilon);
        for (const row of group) {
          const i = row.trimIndex;
          expect(trims.cy[i]! - trims.sy[i]! / 2).toBeGreaterThanOrEqual(host.y0 + host.height - epsilon);
          expect(Math.abs(trims.cx[i]! - host.x) + trims.sx[i]! / 2).toBeLessThanOrEqual(host.width / 2 + epsilon);
          expect(Math.abs(trims.cz[i]! - host.z) + trims.sz[i]! / 2).toBeLessThanOrEqual(host.depth / 2 + epsilon);
        }
      } else {
        const usableLow = Math.max(80, host.y0) + 20, usableHigh = host.y0 + host.height - 20;
        const top = Math.max(...group.map(row => trims.cy[row.trimIndex]! + trims.sy[row.trimIndex]! / 2));
        if (usableHigh - usableLow >= 80) {
          const centre = (low + top) / 2;
          const expectedRegion = centre < usableLow + (usableHigh - usableLow) / 3 ? 'lower'
            : centre < usableLow + 2 * (usableHigh - usableLow) / 3 ? 'middle' : 'upper';
          expect(first.region, `${groupId}: physical facade height regime`).toBe(expectedRegion);
        }
        for (const row of group) {
          const i = row.trimIndex;
          expect(Math.abs(trims.cx[i]! - host.x) - trims.sx[i]! / 2, `${groupId}: outside wall face`).toBeGreaterThanOrEqual(host.width / 2 - epsilon);
          expect(Math.abs(trims.cz[i]! - host.z) + trims.sz[i]! / 2, `${groupId}: tangent bounds`).toBeLessThanOrEqual(host.depth / 2 + epsilon);
          expect(trims.cy[i]! - trims.sy[i]! / 2, `${groupId}: wall base bounds`).toBeGreaterThanOrEqual(host.y0 - epsilon);
          expect(trims.cy[i]! + trims.sy[i]! / 2, `${groupId}: wall top bounds`).toBeLessThanOrEqual(host.y0 + host.height + epsilon);
        }
        if (first.placement === 'ledge') {
          const base = group.filter(row => {
            const i = row.trimIndex;
            return Math.abs(trims.cy[i]! - trims.sy[i]! / 2 - low) <= epsilon
              && Math.max(trims.sx[i]!, trims.sz[i]!) > trims.sy[i]!;
          });
          expect(base.length, `${groupId}: physical ledge base population`).toBeGreaterThan(0);
          expect(group.length, `${groupId}: ledge assembly population`).toBeGreaterThan(1);
        }
      }
    }
    expect(deriveCityGreebles(presentCityLayout(deriveCityLayout(seed)))).toEqual(records);
  }, 180000);

  it('uploads real assemblies in the existing trim batch and rejects missing submitted rows', () => {
    const layout = presentCityLayout(deriveCityLayout(424242)), records = deriveCityGreebles(layout), trims = deriveCityTrims(layout);
    const quality = skyriverQualityFor(SkyriverQualityTier.High);
    const city = new SkyriverCity({ layout, quality, colourSwitch: new SkyriverDistrictColourSwitch(true) });
    const camera = new THREE.PerspectiveCamera(62, 1280 / 720, 1, 14000);
    const assertUpload = (batch: THREE.InstancedMesh, sourceIndices: readonly number[], inventory: readonly SkyriverGreebleRecord[]) => {
      expect(inventory.length, 'LAB-GREEBLE-INVENTORY: physical source population').toBeGreaterThanOrEqual(54);
      const slots = new Map(sourceIndices.map((sourceIndex, slot) => [sourceIndex, slot]));
      let submitted = 0;
      for (const category of CATEGORIES) {
        const variants = new Set(inventory.filter(row => row.category === category).map(row => row.variant));
        expect(variants.size, `LAB-GREEBLE-CATEGORY: ${category} variant population`).toBeGreaterThanOrEqual(3);
      }
      for (const record of inventory) {
        const slot = slots.get(record.trimIndex);
        if (slot === undefined || slot >= batch.count || !batch.visible) continue;
        const actual = uploadedRoofBox(batch.instanceMatrix.array, slot * 16);
        if (!(actual.hx > 0 && actual.hy > 0 && actual.hz > 0)) continue;
        const expected = trimRoofBox(trims, record.trimIndex);
        for (const key of ['x', 'y', 'z', 'hx', 'hy', 'hz', 'c', 's'] as const) {
          expect(Math.abs(actual[key] - expected[key]), `submitted ${record.trimIndex}:${key}`).toBeLessThanOrEqual(tolerance(actual[key], expected[key]));
        }
        expect(batch.geometry.getAttribute('aKind').getX(slot)).toBe(2);
        submitted++;
      }
      expect(submitted, 'LAB-GREEBLE-UPLOAD: submitted physical component population').toBeGreaterThanOrEqual(54);
      expect(submitted, 'LAB-GREEBLE-COMPLETE: every physical component is submitted').toBe(inventory.length);
    };
    try {
      for (const mode of ['impostor', 'geometry'] as const) {
        city.setFarMode(mode);
        for (const tick of [0, 30, 120]) city.update({ tick, alpha: 0, time: tick / 30, dt: 1 / 30, projection: null, routeV: 0, camera, quality });
        const batch = city.group.getObjectByName('skyriver.city.trim');
        if (!(batch instanceof THREE.InstancedMesh)) throw new Error('LAB-GREEBLE-TRIM-BATCH-MISSING');
        const names: string[] = [];
        city.group.traverse(object => { if (object instanceof THREE.Mesh) names.push(object.name); });
        expect(names.length, 'LAB-GREEBLE-BATCHES: active city geometry').toBeGreaterThan(0);
        expect(names.sort()).toEqual(['skyriver.city.impostors', 'skyriver.city.signs', 'skyriver.city.towers', 'skyriver.city.trim']);
        const sourceIndices = city.signMountEvidence().trims;
        assertUpload(batch, sourceIndices, records);
        expect(() => assertUpload(batch, sourceIndices, [])).toThrow('LAB-GREEBLE-INVENTORY');
        const firstKitSlot = Math.min(...records.map(row => sourceIndices.indexOf(row.trimIndex)));
        expect(firstKitSlot, 'LAB-GREEBLE-PREFIX: retained city trim population').toBeGreaterThan(0);
        const fullCount = batch.count;
        batch.count = firstKitSlot;
        try { expect(() => assertUpload(batch, sourceIndices, records)).toThrow('LAB-GREEBLE-UPLOAD'); }
        finally { batch.count = fullCount; }
        assertUpload(batch, sourceIndices, records);
      }
    } finally { city.dispose(); }
  }, 180000);
});
