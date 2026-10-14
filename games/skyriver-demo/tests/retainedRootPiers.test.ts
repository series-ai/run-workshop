import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';

// These four stubs replace textures only. The city uploads real box matrices.
vi.mock('../src/render/signAtlas', async original => ({ ...await original<typeof import('../src/render/signAtlas')>(), createSignAtlas: () => ({ texture: new THREE.Texture(), vertical: Array.from({ length: 32 }, () => [0, 0, 1, 1] as const), horizontal: Array.from({ length: 16 }, () => [0, 0, 1, 1] as const), dispose() {} }) }));
vi.mock('../src/render/interiorAtlas', async original => ({ ...await original<typeof import('../src/render/interiorAtlas')>(), createInteriorAtlas: () => ({ texture: new THREE.Texture(), dispose() {} }) }));
vi.mock('../src/render/impostorAtlas', async original => ({ ...await original<typeof import('../src/render/impostorAtlas')>(), createImpostorAtlas: () => ({ texture: new THREE.Texture(), dispose() {} }) }));
vi.mock('../src/render/signMedia', async original => {
  const source = await original<typeof import('../src/render/signMedia')>();
  return { ...source, createSignMediaAtlas: () => ({ ...source.deriveSignMediaLayout(), texture: new THREE.Texture(), dispose() {} }) };
});

import { SkyriverCity } from '../src/render/city';
import { deriveCityMasses, deriveRetainedMassSupportRecords, massSeedIndexCache } from '../src/world/cityGeometry';
import { deriveCityLayout } from '../src/sim/derive';
import { presentCityLayout } from '../src/render/presentationLayout';
import { SkyriverDistrictColourSwitch } from '../src/render/districts';
import { skyriverQualityFor, SkyriverQualityTier } from '../src/render/scene';

type Point2 = readonly [number, number];
interface UploadedPart {
  readonly key: string;
  readonly sourceKind: 'tower' | 'trim';
  readonly sourceIndex: number;
  readonly owner: string;
  readonly matrix: readonly number[];
  readonly polygon: readonly Point2[];
  readonly minX: number; readonly maxX: number;
  readonly minY: number; readonly maxY: number;
  readonly minZ: number; readonly maxZ: number;
}
interface ContactGraph {
  readonly edges: ReadonlyMap<string, readonly string[]>;
  readonly roots: ReadonlySet<string>;
  readonly rooted: ReadonlySet<string>;
}

const SEED = 1338;
const OWNER = 0.7203064904315397;
const ANCHOR_V = -3840;
const VOID_BASE_Y = -2600;
// These bounds cover double arithmetic error only. They do not fill Float32 gaps.
const LENGTH_ERROR = 1e-8;
const AREA_ERROR = 1e-10;
const RETAINED = [
  { ordinal: 1146, x: -436.995191097301, y0: 191, z: -3912.4581348069364, width: 28, height: 37, depth: 23 },
  { ordinal: 1147, x: -450.0507320028221, y0: 419, z: -3782.988146583024, width: 43, height: 62, depth: 46 },
  { ordinal: 1148, x: -425.995191097301, y0: 77, z: -3843.004152664092, width: 50, height: 99, depth: 36 },
  { ordinal: 1149, x: -448.77296155006155, y0: 203, z: -3841.849509710424, width: 25, height: 107, depth: 45 },
  { ordinal: 1150, x: -430.995191097301, y0: 47, z: -3837.9489521235528, width: 40, height: 47, depth: 70 },
  { ordinal: 1151, x: -444.77296155006155, y0: 247, z: -3827.3669650000033, width: 33, height: 85, depth: 75 },
] as const;

function signedArea(polygon: readonly Point2[]): number {
  if (polygon.length < 3) return 0;
  const origin = polygon[0]!;
  return polygon.reduce((sum, p, index) => {
    const q = polygon[(index + 1) % polygon.length]!;
    return sum + (p[0] - origin[0]) * (q[1] - origin[1]) - (p[1] - origin[1]) * (q[0] - origin[0]);
  }, 0) * 0.5;
}

function intersect(a: readonly Point2[], b: readonly Point2[]): Point2[] {
  let polygon = [...a];
  for (let edge = 0; edge < b.length && polygon.length; edge += 1) {
    const p = b[edge]!, q = b[(edge + 1) % b.length]!;
    const side = (point: Point2) => (q[0] - p[0]) * (point[1] - p[1]) - (q[1] - p[1]) * (point[0] - p[0]);
    const output: Point2[] = [];
    for (let index = 0; index < polygon.length; index += 1) {
      const u = polygon[index]!, v = polygon[(index + 1) % polygon.length]!;
      const su = side(u), sv = side(v);
      if (su >= 0) output.push(u);
      if ((su >= 0) !== (sv >= 0)) {
        const t = su / (su - sv);
        output.push([u[0] + (v[0] - u[0]) * t, u[1] + (v[1] - u[1]) * t]);
      }
    }
    polygon = output;
  }
  return polygon;
}

function sharedEdgeLength(a: readonly Point2[], b: readonly Point2[]): number {
  let maximum = 0;
  for (let i = 0; i < a.length; i += 1) {
    const p = a[i]!, q = a[(i + 1) % a.length]!;
    const dx = q[0] - p[0], dz = q[1] - p[1], length = Math.hypot(dx, dz);
    for (let j = 0; j < b.length; j += 1) {
      const u = b[j]!, v = b[(j + 1) % b.length]!;
      const distance = (r: Point2) => Math.abs(dx * (r[1] - p[1]) - dz * (r[0] - p[0])) / length;
      if (distance(u) > LENGTH_ERROR || distance(v) > LENGTH_ERROR) continue;
      const along = (r: Point2) => ((r[0] - p[0]) * dx + (r[1] - p[1]) * dz) / length;
      const s = along(u), t = along(v);
      maximum = Math.max(maximum, Math.min(length, Math.max(s, t)) - Math.max(0, Math.min(s, t)));
    }
  }
  return maximum;
}

function broadContact(a: UploadedPart, b: UploadedPart): boolean {
  return a.maxX >= b.minX - LENGTH_ERROR && b.maxX >= a.minX - LENGTH_ERROR
    && a.maxZ >= b.minZ - LENGTH_ERROR && b.maxZ >= a.minZ - LENGTH_ERROR
    && a.maxY >= b.minY - LENGTH_ERROR && b.maxY >= a.minY - LENGTH_ERROR;
}

function contact(a: UploadedPart, b: UploadedPart): boolean {
  if (!broadContact(a, b)) return false;
  const vertical = Math.min(a.maxY, b.maxY) - Math.max(a.minY, b.minY);
  const area = Math.abs(signedArea(intersect(a.polygon, b.polygon)));
  if (area > AREA_ERROR) return vertical >= -LENGTH_ERROR;
  // A vertical face can carry load. A point or a line in 3D cannot.
  return vertical > LENGTH_ERROR && sharedEdgeLength(a.polygon, b.polygon) * vertical > AREA_ERROR;
}

function readPart(sourceKind: UploadedPart['sourceKind'], sourceIndex: number, owner: string,
  matrix: readonly number[]): UploadedPart {
  if (matrix.length !== 16 || matrix.some(value => !Number.isFinite(value) || Math.fround(value) !== value))
    throw new Error(`PIER_UPLOAD_MATRIX_INVALID:${sourceKind}:${sourceIndex}`);
  for (const index of [1, 3, 4, 6, 7, 9, 11]) if (matrix[index] !== 0)
    throw new Error(`PIER_UPLOAD_NOT_VERTICAL_AFFINE:${sourceKind}:${sourceIndex}:${index}`);
  if (matrix[15] !== 1 || matrix[5]! <= 0) throw new Error('PIER_UPLOAD_BOX_INVALID');
  let polygon: Point2[] = [[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5]].map(([x, z]) =>
    [matrix[0]! * x! + matrix[8]! * z! + matrix[12]!, matrix[2]! * x! + matrix[10]! * z! + matrix[14]!]);
  if (signedArea(polygon) < 0) polygon = polygon.reverse();
  if (signedArea(polygon) <= AREA_ERROR) throw new Error('PIER_UPLOAD_DEGENERATE');
  return { key: `${sourceKind}:${sourceIndex}`, sourceKind, sourceIndex, owner, matrix, polygon,
    minX: Math.min(...polygon.map(p => p[0])), maxX: Math.max(...polygon.map(p => p[0])),
    minY: matrix[13]! - matrix[5]! * 0.5, maxY: matrix[13]! + matrix[5]! * 0.5,
    minZ: Math.min(...polygon.map(p => p[1])), maxZ: Math.max(...polygon.map(p => p[1])) };
}

function contactGraph(parts: readonly UploadedPart[], sameOwner = true): ContactGraph {
  const cells = new Map<string, UploadedPart[]>(), edges = new Map(parts.map(part => [part.key, [] as string[]]));
  for (const part of parts) {
    const candidates = new Map<string, UploadedPart>();
    for (let x = Math.floor((part.minX - LENGTH_ERROR) / 128); x <= Math.floor((part.maxX + LENGTH_ERROR) / 128); x += 1)
      for (let z = Math.floor((part.minZ - LENGTH_ERROR) / 128); z <= Math.floor((part.maxZ + LENGTH_ERROR) / 128); z += 1) {
        const key = `${x}:${z}`;
        for (const candidate of cells.get(key) ?? []) candidates.set(candidate.key, candidate);
        const bucket = cells.get(key);
        if (bucket) bucket.push(part); else cells.set(key, [part]);
      }
    for (const candidate of candidates.values()) if (candidate.key !== part.key && (!sameOwner || candidate.owner === part.owner) && contact(candidate, part)) {
      edges.get(part.key)!.push(candidate.key);
      edges.get(candidate.key)!.push(part.key);
    }
  }
  const roots = new Set(parts.filter(part => part.minY <= VOID_BASE_Y + LENGTH_ERROR && part.maxY > VOID_BASE_Y).map(part => part.key));
  const rooted = new Set(roots), queue = [...roots];
  for (let index = 0; index < queue.length; index += 1) for (const next of edges.get(queue[index]!)!)
    if (!rooted.has(next)) { rooted.add(next); queue.push(next); }
  return { edges, roots, rooted };
}

function captureUploads(layout: ReturnType<typeof presentCityLayout>) {
  const city = new SkyriverCity({ layout, quality: skyriverQualityFor(SkyriverQualityTier.High), colourSwitch: new SkyriverDistrictColourSwitch(true) });
  const parts: UploadedPart[] = [];
  try {
    city.setFarMode('geometry'); city.group.updateMatrixWorld(true);
    const evidence = city.signMountEvidence();
    for (const [kind, name, indices, owners] of [['tower', 'towers', evidence.towers, evidence.towerOwners],
      ['trim', 'trim', evidence.trims, evidence.trimOwners]] as const) {
      const mesh = city.group.getObjectByName(`skyriver.city.${name}`);
      if (!(mesh instanceof THREE.InstancedMesh) || !(mesh.geometry instanceof THREE.BoxGeometry)
        || !(mesh.instanceMatrix.array instanceof Float32Array) || !mesh.visible
        || mesh.count !== indices.length || mesh.count !== owners.length) throw new Error(`PIER_UPLOAD_BATCH_INVALID:${kind}`);
      expect(mesh.geometry.index?.count).toBe(36); expect(mesh.geometry.getAttribute('position').count).toBe(24);
      expect(mesh.matrixWorld.elements).toEqual(new THREE.Matrix4().elements);
      const position = mesh.geometry.getAttribute('position');
      for (let vertex = 0; vertex < position.count; vertex += 1)
        for (const value of [position.getX(vertex), position.getY(vertex), position.getZ(vertex)]) expect(Math.abs(value)).toBe(0.5);
      for (let drawIndex = 0; drawIndex < mesh.count; drawIndex += 1) {
        const owner = owners[drawIndex]!;
        parts.push(readPart(kind, indices[drawIndex]!, `${owner.materialOwner}:${owner.anchorV}`,
          Array.from(mesh.instanceMatrix.array.slice(drawIndex * 16, drawIndex * 16 + 16))));
      }
    }
  } finally { city.dispose(); }
  expect(new Set(parts.map(part => part.key)).size).toBe(parts.length);
  const byKey = new Map(parts.map(part => [part.key, part]));
  return { parts, byKey };
}

function capture() {
  const layout = presentCityLayout(deriveCityLayout(SEED)), masses = deriveCityMasses(layout);
  const ordinals = massSeedIndexCache.get(SEED);
  if (!ordinals) throw new Error('PIER_RETAINED_SOURCE_INDEX_MISSING');
  const retained = RETAINED.map(expected => {
    const matches = masses.flatMap((mass, index) => ordinals.get(mass) === expected.ordinal
      && mass.materialOwner === OWNER && mass.anchorV === ANCHOR_V && (mass.layer ?? 0) === 0
      && !mass.supportRole && !mass.baseRecord && !mass.crownRole && !mass.artBacking ? [index] : []);
    expect(matches, `Unique original retained occurrence ${expected.ordinal}`).toHaveLength(1);
    const sourceIndex = matches[0]!, mass = masses[sourceIndex]!;
    for (const field of ['x', 'y0', 'z', 'width', 'height', 'depth'] as const)
      expect(mass[field], `Original retained occurrence ${expected.ordinal}:${field}`).toBe(expected[field]);
    return { ordinal: expected.ordinal, sourceIndex, key: `tower:${sourceIndex}` };
  });
  const records = deriveRetainedMassSupportRecords(layout).filter(record => record.rootedPier !== undefined
    && record.owner === OWNER && record.anchorV === ANCHOR_V);
  const { parts, byKey } = captureUploads(layout);
  for (const child of retained) expect(byKey.has(child.key), `Actual upload for ${child.ordinal}`).toBe(true);
  const selectedOwner = byKey.get(retained[0]!.key)!.owner;
  for (const child of retained) expect(byKey.get(child.key)!.owner).toBe(selectedOwner);
  const owned = parts.filter(part => part.owner === selectedOwner);
  return { retained, records, parts, owned, byKey };
}

let cached: ReturnType<typeof capture> | undefined;
const drawn = () => cached ??= capture();

function componentKeys(graph: ContactGraph, start: string): string[] {
  const keys = new Set([start]), queue = [start];
  for (let index = 0; index < queue.length; index += 1) for (const next of graph.edges.get(queue[index]!)!)
    if (!keys.has(next)) { keys.add(next); queue.push(next); }
  return queue.sort();
}

function actualRootPath(graph: ContactGraph, start: string): string[] | undefined {
  const previous = new Map<string, string | undefined>([[start, undefined]]), queue = [start];
  for (let index = 0; index < queue.length; index += 1) {
    const current = queue[index]!;
    if (graph.roots.has(current)) {
      const path: string[] = [];
      for (let next: string | undefined = current; next !== undefined; next = previous.get(next)) path.push(next);
      return path.reverse();
    }
    for (const next of graph.edges.get(current)!) if (!previous.has(next)) { previous.set(next, current); queue.push(next); }
  }
  return undefined;
}

const RETAINED_4242 = [
  { ordinal: 1287, owner: 0.304569182175328, anchorV: -4480,
    x: 490.5820562805126, y0: 454, z: -4527.170556701892, width: 38, height: 46, depth: 20 },
  { ordinal: 1320, owner: 0.6922038039410836, anchorV: 1920,
    x: 480.93558294283997, y0: 382, z: 1865.7381152578234, width: 44, height: 61, depth: 44 },
] as const;

function captureForeignFloor() {
  const layout = presentCityLayout(deriveCityLayout(4242)), masses = deriveCityMasses(layout);
  const ordinals = massSeedIndexCache.get(4242);
  if (!ordinals) throw new Error('PIER_4242_SOURCE_INDEX_MISSING');
  const retained = RETAINED_4242.map(expected => {
    const indices = masses.flatMap((mass, index) => ordinals.get(mass) === expected.ordinal
      && mass.materialOwner === expected.owner && mass.anchorV === expected.anchorV && (mass.layer ?? 0) === 0
      && !mass.baseRecord && !mass.artBacking && !mass.crownRole && !mass.supportRole ? [index] : []);
    expect(indices, `Unique original seed 4242 child ${expected.ordinal}`).toHaveLength(1);
    const index = indices[0]!;
    for (const field of ['x', 'y0', 'z', 'width', 'height', 'depth'] as const)
      expect(masses[index]![field], `Retained seed 4242 child ${expected.ordinal}:${field}`).toBe(expected[field]);
    return { ordinal: expected.ordinal, sourceIndex: index, key: `tower:${index}` };
  });
  const records = deriveRetainedMassSupportRecords(layout).filter(record => record.childSourceIndex === 1320 && record.rootedPier !== undefined);
  expect(records).toHaveLength(1);
  const record = records[0]!, child = retained.find(row => row.ordinal === 1320)!;
  expect(record.childFinalIndex).toBe(child.sourceIndex);
  const uploads = captureUploads(layout), pierKey = `tower:${record.rootedPier!.pierMassIndex}`;
  const pier = uploads.byKey.get(pierKey)!, cap = uploads.byKey.get(`tower:${record.supportMassIndex}`)!;
  expect(pier).toBeDefined(); expect(cap).toBeDefined();
  const graph = contactGraph(uploads.parts, false);
  return { ...uploads, retained, child, pier, cap, graph };
}
let foreignFloorCache: ReturnType<typeof captureForeignFloor> | undefined;
const foreignFloorDrawn = () => foreignFloorCache ??= captureForeignFloor();

function overlapProperties(a: UploadedPart, b: UploadedPart) {
  const footprintAreaM2 = broadContact(a, b) ? Math.abs(signedArea(intersect(a.polygon, b.polygon))) : 0;
  const verticalOverlapM = Math.min(a.maxY, b.maxY) - Math.max(a.minY, b.minY);
  return { footprintAreaM2, verticalOverlapM, volumeM3: footprintAreaM2 * Math.max(0, verticalOverlapM) };
}

describe('D2 successor: seed 1338 retained contact components reach actual void roots', () => {
  it('roots all six original children through actual uploaded tower and trim contacts', () => {
    const data = drawn(), graph = contactGraph(data.owned);
    expect(data.retained.map(child => child.ordinal)).toEqual([1146, 1147, 1148, 1149, 1150, 1151]);
    expect(graph.roots.size).toBeGreaterThan(0);
    const unsupported = data.retained.filter(child => !graph.rooted.has(child.key));
    expect(unsupported.map(child => {
      const component = componentKeys(graph, child.key);
      return { ...child, component, minY: Math.min(...component.map(key => data.byKey.get(key)!.minY)) };
    }),
      'Contact with an unrooted child cannot replace a path to the drawn void foundation.').toEqual([]);
    expect(data.retained.some(child => graph.edges.get(child.key)!.some(next => data.retained.some(other => other.key === next))),
      'The retained cohort must include its touching multi-child component.').toBe(true);
  }, 60000);

  it('uses a distinct full-height pier and a short contact cap for original child 1146', () => {
    const data = drawn(), child = data.retained.find(row => row.ordinal === 1146)!;
    const records = data.records.filter(record => record.childSourceIndex === 1146 && record.childFinalIndex === child.sourceIndex);
    expect(records).toHaveLength(1);
    const record = records[0]!, pierKey = `tower:${record.rootedPier!.pierMassIndex}`, capKey = `tower:${record.supportMassIndex}`;
    expect(new Set([pierKey, capKey, child.key]).size).toBe(3);
    expect(record.rootedPier!.originalGroundedMassIndex).toBe(624);
    const pier = data.byKey.get(pierKey)!, cap = data.byKey.get(capKey)!, target = data.byKey.get(child.key)!;
    expect(pier).toBeDefined(); expect(cap).toBeDefined();
    expect(pier.owner).toBe(target.owner); expect(cap.owner).toBe(target.owner);
    expect(pier.minY).toBe(VOID_BASE_Y);
    expect(pier.maxY - pier.minY).toBeGreaterThan(2700);
    expect(cap.maxY - cap.minY).toBeGreaterThan(0); expect(cap.maxY - cap.minY).toBeLessThanOrEqual(4);
    expect(contact(pier, target)).toBe(true); expect(contact(cap, target)).toBe(true); expect(contact(cap, pier)).toBe(true);
    const graph = contactGraph(data.owned);
    expect(graph.roots.has(pierKey)).toBe(true); expect(graph.rooted.has(child.key)).toBe(true);
  }, 60000);

  it('rejects the real touching child cluster when all actual foundation uploads are removed', () => {
    const data = drawn(), complete = contactGraph(data.owned);
    const withoutRoots = data.owned.filter(part => !complete.roots.has(part.key));
    const graph = contactGraph(withoutRoots);
    expect(graph.roots.size).toBe(0);
    expect(data.retained.filter(child => graph.rooted.has(child.key))).toEqual([]);
    const cluster = data.retained.filter(child => graph.edges.get(child.key)!.some(next => data.retained.some(other => other.key === next)));
    expect(cluster.length, 'This control must retain a real connected cluster above the void.').toBeGreaterThanOrEqual(2);
  }, 60000);

  it('loses child 1146 support when only its actual pier upload is removed', () => {
    const data = drawn(), child = data.retained.find(row => row.ordinal === 1146)!;
    const record = data.records.find(row => row.childSourceIndex === 1146)!;
    const pierKey = `tower:${record.rootedPier!.pierMassIndex}`;
    const before = contactGraph(data.owned), after = contactGraph(data.owned.filter(part => part.key !== pierKey));
    expect(before.rooted.has(child.key)).toBe(true);
    expect(after.rooted.has(child.key)).toBe(false);
    expect(after.roots.size, 'The control must preserve the other real foundations.').toBeGreaterThan(0);
    expect(after.edges.get(child.key)!.length, 'The control must retain actual contact parts around the child.').toBeGreaterThan(0);
  }, 60000);

  it('rejects the foreign rotated mass whose broad bounds overlap the real pier', () => {
    const data = drawn(), record = data.records.find(row => row.childSourceIndex === 1146)!;
    const pier = data.byKey.get(`tower:${record.rootedPier!.pierMassIndex}`)!, foreign = data.byKey.get('tower:925')!;
    expect(foreign).toBeDefined(); expect(broadContact(pier, foreign)).toBe(true);
    expect(contact(pier, foreign), 'Broad bounds cannot fill the air between separately warped boxes.').toBe(false);
    expect(pier.owner).not.toBe(foreign.owner);
  }, 60000);

  it('rejects line, corner and positive gap contacts while accepting full faces', () => {
    const matrix = (x: number, y: number, z: number) => [2, 0, 0, 0, 0, 2, 0, 0, 0, 0, 2, 0, x, y, z, 1];
    const base = readPart('tower', 0, 'control', matrix(0, 0, 0));
    expect(base.matrix.length, 'retained root pier control matrix length').toBe(16);
    expect(base.matrix.length, 'retained root pier control matrix population').toBeGreaterThan(0);
    expect(contact(base, readPart('tower', 1, 'control', matrix(2, 0, 0)))).toBe(true);
    expect(contact(base, readPart('tower', 2, 'control', matrix(0, 2, 0)))).toBe(true);
    expect(contact(base, readPart('tower', 3, 'control', matrix(2, 2, 0)))).toBe(false);
    expect(contact(base, readPart('tower', 4, 'control', matrix(2, 2, 2)))).toBe(false);
    expect(contact(base, readPart('tower', 5, 'control', matrix(Math.fround(2 + 1e-5), 0, 0)))).toBe(false);
  });
});

describe('D2 successor: seed 4242 uses actual foreign floor contact', () => {
  it('roots both original children through actual all-owner uploaded contact paths', () => {
    const data = foreignFloorDrawn();
    for (const child of data.retained) {
      const path = actualRootPath(data.graph, child.key);
      expect(path, `Real void root path for original child ${child.ordinal}`).toBeDefined();
      for (let index = 1; index < path!.length; index += 1)
        expect(contact(data.byKey.get(path![index - 1]!)!, data.byKey.get(path![index]!)!)).toBe(true);
      expect(data.graph.roots.has(path!.at(-1)!)).toBe(true);
    }
    const target = data.byKey.get(data.child.key)!, path = actualRootPath(data.graph, data.child.key)!;
    expect(path.some(key => data.byKey.get(key)!.owner !== target.owner), 'The elevated pier must use a real foreign support.').toBe(true);
    expect(contactGraph(data.parts.filter(part => part.owner === target.owner)).rooted.has(target.key),
      'A foreign floor cannot become a declared same-owner void foundation.').toBe(false);
  }, 60000);

  it('rests at y 36 on a full foreign top face without foreign volume penetration', () => {
    const data = foreignFloorDrawn(), target = data.byKey.get(data.child.key)!;
    expect(data.pier.minY).toBe(36); expect(data.pier.owner).toBe(target.owner); expect(data.cap.owner).toBe(target.owner);
    expect(data.cap.maxY - data.cap.minY).toBeGreaterThan(0); expect(data.cap.maxY - data.cap.minY).toBeLessThanOrEqual(4);
    expect(contact(data.pier, target)).toBe(true); expect(contact(data.cap, target)).toBe(true); expect(contact(data.cap, data.pier)).toBe(true);
    const foreign = data.parts.filter(part => part.owner !== data.pier.owner);
    const penetrations = [data.pier, data.cap].flatMap(part => foreign.flatMap(other => {
      const overlap = overlapProperties(part, other);
      return overlap.footprintAreaM2 > AREA_ERROR && overlap.verticalOverlapM > LENGTH_ERROR
        ? [{ part: part.key, other: other.key, ...overlap, matrix: other.matrix }] : [];
    }));
    expect(penetrations).toEqual([]);
    const floorContacts = foreign.filter(part => contact(data.pier, part)
      && Math.abs(part.maxY - data.pier.minY) <= LENGTH_ERROR);
    expect(floorContacts.length).toBeGreaterThan(0);
    const pierArea = Math.abs(signedArea(data.pier.polygon));
    expect(floorContacts.some(part => Math.abs(overlapProperties(data.pier, part).footprintAreaM2 - pierArea) <= AREA_ERROR),
      'At least one real foreign top face must cover the complete pier footprint.').toBe(true);
    for (const floor of floorContacts) {
      expect(overlapProperties(data.pier, floor).verticalOverlapM).toBe(0);
      expect(actualRootPath(data.graph, floor.key)).toBeDefined();
      const matrix = [...data.pier.matrix]; matrix[13] = Math.fround(matrix[13]! + 0.0001);
      const raised = readPart(data.pier.sourceKind, data.pier.sourceIndex, data.pier.owner, matrix);
      expect(raised.minY - floor.maxY).toBeGreaterThan(0.00009);
      expect(contact(raised, floor), 'A positive gap cannot count as a bearing face.').toBe(false);
    }
  }, 60000);

  it('removes the real child root path when only the elevated pier upload is removed', () => {
    const data = foreignFloorDrawn(), withoutPier = contactGraph(data.parts.filter(part => part.key !== data.pier.key), false);
    expect(actualRootPath(data.graph, data.child.key)).toBeDefined();
    expect(actualRootPath(withoutPier, data.child.key)).toBeUndefined();
    expect(withoutPier.roots.size).toBe(data.graph.roots.size);
    expect(withoutPier.edges.get(data.child.key)!.length, 'The retained component must still contain its real contact parts.').toBeGreaterThan(0);
  }, 60000);
});
