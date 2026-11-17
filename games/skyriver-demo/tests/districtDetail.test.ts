/**
 * @file districtDetail.test.ts — checks the district street and building detail of seed 424242.
 *
 * The checks run on the real generators, with no mocks. The geometry of the rows and of the boxes is
 * written here, from centre, size and yaw. The generator's own helpers are not used for a check.
 *
 * Test cells: for each district, the six cells with the most buildings of that district. Then four
 * cells with buildings that lie nearest to the avenue. Cells are added until there are at least 40.
 */
import { Buffer } from 'node:buffer';
import { beforeAll, describe, expect, it } from 'vitest';
import { deriveCityLayout, presentCityLayout } from '../src/world/cityAuthority';
import { deriveAvenueBoxRows } from '../src/world/cityGeometry';
import {
  cellDetailDigest,
  cellDetailRowsOfBuilding,
  deriveCellDetail,
  SKYRIVER_DETAIL_CELL_ROW_LIMIT,
  SKYRIVER_DETAIL_DECK_HOST_ID,
  SKYRIVER_DETAIL_LAMP_POST_CAP,
  SKYRIVER_DETAIL_WINDOW_SHADE_ROWS,
  SKYRIVER_DISTRICT_DETAIL_KINDS,
  SKYRIVER_DISTRICT_DETAIL_RULES,
  SkyriverDetailError,
  type CellDetail,
  type SkyriverDetailKind,
  type SkyriverDetailRow,
} from '../src/world/districtDetail';
import { SKYRIVER_DISTRICT_ARCHETYPES } from '../src/world/districtField';
import { WINDOW_PALETTE_SOURCES } from '../src/render/windowPalette';
import { deriveUrbanBuildingIndex, deriveUrbanMasses, urbanCellKey, type UrbanBuilding } from '../src/world/urbanMasses';
import { deriveCityUrbanGrid, readUrbanGroundDeck, URBAN_MACRO_CELL_M } from '../src/world/urbanGrid';
import {
  URBAN_DECK_INSET_M,
  URBAN_LAMP_HEIGHT_M,
  uniqueLampPositions,
  urbanLampCandidates,
  urbanLampPoints,
  urbanLampPoolTwin,
  urbanLampStateOfCell,
  urbanLotRects,
  type UrbanDeckFrame,
  type UrbanLampPoint,
} from '../src/world/urbanStreetLight';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { SkyriverMass } from '../src/world/cityGeometry';
import type { SkyriverSolidComponent } from '../src/world/solidQuery';

const SEED = 424242;
const MACRO_CELL_M = 640;
const DISTRICT_COUNT = 6;
const PER_DISTRICT_CELLS = 6;
const AVENUE_CELLS = 4;
const MIN_TEST_CELLS = 40;
const BUILD_TIMEOUT_MS = 600000;
// T15b. Constants and helpers of the signature-shape tests.
const PLANTING_NAMES: ReadonlySet<string> = new Set(['garden-edge', 'tree', 'garden-uplight', 'vine', 'planter', 'garden', 'street-tree', 'green-roof']);
const STREET_TREE_MIN_M = 18;
const STREET_TREE_MAX_M = 30;
const CROWN_SHARE = 0.4;

/** Every populated macro cell of the seed, at density 1. */
function allCellDetails(): readonly { readonly cx: number; readonly cz: number; readonly d: CellDetail }[] {
  return [...index.byCell.keys()].map((key) => {
    const [cx, cz] = key.split(',').map(Number) as [number, number];
    return { cx, cz, d: deriveCellDetail(SEED, cx, cz, 1) };
  });
}

const TOUCH_OUT_M = 0.05;
const SINK_IN_M = 0.5;
const PROUD_MAX_M = 6;
const INTRUSION_M = 0.5;
/**
 * The least share of signature rows in each district. T12f: neon-market is 0.10 (it was 0.15). The street side adds
 * frontage bays, utility boxes and entrances, which dilute the stalls and the signs. The measured neon share is 0.116.
 */
const SIGNATURE_MIN = 0.15;
/**
 * T12f: the least signature share of a district, where the street side (frontage, utility, entrances) lowers it.
 * The measured shares are in the T12f report. Each value is the measured share less a margin of 0.01 to 0.02.
 */
const SIGNATURE_MIN_BY_ARCHETYPE: Readonly<Partial<Record<string, number>>> = { 'neon-market': 0.1, 'spire-core': 0.04, 'foundry-docks': 0.1, 'civic-arcology': 0.015 };
const SIGNATURE_MAX_OTHER = 0.05;
const NO_SHADE = 255;
const EMISSIVE_SHADE_LIMIT = 12;
const EPS = 1e-6;
/** The lamp kinds. A lamp row hangs from its deck, and it belongs to no district signature. */
const LAMP_NAMES: ReadonlySet<string> = new Set(['lamp-post', 'lamp-head']);
/** The kinds that a deck hosts (no building): the lamp rows, and the T12c stalls, canopies, lanterns and strings. */
// T15b: the street trees and the planter beds of sky-gardens stand on the deck too.
const DECK_NAMES: ReadonlySet<string> = new Set(['lamp-post', 'lamp-head', 'stall', 'awning', 'lantern', 'lantern-string', 'parked-flier', 'street-tree', 'garden-edge']);
/** The row limit of a cell at density 1. T12c raised it from 1,600 to 3,200 (see SKYRIVER_DETAIL_CELL_ROW_LIMIT). */
const ROW_LIMIT_T12C = 3200;
/** The kinds whose emissive shade is the lamp row of the district (a lamp-shade role), not a sign shade. */
// T15b: a stack's warning light and its steam take the lamp row of their district.
const LAMP_SHADE_NAMES: ReadonlySet<string> = new Set(['atrium-band', 'portal', 'roof-edge-light', 'entrance', 'warning-light', 'steam']);

// ---------------------------------------------------------------------------------------------
// Test-only geometry. Written here on purpose. A box has its width along (cos p, -sin p) and its
// depth along (sin p, cos p), where p is its yaw. This is the convention of the urban masses.
// ---------------------------------------------------------------------------------------------

interface Vec3 {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

interface Obb {
  readonly cx: number;
  readonly cy: number;
  readonly cz: number;
  readonly w: number;
  readonly h: number;
  readonly d: number;
  readonly yaw: number;
}

function obbCorners(b: Obb): Vec3[] {
  const c = Math.cos(b.yaw);
  const s = Math.sin(b.yaw);
  const out: Vec3[] = [];
  for (const sa of [-1, 1]) {
    for (const sb of [-1, 1]) {
      for (const sy of [-1, 1]) {
        const ox = sa * (b.w / 2) * c + sb * (b.d / 2) * s;
        const oz = -sa * (b.w / 2) * s + sb * (b.d / 2) * c;
        out.push({ x: b.cx + ox, y: b.cy + sy * (b.h / 2), z: b.cz + oz });
      }
    }
  }
  return out;
}

interface Aabb {
  readonly minX: number;
  readonly maxX: number;
  readonly minY: number;
  readonly maxY: number;
  readonly minZ: number;
  readonly maxZ: number;
}

function aabbOf(points: readonly Vec3[]): Aabb {
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const p of points) {
    minX = Math.min(minX, p.x);
    maxX = Math.max(maxX, p.x);
    minY = Math.min(minY, p.y);
    maxY = Math.max(maxY, p.y);
    minZ = Math.min(minZ, p.z);
    maxZ = Math.max(maxZ, p.z);
  }
  return { minX, maxX, minY, maxY, minZ, maxZ };
}

/** True when two boxes overlap by more than INTRUSION_M on each of the three axes. */
function intrudesDeep(a: Aabb, b: Aabb): boolean {
  return Math.min(a.maxX, b.maxX) - Math.max(a.minX, b.minX) > INTRUSION_M
    && Math.min(a.maxY, b.maxY) - Math.max(a.minY, b.minY) > INTRUSION_M
    && Math.min(a.maxZ, b.maxZ) - Math.max(a.minZ, b.minZ) > INTRUSION_M;
}

function massObb(m: SkyriverMass): Obb {
  return { cx: m.x, cy: m.y0 + m.height / 2, cz: m.z, w: m.width, h: m.height, d: m.depth, yaw: m.yawRad ?? 0 };
}

/** Coordinates of a point in an OBB's own frame: along its width axis and along its depth axis. */
function localOf(b: Obb, x: number, z: number): { readonly u: number; readonly v: number } {
  const c = Math.cos(b.yaw);
  const s = Math.sin(b.yaw);
  const dx = x - b.cx;
  const dz = z - b.cz;
  return { u: dx * c - dz * s, v: dx * s + dz * c };
}

// ---------------------------------------------------------------------------------------------
// Test cells, and the shared data of seed 424242
// ---------------------------------------------------------------------------------------------

interface TestCell {
  readonly cx: number;
  readonly cz: number;
  readonly key: string;
  readonly buildingIds: readonly number[];
}

interface CellSet {
  readonly cell: TestCell;
  readonly d1: CellDetail;
  readonly d025: CellDetail;
  readonly d055: CellDetail;
  readonly d0: CellDetail;
}

const KIND_BY_NAME = new Map<string, SkyriverDetailKind>(SKYRIVER_DISTRICT_DETAIL_KINDS.map((k) => [k.name, k] as const));
const BOXES_BY_BUILDING = new Map<number, readonly Obb[]>();

let index: ReturnType<typeof deriveUrbanBuildingIndex>;
let masses: readonly SkyriverMass[];
let avenue: readonly SkyriverSolidComponent[];
let cells: readonly TestCell[];
let sets: readonly CellSet[];

/** A grid of boxes that is keyed by 256 m cells, so a row can find the boxes near it. */
class BoxGrid {
  private readonly cells = new Map<string, { readonly id: number; readonly aabb: Aabb }[]>();
  add(id: number, aabb: Aabb): void {
    for (let gx = Math.floor(aabb.minX / 256); gx <= Math.floor(aabb.maxX / 256); gx += 1) {
      for (let gz = Math.floor(aabb.minZ / 256); gz <= Math.floor(aabb.maxZ / 256); gz += 1) {
        const key = `${gx},${gz}`;
        const list = this.cells.get(key) ?? [];
        list.push({ id, aabb });
        this.cells.set(key, list);
      }
    }
  }
  near(aabb: Aabb): { readonly id: number; readonly aabb: Aabb }[] {
    const out: { readonly id: number; readonly aabb: Aabb }[] = [];
    const seen = new Set<unknown>();
    for (let gx = Math.floor(aabb.minX / 256); gx <= Math.floor(aabb.maxX / 256); gx += 1) {
      for (let gz = Math.floor(aabb.minZ / 256); gz <= Math.floor(aabb.maxZ / 256); gz += 1) {
        for (const entry of this.cells.get(`${gx},${gz}`) ?? []) {
          if (seen.has(entry)) continue;
          seen.add(entry);
          out.push(entry);
        }
      }
    }
    return out;
  }
}

let urbanGrid: BoxGrid;
let avenueGrid: BoxGrid;

function distanceToAvenue(x: number, z: number): number {
  let best = Infinity;
  for (const row of avenue) {
    const gx = Math.max(0, row.minX - x, x - row.maxX);
    const gz = Math.max(0, row.minZ - z, z - row.maxZ);
    best = Math.min(best, Math.hypot(gx, gz));
  }
  return best;
}

function selectTestCells(): readonly TestCell[] {
  const byCell = new Map<string, UrbanBuilding[]>();
  for (const b of index.buildings) {
    const key = urbanCellKey(Math.floor(b.centreX / MACRO_CELL_M), Math.floor(b.centreZ / MACRO_CELL_M));
    const list = byCell.get(key) ?? [];
    list.push(b);
    byCell.set(key, list);
  }
  const chosen = new Map<string, string>();
  const lists: string[][] = [];
  for (let d = 0; d < DISTRICT_COUNT; d += 1) {
    const ranked = [...byCell.entries()]
      .map(([key, list]) => ({ key, count: list.filter((b) => b.districtIndex === d).length }))
      .filter((e) => e.count > 0)
      .sort((a, b) => b.count - a.count || (a.key < b.key ? -1 : 1));
    lists.push(ranked.map((e) => e.key));
    for (const e of ranked.slice(0, PER_DISTRICT_CELLS)) chosen.set(e.key, `district-${d}`);
  }
  const nearAvenue = [...byCell.entries()]
    .map(([key, list]) => ({ key, near: Math.min(...list.map((b) => distanceToAvenue(b.centreX, b.centreZ))) }))
    .sort((a, b) => a.near - b.near || (a.key < b.key ? -1 : 1));
  let added = 0;
  for (const e of nearAvenue) {
    if (added >= AVENUE_CELLS) break;
    if (!chosen.has(e.key)) {
      chosen.set(e.key, 'avenue');
      added += 1;
    }
  }
  let round = PER_DISTRICT_CELLS;
  while (chosen.size < MIN_TEST_CELLS && round < 500) {
    for (let d = 0; d < DISTRICT_COUNT && chosen.size < MIN_TEST_CELLS; d += 1) {
      const next = lists[d]![round];
      if (next !== undefined && !chosen.has(next)) chosen.set(next, `district-${d}-fill`);
    }
    round += 1;
  }
  return [...chosen.keys()].map((key) => {
    const [cx, cz] = key.split(',').map(Number) as [number, number];
    return { cx, cz, key, buildingIds: (byCell.get(key) ?? []).map((b) => b.id) };
  });
}

function rowKey(d: CellDetail, i: number): string {
  return [
    d.kind[i], d.shade[i], d.districtIndex[i], d.hostBuildingId[i], d.hostMassIndex[i], d.rowSeed[i], d.rank[i],
    d.centreX[i], d.centreY[i], d.centreZ[i], d.sizeWidth[i], d.sizeHeight[i], d.sizeDepth[i], d.yawRad[i],
  ].join('|');
}

function rowKeys(d: CellDetail): Set<string> {
  const out = new Set<string>();
  for (let i = 0; i < d.rowCount; i += 1) out.add(rowKey(d, i));
  return out;
}

function rowObb(d: CellDetail, i: number): Obb {
  return { cx: d.centreX[i]!, cy: d.centreY[i]!, cz: d.centreZ[i]!, w: d.sizeWidth[i]!, h: d.sizeHeight[i]!, d: d.sizeDepth[i]!, yaw: d.yawRad[i]! };
}

function kindName(d: CellDetail, i: number): string {
  const k = SKYRIVER_DISTRICT_DETAIL_KINDS[d.kind[i]!];
  if (k === undefined) throw new Error(`test: kind ${d.kind[i]}`);
  return k.name;
}

beforeAll(() => {
  index = deriveUrbanBuildingIndex(SEED);
  masses = deriveUrbanMasses(SEED);
  avenue = deriveAvenueBoxRows(presentCityLayout(deriveCityLayout(SEED)));
  urbanGrid = new BoxGrid();
  for (const b of index.buildings) {
    const boxes = b.boxes.map((ref) => massObb(masses[ref.massIndex]!));
    BOXES_BY_BUILDING.set(b.id, boxes);
    b.boxes.forEach((ref) => {
      const corners = obbCorners(massObb(masses[ref.massIndex]!));
      urbanGrid.add(b.id, aabbOf(corners));
    });
  }
  avenueGrid = new BoxGrid();
  for (const row of avenue) {
    avenueGrid.add(row.id, { minX: row.minX, maxX: row.maxX, minY: row.minY, maxY: row.maxY, minZ: row.minZ, maxZ: row.maxZ });
  }
  cells = selectTestCells();
  sets = cells.map((cell) => ({
    cell,
    d1: deriveCellDetail(SEED, cell.cx, cell.cz, 1),
    d025: deriveCellDetail(SEED, cell.cx, cell.cz, 0.25),
    d055: deriveCellDetail(SEED, cell.cx, cell.cz, 0.55),
    d0: deriveCellDetail(SEED, cell.cx, cell.cz, 0),
  }));
}, BUILD_TIMEOUT_MS);

function districtOfBuilding(buildingId: number): number {
  const b = index.byId.get(buildingId);
  if (b === undefined) throw new Error(`test: no building ${buildingId}`);
  return b.districtIndex;
}

describe('district detail', () => {
  it('builds at least 40 test cells, with six district picks and four avenue cells', () => {
    expect(cells.length, 'test cells').toBeGreaterThanOrEqual(MIN_TEST_CELLS);
    const unique = new Set(cells.map((c) => c.key));
    expect(unique.size, 'distinct test cells').toBe(cells.length);
    const withBuildings = sets.filter((s) => s.cell.buildingIds.length > 0);
    expect(withBuildings.length, 'test cells with buildings').toBe(cells.length);
  });

  it('DD-a: is deterministic per cell, and the digest tells cells and seeds apart', () => {
    const cell = sets.find((s) => s.cell.buildingIds.length >= 4)!.cell;
    const first = deriveCellDetail(SEED, cell.cx, cell.cz, 1);
    const second = deriveCellDetail(SEED, cell.cx, cell.cz, 1);
    expect(second).not.toBe(first);
    const columns = (d: CellDetail): ArrayBufferView[] => [
      d.centreX, d.centreY, d.centreZ, d.sizeWidth, d.sizeHeight, d.sizeDepth, d.yawRad, d.rank,
      d.kind, d.shade, d.districtIndex, d.hostBuildingId, d.hostMassIndex, d.rowSeed,
    ];
    const a = columns(first);
    const b = columns(second);
    expect(a.length).toBe(b.length);
    a.forEach((column, k) => {
      const x = Buffer.from(column.buffer, column.byteOffset, column.byteLength);
      const y = Buffer.from(b[k]!.buffer, b[k]!.byteOffset, b[k]!.byteLength);
      expect(x.equals(y), `column ${k} byte for byte`).toBe(true);
    });
    expect(cellDetailDigest(second)).toBe(cellDetailDigest(first));

    const other = sets.find((s) => s.cell.key !== cell.key && s.cell.buildingIds.length >= 1)!.cell;
    expect(cellDetailDigest(deriveCellDetail(SEED, other.cx, other.cz, 1)), 'a different cell').not.toBe(cellDetailDigest(first));
    const reseeded = deriveCellDetail(SEED + 1, cell.cx, cell.cz, 1);
    expect(cellDetailDigest(reseeded), 'a different seed').not.toBe(cellDetailDigest(first));
  }, BUILD_TIMEOUT_MS);

  it('DD-b: every row names a building of its cell, and takes that building district', () => {
    let rows = 0;
    for (const s of sets) {
      const ids = new Set(s.cell.buildingIds);
      const d = s.d1;
      for (let i = 0; i < d.rowCount; i += 1) {
        rows += 1;
        const host = d.hostBuildingId[i]!;
        // A lamp row hangs from its deck, so it names no building. DD-l checks its deck.
        if (host === SKYRIVER_DETAIL_DECK_HOST_ID) {
          expect(DECK_NAMES.has(kindName(d, i)), `row ${i}: a deck host is a lamp, stall, canopy, lantern or string row`).toBe(true);
          continue;
        }
        expect(ids.has(host), `row ${i} of cell ${s.cell.key}: host ${host} is a building of the cell`).toBe(true);
        expect(d.districtIndex[i], `row ${i}: district of host ${host}`).toBe(districtOfBuilding(host));
      }
    }
    expect(rows).toBeGreaterThan(1000);
  });

  it('DD-c: every facade and street row touches one side face of its host box, and stands at most 6 m proud', () => {
    let checked = 0;
    for (const s of sets) {
      const d = s.d1;
      for (let i = 0; i < d.rowCount; i += 1) {
        const kind = KIND_BY_NAME.get(kindName(d, i));
        if (kind === undefined) throw new Error('test: kind');
        if (kind.class !== 'facade' && kind.class !== 'street') continue;
        // Lamp rows stand on their deck, not on a building box. DD-l checks them against the deck top.
        if (LAMP_NAMES.has(kind.name)) continue;
        // A deck row (a stall, a canopy, a lantern, a string) has no building. DD-q checks the stalls.
        if (d.hostBuildingId[i] === SKYRIVER_DETAIL_DECK_HOST_ID) continue;
        checked += 1;
        const host = d.hostBuildingId[i]!;
        const corners = obbCorners(rowObb(d, i));
        const rowBox = aabbOf(corners);
        // The nearest face is the face the row lies inside, with the smallest gap. A stage that sits
        // flush with the face below can give a second, coplanar face, so the rule is on the row's own face.
        let best: { gap: number; proud: number } | undefined;
        const hostMasses = index.byId.get(host)!.boxes.map((ref) => masses[ref.massIndex]!);
        for (const m of hostMasses) {
          const hb = massObb(m);
          const yaw = hb.yaw;
          const axes: readonly { readonly nx: number; readonly nz: number; readonly half: number; readonly tx: number; readonly tz: number; readonly span: number }[] = [
            { nx: Math.cos(yaw), nz: -Math.sin(yaw), half: hb.w / 2, tx: Math.sin(yaw), tz: Math.cos(yaw), span: hb.d / 2 },
            { nx: -Math.cos(yaw), nz: Math.sin(yaw), half: hb.w / 2, tx: Math.sin(yaw), tz: Math.cos(yaw), span: hb.d / 2 },
            { nx: Math.sin(yaw), nz: Math.cos(yaw), half: hb.d / 2, tx: Math.cos(yaw), tz: -Math.sin(yaw), span: hb.w / 2 },
            { nx: -Math.sin(yaw), nz: -Math.cos(yaw), half: hb.d / 2, tx: Math.cos(yaw), tz: -Math.sin(yaw), span: hb.w / 2 },
          ];
          for (const ax of axes) {
            const planeOffset = hb.cx * ax.nx + hb.cz * ax.nz + ax.half;
            let minN = Infinity;
            let maxN = -Infinity;
            let minT = Infinity;
            let maxT = -Infinity;
            for (const p of corners) {
              const pn = p.x * ax.nx + p.z * ax.nz - planeOffset;
              minN = Math.min(minN, pn);
              maxN = Math.max(maxN, pn);
              const pt = (p.x - hb.cx) * ax.tx + (p.z - hb.cz) * ax.tz;
              minT = Math.min(minT, pt);
              maxT = Math.max(maxT, pt);
            }
            // The row must overlap the face span, and the face must hold the row vertically.
            const inside = minT >= -ax.span - TOUCH_OUT_M && maxT <= ax.span + TOUCH_OUT_M
              && rowBox.minY >= hb.cy - hb.h / 2 - TOUCH_OUT_M && rowBox.maxY <= hb.cy + hb.h / 2 + TOUCH_OUT_M;
            if (!inside) continue;
            const gap = minN;
            const proud = maxN;
            if (best === undefined || Math.abs(gap) < Math.abs(best.gap)) best = { gap, proud };
          }
        }
        expect(best, `row ${i} (${kindName(d, i)}) in cell ${s.cell.key} lies inside a host face`).not.toBeUndefined();
        expect(best!.gap, `row ${i} (${kindName(d, i)}): gap to nearest face`).toBeGreaterThanOrEqual(-SINK_IN_M - EPS);
        expect(best!.gap, `row ${i} (${kindName(d, i)}): gap to nearest face`).toBeLessThanOrEqual(TOUCH_OUT_M + EPS);
        expect(best!.proud, `row ${i} (${kindName(d, i)}): proud of the face`).toBeLessThanOrEqual(PROUD_MAX_M + EPS);
      }
    }
    expect(checked, 'facade and street rows checked').toBeGreaterThan(500);
  });

  it('DD-c: every roof row rests on an uncovered top face of its building, or on a roof row that does (a chain of any depth)', () => {
    let checked = 0;
    let viaStack = 0;
    for (const s of sets) {
      const d = s.d1;
      for (const buildingId of s.cell.buildingIds) {
        const hostBoxes = BOXES_BY_BUILDING.get(buildingId)!;
        const rows = cellDetailRowsOfBuilding(d, buildingId).filter((row) => row.kind.class === 'roof');
        // A point of a top face is uncovered when no box of the building above the face covers it.
        const coveredAbove = (j: number, x: number, z: number): boolean => {
          const box = hostBoxes[j]!;
          const top = box.cy + box.h / 2;
          return hostBoxes.some((other, k) => {
            if (k === j) return false;
            const otherTop = other.cy + other.h / 2;
            const otherBottom = other.cy - other.h / 2;
            if (!(otherTop > top + TOUCH_OUT_M && otherBottom < top + TOUCH_OUT_M)) return false;
            const p = localOf(other, x, z);
            return Math.abs(p.u) <= other.w / 2 + EPS && Math.abs(p.v) <= other.d / 2 + EPS;
          });
        };
        // A row rests on a host top face when its bottom is at a top face, its centre lies inside it, and the
        // centre is not covered by a box above (a setback edge is uncovered where the stage above stops).
        const restsOnHost = (row: SkyriverDetailRow, boxes: readonly Obb[]): boolean => {
          const bottom = row.centre[1] - row.size[1] / 2;
          return boxes.some((box, j) => {
            const top = box.cy + box.h / 2;
            if (Math.abs(bottom - top) > TOUCH_OUT_M) return false;
            const p = localOf(box, row.centre[0], row.centre[2]);
            if (!(Math.abs(p.u) <= box.w / 2 + EPS && Math.abs(p.v) <= box.d / 2 + EPS)) return false;
            return !coveredAbove(j, row.centre[0], row.centre[2]);
          });
        };
        const restsOnRow = (row: SkyriverDetailRow, hosts: readonly SkyriverDetailRow[]): boolean => {
          const bottom = row.centre[1] - row.size[1] / 2;
          return hosts.some((host) => {
            if (host.index === row.index) return false;
            const top = host.centre[1] + host.size[1] / 2;
            if (Math.abs(bottom - top) > TOUCH_OUT_M) return false;
            // The two footprints overlap: the row centre is in the host, or the host centre is in the row (a beam
            // rests across two legs, so its centre lies between them, and the legs lie under it).
            const inside = (a: SkyriverDetailRow, b: SkyriverDetailRow): boolean => {
              const yaw = b.yawRad;
              const dx = a.centre[0] - b.centre[0];
              const dz = a.centre[2] - b.centre[2];
              const u = dx * Math.cos(yaw) - dz * Math.sin(yaw);
              const v = dx * Math.sin(yaw) + dz * Math.cos(yaw);
              return Math.abs(u) <= b.size[0] / 2 + EPS && Math.abs(v) <= b.size[2] / 2 + EPS;
            };
            return inside(row, host) || inside(host, row);
          });
        };
        // The rows that rest on a host face, then every row that rests on a row already resting, to a fixed point.
        const resting = new Set<number>(rows.filter((row) => restsOnHost(row, hostBoxes)).map((row) => row.index));
        let grew = true;
        while (grew) {
          grew = false;
          for (const row of rows) {
            if (resting.has(row.index)) continue;
            const hosts = rows.filter((other) => resting.has(other.index));
            if (restsOnRow(row, hosts)) {
              resting.add(row.index);
              grew = true;
            }
          }
        }
        for (const row of rows) {
          checked += 1;
          expect(resting.has(row.index), `roof row ${row.index} (${row.kind.name}) in building ${buildingId} rests on an uncovered host top face, or on a roof row that does`).toBe(true);
          if (!restsOnHost(row, hostBoxes)) viaStack += 1;
        }
      }
    }
    expect(checked, 'roof rows checked').toBeGreaterThan(500);
    expect(viaStack, 'roof rows that rest on a roof row').toBeGreaterThan(0);
  });

  it('DD-d: no row intersects a box of another building, or an avenue row, by more than 0.5 m on each axis', () => {
    let rows = 0;
    let otherHits = 0;
    let avenueHits = 0;
    for (const s of sets) {
      const d = s.d1;
      for (let i = 0; i < d.rowCount; i += 1) {
        rows += 1;
        const hostId = d.hostBuildingId[i]!;
        const rowAabb = aabbOf(obbCorners(rowObb(d, i)));
        for (const entry of urbanGrid.near(rowAabb)) {
          if (entry.id === hostId) continue;
          if (intrudesDeep(rowAabb, entry.aabb)) otherHits += 1;
        }
        for (const entry of avenueGrid.near(rowAabb)) {
          if (intrudesDeep(rowAabb, entry.aabb)) avenueHits += 1;
        }
      }
    }
    expect(rows).toBeGreaterThan(1000);
    expect(otherHits, 'rows that intrude on another building').toBe(0);
    expect(avenueHits, 'rows that intrude on an avenue row').toBe(0);
  });

  it('DD-d (companion): no row intersects another box of its own building by more than 0.5 m', () => {
    let violations = 0;
    for (const s of sets) {
      const d = s.d1;
      for (let i = 0; i < d.rowCount; i += 1) {
        const host = d.hostBuildingId[i]!;
        if (host === SKYRIVER_DETAIL_DECK_HOST_ID) continue;
        const rowAabb = aabbOf(obbCorners(rowObb(d, i)));
        const hostMass = d.hostMassIndex[i]!;
        for (const ref of index.byId.get(host)!.boxes) {
          if (ref.massIndex === hostMass) continue;
          if (intrudesDeep(rowAabb, aabbOf(obbCorners(massObb(masses[ref.massIndex]!))))) violations += 1;
        }
      }
    }
    expect(violations, 'rows that intrude on their own building').toBe(0);
  });

  it('DD-e: no row has two dimensions above 8 m while its third dimension is above 2.5 m', () => {
    let rows = 0;
    for (const s of sets) {
      const d = s.d1;
      for (let i = 0; i < d.rowCount; i += 1) {
        rows += 1;
        const dims = [d.sizeWidth[i]!, d.sizeHeight[i]!, d.sizeDepth[i]!];
        const long = dims.filter((v) => v > 8).length;
        const thirdAbove = dims.filter((v) => v <= 8 && v > 2.5).length;
        expect(long >= 2 && (long === 3 || thirdAbove > 0), `row ${i} (${kindName(d, i)}): dims ${dims.join(' x ')}`).toBe(false);
      }
    }
    expect(rows).toBeGreaterThan(1000);
  });

  it('DD-f: the rows at density 0.25 are a subset of 0.55, and those of 1.0; density 0 keeps rank-0 rows only', () => {
    let parapetCells = 0;
    for (const s of sets) {
      const k025 = rowKeys(s.d025);
      const k055 = rowKeys(s.d055);
      const k1 = rowKeys(s.d1);
      for (const key of k025) expect(k055.has(key), `cell ${s.cell.key}: a 0.25 row is in 0.55`).toBe(true);
      for (const key of k055) expect(k1.has(key), `cell ${s.cell.key}: a 0.55 row is in 1.0`).toBe(true);
      expect(k025.size, `cell ${s.cell.key}: 0.25 keeps fewer rows than 1.0`).toBeLessThanOrEqual(k1.size);
      expect(s.d0.rowCount, `cell ${s.cell.key}: density 0 keeps parapets`).toBeGreaterThan(0);
      for (let i = 0; i < s.d0.rowCount; i += 1) {
        expect(s.d0.rank[i], `cell ${s.cell.key}: density 0 row ${i} has rank 0`).toBe(0);
      }
      const parapetKind = KIND_BY_NAME.get('parapet')!.id;
      const parapets025 = Array.from({ length: s.d025.rowCount }, (_, i) => i).filter((i) => s.d025.kind[i] === parapetKind).length;
      expect(parapets025, `cell ${s.cell.key}: parapets at 0.25`).toBeGreaterThan(0);
      parapetCells += 1;
    }
    expect(parapetCells).toBe(cells.length);
  });

  it('DD-g: each district has its signature kinds, and the other districts have few of them', () => {
    const counts = Array.from({ length: DISTRICT_COUNT }, () => ({ rows: 0, kinds: new Map<string, number>(), buildings: 0 }));
    for (const s of sets) {
      for (const id of s.cell.buildingIds) counts[districtOfBuilding(id)]!.buildings += 1;
      const d = s.d1;
      for (let i = 0; i < d.rowCount; i += 1) {
        const name = kindName(d, i);
        if (LAMP_NAMES.has(name)) continue;
        const c = counts[d.districtIndex[i]!]!;
        c.rows += 1;
        c.kinds.set(name, (c.kinds.get(name) ?? 0) + 1);
      }
    }
    for (let dist = 0; dist < DISTRICT_COUNT; dist += 1) {
      const arch = SKYRIVER_DISTRICT_ARCHETYPES[dist]!;
      const sig = SKYRIVER_DISTRICT_DETAIL_RULES[arch.id].signature;
      const c = counts[dist]!;
      const own = [...sig].reduce((sum, name) => sum + (c.kinds.get(name) ?? 0), 0) / c.rows;
      console.log(`DD-g ${arch.id} own signature share=${own.toFixed(4)} rows=${c.rows} buildings=${c.buildings} perBuilding=${(c.rows / c.buildings).toFixed(1)}`);
      expect(own, `${arch.id}: signature share of its own rows`).toBeGreaterThanOrEqual(SIGNATURE_MIN_BY_ARCHETYPE[arch.id] ?? SIGNATURE_MIN);
      const perBuilding = c.rows / c.buildings;
      expect(perBuilding, `${arch.id}: mean rows per building`).toBeGreaterThanOrEqual(20);
      // T12c raised the upper bound from 80 to 160: the velvet setbacks and the sky-garden rows lift the mean.
      // T12f raised the upper bound from 160 to 260: the street side (frontage bays, entrances, utility boxes) adds rows to each base.
      // Civic-arcology has faces of 150 to 400 m, so its street side is long: its bound is 380.
      expect(perBuilding, `${arch.id}: mean rows per building`).toBeLessThanOrEqual(arch.id === 'civic-arcology' ? 380 : 260);
      for (let other = 0; other < DISTRICT_COUNT; other += 1) {
        if (other === dist) continue;
        const o = counts[other]!;
        const share = [...sig].reduce((sum, name) => sum + (o.kinds.get(name) ?? 0), 0) / o.rows;
        expect(share, `${arch.id} signature share in ${SKYRIVER_DISTRICT_ARCHETYPES[other]!.id}`).toBeLessThanOrEqual(SIGNATURE_MAX_OTHER);
      }
    }
  });

  it('DD-h: each district has enough emissive street rows, facade rows and roof rows per building', () => {
    const per = Array.from({ length: DISTRICT_COUNT }, () => ({
      buildings: 0, emissiveStreet: 0, facade: 0, roof: 0,
    }));
    for (const s of sets) {
      for (const id of s.cell.buildingIds) per[districtOfBuilding(id)]!.buildings += 1;
      const d = s.d1;
      for (let i = 0; i < d.rowCount; i += 1) {
        const p = per[d.districtIndex[i]!]!;
        const kind = KIND_BY_NAME.get(kindName(d, i))!;
        if (LAMP_NAMES.has(kind.name)) continue;
        if (kind.emissive && kind.class === 'street') p.emissiveStreet += 1;
        if (kind.name === 'roof-sign') p.emissiveStreet += 1;
        if (kind.class === 'facade') p.facade += 1;
        if (kind.class === 'roof') p.roof += 1;
      }
    }
    for (let dist = 0; dist < DISTRICT_COUNT; dist += 1) {
      const arch = SKYRIVER_DISTRICT_ARCHETYPES[dist]!;
      const p = per[dist]!;
      const emissiveFloor = arch.id === 'spire-core' || arch.id === 'foundry-docks' || arch.id === 'sky-gardens' ? 0.3 : 1;
      expect(p.emissiveStreet / p.buildings, `${arch.id}: emissive street or roof-sign rows per building`).toBeGreaterThanOrEqual(emissiveFloor);
      expect(p.facade / p.buildings, `${arch.id}: facade rows per building`).toBeGreaterThanOrEqual(1);
      expect(p.roof / p.buildings, `${arch.id}: roof rows per building`).toBeGreaterThanOrEqual(4);
    }
  });

  it('DD-i: emissive rows take a sign shade, beacons take rose, and other rows take no shade', () => {
    const roseRow = SKYRIVER_DETAIL_WINDOW_SHADE_ROWS.indexOf('rose');
    expect(roseRow).toBeGreaterThanOrEqual(0);
    expect(SKYRIVER_DETAIL_WINDOW_SHADE_ROWS.length, 'palette rows').toBe(12);
    expect([...SKYRIVER_DETAIL_WINDOW_SHADE_ROWS], 'palette order matches render/windowPalette.ts').toEqual(
      WINDOW_PALETTE_SOURCES.map((source) => source.shade),
    );
    let emissive = 0;
    let beacons = 0;
    for (const s of sets) {
      const d = s.d1;
      for (let i = 0; i < d.rowCount; i += 1) {
        const kind = KIND_BY_NAME.get(kindName(d, i))!;
        const shade = d.shade[i]!;
        if (kind.name === 'lamp-head') {
          // A lamp head is lit in its district's lamp or accent row, or unlit when its lamp is off (DD-m).
          emissive += 1;
          const district = SKYRIVER_DISTRICT_ARCHETYPES[d.districtIndex[i]!]!;
          const lampRow = SKYRIVER_DETAIL_WINDOW_SHADE_ROWS.indexOf(district.kit.ground.lampShade);
          const accentRow = SKYRIVER_DETAIL_WINDOW_SHADE_ROWS.indexOf(district.kit.street.signShades[1] ?? district.kit.street.signShades[0]!);
          expect([NO_SHADE, lampRow, accentRow].includes(shade), `row ${i} (lamp-head) takes the lamp, accent or no shade`).toBe(true);
          continue;
        }
        if (kind.emissive) {
          emissive += 1;
          expect(shade, `row ${i} (${kind.name}) emissive shade`).toBeLessThan(EMISSIVE_SHADE_LIMIT);
        } else {
          expect(shade, `row ${i} (${kind.name}) takes no shade`).toBe(NO_SHADE);
        }
        if (kind.name === 'beacon') {
          beacons += 1;
          // T15b: a mast beacon is rose. A crown beacon (the top of a spire crown) is the cold white shade, the first row.
          expect([roseRow, SKYRIVER_DETAIL_WINDOW_SHADE_ROWS.indexOf('ice-pale')], `beacon row ${i} is rose or cold white`).toContain(shade);
        } else if (kind.emissive) {
          const district = SKYRIVER_DISTRICT_ARCHETYPES[d.districtIndex[i]!]!;
          const names = district.kit.street.signShades.map((name) => SKYRIVER_DETAIL_WINDOW_SHADE_ROWS.indexOf(name));
          // T12c: an atrium band, a portal and a roof edge light take the lamp row of their district (the warm white).
          if (LAMP_SHADE_NAMES.has(kind.name)) {
            names.push(SKYRIVER_DETAIL_WINDOW_SHADE_ROWS.indexOf(district.kit.ground.lampShade));
          }
          expect(names.includes(shade), `row ${i} (${kind.name}) shade is a sign shade of ${district.id}, or its lamp row`).toBe(true);
        }
      }
    }
    expect(emissive).toBeGreaterThan(500);
    expect(beacons).toBeGreaterThan(0);
  });

  it('DD-j: no cell has more than 3,200 rows at density 1.0 (the T12c limit)', () => {
    let largest = 0;
    for (const s of sets) largest = Math.max(largest, s.d1.rowCount);
    expect(largest, 'largest test cell at density 1.0').toBeLessThanOrEqual(SKYRIVER_DETAIL_CELL_ROW_LIMIT);
    expect(SKYRIVER_DETAIL_CELL_ROW_LIMIT).toBe(ROW_LIMIT_T12C);
  });

  it('DD-k: fails loudly on a bad density or a bad cell index', () => {
    expect(() => deriveCellDetail(SEED, 0, 0, -0.01)).toThrow('SKYRIVER_DETAIL_DENSITY');
    expect(() => deriveCellDetail(SEED, 0, 0, 1.01)).toThrow('SKYRIVER_DETAIL_DENSITY');
    expect(() => deriveCellDetail(SEED, 0, 0, Number.NaN)).toThrow('SKYRIVER_DETAIL_DENSITY');
    expect(() => deriveCellDetail(SEED, 1.5, 0, 0.5)).toThrow('SKYRIVER_DETAIL_CELL_INTEGER');
    expect(() => deriveCellDetail(SEED, 0, Number.NaN, 0.5)).toThrow('SKYRIVER_DETAIL_CELL_INTEGER');
    try {
      deriveCellDetail(SEED, 0, 0, 2);
      throw new Error('test: expected a throw');
    } catch (error) {
      expect(error).toBeInstanceOf(SkyriverDetailError);
      expect((error as SkyriverDetailError).name).toBe('SkyriverDetailError');
    }
  });
});

// ---------------------------------------------------------------------------------------------
// T7s lamp posts. DD-l places the posts on the twin lamps of each deck. DD-m sets their heads.
// DD-n checks the TypeScript twin of the lamp field against the shader.
// ---------------------------------------------------------------------------------------------

/** The position tolerance of a lamp post, metres. */
const POST_TOL_M = 0.01;
/** A pole is this wide and deep, metres. It matches world/districtDetail.ts. */
const POLE_WIDTH_M = 0.4;
/** A head is this wide and high, metres. It matches world/districtDetail.ts. */
const HEAD_WIDTH_M = 0.8;
const HEAD_HEIGHT_M = 0.5;
const LAMP_OFF_SHARE_MIN = 0.06;
const LAMP_OFF_SHARE_MAX = 0.14;

interface TestDeck {
  readonly frame: UrbanDeckFrame;
  readonly deckY: number;
  readonly districtIndex: number;
  /** False when the route or the avenue rule rejected the deck box. Such a deck has no street and no posts. */
  readonly hasBox: boolean;
  readonly cellKey: string;
}

interface TwinLamp {
  readonly x: number;
  readonly z: number;
  readonly deck: TestDeck;
  readonly lamp: UrbanLampPoint;
}

/** Every deck of the grid, in index order. Its cell is the macro cell of its centre. */
function allTestDecks(): readonly TestDeck[] {
  const grid = deriveCityUrbanGrid(SEED);
  const out: TestDeck[] = [];
  for (let di = 0; di < grid.deckCount; di += 1) {
    const deck = readUrbanGroundDeck(grid, di);
    const hasBox = masses.some((m) => m.streetGrid !== undefined && m.x === deck.cx && m.z === deck.cz && m.width === deck.width);
    out.push({
      frame: { cxM: deck.cx, czM: deck.cz, widthM: deck.width, streetGrid: deck.streetGrid },
      deckY: deck.deckY,
      districtIndex: deck.districtIndex,
      hasBox,
      cellKey: urbanCellKey(Math.floor(deck.cx / URBAN_MACRO_CELL_M), Math.floor(deck.cz / URBAN_MACRO_CELL_M)),
    });
  }
  return out;
}

/** The twin lamps of the decks that hold a box, in deck order, for one macro cell. */
function twinLampsOfCell(decks: readonly TestDeck[], cell: { cellX: number; cellZ: number }): TwinLamp[] {
  const key = urbanCellKey(cell.cellX, cell.cellZ);
  const out: TwinLamp[] = [];
  for (const deck of decks) {
    if (deck.cellKey !== key || !deck.hasBox) continue;
    for (const lamp of uniqueLampPositions(urbanLampPoints(deck.frame))) {
      out.push({ x: deck.frame.cxM + lamp.x, z: deck.frame.czM + lamp.z, deck, lamp });
    }
  }
  return out;
}

/** The position key of a lamp. Both the twin and the generator compute x and z from the same floats. */
function lampKey(x: number, z: number): string {
  return `${x},${z}`;
}

/**
 * The hash key of a lamp, as the shader forms it, found from the lot numbers of its deck and the deck-local
 * position alone (no key of the module is read). x-edge lamps are searched first, then z-edge lamps, as the
 * field lists them; a corner position keeps the first of the two, as uniqueLampPositions does.
 *   x-edge, lot column j, side s (1 for +x), lot row r, index k:   key (2j + s) * 64 + k + deck[0], 2r + deck[1]
 *   z-edge, lot row j, side s (1 for +z), lot column c, index k:   key c * 64 + k + deck[0], 2(2j + s) + 1 + deck[1]
 * The deck key is floor(centre) folded by 997 and 991, the positive remainder.
 */
function lampHashKeyOf(frame: UrbanDeckFrame, x: number, z: number): readonly [number, number] {
  const numbers = frame.streetGrid;
  const n = numbers.lotsPerSide;
  const spacing = numbers.lampSpacingM;
  const span = (Math.max(80, frame.widthM + 2 - numbers.streetWidthM) - numbers.alleyWidthM * (n - 1)) / n;
  const pitch = span + numbers.alleyWidthM;
  const halfM = span / 2;
  const segments = Math.floor(span / spacing);
  const centre = (j: number): number => (j - (n - 1) / 2) * pitch;
  const positiveMod = (v: number, m: number): number => ((v % m) + m) % m;
  const deckX = positiveMod(Math.floor(frame.cxM), 997);
  const deckZ = positiveMod(Math.floor(frame.czM), 991);
  const same = (p: number, q: number): boolean => Math.abs(p - q) <= 1e-9;
  for (let j = 0; j < n; j += 1) {
    for (let r = 0; r < n; r += 1) {
      for (let s = 0; s <= 1; s += 1) {
        for (let k = 0; k <= segments; k += 1) {
          const px = centre(j) + (s === 1 ? halfM : -halfM);
          const pz = centre(r) - halfM + Math.min((k + 0.5) * spacing, span);
          if (same(x, px) && same(z, pz)) return [(2 * j + s) * 64 + k + deckX, 2 * r + deckZ];
        }
      }
    }
  }
  for (let j = 0; j < n; j += 1) {
    for (let r = 0; r < n; r += 1) {
      for (let s = 0; s <= 1; s += 1) {
        for (let k = 0; k <= segments; k += 1) {
          const qz = centre(r) + (s === 1 ? halfM : -halfM);
          const qx = centre(j) - halfM + Math.min((k + 0.5) * spacing, span);
          if (same(x, qx) && same(z, qz)) return [j * 64 + k + deckX, 2 * (2 * r + s) + 1 + deckZ];
        }
      }
    }
  }
  throw new Error(`DD-m: no lamp cell at ${x}, ${z} on a deck of ${n} lots`);
}

/** True when a pole box intrudes on a building box by more than INTRUSION_M on each axis. */
function poleInsideBuilding(x: number, y: number, z: number): boolean {
  const pole: Aabb = {
    minX: x - POLE_WIDTH_M / 2, maxX: x + POLE_WIDTH_M / 2,
    minY: y, maxY: y + URBAN_LAMP_HEIGHT_M,
    minZ: z - POLE_WIDTH_M / 2, maxZ: z + POLE_WIDTH_M / 2,
  };
  return urbanGrid.near(pole).some((entry) => intrudesDeep(pole, entry.aabb));
}

describe('district detail: lamp posts (T7s)', () => {
  let decks: readonly TestDeck[] = [];

  beforeAll(() => {
    decks = allTestDecks();
  });

  it('DD-m: no lamp post is capped in any cell of the city, so every lamp of the street light field has its pole and its head (T7u)', () => {
    // The shader draws the pool of every lamp of the field. A capped lamp has no pole and no head row, so its
    // pool would have no lamp. The check walks every cell that holds a deck.
    const grid = deriveCityUrbanGrid(SEED);
    const cells = new Set<string>();
    for (let di = 0; di < grid.deckCount; di += 1) {
      const deck = readUrbanGroundDeck(grid, di);
      cells.add(`${Math.floor(deck.cx / URBAN_MACRO_CELL_M)},${Math.floor(deck.cz / URBAN_MACRO_CELL_M)}`);
    }
    const cappedCells: string[] = [];
    let cappedPosts = 0;
    for (const key of cells) {
      const [x, z] = key.split(',').map(Number) as [number, number];
      const d = deriveCellDetail(SEED, x, z, 1);
      if (d.report.lampPostsCapped > 0) {
        cappedCells.push(key);
        cappedPosts += d.report.lampPostsCapped;
      }
    }
    expect(cells.size).toBeGreaterThan(100);
    expect(cappedCells, `cells with capped lamp posts (${cappedPosts} posts)`).toEqual([]);
  }, 300_000);

  it('DD-l: each lamp post stands on a twin lamp of its deck, the free lamps have a post up to the cap, and each head sits on its pole', () => {
    let posts = 0;
    let freeLamps = 0;
    let capped = 0;
    for (const s of sets) {
      const d = s.d1;
      const twin = twinLampsOfCell(decks, { cellX: s.cell.cx, cellZ: s.cell.cz });
      expect(d.report.lampPosts, `cell ${s.cell.key}: lamp positions of the twin`).toBe(twin.length);

      const twinIndex = new Map<string, number>();
      twin.forEach((t, i) => twinIndex.set(lampKey(t.x, t.z), i));
      const free = twin.map((t) => !poleInsideBuilding(t.x, t.deck.deckY, t.z));
      const freeList = twin.flatMap((t, i) => (free[i] ? [i] : []));
      const cap = SKYRIVER_DETAIL_LAMP_POST_CAP;
      // The stated rule: the free lamps of the cell in twin order; at most cap of them, spread evenly.
      const chosen = freeList.length <= cap
        ? freeList
        : Array.from({ length: cap }, (_, k) => freeList[Math.floor((k * freeList.length) / cap)]!);
      const chosenSet = new Set(chosen);
      // A lamp that stands in a building is dropped. The report counts every dropped lamp.
      expect(d.report.lampPostsDropped, `cell ${s.cell.key}: dropped lamp posts (buildings only in this cell)`)
        .toBe(twin.length - freeList.length);
      expect(d.report.lampPostsCapped, `cell ${s.cell.key}: capped lamp posts`).toBe(freeList.length - chosen.length);

      const poleRows: number[] = [];
      const headByKey = new Map<string, number>();
      for (let i = 0; i < d.rowCount; i += 1) {
        const name = kindName(d, i);
        if (name === 'lamp-post') poleRows.push(i);
        if (name === 'lamp-head') headByKey.set(lampKey(d.centreX[i]!, d.centreZ[i]!), i);
      }
      expect(poleRows.length, `cell ${s.cell.key}: lamp posts`).toBe(chosen.length);
      const seen = new Set<number>();
      for (const i of poleRows) {
        const key = lampKey(d.centreX[i]!, d.centreZ[i]!);
        const t = twinIndex.get(key);
        expect(t, `post ${i} of cell ${s.cell.key} stands on a twin lamp`).not.toBeUndefined();
        seen.add(t!);
        const deck = twin[t!]!.deck;
        expect(Math.abs(d.centreY[i]! - (deck.deckY + URBAN_LAMP_HEIGHT_M / 2)), `post ${i}: pole centre height`).toBeLessThanOrEqual(POST_TOL_M);
        expect(Math.abs(d.centreY[i]! - d.sizeHeight[i]! / 2 - deck.deckY), `post ${i}: pole stands on the deck top`).toBeLessThanOrEqual(POST_TOL_M);
        expect(Math.abs(d.sizeHeight[i]! - URBAN_LAMP_HEIGHT_M), `post ${i}: pole height`).toBeLessThanOrEqual(POST_TOL_M);
        expect(Math.abs(d.sizeWidth[i]! - POLE_WIDTH_M), `post ${i}: pole width`).toBeLessThanOrEqual(POST_TOL_M);
        expect(Math.abs(d.sizeDepth[i]! - POLE_WIDTH_M), `post ${i}: pole depth`).toBeLessThanOrEqual(POST_TOL_M);
        expect(d.hostBuildingId[i], `post ${i}: a deck host`).toBe(SKYRIVER_DETAIL_DECK_HOST_ID);
        // The head sits on the top of the pole, over its centre.
        const h = headByKey.get(key);
        expect(h, `post ${i} has a head`).not.toBeUndefined();
        const poleTop = d.centreY[i]! + d.sizeHeight[i]! / 2;
        expect(Math.abs(d.centreY[h!]! - HEAD_HEIGHT_M / 2 - poleTop), `head ${h} sits on pole ${i}`).toBeLessThanOrEqual(POST_TOL_M);
        expect(Math.abs(d.sizeWidth[h!]! - HEAD_WIDTH_M), `head ${h}: width`).toBeLessThanOrEqual(POST_TOL_M);
        expect(Math.abs(d.sizeHeight[h!]! - HEAD_HEIGHT_M), `head ${h}: height`).toBeLessThanOrEqual(POST_TOL_M);
      }
      // The posts are exactly the chosen free lamps.
      expect([...seen].sort((a, b) => a - b), `cell ${s.cell.key}: posts are the chosen free lamps`)
        .toEqual([...chosenSet].sort((a, b) => a - b));
      for (const i of freeList) {
        if (!chosenSet.has(i)) continue;
        expect(seen.has(i), `free lamp ${i} inside the cap has a post`).toBe(true);
      }
      expect(headByKey.size, `cell ${s.cell.key}: heads`).toBe(poleRows.length);
      posts += poleRows.length;
      freeLamps += freeList.length;
      capped += freeList.length - chosen.length;
    }
    expect(posts, 'lamp posts in the test cells').toBeGreaterThan(500);
    expect(capped, 'lamp posts capped by the cap in the test cells (report)').toBeGreaterThanOrEqual(0);
    expect(freeLamps).toBeGreaterThanOrEqual(posts);
  });

  it('DD-m: each head takes the shade of its lamp state: off 255, accent accent row, normal lamp row; off share 0.06 to 0.14', () => {
    let heads = 0;
    let off = 0;
    let accent = 0;
    let exactHashChecked = 0;
    for (const s of sets) {
      const d = s.d1;
      const twin = twinLampsOfCell(decks, { cellX: s.cell.cx, cellZ: s.cell.cz });
      const byKey = new Map<string, TwinLamp>();
      for (const t of twin) byKey.set(lampKey(t.x, t.z), t);
      for (let i = 0; i < d.rowCount; i += 1) {
        if (kindName(d, i) !== 'lamp-head') continue;
        heads += 1;
        const t = byKey.get(lampKey(d.centreX[i]!, d.centreZ[i]!));
        expect(t, `head ${i} sits on a twin lamp`).not.toBeUndefined();
        const archetype = SKYRIVER_DISTRICT_ARCHETYPES[d.districtIndex[i]!]!;
        const lampRow = SKYRIVER_DETAIL_WINDOW_SHADE_ROWS.indexOf(archetype.kit.ground.lampShade);
        const accentRow = SKYRIVER_DETAIL_WINDOW_SHADE_ROWS.indexOf(archetype.kit.street.signShades[1] ?? archetype.kit.street.signShades[0]!);
        const state = t!.lamp.state;
        const want = !state.on ? NO_SHADE : state.accent ? accentRow : lampRow;
        expect(d.shade[i], `head ${i} (${archetype.id}): shade of its lamp state`).toBe(want);
        // The head state is the state of the exact hash of its lamp cell and deck key: the same two whole
        // numbers that the shader forms from the lamp cell index and the deck key.
        const hashKey = lampHashKeyOf(t!.deck.frame, t!.lamp.x, t!.lamp.z);
        expect(state, `head ${i} (${archetype.id}): state of the exact hash of key ${hashKey.join(',')}`)
          .toEqual(urbanLampStateOfCell(hashKey[0], hashKey[1]));
        exactHashChecked += 1;
        if (!state.on) off += 1;
        if (state.on && state.accent) accent += 1;
      }
    }
    const offShare = off / heads;
    expect(heads, 'lamp heads in the test cells').toBeGreaterThan(500);
    expect(offShare, 'off share of lamp heads').toBeGreaterThanOrEqual(LAMP_OFF_SHARE_MIN);
    expect(offShare, 'off share of lamp heads').toBeLessThanOrEqual(LAMP_OFF_SHARE_MAX);
    expect(accent, 'accent heads in the test cells').toBeGreaterThan(0);
    expect(exactHashChecked, 'heads checked against the exact hash').toBe(heads);
  });

  it('DD-m (rows): each district lamp row and accent row are the rows of the render layer', () => {
    for (let dist = 0; dist < SKYRIVER_DISTRICT_ARCHETYPES.length; dist += 1) {
      const archetype = SKYRIVER_DISTRICT_ARCHETYPES[dist]!;
      const lampRow = SKYRIVER_DETAIL_WINDOW_SHADE_ROWS.indexOf(archetype.kit.ground.lampShade);
      expect(lampRow, `${archetype.id}: lamp row`).toBeGreaterThanOrEqual(0);
      expect(WINDOW_PALETTE_SOURCES[lampRow]!.shade, `${archetype.id}: lamp row name`).toBe(archetype.kit.ground.lampShade);
      // windowPalette.ts gives the accent lamp the second sign shade, or, for a one-shade kit, the
      // first accent of the lamp shade. The head's accent row must show that colour.
      const second = archetype.kit.street.signShades[1];
      const renderAccent = second !== undefined
        ? WINDOW_PALETTE_SOURCES[SKYRIVER_DETAIL_WINDOW_SHADE_ROWS.indexOf(second)]!.primary
        : WINDOW_PALETTE_SOURCES[lampRow]!.accents[0];
      const accentRow = SKYRIVER_DETAIL_WINDOW_SHADE_ROWS.indexOf(second ?? archetype.kit.street.signShades[0]!);
      expect(WINDOW_PALETTE_SOURCES[accentRow]!.primary, `${archetype.id}: accent row colour`).toEqual(renderAccent);
    }
  });

  it('DD-n: the twin and the shader use the same lamp cells, lot edges and pool; 200 random points and 20 hand positions agree', () => {
    const glsl = readFileSync(fileURLToPath(new URL('../src/render/city.ts', import.meta.url)), 'utf8');
    const snippets = [
      'vec2 cell = vec2( ( 2.0 * jx + step( 0.0, es ) ) * 64.0 + k, 2.0 * jr ) + deckKey;',
      'vec2 cell = vec2( jc * 64.0 + k, 2.0 * ( 2.0 * jz + step( 0.0, es ) ) + 1.0 ) + deckKey;',
      'float lampZ = cz - L.halfM + min( ( k + 0.5 ) * spacing, L.span );',
      'float lampX = cx - L.halfM + min( ( k + 0.5 ) * spacing, L.span );',
      'float k = clamp( floor( ( p.y - cz + L.halfM ) / spacing ), 0.0, segments );',
      'float k = clamp( floor( ( p.x - cx + L.halfM ) / spacing ), 0.0, segments );',
      'float r0 = URBAN_LAMP_POOL_SCALE * spacing;',
      'float u = 1.0 + d * d / ( r0 * r0 );',
      'return 1.0 / ( u * u );',
      'return vec2( urbanExactMod( floor( vDeckFrame.x ), 997.0 ), urbanExactMod( floor( vDeckFrame.y ), 991.0 ) );',
      'float cz = ( jr - 0.5 * ( L.n - 1.0 ) ) * L.pitch;',
      'float cx = ( jc - 0.5 * ( L.n - 1.0 ) ) * L.pitch;',
      '${URBAN_LAMP_GLSL}',
    ];
    for (const text of snippets.slice(0, -1)) {
      expect(glsl.includes(text), `city.ts has the lamp expression: ${text}`).toBe(true);
    }
    expect(glsl.includes(snippets[snippets.length - 1]!), 'city.ts builds the lamp block from URBAN_LAMP_GLSL').toBe(true);

    // The deck with the most lamps, from the twin.
    let best: TestDeck | undefined;
    let bestCount = 0;
    for (const deck of decks) {
      if (!deck.hasBox) continue;
      const count = urbanLampPoints(deck.frame).length;
      if (count > bestCount) {
        bestCount = count;
        best = deck;
      }
    }
    expect(best, 'a deck with lamps').toBeDefined();
    const frame = best!.frame;
    const all = urbanLampPoints(frame);
    const spacing = frame.streetGrid.lampSpacingM;
    // A fixed generator of points, so the check repeats.
    let state = 0x2545f491;
    const next = (): number => {
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
      return state / 4294967296;
    };
    const half = frame.widthM / 2;
    for (let n = 0; n < 200; n += 1) {
      const x = (2 * next() - 1) * half;
      const z = (2 * next() - 1) * half;
      const candidates = urbanLampCandidates(frame, x, z);
      const dist = (p: { x: number; z: number }): number => Math.hypot(p.x - x, p.z - z);
      let nearest = all[0]!;
      for (const p of all) if (dist(p) < dist(nearest)) nearest = p;
      const nearestCandidate = Math.min(...candidates.map(dist));
      // The nearest lamp is a candidate, or ties with one. The pool falls off with distance, so the
      // candidate with the nearest lamp has the largest pool of all lamps.
      expect(dist(nearest) >= nearestCandidate - 1e-9, `point ${n}: the nearest lamp is among the candidates`).toBe(true);
      const poolCandidate = Math.max(...candidates.map((c) => urbanLampPoolTwin(dist(c), spacing)));
      const poolAll = Math.max(...all.map((p) => urbanLampPoolTwin(dist(p), spacing)));
      expect(Math.abs(poolCandidate - poolAll), `point ${n}: the candidate pool equals the largest pool`).toBeLessThanOrEqual(1e-12);
    }

    // Twenty positions, computed by hand from the deck numbers: lot (0, 0), its east side, then its north side.
    const n = frame.streetGrid.lotsPerSide;
    const cellSize = frame.widthM + 2;
    const buildable = Math.max(80, cellSize - frame.streetGrid.streetWidthM);
    const span = (buildable - frame.streetGrid.alleyWidthM * (n - 1)) / n;
    const pitch = span + frame.streetGrid.alleyWidthM;
    const halfM = span / 2;
    const cx0 = -((n - 1) / 2) * pitch;
    const cz0 = cx0;
    const segments = Math.floor(span / spacing);
    // Lots (0, 0), (1, 0), (0, 1), (1, 1): the east side of each lot, then its north side, until 20 positions.
    const byHand: { edge: 'x' | 'z'; x: number; z: number }[] = [];
    const lotCentre = (j: number): number => cx0 + j * pitch;
    for (const [jx, jr] of [[0, 0], [1, 0], [0, 1], [1, 1]] as const) {
      if (jx >= n || jr >= n) continue;
      const cx = lotCentre(jx);
      const cz = lotCentre(jr);
      for (let k = 0; k <= segments && byHand.length < 20; k += 1) {
        byHand.push({ edge: 'x', x: cx + halfM, z: cz - halfM + Math.min((k + 0.5) * spacing, span) });
      }
      for (let k = 0; k <= segments && byHand.length < 20; k += 1) {
        byHand.push({ edge: 'z', x: cx - halfM + Math.min((k + 0.5) * spacing, span), z: cz + halfM });
      }
    }
    expect(byHand.length, 'hand positions').toBe(20);
    // Each hand position is a twin lamp of the same edge: the twin holds it, whatever its order.
    byHand.forEach((h, i) => {
      const hit = all.some((p) => p.edge === h.edge && Math.abs(p.x - h.x) <= 1e-9 && Math.abs(p.z - h.z) <= 1e-9);
      expect(hit, `hand position ${i} (${h.edge}-edge at ${h.x.toFixed(3)}, ${h.z.toFixed(3)}) is a twin lamp`).toBe(true);
    });
  });
});

// ---------------------------------------------------------------------------------------------
// T12c. The skyline signatures: coverage (DD-p), size (DD-q), the blade signs by height (DD-r), the roof
// parts (DD-s), the size rule of the new rows (DD-t), and exclusivity (DD-u). Each check uses the test cells.
// ---------------------------------------------------------------------------------------------

/** The signature kinds of each district (its archetype id). DD-u checks that no other district draws them. */
const SIGNATURE_BY_DISTRICT: Readonly<Record<string, readonly string[]>> = Object.freeze({
  'spire-core': ['needle-crown'],
  'velvet-terraces': ['terrace-rail', 'terrace-lamp'],
  'sky-gardens': ['garden-edge', 'tree', 'garden-uplight', 'vine'],
  'foundry-docks': ['stack', 'gantry', 'pipe'],
  'civic-arcology': ['atrium-band', 'portal', 'colonnade'],
  'neon-market': ['stall', 'lantern', 'lantern-string'],
});

/** The T12c kinds, all of them. DD-t checks each row of these kinds against the size rule. */
const T12C_KIND_NAMES: ReadonlySet<string> = new Set([
  'needle-crown', 'terrace-rail', 'terrace-lamp', 'garden-edge', 'tree', 'garden-uplight', 'vine', 'stack', 'gantry',
  'pipe', 'atrium-band', 'portal', 'colonnade', 'stall', 'lantern', 'lantern-string', 'roof-edge-light',
]);

/** The rows of each test building, with the building. */
function testBuildings(): readonly { readonly building: UrbanBuilding; readonly rows: readonly SkyriverDetailRow[] }[] {
  const out: { building: UrbanBuilding; rows: SkyriverDetailRow[] }[] = [];
  for (const s of sets) {
    for (const id of s.cell.buildingIds) {
      out.push({ building: index.byId.get(id)!, rows: [...cellDetailRowsOfBuilding(s.d1, id)] });
    }
  }
  return out;
}

/**
 * The setback edges of a building: each box whose top lies below the building top, and each of its four faces
 * whose edge is not covered by a box above (tested at the middle of the edge, 0.5 m in). The returned list holds
 * the box, the face length (2 times the tangent half size) and the face index.
 */
function setbackEdgesOf(buildingId: number): readonly { readonly box: Obb; readonly length: number; readonly face: number }[] {
  const boxes = BOXES_BY_BUILDING.get(buildingId)!;
  const top = Math.max(...boxes.map((b) => b.cy + b.h / 2));
  const out: { box: Obb; length: number; face: number }[] = [];
  boxes.forEach((box, j) => {
    const boxTop = box.cy + box.h / 2;
    if (boxTop >= top - TOUCH_OUT_M) return;
    const c = Math.cos(box.yaw);
    const sn = Math.sin(box.yaw);
    const faces = [
      { du: box.w / 2, dv: 0, length: box.d },
      { du: -box.w / 2, dv: 0, length: box.d },
      { du: 0, dv: box.d / 2, length: box.w },
      { du: 0, dv: -box.d / 2, length: box.w },
    ];
    faces.forEach((f, face) => {
      // The mid point of the edge, 0.5 m in from the edge, in world x and z.
      const iu = f.du === 0 ? 0 : -Math.sign(f.du) * 0.5;
      const iv = f.dv === 0 ? 0 : -Math.sign(f.dv) * 0.5;
      const x = box.cx + (f.du + iu) * c + (f.dv + iv) * sn;
      const z = box.cz - (f.du + iu) * sn + (f.dv + iv) * c;
      const covered = boxes.some((other, k) => {
        if (k === j) return false;
        const otherTop = other.cy + other.h / 2;
        const otherBottom = other.cy - other.h / 2;
        if (!(otherTop > boxTop + TOUCH_OUT_M && otherBottom < boxTop + TOUCH_OUT_M)) return false;
        const p = localOf(other, x, z);
        return Math.abs(p.u) <= other.w / 2 + EPS && Math.abs(p.v) <= other.d / 2 + EPS;
      });
      if (!covered) out.push({ box, length: f.length, face });
    });
  });
  return out;
}

/** The length of a row along its longer horizontal side. */
function rowLength(row: SkyriverDetailRow): number {
  return Math.max(row.size[0], row.size[2]);
}

/** The share of a list that a predicate holds for. An empty list gives 0, and the caller checks its size. */
function shareOf<T>(items: readonly T[], pred: (item: T) => boolean): number {
  return items.length === 0 ? 0 : items.filter(pred).length / items.length;
}

describe('district detail: skyline signatures (T12c)', () => {
  it('DD-p: each district has its skyline part on the buildings it names, at the coverage that the planner set', () => {
    const per = testBuildings();
    const of = (districtIndex: number): readonly { readonly building: UrbanBuilding; readonly rows: readonly SkyriverDetailRow[] }[] =>
      per.filter((b) => b.building.districtIndex === districtIndex);
    const has = (rows: readonly SkyriverDetailRow[], name: string): boolean => rows.some((r) => r.kind.name === name);

    const spire = of(1);
    const spireShare = shareOf(spire, (b) => has(b.rows, 'needle-crown'));
    expect(spire.length, 'spire-core buildings in the test cells').toBeGreaterThan(5);
    // T15b: the tallest 40 % of the spire-core towers of the seed carry a crown (crownIdsOf; DD-ad checks the set). The test
    // cells hold shorter towers too, so their share is lower than 40 %. This was 0.7 (every tall tower).
    expect(spireShare, 'spire-core: needle-crown on the buildings').toBeGreaterThanOrEqual(0.15);

    const velvet = of(3).filter((b) => setbackEdgesOf(b.building.id).length > 0);
    expect(velvet.length, 'velvet-terraces buildings with a setback').toBeGreaterThan(5);
    expect(shareOf(velvet, (b) => has(b.rows, 'terrace-rail')), 'velvet-terraces: terrace-rail on the setback buildings').toBeGreaterThanOrEqual(0.9);

    const sky = of(5);
    expect(sky.length, 'sky-gardens buildings in the test cells').toBeGreaterThan(5);
    // T15g: the garden band is replaced by a canopy on the edge (T15b had a band with trees).
    expect(shareOf(sky, (b) => has(b.rows, 'tree')), 'sky-gardens: a garden canopy').toBeGreaterThanOrEqual(0.8);
    const skyWithSetback = sky.filter((b) => setbackEdgesOf(b.building.id).length > 0);
    expect(shareOf(skyWithSetback, (b) => has(b.rows, 'vine')), 'sky-gardens: a vine on the setback buildings (at least half)').toBeGreaterThanOrEqual(0.5);

    const foundry = of(2);
    expect(foundry.length, 'foundry-docks buildings in the test cells').toBeGreaterThan(5);
    expect(shareOf(foundry, (b) => has(b.rows, 'stack') || has(b.rows, 'gantry')), 'foundry-docks: stack or gantry').toBeGreaterThanOrEqual(0.6);

    const civic = of(4).filter((b) => {
      const base = masses[b.building.boxes[0]!.massIndex]!;
      return Math.max(base.width, base.depth) > 60;
    });
    expect(civic.length, 'civic-arcology buildings wider than 60 m in the test cells').toBeGreaterThan(0);
    expect(shareOf(civic, (b) => has(b.rows, 'atrium-band')), 'civic-arcology: atrium-band on the wide buildings').toBeGreaterThanOrEqual(0.9);

    // T12f: the stall rows stand on the street faces of the buildings. DD-y checks the rule.
    expect(neonStallRows().length, 'neon-market stall rows in the test cells').toBeGreaterThan(20);
  });

  it('DD-q: each signature part has the size the planner set (crowns, rails, gardens, stacks, gantries, atrium bands)', () => {
    let crowns = 0;
    let gardens = 0;
    let gardenLength = 0;
    let trees = 0;
    for (const { building, rows } of testBuildings()) {
      const crownRows = rows.filter((r) => r.kind.name === 'needle-crown');
      if (crownRows.length > 0) {
        crowns += 1;
        // T15g. The tiers (square rows wider than 2.5 m) are 25 to 60 m high in all. The needle (a 1 m row) is 30 to 80 m.
        const tiers = crownRows.filter((r) => r.size[0] > 2.5);
        const top = Math.max(...tiers.map((r) => r.centre[1] + r.size[1] / 2));
        const bottom = Math.min(...tiers.map((r) => r.centre[1] - r.size[1] / 2));
        const height = top - bottom;
        expect(height, `crown of building ${building.id}: tiers at least 25 m`).toBeGreaterThanOrEqual(25 - EPS);
        expect(height, `crown of building ${building.id}: tiers at most 60 m`).toBeLessThanOrEqual(60 + EPS);
        // T15g: the needle is the 1 m row above the top tier (the fins are 1 m rows inside the tiers, and the beacon is 0.8 m).
        const tierTopY = Math.max(...tiers.map((r) => r.centre[1] + r.size[1] / 2));
        const needles = crownRows.filter((r) => Math.abs(r.size[0] - 1) < EPS && r.centre[1] - r.size[1] / 2 >= tierTopY - 0.05);
        expect(needles.length, `crown of building ${building.id}: one needle`).toBe(1);
        expect(needles[0]!.size[1], `crown of building ${building.id}: needle at least 30 m`).toBeGreaterThanOrEqual(30 - EPS);
        expect(needles[0]!.size[1], `crown of building ${building.id}: needle at most 80 m`).toBeLessThanOrEqual(80 + EPS);
        const crownTop = Math.max(...crownRows.map((r) => r.centre[1] + r.size[1] / 2));
        const crownBottom = Math.min(...crownRows.map((r) => r.centre[1] - r.size[1] / 2));
        expect(crownTop - crownBottom, `crown of building ${building.id}: at most 0.6 of the building height`).toBeLessThanOrEqual(0.6 * building.heightM + EPS);
        expect(crownTop - crownBottom, `crown of building ${building.id}: at most 380 m`).toBeLessThanOrEqual(380 + EPS);
      }
      // Terrace rails: the rails on a setback cover at least 90 % of its free edge length.
      const edgesOfSetbacks = setbackEdgesOf(building.id);
      if (edgesOfSetbacks.length > 0 && building.districtIndex === 3) {
        let railLength = 0;
        for (const rail of rows.filter((r) => r.kind.name === 'terrace-rail')) {
          const onSetback = edgesOfSetbacks.some((e) => {
            const boxTop = e.box.cy + e.box.h / 2;
            const p = localOf(e.box, rail.centre[0], rail.centre[2]);
            // A setback rail rests on its top (its centre 0.15 m above it) or on its parapet (1.35 m above it).
            const aboveTop = rail.centre[1] - boxTop;
            return aboveTop >= 0 && aboveTop <= 1.6 && Math.abs(p.u) <= e.box.w / 2 + 1 && Math.abs(p.v) <= e.box.d / 2 + 1;
          });
          if (onSetback) railLength += rowLength(rail);
        }
        const edgeLength = edgesOfSetbacks.reduce((sum, e) => sum + e.length, 0);
        expect(railLength / edgeLength, `terrace rails on building ${building.id}: share of its setback edges`).toBeGreaterThanOrEqual(0.9);
      }
      // T15g. Gardens: a garden canopy is 6 to 14 m wide and 4 to 9 m tall (DD-af checks the size). A building with a canopy
      // is a garden. T15b had edge bands with one tree per 8 m; T15g replaced the bands with canopies.
      const canopies = rows.filter((r) => r.kind.name === 'tree');
      if (canopies.length > 0) {
        gardens += 1;
        gardenLength += canopies.reduce((sum, r) => sum + rowLength(r), 0);
        trees += canopies.length;
      }
      for (const stack of rows.filter((r) => r.kind.name === 'stack')) {
        // T15g: a stack is 50 to 140 m high (was 40 to 120 m).
        expect(stack.size[1], `stack of building ${building.id}: at least 50 m high`).toBeGreaterThanOrEqual(50 - EPS);
        expect(stack.size[1], `stack of building ${building.id}: at most 140 m high`).toBeLessThanOrEqual(140 + EPS);
      }
      // Gantry: the beam is long enough to span the gap between the legs, and the legs stand on opposite sides.
      const beams = rows.filter((r) => r.kind.name === 'gantry' && rowLength(r) > 20);
      const legs = rows.filter((r) => r.kind.name === 'gantry' && rowLength(r) <= 20);
      if (beams.length > 0) {
        expect(beams.length, `gantry of building ${building.id}: one beam`).toBe(1);
        expect(legs.length, `gantry of building ${building.id}: two legs`).toBe(2);
        const beam = beams[0]!;
        const axis = [Math.cos(beam.yawRad), -Math.sin(beam.yawRad)] as const;
        const [l0, l1] = legs as [SkyriverDetailRow, SkyriverDetailRow];
        const along = (r: SkyriverDetailRow): number => (r.centre[0] - beam.centre[0]) * axis[0] + (r.centre[2] - beam.centre[2]) * axis[1];
        const gap = Math.abs(along(l0) - along(l1));
        expect(rowLength(beam), `gantry of building ${building.id}: beam spans its legs`).toBeGreaterThanOrEqual(gap - EPS);
        expect(Math.sign(along(l0)) !== Math.sign(along(l1)), `gantry of building ${building.id}: legs on two sides`).toBe(true);
      }
      // Atrium bands: the band covers at least 85 % of the facade it stands on.
      for (const band of rows.filter((r) => r.kind.name === 'atrium-band')) {
        const host = masses[band.hostMassIndex]!;
        expect(rowLength(band) / Math.max(host.width, host.depth), `atrium band of building ${building.id} covers its facade`).toBeGreaterThanOrEqual(0.85);
      }
    }
    // T15b: the crowns are the tallest 40 % of the spire-core towers (DD-ad), so the test cells hold fewer crowns: at least 5.
    expect(crowns, 'buildings with a crown').toBeGreaterThanOrEqual(5);
    expect(gardens, 'buildings with a garden').toBeGreaterThan(5);
    expect(trees, 'trees in the test gardens').toBeGreaterThan(0);
    expect(gardenLength, 'garden edge length in the test cells').toBeGreaterThan(0);
  });

  it('DD-r: in neon-market, a building above 40 m has a blade sign in each third of its height, for at least half of them', () => {
    const tall = testBuildings().filter((b) => b.building.districtIndex === 0 && b.building.heightM > 40);
    expect(tall.length, 'neon-market buildings above 40 m in the test cells').toBeGreaterThan(5);
    const inEachThird = shareOf(tall, ({ building, rows }) => {
      const signs = rows.filter((r) => r.kind.name === 'blade-sign' || r.kind.name === 'billboard');
      return [0, 1, 2].every((third) => {
        const lo = building.groundY + (building.heightM * third) / 3;
        const hi = building.groundY + (building.heightM * (third + 1)) / 3;
        return signs.some((r) => r.centre[1] >= lo && r.centre[1] <= hi);
      });
    });
    expect(inEachThird, 'neon-market: a sign row in each third of the tall buildings').toBeGreaterThanOrEqual(0.5);
  });

  it('DD-s: each district has at least 6 roof parts per building at density 1.0 (parapets not counted)', () => {
    const per = SKYRIVER_DISTRICT_ARCHETYPES.map(() => ({ buildings: 0, roof: 0 }));
    for (const { building, rows } of testBuildings()) {
      per[building.districtIndex]!.buildings += 1;
      per[building.districtIndex]!.roof += rows.filter((r) => r.kind.class === 'roof' && r.kind.name !== 'parapet').length;
    }
    SKYRIVER_DISTRICT_ARCHETYPES.forEach((arch, i) => {
      const p = per[i]!;
      expect(p.buildings, `${arch.id}: buildings in the test cells`).toBeGreaterThan(0);
      expect(p.roof / p.buildings, `${arch.id}: roof parts per building`).toBeGreaterThanOrEqual(6);
    });
  });

  it('DD-t: every row of a T12c kind keeps the size rule, so each compound part is made of rows that keep it', () => {
    let checked = 0;
    for (const s of sets) {
      const d = s.d1;
      for (let i = 0; i < d.rowCount; i += 1) {
        const name = kindName(d, i);
        if (!T12C_KIND_NAMES.has(name)) continue;
        checked += 1;
        const dims = [d.sizeWidth[i]!, d.sizeHeight[i]!, d.sizeDepth[i]!];
        const long = dims.filter((v) => v > 8).length;
        const thirdAbove = dims.filter((v) => v <= 8 && v > 2.5).length;
        expect(long >= 2 && (long === 3 || thirdAbove > 0), `row ${i} (${name}): dims ${dims.join(' x ')}`).toBe(false);
      }
    }
    expect(checked, 'T12c rows checked').toBeGreaterThan(1000);
  });

  it('DD-u: each signature kind is drawn only in its own district (share 0 in the others); roof edge lights are in all', () => {
    const owner = new Map<string, string>();
    for (const [district, names] of Object.entries(SIGNATURE_BY_DISTRICT)) {
      for (const name of names) owner.set(name, district);
    }
    const districtOfIndex = (i: number): string => SKYRIVER_DISTRICT_ARCHETYPES[i]!.id;
    const counts = new Map<string, Map<string, number>>();
    for (const s of sets) {
      const d = s.d1;
      for (let i = 0; i < d.rowCount; i += 1) {
        const name = kindName(d, i);
        if (!owner.has(name)) continue;
        const byDistrict = counts.get(name) ?? new Map<string, number>();
        const district = districtOfIndex(d.districtIndex[i]!);
        byDistrict.set(district, (byDistrict.get(district) ?? 0) + 1);
        counts.set(name, byDistrict);
      }
    }
    for (const [name, district] of owner) {
      const byDistrict = counts.get(name) ?? new Map<string, number>();
      for (const [other, n] of byDistrict) {
        expect(other, `${name} is drawn in ${other}`).toBe(district);
        expect(n).toBeGreaterThanOrEqual(0);
      }
    }
    // The roof edge light is in all districts but velvet (the velvet rails stand on the same parapets).
    const roofEdge = new Set<string>();
    for (const s of sets) {
      const d = s.d1;
      for (let i = 0; i < d.rowCount; i += 1) {
        if (kindName(d, i) === 'roof-edge-light') roofEdge.add(districtOfIndex(d.districtIndex[i]!));
      }
    }
    expect(roofEdge.size, 'districts with a roof edge light').toBeGreaterThanOrEqual(5);
  });
});

// ---------------------------------------------------------------------------------------------
// T12f: the street side. The test has its own geometry: the outward gap of a face, the deck and lot squares,
// the bay coverage of a face. None of it is taken from the generator.
// ---------------------------------------------------------------------------------------------

/** A face is street-facing when its outward gap is at least this long, metres (the planner's rule). */
const STREET_GAP_TEST_M = 6;
/** The gap rays: fractions of the half-width of the face. A gap that meets nothing reads this cap. */
const GAP_FRACTIONS: readonly number[] = [-0.8, -0.4, 0, 0.4, 0.8];
const GAP_CAP_M = 400;
/** The planner's lit share of the frontage bays of each district. */
const PLANNER_LIT_SHARE: Readonly<Record<string, number>> = {
  'neon-market': 0.7, 'velvet-terraces': 0.5, 'civic-arcology': 0.3, 'sky-gardens': 0.3, 'spire-core': 0.25, 'foundry-docks': 0.15,
};
const BAND_COVER_MIN = 0.8;
const BAND_TOP_M = 6;
const BAY_LIT_SHARE_TOLERANCE = 0.1;
const FLIER_KERB_DENSE_M = 40;
const FLIER_KERB_OTHER_M = 80;
const FLIER_LAMP_MIN_M = 2;
const FLIER_LOT_MAX_M = 8;
const STALL_NEAR_M = 10;
const STALL_NEAR_SHARE_MIN = 0.6;
const STRING_ABOVE_MIN_M = 8;
const STRING_ABOVE_MAX_M = 14;

interface StreetDeck {
  readonly cx: number;
  readonly cz: number;
  readonly width: number;
  readonly deckY: number;
  readonly districtIndex: number;
  readonly streetGrid: UrbanDeckFrame['streetGrid'];
  readonly cellKey: string;
}

let streetDecks: readonly StreetDeck[] = [];

function buildStreetDecks(): void {
  const grid = deriveCityUrbanGrid(SEED);
  const list: StreetDeck[] = [];
  for (let di = 0; di < grid.deckCount; di += 1) {
    const deck = readUrbanGroundDeck(grid, di);
    list.push({
      cx: deck.cx,
      cz: deck.cz,
      width: deck.width,
      deckY: deck.deckY,
      districtIndex: deck.districtIndex,
      streetGrid: deck.streetGrid,
      cellKey: urbanCellKey(Math.floor(deck.cx / MACRO_CELL_M), Math.floor(deck.cz / MACRO_CELL_M)),
    });
  }
  streetDecks = list;
}

/** The deck whose square holds a point, or undefined. */
function streetDeckAt(x: number, z: number): StreetDeck | undefined {
  return streetDecks.find((d) => Math.abs(x - d.cx) <= d.width / 2 && Math.abs(z - d.cz) <= d.width / 2);
}

/** The frame of one face of a box: the outward normal, the tangent, the face centre, and the half sizes. */
interface FaceFrame {
  readonly nx: number;
  readonly nz: number;
  readonly tx: number;
  readonly tz: number;
  readonly ox: number;
  readonly oz: number;
  readonly halfN: number;
  readonly halfT: number;
}

/** Face 0 looks along +width, face 1 along -width, face 2 along +depth, face 3 along -depth. */
function faceFrameOf(b: Obb, face: number): FaceFrame {
  const c = Math.cos(b.yaw);
  const sn = Math.sin(b.yaw);
  const widthX = c;
  const widthZ = -sn;
  const depthX = sn;
  const depthZ = c;
  const alongWidth = face < 2;
  const sign = face % 2 === 0 ? 1 : -1;
  const nx = sign * (alongWidth ? widthX : depthX);
  const nz = sign * (alongWidth ? widthZ : depthZ);
  const halfN = alongWidth ? b.w / 2 : b.d / 2;
  const halfT = alongWidth ? b.d / 2 : b.w / 2;
  return {
    nx,
    nz,
    tx: alongWidth ? depthX : widthX,
    tz: alongWidth ? depthZ : widthZ,
    ox: b.cx + nx * halfN,
    oz: b.cz + nz * halfN,
    halfN,
    halfT,
  };
}

/** The first entry of a ray into an axis box (x and z), in metres. Infinity for no entry. */
function rayEntryTest(px: number, pz: number, dx: number, dz: number, box: Aabb): number {
  let tMin = -Infinity;
  let tMax = Infinity;
  if (Math.abs(dx) < 1e-9) {
    if (px < box.minX || px > box.maxX) return Infinity;
  } else {
    const t1 = (box.minX - px) / dx;
    const t2 = (box.maxX - px) / dx;
    tMin = Math.max(tMin, Math.min(t1, t2));
    tMax = Math.min(tMax, Math.max(t1, t2));
  }
  if (Math.abs(dz) < 1e-9) {
    if (pz < box.minZ || pz > box.maxZ) return Infinity;
  } else {
    const t1 = (box.minZ - pz) / dz;
    const t2 = (box.maxZ - pz) / dz;
    tMin = Math.max(tMin, Math.min(t1, t2));
    tMax = Math.min(tMax, Math.max(t1, t2));
  }
  if (tMax < Math.max(tMin, 0)) return Infinity;
  return Math.max(tMin, 0);
}

/** The distance along a ray from a deck point to the deck edge. */
function deckExitTest(px: number, pz: number, dx: number, dz: number, deck: StreetDeck): number {
  const half = deck.width / 2;
  let best = Infinity;
  if (dx > 1e-9) best = Math.min(best, (deck.cx + half - px) / dx);
  else if (dx < -1e-9) best = Math.min(best, (deck.cx - half - px) / dx);
  if (dz > 1e-9) best = Math.min(best, (deck.cz + half - pz) / dz);
  else if (dz < -1e-9) best = Math.min(best, (deck.cz - half - pz) / dz);
  return Math.max(0, best);
}

/**
 * The outward gap of a face of a base box, in metres (the planner's rule). It is the least distance from the face,
 * measured outward, to another building box of the seed or to the deck border, over five rays on the face.
 */
function testFaceGapM(building: UrbanBuilding, box: Obb, face: number): number {
  const f = faceFrameOf(box, face);
  const deck = streetDeckAt(building.centreX, building.centreZ);
  let gap = GAP_CAP_M;
  for (const k of GAP_FRACTIONS) {
    const px = f.ox + f.tx * k * f.halfT;
    const pz = f.oz + f.tz * k * f.halfT;
    if (deck !== undefined) gap = Math.min(gap, deckExitTest(px, pz, f.nx, f.nz, deck));
    const reach: Aabb = {
      minX: Math.min(px, px + f.nx * GAP_CAP_M),
      maxX: Math.max(px, px + f.nx * GAP_CAP_M),
      minY: -1e9,
      maxY: 1e9,
      minZ: Math.min(pz, pz + f.nz * GAP_CAP_M),
      maxZ: Math.max(pz, pz + f.nz * GAP_CAP_M),
    };
    for (const entry of urbanGrid.near(reach)) {
      if (entry.id === building.id) continue;
      gap = Math.min(gap, rayEntryTest(px, pz, f.nx, f.nz, entry.aabb));
    }
  }
  return gap;
}

/** The face of a box whose plane lies nearest to a point (x, z). */
function nearestFaceOf(b: Obb, x: number, z: number): number {
  const { u, v } = localOf(b, x, z);
  const dists = [Math.abs(u - b.w / 2), Math.abs(u + b.w / 2), Math.abs(v - b.d / 2), Math.abs(v + b.d / 2)];
  let best = 0;
  for (let face = 1; face < 4; face += 1) if (dists[face]! < dists[best]!) best = face;
  return best;
}

/** The stage 1 boxes of a building, as OBBs with their mass index. */
function baseBoxesOf(building: UrbanBuilding): readonly { readonly obb: Obb; readonly massIndex: number }[] {
  return building.boxes
    .filter((ref) => ref.stage === 1)
    .map((ref) => ({ obb: massObb(masses[ref.massIndex]!), massIndex: ref.massIndex }));
}

/** The total length of a union of intervals, clipped to [lo, hi]. */
function unionLength(intervals: readonly (readonly [number, number])[], lo: number, hi: number): number {
  const clipped = intervals
    .map(([a, b]) => [Math.max(lo, a), Math.min(hi, b)] as const)
    .filter(([a, b]) => b > a)
    .sort((p, q) => p[0] - q[0]);
  let total = 0;
  let cursor = -Infinity;
  for (const [a, b] of clipped) {
    const start = Math.max(a, cursor);
    if (b > start) total += b - start;
    cursor = Math.max(cursor, b);
  }
  return total;
}

/** The distance from a point to an axis box (x and z), metres. */
function pointToBoxXZ(x: number, z: number, box: Aabb): number {
  const dx = Math.max(box.minX - x, 0, x - box.maxX);
  const dz = Math.max(box.minZ - z, 0, z - box.maxZ);
  return Math.hypot(dx, dz);
}

/** The rows of one kind in a cell, as indices. */
function rowsOfKind(d: CellDetail, name: string): number[] {
  const out: number[] = [];
  for (let i = 0; i < d.rowCount; i += 1) if (kindName(d, i) === name) out.push(i);
  return out;
}

/** The neon-market stall rows of the test cells, as (x, z) points. */
function neonStallRows(): readonly { readonly x: number; readonly z: number; readonly cellKey: string }[] {
  const out: { x: number; z: number; cellKey: string }[] = [];
  for (const s of sets) {
    for (const i of rowsOfKind(s.d1, 'stall')) out.push({ x: s.d1.centreX[i]!, z: s.d1.centreZ[i]!, cellKey: s.cell.key });
  }
  return out;
}

describe('district detail: street side (T12f)', () => {
  it('DD-v: every building has an entrance at the deck, on a street-facing face of its base (the gap of 6 m)', () => {
    buildStreetDecks();
    let buildings = 0;
    let withEntrance = 0;
    const missing: number[] = [];
    for (const s of sets) {
      const byHost = new Map<number, number[]>();
      for (const i of rowsOfKind(s.d1, 'entrance')) {
        const host = s.d1.hostBuildingId[i]!;
        byHost.set(host, [...(byHost.get(host) ?? []), i]);
      }
      for (const id of s.cell.buildingIds) {
        buildings += 1;
        const rows = byHost.get(id) ?? [];
        if (rows.length === 0) {
          missing.push(id);
          continue;
        }
        withEntrance += 1;
        const building = index.byId.get(id)!;
        for (const i of rows) {
          const box = massObb(masses[s.d1.hostMassIndex[i]!]!);
          const bottom = s.d1.centreY[i]! - s.d1.sizeHeight[i]! / 2;
          expect(Math.abs(bottom - building.groundY), `entrance ${i} of building ${id}: bottom at the deck`).toBeLessThanOrEqual(0.05);
          const face = nearestFaceOf(box, s.d1.centreX[i]!, s.d1.centreZ[i]!);
          expect(testFaceGapM(building, box, face), `entrance ${i} of building ${id}: its face is street-facing`).toBeGreaterThanOrEqual(STREET_GAP_TEST_M);
        }
      }
    }
    expect(missing.slice(0, 10), 'buildings without an entrance').toEqual([]);
    expect(withEntrance).toBe(buildings);
    expect(buildings).toBeGreaterThan(100);
  });

  it('DD-w: the frontage bays cover at least 80 % of each street face of a base wider than 12 m, from the deck to 6 m; the lit share of each district is within 0.1', () => {
    const faceFailures: string[] = [];
    let faces = 0;
    const bays = Array.from({ length: DISTRICT_COUNT }, () => ({ lit: 0, shutter: 0, loading: 0 }));
    for (const s of sets) {
      const d = s.d1;
      for (const id of s.cell.buildingIds) {
        const building = index.byId.get(id)!;
        const rows: number[] = [];
        for (let i = 0; i < d.rowCount; i += 1) if (d.hostBuildingId[i] === id) rows.push(i);
        for (const i of rows) {
          const name = kindName(d, i);
          const bottom = d.centreY[i]! - d.sizeHeight[i]! / 2;
          if (name === 'shopfront' && Math.abs(bottom - (building.groundY + 0.3)) < 0.02) bays[building.districtIndex]!.lit += 1;
          if (name === 'shutter') bays[building.districtIndex]!.shutter += 1;
          if (name === 'loading-door') bays[building.districtIndex]!.loading += 1;
        }
        for (const base of baseBoxesOf(building)) {
          for (let face = 0; face < 4; face += 1) {
            if (testFaceGapM(building, base.obb, face) < STREET_GAP_TEST_M) continue;
            const f = faceFrameOf(base.obb, face);
            if (2 * f.halfT <= 12) continue;
            faces += 1;
            const intervals: (readonly [number, number])[] = [];
            let portalLo = Infinity;
            let portalHi = -Infinity;
            for (const i of rows) {
              if (d.hostMassIndex[i] !== base.massIndex) continue;
              const name = kindName(d, i);
              const cx = d.centreX[i]!;
              const cz = d.centreZ[i]!;
              const onFace = Math.abs((cx - f.ox) * f.nx + (cz - f.oz) * f.nz) <= 1.0;
              if (!onFace) continue;
              const tc = (cx - base.obb.cx) * f.tx + (cz - base.obb.cz) * f.tz;
              const half = d.sizeWidth[i]! / 2;
              const bottom = d.centreY[i]! - d.sizeHeight[i]! / 2;
              const top = d.centreY[i]! + d.sizeHeight[i]! / 2;
              if (name === 'portal' && Math.abs(bottom - building.groundY) < 0.05) {
                portalLo = Math.min(portalLo, tc - half);
                portalHi = Math.max(portalHi, tc + half);
                continue;
              }
              if (bottom < building.groundY - 0.05 || top > building.groundY + BAND_TOP_M + 0.05) continue;
              if (name === 'shopfront' || name === 'shutter' || name === 'loading-door' || name === 'entrance') {
                intervals.push([tc - half, tc + half]);
              }
            }
            if (portalHi > portalLo) intervals.push([portalLo, portalHi]);
            const share = unionLength(intervals, -f.halfT, f.halfT) / (2 * f.halfT);
            if (share < BAND_COVER_MIN) faceFailures.push(`building ${id} face ${face}: cover ${share.toFixed(3)}`);
          }
        }
      }
    }
    console.log(`DD-w faces=${faces} failures=${faceFailures.length}`);
    expect(faces, 'street faces wider than 12 m in the test cells').toBeGreaterThan(100);
    expect(faceFailures.slice(0, 10)).toEqual([]);
    for (let dist = 0; dist < DISTRICT_COUNT; dist += 1) {
      const arch = SKYRIVER_DISTRICT_ARCHETYPES[dist]!;
      const b = bays[dist]!;
      const total = b.lit + b.shutter + b.loading;
      const share = b.lit / total;
      console.log(`DD-w ${arch.id} bays=${total} lit=${b.lit} shutter=${b.shutter} loading=${b.loading} litShare=${share.toFixed(3)} planner=${PLANNER_LIT_SHARE[arch.id]}`);
      expect(total, `${arch.id}: frontage bays in the test cells`).toBeGreaterThan(30);
      expect(Math.abs(share - PLANNER_LIT_SHARE[arch.id]!), `${arch.id}: lit share of the bays`).toBeLessThanOrEqual(BAY_LIT_SHARE_TOLERANCE);
    }
  });

  it('DD-x: parked fliers stand on the deck, outside every building box, 2 m from every lamp post, within 8 m of a lot edge; the kerb density holds', () => {
    buildStreetDecks();
    const cellKeys = new Set(sets.map((s) => s.cell.key));
    const fliers = Array.from({ length: DISTRICT_COUNT }, () => 0);
    const kerb = Array.from({ length: DISTRICT_COUNT }, () => 0);
    for (const deck of streetDecks) {
      if (!cellKeys.has(deck.cellKey)) continue;
      const lots = urbanLotRects(deck.width + URBAN_DECK_INSET_M, deck.streetGrid);
      const minX = Math.min(...lots.map((lot) => lot.cx));
      const maxX = Math.max(...lots.map((lot) => lot.cx));
      const minZ = Math.min(...lots.map((lot) => lot.cz));
      const maxZ = Math.max(...lots.map((lot) => lot.cz));
      for (const lot of lots) {
        if (lot.cx === minX) kerb[deck.districtIndex]! += 2 * lot.halfM;
        if (lot.cx === maxX) kerb[deck.districtIndex]! += 2 * lot.halfM;
        if (lot.cz === minZ) kerb[deck.districtIndex]! += 2 * lot.halfM;
        if (lot.cz === maxZ) kerb[deck.districtIndex]! += 2 * lot.halfM;
      }
    }
    const failures: string[] = [];
    for (const s of sets) {
      for (const i of rowsOfKind(s.d1, 'parked-flier')) {
        const x = s.d1.centreX[i]!;
        const z = s.d1.centreZ[i]!;
        const h = s.d1.sizeHeight[i]!;
        const yaw = s.d1.yawRad[i]!;
        const box: Obb = { cx: x, cy: s.d1.centreY[i]!, cz: z, w: s.d1.sizeWidth[i]!, h, d: s.d1.sizeDepth[i]!, yaw };
        const deck = streetDeckAt(x, z);
        if (deck === undefined) {
          failures.push(`flier at ${x},${z} is on no deck`);
          continue;
        }
        fliers[deck.districtIndex]! += 1;
        if (Math.abs(box.cy - h / 2 - deck.deckY) > 0.05) failures.push(`flier at ${x},${z}: bottom ${box.cy - h / 2} is not on the deck ${deck.deckY}`);
        const aabb = aabbOf(obbCorners(box));
        urbanGrid.near(aabb).forEach((entry) => {
          const e = entry.aabb;
          if (Math.min(aabb.maxX, e.maxX) - Math.max(aabb.minX, e.minX) > 0.05
            && Math.min(aabb.maxZ, e.maxZ) - Math.max(aabb.minZ, e.minZ) > 0.05
            && Math.min(aabb.maxY, e.maxY) - Math.max(aabb.minY, e.minY) > 0.05) {
            failures.push(`flier at ${x},${z} meets building ${entry.id}`);
          }
        });
        const lamps = uniqueLampPositions(urbanLampPoints({ cxM: deck.cx, czM: deck.cz, widthM: deck.width, streetGrid: deck.streetGrid }));
        for (const p of lamps) {
          const { u, v } = localOf(box, deck.cx + p.x, deck.cz + p.z);
          const du = Math.max(0, Math.abs(u) - box.w / 2);
          const dv = Math.max(0, Math.abs(v) - box.d / 2);
          if (Math.hypot(du, dv) < FLIER_LAMP_MIN_M - 1e-6) failures.push(`flier at ${x},${z} is ${Math.hypot(du, dv).toFixed(2)} m from a lamp`);
        }
        const lots = urbanLotRects(deck.width + URBAN_DECK_INSET_M, deck.streetGrid);
        let nearest = Infinity;
        for (const lot of lots) {
          const lx = deck.cx + lot.cx;
          const lz = deck.cz + lot.cz;
          nearest = Math.min(nearest, Math.hypot(Math.max(0, Math.abs(x - lx) - lot.halfM), Math.max(0, Math.abs(z - lz) - lot.halfM)));
        }
        if (nearest > FLIER_LOT_MAX_M) failures.push(`flier at ${x},${z} is ${nearest.toFixed(1)} m from a lot edge`);
      }
    }
    expect(failures.slice(0, 10)).toEqual([]);
    for (let dist = 0; dist < DISTRICT_COUNT; dist += 1) {
      const arch = SKYRIVER_DISTRICT_ARCHETYPES[dist]!;
      const dense = arch.id === 'neon-market' || arch.id === 'velvet-terraces';
      const per = dense ? FLIER_KERB_DENSE_M : FLIER_KERB_OTHER_M;
      console.log(`DD-x ${arch.id} fliers=${fliers[dist]} kerbM=${kerb[dist]!.toFixed(0)} needed=${(kerb[dist]! / per).toFixed(1)}`);
      if (kerb[dist]! > 0) expect(fliers[dist], `${arch.id}: parked fliers per ${per} m of kerb`).toBeGreaterThanOrEqual(kerb[dist]! / per);
    }
  });

  it('DD-y: neon-market stall rows: at least 60 % lie within 10 m of a street face; each lantern string spans two buildings, 8 to 14 m above the deck', () => {
    const stalls = neonStallRows();
    let near = 0;
    for (const st of stalls) {
      const candidates = urbanGrid.near({ minX: st.x - STALL_NEAR_M, maxX: st.x + STALL_NEAR_M, minY: -1e9, maxY: 1e9, minZ: st.z - STALL_NEAR_M, maxZ: st.z + STALL_NEAR_M });
      const ids = new Set(candidates.map((e) => e.id));
      let best = Infinity;
      for (const id of ids) {
        const building = index.byId.get(id);
        if (building === undefined) continue;
        for (const base of baseBoxesOf(building)) {
          for (let face = 0; face < 4; face += 1) {
            if (testFaceGapM(building, base.obb, face) < STREET_GAP_TEST_M) continue;
            const f = faceFrameOf(base.obb, face);
            // The face segment: the centre of the face, plus or minus its half length along the tangent.
            const ax = f.ox - f.tx * f.halfT;
            const az = f.oz - f.tz * f.halfT;
            const bx = f.ox + f.tx * f.halfT;
            const bz = f.oz + f.tz * f.halfT;
            const abx = bx - ax;
            const abz = bz - az;
            const t = Math.max(0, Math.min(1, ((st.x - ax) * abx + (st.z - az) * abz) / (abx * abx + abz * abz)));
            best = Math.min(best, Math.hypot(st.x - (ax + t * abx), st.z - (az + t * abz)));
          }
        }
      }
      if (best <= STALL_NEAR_M) near += 1;
    }
    const share = near / stalls.length;
    console.log(`DD-y stalls=${stalls.length} near10m=${near} share=${share.toFixed(3)}`);
    expect(stalls.length, 'neon-market stall rows in the test cells').toBeGreaterThan(20);
    expect(share, 'neon-market: stall rows within 10 m of a street face').toBeGreaterThanOrEqual(STALL_NEAR_SHARE_MIN);

    let strings = 0;
    const failures: string[] = [];
    const touching = (x: number, z: number): number | undefined => {
      for (const entry of urbanGrid.near({ minX: x - 0.6, maxX: x + 0.6, minY: -1e9, maxY: 1e9, minZ: z - 0.6, maxZ: z + 0.6 })) {
        const building = index.byId.get(entry.id);
        if (building === undefined || building.districtIndex !== 0) continue;
        const onBase = building.boxes.some((ref) => ref.stage === 1 && pointToBoxXZ(x, z, aabbOf(obbCorners(massObb(masses[ref.massIndex]!)))) <= 0.6);
        if (onBase) return entry.id;
      }
      return undefined;
    };
    for (const s of sets) {
      for (const i of rowsOfKind(s.d1, 'lantern-string')) {
        strings += 1;
        const x = s.d1.centreX[i]!;
        const z = s.d1.centreZ[i]!;
        const w = s.d1.sizeWidth[i]!;
        const deck = streetDeckAt(x, z);
        const above = deck === undefined ? NaN : s.d1.centreY[i]! - deck.deckY;
        if (!(above >= STRING_ABOVE_MIN_M - 0.05 && above <= STRING_ABOVE_MAX_M + 0.05)) failures.push(`string at ${x},${z}: ${above} m above the deck`);
        const a = touching(x - w / 2, z);
        const b = touching(x + w / 2, z);
        if (a === undefined || b === undefined || a === b) failures.push(`string at ${x},${z} does not span two buildings (${a}, ${b})`);
      }
    }
    console.log(`DD-y lantern strings=${strings}`);
    expect(failures.slice(0, 10)).toEqual([]);
  });

  it('DD-z: civic portals and foundry gantries stand on the face of their base that looks at the widest gap', () => {
    let portals = 0;
    let gantries = 0;
    const failures: string[] = [];
    for (const s of sets) {
      const d = s.d1;
      for (const id of s.cell.buildingIds) {
        const building = index.byId.get(id)!;
        const bases = baseBoxesOf(building);
        if (bases.length === 0) continue;
        const gapsOf = (box: Obb): number[] => [0, 1, 2, 3].map((face) => testFaceGapM(building, box, face));
        const portalRows = rowsOfKind(d, 'portal').filter((i) => d.hostBuildingId[i] === id);
        if (portalRows.length > 0) {
          portals += 1;
          const mi = d.hostMassIndex[portalRows[0]!]!;
          const base = bases.find((b) => b.massIndex === mi);
          if (base === undefined) {
            failures.push(`portal of ${id} is not on a base box`);
            continue;
          }
          const mx = portalRows.reduce((sum, i) => sum + d.centreX[i]!, 0) / portalRows.length;
          const mz = portalRows.reduce((sum, i) => sum + d.centreZ[i]!, 0) / portalRows.length;
          const face = nearestFaceOf(base.obb, mx, mz);
          const gaps = gapsOf(base.obb);
          if (gaps[face]! < Math.max(...gaps) - 0.5) failures.push(`portal of ${id} on face ${face} (gap ${gaps[face]!.toFixed(1)}), widest ${Math.max(...gaps).toFixed(1)}`);
        }
        // A gantry beam is a long row (its width over 20 m). It runs parallel to the face it stands along.
        for (const i of rowsOfKind(d, 'gantry').filter((r) => d.hostBuildingId[r] === id && d.sizeWidth[r]! > 20)) {
          gantries += 1;
          const beamX = Math.cos(d.yawRad[i]!);
          const beamZ = -Math.sin(d.yawRad[i]!);
          const base = bases[0]!;
          const gaps = gapsOf(base.obb);
          const roof = building.boxes.map((ref) => massObb(masses[ref.massIndex]!)).reduce((best, b) => (b.cy + b.h / 2 > best.cy + best.h / 2 ? b : best));
          // The faces the beam runs along are the two with a normal across the beam. The beam stands at the one it is nearest to.
          const parallel = [0, 1, 2, 3].filter((f) => Math.abs(beamX * faceFrameOf(base.obb, f).nx + beamZ * faceFrameOf(base.obb, f).nz) < 1e-6);
          const beamOffset = (f: number): number => {
            const rf = faceFrameOf(roof, f);
            return (d.centreX[i]! - roof.cx) * rf.nx + (d.centreZ[i]! - roof.cz) * rf.nz;
          };
          const face = parallel.reduce((best, f) => (beamOffset(f) > beamOffset(best) ? f : best), parallel[0]!);
          if (parallel.length === 0) failures.push(`gantry of ${id}: its beam runs along no face`);
          if (gaps[face]! < Math.max(...gaps) - 0.5) failures.push(`gantry of ${id} on face ${face} (gap ${gaps[face]!.toFixed(1)}), widest ${Math.max(...gaps).toFixed(1)}`);
          const rf = faceFrameOf(roof, face);
          if (beamOffset(face) < rf.halfN - 4.5) failures.push(`gantry of ${id}: beam ${beamOffset(face).toFixed(1)} m from the centre, face at ${rf.halfN.toFixed(1)} m`);
        }
      }
    }
    console.log(`DD-z portals=${portals} gantry-beams=${gantries}`);
    expect(portals, 'civic-arcology portals in the test cells').toBeGreaterThan(0);
    expect(gantries, 'foundry-docks gantry beams in the test cells').toBeGreaterThan(0);
    expect(failures.slice(0, 10)).toEqual([]);
  });

  // -------------------------------------------------------------------------------------------
  // T15b. The signature shapes: planting, the industrial plant, the terrace rails and the crowns. These run over every
  // populated macro cell of the seed (not only the test cells), except DD-ac, which uses the test cells.
  // -------------------------------------------------------------------------------------------

  it('DD-aa: sky-gardens: at least 60 % of the towers with a setback or a 12 m by 12 m roof carry a planting row; street trees stand 18 to 30 m apart along a street side', () => {
    const skyIdx = SKYRIVER_DISTRICT_ARCHETYPES.findIndex((a) => a.id === 'sky-gardens');
    const cellsAll = allCellDetails();
    const planted = new Set<number>();
    const trunks: { readonly mass: number; readonly yaw: number; readonly x: number; readonly z: number }[] = [];
    for (const { d } of cellsAll) {
      for (let i = 0; i < d.rowCount; i += 1) {
        const name = kindName(d, i);
        if (d.hostBuildingId[i] !== SKYRIVER_DETAIL_DECK_HOST_ID && PLANTING_NAMES.has(name)) planted.add(d.hostBuildingId[i]!);
        if (name === 'street-tree' && d.sizeWidth[i]! < 1) {
          trunks.push({ mass: d.hostMassIndex[i]!, yaw: d.yawRad[i]!, x: d.centreX[i]!, z: d.centreZ[i]! });
        }
      }
    }
    // A tower is a building with a setback (two or more stages) or with a roof of 12 m by 12 m or more.
    const towers = index.buildings.filter((b) => b.districtIndex === skyIdx).filter((b) => {
      const roof = masses[b.boxes[b.boxes.length - 1]!.massIndex]!;
      return b.boxes.length > 1 || (roof.width >= 12 && roof.depth >= 12);
    });
    expect(towers.length, 'sky-gardens towers with a setback or a 12 m roof').toBeGreaterThan(50);
    const withPlanting = towers.filter((b) => planted.has(b.id)).length;
    expect(withPlanting / towers.length, 'sky-gardens: share of the towers with a planting row').toBeGreaterThanOrEqual(0.6);

    // Street trees on one line: the trunks with the same deck, the same yaw, and the same coordinate across the line.
    // Along the line, each pair of neighbouring trees is 18 to 30 m apart.
    let pairs = 0;
    const lines = new Map<string, number[]>();
    for (const t of trunks) {
      const c = Math.cos(t.yaw);
      const sn = Math.sin(t.yaw);
      const u = t.x * c - t.z * sn;
      const v = t.x * sn + t.z * c;
      const keyU = `${t.mass}|${t.yaw.toFixed(4)}|u|${Math.round(v)}`;
      const keyV = `${t.mass}|${t.yaw.toFixed(4)}|v|${Math.round(u)}`;
      (lines.get(keyU) ?? lines.set(keyU, []).get(keyU)!).push(u);
      (lines.get(keyV) ?? lines.set(keyV, []).get(keyV)!).push(v);
    }
    for (const coords of lines.values()) {
      coords.sort((a, b) => a - b);
      for (let k = 1; k < coords.length; k += 1) {
        const gap = coords[k]! - coords[k - 1]!;
        // A gap over 35 m joins two blocks or two buildings: those trees are not neighbours on one face. A gap under 2 m is a
        // corner between two faces. Neighbours on one face are 18 to 30 m apart (the placer keeps that window).
        if (gap < 2 || gap > 35) continue;
        pairs += 1;
        expect(gap, 'street trees: spacing along a street side').toBeGreaterThanOrEqual(STREET_TREE_MIN_M - 0.05);
        expect(gap, 'street trees: spacing along a street side').toBeLessThanOrEqual(STREET_TREE_MAX_M + 0.05);
      }
    }
    expect(pairs, 'street-tree pairs on a street side').toBeGreaterThan(20);
  }, BUILD_TIMEOUT_MS);

  it('DD-ab: foundry-docks: each stack row has exactly one warning-light row and one steam row with the same host', () => {
    let stacks = 0;
    for (const { d } of allCellDetails()) {
      const rowsByName = new Map<string, number[]>();
      for (let i = 0; i < d.rowCount; i += 1) {
        const name = kindName(d, i);
        if (name === 'stack' || name === 'warning-light' || name === 'steam') {
          (rowsByName.get(name) ?? rowsByName.set(name, []).get(name)!).push(i);
        }
      }
      for (const stack of rowsByName.get('stack') ?? []) {
        stacks += 1;
        const sameHost = (j: number): boolean => d.hostBuildingId[j] === d.hostBuildingId[stack] && d.hostMassIndex[j] === d.hostMassIndex[stack]
          && Math.abs(d.centreX[j]! - d.centreX[stack]!) < 6 && Math.abs(d.centreZ[j]! - d.centreZ[stack]!) < 6;
        const warnings = (rowsByName.get('warning-light') ?? []).filter(sameHost);
        const steams = (rowsByName.get('steam') ?? []).filter(sameHost);
        expect(warnings.length, `stack row ${stack}: warning-light rows with its host`).toBe(1);
        expect(steams.length, `stack row ${stack}: steam rows with its host`).toBe(1);
      }
    }
    expect(stacks, 'stack rows of the seed').toBeGreaterThan(20);
  }, BUILD_TIMEOUT_MS);

  it('DD-ac: velvet-terraces: at least 70 % of the terrace steps carry a rail row', () => {
    const velvetIdx = SKYRIVER_DISTRICT_ARCHETYPES.findIndex((a) => a.id === 'velvet-terraces');
    let steps = 0;
    let railed = 0;
    for (const s of sets) {
      const d = s.d1;
      for (const id of s.cell.buildingIds) {
        const building = index.byId.get(id)!;
        if (building.districtIndex !== velvetIdx) continue;
        const rows = [...cellDetailRowsOfBuilding(d, id)];
        // A terrace step is every stage below the top stage.
        for (const ref of building.boxes.slice(0, -1)) {
          steps += 1;
          if (rows.some((r) => (r.kind.name === 'terrace-rail' || r.kind.name === 'rail-post') && r.hostMassIndex === ref.massIndex)) railed += 1;
        }
      }
    }
    expect(steps, 'velvet-terraces terrace steps in the test cells').toBeGreaterThan(10);
    expect(railed / steps, 'velvet-terraces: share of the terrace steps with a rail row').toBeGreaterThanOrEqual(0.7);
  });

  it('DD-ad: spire-core: the towers with a crown are exactly the tallest 40 % (ties by lower mass index), and each crown steps down', () => {
    const spireIdx = SKYRIVER_DISTRICT_ARCHETYPES.findIndex((a) => a.id === 'spire-core');
    const crowned = new Set<number>();
    const steps = new Map<number, { readonly y: number; readonly width: number }[]>();
    for (const { d } of allCellDetails()) {
      for (let i = 0; i < d.rowCount; i += 1) {
        if (kindName(d, i) !== 'needle-crown' || d.hostBuildingId[i] === SKYRIVER_DETAIL_DECK_HOST_ID) continue;
        const id = d.hostBuildingId[i]!;
        crowned.add(id);
        // T15g: a step is a square tier wider than 2.5 m. The fins (1 m) and the needle (1 m) are not steps.
        if (d.sizeWidth[i] === d.sizeDepth[i] && d.sizeWidth[i]! > 2.5) {
          (steps.get(id) ?? steps.set(id, []).get(id)!).push({ y: d.centreY[i]!, width: d.sizeWidth[i]! });
        }
      }
    }
    const towers = index.buildings.filter((b) => b.districtIndex === spireIdx);
    const massOf = (b: UrbanBuilding): number => b.boxes[0]!.massIndex;
    const ranked = [...towers].sort((a, b) => (b.heightM - a.heightM) || (massOf(a) - massOf(b)));
    const expected = new Set(ranked.slice(0, Math.round(ranked.length * CROWN_SHARE)).map((b) => b.id));
    expect(crowned.size, 'crowned towers').toBeGreaterThan(5);
    // T15g. No tower outside the tallest 40 % carries a crown, and every tallest tower keeps its crown. A crown row is exempt
    // from the geometric drop rules (see isCrownRow), so the rule is exact. T15b allowed 10 % to lose it.
    for (const id of crowned) expect(expected.has(id), `tower ${id} carries a crown but is not among the tallest 40 %`).toBe(true);
    const missing = [...expected].filter((id) => !crowned.has(id)).length;
    expect(missing, 'the tallest 40 % that lost their crown').toBe(0);
    for (const id of crowned) {
      const list = (steps.get(id) ?? []).sort((a, b) => a.y - b.y);
      expect(list.length, `crown of ${id}: steps`).toBeGreaterThanOrEqual(3);
      for (let k = 1; k < list.length; k += 1) {
        expect(list[k]!.width, `crown of ${id}: a step is narrower than the one below it`).toBeLessThan(list[k - 1]!.width);
      }
    }
  }, BUILD_TIMEOUT_MS);

  it('DD-ae: an atrium band row is at least one floor (3.5 m) high, and lies inside its host face and the host box', () => {
    const FLOOR = 3.5;
    const MARGIN = 0.6;
    let bands = 0;
    for (const { d } of allCellDetails()) {
      for (let i = 0; i < d.rowCount; i += 1) {
        if (kindName(d, i) !== 'atrium-band') continue;
        bands += 1;
        expect(d.sizeHeight[i]!, `atrium band ${i}: at least one floor high`).toBeGreaterThanOrEqual(FLOOR - EPS);
        const host = massObb(masses[d.hostMassIndex[i]!]!);
        const mass = masses[d.hostMassIndex[i]!]!;
        for (const corner of obbCorners(rowObb(d, i))) {
          const p = localOf(host, corner.x, corner.z);
          expect(Math.abs(p.u) <= host.w / 2 + MARGIN && Math.abs(p.v) <= host.d / 2 + MARGIN, `atrium band ${i}: a corner lies inside its host face`).toBe(true);
          expect(corner.y >= mass.y0 - EPS && corner.y <= mass.y0 + mass.height + EPS, `atrium band ${i}: a corner lies inside its host box height`).toBe(true);
        }
      }
    }
    expect(bands, 'atrium band rows of the seed').toBeGreaterThan(20);
  }, BUILD_TIMEOUT_MS);
});

describe('district detail: T15g signatures', () => {
  it('DD-af: sky-gardens: every canopy row on a roof or setback is 6 to 14 m wide and 4 to 9 m tall, and at least 60 % of the exposed tops of 12 m by 12 m or more carry two canopies or more', () => {
    const skyIdx = SKYRIVER_DISTRICT_ARCHETYPES.findIndex((a) => a.id === 'sky-gardens');
    let canopies = 0;
    for (const { d } of allCellDetails()) {
      for (let i = 0; i < d.rowCount; i += 1) {
        if (kindName(d, i) !== 'tree' || d.hostBuildingId[i] === SKYRIVER_DETAIL_DECK_HOST_ID) continue;
        canopies += 1;
        expect(d.sizeWidth[i]!, `canopy ${i}: width`).toBeGreaterThanOrEqual(6 - EPS);
        expect(d.sizeWidth[i]!, `canopy ${i}: width`).toBeLessThanOrEqual(14 + EPS);
        expect(d.sizeHeight[i]!, `canopy ${i}: height`).toBeGreaterThanOrEqual(4 - EPS);
        expect(d.sizeHeight[i]!, `canopy ${i}: height`).toBeLessThanOrEqual(9 + EPS);
      }
    }
    expect(canopies, 'canopy rows of the seed').toBeGreaterThan(50);
    // An exposed top is a box top that no box of its building stands on (its level is shared by no other box).
    let big = 0;
    let withTwo = 0;
    for (const { building, rows } of testBuildings()) {
      if (building.districtIndex !== skyIdx) continue;
      for (const ref of building.boxes) {
        const m = masses[ref.massIndex]!;
        const top = m.y0 + m.height;
        const covered = building.boxes.some((other) => other.massIndex !== ref.massIndex && Math.abs(masses[other.massIndex]!.y0 - top) < 0.05);
        if (covered || m.width < 12 || m.depth < 12) continue;
        big += 1;
        const n = rows.filter((r) => r.kind.name === 'tree' && r.hostMassIndex === ref.massIndex).length;
        if (n >= 2) withTwo += 1;
      }
    }
    expect(big, 'exposed tops of 12 m by 12 m or more in the test cells').toBeGreaterThan(0);
    expect(withTwo / big, 'share of those tops with two canopies or more').toBeGreaterThanOrEqual(0.6);
  }, BUILD_TIMEOUT_MS);

  it('DD-ag: foundry-docks: every stack stands 50 to 140 m above its host roof, has one warning-light row (the cap) and one plume row; every gantry boom is 60 to 120 m long', () => {
    let stacks = 0;
    let booms = 0;
    for (const { rows } of testBuildings()) {
      for (const stack of rows.filter((r) => r.kind.name === 'stack')) {
        stacks += 1;
        const host = masses[stack.hostMassIndex]!;
        const roofTop = host.y0 + host.height;
        const bottom = stack.centre[1] - stack.size[1] / 2;
        expect(Math.abs(bottom - roofTop), 'stack stands on its host roof').toBeLessThanOrEqual(0.05);
        expect(stack.size[1], 'stack height: at least 50 m').toBeGreaterThanOrEqual(50 - EPS);
        expect(stack.size[1], 'stack height: at most 140 m').toBeLessThanOrEqual(140 + EPS);
        const sameHost = (name: string): number => rows.filter((r) => r.kind.name === name && r.hostMassIndex === stack.hostMassIndex).length;
        expect(sameHost('warning-light'), 'stack: one warning-light row (the cap)').toBe(1);
        expect(sameHost('steam'), 'stack: one plume row').toBe(1);
      }
      for (const boom of rows.filter((r) => r.kind.name === 'gantry' && rowLength(r) > 20)) {
        booms += 1;
        expect(rowLength(boom), 'gantry boom: at least 60 m').toBeGreaterThanOrEqual(60 - EPS);
        expect(rowLength(boom), 'gantry boom: at most 120 m').toBeLessThanOrEqual(120 + EPS);
      }
    }
    expect(stacks, 'stacks in the test cells').toBeGreaterThan(0);
    expect(booms, 'gantry booms in the test cells').toBeGreaterThanOrEqual(0);
  });

  it('DD-ah: velvet-terraces: at least 90 % of the terrace steps carry a balcony row whose width is at least 80 % of the step face', () => {
    const velvetIdx = SKYRIVER_DISTRICT_ARCHETYPES.findIndex((a) => a.id === 'velvet-terraces');
    let steps = 0;
    let withBalcony = 0;
    for (const { building, rows } of testBuildings()) {
      if (building.districtIndex !== velvetIdx) continue;
      const roofTop = Math.max(...building.boxes.map((ref) => masses[ref.massIndex]!.y0 + masses[ref.massIndex]!.height));
      for (const ref of building.boxes) {
        const m = masses[ref.massIndex]!;
        const top = m.y0 + m.height;
        if (top >= roofTop - 0.05) continue;
        steps += 1;
        // The face length: the box width when the balcony width runs along x, else the box depth.
        const strips = rows.filter((r) => r.kind.name === 'balcony' && r.hostMassIndex === ref.massIndex && Math.abs(r.centre[1] + r.size[1] / 2 - top) < 0.05);
        const ok = strips.some((r) => {
          const faceLength = Math.abs(Math.cos(r.yawRad - (m.yawRad ?? 0))) > 0.5 ? m.width : m.depth;
          return rowLength(r) >= 0.8 * faceLength;
        });
        if (ok) withBalcony += 1;
      }
    }
    expect(steps, 'terrace steps in the test cells').toBeGreaterThan(20);
    expect(withBalcony / steps, 'share of steps with a balcony strip').toBeGreaterThanOrEqual(0.9);
  });

  it('DD-ai: spire-core: every crown has three tiers, each 25 to 40 % narrower than the tier below, and the tiers stand 25 to 60 m high in all', () => {
    let crowns = 0;
    for (const { rows } of testBuildings()) {
      const crownRows = rows.filter((r) => r.kind.name === 'needle-crown');
      if (crownRows.length === 0) continue;
      crowns += 1;
      // A tier is a square row wider than 2.5 m. The fins and the needle are 1 m rows.
      const tiers = crownRows.filter((r) => r.size[0] > 2.5 && Math.abs(r.size[0] - r.size[2]) < EPS).sort((a, b) => a.centre[1] - b.centre[1]);
      expect(tiers.length, 'crown: three tiers').toBe(3);
      for (let k = 1; k < 3; k += 1) {
        const narrower = 1 - tiers[k]!.size[0] / tiers[k - 1]!.size[0];
        expect(narrower, 'crown: a tier is 25 to 40 % narrower than the tier below').toBeGreaterThanOrEqual(0.25 - 1e-3);
        expect(narrower, 'crown: a tier is 25 to 40 % narrower than the tier below').toBeLessThanOrEqual(0.4 + 1e-3);
      }
      const bottom = Math.min(...tiers.map((r) => r.centre[1] - r.size[1] / 2));
      const top = Math.max(...tiers.map((r) => r.centre[1] + r.size[1] / 2));
      expect(top - bottom, 'crown: the tiers, without the needle, at least 25 m high').toBeGreaterThanOrEqual(25 - EPS);
      expect(top - bottom, 'crown: the tiers, without the needle, at most 60 m high').toBeLessThanOrEqual(60 + EPS);
    }
    expect(crowns, 'crowns in the test cells').toBeGreaterThan(0);
  });
});

describe('district detail mesh: plume coverage (T15g review)', () => {
  // DD-aj: the detail mesh is opaque and writes depth. A plume card is 30 to 60 m wide and 80 to 200 m tall, so a
  // plume fragment with zero coverage must be discarded, or the dark part of the card hides the city behind it.
  it('DD-aj: the plume branch discards by coverage, and the coverage is zero at the quad edge', () => {
    const source = readFileSync(fileURLToPath(new URL('../src/render/districtDetailMesh.ts', import.meta.url)), 'utf8');
    const start = source.indexOf('} else if ( kind == 46 ) {');
    const end = source.indexOf('} else if ( kind == 47 ) {');
    expect(start).toBeGreaterThan(0);
    expect(end).toBeGreaterThan(start);
    const branch = source.slice(start, end);
    expect(branch).toContain('float soft = smoothstep( 0.0, 0.3, min( edgeF.x, edgeF.y ) );');
    expect(branch).toContain('float cover = soft * mottleS * ( 1.0 - 0.6 * yy );');
    expect(branch).toContain('if ( cover <= door ) discard;');
    // The discard comes before the emission, and the emission is not faded a second time by the coverage.
    expect(branch.indexOf('if ( cover <= door ) discard;')).toBeLessThan(branch.indexOf('emission ='));
    expect(branch.slice(branch.indexOf('emission =')).split('\n')[0]).not.toMatch(/soft|cover/);
  });

  // DD-ak: a canopy is a closed box. No face loses its border, so the faces meet. The upper edge of a side face is
  // cut only when the camera is below the fragment, where the top face is not in view.
  it('DD-ak: the canopy branch has no cut of the face border, and its upper edge cut needs the camera below the fragment', () => {
    const source = readFileSync(fileURLToPath(new URL('../src/render/districtDetailMesh.ts', import.meta.url)), 'utf8');
    const start = source.indexOf('} else if ( kind == 26 || kind == 44 ) {');
    const end = source.indexOf('} else if ( kind == 27 ) {');
    expect(start).toBeGreaterThan(0);
    expect(end).toBeGreaterThan(start);
    const branch = source.slice(start, end);
    const discards = branch.split('\n').filter((line) => line.includes('discard;'));
    expect(discards).toHaveLength(1);
    expect(discards[0]).toContain('if ( ! top && cameraBelow && yM > S.y * ( 0.80 + 0.40 * ( topN - 0.5 ) ) ) discard;');
    expect(branch).toContain('bool cameraBelow = cameraPosition.y < vWorldPos.y;');
    expect(branch).not.toContain('max( e2.x, e2.y )');
  });
});
