import * as THREE from 'three';
import { beforeAll, expect, it } from 'vitest';
import { buildCityOccupationGeometry, deriveCityOccupation, type CityOccupationSite } from '../src/render/cityOccupation';
import { presentCityLayout } from '../src/render/presentationLayout';
import { deriveCityLayout } from '../src/sim/derive';
import { createAffineBox, readAffineBox } from '../src/world/affine';
import { affineBoxClosest, createAffineClosest } from '../src/world/affineContact';
import { skyriverSolidQueryFor, type SkyriverSolidComponent } from '../src/world/solidQuery';

let layout: ReturnType<typeof deriveCityLayout>;
let sites: readonly CityOccupationSite[];
beforeAll(() => {
  layout = presentCityLayout(deriveCityLayout(424242));
  sites = deriveCityOccupation(layout);
}, 180000);

function changedBox(source: SkyriverSolidComponent, matrix: THREE.Matrix4): SkyriverSolidComponent {
  const values = matrix.elements.map(Math.fround), box = createAffineBox();
  readAffineBox(values, 0, box);
  const bounds = new THREE.Box3().setFromArray(box.corners);
  return { ...source, matrix: Object.freeze(values), minX: bounds.min.x, maxX: bounds.max.x,
    minY: bounds.min.y, maxY: bounds.max.y, minZ: bounds.min.z, maxZ: bounds.max.z };
}

it('selects twelve repeatable real supported floors near and away from the route', () => {
  const before = JSON.stringify(layout.boxes);
  expect(sites.length).toBe(12);
  expect(new Set(sites.map(site => site.hostId)).size).toBe(12);
  expect(sites.some(site => site.offRoute)).toBe(true);
  expect(sites.some(site => !site.offRoute)).toBe(true);
  expect(sites.every(site => site.supportHostIds.length > 0)).toBe(true);
  expect(sites.reduce((sum, site) => sum + site.parts.length, 0)).toBe(144);
  expect(deriveCityOccupation(layout)).toEqual(sites);
  expect(JSON.stringify(layout.boxes)).toBe(before);
});

it('keeps real feet on floors, human scale, supported parts, and clear world triangles', () => {
  const query = skyriverSolidQueryFor(layout.boxes), closest = createAffineClosest();
  let sampleCount = 0;
  for (const site of sites) {
    const host = createAffineBox(); readAffineBox(site.hostMatrix, 0, host);
    const inverse = new THREE.Matrix4().fromArray(site.hostMatrix).invert();
    let low = Infinity, high = -Infinity;
    for (const part of site.parts) {
      if (part.subject === 'person') { low = Math.min(low, part.bounds.min[1]); high = Math.max(high, part.bounds.max[1]); }
      if (part.support.kind === 'floor') {
        const local = new THREE.Vector3(...part.support.foot).applyMatrix4(inverse);
        expect(local.y).toBeCloseTo(0.5, 7);
        expect(part.bounds.min[1]).toBeCloseTo(site.floorTopY, 7);
      } else expect(part.support.partIndex).toBeLessThan(site.parts.indexOf(part));
      const box = createAffineBox(); readAffineBox(part.matrix, 0, box);
      for (let corner = 0; corner < 8; corner += 1) {
        const world = new THREE.Vector3(box.corners[corner * 3], box.corners[corner * 3 + 1], box.corners[corner * 3 + 2]);
        affineBoxClosest(host, world.x, world.y, world.z, closest);
        expect(closest.distance).toBeLessThan(2);
        expect(query.gap(world.x, world.y, world.z), `${site.hostId}:${part.role}`).toBeGreaterThan(-0.0001);
        const local = world.clone().applyMatrix4(inverse);
        expect(Math.abs(local.x)).toBeLessThan(0.5); expect(Math.abs(local.z)).toBeLessThan(0.5);
        sampleCount += 1;
      }
      expect(query.gap(part.matrix[12]!, part.matrix[13]!, part.matrix[14]!)).toBeGreaterThanOrEqual(0);
    }
    expect(high - low).toBeCloseTo(1.81, 7);
  }
  expect(sampleCount).toBe(1152);
});

it('rejects a selected floor under a real affine cover and an undersized floor', () => {
  const site = sites[0]!, host = layout.boxes.find(row => row.id === site.hostId)!;
  const old = layout.boxes.find(row => row.sourceKind === 0)!;
  const coverMatrix = new THREE.Matrix4().fromArray(host.matrix);
  coverMatrix.scale(new THREE.Vector3(1, 3 / host.matrix[5]!, 1)).setPosition(host.matrix[12]!, site.floorTopY + 1.5, host.matrix[14]!);
  const cover = changedBox(old, coverMatrix);
  const blocked = { ...layout, boxes: layout.boxes.map(row => row.id === old.id ? cover : row) };
  const query = skyriverSolidQueryFor(blocked.boxes), part = site.parts[0]!;
  expect(query.gap(part.matrix[12]!, part.matrix[13]!, part.matrix[14]!)).toBeLessThan(0);
  const replaced = deriveCityOccupation(blocked);
  expect(replaced.length).toBe(12); expect(replaced.some(row => row.hostId === site.hostId)).toBe(false);
  const matrix = new THREE.Matrix4().fromArray(host.matrix), size = new THREE.Vector3().setFromMatrixScale(matrix);
  matrix.scale(new THREE.Vector3(2 / size.x, 1, 2 / size.z));
  const tiny = changedBox(host, matrix);
  const resized = deriveCityOccupation({ ...layout, boxes: layout.boxes.map(row => row.id === host.id ? tiny : row) });
  expect(resized.length).toBe(12); expect(resized.some(row => row.hostId === site.hostId)).toBe(false);
});

it('uploads bounded world triangles with the nine shared detail attributes', () => {
  const geometry = buildCityOccupationGeometry(sites);
  try {
    const dimensions = { position: 3, normal: 3, aDetailLocal: 3, aDetailKind: 1, aDetailSlot: 1,
      aDetailLens: 1, aDetailColor: 3, aDetailGlow: 3, aDetailStroke: 1 };
    expect(geometry.index).toBeNull(); expect(geometry.groups).toEqual([]);
    expect(Object.keys(geometry.attributes).sort()).toEqual(Object.keys(dimensions).sort());
    for (const [name, size] of Object.entries(dimensions)) {
      const attribute = geometry.getAttribute(name);
      expect(attribute.itemSize).toBe(size); expect(attribute.count).toBe(5184);
      expect(Array.from(attribute.array).every(Number.isFinite)).toBe(true);
    }
    for (let vertex = 0; vertex < 5184; vertex += 1) {
      expect(geometry.getAttribute('aDetailKind').getX(vertex)).toBe(2);
      expect(geometry.getAttribute('aDetailSlot').getX(vertex)).toBe(-1);
      expect(geometry.getAttribute('aDetailLens').getX(vertex)).toBe(0);
      expect(new THREE.Vector3().fromBufferAttribute(geometry.getAttribute('aDetailGlow'), vertex).lengthSq()).toBe(0);
      expect(new THREE.Vector3().fromBufferAttribute(geometry.getAttribute('normal'), vertex).length()).toBeCloseTo(1, 5);
    }
  } finally { geometry.dispose(); }
});
