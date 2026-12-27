/**
 * @file urbanMasses.ts — the urban building boxes of one seed, derived from the 2D urban grid.
 *
 * The grid (world/urbanGrid.ts) lays out ground decks and parcels. This module turns them into
 * drawn masses. Each deck becomes one ground box. Each parcel becomes one building. The building
 * takes its form from its district kit, and each stage of the form becomes one box. A split stage
 * becomes two boxes side by side. Every box is world-space: its x and z are the world position,
 * and the canyon warp does not move it.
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
 * - A box of a lower stage of its building was dropped. The stages above it are dropped too. A
 *   split stage that loses one box keeps the other box, and the stages above it are dropped.
 *
 * A building is accepted when one of its first-stage boxes is accepted.
 *
 * This module returns plain records. It creates no GL object.
 */
import { DeterministicRandom } from '@series-inc/rundot-syncplay';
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
import {
  SKYRIVER_DISTRICT_ARCHETYPES,
  type SkyriverBuildingForm,
  type SkyriverStageOffset,
} from './districtField';
import { encodePhysicalComponent } from './physicalEncoding';
import { deriveCitySolids } from './solids';
import type { SkyriverSolidComponent } from './solidQuery';
import {
  CitySpatialGrid2D,
  deriveCityUrbanGrid,
  readUrbanGroundDeck,
  readUrbanParcel,
  URBAN_MACRO_CELL_M,
  type SkyriverUrbanGrid,
  type SkyriverUrbanParcelSpec,
} from './urbanGrid';
import type { UrbanDeckFrame } from './urbanStreetLight';

/** An urban box keeps this much horizontal clear space from every avenue row. */
export const URBAN_AVENUE_MARGIN_M = 24;
/** A box is never narrower than this in width or depth, metres. */
const URBAN_BOX_MIN_M = 10;
/** A stage shorter than this merges into the stage below. The first stage is raised to it. */
const URBAN_STAGE_MIN_M = 5;
/** The first stage sinks this far into its ground deck, metres. */
const BASE_SINK_M = 2;
/** Each stage above the first overlaps the stage below by this much, metres. */
const STAGE_SEAM_M = 1;
/** A split stage leaves a gap between its two boxes. The gap is this share of the long axis. */
const SPLIT_GAP_MIN = 0.14;
const SPLIT_GAP_MAX = 0.22;

/** `deck` is a ground deck. `stage` is one box of a building. */
export type UrbanMassKind = 'deck' | 'stage';

/** How many boxes of one kind were dropped, and why. */
export interface UrbanRejectCounts {
  /** Dropped because the box comes within the route clearance of the tour. */
  readonly route: number;
  /** Dropped because the box comes within the avenue margin of an avenue row. */
  readonly avenue: number;
  /** Dropped because a box of a lower stage of its building was dropped. */
  readonly parent: number;
}

/** One box of an accepted building. */
export interface UrbanBuildingBox {
  /** Index of this box in deriveUrbanMasses(seed). */
  readonly massIndex: number;
  /** Stage number of the box, counted from 1 at the first stage. */
  readonly stage: number;
}

/** An accepted urban building. Its boxes are listed bottom to top. */
export interface UrbanBuilding {
  /** Stable id: the index of the parcel in the urban grid. */
  readonly id: number;
  readonly districtIndex: number;
  readonly basinIndex: number;
  readonly formId: string;
  /** Parcel centre, world x and z. The stage offsets are measured from this point. */
  readonly centreX: number;
  readonly centreZ: number;
  readonly yawRad: number;
  /** Parcel footprint, before the stage scales. */
  readonly footprintWidthM: number;
  readonly footprintDepthM: number;
  readonly groundY: number;
  /** Top of the highest accepted box, minus groundY. */
  readonly heightM: number;
  readonly boxes: readonly UrbanBuildingBox[];
}

/** The accepted buildings of one seed, and their ids by macro cell. */
export interface UrbanBuildingIndex {
  readonly buildings: readonly UrbanBuilding[];
  /** The same buildings by id. */
  readonly byId: ReadonlyMap<number, UrbanBuilding>;
  /** Building ids by macro cell. The key comes from urbanCellKey. */
  readonly byCell: ReadonlyMap<string, readonly number[]>;
}

export interface UrbanMassReport {
  readonly masses: readonly SkyriverMass[];
  readonly buildings: readonly UrbanBuilding[];
  readonly kept: Readonly<Record<UrbanMassKind, number>>;
  readonly rejected: Readonly<Record<UrbanMassKind, UrbanRejectCounts>>;
}

interface MassBuilder {
  readonly avenue: CitySpatialGrid2D<SkyriverSolidComponent>;
  readonly masses: SkyriverMass[];
  readonly buildings: UrbanBuilding[];
  readonly kept: Record<UrbanMassKind, number>;
  readonly rejected: Record<UrbanMassKind, { route: number; avenue: number; parent: number }>;
}

/** A rectangle in the building frame. Its centre is measured from the parcel centre. */
interface FrameRect {
  readonly cx: number;
  readonly cz: number;
  readonly w: number;
  readonly d: number;
}

/** One stage of a building before it becomes world masses. */
interface PlannedStage {
  /** Stage number of the form stage that made this stage, counted from 1. */
  readonly stage: number;
  heightM: number;
  readonly boxes: readonly FrameRect[];
}

const urbanReportCache = new Map<number, UrbanMassReport>();
const urbanIndexCache = new Map<number, UrbanBuildingIndex>();
const avenueIndexCache = new Map<number, CitySpatialGrid2D<SkyriverSolidComponent>>();

/**
 * Derives the urban masses for one seed, in grid order: each deck, then each building's boxes
 * from the bottom stage to the top stage. The result is cached per seed and frozen.
 *
 * A deck has `crownRole: 'ordinary-dark-crown'`, so the renderer draws it without windows.
 */
export function deriveUrbanMasses(seed: number): readonly SkyriverMass[] {
  return deriveUrbanMassReport(seed).masses;
}

/** The accepted urban buildings of one seed, bottom-to-top box lists included. */
export function deriveUrbanBuildings(seed: number): readonly UrbanBuilding[] {
  return deriveUrbanBuildingIndex(seed).buildings;
}

/** The accepted urban buildings of one seed, with lookups by id and by macro cell. */
export function deriveUrbanBuildingIndex(seed: number): UrbanBuildingIndex {
  const cached = urbanIndexCache.get(seed);
  if (cached !== undefined) return cached;
  const buildings = deriveUrbanMassReport(seed).buildings;
  const byId = new Map<number, UrbanBuilding>();
  const byCellLists = new Map<string, number[]>();
  for (const building of buildings) {
    byId.set(building.id, building);
    const key = urbanCellKey(
      Math.floor(building.centreX / URBAN_MACRO_CELL_M),
      Math.floor(building.centreZ / URBAN_MACRO_CELL_M),
    );
    const list = byCellLists.get(key);
    if (list === undefined) byCellLists.set(key, [building.id]);
    else list.push(building.id);
  }
  const byCell = new Map<string, readonly number[]>();
  for (const [key, list] of byCellLists) byCell.set(key, Object.freeze(list));
  const index: UrbanBuildingIndex = Object.freeze({ buildings, byId, byCell });
  urbanIndexCache.set(seed, index);
  return index;
}

const urbanDeckIndexCache = new Map<number, (x: number, z: number) => UrbanDeckFrame | undefined>();

/**
 * The deck that holds a point, by world x and z, for one seed. A stage box has no street numbers of its
 * own, so the renderer finds its deck from the box centre. The centre of a box lies inside its parcel, and
 * every parcel lies inside its lot and deck. Decks are indexed by the macro cells they touch. Returns
 * undefined when no deck holds the point. Decks must be square, which the grid guarantees.
 */
export function deriveUrbanDeckIndex(seed: number): (x: number, z: number) => UrbanDeckFrame | undefined {
  const cached = urbanDeckIndexCache.get(seed);
  if (cached !== undefined) return cached;
  const grid = deriveCityUrbanGrid(seed);
  const cellKey = (ix: number, iz: number): string => `${ix},${iz}`;
  const byCell = new Map<string, UrbanDeckFrame[]>();
  for (let di = 0; di < grid.deckCount; di += 1) {
    const deck = readUrbanGroundDeck(grid, di);
    if (deck.width !== deck.depth) fail(`SKYRIVER_URBAN_DECK_NOT_SQUARE:${seed}:${di}`);
    const frame: UrbanDeckFrame = Object.freeze({ cxM: deck.cx, czM: deck.cz, widthM: deck.width, streetGrid: deck.streetGrid });
    const half = deck.width / 2;
    const ix0 = Math.floor((deck.cx - half) / URBAN_MACRO_CELL_M);
    const ix1 = Math.floor((deck.cx + half) / URBAN_MACRO_CELL_M);
    const iz0 = Math.floor((deck.cz - half) / URBAN_MACRO_CELL_M);
    const iz1 = Math.floor((deck.cz + half) / URBAN_MACRO_CELL_M);
    for (let ix = ix0; ix <= ix1; ix += 1) {
      for (let iz = iz0; iz <= iz1; iz += 1) {
        const key = cellKey(ix, iz);
        const list = byCell.get(key);
        if (list === undefined) byCell.set(key, [frame]);
        else list.push(frame);
      }
    }
  }
  const lookup = (x: number, z: number): UrbanDeckFrame | undefined => {
    const list = byCell.get(cellKey(Math.floor(x / URBAN_MACRO_CELL_M), Math.floor(z / URBAN_MACRO_CELL_M)));
    return list?.find((f) => Math.abs(x - f.cxM) <= f.widthM / 2 && Math.abs(z - f.czM) <= f.widthM / 2);
  };
  urbanDeckIndexCache.set(seed, lookup);
  return lookup;
}

/** The key of a macro cell in UrbanBuildingIndex.byCell. The cell indices are floor(x / 640). */
export function urbanCellKey(cellX: number, cellZ: number): string {
  return `${cellX},${cellZ}`;
}

/** The urban masses for one seed, with the number of kept and dropped boxes of each kind. */
export function deriveUrbanMassReport(seed: number): UrbanMassReport {
  const cached = urbanReportCache.get(seed);
  if (cached !== undefined) return cached;
  const grid = deriveCityUrbanGrid(seed);
  const builder: MassBuilder = {
    avenue: deriveAvenueIndex(seed),
    masses: [],
    buildings: [],
    kept: { deck: 0, stage: 0 },
    rejected: {
      deck: { route: 0, avenue: 0, parent: 0 },
      stage: { route: 0, avenue: 0, parent: 0 },
    },
  };
  addDeckMasses(seed, grid, builder);
  addParcelMasses(grid, builder);
  const report: UrbanMassReport = Object.freeze({
    masses: Object.freeze(builder.masses),
    buildings: Object.freeze(builder.buildings),
    kept: Object.freeze({ ...builder.kept }),
    rejected: Object.freeze({
      deck: Object.freeze({ ...builder.rejected.deck }),
      stage: Object.freeze({ ...builder.rejected.stage }),
    }),
  });
  urbanReportCache.set(seed, report);
  return report;
}

/** Installs a precomputed UrbanMassReport for a seed, bound to the active physical solids digest. */
export function installUrbanMassReport(
  seed: number,
  solidsDigest: string,
  report: UrbanMassReport,
): UrbanMassReport {
  const solids = deriveCitySolids(seed);
  if (solidsDigest !== solids.digest) {
    fail(`SKYRIVER_URBAN_MASS_SEAL_SOLIDS:${seed}:${solidsDigest}:${solids.digest}`);
  }
  const frozen: UrbanMassReport = Object.freeze({
    masses: Object.freeze(report.masses),
    buildings: Object.freeze(report.buildings),
    kept: Object.freeze({ ...report.kept }),
    rejected: Object.freeze({
      deck: Object.freeze({ ...report.rejected.deck }),
      stage: Object.freeze({ ...report.rejected.stage }),
    }),
  });
  urbanReportCache.set(seed, frozen);
  urbanIndexCache.delete(seed);
  return frozen;
}

/** Test-only: forget the cached masses, so a test can check a fresh derivation. */
export function clearUrbanMassCacheForTests(): void {
  urbanReportCache.clear();
  urbanIndexCache.clear();
  avenueIndexCache.clear();
}

/**
 * Forgets the urban masses of one seed. The snapshot install calls this, because the urban masses
 * depend on the avenue rows, and those rows are replaced by the install.
 */
export function forgetUrbanMassesForSeed(seed: number): void {
  urbanReportCache.delete(seed);
  urbanIndexCache.delete(seed);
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
    const archetype = SKYRIVER_DISTRICT_ARCHETYPES[deck.districtIndex];
    if (archetype === undefined) fail(`SKYRIVER_URBAN_DECK_DISTRICT:${seed}:${deck.index}:${deck.districtIndex}`);
    const tint = archetype.kit.ground.deckTint;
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
      urbanDistrictIndex: deck.districtIndex,
      streetGrid: deck.streetGrid,
    });
  }
}

/** A unit draw in [0, 1), from the building's own random source. */
function unitDraw(random: DeterministicRandom): number {
  return random.nextUint32() / 0x100000000;
}

/** A rectangle grown to the minimum box width and depth. */
function widened(rect: FrameRect): FrameRect {
  return { ...rect, w: Math.max(URBAN_BOX_MIN_M, rect.w), d: Math.max(URBAN_BOX_MIN_M, rect.d) };
}

/** The bounding rectangle of some rectangles, in the same frame. */
function boundsOf(rects: readonly FrameRect[]): FrameRect {
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const r of rects) {
    minX = Math.min(minX, r.cx - r.w / 2);
    maxX = Math.max(maxX, r.cx + r.w / 2);
    minZ = Math.min(minZ, r.cz - r.d / 2);
    maxZ = Math.max(maxZ, r.cz + r.d / 2);
  }
  return { cx: (minX + maxX) / 2, cz: (minZ + maxZ) / 2, w: maxX - minX, d: maxZ - minZ };
}

/**
 * The centre of a stage, from the rectangle below it. A stage that overhangs its stage below is
 * always centred. The corner and the street edge are drawn at random.
 */
function placeStage(
  offset: SkyriverStageOffset,
  overhang: boolean,
  below: FrameRect,
  w: number,
  d: number,
  random: DeterministicRandom,
): { readonly cx: number; readonly cz: number } {
  if (overhang || offset === 'centre') return { cx: below.cx, cz: below.cz };
  const slackX = (below.w - w) / 2;
  const slackZ = (below.d - d) / 2;
  if (offset === 'corner') {
    const sx = unitDraw(random) < 0.5 ? -1 : 1;
    const sz = unitDraw(random) < 0.5 ? -1 : 1;
    return { cx: below.cx + sx * slackX, cz: below.cz + sz * slackZ };
  }
  if (offset === 'street-edge') {
    const edge = Math.floor(unitDraw(random) * 4);
    if (edge === 0) return { cx: below.cx + slackX, cz: below.cz };
    if (edge === 1) return { cx: below.cx - slackX, cz: below.cz };
    if (edge === 2) return { cx: below.cx, cz: below.cz + slackZ };
    return { cx: below.cx, cz: below.cz - slackZ };
  }
  return fail(`SKYRIVER_URBAN_STAGE_OFFSET:${String(offset)}`);
}

/** The boxes of one stage. A split stage gives two boxes along its longer horizontal axis. */
function stageBoxes(
  split: 1 | 2,
  centre: { readonly cx: number; readonly cz: number },
  w: number,
  d: number,
  random: DeterministicRandom,
): FrameRect[] {
  if (split === 1) return [widened({ cx: centre.cx, cz: centre.cz, w, d })];
  const alongX = w >= d;
  const gapShare = SPLIT_GAP_MIN + (SPLIT_GAP_MAX - SPLIT_GAP_MIN) * unitDraw(random);
  const span = alongX ? w : d;
  const boxSpan = (span * (1 - gapShare)) / 2;
  const offset = (span - boxSpan) / 2;
  return [-1, 1].map((sign) =>
    alongX
      ? widened({ cx: centre.cx + sign * offset, cz: centre.cz, w: boxSpan, d })
      : widened({ cx: centre.cx, cz: centre.cz + sign * offset, w, d: boxSpan }),
  );
}

/**
 * Plans the stages of one building, bottom to top, in its own frame. A stage scales the one below
 * it. The first stage scales the parcel footprint. A stage under the minimum height merges into the
 * stage below, and the first stage is raised to the minimum.
 */
function planStages(
  form: SkyriverBuildingForm,
  parcel: SkyriverUrbanParcelSpec,
  totalM: number,
  random: DeterministicRandom,
): PlannedStage[] {
  const planned: PlannedStage[] = [];
  let below: FrameRect = { cx: 0, cz: 0, w: parcel.width, d: parcel.depth };
  form.stages.forEach((stage, k) => {
    const scale = stage.footprint[0] + (stage.footprint[1] - stage.footprint[0]) * unitDraw(random);
    const w = below.w * scale;
    const d = below.d * scale;
    const centre = placeStage(stage.offset, scale > 1, below, w, d, random);
    const boxes = stageBoxes(stage.split, centre, w, d, random);
    const heightM = totalM * stage.heightShare;
    if (k > 0 && heightM < URBAN_STAGE_MIN_M) {
      // The stage has no box. Its height joins the stage below, and the next stage sits on that one.
      planned[planned.length - 1]!.heightM += heightM;
      return;
    }
    planned.push({
      stage: k + 1,
      heightM: k === 0 ? Math.max(heightM, URBAN_STAGE_MIN_M) : heightM,
      boxes,
    });
    below = boundsOf(boxes);
  });
  return planned;
}

/**
 * Builds one parcel's building: its form, its tint, its stages and their boxes, and the drop rules.
 * A dropped box drops every box of the stages above it. The building is recorded when its first
 * stage has an accepted box.
 */
function addBuilding(parcelIndex: number, parcel: SkyriverUrbanParcelSpec, form: SkyriverBuildingForm, builder: MassBuilder): void {
  const random = new DeterministicRandom(parcel.seed);
  const tint = form.tints[random.nextInt(0, form.tints.length - 1)]!;
  const planned = planStages(form, parcel, parcel.height, random);
  const cos = Math.cos(parcel.yawRad);
  const sin = Math.sin(parcel.yawRad);
  const common = {
    tint,
    layer: 0,
    anchorV: parcel.z,
    building: parcel.materialOwner,
    materialOwner: parcel.materialOwner,
    worldSpace: true as const,
    urbanDistrictIndex: parcel.districtIndex,
    ...(parcel.yawRad === 0 ? {} : { yawRad: parcel.yawRad }),
  };

  const accepted: UrbanBuildingBox[] = [];
  let acceptedTopY = -Infinity;
  let cut = false;
  let stageTopY = parcel.groundY;
  planned.forEach((stage, j) => {
    const isFirst = j === 0;
    const isLast = j === planned.length - 1;
    const y0 = isFirst ? parcel.groundY - BASE_SINK_M : stageTopY - STAGE_SEAM_M;
    const height = stage.heightM + (isFirst ? BASE_SINK_M : STAGE_SEAM_M);
    stageTopY += stage.heightM;
    let stageOk = true;
    for (const box of stage.boxes) {
      if (cut) {
        builder.rejected.stage.parent += 1;
        continue;
      }
      const mass: SkyriverMass = {
        ...common,
        x: parcel.x + box.cx * cos + box.cz * sin,
        z: parcel.z - box.cx * sin + box.cz * cos,
        y0,
        width: box.w,
        height,
        depth: box.d,
        stepBottom: !isFirst,
        stepTop: !isLast,
      };
      const massIndex = builder.masses.length;
      if (keep(builder, 'stage', mass)) {
        accepted.push({ massIndex, stage: stage.stage });
        acceptedTopY = Math.max(acceptedTopY, y0 + height);
      } else {
        stageOk = false;
      }
    }
    if (!stageOk) cut = true;
  });

  if (accepted[0]?.stage !== 1) return;
  builder.buildings.push(Object.freeze({
    id: parcelIndex,
    districtIndex: parcel.districtIndex,
    basinIndex: parcel.basinIndex,
    formId: form.id,
    centreX: parcel.x,
    centreZ: parcel.z,
    yawRad: parcel.yawRad,
    footprintWidthM: parcel.width,
    footprintDepthM: parcel.depth,
    groundY: parcel.groundY,
    heightM: acceptedTopY - parcel.groundY,
    boxes: Object.freeze(accepted),
  }));
}

function addParcelMasses(grid: SkyriverUrbanGrid, builder: MassBuilder): void {
  for (let pi = 0; pi < grid.parcelCount; pi += 1) {
    const p = readUrbanParcel(grid, pi);
    const archetype = SKYRIVER_DISTRICT_ARCHETYPES[p.districtIndex];
    if (archetype === undefined) fail(`SKYRIVER_URBAN_PARCEL_DISTRICT:${pi}:${p.districtIndex}`);
    const form = archetype.kit.massing[p.formIndex];
    if (form === undefined) fail(`SKYRIVER_URBAN_PARCEL_FORM:${pi}:${p.formIndex}`);
    addBuilding(pi, p, form, builder);
  }
}
