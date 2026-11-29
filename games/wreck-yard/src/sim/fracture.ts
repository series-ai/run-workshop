import { beginPhase, endPhase } from '../perf/recorder';
import {
  carveVoxelChunk,
  meters,
  paintVoxelChunk,
  splitVoxelComponents,
  vec3,
  VoxelAnchorFaceMask,
  VoxelStatus,
  type VoxelCarveRegion,
  type VoxelSubChunk,
} from '@series-inc/rundot-syncplay/physics/3d';
import {
  CUT_SEPARATION_BIAS,
  DT,
  BLAST_SEPARATION_BIAS,
  MAX_TORCH_FRAGMENTS,
  MIN_EJECTED_CHUNK_VOXELS,
  MIN_FRAGMENT_VOXELS,
  SCORCH_MATERIAL,
  VOXEL_SIZE,
} from './constants';
import { add, normalize, rotate, scale, sub, type Vec3 } from './math';
import { makePhysicsBody, toChunk, type BodyPose, type YardPhysicsBodyInput3D } from './physics';
import type { YardBody } from './state';

export interface FractureContact {
  /** Voxel-space start and end of the swept cut. Equal for a sphere. */
  readonly start: Vec3;
  readonly end: Vec3;
  /**
   * Voxel-space point the stroke is carried out to along the contact normal.
   * `start` -> `through` and `end` -> `throughEnd` form the through-cut plane:
   * the stroke swept all the way through to the far side of the body. Equal
   * to the stroke for an impact crater, which never cuts through.
   */
  readonly through: Vec3;
  readonly throughEnd: Vec3;
  /** Radius in voxels. */
  readonly radius: number;
  readonly worldPoint: Vec3;
  /** Meters per second added along the launch direction. Zero for a torch cut. */
  readonly impulseBoost: number;
  /** Whether the carve leaves glowing scorch heat (default true; false for cold mechanical hits like the hammer). */
  readonly scorch?: boolean;
  /** When set, the largest connected carved-out voxel chunk pops free as a physical fragment. */
  readonly ejectChunk?: {
    readonly normal: Vec3;
    readonly speed: number;
    readonly minVoxels?: number;
  };
}

export interface Fragment {
  readonly body: YardBody;
  readonly physics: YardPhysicsBodyInput3D;
}

export interface FractureResult {
  readonly fragments: readonly Fragment[];
  readonly nextSerial: number;
}

function point(v: Vec3) {
  return { x: v[0], y: v[1], z: v[2] };
}

function metersPoint(v: Vec3) {
  return vec3(meters, v[0] * VOXEL_SIZE, v[1] * VOXEL_SIZE, v[2] * VOXEL_SIZE);
}

function toUint8(materials: Uint32Array): Uint8Array {
  const out = new Uint8Array(materials.length);
  for (let i = 0; i < materials.length; i += 1) out[i] = materials[i]!;
  return out;
}

/**
 * Builds a canonical Syncplay `VoxelCarveRegion` (`sphere`, `capsule`, or `swept_quad`) for a
 * fracture contact. Non-degenerate through-cuts use `swept_quad` (in meters); degenerate
 * stationary through-drills fall back to a `capsule` from `start` to `through`.
 */
function contactRegion(contact: FractureContact, cutsThrough: boolean, radius: number, op: 'carve' | 'fill'): VoxelCarveRegion {
  if (cutsThrough) {
    const a = sub(contact.end, contact.start);
    const b = sub(contact.through, contact.start);
    const cx = a[1] * b[2] - a[2] * b[1];
    const cy = a[2] * b[0] - a[0] * b[2];
    const cz = a[0] * b[1] - a[1] * b[0];
    if (cx * cx + cy * cy + cz * cz > 1e-6) {
      return {
        op,
        shapeType: 'swept_quad',
        corners: [
          metersPoint(contact.start),
          metersPoint(contact.end),
          metersPoint(contact.throughEnd),
          metersPoint(contact.through),
        ],
        thickness: meters(radius * 2 * VOXEL_SIZE),
      };
    }
    return {
      op,
      shapeType: 'capsule',
      capsuleP0: point(contact.start),
      capsuleP1: point(contact.through),
      capsuleRadius: radius,
    };
  }
  const segment = sub(contact.end, contact.start);
  const lengthSquared = segment[0] * segment[0] + segment[1] * segment[1] + segment[2] * segment[2];
  return lengthSquared <= 1e-6
    ? { op, shapeType: 'sphere', sphereCenter: point(contact.start), sphereRadius: radius }
    : { op, shapeType: 'capsule', capsuleP0: point(contact.start), capsuleP1: point(contact.end), capsuleRadius: radius };
}

function carveContact(voxels: Uint8Array, dims: YardBody['dims'], contact: FractureContact, cutsThrough: boolean): Uint8Array {
  const result = carveVoxelChunk(toChunk(voxels, dims), contactRegion(contact, cutsThrough, contact.radius, 'carve'), { mutateInPlace: false });
  if (result.status !== VoxelStatus.Success) throw new Error(`WRECK_YARD_VOXEL_CARVE_FAILED: ${result.status}`);
  return result.occupancy;
}

function scorchContact(voxels: Uint8Array, dims: YardBody['dims'], contact: FractureContact, cutsThrough: boolean): Uint8Array {
  const result = paintVoxelChunk(
    toChunk(voxels, dims),
    voxels,
    contactRegion(contact, cutsThrough, contact.radius + 1.15, 'fill'),
    SCORCH_MATERIAL,
  );
  if (result.status !== VoxelStatus.Success) throw new Error(`WRECK_YARD_VOXEL_PAINT_FAILED: ${result.status}`);
  return result.changed ? toUint8(result.materials) : voxels;
}

function orderSubChunks(a: VoxelSubChunk, b: VoxelSubChunk): number {
  if (a.occupiedCount !== b.occupiedCount) return b.occupiedCount - a.occupiedCount;
  if (a.offsetCells.x !== b.offsetCells.x) return a.offsetCells.x - b.offsetCells.x;
  if (a.offsetCells.y !== b.offsetCells.y) return a.offsetCells.y - b.offsetCells.y;
  return a.offsetCells.z - b.offsetCells.z;
}

function anchorFacesMask(faces: YardBody['anchorFaces']): number {
  let mask = VoxelAnchorFaceMask.AnchorNone;
  for (const face of faces) {
    if (face === '-x') mask |= VoxelAnchorFaceMask.AnchorNegX;
    else if (face === '+x') mask |= VoxelAnchorFaceMask.AnchorPosX;
    else if (face === '-y') mask |= VoxelAnchorFaceMask.AnchorNegY;
    else if (face === '+y') mask |= VoxelAnchorFaceMask.AnchorPosY;
    else if (face === '-z') mask |= VoxelAnchorFaceMask.AnchorNegZ;
    else mask |= VoxelAnchorFaceMask.AnchorPosZ;
  }
  return mask;
}

function launchDirection(worldOffset: Vec3, hitOffset: Vec3, index: number, count: number): Vec3 {
  const dir = normalize(sub(add(worldOffset, [0, 0.18, 0]), hitOffset));
  if (dir[0] === 0 && dir[1] === 0 && dir[2] === 0) {
    return normalize([index - (count - 1) * 0.5, 0.8, index % 2 === 0 ? -0.4 : 0.4]);
  }
  return dir;
}

const CRATE_CELLS = 12;

function isWholeShippingCrate(body: YardBody): boolean {
  return body.renderModel === 'shipping-crate'
    && body.dims.x === CRATE_CELLS && body.dims.y === CRATE_CELLS && body.dims.z === CRATE_CELLS
    && body.voxels.length === CRATE_CELLS ** 3;
}

/** Keeps only the 1-voxel outer boundary of a shipping crate, turning the solid box into a hollow shell. */
function hollowCrateVoxels(voxels: Uint8Array, dims: YardBody['dims']): Uint8Array {
  const out = new Uint8Array(voxels.length);
  for (let z = 0; z < dims.z; z += 1) {
    for (let y = 0; y < dims.y; y += 1) {
      for (let x = 0; x < dims.x; x += 1) {
        if (x === 0 || x === dims.x - 1 || y === 0 || y === dims.y - 1 || z === 0 || z === dims.z - 1) {
          const index = x + y * dims.x + z * dims.x * dims.y;
          out[index] = voxels[index]!;
        }
      }
    }
  }
  return out;
}

/**
 * Carves the contact out of the source body and returns the surviving
 * fragments as new yard bodies with physics bodies. The parent id is kept by
 * the anchored fragment of a fixed body, or by the largest fragment otherwise.
 * The carve scorches the voxels around it, so every fragment is hot from `frame`.
 * A whole 12-cubed shipping crate hollows into its 1-voxel shell before the cut,
 * matching how a smashed crate opens up.
 */
export function fractureBody(source: YardBody, pose: BodyPose, contact: FractureContact, serial: number, frame: number): FractureResult {
  const cutsThrough = contact.through[0] !== contact.start[0]
    || contact.through[1] !== contact.start[1]
    || contact.through[2] !== contact.start[2];
  const scorch = contact.scorch !== false;
  const hollowed = isWholeShippingCrate(source);
  const sourceVoxels = hollowed ? hollowCrateVoxels(source.voxels, source.dims) : source.voxels;

  const carveStart = beginPhase('fracture.carve');
  const prepared = scorch ? scorchContact(sourceVoxels, source.dims, contact, cutsThrough) : sourceVoxels;
  const carved = carveContact(prepared, source.dims, contact, cutsThrough);
  endPhase('fracture.carve', carveStart);
  const result = fragmentVoxelBody(source, pose, carved, contact, serial, frame, hollowed);
  if (!contact.ejectChunk || result.fragments.length === 0 || result.fragments.length >= MAX_TORCH_FRAGMENTS) {
    return result;
  }

  const removed = new Uint8Array(sourceVoxels.length);
  let removedCount = 0;
  for (let i = 0; i < sourceVoxels.length; i += 1) {
    const value = sourceVoxels[i]!;
    if (value !== 0 && carved[i] === 0) {
      removed[i] = value;
      removedCount += 1;
    }
  }
  const minChunkVoxels = contact.ejectChunk.minVoxels ?? MIN_EJECTED_CHUNK_VOXELS;
  if (removedCount < minChunkVoxels) return result;

  const chunkParts = [...splitVoxelComponents(toChunk(removed, source.dims)).subChunks]
    .filter((part) => part.occupiedCount >= minChunkVoxels)
    .sort(orderSubChunks);
  const chunk = chunkParts[0];
  if (!chunk) return result;

  const chunkFragment = buildEjectedChunk(source, pose, chunk, result.nextSerial, contact.ejectChunk, hollowed);
  return {
    fragments: [...result.fragments, chunkFragment],
    nextSerial: result.nextSerial + 1,
  };
}

function buildEjectedChunk(
  source: YardBody,
  pose: BodyPose,
  entry: VoxelSubChunk,
  serial: number,
  eject: NonNullable<FractureContact['ejectChunk']>,
  hollowed: boolean,
): Fragment {
  const dims = { x: entry.dimX, y: entry.dimY, z: entry.dimZ };
  const voxels = entry.occupancy instanceof Uint8Array ? entry.occupancy : Uint8Array.from(entry.occupancy);
  const localOffset: Vec3 = [
    (entry.offsetCells.x + dims.x * 0.5 - source.dims.x * 0.5) * VOXEL_SIZE,
    (entry.offsetCells.y + dims.y * 0.5 - source.dims.y * 0.5) * VOXEL_SIZE,
    (entry.offsetCells.z + dims.z * 0.5 - source.dims.z * 0.5) * VOXEL_SIZE,
  ];
  const worldOffset = rotate(localOffset, pose.rotation);
  const normal = normalize(eject.normal);
  const horiz = Math.hypot(normal[0], normal[2]);
  const tangent: Vec3 = horiz > 0.1 ? [-normal[2] / horiz, 0, normal[0] / horiz] : [1, 0, 0];
  const spinSign = serial % 2 === 0 ? 1 : -1;
  // Bias the ejected chunk sideways with a modest upward pop so it peels visibly into
  // the player's view and lands nearby instead of shooting straight back past the camera.
  const outDir = normalize(add(add(scale(normal, 0.55), [0, 0.6, 0]), scale(tangent, spinSign * 1.15)));
  const position = add(add(pose.position, worldOffset), scale(normal, BLAST_SEPARATION_BIAS + 0.02));
  const linearVelocity = scale(outDir, eject.speed * DT);
  const angularVelocity = scale([outDir[2] * 5.0, spinSign * 3.2, -outDir[0] * 5.0], DT);
  const shared = {
    id: `${source.id}-p${serial}`,
    label: source.label,
    material: source.material,
    dims,
    voxels,
    motion: 'dynamic' as const,
    buoyancy: source.buoyancy,
    anchorFaces: [] as const,
    impactCooldownUntil: source.impactCooldownUntil,
    heat: null,
  };
  const crateOriginBase = source.crateOrigin ?? (isWholeShippingCrate(source) ? ([0, 0, 0] as const) : undefined);
  const crateOrigin = crateOriginBase
    ? ([
      crateOriginBase[0] + entry.offsetCells.x,
      crateOriginBase[1] + entry.offsetCells.y,
      crateOriginBase[2] + entry.offsetCells.z,
    ] as const)
    : undefined;
  const crateShell = crateOrigin && (source.crateShell || hollowed) && dims.x > 1 && dims.y > 1 && dims.z > 1
    ? (true as const)
    : undefined;
  const body: YardBody = source.crateFaces
    ? {
      ...shared,
      storageBay: source.storageBay,
      crateFaces: source.crateFaces,
      ...(crateOrigin ? { crateOrigin } : {}),
      ...(crateShell ? { crateShell } : {}),
    }
    : shared;
  const cookStart = beginPhase('fracture.cook');
  const physics = makePhysicsBody(body, { position, rotation: pose.rotation, linearVelocity, angularVelocity });
  endPhase('fracture.cook', cookStart);
  return { body, physics };
}

/** Rebuild the connected parts after a voxel edit. */
export function fragmentVoxelBody(
  source: YardBody,
  pose: BodyPose,
  voxels: Uint8Array,
  contact: Pick<FractureContact, 'start' | 'end' | 'worldPoint' | 'impulseBoost' | 'scorch'>,
  serial: number,
  frame: number,
  hollowed = false,
): FractureResult {
  const splitStart = beginPhase('fracture.split');
  const parts = [...splitVoxelComponents(toChunk(voxels, source.dims), {
    anchorFacesMask: anchorFacesMask(source.anchorFaces),
  }).subChunks]
    .filter((part) => part.occupiedCount >= MIN_FRAGMENT_VOXELS)
    .sort(orderSubChunks);
  endPhase('fracture.split', splitStart);
  const entries = source.motion === 'fixed' ? parts : parts.slice(0, MAX_TORCH_FRAGMENTS);
  if (entries.length === 0) return { fragments: [], nextSerial: serial };

  // A fixed body keeps its parent id only if a surviving fragment is still
  // anchored to the face it was pinned by. When the cut severs the anchored
  // piece (or it drops below the fragment floor), nothing may inherit the id:
  // doing so would leave the largest loose piece frozen mid-air, anchored to
  // nothing. Those cuts hand every surviving piece a fresh dynamic id instead.
  const anchoredIndex = entries.findIndex((entry) => entry.anchored);
  const preservedIndex = source.motion === 'fixed' ? anchoredIndex : 0;
  const scatter = contact.impulseBoost > 0;
  // Separation pushes pieces apart. A single surviving piece keeps its motion.
  const separates = entries.length > 1;
  const hitOffset = sub(contact.worldPoint, pose.position);
  const heatAt = scale(add(contact.start, contact.end), 0.5);
  let nextSerial = serial;

  const fragments = entries.map((entry, index) => {
    const dims = { x: entry.dimX, y: entry.dimY, z: entry.dimZ };
    const voxels = entry.occupancy instanceof Uint8Array ? entry.occupancy : Uint8Array.from(entry.occupancy);
    const localOffset: Vec3 = [
      (entry.offsetCells.x + dims.x * 0.5 - source.dims.x * 0.5) * VOXEL_SIZE,
      (entry.offsetCells.y + dims.y * 0.5 - source.dims.y * 0.5) * VOXEL_SIZE,
      (entry.offsetCells.z + dims.z * 0.5 - source.dims.z * 0.5) * VOXEL_SIZE,
    ];
    const worldOffset = rotate(localOffset, pose.rotation);
    const anchored = source.motion === 'fixed' && entry.anchored && index === preservedIndex;
    const keepsId = index === preservedIndex;
    let id = source.id;
    if (!keepsId) {
      id = `${source.id}-p${nextSerial}`;
      nextSerial += 1;
    }

    let position = add(pose.position, worldOffset);
    let linearVelocity: Vec3 = anchored ? [0, 0, 0] : pose.linearVelocity;
    let angularVelocity: Vec3 = anchored ? [0, 0, 0] : pose.angularVelocity;

    if (!anchored && separates) {
      const dir = launchDirection(worldOffset, hitOffset, index, entries.length);
      position = add(position, scale(dir, scatter ? BLAST_SEPARATION_BIAS : CUT_SEPARATION_BIAS));
      if (scatter) {
        linearVelocity = add(linearVelocity, scale(dir, (contact.impulseBoost + index * 0.18) * DT));
        angularVelocity = add(angularVelocity, scale([dir[2] * 1.8, 1.1 * (index % 2 === 0 ? 1 : -1), -dir[0] * 1.8], DT));
      }
    }

    const shared = {
      id,
      label: source.label,
      material: source.material,
      dims,
      voxels,
      motion: anchored ? 'fixed' as const : 'dynamic' as const,
      buoyancy: source.buoyancy,
      anchorFaces: anchored ? source.anchorFaces : [],
      impactCooldownUntil: source.impactCooldownUntil,
      heat: contact.scorch === false
        ? (source.heat ? { frame: source.heat.frame, at: sub(source.heat.at, [entry.offsetCells.x, entry.offsetCells.y, entry.offsetCells.z]) } : null)
        : { frame, at: sub(heatAt, [entry.offsetCells.x, entry.offsetCells.y, entry.offsetCells.z]) },
    };
    // A crate fragment keeps its bay, faces, and position in the crate so it keeps its art.
    // A multi-wall fragment from a hollowed crate or shell stays breakable as a shell.
    const crateOriginBase = source.crateOrigin ?? (isWholeShippingCrate(source) ? ([0, 0, 0] as const) : undefined);
    const crateOrigin = crateOriginBase
      ? ([
        crateOriginBase[0] + entry.offsetCells.x,
        crateOriginBase[1] + entry.offsetCells.y,
        crateOriginBase[2] + entry.offsetCells.z,
      ] as const)
      : undefined;
    const crateShell = crateOrigin && (source.crateShell || hollowed) && dims.x > 1 && dims.y > 1 && dims.z > 1
      ? (true as const)
      : undefined;
    const body: YardBody = source.crateFaces
      ? {
        ...shared,
        storageBay: source.storageBay,
        crateFaces: source.crateFaces,
        ...(crateOrigin ? { crateOrigin } : {}),
        ...(crateShell ? { crateShell } : {}),
      }
      : shared;
    const cookStart = beginPhase('fracture.cook');
    const physics = makePhysicsBody(body, { position, rotation: pose.rotation, linearVelocity, angularVelocity });
    endPhase('fracture.cook', cookStart);
    return { body, physics };
  });

  return { fragments, nextSerial };
}
