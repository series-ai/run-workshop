import { AFFINE_STRIDE, createAffineBox, packAffineY, readAffineBox } from './affine';
import type { SkyriverComponentSourceKind } from './componentKind';
import type { SkyriverSolidComponent } from './solidQuery';

/** The exact scalar inputs of one uploaded physical box. */
export interface PhysicalBoxInput {
  readonly sourceKind: SkyriverComponentSourceKind;
  readonly sourceIndex: number;
  readonly x: number; readonly y: number; readonly z: number;
  readonly sx: number; readonly sy: number; readonly sz: number;
  readonly headingRad: number;
}

/** Preserve the original packing and bound evaluation order. */
export function encodePhysicalComponent(
  part: PhysicalBoxInput,
  outMatrix?: Float32Array,
): SkyriverSolidComponent {
  const target = outMatrix instanceof Float32Array ? outMatrix : undefined;
  const packed = target ?? new Float32Array(AFFINE_STRIDE);
  const box = createAffineBox();
  packAffineY(packed, 0, part.x, part.y, part.z, part.sx, part.sy, part.sz, part.headingRad);
  readAffineBox(packed, 0, box);
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (let corner = 0; corner < 8; corner += 1) {
    const x = box.corners[corner * 3]!, y = box.corners[corner * 3 + 1]!, z = box.corners[corner * 3 + 2]!;
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
    if (z < minZ) minZ = z;
    if (z > maxZ) maxZ = z;
  }
  if (target !== undefined) {
    return Object.freeze({
      id: part.sourceIndex * 2 + part.sourceKind,
      sourceKind: part.sourceKind,
      sourceIndex: part.sourceIndex,
      matrix: target,
      minX,
      maxX,
      minY,
      maxY,
      minZ,
      maxZ,
    });
  }
  const matrix: number[] = [];
  for (let k = 0; k < AFFINE_STRIDE; k += 1) matrix.push(packed[k]!);
  return Object.freeze({
    id: part.sourceIndex * 2 + part.sourceKind,
    sourceKind: part.sourceKind,
    sourceIndex: part.sourceIndex,
    matrix: Object.freeze(matrix),
    minX,
    maxX,
    minY,
    maxY,
    minZ,
    maxZ,
  });
}
