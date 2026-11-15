import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { deriveCityLayout, presentCityLayout } from '../src/world/cityAuthority';
import { deriveCityMasses } from '../src/world/cityGeometry';
import { deriveUrbanMasses } from '../src/world/urbanMasses';
import { deriveCityUrbanGrid, readUrbanGroundDeck, readUrbanParcel } from '../src/world/urbanGrid';
import {
  skyHash12Twin,
  URBAN_DECK_INSET_M,
  urbanLampState,
  urbanLotRects,
  URBAN_LAMP_OFF_SHARE,
  URBAN_LAMP_ACCENT_SHARE,
  URBAN_LAMP_HASH,
  URBAN_LAMP_HASH_EXACT_LIMIT,
  URBAN_LAMP_HASH_GLSL_CONSTANTS,
  URBAN_LAMP_GLSL,
  urbanLampHash,
  urbanLampHashLargestStep,
  urbanLampStateOfCell,
} from '../src/world/urbanStreetLight';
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

/** Linear luminance of a linear RGB triple, Rec.709 weights. */
function luminanceOf(rgb: readonly [number, number, number]): number {
  return 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
}

/** HSV saturation, (max - min) / max. Zero for black. */
function saturationOf(rgb: readonly [number, number, number]): number {
  const max = Math.max(...rgb);
  return max > 0 ? (max - Math.min(...rgb)) / max : 0;
}

/** The lamp shades the T5c brief names as deep (saturated light) and pale (near-white light). */
const DEEP_LAMP_SHADES: readonly string[] = ['magenta', 'rose', 'sodium', 'amber', 'teal'];
const PALE_LAMP_SHADES: readonly string[] = ['ice-pale', 'sand-pale'];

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

  it('SL-c: the lamp colour table has eleven entries; each urban lamp keeps its shade hue within 3 degrees; deep shades are saturated and pale shades are near white', () => {
    const table = SKYRIVER_RENDER_DISTRICT_STREET_LAMP_RGB;
    expect(table).toHaveLength(11);
    for (let id = 0; id < SKYRIVER_URBAN_DISTRICT_ID_BASE; id += 1) {
      expect(table[id], `avenue entry ${id}`).toEqual([0, 0, 0]);
    }
    SKYRIVER_DISTRICT_ARCHETYPES.forEach((archetype) => {
      const id = SKYRIVER_URBAN_DISTRICT_ID_BASE + archetype.index;
      const entry = table[id]!;
      const shade = archetype.kit.ground.lampShade;
      const row = WINDOW_PALETTE_SOURCES.find((source) => source.shade === shade);
      expect(row, `${archetype.id} lamp shade row`).toBeDefined();
      expect(Math.max(...entry), `${archetype.id} lamp colour is lit`).toBeGreaterThan(0);
      expect(luminanceOf(entry), `${archetype.id} lamp unit luminance`).toBeCloseTo(1, 9);
      const delta = hueDelta(hueDegrees(entry), hueDegrees(row!.primary));
      expect(delta, `${archetype.id} lamp hue error, degrees`).toBeLessThanOrEqual(3);
      // The deep and pale classes come from the palette rows, not from the table under test.
      if (DEEP_LAMP_SHADES.includes(shade)) {
        expect(saturationOf(row!.primary), `${archetype.id} deep row in the palette`).toBeGreaterThanOrEqual(0.5);
        expect(saturationOf(entry), `${archetype.id} deep lamp saturation`).toBeGreaterThanOrEqual(0.6);
      } else if (PALE_LAMP_SHADES.includes(shade)) {
        expect(saturationOf(row!.primary), `${archetype.id} pale row in the palette`).toBeLessThan(0.5);
        expect(saturationOf(entry), `${archetype.id} pale lamp saturation`).toBeLessThanOrEqual(0.35);
      } else {
        throw new Error(`SL-c: ${archetype.id} lamp shade ${shade} is not named as deep or pale`);
      }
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

  it('SL-f: the lamp state twin gives the off, accent and intensity shares of the T5c rule over 10,000 lamp cells', () => {
    let off = 0;
    let accent = 0;
    let low = Infinity;
    let high = -Infinity;
    const cells = 10000;
    for (let k = 0; k < cells; k += 1) {
      const x = k % 97;
      const y = Math.floor(k / 97);
      const state = urbanLampState(skyHash12Twin(x, y), skyHash12Twin(x + 17.3, y + 5.1), skyHash12Twin(x + 3.7, y + 29.9));
      if (!state.on) off += 1;
      if (state.accent) accent += 1;
      low = Math.min(low, state.intensity);
      high = Math.max(high, state.intensity);
    }
    const offShare = off / cells;
    const accentShare = accent / cells;
    expect(offShare, 'off share').toBeGreaterThanOrEqual(0.06);
    expect(offShare, 'off share').toBeLessThanOrEqual(0.14);
    expect(accentShare, 'accent share').toBeGreaterThanOrEqual(0.04);
    expect(accentShare, 'accent share').toBeLessThanOrEqual(0.12);
    expect(low, 'lowest intensity').toBeGreaterThanOrEqual(0.75);
    expect(high, 'highest intensity').toBeLessThanOrEqual(1.25);
    expect(URBAN_LAMP_OFF_SHARE).toBe(0.1);
    expect(URBAN_LAMP_ACCENT_SHARE).toBe(0.08);
  });

  it('SL-g: the lamp hash is exact in 32-bit float: a float32 re-implementation agrees on 20,000 random cells, every step stays below 2^24, and the shares hold', () => {
    const T = URBAN_LAMP_HASH;
    const f = Math.fround;
    // A second implementation, written here. Every operation rounds to float32.
    const reduce = (x: number, m: number): number => f(x - f(m * f(Math.floor(f(x / m)))));
    const freshHash = (a: number, b: number, salt: number): number => {
      const p = reduce(a, T.modulus);
      const q = reduce(b, T.modulus);
      const s = reduce(f(f(f(p * T.cellMul) + f(q * T.deckMul)) + salt), T.modulus);
      const u = reduce(f(s * s), T.modulus);
      const t = reduce(f(f(u * T.squareMul) + f(s * T.linearMul)), T.modulus);
      return f(f(t) / f(T.modulus));
    };
    const channels: readonly (readonly ['off' | 'intensity' | 'accent', number])[] = [
      ['off', T.saltOff], ['intensity', T.saltIntensity], ['accent', T.saltAccent],
    ];
    let seed = 0x9e3779b9;
    const next = (): number => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    const cells = 20000;
    let mismatches = 0;
    let off = 0;
    let accent = 0;
    let offAmongAccent = 0;
    for (let i = 0; i < cells; i += 1) {
      const a = Math.floor(next() * (T.inputMax + 1));
      const b = Math.floor(next() * (T.inputMax + 1));
      for (const [name, salt] of channels) {
        if (f(urbanLampHash(a, b, name)) !== freshHash(a, b, salt)) mismatches += 1;
      }
      const state = urbanLampStateOfCell(a, b);
      if (!state.on) off += 1;
      if (state.accent) {
        accent += 1;
        if (!state.on) offAmongAccent += 1;
      }
    }
    expect(mismatches, 'float32 re-implementation mismatches against the twin').toBe(0);

    const top = T.modulus - 1;
    const salts = [T.saltOff, T.saltIntensity, T.saltAccent];
    const steps = [
      T.inputMax,
      top * T.cellMul,
      top * T.deckMul,
      top * top,
      top * T.squareMul,
      top * T.linearMul,
      top * T.cellMul + top * T.deckMul + Math.max(...salts),
      top * T.squareMul + top * T.linearMul,
    ];
    expect(Math.max(...steps), 'largest product or sum of the hash, from the constants').toBeLessThan(2 ** 24);
    expect(URBAN_LAMP_HASH_EXACT_LIMIT).toBe(2 ** 24);
    expect(urbanLampHashLargestStep(), 'largest step reported by the module').toBe(Math.max(...steps));

    expect(off / cells, 'off share over 20,000 cells').toBeGreaterThanOrEqual(0.08);
    expect(off / cells, 'off share over 20,000 cells').toBeLessThanOrEqual(0.12);
    expect(accent / cells, 'accent share over 20,000 cells').toBeGreaterThanOrEqual(0.06);
    expect(accent / cells, 'accent share over 20,000 cells').toBeLessThanOrEqual(0.10);
    expect(offAmongAccent / accent, 'share of off lamps among accent lamps').toBeGreaterThanOrEqual(0.05);
    expect(offAmongAccent / accent, 'share of off lamps among accent lamps').toBeLessThanOrEqual(0.15);
  });

  it('SL-h: the GLSL lamp hash is generated from the same constant table as the twin, and no sin() stays in the lamp state', () => {
    for (const [key, value] of Object.entries(URBAN_LAMP_HASH)) {
      expect(URBAN_LAMP_GLSL.includes(`= ${value}.0;`), `shader has the constant ${key} = ${value}`).toBe(true);
    }
    expect(URBAN_LAMP_HASH_GLSL_CONSTANTS).toHaveLength(Object.keys(URBAN_LAMP_HASH).length);
    expect(URBAN_LAMP_GLSL.includes('vec3 urbanLampCellState( vec2 cell ) {'), 'the cell state function is in the block').toBe(true);
    expect(/\bsin\s*\(/.test(URBAN_LAMP_GLSL), 'the generated lamp block has no sin()').toBe(false);

    const city = readFileSync(fileURLToPath(new URL('../src/render/city.ts', import.meta.url)), 'utf8');
    const deckKeyStart = city.indexOf('// The deck key of the lamp hashes');
    const deckKeyEnd = city.indexOf('float streetDeckY(');
    const termStart = city.indexOf('// T5d. The light of one lamp at distance d');
    const termEnd = city.indexOf('// T5d. The lamp on the x-edge of lot column');
    expect(deckKeyStart, 'deck key block found').toBeGreaterThan(0);
    expect(termStart, 'lamp term block found').toBeGreaterThan(0);
    expect(termEnd, 'lamp term block end found').toBeGreaterThan(termStart);
    const lampStatePart = city.slice(deckKeyStart, deckKeyEnd) + city.slice(termStart, termEnd);
    expect(/\bsin\s*\(/.test(lampStatePart), 'the lamp state part of the lamp field has no sin()').toBe(false);
    expect(lampStatePart.includes('urbanLampCellState( cell )'), 'the lamp term reads the generated hash').toBe(true);
    expect(lampStatePart.includes('urbanExactMod( floor( vDeckFrame.x ), 997.0 )'), 'the deck key uses the exact modulus').toBe(true);
  });
});
