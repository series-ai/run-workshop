import * as THREE from 'three';
import { DETERMINISTIC_MATH_PROFILE, DETERMINISTIC_MATH_VERSION, installDeterministicMath, isDeterministicMathInstalled } from '@series-inc/rundot-syncplay/core/deterministic-math';
import { deriveCityMasses, deriveCityTrims, deriveCityAttachmentFamily, placeTrim, warpRigid } from '../../src/render/city';
import { deriveCityTerraceFamily } from '../../src/world/cityGeometry';
import { deriveUrbanMasses } from '../../src/world/urbanMasses';
import type { SkyriverCityLayout } from '../../src/world/layout';
import type { DrawnComponent } from './drawnMassOracle';

const realm: { Math: typeof Math } = { Math: Object.create(Math) };
const profile = 'default', version = 'fdlibm-sha256:370e4ae521e76a8c3177545c036e815423fe205ce714558cd5ff3f2bfc1b9fa1';
if (DETERMINISTIC_MATH_PROFILE !== profile || DETERMINISTIC_MATH_VERSION !== version) throw new Error('THREE_PLACEMENT_MATH_PROFILE');
installDeterministicMath({ target: realm, profile, version });
if (!isDeterministicMathInstalled({ target: realm, profile, version }) || realm.Math.sin === Math.sin || realm.Math.cos === Math.cos) throw new Error('THREE_PLACEMENT_MATH_NOT_ISOLATED');
Object.freeze(realm.Math);

const word = new DataView(new ArrayBuffer(4));
function bits(value: number): number { word.setFloat32(0, value, true); return word.getUint32(0, true); }
function ordered(value: number): number { const b = bits(value); return b & 0x80000000 ? 0x80000000 - (b & 0x7fffffff) : 0x80000000 + b; }
export interface ThreePlacementDifference {
  readonly sourceKind: 'tower' | 'trim'; readonly sourceIndex: number; readonly element: number;
  readonly actual: number; readonly expected: number; readonly actualBits: number; readonly expectedBits: number;
  readonly ulp: number; readonly heading: number;
}

/** Compose raw extents and source placement with Three.js. Read no authority transform. */
export function independentThreePlacement(layout: SkyriverCityLayout, uploaded: readonly DrawnComponent[]) {
  const masses = deriveCityMasses(layout), trims = deriveCityTrims(layout), urban = deriveUrbanMasses(layout.seed);
  const attachmentFamily = deriveCityAttachmentFamily(layout), terraces = deriveCityTerraceFamily(layout);
  const matrix = new THREE.Matrix4(), translation = new THREE.Matrix4(), rotation = new THREE.Matrix4(), scaling = new THREE.Matrix4();
  const position = new THREE.Vector3(), scale = new THREE.Vector3();
  const warp = { x: 0, z: 0, heading: 0 }, placed = { x: 0, z: 0, heading: 0, length: 0 };
  const differences: ThreePlacementDifference[] = [], signedZeros: ThreePlacementDifference[] = [], urbanSignedZeros: ThreePlacementDifference[] = [];
  const sourceIds = new Set<string>();
  let towers = 0, urbanTowers = 0, trimCount = 0, attachmentCount = 0, terraceCount = 0, spanAlong = 0, spanAcross = 0, pivotedTowers = 0;
  for (const row of uploaded) {
    const key = `${row.sourceKind}:${row.sourceIndex}`;
    if (sourceIds.has(key)) throw new Error(`THREE_PLACEMENT_DUPLICATE:${key}`);
    sourceIds.add(key);
    let heading: number;
    if (row.sourceKind === 'tower' && row.sourceIndex >= masses.length) {
      // An urban row is a world-space box. It keeps its own x and z, and it has no canyon warp.
      // Its yaw is the only rotation, and its heading is that yaw.
      const box = urban[row.sourceIndex - masses.length];
      if (!box) throw new Error(`THREE_PLACEMENT_URBAN_MASS:${key}`);
      position.set(box.x, box.y0 + box.height * .5, box.z);
      scale.set(box.width, box.height, box.depth);
      heading = box.yawRad ?? 0; urbanTowers += 1;
    } else if (row.sourceKind === 'tower') {
      const mass = masses[row.sourceIndex]; if (!mass) throw new Error(`THREE_PLACEMENT_MASS:${key}`);
      const pivot = mass.yawAnchor ?? mass, yaw = mass.yawRad ?? 0;
      const dx = mass.x - pivot.x, dz = mass.z - pivot.z, c = realm.Math.cos(yaw), s = realm.Math.sin(yaw);
      warpRigid(pivot.x + c * dx + s * dz, pivot.z - s * dx + c * dz, mass.anchorV ?? mass.z, warp);
      position.set(warp.x, mass.y0 + mass.height * .5, warp.z);
      scale.set(mass.width, mass.height, mass.depth);
      heading = warp.heading + yaw; towers += 1;
      if (mass.yawAnchor) pivotedTowers += 1;
    } else if (row.sourceIndex >= terraces.sourceStart) {
      // Terrace parts follow the attachment parts. They are placed from their own family.
      const part = terraces.parts[row.sourceIndex - terraces.sourceStart];
      if (!part || part.sourceIndex !== row.sourceIndex) throw new Error(`THREE_PLACEMENT_TERRACE:${key}`);
      position.set(part.x, part.y, part.z);
      scale.set(part.sx, part.sy, part.sz);
      heading = part.headingRad;
      terraceCount += 1;
      trimCount += 1;
    } else if (row.sourceIndex >= attachmentFamily.sourceStart) {
      const part = attachmentFamily.parts[row.sourceIndex - attachmentFamily.sourceStart];
      if (!part || part.sourceIndex !== row.sourceIndex) throw new Error(`THREE_PLACEMENT_ATTACHMENT:${key}`);
      position.set(part.x, part.y, part.z);
      scale.set(part.sx, part.sy, part.sz);
      heading = part.headingRad;
      attachmentCount += 1;
      trimCount += 1;
    } else {
      const i = row.sourceIndex;
      if (i < 0 || i >= trims.count) throw new Error(`THREE_PLACEMENT_TRIM:${key}`);
      placeTrim(trims, i, placed);
      const along = placed.length > 0 && trims.sz[i]! >= trims.sx[i]!;
      const across = placed.length > 0 && trims.sx[i]! > trims.sz[i]!;
      position.set(placed.x, trims.cy[i]!, placed.z);
      scale.set(across ? placed.length : trims.sx[i]!, trims.sy[i]!, along ? placed.length : trims.sz[i]!);
      heading = placed.heading; trimCount += 1;
      if (along) spanAlong += 1; if (across) spanAcross += 1;
    }
    const c = realm.Math.cos(heading), s = realm.Math.sin(heading);
    translation.makeTranslation(position.x, position.y, position.z);
    rotation.set(c, 0, s, 0, 0, 1, 0, 0, -s, 0, c, 0, 0, 0, 0, 1);
    scaling.makeScale(scale.x, scale.y, scale.z);
    matrix.multiplyMatrices(translation, rotation).multiply(scaling);
    const expected = new Float32Array(matrix.elements);
    for (let element = 0; element < 16; element++) {
      const actual = row.matrix[element]!, target = expected[element]!;
      if (bits(actual) !== bits(target)) {
        const difference = { sourceKind: row.sourceKind, sourceIndex: row.sourceIndex, element, actual, expected: target,
          actualBits: bits(actual), expectedBits: bits(target), ulp: Math.abs(ordered(actual) - ordered(target)), heading };
        // An urban row is kept apart, so the avenue zero-sign count stays the avenue count.
        const urbanRow = row.sourceKind === 'tower' && row.sourceIndex >= masses.length;
        if (actual === 0 && target === 0) (urbanRow ? urbanSignedZeros : signedZeros).push(difference);
        else differences.push(difference);
      }
    }
  }
  if (towers !== masses.length || urbanTowers !== urban.length) throw new Error('THREE_PLACEMENT_FULL_TOWER_CENSUS');
  if (attachmentFamily.sourceStart !== trims.count || attachmentCount !== attachmentFamily.parts.length)
    throw new Error('THREE_PLACEMENT_FULL_ATTACHMENT_CENSUS');
  if (terraceCount !== terraces.parts.length || terraces.sourceStart !== attachmentFamily.sourceStart + attachmentFamily.parts.length)
    throw new Error('THREE_PLACEMENT_FULL_TERRACE_CENSUS');
  return { towers, urbanTowers, trims: trimCount, attachments: attachmentCount, terraces: terraceCount, rawTrims: trims.count, spanAlong, spanAcross, pivotedTowers, differences, signedZeros, urbanSignedZeros,
    maximumUlp: Math.max(0, ...differences.map(row => row.ulp)) };
}
