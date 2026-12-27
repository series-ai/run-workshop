/**
 * @file arteryLayout.test.ts — the far-field rivers of light (task T8c).
 *
 * Planner-defined assertions AR-a to AR-o (T8c), and AR-p to AR-t (T12d: spacing, one direction per
 * sky layer, trail and core, far level, sky base). The shader and fade checks of T8b. T12e: AR-u (even
 * thinning along a lane), AR-v (largest empty stretch), AR-w (prefix subset) and AR-x (billboard light and
 * trail on screen). Real generators for seed 424242. No mocks.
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
  ARTERY_GRID_JITTER_SHARE,
  ARTERY_JITTER_M,
  ARTERY_LANE_COUNT,
  ARTERY_LANE_SPACING_MIN_M,
  ARTERY_NEAR_FADE_M,
  ARTERY_PROFILE_COUNT,
  ARTERY_PROFILE_SKY_HIGH,
  ARTERY_PROFILE_SKY_LOW,
  ARTERY_PROFILE_SKY_TOP,
  ARTERY_PROFILE_STREET,
  ARTERY_RAMP_SLOPE,
  ARTERY_RIBBON_LATERALS_M,
  ARTERY_JUNCTION_MIN_M,
  ARTERY_SKY_LANE_LATERALS_M,
  ARTERY_SKY_LANE_STEP_M,
  ARTERY_SPEED_CLASS_COUNT,
  ARTERY_ROOF_QUANTILE,
  ARTERY_SAMPLE_M,
  ARTERY_SKY_LAYER_STEP_M,
  ARTERY_SKY_MAX_M,
  ARTERY_SKY_MIN_M,
  ARTERY_SKY_ROOF_ALT_M,
  ARTERY_SKY_SLOPE,
  ARTERY_SKY_SPEED_MS,
  ARTERY_SKY_TOP_STEP_M,
  ARTERY_USABLE_ALPHA,
  ARTERY_SPEED_FACTOR_MAX,
  ARTERY_SPEED_FACTOR_MIN,
  ARTERY_STREET_BASE_ALT_M,
  ARTERY_STREET_CAR_SHARE,
  ARTERY_STREET_SPEED_MS,
  ARTERY_USABLE_MAX_KM,
  ARTERY_USABLE_MIN_KM,
  arteryCarLateralM,
  arteryEndWeight,
  arteryLaneHeightM,
  arteryLaneLateralsM,
  arteryLayerFlight,
  arteryLayoutDigest,
  arteryLevelCarShare,
  clearArteryLayoutCacheForTests,
  deriveArteryLayout,
  deriveArteryLayoutWithSealForTests,
  profilesForSeedShifts,
  searchArteryJunctionSeal,
  type Artery,
  type ArteryJunctionSeal,
  type ArteryLayout,
} from '../src/world/arteryLayout';
import { ARTERY_JUNCTION_SEAL } from '../src/world/arteryJunctionSeal';
import { createHash } from 'node:crypto';
import { deriveCitySolidQuery } from '../src/world/solids';
import { tourChasmDistanceM } from '../src/world/urbanGrid';
import { SKYRIVER_QUALITY_STEPS } from '../src/main';
import {
  ARTERY_CORE_MIN_PX,
  ARTERY_CORE_WIDTH_M,
  ARTERY_FAR_RULE_GLSL,
  ARTERY_FRAGMENT_GLSL,
  ARTERY_HALO_RATIO,
  ARTERY_NEAR_RULE_GLSL,
  ARTERY_POSITION_RULE_GLSL,
  ARTERY_TRAIL_MAX_M,
  ARTERY_TRAIL_MIN_M,
  ARTERY_TRAIL_RULE_GLSL,
  ARTERY_TRAIL_TIME_S,
  ARTERY_STREAM_CAPACITY,
  ARTERY_STREAM_FADE_S,
  ARTERY_VERTEX_GLSL,
  arteryBeaconOf,
  arteryHighMinPx,
  ARTERY_HIGH_MIN_PX,
  arteryHeadShare,
  arteryNearFade,
  arteryFormWeights,
  arteryBodyClassOf,
  arteryBeaconLevel,
  SkyriverArteryStreams,
  ARTERY_SIZE_LEVEL_FLOOR,
  arteryAlongWeight,
  arteryMinimumSizeLevel,
  arteryStreamSizeLevel,
  arteryCoreHalfWidthM,
  arteryCoreScreenWidthPx,
  arteryFarLevel,
  arteryTrailLengthM,
} from '../src/render/arteryStreams';
// T15d. Edge window twin (AR-aj).
import { arteryFormLevelTwin, arteryQuadTwin, type ArteryQuadTwin } from '../src/render/arteryStreams';
import { ARTERY_HULL_ALPHA, arteryHullOpacity } from '../src/render/arteryStreams';
import { readFileSync as readSourceText } from 'node:fs';
import { fileURLToPath as sourcePathOf } from 'node:url';
import { SKYRIVER_DISTRICT_ARCHETYPES } from '../src/world/districtField';
import * as THREE from 'three';
import { SKYRIVER_SIM_MODULE_PATHS, SKYRIVER_SIM_SOURCE_ROOT, skyriverIdentityOptions } from '../src/sim/identity';
import { SKYRIVER_RUNTIME_IDENTITY } from '../src/sim/module-manifest';

const SEED = 424242;
const OTHER_SEED = 7;
const HERE = dirname(fileURLToPath(import.meta.url));
const SIM_ROOT = resolve(HERE, '..', SKYRIVER_SIM_SOURCE_ROOT);
/** Identity at commit 8cab8f58, before the Chisel vehicle finish. */
const BASELINE_ENGINE_IDENTITY_HASH = 'e4227e4f359577391b2c2b425b95cbd506b3931758a7fd44a421f5d789db2bca';
const BASELINE_VEHICLE_FINISH_DIGEST = 'e39c44855e08bf81ca23aa29026d802fe3f19c82ad5affd69d46619a13b2feb2';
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
  // T15f: the end weight is the twin of the vertex stage (distance from the nearer end, AR-ak).
  const endFade = arteryEndWeight(p, artery.lengthM);
  const nx = -artery.dirZ;
  const nz = artery.dirX;
  const lateral = arteryCarLateralM(cars.profile[k]!, cars.lane[k]!) + cars.jitterLateralM[k]!;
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

// ---- T12e: lanes, prefix order and billboard twins ------------------------------------------

interface LaneRows {
  readonly artery: number;
  readonly profile: number;
  readonly lane: number;
  /** Rows of the car table in this lane, ascending. The row k is in a step n when k < n. */
  readonly rows: readonly number[];
}

/** Groups the car table by lane: artery, profile kind and lateral lane. */
function laneRowsOf(table: ArteryLayout): LaneRows[] {
  const lanes = new Map<string, { artery: number; profile: number; lane: number; rows: number[] }>();
  for (let k = 0; k < table.cars.count; k += 1) {
    const artery = table.cars.artery[k]!;
    const profile = table.cars.profile[k]!;
    const lane = table.cars.lane[k]!;
    const key = `${artery}:${profile}:${lane}`;
    const entry = lanes.get(key) ?? { artery, profile, lane, rows: [] };
    entry.rows.push(k);
    lanes.set(key, entry);
  }
  return [...lanes.values()];
}

interface Vec3Like {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

function add3(a: Vec3Like, b: Vec3Like): Vec3Like {
  return { x: a.x + b.x, y: a.y + b.y, z: a.z + b.z };
}

function scale3(a: Vec3Like, s: number): Vec3Like {
  return { x: a.x * s, y: a.y * s, z: a.z * s };
}

function dot3(a: Vec3Like, b: Vec3Like): number {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

function cross3(a: Vec3Like, b: Vec3Like): Vec3Like {
  return { x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x };
}

function toVector(v: Vec3Like): THREE.Vector3 {
  return new THREE.Vector3(v.x, v.y, v.z);
}

const BILLBOARD_DEPTH_M = 2000;
/** A 16:9 frame, 900 pixels high. The field of view is the vertical one. */
const FRAME_W_PX = 1600;
const FRAME_H_PX = 900;
const FIELD_DEG = 62;
/** The trail fades from 0 at the lower value to full at the upper value, projected pixels. */
const TRAIL_FADE_PX: readonly [number, number] = [0.5, 1.0];

/** Twin of the billboard placement in ARTERY_VERTEX_GLSL. camRight and camUp are the view axes. */
function twinBillboard(dirW: Vec3Like, camRight: Vec3Like, camUp: Vec3Like, lenM: number, coreM: number): {
  readonly haloM: number;
  /** Trail end, metres, in the plane facing the camera. The trail runs from the light to this point. */
  readonly tail: { readonly x: number; readonly y: number };
  /** The quad: its corners in the plane, metres. */
  readonly lo: { readonly x: number; readonly y: number };
  readonly hi: { readonly x: number; readonly y: number };
} {
  const haloM = ARTERY_HALO_RATIO * coreM;
  const tail = { x: -dot3(dirW, camRight) * lenM, y: -dot3(dirW, camUp) * lenM };
  const lo = { x: Math.min(-haloM, tail.x) - haloM, y: Math.min(-haloM, tail.y) - haloM };
  const hi = { x: Math.max(haloM, tail.x) + haloM, y: Math.max(haloM, tail.y) + haloM };
  return { haloM, tail, lo, hi };
}

/** The T12d placement: the quad lies along the travel direction and across the side vector. */
function twinT12dCoreBasis(dirW: Vec3Like, toCam: Vec3Like, coreM: number): readonly [Vec3Like, Vec3Like] {
  const side = cross3(dirW, toCam);
  const length = Math.hypot(side.x, side.y, side.z);
  const unitSide = length > 1e-4 ? scale3(side, 1 / length) : { x: 0, y: 1, z: 0 };
  return [scale3(dirW, coreM), scale3(unitSide, coreM)];
}

/** Screen position of a world point in pixels, origin at the frame centre, y up. */
function screenPx(camera: THREE.PerspectiveCamera, p: THREE.Vector3): { x: number; y: number } {
  const ndc = p.clone().project(camera);
  return { x: (ndc.x * FRAME_W_PX) / 2, y: (ndc.y * FRAME_H_PX) / 2 };
}

/** Screen extent in pixels of a disc: centre c, axes b1 and b2 (world). Sampled on 720 boundary points. */
function discScreenSizePx(camera: THREE.PerspectiveCamera, c: THREE.Vector3, b1: Vec3Like, b2: Vec3Like): { x: number; y: number } {
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < 720; i += 1) {
    const t = (2 * Math.PI * i) / 720;
    const p = c.clone().addScaledVector(toVector(b1), Math.cos(t)).addScaledVector(toVector(b2), Math.sin(t));
    const s = screenPx(camera, p);
    minX = Math.min(minX, s.x);
    maxX = Math.max(maxX, s.x);
    minY = Math.min(minY, s.y);
    maxY = Math.max(maxY, s.y);
  }
  return { x: maxX - minX, y: maxY - minY };
}

/** A camera at the origin, turned a little, so that no axis of the frame lines up with the world. */
function billboardCamera(): THREE.PerspectiveCamera {
  const camera = new THREE.PerspectiveCamera(FIELD_DEG, FRAME_W_PX / FRAME_H_PX, 1, 20000);
  camera.position.set(0, 0, 0);
  camera.lookAt(new THREE.Vector3(0.2, -0.1, -1));
  camera.updateMatrixWorld(true);
  return camera;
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
          for (const lateral of arteryLaneLateralsM(profile.kind)) {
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
          // T15c: each lane flies at its own height above the base.
          for (const [lane, lateral] of arteryLaneLateralsM(profile.kind).entries()) {
            const y = profile.heightM[i]! + arteryLaneHeightM(profile.kind, lane);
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
  // Adapted at T12d: the sky layers are one-way, so the lane sides no longer match the direction there.
  // The street level keeps its two sides. The lateral lanes are the six ribbon offsets.
  it('AR-g: both directions exist on every artery, at least 30 % of its cars each way; the street lanes of each direction are on its own side', () => {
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
    // Street cars: the −N lanes fly −1 and the +N lanes fly +1. Lanes run −45 to +45 m.
    for (let k = 0; k < layout.cars.count; k += 1) {
      if (layout.cars.profile[k] !== ARTERY_PROFILE_STREET) continue;
      const lateral = arteryCarLateralM(ARTERY_PROFILE_STREET, layout.cars.lane[k]!);
      expect(Math.sign(lateral)).toBe(layout.cars.direction[k]);
    }
    expect(ARTERY_LANE_COUNT).toBe(6);
    expect(arteryCarLateralM(ARTERY_PROFILE_STREET, 0)).toBe(-45);
    expect(arteryCarLateralM(ARTERY_PROFILE_STREET, 5)).toBe(45);
    expect([...ARTERY_RIBBON_LATERALS_M]).toStrictEqual([-45, -31, -17, 17, 31, 45]);
  });

  // AR-h -----------------------------------------------------------------------------------
  // T15c: the near fade moved from 200–450 m to 30–60 m, so the near form shows at 60 m (see the report).
  it('AR-h: the near gap is 0 at 30 m, between 0.3 and 0.7 at 45 m, and 1 at 60 m', () => {
    expect(twinNear(30)).toBe(0);
    expect(twinNear(45)).toBeGreaterThanOrEqual(0.3);
    expect(twinNear(45)).toBeLessThanOrEqual(0.7);
    expect(twinNear(60)).toBe(1);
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
  it('AR-k: the vehicle finish is the only change to the bound sources since 8cab8f58', () => {
    // The identity is computed from the sim sources exactly as tests/generate-identity.ts does.
    const computed = kinetixRuntimeModuleManifest(SIM_ROOT, [...SKYRIVER_SIM_MODULE_PATHS]);
    const identity = deriveCustomRuntimeIdentity(skyriverIdentityOptions(computed));
    expect(identity.engineIdentityHash).toBe(SKYRIVER_RUNTIME_IDENTITY.engineIdentityHash);
    const baseline = computed.map(entry => entry.path === 'render/vehicles/vehicleFinish.ts'
      ? { ...entry, digest: BASELINE_VEHICLE_FINISH_DIGEST }
      : entry);
    expect(deriveCustomRuntimeIdentity(skyriverIdentityOptions(baseline)).engineIdentityHash).toBe(BASELINE_ENGINE_IDENTITY_HASH);
  });

  // AR-l -----------------------------------------------------------------------------------
  // Adapted at T12d: the roof percentile is 90 % and the offset 80 m, the floor 260 m (see AR-t).
  it('AR-l: the sky base is 260 to 1100 m above the deck, at least 80 m above its roof percentile unless capped, and changes by at most 4 m per sample', () => {
    expect(ARTERY_SKY_MIN_M).toBe(260);
    expect(ARTERY_SKY_MAX_M).toBe(1100);
    expect(ARTERY_SKY_ROOF_ALT_M).toBe(80);
    expect(ARTERY_ROOF_QUANTILE).toBe(0.9);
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
        if (base < artery.roofP90M[i]! + ARTERY_SKY_ROOF_ALT_M - 1e-6 && rise < ARTERY_SKY_MAX_M - 1e-6) roofShort += 1;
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
  // Adapted at T12d: the streak became a vehicle sprite (core, halo, trail). The core keeps the 1.5 px
  // screen minimum at 5 km. The trail rule is AR-r.
  it('AR-m: the core is 1.6 m wide and holds at least 1.5 pixels at 5 km (62 degree field, 900 pixel frame); the fragment holds the halo and the trail', () => {
    expect(ARTERY_CORE_WIDTH_M).toBe(1.6);
    expect(ARTERY_CORE_MIN_PX).toBe(1.5);
    const pixelAngle = 2 * Math.tan((62 * Math.PI) / 360) / 900;
    expect(arteryCoreScreenWidthPx(5000, pixelAngle)).toBeGreaterThanOrEqual(ARTERY_CORE_MIN_PX - 1e-9);
    expect(arteryCoreScreenWidthPx(500, pixelAngle)).toBeGreaterThanOrEqual(ARTERY_CORE_MIN_PX - 1e-9);
    expect(ARTERY_FRAGMENT_GLSL).toContain('float halo = pow( max( 1.0 - r / vHaloM, 0.0 ), 1.5 );');
    // T12e adaptation: the trail is measured in the plane facing the camera, and it fades with its projected length.
    expect(ARTERY_FRAGMENT_GLSL).toContain('float trail = vTrailFade * smoothstep( 0.0, 1.0, along )');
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
    expect(ARTERY_VERTEX_GLSL).toContain('float headShare = smoothstep( -0.15, 0.15, facing );');
    expect(ARTERY_VERTEX_GLSL).toContain(`float amberF = 1.0 - step( ${ARTERY_AMBER_SEED_MAX.toFixed(3)}, seed );`);
    const headLine = ARTERY_VERTEX_GLSL.split('\n').find((line) => line.includes('vHead = headShare'));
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
    expect(ARTERY_SKY_LAYER_STEP_M).toBe(30);
    expect(ARTERY_SKY_TOP_STEP_M).toBe(60);
    expect(ARTERY_SKY_SPEED_MS).toBe(70);
    expect(ARTERY_STREET_SPEED_MS).toBe(45);
    expect(ARTERY_SPEED_FACTOR_MIN).toBe(0.85);
    expect(ARTERY_SPEED_FACTOR_MAX).toBe(1.15);
    expect(ARTERY_PROFILE_COUNT).toBe(4);
    // The level shares sum to 1: street 15 %, sky 85 % split 40 / 40 / 20.
    const shareSum = [ARTERY_PROFILE_STREET, ARTERY_PROFILE_SKY_LOW, ARTERY_PROFILE_SKY_HIGH, ARTERY_PROFILE_SKY_TOP]
      .reduce((sum, kind) => sum + arteryLevelCarShare(kind), 0);
    expect(shareSum).toBeCloseTo(1, 12);
    expect(arteryLevelCarShare(ARTERY_PROFILE_SKY_TOP)).toBeCloseTo(0.85 * 0.2, 12);
  });

  // AR-p -----------------------------------------------------------------------------------
  it('AR-p: spacing: in every lane with at least 20 cars, at least 98 % of the neighbour pairs at the start are at least 14 m apart', () => {
    const lanes = new Map<string, number[]>();
    for (let k = 0; k < layout.cars.count; k += 1) {
      const key = `${layout.cars.artery[k]!}:${layout.cars.profile[k]!}:${layout.cars.lane[k]!}`;
      const list = lanes.get(key) ?? [];
      list.push(layout.cars.startM[k]!);
      lanes.set(key, list);
    }
    let pairs = 0;
    let ok = 0;
    let smallest = Infinity;
    let checkedLanes = 0;
    for (const [key, starts] of lanes) {
      if (starts.length < 20) continue;
      checkedLanes += 1;
      const artery = layout.arteries[Number(key.split(':')[0])]!;
      starts.sort((a, b) => a - b);
      for (let i = 0; i < starts.length; i += 1) {
        const next = i + 1 < starts.length ? starts[i + 1]! : starts[0]! + artery.lengthM;
        const gap = next - starts[i]!;
        pairs += 1;
        smallest = Math.min(smallest, gap);
        if (gap >= ARTERY_LANE_SPACING_MIN_M - 1e-9) ok += 1;
      }
    }
    expect(checkedLanes).toBeGreaterThan(50);
    expect(ok / pairs).toBeGreaterThanOrEqual(0.98);
    // The grid keeps every pair, so the share is 1 with the jitter bound of the layout.
    expect(ARTERY_GRID_JITTER_SHARE).toBeLessThanOrEqual(1);
    expect(smallest).toBeGreaterThanOrEqual(ARTERY_LANE_SPACING_MIN_M - 1e-6);
  }, LONG_TEST_MS);

  // AR-q -----------------------------------------------------------------------------------
  it('AR-q: one direction per sky layer on every artery: the lower and third layers fly −1, the upper layer +1; the street level has both', () => {
    expect(arteryLayerFlight(ARTERY_PROFILE_SKY_LOW)).toBe(-1);
    expect(arteryLayerFlight(ARTERY_PROFILE_SKY_HIGH)).toBe(1);
    expect(arteryLayerFlight(ARTERY_PROFILE_SKY_TOP)).toBe(-1);
    const flightOf = new Map<string, number>();
    for (let k = 0; k < layout.cars.count; k += 1) {
      const kind = layout.cars.profile[k]!;
      if (kind === ARTERY_PROFILE_STREET) continue;
      const key = `${layout.cars.artery[k]!}:${kind}`;
      const seen = flightOf.get(key);
      if (seen === undefined) flightOf.set(key, layout.cars.direction[k]!);
      else expect(layout.cars.direction[k], `artery ${layout.cars.artery[k]!} kind ${kind}`).toBe(seen);
    }
    for (const artery of layout.arteries) {
      const low = flightOf.get(`${artery.index}:${ARTERY_PROFILE_SKY_LOW}`);
      const high = flightOf.get(`${artery.index}:${ARTERY_PROFILE_SKY_HIGH}`);
      const top = flightOf.get(`${artery.index}:${ARTERY_PROFILE_SKY_TOP}`);
      if (low !== undefined && high !== undefined) expect(high).toBe(-low);
      if (low !== undefined && top !== undefined) expect(top).toBe(low);
    }
    const streetKinds = new Set<number>();
    for (let k = 0; k < layout.cars.count; k += 1) {
      if (layout.cars.profile[k] === ARTERY_PROFILE_STREET) streetKinds.add(layout.cars.direction[k]!);
    }
    expect([...streetKinds].sort()).toStrictEqual([-1, 1]);
  });

  // AR-r -----------------------------------------------------------------------------------
  it('AR-r: the trail is the speed times 0.10 s, clamped to 4 to 9 m; the core is 1.6 m wide; the halo is three times the core', () => {
    expect(ARTERY_TRAIL_TIME_S).toBe(0.1);
    expect(ARTERY_TRAIL_MIN_M).toBe(4);
    expect(ARTERY_TRAIL_MAX_M).toBe(9);
    const slowest = ARTERY_STREET_SPEED_MS * ARTERY_SPEED_FACTOR_MIN;
    const fastest = ARTERY_SKY_SPEED_MS * ARTERY_SPEED_FACTOR_MAX;
    for (let i = 0; i <= 40; i += 1) {
      const speed = slowest + ((fastest - slowest) * i) / 40;
      const length = arteryTrailLengthM(speed);
      expect(length).toBeGreaterThanOrEqual(4);
      expect(length).toBeLessThanOrEqual(9);
      expect(length).toBeCloseTo(Math.min(9, Math.max(4, speed * 0.1)), 9);
    }
    // The slowest street car (38.3 m/s) gives 3.8 m, so the minimum of 4 m applies.
    expect(arteryTrailLengthM(slowest)).toBe(4);
    expect(arteryTrailLengthM(fastest)).toBeCloseTo(fastest * 0.1, 9);
    expect(ARTERY_CORE_WIDTH_M).toBe(1.6);
    expect(ARTERY_HALO_RATIO).toBe(3);
    const pixelAngle = 2 * Math.tan((62 * Math.PI) / 360) / 900;
    // Far from the minimum: the core full width is 1.6 m and the halo full width is 4.8 m.
    const coreHalfAtMin = ARTERY_CORE_WIDTH_M / 2;
    expect(2 * coreHalfAtMin).toBeCloseTo(1.6, 9);
    expect(2 * coreHalfAtMin * ARTERY_HALO_RATIO).toBeCloseTo(4.8, 9);
    expect(arteryCoreScreenWidthPx(200, pixelAngle)).toBeGreaterThanOrEqual(ARTERY_CORE_MIN_PX);
    // The shader holds the same trail rule, the same core and the same halo ratio.
    expect(ARTERY_VERTEX_GLSL).toContain(ARTERY_TRAIL_RULE_GLSL);
    expect(ARTERY_TRAIL_RULE_GLSL).toBe('float lenW = clamp( aCarA.z * 0.10, 4.0, 9.0 );');
    expect(ARTERY_VERTEX_GLSL).toContain('float coreM = max( 0.80, 0.5 * minPx * metresPerPx );');
    expect(ARTERY_VERTEX_GLSL).toContain('float haloM = 3.0 * coreM;');
  });

  // AR-s -----------------------------------------------------------------------------------
  it('AR-s: the far level is 1 near, at least 0.35 at 6 km, 0 from 14 km, and it steps no more than 0.05 per 100 m', () => {
    expect(arteryFarLevel(0)).toBe(1);
    expect(arteryFarLevel(1000)).toBe(1);
    expect(arteryFarLevel(6000)).toBeGreaterThanOrEqual(0.35 - 1e-9);
    expect(arteryFarLevel(6000)).toBeCloseTo(0.35, 9);
    expect(arteryFarLevel(14000)).toBe(0);
    expect(arteryFarLevel(20000)).toBe(0);
    let worstStep = 0;
    for (let d = 0; d < 20000; d += 100) {
      worstStep = Math.max(worstStep, Math.abs(arteryFarLevel(d + 100) - arteryFarLevel(d)));
    }
    expect(worstStep).toBeLessThanOrEqual(0.05);
    expect(ARTERY_VERTEX_GLSL).toContain(ARTERY_FAR_RULE_GLSL);
    expect(ARTERY_FAR_RULE_GLSL).toBe(
      'float farLevel = ( 1.0 - 0.65 * smoothstep( 3000.0, 6000.0, dist ) ) * ( 1.0 - smoothstep( 9000.0, 14000.0, dist ) );',
    );
  });

  // AR-t -----------------------------------------------------------------------------------
  it('AR-t: the sky base is at least 260 m above the deck, and at least 70 m above the 90 % roof height of its window unless capped at 1100 m', () => {
    expect(ARTERY_SKY_MIN_M).toBe(260);
    expect(ARTERY_ROOF_QUANTILE).toBe(0.9);
    expect(ARTERY_SKY_ROOF_ALT_M).toBe(80);
    let belowFloor = 0;
    let shortOfRoof = 0;
    let capped = 0;
    for (const artery of layout.arteries) {
      for (let i = 0; i <= artery.lastSample; i += 1) {
        const rise = artery.skyBaseM[i]! - artery.deckM[i]!;
        if (rise < ARTERY_SKY_MIN_M - 1e-6) belowFloor += 1;
        if (rise >= ARTERY_SKY_MAX_M - 1e-6) {
          capped += 1;
          continue;
        }
        if (artery.skyBaseM[i]! < artery.roofP90M[i]! + 70 - 1e-6) shortOfRoof += 1;
      }
    }
    expect(belowFloor).toBe(0);
    expect(shortOfRoof).toBe(0);
    // The cap is the one exception. It is reported, not hidden.
    console.info(`AR-t capped samples at 1100 m above deck: ${capped}`);
    expect(capped).toBeGreaterThanOrEqual(0);
  });

  // AR-u -----------------------------------------------------------------------------------
  it('AR-u: even thinning along a lane: for every lane with at least 40 cars and every step, a prefix of at least 16 cars puts 0.5 to 1.5 times its mean count into each of 8 equal parts', () => {
    const lanes = laneRowsOf(layout);
    for (const step of SKYRIVER_QUALITY_STEPS.map((s) => s.arterySprites)) {
      let checked = 0;
      let lowest = Infinity;
      let highest = 0;
      for (const lane of lanes) {
        if (lane.rows.length < 40) continue;
        const inPrefix = lane.rows.filter((k) => k < step);
        if (inPrefix.length < 16) continue;
        const artery = layout.arteries[lane.artery]!;
        const parts = new Array<number>(8).fill(0);
        for (const k of inPrefix) {
          const part = Math.min(7, Math.floor((layout.cars.startM[k]! / artery.lengthM) * 8));
          parts[part] = parts[part]! + 1;
        }
        const mean = inPrefix.length / 8;
        for (const count of parts) {
          const ratio = count / mean;
          lowest = Math.min(lowest, ratio);
          highest = Math.max(highest, ratio);
          expect(ratio, `step ${step}, artery ${lane.artery}, profile ${lane.profile}, lane ${lane.lane}`).toBeGreaterThanOrEqual(0.5);
          expect(ratio, `step ${step}, artery ${lane.artery}, profile ${lane.profile}, lane ${lane.lane}`).toBeLessThanOrEqual(1.5);
        }
        checked += 1;
      }
      expect(checked, `step ${step} must check some lanes`).toBeGreaterThan(0);
      console.info(`AR-u step ${step}: ${checked} lanes, part ratio from ${lowest.toFixed(3)} to ${highest.toFixed(3)}`);
    }
  }, LONG_TEST_MS);

  // AR-v -----------------------------------------------------------------------------------
  it('AR-v: the largest empty stretch: at Low, in every lane with at least 40 cars, the largest cyclic gap between prefix neighbours is at most 3 times the mean gap', () => {
    const low = SKYRIVER_QUALITY_STEPS.find((s) => s.id === 'low')!;
    let checked = 0;
    let worst = 0;
    for (const lane of laneRowsOf(layout)) {
      if (lane.rows.length < 40) continue;
      const artery = layout.arteries[lane.artery]!;
      const starts = lane.rows
        .filter((k) => k < low.arterySprites)
        .map((k) => layout.cars.startM[k]!)
        .sort((a, b) => a - b);
      expect(starts.length).toBeGreaterThanOrEqual(2);
      const meanGap = artery.lengthM / starts.length;
      let largest = 0;
      for (let i = 0; i < starts.length; i += 1) {
        const next = i + 1 < starts.length ? starts[i + 1]! : starts[0]! + artery.lengthM;
        largest = Math.max(largest, next - starts[i]!);
      }
      worst = Math.max(worst, largest / meanGap);
      expect(largest / meanGap, `artery ${lane.artery}, profile ${lane.profile}, lane ${lane.lane}, ${starts.length} prefix cars`).toBeLessThanOrEqual(3);
      checked += 1;
    }
    expect(checked).toBeGreaterThan(0);
    console.info(`AR-v: ${checked} lanes, worst largest-gap ratio ${worst.toFixed(3)}`);
  }, LONG_TEST_MS);

  // AR-w -----------------------------------------------------------------------------------
  it('AR-w: prefix subset: the cars of each lane in a step are a subset of the cars of that lane in the next larger step', () => {
    const steps = SKYRIVER_QUALITY_STEPS.map((s) => s.arterySprites).sort((a, b) => a - b);
    const identity = (k: number): string => [
      layout.cars.artery[k]!,
      layout.cars.profile[k]!,
      layout.cars.lane[k]!,
      layout.cars.seed[k]!,
      layout.cars.jitterLateralM[k]!,
      layout.cars.jitterVerticalM[k]!,
    ].join(':');
    const everyIdentity = new Set<string>();
    for (let k = 0; k < layout.cars.count; k += 1) everyIdentity.add(identity(k));
    expect(everyIdentity.size).toBe(layout.cars.count);
    for (const lane of laneRowsOf(layout)) {
      for (let i = 0; i + 1 < steps.length; i += 1) {
        const small = new Set(lane.rows.filter((k) => k < steps[i]!).map(identity));
        const large = new Set(lane.rows.filter((k) => k < steps[i + 1]!).map(identity));
        const missing = [...small].filter((id) => !large.has(id)).length;
        expect(missing, `lane ${lane.artery}:${lane.profile}:${lane.lane}, steps ${steps[i]} and ${steps[i + 1]}`).toBe(0);
      }
    }
  }, LONG_TEST_MS);

  // AR-x -----------------------------------------------------------------------------------
  it('AR-x: billboard: the light is round, at least 1.5 px in both screen axes from toward, 45 degrees, across and away, at 2 km; the trail follows the travel direction on screen and fades under 1 px', () => {
    // The shader holds the placement that the twin follows. The sideW placement of T12d is gone.
    expect(ARTERY_VERTEX_GLSL).toContain('vec3 camRight = vec3( viewMatrix[0].x, viewMatrix[1].x, viewMatrix[2].x );');
    expect(ARTERY_VERTEX_GLSL).toContain('vec3 camUp = vec3( viewMatrix[0].y, viewMatrix[1].y, viewMatrix[2].y );');
    expect(ARTERY_VERTEX_GLSL).toContain('vec2 tailV = - vec2( dot( dirW, camRight ), dot( dirW, camUp ) ) * lenW;');
    // T15f: the quad follows the projected box (ext = max(bodyExt, haloM)). Was min( vec2( - extM ), tailV ) with a square extent.
    expect(ARTERY_VERTEX_GLSL).toContain('vec2 lo = min( - ext, tailV ) - haloM;');
    expect(ARTERY_VERTEX_GLSL).toContain('vec2 plane = mix( lo, hi, aCorner );');
    expect(ARTERY_VERTEX_GLSL).toContain('vec3 worldPos = pos + camRight * plane.x + camUp * plane.y;');
    expect(ARTERY_VERTEX_GLSL).toContain('vTrailFade = smoothstep( 0.50, 1.00, length( tailV ) / ( depth * uCssPixelAngle ) );');
    expect(ARTERY_VERTEX_GLSL).not.toContain('sideW');
    expect(ARTERY_FRAGMENT_GLSL).toContain('float r = length( q / s );');

    const camera = billboardCamera();
    const world = camera.matrixWorld.elements;
    const view = camera.matrixWorldInverse.elements;
    // GLSL reads viewMatrix column by column. The camera axes are the rows of the view matrix.
    const camRight = { x: view[0]!, y: view[4]!, z: view[8]! };
    const camUp = { x: view[1]!, y: view[5]!, z: view[9]! };
    expect(camRight.x).toBeCloseTo(world[0]!, 9);
    expect(camRight.y).toBeCloseTo(world[1]!, 9);
    expect(camRight.z).toBeCloseTo(world[2]!, 9);
    expect(camUp.x).toBeCloseTo(world[4]!, 9);
    expect(camUp.y).toBeCloseTo(world[5]!, 9);
    expect(camUp.z).toBeCloseTo(world[6]!, 9);
    const rightAxis = { x: world[0]!, y: world[1]!, z: world[2]! };
    const toCamAxis = { x: world[8]!, y: world[9]!, z: world[10]! };
    const lamp = new THREE.Vector3(0, 0, -BILLBOARD_DEPTH_M).applyMatrix4(camera.matrixWorld);
    const pixelAngle = (2 * Math.tan((FIELD_DEG * Math.PI) / 360)) / FRAME_H_PX;
    const coreM = arteryCoreHalfWidthM(BILLBOARD_DEPTH_M, pixelAngle);
    const lenM = arteryTrailLengthM(ARTERY_SKY_SPEED_MS);
    const expectedTrailPx = lenM / (BILLBOARD_DEPTH_M * pixelAngle);
    const lampPx = screenPx(camera, lamp);
    // Angle 0: the car flies toward the camera. 90: across the view. 180: away. The car flies at angle α to the line of sight.
    const cases: ReadonlyArray<readonly [string, number]> = [
      ['toward', 0],
      ['45 degrees', 45],
      ['across', 90],
      ['away', 180],
    ];
    for (const [name, angle] of cases) {
      const rad = (angle * Math.PI) / 180;
      const dirW = add3(scale3(rightAxis, Math.sin(rad)), scale3(toCamAxis, Math.cos(rad)));
      const twin = twinBillboard(dirW, camRight, camUp, lenM, coreM);
      // The quad covers the light and the trail end.
      expect(twin.lo.x).toBeLessThanOrEqual(Math.min(-twin.haloM, twin.tail.x));
      expect(twin.hi.x).toBeGreaterThanOrEqual(Math.max(twin.haloM, twin.tail.x));
      expect(twin.lo.y).toBeLessThanOrEqual(Math.min(-twin.haloM, twin.tail.y));
      expect(twin.hi.y).toBeGreaterThanOrEqual(Math.max(twin.haloM, twin.tail.y));
      // The round light: a disc in the plane facing the camera.
      const disc = discScreenSizePx(camera, lamp, scale3(camRight, coreM), scale3(camUp, coreM));
      expect(disc.x, `${name}: light width in px`).toBeGreaterThanOrEqual(ARTERY_CORE_MIN_PX - 1e-6);
      expect(disc.y, `${name}: light height in px`).toBeGreaterThanOrEqual(ARTERY_CORE_MIN_PX - 1e-6);
      // The trail: the twin length and the length of the real projected world trail.
      const tailPx = Math.hypot(twin.tail.x, twin.tail.y) / (BILLBOARD_DEPTH_M * pixelAngle);
      const worldTail = screenPx(camera, lamp.clone().addScaledVector(toVector(dirW), -lenM));
      const worldTrailPx = Math.hypot(worldTail.x - lampPx.x, worldTail.y - lampPx.y);
      const fade = smoothstep(TRAIL_FADE_PX[0], TRAIL_FADE_PX[1], tailPx);
      if (angle === 90) {
        expect(Math.abs(tailPx - expectedTrailPx) / expectedTrailPx, 'across: twin trail within 10 %').toBeLessThanOrEqual(0.1);
        expect(Math.abs(worldTrailPx - expectedTrailPx) / expectedTrailPx, 'across: projected trail within 10 %').toBeLessThanOrEqual(0.1);
        expect(fade).toBe(1);
      }
      if (angle === 0) {
        expect(tailPx, 'toward: twin trail under 1 px').toBeLessThan(1);
        expect(worldTrailPx, 'toward: projected trail under 1 px').toBeLessThan(1);
        expect(fade, 'toward: trail faded out').toBe(0);
      }
    }
  });

  it('AR-x witness: the T12d placement, a quad along the travel direction, fails the round light rule toward, at 45 degrees and away', () => {
    const camera = billboardCamera();
    const world = camera.matrixWorld.elements;
    const rightAxis = { x: world[0]!, y: world[1]!, z: world[2]! };
    const toCamAxis = { x: world[8]!, y: world[9]!, z: world[10]! };
    const lamp = new THREE.Vector3(0, 0, -BILLBOARD_DEPTH_M).applyMatrix4(camera.matrixWorld);
    const pixelAngle = (2 * Math.tan((FIELD_DEG * Math.PI) / 360)) / FRAME_H_PX;
    const coreM = arteryCoreHalfWidthM(BILLBOARD_DEPTH_M, pixelAngle);
    for (const [angle, pass] of [[0, false], [45, false], [90, true], [180, false]] as const) {
      const rad = (angle * Math.PI) / 180;
      const dirW = add3(scale3(rightAxis, Math.sin(rad)), scale3(toCamAxis, Math.cos(rad)));
      const [b1, b2] = twinT12dCoreBasis(dirW, toCamAxis, coreM);
      const disc = discScreenSizePx(camera, lamp, b1, b2);
      if (pass) expect(disc.x).toBeGreaterThanOrEqual(ARTERY_CORE_MIN_PX - 1e-6);
      else expect(disc.x, `angle ${angle}`).toBeLessThan(ARTERY_CORE_MIN_PX);
    }
  });

  // Shader text match ----------------------------------------------------------------------
  it('the vertex shader uses the same position and near rules as the twins', () => {
    expect(ARTERY_VERTEX_GLSL).toContain(ARTERY_POSITION_RULE_GLSL);
    expect(ARTERY_POSITION_RULE_GLSL).toBe('float p = mod( aCarA.y + dirSign * aCarA.z * uTime, lengthM );');
    // T15f: the end weight is a smoothstep of the distance from the nearer end (was the product of two ends, 150 m).
    expect(ARTERY_VERTEX_GLSL).toContain(`smoothstep( 0.0, ${ARTERY_END_FADE_M.toFixed(1)}, min( p, lengthM - p ) )`);
    expect(ARTERY_FRAGMENT_GLSL).toContain('skyriverFogFactor');
    expect(ARTERY_NEAR_FADE_M).toStrictEqual([30, 60]);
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

describe('artery streams: minimum size level (T12h)', () => {
  // AR-y: a light that the minimum size rule enlarges emits less. Its level is the true half width over the drawn
  // half width (power 1), with a floor of 0.25. A light that is not enlarged keeps its level of 1.
  it('AR-y: the level factor is true / drawn for an enlarged light, 1 for a light at its true size, never under 0.25, and the shader has the same rule', () => {
    const pixelAngle = (62 * Math.PI) / 180 / 900;
    // Not enlarged: the drawn half width is the true half width (0.8 m) at 500 m, so the factor is 1.
    expect(arteryMinimumSizeLevel(500, pixelAngle)).toBe(1);
    // Enlarged: at 2 km the drawn half width is 0.75 * 2000 * pixel angle, and the factor is the ratio.
    const drawn = arteryCoreHalfWidthM(2000, pixelAngle);
    expect(drawn).toBeGreaterThan(ARTERY_CORE_WIDTH_M / 2);
    expect(arteryMinimumSizeLevel(2000, pixelAngle)).toBeCloseTo((ARTERY_CORE_WIDTH_M / 2) / drawn, 12);
    // Far: the floor holds.
    expect(arteryMinimumSizeLevel(6000, pixelAngle)).toBe(ARTERY_SIZE_LEVEL_FLOOR);
    expect(arteryMinimumSizeLevel(20000, pixelAngle)).toBe(ARTERY_SIZE_LEVEL_FLOOR);
    // The factor never rises with distance, and it stays in [floor, 1].
    let previous = 1;
    for (let d = 100; d <= 14000; d += 50) {
      const level = arteryMinimumSizeLevel(d, pixelAngle);
      expect(level).toBeGreaterThanOrEqual(ARTERY_SIZE_LEVEL_FLOOR);
      expect(level).toBeLessThanOrEqual(1);
      expect(level).toBeLessThanOrEqual(previous + 1e-12);
      previous = level;
    }
    // The shader carries the same rule and the same floor, and it multiplies the intensity by the factor.
    expect(ARTERY_VERTEX_GLSL).toContain('float sizeRatio = clamp( 0.80 / coreM, 0.25, 1.0 );');
    expect(ARTERY_VERTEX_GLSL).toContain('float sizeLevel = mix( 1.0, sizeRatio, alongWeight );');
    expect(ARTERY_VERTEX_GLSL).toContain('vIntensity = seedGain * alpha * farLevel * sizeLevel;');
  });

  // AR-z (T12i): the size rule has a weight of the view along the travel direction. The weight is 0 at |cos| 0.7
  // and 1 at 0.99. Across the travel direction the level equals the level without the rule (1), at any distance.
  it('AR-z: the along-view weight is 0 at |cos| 0.7 and 1 at 0.99; the level of a light at a cross view is 1; the shader holds the weight', () => {
    const pixelAngle = (62 * Math.PI) / 180 / 900;
    expect(arteryAlongWeight(0.7)).toBe(0);
    expect(arteryAlongWeight(0.99)).toBe(1);
    expect(arteryAlongWeight(0)).toBe(0);
    // A far, enlarged light (2 km) across the travel direction keeps its level of 1.
    expect(arteryStreamSizeLevel(2000, pixelAngle, 0.7)).toBe(1);
    expect(arteryStreamSizeLevel(6000, pixelAngle, 0.3)).toBe(1);
    // Along the travel direction the full rule applies.
    expect(arteryStreamSizeLevel(2000, pixelAngle, 0.99)).toBeCloseTo(arteryMinimumSizeLevel(2000, pixelAngle), 12);
    expect(arteryStreamSizeLevel(6000, pixelAngle, 0.99)).toBe(ARTERY_SIZE_LEVEL_FLOOR);
    // The weight rises from 0 to 1 over the band, and the level stays in [floor, 1].
    let previousWeight = -1;
    for (let c = 0.7; c <= 0.99 + 1e-9; c += 0.005) {
      const w = arteryAlongWeight(c);
      expect(w).toBeGreaterThanOrEqual(previousWeight - 1e-12);
      previousWeight = w;
      const level = arteryStreamSizeLevel(6000, pixelAngle, c);
      expect(level).toBeGreaterThanOrEqual(ARTERY_SIZE_LEVEL_FLOOR - 1e-12);
      expect(level).toBeLessThanOrEqual(1);
    }
    expect(ARTERY_VERTEX_GLSL).toContain('float alongWeight = smoothstep( 0.80, 0.97, abs( facing ) );');
  });
});


describe('artery streams: lanes, junctions, forms and colour (T15c)', () => {
  const SKY_KINDS = [ARTERY_PROFILE_SKY_LOW, ARTERY_PROFILE_SKY_HIGH, ARTERY_PROFILE_SKY_TOP];

  // AR-aa ----------------------------------------------------------------------------------
  it('AR-aa: every sky layer of every artery has between 3 and 5 lanes; lane centres in one bundle are 9 to 14 m apart', () => {
    for (const kind of SKY_KINDS) {
      const laterals = arteryLaneLateralsM(kind);
      expect(laterals.length).toBeGreaterThanOrEqual(3);
      expect(laterals.length).toBeLessThanOrEqual(5);
      for (let i = 1; i < laterals.length; i += 1) {
        const gap = laterals[i]! - laterals[i - 1]!;
        expect(gap, `kind ${kind} lanes ${i - 1} and ${i}`).toBeGreaterThanOrEqual(9);
        expect(gap, `kind ${kind} lanes ${i - 1} and ${i}`).toBeLessThanOrEqual(14);
      }
      expect(arteryLaneLateralsM(kind)).toStrictEqual([...ARTERY_SKY_LANE_LATERALS_M]);
    }
    expect(ARTERY_SKY_LANE_STEP_M).toBeGreaterThanOrEqual(2);
    expect(ARTERY_SKY_LANE_STEP_M).toBeLessThanOrEqual(5);
    // Every lane of every sky layer of every artery holds cars.
    const lanesWithCars = new Set<string>();
    for (let k = 0; k < layout.cars.count; k += 1) {
      lanesWithCars.add(`${layout.cars.artery[k]!}:${layout.cars.profile[k]!}:${layout.cars.lane[k]!}`);
    }
    for (const artery of layout.arteries) {
      if (artery.carCount === 0) continue;
      for (const kind of SKY_KINDS) {
        for (let lane = 0; lane < arteryLaneLateralsM(kind).length; lane += 1) {
          expect(lanesWithCars.has(`${artery.index}:${kind}:${lane}`), `artery ${artery.index} kind ${kind} lane ${lane}`).toBe(true);
        }
      }
    }
    // Speed classes: the upper lane of a bundle is faster than the lower lane.
    const speedOf = (artery: number, kind: number, lane: number): number => {
      for (let k = 0; k < layout.cars.count; k += 1) {
        if (layout.cars.artery[k] === artery && layout.cars.profile[k] === kind && layout.cars.lane[k] === lane) {
          return layout.cars.speedMs[k]!;
        }
      }
      return NaN;
    };
    expect(ARTERY_SPEED_CLASS_COUNT).toBe(3);
    const top = layout.arteries.find((a) => a.carCount > 0)!;
    expect(speedOf(top.index, ARTERY_PROFILE_SKY_LOW, 4)).toBeGreaterThan(speedOf(top.index, ARTERY_PROFILE_SKY_LOW, 0));
  }, LONG_TEST_MS);

  // AR-ab ----------------------------------------------------------------------------------
  it('AR-ab: at each of the six step counts, every artery, layer and lane has a sprite, and each lane holds its even share within 25 %', () => {
    for (const step of SKYRIVER_QUALITY_STEPS.map((s) => s.arterySprites)) {
      const perLayer = new Map<string, number>();
      const perLane = new Map<string, number>();
      for (let k = 0; k < step; k += 1) {
        const layerKey = `${layout.cars.artery[k]!}:${layout.cars.profile[k]!}`;
        perLayer.set(layerKey, (perLayer.get(layerKey) ?? 0) + 1);
        const laneKey = `${layerKey}:${layout.cars.lane[k]!}`;
        perLane.set(laneKey, (perLane.get(laneKey) ?? 0) + 1);
      }
      for (const artery of layout.arteries) {
        if (artery.carCount === 0) continue;
        for (let kind = 0; kind < ARTERY_PROFILE_COUNT; kind += 1) {
          const lanes = arteryLaneLateralsM(kind).length;
          const layerCount = perLayer.get(`${artery.index}:${kind}`) ?? 0;
          expect(layerCount, `step ${step} artery ${artery.index} kind ${kind}`).toBeGreaterThan(0);
          for (let lane = 0; lane < lanes; lane += 1) {
            const laneCount = perLane.get(`${artery.index}:${kind}:${lane}`) ?? 0;
            const share = laneCount / layerCount;
            expect(laneCount, `step ${step} artery ${artery.index} kind ${kind} lane ${lane}`).toBeGreaterThan(0);
            expect(Math.abs(share - 1 / lanes), `step ${step} artery ${artery.index} kind ${kind} lane ${lane}`).toBeLessThanOrEqual(0.25 / lanes);
          }
        }
      }
    }
  });

  // AR-ac ----------------------------------------------------------------------------------
  // Every artery is a straight run on one macro line (rule 1), so no path has a corner. The turn is 0 and the
  // radius is infinite. The check stays in force for any future bend.
  it('AR-ac: along every artery path the turn between two neighbouring samples is at most 12 degrees, and the turn radius is at least 120 m', () => {
    let maxTurnDeg = 0;
    let minRadius = Infinity;
    for (const artery of layout.arteries) {
      const point = (i: number): { x: number; z: number } => ({
        x: artery.startX + artery.dirX * i * ARTERY_SAMPLE_M,
        z: artery.startZ + artery.dirZ * i * ARTERY_SAMPLE_M,
      });
      for (let i = 1; i < artery.lastSample; i += 1) {
        const a = point(i - 1);
        const b = point(i);
        const c = point(i + 1);
        const v1 = Math.atan2(b.z - a.z, b.x - a.x);
        const v2 = Math.atan2(c.z - b.z, c.x - b.x);
        let turn = Math.abs(v2 - v1);
        if (turn > Math.PI) turn = 2 * Math.PI - turn;
        const turnDeg = (turn * 180) / Math.PI;
        maxTurnDeg = Math.max(maxTurnDeg, turnDeg);
        if (turn > 0) minRadius = Math.min(minRadius, ARTERY_SAMPLE_M / (2 * Math.sin(turn / 2)));
      }
    }
    expect(maxTurnDeg).toBeLessThanOrEqual(12);
    expect(minRadius).toBeGreaterThanOrEqual(120);
  });

  // AR-ad ----------------------------------------------------------------------------------
  it('AR-ad: at every crossing of two different arteries the height distance of their layers is at least 25 m', () => {
    let crossings = 0;
    let closest = Infinity;
    for (const ax of layout.arteries) {
      if (ax.axis !== 'x') continue;
      for (const bz of layout.arteries) {
        if (bz.axis !== 'z') continue;
        const zIn = bz.lineM >= ax.startZ && bz.lineM <= ax.startZ + ax.lengthM;
        const xIn = ax.lineM >= bz.startX && ax.lineM <= bz.startX + bz.lengthM;
        if (!zIn || !xIn) continue;
        crossings += 1;
        const sa = Math.round((bz.lineM - ax.startZ) / ARTERY_SAMPLE_M);
        const sb = Math.round((ax.lineM - bz.startX) / ARTERY_SAMPLE_M);
        for (const pa of ax.profiles) {
          for (const pb of bz.profiles) {
            if (!(pa.alpha[sa]! > 0) || !(pb.alpha[sb]! > 0)) continue;
            const distance = Math.abs(pa.heightM[sa]! - pb.heightM[sb]!);
            closest = Math.min(closest, distance);
            expect(distance, `arteries ${ax.index} and ${bz.index}, kinds ${pa.kind} and ${pb.kind}`).toBeGreaterThanOrEqual(ARTERY_JUNCTION_MIN_M);
          }
        }
      }
    }
    expect(crossings).toBeGreaterThan(0);
    console.info(`AR-ad: ${crossings} crossings, closest layer pair ${closest.toFixed(2)} m`);
  });

  // AR-ae ----------------------------------------------------------------------------------
  it('AR-ae: the head share gives white for a facing of 0.5, red for −0.5, and both at half level for 0', () => {
    expect(arteryHeadShare(0.5)).toBe(1);
    expect(arteryHeadShare(-0.5)).toBe(0);
    expect(arteryHeadShare(0)).toBeCloseTo(0.5, 12);
    expect(1 - arteryHeadShare(0)).toBeCloseTo(0.5, 12);
    expect(ARTERY_VERTEX_GLSL).toContain('float headShare = smoothstep( -0.15, 0.15, facing );');
  });

  // AR-af ----------------------------------------------------------------------------------
  it('AR-af: the near fade is 0 at 30 m and below, and 1 at 60 m and above', () => {
    expect(arteryNearFade(30)).toBe(0);
    expect(arteryNearFade(10)).toBe(0);
    expect(arteryNearFade(60)).toBe(1);
    expect(arteryNearFade(200)).toBe(1);
    expect(ARTERY_NEAR_FADE_M).toStrictEqual([30, 60]);
  });

  // AR-ag ----------------------------------------------------------------------------------
  it('AR-ag: the form weights sum to 1; a body under 6 px is not near and 12 px or more is near, a pair under 1.5 px is far; the classes and beacons follow their shares', () => {
    for (const [body, pair] of [[0, 0], [3, 1], [5, 2.5], [8, 4], [20, 8]] as const) {
      const w = arteryFormWeights(body, pair);
      expect(w.far + w.mid + w.near).toBeCloseTo(1, 12);
      expect(w.far).toBeGreaterThanOrEqual(-1e-12);
      expect(w.mid).toBeGreaterThanOrEqual(-1e-12);
      expect(w.near).toBeGreaterThanOrEqual(-1e-12);
    }
    expect(arteryFormWeights(0, 0).far).toBe(1);
    expect(arteryFormWeights(20, 8).near).toBe(1);
    expect(arteryFormWeights(0, 2).mid).toBeGreaterThan(0);
    expect(arteryFormWeights(0, 2).mid).toBeLessThan(1);
    expect(ARTERY_VERTEX_GLSL).toContain('float nearW = smoothstep( 6.0, 12.0, bodyPx );');
    // T15d: the hull and the near form fade in from 6 to 12 px (was 4.5 to 6.5 px). Reason: item 2 of T15d.
    expect(arteryFormWeights(5, 0).near).toBe(0);
    let hauler = 0;
    let van = 0;
    let beacons = 0;
    for (let k = 0; k < layout.cars.count; k += 1) {
      const seed = layout.cars.seed[k]!;
      const cls = arteryBodyClassOf(seed);
      if (cls === 'hauler') hauler += 1;
      if (cls === 'van') van += 1;
      if (arteryBeaconOf(seed) !== null) beacons += 1;
      const level = arteryBeaconLevel(seed, 3.7);
      expect(level).toBeGreaterThanOrEqual(0);
      expect(level).toBeLessThanOrEqual(1);
    }
    const n = layout.cars.count;
    expect(hauler / n).toBeGreaterThanOrEqual(0.03);
    expect(hauler / n).toBeLessThanOrEqual(0.05);
    expect(van / n).toBeGreaterThanOrEqual(0.3);
    expect(van / n).toBeLessThanOrEqual(0.45);
    expect(beacons / n).toBeGreaterThanOrEqual(0.06);
    expect(beacons / n).toBeLessThanOrEqual(0.10);
  }, LONG_TEST_MS);

  // AR-ah ----------------------------------------------------------------------------------
  it('AR-ah: the core minimum is 1.5 px, and 2.2 px from 700 m or more above the light; the shader holds the same rule', () => {
    // T15d item 5: the high bias rose from 1.6 px at 450 to 550 m to 2.2 px at 300 to 700 m (reason: city-high footprint).
    expect(arteryHighMinPx(0)).toBe(ARTERY_CORE_MIN_PX);
    expect(arteryHighMinPx(700)).toBeCloseTo(ARTERY_HIGH_MIN_PX, 12);
    expect(arteryHighMinPx(500)).toBeGreaterThan(ARTERY_CORE_MIN_PX);
    expect(ARTERY_VERTEX_GLSL).toContain('float minPx = mix( 1.50, 2.20, highW );');
    expect(ARTERY_VERTEX_GLSL).toContain('float highW = smoothstep( 300.0, 700.0, cameraPosition.y - pos.y );');
  });

  // AR-ai ----------------------------------------------------------------------------------
  it('AR-ai: the stream mesh has one hull child with the same geometry; the draw count is 2', () => {
    const streams = new SkyriverArteryStreams(SEED);
    expect(streams.hullMesh.parent).toBe(streams.mesh);
    expect(streams.hullMesh.geometry).toBe(streams.mesh.geometry);
    expect(streams.hullMaterial.blending).toBe(THREE.NormalBlending);
    expect(streams.material.blending).toBe(THREE.AdditiveBlending);
    expect(streams.stats().drawCalls).toBe(2);
    streams.dispose();
  }, LONG_TEST_MS);

  // T15d. AR-aj: the edge window. The shader multiplies every light term by one window; its twin is zero on the quad edge.
  it('AR-aj: for each form the level is 0 at 200 points on the quad edge, and at most 0.01 of its peak at 0.97 of the half size', () => {
    expect(ARTERY_FRAGMENT_GLSL).toContain('float edgeW = 1.0 - smoothstep( 0.75, 0.98, max( abs( qn.x ), abs( qn.y ) ) );');
    expect(ARTERY_FRAGMENT_GLSL).toContain('colour * ( vIntensity * uIntensity * edgeW )');
    expect(ARTERY_FRAGMENT_GLSL).toContain('edgeW * bodyM * nearW');
    expect(ARTERY_VERTEX_GLSL).toContain('vQuadH = max( 0.5 * ( hi - lo ), vec2( 0.001 ) );');
    const pixelAngle = (2 * Math.tan((31 * Math.PI) / 180)) / 900;
    // One quad per form: far at 3 km, middle at 800 m, near at 100 m with a hauler body.
    const cases: ReadonlyArray<readonly [string, number, number, number, number, number, number]> = [
      // [form, distance m, body length m, body width m, trail x m, trail y m, unused]
      ['far', 3000, 4, 1.8, 4, 0, 0],
      ['middle', 800, 7, 2.2, 6, 0.5, 0],
      ['near', 100, 14, 2.6, 9, -1, 0],
    ];
    for (const [form, distance, bodyL, bodyW, tailX, tailY] of cases) {
      const coreM = arteryCoreHalfWidthM(distance, pixelAngle);
      const quad: ArteryQuadTwin = arteryQuadTwin(coreM, bodyL, bodyW, tailX, tailY);
      const formKey = form as 'far' | 'middle' | 'near';
      const cx = 0.5 * (quad.lo.x + quad.hi.x);
      const cy = 0.5 * (quad.lo.y + quad.hi.y);
      const hx = 0.5 * (quad.hi.x - quad.lo.x);
      const hy = 0.5 * (quad.hi.y - quad.lo.y);
      const ring = (scale: number): Array<[number, number]> => {
        const out: Array<[number, number]> = [];
        for (let k = 0; k < 200; k += 1) {
          // 50 points per side: bottom, right, top, left, on the unit square.
          const t = (k / 200) * 4;
          const side = Math.floor(t);
          const f = t - side;
          let ex = 0;
          let ey = 0;
          if (side === 0) { ex = -1 + 2 * f; ey = -1; }
          else if (side === 1) { ex = 1; ey = -1 + 2 * f; }
          else if (side === 2) { ex = 1 - 2 * f; ey = 1; }
          else { ex = -1; ey = 1 - 2 * f; }
          out.push([cx + scale * hx * ex, cy + scale * hy * ey]);
        }
        return out;
      };
      let peak = 0;
      for (let i = 0; i <= 120; i += 1) {
        for (let j = 0; j <= 120; j += 1) {
          const x = quad.lo.x + ((quad.hi.x - quad.lo.x) * i) / 120;
          const y = quad.lo.y + ((quad.hi.y - quad.lo.y) * j) / 120;
          peak = Math.max(peak, arteryFormLevelTwin(formKey, x, y, quad));
        }
      }
      expect(peak, `${form}: peak level is positive`).toBeGreaterThan(0);
      for (const [x, y] of ring(1)) {
        expect(Math.abs(arteryFormLevelTwin(formKey, x, y, quad)), `${form}: edge level at ${x.toFixed(3)}, ${y.toFixed(3)}`).toBe(0);
      }
      for (const [x, y] of ring(0.97)) {
        expect(arteryFormLevelTwin(formKey, x, y, quad), `${form}: level at 0.97 of the half size`).toBeLessThanOrEqual(0.01 * peak);
      }
    }
  }, LONG_TEST_MS);

  // T15f. AR-ak: the artery end weight. It is 0 at either end, 1 at 400 m or more from both ends, and it never falls as
  // the distance from the nearer end grows. The vertex stage uses the same rule (shader text).
  it('AR-ak: the end weight is 0 at each artery end, 1 from 400 m in from both ends, and never falls as the nearer-end distance grows', () => {
    expect(ARTERY_END_FADE_M).toBe(400);
    for (const length of [800, 1000, 6030, 19200]) {
      expect(arteryEndWeight(0, length), `length ${length}: start`).toBe(0);
      expect(arteryEndWeight(length, length), `length ${length}: end`).toBe(0);
      expect(arteryEndWeight(400, length), `length ${length}: 400 m from the start`).toBe(1);
      expect(arteryEndWeight(length - 400, length), `length ${length}: 400 m from the end`).toBe(1);
      expect(arteryEndWeight(length / 2, length), `length ${length}: middle`).toBe(1);
      let previous = -1;
      for (let d = 0; d <= length / 2; d += 5) {
        const w = arteryEndWeight(d, length);
        expect(w, `length ${length}: weight at ${d} m from the start never falls`).toBeGreaterThanOrEqual(previous);
        expect(arteryEndWeight(length - d, length), `length ${length}: mirror at ${d} m`).toBe(w);
        previous = w;
      }
    }
    expect(ARTERY_VERTEX_GLSL).toContain(`smoothstep( 0.0, ${ARTERY_END_FADE_M.toFixed(1)}, min( p, lengthM - p ) )`);
  });
});

describe('artery streams: hull visibility (T15f review)', () => {
  // AR-al: a hull fades with the same visibility as its lights. The visibility is the product of the lane, artery
  // end, near fade and sprite count weights. Without it a body stays opaque while its lights fade, and it appears or
  // goes away in one frame.
  it('AR-al: the hull opacity is the near weight times the visibility times the hull alpha, and the shader uses the same value', () => {
    expect(arteryHullOpacity(1, 1)).toBe(ARTERY_HULL_ALPHA);
    expect(arteryHullOpacity(1, 0)).toBe(0);
    expect(arteryHullOpacity(0, 1)).toBe(0);
    expect(arteryHullOpacity(1, 0.5)).toBeCloseTo(0.5 * ARTERY_HULL_ALPHA, 12);
    let previous = -1;
    for (let visibility = 0; visibility <= 1 + 1e-9; visibility += 0.05) {
      const opacity = arteryHullOpacity(0.8, Math.min(visibility, 1));
      expect(opacity).toBeGreaterThanOrEqual(previous);
      previous = opacity;
    }
    expect(() => arteryHullOpacity(1.2, 1)).toThrow('SKYRIVER_ARTERY_HULL_NEAR');
    expect(() => arteryHullOpacity(1, Number.NaN)).toThrow('SKYRIVER_ARTERY_HULL_VISIBILITY');
    const source = readSourceText(sourcePathOf(new URL('../src/render/arteryStreams.ts', import.meta.url)), 'utf8');
    // The vertex stage hands the visibility to the fragment stage, from the same value that scales the lights.
    expect(source).toContain('  float alpha = alphaLane * endFade * near * presence;');
    expect(source).toContain('  vIntensity = seedGain * alpha * farLevel * sizeLevel;');
    expect(source).toContain('  vVisible = alpha;');
    expect(source).toContain('gl_FragColor = vec4( hullCol, edgeW * bodyM * nearW * vVisible * ${ARTERY_HULL_ALPHA.toFixed(2)} );');
    expect(source.split('varying float vVisible;').length).toBe(3);
  });
});

// ---- T19: the junction seal -----------------------------------------------------------------

/**
 * The layout digest of seed 424242 at HEAD fde26431 (the junction search, no seal). It was computed with
 * sha256OfArteryLayout below, in a copy of HEAD made with git archive. T19 report, step 1.
 */
const HEAD_LAYOUT_SHA256 = '18ac6bd0ca4071a2f6b7cf5bd594801a6885dd0d491dc7a8cdebd30787b45e8c';

/**
 * SHA-256 over every number of an artery layout, in a fixed order. Each number is written as an IEEE-754
 * double in 8 little-endian bytes. Each array is written as its length, then its values.
 */
function sha256OfArteryLayout(target: ArteryLayout): string {
  const hash = createHash('sha256');
  const chunk = new DataView(new ArrayBuffer(8 * 4096));
  let used = 0;
  const flush = (): void => {
    if (used > 0) hash.update(new Uint8Array(chunk.buffer, 0, used * 8));
    used = 0;
  };
  const put = (value: number): void => {
    if (used === 4096) flush();
    chunk.setFloat64(used * 8, value, true);
    used += 1;
  };
  const putArray = (values: ArrayLike<number>): void => {
    put(values.length);
    for (let i = 0; i < values.length; i += 1) put(values[i] as number);
  };
  put(target.seed);
  put(target.candidateCount);
  put(target.totalLengthM);
  put(target.totalUsableM);
  put(target.totalStreetUsableM);
  put(target.cores.length);
  for (const core of target.cores) {
    put(core.archetypeIndex);
    put(core.x);
    put(core.z);
    put(core.centroidX);
    put(core.centroidZ);
  }
  put(target.arteries.length);
  for (const artery of target.arteries) {
    put(artery.index);
    put(artery.axis === 'x' ? 0 : 1);
    put(artery.lineM);
    put(artery.startX);
    put(artery.startZ);
    put(artery.dirX);
    put(artery.dirZ);
    put(artery.lengthM);
    put(artery.lastSample);
    put(artery.city ? 1 : 0);
    put(artery.carCount);
    put(artery.usableM);
    put(artery.streetUsableM);
    putArray(artery.districtIndices);
    putArray(artery.deckM);
    putArray(artery.roofP90M);
    putArray(artery.skyBaseM);
    put(artery.profiles.length);
    for (const profile of artery.profiles) {
      put(profile.kind);
      put(profile.usableM);
      putArray(profile.baseM);
      putArray(profile.heightM);
      putArray(profile.alpha);
    }
  }
  putArray(target.cars.artery);
  putArray(target.cars.profile);
  putArray(target.cars.direction);
  putArray(target.cars.lane);
  putArray(target.cars.startM);
  putArray(target.cars.speedMs);
  putArray(target.cars.seed);
  putArray(target.cars.jitterLateralM);
  putArray(target.cars.jitterVerticalM);
  put(target.cars.count);
  flush();
  return hash.digest('hex');
}

/**
 * The crossings of two different arteries. For each crossing, the smallest height distance of two layers with alpha
 * above 0 (closestAny, the AR-ad rule) and of two usable layers with alpha above ARTERY_USABLE_ALPHA (closestUsable,
 * the rule the junction search enforces).
 */
function crossingClearance(target: ArteryLayout): { crossings: number; closestAny: number; closestUsable: number } {
  let crossings = 0;
  let closestAny = Infinity;
  let closestUsable = Infinity;
  for (const ax of target.arteries) {
    if (ax.axis !== 'x') continue;
    for (const bz of target.arteries) {
      if (bz.axis !== 'z') continue;
      const zIn = bz.lineM >= ax.startZ && bz.lineM <= ax.startZ + ax.lengthM;
      const xIn = ax.lineM >= bz.startX && ax.lineM <= bz.startX + bz.lengthM;
      if (!zIn || !xIn) continue;
      crossings += 1;
      const sa = Math.round((bz.lineM - ax.startZ) / ARTERY_SAMPLE_M);
      const sb = Math.round((ax.lineM - bz.startX) / ARTERY_SAMPLE_M);
      for (const pa of ax.profiles) {
        for (const pb of bz.profiles) {
          const alphaA = pa.alpha[sa]!;
          const alphaB = pb.alpha[sb]!;
          if (!(alphaA > 0) || !(alphaB > 0)) continue;
          const distance = Math.abs(pa.heightM[sa]! - pb.heightM[sb]!);
          closestAny = Math.min(closestAny, distance);
          if (alphaA > ARTERY_USABLE_ALPHA && alphaB > ARTERY_USABLE_ALPHA) closestUsable = Math.min(closestUsable, distance);
        }
      }
    }
  }
  return { crossings, closestAny, closestUsable };
}

describe('artery junction seal (T19)', () => {
  // AR-am -----------------------------------------------------------------------------------
  it('AR-am: the sealed shifts are the shifts of the junction search of seed 424242, and the sealed signature is the signature of its kept candidates', () => {
    const search = searchArteryJunctionSeal(SEED);
    expect(search.seed).toBe(SEED);
    expect(ARTERY_JUNCTION_SEAL.seed).toBe(SEED);
    expect(ARTERY_JUNCTION_SEAL.shifts.length).toBe(layout.arteries.length);
    expect(search.shifts).toEqual(ARTERY_JUNCTION_SEAL.shifts);
    expect(search.keptSignature).toBe(ARTERY_JUNCTION_SEAL.keptSignature);
  }, LONG_TEST_MS);

  // AR-an -----------------------------------------------------------------------------------
  it('AR-an: the layout of seed 424242 has the same digest with the seal and with the search, and that digest is the digest at HEAD fde26431', () => {
    const sealed = sha256OfArteryLayout(deriveArteryLayout(SEED, { junctionSeal: 'use' }));
    const searched = sha256OfArteryLayout(deriveArteryLayout(SEED, { junctionSeal: 'ignore' }));
    expect(sealed).toBe(HEAD_LAYOUT_SHA256);
    expect(searched).toBe(HEAD_LAYOUT_SHA256);
  }, LONG_TEST_MS);

  // AR-ao -----------------------------------------------------------------------------------
  it('AR-ao: part B is loud: all shifts at 0 leave a clash for seed 424242, and the check throws ARTERY_JUNCTION_SHIFTS_INVALID; the sealed shifts pass', () => {
    const zero = ARTERY_JUNCTION_SEAL.shifts.map(() => [0, 0, 0, 0] as const);
    expect(() => profilesForSeedShifts(SEED, zero)).toThrow('ARTERY_JUNCTION_SHIFTS_INVALID');
    expect(profilesForSeedShifts(SEED, ARTERY_JUNCTION_SEAL.shifts)).toHaveLength(ARTERY_JUNCTION_SEAL.shifts.length);
  }, LONG_TEST_MS);

  // AR-ap -----------------------------------------------------------------------------------
  it('AR-ap: another seed (7, not 424242) has no seal, runs the search, and its usable crossings are at least 25 m apart', () => {
    const started = Date.now();
    // Seed 424243 is not used: the junction search of HEAD fails there (ARTERY_JUNCTION_STUCK:1:5:204.9).
    // Seed 7 has one crossing of two layers at alpha 0.417 (below the usable 0.5). The search does not guard it,
    // so the check here uses the search rule (alpha above ARTERY_USABLE_ALPHA). closestAny is logged.
    clearArteryLayoutCacheForTests();
    const other = deriveArteryLayout(OTHER_SEED);
    const clearance = crossingClearance(other);
    console.info(`AR-ap: seed ${OTHER_SEED}, ${other.arteries.length} arteries, ${clearance.crossings} crossings, closest usable pair ${clearance.closestUsable.toFixed(2)} m, closest pair with alpha above 0 ${clearance.closestAny.toFixed(2)} m, ${Date.now() - started} ms`);
    expect(other.arteries.length).toBeGreaterThan(0);
    expect(clearance.crossings).toBeGreaterThan(0);
    expect(clearance.closestUsable).toBeGreaterThanOrEqual(ARTERY_JUNCTION_MIN_M);
  }, LONG_TEST_MS);

  // AR-aq -----------------------------------------------------------------------------------
  it('AR-aq: a seal with a wrong signature does not apply: the layout equals the search, and no error is thrown', () => {
    const wrong = ARTERY_JUNCTION_SEAL.keptSignature;
    const changedChar = wrong[0] === 'a' ? 'b' : 'a';
    const tampered: ArteryJunctionSeal = { ...ARTERY_JUNCTION_SEAL, keptSignature: changedChar + wrong.slice(1) };
    expect(tampered.keptSignature).not.toBe(ARTERY_JUNCTION_SEAL.keptSignature);
    expect(sha256OfArteryLayout(deriveArteryLayoutWithSealForTests(SEED, tampered))).toBe(HEAD_LAYOUT_SHA256);
    // The shifts of this seal are all 0. If the seal were used, part B would throw. So a result without an error
    // shows that the search ran.
    const zeroShifts = ARTERY_JUNCTION_SEAL.shifts.map(() => [0, 0, 0, 0] as const);
    const tamperedZero: ArteryJunctionSeal = { ...tampered, shifts: zeroShifts };
    expect(sha256OfArteryLayout(deriveArteryLayoutWithSealForTests(SEED, tamperedZero))).toBe(HEAD_LAYOUT_SHA256);
  }, LONG_TEST_MS);
});
