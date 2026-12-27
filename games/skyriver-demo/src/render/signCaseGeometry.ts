import { BufferGeometry, Float32BufferAttribute, PlaneGeometry } from 'three';
import { createAffineBox, readAffineBox } from '../world/affine';
import { affineBoxClosest, createAffineClosest } from '../world/affineContact';
import type { SkyriverSolidComponent } from '../world/solidQuery';

const signCaseBox = createAffineBox();
const signCaseClosest = createAffineClosest();
const signCaseCorners = new Float64Array(24);

/** One convex contact envelope must cover the full case, including its corners. */
export function signCaseProtected(
  solids: readonly SkyriverSolidComponent[], x: number, y: number, z: number,
  nx: number, nz: number, width: number, height: number,
): boolean {
  const length = Math.hypot(nx, nz);
  nx /= length;
  nz /= length;
  let minX = Infinity, maxX = -Infinity;
  let minY = Infinity, maxY = -Infinity;
  let minZ = Infinity, maxZ = -Infinity;
  let ci = 0;
  for (let sxi = 0; sxi < 2; sxi += 1) {
    const sx = sxi === 0 ? -0.5 : 0.5;
    for (let syi = 0; syi < 2; syi += 1) {
      const sy = syi === 0 ? -0.5 : 0.5;
      for (let di = 0; di < 2; di += 1) {
        const depth = di === 0 ? -0.2 : 0.2;
        const cx = x - nz * width * sx + nx * depth;
        const cy = y + height * sy;
        const cz = z + nx * width * sx + nz * depth;
        signCaseCorners[ci] = cx;
        signCaseCorners[ci + 1] = cy;
        signCaseCorners[ci + 2] = cz;
        ci += 3;
        if (cx < minX) minX = cx;
        if (cx > maxX) maxX = cx;
        if (cy < minY) minY = cy;
        if (cy > maxY) maxY = cy;
        if (cz < minZ) minZ = cz;
        if (cz > maxZ) maxZ = cz;
      }
    }
  }
  for (let i = 0; i < solids.length; i += 1) {
    const solid = solids[i]!;
    if (minX < solid.minX - 7.9 || maxX > solid.maxX + 7.9
      || minY < solid.minY - 7.9 || maxY > solid.maxY + 7.9
      || minZ < solid.minZ - 7.9 || maxZ > solid.maxZ + 7.9) continue;
    readAffineBox(solid.matrix, 0, signCaseBox);
    let allInside = true;
    for (let k = 0; k < 24; k += 3) {
      affineBoxClosest(signCaseBox, signCaseCorners[k]!, signCaseCorners[k + 1]!, signCaseCorners[k + 2]!, signCaseClosest);
      if (!(signCaseClosest.depth > 0 || signCaseClosest.distance <= 7.9)) {
        allInside = false;
        break;
      }
    }
    if (allInside) return true;
  }
  return false;
}

/** The case stays inside the existing board width, height, and 0.4 m depth. */
export function createSignCaseGeometry(): BufferGeometry {
  const face = new PlaneGeometry(1, 1);
  const positions = Array.from(face.getAttribute('position').array);
  const uvs = Array.from(face.getAttribute('uv').array);
  const normals = new Array<number>(12).fill(0);
  const indices = Array.from(face.index!.array);
  const quad = (points: readonly (readonly [number, number, number])[], shade: number): void => {
    const first = positions.length / 3;
    for (const point of points) {
      positions.push(...point);
      uvs.push(point[0] + 0.5, point[1] + 0.5);
      normals.push(shade, 0, 0);
    }
    indices.push(first, first + 1, first + 2, first, first + 2, first + 3);
  };
  const outer = 0.5;
  const inner = 0.482;
  const front = 0.18;
  for (const z of [-front, front]) {
    quad([[-outer, -outer, z], [outer, -outer, z], [inner, -inner, z], [-inner, -inner, z]], 0.85);
    quad([[outer, -outer, z], [outer, outer, z], [inner, inner, z], [inner, -inner, z]], 0.85);
    quad([[outer, outer, z], [-outer, outer, z], [-inner, inner, z], [inner, inner, z]], 0.85);
    quad([[-outer, outer, z], [-outer, -outer, z], [-inner, -inner, z], [-inner, inner, z]], 0.85);
  }
  quad([[-outer, -outer, -front], [outer, -outer, -front], [outer, -outer, front], [-outer, -outer, front]], 0.55);
  quad([[outer, -outer, -front], [outer, outer, -front], [outer, outer, front], [outer, -outer, front]], 0.70);
  quad([[outer, outer, -front], [-outer, outer, -front], [-outer, outer, front], [outer, outer, front]], 1.0);
  quad([[-outer, outer, -front], [-outer, -outer, -front], [-outer, -outer, front], [-outer, outer, front]], 0.70);
  const geometry = new BufferGeometry();
  geometry.setIndex(indices);
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new Float32BufferAttribute(uvs, 2));
  geometry.setAttribute('aCaseSurface', new Float32BufferAttribute(normals, 3));
  face.dispose();
  return geometry;
}
