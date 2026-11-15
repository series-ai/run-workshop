/**
 * @file streetGlow.test.ts — the street glow data (SG-a .. SG-d): one box per ground deck, the lamp colour,
 * the lit-street weight, and the path integral (its TypeScript twin against the analytic values, and the
 * key expressions of the GLSL). No mocks: the real urban grid of seed 424242.
 */
import { describe, expect, it } from 'vitest';
import { SKYRIVER_URBAN_DISTRICT_ID_BASE } from '../src/render/districts';
import { SKYRIVER_RENDER_DISTRICT_STREET_LAMP_RGB } from '../src/render/windowPalette';
import {
  STREET_GLOW_GAIN,
  STREET_GLOW_HEIGHT_M,
  STREET_GLOW_KEY_EXPRESSIONS,
  STREET_GLOW_PATH_GLSL,
  deriveStreetGlowBoxes,
  streetGlowBounds,
  streetGlowPathIntegral,
  streetGlowWeight,
  type StreetGlowBounds,
  type StreetGlowVec3,
} from '../src/render/streetGlowData';
import { airHueDegrees } from '../src/world/districtAir';
import { URBAN_GRID_HALF_EXTENT_M, deriveCityUrbanGrid, readUrbanGroundDeck } from '../src/world/urbanGrid';

const SEED = 424242;

/** A box of unit-free test geometry: centre (cx, cz), half widths, deck top baseY. */
function testBounds(cx: number, baseY: number, cz: number, hx: number, hz: number): StreetGlowBounds {
  return { minX: cx - hx, minY: baseY, minZ: cz - hz, maxX: cx + hx, maxY: baseY + STREET_GLOW_HEIGHT_M, maxZ: cz + hz };
}

function unit(v: StreetGlowVec3): StreetGlowVec3 {
  const n = Math.hypot(v.x, v.y, v.z);
  return { x: v.x / n, y: v.y / n, z: v.z / n };
}

describe('street glow data', () => {
  const boxes = deriveStreetGlowBoxes(SEED);
  const grid = deriveCityUrbanGrid(SEED);

  it('SG-a: one glow box per ground deck of seed 424242, on the deck footprint, 110 m high above the deck top', () => {
    // The planner's count of 506 does not match the grid: the grid holds one deck per entry of deckCount.
    expect(boxes.length).toBe(grid.deckCount);
    expect(boxes.length).toBeGreaterThan(0);
    for (const box of boxes) {
      const deck = readUrbanGroundDeck(grid, box.deckIndex);
      expect(box.centreX).toBe(deck.cx);
      expect(box.centreZ).toBe(deck.cz);
      expect(box.halfWidthX * 2).toBeCloseTo(deck.width, 9);
      expect(box.halfDepthZ * 2).toBeCloseTo(deck.depth, 9);
      expect(box.baseY).toBe(deck.deckY);
      const b = streetGlowBounds(box);
      expect(b.maxY - b.minY).toBe(110);
      expect(STREET_GLOW_HEIGHT_M).toBe(110);
    }
  });

  it('SG-b: the colour of each box is the lamp colour of its district (hue within 3 degrees of the lamp table entry)', () => {
    for (const box of boxes) {
      const table = SKYRIVER_RENDER_DISTRICT_STREET_LAMP_RGB[SKYRIVER_URBAN_DISTRICT_ID_BASE + box.districtIndex];
      expect(table, `lamp entry of archetype ${box.districtIndex}`).toBeDefined();
      expect(box.colour).toEqual([table![0], table![1], table![2]]);
      const gap = Math.abs(((airHueDegrees(box.colour) - airHueDegrees([table![0], table![1], table![2]]) + 180) % 360) - 180);
      expect(gap).toBeLessThanOrEqual(3);
    }
  });

  it('SG-c: the weight is between 0 and 1, is 1 for a deck with 9 or more lots and a 40 m lamp spacing, and is below 0.3 for a rim deck with one lot', () => {
    for (const box of boxes) {
      expect(box.weight).toBeGreaterThanOrEqual(0);
      expect(box.weight).toBeLessThanOrEqual(1);
    }
    const peak = Math.max(...boxes.map((b) => b.weight));
    expect(peak).toBe(1);
    // The rim: decks outside the urban extent. Each has one lot per side in this grid.
    const rim = boxes.filter((b) => Math.abs(b.centreX) > URBAN_GRID_HALF_EXTENT_M || Math.abs(b.centreZ) > URBAN_GRID_HALF_EXTENT_M);
    expect(rim.length).toBeGreaterThan(0);
    const oneLotRim = rim.filter((b) => readUrbanGroundDeck(grid, b.deckIndex).streetGrid.lotsPerSide === 1);
    expect(oneLotRim.length).toBeGreaterThan(0);
    for (const box of oneLotRim) expect(box.weight, `rim deck ${box.deckIndex}`).toBeLessThan(0.3);
    // A deck with lots is brighter than the rim decks on average.
    const withLots = boxes.filter((b) => readUrbanGroundDeck(grid, b.deckIndex).streetGrid.lotsPerSide >= 3);
    const meanLots = withLots.reduce((s, b) => s + b.weight, 0) / withLots.length;
    const meanRim = oneLotRim.reduce((s, b) => s + b.weight, 0) / oneLotRim.length;
    expect(meanLots).toBeGreaterThan(meanRim);
    expect(streetGlowWeight({ lotsPerSide: 3, alleyWidthM: 10, streetWidthM: 20, lampSpacingM: 40 })).toBe(1);
    expect(streetGlowWeight({ lotsPerSide: 1, alleyWidthM: 10, streetWidthM: 20, lampSpacingM: 28 })).toBeLessThan(0.3);
    expect(() => streetGlowWeight({ lotsPerSide: 2, alleyWidthM: 10, streetWidthM: 20, lampSpacingM: 0 })).toThrow('STREET_GLOW_LAMP_SPACING_RANGE');
  });

  it('SG-d: the path integral twin gives 0 for a miss, the analytic value for a vertical ray and a horizontal ray at the deck height (1 %), is never negative, is continuous from outside to inside (5 % of the peak), and the GLSL has its key expressions', () => {
    const cx = 100;
    const cz = -50;
    const baseY = 22;
    const hx = 160;
    const hz = 120;
    const b = testBounds(cx, baseY, cz, hx, hz);
    const far = 1e9;
    // Miss: a horizontal ray in the x direction, 1 km to the side of the box.
    expect(streetGlowPathIntegral({ x: -5000, y: baseY + 40, z: cz + 900 }, { x: 1, y: 0, z: 0 }, b, far)).toBe(0);
    // Vertical ray from far above, straight down through the centre: rho runs from 0 at the top to 1 at the deck.
    const vertical = streetGlowPathIntegral({ x: cx, y: 1000, z: cz }, { x: 0, y: -1, z: 0 }, b, far);
    const analyticVertical = STREET_GLOW_HEIGHT_M / 2;
    expect(Math.abs(vertical - analyticVertical) / analyticVertical).toBeLessThanOrEqual(0.01);
    // Horizontal ray at the deck height, through the centre: rho is 1, the path is the full chord.
    const horizontal = streetGlowPathIntegral({ x: cx - 2000, y: baseY, z: cz }, { x: 1, y: 0, z: 0 }, b, far);
    const analyticHorizontal = 2 * hx;
    expect(Math.abs(horizontal - analyticHorizontal) / analyticHorizontal).toBeLessThanOrEqual(0.01);
    // The scene cap: a cap at the middle of the chord gives half the chord.
    // The chord runs from x = cx - hx (t = 2000 - hx) to x = cx + hx (t = 2000 + hx). The cap at t = 2000 is its middle.
    const capped = streetGlowPathIntegral({ x: cx - 2000, y: baseY, z: cz }, { x: 1, y: 0, z: 0 }, b, 2000);
    expect(Math.abs(capped - hx) / hx).toBeLessThanOrEqual(0.01);
    // A cap in front of the box gives 0.
    expect(streetGlowPathIntegral({ x: cx - 2000, y: baseY, z: cz }, { x: 1, y: 0, z: 0 }, b, 1000)).toBe(0);
    // Never negative, over 2,000 pseudo-random rays (a fixed sequence, no Math.random).
    let seed = 7;
    const next = (): number => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed / 2147483648;
    };
    for (let i = 0; i < 2000; i += 1) {
      const origin = { x: cx + (next() - 0.5) * 2000, y: baseY + next() * 400 - 100, z: cz + (next() - 0.5) * 2000 };
      const dir = unit({ x: next() - 0.5, y: next() - 0.5, z: next() - 0.5 });
      const value = streetGlowPathIntegral(origin, dir, b, next() < 0.5 ? far : next() * 3000);
      expect(Number.isFinite(value)).toBe(true);
      expect(value).toBeGreaterThanOrEqual(0);
    }
    // Continuity: a camera moves along the ray direction, from 300 m outside the box to 300 m beyond its far face,
    // 200 samples. The ray direction is +x at the deck height; the peak is the full chord.
    const samples = 200;
    const from = cx - hx - 300;
    const to = cx + hx + 300;
    const values: number[] = [];
    for (let i = 0; i <= samples; i += 1) {
      const x = from + ((to - from) * i) / samples;
      values.push(streetGlowPathIntegral({ x, y: baseY, z: cz }, { x: 1, y: 0, z: 0 }, b, far));
    }
    const peak = Math.max(...values);
    expect(peak).toBeGreaterThan(0);
    for (let i = 1; i < values.length; i += 1) {
      expect(Math.abs(values[i]! - values[i - 1]!) / peak).toBeLessThanOrEqual(0.05);
    }
    // The GLSL carries the same statements.
    for (const expression of STREET_GLOW_KEY_EXPRESSIONS) {
      expect(STREET_GLOW_PATH_GLSL, `GLSL key expression: ${expression}`).toContain(expression);
    }
    expect(STREET_GLOW_PATH_GLSL).toContain('float streetGlowPathIntegral( vec3 origin, vec3 dir, vec3 boxMin, vec3 boxMax, float tCap ) {');
    expect(STREET_GLOW_GAIN).toBeGreaterThan(0);
  });
});
