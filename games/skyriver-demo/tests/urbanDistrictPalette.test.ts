/**
 * @file urbanDistrictPalette.test.ts — the renderer gives each urban building its own district.
 *
 * Every check reads the real generators: the urban masses, the drawn tower list and the palette
 * tables. No mocks. The loop districts (ids 0 .. 4) must not change, so P-a and P-e pin them.
 */
import { describe, expect, it } from 'vitest';
import {
  decodeWindowPalette,
  DISTRICT_SHADE_ROWS,
  windowPaletteCodeFromQ,
  WINDOW_PALETTE_SOURCES,
} from '../src/render/windowPalette';
import {
  deriveSkyriverDistrictModel,
  skyriverDistrictIdAt,
  skyriverTowerDistrictId,
  SKYRIVER_RENDER_DISTRICTS,
  SKYRIVER_RENDER_DISTRICT_COUNT,
  SKYRIVER_RENDER_DISTRICT_LAMP_SATURATION,
  SKYRIVER_RENDER_DISTRICT_UNIT_HUE,
  SKYRIVER_URBAN_DISTRICT_ID_BASE,
} from '../src/render/districts';
import { SKYRIVER_DISTRICT_ARCHETYPES } from '../src/world/districtField';
import { deriveCityMasses, deriveDrawnTowerMasses } from '../src/world/cityGeometry';
import { deriveUrbanBuildings, deriveUrbanMasses } from '../src/world/urbanMasses';
import { deriveCityUrbanGrid, readUrbanGroundDeck } from '../src/world/urbanGrid';
import { deriveCityLayout } from '../src/sim/derive';
import { presentCityLayout } from '../src/render/presentationLayout';

const SEED = 424242;
const LOOP_COUNT = 5;

/** The six kit quartets, dominant first, in archetype order (ids 5 .. 10). */
const URBAN_QUARTETS = [
  ['magenta', 'rose', 'violet', 'cyan'],
  ['ice-steel', 'ice-pale', 'azure', 'sodium'],
  ['sodium', 'amber', 'sand-pale', 'violet'],
  ['rose', 'magenta', 'violet', 'amber'],
  ['sand-pale', 'amber', 'sodium', 'cyan'],
  ['teal', 'aqua', 'cyan', 'sand-pale'],
] as const;

describe('urban district palette', () => {
  it('P-a: the five loop rows, hues and lamp saturations match the unchanged code at 80141c7a', () => {
    // Recorded from commit 80141c7a before the urban ids existed. Seed 424242 is not needed: these
    // tables do not depend on the seed.
    expect(DISTRICT_SHADE_ROWS.slice(0, LOOP_COUNT)).toEqual([
      [0, 1, 2, 10],
      [6, 8, 7, 5],
      [3, 2, 4, 8],
      [9, 10, 11, 7],
      [5, 4, 3, 9],
    ]);
    expect(SKYRIVER_RENDER_DISTRICT_UNIT_HUE.slice(0, LOOP_COUNT)).toEqual([
      [0.039852233047311496, 1.2448346532053083, 1.4019622061178005],
      [3.7610502572878604, 0.1069117631716617, 1.7165847961250487],
      [0.039852233047311496, 1.2448346532053083, 1.4019622061178005],
      [1.8857063760441526, 0.8290643359666863, 0.08520791370691251],
      [0.039852233047311496, 1.2448346532053083, 1.4019622061178005],
    ]);
    expect(SKYRIVER_RENDER_DISTRICT_LAMP_SATURATION.slice(0, LOOP_COUNT)).toEqual([0, 0, 0, 0.85, 0]);
  });

  it('P-b: there are eleven districts, and ids 5 .. 10 carry the six kit quartets, dominant first', () => {
    expect(SKYRIVER_RENDER_DISTRICT_COUNT).toBe(11);
    expect(DISTRICT_SHADE_ROWS).toHaveLength(11);
    expect(SKYRIVER_RENDER_DISTRICT_UNIT_HUE).toHaveLength(11);
    expect(SKYRIVER_RENDER_DISTRICT_LAMP_SATURATION).toHaveLength(11);
    expect(SKYRIVER_RENDER_DISTRICTS.map((district) => district.id)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(SKYRIVER_URBAN_DISTRICT_ID_BASE).toBe(LOOP_COUNT);

    expect(SKYRIVER_DISTRICT_ARCHETYPES.map((arch) => arch.id)).toEqual([
      'neon-market', 'spire-core', 'foundry-docks', 'velvet-terraces', 'civic-arcology', 'sky-gardens',
    ]);
    const rowOf = (name: string): number => {
      const row = WINDOW_PALETTE_SOURCES.findIndex((source) => source.shade === name);
      if (row < 0) throw new Error(`test: no palette row for ${name}`);
      return row;
    };
    expect(SKYRIVER_RENDER_DISTRICTS.slice(LOOP_COUNT).map((district) => [...district.windowShades]))
      .toEqual(URBAN_QUARTETS.map((quartet) => [...quartet]));
    expect(DISTRICT_SHADE_ROWS.slice(LOOP_COUNT)).toEqual(URBAN_QUARTETS.map((quartet) => quartet.map(rowOf)));
  });

  it('P-c: every urban box and deck takes 5 + its own district, and all six urban ids occur', () => {
    const layout = presentCityLayout(deriveCityLayout(SEED));
    const model = deriveSkyriverDistrictModel(SEED);
    const avenueCount = deriveCityMasses(layout).length;
    const drawn = deriveDrawnTowerMasses(layout);
    const urban = deriveUrbanMasses(SEED);
    const buildings = deriveUrbanBuildings(SEED);
    expect(drawn.length).toBe(avenueCount + urban.length);

    // The renderer id of the urban mass at this index in deriveUrbanMasses(seed).
    const rendererIdOf = (massIndex: number): number =>
      skyriverTowerDistrictId(model, drawn[avenueCount + massIndex]!);
    const boxesByID = new Map<number, number>();
    const count = (id: number): void => { boxesByID.set(id, (boxesByID.get(id) ?? 0) + 1); };

    const buildingMassIndices = new Set<number>();
    for (const building of buildings) {
      for (const box of building.boxes) {
        buildingMassIndices.add(box.massIndex);
        const id = rendererIdOf(box.massIndex);
        expect(id, `building ${building.id} box ${box.massIndex}`).toBe(SKYRIVER_URBAN_DISTRICT_ID_BASE + building.districtIndex);
        count(id);
      }
    }

    // A ground deck is an urban mass that no building owns. Its own district comes from the grid.
    const grid = deriveCityUrbanGrid(SEED);
    const deckDistrict = new Map<string, number>();
    for (let di = 0; di < grid.deckCount; di += 1) {
      const deck = readUrbanGroundDeck(grid, di);
      deckDistrict.set(`${deck.cx},${deck.cz}`, deck.districtIndex);
    }
    let deckCount = 0;
    urban.forEach((mass, massIndex) => {
      if (buildingMassIndices.has(massIndex)) return;
      deckCount += 1;
      const district = deckDistrict.get(`${mass.x},${mass.z}`);
      expect(district, `deck at ${mass.x},${mass.z}`).toBeDefined();
      const id = rendererIdOf(massIndex);
      expect(id, `deck ${massIndex}`).toBe(SKYRIVER_URBAN_DISTRICT_ID_BASE + district!);
      count(id);
    });
    expect(deckCount).toBeGreaterThan(0);

    for (let id = SKYRIVER_URBAN_DISTRICT_ID_BASE; id < SKYRIVER_RENDER_DISTRICT_COUNT; id += 1) {
      expect(boxesByID.get(id) ?? 0, `boxes on urban id ${id}`).toBeGreaterThanOrEqual(100);
    }
  });

  it('P-d: the packed code accepts ids 0 .. 10, rejects 11, and decodes to one of the district rows', () => {
    for (let id = 0; id < SKYRIVER_RENDER_DISTRICT_COUNT; id += 1) {
      expect(() => windowPaletteCodeFromQ(1234, id), `id ${id}`).not.toThrow();
    }
    expect(() => windowPaletteCodeFromQ(1234, SKYRIVER_RENDER_DISTRICT_COUNT))
      .toThrow('SKYRIVER_WINDOW_PALETTE_IDENTITY_INVALID');

    for (let id = SKYRIVER_URBAN_DISTRICT_ID_BASE; id < SKYRIVER_RENDER_DISTRICT_COUNT; id += 1) {
      for (let ownerQ = 0; ownerQ < 500; ownerQ += 1) {
        const variant = decodeWindowPalette(windowPaletteCodeFromQ(ownerQ, id)).variant;
        expect(DISTRICT_SHADE_ROWS[id], `id ${id} owner ${ownerQ}`).toContain(variant);
      }
    }
  });

  it('P-e: the avenue tower instances keep the loop district of their canyon anchor', () => {
    const layout = presentCityLayout(deriveCityLayout(SEED));
    const model = deriveSkyriverDistrictModel(SEED);
    const avenue = deriveCityMasses(layout);
    const drawnAvenue = deriveDrawnTowerMasses(layout).slice(0, avenue.length);
    expect(drawnAvenue.every((mass, i) => mass === avenue[i])).toBe(true);

    const expected = avenue.map((mass) => skyriverDistrictIdAt(model, mass.anchorV ?? mass.z));
    const actual = drawnAvenue.map((mass) => skyriverTowerDistrictId(model, mass));
    expect(actual).toEqual(expected);
    expect(actual.every((id) => id >= 0 && id < LOOP_COUNT)).toBe(true);
  });
});
