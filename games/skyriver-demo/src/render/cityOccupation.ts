import * as THREE from 'three';
import type { SkyriverCityLayout } from '../sim/derive';
import {
  deriveCityTrims, SKYRIVER_TRIM_BALCONY, SKYRIVER_TRIM_CANTILEVER, SKYRIVER_TRIM_GANTRY,
} from '../world/cityGeometry';
import type { SkyriverSolidComponent } from '../world/solidQuery';
import { unwarpCanyon } from './canyonWarp';

export const SKYRIVER_OCCUPATION_SITE_LIMIT = 12;
export const SKYRIVER_OCCUPATION_PART_LIMIT = 144;
export type CityOccupationPoint = readonly [number, number, number];
export type CityOccupationRole = 'shoe' | 'leg' | 'torso' | 'neck' | 'head' | 'arm' | 'planter' | 'soil' | 'leaves';

export interface CityOccupationBounds {
  readonly min: CityOccupationPoint;
  readonly max: CityOccupationPoint;
}

export interface CityOccupationPart {
  readonly role: CityOccupationRole;
  readonly subject: 'person' | 'plant';
  readonly matrix: readonly number[];
  readonly bounds: CityOccupationBounds;
  readonly sizeM: CityOccupationPoint;
  readonly color: CityOccupationPoint;
  readonly support:
    | { readonly kind: 'floor'; readonly hostId: number; readonly foot: CityOccupationPoint }
    | { readonly kind: 'part'; readonly partIndex: number };
}

export interface CityOccupationSite {
  readonly hostId: number;
  readonly hostTrimIndex: number;
  readonly hostKind: number;
  readonly hostMatrix: readonly number[];
  readonly supportHostIds: readonly number[];
  readonly floorTopY: number;
  readonly routeDistanceM: number;
  readonly offRoute: boolean;
  readonly position: CityOccupationPoint;
  readonly parts: readonly CityOccupationPart[];
}

type MatrixBox = Pick<CityOccupationPart, 'matrix' | 'bounds'>;
interface Floor {
  readonly solid: SkyriverSolidComponent;
  readonly kind: number;
  readonly width: number;
  readonly depth: number;
  readonly top: number;
  readonly rank: number;
  readonly distance: number;
}

function hash(seed: number, id: number): number {
  let value = Math.imul((seed ^ id ^ 0x4f434355) >>> 0, 0x7feb352d);
  value ^= value >>> 16;
  value = Math.imul(value, 0x846ca68b);
  return (value ^ (value >>> 16)) >>> 0;
}

function linear(hex: number): CityOccupationPoint {
  const color = new THREE.Color().setHex(hex, THREE.SRGBColorSpace);
  return [color.r, color.g, color.b];
}

function boundsOf(matrix: readonly number[]): CityOccupationBounds {
  const low = [Infinity, Infinity, Infinity], high = [-Infinity, -Infinity, -Infinity];
  for (const x of [-0.5, 0.5]) for (const y of [-0.5, 0.5]) for (const z of [-0.5, 0.5]) {
    for (let axis = 0; axis < 3; axis += 1) {
      const value = matrix[axis]! * x + matrix[axis + 4]! * y + matrix[axis + 8]! * z + matrix[axis + 12]!;
      low[axis] = Math.min(low[axis]!, value); high[axis] = Math.max(high[axis]!, value);
    }
  }
  return { min: low as [number, number, number], max: high as [number, number, number] };
}

function physicalBox(solid: SkyriverSolidComponent): MatrixBox {
  return { matrix: solid.matrix, bounds: { min: [solid.minX, solid.minY, solid.minZ], max: [solid.maxX, solid.maxY, solid.maxZ] } };
}

/** Full affine separating axes. A negative margin also admits exact support contact. */
function overlaps(a: MatrixBox, b: MatrixBox, margin = 0): boolean {
  for (let axis = 0; axis < 3; axis += 1) {
    if (a.bounds.max[axis]! <= b.bounds.min[axis]! + margin || b.bounds.max[axis]! <= a.bounds.min[axis]! + margin) return false;
  }
  const dot = (x: readonly number[], y: readonly number[]) => x[0]! * y[0]! + x[1]! * y[1]! + x[2]! * y[2]!;
  const cross = (x: readonly number[], y: readonly number[]) => [
    x[1]! * y[2]! - x[2]! * y[1]!, x[2]! * y[0]! - x[0]! * y[2]!, x[0]! * y[1]! - x[1]! * y[0]!,
  ];
  const columns = (m: readonly number[]) => [0, 4, 8].map(offset => [m[offset]! * 0.5, m[offset + 1]! * 0.5, m[offset + 2]! * 0.5]);
  const ae = columns(a.matrix), be = columns(b.matrix);
  const axes = [cross(ae[0]!, ae[1]!), cross(ae[1]!, ae[2]!), cross(ae[2]!, ae[0]!),
    cross(be[0]!, be[1]!), cross(be[1]!, be[2]!), cross(be[2]!, be[0]!), ...ae.flatMap(edge => be.map(other => cross(edge, other)))];
  const delta = [b.matrix[12]! - a.matrix[12]!, b.matrix[13]! - a.matrix[13]!, b.matrix[14]! - a.matrix[14]!];
  return !axes.some(axis => {
    const length = Math.hypot(...axis);
    if (length < 1e-12) return false;
    const extent = [...ae, ...be].reduce((sum, edge) => sum + Math.abs(dot(edge, axis)), 0);
    return Math.abs(dot(delta, axis)) >= extent - margin * length;
  });
}

function partsOn(floor: Floor, x: number, z: number): readonly CityOccupationPart[] {
  const host = floor.solid.matrix;
  const axisX = [host[0]! / floor.width, host[1]! / floor.width, host[2]! / floor.width];
  const axisZ = [host[8]! / floor.depth, host[9]! / floor.depth, host[10]! / floor.depth];
  const parts: CityOccupationPart[] = [];
  const coat = floor.rank % 2 === 0 ? 0x444e51 : 0x565047;
  const add = (role: CityOccupationRole, subject: CityOccupationPart['subject'], offset: CityOccupationPoint,
    size: CityOccupationPoint, color: number, parent: number | null): number => {
    const cx = x + offset[0], cz = z + offset[2];
    const centre: CityOccupationPoint = [host[12]! + axisX[0]! * cx + axisZ[0]! * cz,
      floor.top + offset[1], host[14]! + axisX[2]! * cx + axisZ[2]! * cz];
    const matrix = [axisX[0]! * size[0], axisX[1]! * size[0], axisX[2]! * size[0], 0,
      0, size[1], 0, 0, axisZ[0]! * size[2], axisZ[1]! * size[2], axisZ[2]! * size[2], 0, ...centre, 1];
    const index = parts.length;
    parts.push({ role, subject, matrix, bounds: boundsOf(matrix), sizeM: size, color: linear(color),
      support: parent === null ? { kind: 'floor', hostId: floor.solid.id, foot: [centre[0], floor.top, centre[2]] }
        : { kind: 'part', partIndex: parent } });
    return index;
  };
  const shoe0 = add('shoe', 'person', [-0.91, 0.05, 0], [0.16, 0.1, 0.3], 0x252b2d, null);
  const shoe1 = add('shoe', 'person', [-0.69, 0.05, 0], [0.16, 0.1, 0.3], 0x252b2d, null);
  const leg0 = add('leg', 'person', [-0.91, 0.5, -0.02], [0.14, 0.8, 0.18], 0x343b40, shoe0);
  add('leg', 'person', [-0.69, 0.5, -0.02], [0.14, 0.8, 0.18], 0x343b40, shoe1);
  const torso = add('torso', 'person', [-0.8, 1.19, -0.02], [0.48, 0.58, 0.25], coat, leg0);
  const neck = add('neck', 'person', [-0.8, 1.54, -0.02], [0.12, 0.12, 0.12], 0x88786c, torso);
  add('head', 'person', [-0.8, 1.685, -0.02], [0.23, 0.25, 0.23], 0x88786c, neck);
  add('arm', 'person', [-1.09, 1.19, -0.02], [0.12, 0.58, 0.18], coat, torso);
  add('arm', 'person', [-0.51, 1.19, -0.02], [0.12, 0.58, 0.18], coat, torso);
  const planter = add('planter', 'plant', [1.2, 0.35, 0], [0.9, 0.7, 0.65], 0x555b55, null);
  const soil = add('soil', 'plant', [1.2, 0.74, 0], [0.78, 0.08, 0.53], 0x34332d, planter);
  add('leaves', 'plant', [1.2, 0.965, 0], [0.66, 0.45, 0.5], 0x3d5148, soil);
  return parts;
}

/** Adds static cosmetic detail to existing, exposed, physically supported floors. */
export function deriveCityOccupation(layout: SkyriverCityLayout): readonly CityOccupationSite[] {
  const trims = deriveCityTrims(layout);
  const candidates: Floor[][] = [[], []];
  const unwarped = { lateral: 0, v: 0, distanceM: 0, residualM: 0, converged: false };
  for (const solid of layout.boxes) {
    if (solid.sourceKind !== 1) continue;
    const kind = trims.kind[solid.sourceIndex];
    if (kind !== SKYRIVER_TRIM_BALCONY && kind !== SKYRIVER_TRIM_CANTILEVER && kind !== SKYRIVER_TRIM_GANTRY) continue;
    const m = solid.matrix;
    const width = Math.hypot(m[0]!, m[1]!, m[2]!), depth = Math.hypot(m[8]!, m[9]!, m[10]!);
    const top = m[13]! + m[5]! * 0.5;
    if (width < 6 || depth < 6 || m[5]! <= 0 || m[5]! > 14 || top < 150 || top > 3000) continue;
    unwarpCanyon(m[12]!, m[14]!, unwarped);
    const distance = unwarped.distanceM;
    candidates[distance > 1000 ? 1 : 0]!.push({ solid, kind, width, depth, top, distance, rank: hash(layout.seed, solid.id) });
  }
  for (const pool of candidates) pool.sort((a, b) => a.rank - b.rank || a.solid.id - b.solid.id);
  const cursor = [0, 0], result: CityOccupationSite[] = [];
  while (result.length < SKYRIVER_OCCUPATION_SITE_LIMIT) {
    let pool = result.length % 3 === 2 ? 1 : 0;
    if (cursor[pool]! >= candidates[pool]!.length) pool = 1 - pool;
    const floor = candidates[pool]![cursor[pool]!];
    if (!floor) break;
    cursor[pool]! += 1;
    const hostBox = physicalBox(floor.solid);
    const nearby = layout.boxes.filter(row => row.id !== floor.solid.id && row.minX <= floor.solid.maxX + 2
      && row.maxX >= floor.solid.minX - 2 && row.minZ <= floor.solid.maxZ + 2 && row.maxZ >= floor.solid.minZ - 2
      && row.minY <= floor.top + 2 && row.maxY >= floor.solid.minY - 0.01);
    const supportHostIds = nearby.filter(row => row.sourceKind === 0 && overlaps(hostBox, physicalBox(row), -0.001)).map(row => row.id);
    if (supportHostIds.length === 0) continue;
    let accepted: readonly CityOccupationPart[] | undefined;
    for (const nx of [0, 0.2, -0.2, 0.34, -0.34]) {
      for (const nz of [0, 0.2, -0.2, 0.34, -0.34]) {
        const x = nx * floor.width, z = nz * floor.depth;
        if (x - 1.15 < -floor.width * 0.5 + 0.8 || x + 1.65 > floor.width * 0.5 - 0.8
          || Math.abs(z) + 0.325 > floor.depth * 0.5 - 0.8) continue;
        const parts = partsOn(floor, x, z);
        if (parts.some(part => nearby.some(solid => overlaps(part, physicalBox(solid), 1e-5)))) continue;
        if (result.some(site => site.parts.some(old => parts.some(part => overlaps(part, old, 1e-5))))) continue;
        accepted = parts;
        break;
      }
      if (accepted) break;
    }
    if (!accepted) continue;
    result.push(Object.freeze({ hostId: floor.solid.id, hostTrimIndex: floor.solid.sourceIndex, hostKind: floor.kind,
      hostMatrix: floor.solid.matrix, supportHostIds: Object.freeze(supportHostIds), floorTopY: floor.top,
      routeDistanceM: floor.distance, offRoute: floor.distance > 1000,
      position: [floor.solid.matrix[12]!, floor.top, floor.solid.matrix[14]!] as CityOccupationPoint,
      parts: Object.freeze(accepted) }));
  }
  return Object.freeze(result);
}

/** One non-indexed suffix for the existing opaque detail draw. */
export function buildCityOccupationGeometry(sites: readonly CityOccupationSite[]): THREE.BufferGeometry {
  const indexed = new THREE.BoxGeometry(1, 1, 1);
  const box = indexed.toNonIndexed();
  indexed.dispose();
  const positions: number[] = [], normals: number[] = [], colors: number[] = [], strokes: number[] = [];
  const sourcePosition = box.getAttribute('position'), sourceNormal = box.getAttribute('normal');
  const point = new THREE.Vector3(), normal = new THREE.Vector3(), matrix = new THREE.Matrix4(), normalMatrix = new THREE.Matrix3();
  for (const site of sites) for (const part of site.parts) {
    matrix.fromArray(part.matrix); normalMatrix.getNormalMatrix(matrix);
    for (let index = 0; index < sourcePosition.count; index += 1) {
      point.fromBufferAttribute(sourcePosition, index).applyMatrix4(matrix);
      normal.fromBufferAttribute(sourceNormal, index).applyNormalMatrix(normalMatrix);
      positions.push(...point.toArray()); normals.push(...normal.toArray()); colors.push(...part.color);
      strokes.push(Math.min(...part.sizeM));
    }
  }
  box.dispose();
  const count = strokes.length, geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geometry.setAttribute('aDetailLocal', new THREE.Float32BufferAttribute(new Float32Array(count * 3), 3));
  geometry.setAttribute('aDetailKind', new THREE.Float32BufferAttribute(new Float32Array(count).fill(2), 1));
  geometry.setAttribute('aDetailSlot', new THREE.Float32BufferAttribute(new Float32Array(count).fill(-1), 1));
  geometry.setAttribute('aDetailLens', new THREE.Float32BufferAttribute(new Float32Array(count), 1));
  geometry.setAttribute('aDetailColor', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setAttribute('aDetailGlow', new THREE.Float32BufferAttribute(new Float32Array(count * 3), 3));
  geometry.setAttribute('aDetailStroke', new THREE.Float32BufferAttribute(strokes, 1));
  geometry.computeBoundingBox();
  return geometry;
}
