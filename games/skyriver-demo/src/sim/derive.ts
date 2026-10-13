/**
 * @file derive.ts — seeded city and traffic derivations, as plain data.
 *
 * Plan anchors (.plans/skyriver-syncplay-demo.html, .plans/open-city.html):
 *   Design "Sim ↔ render split" — city layout is cached once at boot and never evaluated inside
 *     step(); traffic transforms are presentation-derived and never feed simulation.
 *   Design "Identity & session config" — the seed drives all derive* functions, so a peer or replay
 *     reproduces the same city and traffic.
 *   R1 — open world model: seeded block field with landmarks, plaza voids, deep fog floor (-2600m).
 *   R3 — free flight with mass invariant: block-box collision, shield pulse, deterministic deflection.
 *   D1 — open block field replaces two walls; 12.8 km warp loop survives as tour/stream backbone.
 *   D2 — authoritative box set: block boxes generated in derive.ts, digest equality across sim, oracle, presentation.
 *   D3 — deliberate sim-contract procedure for identity hashes and fixture re-records.
 *
 * These results are presentation inputs, not simulation state: nothing here is checksummed. They are
 * still pure functions of the seed, because every peer must see the same city. No renderer types
 * appear in this file — T3/T4 turn this data into instanced geometry.
 *
 * API anchors (games/skyriver-demo/node_modules/@series-inc/rundot-syncplay):
 *   dist/index.d.ts    — root entry exports DeterministicRandom, fbm2D and createDeterministicMath.
 *   dist/noise.d.ts    — fbm2D(math, xFixed, yFixed, seed, octaves) → fixed value in [-scale, scale].
 *   dist/random.d.ts   — DeterministicRandom.fork(label) gives an independent labelled sub-stream.
 */
import { DeterministicRandom, createDeterministicMath, fbm2D } from '@series-inc/rundot-syncplay';

import { CANYON_LOOP_LENGTH_M } from '../render/canyonWarp';
import { autopilotTrackPose, createFlightPresenter, type TrackPose } from '../render/flightPresentation';
import {
  CHASE_BOOST_SHAKE_M,
  CHASE_DISTANCE_M,
  CHASE_HEIGHT_M,
  CHASE_MIN_ALTITUDE_M,
  CHASE_PITCH_MAX_TURNS,
  CHASE_SPEED_PULLBACK_M,
  createCameraPoseScratch,
  writeCameraPose,
} from '../render/cameraRig';
import { projectSkyriverState, interpolateSkyriverFlight } from './presentation';
import type { SkyriverRenderState } from './session';
import {
  advanceState,
  CHASM_BOUNDS,
  createInitialState,
  deriveFlightPath,
  samplePath,
  type SkyriverSimConfig,
} from './systemsCore';
import { SKYRIVER_NEUTRAL_INPUT } from './input';

const FIXED_SCALE = 1_000_000;
const math = createDeterministicMath(FIXED_SCALE);

/** Hard ceiling on the tower list. The canyon is a fixed grid, so this is a guard, not a budget. */
export const MAX_CITY_TOWERS = 256;

/** Deep fog base level for the open city: no ground plane exists. */
export const SKYRIVER_CITY_VOID_BASE_Y = -2600;

/** Grid spacing between tower centres, metres. */
const CITY_CELL_M = 320;
/** Distance from the chasm centreline to the first column of towers. */
const CITY_WALL_OFFSET_M = 560;
const CITY_COLUMNS_PER_SIDE = 4;
const CITY_ROWS = 11;

const TOWER_MIN_FOOTPRINT_M = 120;
const TOWER_FOOTPRINT_SPAN_M = 120;
const TOWER_MIN_HEIGHT_M = 240;
const TOWER_MAX_HEIGHT_M = 1900;
/** Share of the height taken from the large-scale skyline noise; the rest is per-tower variation. */
const TOWER_SKYLINE_WEIGHT = 0.7;
const CITY_NOISE_OCTAVES = 4;
/** Grid-to-noise scale: one cell is this far across the noise field. */
const CITY_NOISE_STEP = 0.6;

/** Brutalist concretes, with two sparse neon-lit accents (plan R3: "sparse neon"). */
const TOWER_TINTS: readonly number[] = Object.freeze([
  0x8d8f91,
  0x7a7d80,
  0x696d71,
  0x9aa0a4,
  0x585c60,
  0x2e6f8e,
  0x8e3a63,
]);
const TOWER_TINT_WEIGHTS: readonly number[] = Object.freeze([22, 22, 20, 16, 14, 3, 3]);

export const TRAFFIC_BAND_COUNT = 8;
export const TRAFFIC_ARCHETYPE_COUNT = 3;
export const TRAFFIC_MIN_ALTITUDE_M = 200;
export const TRAFFIC_MAX_ALTITUDE_M = 1600;
/** Headroom above the plan's top quality tier of 2,400 cars. */
export const TRAFFIC_MAX_CARS = 4096;

const TRAFFIC_BAND_SPACING_M = (TRAFFIC_MAX_ALTITUDE_M - TRAFFIC_MIN_ALTITUDE_M) / (TRAFFIC_BAND_COUNT - 1);
const TRAFFIC_ALTITUDE_JITTER_M = 60;
const TRAFFIC_MIN_SPEED_MPS = 30;
const TRAFFIC_SPEED_SPAN_MPS = 60;
/** Phase denominator. A power of two keeps every phase exactly representable and strictly below 1. */
const TRAFFIC_PHASE_STEPS = 65_536;

export interface SkyriverTower {
  readonly x: number;
  readonly z: number;
  readonly width: number;
  readonly depth: number;
  readonly height: number;
  /** Packed 0xRRGGBB. Plain data: the renderer owns colour objects. */
  readonly tint: number;
}

export interface SkyriverBlockBox {
  readonly id: number;
  readonly minX: number;
  readonly maxX: number;
  readonly minY: number;
  readonly maxY: number;
  readonly minZ: number;
  readonly maxZ: number;
}

export interface SkyriverCityLayout {
  readonly seed: number;
  readonly cell: number;
  readonly maxHeight: number;
  readonly towers: readonly SkyriverTower[];
  readonly boxes: readonly SkyriverBlockBox[];
}

export interface SkyriverTrafficParams {
  readonly seed: number;
  readonly count: number;
  /** Altitude band index, 0 .. TRAFFIC_BAND_COUNT - 1. */
  readonly band: Uint8Array;
  /** Lateral offset within the band, -1 .. 1. */
  readonly lane: Float32Array;
  /** Metres per second; the sign is the direction of travel along the band. */
  readonly speed: Float32Array;
  /** Position along the band at t = 0, in [0, 1). */
  readonly phase: Float32Array;
  /** Instanced mesh archetype, 0 .. TRAFFIC_ARCHETYPE_COUNT - 1. */
  readonly archetype: Uint8Array;
  /** Metres, banded across TRAFFIC_MIN_ALTITUDE_M .. TRAFFIC_MAX_ALTITUDE_M. */
  readonly altitude: Float32Array;
}

function fail(code: string): never {
  throw new Error(code);
}

function assertSeed(seed: number): void {
  if (!Number.isInteger(seed) || seed < 0 || seed > 0xffffffff) fail('SKYRIVER_SEED_INVALID');
}

function clamp(value: number, min: number, max: number): number {
  if (value < min) return min;
  if (value > max) return max;
  return value;
}

/**
 * Derives authoritative block boxes for the open city model.
 * Pure function of seed, producing solid district blocks and landmark towers
 * with deep fog bottoms (minY = SKYRIVER_CITY_VOID_BASE_Y = -2600m), plaza voids,
 * and strict clearance from the tour tube and spawn point.
 */
const blockBoxCache = new Map<number, readonly SkyriverBlockBox[]>();
const BLOCK_BOX_CACHE_LIMIT = 16;

export function deriveBlockBoxes(seed: number): readonly SkyriverBlockBox[] {
  assertSeed(seed);
  const cached = blockBoxCache.get(seed);
  if (cached) return cached;
  assertSeed(seed);
  const random = new DeterministicRandom(seed).fork('skyriver.blockboxes');
  const path = deriveFlightPath(seed);
  const start = samplePath(path, 0);

  const pathPts: { readonly x: number; readonly y: number; readonly z: number }[] = [];
  for (let t = 0; t < path.count; t += 0.2) {
    pathPts.push(samplePath(path, t));
  }

  const tourHullPts: { readonly x: number; readonly y: number; readonly z: number }[] = [];
  const tourCamPts: { readonly x: number; readonly y: number; readonly z: number }[] = [];
  const pose: TrackPose = { cutFade: 0, v: 0, lateral: 0, x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0 };
  const camera = createCameraPoseScratch();

  for (let u = 0; u < CANYON_LOOP_LENGTH_M; u += 4) {
    autopilotTrackPose(u, pose);
    if (Math.abs(pose.x) > 450 || Math.abs(pose.z) > 450) continue;
    tourHullPts.push({ x: pose.x, y: pose.y, z: pose.z });

    for (const speed of [40, 260]) {
      for (const boostT of [0, 1]) {
        for (const orbitYaw of [-0.1, 0, 0.1]) {
          const flight = {
            x: pose.x,
            y: pose.y,
            z: pose.z,
            yaw: pose.yaw,
            pitch: pose.pitch,
            speed,
            mode: 0 as const,
            autopilotT: 0,
            boostT,
            roll: pose.roll,
          };
          writeCameraPose(camera, flight, { orbitYaw, orbitPitch: 0 });
          tourCamPts.push({ x: camera.position.x, y: camera.position.y, z: camera.position.z });
        }
      }
    }
  }

  // Clear the full camera swing at each tube point. Include wall pullback and boost shake.
  const cameraRadiusM = 8;
  const maxBoomM = CHASE_DISTANCE_M + CHASE_SPEED_PULLBACK_M + 14;
  const swingRadiusM = maxBoomM + CHASE_BOOST_SHAKE_M + cameraRadiusM + 4;
  const cameraDropM = maxBoomM * (Math.sin(CHASE_PITCH_MAX_TURNS * Math.PI * 2) + 0.6)
    - CHASE_HEIGHT_M + CHASE_BOOST_SHAKE_M;
  const swingRoof = (y: number): number => Math.max(CHASE_MIN_ALTITUDE_M, y - cameraDropM)
    - cameraRadiusM - 4;

  const flightTubePts = [...pathPts, ...tourHullPts];
  const cands: { bMinX: number; bMaxX: number; bMinZ: number; bMaxZ: number; height: number }[] = [];
  for (let x = -300; x <= 300; x += 75) {
    for (let z = -320; z <= 320; z += 75) {
      const cx = x + random.nextInt(-10, 10);
      const cz = z + random.nextInt(-10, 10);
      const width = random.nextInt(32, 48);
      const depth = random.nextInt(32, 48);
      const isLandmark = random.nextInt(0, 5) === 0;
      let height = isLandmark ? random.nextInt(1800, 2200) : random.nextInt(400, 1600);

      if (Math.hypot(cx, cz) < 95) continue;
      if (Math.hypot(cx - start.x, cz - start.z) < 45) continue;

      const bMinX = cx - width / 2;
      const bMaxX = cx + width / 2;
      const bMinZ = cz - depth / 2;
      const bMaxZ = cz + depth / 2;

      let hit = false;
      for (const pt of pathPts) {
        const dx = Math.max(0, Math.max(bMinX - pt.x, pt.x - bMaxX));
        const dy = Math.max(0, Math.max(SKYRIVER_CITY_VOID_BASE_Y - pt.y, pt.y - height));
        const dz = Math.max(0, Math.max(bMinZ - pt.z, pt.z - bMaxZ));
        if (Math.hypot(dx, dy, dz) < 32) {
          hit = true;
          break;
        }
      }
      if (hit) continue;

      for (const pt of flightTubePts) {
        const dx = Math.max(0, Math.max(bMinX - pt.x, pt.x - bMaxX));
        const dz = Math.max(0, Math.max(bMinZ - pt.z, pt.z - bMaxZ));
        if (Math.hypot(dx, dz) < swingRadiusM) {
          height = Math.min(height, swingRoof(pt.y));
        }
      }

      for (const pt of tourCamPts) {
        const dx = Math.max(0, Math.max(bMinX - pt.x, pt.x - bMaxX));
        const dz = Math.max(0, Math.max(bMinZ - pt.z, pt.z - bMaxZ));
        if (Math.hypot(dx, dz) < 14) {
          if (pt.y - 14 < height) height = pt.y - 14;
        }
      }

      if (height < 200) continue;

      cands.push({ bMinX, bMaxX, bMinZ, bMaxZ, height: Math.floor(height) });
    }
  }

  let activeBoxes: readonly SkyriverBlockBox[] = cands.map((c, id) => Object.freeze({
    id,
    minX: c.bMinX,
    maxX: c.bMaxX,
    minY: SKYRIVER_CITY_VOID_BASE_Y,
    maxY: c.height,
    minZ: c.bMinZ,
    maxZ: c.bMaxZ,
  }));

  const clock = createFlightPresenter(seed);
  clock.resetTimeline(1);
  const lapTicks = Math.round(clock.trackLength * 30 / clock.autopilotSpeedMps);
  const toggles = Array.from({ length: 16 }, (_, i) => Math.max(1, Math.round((i + 0.5) / 16 * lapTicks)));

  let converged = false;
  for (let pass = 0; pass < 16; pass += 1) {
    const transitionHullPts: { readonly x: number; readonly y: number; readonly z: number }[] = [];
    const transitionCamPts: { readonly x: number; readonly y: number; readonly z: number }[] = [];

    // Steered bounds traces (r29bBounds)
    for (const direction of [-1, 1]) {
      const config: SkyriverSimConfig = {
        seed,
        startMode: 0,
        path,
        boxes: activeBoxes,
      };
      const presenter = createFlightPresenter(seed);
      presenter.resetTimeline(1);
      let previous = createInitialState(config);

      for (let tick = 1; tick <= 720; tick += 1) {
        const yawGoal = direction * (tick < 550 ? 0.25 : -0.25);
        const yawDelta = yawGoal - previous.flight.yaw;
        const wrappedYaw = yawDelta - Math.round(yawDelta);
        const input = tick <= 62
          ? { ...SKYRIVER_NEUTRAL_INPUT, throttle: 1, yawRate: direction, pitchRate: 1 }
          : tick >= 620
            ? { ...SKYRIVER_NEUTRAL_INPUT, modeToggle: tick === 630 }
            : {
                throttle: 1,
                yawRate: Math.max(-1, Math.min(1, Math.round((wrappedYaw / 0.004) * 100) / 100)),
                pitchRate: Math.max(-1, Math.min(1, Math.round((((tick < 550 ? -0.15 : 0.15) - previous.flight.pitch) / 0.002) * 100) / 100)),
                boost: tick <= 600,
                modeToggle: tick === 63,
              };
        const current = advanceState(previous, [input], config);
        const p = projectSkyriverState(previous, null);
        const c = projectSkyriverState(current, previous);
        const frame: SkyriverRenderState = {
          tick: c.tick,
          previous: p,
          current: c,
          ...interpolateSkyriverFlight(p, c, 0.5),
          localSlot: 0,
          status: 'offline',
        };
        if (p.flight.mode !== c.flight.mode) {
          presenter.observeModeEdge(frame, 1);
        }
        const drawnPose = presenter.present(frame, 1);
        transitionHullPts.push({ x: drawnPose.x, y: drawnPose.y, z: drawnPose.z });
        previous = current;
      }
    }

    // Clear interrupted handoffs through the next free-flight interval.
    for (const edges of [[600, 610, 620], [600, 740, 750]]) {
      const config: SkyriverSimConfig = { seed, startMode: 0, path, boxes: activeBoxes };
      const presenter = createFlightPresenter(seed);
      presenter.resetTimeline(1);
      let previous = createInitialState(config);
      for (let tick = 1; tick <= 1200; tick += 1) {
        const current = advanceState(previous, [{ ...SKYRIVER_NEUTRAL_INPUT, modeToggle: edges.includes(tick) }], config);
        const p = projectSkyriverState(previous, null);
        const c = projectSkyriverState(current, previous);
        const frame: SkyriverRenderState = {
          tick: c.tick,
          previous: p,
          current: c,
          ...interpolateSkyriverFlight(p, c, 0.5),
          localSlot: 0,
          status: 'offline',
        };
        if (p.flight.mode !== c.flight.mode) presenter.observeModeEdge(frame, 1);
        const drawnPose = presenter.present(frame, 1);
        transitionHullPts.push({ x: drawnPose.x, y: drawnPose.y, z: drawnPose.z });
        writeCameraPose(camera, drawnPose, frame.camera, {
          boost: drawnPose.boostVisual,
          time: (frame.current.tick + frame.alpha) / 30,
        });
        transitionCamPts.push({ x: camera.position.x, y: camera.position.y, z: camera.position.z });
        previous = current;
      }
    }

    for (const startMode of ['autopilot', 'freefly'] as const) {
      const simConfig: SkyriverSimConfig = {
        seed,
        startMode: startMode === 'autopilot' ? 0 : 1,
        path,
        boxes: activeBoxes,
      };
      const prefix = [createInitialState(simConfig)];
      const maxToggle = Math.max(...toggles);
      for (let tick = 1; tick < maxToggle; tick += 1) {
        prefix.push(advanceState(prefix[tick - 1]!, [SKYRIVER_NEUTRAL_INPUT], simConfig));
      }

      for (const toggle of toggles) {
        let previous = prefix[toggle - 1]!;
        const presenter = createFlightPresenter(seed);
        presenter.resetTimeline(1);

        for (let tick = toggle; tick <= toggle + 75; tick += 1) {
          const current = advanceState(previous, [{ ...SKYRIVER_NEUTRAL_INPUT, modeToggle: tick === toggle }], simConfig);
          const p = projectSkyriverState(previous, null);
          const c = projectSkyriverState(current, previous);
          const frame: SkyriverRenderState = {
            tick: c.tick,
            previous: p,
            current: c,
            ...interpolateSkyriverFlight(p, c, 0.5),
            localSlot: 0,
            status: 'offline',
          };
          if (frame.previous.flight.mode !== frame.current.flight.mode) {
            presenter.observeModeEdge(frame, 1);
          }
          const drawnPose = presenter.present(frame, 1);
          transitionHullPts.push({ x: drawnPose.x, y: drawnPose.y, z: drawnPose.z });
          writeCameraPose(camera, drawnPose, frame.camera, {
            boost: drawnPose.boostVisual,
            time: (frame.current.tick + frame.alpha) / 30,
          });
          transitionCamPts.push({ x: camera.position.x, y: camera.position.y, z: camera.position.z });
          previous = current;
        }
      }
    }

    let modified = false;
    const nextBoxes: SkyriverBlockBox[] = [];

    for (const box of activeBoxes) {
      let h = box.maxY;
      for (const pt of transitionHullPts) {
        const dx = Math.max(0, Math.max(box.minX - pt.x, pt.x - box.maxX));
        const dz = Math.max(0, Math.max(box.minZ - pt.z, pt.z - box.maxZ));
        if (Math.hypot(dx, dz) < swingRadiusM) {
          if (swingRoof(pt.y) < h) {
            h = swingRoof(pt.y);
            modified = true;
          }
        }
      }

      for (const pt of transitionCamPts) {
        const dx = Math.max(0, Math.max(box.minX - pt.x, pt.x - box.maxX));
        const dz = Math.max(0, Math.max(box.minZ - pt.z, pt.z - box.maxZ));
        if (Math.hypot(dx, dz) < 8) {
          if (pt.y - 8.1 < h) {
            h = pt.y - 8.1;
            modified = true;
          }
        }
      }

      if (h >= 200) {
        nextBoxes.push(Object.freeze({
          id: nextBoxes.length,
          minX: box.minX,
          maxX: box.maxX,
          minY: SKYRIVER_CITY_VOID_BASE_Y,
          // Round down to whole metres to retain clearance and stable collision heights.
          maxY: Math.floor(h),
          minZ: box.minZ,
          maxZ: box.maxZ,
        }));
      } else {
        modified = true;
      }
    }

    activeBoxes = Object.freeze(nextBoxes);
    if (!modified) {
      converged = true;
      break;
    }
  }

  if (!converged) fail('SKYRIVER_BLOCK_CLEARANCE_NOT_CONVERGED');
  if (blockBoxCache.size >= BLOCK_BOX_CACHE_LIMIT) {
    const oldest = blockBoxCache.keys().next();
    if (!oldest.done) blockBoxCache.delete(oldest.value);
  }
  blockBoxCache.set(seed, activeBoxes);
  return activeBoxes;
}

export function deriveCityLayout(seed: number): SkyriverCityLayout {
  assertSeed(seed);
  const random = new DeterministicRandom(seed).fork('skyriver.city');
  const towers: SkyriverTower[] = [];

  for (let side = 0; side < 2; side += 1) {
    const sign = side === 0 ? -1 : 1;
    for (let column = 0; column < CITY_COLUMNS_PER_SIDE; column += 1) {
      for (let row = 0; row < CITY_ROWS; row += 1) {
        const centreX = sign * (CITY_WALL_OFFSET_M + column * CITY_CELL_M);
        const centreZ = (row - (CITY_ROWS - 1) / 2) * CITY_CELL_M;

        const width = TOWER_MIN_FOOTPRINT_M + random.nextInt(0, TOWER_FOOTPRINT_SPAN_M);
        const depth = TOWER_MIN_FOOTPRINT_M + random.nextInt(0, TOWER_FOOTPRINT_SPAN_M);

        // Large-scale skyline: fbm over the grid, remapped from [-1, 1] to [0, 1].
        const noiseX = Math.round((side * CITY_COLUMNS_PER_SIDE + column) * CITY_NOISE_STEP * FIXED_SCALE);
        const noiseZ = Math.round(row * CITY_NOISE_STEP * FIXED_SCALE);
        const skyline = clamp((fbm2D(math, noiseX, noiseZ, seed, CITY_NOISE_OCTAVES) / FIXED_SCALE + 1) / 2, 0, 1);
        const variation = random.nextInt(0, 1000) / 1000;
        const grade = skyline * TOWER_SKYLINE_WEIGHT + variation * (1 - TOWER_SKYLINE_WEIGHT);
        const height = clamp(
          TOWER_MIN_HEIGHT_M + grade * (TOWER_MAX_HEIGHT_M - TOWER_MIN_HEIGHT_M),
          TOWER_MIN_HEIGHT_M,
          TOWER_MAX_HEIGHT_M,
        );

        // The corridor must stay clear: push the slab out if its half-width would intrude.
        const minimumCentre = CHASM_BOUNDS.maxX + width / 2;
        const x = Math.abs(centreX) < minimumCentre ? sign * minimumCentre : centreX;

        towers.push({ x, z: centreZ, width, depth, height, tint: pickTint(random) });
      }
    }
  }

  if (towers.length > MAX_CITY_TOWERS) fail('SKYRIVER_CITY_TOWER_OVERFLOW');

  const boxes = deriveBlockBoxes(seed);
  return { seed, cell: CITY_CELL_M, maxHeight: TOWER_MAX_HEIGHT_M, towers, boxes };
}

function pickTint(random: DeterministicRandom): number {
  const tint = random.weighted(TOWER_TINTS, TOWER_TINT_WEIGHTS);
  if (!Number.isInteger(tint) || tint < 0 || tint > 0xffffff) fail('SKYRIVER_CITY_TINT_INVALID');
  return tint;
}

/**
 * Derives per-car traffic parameters into typed arrays, one entry per car.
 *
 * Bands are assigned round-robin so every altitude layer is populated at any car count, which is what
 * makes the stacked free-flight layers read as layers. Traffic never feeds simulation, so T4 can
 * evaluate these at interpolated time (tick + renderAlpha) for smooth 60 Hz motion over a 30 Hz sim.
 */
export function deriveTrafficParams(seed: number, count: number): SkyriverTrafficParams {
  assertSeed(seed);
  if (!Number.isInteger(count) || count < 1 || count > TRAFFIC_MAX_CARS) {
    fail('SKYRIVER_TRAFFIC_COUNT_INVALID');
  }

  const random = new DeterministicRandom(seed).fork('skyriver.traffic');
  const band = new Uint8Array(count);
  const lane = new Float32Array(count);
  const speed = new Float32Array(count);
  const phase = new Float32Array(count);
  const archetype = new Uint8Array(count);
  const altitude = new Float32Array(count);

  for (let car = 0; car < count; car += 1) {
    const carBand = car % TRAFFIC_BAND_COUNT;
    band[car] = carBand;
    // Even bands run one way, odd bands the other: counter-flowing streams, no road surfaces.
    const direction = carBand % 2 === 0 ? 1 : -1;
    lane[car] = random.nextInt(-1000, 1000) / 1000;
    speed[car] = direction * (TRAFFIC_MIN_SPEED_MPS + random.nextInt(0, TRAFFIC_SPEED_SPAN_MPS));
    phase[car] = random.nextInt(0, TRAFFIC_PHASE_STEPS - 1) / TRAFFIC_PHASE_STEPS;
    archetype[car] = random.nextInt(0, TRAFFIC_ARCHETYPE_COUNT - 1);
    const jitter = random.nextInt(-TRAFFIC_ALTITUDE_JITTER_M, TRAFFIC_ALTITUDE_JITTER_M);
    altitude[car] = clamp(
      TRAFFIC_MIN_ALTITUDE_M + carBand * TRAFFIC_BAND_SPACING_M + jitter,
      TRAFFIC_MIN_ALTITUDE_M,
      TRAFFIC_MAX_ALTITUDE_M,
    );
  }

  return { seed, count, band, lane, speed, phase, archetype, altitude };
}
