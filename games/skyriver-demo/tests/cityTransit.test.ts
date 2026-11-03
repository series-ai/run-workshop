import * as THREE from 'three';
import { beforeAll, afterAll, describe, expect, it } from 'vitest';
import { SkyriverCityTransit } from '../src/render/cityTransit';
import { SKYRIVER_DETAIL_ATTRIBUTES, SKYRIVER_DETAIL_KIND } from '../src/render/architecturalDetails';
import { deriveCityLayout, presentCityLayout } from '../src/sim/derive';
import { deriveCityAttachmentFamily } from '../src/world/cityGeometry';
import { createAffineBox, readAffineBox } from '../src/world/affine';
import { affineBoxClosest, createAffineClosest } from '../src/world/affineContact';

let layout: ReturnType<typeof deriveCityLayout>;
let transit: SkyriverCityTransit;
let geometry: THREE.BufferGeometry;
beforeAll(() => {
  layout = presentCityLayout(deriveCityLayout(424242));
  transit = new SkyriverCityTransit(layout, []);
  geometry = transit.createGeometry();
}, 180000);
afterAll(() => geometry?.dispose());

describe('real covered transit geometry', () => {
  it('uses the existing shared draw format and has no missing or non-finite data', () => {
    expect(transit.exclusions).toEqual([]);
    expect(transit.routes).toHaveLength(8);
    expect(geometry.index).toBeNull();
    expect(geometry.groups).toEqual([]);
    const count = geometry.getAttribute('position').count;
    expect(count).toBeGreaterThan(5000);
    expect(count).toBeLessThanOrEqual(65000);
    for (const [name, size] of Object.entries(SKYRIVER_DETAIL_ATTRIBUTES)) {
      const attribute = geometry.getAttribute(name);
      expect(attribute.count).toBe(count);
      expect(attribute.itemSize).toBe(size);
      expect(Array.from(attribute.array).every(Number.isFinite)).toBe(true);
    }
  });

  it('keeps every train vertex at both travel extrema inside its real supported passage', () => {
    const sites = deriveCityAttachmentFamily(layout).sites;
    const p = geometry.getAttribute('position'), kind = geometry.getAttribute('aDetailKind');
    const slot = geometry.getAttribute('aDetailSlot'), closest = createAffineClosest();
    const original = JSON.stringify(layout.boxes);
    let trainVertices = 0, staticVertices = 0, minimumSeparation = Infinity;
    for (const route of transit.routes) {
      const site = sites.find(item => item.id === route.siteId)!;
      const authority = layout.boxes.find(row => row.id === site.hostId)!;
      const floor = readAffineBox(authority.matrix, 0, createAffineBox());
      for (let i = 0; i < p.count; i += 1) {
        if (slot.getX(i) !== route.slot) continue;
        const moving = kind.getX(i) === SKYRIVER_DETAIL_KIND.transit;
        expect(kind.getX(i)).toBe(moving ? SKYRIVER_DETAIL_KIND.transit : SKYRIVER_DETAIL_KIND.identity);
        if (moving) trainVertices += 1; else staticVertices += 1;
        for (const offset of moving ? [-route.travelHalfM, route.travelHalfM] : [0]) {
          const x = p.getX(i) + route.along[0] * offset;
          const y = p.getY(i);
          const z = p.getZ(i) + route.along[2] * offset;
          const dx = x - route.centre[0], dz = z - route.centre[2];
          const along = dx * route.along[0] + dz * route.along[2];
          const cross = dx * route.cross[0] + dz * route.cross[2];
          expect(Math.abs(along), `${route.siteId} along`).toBeLessThanOrEqual(site.lengthM / 2 + 0.002);
          expect(Math.abs(cross), `${route.siteId} cross`).toBeLessThan(site.widthM / 2 - 0.001);
          expect(y).toBeGreaterThanOrEqual(site.floorY - 0.002);
          expect(y).toBeLessThanOrEqual(site.floorY + (moving ? 4.6 : 5.7) + 0.002);
          affineBoxClosest(floor, x, y, z, closest);
          expect(closest.distance).toBeLessThanOrEqual((moving ? 4.6 : 5.7) + 0.002);
          if (moving) minimumSeparation = Math.min(minimumSeparation, 14 - closest.distance - 7.368885513204993);
        }
      }
    }
    expect(trainVertices).toBeGreaterThan(5000);
    expect(staticVertices).toBeGreaterThan(1000);
    expect(trainVertices + staticVertices).toBe(p.count);
    expect(minimumSeparation).toBeGreaterThan(2.02);
    expect(JSON.stringify(layout.boxes)).toBe(original);
  });

  it('updates only route uniforms and restores the same time without retained motion state', () => {
    const arrays = Object.fromEntries(Object.entries(geometry.attributes).map(([name, attribute]) =>
      [name, new Uint8Array(attribute.array.buffer).slice()]));
    transit.update(10.125);
    const first = transit.offsets.map(row => row.toArray());
    const dwell = Array.from(transit.dwell);
    transit.update(10000);
    transit.update(-123);
    transit.update(10.125);
    expect(transit.offsets.map(row => row.toArray())).toEqual(first);
    expect(Array.from(transit.dwell)).toEqual(dwell);
    expect(transit.offsets).toHaveLength(8);
    for (const [name, attribute] of Object.entries(geometry.attributes)) {
      expect(new Uint8Array(attribute.array.buffer)).toEqual(arrays[name]);
      expect((attribute as THREE.BufferAttribute).version).toBe(0);
    }
  });
});
