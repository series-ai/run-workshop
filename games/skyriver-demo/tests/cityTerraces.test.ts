import { deriveAvenueBoxRows } from '../src/world/cityGeometry';
import { beforeAll, describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { deriveCityLayout, presentCityLayout } from '../src/world/cityAuthority';
import { deriveBaseDrawnComponents, deriveCityAttachmentFamily, deriveCityTerraceFamily, deriveDrawnComponents,
  exportCitySnapshot, installCitySnapshot, readCitySnapshot, clearCitySnapshot, citySnapshotFamilyPresence,
  type SkyriverCitySnapshot } from '../src/world/cityGeometry';
import { encodePhysicalComponent } from '../src/world/physicalEncoding';
import { skyriverSolidQueryFor, type SkyriverSolidComponent } from '../src/world/solidQuery';
import { encodeCityGraph, decodeCityGraph, cityLayoutAuthoritySignature } from '../src/render/citySnapshotCodec';
import { deriveCityTerraceOccupation } from '../src/render/cityOccupation';
import type { TerraceBox } from '../src/world/cityTerraces';

const PREFIX = 22362;
const PREFIX_SIGNATURE = 'e91ccd451194038c69b79bc19627204f6701f70ded0675728e9cac53fc322141';
const PREFIX_GRAPH = '5e7c49b0a2e0e048752aefc27b670aa44317d99c2bd5e273057d1204b823e94c';

function physical(value: TerraceBox, sourceIndex = 0): SkyriverSolidComponent {
  return encodePhysicalComponent({ ...value, sourceKind: 1, sourceIndex });
}

function corners(matrix: readonly number[]): THREE.Vector3[] {
  const transform = new THREE.Matrix4().fromArray(matrix), result: THREE.Vector3[] = [];
  for (const x of [-.5, .5]) for (const y of [-.5, .5]) for (const z of [-.5, .5])
    result.push(new THREE.Vector3(x, y, z).applyMatrix4(transform));
  return result;
}

function contactAxes(a: SkyriverSolidComponent, b: SkyriverSolidComponent): number[] {
  const ac = corners(a.matrix), bc = corners(b.matrix);
  const edges = (p: THREE.Vector3[]) => [p[4]!, p[2]!, p[1]!].map(v => v.clone().sub(p[0]!));
  const ae = edges(ac), be = edges(bc), normals = (e: THREE.Vector3[]) => [e[0]!.clone().cross(e[1]!), e[1]!.clone().cross(e[2]!), e[2]!.clone().cross(e[0]!)];
  const axes: THREE.Vector3[] = [];
  for (const axis of [...normals(ae), ...normals(be), ...ae.flatMap(edge => be.map(other => edge.clone().cross(other)))]) {
    if (axis.lengthSq() < 1e-18) continue;
    axis.normalize();
    if (!axes.some(other => Math.abs(axis.dot(other)) > .999999)) axes.push(axis);
  }
  return axes.map(axis => {
    const ap = ac.map(p => p.dot(axis)), bp = bc.map(p => p.dot(axis));
    return Math.min(Math.max(...ap), Math.max(...bp)) - Math.max(Math.min(...ap), Math.min(...bp));
  });
}

function positiveAreaContact(a: SkyriverSolidComponent, b: SkyriverSolidComponent): boolean {
  const overlap = contactAxes(a, b);
  return overlap.every(value => value >= -.005) && overlap.filter(value => value <= .015).length === 1
    && overlap.filter(value => value > .015).every(value => value > .02);
}

function onRoof(value: TerraceBox, floor: SkyriverSolidComponent, margin = 0): void {
  const inverse = new THREE.Matrix4().fromArray(floor.matrix).invert(), e = inverse.elements;
  const nx = Math.hypot(e[0]!, e[4]!, e[8]!), nz = Math.hypot(e[2]!, e[6]!, e[10]!);
  for (const point of corners(physical(value).matrix)) {
    const local = point.applyMatrix4(inverse);
    expect((.5 - Math.abs(local.x)) / nx).toBeGreaterThanOrEqual(margin - .005);
    expect((.5 - Math.abs(local.z)) / nz).toBeGreaterThanOrEqual(margin - .005);
  }
}

function probes(value: TerraceBox): THREE.Vector3[] {
  const transform = new THREE.Matrix4().fromArray(physical(value).matrix), points: THREE.Vector3[] = [];
  for (const x of [-.5, 0, .5]) for (const y of [-.5, 0, .5]) for (const z of [-.5, 0, .5])
    points.push(new THREE.Vector3(x, y, z).applyMatrix4(transform));
  return points;
}

describe('natural roof POIs', () => {
  let layout: ReturnType<typeof presentCityLayout>;
  let snapshot: SkyriverCitySnapshot;
  beforeAll(() => {
    layout = presentCityLayout(deriveCityLayout(424242));
    snapshot = exportCitySnapshot(layout);
  }, 180000);

  it('replaces only the old terrace suffix and preserves all original families', () => {
    const family = deriveCityTerraceFamily(layout);
    expect(family.sites.map(site => site.id)).toEqual(['terrace-roof-4746-stage-2-negative-z', 'terrace-roof-4584-stage-0-negative-x']);
    expect(family.sites.map(site => site.purpose)).toEqual(['club', 'quiet-court']);
    expect(family.sites.map(site => site.hostId)).toEqual([9492, 9168]);
    expect(family.sourceStart).toBe(15950);
    expect(family.parts).toHaveLength(18);
    expect(family.parts.length).toBeLessThanOrEqual(128);
    expect(family.parts.every(part => ['wall', 'roof', 'rail', 'post'].includes(part.role))).toBe(true);
    const prior = [...deriveBaseDrawnComponents(layout), ...deriveCityAttachmentFamily(layout).parts.map(part => ({ ...part, sourceKind: 1 as const }))].map(encodePhysicalComponent);
    expect(prior).toHaveLength(PREFIX);
    expect(deriveAvenueBoxRows(layout), 'avenue rows').toHaveLength(PREFIX + 18);
    expect(layout.boxes.length - (PREFIX + 18), 'urban rows').toBe(15509);
    expect(layout.boxes.slice(0, PREFIX)).toEqual(prior);
    expect(cityLayoutAuthoritySignature(Object.freeze({ ...layout, boxes: Object.freeze(prior) }))).toBe(PREFIX_SIGNATURE);
    const { terraces: _terraces, ...oldFamilies } = snapshot;
    expect(Object.keys(oldFamilies)).toHaveLength(16);
    expect(encodeCityGraph(oldFamilies).hash).toBe(PREFIX_GRAPH);
    expect(family.parts.map(part => part.sourceIndex)).toEqual(Array.from({ length: 18 }, (_, i) => 15950 + i));
    expect(deriveAvenueBoxRows(layout).slice(PREFIX)).toEqual(family.parts.map(part => physical(part, part.sourceIndex)));
  });

  it('uses an original stage roof and the narrower upper stage of the same building', () => {
    for (const site of snapshot.terraces.sites) {
      expect(site.floorRef).toEqual({ sourceKind: 0, sourceIndex: site.origin.hostMassIndex });
      const floor = layout.boxes.find(row => row.sourceKind === 0 && row.sourceIndex === site.floorRef.sourceIndex)!;
      expect(floor.id).toBe(site.hostId);
      expect(layout.boxes.slice(0, PREFIX)).toContain(floor);
      const profile = snapshot.towerProfiles.find(row => row.towerKey === site.origin.towerKey)!;
      expect(profile.eligibility.kind).toBe('eligible');
      if (!('stages' in profile)) throw Error('Expected an existing stage profile.');
      expect(profile.stages.find(stage => stage.stageIndex === site.origin.stageIndex)!.massIndices).toContain(site.origin.hostMassIndex);
      const next = profile.stages.find(stage => stage.stageIndex === site.origin.stageIndex + 1)!;
      expect(site.origin.upperMassIndices.length).toBeGreaterThan(0);
      for (const index of site.origin.upperMassIndices) {
        expect(next.massIndices).toContain(index);
        const upper = layout.boxes.find(row => row.sourceKind === 0 && row.sourceIndex === index)!;
        expect(upper.minY).toBeCloseTo(floor.maxY, 2);
        expect(positiveAreaContact(floor, upper)).toBe(true);
      }
      onRoof(site.floor, floor, 1);
      expect(site.floor.y + site.floor.sy / 2).toBeCloseTo(floor.maxY, 4);
      expect(site.floor.sy).toBeLessThanOrEqual(.11);
      expect(snapshot.terraces.parts.filter(part => part.hostId === site.hostId && part.role === 'roof')
        .every(part => physical(part).minY > floor.maxY + 3)).toBe(true);
    }
  });

  it('connects new matter and each roof to real positive-area supports', () => {
    const known = new Map(layout.boxes.slice(0, PREFIX).map(row => [row.id, row]));
    for (const part of snapshot.terraces.parts) {
      const child = physical(part, part.sourceIndex), parent = known.get(part.supportParent)!;
      expect(parent, `${part.sourceIndex} support`).toBeDefined();
      expect(positiveAreaContact(child, parent), `${part.sourceIndex} contact`).toBe(true);
      known.set(child.id, child);
    }
    for (const site of snapshot.terraces.sites) for (const path of site.supportPaths) {
      expect(path[0]).toBe(site.hostId);
      expect(new Set(path).size).toBe(path.length);
      for (let i = 0; i < path.length; i++) {
        const row = known.get(path[i]!)!;
        expect(row.sourceKind).toBe(0);
        if (i + 1 === path.length) expect(row.minY).toBeLessThanOrEqual(-2600 + .02);
        else {
          const parent = known.get(path[i + 1]!)!, overlaps = contactAxes(row, parent);
          expect(positiveAreaContact(row, parent) || overlaps.every(value => value > .02), `${row.id}/${parent.id} original support`).toBe(true);
        }
      }
    }
    const first = physical(snapshot.terraces.parts[0]!, snapshot.terraces.parts[0]!.sourceIndex);
    const shifted = { ...first, matrix: new THREE.Matrix4().makeTranslation(0, 1, 0).multiply(new THREE.Matrix4().fromArray(first.matrix)).toArray() };
    expect(positiveAreaContact(shifted, known.get(snapshot.terraces.parts[0]!.supportParent)!)).toBe(false);
  });

  it('keeps a usable activity area and an open route through each hollow room', () => {
    const world = skyriverSolidQueryFor(layout.boxes);
    for (const site of snapshot.terraces.sites) {
      const floor = layout.boxes.find(row => row.id === site.hostId)!;
      expect([site.activityZone.sx, site.activityZone.sz].sort((a, b) => a - b)).toEqual([12, 24]);
      expect(Math.min(site.publicPath.sx, site.publicPath.sz)).toBeCloseTo(4, 5);
      expect(site.access.kind).toBe('roof-room');
      expect(site.access.partSources).toHaveLength(7);
      for (const zone of [site.activityZone, site.publicPath, site.access.interior, site.access.apron, site.entrance.volume]) {
        onRoof(zone, floor);
        for (const point of probes(zone)) expect(world.gap(point.x, point.y, point.z), `${site.id} clear zone`).toBeGreaterThanOrEqual(-.005);
      }
      const at = (zone: TerraceBox) => [zone.x, floor.maxY + 1.5, zone.z] as const;
      for (const [start, end] of [[site.access.interior, site.access.apron], [site.access.apron, site.publicPath], [site.publicPath, site.activityZone]]) {
        const a = at(start!), b = at(end!);
        expect(world.sweep(...a, ...b, .3), `${site.id} open access route`).toBeNull();
      }
      const wall = snapshot.terraces.parts.find(part => part.sourceIndex === site.access.partSources[0])!;
      const a = at(site.access.interior);
      expect(world.sweep(...a, wall.x, floor.maxY + 1.5, wall.z, .3), 'real wall negative control').not.toBeNull();
    }
  });

  it('keeps all seven club footprints on the original roof and gives quiet use no media', () => {
    const club = snapshot.terraces.sites.find(site => site.purpose === 'club')!;
    const quiet = snapshot.terraces.sites.find(site => site.purpose === 'quiet-court')!;
    if (club.purpose !== 'club' || quiet.purpose !== 'quiet-court') throw Error('Expected both POI purposes.');
    expect(club.display.heightM).toBe(180);
    expect(club.display.campaignId).toBe('afterhours');
    expect(club.display.fixtures).toHaveLength(7);
    const floor = layout.boxes.find(row => row.id === club.hostId)!, query = skyriverSolidQueryFor([floor]);
    for (const fixture of club.display.fixtures) {
      onRoof(fixture.footprint, floor, 1);
      expect(Math.abs(query.gap(fixture.position.x, fixture.position.y, fixture.position.z))).toBeLessThan(.005);
      expect(fixture.position.y).toBeCloseTo(floor.maxY, 4);
    }
    expect(quiet.display).toBeNull();
    expect(quiet.equipmentZone).toBeNull();
    expect(quiet.reservations.some(row => ['display', 'sign', 'equipment'].includes(row.role))).toBe(false);
  });

  it('keeps bounded visible occupation on the real roof and outside solid matter', () => {
    const groups = deriveCityTerraceOccupation(layout);
    expect(groups.map(group => group.terraceId)).toEqual(snapshot.terraces.sites.map(site => site.id));
    expect(groups.reduce((sum, group) => sum + group.parts.length, 0)).toBeLessThanOrEqual(240);
    for (const group of groups) {
      const site = snapshot.terraces.sites.find(site => site.id === group.terraceId)!, floor = layout.boxes.find(row => row.id === group.floorId)!;
      expect(floor.id).toBe(site.hostId);
      expect(floor.sourceKind).toBe(0);
      const club = site.purpose === 'club';
      expect(group.personCount).toBe(club ? 8 : 4);
      expect(group.tableCount).toBe(club ? 4 : 1);
      expect(group.benchCount).toBe(club ? 0 : 2);
      expect(group.counterCount).toBe(club ? 1 : 0);
      expect(group.planterCount).toBe(2);
      expect(group.lampCount).toBe(2);
      expect(group.parts).toHaveLength(club ? 102 : 63);
      expect(group.parts.filter(part => part.role === 'head')).toHaveLength(club ? 8 : 4);
      expect(group.parts.filter(part => part.role === 'table' && part.support.kind === 'floor')).toHaveLength(club ? 4 : 1);
      expect(group.parts.filter(part => part.role === 'counter' && part.support.kind === 'floor')).toHaveLength(club ? 1 : 0);
      expect(group.parts.filter(part => part.role === 'seat' && part.support.kind === 'floor')).toHaveLength(club ? 0 : 4);
      expect(group.parts.filter(part => part.role === 'planter')).toHaveLength(2);
      expect(group.parts.filter(part => part.role === 'lamp' && part.support.kind === 'floor')).toHaveLength(2);
      const world = skyriverSolidQueryFor(layout.boxes.filter(row => row.id !== floor.id));
      for (const part of group.parts) for (const point of corners(part.matrix)) {
        expect(point.y).toBeGreaterThanOrEqual(floor.maxY - .005);
        expect(world.gap(point.x, point.y, point.z), `${site.id}:${part.role}`).toBeGreaterThanOrEqual(-.005);
      }
    }
  });

  function rejectsWithoutWrite(candidate: unknown, subject = layout): void {
    const before = readCitySnapshot(subject), parts = deriveDrawnComponents(subject), family = deriveCityTerraceFamily(subject), authority = subject.boxes;
    expect(() => installCitySnapshot(subject, candidate)).toThrow(/terrace|TERRACE|PHYSICAL/u);
    expect(readCitySnapshot(subject)).toEqual(before);
    expect(deriveDrawnComponents(subject)).toBe(parts);
    expect(deriveCityTerraceFamily(subject)).toBe(family);
    expect(subject.boxes).toBe(authority);
  }

  it('rejects changed physical parts, floor authority and stage origin before writes', () => {
    const family = snapshot.terraces, site = family.sites[0]!;
    const { terraces: _terraces, ...missing } = snapshot;
    rejectsWithoutWrite(missing);
    for (const change of [{ y: family.parts[0]!.y + 1 }, { sourceIndex: 0 }, { supportParent: 999999 }, { role: 'slab' }])
      rejectsWithoutWrite({ ...snapshot, terraces: { ...family, parts: [{ ...family.parts[0]!, ...change }, ...family.parts.slice(1)] } });
    for (const changed of [
      { ...site, floorRef: { sourceKind: 1, sourceIndex: site.floorRef.sourceIndex } },
      { ...site, floorRef: { ...site.floorRef, sourceIndex: site.floorRef.sourceIndex + 1 } },
      { ...site, floor: { ...site.floor, y: site.floor.y + 1 } },
      { ...site, origin: { ...site.origin, hostMassIndex: site.origin.hostMassIndex + 1 } },
      { ...site, origin: { ...site.origin, towerKey: 'wrong-building' } },
      { ...site, origin: { ...site.origin, upperMassIndices: [4585] } },
    ]) rejectsWithoutWrite({ ...snapshot, terraces: { ...family, sites: [changed, ...family.sites.slice(1)] } });
  });

  it('rejects blocked access, undersized activity and invalid media union before writes', () => {
    const family = snapshot.terraces, club = family.sites[0]!, quiet = family.sites[1]!;
    const wall = family.parts[0]!;
    for (const changed of [
      { ...club, activityZone: { ...club.activityZone, sx: 1 } },
      { ...club, access: { ...club.access, partSources: [] } },
      { ...club, access: { ...club.access, interior: { ...club.access.interior, x: wall.x, z: wall.z } } },
      { ...club, entrance: { ...club.entrance, volume: { ...club.entrance.volume, x: wall.x, z: wall.z } } },
      { ...club, publicPath: { ...club.publicPath, x: wall.x, z: wall.z } },
      { ...club, display: null },
      { ...club, equipmentZone: null },
      { ...club, display: { ...club.display!, baseTransform: club.display!.baseTransform.map((value, index) => index === 12 ? value + 1 : value) } },
      { ...club, display: { ...club.display!, fixtures: club.display!.fixtures.map((fixture, index) => index === 0
        ? { ...fixture, position: { ...fixture.position, x: fixture.position.x + 1 } } : fixture) } },
    ]) rejectsWithoutWrite({ ...snapshot, terraces: { ...family, sites: [changed, quiet] } });
    for (const changed of [{ ...quiet, display: club.display }, { ...quiet, equipmentZone: club.equipmentZone }])
      rejectsWithoutWrite({ ...snapshot, terraces: { ...family, sites: [club, changed] } });
  });

  it('rejects missing canonical places and extra rejection records without cache writes', () => {
    const family = snapshot.terraces;
    rejectsWithoutWrite({ ...snapshot, terraces: { ...family, sites: [], parts: [], rejections: [] } });
    rejectsWithoutWrite({ ...snapshot, terraces: { ...family, sites: family.sites.slice(1),
      rejections: [{ purpose: 'club', hostId: 9492, reason: 'ORIGIN_INVALID' }] } });
    rejectsWithoutWrite({ ...snapshot, terraces: { ...family,
      rejections: [{ purpose: 'club', hostId: 9492, reason: 'HOST_SIZE' }] } });
  });

  it('rejects an incorrect unauthored census on a real noncanonical seed without cache writes', () => {
    const other = presentCityLayout(deriveCityLayout(0)), original = exportCitySnapshot(other);
    expect(original.terraces.sites).toHaveLength(0);
    expect(original.terraces.parts).toHaveLength(0);
    expect(original.terraces.rejections).toEqual([
      { purpose: 'club', hostId: null, reason: 'UNAUTHORED_CLUB' },
      { purpose: 'quiet-court', hostId: null, reason: 'UNAUTHORED_PLACE' },
    ]);
    for (const rejections of [[], original.terraces.rejections.slice(0, 1),
      [{ purpose: 'club', hostId: null, reason: 'HOST_SIZE' }, original.terraces.rejections[1]]])
      rejectsWithoutWrite({ ...original, terraces: { ...original.terraces, rejections } }, other);
  }, 180000);

  it('rejects a cold invalid floor reference without creating any family cache', () => {
    clearCitySnapshot(layout.seed);
    expect(Object.values(citySnapshotFamilyPresence(layout.seed)).every(value => !value)).toBe(true);
    const site = snapshot.terraces.sites[0]!;
    try {
      expect(() => installCitySnapshot(layout, { ...snapshot, terraces: { ...snapshot.terraces,
        sites: [{ ...site, floorRef: { sourceKind: 0, sourceIndex: 0 } }, ...snapshot.terraces.sites.slice(1)] } })).toThrow();
      expect(Object.values(citySnapshotFamilyPresence(layout.seed)).every(value => !value)).toBe(true);
    } finally { installCitySnapshot(layout, snapshot); }
  });

  it('round-trips all seventeen families without changing the physical authority', () => {
    const encoded = encodeCityGraph(snapshot), decoded = decodeCityGraph(encoded), before = deriveDrawnComponents(layout), authority = layout.boxes;
    clearCitySnapshot(layout.seed);
    expect(Object.values(citySnapshotFamilyPresence(layout.seed)).every(value => !value)).toBe(true);
    installCitySnapshot(layout, decoded);
    expect(Object.values(citySnapshotFamilyPresence(layout.seed))).toHaveLength(17);
    expect(Object.values(citySnapshotFamilyPresence(layout.seed)).every(Boolean)).toBe(true);
    expect(deriveDrawnComponents(layout)).toEqual(before);
    expect(layout.boxes).toBe(authority);
    expect(deriveCityTerraceFamily(layout)).toBe((decoded as SkyriverCitySnapshot).terraces);
  });
});
