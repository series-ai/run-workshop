import * as THREE from 'three';
import { expect, it } from 'vitest';
import { SkyriverLightFixtures } from '../src/render/lightFixtures';
import { deriveCityLayout, presentCityLayout } from '../src/world/cityAuthority';
import { deriveCityAttachmentFamily, deriveCityFixtureReservations } from '../src/world/cityGeometry';
import { deriveFixtureReservations, FIXTURE_SUPPORT_RULES } from '../src/world/fixtureReservations';
import { encodePhysicalComponent } from '../src/world/physicalEncoding';
import type { SkyriverSolidComponent } from '../src/world/solidQuery';

function containsSphere(box: SkyriverSolidComponent, point: THREE.Vector3, radius: number): boolean {
  return point.x - radius >= box.minX && point.x + radius <= box.maxX
    && point.y - radius >= box.minY && point.y + radius <= box.maxY
    && point.z - radius >= box.minZ && point.z + radius <= box.maxZ;
}

it.each([424242, 0, 4294967295])('contains all original fixture parts and placement probes at seed %i', seed => {
  const layout = presentCityLayout(deriveCityLayout(seed)), family = deriveCityAttachmentFamily(layout);
  const originals = Object.freeze(layout.boxes.filter(row => row.sourceKind === 0 || row.sourceIndex < family.sourceStart));
  const originalLayout = Object.freeze({ ...layout, boxes: originals });
  const fixtures = new SkyriverLightFixtures(originalLayout);
  try {
    const reservations = deriveCityFixtureReservations(layout, originals);
    expect(reservations.length, 'real reservation population').toBeGreaterThan(0);
    expect(fixtures.anchors, 'real original fixture population').toHaveLength(5);
    expect(fixtures.rows, 'real original physical part population').toHaveLength(45);
    const packed = reservations.map((reservation, sourceIndex) => ({ reservation,
      solid: encodePhysicalComponent({ ...reservation.box, sourceKind: 1, sourceIndex }) }));
    const sight = packed.find(row => row.reservation.role === 'entry-visibility');
    if (!sight) throw Error('FIXTURE_RESERVATION_ENTRY_MISSING');
    let moving = 0, vertices = 0, probes = 0;
    const position = fixtures.mesh.geometry.getAttribute('position');
    const rules = FIXTURE_SUPPORT_RULES;
    for (const anchor of fixtures.anchors) {
      const hardware = packed.find(row => row.reservation.supportId === anchor.supportId);
      if (!hardware) throw Error('FIXTURE_RESERVATION_SUPPORT_MISSING');
      for (const row of fixtures.rows.filter(row => row.slot === anchor.slot)) {
        if (row.moving) {
          // This sphere bounds the actual box for every head rotation.
          const radius = Math.hypot(...row.offset) + Math.hypot(...row.size) * 0.5;
          expect(containsSphere(hardware.solid, anchor.lens, radius), `moving part${row.index}`).toBe(true);
          moving += 1;
        } else {
          for (let vertex = row.vertexStart; vertex < row.vertexStart + row.vertexCount; vertex++) {
            const actual = new THREE.Vector3().fromBufferAttribute(position, vertex);
            expect(containsSphere(hardware.solid, actual, 0), `static part${row.index}`).toBe(true);
            vertices += 1;
          }
        }
      }
      const foot = anchor.root.clone().addScaledVector(anchor.outward, rules.footOffsetM);
      const stemStart = anchor.root.clone().addScaledVector(anchor.outward, rules.stemOffsetM);
      const armEnd = anchor.lens.clone().add(new THREE.Vector3(0, rules.armEndRiseM, 0));
      for (const [point, radius] of [
        [foot, rules.footProbeM], [anchor.lens, rules.lensGapM],
        [stemStart, rules.neighbourProbeM], [anchor.stem, rules.neighbourProbeM], [armEnd, rules.neighbourProbeM],
        [stemStart, rules.stemProbeM], [anchor.stem, rules.stemProbeM], [armEnd, rules.stemProbeM],
      ] as const) {
        // Endpoint spheres bound each complete swept capsule inside this convex box.
        expect(containsSphere(hardware.solid, point, radius), `placement probe${anchor.slot}`).toBe(true);
        probes += 1;
      }
      if (anchor.slot === 0) {
        const eye = new THREE.Vector3(...rules.entryEye);
        expect(containsSphere(sight.solid, eye, rules.entrySightRadiusM)).toBe(true);
        expect(containsSphere(sight.solid, anchor.lens, rules.entrySightRadiusM)).toBe(true);
        const wall = originals.find(row => row.id === anchor.supportId);
        if (!wall) throw Error('FIXTURE_RESERVATION_ORIGINAL_WALL_MISSING');
        const oneWall = deriveFixtureReservations([{ role: 'wall', solid: wall }]);
        expect(oneWall, 'one real wall and its visibility envelope').toHaveLength(2);
        const singleSight = oneWall.find(row => row.role === 'entry-visibility');
        if (!singleSight) throw Error('FIXTURE_RESERVATION_SINGLE_ENTRY_MISSING');
        const single = encodePhysicalComponent({ ...singleSight.box, sourceKind: 1, sourceIndex: 0 });
        expect(containsSphere(single, eye, rules.entrySightRadiusM)).toBe(true);
        expect(containsSphere(single, anchor.lens, rules.entrySightRadiusM)).toBe(true);
        expect(containsSphere(single, new THREE.Vector3(single.minX - 1, single.minY, single.minZ), 0)).toBe(false);
      }
    }
    expect(moving, 'all moving parts over every rotation').toBe(30);
    expect(vertices, 'all actual stationary part vertices').toBe(540);
    expect(probes, 'all live placement sphere and capsule endpoints').toBe(40);
    expect(family.sites, 'covered links remain present').toHaveLength(8);
  } finally { fixtures.dispose(); }
}, 180000);
