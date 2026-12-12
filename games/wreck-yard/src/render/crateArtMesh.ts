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

/** Mask values for slice greedy meshing. Scorched cells stay unmerged (unit quads) to preserve exact aVoxelPos. */
const MASK_EMPTY = 0;
const MASK_NORMAL = 1;
const MASK_BURNT = 2;
const MASK_SCORCH = 3;

/**
 * Builds a greedy-meshed BufferGeometry for a smashed crate piece from its voxels.
 * Contiguous coplanar exposed faces of equal direction, depth, inside/outside class,
 * and heat class (normal or burnt) merge into maximal rectangles while preserving exact
 * crate-art UVs and interior shading. Scorched faces (aHeat = 1) remain unit quads so
 * the heat shader's per-voxel distance calculation stays exact.
 *
 * When `tint` is supplied, its linear RGB is baked directly into vertex colors so cold
 * pieces can share one neutral material without double tinting.
 */
export function crateArtGeometry(
  dims: VoxelDims,
  voxels: Uint8Array,
  origin: readonly [number, number, number],
  voxelSize: number,
  cells: CrateArtCells,
  tint?: THREE.Color,
): THREE.BufferGeometry {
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

  const tintR = tint ? tint.r : 1;
  const tintG = tint ? tint.g : 1;
  const tintB = tint ? tint.b : 1;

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

  const maxSliceArea = Math.max(dx * dy, dy * dz, dz * dx);
  const mask = new Uint8Array(maxSliceArea);

  const emitQuad = (
    axis: 0 | 1 | 2,
    side: -1 | 1,
    d: number,
    b0: number,
    c0: number,
    w: number,
    h: number,
    nx: number,
    ny: number,
    nz: number,
    uBase: number,
    uSpan: number,
    colorR: number,
    colorG: number,
    colorB: number,
    heat: number,
    vx: number,
    vy: number,
    vz: number,
  ): void => {
    const corners = side > 0 ? CORNERS_POS : CORNERS_NEG;
    const faceShift = side > 0 ? 1 : 0;
    const base = vertCount;

    for (let cornerIndex = 0; cornerIndex < 4; cornerIndex += 1) {
      const corner = corners[cornerIndex]!;
      const cb = b0 + corner[0] * w;
      const cc = c0 + corner[1] * h;
      let cx: number;
      let cy: number;
      let cz: number;
      if (axis === 0) {
        cx = d + faceShift;
        cy = cb;
        cz = cc;
      } else if (axis === 1) {
        cx = cc;
        cy = d + faceShift;
        cz = cb;
      } else {
        cx = cb;
        cy = cc;
        cz = d + faceShift;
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
      colors.push(colorR, colorG, colorB);
      heats.push(heat);
      voxelPositions.push(vx, vy, vz);
    }
    indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
    vertCount += 4;
  };

  for (let f = 0; f < 6; f += 1) {
    const axis = (f >> 1) as 0 | 1 | 2;
    const side = ((f & 1) === 0 ? -1 : 1) as -1 | 1;
    const nx = axis === 0 ? side : 0;
    const ny = axis === 1 ? side : 0;
    const nz = axis === 2 ? side : 0;

    // Tangent axis mapping matches the corner layout in emitQuad:
    // axis 0 (x): b = y (dy), c = z (dz)
    // axis 1 (y): b = z (dz), c = x (dx)
    // axis 2 (z): b = x (dx), c = y (dy)
    const dimD = axis === 0 ? dx : axis === 1 ? dy : dz;
    const dimB = axis === 0 ? dy : axis === 1 ? dz : dx;
    const dimC = axis === 0 ? dz : axis === 1 ? dx : dy;
    const originD = axis === 0 ? ox : axis === 1 ? oy : oz;

    for (let d = 0; d < dimD; d += 1) {
      const crateNext = originD + d + side;
      const outside = crateNext < 0 || crateNext >= CRATE_CELLS;
      const uBase = outside ? outU0[f]! : inU0;
      const uSpan = outside ? outDu[f]! : inDu;
      const shade = outside ? 1 : INSIDE_SHADE;
      const colorR = shade * tintR;
      const colorG = shade * tintG;
      const colorB = shade * tintB;

      let anyExposed = false;
      for (let c = 0; c < dimC; c += 1) {
        const rowBase = c * dimB;
        for (let b = 0; b < dimB; b += 1) {
          let x: number;
          let y: number;
          let z: number;
          if (axis === 0) {
            x = d; y = b; z = c;
          } else if (axis === 1) {
            x = c; y = d; z = b;
          } else {
            x = b; y = c; z = d;
          }
          const material = voxels[x + y * dx + z * layer]!;
          if (material === 0) {
            mask[rowBase + b] = MASK_EMPTY;
            continue;
          }
          const tx = x + nx;
          const ty = y + ny;
          const tz = z + nz;
          if (tx >= 0 && ty >= 0 && tz >= 0 && tx < dx && ty < dy && tz < dz && voxels[tx + ty * dx + tz * layer] !== 0) {
            mask[rowBase + b] = MASK_EMPTY;
            continue;
          }
          mask[rowBase + b] = material === SCORCH_MATERIAL ? MASK_SCORCH : material === BURNT_MATERIAL ? MASK_BURNT : MASK_NORMAL;
          anyExposed = true;
        }
      }
      if (!anyExposed) continue;

      for (let c = 0; c < dimC; c += 1) {
        const rowBase = c * dimB;
        for (let b = 0; b < dimB; b += 1) {
          const cellMask = mask[rowBase + b]!;
          if (cellMask === MASK_EMPTY) continue;

          let w = 1;
          let h = 1;
          if (cellMask !== MASK_SCORCH) {
            while (b + w < dimB && mask[rowBase + b + w] === cellMask) w += 1;
            let grow = true;
            while (c + h < dimC && grow) {
              const nextRow = (c + h) * dimB;
              for (let k = 0; k < w; k += 1) {
                if (mask[nextRow + b + k] !== cellMask) {
                  grow = false;
                  break;
                }
              }
              if (grow) h += 1;
            }
          }

          for (let dc = 0; dc < h; dc += 1) {
            const clearRow = (c + dc) * dimB;
            for (let db = 0; db < w; db += 1) mask[clearRow + b + db] = MASK_EMPTY;
          }

          let vx: number;
          let vy: number;
          let vz: number;
          if (axis === 0) {
            vx = d; vy = b; vz = c;
          } else if (axis === 1) {
            vx = c; vy = d; vz = b;
          } else {
            vx = b; vy = c; vz = d;
          }
          const heat = cellMask === MASK_SCORCH ? 1 : cellMask === MASK_BURNT ? 2 : 0;
          emitQuad(axis, side, d, b, c, w, h, nx, ny, nz, uBase, uSpan, colorR, colorG, colorB, heat, vx, vy, vz);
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
