import * as THREE from 'three';
import { FontLoader, type Font } from 'three/examples/jsm/loaders/FontLoader.js';
import { TextGeometry } from 'three/examples/jsm/geometries/TextGeometry.js';
import industrialFontData from 'three/examples/fonts/helvetiker_bold.typeface.json';
import residentialFontData from 'three/examples/fonts/optimer_bold.typeface.json';
import transitFontData from 'three/examples/fonts/droid/droid_sans_mono_regular.typeface.json';
import type { SkyriverCityLayout } from '../sim/derive';
import {
  deriveAvenueBoxRows, deriveCityMasses, deriveFacadeFaces, type SkyriverFacadeFace, type SkyriverMass, type SkyriverTrimOwner,
} from '../world/cityGeometry';
import type { SkyriverSolidComponent } from '../world/solidQuery';
import type { FacadeRect } from './facadeGeometry';
import type { TerraceBox } from '../world/cityTerraces';

export const SKYRIVER_BUILDING_IDENTITY_LIMIT = 24;
export const SKYRIVER_BUILDING_NAME_RELIEF_M = 0.5;
export const SKYRIVER_BUILDING_NAME_VIEW = Object.freeze({
  maxAdDepthM: 100,
  horizontalDegrees: 35,
  verticalDegrees: 25,
  marginM: 2,
});
export type BuildingIdentityFont = 'geometric' | 'optimer' | 'mono';
export type BuildingIdentityPoint = readonly [number, number, number];
export type BuildingNameBay = readonly [number, number, number, number];

/** Final uploaded ad rectangles. Normals contain world X/Z pairs. */
export interface BuildingIdentityAds {
  readonly centres: ArrayLike<number>;
  readonly normals: ArrayLike<number>;
  readonly sizes: ArrayLike<number>;
  /** Maximum vertical motion about each supplied centre. Mounted boards use zero. */
  readonly verticalDriftM?: ArrayLike<number>;
}

export interface BuildingIdentityWorldPose {
  readonly position: BuildingIdentityPoint;
  readonly normal: BuildingIdentityPoint;
  readonly right: BuildingIdentityPoint;
  readonly up: BuildingIdentityPoint;
}

export interface BuildingIdentity {
  readonly hostMassIndex: number;
  readonly hostLayer: 0 | 1;
  readonly buildingId: string;
  readonly faceId: string;
  readonly face: SkyriverFacadeFace;
  readonly owner: SkyriverTrimOwner;
  readonly faceSelector: 0 | 1 | 2 | 3;
  readonly word: string;
  readonly font: BuildingIdentityFont;
  readonly wallRect: FacadeRect;
  readonly bay: BuildingNameBay;
  readonly worldPose: BuildingIdentityWorldPose;
  readonly reliefDepthM: number;
  readonly widthM: number;
  readonly heightM: number;
  readonly strokeM: number;
  readonly faceColor: BuildingIdentityPoint;
  readonly sideColor: BuildingIdentityPoint;
  readonly glowColor: BuildingIdentityPoint;
}

export interface BuildingIdentityOptions {
  readonly layout: SkyriverCityLayout;
  readonly ads: BuildingIdentityAds;
  readonly maxCount?: number;
  readonly reservations?: readonly TerraceBox[];
}

const WORDS = [
  'WARDEN', 'VELA', 'MERIDIAN', 'ASTER', 'CIRRUS', 'KESTREL', 'ORIEL', 'ALDER',
  'VESPER', 'CINDER', 'SABLE', 'ARCADIA', 'LANTERN', 'PORTAL', 'CITADEL', 'AURORA',
  'CYPRESS', 'SOLACE', 'ATRIUM', 'NACRE', 'HALCYON', 'EMBER', 'LUMEN', 'NIMBUS',
] as const;
const loader = new FontLoader();
const STYLES: Readonly<Record<BuildingIdentityFont, {
  readonly font: Font; readonly offset: number; readonly stroke: number;
  readonly face: number; readonly side: number; readonly light: number;
}>> = {
  geometric: { font: loader.parse(industrialFontData), offset: 0.008, stroke: 0.13,
    face: 0xe0cba1, side: 0x756855, light: 0xf0d6a1 },
  optimer: { font: loader.parse(residentialFontData), offset: 0.006, stroke: 0.09,
    face: 0xd6dfd7, side: 0x667570, light: 0xd5e5df },
  mono: { font: loader.parse(transitFontData), offset: 0.024, stroke: 0.12,
    face: 0xd6c299, side: 0x746349, light: 0xf0c88d },
};
const FONTS: readonly BuildingIdentityFont[] = ['geometric', 'optimer', 'mono'];
const MARGIN_U = 4;
const MARGIN_Y = 3;
const SURFACE_OFFSET_M = 0.08;
const EMPTY_ADS: BuildingIdentityAds = { centres: [], normals: [], sizes: [] };
const NAME_VIEW_HORIZONTAL_SLOPE = Math.tan(SKYRIVER_BUILDING_NAME_VIEW.horizontalDegrees * Math.PI / 180);
const NAME_VIEW_VERTICAL_SLOPE = Math.tan(SKYRIVER_BUILDING_NAME_VIEW.verticalDegrees * Math.PI / 180);

function hash(seed: number, text: string): number {
  let result = (seed ^ 0x811c9dc5) >>> 0;
  for (let i = 0; i < text.length; i += 1) result = Math.imul(result ^ text.charCodeAt(i), 0x01000193) >>> 0;
  result ^= result >>> 16;
  result = Math.imul(result, 0x7feb352d);
  result ^= result >>> 15;
  return result >>> 0;
}

function linear(hex: number, gain = 1): BuildingIdentityPoint {
  const color = new THREE.Color().setHex(hex, THREE.SRGBColorSpace).multiplyScalar(gain);
  return [color.r, color.g, color.b];
}

function textGeometry(word: string, font: BuildingIdentityFont): TextGeometry {
  const style = STYLES[font];
  return new TextGeometry(word, {
    font: style.font, size: 1, depth: 0.12, curveSegments: 3, steps: 1,
    bevelEnabled: true, bevelThickness: 0.015, bevelSize: 0.012,
    bevelOffset: style.offset, bevelSegments: 1,
  });
}

interface Host {
  readonly mass: SkyriverMass;
  readonly index: number;
  readonly solid: SkyriverSolidComponent;
}

function planeKey(axis: 'x' | 'z', outward: -1 | 1, plane: number): string {
  return `${axis}:${outward}:${Math.round(plane * 1000)}`;
}

function hostFaces(layout: SkyriverCityLayout): readonly { readonly face: SkyriverFacadeFace; readonly host: Host }[] {
  const solids = new Map(deriveAvenueBoxRows(layout).filter(row => row.sourceKind === 0).map(row => [row.sourceIndex, row]));
  const buckets = new Map<string, Host[]>();
  deriveCityMasses(layout).forEach((mass, index) => {
    const layer = mass.layer ?? 0;
    const solid = solids.get(index);
    if (layer > 1 || !solid || mass.supportRole || mass.crownRole || mass.artBacking || mass.baseRecord) return;
    const host = { mass, index, solid };
    for (const axis of ['x', 'z'] as const) for (const outward of [-1, 1] as const) {
      const plane = axis === 'x' ? mass.x + outward * mass.width * 0.5 : mass.z + outward * mass.depth * 0.5;
      const key = planeKey(axis, outward, plane);
      const rows = buckets.get(key) ?? [];
      rows.push(host);
      buckets.set(key, rows);
    }
  });
  const result: { face: SkyriverFacadeFace; host: Host }[] = [];
  for (const face of deriveFacadeFaces(layout)) {
    const candidates = buckets.get(planeKey(face.planeAxis, face.outward, face.plane)) ?? [];
    for (const host of candidates) {
      const mass = host.mass;
      if (Math.abs((mass.anchorV ?? mass.z) - face.owner.anchorV) > 0.001
        || Math.abs((mass.yawRad ?? 0) - (face.owner.yawRad ?? 0)) > 1e-8) continue;
      const centre = face.planeAxis === 'x' ? mass.z : mass.x;
      const extent = (face.planeAxis === 'x' ? mass.depth : mass.width) * 0.5;
      if (face.u0 < centre - extent - 0.001 || face.u1 > centre + extent + 0.001
        || face.y0 < mass.y0 - 0.001 || face.y1 > mass.y0 + mass.height + 0.001) continue;
      if (face.u1 - face.u0 < 44 || face.y1 - face.y0 < 25) continue;
      result.push({ face, host });
      break;
    }
  }
  return result;
}

function poseFor(host: Host, face: SkyriverFacadeFace, centreU: number, centreY: number): BuildingIdentityWorldPose {
  const mass = host.mass;
  const matrix = new THREE.Matrix4().fromArray(host.solid.matrix);
  const xNormal = face.planeAxis === 'x';
  const local = new THREE.Vector3(
    xNormal ? face.outward * 0.5 : (centreU - mass.x) / mass.width,
    (centreY - mass.y0) / mass.height - 0.5,
    xNormal ? (centreU - mass.z) / mass.depth : face.outward * 0.5,
  );
  const normal = new THREE.Vector3().setFromMatrixColumn(matrix, xNormal ? 0 : 2).normalize().multiplyScalar(face.outward);
  const position = local.applyMatrix4(matrix).addScaledVector(normal, SURFACE_OFFSET_M);
  const up = new THREE.Vector3(0, 1, 0);
  const right = new THREE.Vector3().crossVectors(up, normal).normalize();
  return { position: position.toArray(), normal: normal.toArray(), right: right.toArray(), up: up.toArray() };
}

/** Keeps front advertisements outside the reserved wall's oblique viewing volume. */
export function buildingIdentityConflictsWithAds(identity: BuildingIdentity, ads: BuildingIdentityAds): boolean {
  const { position, right, normal } = identity.worldPose;
  const halfWidth = Math.abs(identity.bay[2]);
  const halfHeight = Math.abs(identity.bay[3]);
  for (let index = 0; index < ads.sizes.length / 2; index += 1) {
    const dx = ads.centres[index * 3]! - position[0];
    const dy = ads.centres[index * 3 + 1]! - position[1];
    const dz = ads.centres[index * 3 + 2]! - position[2];
    const adHalfWidth = ads.sizes[index * 2]! * 0.5;
    const adHalfHeight = ads.sizes[index * 2 + 1]! * 0.5 + (ads.verticalDriftM?.[index] ?? 0);
    const nx = ads.normals[index * 2]!, nz = ads.normals[index * 2 + 1]!;
    const length = Math.hypot(nx, nz);
    if (length === 0) continue;
    const adNx = nx / length, adNz = nz / length;
    const adRx = adNz, adRz = -adNx;
    const adHalfDepth = 2;
    const depthCentre = dx * normal[0] + dz * normal[2];
    const depthExtent = adHalfWidth * Math.abs(adRx * normal[0] + adRz * normal[2])
      + adHalfDepth * Math.abs(adNx * normal[0] + adNz * normal[2]);
    const nearDepth = depthCentre - depthExtent, farDepth = depthCentre + depthExtent;
    if (farDepth < 0 || nearDepth > SKYRIVER_BUILDING_NAME_VIEW.maxAdDepthM) continue;
    // Use the farthest admitted ad corner. This also encloses folded and blade boards.
    const viewingDepth = Math.min(SKYRIVER_BUILDING_NAME_VIEW.maxAdDepthM, Math.max(0, farDepth));
    const verticalExtent = halfHeight + adHalfHeight + SKYRIVER_BUILDING_NAME_VIEW.marginM
      + viewingDepth * NAME_VIEW_VERTICAL_SLOPE;
    if (Math.abs(dy) >= verticalExtent) continue;
    const alongCentre = dx * right[0] + dz * right[2];
    const alongExtent = adHalfWidth * Math.abs(adRx * right[0] + adRz * right[2])
      + adHalfDepth * Math.abs(adNx * right[0] + adNz * right[2]);
    const horizontalExtent = halfWidth + alongExtent + SKYRIVER_BUILDING_NAME_VIEW.marginM
      + viewingDepth * NAME_VIEW_HORIZONTAL_SLOPE;
    if (Math.abs(alongCentre) < horizontalExtent) return true;
  }
  return false;
}

/** Rejects matter in the complete reserved letter volume. The host itself remains unchanged. */
export function buildingIdentityConflictsWithSolids(identity: BuildingIdentity, solids: readonly SkyriverSolidComponent[]): boolean {
  const { right, up, normal, position } = identity.worldPose;
  const halfDepth = identity.reliefDepthM * 0.5;
  const centre = position.map((value, axis) => value + normal[axis]! * halfDepth);
  const edges = [right.map(value => value * Math.abs(identity.bay[2])),
    up.map(value => value * Math.abs(identity.bay[3])), normal.map(value => value * halfDepth)];
  const reach = [0, 1, 2].map(axis => edges.reduce((sum, edge) => sum + Math.abs(edge[axis]!), 0));
  const dot = (a: readonly number[], b: readonly number[]) => a[0]! * b[0]! + a[1]! * b[1]! + a[2]! * b[2]!;
  const cross = (a: readonly number[], b: readonly number[]) => [
    a[1]! * b[2]! - a[2]! * b[1]!, a[2]! * b[0]! - a[0]! * b[2]!, a[0]! * b[1]! - a[1]! * b[0]!,
  ];
  for (const solid of solids) {
    if (solid.sourceKind === 0 && solid.sourceIndex === identity.hostMassIndex) continue;
    if (solid.maxX <= centre[0]! - reach[0]! || solid.minX >= centre[0]! + reach[0]!
      || solid.maxY <= centre[1]! - reach[1]! || solid.minY >= centre[1]! + reach[1]!
      || solid.maxZ <= centre[2]! - reach[2]! || solid.minZ >= centre[2]! + reach[2]!) continue;
    const matrix = solid.matrix;
    const other = [0, 4, 8].map(offset => [matrix[offset]! * 0.5, matrix[offset + 1]! * 0.5, matrix[offset + 2]! * 0.5]);
    const delta = [matrix[12]! - centre[0]!, matrix[13]! - centre[1]!, matrix[14]! - centre[2]!];
    const axes = [right, up, normal, cross(other[0]!, other[1]!), cross(other[1]!, other[2]!), cross(other[2]!, other[0]!),
      ...[right, up, normal].flatMap(edge => other.map(column => cross(edge, column)))];
    const separated = axes.some(axis => {
      const length = Math.hypot(...axis);
      if (length < 1e-12) return false;
      const extent = [...edges, ...other].reduce((sum, edge) => sum + Math.abs(dot(edge, axis)), 0);
      return Math.abs(dot(delta, axis)) >= extent - length * 1e-6;
    });
    if (!separated) return true;
  }
  return false;
}

/** Keep relief letters outside admitted terrace activity volumes. */
function conflictsWithTerraces(identity: BuildingIdentity, reservations: readonly TerraceBox[]): boolean {
  const letters = new THREE.Box3();
  const { position, right, up, normal } = identity.worldPose;
  for (const x of [-1, 1]) for (const y of [-1, 1]) for (const depth of [0, identity.reliefDepthM]) {
    letters.expandByPoint(new THREE.Vector3(...position).addScaledVector(new THREE.Vector3(...right), x * Math.abs(identity.bay[2]))
      .addScaledVector(new THREE.Vector3(...up), y * Math.abs(identity.bay[3])).addScaledVector(new THREE.Vector3(...normal), depth));
  }
  return reservations.some(box => {
    const c = Math.cos(box.headingRad), s = Math.sin(box.headingRad);
    const rx = (Math.abs(c) * box.sx + Math.abs(s) * box.sz) / 2;
    const rz = (Math.abs(s) * box.sx + Math.abs(c) * box.sz) / 2;
    return letters.intersectsBox(new THREE.Box3(new THREE.Vector3(box.x - rx, box.y - box.sy / 2, box.z - rz),
      new THREE.Vector3(box.x + rx, box.y + box.sy / 2, box.z + rz)));
  });
}

/** Selects names without changing the city recipe or its random streams. */
export function deriveBuildingIdentities({ layout, ads, reservations = [], maxCount = SKYRIVER_BUILDING_IDENTITY_LIMIT }: BuildingIdentityOptions): readonly BuildingIdentity[] {
  const limit = Number.isFinite(maxCount)
    ? Math.min(SKYRIVER_BUILDING_IDENTITY_LIMIT, Math.max(0, Math.floor(maxCount)))
    : SKYRIVER_BUILDING_IDENTITY_LIMIT;
  if (limit === 0) return [];
  const ranked = hostFaces(layout).map(row => ({ ...row, rank: hash(layout.seed, `building-name:${row.face.id}:${row.host.index}`) }))
    .sort((a, b) => a.rank - b.rank || (a.face.id < b.face.id ? -1 : a.face.id > b.face.id ? 1 : a.host.index - b.host.index));
  const result: BuildingIdentity[] = [];
  const usedBuildings = new Set<string>();
  const usedMasses = new Set<number>();
  const wordOffset = hash(layout.seed, 'building-name:words') % WORDS.length;
  const metrics = new Map<string, { width: number; height: number }>();
  const solidNeighbours = new Map<number, readonly SkyriverSolidComponent[]>();
  for (const { face, host, rank } of ranked) {
    if (result.length >= limit) break;
    if (usedBuildings.has(face.buildingId) || usedMasses.has(host.index)) continue;
    const wordIndex = (wordOffset + result.length * 7) % WORDS.length;
    const word = WORDS[wordIndex]!;
    const font = FONTS[wordIndex % FONTS.length]!;
    const metricKey = `${font}:${word}`;
    let metric = metrics.get(metricKey);
    if (!metric) {
      const geometry = textGeometry(word, font);
      geometry.computeBoundingBox();
      const size = geometry.boundingBox!.getSize(new THREE.Vector3());
      metric = { width: size.x, height: size.y };
      metrics.set(metricKey, metric);
      geometry.dispose();
    }
    const availableU = face.u1 - face.u0 - 2 * MARGIN_U;
    const width = Math.min(112, availableU * 0.76);
    const scale = width / metric.width;
    const height = metric.height * scale;
    const halfWidth = width * 0.5 + MARGIN_U;
    const halfHeight = height * 0.5 + MARGIN_Y;
    const uMin = face.u0 + halfWidth + 0.1, uMax = face.u1 - halfWidth - 0.1;
    const yMin = Math.max(320, face.y0 + halfHeight + 0.1);
    const yMax = Math.min(2450, face.y1 - halfHeight - 0.1);
    if (width < 32 || uMin > uMax || yMin > yMax) continue;
    let nearby = solidNeighbours.get(host.index);
    if (!nearby) {
      const bounds = host.solid;
      nearby = deriveAvenueBoxRows(layout).filter(row => row.minX <= bounds.maxX + 1 && row.maxX >= bounds.minX - 1
        && row.minY <= bounds.maxY + 1 && row.maxY >= bounds.minY - 1
        && row.minZ <= bounds.maxZ + 1 && row.maxZ >= bounds.minZ - 1);
      solidNeighbours.set(host.index, nearby);
    }
    const jitterU = (rank % 997) / 996, jitterY = ((rank >>> 10) % 997) / 996;
    let accepted: BuildingIdentity | undefined;
    for (const yWeight of [jitterY, 0.72, 0.45, 0.22, 0.94, 0, 1, 0.1, 0.6, 0.84]) {
      for (const uWeight of [jitterU, 0.5, 0.15, 0.85, 0, 1, 0.3, 0.7]) {
        const u = uMin + (uMax - uMin) * uWeight;
        const y = yMin + (yMax - yMin) * yWeight;
        const xNormal = face.planeAxis === 'x';
        const bay: BuildingNameBay = [
          u - (xNormal ? host.mass.z : host.mass.x), y - (host.mass.y0 + host.mass.height * 0.5),
          halfWidth * (xNormal ? 1 : -1), halfHeight * face.outward,
        ];
        const identity: BuildingIdentity = {
          hostMassIndex: host.index, hostLayer: (host.mass.layer ?? 0) as 0 | 1,
          buildingId: face.buildingId, faceId: face.id, face, owner: face.owner,
          faceSelector: xNormal ? face.outward > 0 ? 0 : 1 : face.outward > 0 ? 2 : 3,
          word, font, wallRect: { u0: u - halfWidth, u1: u + halfWidth, y0: y - halfHeight, y1: y + halfHeight },
          bay, worldPose: poseFor(host, face, u, y), reliefDepthM: SKYRIVER_BUILDING_NAME_RELIEF_M,
          widthM: width, heightM: height, strokeM: STYLES[font].stroke * scale,
          faceColor: linear(STYLES[font].face), sideColor: linear(STYLES[font].side), glowColor: linear(STYLES[font].light, 0.8),
        };
        if (buildingIdentityConflictsWithAds(identity, ads) || conflictsWithTerraces(identity, reservations)) continue;
        if (buildingIdentityConflictsWithSolids(identity, nearby)) continue;
        const neighbours: BuildingIdentityAds = {
          centres: result.flatMap(row => [...row.worldPose.position]),
          normals: result.flatMap(row => [row.worldPose.normal[0], row.worldPose.normal[2]]),
          sizes: result.flatMap(row => [Math.abs(row.bay[2]) * 2, Math.abs(row.bay[3]) * 2]),
        };
        if (buildingIdentityConflictsWithAds(identity, result.length ? neighbours : EMPTY_ADS)) continue;
        accepted = identity;
        break;
      }
      if (accepted) break;
    }
    if (accepted) {
      result.push(Object.freeze(accepted));
      usedBuildings.add(face.buildingId);
      usedMasses.add(host.index);
    }
  }
  return Object.freeze(result);
}

/** Builds one opaque name suffix. Only outward front caps emit light. */
export function buildBuildingIdentityGeometry(identities: readonly BuildingIdentity[]): THREE.BufferGeometry {
  const positions: number[] = [], normals: number[] = [], colors: number[] = [], glows: number[] = [], strokes: number[] = [];
  for (const identity of identities) {
    const geometry = textGeometry(identity.word, identity.font);
    geometry.computeBoundingBox();
    const bounds = geometry.boundingBox!, size = bounds.getSize(new THREE.Vector3());
    const xyScale = identity.widthM / size.x, zScale = identity.reliefDepthM / size.z;
    const sourcePositions = geometry.getAttribute('position'), sourceNormals = geometry.getAttribute('normal');
    const frontCaps = new Uint8Array(sourcePositions.count);
    for (const group of geometry.groups) if (group.materialIndex === 0) frontCaps.fill(1, group.start, group.start + group.count);
    const { right, up, normal, position } = identity.worldPose;
    for (let index = 0; index < sourcePositions.count; index += 1) {
      // Stock font contours can produce zero-area bevel triangles. They have no surface normal.
      if (index % 3 === 0) {
        const ax = sourcePositions.getX(index + 1) - sourcePositions.getX(index);
        const ay = sourcePositions.getY(index + 1) - sourcePositions.getY(index);
        const az = sourcePositions.getZ(index + 1) - sourcePositions.getZ(index);
        const bx = sourcePositions.getX(index + 2) - sourcePositions.getX(index);
        const by = sourcePositions.getY(index + 2) - sourcePositions.getY(index);
        const bz = sourcePositions.getZ(index + 2) - sourcePositions.getZ(index);
        if (Math.hypot(ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx) <= 1e-12) {
          index += 2;
          continue;
        }
      }
      const x = (sourcePositions.getX(index) - (bounds.min.x + bounds.max.x) * 0.5) * xyScale;
      const y = (sourcePositions.getY(index) - (bounds.min.y + bounds.max.y) * 0.5) * xyScale;
      const z = (sourcePositions.getZ(index) - bounds.min.z) * zScale;
      const nx = sourceNormals.getX(index) / xyScale, ny = sourceNormals.getY(index) / xyScale, nz = sourceNormals.getZ(index) / zScale;
      const length = Math.hypot(nx, ny, nz);
      for (let axis = 0; axis < 3; axis += 1) {
        positions.push(position[axis]! + right[axis]! * x + up[axis]! * y + normal[axis]! * z);
        normals.push((right[axis]! * nx + up[axis]! * ny + normal[axis]! * nz) / length);
      }
      const front = frontCaps[index] === 1 && sourceNormals.getZ(index) > 0.9;
      colors.push(...(front ? identity.faceColor : identity.sideColor));
      glows.push(...(front ? identity.glowColor : [0, 0, 0]));
      strokes.push(identity.strokeM);
    }
    geometry.dispose();
  }
  const count = strokes.length;
  const result = new THREE.BufferGeometry();
  result.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  result.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  result.setAttribute('aDetailLocal', new THREE.Float32BufferAttribute(new Float32Array(count * 3), 3));
  result.setAttribute('aDetailKind', new THREE.Float32BufferAttribute(new Float32Array(count).fill(1), 1));
  result.setAttribute('aDetailSlot', new THREE.Float32BufferAttribute(new Float32Array(count).fill(-1), 1));
  result.setAttribute('aDetailLens', new THREE.Float32BufferAttribute(new Float32Array(count), 1));
  result.setAttribute('aDetailColor', new THREE.Float32BufferAttribute(colors, 3));
  result.setAttribute('aDetailGlow', new THREE.Float32BufferAttribute(glows, 3));
  result.setAttribute('aDetailStroke', new THREE.Float32BufferAttribute(strokes, 1));
  result.computeBoundingBox();
  return result;
}
