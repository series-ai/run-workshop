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
  streetGlowEdgeFade,
  streetGlowPathIntegral,
  streetGlowWeight,
  type StreetGlowBounds,
  type StreetGlowSides,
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

  it('SG-d: the path integral twin: 0 for a miss; the analytic values for a vertical ray (h^2 profile, H/3) and a horizontal ray at the deck height; a cap in front gives 0; never negative; continuous across a shared side (5 % of the peak); the outer edge fades to 0 over 80 m; the GLSL has its key expressions', () => {
    const cx = 100;
    const cz = -50;
    const baseY = 22;
    const hx = 160;
    const hz = 120;
    const b = testBounds(cx, baseY, cz, hx, hz);
    const far = 1e9;
    const NONE: StreetGlowSides = { posX: false, negX: false, posZ: false, negZ: false };
    const ALL: StreetGlowSides = { posX: true, negX: true, posZ: true, negZ: true };
    // Miss: a horizontal ray in the x direction, 1 km to the side of the box.
    expect(streetGlowPathIntegral({ x: -5000, y: baseY + 40, z: cz + 900 }, { x: 1, y: 0, z: 0 }, b, ALL, far)).toBe(0);
    // Vertical ray from far above, straight down through the centre. The density is (1 - h / H)^2 with no edge
    // fade, so the integral is H / 3.
    const vertical = streetGlowPathIntegral({ x: cx, y: 1000, z: cz }, { x: 0, y: -1, z: 0 }, b, NONE, far);
    const analyticVertical = STREET_GLOW_HEIGHT_M / 3;
    expect(Math.abs(vertical - analyticVertical) / analyticVertical).toBeLessThanOrEqual(0.01);
    // Horizontal ray at the deck height, through the centre, no edge fade: the density is 1, the path is the full chord.
    const horizontal = streetGlowPathIntegral({ x: cx - 2000, y: baseY, z: cz }, { x: 1, y: 0, z: 0 }, b, NONE, far);
    const analyticHorizontal = 2 * hx;
    expect(Math.abs(horizontal - analyticHorizontal) / analyticHorizontal).toBeLessThanOrEqual(0.01);
    // The scene cap: a cap at the middle of the chord gives half the chord.
    // The chord runs from x = cx - hx (t = 2000 - hx) to x = cx + hx (t = 2000 + hx). The cap at t = 2000 is its middle.
    const capped = streetGlowPathIntegral({ x: cx - 2000, y: baseY, z: cz }, { x: 1, y: 0, z: 0 }, b, NONE, 2000);
    expect(Math.abs(capped - hx) / hx).toBeLessThanOrEqual(0.01);
    // A cap in front of the box gives 0.
    expect(streetGlowPathIntegral({ x: cx - 2000, y: baseY, z: cz }, { x: 1, y: 0, z: 0 }, b, NONE, 1000)).toBe(0);
    // The top: the density is zero at the top with zero slope, so a ray just under the top gives a value of order
    // (depth below the top)^2, far below a ray at the deck height.
    const nearTop = streetGlowPathIntegral({ x: cx - 2000, y: baseY + STREET_GLOW_HEIGHT_M - 1, z: cz }, { x: 1, y: 0, z: 0 }, b, NONE, far);
    expect(nearTop / horizontal).toBeLessThan(0.001);
    // Never negative, over 2,000 pseudo-random rays (a fixed sequence, no Math.random).
    let seed = 7;
    const next = (): number => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed / 2147483648;
    };
    for (let i = 0; i < 2000; i += 1) {
      const origin = { x: cx + (next() - 0.5) * 2000, y: baseY + next() * 400 - 100, z: cz + (next() - 0.5) * 2000 };
      const dir = unit({ x: next() - 0.5, y: next() - 0.5, z: next() - 0.5 });
      const value = streetGlowPathIntegral(origin, dir, b, ALL, next() < 0.5 ? far : next() * 3000);
      expect(Number.isFinite(value)).toBe(true);
      expect(value).toBeGreaterThanOrEqual(0);
    }
    // Outer edge: a ray along +x at the deck height through the box, with the two x sides outer. The integral
    // equals the integral of the two x fades along the chord, and it is zero at the outer face.
    const xSides: StreetGlowSides = { ...NONE, posX: true, negX: true };
    const atFace = { x: cx + hx, y: baseY, z: cz };
    const inside80 = { x: cx + hx - 80, y: baseY, z: cz };
    expect(streetGlowEdgeFade(atFace, b, xSides)).toBe(0);
    expect(streetGlowEdgeFade(inside80, b, xSides)).toBe(1);
    expect(streetGlowEdgeFade({ x: cx, y: baseY, z: cz }, b, NONE)).toBe(1);
    let exactEdge = 0;
    const fine = 20000;
    for (let i = 0; i < fine; i += 1) {
      const x = cx - hx + ((i + 0.5) * 2 * hx) / fine;
      const sm = (d: number): number => {
        const t = Math.min(Math.max(d / 80, 0), 1);
        return t * t * (3 - 2 * t);
      };
      exactEdge += sm(cx + hx - x) * sm(x - (cx - hx));
    }
    exactEdge *= (2 * hx) / fine;
    const fadedChord = streetGlowPathIntegral({ x: cx - 2000, y: baseY, z: cz }, { x: 1, y: 0, z: 0 }, b, { ...NONE, posX: true, negX: true }, far);
    expect(Math.abs(fadedChord - exactEdge) / exactEdge).toBeLessThanOrEqual(0.05);
    // Two boxes side by side, 2 m apart (the urban deck inset), with the same colour and weight. Their shared sides
    // are not outer. A camera moves along +x at the deck height; the level is the sum of both boxes. No step above
    // 5 % of the peak.
    const left = testBounds(0, baseY, cz, 160, hz);
    const right = testBounds(322, baseY, cz, 160, hz);
    const levelAt = (x: number): number => {
      const origin = { x, y: baseY, z: cz };
      const dir = { x: 1, y: 0, z: 0 };
      return (
        streetGlowPathIntegral(origin, dir, left, { ...NONE, negX: true, posZ: true, negZ: true }, far)
        + streetGlowPathIntegral(origin, dir, right, { ...NONE, posX: true, posZ: true, negZ: true }, far)
      );
    };
    const pair: number[] = [];
    for (let i = 0; i <= 400; i += 1) pair.push(levelAt(-500 + (i * 1100) / 400));
    const pairPeak = Math.max(...pair);
    expect(pairPeak).toBeGreaterThan(0);
    for (let i = 1; i < pair.length; i += 1) {
      expect(Math.abs(pair[i]! - pair[i - 1]!) / pairPeak).toBeLessThanOrEqual(0.05);
    }
    // The derived boxes: each box side that meets a neighbour is not outer, and the outer sides of a box are the
    // sides with no neighbour across them. A side is shared when the other box stands within the neighbour gap.
    const sharedPairs = boxes.filter((box) => !box.outerSides.posX).length;
    expect(sharedPairs).toBeGreaterThan(0);
    const anyOuter = (box: (typeof boxes)[number]): boolean => box.outerSides.posX || box.outerSides.negX || box.outerSides.posZ || box.outerSides.negZ;
    expect(boxes.some(anyOuter)).toBe(true);
    expect(boxes.some((box) => !anyOuter(box))).toBe(true);
    // The GLSL carries the same statements.
    for (const expression of STREET_GLOW_KEY_EXPRESSIONS) {
      expect(STREET_GLOW_PATH_GLSL, `GLSL key expression: ${expression}`).toContain(expression);
    }
    expect(STREET_GLOW_PATH_GLSL).toContain('float streetGlowPathIntegral( vec3 origin, vec3 dir, vec3 boxMin, vec3 boxMax, vec4 outer, float tCap ) {');
    expect(STREET_GLOW_GAIN).toBeGreaterThan(0);
  });
});
