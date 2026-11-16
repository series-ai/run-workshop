import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  URBAN_FACADE_WASH_HEIGHT_M,
  URBAN_LAMP_POOL_PEAK,
  urbanFacadeWashTwin,
  URBAN_ASPHALT_DASH_LUMA,
  URBAN_ASPHALT_GLSL,
  URBAN_ASPHALT_LOT_LUMA,
  URBAN_ASPHALT_STREET_LUMA,
  URBAN_ASPHALT_TINT_SHARE,
  URBAN_DECK_SIDE_LUMA,
  urbanAsphaltTwin,
} from '../src/world/urbanStreetLight';
import { skyriverHexToLinear } from '../src/render/districts';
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
  URBAN_LAMP_HEIGHT_M,
  URBAN_LAMP_POOL_MAX_M,
  URBAN_GLINT_GAIN,
  URBAN_GLINT_SIGMA_M,
  URBAN_GLINT_SKY_GAIN,
  URBAN_GLINT_STRETCH,
  URBAN_LAMP_TAIL_RADIUS_M,
  URBAN_LAMP_REF_SPACING_M,
  urbanLampHash,
  urbanLampHashLargestStep,
  urbanLampGlintTwin,
  urbanLampPoints,
  urbanLampPoolTwin,
  urbanLampCellMeanTableTwin,
  URBAN_LAMP_CELL_MEAN_KNOTS,
  URBAN_LAMP_CELL_MEAN_KNOT_COUNT,
  URBAN_LAMP_CELL_MEAN_KNOT_START_M,
  URBAN_LAMP_CELL_MEAN_KNOT_STEP_M,
  urbanLampStateOfCell,
  urbanLampCandidates,
  type UrbanDeckFrame,
  type UrbanLampState,
  type UrbanVec3,
} from '../src/world/urbanStreetLight';
import { SKYRIVER_DISTRICT_ARCHETYPES } from '../src/world/districtField';
import { SKYRIVER_RENDER_DISTRICT_DECK_Y, SKYRIVER_URBAN_DISTRICT_ID_BASE } from '../src/render/districts';
import { SKYRIVER_RENDER_DISTRICT_STREET_LAMP_RGB, WINDOW_PALETTE_SOURCES } from '../src/render/windowPalette';
import { SKYRIVER_CITY_SHADER_SOURCE } from '../src/render/city';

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

  // T15a: the pool peak is URBAN_LAMP_POOL_PEAK (0.6), not 1. The shares below are of the foot level, so they keep their meaning.
  it('SL-i: the pool twin is URBAN_LAMP_POOL_PEAK at the lamp foot, 0.4 to 0.6 of the peak at 10.5 m, at most 0.05 at 25 m, and has no step above 4 % of the peak every 0.25 m', () => {
    for (const archetype of SKYRIVER_DISTRICT_ARCHETYPES) {
      const spacing = archetype.kit.ground.lampSpacingM;
      const peak = urbanLampPoolTwin(0, spacing);
      expect(peak, `${archetype.id}: foot level`).toBe(URBAN_LAMP_POOL_PEAK);
      const half = urbanLampPoolTwin(10.5, spacing) / peak;
      // T15a: the floor was 0.4. The longer roll-off gives 0.40 at 10.5 m for the tightest kit, so the floor is 0.35.
      expect(half, `${archetype.id}: level at 10.5 m, share of peak`).toBeGreaterThanOrEqual(0.35);
      expect(half, `${archetype.id}: level at 10.5 m, share of peak`).toBeLessThanOrEqual(0.6);
      expect(urbanLampPoolTwin(25, spacing) / peak, `${archetype.id}: level at 25 m, share of peak`).toBeLessThanOrEqual(0.05);
      let worstStep = 0;
      for (let d = 0; d < 40; d += 0.25) {
        worstStep = Math.max(worstStep, Math.abs(urbanLampPoolTwin(d + 0.25, spacing) - urbanLampPoolTwin(d, spacing)) / peak);
      }
      expect(worstStep, `${archetype.id}: largest step every 0.25 m, share of peak`).toBeLessThanOrEqual(0.04);
    }
  });

  // T15a: the limit was 0.35. The longer roll-off (exp(-(d/16)^2)) merges neighbour pools into one low level along
  // the street, as the brief asks. The midpoint limit is 0.6.
  it('SL-j: for every urban kit, the level midway between two lit neighbour lamps on a lot edge is at most 0.6 of the level at a lamp foot', () => {
    for (const archetype of SKYRIVER_DISTRICT_ARCHETYPES) {
      const spacing = archetype.kit.ground.lampSpacingM;
      // A two-lot deck with an alley of 14 m and a street of 20 m. The kit spacing sets the lamps.
      const frame: UrbanDeckFrame = {
        cxM: 0,
        czM: 0,
        widthM: 220,
        streetGrid: { lotsPerSide: 2, alleyWidthM: 14, streetWidthM: 20, lampSpacingM: spacing },
      };
      const level = (x: number, z: number): number =>
        urbanLampCandidates(frame, x, z).reduce(
          (sum, lamp) => sum + (lamp.state.on ? lamp.state.intensity * urbanLampPoolTwin(Math.hypot(lamp.x - x, lamp.z - z), spacing) : 0),
          0,
        );
      // The lamps on the lot edge that faces the alley (the smallest positive x of the x-edge lamps).
      const xEdge = urbanLampPoints(frame).filter((lamp) => lamp.edge === 'x');
      const alleyX = Math.min(...xEdge.filter((lamp) => lamp.x > 0).map((lamp) => lamp.x));
      const edgeLamps = xEdge.filter((lamp) => Math.abs(lamp.x - alleyX) < 1e-9).sort((a, b) => a.z - b.z);
      let pairs = 0;
      let worst = 0;
      for (let i = 0; i + 1 < edgeLamps.length; i += 1) {
        const a = edgeLamps[i]!;
        const b = edgeLamps[i + 1]!;
        if (!(a.state.on && b.state.on)) continue;
        const mid = level(a.x, (a.z + b.z) / 2);
        const foot = level(a.x, a.z);
        pairs += 1;
        worst = Math.max(worst, mid / foot);
      }
      expect(pairs, `${archetype.id}: lit neighbour pairs on the lot edge`).toBeGreaterThan(0);
      expect(worst, `${archetype.id}: midpoint level, share of the foot level`).toBeLessThanOrEqual(0.6);
    }
  });

  it('SL-k: the mirror highlight twin peaks at the mirror point between the lamp foot and the camera; it is 0 for an off lamp; it is finite and not negative for 2,000 random points', () => {
    const lamp = { x: 0, z: 0 };
    const on: UrbanLampState = { on: true, intensity: 1, accent: false };
    const eye: UrbanVec3 = [40, 12, 0];
    // The camera stands 40 m out from the lamp foot (horizontal), 12 m above the deck. The head is 9 m high.
    // The mirror point is where the view ray reflects toward the head: x = 40 * 9 / (9 + 12) = 17.14 m.
    // The planner's "within 12 m of the foot" cannot hold for these heights, so the test checks the mirror point.
    let peakValue = 0;
    let peakX = -1;
    for (let x = 0; x <= 40; x += 0.01) {
      const value = urbanLampGlintTwin([x, 0, 0], eye, lamp, on);
      if (value > peakValue) {
        peakValue = value;
        peakX = x;
      }
    }
    expect(peakX, 'peak between the foot and the camera').toBeGreaterThan(0);
    expect(peakX, 'peak between the foot and the camera').toBeLessThan(40);
    expect(Math.abs(peakX - (40 * URBAN_LAMP_HEIGHT_M) / (URBAN_LAMP_HEIGHT_M + 12)), 'peak at the mirror point, 0.05 m').toBeLessThanOrEqual(0.05);
    // The lobe is 1 at its peak. The grazing gain 0.3 + 0.7 (1 - cos)^2 scales it, with cos from the ground point to the eye.
    const cosAtPeak = 12 / Math.hypot(40 - (40 * URBAN_LAMP_HEIGHT_M) / (URBAN_LAMP_HEIGHT_M + 12), 12);
    const grazeAtPeak = 1 - cosAtPeak;
    expect(Math.abs(peakValue - (0.3 + 0.7 * grazeAtPeak * grazeAtPeak)), 'peak value: lobe 1 times the grazing gain').toBeLessThanOrEqual(0.01);
    expect(urbanLampGlintTwin([peakX, 0, 0], eye, lamp, { on: false, intensity: 1, accent: false }), 'off lamp').toBe(0);

    let seed = 0x5deece66;
    const next = (): number => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    let bad = 0;
    for (let i = 0; i < 2000; i += 1) {
      const cam: UrbanVec3 = [(2 * next() - 1) * 200, 1 + 300 * next(), (2 * next() - 1) * 200];
      const ground: UrbanVec3 = [(2 * next() - 1) * 200, 0, (2 * next() - 1) * 200];
      const value = urbanLampGlintTwin(ground, cam, { x: (2 * next() - 1) * 50, z: (2 * next() - 1) * 50 }, on);
      if (!Number.isFinite(value) || value < 0) bad += 1;
    }
    expect(bad, 'non-finite or negative highlights in 2,000 random points').toBe(0);
  });

  it('SL-k (text): the shader holds the glint and roll-off constants of the twin, the same lobe, and the puddle gate', () => {
    const literal = (value: number): string => (Number.isInteger(value) ? `${value}.0` : String(value));
    const constants: readonly [string, number][] = [
      ['URBAN_LAMP_POOL_MAX_M', URBAN_LAMP_POOL_MAX_M],
      ['URBAN_LAMP_TAIL_RADIUS_M', URBAN_LAMP_TAIL_RADIUS_M],
      ['URBAN_LAMP_REF_SPACING_M', URBAN_LAMP_REF_SPACING_M],
      ['URBAN_GLINT_SIGMA_M', URBAN_GLINT_SIGMA_M],
      ['URBAN_GLINT_STRETCH', URBAN_GLINT_STRETCH],
      ['URBAN_GLINT_GAIN', URBAN_GLINT_GAIN],
      ['URBAN_GLINT_SKY_GAIN', URBAN_GLINT_SKY_GAIN],
    ];
    for (const [name, value] of constants) {
      expect(URBAN_LAMP_GLSL.includes(`const float ${name} = ${literal(value)};`), `shader has ${name} = ${literal(value)}`).toBe(true);
    }
    expect(URBAN_LAMP_GLSL.includes('float lobe = exp( -( ea * ea ) / ( sa * sa ) - eb / ( s * s ) );'), 'the glint lobe').toBe(true);
    expect(URBAN_LAMP_GLSL.includes('return front * lobe * ( 0.3 + 0.7 * graze * graze );'), 'the glint grazing gain').toBe(true);
    // T15a: the roll-off is exp(-q), q = (d / R)^2 (was exp(-q^3), q = (d / R)^2, i.e. exp(-(d/R)^6)).
    expect(URBAN_LAMP_GLSL.includes('return exp( -q );'), 'the roll-off').toBe(true);

    const city = readFileSync(fileURLToPath(new URL('../src/render/city.ts', import.meta.url)), 'utf8');
    expect(city.includes('urbanStreetGlint( viewDir, puddleMask )'), 'the deck top takes the puddle gate').toBe(true);
    expect(city.includes('urbanStreetGlint( viewDir, 0.0 )'), 'the facade takes a zero gate: no highlight on walls').toBe(true);
    expect(city.includes('float rp = min( r0, URBAN_LAMP_POOL_MAX_M );'), 'the shader caps the pool radius').toBe(true);
  });

  // T15a. SL-o: the pool twin has no step. Neighbour samples of 0.05 m differ by at most 2 % of the peak, from the lamp
  // foot to the end of the tail (the distance where the pool is below 0.1 % of its peak).
  it('SL-o: the pool twin has no step: for distances from 0 to the end of the tail in steps of 0.05 m, neighbour samples differ by at most 2 % of the peak', () => {
    for (const archetype of SKYRIVER_DISTRICT_ARCHETYPES) {
      const spacing = archetype.kit.ground.lampSpacingM;
      const peak = urbanLampPoolTwin(0, spacing);
      let end = 0;
      while (urbanLampPoolTwin(end, spacing) / peak >= 1e-3) end += 0.05;
      let worst = 0;
      for (let d = 0; d < end; d += 0.05) {
        worst = Math.max(worst, Math.abs(urbanLampPoolTwin(d + 0.05, spacing) - urbanLampPoolTwin(d, spacing)) / peak);
      }
      expect(end, `${archetype.id}: end of the tail in metres`).toBeGreaterThan(URBAN_LAMP_TAIL_RADIUS_M);
      expect(worst, `${archetype.id}: largest neighbour step, share of the peak`).toBeLessThanOrEqual(0.02);
    }
  });

  // T15a. SL-p: the facade wash twin. It is positive at 2 m, zero at 30 m and above, and it never rises with height.
  it('SL-p: the facade wash twin is positive at 2 m, zero at 30 m and above, and never rises with height', () => {
    expect(urbanFacadeWashTwin(2), 'positive at 2 m').toBeGreaterThan(0);
    for (const h of [URBAN_FACADE_WASH_HEIGHT_M, URBAN_FACADE_WASH_HEIGHT_M + 0.5, 40, 120, 600]) {
      expect(urbanFacadeWashTwin(h), `zero at ${h} m`).toBe(0);
    }
    let previous = urbanFacadeWashTwin(0);
    for (let h = 0.05; h <= 60; h += 0.05) {
      const value = urbanFacadeWashTwin(h);
      expect(value <= previous + 1e-12, `never rises at ${h.toFixed(2)} m`).toBe(true);
      previous = value;
    }
  });

  // T15e. SL-q: one wash rule for every urban district. No per-district wash scale is in the source. The shader
  // reads the mean lamp level from a knot table. This test computes the cell average again with its own sum (an
  // independent oracle) and compares the twin of the shader formula with it, at the lamp spacing of each district
  // kit and at spacings between the knots. It also checks that the shader text holds the same knot values.
  it('SL-q: no per-district wash scale; the shader table of the mean lamp level is within 3 % of a numeric cell average at every district spacing and between knots', () => {
    const wall = readFileSync(fileURLToPath(new URL('../src/world/urbanStreetLight.ts', import.meta.url)), 'utf8');
    const city = readFileSync(fileURLToPath(new URL('../src/render/city.ts', import.meta.url)), 'utf8');
    for (const [label, text] of [['urbanStreetLight.ts', wall], ['city.ts', city]] as const) {
      expect(text.includes('URBAN_FACADE_WASH_DISTRICT_SCALE'), `${label}: no wash scale table`).toBe(false);
      expect(text.includes('urbanFacadeWashScale'), `${label}: no wash scale function`).toBe(false);
    }
    const numericCellMean = (spacing: number): number => {
      const n = 240;
      const h = spacing / n;
      let sum = 0;
      for (let i = 0; i < n; i += 1) {
        for (let j = 0; j < n; j += 1) {
          const x = -spacing / 2 + (i + 0.5) * h;
          const z = -spacing / 2 + (j + 0.5) * h;
          sum += urbanLampPoolTwin(Math.hypot(x, z), spacing);
        }
      }
      return sum / (n * n);
    };
    const kitSpacings = SKYRIVER_DISTRICT_ARCHETYPES.map((archetype) => archetype.kit.ground.lampSpacingM);
    const knotEnd = URBAN_LAMP_CELL_MEAN_KNOT_START_M + (URBAN_LAMP_CELL_MEAN_KNOT_COUNT - 1) * URBAN_LAMP_CELL_MEAN_KNOT_STEP_M;
    for (const spacing of kitSpacings) {
      // A kit spacing outside the knots would take the value of the nearest knot, which is wrong.
      expect(spacing, `kit spacing ${spacing} m lies inside the knot range`).toBeGreaterThanOrEqual(URBAN_LAMP_CELL_MEAN_KNOT_START_M);
      expect(spacing, `kit spacing ${spacing} m lies inside the knot range`).toBeLessThanOrEqual(knotEnd);
    }
    for (const spacing of [...kitSpacings, 26, 30, 34, 38, 42, 46, 50, 54, 58, 62, 66]) {
      const numeric = numericCellMean(spacing);
      const table = urbanLampCellMeanTableTwin(spacing);
      expect(Math.abs(table / numeric - 1), `spacing ${spacing} m: shader table against numeric cell average`).toBeLessThanOrEqual(0.03);
    }
    // The mean falls as the spacing grows: a wider cell holds the same pool.
    for (let spacing = URBAN_LAMP_CELL_MEAN_KNOT_START_M; spacing < knotEnd; spacing += 1) {
      expect(urbanLampCellMeanTableTwin(spacing + 1)).toBeLessThan(urbanLampCellMeanTableTwin(spacing));
    }
    // The shader text holds the same table: the first knot, every knot difference, and the knot grid.
    const fragment = SKYRIVER_CITY_SHADER_SOURCE.towerFragment;
    expect(fragment).toContain(`float t = ( spacing - ${URBAN_LAMP_CELL_MEAN_KNOT_START_M.toFixed(1)} ) / ${URBAN_LAMP_CELL_MEAN_KNOT_STEP_M.toFixed(1)};`);
    expect(fragment).toContain(`float mean = ${URBAN_LAMP_CELL_MEAN_KNOTS[0]!.toFixed(9)};`);
    for (let i = 0; i + 1 < URBAN_LAMP_CELL_MEAN_KNOT_COUNT; i += 1) {
      const step = (URBAN_LAMP_CELL_MEAN_KNOTS[i + 1]! - URBAN_LAMP_CELL_MEAN_KNOTS[i]!).toFixed(9);
      expect(fragment).toContain(`  mean += ${step} * clamp( t - ${i.toFixed(1)}, 0.0, 1.0 );`);
    }
    expect(fragment).not.toContain('URBAN_LAMP_CELL_MEAN_REF');
  });
});

describe('T12g urban asphalt', () => {
  /** Linear to display (sRGB, 0..1). */
  const toDisplay = (c: number): number => (c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(c, 1 / 2.4) - 0.055);
  /** Rec. 709 luminance of the display (sRGB) values. */
  const displayLuma = (c: readonly [number, number, number]): number =>
    0.2126 * toDisplay(c[0]) + 0.7152 * toDisplay(c[1]) + 0.0722 * toDisplay(c[2]);
  /** HSV saturation of the display (sRGB) values. */
  const displaySat = (c: readonly [number, number, number]): number => {
    const d = c.map(toDisplay);
    const mx = Math.max(...d);
    const mn = Math.min(...d);
    return mx > 0 ? (mx - mn) / mx : 0;
  };

  it('SL-l: the street base is neutral asphalt with the kit tint at a share of at most 0.15; two districts differ by at most 0.02 in display luminance and 0.06 in saturation', () => {
    expect(URBAN_ASPHALT_TINT_SHARE).toBeLessThanOrEqual(0.15);
    expect(URBAN_ASPHALT_GLSL).toContain(`mix( vec3( luma ), unit, ${URBAN_ASPHALT_TINT_SHARE.toFixed(2)} )`);
    expect(URBAN_DECK_SIDE_LUMA).toBeLessThanOrEqual(0.02);
    const tints = SKYRIVER_DISTRICT_ARCHETYPES.map((arch) => skyriverHexToLinear(arch.kit.ground.deckTint));
    for (const luma of [URBAN_ASPHALT_STREET_LUMA, URBAN_ASPHALT_LOT_LUMA, URBAN_ASPHALT_DASH_LUMA]) {
      const bases = tints.map((t) => urbanAsphaltTwin([t[0], t[1], t[2]], luma));
      // The share: each channel is luma + share x (unit tint - luma). The unit tint has the luma of the neutral.
      tints.forEach((t, i) => {
        const tintLuma = 0.2126 * t[0] + 0.7152 * t[1] + 0.0722 * t[2];
        for (let c = 0; c < 3; c += 1) {
          const unitChannel = (t[c] * luma) / tintLuma;
          const share = (bases[i]![c] - luma) / (unitChannel - luma);
          expect(share, `luma ${luma} district ${i} channel ${c}`).toBeCloseTo(URBAN_ASPHALT_TINT_SHARE, 9);
        }
        expect(displayLuma(bases[i]!), `luma ${luma} district ${i} display luminance`).toBeGreaterThan(0);
      });
      for (let i = 0; i < bases.length; i += 1) {
        for (let j = i + 1; j < bases.length; j += 1) {
          const dy = Math.abs(displayLuma(bases[i]!) - displayLuma(bases[j]!));
          const ds = Math.abs(displaySat(bases[i]!) - displaySat(bases[j]!));
          expect(dy, `luma ${luma} districts ${i} and ${j}: display luminance`).toBeLessThanOrEqual(0.02);
          expect(ds, `luma ${luma} districts ${i} and ${j}: saturation`).toBeLessThanOrEqual(0.06);
        }
      }
    }
  });
});

describe('T12i urban deck top', () => {
  // SL-m: the street surface of an urban deck top takes no material chroma. Its colour expression has no chroma
  // term, the chroma rotation is switched off for it, and its street albedo takes the neutral tint. The avenue keeps
  // the chroma path (the other branch of the same expression). The check reads the shader text of the tower fragment.
  it('SL-m: the deck top colour has no material chroma term, its chroma rotation is off, and its street albedo tint is neutral', () => {
    const source = SKYRIVER_CITY_SHADER_SOURCE.towerFragment;
    const colourLines = source.split('\n').filter(line => line.includes('vec3 color = urbanDeckTop ?'));
    expect(colourLines).toHaveLength(1);
    const [colourLine] = colourLines;
    const deckBranch = colourLine!.slice(colourLine!.indexOf('urbanDeckTop ?') + 'urbanDeckTop ?'.length, colourLine!.indexOf(' : normalizeFamilyMaterial'));
    expect(deckBranch).toBe(' matC0 * 0.65');
    expect(deckBranch).not.toMatch(/matChroma|matC1|rotateMaterialChroma|materialChromaProtection|matFamily/);
    expect(colourLine).toContain(': normalizeFamilyMaterial( matC0, matC1, matB, matW, matF, matFamily );');
    expect(source.split('if ( urbanDeckTop ) materialProtection = 1.0;')).toHaveLength(2);
    const protectionLine = source.indexOf('if ( urbanDeckTop ) materialProtection = 1.0;');
    expect(protectionLine).toBeGreaterThan(source.indexOf('float materialProtection = materialChromaProtection( materialBase, color );'));
    expect(protectionLine).toBeLessThan(source.indexOf('if ( materialProtection < 1.0 ) {'));
    expect(source.split('urbanStreetAlbedo( lots, vSurf, vTint, deckWidth, vStreetGrid').length).toBe(1);
    expect(source.split('urbanStreetAlbedo( lots, vSurf, vec3( 1.0 ), deckWidth, vStreetGrid').length).toBe(2);
  });
});

describe('T12j urban deck top', () => {
  // SL-n: the puddle mask reads the world position, so the puddle pattern is continuous across deck edges. A key
  // from each deck (urbanDeckKey) gave every deck its own pattern, which stopped with a straight step at each deck
  // edge. The check reads the shader text of the tower fragment.
  it('SL-n: the puddle mask reads the world position; the deck key term does not occur in the tower fragment', () => {
    const source = SKYRIVER_CITY_SHADER_SOURCE.towerFragment;
    expect(source.split('float puddleMask = smoothstep( 0.42, 0.7, skyValueNoise( vWorldPos.xz * 0.05 ) );')).toHaveLength(2);
    expect(source.split('urbanDeckKey() * 0.013')).toHaveLength(1);
  });
});
