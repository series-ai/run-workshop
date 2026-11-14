/**
 * @file urbanGrid.ts — deterministic 2D superblock, avenue, trench, ground deck, and parcel grid.
 *
 * Pure, GL-free, and pinned to skyMath + DeterministicRandom so both Node and browser peers derive
 * the exact same 2D metropolis across [-9600, 9600]^2 (plus outer rim taper to 10.6 km).
 *
 * Each parcel is one building site. Its district kit sets the lot count, the street and alley
 * widths, the coverage, the yaw share, and the building forms. The forms and their stages are
 * built in world/urbanMasses.ts.
 */
import { DeterministicRandom } from '@series-inc/rundot-syncplay';
import { CANYON_LOOP_LENGTH_M, warpCanyon, type WarpOut } from '../render/canyonWarp';
import {
  deriveCityDistrictField,
  queryDistrictFieldAt,
  type SkyriverCityDistrictField,
} from './districtField';
import { skyMath } from './pinnedMath';
import {
  URBAN_DECK_INSET_M,
  urbanLotCentreOffsetM,
  urbanLotSpanM,
  type UrbanStreetNumbers,
} from './urbanStreetLight';

const VOID_BASE_Y = -2600;
const CHASM_SAMPLES = 160;
const CHASM_TRENCH_HALF_WIDTH_M = 420;

export const URBAN_GRID_HALF_EXTENT_M = 9600;
export const URBAN_GRID_RIM_EXTENT_M = 10880;
export const URBAN_MACRO_CELL_M = 640;
export const URBAN_SPATIAL_CELL_M = 256;

// cx, cz, width, depth, deckY, trenchFloorY, lotsPerSide, alleyWidthM, streetWidthM, lampSpacingM
const DECK_FLOAT_STRIDE = 10;
const DECK_UINT16_STRIDE = 2; // districtIndex, basinIndex
const PARCEL_FLOAT_STRIDE = 7; // x, z, width, depth, groundY, yawRad, totalHeight
const PARCEL_UINT32_STRIDE = 4; // materialOwnerPacked, seed, districtBasinPacked, formIndex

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
    const band = q.archetype.kit.ground.trenchRatio * 0.45;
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
  /** The street numbers the grid used for this tile. The lot layout and the lamps read them. */
  readonly streetGrid: UrbanStreetNumbers;
}

/** One parcel: the site of one building. Its form and stages are built in urbanMasses.ts. */
export interface SkyriverUrbanParcelSpec {
  readonly index: number;
  /** Parcel centre, world x and z. The stage offsets are measured from this point. */
  readonly x: number;
  readonly z: number;
  /** Parcel footprint, metres, before the stage scales. */
  readonly width: number;
  readonly depth: number;
  readonly groundY: number;
  /** Building yaw, radians. The building turns about the parcel centre. */
  readonly yawRad: number;
  /** Total building height, metres. It is never above the form's maximum. */
  readonly height: number;
  /** Index into the district kit's massing list. */
  readonly formIndex: number;
  /** 32-bit seed for the stage details of this building. */
  readonly seed: number;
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

function align8(n: number): number {
  return (n + 7) & ~7;
}

function hash01(n: number): number {
  const s = skyMath.sin(n * 127.1 + 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

/**
 * The tallest total height allowed at this distance from the tour chasm, metres. Planner decision,
 * 2026-11-14: 78 m under 510 m, 150 m under 580 m, 340 m under 720 m. Past 720 m there is no limit,
 * so tall spires only start there. The form maximum still applies on top of this.
 */
function chasmSafeHeightM(chasmDistM: number): number {
  if (chasmDistM < 510) return 78;
  if (chasmDistM < 580) return 150;
  if (chasmDistM < 720) return 340;
  return Infinity;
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
  streetGrid: UrbanStreetNumbers;
}

type RawParcel = Omit<SkyriverUrbanParcelSpec, 'index'>;

const urbanGridCache = new Map<number, SkyriverUrbanGrid>();

/** Draws one index with probability proportional to its weight. */
function drawWeightedIndex(random: DeterministicRandom, weights: readonly number[]): number {
  let total = 0;
  for (const weight of weights) total += weight;
  const target = (random.nextInt(0, 999_999) / 1_000_000) * total;
  let acc = 0;
  for (let i = 0; i < weights.length; i += 1) {
    acc += weights[i]!;
    if (target < acc) return i;
  }
  return weights.length - 1;
}

export function deriveCityUrbanGrid(seed: number): SkyriverUrbanGrid {
  const cached = urbanGridCache.get(seed);
  if (cached !== undefined) return cached;

  const field = deriveCityDistrictField(seed);
  const random = new DeterministicRandom(seed).fork('skyriver.city.urbanGrid');
  const unit = (): number => random.nextInt(0, 1000) / 1000;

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

    const kit = q.archetype.kit;

    // Rim cells and cells close to the tour chasm keep one lot. The other tiles get the kit's lot
    // count, scaled to the tile size: a quarter tile gets half of it, rounded up.
    const isCloseInner = chasmDist < 510;
    const lotsPerSide = isRim || isCloseInner
      ? 1
      : Math.max(1, Math.ceil((kit.parcel.lotsPerCellSide * cellSize) / URBAN_MACRO_CELL_M));
    const streetGrid: UrbanStreetNumbers = Object.freeze({
      lotsPerSide,
      alleyWidthM: kit.parcel.alleyWidthM,
      streetWidthM: kit.parcel.streetWidthM,
      lampSpacingM: kit.ground.lampSpacingM,
    });

    // Emit contiguous collidable ground deck below avenues and parcels.
    const deckSpan = cellSize - URBAN_DECK_INSET_M;
    const deckY = kit.ground.groundDeckY;
    decks.push({
      cx,
      cz,
      width: deckSpan,
      depth: deckSpan,
      deckY,
      trenchFloorY: kit.ground.trenchFloorY,
      districtIndex: q.archetypeIndex,
      basinIndex: q.basinId,
      streetGrid,
    });

    const lotSpan = urbanLotSpanM(cellSize, streetGrid);
    const [coverageMin, coverageMax] = kit.parcel.coverage;

    const distFromOrigin = skyMath.hypot(cx, cz);
    const rimAtten = isRim ? Math.max(0.35, 1 - (distFromOrigin - URBAN_GRID_HALF_EXTENT_M) / 2200) : 1;

    for (let px = 0; px < lotsPerSide; px += 1) {
      for (let pz = 0; pz < lotsPerSide; pz += 1) {
        const lotX = cx + urbanLotCentreOffsetM(px, cellSize, streetGrid);
        const lotZ = cz + urbanLotCentreOffsetM(pz, cellSize, streetGrid);
        // Never build a parcel inside the chasm border buffer; skip the lot if it is too close.
        const pChasm = tourChasmDistanceM(lotX, lotZ);
        if (lotsPerSide > 1 && pChasm < 480) continue;

        const width = lotSpan * (coverageMin + (coverageMax - coverageMin) * unit());
        const depth = lotSpan * (coverageMin + (coverageMax - coverageMin) * unit());
        const jitterX = (random.nextInt(-1000, 1000) / 1000) * Math.max(0, (lotSpan - width) * 0.28);
        const jitterZ = (random.nextInt(-1000, 1000) / 1000) * Math.max(0, (lotSpan - depth) * 0.28);
        const x = lotX + jitterX;
        const z = lotZ + jitterZ;

        const formIndex = drawWeightedIndex(random, kit.massing.map((form) => form.weight));
        const form = kit.massing[formIndex]!;
        const [minHeight, maxHeight] = form.heightM;
        const rawHeight = minHeight + unit() * (maxHeight - minHeight);
        const height = Math.min(
          maxHeight,
          chasmSafeHeightM(pChasm),
          Math.max(24, rawHeight * (0.7 + 0.3 * rimAtten)),
        );

        const yawed = unit() < kit.parcel.yawShare;
        const yawSlot = random.nextInt(0, 3);
        const yawRad = yawed ? ((yawSlot * 0.5 + 0.25) * Math.PI) * 0.5 : 0;

        const buildingSeed = random.nextUint32();
        const materialOwner = hash01(x * 0.0173 + z * 0.00411 + 0.5 + q.archetypeIndex * 0.13);

        parcels.push({
          x,
          z,
          width,
          depth,
          groundY: deckY,
          yawRad,
          height,
          formIndex,
          seed: buildingSeed,
          materialOwner,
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
      const trenchRatio = q.archetype.kit.ground.trenchRatio;
      const nearTrenchEdge =
        chasmDist < 840 ||
        (chasmDist >= 640 &&
          trenchRatio > 0.08 &&
          canalBandDistance(cx, cz) < trenchRatio * 0.45 + 0.22);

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
    deckFloat64[f + 6] = d.streetGrid.lotsPerSide;
    deckFloat64[f + 7] = d.streetGrid.alleyWidthM;
    deckFloat64[f + 8] = d.streetGrid.streetWidthM;
    deckFloat64[f + 9] = d.streetGrid.lampSpacingM;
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
    parcelFloat64[f + 5] = p.yawRad;
    parcelFloat64[f + 6] = p.height;
    const u = i * PARCEL_UINT32_STRIDE;
    parcelUint32[u] = Math.round(p.materialOwner * 1_000_000) >>> 0;
    parcelUint32[u + 1] = p.seed >>> 0;
    parcelUint32[u + 2] = ((p.districtIndex & 0xffff) | ((p.basinIndex & 0xffff) << 16)) >>> 0;
    parcelUint32[u + 3] = p.formIndex >>> 0;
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
    streetGrid: Object.freeze({
      lotsPerSide: grid.deckFloat64[f + 6]!,
      alleyWidthM: grid.deckFloat64[f + 7]!,
      streetWidthM: grid.deckFloat64[f + 8]!,
      lampSpacingM: grid.deckFloat64[f + 9]!,
    }),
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
    yawRad: grid.parcelFloat64[f + 5]!,
    height: grid.parcelFloat64[f + 6]!,
    formIndex: grid.parcelUint32[u + 3]!,
    seed: grid.parcelUint32[u + 1]!,
    materialOwner: grid.parcelUint32[u]! / 1_000_000,
    districtIndex: packed & 0xffff,
    basinIndex: (packed >>> 16) & 0xffff,
  };
}
