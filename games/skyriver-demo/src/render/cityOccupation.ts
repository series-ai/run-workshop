import * as THREE from 'three';
import type { SkyriverCityLayout } from '../sim/derive';
import { deriveAvenueBoxRows } from '../world/cityGeometry';
import {
  deriveCityTrims, deriveCityTerraceFamily, SKYRIVER_TRIM_BALCONY, SKYRIVER_TRIM_CANTILEVER, SKYRIVER_TRIM_GANTRY,
} from '../world/cityGeometry';
import type { SkyriverSolidComponent } from '../world/solidQuery';
import { unwarpCanyon } from './canyonWarp';
import type { TerraceSite, TerraceBox } from '../world/cityTerraces';

export const SKYRIVER_OCCUPATION_SITE_LIMIT = 12;
export const SKYRIVER_OCCUPATION_PART_LIMIT = 144;
export const SKYRIVER_TERRACE_OCCUPATION_PART_LIMIT = 240;

export interface CityTerraceOccupationSite {
  readonly terraceId: string;
  readonly floorId: number;
  readonly purpose: TerraceSite['purpose'];
  readonly benchCount: number;
  readonly tableCount: number;
  readonly counterCount: number;
  readonly lampCount: number;
  readonly planterCount: number;
  readonly personCount: number;
  readonly parts: readonly CityOccupationPart[];
}
export type CityOccupationPoint = readonly [number, number, number];
export type CityOccupationRole = 'shoe' | 'leg' | 'torso' | 'neck' | 'head' | 'arm' | 'planter' | 'soil' | 'leaves' | 'seat' | 'table' | 'counter' | 'lamp';

export interface CityOccupationBounds {
  readonly min: CityOccupationPoint;
  readonly max: CityOccupationPoint;
}

export interface CityOccupationPart {
  readonly role: CityOccupationRole;
  readonly subject: 'person' | 'plant' | 'furniture';
  readonly matrix: readonly number[];
  readonly bounds: CityOccupationBounds;
  readonly sizeM: CityOccupationPoint;
  readonly color: CityOccupationPoint;
  readonly glow?: CityOccupationPoint;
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
  const avenueRows = deriveAvenueBoxRows(layout);
  const trims = deriveCityTrims(layout);
  const reserved = deriveCityTerraceFamily(layout).sites.flatMap(site => site.reservations.map(({ box }) => {
    const matrix = new THREE.Matrix4().makeRotationY(box.headingRad).setPosition(box.x, box.y, box.z)
      .scale(new THREE.Vector3(box.sx, box.sy, box.sz)).elements;
    return { matrix, bounds: boundsOf(matrix) };
  }));
  const candidates: Floor[][] = [[], []];
  const unwarped = { lateral: 0, v: 0, distanceM: 0, residualM: 0, converged: false };
  for (const solid of avenueRows) {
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
    const nearby = avenueRows.filter(row => row.id !== floor.solid.id && row.minX <= floor.solid.maxX + 2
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
        if (parts.some(part => nearby.some(solid => overlaps(part, physicalBox(solid), 1e-5))
          || reserved.some(volume => overlaps(part, volume, 1e-5)))) continue;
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

function reservationBox(box: TerraceBox): MatrixBox {
  const matrix = new THREE.Matrix4().makeRotationY(box.headingRad).setPosition(box.x, box.y, box.z)
    .scale(new THREE.Vector3(box.sx, box.sy, box.sz)).elements;
  return { matrix, bounds: boundsOf(matrix) };
}

/** Place use-specific groups on the original roof outside circulation and media. */
export function deriveCityTerraceOccupation(layout: SkyriverCityLayout): readonly CityTerraceOccupationSite[] {
  const avenueRows = deriveAvenueBoxRows(layout);
  return Object.freeze(deriveCityTerraceFamily(layout).sites.map(terrace => {
    const solid = avenueRows.find(row => row.sourceKind === terrace.floorRef.sourceKind
      && row.sourceIndex === terrace.floorRef.sourceIndex);
    if (!solid) throw new Error(`SKYRIVER_TERRACE_OCCUPATION_FLOOR:${terrace.id}`);
    const width = Math.hypot(solid.matrix[0]!, solid.matrix[2]!);
    const depth = Math.hypot(solid.matrix[8]!, solid.matrix[10]!);
    const floor: Floor = { solid, kind: SKYRIVER_TRIM_BALCONY, width, depth,
      top: solid.maxY, rank: hash(layout.seed, solid.id), distance: 0 };
    const inverse = new THREE.Matrix4().fromArray(solid.matrix).invert();
    const zone = terrace.activityZone;
    const frame = new THREE.Matrix4().makeRotationY(zone.headingRad).setPosition(zone.x, floor.top, zone.z);
    const zoneInverse = frame.clone().invert();
    const obstacles = avenueRows.filter(row => row.id !== solid.id && row.maxY > floor.top + .001
      && row.minY < floor.top + 4 && row.minX <= solid.maxX && row.maxX >= solid.minX
      && row.minZ <= solid.maxZ && row.maxZ >= solid.minZ).map(physicalBox);
    const reserved = terrace.reservations.filter(row => row.role !== 'activity').map(row => reservationBox(row.box));
    const parts: CityOccupationPart[] = [];
    let planterCount = 0, personCount = 0, benchCount = 0, tableCount = 0, counterCount = 0, lampCount = 0;
    const admit = (cluster: readonly CityOccupationPart[]): boolean => {
      for (const part of cluster) {
        const matrix = new THREE.Matrix4().fromArray(part.matrix);
        for (const x of [-.5, .5]) for (const z of [-.5, .5]) {
          const point = new THREE.Vector3(x, -.5, z).applyMatrix4(matrix);
          const local = point.clone().applyMatrix4(inverse), activity = point.applyMatrix4(zoneInverse);
          if ((.5 - Math.abs(local.x)) * width < 1 || (.5 - Math.abs(local.z)) * depth < 1
            || Math.abs(activity.x) > zone.sx / 2 - .25 || Math.abs(activity.z) > zone.sz / 2 - .25) return false;
        }
        if (obstacles.some(other => overlaps(part, other, .001)) || reserved.some(other => overlaps(part, other, .001))
          || parts.some(other => overlaps(part, other, .001))) return false;
      }
      const start = parts.length;
      parts.push(...cluster.map(part => ({ ...part, support: part.support.kind === 'part'
        ? { kind: 'part' as const, partIndex: part.support.partIndex + start } : part.support })));
      return true;
    };
    type Piece = { role: CityOccupationRole; offset: CityOccupationPoint; size: CityOccupationPoint;
      color: number; parent: number | null; glow?: CityOccupationPoint };
    const cluster = (x: number, z: number, subject: CityOccupationPart['subject'], pieces: readonly Piece[]): readonly CityOccupationPart[] =>
      pieces.map(piece => {
        const matrix = frame.clone().multiply(new THREE.Matrix4().makeTranslation(x + piece.offset[0], piece.offset[1], z + piece.offset[2]))
          .scale(new THREE.Vector3(...piece.size)).elements;
        const centre = new THREE.Vector3().setFromMatrixPosition(new THREE.Matrix4().fromArray(matrix));
        return { role: piece.role, subject, matrix, bounds: boundsOf(matrix), sizeM: piece.size, color: linear(piece.color),
          ...(piece.glow ? { glow: piece.glow } : {}),
          support: piece.parent === null ? { kind: 'floor' as const, hostId: solid.id,
            foot: [centre.x, floor.top, centre.z] as CityOccupationPoint } : { kind: 'part' as const, partIndex: piece.parent } };
      });
    const planter: readonly Piece[] = [
      { role: 'planter', offset: [0, .325, 0], size: [3.6, .65, 1.4], color: 0x555b55, parent: null },
      { role: 'soil', offset: [0, .69, 0], size: [3.3, .08, 1.15], color: 0x34332d, parent: 0 },
      ...[-1.1, 0, 1.1].map(x => ({ role: 'leaves' as const, offset: [x, 1.28, 0] as CityOccupationPoint,
        size: [.8, 1.1, .95] as CityOccupationPoint, color: 0x3d5148, parent: 1 })),
    ];
    const bench: readonly Piece[] = [
      { role: 'seat', offset: [-1.3, .25, 0], size: [.18, .5, .7], color: 0x343b40, parent: null },
      { role: 'seat', offset: [1.3, .25, 0], size: [.18, .5, .7], color: 0x343b40, parent: null },
      { role: 'seat', offset: [0, .58, 0], size: [3.5, .16, .8], color: 0x625343, parent: 0 },
      { role: 'seat', offset: [0, 1.06, .325], size: [3.5, .8, .15], color: 0x625343, parent: 2 },
    ];
    const table: readonly Piece[] = [
      { role: 'table', offset: [0, .05, 0], size: [1.1, .1, 1.1], color: 0x343b40, parent: null },
      { role: 'table', offset: [0, .6, 0], size: [.18, 1, .18], color: 0x343b40, parent: 0 },
      { role: 'table', offset: [0, 1.16, 0], size: [1.5, .12, 1.2], color: 0x655344, parent: 1 },
    ];
    const counter: readonly Piece[] = [
      { role: 'counter', offset: [0, .5, 0], size: [3.5, 1, 1.1], color: 0x3a4246, parent: null },
      { role: 'counter', offset: [0, 1.06, 0], size: [3.9, .12, 1.4], color: 0x796247, parent: 0 },
    ];
    const lamp: readonly Piece[] = [
      { role: 'lamp', offset: [0, .05, 0], size: [.4, .1, .4], color: 0x343b40, parent: null },
      { role: 'lamp', offset: [0, 1.1, 0], size: [.12, 2, .12], color: 0x343b40, parent: 0 },
      { role: 'lamp', offset: [0, 2.16, 0], size: [.6, .12, .5], color: 0x8b7756, glow: [.28, .13, .04], parent: 1 },
    ];
    if (terrace.purpose === 'club') {
      if (admit(cluster(0, -8, 'furniture', counter))) counterCount += 1;
      for (const x of [-3.5, 3.5]) for (const z of [-2.5, 4.5])
        if (admit(cluster(x, z, 'furniture', table))) tableCount += 1;
    } else {
      for (const z of [-7, 7]) if (admit(cluster(0, z, 'furniture', bench))) benchCount += 1;
      if (admit(cluster(0, 0, 'furniture', table))) tableCount += 1;
    }
    for (const x of [-3.8, 3.8]) {
      if (admit(cluster(x, 10.6, 'plant', planter))) planterCount += 1;
      if (admit(cluster(x, -10.5, 'furniture', lamp))) lampCount += 1;
    }
    const people = terrace.purpose === 'club'
      ? [[-4, 1], [-1, 1], [2, 1], [4, 1], [-4, 8], [-1, 8], [2, 8], [4, 8]]
      : [[-3, -3], [2.5, -3], [-3, 3], [2.5, 3]];
    for (const [x, z] of people) {
      const local = new THREE.Vector3(x! + .8, 0, z!).applyMatrix4(frame).applyMatrix4(inverse);
      if (admit(partsOn(floor, local.x * width, local.z * depth).slice(0, 9))) personCount += 1;
    }
    return Object.freeze({ terraceId: terrace.id, purpose: terrace.purpose, floorId: solid.id,
      planterCount, personCount, benchCount, tableCount, counterCount, lampCount, parts: Object.freeze(parts) });
  }));
}

/** One non-indexed suffix for the existing opaque detail draw. */
export function buildCityOccupationGeometry(sites: readonly CityOccupationSite[], terraces: readonly TerraceSite[] = [], terraceOccupation: readonly CityTerraceOccupationSite[] = []): THREE.BufferGeometry {
  const indexed = new THREE.BoxGeometry(1, 1, 1);
  const box = indexed.toNonIndexed();
  indexed.dispose();
  const positions: number[] = [], normals: number[] = [], colors: number[] = [], strokes: number[] = [], glows: number[] = [];
  const sourcePosition = box.getAttribute('position'), sourceNormal = box.getAttribute('normal');
  const point = new THREE.Vector3(), normal = new THREE.Vector3(), matrix = new THREE.Matrix4(), normalMatrix = new THREE.Matrix3();
  const details: { matrix: readonly number[]; sizeM: CityOccupationPoint; color: CityOccupationPoint; glow: CityOccupationPoint; strokeM?: number }[] =
    [...sites, ...terraceOccupation].flatMap(site => site.parts.map(part => ({ ...part, glow: part.glow ?? [0, 0, 0] as CityOccupationPoint })));
  for (const terrace of terraces) {
    const entrance = terrace.entrance;
    const frame = new THREE.Matrix4().makeRotationY(entrance.headingRad).setPosition(entrance.position.x, entrance.position.y, entrance.position.z);
    const add = (offset: CityOccupationPoint, sizeM: CityOccupationPoint, color: number, glow: CityOccupationPoint) => {
      const transform = frame.clone().multiply(new THREE.Matrix4().makeTranslation(...offset)).scale(new THREE.Vector3(...sizeM));
      details.push({ matrix: transform.elements, sizeM, color: linear(color), glow, strokeM: Math.min(sizeM[0], sizeM[1]) });
    };
    // Keep the actual doorway open. Warm panes occupy the solid frontage beside it.
    for (const side of [-1, 1]) {
      add([side * (entrance.widthM / 2 + .15), 0, .08], [.22, entrance.heightM, .22], 0x333a3c, [0, 0, 0]);
      add([side * 2.6, .1, .04], [1.2, 1.4, .12], 0x44372b, [.24, .105, .035]);
      add([side * 2.6, .1, .12], [.14, 1.4, .12], 0x333a3c, [0, 0, 0]);
    }
    add([0, entrance.heightM / 2 + .16, .08], [entrance.widthM + .4, .22, .22], 0x333a3c, [.06, .028, .009]);
    add([0, entrance.heightM / 2 + 1.1, .04], [entrance.widthM, 1.4, .12], 0x44372b, [.15, .07, .025]);
    // Short neutral markers follow the admitted public path. The floor stays unlit.
    const path = terrace.publicPath;
    const pathFrame = new THREE.Matrix4().makeRotationY(path.headingRad).setPosition(path.x, terrace.floor.y + terrace.floor.sy / 2 + .06, path.z);
    for (const side of [-1, 1]) for (const t of [-.35, 0, .35]) {
      const sizeM: CityOccupationPoint = [1.2, .1, .22];
      const transform = pathFrame.clone().multiply(new THREE.Matrix4().makeTranslation(
        path.sx >= path.sz ? path.sx * t : side * (path.sx / 2 - .4), 0,
        path.sx >= path.sz ? side * (path.sz / 2 - .4) : path.sz * t)).scale(new THREE.Vector3(...sizeM));
      details.push({ matrix: transform.elements, sizeM, color: linear(0x6b655a), glow: [.045, .036, .023] });
    }
  }
  const ordinaryParts = sites.reduce((sum, site) => sum + site.parts.length, 0);
  if (details.length - ordinaryParts > SKYRIVER_TERRACE_OCCUPATION_PART_LIMIT) throw new Error('SKYRIVER_TERRACE_DETAIL_LIMIT');
  for (const part of details) {
    matrix.fromArray(part.matrix); normalMatrix.getNormalMatrix(matrix);
    for (let index = 0; index < sourcePosition.count; index += 1) {
      point.fromBufferAttribute(sourcePosition, index).applyMatrix4(matrix);
      normal.fromBufferAttribute(sourceNormal, index).applyNormalMatrix(normalMatrix);
      positions.push(...point.toArray()); normals.push(...normal.toArray()); colors.push(...part.color); glows.push(...part.glow);
      strokes.push(part.strokeM ?? Math.min(...part.sizeM));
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
  geometry.setAttribute('aDetailGlow', new THREE.Float32BufferAttribute(glows, 3));
  geometry.setAttribute('aDetailStroke', new THREE.Float32BufferAttribute(strokes, 1));
  geometry.computeBoundingBox();
  return geometry;
}
