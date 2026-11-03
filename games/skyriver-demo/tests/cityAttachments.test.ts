import { describe, expect, it } from 'vitest';
import { affineBoxCorners, packAffineY } from '../src/world/affine';
import { skyMath } from '../src/world/pinnedMath';
import { skyriverSolidQueryFor, type SkyriverSolidComponent } from '../src/world/solidQuery';
import { deriveCityAttachments, type AttachmentBox, type AttachmentHost,
  type CityAttachmentInput } from '../src/world/cityAttachments';

function solid(id: number, box: AttachmentBox, sourceKind: 0 | 1 = 0): SkyriverSolidComponent {
  const matrix = new Float32Array(16), corners = new Float64Array(24);
  packAffineY(matrix, 0, box.x, box.y, box.z, box.sx, box.sy, box.sz, box.headingRad);
  affineBoxCorners(matrix, 0, corners);
  const axis = (offset: number) => Array.from({ length: 8 }, (_, i) => corners[i * 3 + offset]!);
  return Object.freeze({ id, sourceKind, sourceIndex: Math.floor(id / 2),
    matrix: Object.freeze(Array.from(matrix)), minX: Math.min(...axis(0)), maxX: Math.max(...axis(0)),
    minY: Math.min(...axis(1)), maxY: Math.max(...axis(1)), minZ: Math.min(...axis(2)), maxZ: Math.max(...axis(2)) });
}

function fixture(headingRad = 0, offset = 0, zLong = false): CityAttachmentInput {
  const c = skyMath.cos(headingRad), s = skyMath.sin(headingRad);
  const floor = solid(301, { x: offset, y: 998.5, z: -offset, sx: zLong ? 8 : 100,
    sy: 3, sz: zLong ? 100 : 8, headingRad }, 1);
  const along = zLong ? [s, c] : [c, -s];
  const supports = [-1, 1].map((sign, i) => solid(100 + i * 2, {
    x: offset + along[0]! * sign * 50, y: -795, z: -offset + along[1]! * sign * 50,
    sx: zLong ? 20 : 14, sy: 3610, sz: zLong ? 14 : 20, headingRad }));
  const host: AttachmentHost = Object.freeze({ solid: floor, headingRad, materialOwner: 17, anchorV: 0.4 });
  return Object.freeze({ seed: 2731, sourceStart: 15700, hosts: Object.freeze([host]),
    blockers: Object.freeze([floor, ...supports]), signBlockers: Object.freeze([]), fixtureBlockers: Object.freeze([]), routeBlocked: () => false });
}

function corners(component: SkyriverSolidComponent): number[][] {
  const values = new Float64Array(24); affineBoxCorners(component.matrix, 0, values);
  return Array.from({ length: 8 }, (_, i) => [values[i * 3]!, values[i * 3 + 1]!, values[i * 3 + 2]!]);
}

function assertActualContacts(input: CityAttachmentInput) {
  const output = deriveCityAttachments(input);
  expect(output.sites).toHaveLength(1);
  const existing = new Map(input.blockers.map(row => [row.id, row]));
  for (const part of output.parts) {
    const child = solid(part.sourceIndex * 2 + 1, part, 1);
    const parent = existing.get(part.supportParent)!;
    expect(parent, `parent for ${part.role}`).toBeDefined();
    const parentQuery = skyriverSolidQueryFor([parent]);
    const childQuery = skyriverSolidQueryFor([child]);
    const closest = Math.min(...corners(child).map(([x, y, z]) => parentQuery.gap(x!, y!, z!)),
      ...corners(parent).map(([x, y, z]) => childQuery.gap(x!, y!, z!)));
    expect(closest, `physical contact for ${part.role}`).toBeLessThan(0.015);
    if (part.role === 'post') {
      const host = input.hosts[0]!.solid;
      const hostQuery = skyriverSolidQueryFor([host]);
      for (const [x, y, z] of corners(child).filter((_, i) => (i & 2) === 0)) {
        expect(hostQuery.gap(x!, y!, z!), 'post lower corner on original floor').toBeLessThan(0.005);
      }
    }
    existing.set(child.id, child);
  }
  for (const path of output.sites[0]!.supportPaths) {
    expect(input.blockers.find(row => row.id === path[path.length - 1])!.minY).toBeLessThanOrEqual(-2600);
  }
  const site = output.sites[0]!;
  const floorQuery = skyriverSolidQueryFor([input.hosts[0]!.solid]);
  for (const mouth of site.endpoints) expect(Math.abs(floorQuery.gap(mouth.x, mouth.y, mouth.z))).toBeLessThan(0.005);
  const allNew = skyriverSolidQueryFor([...existing.values()].filter(row => row.id >= 31401));
  for (const mouth of site.endpoints) expect(allNew.gap(mouth.x, mouth.y + 2.5, mouth.z)).toBeGreaterThan(1.5);
}

describe('covered city attachments', () => {
  it('seats every post and connects each part through real packed collision geometry', () => assertActualContacts(fixture()));
  it('retains exact affine contact at rotated, distant X and Z floors', () => {
    assertActualContacts(fixture(0.417, 15000));
    assertActualContacts(fixture(-0.733, 19000, true));
  });
  it('rejects floating floors and floors with only one actual end support', () => {
    const input = fixture();
    assertActualContacts(input);
    expect(deriveCityAttachments({ ...input, blockers: [input.hosts[0]!.solid] }).sites).toHaveLength(0);
    expect(deriveCityAttachments({ ...input, blockers: input.blockers.slice(0, 2) }).sites).toHaveLength(0);
    const unsupported = input.blockers.slice(1).map(row => solid(row.id, {
      x: row.matrix[12]!, y: 990, z: row.matrix[14]!, sx: 14, sy: 40, sz: 20, headingRad: 0 }));
    expect(deriveCityAttachments({ ...input, blockers: [input.hosts[0]!.solid, ...unsupported] }).sites).toHaveLength(0);
  });
  it('rejects real headroom, sign, and route obstacles without partial output', () => {
    const input = fixture();
    assertActualContacts(input);
    const obstruction = solid(800, { x: 0, y: 1003, z: 0, sx: 2, sy: 2, sz: 2, headingRad: 0 });
    expect(deriveCityAttachments({ ...input, blockers: [...input.blockers, obstruction] }).parts).toHaveLength(0);
    const sign = solid(802, { x: 0, y: 1006, z: 0, sx: 4, sy: 2, sz: 10, headingRad: 0 });
    expect(deriveCityAttachments({ ...input, signBlockers: [sign] }).parts).toHaveLength(0);
    expect(deriveCityAttachments({ ...input, fixtureBlockers: [sign] }).parts).toHaveLength(0);
    const route = skyriverSolidQueryFor([obstruction]);
    expect(deriveCityAttachments({ ...input, routeBlocked: box => route.gap(box.x, box.y, box.z) < 0 }).parts).toHaveLength(0);
  });
  it('uses complete recipe indices and stays pure, frozen, and deterministic', () => {
    const input = fixture(), before = JSON.stringify(input), output = deriveCityAttachments(input);
    expect(output.parts.length).toBeGreaterThan(0);
    expect(output.parts.map(row => row.sourceIndex)).toEqual(output.parts.map((_, i) => 15700 + i));
    expect(deriveCityAttachments({ ...input, blockers: [...input.blockers].reverse() })).toEqual(output);
    expect(deriveCityAttachments(input)).toEqual(output);
    expect(JSON.stringify(input)).toBe(before);
    expect(Object.isFrozen(output)).toBe(true);
    expect(Object.isFrozen(output.sites[0]!.supportPaths[0])).toBe(true);
    expect(output.parts.every(Object.isFrozen)).toBe(true);
  });
  it('caps whole sites and parts without overlapping duplicate hosts', () => {
    const original = fixture();
    const hosts: AttachmentHost[] = [], blockers: SkyriverSolidComponent[] = [];
    for (let i = 0; i < 12; i += 1) {
      const input = fixture(0, i * 400);
      const rows = input.blockers.map(row => ({ ...row, id: row.id + i * 1000 }));
      hosts.push({ ...input.hosts[0]!, solid: rows[0]! }); blockers.push(...rows);
    }
    const result = deriveCityAttachments({ ...original, hosts: [...hosts, ...hosts], blockers });
    expect(result.sites).toHaveLength(8);
    expect(result.parts.length).toBeLessThanOrEqual(384);
    expect(new Set(result.sites.map(row => row.hostId)).size).toBe(8);
    expect(deriveCityAttachments({ ...original, hosts: [...hosts].reverse(), blockers })).toEqual(result);
  });
});
