import { BufferGeometry, Float32BufferAttribute, PlaneGeometry } from 'three';
import { createAffineBox, readAffineBox } from '../world/affine';
import { affineBoxClosest, createAffineClosest } from '../world/affineContact';
import type { SkyriverSolidComponent } from '../world/solidQuery';

/** One convex contact envelope must cover the full case, including its corners. */
export function signCaseProtected(
  solids: readonly SkyriverSolidComponent[], x: number, y: number, z: number,
  nx: number, nz: number, width: number, height: number,
): boolean {
  const length = Math.hypot(nx, nz);
  nx /= length;
  nz /= length;
  const corners: number[][] = [];
  for (const sx of [-0.5, 0.5]) for (const sy of [-0.5, 0.5]) for (const depth of [-0.2, 0.2]) {
    corners.push([x - nz * width * sx + nx * depth, y + height * sy, z + nx * width * sx + nz * depth]);
  }
  const box = createAffineBox();
  const closest = createAffineClosest();
  for (const solid of solids) {
    if (corners.some(p => p[0]! < solid.minX - 7.9 || p[0]! > solid.maxX + 7.9
      || p[1]! < solid.minY - 7.9 || p[1]! > solid.maxY + 7.9
      || p[2]! < solid.minZ - 7.9 || p[2]! > solid.maxZ + 7.9)) continue;
    readAffineBox(solid.matrix, 0, box);
    if (corners.every(p => {
      affineBoxClosest(box, p[0]!, p[1]!, p[2]!, closest);
      return closest.depth > 0 || closest.distance <= 7.9;
    })) return true;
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
