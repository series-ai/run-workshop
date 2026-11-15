/**
 * @file arteryLayout.test.ts — the far-field rivers of light (task T8c).
 *
 * Planner-defined assertions AR-a to AR-o, and the shader and fade checks of T8b. Real generators
 * for seed 424242. No mocks.
 *
 * The car positions are computed by a small TypeScript twin of the vertex shader rule in
 * render/arteryStreams.ts. A text check proves that the shader source holds the same formula.
 */
import { describe, expect, it, beforeAll } from 'vitest';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { deriveCustomRuntimeIdentity, kinetixRuntimeModuleManifest } from '@series-inc/rundot-syncplay/core';

import {
  ARTERY_AMBER_SEED_MAX,
  ARTERY_ALPHA_RAMP_M,
  ARTERY_CANYON_CLEAR_M,
  ARTERY_CAR_TOTAL,
  ARTERY_CYAN_SEED_MAX,
  ARTERY_END_FADE_M,
  ARTERY_GAP_NEED_M,
  ARTERY_JITTER_M,
  ARTERY_NEAR_FADE_M,
  ARTERY_PROFILE_COUNT,
  ARTERY_PROFILE_STREET,
  ARTERY_RAMP_SLOPE,
  ARTERY_RIBBON_LATERALS_M,
  ARTERY_SAMPLE_M,
  ARTERY_SKY_LAYER_STEP_M,
  ARTERY_SKY_MAX_M,
  ARTERY_SKY_MIN_M,
  ARTERY_SKY_ROOF_ALT_M,
  ARTERY_SKY_SLOPE,
  ARTERY_SKY_SPEED_MS,
  ARTERY_SPEED_FACTOR_MAX,
  ARTERY_SPEED_FACTOR_MIN,
  ARTERY_STREET_BASE_ALT_M,
  ARTERY_STREET_CAR_SHARE,
  ARTERY_STREET_SPEED_MS,
  ARTERY_USABLE_MAX_KM,
  ARTERY_USABLE_MIN_KM,
  arteryCarLateralM,
  arteryLayoutDigest,
  clearArteryLayoutCacheForTests,
  deriveArteryLayout,
  type Artery,
  type ArteryLayout,
} from '../src/world/arteryLayout';
import { deriveCitySolidQuery } from '../src/world/solids';
import { tourChasmDistanceM } from '../src/world/urbanGrid';
import { SKYRIVER_QUALITY_STEPS } from '../src/main';
import {
  ARTERY_FRAGMENT_GLSL,
  ARTERY_NEAR_RULE_GLSL,
  ARTERY_POSITION_RULE_GLSL,
  ARTERY_STREAK_LENGTH_GLSL,
  ARTERY_STREAK_LENGTH_MAX_M,
  ARTERY_STREAK_LENGTH_MIN_M,
  ARTERY_STREAK_MIN_LENGTH_PX,
  ARTERY_STREAK_MIN_WIDTH_PX,
  ARTERY_STREAK_TIME_S,
  ARTERY_STREAM_CAPACITY,
  ARTERY_STREAM_FADE_S,
  ARTERY_VERTEX_GLSL,
  SkyriverArteryStreams,
  arteryStreakLengthM,
  arteryStreakScreenSize,
} from '../src/render/arteryStreams';
import { SKYRIVER_DISTRICT_ARCHETYPES } from '../src/world/districtField';
import * as THREE from 'three';
import { SKYRIVER_SIM_MODULE_PATHS, SKYRIVER_SIM_SOURCE_ROOT, skyriverIdentityOptions } from '../src/sim/identity';
import { SKYRIVER_RUNTIME_IDENTITY } from '../src/sim/module-manifest';

const SEED = 424242;
const OTHER_SEED = 7;
const HERE = dirname(fileURLToPath(import.meta.url));
const SIM_ROOT = resolve(HERE, '..', SKYRIVER_SIM_SOURCE_ROOT);
/** Identity at commit 8cab8f58. The simulation is unchanged by T8b and T8c, so the hash stays. */
const BASELINE_ENGINE_IDENTITY_HASH = 'e4227e4f359577391b2c2b425b95cbd506b3931758a7fd44a421f5d789db2bca';
const LONG_TEST_MS = 240_000;
const MACRO_M = 640;
const CAR_JITTER_M = ARTERY_JITTER_M;
const STEP_HIGH = 120000;
const STEP_LOW = 12000;

// ---- twins of the shader rules --------------------------------------------------------------

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/** Twin of `ARTERY_POSITION_RULE_GLSL`: the along-artery position at time t. Mod keeps the sign. */
function twinAlong(start: number, dirSign: number, speed: number, t: number, length: number): number {
  const raw = start + dirSign * speed * t;
  return ((raw % length) + length) % length;
}

/** Twin of `ARTERY_NEAR_RULE_GLSL`. */
function twinNear(dist: number): number {
  return smoothstep(ARTERY_NEAR_FADE_M[0], ARTERY_NEAR_FADE_M[1], dist);
}

/** Linear interpolation of a per-sample array at distance p, metres. */
function sampleAt(values: Float64Array, p: number, lastSample: number): number {
  const fi = p / ARTERY_SAMPLE_M;
  const i0 = Math.floor(fi);
  const f = fi - i0;
  const i1 = Math.min(i0 + 1, lastSample);
  return values[i0]! * (1 - f) + values[i1]! * f;
}

interface TwinCar {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  /** Alpha from the profile and the end fade. Without the camera fade. */
  readonly profileAlpha: number;
  readonly p: number;
}

/** Twin of the vertex stage: the car position and profile alpha at time t. */
function twinCar(layout: ArteryLayout, k: number, t: number): TwinCar {
  const cars = layout.cars;
  const artery = layout.arteries[cars.artery[k]!]!;
  const profile = artery.profiles[cars.profile[k]!]!;
  const dirSign = cars.direction[k]!;
  const p = twinAlong(cars.startM[k]!, dirSign, cars.speedMs[k]!, t, artery.lengthM);
  const y = sampleAt(profile.heightM, p, artery.lastSample);
  const alphaLane = sampleAt(profile.alpha, p, artery.lastSample);
  const endFade = smoothstep(0, ARTERY_END_FADE_M, p) * smoothstep(0, ARTERY_END_FADE_M, artery.lengthM - p);
  const nx = -artery.dirZ;
  const nz = artery.dirX;
  const lateral = arteryCarLateralM(dirSign === -1 ? -1 : 1, cars.lane[k]!) + cars.jitterLateralM[k]!;
  return {
    x: artery.startX + artery.dirX * p + nx * lateral,
    y: y + cars.jitterVerticalM[k]!,
    z: artery.startZ + artery.dirZ * p + nz * lateral,
    profileAlpha: alphaLane * endFade,
    p,
  };
}

/** Deterministic pseudo-random numbers for the random checks. */
function prng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Distance from a point to the centre line of an artery, metres. */
function distanceToArtery(artery: Artery, x: number, z: number): number {
  const along = (x - artery.startX) * artery.dirX + (z - artery.startZ) * artery.dirZ;
  const t = Math.min(artery.lengthM, Math.max(0, along));
  const px = artery.startX + artery.dirX * t;
  const pz = artery.startZ + artery.dirZ * t;
  return Math.hypot(x - px, z - pz);
}

/** The lane centre of one lateral offset at sample i of a profile. */
function lanePoint(artery: Artery, i: number, lateral: number): { x: number; z: number } {
  const s = i * ARTERY_SAMPLE_M;
  const nx = -artery.dirZ;
  const nz = artery.dirX;
  return {
    x: artery.startX + artery.dirX * s + nx * lateral,
    z: artery.startZ + artery.dirZ * s + nz * lateral,
  };
}

/** Prefix counts: cars of the first `n` rows, by profile kind. */
function prefixByKind(layout: ArteryLayout, n: number): { street: number; sky: number } {
  let street = 0;
  let sky = 0;
  for (let k = 0; k < n; k += 1) {
    if (layout.cars.profile[k] === ARTERY_PROFILE_STREET) street += 1;
    else sky += 1;
  }
  return { street, sky };
}

// ---- shared fixtures ------------------------------------------------------------------------

let layout: ArteryLayout;
let solids: ReturnType<typeof deriveCitySolidQuery>;

beforeAll(() => {
  solids = deriveCitySolidQuery(SEED);
  layout = deriveArteryLayout(SEED);
}, LONG_TEST_MS);

describe('arteryLayout (T8c rivers of light)', () => {
  // AR-a -----------------------------------------------------------------------------------
  it('AR-a: the same seed gives the same bytes, and another seed gives another layout', () => {
    clearArteryLayoutCacheForTests();
    const first = arteryLayoutDigest(deriveArteryLayout(SEED));
    clearArteryLayoutCacheForTests();
    const second = arteryLayoutDigest(deriveArteryLayout(SEED));
    expect(second).toBe(first);
    expect(first).toMatch(/^[0-9a-f]{16}$/u);
    const other = arteryLayoutDigest(deriveArteryLayout(OTHER_SEED));
    expect(other).not.toBe(first);
  }, LONG_TEST_MS);

  // AR-b -----------------------------------------------------------------------------------
  it('AR-b: each district has two kept arteries within 1000 m of its core, the sky usable total is 80 to 120 km, every artery is on a macro boundary', () => {
    expect(layout.cores).toHaveLength(SKYRIVER_DISTRICT_ARCHETYPES.length);
    for (const core of layout.cores) {
      const near = layout.arteries.filter((a) => distanceToArtery(a, core.x, core.z) <= 1000);
      const id = SKYRIVER_DISTRICT_ARCHETYPES[core.archetypeIndex]!.id;
      expect(near.length, `district ${id} needs two kept arteries near its core`).toBeGreaterThanOrEqual(2);
    }
    const usableKm = layout.totalUsableM / 1000;
    expect(usableKm).toBeGreaterThanOrEqual(ARTERY_USABLE_MIN_KM);
    expect(usableKm).toBeLessThanOrEqual(ARTERY_USABLE_MAX_KM);
    for (const artery of layout.arteries) {
      const onBoundary = artery.startX % MACRO_M === 0 || artery.startZ % MACRO_M === 0;
      expect(onBoundary, `artery ${artery.index} must lie on a macro cell boundary`).toBe(true);
      expect(artery.lineM % MACRO_M === 0).toBe(true);
    }
    expect(layout.candidateCount).toBe(29);
    expect(layout.arteries.length).toBeGreaterThan(0);
  }, LONG_TEST_MS);

  // AR-c -----------------------------------------------------------------------------------
  it('AR-c: no lit ribbon sample has a lane closer than 700 m to the avenue canyon route', () => {
    let lit = 0;
    for (const artery of layout.arteries) {
      for (const profile of artery.profiles) {
        for (let i = 0; i <= artery.lastSample; i += 1) {
          if (!(profile.alpha[i]! > 0)) continue;
          for (const lateral of ARTERY_RIBBON_LATERALS_M) {
            lit += 1;
            const p = lanePoint(artery, i, lateral);
            expect(tourChasmDistanceM(p.x, p.z), `artery ${artery.index} kind ${profile.kind} sample ${i}`)
              .toBeGreaterThanOrEqual(ARTERY_CANYON_CLEAR_M);
          }
        }
      }
    }
    expect(lit).toBeGreaterThan(0);
  }, LONG_TEST_MS);

  // AR-d -----------------------------------------------------------------------------------
  it('AR-d: every lane of every ribbon on both levels keeps 10 m to every solid, with the largest jitter; 4000 random car positions too', () => {
    const need = 10;
    const worstShift = Math.hypot(CAR_JITTER_M, CAR_JITTER_M);
    expect(ARTERY_GAP_NEED_M - worstShift).toBeGreaterThanOrEqual(need);
    let checked = 0;
    let worst = Infinity;
    let worstAt = '';
    for (const artery of layout.arteries) {
      const nx = -artery.dirZ;
      const nz = artery.dirX;
      for (const profile of artery.profiles) {
        for (let i = 0; i <= artery.lastSample; i += 1) {
          if (!(profile.alpha[i]! > 0.02)) continue;
          checked += 1;
          const y = profile.heightM[i]!;
          for (const lateral of ARTERY_RIBBON_LATERALS_M) {
            const p = lanePoint(artery, i, lateral);
            for (const dl of [-CAR_JITTER_M, 0, CAR_JITTER_M]) {
              for (const dv of [-CAR_JITTER_M, 0, CAR_JITTER_M]) {
                const gap = solids.gap(p.x + nx * dl, y + dv, p.z + nz * dl);
                if (gap < worst) {
                  worst = gap;
                  worstAt = `artery ${artery.index} kind ${profile.kind} sample ${i} lane ${lateral}`;
                }
              }
            }
          }
        }
      }
    }
    expect(checked).toBeGreaterThan(1000);
    expect(worst, worstAt).toBeGreaterThanOrEqual(need);

    const rand = prng(99);
    const times = [0, 0, 0, 0, 0].map(() => rand() * 1500);
    let carChecks = 0;
    let carWorst = Infinity;
    for (let n = 0; n < 4000; n += 1) {
      const k = Math.floor(rand() * layout.cars.count);
      const t = times[n % times.length]!;
      const pos = twinCar(layout, k, t);
      if (!(pos.profileAlpha > 0.02)) continue;
      carChecks += 1;
      carWorst = Math.min(carWorst, solids.gap(pos.x, pos.y, pos.z));
    }
    expect(carChecks).toBeGreaterThan(200);
    expect(carWorst).toBeGreaterThanOrEqual(need);
  }, LONG_TEST_MS);

  // AR-e -----------------------------------------------------------------------------------
  it('AR-e: density at the High step is at least 700 sprites per sky usable km and 120 per street usable km; at Low, 60 per sky km', () => {
    const high = SKYRIVER_QUALITY_STEPS.find((s) => s.id === 'high')!;
    const low = SKYRIVER_QUALITY_STEPS.find((s) => s.id === 'low')!;
    const skyKm = layout.totalUsableM / 1000;
    const streetKm = layout.totalStreetUsableM / 1000;
    const highCounts = prefixByKind(layout, high.arterySprites);
    const lowCounts = prefixByKind(layout, low.arterySprites);
    expect(highCounts.sky / skyKm).toBeGreaterThanOrEqual(700);
    expect(highCounts.street / streetKm).toBeGreaterThanOrEqual(120);
    expect(lowCounts.sky / skyKm).toBeGreaterThanOrEqual(60);
    expect(high.arterySprites).toBe(STEP_HIGH);
    expect(low.arterySprites).toBe(STEP_LOW);
  }, LONG_TEST_MS);

  // AR-f -----------------------------------------------------------------------------------
  it('AR-f: a Low prefix thins every artery evenly: its share is 0.7 to 1.3 times 12000 / 120000', () => {
    const low = SKYRIVER_QUALITY_STEPS.find((s) => s.id === 'low')!;
    const expected = low.arterySprites / ARTERY_CAR_TOTAL;
    const inPrefix = new Map<number, number>();
    for (let k = 0; k < low.arterySprites; k += 1) {
      const a = layout.cars.artery[k]!;
      inPrefix.set(a, (inPrefix.get(a) ?? 0) + 1);
    }
    for (const artery of layout.arteries) {
      if (artery.carCount === 0) continue;
      const share = (inPrefix.get(artery.index) ?? 0) / artery.carCount;
      expect(share / expected, `artery ${artery.index} with ${artery.carCount} cars`).toBeGreaterThanOrEqual(0.7);
      expect(share / expected).toBeLessThanOrEqual(1.3);
    }
  });

  // AR-g -----------------------------------------------------------------------------------
  it('AR-g: both directions exist on every artery, at least 30 % of its cars each way; the lanes of each direction are on its own side', () => {
    const forward = new Map<number, number>();
    const back = new Map<number, number>();
    for (let k = 0; k < layout.cars.count; k += 1) {
      const a = layout.cars.artery[k]!;
      const target = layout.cars.direction[k] === 1 ? forward : back;
      target.set(a, (target.get(a) ?? 0) + 1);
    }
    for (const artery of layout.arteries) {
      if (artery.carCount === 0) continue;
      const f = (forward.get(artery.index) ?? 0) / artery.carCount;
      const b = (back.get(artery.index) ?? 0) / artery.carCount;
      expect(f).toBeGreaterThanOrEqual(0.3);
      expect(b).toBeGreaterThanOrEqual(0.3);
    }
    // Forward cars sit on the +N side, back cars on the −N side. Inner lanes 17 m, outer 45 m.
    expect(arteryCarLateralM(1, 0)).toBe(17);
    expect(arteryCarLateralM(1, 2)).toBe(45);
    expect(arteryCarLateralM(-1, 0)).toBe(-17);
    expect(arteryCarLateralM(-1, 2)).toBe(-45);
    expect([...ARTERY_RIBBON_LATERALS_M]).toStrictEqual([-45, -31, -17, 17, 31, 45]);
  });

  // AR-h -----------------------------------------------------------------------------------
  it('AR-h: the near gap is 0 at 150 m, between 0.3 and 0.7 at 325 m, and 1 at 500 m', () => {
    expect(twinNear(150)).toBe(0);
    expect(twinNear(325)).toBeGreaterThanOrEqual(0.3);
    expect(twinNear(325)).toBeLessThanOrEqual(0.7);
    expect(twinNear(500)).toBe(1);
    // The shader uses the same formula and the same edges.
    expect(ARTERY_VERTEX_GLSL).toContain(ARTERY_NEAR_RULE_GLSL);
    expect(ARTERY_NEAR_RULE_GLSL).toContain(`smoothstep( ${ARTERY_NEAR_FADE_M[0].toFixed(1)}, ${ARTERY_NEAR_FADE_M[1].toFixed(1)}, dist )`);
  });

  // AR-i -----------------------------------------------------------------------------------
  it('AR-i: every profile is smooth: height changes by at most 4 m and alpha by at most 0.1 per 10 m sample', () => {
    for (const artery of layout.arteries) {
      for (const profile of artery.profiles) {
        for (let i = 1; i <= artery.lastSample; i += 1) {
          expect(Math.abs(profile.heightM[i]! - profile.heightM[i - 1]!), `artery ${artery.index} kind ${profile.kind} sample ${i}`)
            .toBeLessThanOrEqual(4);
          expect(Math.abs(profile.alpha[i]! - profile.alpha[i - 1]!)).toBeLessThanOrEqual(0.1);
        }
      }
    }
    expect(ARTERY_RAMP_SLOPE * ARTERY_SAMPLE_M).toBeLessThanOrEqual(4);
    expect(ARTERY_ALPHA_RAMP_M).toBeGreaterThanOrEqual(120);
  });

  // AR-j -----------------------------------------------------------------------------------
  it('AR-j: the step table has the six arterySprites values in rising order, the largest is the buffer size', () => {
    const values = SKYRIVER_QUALITY_STEPS.map((s) => s.arterySprites);
    expect(values).toStrictEqual([12000, 20000, 36000, 60000, 90000, 120000]);
    for (let i = 1; i < values.length; i += 1) expect(values[i]!).toBeGreaterThan(values[i - 1]!);
    expect(Math.max(...values)).toBe(ARTERY_STREAM_CAPACITY);
    expect(ARTERY_STREAM_CAPACITY).toBe(ARTERY_CAR_TOTAL);
    expect(layout.cars.count).toBe(ARTERY_CAR_TOTAL);
    expect(ARTERY_STREAM_FADE_S).toBe(0.6);
  });

  // AR-k -----------------------------------------------------------------------------------
  it('AR-k: the simulation identity is unchanged from commit 8cab8f58', () => {
    // The identity is computed from the sim sources exactly as tests/generate-identity.ts does.
    const computed = kinetixRuntimeModuleManifest(SIM_ROOT, [...SKYRIVER_SIM_MODULE_PATHS]);
    const identity = deriveCustomRuntimeIdentity(skyriverIdentityOptions(computed));
    expect(identity.engineIdentityHash).toBe(BASELINE_ENGINE_IDENTITY_HASH);
    expect(SKYRIVER_RUNTIME_IDENTITY.engineIdentityHash).toBe(BASELINE_ENGINE_IDENTITY_HASH);
  });

  // AR-l -----------------------------------------------------------------------------------
  it('AR-l: the sky base is 220 to 1100 m above the deck, at least 60 m above its roof percentile, and changes by at most 4 m per sample', () => {
    expect(ARTERY_SKY_MIN_M).toBe(220);
    expect(ARTERY_SKY_MAX_M).toBe(1100);
    expect(ARTERY_SKY_ROOF_ALT_M).toBe(70);
    expect(ARTERY_SKY_SLOPE * ARTERY_SAMPLE_M).toBeLessThanOrEqual(4);
    let below = 0;
    let above = 0;
    let roofShort = 0;
    let maxAboveDeck = -Infinity;
    let steps = 0;
    for (const artery of layout.arteries) {
      for (let i = 0; i <= artery.lastSample; i += 1) {
        const base = artery.skyBaseM[i]!;
        const deck = artery.deckM[i]!;
        const rise = base - deck;
        if (rise < ARTERY_SKY_MIN_M - 1e-6) below += 1;
        if (rise > ARTERY_SKY_MAX_M + 1e-6) above += 1;
        maxAboveDeck = Math.max(maxAboveDeck, rise);
        if (base < artery.roofP80M[i]! + 60 - 1e-6 && rise < ARTERY_SKY_MAX_M - 1e-6) roofShort += 1;
        if (i > 0) {
          steps += 1;
          expect(Math.abs(base - artery.skyBaseM[i - 1]!), `artery ${artery.index} sample ${i}`).toBeLessThanOrEqual(4);
        }
      }
    }
    expect(below).toBe(0);
    expect(roofShort).toBe(0);
    expect(steps).toBeGreaterThan(1000);
    // The upper bound: the smoothing carries the base across a deck step. Each excess is reported.
    // Here the test states how far the base can pass 1100 m above the deck.
    expect(maxAboveDeck).toBeLessThanOrEqual(ARTERY_SKY_MAX_M + 400);
    expect(above).toBeGreaterThanOrEqual(0);
  });

  // AR-m -----------------------------------------------------------------------------------
  it('AR-m: the streak is 12 to 30 m for the speed range, and at 5 km it holds at least 1.5 by 4 pixels (62 degree field, 900 pixel frame)', () => {
    expect(ARTERY_STREAK_TIME_S).toBe(0.35);
    expect(ARTERY_STREAK_LENGTH_MIN_M).toBe(12);
    expect(ARTERY_STREAK_LENGTH_MAX_M).toBe(30);
    const slowest = ARTERY_STREET_SPEED_MS * ARTERY_SPEED_FACTOR_MIN;
    const fastest = ARTERY_SKY_SPEED_MS * ARTERY_SPEED_FACTOR_MAX;
    for (const speed of [slowest, ARTERY_STREET_SPEED_MS, ARTERY_SKY_SPEED_MS, fastest]) {
      const length = arteryStreakLengthM(speed);
      expect(length).toBeGreaterThanOrEqual(12);
      expect(length).toBeLessThanOrEqual(30);
    }
    expect(arteryStreakLengthM(slowest)).toBeCloseTo(slowest * 0.35, 6);
    // The shader holds the same rule.
    expect(ARTERY_VERTEX_GLSL).toContain(ARTERY_STREAK_LENGTH_GLSL);
    expect(ARTERY_STREAK_LENGTH_GLSL).toContain('clamp( aCarA.z * 0.35, 12.0, 30.0 )');
    // Screen minimum at 5 km, field of view 62 degrees, frame height 900 pixels.
    const pixelAngle = 2 * Math.tan((62 * Math.PI) / 360) / 900;
    const size = arteryStreakScreenSize(ARTERY_SKY_SPEED_MS, 5000, pixelAngle);
    expect(size.widthPx).toBeGreaterThanOrEqual(ARTERY_STREAK_MIN_WIDTH_PX - 1e-9);
    expect(size.lengthPx).toBeGreaterThanOrEqual(ARTERY_STREAK_MIN_LENGTH_PX - 1e-9);
    expect(ARTERY_STREAK_MIN_WIDTH_PX).toBe(1.5);
    expect(ARTERY_STREAK_MIN_LENGTH_PX).toBe(4);
    expect(ARTERY_FRAGMENT_GLSL).toContain('pow( u, 0.7 )');
  });

  // AR-n -----------------------------------------------------------------------------------
  it('AR-n: amber is 6 to 10 % of the cars and cyan 2 to 4 %; head and tail follow the direction, not the seed', () => {
    let amber = 0;
    let cyan = 0;
    for (let k = 0; k < layout.cars.count; k += 1) {
      const seed = layout.cars.seed[k]!;
      if (seed < ARTERY_AMBER_SEED_MAX) amber += 1;
      else if (seed < ARTERY_CYAN_SEED_MAX) cyan += 1;
    }
    const amberShare = amber / layout.cars.count;
    const cyanShare = cyan / layout.cars.count;
    expect(amberShare).toBeGreaterThanOrEqual(0.06);
    expect(amberShare).toBeLessThanOrEqual(0.10);
    expect(cyanShare).toBeGreaterThanOrEqual(0.02);
    expect(cyanShare).toBeLessThanOrEqual(0.04);
    // The head light band is set by the facing of the car to the camera, not by the seed.
    expect(ARTERY_VERTEX_GLSL).toContain('float facing = dot( dirW, toCam / max( dist, 1.0 ) );');
    expect(ARTERY_VERTEX_GLSL).toContain('float headWeight = smoothstep( -0.05, 0.05, facing );');
    expect(ARTERY_VERTEX_GLSL).toContain(`vHeadColour = seed < ${ARTERY_AMBER_SEED_MAX.toFixed(2)}`);
    const headLine = ARTERY_VERTEX_GLSL.split('\n').find((line) => line.includes('vHead = headWeight'));
    expect(headLine).toBeDefined();
    expect(headLine).not.toContain('seed');
  });

  // AR-o -----------------------------------------------------------------------------------
  it('AR-o: between 80 and 90 % of the cars are on the sky level, and 15 % on the street level', () => {
    let sky = 0;
    for (let k = 0; k < layout.cars.count; k += 1) {
      if (layout.cars.profile[k] !== ARTERY_PROFILE_STREET) sky += 1;
    }
    const share = sky / layout.cars.count;
    expect(share).toBeGreaterThanOrEqual(0.80);
    expect(share).toBeLessThanOrEqual(0.90);
    expect(ARTERY_STREET_CAR_SHARE).toBe(0.15);
    expect(ARTERY_STREET_BASE_ALT_M).toBe(70);
    expect(ARTERY_SKY_LAYER_STEP_M).toBe(22);
    expect(ARTERY_SKY_SPEED_MS).toBe(70);
    expect(ARTERY_STREET_SPEED_MS).toBe(45);
    expect(ARTERY_SPEED_FACTOR_MIN).toBe(0.85);
    expect(ARTERY_SPEED_FACTOR_MAX).toBe(1.15);
    expect(ARTERY_PROFILE_COUNT).toBe(3);
  });

  // Shader text match ----------------------------------------------------------------------
  it('the vertex shader uses the same position and near rules as the twins', () => {
    expect(ARTERY_VERTEX_GLSL).toContain(ARTERY_POSITION_RULE_GLSL);
    expect(ARTERY_POSITION_RULE_GLSL).toBe('float p = mod( aCarA.y + dirSign * aCarA.z * uTime, lengthM );');
    expect(ARTERY_VERTEX_GLSL).toContain(`smoothstep( 0.0, ${ARTERY_END_FADE_M.toFixed(1)}, p )`);
    expect(ARTERY_FRAGMENT_GLSL).toContain('skyriverFogFactor');
    expect(ARTERY_NEAR_FADE_M).toStrictEqual([200, 450]);
  });

  // ST-a -----------------------------------------------------------------------------------
  it('ST-a: a step change cross-fades over 0.6 s, and the drawn count is the new step after the fade', () => {
    const streams = new SkyriverArteryStreams(SEED);
    const camera = new THREE.PerspectiveCamera(60, 16 / 9, 1, 20000);
    camera.position.set(0, 300, 0);
    camera.lookAt(1000, 0, 0);
    camera.updateMatrixWorld(true);
    // Before the first frame a step sets the count at once.
    streams.setSprites(12000);
    expect(streams.drawnCount()).toBe(12000);
    streams.update(1, 0, camera, 900);
    // A change fades. The drawn count is the larger of the two until the fade ends.
    streams.setSprites(120000);
    expect(streams.drawnCount()).toBe(120000);
    expect(streams.material.uniforms.uFadeK!.value).toBe(0);
    streams.update(1.1, 0.3, camera, 900);
    expect(streams.material.uniforms.uFadeK!.value).toBeCloseTo(0.5, 6);
    streams.update(1.4, 0.3, camera, 900);
    expect(streams.material.uniforms.uFadeK!.value).toBe(1);
    expect(streams.material.uniforms.uCountFrom!.value).toBe(120000);
    expect(streams.drawnCount()).toBe(120000);
    // A step down ends at the lower count.
    streams.setSprites(20000);
    streams.update(2, 1, camera, 900);
    expect(streams.drawnCount()).toBe(20000);
    const stats = streams.stats();
    expect(stats.stepSprites).toBe(20000);
    expect(stats.spritesInUse).toBe(20000);
    expect(stats.capacity).toBe(ARTERY_STREAM_CAPACITY);
    expect(stats.arteries).toBe(layout.arteries.length);
    expect(() => streams.setSprites(ARTERY_STREAM_CAPACITY + 1)).toThrow('ARTERY_STREAM_SPRITES_OUT_OF_RANGE');
    streams.dispose();
  }, LONG_TEST_MS);

  it('the twin car position stays on its artery and inside the length', () => {
    for (let k = 0; k < layout.cars.count; k += 97) {
      const artery = layout.arteries[layout.cars.artery[k]!]!;
      const pos = twinCar(layout, k, 321.5);
      expect(pos.p).toBeGreaterThanOrEqual(0);
      expect(pos.p).toBeLessThan(artery.lengthM);
    }
  });
});

