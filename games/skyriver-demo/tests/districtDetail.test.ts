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
import type { SkyriverMass } from '../src/world/cityGeometry';
import type { SkyriverSolidComponent } from '../src/world/solidQuery';

const SEED = 424242;
const MACRO_CELL_M = 640;
const DISTRICT_COUNT = 6;
const PER_DISTRICT_CELLS = 6;
const AVENUE_CELLS = 4;
const MIN_TEST_CELLS = 40;
const BUILD_TIMEOUT_MS = 600000;
const TOUCH_OUT_M = 0.05;
const SINK_IN_M = 0.5;
const PROUD_MAX_M = 6;
const INTRUSION_M = 0.5;
const SIGNATURE_MIN = 0.15;
const SIGNATURE_MAX_OTHER = 0.05;
const NO_SHADE = 255;
const EMISSIVE_SHADE_LIMIT = 12;
const EPS = 1e-6;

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

  it('DD-c: every roof row rests on an exposed top face of its building, or on a roof row that does', () => {
    let checked = 0;
    let viaStack = 0;
    for (const s of sets) {
      const d = s.d1;
      for (const buildingId of s.cell.buildingIds) {
        const hostBoxes = BOXES_BY_BUILDING.get(buildingId)!;
        const exposed = hostBoxes.map((box, j) => {
          const top = box.cy + box.h / 2;
          return !hostBoxes.some((other, k) => {
            if (k === j) return false;
            const otherTop = other.cy + other.h / 2;
            const otherBottom = other.cy - other.h / 2;
            if (!(otherTop > top + TOUCH_OUT_M && otherBottom < top + TOUCH_OUT_M)) return false;
            const du = localOf(box, other.cx, other.cz).u;
            const dv = localOf(box, other.cx, other.cz).v;
            return Math.abs(du) < box.w / 2 + other.w / 2 - TOUCH_OUT_M && Math.abs(dv) < box.d / 2 + other.d / 2 - TOUCH_OUT_M;
          });
        });
        const rows = cellDetailRowsOfBuilding(d, buildingId).filter((row) => row.kind.class === 'roof');
        // A row rests on a host top face when its bottom is at a top face and its centre lies inside it.
        const restsOnHost = (row: SkyriverDetailRow, boxes: readonly Obb[]): boolean => {
          const bottom = row.centre[1] - row.size[1] / 2;
          return boxes.some((box, j) => {
            if (!exposed[j]) return false;
            const top = box.cy + box.h / 2;
            if (Math.abs(bottom - top) > TOUCH_OUT_M) return false;
            const p = localOf(box, row.centre[0], row.centre[2]);
            return Math.abs(p.u) <= box.w / 2 + EPS && Math.abs(p.v) <= box.d / 2 + EPS;
          });
        };
        const restsOnRow = (row: SkyriverDetailRow, hosts: readonly SkyriverDetailRow[]): boolean => {
          const bottom = row.centre[1] - row.size[1] / 2;
          return hosts.some((host) => {
            if (host.index === row.index) return false;
            const top = host.centre[1] + host.size[1] / 2;
            if (Math.abs(bottom - top) > TOUCH_OUT_M) return false;
            const yaw = host.yawRad;
            const dx = row.centre[0] - host.centre[0];
            const dz = row.centre[2] - host.centre[2];
            const u = dx * Math.cos(yaw) - dz * Math.sin(yaw);
            const v = dx * Math.sin(yaw) + dz * Math.cos(yaw);
            return Math.abs(u) <= host.size[0] / 2 + EPS && Math.abs(v) <= host.size[2] / 2 + EPS;
          });
        };
        for (const row of rows) {
          checked += 1;
          if (restsOnHost(row, hostBoxes)) continue;
          // A stacked row rests on the top of a roof row that rests on a host top face.
          const hosts = rows.filter((other) => restsOnHost(other, hostBoxes));
          expect(restsOnRow(row, hosts), `roof row ${row.index} (${row.kind.name}) in building ${buildingId} rests on a host top face or on a roof row that does`).toBe(true);
          viaStack += 1;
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
        const c = counts[d.districtIndex[i]!]!;
        c.rows += 1;
        const name = kindName(d, i);
        c.kinds.set(name, (c.kinds.get(name) ?? 0) + 1);
      }
    }
    for (let dist = 0; dist < DISTRICT_COUNT; dist += 1) {
      const arch = SKYRIVER_DISTRICT_ARCHETYPES[dist]!;
      const sig = SKYRIVER_DISTRICT_DETAIL_RULES[arch.id].signature;
      const c = counts[dist]!;
      const own = [...sig].reduce((sum, name) => sum + (c.kinds.get(name) ?? 0), 0) / c.rows;
      expect(own, `${arch.id}: signature share of its own rows`).toBeGreaterThanOrEqual(SIGNATURE_MIN);
      const perBuilding = c.rows / c.buildings;
      expect(perBuilding, `${arch.id}: mean rows per building`).toBeGreaterThanOrEqual(20);
      expect(perBuilding, `${arch.id}: mean rows per building`).toBeLessThanOrEqual(80);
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
        if (kind.emissive) {
          emissive += 1;
          expect(shade, `row ${i} (${kind.name}) emissive shade`).toBeLessThan(EMISSIVE_SHADE_LIMIT);
        } else {
          expect(shade, `row ${i} (${kind.name}) takes no shade`).toBe(NO_SHADE);
        }
        if (kind.name === 'beacon') {
          beacons += 1;
          expect(shade, `beacon row ${i} is rose`).toBe(roseRow);
        } else if (kind.emissive) {
          const district = SKYRIVER_DISTRICT_ARCHETYPES[d.districtIndex[i]!]!;
          const names = district.kit.street.signShades.map((name) => SKYRIVER_DETAIL_WINDOW_SHADE_ROWS.indexOf(name));
          expect(names.includes(shade), `row ${i} (${kind.name}) shade is a sign shade of ${district.id}`).toBe(true);
        }
      }
    }
    expect(emissive).toBeGreaterThan(500);
    expect(beacons).toBeGreaterThan(0);
  });

  it('DD-j: no cell has more than 1,400 rows at density 1.0', () => {
    let largest = 0;
    for (const s of sets) largest = Math.max(largest, s.d1.rowCount);
    expect(largest, 'largest test cell at density 1.0').toBeLessThanOrEqual(SKYRIVER_DETAIL_CELL_ROW_LIMIT);
    expect(SKYRIVER_DETAIL_CELL_ROW_LIMIT).toBe(1400);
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
