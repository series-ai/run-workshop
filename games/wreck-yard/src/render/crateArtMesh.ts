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

const FACE_DIRS: readonly FaceDirection[] = [
  { axis: 0, side: -1 },
  { axis: 0, side: 1 },
  { axis: 1, side: -1 },
  { axis: 1, side: 1 },
  { axis: 2, side: -1 },
  { axis: 2, side: 1 },
];

const CORNERS_POS: readonly (readonly [number, number])[] = [[0, 0], [1, 0], [1, 1], [0, 1]];
const CORNERS_NEG: readonly (readonly [number, number])[] = [[0, 0], [0, 1], [1, 1], [1, 0]];

/**
 * Builds the mesh of a smashed crate's piece from its voxels. Each exposed voxel
 * face is a quad. A face on the outside of the crate shows the crate art at that
 * place; any other face shows plain wood, darker. Positions are body-local: the
 * body origin is the center of the voxel grid, as the physics collider uses.
 */
export function crateArtGeometry(dims: VoxelDims, voxels: Uint8Array, origin: readonly [number, number, number], voxelSize: number, cells: CrateArtCells): THREE.BufferGeometry {
  const dx = dims.x;
  const dy = dims.y;
  const dz = dims.z;
  const layer = dx * dy;
  const halfX = dx * 0.5;
  const halfY = dy * 0.5;
  const halfZ = dz * 0.5;
  const ox = origin[0]!;
  const oy = origin[1]!;
  const oz = origin[2]!;
  const invCrateCells = 1 / CRATE_CELLS;

  const [inU0, inU1] = cells.inside;
  const inDu = inU1 - inU0;
  const [v0, v1] = cells.v;
  const dv = v1 - v0;
  const outU0 = new Float64Array(6);
  const outDu = new Float64Array(6);
  for (let f = 0; f < 6; f += 1) {
    const range = cells.outside(FACE_DIRS[f]!);
    outU0[f] = range[0];
    outDu[f] = range[1] - range[0];
  }

  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const colors: number[] = [];
  const heats: number[] = [];
  const voxelPositions: number[] = [];
  const indices: number[] = [];
  let vertCount = 0;

  for (let z = 0; z < dz; z += 1) {
    const zOffset = z * layer;
    for (let y = 0; y < dy; y += 1) {
      const rowOffset = zOffset + y * dx;
      for (let x = 0; x < dx; x += 1) {
        const material = voxels[rowOffset + x]!;
        if (material === 0) continue;
        const heat = material === SCORCH_MATERIAL ? 1 : material === BURNT_MATERIAL ? 2 : 0;

        for (let f = 0; f < 6; f += 1) {
          const axis = (f >> 1) as 0 | 1 | 2;
          const side = (f & 1) === 0 ? -1 : 1;
          const nx = axis === 0 ? side : 0;
          const ny = axis === 1 ? side : 0;
          const nz = axis === 2 ? side : 0;
          const tx = x + nx;
          const ty = y + ny;
          const tz = z + nz;
          if (tx >= 0 && ty >= 0 && tz >= 0 && tx < dx && ty < dy && tz < dz && voxels[tx + ty * dx + tz * layer] !== 0) {
            continue;
          }
          // Outside the crate when the next cell in this direction is past the crate's side.
          const crateNext = (axis === 0 ? ox + tx : axis === 1 ? oy + ty : oz + tz);
          const outside = crateNext < 0 || crateNext >= CRATE_CELLS;
          const uBase = outside ? outU0[f]! : inU0;
          const uSpan = outside ? outDu[f]! : inDu;
          const shade = outside ? 1 : INSIDE_SHADE;
          const corners = side > 0 ? CORNERS_POS : CORNERS_NEG;
          const base = vertCount;
          const faceShift = side > 0 ? 1 : 0;

          for (let c = 0; c < 4; c += 1) {
            const corner = corners[c]!;
            const cb = corner[0];
            const cc = corner[1];
            let cx: number;
            let cy: number;
            let cz: number;
            if (axis === 0) {
              cx = x + faceShift;
              cy = y + cb;
              cz = z + cc;
            } else if (axis === 1) {
              cx = x + cc;
              cy = y + faceShift;
              cz = z + cb;
            } else {
              cx = x + cb;
              cy = y + cc;
              cz = z + faceShift;
            }
            positions.push((cx - halfX) * voxelSize, (cy - halfY) * voxelSize, (cz - halfZ) * voxelSize);
            normals.push(nx, ny, nz);
            const px = (ox + cx) * invCrateCells - 0.5;
            const py = (oy + cy) * invCrateCells - 0.5;
            const pz = (oz + cz) * invCrateCells - 0.5;
            let u: number;
            let v: number;
            if (axis === 0) {
              u = 0.5 - side * pz;
              v = 0.5 + py;
            } else if (axis === 1) {
              u = 0.5 + px;
              v = 0.5 - side * pz;
            } else {
              u = 0.5 + side * px;
              v = 0.5 + py;
            }
            uvs.push(uBase + uSpan * u, v0 + dv * v);
            colors.push(shade, shade, shade);
            heats.push(heat);
            voxelPositions.push(x, y, z);
          }
          indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
          vertCount += 4;
        }
      }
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
