import { DT, IMPACT_COOLDOWN_TICKS, SHIPPING_CRATE_EDGE_VOXELS, VOXEL_SIZE } from './constants';
import { CRATE_BODY_BUDGET, CRATE_PIECE_CAP, CRATE_PIECE_TARGET } from './cratePieceBudget';
import { add, dot, normalize, rotate, scale, type Vec3 } from './math';
import { makePhysicsBody, voxelStats, type BodyPose, type YardPhysicsBodyInput3D } from './physics';
import type { YardBody } from './state';
import type { VoxelDims } from 'voxel-kit';

/**
 * FRAGILE crates break like wooden crates. A hard hit caves in the face that it
 * strikes: that face splinters into its boards, and the rest stays as an open
 * five-sided shell. Another hard hit bursts the shell into its walls. Boards and
 * walls never break again, so one crate adds at most ten bodies. The limits keep
 * a falling stack from filling the physics world.
 */
export const CRATE_BREAK = {
  /** Closing speed (m/s): about a fall from the fourth tier (3.3 m) onto the floor. */
  speed: 8,
  /** Crates that may break in one tick. */
  maxPerTick: 2,
  /** No crate breaks while the world holds this many bodies or more (capacity 2048). */
  bodyBudget: CRATE_BODY_BUDGET,
  /** Target steady-state live broken crate pieces (including shells). */
  pieceTarget: CRATE_PIECE_TARGET,
  /** Maximum live broken crate pieces admitted at once. */
  pieceCap: CRATE_PIECE_CAP,
  /** Speed (m/s) at which boards and walls leave the crate. */
  burstSpeed: 1.8,
  /**
   * Voxels across one board. Six boards of two make a 12-voxel face; the crate
   * art (render/ShippingCrates.tsx) paints its seams on the same lines.
   */
  boardVoxels: 2,
  /** Most voxels that a board loses at each end where it splinters. */
  splinterVoxels: 2,
  /** Awake body count at which new crate breaks switch to medium LOD (4-piece cave-in / 3-piece burst). */
  mediumAwakeBodies: 160,
  /** Awake body count at which new crate breaks switch to chunky LOD (2-piece cave-in / 2-piece burst). */
  chunkyAwakeBodies: 280,
} as const;

export type CrateBreakLod = 'full' | 'medium' | 'chunky';

/** Deterministic shatter detail tier derived from Box3D's deterministic awake body counter. */
export function crateBreakLod(awakeBodies: number): CrateBreakLod {
  if (awakeBodies >= CRATE_BREAK.chunkyAwakeBodies) return 'chunky';
  if (awakeBodies >= CRATE_BREAK.mediumAwakeBodies) return 'medium';
  return 'full';
}

/** Ticks that a crate break stays in the state, so a render that skips ticks still sees it. */
export const CRATE_BREAK_SHOW_TICKS = 6;

type Axis = 0 | 1 | 2;
type Cell = [number, number, number];
interface Face { readonly axis: Axis; readonly side: -1 | 1 }

/** The walls of a shell, in the order that claims a voxel on an edge: floor and roof first. */
const WALL_ORDER: readonly Face[] = [
  { axis: 1, side: -1 }, { axis: 1, side: 1 }, { axis: 0, side: -1 },
  { axis: 0, side: 1 }, { axis: 2, side: -1 }, { axis: 2, side: 1 },
];

/** True for a body that this rule breaks: a whole storage crate, or a shell past its impact cooldown. */
export function isBreakableCrate(body: YardBody, frame: number): boolean {
  if (frame < body.impactCooldownUntil) return false;
  if (body.crateShell) return true;
  return body.renderModel === 'shipping-crate' && voxelStats(body.voxels).occupiedCount === body.voxels.length;
}

export interface CrateBreakResult {
  readonly fragments: readonly {
    readonly body: YardBody;
    readonly physics: YardPhysicsBodyInput3D;
    /** True when this fragment inherits its parent's linear and angular motion via `world.fragmentizeBodies`. */
    readonly inheritMotion?: boolean;
  }[];
  readonly nextSerial: number;
}

const sizeOf = (dims: VoxelDims): Cell => [dims.x, dims.y, dims.z];
const indexOf = (dims: VoxelDims, [x, y, z]: Cell) => x + y * dims.x + z * dims.x * dims.y;
const unitAxis = (axis: Axis, side: number): Vec3 => [axis === 0 ? side : 0, axis === 1 ? side : 0, axis === 2 ? side : 0];

/** FNV-1a: a small, stable hash, so the same crate always splinters the same way on every peer. */
function hash(text: string): number {
  let value = 2166136261;
  for (let index = 0; index < text.length; index += 1) value = Math.imul(value ^ text.charCodeAt(index), 16777619);
  return value >>> 0;
}

/** The face nearest `hit` (voxel space), relative to the half size on each axis, leaving out `skip`. */
function hitFace(hit: Vec3, dims: VoxelDims, skip?: Axis): Face {
  const size = sizeOf(dims);
  let best: Face = { axis: 0, side: 1 };
  let most = -Infinity;
  for (const axis of [0, 1, 2] as const) {
    if (axis === skip) continue;
    const offset = (hit[axis] - (size[axis] - 1) / 2) / (size[axis] / 2);
    if (Math.abs(offset) > most) {
      most = Math.abs(offset);
      best = { axis, side: offset >= 0 ? 1 : -1 };
    }
  }
  return best;
}

/** World direction (y) below which a face counts as the floor face. */
const FLOOR_FACE_Y = -0.7;

/**
 * The face that caves in. A crate that lands hard strikes its floor face; opening
 * that face would trap the boards under the shell and leave the crate looking whole.
 * So a face that points down passes the cave-in to the side nearest the hit.
 */
function caveInFace(hit: Vec3, dims: VoxelDims, rotation: BodyPose['rotation']): Face {
  const face = hitFace(hit, dims);
  const down = rotate(unitAxis(face.axis, face.side), rotation)[1] < FLOOR_FACE_Y;
  return down ? hitFace(hit, dims, face.axis) : face;
}

interface Piece {
  readonly min: Cell;
  readonly dims: VoxelDims;
  readonly voxels: Uint8Array;
  readonly shell?: true;
  /** Unit direction (body space) in which the piece leaves the crate. */
  readonly out: Vec3;
}

/** Copies the source voxels in the box [min, min + size) that `keep` accepts. Null when none are left. */
function slab(source: YardBody, min: Cell, size: Cell, keep: (local: Cell, cell: Cell) => boolean): Uint8Array | null {
  const dims = { x: size[0], y: size[1], z: size[2] };
  const voxels = new Uint8Array(size[0] * size[1] * size[2]);
  let count = 0;
  for (let z = 0; z < size[2]; z++) for (let y = 0; y < size[1]; y++) for (let x = 0; x < size[0]; x++) {
    const cell: Cell = [min[0] + x, min[1] + y, min[2] + z];
    const value = source.voxels[indexOf(source.dims, cell)]!;
    if (value === 0 || !keep([x, y, z], cell)) continue;
    voxels[indexOf(dims, [x, y, z])] = value;
    count += 1;
  }
  return count === 0 ? null : voxels;
}

/** The open shell and the boards of the struck face of a whole crate. */
function caveIn(source: YardBody, face: Face, lod: CrateBreakLod): Piece[] {
  const size = sizeOf(source.dims);
  const layer = face.side > 0 ? size[face.axis] - 1 : 0;
  const onBoundary = (cell: Cell) => cell.some((value, axis) => value === 0 || value === size[axis]! - 1);
  const shellVoxels = slab(source, [0, 0, 0], size, (_, cell) => onBoundary(cell) && cell[face.axis] !== layer);
  if (!shellVoxels) throw new Error(`WRECK_YARD_CRATE_SHELL_EMPTY: ${source.id}`);
  const pieces: Piece[] = [{ min: [0, 0, 0], dims: source.dims, voxels: shellVoxels, shell: true, out: unitAxis(face.axis, -face.side) }];

  // Boards run across the face like the painted ones: rows go up a side face and front to back on the top.
  const rowAxis: Axis = face.axis === 1 ? 2 : 1;
  const longAxis = ([0, 1, 2] as const).find((axis) => axis !== face.axis && axis !== rowAxis)!;
  const boardWidth = lod === 'chunky' ? size[rowAxis] : lod === 'medium' ? CRATE_BREAK.boardVoxels * 2 : CRATE_BREAK.boardVoxels;
  const rows = Math.floor(size[rowAxis] / boardWidth);
  const long = size[longAxis];
  for (let row = 0; row < rows; row++) {
    const min: Cell = [0, 0, 0];
    min[face.axis] = layer;
    min[rowAxis] = row * boardWidth;
    const extent: Cell = [0, 0, 0];
    extent[face.axis] = 1;
    extent[rowAxis] = boardWidth;
    extent[longAxis] = long;
    // Each voxel row of the board splinters at its own length at both ends.
    const trims = Array.from({ length: boardWidth }, (_, strand) => [
      hash(`${source.id}:${row}:${strand}:a`) % (CRATE_BREAK.splinterVoxels + 1),
      hash(`${source.id}:${row}:${strand}:b`) % (CRATE_BREAK.splinterVoxels + 1),
    ] as const);
    const voxels = slab(source, min, extent, (local) => {
      const [start, end] = trims[local[rowAxis]]!;
      return local[longAxis] >= start && local[longAxis] < long - end;
    });
    if (voxels) pieces.push({ min, dims: { x: extent[0], y: extent[1], z: extent[2] }, voxels, out: unitAxis(face.axis, face.side) });
  }
  return pieces;
}

/**
 * Slices a shell into `bands` connected strips along its widest horizontal/non-open axis
 * for medium (3-piece) and chunky (2-piece) shatter LOD while keeping 100% of voxels and crate art.
 */
function burstBands(source: YardBody, bands: 2 | 3): Piece[] {
  const size = sizeOf(source.dims);
  const sliceAxis: Axis = size[0] >= size[2] ? 0 : 2;
  const total = size[sliceAxis];
  const pieces: Piece[] = [];
  for (let band = 0; band < bands; band += 1) {
    const start = Math.floor((band * total) / bands);
    const end = Math.floor(((band + 1) * total) / bands);
    if (end <= start) continue;
    const lo: Cell = [Infinity, Infinity, Infinity];
    const hi: Cell = [-Infinity, -Infinity, -Infinity];
    for (let z = 0; z < size[2]; z++) for (let y = 0; y < size[1]; y++) for (let x = 0; x < size[0]; x++) {
      const cell: Cell = [x, y, z];
      if (cell[sliceAxis]! < start || cell[sliceAxis]! >= end) continue;
      if (source.voxels[indexOf(source.dims, cell)] === 0) continue;
      for (const axis of [0, 1, 2] as const) { lo[axis] = Math.min(lo[axis], cell[axis]); hi[axis] = Math.max(hi[axis], cell[axis]); }
    }
    if (lo[0] === Infinity) continue;
    const extent: Cell = [hi[0] - lo[0] + 1, hi[1] - lo[1] + 1, hi[2] - lo[2] + 1];
    const voxels = slab(source, lo, extent, () => true);
    if (voxels) {
      const dir = band === 0 ? -1 : band === bands - 1 ? 1 : 0;
      const out: Vec3 = dir === 0 ? [0, 1, 0] : unitAxis(sliceAxis, dir);
      pieces.push({ min: lo, dims: { x: extent[0], y: extent[1], z: extent[2] }, voxels, out });
    }
  }
  return pieces;
}

/** The walls of a shell. Each voxel on an edge goes to the first wall in WALL_ORDER that holds it. */
function burst(source: YardBody, lod: CrateBreakLod): Piece[] {
  if (lod === 'chunky') return burstBands(source, 2);
  if (lod === 'medium') return burstBands(source, 3);
  const origin = source.crateOrigin ?? [0, 0, 0];
  const size = sizeOf(source.dims);
  const wallOf = (cell: Cell): Face | undefined => WALL_ORDER.find((face) => {
    const crateCell = cell[face.axis]! + origin[face.axis]!;
    return crateCell === (face.side > 0 ? SHIPPING_CRATE_EDGE_VOXELS - 1 : 0);
  });
  const pieces: Piece[] = [];
  for (const face of WALL_ORDER) {
    // The bounding box of the voxels that this wall claims.
    const lo: Cell = [Infinity, Infinity, Infinity];
    const hi: Cell = [-Infinity, -Infinity, -Infinity];
    for (let z = 0; z < size[2]; z++) for (let y = 0; y < size[1]; y++) for (let x = 0; x < size[0]; x++) {
      const cell: Cell = [x, y, z];
      if (source.voxels[indexOf(source.dims, cell)] === 0 || wallOf(cell) !== face) continue;
      for (const axis of [0, 1, 2] as const) { lo[axis] = Math.min(lo[axis], cell[axis]); hi[axis] = Math.max(hi[axis], cell[axis]); }
    }
    if (lo[0] === Infinity) continue;
    const extent: Cell = [hi[0] - lo[0] + 1, hi[1] - lo[1] + 1, hi[2] - lo[2] + 1];
    const voxels = slab(source, lo, extent, (_, cell) => wallOf(cell) === face);
    if (voxels) pieces.push({ min: lo, dims: { x: extent[0], y: extent[1], z: extent[2] }, voxels, out: unitAxis(face.axis, face.side) });
  }
  return pieces;
}

export interface CrateBreakImpact {
  /** Unit vector pointing away from the struck surface toward the crate. */
  readonly away: Vec3;
  /** Overlap depth reported by the contact solver (m). */
  readonly penetration: number;
}

/**
 * Breaks a whole crate (a cave-in at the face nearest `hitVoxel`, voxel space) or
 * a shell (a burst into its walls). Each piece keeps the crate's material, bay,
 * and faces, and records where it sat in the crate, so it keeps its art.
 */
export function breakCrate(
  source: YardBody,
  pose: BodyPose,
  hitVoxel: Vec3,
  serial: number,
  frame: number,
  impact?: CrateBreakImpact,
  lod: CrateBreakLod = 'full',
  keepPhysicalSplinters = true,
): CrateBreakResult {
  const whole = source.renderModel === 'shipping-crate' && voxelStats(source.voxels).occupiedCount === source.voxels.length;
  if (!source.storageBay || (!whole && !source.crateShell)) throw new Error(`WRECK_YARD_CRATE_NOT_BREAKABLE: ${source.id}`);
  const pieces = whole ? caveIn(source, caveInFace(hitVoxel, source.dims, pose.rotation), lod) : burst(source, lod);
  // The crate break cue still draws splinters when they have no physics bodies.
  const physical = keepPhysicalSplinters ? pieces : whole
    ? pieces.filter((piece) => piece.shell)
    : [pieces.reduce((largest, piece) => voxelStats(piece.voxels).occupiedCount > voxelStats(largest.voxels).occupiedCount ? piece : largest)];
  const origin = source.crateOrigin ?? [0, 0, 0];
  const size = sizeOf(source.dims);
  const away = impact ? normalize(impact.away) : null;
  const clearance = away ? scale(away, Math.min(Math.max(0, impact!.penetration) + 0.02, 0.14)) : [0, 0, 0] as Vec3;
  let nextSerial = serial;
  const fragments = physical.map((piece, index) => {
    const pieceSize = sizeOf(piece.dims);
    const localCenter: Vec3 = [0, 1, 2].map((axis) => (piece.min[axis]! + pieceSize[axis]! / 2 - size[axis]! / 2) * VOXEL_SIZE) as unknown as Vec3;
    let out = rotate(piece.out, pose.rotation);
    if (away) {
      const intoSurface = dot(out, away);
      // Never drive splinter boards into the wall they just struck; rebound them outward instead.
      if (intoSurface < 0) out = add(out, scale(away, -2 * intoSurface));
    }
    const spread = (hash(`${source.id}:${index}:speed`) % 1000) / 1000;
    // The shell keeps its motion. Boards and walls leave outward and a little up, and tumble.
    const push = piece.shell ? 0 : CRATE_BREAK.burstSpeed * (0.8 + 0.4 * spread);
    const direction = normalize(add(out, [0, 0.25, 0]));
    const spin = piece.shell ? [0, 0, 0] as Vec3 : scale([direction[2] * 2.4, (spread - 0.5) * 3, -direction[0] * 2.4], DT);
    let linearVelocity = add(pose.linearVelocity, scale(direction, push * DT));
    if (away) {
      const inward = dot(linearVelocity, away);
      if (inward < 0) linearVelocity = add(linearVelocity, scale(away, -1.35 * inward));
    }
    const id = `${source.id}-p${nextSerial}`;
    nextSerial += 1;
    const body: YardBody = {
      id,
      label: source.label,
      material: source.material,
      dims: piece.dims,
      voxels: piece.voxels,
      motion: 'dynamic',
      buoyancy: source.buoyancy,
      anchorFaces: [],
      impactCooldownUntil: frame + IMPACT_COOLDOWN_TICKS,
      heat: source.heat
        ? { frame: source.heat.frame, at: [source.heat.at[0] - piece.min[0], source.heat.at[1] - piece.min[1], source.heat.at[2] - piece.min[2]] }
        : null,
      storageBay: source.storageBay,
      crateFaces: source.crateFaces,
      crateOrigin: [origin[0] + piece.min[0], origin[1] + piece.min[1], origin[2] + piece.min[2]],
      ...(piece.shell ? { crateShell: true as const } : {}),
    };
    const inheritMotion = Boolean(piece.shell && !away);
    const physics = makePhysicsBody(body, {
      position: add(add(pose.position, rotate(localCenter, pose.rotation)), clearance),
      rotation: pose.rotation,
      linearVelocity,
      angularVelocity: add(pose.angularVelocity, spin),
    });
    return { body, physics, ...(inheritMotion ? { inheritMotion: true } : {}) };
  });
  return { fragments, nextSerial };
}
