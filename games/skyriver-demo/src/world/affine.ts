/**
 * @file affine.ts — the one packer and the one exact reader for every uploaded physical instance.
 *
 * Plan anchors (.plans/open-city.html): D8 "each component carries its exact Float32 uploaded affine
 * Matrix4", and the numeric boundary rule "explicit analytic packed matrices must use the pinned
 * math; avoid THREE.Quaternion native trig differences in physical upload".
 *
 * Every drawn city component — tower mass, trim, sign mount — is a unit box scaled on its own axes
 * and turned about world up by one heading. That is a closed analytic form, so the matrix is written
 * directly from `cos`/`sin` of the heading instead of being composed through a quaternion: a
 * quaternion goes through a half-angle sine, a renormalisation and a 3x3 reconstruction, and those
 * three extra roundings are the kind of difference a physical digest must not depend on.
 *
 * Column-major, matching three.js `Matrix4.elements` and `InstancedMesh.instanceMatrix`:
 *
 *   | c*sx   0    s*sz   x |
 *   |   0   sy      0    y |
 *   | -s*sx  0    c*sz   z |
 *   |   0    0      0    1 |
 *
 * WHY THE READER DOES NOT RECOVER A YAW
 * -------------------------------------
 * The values are rounded to Float32, because Float32 is what the instance buffer holds. Each column
 * rounds independently, so `c*sx` and `c*sz` no longer come from one exact cosine and the two
 * horizontal columns are no longer exactly perpendicular. Recovering a single "ideal" yaw from the
 * first column and taking only a length from the third therefore describes a box that is not the one
 * drawn — measured on real rotated long parts the two differ by well over 1e-5 m at the corners,
 * which is larger than the clearance tolerance the contact invariant is held to.
 *
 * So the reader builds the *uploaded parallelepiped*: three independent half-column vectors, eight
 * exact corners, six exact outward face planes and twelve exact edges. Nothing here assumes the
 * columns are orthogonal, equal in length, or axis-aligned.
 */
import { skyMath } from './pinnedMath';

/** Floats per packed matrix. */
export const AFFINE_STRIDE = 16;

/**
 * Writes one affine instance matrix at `offset` floats into `out`.
 *
 * `headingRad` turns the box about world up. Scales are full extents, metres, matching the unit-box
 * geometry the city's instanced meshes draw.
 */
export function packAffineY(
  out: Float32Array,
  offset: number,
  x: number,
  y: number,
  z: number,
  sx: number,
  sy: number,
  sz: number,
  headingRad: number,
): void {
  const c = skyMath.cos(headingRad);
  const s = skyMath.sin(headingRad);
  out[offset] = Math.fround(c * sx);
  out[offset + 1] = 0;
  out[offset + 2] = Math.fround(-s * sx);
  out[offset + 3] = 0;
  out[offset + 4] = 0;
  out[offset + 5] = Math.fround(sy);
  out[offset + 6] = 0;
  out[offset + 7] = 0;
  out[offset + 8] = Math.fround(s * sz);
  out[offset + 9] = 0;
  out[offset + 10] = Math.fround(c * sz);
  out[offset + 11] = 0;
  out[offset + 12] = Math.fround(x);
  out[offset + 13] = Math.fround(y);
  out[offset + 14] = Math.fround(z);
  out[offset + 15] = 1;
}

/**
 * The eight corners of the uploaded box, in world metres.
 *
 * Written in the same term order three.js `Vector3.applyMatrix4` uses
 * (`e[0]*x + e[4]*y + e[8]*z + e[12]`), including the terms that are exactly zero, so an independent
 * reader transforming the same matrix gets the same bits rather than a value that agrees to a
 * tolerance. Corner k packs its signs as bit 2 = x, bit 1 = y, bit 0 = z.
 */
export function affineBoxCorners(matrix: ArrayLike<number>, offset: number, out: Float64Array): void {
  const e0 = matrix[offset]!;
  const e1 = matrix[offset + 1]!;
  const e2 = matrix[offset + 2]!;
  const e4 = matrix[offset + 4]!;
  const e5 = matrix[offset + 5]!;
  const e6 = matrix[offset + 6]!;
  const e8 = matrix[offset + 8]!;
  const e9 = matrix[offset + 9]!;
  const e10 = matrix[offset + 10]!;
  const e12 = matrix[offset + 12]!;
  const e13 = matrix[offset + 13]!;
  const e14 = matrix[offset + 14]!;
  for (let corner = 0; corner < 8; corner += 1) {
    const x = (corner & 4) === 0 ? -0.5 : 0.5;
    const y = (corner & 2) === 0 ? -0.5 : 0.5;
    const z = (corner & 1) === 0 ? -0.5 : 0.5;
    out[corner * 3] = e0 * x + e4 * y + e8 * z + e12;
    out[corner * 3 + 1] = e1 * x + e5 * y + e9 * z + e13;
    out[corner * 3 + 2] = e2 * x + e6 * y + e10 * z + e14;
  }
}

/**
 * The uploaded box as the exact convex solid the narrow phase collides with.
 *
 * All fields are derived from the Float32 matrix alone; none of them assumes a shape the matrix does
 * not actually have.
 */
export interface AffineBox {
  cx: number;
  cy: number;
  cz: number;
  /** Half of column 0, 1 and 2. Independent vectors: not normalised, not mutually perpendicular. */
  ux: number; uy: number; uz: number;
  vx: number; vy: number; vz: number;
  wx: number; wy: number; wz: number;
  /** The eight corners, 3 floats each, in `affineBoxCorners` order. */
  readonly corners: Float64Array;
  /** Six outward unit face normals, 3 floats each. Face f: axis f >> 1, sign (f & 1) ? +1 : -1. */
  readonly normals: Float64Array;
  /** Plane offsets: a point p is on face f when normals[f] . p === offsets[f]. */
  readonly offsets: Float64Array;
  /** Gram matrix of the three half-axes, for the exact in-face coordinate solve. */
  readonly gram: Float64Array;
  /** Bounding-sphere radius about the centre: the broad phase's conservative reach. */
  reach: number;
}

export function createAffineBox(): AffineBox {
  return {
    cx: 0, cy: 0, cz: 0,
    ux: 0, uy: 0, uz: 0,
    vx: 0, vy: 0, vz: 0,
    wx: 0, wy: 0, wz: 0,
    corners: new Float64Array(24),
    normals: new Float64Array(18),
    offsets: new Float64Array(6),
    gram: new Float64Array(9),
    reach: 0,
  };
}

/** The twelve edges, as pairs of corner indices. Shared constant: the edge order is a tie order. */
export const AFFINE_EDGES: readonly (readonly [number, number])[] = Object.freeze([
  [0, 1], [2, 3], [4, 5], [6, 7],
  [0, 2], [1, 3], [4, 6], [5, 7],
  [0, 4], [1, 5], [2, 6], [3, 7],
].map((pair) => Object.freeze(pair as [number, number])));

/**
 * Reads the uploaded matrix into its exact solid form.
 *
 * A column of zero length is a broken invariant, not a shape to approximate, so it fails loudly.
 */
export function readAffineBox(matrix: ArrayLike<number>, offset: number, out: AffineBox): AffineBox {
  const ux = matrix[offset]! * 0.5;
  const uy = matrix[offset + 1]! * 0.5;
  const uz = matrix[offset + 2]! * 0.5;
  const vx = matrix[offset + 4]! * 0.5;
  const vy = matrix[offset + 5]! * 0.5;
  const vz = matrix[offset + 6]! * 0.5;
  const wx = matrix[offset + 8]! * 0.5;
  const wy = matrix[offset + 9]! * 0.5;
  const wz = matrix[offset + 10]! * 0.5;
  out.cx = matrix[offset + 12]!;
  out.cy = matrix[offset + 13]!;
  out.cz = matrix[offset + 14]!;
  out.ux = ux; out.uy = uy; out.uz = uz;
  out.vx = vx; out.vy = vy; out.vz = vz;
  out.wx = wx; out.wy = wy; out.wz = wz;

  affineBoxCorners(matrix, offset, out.corners);

  const gram = out.gram;
  gram[0] = ux * ux + uy * uy + uz * uz;
  gram[1] = ux * vx + uy * vy + uz * vz;
  gram[2] = ux * wx + uy * wy + uz * wz;
  gram[3] = gram[1]!;
  gram[4] = vx * vx + vy * vy + vz * vz;
  gram[5] = vx * wx + vy * wy + vz * wz;
  gram[6] = gram[2]!;
  gram[7] = gram[5]!;
  gram[8] = wx * wx + wy * wy + wz * wz;
  if (!(gram[0]! > 0) || !(gram[4]! > 0) || !(gram[8]! > 0)) throw new Error('SKYRIVER_AFFINE_DEGENERATE');

  // Face normals: the cross product of the two in-plane half-axes, signed outward.
  writeFace(out, 0, vx, vy, vz, wx, wy, wz, ux, uy, uz);
  writeFace(out, 1, wx, wy, wz, ux, uy, uz, vx, vy, vz);
  writeFace(out, 2, ux, uy, uz, vx, vy, vz, wx, wy, wz);

  let reach = 0;
  for (let corner = 0; corner < 8; corner += 1) {
    const dx = out.corners[corner * 3]! - out.cx;
    const dy = out.corners[corner * 3 + 1]! - out.cy;
    const dz = out.corners[corner * 3 + 2]! - out.cz;
    const distance = Math.sqrt(dx * dx + dy * dy + dz * dz);
    if (distance > reach) reach = distance;
  }
  out.reach = reach;
  return out;
}

/** Writes the two opposite faces normal to `axis` (0 = u, 1 = v, 2 = w). */
function writeFace(
  out: AffineBox,
  axis: number,
  ax: number, ay: number, az: number,
  bx: number, by: number, bz: number,
  outwardX: number, outwardY: number, outwardZ: number,
): void {
  let nx = ay * bz - az * by;
  let ny = az * bx - ax * bz;
  let nz = ax * by - ay * bx;
  const length = Math.sqrt(nx * nx + ny * ny + nz * nz);
  if (!(length > 0)) throw new Error('SKYRIVER_AFFINE_DEGENERATE');
  nx /= length;
  ny /= length;
  nz /= length;
  // Point the normal along the remaining half-axis, so the +axis face faces outward.
  if (nx * outwardX + ny * outwardY + nz * outwardZ < 0) {
    nx = -nx;
    ny = -ny;
    nz = -nz;
  }
  const centreDot = nx * out.cx + ny * out.cy + nz * out.cz;
  const extent = nx * outwardX + ny * outwardY + nz * outwardZ;
  // Face 2*axis is the -axis side, 2*axis + 1 the +axis side.
  out.normals[axis * 6] = -nx;
  out.normals[axis * 6 + 1] = -ny;
  out.normals[axis * 6 + 2] = -nz;
  out.offsets[axis * 2] = -(centreDot - extent);
  out.normals[axis * 6 + 3] = nx;
  out.normals[axis * 6 + 4] = ny;
  out.normals[axis * 6 + 5] = nz;
  out.offsets[axis * 2 + 1] = centreDot + extent;
}
