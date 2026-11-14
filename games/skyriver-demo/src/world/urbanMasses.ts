/**
 * @file urbanMasses.ts — the urban building boxes of one seed, derived from the 2D urban grid.
 *
 * The grid (world/urbanGrid.ts) lays out ground decks and parcels. This module turns them into
 * drawn masses. Each deck becomes one ground box. Each parcel becomes a base box, and then an
 * optional upper box and an optional spire box. Every box is world-space: its x and z are the
 * world position, and the canyon warp does not move it.
 *
 * The urban masses are a separate family. No avenue stage reads them. The avenue mass list
 * (deriveCityMasses), its trims, its facade faces and its attachments stay exactly as they were.
 * The renderer and the collision rows add these boxes after every avenue entry, through
 * deriveDrawnTowerMasses and deriveDrawnComponents in world/cityGeometry.ts.
 *
 * A box is dropped in three cases:
 * - It comes within the route clearance of the tour (isMassRouteBlocked, the avenue's own probe).
 * - It comes within URBAN_AVENUE_MARGIN_M of an avenue row. The test uses the stored world bounds
 *   of each row (the same bounds as layout.boxes), and the two boxes must overlap in height. The
 *   avenue rows are the drawn rows and the neon sign boards.
 * - Its base or upper box was dropped. A spire never stands on a dropped upper.
 *
 * This module returns plain records. It creates no GL object.
 */
import {
  buildingSeedOf,
  deriveAvenueDrawnComponents,
  deriveNeonSignBlockerRows,
  fail,
  isMassRouteBlocked,
  SKYRIVER_CITY_VOID_BASE_Y,
  type SkyriverMass,
} from './cityGeometry';
import { SKYRIVER_COMPONENT_TOWER } from './componentKind';
import { deriveRawCityLayout, presentRawCityLayout } from './layout';
import { encodePhysicalComponent } from './physicalEncoding';
import type { SkyriverSolidComponent } from './solidQuery';
import {
  CitySpatialGrid2D,
  deriveCityUrbanGrid,
  readUrbanGroundDeck,
  readUrbanParcel,
  type SkyriverUrbanGrid,
} from './urbanGrid';

/** An urban box keeps this much horizontal clear space from every avenue row. */
export const URBAN_AVENUE_MARGIN_M = 24;

/** One tint per district archetype, for the ground decks. Index = district index. */
const DECK_TINTS: readonly number[] = Object.freeze([0x1c1f28, 0x282f38, 0x24201c, 0x241c23, 0x2d2c28, 0x1d2823]);

export type UrbanMassKind = 'deck' | 'base' | 'upper' | 'spire';

/** How many boxes of one kind were dropped, and why. */
export interface UrbanRejectCounts {
  /** Dropped because the box comes within the route clearance of the tour. */
  readonly route: number;
  /** Dropped because the box comes within the avenue margin of an avenue row. */
  readonly avenue: number;
  /** Dropped because its base or upper box was dropped. */
  readonly parent: number;
}

export interface UrbanMassReport {
  readonly masses: readonly SkyriverMass[];
  readonly kept: Readonly<Record<UrbanMassKind, number>>;
  readonly rejected: Readonly<Record<UrbanMassKind, UrbanRejectCounts>>;
}

interface MassBuilder {
  readonly avenue: CitySpatialGrid2D<SkyriverSolidComponent>;
  readonly masses: SkyriverMass[];
  readonly kept: Record<UrbanMassKind, number>;
  readonly rejected: Record<UrbanMassKind, { route: number; avenue: number; parent: number }>;
}

const urbanReportCache = new Map<number, UrbanMassReport>();
const avenueIndexCache = new Map<number, CitySpatialGrid2D<SkyriverSolidComponent>>();

/**
 * Derives the urban masses for one seed, in grid order: each deck, then each parcel's base, upper
 * and spire. The result is cached per seed and frozen.
 *
 * A deck has `crownRole: 'ordinary-dark-crown'`, so the renderer draws it without windows.
 */
export function deriveUrbanMasses(seed: number): readonly SkyriverMass[] {
  return deriveUrbanMassReport(seed).masses;
}

/** The urban masses for one seed, with the number of kept and dropped boxes of each kind. */
export function deriveUrbanMassReport(seed: number): UrbanMassReport {
  const cached = urbanReportCache.get(seed);
  if (cached !== undefined) return cached;
  const grid = deriveCityUrbanGrid(seed);
  const builder: MassBuilder = {
    avenue: deriveAvenueIndex(seed),
    masses: [],
    kept: { deck: 0, base: 0, upper: 0, spire: 0 },
    rejected: {
      deck: { route: 0, avenue: 0, parent: 0 },
      base: { route: 0, avenue: 0, parent: 0 },
      upper: { route: 0, avenue: 0, parent: 0 },
      spire: { route: 0, avenue: 0, parent: 0 },
    },
  };
  addDeckMasses(seed, grid, builder);
  addParcelMasses(grid, builder);
  const report: UrbanMassReport = Object.freeze({
    masses: Object.freeze(builder.masses),
    kept: Object.freeze({ ...builder.kept }),
    rejected: Object.freeze({
      deck: Object.freeze({ ...builder.rejected.deck }),
      base: Object.freeze({ ...builder.rejected.base }),
      upper: Object.freeze({ ...builder.rejected.upper }),
      spire: Object.freeze({ ...builder.rejected.spire }),
    }),
  });
  urbanReportCache.set(seed, report);
  return report;
}

/** Test-only: forget the cached masses, so a test can check a fresh derivation. */
export function clearUrbanMassCacheForTests(): void {
  urbanReportCache.clear();
  avenueIndexCache.clear();
}

/**
 * Forgets the urban masses of one seed. The snapshot install calls this, because the urban masses
 * depend on the avenue rows, and those rows are replaced by the install.
 */
export function forgetUrbanMassesForSeed(seed: number): void {
  urbanReportCache.delete(seed);
  avenueIndexCache.delete(seed);
}

/**
 * The avenue rows as a spatial index, keyed by their stored world bounds. The rows are the avenue
 * drawn rows and the neon sign boards, encoded exactly as layout.boxes encodes them. The avenue is
 * derived here from the raw layout, so this never reads an urban row, and it does not recurse.
 */
function deriveAvenueIndex(seed: number): CitySpatialGrid2D<SkyriverSolidComponent> {
  const cached = avenueIndexCache.get(seed);
  if (cached !== undefined) return cached;
  const layout = presentRawCityLayout(deriveRawCityLayout(seed));
  const index = new CitySpatialGrid2D<SkyriverSolidComponent>();
  const rows = [...deriveAvenueDrawnComponents(layout), ...deriveNeonSignBlockerRows(layout)];
  for (const row of rows.map(encodePhysicalComponent)) {
    index.insertAabb(row, row.minX, row.maxX, row.minZ, row.maxZ);
  }
  avenueIndexCache.set(seed, index);
  return index;
}

/**
 * The stored bounds of a mass, encoded as its drawn row. A world-space box keeps its own x and z,
 * and its heading is its yaw. This matches the row that deriveDrawnComponents appends.
 */
function massRow(mass: SkyriverMass): SkyriverSolidComponent {
  // The source index only sets the row id. The bounds do not depend on it.
  return encodePhysicalComponent({
    sourceKind: SKYRIVER_COMPONENT_TOWER,
    sourceIndex: 0,
    x: mass.x,
    y: mass.y0 + mass.height * 0.5,
    z: mass.z,
    sx: mass.width,
    sy: mass.height,
    sz: mass.depth,
    headingRad: mass.yawRad ?? 0,
  });
}

/**
 * True when the box is within the avenue margin of an avenue row. The two boxes must overlap in
 * height, and their horizontal gap must be less than the margin.
 */
function comesNearAvenue(avenue: CitySpatialGrid2D<SkyriverSolidComponent>, box: SkyriverSolidComponent): boolean {
  const m = URBAN_AVENUE_MARGIN_M;
  let near = false;
  avenue.forEachInAabb(box.minX - m, box.maxX + m, box.minZ - m, box.maxZ + m, other => {
    if (near) return;
    if (!(other.minY < box.maxY && box.minY < other.maxY)) return;
    const gapX = Math.max(0, other.minX - box.maxX, box.minX - other.maxX);
    const gapZ = Math.max(0, other.minZ - box.maxZ, box.minZ - other.maxZ);
    if (Math.hypot(gapX, gapZ) < m) near = true;
  });
  return near;
}

/** Keeps a mass unless it is dropped by the route rule or the avenue rule. Returns true when kept. */
function keep(builder: MassBuilder, kind: UrbanMassKind, mass: SkyriverMass): boolean {
  if (isMassRouteBlocked(mass)) {
    builder.rejected[kind].route += 1;
    return false;
  }
  if (comesNearAvenue(builder.avenue, massRow(mass))) {
    builder.rejected[kind].avenue += 1;
    return false;
  }
  builder.masses.push(mass);
  builder.kept[kind] += 1;
  return true;
}

function addDeckMasses(seed: number, grid: SkyriverUrbanGrid, builder: MassBuilder): void {
  for (let di = 0; di < grid.deckCount; di += 1) {
    const deck = readUrbanGroundDeck(grid, di);
    const height = deck.deckY - SKYRIVER_CITY_VOID_BASE_Y;
    if (height <= 1) continue;
    const tint = DECK_TINTS[deck.districtIndex];
    if (tint === undefined) fail(`SKYRIVER_URBAN_DECK_DISTRICT:${seed}:${deck.index}:${deck.districtIndex}`);
    const deckSeed = Math.fround(buildingSeedOf(deck.cx, deck.cz));
    keep(builder, 'deck', {
      x: deck.cx,
      y0: SKYRIVER_CITY_VOID_BASE_Y,
      z: deck.cz,
      width: deck.width,
      height,
      depth: deck.depth,
      tint,
      layer: 0,
      anchorV: deck.cz,
      building: deckSeed,
      materialOwner: deckSeed,
      crownRole: 'ordinary-dark-crown',
      worldSpace: true,
    });
  }
}

function addParcelMasses(grid: SkyriverUrbanGrid, builder: MassBuilder): void {
  for (let pi = 0; pi < grid.parcelCount; pi += 1) {
    const p = readUrbanParcel(grid, pi);
    const common = {
      x: p.x,
      z: p.z,
      tint: p.tint,
      layer: 0,
      anchorV: p.z,
      building: p.materialOwner,
      materialOwner: p.materialOwner,
      worldSpace: true as const,
      ...(p.yawRad === 0 ? {} : { yawRad: p.yawRad }),
    };

    // The base is the parcel. If it is dropped, the upper and the spire are dropped with it.
    const base: SkyriverMass = { ...common, y0: p.groundY - 2, width: p.width, height: p.height + 2, depth: p.depth };
    if (!keep(builder, 'base', base)) {
      if (p.upperHeight > 0) builder.rejected.upper.parent += 1;
      if (p.spireHeight > 0) builder.rejected.spire.parent += 1;
      continue;
    }

    // Each tier steps in from the one below. A dropped upper also drops its spire. A spire
    // without an upper stands on the base.
    let topY = p.groundY + p.height;
    let topW = p.width;
    let topD = p.depth;
    let upperStands = true;
    if (p.upperHeight > 0) {
      const uw = Math.max(20, p.width * (0.64 + (pi % 5) * 0.04));
      const ud = Math.max(20, p.depth * (0.64 + ((pi + 2) % 5) * 0.04));
      const upper: SkyriverMass = { ...common, y0: topY - 1, width: uw, height: p.upperHeight + 1, depth: ud, stepBottom: true };
      if (keep(builder, 'upper', upper)) {
        topY += p.upperHeight;
        topW = uw;
        topD = ud;
      } else {
        upperStands = false;
      }
    }
    if (p.spireHeight > 0) {
      if (!upperStands) {
        builder.rejected.spire.parent += 1;
        continue;
      }
      const sw = Math.max(12, topW * 0.56);
      const sd = Math.max(12, topD * 0.56);
      keep(builder, 'spire', { ...common, y0: topY - 1, width: sw, height: p.spireHeight + 1, depth: sd, stepBottom: true });
    }
  }
}
