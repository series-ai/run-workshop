import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { deriveCityLayout, presentCityLayout } from '../src/world/cityAuthority';
import { deriveCityMasses } from '../src/world/cityGeometry';
import { deriveUrbanMasses } from '../src/world/urbanMasses';
import { deriveCityUrbanGrid, readUrbanGroundDeck, readUrbanParcel } from '../src/world/urbanGrid';
import { URBAN_DECK_INSET_M, urbanLotRects } from '../src/world/urbanStreetLight';
import { SKYRIVER_DISTRICT_ARCHETYPES } from '../src/world/districtField';
import { SKYRIVER_RENDER_DISTRICT_DECK_Y, SKYRIVER_URBAN_DISTRICT_ID_BASE } from '../src/render/districts';
import { SKYRIVER_RENDER_DISTRICT_STREET_LAMP_RGB, WINDOW_PALETTE_SOURCES } from '../src/render/windowPalette';

const SEED = 424242;
const DECK_CROWN = 'ordinary-dark-crown';
/** The SHA-256 of the 22,380 avenue rows of layout.boxes, before the T5b edit (see evidence/t5b). */
const AVENUE_BOX_DIGEST = 'd4d626574d9d2e1534158cc5ea5474601b6b6f87424de31f493f5cc9a215c904';
const AVENUE_BOX_COUNT = 22380;

/** Hue in degrees of a linear RGB triple, from its ratios. Neutral colours return 0. */
function hueDegrees(rgb: readonly [number, number, number]): number {
  const [r, g, b] = rgb;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  if (d <= 1e-12) return 0;
  let h: number;
  if (max === r) h = ((g - b) / d) % 6;
  else if (max === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  return (((h * 60) % 360) + 360) % 360;
}

function hueDelta(a: number, b: number): number {
  return Math.abs(((a - b + 540) % 360) - 180);
}

describe('T5b urban street light', () => {
  it('SL-a: every deck mass carries the street numbers; no stage box and no avenue mass does', () => {
    const urban = deriveUrbanMasses(SEED);
    const decks = urban.filter((mass) => mass.crownRole === DECK_CROWN);
    expect(decks.length, 'deck masses').toBeGreaterThan(0);
    for (const deck of decks) {
      expect(deck.streetGrid, `deck at ${deck.x},${deck.z}`).toBeDefined();
      const grid = deck.streetGrid!;
      expect(Number.isInteger(grid.lotsPerSide) && grid.lotsPerSide >= 1 && grid.lotsPerSide <= 4, 'lots per side').toBe(true);
      expect(grid.alleyWidthM >= 0, 'alley width').toBe(true);
      expect(grid.streetWidthM > 0, 'street width').toBe(true);
      expect(grid.lampSpacingM > 0, 'lamp spacing').toBe(true);
    }
    const stages = urban.filter((mass) => mass.crownRole !== DECK_CROWN);
    expect(stages.length, 'stage boxes').toBeGreaterThan(0);
    expect(stages.every((mass) => mass.urbanDistrictIndex !== undefined && mass.streetGrid === undefined), 'stage boxes').toBe(true);
    const layout = presentCityLayout(deriveCityLayout(SEED));
    expect(deriveCityMasses(layout).every((mass) => mass.streetGrid === undefined), 'avenue masses').toBe(true);
  });

  it('SL-b: the lot rectangles from each deck street numbers contain the centre of every parcel on that deck', () => {
    const grid = deriveCityUrbanGrid(SEED);
    const decks = Array.from({ length: grid.deckCount }, (_, i) => readUrbanGroundDeck(grid, i));
    const parcels = Array.from({ length: grid.parcelCount }, (_, i) => readUrbanParcel(grid, i));
    const outside: string[] = [];
    let checked = 0;
    for (const deck of decks) {
      const rects = urbanLotRects(deck.width + URBAN_DECK_INSET_M, deck.streetGrid);
      for (const parcel of parcels) {
        const dx = parcel.x - deck.cx;
        const dz = parcel.z - deck.cz;
        if (Math.abs(dx) > deck.width / 2 || Math.abs(dz) > deck.depth / 2) continue;
        checked += 1;
        const inside = rects.some((rect) => Math.abs(dx - rect.cx) <= rect.halfM && Math.abs(dz - rect.cz) <= rect.halfM);
        if (!inside) outside.push(`parcel ${parcel.index} on deck ${deck.index}`);
      }
    }
    expect(outside, 'parcel centres outside every lot rectangle').toEqual([]);
    expect(checked, 'parcel-deck pairs checked').toBeGreaterThan(1000);
  });

  it('SL-c: the lamp colour table has eleven entries, urban hues match their lamp shades, avenue entries are zero', () => {
    const table = SKYRIVER_RENDER_DISTRICT_STREET_LAMP_RGB;
    expect(table).toHaveLength(11);
    for (let id = 0; id < SKYRIVER_URBAN_DISTRICT_ID_BASE; id += 1) {
      expect(table[id], `avenue entry ${id}`).toEqual([0, 0, 0]);
    }
    SKYRIVER_DISTRICT_ARCHETYPES.forEach((archetype) => {
      const id = SKYRIVER_URBAN_DISTRICT_ID_BASE + archetype.index;
      const entry = table[id]!;
      expect(Math.max(...entry), `${archetype.id} lamp colour is lit`).toBeGreaterThan(0);
      const row = WINDOW_PALETTE_SOURCES.find((source) => source.shade === archetype.kit.ground.lampShade);
      expect(row, `${archetype.id} lamp shade row`).toBeDefined();
      const delta = hueDelta(hueDegrees(entry), hueDegrees(row!.primary));
      expect(delta, `${archetype.id} lamp hue error, degrees`).toBeLessThanOrEqual(20);
    });
  });

  it('SL-d: the ground deck height table equals each urban kit groundDeckY, and avenue entries are zero', () => {
    expect(SKYRIVER_RENDER_DISTRICT_DECK_Y).toHaveLength(11);
    for (let id = 0; id < SKYRIVER_URBAN_DISTRICT_ID_BASE; id += 1) {
      expect(SKYRIVER_RENDER_DISTRICT_DECK_Y[id], `avenue deck height ${id}`).toBe(0);
    }
    SKYRIVER_DISTRICT_ARCHETYPES.forEach((archetype) => {
      const id = SKYRIVER_URBAN_DISTRICT_ID_BASE + archetype.index;
      expect(SKYRIVER_RENDER_DISTRICT_DECK_Y[id], `${archetype.id} deck height`).toBe(archetype.kit.ground.groundDeckY);
    });
  });

  it('SL-e: the 22,380 avenue rows of layout.boxes are byte-identical to the baseline digest', () => {
    const layout = presentCityLayout(deriveCityLayout(SEED));
    const rows = layout.boxes.slice(0, AVENUE_BOX_COUNT);
    expect(rows, 'avenue prefix length').toHaveLength(AVENUE_BOX_COUNT);
    const hash = createHash('sha256');
    for (const row of rows) hash.update(`${JSON.stringify(row)}\n`);
    expect(hash.digest('hex')).toBe(AVENUE_BOX_DIGEST);
  });
});
