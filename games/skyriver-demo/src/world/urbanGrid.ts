/**
 * @file urbanGrid.ts — deterministic 2D superblock, avenue, trench, ground deck, and parcel grid.
 *
 * Pure, GL-free, and pinned to skyMath + DeterministicRandom so both Node and browser peers derive
 * the exact same 2D metropolis across [-9600, 9600]^2 (plus outer rim taper to 10.6 km).
 */
import { DeterministicRandom } from '@series-inc/rundot-syncplay';
import { CANYON_LOOP_LENGTH_M, warpCanyon, type WarpOut } from '../render/canyonWarp';
import {
  SKYRIVER_DISTRICT_ARCHETYPES,
  deriveCityDistrictField,
  queryDistrictFieldAt,
  type SkyriverCityDistrictField,
} from './districtField';
import { skyMath } from './pinnedMath';

const VOID_BASE_Y = -2600;
const CHASM_SAMPLES = 160;
const CHASM_TRENCH_HALF_WIDTH_M = 420;

export const URBAN_GRID_HALF_EXTENT_M = 9600;
export const URBAN_GRID_RIM_EXTENT_M = 10880;
export const URBAN_MACRO_CELL_M = 640;
export const URBAN_SPATIAL_CELL_M = 256;

const DECK_FLOAT_STRIDE = 6; // cx, cz, width, depth, deckY, trenchFloorY
const DECK_UINT16_STRIDE = 2; // districtIndex, basinIndex
const PARCEL_FLOAT_STRIDE = 9; // x, z, width, depth, groundY, height, upperHeight, spireHeight, yawRad
const PARCEL_UINT32_STRIDE = 3; // tint, materialOwnerPacked, districtBasinPacked

interface ChasmSegment {
  readonly ax: number;
  readonly az: number;
  readonly bx: number;
  readonly bz: number;
  readonly dx: number;
  readonly dz: number;
  readonly lenSq: number;
}

const TOUR_CHASM_SEGMENTS: readonly ChasmSegment[] = (() => {
  const pts: { x: number; z: number }[] = [];
  const out: WarpOut = { x: 0, z: 0, heading: 0 };
  for (let i = 0; i < CHASM_SAMPLES; i += 1) {
    warpCanyon(0, (i * CANYON_LOOP_LENGTH_M) / CHASM_SAMPLES, out);
    pts.push({ x: out.x, z: out.z });
  }
  const segs: ChasmSegment[] = [];
  for (let i = 0; i < CHASM_SAMPLES; i += 1) {
    const a = pts[i]!;
    const b = pts[(i + 1) % CHASM_SAMPLES]!;
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    segs.push({ ax: a.x, az: a.z, bx: b.x, bz: b.z, dx, dz, lenSq: dx * dx + dz * dz });
  }
  return Object.freeze(segs);
})();

/** Minimum planar distance (metres) from world (x, z) to the 12.8 km tour chasm centerline. */
export function tourChasmDistanceM(x: number, z: number): number {
  let minSq = Infinity;
  for (let i = 0; i < TOUR_CHASM_SEGMENTS.length; i += 1) {
    const s = TOUR_CHASM_SEGMENTS[i]!;
    const tRaw = s.lenSq > 0 ? ((x - s.ax) * s.dx + (z - s.az) * s.dz) / s.lenSq : 0;
    const t = tRaw < 0 ? 0 : tRaw > 1 ? 1 : tRaw;
    const px = s.ax + t * s.dx;
    const pz = s.az + t * s.dz;
    const ex = x - px;
    const ez = z - pz;
    const dSq = ex * ex + ez * ez;
    if (dSq < minSq) minSq = dSq;
  }
  return skyMath.sqrt(minSq);
}

/** Deterministic canal trench noise in [0, 1.45] across world (x, z). */
function canalBandDistance(x: number, z: number): number {
  const w =
    skyMath.sin(x * 0.00088 + 1.45 * skyMath.sin(z * 0.00053)) +
    0.45 * skyMath.cos(z * 0.00093 - 1.2 * skyMath.sin(x * 0.00049));
  return Math.abs(w);
}

export interface DesignatedTrenchResult {
  readonly trench: boolean;
  readonly kind: 'tour-chasm' | 'canal' | 'none';
}

/** True inside the central tour chasm or a district's designated abyssal shipping/waterway canal. */
export function isDesignatedTrenchAt(
  x: number,
  z: number,
  field?: SkyriverCityDistrictField,
): DesignatedTrenchResult {
  const chasmDist = tourChasmDistanceM(x, z);
  if (chasmDist < CHASM_TRENCH_HALF_WIDTH_M) {
    return { trench: true, kind: 'tour-chasm' };
  }
  if (field !== undefined && chasmDist >= 720) {
    const q = queryDistrictFieldAt(field, x, z);
    const band = q.archetype.trenchRatio * 0.45;
    if (band > 0.025 && canalBandDistance(x, z) < band) {
      return { trench: true, kind: 'canal' };
    }
  }
  return { trench: false, kind: 'none' };
}

/** Generic O(1)-cell spatial grid with numeric integer cell keys and stamped deduplication. */
export class CitySpatialGrid2D<T> {
  readonly cellSizeM: number;
  private readonly cells = new Map<number, { readonly item: T; readonly id: number; readonly minX: number; readonly maxX: number; readonly minZ: number; readonly maxZ: number }[]>();
  private nextId = 0;
  private stamp = 1;
  private seen = new Uint32Array(1024);

  constructor(cellSizeM = URBAN_SPATIAL_CELL_M) {
    this.cellSizeM = cellSizeM;
  }

  private keyFor(gx: number, gz: number): number {
    return (gx + 2048) * 4096 + (gz + 2048);
  }

  insertAabb(item: T, minX: number, maxX: number, minZ: number, maxZ: number): number {
    const id = this.nextId++;
    if (id >= this.seen.length) {
      const next = new Uint32Array(this.seen.length * 2);
      next.set(this.seen);
      this.seen = next;
    }
    const cs = this.cellSizeM;
    const gx0 = Math.floor(minX / cs);
    const gx1 = Math.floor(maxX / cs);
    const gz0 = Math.floor(minZ / cs);
    const gz1 = Math.floor(maxZ / cs);
    const entry = { item, id, minX, maxX, minZ, maxZ };
    for (let gx = gx0; gx <= gx1; gx += 1) {
      for (let gz = gz0; gz <= gz1; gz += 1) {
        const key = this.keyFor(gx, gz);
        let list = this.cells.get(key);
        if (list === undefined) {
          list = [];
          this.cells.set(key, list);
        }
        list.push(entry);
      }
    }
    return id;
  }

  forEachInAabb(minX: number, maxX: number, minZ: number, maxZ: number, visitor: (item: T) => void): void {
    this.stamp += 1;
    if (this.stamp >= 0xfffffffe) {
      this.seen.fill(0);
      this.stamp = 1;
    }
    const stamp = this.stamp;
    const cs = this.cellSizeM;
    const gx0 = Math.floor(minX / cs);
    const gx1 = Math.floor(maxX / cs);
    const gz0 = Math.floor(minZ / cs);
    const gz1 = Math.floor(maxZ / cs);
    for (let gx = gx0; gx <= gx1; gx += 1) {
      for (let gz = gz0; gz <= gz1; gz += 1) {
        const list = this.cells.get(this.keyFor(gx, gz));
        if (list === undefined) continue;
        for (let i = 0; i < list.length; i += 1) {
          const entry = list[i]!;
          if (this.seen[entry.id] === stamp) continue;
          if (entry.maxX < minX || entry.minX > maxX || entry.maxZ < minZ || entry.minZ > maxZ) continue;
          this.seen[entry.id] = stamp;
          visitor(entry.item);
        }
      }
    }
  }

  queryRadius(x: number, z: number, radiusM: number): T[] {
    const out: T[] = [];
    this.forEachInAabb(x - radiusM, x + radiusM, z - radiusM, z + radiusM, (item) => {
      out.push(item);
    });
    return out;
  }
}

export interface SkyriverGroundDeckSpec {
  readonly index: number;
  readonly cx: number;
  readonly cz: number;
  readonly width: number;
  readonly depth: number;
  readonly deckY: number;
  readonly trenchFloorY: number;
  readonly districtIndex: number;
  readonly basinIndex: number;
}

export interface SkyriverUrbanParcelSpec {
  readonly index: number;
  readonly x: number;
  readonly z: number;
  readonly width: number;
  readonly depth: number;
  readonly groundY: number;
  readonly height: number;
  readonly upperHeight: number;
  readonly spireHeight: number;
  readonly yawRad: number;
  readonly tint: number;
  readonly materialOwner: number;
  readonly districtIndex: number;
  readonly basinIndex: number;
}

/** Compact columnar 2D metropolis layout packed into one ArrayBuffer for fast hashing & transfer. */
export interface SkyriverUrbanGrid {
  readonly seed: number;
  readonly worldHalfExtentM: number;
  readonly rimHalfExtentM: number;
  readonly macroCellM: number;
  readonly voidBaseY: number;
  readonly deckCount: number;
  readonly parcelCount: number;
  readonly buffer: ArrayBuffer;
  readonly deckFloat64: Float64Array;
  readonly deckUint16: Uint16Array;
  readonly parcelFloat64: Float64Array;
  readonly parcelUint32: Uint32Array;
}

const DISTRICT_TINTS: readonly (readonly number[])[] = Object.freeze([
  [0x3a3242, 0x4b384d, 0x2c3440, 0x5c3954, 0x3f4350], // neon-market
  [0x738290, 0x8795a2, 0x5f6d7b, 0x99a6b2, 0x53606e], // spire-core
  [0x4e433a, 0x5f4e40, 0x3f3934, 0x6b5642, 0x45494d], // foundry-docks
  [0x543e49, 0x684856, 0x44363f, 0x76505e, 0x4c4752], // velvet-terraces
  [0x7b7871, 0x8d887e, 0x686661, 0x9c9589, 0x595b5c], // civic-arcology
  [0x586960, 0x6a7c70, 0x485850, 0x7b8c7d, 0x515f59], // sky-gardens
]);

function align8(n: number): number {
  return (n + 7) & ~7;
}

function hash01(n: number): number {
  const s = skyMath.sin(n * 127.1 + 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

interface RawDeck {
  cx: number;
  cz: number;
  width: number;
  depth: number;
  deckY: number;
  trenchFloorY: number;
  districtIndex: number;
  basinIndex: number;
}

interface RawParcel {
  x: number;
  z: number;
  width: number;
  depth: number;
  groundY: number;
  height: number;
  upperHeight: number;
  spireHeight: number;
  yawRad: number;
  tint: number;
  materialOwner: number;
  districtIndex: number;
  basinIndex: number;
}

const urbanGridCache = new Map<number, SkyriverUrbanGrid>();

export function deriveCityUrbanGrid(seed: number): SkyriverUrbanGrid {
  const cached = urbanGridCache.get(seed);
  if (cached !== undefined) return cached;

  const field = deriveCityDistrictField(seed);
  const random = new DeterministicRandom(seed).fork('skyriver.city.urbanGrid');

  const decks: RawDeck[] = [];
  const parcels: RawParcel[] = [];

  const minIdx = -Math.ceil(URBAN_GRID_RIM_EXTENT_M / URBAN_MACRO_CELL_M);
  const maxIdx = Math.ceil(URBAN_GRID_RIM_EXTENT_M / URBAN_MACRO_CELL_M) - 1;

  const addTile = (
    cx: number,
    cz: number,
    cellSize: number,
    isRim: boolean,
    allowFallbackQuarter: boolean,
  ): void => {
    const chasmDist = tourChasmDistanceM(cx, cz);
    const q = queryDistrictFieldAt(field, cx, cz);
    const trench = isDesignatedTrenchAt(cx, cz, field);
    if (trench.trench) {
      if (allowFallbackQuarter && !isRim) {
        const sub = cellSize * 0.5;
        const quarter = sub * 0.5;
        for (const sx of [-1, 1] as const) {
          for (const sz of [-1, 1] as const) {
            const qx = cx + sx * quarter;
            const qz = cz + sz * quarter;
            const qt = isDesignatedTrenchAt(qx, qz, field);
            if (!qt.trench) {
              addTile(qx, qz, sub, false, false);
            }
          }
        }
      }
      return;
    }

    // Emit contiguous collidable ground deck below avenues and parcels.
    const deckSpan = cellSize - 2;
    const deckY = q.archetype.groundDeckY;
    decks.push({
      cx,
      cz,
      width: deckSpan,
      depth: deckSpan,
      deckY,
      trenchFloorY: q.archetype.trenchFloorY,
      districtIndex: q.archetypeIndex,
      basinIndex: q.basinId,
    });

    // Leave open canyon margin around showcase inner walls so tour loop visibility stays dramatic.
    const isCloseInner = chasmDist < 510;
    const street = q.archetype.streetWidthM;
    const buildableSpan = Math.max(80, cellSize - street);
    const gridN = cellSize >= 500 && !isRim && !isCloseInner ? 2 : 1;
    const alley = gridN > 1 ? Math.min(28, Math.max(16, street * 0.34)) : 0;
    const slotSpan = (buildableSpan - alley * (gridN - 1)) / gridN;
    const tints = DISTRICT_TINTS[q.archetypeIndex] ?? DISTRICT_TINTS[1]!;

    const distFromOrigin = skyMath.hypot(cx, cz);
    const rimAtten = isRim ? Math.max(0.35, 1 - (distFromOrigin - URBAN_GRID_HALF_EXTENT_M) / 2200) : 1;

    for (let px = 0; px < gridN; px += 1) {
      for (let pz = 0; pz < gridN; pz += 1) {
        const slotX = gridN === 1 ? cx : cx + (px - 0.5) * (slotSpan + alley);
        const slotZ = gridN === 1 ? cz : cz + (pz - 0.5) * (slotSpan + alley);
        // Never build a parcel inside the chasm border buffer; push away or shrink if needed,
        // while keeping >=1 building inside every non-trench macro cell for <= 220 m coverage.
        const pChasm = tourChasmDistanceM(slotX, slotZ);
        if (gridN > 1 && pChasm < 480) continue;

        const wRatio = 0.68 + 0.24 * (random.nextInt(0, 1000) / 1000);
        const dRatio = 0.68 + 0.24 * (random.nextInt(0, 1000) / 1000);
        const pw = Math.max(36, Math.min(slotSpan - 4, slotSpan * wRatio));
        const pd = Math.max(36, Math.min(slotSpan - 4, slotSpan * dRatio));
        const jitterX = (random.nextInt(-1000, 1000) / 1000) * Math.max(0, (slotSpan - pw) * 0.28);
        const jitterZ = (random.nextInt(-1000, 1000) / 1000) * Math.max(0, (slotSpan - pd) * 0.28);
        const x = slotX + jitterX;
        const z = slotZ + jitterZ;

        const lowRoll = random.nextInt(0, 1000) / 1000;
        const baseSpan = q.archetype.lowRiseMaxM - q.archetype.lowRiseMinM;
        const rawBaseH = q.archetype.lowRiseMinM + lowRoll * baseSpan;
        // Clamp ground/mid-rise near inner chasm walls so tour sky/camera clearance stays wide.
        const maxChasmSafeH = pChasm < 510 ? 78 : pChasm < 580 ? 150 : 340;
        const height = Math.min(maxChasmSafeH, Math.max(24, rawBaseH * (0.7 + 0.3 * rimAtten)));

        let upperHeight = 0;
        if (!isCloseInner && !isRim && (random.nextInt(0, 1000) / 1000) < 0.56) {
          upperHeight = Math.max(28, height * (0.55 + 0.7 * (random.nextInt(0, 1000) / 1000)));
        }

        let spireHeight = 0;
        if (
          !isCloseInner &&
          pChasm >= 720 &&
          (random.nextInt(0, 1000) / 1000) < q.archetype.spireShare * (isRim ? 0.5 : 1)
        ) {
          const sRoll = random.nextInt(0, 1000) / 1000;
          const spireRaw =
            q.archetype.spireMinM + sRoll * sRoll * (q.archetype.spireMaxM - q.archetype.spireMinM);
          spireHeight = Math.max(60, spireRaw * rimAtten - height - upperHeight);
        }

        const yawRoll = random.nextInt(0, 99);
        const yawRad =
          q.archetypeIndex === 1 && yawRoll < 18
            ? ((random.nextInt(0, 3) * 0.5 + 0.25) * Math.PI) * 0.5
            : 0;

        const tint = tints[random.nextInt(0, tints.length - 1)]!;
        const matOwner = hash01(x * 0.0173 + z * 0.00411 + 0.5 + q.archetypeIndex * 0.13);

        parcels.push({
          x,
          z,
          width: pw,
          depth: pd,
          groundY: deckY,
          height,
          upperHeight,
          spireHeight,
          yawRad,
          tint,
          materialOwner: matOwner,
          districtIndex: q.archetypeIndex,
          basinIndex: q.basinId,
        });
      }
    }
  };

  for (let gx = minIdx; gx <= maxIdx; gx += 1) {
    for (let gz = minIdx; gz <= maxIdx; gz += 1) {
      const cx = (gx + 0.5) * URBAN_MACRO_CELL_M;
      const cz = (gz + 0.5) * URBAN_MACRO_CELL_M;
      const absMax = Math.max(Math.abs(cx), Math.abs(cz));
      const isRim = absMax > URBAN_GRID_HALF_EXTENT_M;
      if (isRim && skyMath.hypot(cx, cz) > URBAN_GRID_RIM_EXTENT_M) continue;

      const chasmDist = tourChasmDistanceM(cx, cz);
      const q = queryDistrictFieldAt(field, cx, cz);
      const nearTrenchEdge =
        chasmDist < 840 ||
        (chasmDist >= 640 &&
          q.archetype.trenchRatio > 0.08 &&
          canalBandDistance(cx, cz) < q.archetype.trenchRatio * 0.45 + 0.22);

      if (!isRim && nearTrenchEdge) {
        const sub = URBAN_MACRO_CELL_M * 0.5;
        const quarter = sub * 0.5;
        for (const sx of [-1, 1] as const) {
          for (const sz of [-1, 1] as const) {
            addTile(cx + sx * quarter, cz + sz * quarter, sub, false, true);
          }
        }
      } else {
        addTile(cx, cz, URBAN_MACRO_CELL_M, isRim, !isRim);
      }
    }
  }

  const deckCount = decks.length;
  const parcelCount = parcels.length;
  const deckFloatBytes = align8(deckCount * DECK_FLOAT_STRIDE * 8);
  const deckUintBytes = align8(deckCount * DECK_UINT16_STRIDE * 2);
  const parcelFloatBytes = align8(parcelCount * PARCEL_FLOAT_STRIDE * 8);
  const parcelUintBytes = align8(parcelCount * PARCEL_UINT32_STRIDE * 4);
  const totalBytes = deckFloatBytes + deckUintBytes + parcelFloatBytes + parcelUintBytes;
  const buffer = new ArrayBuffer(totalBytes);

  const deckFloat64 = new Float64Array(buffer, 0, deckCount * DECK_FLOAT_STRIDE);
  const deckUint16 = new Uint16Array(buffer, deckFloatBytes, deckCount * DECK_UINT16_STRIDE);
  const parcelFloat64 = new Float64Array(
    buffer,
    deckFloatBytes + deckUintBytes,
    parcelCount * PARCEL_FLOAT_STRIDE,
  );
  const parcelUint32 = new Uint32Array(
    buffer,
    deckFloatBytes + deckUintBytes + parcelFloatBytes,
    parcelCount * PARCEL_UINT32_STRIDE,
  );

  for (let i = 0; i < deckCount; i += 1) {
    const d = decks[i]!;
    const f = i * DECK_FLOAT_STRIDE;
    deckFloat64[f] = d.cx;
    deckFloat64[f + 1] = d.cz;
    deckFloat64[f + 2] = d.width;
    deckFloat64[f + 3] = d.depth;
    deckFloat64[f + 4] = d.deckY;
    deckFloat64[f + 5] = d.trenchFloorY;
    const u = i * DECK_UINT16_STRIDE;
    deckUint16[u] = d.districtIndex;
    deckUint16[u + 1] = d.basinIndex;
  }

  for (let i = 0; i < parcelCount; i += 1) {
    const p = parcels[i]!;
    const f = i * PARCEL_FLOAT_STRIDE;
    parcelFloat64[f] = p.x;
    parcelFloat64[f + 1] = p.z;
    parcelFloat64[f + 2] = p.width;
    parcelFloat64[f + 3] = p.depth;
    parcelFloat64[f + 4] = p.groundY;
    parcelFloat64[f + 5] = p.height;
    parcelFloat64[f + 6] = p.upperHeight;
    parcelFloat64[f + 7] = p.spireHeight;
    parcelFloat64[f + 8] = p.yawRad;
    const u = i * PARCEL_UINT32_STRIDE;
    parcelUint32[u] = p.tint >>> 0;
    parcelUint32[u + 1] = Math.round(p.materialOwner * 1_000_000) >>> 0;
    parcelUint32[u + 2] = ((p.districtIndex & 0xffff) | ((p.basinIndex & 0xffff) << 16)) >>> 0;
  }

  const grid: SkyriverUrbanGrid = Object.freeze({
    seed,
    worldHalfExtentM: URBAN_GRID_HALF_EXTENT_M,
    rimHalfExtentM: URBAN_GRID_RIM_EXTENT_M,
    macroCellM: URBAN_MACRO_CELL_M,
    voidBaseY: VOID_BASE_Y,
    deckCount,
    parcelCount,
    buffer,
    deckFloat64,
    deckUint16,
    parcelFloat64,
    parcelUint32,
  });

  urbanGridCache.set(seed, grid);
  return grid;
}

export function readUrbanGroundDeck(grid: SkyriverUrbanGrid, index: number): SkyriverGroundDeckSpec {
  const f = index * DECK_FLOAT_STRIDE;
  const u = index * DECK_UINT16_STRIDE;
  return {
    index,
    cx: grid.deckFloat64[f]!,
    cz: grid.deckFloat64[f + 1]!,
    width: grid.deckFloat64[f + 2]!,
    depth: grid.deckFloat64[f + 3]!,
    deckY: grid.deckFloat64[f + 4]!,
    trenchFloorY: grid.deckFloat64[f + 5]!,
    districtIndex: grid.deckUint16[u]!,
    basinIndex: grid.deckUint16[u + 1]!,
  };
}

export function readUrbanParcel(grid: SkyriverUrbanGrid, index: number): SkyriverUrbanParcelSpec {
  const f = index * PARCEL_FLOAT_STRIDE;
  const u = index * PARCEL_UINT32_STRIDE;
  const packed = grid.parcelUint32[u + 2]!;
  return {
    index,
    x: grid.parcelFloat64[f]!,
    z: grid.parcelFloat64[f + 1]!,
    width: grid.parcelFloat64[f + 2]!,
    depth: grid.parcelFloat64[f + 3]!,
    groundY: grid.parcelFloat64[f + 4]!,
    height: grid.parcelFloat64[f + 5]!,
    upperHeight: grid.parcelFloat64[f + 6]!,
    spireHeight: grid.parcelFloat64[f + 7]!,
    yawRad: grid.parcelFloat64[f + 8]!,
    tint: grid.parcelUint32[u]!,
    materialOwner: grid.parcelUint32[u + 1]! / 1_000_000,
    districtIndex: packed & 0xffff,
    basinIndex: (packed >>> 16) & 0xffff,
  };
}

export function urbanGridDistrictCount(grid: SkyriverUrbanGrid): readonly number[] {
  const counts = new Array<number>(SKYRIVER_DISTRICT_ARCHETYPES.length).fill(0);
  for (let i = 0; i < grid.parcelCount; i += 1) {
    const d = grid.parcelUint32[i * PARCEL_UINT32_STRIDE + 2]! & 0xffff;
    if (d < counts.length) counts[d] = (counts[d] ?? 0) + 1;
  }
  return counts;
}
