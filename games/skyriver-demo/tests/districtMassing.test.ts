/**
 * @file districtMassing.test.ts — checks the buildings that the district kits make for seed 424242.
 *
 * Every check reads the real generators: deriveUrbanBuildings and deriveUrbanMasses. No mocks.
 * The thresholds are the planner's.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { SKYRIVER_DISTRICT_ARCHETYPES, type SkyriverDistrictArchetype } from '../src/world/districtField';
import type { SkyriverMass } from '../src/world/cityGeometry';
import { URBAN_MACRO_CELL_M } from '../src/world/urbanGrid';
import {
  deriveUrbanBuildings,
  deriveUrbanMasses,
  type UrbanBuilding,
  type UrbanBuildingBox,
} from '../src/world/urbanMasses';

const SEED = 424242;
/** One 640 m macro cell, in square kilometres. */
const MACRO_CELL_KM2 = 0.4096;
/** The first call derives the avenue rows as well. That takes about 20 s cold. */
const LOAD_TIMEOUT_MS = 300_000;

/** A rectangle in the building frame, metres. */
interface FrameRect {
  readonly x0: number;
  readonly x1: number;
  readonly z0: number;
  readonly z1: number;
}

function mean(values: readonly number[]): number {
  return values.reduce((sum, v) => sum + v, 0) / values.length;
}

function archetypeNamed(id: string): SkyriverDistrictArchetype {
  const found = SKYRIVER_DISTRICT_ARCHETYPES.find(arch => arch.id === id);
  if (found === undefined) throw new Error(`test: no archetype ${id}`);
  return found;
}

/** A world point in the building frame. Width runs along x, depth along z, both turned by the yaw. */
function toBuildingFrame(building: UrbanBuilding, x: number, z: number): { readonly lx: number; readonly lz: number } {
  const dx = x - building.centreX;
  const dz = z - building.centreZ;
  const c = Math.cos(building.yawRad);
  const s = Math.sin(building.yawRad);
  return { lx: dx * c - dz * s, lz: dx * s + dz * c };
}

function frameRectOf(building: UrbanBuilding, mass: SkyriverMass): FrameRect {
  const { lx, lz } = toBuildingFrame(building, mass.x, mass.z);
  return {
    x0: lx - mass.width / 2,
    x1: lx + mass.width / 2,
    z0: lz - mass.depth / 2,
    z1: lz + mass.depth / 2,
  };
}

function boundingRectOf(rects: readonly FrameRect[]): FrameRect {
  return {
    x0: Math.min(...rects.map(r => r.x0)),
    x1: Math.max(...rects.map(r => r.x1)),
    z0: Math.min(...rects.map(r => r.z0)),
    z1: Math.max(...rects.map(r => r.z1)),
  };
}

function areaOf(r: FrameRect): number {
  return (r.x1 - r.x0) * (r.z1 - r.z0);
}

function overlapAreaOf(a: FrameRect, b: FrameRect): number {
  const w = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0);
  const d = Math.min(a.z1, b.z1) - Math.max(a.z0, b.z0);
  return Math.max(0, w) * Math.max(0, d);
}

/** The accepted boxes of a building, grouped by stage number. Each group lists bottom to top. */
function boxesByStage(building: UrbanBuilding): Map<number, UrbanBuildingBox[]> {
  const groups = new Map<number, UrbanBuildingBox[]>();
  for (const box of building.boxes) {
    const group = groups.get(box.stage);
    if (group === undefined) groups.set(box.stage, [box]);
    else group.push(box);
  }
  return groups;
}

function cellKeyOf(building: UrbanBuilding): string {
  return `${Math.floor(building.centreX / URBAN_MACRO_CELL_M)},${Math.floor(building.centreZ / URBAN_MACRO_CELL_M)}`;
}

describe('district massing, seed 424242', () => {
  let buildings: readonly UrbanBuilding[];
  let masses: readonly SkyriverMass[];

  beforeAll(() => {
    buildings = deriveUrbanBuildings(SEED);
    masses = deriveUrbanMasses(SEED);
  }, LOAD_TIMEOUT_MS);

  it('M-a: every pair of districts differs by 25 percent or more on at least two of four measures', () => {
    const stats = SKYRIVER_DISTRICT_ARCHETYPES.map(arch => {
      const own = buildings.filter(b => b.districtIndex === arch.index);
      const cells = new Set(own.map(cellKeyOf));
      return {
        id: arch.id,
        meanHeight: mean(own.map(b => b.heightM)),
        perKm2: own.length / (cells.size * MACRO_CELL_KM2),
        boxesPerBuilding: mean(own.map(b => b.boxes.length)),
        footprint: mean(own.map(b => b.footprintWidthM * b.footprintDepthM)),
      };
    });
    const differs = (a: number, b: number): boolean => Math.abs(a - b) >= 0.25 * Math.max(a, b);
    for (let i = 0; i < stats.length; i += 1) {
      for (let j = i + 1; j < stats.length; j += 1) {
        const a = stats[i]!;
        const b = stats[j]!;
        const count = [
          differs(a.meanHeight, b.meanHeight),
          differs(a.perKm2, b.perKm2),
          differs(a.boxesPerBuilding, b.boxesPerBuilding),
          differs(a.footprint, b.footprint),
        ].filter(Boolean).length;
        const detail = `${a.id} ${JSON.stringify(a)} against ${b.id} ${JSON.stringify(b)}`;
        expect(count, detail).toBeGreaterThanOrEqual(2);
      }
    }
  });

  it('M-b: every form of every kit occurs in at least 5 accepted buildings, and the heaviest form is the most frequent', () => {
    for (const arch of SKYRIVER_DISTRICT_ARCHETYPES) {
      const counts = new Map<string, number>();
      for (const b of buildings) {
        if (b.districtIndex !== arch.index) continue;
        counts.set(b.formId, (counts.get(b.formId) ?? 0) + 1);
      }
      for (const form of arch.kit.massing) {
        expect(counts.get(form.id) ?? 0, `${arch.id}:${form.id} accepted buildings`).toBeGreaterThanOrEqual(5);
      }
      const heaviest = arch.kit.massing.reduce((best, form) => (form.weight > best.weight ? form : best));
      const mostFrequent = [...counts.entries()].reduce((best, entry) => (entry[1] > best[1] ? entry : best))[0];
      expect(mostFrequent, `${arch.id}: most frequent form`).toBe(heaviest.id);
    }
  });

  it('M-c: each box above the first stage sits on the stage below, and overlaps its footprint', () => {
    let checkedBoxes = 0;
    for (const b of buildings) {
      const groups = boxesByStage(b);
      for (const [stage, boxes] of groups) {
        if (stage < 2) continue;
        const below = groups.get(stage - 1);
        expect(below, `building ${b.id} stage ${stage}: the stage below is accepted`).toBeDefined();
        const belowBoxes = below!.map(box => masses[box.massIndex]!);
        const belowRect = boundingRectOf(belowBoxes.map(mass => frameRectOf(b, mass)));
        for (const box of boxes) {
          const mass = masses[box.massIndex]!;
          const gap = Math.min(...belowBoxes.map(below => Math.abs(below.y0 + below.height - mass.y0)));
          expect(gap, `building ${b.id} stage ${stage}: bottom within 1.5 m of the stage below`).toBeLessThanOrEqual(1.5);
          const rect = frameRectOf(b, mass);
          const overlap = overlapAreaOf(rect, belowRect);
          const smaller = Math.min(areaOf(rect), areaOf(belowRect));
          expect(overlap, `building ${b.id} stage ${stage}: footprint overlap`).toBeGreaterThanOrEqual(0.25 * smaller);
          checkedBoxes += 1;
        }
      }
    }
    expect(checkedBoxes, 'stacked boxes checked').toBeGreaterThan(1000);
  });

  it('M-d: no urban box is narrower than 10 m or lower than 5 m, and no building is above its form maximum plus 2 m', () => {
    const thin = masses.filter(mass => mass.width < 10 || mass.depth < 10 || mass.height < 5);
    expect(thin.length, 'urban boxes under 10 m wide or deep, or under 5 m high').toBe(0);

    let tooTall = 0;
    let firstTooTall = 'none';
    for (const b of buildings) {
      const arch = SKYRIVER_DISTRICT_ARCHETYPES[b.districtIndex]!;
      const form = arch.kit.massing.find(candidate => candidate.id === b.formId);
      if (form === undefined) throw new Error(`test: no form ${b.formId} in ${arch.id}`);
      if (b.heightM > form.heightM[1] + 2) {
        if (tooTall === 0) firstTooTall = `building ${b.id} ${b.formId} ${b.heightM}`;
        tooTall += 1;
      }
    }
    expect(tooTall, `buildings above form maximum plus 2 m (first: ${firstTooTall})`).toBe(0);
  });

  it('M-e: the tallest spire-core building is at least 1,500 m, and no neon-market building is above 262 m', () => {
    const spire = buildings.filter(b => b.districtIndex === archetypeNamed('spire-core').index);
    const neon = buildings.filter(b => b.districtIndex === archetypeNamed('neon-market').index);
    const tallestSpire = Math.max(...spire.map(b => b.heightM));
    const tallestNeon = Math.max(...neon.map(b => b.heightM));
    expect(tallestSpire, 'tallest spire-core building, metres').toBeGreaterThanOrEqual(1500);
    expect(tallestNeon, 'tallest neon-market building, metres').toBeLessThanOrEqual(262);
  });

  it('M-f: the silhouette features exist in the result', () => {
    let overhangBuildings = 0;
    let splitBuildings = 0;
    for (const b of buildings) {
      const groups = boxesByStage(b);
      let hasSplit = false;
      let hasOverhang = false;
      for (const [stage, boxes] of groups) {
        if (boxes.length === 2) hasSplit = true;
        const below = groups.get(stage - 1);
        if (stage < 2 || below === undefined) continue;
        const belowRect = boundingRectOf(below.map(box => frameRectOf(b, masses[box.massIndex]!)));
        for (const box of boxes) {
          const rect = frameRectOf(b, masses[box.massIndex]!);
          const sideOverhang = Math.max(
            rect.x1 - belowRect.x1,
            belowRect.x0 - rect.x0,
            rect.z1 - belowRect.z1,
            belowRect.z0 - rect.z0,
          );
          if (sideOverhang >= 5) hasOverhang = true;
        }
      }
      if (hasOverhang) overhangBuildings += 1;
      if (hasSplit) splitBuildings += 1;
    }
    expect(overhangBuildings, 'buildings with a box overhanging the box below by 5 m or more').toBeGreaterThanOrEqual(30);
    expect(splitBuildings, 'buildings with a split stage, both boxes accepted').toBeGreaterThanOrEqual(30);
  });

  it('M-g: between 5,000 and 16,000 urban boxes, and every district has at least 40 accepted buildings', () => {
    expect(masses.length, 'urban boxes').toBeGreaterThanOrEqual(5000);
    // Planner decision, 2026-11-14: the box ceiling rises from 14,000 to 16,000.
    expect(masses.length, 'urban boxes').toBeLessThanOrEqual(16000);
    for (const arch of SKYRIVER_DISTRICT_ARCHETYPES) {
      const count = buildings.filter(b => b.districtIndex === arch.index).length;
      expect(count, `${arch.id} accepted buildings`).toBeGreaterThanOrEqual(40);
    }
  });
});
