import { rotateVector } from './deterministicMath';

export type Vec3Tuple = [number, number, number];
export type QuatTuple = [number, number, number, number];
export type VoxelDims = { x: number; y: number; z: number };

export type WorldOcclusionSpec = {
  dims: VoxelDims;
  min: Vec3Tuple;
  max: Vec3Tuple;
};

export type WorldOcclusionStaticBox = {
  center: Vec3Tuple;
  size: Vec3Tuple;
};

export type WorldOcclusionBody = {
  dims: VoxelDims;
  voxels: Uint8Array;
  position: Vec3Tuple;
  rotation: QuatTuple;
};

export type WorldOcclusionPose = {
  id: string;
  position: Vec3Tuple;
  rotation: QuatTuple;
};

const indexOf = (dims: VoxelDims, x: number, y: number, z: number): number => {
  return x + y * dims.x + z * dims.x * dims.y;
};

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function rotationSimilarity(a: QuatTuple, b: QuatTuple): number {
  return Math.abs(a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3]);
}

export function hasWorldOcclusionPoseChanges(
  previous: WorldOcclusionPose[],
  next: WorldOcclusionPose[],
  positionTolerance = 0.035,
  rotationSimilarityTolerance = 0.9994,
): boolean {
  if (previous.length !== next.length) {
    return true;
  }

  for (let index = 0; index < previous.length; index += 1) {
    const before = previous[index];
    const after = next[index];
    if (!before || !after || before.id !== after.id) {
      return true;
    }

    const dx = before.position[0] - after.position[0];
    const dy = before.position[1] - after.position[1];
    const dz = before.position[2] - after.position[2];
    if ((dx * dx + dy * dy + dz * dz) > positionTolerance * positionTolerance) {
      return true;
    }

    if (rotationSimilarity(before.rotation, after.rotation) < rotationSimilarityTolerance) {
      return true;
    }
  }

  return false;
}

function worldToCell(point: Vec3Tuple, spec: WorldOcclusionSpec) {
  const nx = (point[0] - spec.min[0]) / (spec.max[0] - spec.min[0]);
  const ny = (point[1] - spec.min[1]) / (spec.max[1] - spec.min[1]);
  const nz = (point[2] - spec.min[2]) / (spec.max[2] - spec.min[2]);

  const x = Math.floor(nx * spec.dims.x);
  const y = Math.floor(ny * spec.dims.y);
  const z = Math.floor(nz * spec.dims.z);

  if (x < 0 || y < 0 || z < 0 || x >= spec.dims.x || y >= spec.dims.y || z >= spec.dims.z) {
    return null;
  }

  return { x, y, z };
}

export function fillWorldOcclusionVolume(
  target: Uint8Array,
  spec: WorldOcclusionSpec,
  bodies: WorldOcclusionBody[],
  staticBoxes: WorldOcclusionStaticBox[],
  voxelSize: number,
  staticBase?: Uint8Array,
): Uint8Array {
  const dimX = spec.dims.x;
  const dimY = spec.dims.y;
  const dimZ = spec.dims.z;
  const layer = dimX * dimY;
  const minX = spec.min[0];
  const minY = spec.min[1];
  const minZ = spec.min[2];
  const invSpanX = dimX / (spec.max[0] - minX);
  const invSpanY = dimY / (spec.max[1] - minY);
  const invSpanZ = dimZ / (spec.max[2] - minZ);

  if (staticBase) {
    target.set(staticBase);
  } else {
    target.fill(0);
    for (const box of staticBoxes) {
      const bMinX = box.center[0] - box.size[0] * 0.5;
      const bMinY = box.center[1] - box.size[1] * 0.5;
      const bMinZ = box.center[2] - box.size[2] * 0.5;
      const bMaxX = box.center[0] + box.size[0] * 0.5;
      const bMaxY = box.center[1] + box.size[1] * 0.5;
      const bMaxZ = box.center[2] + box.size[2] * 0.5;

      if (bMaxX < minX || bMaxY < minY || bMaxZ < minZ
        || bMinX > spec.max[0] || bMinY > spec.max[1] || bMinZ > spec.max[2]) {
        continue;
      }
      const x0 = clamp(Math.floor((bMinX - minX) * invSpanX), 0, dimX - 1);
      const y0 = clamp(Math.floor((bMinY - minY) * invSpanY), 0, dimY - 1);
      const z0 = clamp(Math.floor((bMinZ - minZ) * invSpanZ), 0, dimZ - 1);
      const x1 = clamp(Math.floor((bMaxX - 1e-5 - minX) * invSpanX), 0, dimX - 1);
      const y1 = clamp(Math.floor((bMaxY - 1e-5 - minY) * invSpanY), 0, dimY - 1);
      const z1 = clamp(Math.floor((bMaxZ - 1e-5 - minZ) * invSpanZ), 0, dimZ - 1);

      for (let z = z0; z <= z1; z += 1) {
        const zOff = z * layer;
        for (let y = y0; y <= y1; y += 1) {
          const rowOff = zOff + y * dimX;
          for (let x = x0; x <= x1; x += 1) {
            target[rowOff + x] = 255;
          }
        }
      }
    }
  }

  for (const body of bodies) {
    // Skip bodies whose bounding sphere misses the volume: most of a large
    // world lies outside a local occlusion volume, and each voxel costs a lookup.
    const bDimX = body.dims.x;
    const bDimY = body.dims.y;
    const bDimZ = body.dims.z;
    const px = body.position[0];
    const py = body.position[1];
    const pz = body.position[2];
    const radius = 0.5 * voxelSize * Math.sqrt(bDimX * bDimX + bDimY * bDimY + bDimZ * bDimZ);
    if (
      px + radius < minX || px - radius > spec.max[0]
      || py + radius < minY || py - radius > spec.max[1]
      || pz + radius < minZ || pz - radius > spec.max[2]
    ) {
      continue;
    }

    const bx = rotateVector([voxelSize, 0, 0], body.rotation);
    const by = rotateVector([0, voxelSize, 0], body.rotation);
    const bz = rotateVector([0, 0, voxelSize], body.rotation);
    const origin = rotateVector(
      [
        (0.5 - bDimX * 0.5) * voxelSize,
        (0.5 - bDimY * 0.5) * voxelSize,
        (0.5 - bDimZ * 0.5) * voxelSize,
      ],
      body.rotation,
    );
    const ox = origin[0] + px;
    const oy = origin[1] + py;
    const oz = origin[2] + pz;
    const bxx = bx[0]; const bxy = bx[1]; const bxz = bx[2];
    const byx = by[0]; const byy = by[1]; const byz = by[2];
    const bzx = bz[0]; const bzy = bz[1]; const bzz = bz[2];
    const voxels = body.voxels;
    let voxelIndex = 0;

    for (let z = 0; z < bDimZ; z += 1) {
      const zWx = ox + bzx * z;
      const zWy = oy + bzy * z;
      const zWz = oz + bzz * z;
      for (let y = 0; y < bDimY; y += 1) {
        let wx = zWx + byx * y;
        let wy = zWy + byy * y;
        let wz = zWz + byz * y;
        for (let x = 0; x < bDimX; x += 1) {
          if (voxels[voxelIndex++] !== 0) {
            const cx = Math.floor((wx - minX) * invSpanX);
            if (cx >= 0 && cx < dimX) {
              const cy = Math.floor((wy - minY) * invSpanY);
              if (cy >= 0 && cy < dimY) {
                const cz = Math.floor((wz - minZ) * invSpanZ);
                if (cz >= 0 && cz < dimZ) {
                  target[cx + cy * dimX + cz * layer] = 255;
                }
              }
            }
          }
          wx += bxx;
          wy += bxy;
          wz += bxz;
        }
      }
    }
  }

  return target;
}

export function buildWorldOcclusionVolume(
  spec: WorldOcclusionSpec,
  bodies: WorldOcclusionBody[],
  staticBoxes: WorldOcclusionStaticBox[],
  voxelSize: number,
): Uint8Array {
  return fillWorldOcclusionVolume(new Uint8Array(spec.dims.x * spec.dims.y * spec.dims.z), spec, bodies, staticBoxes, voxelSize);
}

export function sampleWorldOcclusion(volume: Uint8Array, spec: WorldOcclusionSpec, point: Vec3Tuple): 0 | 1 {
  const cell = worldToCell(point, spec);
  if (!cell) {
    return 0;
  }
  return volume[indexOf(spec.dims, cell.x, cell.y, cell.z)] === 0 ? 0 : 1;
}
