import { beforeAll, describe, expect, it } from 'vitest';
import { deriveCityLayout, presentCityLayout } from '../src/world/cityAuthority';
import { deriveCityMasses, deriveCityTrims, type SkyriverMass } from '../src/world/cityGeometry';
import { SKYRIVER_COMPONENT_TOWER } from '../src/world/componentKind';
import { clearUrbanMassCacheForTests, deriveUrbanMassReport, deriveUrbanMasses } from '../src/world/urbanMasses';
import { deriveCityUrbanGrid, readUrbanParcel } from '../src/world/urbanGrid';
import { CANYON_LOOP_LENGTH_M, warpCanyon, type WarpOut } from '../src/render/canyonWarp';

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
});
