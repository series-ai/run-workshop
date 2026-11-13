import { createHash } from 'node:crypto';
import * as THREE from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { deriveCityHologramSites, HologramMountError, type CityHologramSite } from '../src/render/cityHologramSites';
import { createProjectors } from '../src/render/holograms/projectors';
import { routeLateral } from '../src/render/routeProfile';
import { CANYON_LOOP_LENGTH_M, warpCanyon } from '../src/render/canyonWarp';
import { presentCityLayout } from '../src/render/presentationLayout';
import { deriveCityLayout } from '../src/sim/derive';
import { deriveCityMasses, deriveCityTerraceFamily, deriveTowerProfiles } from '../src/world/cityGeometry';
import { skyriverSolidQueryFor } from '../src/world/solidQuery';

interface Box {
  readonly corners: readonly THREE.Vector3[];
  readonly edges: readonly THREE.Vector3[];
  readonly bounds: THREE.Box3;
}

/** Read all corners with Three.js, without the placement selector's overlap function. */
function box(matrix: THREE.Matrix4): Box {
  const corners: THREE.Vector3[] = [];
  for (const x of [-.5, .5]) for (const y of [-.5, .5]) for (const z of [-.5, .5]) {
    corners.push(new THREE.Vector3(x, y, z).applyMatrix4(matrix));
  }
  const edges = [corners[4]!, corners[2]!, corners[1]!].map(point => point.clone().sub(corners[0]!));
  return { corners, edges, bounds: new THREE.Box3().setFromPoints(corners) };
}

/** Project all corners on the six face normals and nine edge cross products. */
function positiveVolumeOverlap(a: Box, b: Box): boolean {
  if (!a.bounds.intersectsBox(b.bounds)) return false;
  const normals = (edges: readonly THREE.Vector3[]) => [
    edges[0]!.clone().cross(edges[1]!), edges[1]!.clone().cross(edges[2]!), edges[2]!.clone().cross(edges[0]!),
  ];
  const axes = [...normals(a.edges), ...normals(b.edges),
    ...a.edges.flatMap(edge => b.edges.map(other => edge.clone().cross(other)))];
  for (const axis of axes) {
    if (axis.lengthSq() < 1e-18) continue;
    axis.normalize();
    const project = (points: readonly THREE.Vector3[]) => points.map(point => point.dot(axis));
    const ap = project(a.corners), bp = project(b.corners);
    const overlap = Math.min(Math.max(...ap), Math.max(...bp)) - Math.max(Math.min(...ap), Math.min(...bp));
    if (overlap <= 1e-7) return false;
  }
  return true;
}

function projectionBoxes(site: CityHologramSite): readonly Box[] {
  return [site.projectionVolumeMatrix, site.signVolumeMatrix, site.hardwareVolumeMatrix]
    .map(matrix => box(new THREE.Matrix4().fromArray(matrix)));
}

function projectorFor(site: CityHologramSite) {
  const inverse = new THREE.Matrix4().fromArray(site.matrix).invert();
  const mount = site.mount;
  return createProjectors(.00078, { ...(mount.kind === 'terrace'
    ? { support: 'floor' as const, fixtures: mount.terrace.display.fixtures.map(fixture => {
      const local = new THREE.Vector3(fixture.position.x, fixture.position.y, fixture.position.z).applyMatrix4(inverse);
      return { id: fixture.id, position: local.toArray(), headingRad: fixture.headingRad - mount.terrace.headingRad, size: 3 };
    }) } : { support: 'flat' as const }), targetTransforms: {
    figure: inverse.clone().multiply(new THREE.Matrix4().fromArray(site.projectionMatrix)),
    sign: inverse.clone().multiply(new THREE.Matrix4().fromArray(site.signMatrix)),
  } });
}

const digest = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
type Layout = ReturnType<typeof presentCityLayout>;
interface City { readonly layout: Layout; readonly sites: readonly CityHologramSite[]; readonly authorityHash: string }
const cities = new Map<number, City>();
const seeds = [424242, 0] as const;

beforeAll(() => {
  for (const seed of seeds) {
    const layout = presentCityLayout(deriveCityLayout(seed));
    const authorityHash = digest(layout.boxes);
    cities.set(seed, { layout, sites: deriveCityHologramSites(layout), authorityHash });
  }
}, 180000);

describe('real city hologram placement', () => {
  it('uses the admitted physical club floor and neutral display slot', () => {
    const { layout, sites } = cities.get(424242)!;
    const club = deriveCityTerraceFamily(layout).sites.find(site => site.purpose === 'club')!;
    expect(club).toBeDefined();
    if (club.purpose !== 'club') throw Error('Expected a club display.');
    expect(club.floorRef).toEqual({ sourceKind: 0, sourceIndex: 4746 });
    const site = sites[0]!;
    expect(site.mount.kind).toBe('terrace');
    if (site.mount.kind !== 'terrace') throw Error('EXPECTED_PHYSICAL_TERRACE');
    expect(site.mount.terrace).toBe(club);
    const floor = layout.boxes.find(solid => solid.sourceKind === club.floorRef.sourceKind && solid.sourceIndex === club.floorRef.sourceIndex)!;
    expect(site.supportId).toBe(9492);
    expect(site.mount.hostMatrix).toEqual(floor.matrix);
    const host = layout.boxes.find(solid => solid.id === club.hostId)!;
    const mass = deriveCityMasses(layout)[host.sourceIndex]!;
    expect(site.routeV).toBe(mass.anchorV ?? mass.z);
    expect(site.routeV).toBe(5440);
    const feet = new THREE.Vector3(0, 10, 6).applyMatrix4(new THREE.Matrix4().fromArray(site.projectionMatrix));
    expect(feet.distanceTo(new THREE.Vector3().setFromMatrixPosition(new THREE.Matrix4().fromArray(club.display.baseTransform))))
      .toBeLessThan(1e-5);
    const signCenter = new THREE.Vector3(-33.5, 32.5, 11.5).applyMatrix4(new THREE.Matrix4().fromArray(site.signMatrix));
    expect(signCenter.distanceTo(new THREE.Vector3().setFromMatrixPosition(new THREE.Matrix4().fromArray(club.display.marquee.baseTransform))))
      .toBeLessThan(1e-5);
  });

  it('reports a missing required physical host with a typed reason and no fallback', () => {
    const { layout } = cities.get(424242)!;
    let failure: unknown = null;
    try { deriveCityHologramSites({ ...layout, boxes: layout.boxes.filter(row => row.id !== 9492) }); }
    catch (error) { failure = error; }
    expect(failure).toBeInstanceOf(HologramMountError);
    if (!(failure instanceof HologramMountError)) throw Error('EXPECTED_TYPED_MOUNT_FAILURE');
    expect(failure.code).toBe('TERRACE_HOST_MISSING');
    expect(failure.reason).toBe('HOST_IDENTITY');
  });

  it('keeps the admitted club approach visible and at least 100 m from the route', () => {
    const { layout, sites } = cities.get(424242)!;
    const site = sites[0]!, query = skyriverSolidQueryFor(layout.boxes);
    const start = new THREE.Vector3(...site.approachPosition);
    for (const y of [18, 31, 46]) {
      const target = new THREE.Vector3(0, y, 6).applyMatrix4(new THREE.Matrix4().fromArray(site.projectionMatrix));
      expect(query.sweep(start.x, start.y, start.z, target.x, target.y, target.z, .001), `actual approach to study height ${y}`).toBeNull();
    }
    const host = layout.boxes.find(row => row.id === 9492)!;
    expect(query.sweep(start.x, start.y, start.z, host.matrix[12]!, host.matrix[13]!, host.matrix[14]!, .001), 'solid-query negative control').not.toBeNull();
    let clearance = Infinity;
    for (const values of [site.projectionVolumeMatrix, site.signVolumeMatrix]) {
      const matrix = new THREE.Matrix4().fromArray(values), inverse = matrix.clone().invert();
      const cube = new THREE.Box3(new THREE.Vector3(-.5, -.5, -.5), new THREE.Vector3(.5, .5, .5));
      for (let v = -CANYON_LOOP_LENGTH_M / 2; v <= CANYON_LOOP_LENGTH_M / 2; v += 25) {
        const out = { x: 0, z: 0, heading: 0 };
        warpCanyon(routeLateral(v), v, out);
        const local = new THREE.Vector3(out.x, matrix.elements[13], out.z).applyMatrix4(inverse);
        const closest = cube.clampPoint(local, new THREE.Vector3()).applyMatrix4(matrix);
        clearance = Math.min(clearance, Math.hypot(out.x - closest.x, out.z - closest.z));
      }
    }
    expect(clearance).toBeGreaterThanOrEqual(100);
    expect(site.routeClearanceM).toBeCloseTo(clearance, 5);
  });

  it('keeps the quiet court and its whole building free of generic campaigns', () => {
    const { layout, sites } = cities.get(424242)!;
    const quiet = deriveCityTerraceFamily(layout).sites.find(site => site.purpose === 'quiet-court')!;
    const profile = deriveTowerProfiles(layout).find(row => row.towerKey === quiet.origin.towerKey)!;
    expect(profile.eligibility.kind).toBe('eligible');
    if (!('stages' in profile)) throw Error('Expected a quiet building profile.');
    const masses = deriveCityMasses(layout);
    const owned = new Set(profile.stages.flatMap(stage => stage.massIndices));
    for (const site of sites) {
      expect(owned.has(site.sourceIndex)).toBe(false);
      expect(masses[site.sourceIndex]!.building).not.toBe(profile.building);
      if (site.mount.kind === 'terrace') expect(site.mount.terrace.purpose).toBe('club');
    }
  });

  it('keeps three deterministic canonical hosts without changing the physical authority', () => {
    const city = cities.get(424242)!;
    expect(city.sites.map(site => site.id)).toEqual(['afterhours:terrace-roof-4746-stage-2-negative-z', 'afterhours:226', 'afterhours:64']);
    expect(city.sites.map(site => site.supportId)).toEqual([9492, 226, 64]);
    expect(city.sites.map(site => site.mount.kind)).toEqual(['terrace', 'roof', 'roof']);
    const expected = [
      { approachV: 2300, front: [.34909865670666257, 0, .9370859767842029], offset: [0, 0, 0] },
      { approachV: 5390.149956117026, front: [.7895267127433814, 0, .6137161965148307], offset: [0, 0, 0] },
      { approachV: -50.888895509051906, front: [.6762770579291947, 0, -.7366473653781928], offset: [0, 0, 0] },
    ];
    for (const [index, site] of city.sites.entries()) {
      expect(site.approachV).toBeCloseTo(expected[index]!.approachV, 6);
      site.front.forEach((value, axis) => expect(value).toBeCloseTo(expected[index]!.front[axis]!, 9));
      expect(site.projectionOffset).toEqual(expected[index]!.offset);
    }
    for (const site of city.sites) {
      expect(site.projectionHeightM).toBe(180);
      const scale = new THREE.Vector3().setFromMatrixScale(new THREE.Matrix4().fromArray(site.projectionMatrix));
      expect(scale.x * 42).toBeCloseTo(180, 4);
      expect(scale.y * 42).toBeCloseTo(180, 4);
      expect(scale.z * 42).toBeCloseTo(180, 4);
    }
    expect(deriveCityHologramSites(city.layout)).toEqual(city.sites);
    expect(digest(city.layout.boxes)).toBe(city.authorityHash);
  }, 30000);

  it.each(seeds)('keeps campaign view references at least 2000 metres apart around the loop for seed %s', seed => {
    const { layout, sites, authorityHash } = cities.get(seed)!;
    expect(sites.length).toBeGreaterThan(0);
    expect(sites.length).toBeLessThanOrEqual(3);
    expect(new Set(sites.map(site => site.supportId)).size).toBe(sites.length);
    for (let i = 0; i < sites.length; i++) for (let j = i + 1; j < sites.length; j++) {
      const gap = Math.abs(sites[i]!.campaignRouteV - sites[j]!.campaignRouteV) % CANYON_LOOP_LENGTH_M;
      expect(Math.min(gap, CANYON_LOOP_LENGTH_M - gap)).toBeGreaterThanOrEqual(2000);
    }
    expect(digest(layout.boxes)).toBe(authorityHash);
  });
});

describe('supported projection space', () => {
  it.each(seeds)('fits seven fixture feet on each original roof with a one metre margin for seed %s', seed => {
    const { layout, sites } = cities.get(seed)!;
    let corners = 0;
    for (const site of sites) {
      const projectors = projectorFor(site);
      try {
        expect(projectors.metrics.fixturePositions).toHaveLength(7);
        const host = layout.boxes.find(solid => solid.id === site.supportId)!;
        expect(host.sourceKind).toBe(0);
        expect(host.sourceIndex).toBe(site.sourceIndex);
        expect(site.mount.hostMatrix).toEqual(host.matrix);
        if (site.mount.kind === 'terrace') {
          expect(site.roofMatrix).toBeNull();
          expect(site.roofTopY).toBeNull();
          expect(site.mount.terrace.display.fixtures).toHaveLength(7);
        } else expect(site.roofMatrix).toEqual(host.matrix);
        const inverse = new THREE.Matrix4().fromArray(host.matrix).invert();
        const placement = new THREE.Matrix4().fromArray(site.matrix);
        const roofTop = new THREE.Vector3(0, .5, 0).applyMatrix4(new THREE.Matrix4().fromArray(host.matrix)).y;
        expect(site.mount.topY).toBe(roofTop);
        if (site.mount.kind === 'roof') expect(site.roofTopY).toBe(roofTop);
        const e = inverse.elements;
        const normalX = Math.hypot(e[0]!, e[4]!, e[8]!);
        const normalZ = Math.hypot(e[2]!, e[6]!, e[10]!);
        for (const fixture of projectors.metrics.fixturePositions) {
          const foot = new THREE.Vector3(fixture.position[0], fixture.footBottomY, fixture.position[2]).applyMatrix4(placement);
          expect(foot.y - roofTop).toBeGreaterThanOrEqual(-1e-7);
          expect(foot.y - roofTop).toBeLessThanOrEqual(.05);
          for (const corner of fixture.footprintCorners) {
            const world = new THREE.Vector3(corner[0], corner[1], corner[2]).applyMatrix4(placement);
            const local = world.clone().applyMatrix4(inverse);
            expect(local.y).toBeCloseTo(.5, 6);
            expect((.5 - Math.abs(local.x)) / normalX, `${site.id}:${fixture.id}:x`).toBeGreaterThanOrEqual(1);
            expect((.5 - Math.abs(local.z)) / normalZ, `${site.id}:${fixture.id}:z`).toBeGreaterThanOrEqual(1);
            corners++;
          }
        }
      } finally { projectors.dispose(); }
    }
    expect(corners).toBe(sites.length * 7 * 4);
  });

  it.each(seeds)('keeps display volumes and legacy roof hardware clear of physical boxes for seed %s', seed => {
    const { layout, sites } = cities.get(seed)!;
    for (const site of sites) {
      for (const projection of projectionBoxes(site)) {
        const blockers: number[] = [];
        for (const solid of layout.boxes) {
          if (solid.maxX < projection.bounds.min.x || solid.minX > projection.bounds.max.x
            || solid.maxY < projection.bounds.min.y || solid.minY > projection.bounds.max.y
            || solid.maxZ < projection.bounds.min.z || solid.minZ > projection.bounds.max.z) continue;
          if (positiveVolumeOverlap(projection, box(new THREE.Matrix4().fromArray(solid.matrix)))) blockers.push(solid.id);
        }
        expect(blockers, site.id).toEqual([]);
        for (const corner of projection.corners) {
          expect(corner.distanceTo(site.bounds.center)).toBeLessThanOrEqual(site.bounds.radius);
        }
      }
    }
  });

  it.each(seeds)('contains the actual retargeted projector geometry in each culling bound for seed %s', seed => {
    const { layout, sites } = cities.get(seed)!;
    const point = new THREE.Vector3();
    for (const site of sites) {
      const support = new THREE.Matrix4().fromArray(site.matrix);
      const projectors = projectorFor(site);
      try {
        projectors.group.updateMatrixWorld(true);
        const obstacles = skyriverSolidQueryFor(layout.boxes.filter(solid => solid.id !== site.supportId));
        projectors.group.traverse(object => {
          if (!(object instanceof THREE.Mesh)) return;
          const position = object.geometry.getAttribute('position');
          for (let i = 0; i < position.count; i++) {
            point.fromBufferAttribute(position, i).applyMatrix4(object.matrixWorld).applyMatrix4(support);
            if (object === projectors.housings) expect(obstacles.gap(point.x, point.y, point.z), `${site.id}:opaque-fixture`).toBeGreaterThanOrEqual(-.005);
            expect(point.distanceTo(site.bounds.center), `${site.id}:${object.name}:${i}`)
              .toBeLessThanOrEqual(site.bounds.radius + 1e-4);
          }
        });
      } finally { projectors.dispose(); }
    }
  });
});
