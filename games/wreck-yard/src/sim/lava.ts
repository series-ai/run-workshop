import { meters } from '@series-inc/rundot-syncplay/physics/3d';
import { SCORCH_MATERIAL, VOXEL_SIZE } from './constants';
import { LAVA, LAVA_BOUNDS } from './liquidAssets';
import { rotate, type Vec3 } from './math';
import { bodyNameOf, physicsBodyById, poseOf, type BodyPose, type OpenYardPhysicsWorld } from './physics';
import type { YardBody } from './state';

interface ErodedVoxels {
  readonly voxels: Uint8Array;
  readonly at: Vec3;
  readonly removed: number;
}

export interface LavaErosion extends ErodedVoxels {
  readonly body: YardBody;
  readonly pose: BodyPose;
}

/** Reusable scratch buffers for `erodeVoxels` to avoid per-pulse full-grid typed-array allocations. */
let scratchCapacity = 0;
let scratchInside = new Uint8Array(0);
let scratchExterior = new Uint8Array(0);
let scratchWorldY = new Float64Array(0);
let scratchQueue = new Int32Array(0);

function ensureLavaScratch(length: number) {
  if (length > scratchCapacity) {
    scratchCapacity = Math.max(length, scratchCapacity * 2, 4096);
    scratchInside = new Uint8Array(scratchCapacity);
    scratchExterior = new Uint8Array(scratchCapacity);
    scratchWorldY = new Float64Array(scratchCapacity);
    scratchQueue = new Int32Array(scratchCapacity);
  }
  scratchInside.fill(0, 0, length);
  scratchExterior.fill(0, 0, length);
  return { inside: scratchInside, exterior: scratchExterior, worldY: scratchWorldY, queue: scratchQueue };
}

/** Find exposed cell centers inside the lava. Sealed air cells stay dry. */
function erodeVoxels(body: YardBody, pose: BodyPose): ErodedVoxels | null {
  const { dims, voxels } = body;
  const dx = dims.x;
  const dy = dims.y;
  const dz = dims.z;
  const layer = dx * dy;
  const { inside, exterior, worldY, queue } = ensureLavaScratch(voxels.length);
  const basisX = rotate([VOXEL_SIZE, 0, 0], pose.rotation);
  const basisY = rotate([0, VOXEL_SIZE, 0], pose.rotation);
  const basisZ = rotate([0, 0, VOXEL_SIZE], pose.rotation);
  const bxx = basisX[0], bxy = basisX[1], bxz = basisX[2];
  const byx = basisY[0], byy = basisY[1], byz = basisY[2];
  const bzx = basisZ[0], bzy = basisZ[1], bzz = basisZ[2];
  const hx = (dx - 1) * 0.5;
  const hy = (dy - 1) * 0.5;
  const hz = (dz - 1) * 0.5;
  const ox = pose.position[0] - bxx * hx - byx * hy - bzx * hz;
  const oy = pose.position[1] - bxy * hx - byy * hy - bzy * hz;
  const oz = pose.position[2] - bxz * hx - byz * hy - bzz * hz;
  const minX = LAVA_BOUNDS.min[0]!, minY = LAVA_BOUNDS.min[1]!, minZ = LAVA_BOUNDS.min[2]!;
  const maxX = LAVA_BOUNDS.max[0]!, maxY = LAVA_BOUNDS.max[1]!, maxZ = LAVA_BOUNDS.max[2]!;

  const pointInLava = (wx: number, wy: number, wz: number): boolean =>
    wx >= minX && wx <= maxX && wy >= minY && wy <= maxY && wz >= minZ && wz <= maxZ;

  const outsideAccess = (x: number, y: number, z: number, wx: number, wy: number, wz: number): boolean =>
    (x === 0 && pointInLava(wx - bxx, wy - bxy, wz - bxz))
    || (x === dx - 1 && pointInLava(wx + bxx, wy + bxy, wz + bxz))
    || (y === 0 && pointInLava(wx - byx, wy - byy, wz - byz))
    || (y === dy - 1 && pointInLava(wx + byx, wy + byy, wz + byz))
    || (z === 0 && pointInLava(wx - bzx, wy - bzy, wz - bzz))
    || (z === dz - 1 && pointInLava(wx + bzx, wy + bzy, wz + bzz));

  let head = 0;
  let tail = 0;
  let anyInside = false;
  for (let z = 0; z < dz; z += 1) {
    const zOff = z * layer;
    const zBaseX = ox + bzx * z;
    const zBaseY = oy + bzy * z;
    const zBaseZ = oz + bzz * z;
    for (let y = 0; y < dy; y += 1) {
      const rowOff = zOff + y * dx;
      const yBaseX = zBaseX + byx * y;
      const yBaseY = zBaseY + byy * y;
      const yBaseZ = zBaseZ + byz * y;
      for (let x = 0; x < dx; x += 1) {
        const wx = yBaseX + bxx * x;
        const wy = yBaseY + bxy * x;
        const wz = yBaseZ + bxz * x;
        if (!pointInLava(wx, wy, wz)) continue;
        const index = rowOff + x;
        inside[index] = 1;
        anyInside = true;
        worldY[index] = wy;
        if (voxels[index] === 0 && (x === 0 || x === dx - 1 || y === 0 || y === dy - 1 || z === 0 || z === dz - 1)
          && outsideAccess(x, y, z, wx, wy, wz)) {
          exterior[index] = 1;
          queue[tail++] = index;
        }
      }
    }
  }
  if (!anyInside) return null;
  const visit = (index: number) => {
    if (inside[index] && voxels[index] === 0 && exterior[index] === 0) {
      exterior[index] = 1;
      queue[tail++] = index;
    }
  };
  while (head < tail) {
    const index = queue[head++]!;
    const x = index % dx;
    const y = Math.floor(index / dx) % dy;
    const z = Math.floor(index / layer);
    if (x > 0) visit(index - 1);
    if (x + 1 < dx) visit(index + 1);
    if (y > 0) visit(index - dx);
    if (y + 1 < dy) visit(index + dx);
    if (z > 0) visit(index - layer);
    if (z + 1 < dz) visit(index + layer);
  }

  const exposed: number[] = [];
  for (let index = 0; index < voxels.length; index += 1) {
    if (!inside[index] || voxels[index] === 0) continue;
    const x = index % dx;
    const y = Math.floor(index / dx) % dy;
    const z = Math.floor(index / layer);
    if ((x > 0 && exterior[index - 1]) || (x + 1 < dx && exterior[index + 1])
      || (y > 0 && exterior[index - dx]) || (y + 1 < dy && exterior[index + dx])
      || (z > 0 && exterior[index - layer]) || (z + 1 < dz && exterior[index + layer])) {
      exposed.push(index);
      continue;
    }
    if (x === 0 || x === dx - 1 || y === 0 || y === dy - 1 || z === 0 || z === dz - 1) {
      const wx = ox + bxx * x + byx * y + bzx * z;
      const wy = oy + bxy * x + byy * y + bzy * z;
      const wz = oz + bxz * x + byz * y + bzz * z;
      if (outsideAccess(x, y, z, wx, wy, wz)) exposed.push(index);
    }
  }
  if (exposed.length === 0) return null;
  exposed.sort((a, b) => worldY[a]! - worldY[b]! || a - b);
  const removed = exposed.slice(0, LAVA.maxVoxelsPerPulse);
  const next = voxels.slice();
  for (const index of removed) next[index] = 0;
  const scorch = (index: number) => { if (next[index]) next[index] = SCORCH_MATERIAL; };
  let sumX = 0;
  let sumY = 0;
  let sumZ = 0;
  for (const index of removed) {
    const x = index % dx;
    const y = Math.floor(index / dx) % dy;
    const z = Math.floor(index / layer);
    sumX += x;
    sumY += y;
    sumZ += z;
    if (x > 0) scorch(index - 1);
    if (x + 1 < dx) scorch(index + 1);
    if (y > 0) scorch(index - dx);
    if (y + 1 < dy) scorch(index + dx);
    if (z > 0) scorch(index - layer);
    if (z + 1 < dz) scorch(index + layer);
  }
  return { voxels: next, at: [sumX / removed.length, sumY / removed.length, sumZ / removed.length], removed: removed.length };
}

/** Select at most one source body per saved-frame pulse. */
export function nextLavaErosion(physics: OpenYardPhysicsWorld, bodies: readonly YardBody[], frame: number): LavaErosion | null {
  if (frame % LAVA.pulseTicks !== 0) return null;
  const hits = physics.world.overlap({
    x: meters(LAVA.center[0]), y: meters((LAVA.bottomY + LAVA.surfaceY) / 2), z: meters(LAVA.center[2]),
    shape: { type: 'box', halfX: meters(LAVA.innerSize[0] / 2), halfY: meters((LAVA.surfaceY - LAVA.bottomY) / 2), halfZ: meters(LAVA.innerSize[2] / 2) },
    maxPortalDepth: 0, hitTriggers: false, hitSensors: false,
  });
  const hitIds = new Set(hits.map((hit) => bodyNameOf(hit.bodyKey)));
  const candidates = bodies.filter((body) => hitIds.has(body.id)).sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  if (candidates.length === 0) return null;
  const first = Math.floor(frame / LAVA.pulseTicks) % candidates.length;
  for (let offset = 0; offset < candidates.length; offset++) {
    const body = candidates[(first + offset) % candidates.length]!;
    const pose = poseOf(physicsBodyById(physics, body.id)!);
    const eroded = erodeVoxels(body, pose);
    if (eroded) return { ...eroded, body, pose };
  }
  return null;
}
