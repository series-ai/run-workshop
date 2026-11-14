import { beforeAll, describe, expect, it } from 'vitest';
import { deriveCityLayout, presentCityLayout } from '../src/world/cityAuthority';
import { deriveCityMasses, deriveCityTrims, type SkyriverMass } from '../src/world/cityGeometry';
import { SKYRIVER_COMPONENT_TOWER } from '../src/world/componentKind';
import { clearUrbanMassCacheForTests, deriveUrbanMassReport, deriveUrbanMasses } from '../src/world/urbanMasses';
import { deriveCityUrbanGrid, readUrbanParcel } from '../src/world/urbanGrid';
import { CANYON_LOOP_LENGTH_M, warpCanyon, type WarpOut } from '../src/render/canyonWarp';
import {
  TRAFFIC_WEB_SEGMENTS, TRAFFIC_WEB_SOURCE_COUNT, trafficWebModel, trafficWebSegmentBounds,
} from '../src/render/trafficWebs';
import { FLYER_COLLISION_RADIUS_M } from '../src/sim/systems';
import { deriveCitySolidQuery } from '../src/world/solids';
import type { SkyriverPoint3, SkyriverSolidComponent } from '../src/world/solidQuery';

/**
 * The avenue rows before the urban rows: 22,362 prefix rows (cityTerraces.test.ts PREFIX) plus 18
 * terrace parts. This is the layout.boxes length at BASELINE, with no urban rows.
 */
const BASELINE_BOX_COUNT = 22380;

interface BoxTest {
  readonly x: number;
  readonly z: number;
  readonly y0: number;
  readonly top: number;
  readonly halfWidth: number;
  readonly halfDepth: number;
  readonly cos: number;
  readonly sin: number;
}

/**
 * Plain box math, written here on purpose. A point is inside when its height is in [y0, top] and its
 * ground offset, read along the box's own yaw axes, is within the half sizes. The generator's route
 * predicate is not used.
 */
function toBoxTest(mass: SkyriverMass): BoxTest {
  const yaw = mass.yawRad ?? 0;
  return {
    x: mass.x, z: mass.z, y0: mass.y0, top: mass.y0 + mass.height,
    halfWidth: mass.width / 2, halfDepth: mass.depth / 2,
    cos: Math.cos(yaw), sin: Math.sin(yaw),
  };
}

function contains(box: BoxTest, px: number, py: number, pz: number): boolean {
  if (py < box.y0 || py > box.top) return false;
  const dx = px - box.x;
  const dz = pz - box.z;
  // Across axis (cos, -sin) and along axis (sin, cos), the same frame the box yaw defines.
  const across = dx * box.cos - dz * box.sin;
  const along = dx * box.sin + dz * box.cos;
  return Math.abs(across) <= box.halfWidth && Math.abs(along) <= box.halfDepth;
}

/** How far the outside probe stands from a side face, metres. */
const OUTSIDE_PROBE_M = 30;
/** A side counts as clear when no solid is nearer than the probe distance, minus this slack. */
const SIDE_CLEAR_SLACK_M = 1e-3;
/** The swept sphere must touch the face to within this distance, metres. */
const FACE_TOUCH_TOLERANCE_M = 0.05;
/** Row-to-mass agreement tolerance, metres. Float32 rounding at city scale is far below it. */
const ROW_MATCH_TOLERANCE_M = 0.01;

/**
 * A base is an urban mass that is neither a ground deck nor an upper or spire tier. Decks carry the
 * dark crown role. Upper and spire tiers are built with `stepBottom`.
 */
function isUrbanBase(mass: SkyriverMass): boolean {
  return mass.crownRole !== 'ordinary-dark-crown' && mass.stepBottom !== true;
}

/**
 * The uploaded box of one solid row, read from its matrix. Column 0 is the width axis scaled by the
 * width. Column 2 is the depth axis scaled by the depth. Column 3 is the centre. The same matrix is
 * what the production query collides with.
 */
interface BoxFrame {
  readonly row: SkyriverSolidComponent;
  readonly cx: number;
  readonly cy: number;
  readonly cz: number;
  readonly halfW: number;
  readonly halfD: number;
  readonly wx: number;
  readonly wz: number;
  readonly dx: number;
  readonly dz: number;
}

function boxFrame(row: SkyriverSolidComponent): BoxFrame {
  const m = row.matrix;
  const lenW = Math.hypot(m[0]!, m[1]!, m[2]!);
  const lenD = Math.hypot(m[8]!, m[9]!, m[10]!);
  return {
    row,
    cx: m[12]!, cy: m[13]!, cz: m[14]!,
    halfW: lenW / 2, halfD: lenD / 2,
    wx: m[0]! / lenW, wz: m[2]! / lenW,
    dx: m[8]! / lenD, dz: m[10]! / lenD,
  };
}

/** One of the four vertical side faces of a box. (nx, nz) is the outward unit normal. */
interface FaceSide {
  readonly nx: number;
  readonly nz: number;
  readonly half: number;
}

function faceSides(frame: BoxFrame): readonly FaceSide[] {
  return [
    { nx: frame.wx, nz: frame.wz, half: frame.halfW },
    { nx: -frame.wx, nz: -frame.wz, half: frame.halfW },
    { nx: frame.dx, nz: frame.dz, half: frame.halfD },
    { nx: -frame.dx, nz: -frame.dz, half: frame.halfD },
  ];
}

/** A point at mid height, OUTSIDE_PROBE_M out from one side face. */
function outsidePoint(frame: BoxFrame, side: FaceSide): SkyriverPoint3 {
  const reach = side.half + OUTSIDE_PROBE_M;
  return { x: frame.cx + side.nx * reach, y: frame.cy, z: frame.cz + side.nz * reach };
}

describe('urban masses', () => {
  let layout: ReturnType<typeof presentCityLayout>;
  beforeAll(() => {
    layout = presentCityLayout(deriveCityLayout(424242));
  }, 120000);

  it('T-a: derives the same masses for a seed after a fresh derivation, and differs by seed', () => {
    const first = deriveUrbanMasses(424242);
    clearUrbanMassCacheForTests();
    const second = deriveUrbanMasses(424242);
    expect(second).not.toBe(first);
    expect(second).toEqual(first);
    expect(deriveUrbanMasses(7)).not.toEqual(second);
  });

  it('T-b: is non-degenerate, with every district and at least 50 ground decks', () => {
    const masses = deriveUrbanMasses(424242);
    expect(masses.length, 'urban mass count').toBeGreaterThan(2000);

    const grid = deriveCityUrbanGrid(424242);
    const districts = new Set<number>();
    for (let pi = 0; pi < grid.parcelCount; pi += 1) districts.add(readUrbanParcel(grid, pi).districtIndex);
    for (let district = 0; district <= 5; district += 1) {
      expect(districts.has(district), `district ${district} among parcels`).toBe(true);
    }

    // A ground deck is the mass drawn with the dark crown role and no windows.
    const decks = masses.filter(mass => mass.crownRole === 'ordinary-dark-crown').length;
    expect(decks, 'ground decks').toBeGreaterThanOrEqual(50);
  });

  it('T-c: keeps every point of the canyon route and its stations outside every urban mass', () => {
    const boxes = deriveUrbanMasses(424242).map(toBoxTest);
    const out: WarpOut = { x: 0, z: 0, heading: 0 };
    const stations = 400;
    const laterals = [-300, 0, 300];
    const heights = [150, 600, 1200, 1900];
    let inside = 0;
    for (let station = 0; station < stations; station += 1) {
      const v = (station * CANYON_LOOP_LENGTH_M) / stations;
      for (const lateral of laterals) {
        warpCanyon(lateral, v, out);
        for (const y of heights) {
          for (const box of boxes) {
            if (contains(box, out.x, y, out.z)) inside += 1;
          }
        }
      }
    }
    expect(inside, 'route points inside an urban mass').toBe(0);
  });

  it('T-d: leaves the avenue unchanged', () => {
    expect(deriveCityTrims(layout).count).toBe(15700);
    expect(deriveCityMasses(layout).some(mass => mass.worldSpace === true), 'avenue masses with worldSpace').toBe(false);
  });

  it('T-e: appends the urban rows after every avenue row, with the same count as the urban masses', () => {
    const urban = deriveUrbanMasses(424242);
    const avenueCount = deriveCityMasses(layout).length;
    const rows = layout.boxes;
    expect(rows, 'layout.boxes length').toHaveLength(BASELINE_BOX_COUNT + urban.length);

    const isUrbanRow = (row: (typeof rows)[number]): boolean =>
      row.sourceKind === SKYRIVER_COMPONENT_TOWER && row.sourceIndex >= avenueCount;
    expect(rows.slice(0, BASELINE_BOX_COUNT).filter(isUrbanRow), 'urban rows among the avenue prefix').toHaveLength(0);
    const tail = rows.slice(BASELINE_BOX_COUNT);
    expect(tail.every(isUrbanRow), 'every tail row is urban').toBe(true);
    expect(tail.every((row, offset) => row.sourceIndex === avenueCount + offset), 'tail tower indices').toBe(true);
  });

  it('T-f: keeps every urban row clear of every avenue row, by the plain AABB test', () => {
    const rows = layout.boxes;
    expect(rows.length, 'layout.boxes must hold the 22,380 avenue rows before the urban rows').toBeGreaterThan(BASELINE_BOX_COUNT);
    const avenue = rows.slice(0, BASELINE_BOX_COUNT);
    const urban = rows.slice(BASELINE_BOX_COUNT);
    expect(urban.length, 'urban row count').toBeGreaterThan(2000);
    expect(urban.length, 'urban row count, which must be below the 8,223 before the avenue rule').toBeLessThan(8223);
    expect(urban.length, 'urban rows match deriveUrbanMasses').toBe(deriveUrbanMasses(424242).length);

    // A plain uniform grid over the avenue rows' ground bounds. Each avenue row is listed in every
    // cell that its bounds touch.
    const CELL_M = 256;
    const cellOf = (value: number): number => Math.floor(value / CELL_M);
    const cells = new Map<string, number[]>();
    avenue.forEach((row, index) => {
      for (let gx = cellOf(row.minX); gx <= cellOf(row.maxX); gx += 1) {
        for (let gz = cellOf(row.minZ); gz <= cellOf(row.maxZ); gz += 1) {
          const key = `${gx},${gz}`;
          const list = cells.get(key);
          if (list === undefined) cells.set(key, [index]);
          else list.push(index);
        }
      }
    });

    let violations = 0;
    let firstViolation = 'none';
    for (const u of urban) {
      for (let gx = cellOf(u.minX); gx <= cellOf(u.maxX); gx += 1) {
        for (let gz = cellOf(u.minZ); gz <= cellOf(u.maxZ); gz += 1) {
          for (const index of cells.get(`${gx},${gz}`) ?? []) {
            const a = avenue[index]!;
            const overlap = a.minX < u.maxX && u.minX < a.maxX
              && a.minY < u.maxY && u.minY < a.maxY
              && a.minZ < u.maxZ && u.minZ < a.maxZ;
            if (!overlap) continue;
            if (violations === 0) firstViolation = `urban id ${u.id} overlaps avenue id ${a.id}`;
            violations += 1;
          }
        }
      }
    }
    expect(violations, `urban rows overlapping an avenue row (first: ${firstViolation})`).toBe(0);

    // Companion check: the rule must not have removed every urban row near the avenue. The distance
    // is the horizontal gap between the two bounds.
    const NEAR_M = 2500;
    const hasAvenueWithin = (u: (typeof urban)[number]): boolean => {
      for (let gx = cellOf(u.minX - NEAR_M); gx <= cellOf(u.maxX + NEAR_M); gx += 1) {
        for (let gz = cellOf(u.minZ - NEAR_M); gz <= cellOf(u.maxZ + NEAR_M); gz += 1) {
          for (const index of cells.get(`${gx},${gz}`) ?? []) {
            const a = avenue[index]!;
            const gapX = Math.max(0, a.minX - u.maxX, u.minX - a.maxX);
            const gapZ = Math.max(0, a.minZ - u.maxZ, u.minZ - a.maxZ);
            if (Math.hypot(gapX, gapZ) <= NEAR_M) return true;
          }
        }
      }
      return false;
    };
    const near = urban.filter(hasAvenueWithin).length;
    expect(near, 'urban rows within 2,500 m horizontal distance of an avenue row').toBeGreaterThanOrEqual(200);

    const report = deriveUrbanMassReport(424242);
    console.info(`T-f urban rows ${urban.length}; kept ${JSON.stringify(report.kept)}; rejected ${JSON.stringify(report.rejected)}; near ${near}`);
  });

  it('traffic covers the urban city', () => {
    const model = trafficWebModel(424242);
    const rows = layout.boxes;
    const avenue = rows.slice(0, BASELINE_BOX_COUNT);
    const urban = rows.slice(BASELINE_BOX_COUNT);

    // 1. Every class with curves has a car in the web cohort. The production check reads the same
    // quantities: the class counts and the slot list, for the first TRAFFIC_WEB_SOURCE_COUNT cars.
    const cohortEnd = Math.min(TRAFFIC_WEB_SOURCE_COUNT, model.slotCount);
    const cohortClasses = new Set<number>();
    for (let slot = 0; slot < cohortEnd; slot += 1) {
      cohortClasses.add(model.curves[model.slotCurves[slot]!]!.classIndex);
    }
    const unflown = model.classCurveCounts
      .map((count, webClass) => ({ count, webClass }))
      .filter(({ count, webClass }) => count > 0 && !cohortClasses.has(webClass))
      .map(({ webClass }) => webClass);
    expect(unflown, 'web classes with curves and no car in the cohort').toEqual([]);

    // 2. Urban districts have traffic away from the avenue: at least 200 curve centres lie more than
    // 2,500 m, horizontal, from every avenue row. Each row is listed in the cells its bounds touch.
    const CELL_M = 500;
    const NEAR_M = 2500;
    const cellOf = (value: number): number => Math.floor(value / CELL_M);
    const avenueCells = new Map<string, number[]>();
    avenue.forEach((row, index) => {
      for (let gx = cellOf(row.minX); gx <= cellOf(row.maxX); gx += 1) {
        for (let gz = cellOf(row.minZ); gz <= cellOf(row.maxZ); gz += 1) {
          const key = `${gx},${gz}`;
          const list = avenueCells.get(key);
          if (list === undefined) avenueCells.set(key, [index]);
          else list.push(index);
        }
      }
    });
    const avenueWithin = (x: number, z: number): boolean => {
      const reach = Math.ceil(NEAR_M / CELL_M);
      for (let gx = cellOf(x) - reach; gx <= cellOf(x) + reach; gx += 1) {
        for (let gz = cellOf(z) - reach; gz <= cellOf(z) + reach; gz += 1) {
          for (const index of avenueCells.get(`${gx},${gz}`) ?? []) {
            const row = avenue[index]!;
            const gapX = Math.max(0, row.minX - x, x - row.maxX);
            const gapZ = Math.max(0, row.minZ - z, z - row.maxZ);
            if (Math.hypot(gapX, gapZ) <= NEAR_M) return true;
          }
        }
      }
      return false;
    };
    let farCurves = 0;
    for (const curve of model.curves) {
      if (!avenueWithin(curve.cx, curve.cz)) farCurves += 1;
    }
    expect(farCurves, 'web curves whose centre is more than 2,500 m from every avenue row').toBeGreaterThanOrEqual(200);

    // 3. No arc envelope centre of any curve lies inside an urban row. This is plain AABB math on
    // the model's own envelopes, with a 100 m grid of the urban rows.
    const URBAN_CELL_M = 100;
    const urbanCell = (value: number): number => Math.floor(value / URBAN_CELL_M);
    const urbanCells = new Map<string, number[]>();
    urban.forEach((row, index) => {
      for (let gx = urbanCell(row.minX); gx <= urbanCell(row.maxX); gx += 1) {
        for (let gz = urbanCell(row.minZ); gz <= urbanCell(row.maxZ); gz += 1) {
          const key = `${gx},${gz}`;
          const list = urbanCells.get(key);
          if (list === undefined) urbanCells.set(key, [index]);
          else list.push(index);
        }
      }
    });
    let samples = 0;
    let insideUrban = 0;
    for (const curve of model.curves) {
      for (let segment = 0; segment < TRAFFIC_WEB_SEGMENTS; segment += 1) {
        const bounds = trafficWebSegmentBounds(curve, segment, TRAFFIC_WEB_SEGMENTS);
        const x = (bounds.minX + bounds.maxX) / 2;
        const y = (bounds.minY + bounds.maxY) / 2;
        const z = (bounds.minZ + bounds.maxZ) / 2;
        samples += 1;
        for (const index of urbanCells.get(`${urbanCell(x)},${urbanCell(z)}`) ?? []) {
          const row = urban[index]!;
          if (x >= row.minX && x <= row.maxX && y >= row.minY && y <= row.maxY && z >= row.minZ && z <= row.maxZ) {
            insideUrban += 1;
            break;
          }
        }
      }
    }
    expect(samples, 'envelope centres tested').toBeGreaterThan(0);
    expect(insideUrban, `envelope centres inside an urban row, of ${samples}`).toBe(0);
  }, 120000);

  it('T-g: an urban base is solid for flight, by the production gap, resolve and sweep', () => {
    const urban = deriveUrbanMasses(424242);
    const query = deriveCitySolidQuery(424242);
    const bases: number[] = [];
    urban.forEach((mass, index) => {
      if (isUrbanBase(mass)) bases.push(index);
    });
    expect(bases.length, 'urban bases').toBeGreaterThan(1000);

    for (const quarter of [0.25, 0.5, 0.75]) {
      // Start at the quarter point of the base list. If all four sides are occupied, take the next base.
      const start = Math.floor(bases.length * quarter);
      let chosen: { index: number; frame: BoxFrame; side: FaceSide } | undefined;
      let skipped = 0;
      for (let at = start; chosen === undefined && at < bases.length; at += 1) {
        const index = bases[at]!;
        const frame = boxFrame(layout.boxes[BASELINE_BOX_COUNT + index]!);
        const side = faceSides(frame).find(candidate => {
          const p = outsidePoint(frame, candidate);
          return query.gap(p.x, p.y, p.z) >= OUTSIDE_PROBE_M - SIDE_CLEAR_SLACK_M;
        });
        if (side === undefined) {
          skipped += 1;
          continue;
        }
        chosen = { index, frame, side };
      }
      if (chosen === undefined) throw new Error(`URBAN_NO_CLEAR_BASE:${quarter}`);
      if (skipped > 0) console.info(`T-g ${quarter * 100}%: skipped ${skipped} base(s) with all four sides occupied`);

      const { index, frame, side } = chosen;
      const mass = urban[index]!;
      const label = `${quarter * 100}% base, urban index ${index}`;

      // The tail row is this mass, and its matrix is the box the query collides with.
      expect(Math.abs(frame.cx - mass.x), `${label}: row x`).toBeLessThan(ROW_MATCH_TOLERANCE_M);
      expect(Math.abs(frame.cz - mass.z), `${label}: row z`).toBeLessThan(ROW_MATCH_TOLERANCE_M);
      expect(Math.abs(frame.cy - (mass.y0 + mass.height / 2)), `${label}: row centre height`).toBeLessThan(ROW_MATCH_TOLERANCE_M);
      expect(Math.abs(frame.halfW - mass.width / 2), `${label}: row half width`).toBeLessThan(ROW_MATCH_TOLERANCE_M);
      expect(Math.abs(frame.halfD - mass.depth / 2), `${label}: row half depth`).toBeLessThan(ROW_MATCH_TOLERANCE_M);

      // (1) The box centre is inside a solid.
      expect(query.gap(frame.cx, frame.cy, frame.cz), `${label}: centre is inside a solid`).toBeLessThan(0);

      // (2) A point 30 m outside one side is clear: no contact, and nothing moves the probe.
      const out = outsidePoint(frame, side);
      const resolved: SkyriverPoint3 = { x: 0, y: 0, z: 0 };
      expect(query.gap(out.x, out.y, out.z), `${label}: outside point is clear`).toBeGreaterThan(FLYER_COLLISION_RADIUS_M);
      expect(query.resolve(out.x, out.y, out.z, FLYER_COLLISION_RADIUS_M, resolved), `${label}: outside point does not move`).toBe(false);

      // (3) A sweep from the outside point to the centre hits this box before it reaches the centre.
      const hit = query.sweep(out.x, out.y, out.z, frame.cx, frame.cy, frame.cz, FLYER_COLLISION_RADIUS_M);
      if (hit === null) throw new Error(`URBAN_SWEEP_NO_HIT:${label}`);
      expect(hit.componentId, `${label}: first hit is this box`).toBe(frame.row.id);
      expect(hit.fraction, `${label}: hit before the centre`).toBeLessThan(1);
      expect(hit.interior, `${label}: hit is a surface, not an interior start`).toBe(false);
      // The sphere centre at the hit sits one radius off the face plane.
      const faceX = frame.cx + side.nx * side.half;
      const faceZ = frame.cz + side.nz * side.half;
      const offFace = (hit.x - faceX) * side.nx + (hit.z - faceZ) * side.nz;
      expect(Math.abs(offFace - FLYER_COLLISION_RADIUS_M), `${label}: sphere touches the face`).toBeLessThan(FACE_TOUCH_TOLERANCE_M);
    }
  });
});
