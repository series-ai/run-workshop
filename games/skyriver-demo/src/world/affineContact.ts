/**
 * @file affineContact.ts — exact sphere contact against an uploaded affine box.
 *
 * Plan anchors (.plans/open-city.html): D3 "swept sphere narrow phase for radius 14 against exact
 * component shapes; no false contact in diagonal air or openings; stable component/face tie order".
 *
 * The solid is the parallelepiped the instance matrix actually draws (world/affine.ts `AffineBox`):
 * three independent half-column vectors, read out of Float32 values that rounded separately. Nothing
 * here assumes those columns are perpendicular or equal in length, because after Float32 rounding
 * they are neither, and an approximation that assumed they were would miss the corner of a long
 * rotated part by more than the clearance tolerance.
 *
 * The region a sphere of radius r may not enter is the Minkowski sum of the box and the sphere: six
 * faces pushed out by r, twelve quarter-cylinders along the edges, eight octant spheres at the
 * corners. An inflated-slab test alone reports a contact wherever a sphere passes diagonally outside
 * a corner — the exact false contact "in diagonal air" that has to be avoided — so all three
 * families are solved and the earliest wins. Ties break on the feature index, which is fixed:
 *
 *   0..5   faces, as (axis * 2 + side): -u, +u, -v, +v, -w, +w
 *   6..17  edges, in AFFINE_EDGES order
 *   18..25 corners, in `affineBoxCorners` order
 */
import { AFFINE_EDGES, type AffineBox } from './affine';

export const AFFINE_FEATURE_FACE_BASE = 0;
export const AFFINE_FEATURE_EDGE_BASE = 6;
export const AFFINE_FEATURE_CORNER_BASE = 18;
export const AFFINE_FEATURE_COUNT = 26;
/** Reported when a sweep starts already inside the solid. */
export const AFFINE_FEATURE_INTERIOR = -1;

/** The four corners of each face, in face-index order, wound as a quad. */
const FACE_QUADS: readonly (readonly [number, number, number, number])[] = Object.freeze([
  [0, 1, 3, 2], [4, 5, 7, 6],
  [0, 1, 5, 4], [2, 3, 7, 6],
  [0, 2, 6, 4], [1, 3, 7, 5],
].map((quad) => Object.freeze(quad as [number, number, number, number])));

export interface AffineContactHit {
  /** Fraction of the swept segment, 0..1. 0 with `feature === AFFINE_FEATURE_INTERIOR` when inside. */
  t: number;
  feature: number;
  /** Unit outward normal of the contacted feature. */
  nx: number;
  ny: number;
  nz: number;
}

export function createAffineContactHit(): AffineContactHit {
  return { t: 1, feature: -2, nx: 0, ny: 0, nz: 0 };
}

export interface AffineClosest {
  distance: number;
  /** Unit direction from the surface toward the query point; the push-out direction. */
  nx: number;
  ny: number;
  nz: number;
  /** Non-negative depth inside the solid; 0 when outside. */
  depth: number;
  feature: number;
}

export function createAffineClosest(): AffineClosest {
  return { distance: 0, nx: 0, ny: 0, nz: 0, depth: 0, feature: -2 };
}

function halfAxis(box: AffineBox, axis: number, component: number): number {
  if (axis === 0) return component === 0 ? box.ux : component === 1 ? box.uy : box.uz;
  if (axis === 1) return component === 0 ? box.vx : component === 1 ? box.vy : box.vz;
  return component === 0 ? box.wx : component === 1 ? box.wy : box.wz;
}

/**
 * True when a point on face `face`'s plane lies inside the face rectangle.
 *
 * The two in-plane half-axes are not perpendicular, so the coordinates come from the exact 2x2 Gram
 * solve rather than from two dot products.
 */
function onFace(box: AffineBox, face: number, x: number, y: number, z: number): boolean {
  const axis = face >> 1;
  const sign = (face & 1) === 0 ? -1 : 1;
  const b = (axis + 1) % 3;
  const c = (axis + 2) % 3;
  const ox = box.cx + sign * halfAxis(box, axis, 0);
  const oy = box.cy + sign * halfAxis(box, axis, 1);
  const oz = box.cz + sign * halfAxis(box, axis, 2);
  const rx = x - ox;
  const ry = y - oy;
  const rz = z - oz;
  const bx = halfAxis(box, b, 0);
  const by = halfAxis(box, b, 1);
  const bz = halfAxis(box, b, 2);
  const cx = halfAxis(box, c, 0);
  const cy = halfAxis(box, c, 1);
  const cz = halfAxis(box, c, 2);
  const bb = box.gram[b * 3 + b]!;
  const bc = box.gram[b * 3 + c]!;
  const cc = box.gram[c * 3 + c]!;
  const determinant = bb * cc - bc * bc;
  if (!(determinant > 0)) return false;
  const rb = rx * bx + ry * by + rz * bz;
  const rc = rx * cx + ry * cy + rz * cz;
  const alpha = (rb * cc - rc * bc) / determinant;
  const beta = (rc * bb - rb * bc) / determinant;
  return alpha >= -1 && alpha <= 1 && beta >= -1 && beta <= 1;
}

/** Smaller root of a t^2 + b t + c = 0 in [0, limit], or -1 when there is none. */
function quadraticEntry(a: number, b: number, c: number, limit: number): number {
  if (!(a > 0)) return -1;
  const discriminant = b * b - 4 * a * c;
  if (discriminant < 0) return -1;
  const root = Math.sqrt(discriminant);
  const t = (-b - root) / (2 * a);
  if (t < 0 || t > limit) return -1;
  return t;
}

/**
 * Earliest contact of a sphere of `radius` swept from p along d, within [0, limit].
 *
 * Returns false when the motion stays clear of the solid. When the sphere already overlaps the solid
 * at t = 0 it returns true with `feature === AFFINE_FEATURE_INTERIOR` and the shallowest escape
 * normal, which is the deep-penetration case the caller resolves by pushing out rather than sliding.
 */
export function sweepSphereAffineBox(
  box: AffineBox,
  px: number, py: number, pz: number,
  dx: number, dy: number, dz: number,
  radius: number,
  limit: number,
  out: AffineContactHit,
): boolean {
  // Cheap reject: the segment cannot reach the bounding sphere.
  const toCentreX = box.cx - px;
  const toCentreY = box.cy - py;
  const toCentreZ = box.cz - pz;
  const dd = dx * dx + dy * dy + dz * dz;
  const reach = box.reach + radius;
  if (dd > 0) {
    let s = (toCentreX * dx + toCentreY * dy + toCentreZ * dz) / dd;
    if (s < 0) s = 0;
    else if (s > limit) s = limit;
    const nx = toCentreX - dx * s;
    const ny = toCentreY - dy * s;
    const nz = toCentreZ - dz * s;
    if (nx * nx + ny * ny + nz * nz > reach * reach) return false;
  } else if (toCentreX * toCentreX + toCentreY * toCentreY + toCentreZ * toCentreZ > reach * reach) {
    return false;
  }

  // Already overlapping: report the interior, not a face crossing.
  const start = startClosest;
  affineBoxClosest(box, px, py, pz, start);
  if (start.depth > 0 || start.distance < radius) {
    out.t = 0;
    out.feature = AFFINE_FEATURE_INTERIOR;
    out.nx = start.nx;
    out.ny = start.ny;
    out.nz = start.nz;
    return true;
  }

  let best = limit;
  let feature = -2;
  let bnx = 0;
  let bny = 0;
  let bnz = 0;

  // --- faces: the plane pushed out by the radius, accepted only inside the face rectangle --------
  for (let face = 0; face < 6; face += 1) {
    const nx = box.normals[face * 3]!;
    const ny = box.normals[face * 3 + 1]!;
    const nz = box.normals[face * 3 + 2]!;
    const denominator = nx * dx + ny * dy + nz * dz;
    if (denominator >= 0) continue;
    const t = (box.offsets[face]! + radius - (nx * px + ny * py + nz * pz)) / denominator;
    if (t < 0 || t > best) continue;
    const qx = px + dx * t - nx * radius;
    const qy = py + dy * t - ny * radius;
    const qz = pz + dz * t - nz * radius;
    if (!onFace(box, face, qx, qy, qz)) continue;
    if (t === best && feature >= 0 && face >= feature) continue;
    best = t;
    feature = AFFINE_FEATURE_FACE_BASE + face;
    bnx = nx;
    bny = ny;
    bnz = nz;
  }

  // --- edges: twelve capsules of radius `radius` -------------------------------------------------
  for (let edge = 0; edge < AFFINE_EDGES.length; edge += 1) {
    const [from, to] = AFFINE_EDGES[edge]!;
    const ax = box.corners[from * 3]!;
    const ay = box.corners[from * 3 + 1]!;
    const az = box.corners[from * 3 + 2]!;
    const mx = box.corners[to * 3]! - ax;
    const my = box.corners[to * 3 + 1]! - ay;
    const mz = box.corners[to * 3 + 2]! - az;
    const mm = mx * mx + my * my + mz * mz;
    if (!(mm > 0)) continue;
    const ox = px - ax;
    const oy = py - ay;
    const oz = pz - az;
    const dm = dx * mx + dy * my + dz * mz;
    const om = ox * mx + oy * my + oz * mz;
    const a = dd - (dm * dm) / mm;
    const b = 2 * ((ox * dx + oy * dy + oz * dz) - (om * dm) / mm);
    const c = (ox * ox + oy * oy + oz * oz) - (om * om) / mm - radius * radius;
    const t = quadraticEntry(a, b, c, best);
    if (t < 0) continue;
    const s = (om + dm * t) / mm;
    if (s < 0 || s > 1) continue;
    const feat = AFFINE_FEATURE_EDGE_BASE + edge;
    if (t === best && feature >= 0 && feat >= feature) continue;
    const hx = px + dx * t - (ax + mx * s);
    const hy = py + dy * t - (ay + my * s);
    const hz = pz + dz * t - (az + mz * s);
    const length = Math.sqrt(hx * hx + hy * hy + hz * hz);
    if (!(length > 0)) continue;
    best = t;
    feature = feat;
    bnx = hx / length;
    bny = hy / length;
    bnz = hz / length;
  }

  // --- corners: eight spheres of radius `radius` -------------------------------------------------
  for (let corner = 0; corner < 8; corner += 1) {
    const vx = box.corners[corner * 3]!;
    const vy = box.corners[corner * 3 + 1]!;
    const vz = box.corners[corner * 3 + 2]!;
    const ox = px - vx;
    const oy = py - vy;
    const oz = pz - vz;
    const b = 2 * (ox * dx + oy * dy + oz * dz);
    const c = ox * ox + oy * oy + oz * oz - radius * radius;
    const t = quadraticEntry(dd, b, c, best);
    if (t < 0) continue;
    const feat = AFFINE_FEATURE_CORNER_BASE + corner;
    if (t === best && feature >= 0 && feat >= feature) continue;
    const hx = ox + dx * t;
    const hy = oy + dy * t;
    const hz = oz + dz * t;
    const length = Math.sqrt(hx * hx + hy * hy + hz * hz);
    if (!(length > 0)) continue;
    best = t;
    feature = feat;
    bnx = hx / length;
    bny = hy / length;
    bnz = hz / length;
  }

  if (feature < 0) return false;
  out.t = best;
  out.feature = feature;
  out.nx = bnx;
  out.ny = bny;
  out.nz = bnz;
  return true;
}

/** Closest point of a triangle to a point, written into `out` (Ericson, exact). */
function closestOnTriangle(
  ax: number, ay: number, az: number,
  bx: number, by: number, bz: number,
  cx: number, cy: number, cz: number,
  px: number, py: number, pz: number,
  out: { x: number; y: number; z: number },
): void {
  const abx = bx - ax;
  const aby = by - ay;
  const abz = bz - az;
  const acx = cx - ax;
  const acy = cy - ay;
  const acz = cz - az;
  const apx = px - ax;
  const apy = py - ay;
  const apz = pz - az;
  const d1 = abx * apx + aby * apy + abz * apz;
  const d2 = acx * apx + acy * apy + acz * apz;
  if (d1 <= 0 && d2 <= 0) { out.x = ax; out.y = ay; out.z = az; return; }
  const bpx = px - bx;
  const bpy = py - by;
  const bpz = pz - bz;
  const d3 = abx * bpx + aby * bpy + abz * bpz;
  const d4 = acx * bpx + acy * bpy + acz * bpz;
  if (d3 >= 0 && d4 <= d3) { out.x = bx; out.y = by; out.z = bz; return; }
  const vc = d1 * d4 - d3 * d2;
  if (vc <= 0 && d1 >= 0 && d3 <= 0) {
    const v = d1 / (d1 - d3);
    out.x = ax + abx * v; out.y = ay + aby * v; out.z = az + abz * v;
    return;
  }
  const cpx = px - cx;
  const cpy = py - cy;
  const cpz = pz - cz;
  const d5 = abx * cpx + aby * cpy + abz * cpz;
  const d6 = acx * cpx + acy * cpy + acz * cpz;
  if (d6 >= 0 && d5 <= d6) { out.x = cx; out.y = cy; out.z = cz; return; }
  const vb = d5 * d2 - d1 * d6;
  if (vb <= 0 && d2 >= 0 && d6 <= 0) {
    const w = d2 / (d2 - d6);
    out.x = ax + acx * w; out.y = ay + acy * w; out.z = az + acz * w;
    return;
  }
  const va = d3 * d6 - d5 * d4;
  if (va <= 0 && (d4 - d3) >= 0 && (d5 - d6) >= 0) {
    const w = (d4 - d3) / ((d4 - d3) + (d5 - d6));
    out.x = bx + (cx - bx) * w; out.y = by + (cy - by) * w; out.z = bz + (cz - bz) * w;
    return;
  }
  const denominator = 1 / (va + vb + vc);
  const v = vb * denominator;
  const w = vc * denominator;
  out.x = ax + abx * v + acx * w;
  out.y = ay + aby * v + acy * w;
  out.z = az + abz * v + acz * w;
}

const triangleScratch = { x: 0, y: 0, z: 0 };
const startClosest: AffineClosest = createAffineClosest();

/**
 * Distance from a point to the exact solid, with the direction that leaves it.
 *
 * Inside the solid the shallowest face decides, which keeps a sphere that the 1e-6 state quantum
 * nudged back through a surface leaving the same way every time.
 */
export function affineBoxClosest(
  box: AffineBox,
  x: number, y: number, z: number,
  out: AffineClosest,
): AffineClosest {
  let shallowest = Infinity;
  let face = -1;
  for (let f = 0; f < 6; f += 1) {
    const signed = box.normals[f * 3]! * x + box.normals[f * 3 + 1]! * y + box.normals[f * 3 + 2]! * z
      - box.offsets[f]!;
    if (signed > 0) { face = -1; break; }
    const depth = -signed;
    if (depth < shallowest) {
      shallowest = depth;
      face = f;
    }
  }
  if (face >= 0) {
    out.distance = 0;
    out.depth = shallowest;
    out.nx = box.normals[face * 3]!;
    out.ny = box.normals[face * 3 + 1]!;
    out.nz = box.normals[face * 3 + 2]!;
    out.feature = AFFINE_FEATURE_FACE_BASE + face;
    return out;
  }

  let best = Infinity;
  let bx = 0;
  let by = 0;
  let bz = 0;
  let bestFeature = -2;
  for (let f = 0; f < 6; f += 1) {
    const quad = FACE_QUADS[f]!;
    for (let triangle = 0; triangle < 2; triangle += 1) {
      const i0 = quad[0]!;
      const i1 = quad[triangle + 1]!;
      const i2 = quad[triangle + 2]!;
      closestOnTriangle(
        box.corners[i0 * 3]!, box.corners[i0 * 3 + 1]!, box.corners[i0 * 3 + 2]!,
        box.corners[i1 * 3]!, box.corners[i1 * 3 + 1]!, box.corners[i1 * 3 + 2]!,
        box.corners[i2 * 3]!, box.corners[i2 * 3 + 1]!, box.corners[i2 * 3 + 2]!,
        x, y, z, triangleScratch,
      );
      const dx = x - triangleScratch.x;
      const dy = y - triangleScratch.y;
      const dz = z - triangleScratch.z;
      const distance = Math.sqrt(dx * dx + dy * dy + dz * dz);
      if (distance < best) {
        best = distance;
        bx = dx;
        by = dy;
        bz = dz;
        bestFeature = AFFINE_FEATURE_FACE_BASE + f;
      }
    }
  }
  out.distance = best;
  out.depth = 0;
  out.feature = bestFeature;
  if (best > 0) {
    out.nx = bx / best;
    out.ny = by / best;
    out.nz = bz / best;
  } else {
    // Exactly on the surface: leave along the nearest face normal.
    const f = bestFeature - AFFINE_FEATURE_FACE_BASE;
    out.nx = box.normals[f * 3]!;
    out.ny = box.normals[f * 3 + 1]!;
    out.nz = box.normals[f * 3 + 2]!;
  }
  return out;
}
