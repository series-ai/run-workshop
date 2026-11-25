import * as THREE from 'three';
import type { VoxelDims } from 'voxel-kit';
import { BURNT_MATERIAL, SCORCH_MATERIAL } from '../sim/constants';

/** Voxels along each side of a whole crate. */
export const CRATE_CELLS = 12;

/** The direction of one voxel face: an axis (0 x, 1 y, 2 z) and a side. */
export interface FaceDirection { readonly axis: 0 | 1 | 2; readonly side: -1 | 1 }

/**
 * The texture coordinates (0 to 1 on the face) that three.js BoxGeometry gives a
 * point on a crate face. `p` is the point relative to the crate center, in units
 * of the crate size, so each coordinate is in [-0.5, 0.5]. A piece uses the same
 * map, so its art lines up with the art of the whole crate.
 */
export function boxFaceUv({ axis, side }: FaceDirection, p: readonly [number, number, number]): [number, number] {
  const [x, y, z] = p;
  if (axis === 0) return [0.5 - side * z, 0.5 + y];
  if (axis === 1) return [0.5 + x, 0.5 - side * z];
  return [0.5 + side * x, 0.5 + y];
}

export interface CrateArtCells {
  /** Atlas U range of the art on a face of the crate in this direction. */
  readonly outside: (face: FaceDirection) => readonly [number, number];
  /** Atlas U range of the plain wood inside the crate and on broken edges. */
  readonly inside: readonly [number, number];
  /** Atlas V range of every cell. */
  readonly v: readonly [number, number];
}

/** Brightness of an inside or broken face: bare wood in the shade of the crate. */
export const INSIDE_SHADE = 0.62;

/**
 * Builds the mesh of a smashed crate's piece from its voxels. Each exposed voxel
 * face is a quad. A face on the outside of the crate shows the crate art at that
 * place; any other face shows plain wood, darker. Positions are body-local: the
 * body origin is the center of the voxel grid, as the physics collider uses.
 */
export function crateArtGeometry(dims: VoxelDims, voxels: Uint8Array, origin: readonly [number, number, number], voxelSize: number, cells: CrateArtCells): THREE.BufferGeometry {
  const size = [dims.x, dims.y, dims.z] as const;
  const filled = (x: number, y: number, z: number) =>
    x >= 0 && y >= 0 && z >= 0 && x < dims.x && y < dims.y && z < dims.z && voxels[x + y * dims.x + z * dims.x * dims.y] !== 0;
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const colors: number[] = [];
  const heats: number[] = [];
  const voxelPositions: number[] = [];
  const indices: number[] = [];
  const cell = [0, 0, 0];
  for (let z = 0; z < dims.z; z++) for (let y = 0; y < dims.y; y++) for (let x = 0; x < dims.x; x++) {
    const material = voxels[x + y * dims.x + z * dims.x * dims.y]!;
    if (material === 0) continue;
    const heat = material === SCORCH_MATERIAL ? 1 : material === BURNT_MATERIAL ? 2 : 0;
    const local = [x, y, z] as const;
    for (const axis of [0, 1, 2] as const) for (const side of [-1, 1] as const) {
      const step = [0, 0, 0];
      step[axis] = side;
      if (filled(x + step[0]!, y + step[1]!, z + step[2]!)) continue;
      // Outside the crate when the next cell in this direction is past the crate's side.
      const crateNext = origin[axis] + local[axis] + side;
      const outside = crateNext < 0 || crateNext >= CRATE_CELLS;
      const face: FaceDirection = { axis, side };
      const [u0, u1] = outside ? cells.outside(face) : cells.inside;
      const [v0, v1] = cells.v;
      const shade = outside ? 1 : INSIDE_SHADE;
      // Quad corners: b and c are the two other axes, in the order that gives an outward normal.
      const b = ((axis + 1) % 3) as 0 | 1 | 2;
      const c = ((axis + 2) % 3) as 0 | 1 | 2;
      const corners = side > 0 ? [[0, 0], [1, 0], [1, 1], [0, 1]] : [[0, 0], [0, 1], [1, 1], [1, 0]];
      const base = positions.length / 3;
      for (const [cb, cc] of corners) {
        cell[axis] = local[axis] + (side > 0 ? 1 : 0);
        cell[b] = local[b] + cb!;
        cell[c] = local[c] + cc!;
        positions.push(...[0, 1, 2].map((k) => (cell[k]! - size[k]! / 2) * voxelSize));
        normals.push(...step);
        const p = [0, 1, 2].map((k) => (origin[k]! + cell[k]!) / CRATE_CELLS - 0.5) as [number, number, number];
        const [u, v] = boxFaceUv(face, p);
        uvs.push(u0 + (u1 - u0) * u, v0 + (v1 - v0) * v);
        colors.push(shade, shade, shade);
        heats.push(heat);
        voxelPositions.push(x, y, z);
      }
      indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setAttribute('aHeat', new THREE.Float32BufferAttribute(heats, 1));
  geometry.setAttribute('aVoxelPos', new THREE.Float32BufferAttribute(voxelPositions, 3));
  geometry.setIndex(indices);
  geometry.computeBoundingSphere();
  return geometry;
}
