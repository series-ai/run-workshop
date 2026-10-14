import { vi } from 'vitest';
import * as THREE from 'three';
// Texture stubs permit real instance uploads. They do not define physical geometry.
vi.mock('../../src/render/signAtlas', async importOriginal => {
  const original = await importOriginal<typeof import('../../src/render/signAtlas')>();
  return { ...original, createSignAtlas: () => ({ texture: new THREE.Texture(),
    vertical: Array.from({ length: 32 }, () => [0, 0, 1, 1] as const),
    horizontal: Array.from({ length: 16 }, () => [0, 0, 1, 1] as const), dispose() {} }) };
});
vi.mock('../../src/render/interiorAtlas', async importOriginal => {
  const original = await importOriginal<typeof import('../../src/render/interiorAtlas')>();
  return { ...original, createInteriorAtlas: () => ({ texture: new THREE.Texture(), dispose() {} }) };
});
vi.mock('../../src/render/impostorAtlas', async importOriginal => {
  const original = await importOriginal<typeof import('../../src/render/impostorAtlas')>();
  return { ...original, createImpostorAtlas: () => ({ texture: new THREE.Texture(), dispose() {} }) };
});
vi.mock('../../src/render/signMedia', async importOriginal => {
  const original = await importOriginal<typeof import('../../src/render/signMedia')>();
  return { ...original, createSignMediaAtlas: () => ({ ...original.deriveSignMediaLayout(), texture: new THREE.Texture(), dispose() {} }) };
});
import { SkyriverCity, deriveTowerProfiles } from '../../src/render/city';
import { SkyriverDistrictColourSwitch } from '../../src/render/districts';
import { createSkyriverSimConfig, createInitialState } from '../../src/sim/systems';
import { projectSkyriverState } from '../../src/sim/runtime';
import { deriveCityLayout } from '../../src/sim/derive';
import { presentCityLayout } from '../../src/render/presentationLayout';
import { skyriverQualityFor, SkyriverQualityTier } from '../../src/render/scene';

export interface DrawnComponent {
  readonly id: number;
  readonly sourceKind: 'tower' | 'trim';
  readonly sourceIndex: number;
  readonly trimKind?: number;
  readonly layer?: number;
  readonly ownerQ: number;
  readonly crown?: 'split' | 'unsplit-fin';
  readonly matrix: readonly number[];
  readonly minX: number; readonly maxX: number;
  readonly minY: number; readonly maxY: number;
  readonly minZ: number; readonly maxZ: number;
}
export type WorldPoint = { readonly x: number; readonly y: number; readonly z: number };
const uploadedCache = new Map<string, readonly DrawnComponent[]>();
const farCardCache = new Map<string, readonly { readonly ownerQ: number; readonly layer: number }[]>();

export function componentCorners(matrix: readonly number[]): THREE.Vector3[] {
  const transform = new THREE.Matrix4().fromArray(matrix);
  return [-0.5, 0.5].flatMap(x => [-0.5, 0.5].flatMap(y => [-0.5, 0.5].map(z =>
    new THREE.Vector3(x, y, z).applyMatrix4(transform))));
}

/** Read actual Float32 uploads. Do not derive expected transforms from a physical recipe. */
export function uploadedDrawnComponents(seed = 424242, tier = SkyriverQualityTier.High,
  mode: 'impostor' | 'geometry' = 'geometry', nearWorld?: WorldPoint): readonly DrawnComponent[] {
  const key = `${seed}:${tier}:${mode}${nearWorld ? ':' + JSON.stringify(nearWorld) : ''}`, cached = uploadedCache.get(key);
  if (cached) return cached;
  const layout = presentCityLayout(deriveCityLayout(seed));
  const city = new SkyriverCity({ layout, quality: skyriverQualityFor(tier), colourSwitch: new SkyriverDistrictColourSwitch(true) });
  try {
    city.setFarMode(mode);
    if (nearWorld) {
      const initial = createInitialState(createSkyriverSimConfig(seed, 'freefly'));
      const projection = projectSkyriverState({ ...initial, flight: { ...initial.flight, x: nearWorld.x, y: nearWorld.y, z: nearWorld.z } }, null);
      const camera = new THREE.PerspectiveCamera(); camera.position.set(nearWorld.x, nearWorld.y, nearWorld.z);
      city.update({ tick: 0, alpha: 0, time: 0, dt: 0, routeV: 0, projection, camera, quality: skyriverQualityFor(tier) });
    }
    city.group.updateMatrixWorld(true);
    const sources = city.signMountEvidence(), components: DrawnComponent[] = [];
    // Profile names select real crown specimens. Uploaded matrices define their geometry.
    const crowns = new Map<number, 'split' | 'unsplit-fin'>();
    for (const profile of deriveTowerProfiles(layout)) if (profile.eligibility.kind === 'eligible' && 'crown' in profile)
      for (const index of profile.crown.massIndices) crowns.set(index, profile.crown.kind);
    const cardMesh = city.group.getObjectByName('skyriver.city.impostors');
    if (!(cardMesh instanceof THREE.InstancedMesh)) throw new Error('DRAWN_CARD_INSTANCE_MISSING');
    const cards = cardMesh.geometry.getAttribute('aCard');
    farCardCache.set(key, Object.freeze(Array.from({ length: cardMesh.count }, (_, i) => Object.freeze({
      ownerQ: Math.floor((cards.getX(i) - Math.floor(cards.getX(i))) * 65536), layer: cards.getY(i) }))));
    for (const [sourceKind, name, indices] of [['tower', 'towers', sources.towers], ['trim', 'trim', sources.trims]] as const) {
      const mesh = city.group.getObjectByName(`skyriver.city.${name}`);
      if (!(mesh instanceof THREE.InstancedMesh)) throw new Error(`DRAWN_INSTANCE_MISSING:${name}`);
      if (!(mesh.geometry instanceof THREE.BoxGeometry) || mesh.geometry.getIndex()?.count !== 36
        || mesh.geometry.getAttribute('position').count !== 24) throw new Error(`DRAWN_BOX_TOPOLOGY_CHANGED:${name}`);
      if (mesh.matrixWorld.elements.some((value, index) => value !== (index % 5 === 0 ? 1 : 0)))
        throw new Error(`DRAWN_WORLD_TRANSFORM_OUTSIDE_INSTANCE:${name}`);
      if (!(mesh.instanceMatrix.array instanceof Float32Array)) throw new Error(`DRAWN_MATRIX_NOT_FLOAT32:${name}`);
      if (indices.length !== mesh.count) throw new Error(`DRAWN_SOURCE_COUNT:${name}`);
      const position = mesh.geometry.getAttribute('position');
      for (let i = 0; i < position.count; i += 1) for (const c of [position.getX(i), position.getY(i), position.getZ(i)])
        if (Math.abs(c) !== 0.5) throw new Error(`DRAWN_UNIT_BOX_CHANGED:${name}`);
      for (let drawIndex = 0; drawIndex < mesh.count; drawIndex += 1) {
        const sourceIndex = indices[drawIndex]!, matrix = Object.freeze(Array.from(mesh.instanceMatrix.array.slice(drawIndex * 16, drawIndex * 16 + 16)));
        const corners = componentCorners(matrix);
        components.push(Object.freeze({ id: sourceIndex * 2 + (sourceKind === 'trim' ? 1 : 0), sourceKind, sourceIndex, matrix,
          ownerQ: Math.floor(Math.min(Math.max(mesh.geometry.getAttribute('aMaterial').getX(drawIndex), 0), 1 - 1 / 65536) * 65536),
          ...(sourceKind === 'trim' ? { trimKind: mesh.geometry.getAttribute('aKind').getX(drawIndex) }
            : { layer: mesh.geometry.getAttribute('aLayer').getX(drawIndex), ...(crowns.has(sourceIndex) ? { crown: crowns.get(sourceIndex) } : {}) }),
          minX: Math.min(...corners.map(p => p.x)), maxX: Math.max(...corners.map(p => p.x)),
          minY: Math.min(...corners.map(p => p.y)), maxY: Math.max(...corners.map(p => p.y)),
          minZ: Math.min(...corners.map(p => p.z)), maxZ: Math.max(...corners.map(p => p.z)) }));
      }
    }
    const frozen = Object.freeze(components);
    uploadedCache.set(key, frozen);
    return frozen;
  } finally { city.dispose(); }
}


export function uploadedFarCardIdentities(seed = 424242, tier = SkyriverQualityTier.High) {
  const key = `${seed}:${tier}:impostor`;
  uploadedDrawnComponents(seed, tier, 'impostor');
  return farCardCache.get(key)!;
}

export function authoritativeBlockBoxes(seed = 424242): readonly DrawnComponent[] {
  return uploadedDrawnComponents(seed);
}

const faces = [[0, 1, 3, 2], [4, 6, 7, 5], [0, 4, 5, 1], [2, 3, 7, 6], [0, 2, 6, 4], [1, 5, 7, 3]] as const;
export interface IndexedDrawnComponent extends DrawnComponent {
  readonly index: number;
  readonly inverse: THREE.Matrix4;
  readonly half: THREE.Vector3;
  readonly corners: readonly THREE.Vector3[];
  readonly triangles: readonly THREE.Triangle[];
}
const indexedCache = new Map<number, readonly IndexedDrawnComponent[]>();
const INDEX_CELL_M = 512;
interface DrawnIndex {
  readonly cells: ReadonlyMap<string, readonly IndexedDrawnComponent[]>;
  readonly minX: number; readonly maxX: number; readonly minZ: number; readonly maxZ: number;
}
const spatialCache = new WeakMap<readonly IndexedDrawnComponent[], DrawnIndex>();
export function indexedDrawnBoxes(seed = 424242): readonly IndexedDrawnComponent[] {
  const cached = indexedCache.get(seed);
  if (cached) return cached;
  const boxes = uploadedDrawnComponents(seed).map((box, index) => {
    const corners = componentCorners(box.matrix);
    return { ...box, index, inverse: new THREE.Matrix4().fromArray(box.matrix).invert(), half: new THREE.Vector3(0.5, 0.5, 0.5),
      corners, triangles: faces.flatMap(([a, b, c, d]) => [new THREE.Triangle(corners[a]!, corners[b]!, corners[c]!), new THREE.Triangle(corners[a]!, corners[c]!, corners[d]!)]) };
  });
  indexedCache.set(seed, boxes);
  return boxes;
}
function spatialIndex(boxes: readonly IndexedDrawnComponent[]): DrawnIndex {
  const cached = spatialCache.get(boxes);
  if (cached) return cached;
  const cells = new Map<string, IndexedDrawnComponent[]>();
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (const box of boxes) {
    const x0 = Math.floor(box.minX / INDEX_CELL_M), x1 = Math.floor(box.maxX / INDEX_CELL_M);
    const z0 = Math.floor(box.minZ / INDEX_CELL_M), z1 = Math.floor(box.maxZ / INDEX_CELL_M);
    minX = Math.min(minX, x0); maxX = Math.max(maxX, x1); minZ = Math.min(minZ, z0); maxZ = Math.max(maxZ, z1);
    for (let x = x0; x <= x1; x += 1) for (let z = z0; z <= z1; z += 1) {
      const key = `${x}:${z}`, rows = cells.get(key);
      if (rows) rows.push(box); else cells.set(key, [box]);
    }
  }
  const index = { cells, minX, maxX, minZ, maxZ };
  spatialCache.set(boxes, index);
  return index;
}

/** Exact distance to the uploaded affine box. Its broad AABB is not a solid. */
export function drawnComponentGap(box: IndexedDrawnComponent, point: WorldPoint): number {
  const world = new THREE.Vector3(point.x, point.y, point.z), local = world.clone().applyMatrix4(box.inverse);
  const e = box.inverse.elements;
  if (Math.max(Math.abs(local.x), Math.abs(local.y), Math.abs(local.z)) <= 0.5) {
    return -Math.min((0.5 - Math.abs(local.x)) / Math.hypot(e[0]!, e[4]!, e[8]!),
      (0.5 - Math.abs(local.y)) / Math.hypot(e[1]!, e[5]!, e[9]!),
      (0.5 - Math.abs(local.z)) / Math.hypot(e[2]!, e[6]!, e[10]!));
  }
  const closest = new THREE.Vector3();
  let gap = Infinity;
  for (const triangle of box.triangles) {
    triangle.closestPointToPoint(world, closest);
    gap = Math.min(gap, closest.distanceTo(world));
  }
  return gap;
}
function aabbDistance(box: DrawnComponent, point: WorldPoint): number {
  return Math.hypot(Math.max(box.minX - point.x, 0, point.x - box.maxX),
    Math.max(box.minY - point.y, 0, point.y - box.maxY), Math.max(box.minZ - point.z, 0, point.z - box.maxZ));
}
export function nearestDrawnBox(boxes: readonly IndexedDrawnComponent[], point: WorldPoint) {
  let nearest = { index: -1, gapM: Infinity };
  const grid = spatialIndex(boxes), gx = Math.floor(point.x / INDEX_CELL_M), gz = Math.floor(point.z / INDEX_CELL_M);
  const visited = new Set<number>();
  const maxRing = Math.max(Math.abs(gx - grid.minX), Math.abs(gx - grid.maxX), Math.abs(gz - grid.minZ), Math.abs(gz - grid.maxZ));
  for (let ring = 0; ring <= maxRing; ring += 1) {
    for (let x = gx - ring; x <= gx + ring; x += 1) for (let z = gz - ring; z <= gz + ring; z += 1) {
      if (ring > 0 && Math.abs(x - gx) < ring && Math.abs(z - gz) < ring) continue;
      for (const box of grid.cells.get(`${x}:${z}`) ?? []) {
        if (visited.has(box.index)) continue;
        visited.add(box.index);
        if (aabbDistance(box, point) > Math.max(0, nearest.gapM)) continue;
        const gapM = drawnComponentGap(box, point);
        if (gapM < nearest.gapM) nearest = { index: box.index, gapM };
      }
    }
    const outsideDistance = Math.min(point.x - (gx - ring) * INDEX_CELL_M, (gx + ring + 1) * INDEX_CELL_M - point.x,
      point.z - (gz - ring) * INDEX_CELL_M, (gz + ring + 1) * INDEX_CELL_M - point.z);
    if (outsideDistance > Math.max(0, nearest.gapM)) break;
  }
  return nearest;
}

function segmentDistance(a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, d: THREE.Vector3): number {
  const ab = b.clone().sub(a), cd = d.clone().sub(c), ac = a.clone().sub(c);
  const aa = ab.dot(ab), bb = ab.dot(cd), cc = cd.dot(cd), dd = ab.dot(ac), ee = cd.dot(ac);
  const closest = new THREE.Vector3(), lineA = new THREE.Line3(a, b), lineB = new THREE.Line3(c, d);
  if (aa === 0 && cc === 0) return a.distanceTo(c);
  if (aa === 0) return lineB.closestPointToPoint(a, true, closest).distanceTo(a);
  if (cc === 0) return lineA.closestPointToPoint(c, true, closest).distanceTo(c);
  let distance = Math.min(lineA.closestPointToPoint(c, true, closest).distanceTo(c), lineA.closestPointToPoint(d, true, closest).distanceTo(d),
    lineB.closestPointToPoint(a, true, closest).distanceTo(a), lineB.closestPointToPoint(b, true, closest).distanceTo(b));
  const determinant = aa * cc - bb * bb;
  if (determinant > 0) {
    const s = (bb * ee - cc * dd) / determinant, t = (aa * ee - bb * dd) / determinant;
    if (s >= 0 && s <= 1 && t >= 0 && t <= 1) distance = Math.min(distance, a.clone().addScaledVector(ab, s).distanceTo(c.clone().addScaledVector(cd, t)));
  }
  return distance;
}
function segmentTriangleDistance(a: THREE.Vector3, b: THREE.Vector3, triangle: THREE.Triangle): number {
  const closest = new THREE.Vector3(), normal = triangle.getNormal(new THREE.Vector3()), direction = b.clone().sub(a);
  const denominator = normal.dot(direction);
  if (denominator !== 0) {
    const t = normal.dot(triangle.a.clone().sub(a)) / denominator;
    if (t >= 0 && t <= 1 && triangle.containsPoint(a.clone().addScaledVector(direction, t))) return 0;
  }
  return Math.min(triangle.closestPointToPoint(a, closest).distanceTo(a), triangle.closestPointToPoint(b, closest).distanceTo(b),
    segmentDistance(a, b, triangle.a, triangle.b), segmentDistance(a, b, triangle.b, triangle.c), segmentDistance(a, b, triangle.c, triangle.a));
}

/** Independent sphere sweep against actual uploaded surfaces. */
export function sweptDrawnSphereGap(boxes: readonly IndexedDrawnComponent[], start: WorldPoint, end: WorldPoint, radius: number): number {
  const grid = spatialIndex(boxes), visited = new Set<number>(), a = new THREE.Vector3(start.x, start.y, start.z), b = new THREE.Vector3(end.x, end.y, end.z);
  const bounds = { minX: Math.min(a.x, b.x) - radius, maxX: Math.max(a.x, b.x) + radius,
    minY: Math.min(a.y, b.y) - radius, maxY: Math.max(a.y, b.y) + radius,
    minZ: Math.min(a.z, b.z) - radius, maxZ: Math.max(a.z, b.z) + radius };
  let distance = Infinity;
  for (let x = Math.floor(bounds.minX / INDEX_CELL_M); x <= Math.floor(bounds.maxX / INDEX_CELL_M); x += 1)
    for (let z = Math.floor(bounds.minZ / INDEX_CELL_M); z <= Math.floor(bounds.maxZ / INDEX_CELL_M); z += 1)
      for (const box of grid.cells.get(`${x}:${z}`) ?? []) {
        if (visited.has(box.index)) continue;
        visited.add(box.index);
        if (box.maxX < bounds.minX || box.minX > bounds.maxX || box.maxY < bounds.minY || box.minY > bounds.maxY || box.maxZ < bounds.minZ || box.minZ > bounds.maxZ) continue;
        if (drawnComponentGap(box, start) <= 0 || drawnComponentGap(box, end) <= 0) return -radius;
        for (const triangle of box.triangles) distance = Math.min(distance, segmentTriangleDistance(a, b, triangle));
      }
  return distance - radius;
}
