// @lab-runtime r29RunnerEvents.test.ts#ingests both mode edges and preserves all drawn poses at 15 Hz
// The state case checks real vehicle presentation and mode transitions.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import baseline from './fixtures/r29-baseline.json';
import cameraBaseline from './fixtures/r29-camera-baseline.json';
import simControl from './fixtures/r29b-sim-control.json';
import exportsBefore from './fixtures/r29-exports.json';
import * as trafficExports from '../src/render/traffic';
import * as shuttleExports from '../src/render/shuttle';
import * as flightExports from '../src/render/flightPresentation';
import { skyriverQualityFor, SkyriverQualityTier } from '../src/render/scene';
import { createSkyriverTraffic, TRAFFIC_QUALITY_TIERS } from '../src/render/traffic';
import { createSkyriverShuttle, SHUTTLE_NOZZLE_ROOTS_LOCAL } from '../src/render/shuttle';
import { createFlightPresenter, createWorldWakeSamples, sampleWorldWake, SHUTTLE_DRAW_PITCH_SHARE } from '../src/render/flightPresentation';
import { CLEARANCE_SHUTTLE_RADIUS_M } from '../src/render/clearance';
import { CANYON_LOOP_LENGTH_M } from '../src/render/canyonWarp';
import {
  deriveFlightPath, createSkyriverSimConfig, createInitialState, advanceState,
  skyriverTourArcMps, skyriverTourCruiseMps,
  SKYRIVER_TOUR_PRESENTATION_SHARE, SKYRIVER_TOUR_REFERENCE_SPEED_MPS,
  type SkyriverMode, type SkyriverFlight, type SkyriverContactPoint, type SkyriverState,
} from '../src/sim/systems';
import { SKYRIVER_NEUTRAL_INPUT } from '../src/sim/input';
import { projectSkyriverState } from '../src/sim/runtime';
import type { SkyriverProjection } from '../src/sim/runtime';
import { interpolateSkyriverFlight } from '../src/sim/session';
import type { SkyriverRenderState } from '../src/sim/session';
import { skyriverDeclaredStageRole } from '../src/render/stageRoles';
import { createCameraPoseScratch, writeCameraPose, SKYRIVER_CAMERA_NO_SOLID_PLANNING } from '../src/render/cameraRig';
import { SKYRIVER_SIM_SOURCE_ROOT } from '../src/sim/identity';
import { SKYRIVER_SIM_MODULE_MANIFEST } from '../src/sim/module-manifest';


const cameraHullReachM = (() => {
  const shuttle = createSkyriverShuttle();
  try { return shuttle.hullReachM; } finally { shuttle.dispose(); }
})();

type FixtureSample = typeof baseline.samples[number];
/**
 * The canonical projection shape, taken from the one place the fixture carries a real corner.
 *
 * A deflection belongs to the tick that turned, so only `contactSamples[].current` holds a
 * non-empty `contactPath`: 75 of 75 rows there, against 0 of 204 neutral samples and 0 of the
 * 75 `previous` projections. Reading the element type from there keeps the corner fields typed
 * without a hand-written shape and without a cast, and an empty `contactPath` stays assignable.
 */
type FixtureProjection = typeof baseline.contactSamples[number]['current'];
/** Just the part of a sample the frame builder needs. Both cohorts satisfy it. */
interface FixtureFrameSample {
  readonly seed: number;
  readonly tick: number;
  readonly alpha: number;
  readonly previous: FixtureProjection;
  readonly current: FixtureProjection;
}

/** The fixture is a boundary. Narrow the discrete mode at run time, never with a cast. */
function fixtureMode(value: number): SkyriverMode {
  if (value === 0) return 0;
  if (value === 1) return 1;
  throw new Error(`R29_FIXTURE_MODE:${value}`);
}
function fixtureBoostEdge(value: string | null): 'start' | 'end' | undefined {
  if (value === null) return undefined;
  if (value === 'start' || value === 'end') return value;
  throw new Error(`R29_FIXTURE_BOOST_EDGE:${value}`);
}
function fixtureFlight(row: FixtureProjection['flight']): SkyriverFlight {
  return { x: row.x, y: row.y, z: row.z, yaw: row.yaw, pitch: row.pitch, speed: row.speed,
    mode: fixtureMode(row.mode), routeU: row.routeU, boostT: row.boostT, freeWeight: row.freeWeight };
}
function fixtureContactPath(rows: FixtureProjection['contactPath']): readonly SkyriverContactPoint[] {
  return rows.map(point => ({ x: point.x, y: point.y, z: point.z, t: point.t }));
}
/** Build the canonical projection the runner builds, with its real contact path. */
function fixtureProjection(row: FixtureProjection): SkyriverProjection {
  const boostEdge = fixtureBoostEdge(row.boostEdge);
  const contactSnap: unknown = Reflect.get(row, 'contactSnap');
  if (typeof contactSnap !== 'boolean') throw new Error('R29_CONTACT_SNAP_FIXTURE_MISSING');
  return {
    tick: row.tick,
    flight: fixtureFlight(row.flight),
    camera: { orbitYaw: row.camera.orbitYaw, orbitPitch: row.camera.orbitPitch },
    contactPath: fixtureContactPath(row.contactPath),
    contactSnap,
    ...(row.modeChanged ? { modeChanged: true as const } : {}),
    ...(boostEdge === undefined ? {} : { boostEdge }),
    ...(row.shieldPulse ? { shieldPulse: true as const } : {}),
  };
}
/**
 * The app frame. It carries the real interpolated flight, not the current tick's
 * discrete state, so a sample at alpha 0.5 exercises the interpolation the renderer
 * really receives.
 */
function frame(sample: FixtureFrameSample, alpha = sample.alpha): SkyriverRenderState {
  const previous = fixtureProjection(sample.previous);
  const current = fixtureProjection(sample.current);
  const interpolation = interpolateSkyriverFlight(previous, current, alpha);
  return { tick: current.tick, alpha: interpolation.alpha, previous, current,
    flight: interpolation.flight, camera: interpolation.camera, localSlot: 0, status: 'offline' };
}

/**
 * Independent manual knot interpolation of the canonical contact path.
 *
 * This repeats no production call and no second presenter call. It walks the corner
 * list the simulation stored, so it is a genuinely separate opinion on the drawn
 * position. Both branches of the contract are stated: a non-adjacent pair or a
 * clamped alpha of 0 draws the current tick, because half a tick of a discrete state
 * is not a state.
 */
function manualDrawnPoint(sample: FixtureFrameSample, alpha: number): { x: number; y: number; z: number; branch: string } {
  const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
  const from = sample.previous.flight, to = sample.current.flight;
  const path = sample.current.contactPath;
  const clamped = alpha <= 0 ? 0 : alpha >= 1 ? 1 : alpha;
  if (sample.current.tick - sample.previous.tick !== 1 || clamped === 0) {
    return { x: to.x, y: to.y, z: to.z, branch: 'snap-current' };
  }
  let prev = { x: from.x, y: from.y, z: from.z, t: 0 };
  for (const corner of path) {
    if (clamped <= corner.t) {
      const span = corner.t - prev.t;
      const local = span > 0 ? (clamped - prev.t) / span : 1;
      return { x: lerp(prev.x, corner.x, local), y: lerp(prev.y, corner.y, local),
        z: lerp(prev.z, corner.z, local), branch: 'contact-path' };
    }
    prev = { x: corner.x, y: corner.y, z: corner.z, t: corner.t };
  }
  const span = 1 - prev.t;
  const local = span > 0 ? (clamped - prev.t) / span : 1;
  return { x: lerp(prev.x, to.x, local), y: lerp(prev.y, to.y, local), z: lerp(prev.z, to.z, local),
    branch: path.length === 0 ? 'chord' : 'contact-path' };
}

/** Analytic velocity of the canonical path, metres per unit alpha. */
function manualSegmentVelocity(sample: FixtureFrameSample, alpha: number): readonly [number, number, number] {
  const from = sample.previous.flight, to = sample.current.flight, path = sample.current.contactPath;
  let prev = { x: from.x, y: from.y, z: from.z, t: 0 };
  for (const corner of path) {
    if (alpha <= corner.t) {
      const span = corner.t - prev.t;
      return [(corner.x - prev.x) / span, (corner.y - prev.y) / span, (corner.z - prev.z) / span];
    }
    prev = { x: corner.x, y: corner.y, z: corner.z, t: corner.t };
  }
  const span = 1 - prev.t;
  return [(to.x - prev.x) / span, (to.y - prev.y) / span, (to.z - prev.z) / span];
}
function routeDelta(a: number, b: number): number {
  const d = b - a;
  return d - CANYON_LOOP_LENGTH_M * Math.round(d / CANYON_LOOP_LENGTH_M);
}
function hotTriangles(g: THREE.BufferGeometry): string[] {
  const p = g.getAttribute('position'), c = g.getAttribute('color'), index = g.index;
  const count = index ? index.count : p.count;
  const records: string[] = [];
  for (let at = 0; at < count; at += 3) {
    let hot = true;
    const corners: string[] = [];
    for (let k = 0; k < 3; k += 1) {
      const i = index ? index.getX(at + k) : at + k;
      const rgb = [c.getX(i), c.getY(i), c.getZ(i)];
      hot &&= Math.max(...rgb) > 0.9;
      corners.push([p.getX(i), p.getY(i), p.getZ(i), ...rgb].join(','));
    }
    if (hot) records.push(corners.sort().join('|'));
  }
  return records.sort();
}
interface IndexedRayHit {
  readonly distance: number;
  readonly point: THREE.Vector3;
  readonly colours: readonly (readonly number[])[];
}
function nearestIndexedHit(g: THREE.BufferGeometry, origin: THREE.Vector3): IndexedRayHit | null {
  const p = g.getAttribute('position'), c = g.getAttribute('color'), index = g.index;
  if (index === null) throw new Error('R29_INDEXED_NOZZLE_GEOMETRY_MISSING');
  const ray = new THREE.Ray(origin, new THREE.Vector3(0, 0, 1));
  const a = new THREE.Vector3(), b = new THREE.Vector3(), d = new THREE.Vector3(), point = new THREE.Vector3();
  let nearest: IndexedRayHit | null = null;
  for (let at = 0; at < index.count; at += 3) {
    const ids = [index.getX(at), index.getX(at + 1), index.getX(at + 2)];
    a.fromBufferAttribute(p, ids[0]!); b.fromBufferAttribute(p, ids[1]!); d.fromBufferAttribute(p, ids[2]!);
    // The real hull material is DoubleSide. Both triangle directions can occlude the core.
    if (ray.intersectTriangle(a, b, d, false, point) === null) continue;
    const distance = origin.distanceTo(point);
    if (nearest !== null && nearest.distance <= distance) continue;
    nearest = { distance, point: point.clone(), colours: ids.map(i => [c.getX(i), c.getY(i), c.getZ(i)]) };
  }
  return nearest;
}

function checkTriangles(g: THREE.BufferGeometry): void {
  const p = g.getAttribute('position'), n = g.getAttribute('normal'), c = g.getAttribute('color');
  expect(g.index).not.toBeNull();
  expect(n.count).toBe(p.count);
  expect(c.count).toBe(p.count);
  for (const attr of [p, n, c]) expect(Array.from(attr.array).every(Number.isFinite)).toBe(true);
  const index = g.index!;
  expect(index.count % 3).toBe(0);
  const a = new THREE.Vector3(), b = new THREE.Vector3(), d = new THREE.Vector3();
  const cross = new THREE.Vector3(), normal = new THREE.Vector3();
  for (let at = 0; at < index.count; at += 3) {
    const ids = [index.getX(at), index.getX(at + 1), index.getX(at + 2)];
    for (const i of ids) { expect(Number.isInteger(i)).toBe(true); expect(i).toBeGreaterThanOrEqual(0); expect(i).toBeLessThan(p.count); }
    a.fromBufferAttribute(p, ids[0]!); b.fromBufferAttribute(p, ids[1]!); d.fromBufferAttribute(p, ids[2]!);
    cross.crossVectors(b.sub(a), d.sub(a));
    expect(cross.lengthSq()).toBeGreaterThan(1e-12);
    cross.normalize();
    for (const i of ids) {
      normal.fromBufferAttribute(n, i);
      expect(normal.length()).toBeCloseTo(1, 5);
      expect(normal.dot(cross)).toBeGreaterThan(0.99);
    }
  }
}

function initializedPresenter(seed: number) {
  const presenter = createFlightPresenter(seed);
  presenter.resetTimeline(1);
  return presenter;
}
function ingestModeEdge(presenter: ReturnType<typeof createFlightPresenter>, state: SkyriverRenderState, epoch = 1): void {
  if (state.previous.flight.mode !== state.current.flight.mode) presenter.observeModeEdge(state, epoch);
}

describe('R29 independent vehicle and presentation contracts', () => {
  /**
   * D2 full-authority camera successor.
   *
   * This supersedes the pre-R29 law "keeps steady camera endpoints equal to the frozen
   * pre-R29 rig in both modes". That law called writeCameraPose with four arguments, so the
   * rig fell back to its named no-solid planning path and swept nothing. The successor passes
   * the component set as argument five. It passes the real hull reach as argument six.
   * Both arguments are required. Each endpoint includes the real contact back-off.
   *
   * All 64 samples and the whole seed, start mode, tick and boost cohort are retained, and
   * every comparison is still an exact endpoint equality. The authority is the component rows
   * themselves, never a broad-phase AABB: the fixture carries a digest of the exact rows, and
   * this test rebuilds that digest from config.boxes.
   */
  it('keeps all 64 steady camera endpoints equal to the D2 full-authority rig in both modes', () => {
    expect(cameraBaseline.samples).toHaveLength(64);
    expect(new Set(cameraBaseline.samples.map(sample => sample.flight.mode))).toEqual(new Set([0, 1]));
    expect(cameraBaseline.authorityArgument).toEqual({
      index: 5, name: 'authority', value: 'config.boxes', type: 'readonly SkyriverSolidComponent[]', required: true,
    });
    expect(cameraBaseline.framingArgument).toEqual({
      index: 6, name: 'hullReachM', value: cameraHullReachM, source: 'createSkyriverShuttle().hullReachM',
      type: 'number', required: true,
      planningPath: { authority: 'SKYRIVER_CAMERA_NO_SOLID_PLANNING', hullReachM: 0 },
    });
    // The fixture is bound to the live rig source, not to a frozen copy of an older one.
    expect(createHash('sha256').update(readFileSync(new URL('../src/render/cameraRig.ts', import.meta.url))).digest('hex'))
      .toBe(cameraBaseline.oracleSourceSha256);

    const configs = new Map<string, ReturnType<typeof createSkyriverSimConfig>>();
    const configFor = (seed: number, startMode: 'autopilot' | 'freefly'): ReturnType<typeof createSkyriverSimConfig> => {
      const key = `${seed}:${startMode}`;
      let config = configs.get(key);
      if (!config) { config = createSkyriverSimConfig(seed, startMode); configs.set(key, config); }
      return config;
    };
    const boxesDigest = (boxes: ReturnType<typeof createSkyriverSimConfig>['boxes']): string =>
      createHash('sha256').update(JSON.stringify(boxes.map(box => [box.id, box.sourceKind, box.sourceIndex,
        ...box.matrix, box.minX, box.maxX, box.minY, box.maxY, box.minZ, box.maxZ]))).digest('hex');

    let authorityChanged = 0;
    for (const sample of cameraBaseline.samples) {
      const startMode = sample.startMode === 'autopilot' ? 'autopilot' as const
        : sample.startMode === 'freefly' ? 'freefly' as const
        : (() => { throw new Error(`R29_FIXTURE_START_MODE:${sample.startMode}`); })();
      const config = configFor(sample.seed, startMode);
      const label = `seed${sample.seed} ${startMode} tick${sample.tick} boost${sample.effects.boost}`;
      // The declared authority is exactly the rows this config holds.
      expect(sample.authority.argument, label).toBe(5);
      expect(sample.authority.source, label).toBe('createSkyriverSimConfig(seed, startMode).boxes');
      expect(sample.framingArgument, `${label} real hull reach`).toEqual({
        argument: 6, name: 'hullReachM', source: 'createSkyriverShuttle().hullReachM', value: cameraHullReachM,
      });
      expect(sample.authority.componentCount, label).toBe(config.boxes.length);
      expect(boxesDigest(config.boxes), `${label} authority rows`).toBe(sample.authority.boxesSha256);

      const flight = { ...sample.flight, mode: fixtureMode(sample.flight.mode) };
      const actual = writeCameraPose(createCameraPoseScratch(), flight, sample.camera, sample.effects, config.boxes, cameraHullReachM);
      expect({ position: { x: actual.position.x, y: actual.position.y, z: actual.position.z },
        target: { x: actual.target.x, y: actual.target.y, z: actual.target.z },
        distance: actual.distance, fov: actual.fov, roll: actual.roll }, label).toEqual(sample.expected);

      // This comparison reads only the declared planning camera.
      const planning = writeCameraPose(createCameraPoseScratch(), flight, sample.camera, sample.effects,
        SKYRIVER_CAMERA_NO_SOLID_PLANNING, 0);
      if (planning.position.x !== actual.position.x || planning.position.y !== actual.position.y
        || planning.position.z !== actual.position.z || planning.distance !== actual.distance) authorityChanged += 1;
    }
    // The fifth argument must have force. A no-op authority would make this law the old one.
    expect(authorityChanged, 'the full authority must change at least one recorded pose').toBeGreaterThan(0);
  });

  // @lab-companion r29RunnerEvents.test.ts#ingests both mode edges and preserves all drawn poses at 15 Hz
  it('keeps old public exports and the selected high DPR cap', () => {
    for (const [key, module] of [['traffic', trafficExports], ['shuttle', shuttleExports], ['flight', flightExports]] as const) {
      for (const name of exportsBefore[key]) expect(Object.keys(module)).toContain(name);
    }
    expect(skyriverQualityFor(SkyriverQualityTier.High).dpr).toBe(1.25);
  });

  // @lab-companion r29RunnerEvents.test.ts#ingests both mode edges and preserves all drawn poses at 15 Hz
  it('changes simulation sources only through the D3 procedure with hashed control records', () => {
    expect(Object.keys(baseline.simHashes).length, 'LAB-SOURCE-POPULATION: sim hashes present').toBeGreaterThan(0);
    for (const [file, sha] of Object.entries(baseline.simHashes)) {
      const bytes = readFileSync(new URL('../src/sim/' + file, import.meta.url));
      expect(createHash('sha256').update(bytes).digest('hex'), file).toBe(sha);
    }
    expect(createHash('sha256').update(readFileSync(new URL('../src/sim/identity.ts', import.meta.url))).digest('hex')).toBe(simControl.identitySourceSha256);
    expect(createHash('sha256').update(readFileSync(new URL('../src/sim/systems.ts', import.meta.url))).digest('hex')).toBe(simControl.systemsSha256);
    for (const module of SKYRIVER_SIM_MODULE_MANIFEST) {
      expect(createHash('sha256').update(readFileSync(new URL('../' + SKYRIVER_SIM_SOURCE_ROOT + '/' + module.path, import.meta.url))).digest('hex'), module.path).toBe(module.digest);
    }
  });

  /**
   * D2 drawn-pose successor. This supersedes the pre-R29 law
   * "reduces real neutral-state route and mean world pose derivatives by 25 to 35 percent".
   *
   * That law compared the presenter against a phantom ring pose through a ratio band. The
   * presenter no longer owns any physical displacement, so a ratio band is both weaker and
   * meaningless: it would pass on any pose near the old one. The successor is exact on two
   * counts.
   *
   *   1. The tour carrier rate stays exactly 0.7 of the old 150 m/s reference. No band.
   *   2. The drawn world pose equals the canonical contact-path interpolation of the real
   *      fixture state, to the last bit, measured with an independent manual knot walk.
   *
   * The pre-R29 numbers stay in the fixture under preR29PhantomReference as provenance. No
   * assertion here reads them as a description of the physical world.
   */
  // @lab-companion r29RunnerEvents.test.ts#ingests both mode edges and preserves all drawn poses at 15 Hz
  it('keeps the carrier rate at exactly 0.7 of the old reference and draws the canonical contact path', () => {
    expect(baseline.samples.length, 'LAB-SAMPLE-POPULATION: baseline samples present').toBeGreaterThan(0);
    const seeds = [424242, 0, 2147483647, 4294967295];
    const exactReference = SKYRIVER_TOUR_PRESENTATION_SHARE * SKYRIVER_TOUR_REFERENCE_SPEED_MPS;
    expect(exactReference).toBe(105);
    for (const seed of seeds) {
      const path = deriveFlightPath(seed);
      let ringLength = 0;
      for (let index = 0; index < path.count; index += 1) ringLength += path.segmentLength[index]!;
      // Exact: the arc rate scaled back by the ring length is the old reference times the share.
      expect(skyriverTourArcMps(path) * ringLength / CANYON_LOOP_LENGTH_M, `carrier${seed}`).toBe(exactReference);
      expect(createSkyriverSimConfig(seed, 'autopilot').cruiseMps, `cruise${seed}`).toBe(skyriverTourCruiseMps(path));
    }

    const branches = new Set<string>();
    for (const seed of seeds) {
      const presenter = initializedPresenter(seed);
      const samples = baseline.samples.filter(sample => sample.seed === seed);
      expect(samples).toHaveLength(51);
      for (const sample of samples) {
        const pose = presenter.present(frame(sample), 1);
        const expected = manualDrawnPoint(sample, sample.alpha);
        branches.add(expected.branch);
        const label = `seed${seed} tick${sample.tick} alpha${sample.alpha}`;
        expect([pose.x, pose.y, pose.z], `${label} drawn pose`).toEqual([expected.x, expected.y, expected.z]);
        expect(expected.branch, `${label} branch`).toBe(sample.drawnBranch);
        // The simulated state is drawn as it is: no presenter-owned displacement remains.
        expect([pose.x, pose.y, pose.z, pose.yaw, pose.pitch, pose.speed, pose.routeU, pose.freeWeight], label)
          .toEqual([sample.interpolated.flight.x, sample.interpolated.flight.y, sample.interpolated.flight.z,
            sample.interpolated.flight.yaw, sample.interpolated.flight.pitch, sample.interpolated.flight.speed,
            sample.interpolated.flight.routeU, sample.interpolated.flight.freeWeight]);
        if (sample.canonicalSegmentVelocity === null) {
          expect(expected.branch, label).toBe('snap-current');
        } else {
          expect(manualSegmentVelocity(sample, sample.alpha), `${label} velocity`).toEqual(sample.canonicalSegmentVelocity);
        }
        // Provenance stays. It is recorded, named and never read as physical truth.
        expect(sample.preR29PhantomReference.derivative, `${label} provenance`).toHaveLength(3);
        expect(typeof sample.preR29PhantomReference.routeDerivative).toBe('number');
      }
    }
    // The law must not go vacuous: both branches of the contract appear in this cohort.
    expect([...branches].sort()).toEqual(['chord', 'snap-current']);
  });

  /**
   * The contact-path branch of the same D2 successor.
   *
   * Neutral autopilot never deflects, so the 204-sample cohort exercises only the chord and
   * the discrete snap. These named samples come from real deflected free-flight ticks, where
   * the stored corner list decides the drawn path.
   */
  // @lab-companion r29RunnerEvents.test.ts#ingests both mode edges and preserves all drawn poses at 15 Hz
  it('draws every deflected tick along the stored corner list', () => {
    expect(baseline.contactSamples.length).toBeGreaterThan(0);
    const corners = new Set<string>();
    for (const sample of baseline.contactSamples) {
      const presenter = initializedPresenter(sample.seed);
      const pose = presenter.present(frame(sample), 1);
      const expected = manualDrawnPoint(sample, sample.alpha);
      const label = `seed${sample.seed} tick${sample.tick} alpha${sample.alpha}`;
      expect(sample.current.contactPath.length, label).toBe(sample.cornerCount);
      expect(sample.cornerCount).toBeGreaterThan(0);
      expect([pose.x, pose.y, pose.z], `${label} deflected pose`).toEqual([expected.x, expected.y, expected.z]);
      expect(expected.branch, `${label} branch`).toBe(sample.drawnBranch);
      corners.add(expected.branch);
      // Every stored corner lies on the drawn path at its own t.
      for (const corner of sample.current.contactPath) {
        const at = manualDrawnPoint(sample, corner.t);
        expect([at.x, at.y, at.z], `${label} corner${corner.t}`).toEqual([corner.x, corner.y, corner.z]);
      }
    }
    expect(corners.has('contact-path')).toBe(true);
  });

  // @lab-companion r29RunnerEvents.test.ts#ingests both mode edges and preserves all drawn poses at 15 Hz
  it('keeps autopilot poses equal after reverse seeks and fresh presenter creation', () => {
    const samples = baseline.samples.filter(s => s.seed === 424242 && s.alpha === 0.5);
    expect(samples.length, 'LAB-SAMPLE-POPULATION: autopilot samples present').toBeGreaterThan(0);
    const presenter = initializedPresenter(424242);
    const expected = samples.map(s => ({ ...initializedPresenter(s.seed).present(frame(s), 1) }));
    for (let i = samples.length - 1; i >= 0; i -= 1) expect({ ...presenter.present(frame(samples[i]!), 1) }).toEqual(expected[i]);
    for (let i = 0; i < samples.length; i += 1) expect({ ...presenter.present(frame(samples[i]!), 1) }).toEqual(expected[i]);
  });

  /**
   * The routeU seam, measured on real states.
   *
   * The pre-R29 test rewrote the tick numbers on one fixed projection, so the pair it
   * compared had never been simulated and the route coordinate it crossed was arithmetic
   * rather than measured. This version runs the real neutral simulation, finds every tick
   * where routeU actually wraps the loop, and compares the two drawn poses that straddle
   * that wrap. The 0.01 m continuity threshold is unchanged.
   */
  // @lab-companion r29RunnerEvents.test.ts#ingests both mode edges and preserves all drawn poses at 15 Hz
  it('crosses the real routeU seam without a pose jump', () => {
    const seed = 424242, path = deriveFlightPath(seed);
    let ringLength = 0;
    for (let index = 0; index < path.count; index += 1) ringLength += path.segmentLength[index]!;
    const lapTicks = ringLength / (SKYRIVER_TOUR_PRESENTATION_SHARE * SKYRIVER_TOUR_REFERENCE_SPEED_MPS) * 30;
    const config = createSkyriverSimConfig(seed, 'autopilot');
    const maxTick = Math.ceil(lapTicks * 3) + 4;

    const states: SkyriverState[] = [createInitialState(config)];
    for (let tick = 1; tick <= maxTick; tick += 1) {
      states.push(advanceState(states[tick - 1]!, [SKYRIVER_NEUTRAL_INPUT], config));
    }
    const projectionAt = (tick: number): SkyriverProjection =>
      projectSkyriverState(states[tick]!, tick === 0 ? null : states[tick - 1]!);
    const windowAt = (tick: number): { previous: SkyriverProjection; current: SkyriverProjection } =>
      ({ previous: projectionAt(tick - 1), current: projectionAt(tick) });

    const period = CANYON_LOOP_LENGTH_M;
    const wraps: number[] = [];
    for (let tick = 2; tick < maxTick; tick += 1) {
      const before = states[tick - 1]!.flight.routeU, after = states[tick]!.flight.routeU;
      if (after < before - period / 2) wraps.push(tick);
    }
    expect(wraps.length, 'the neutral tour must wrap the route at least twice in three laps').toBeGreaterThanOrEqual(2);

    const presenter = initializedPresenter(seed);
    const edge = 0.000001;
    const present = (window: { previous: SkyriverProjection; current: SkyriverProjection }, alpha: number) => {
      const interpolation = interpolateSkyriverFlight(window.previous, window.current, alpha);
      return { ...presenter.present({ tick: window.current.tick, alpha: interpolation.alpha,
        previous: window.previous, current: window.current, flight: interpolation.flight,
        camera: interpolation.camera, localSlot: 0, status: 'offline' }, 1) };
    };
    for (const tick of wraps) {
      // The wrap really happened on this adjacent pair, and the short arc is the small one.
      const wrapWindow = windowAt(tick);
      expect(wrapWindow.current.flight.routeU).toBeLessThan(wrapWindow.previous.flight.routeU);
      expect(Math.abs(routeDelta(wrapWindow.previous.flight.routeU, wrapWindow.current.flight.routeU)))
        .toBeLessThan(period / 2);
      // End of the wrapping tick against the very start of the next one.
      const a = present(wrapWindow, 1);
      const b = present(windowAt(tick + 1), edge);
      expect(Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z), `seam${tick} world`).toBeLessThan(0.01);
      expect(Math.abs(routeDelta(a.canyonV, b.canyonV)), `seam${tick} route`).toBeLessThan(0.01);
      expect(Math.abs(routeDelta(a.routeU, b.routeU)), `seam${tick} routeU`).toBeLessThan(0.01);
    }
  });

  // @lab-companion r29RunnerEvents.test.ts#ingests both mode edges and preserves all drawn poses at 15 Hz
  it('replays real mode transitions after explicit event ingestion', () => {
    const seed = 424242, config = createSkyriverSimConfig(seed, 'autopilot');
    let previous = createInitialState(config);
    const frames: SkyriverRenderState[] = [];
    for (let tick = 1; tick <= 850; tick += 1) {
      const current = advanceState(previous, [{ ...SKYRIVER_NEUTRAL_INPUT, modeToggle: tick === 600 || tick === 740 }], config);
      const p = projectSkyriverState(previous, null), c = projectSkyriverState(current, previous);
      const interpolation = interpolateSkyriverFlight(p, c, 0.5);
      frames.push({ tick: c.tick, previous: p, current: c, ...interpolation, localSlot: 0, status: 'offline' });
      previous = current;
    }
    expect(frames.length, 'LAB-FRAME-POPULATION: real frames present').toBeGreaterThan(0);
    const presenter = initializedPresenter(seed), expected = frames.map(f => { ingestModeEdge(presenter, f); return { ...presenter.present(f, 1) }; });
    for (let i = 0; i < frames.length; i += 1) expect({ ...presenter.present(frames[i]!, 1) }).toEqual(expected[i]);
    const clean = initializedPresenter(seed);
    for (let i = 0; i < frames.length; i += 1) {
      ingestModeEdge(clean, frames[i]!);
      expect({ ...clean.present(frames[i]!, 1) }).toEqual(expected[i]);
    }
    for (let i = 675; i < 720; i += 1) {
      const p = expected[i]!, f = frames[i]!.flight;
      expect([p.x, p.y, p.z, p.yaw, p.pitch, p.speed]).toEqual([f.x, f.y, f.z, f.yaw, f.pitch, f.speed]);
    }
    for (const i of [599, 600, 739, 740]) {
      const a = expected[i - 1]!, b = expected[i]!;
      expect(Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z)).toBeLessThan(20);
    }
  });

  it('keeps indexed triangles, old lamp records, bounds and draw roles on the actual meshes', () => {
    const traffic = createSkyriverTraffic({ seed: 424242, quality: TRAFFIC_QUALITY_TIERS.high, maxImpostors: 20000 });
    const shuttle = createSkyriverShuttle();
    try {
      expect(traffic.objects).toHaveLength(8);
      expect(shuttle.objects).toHaveLength(1);
      const meshes: THREE.Mesh[] = [];
      for (const object of [...traffic.objects, ...shuttle.objects]) object.traverse(o => { if (o instanceof THREE.Mesh) meshes.push(o); });
      expect(meshes).toHaveLength(10);
      for (const before of baseline.meshes) {
        const mesh = meshes.find(m => m.name === before.name)!;
        expect(mesh, before.name).toBeDefined();
        checkTriangles(mesh.geometry);
        const actualHot = hotTriangles(mesh.geometry);
        if (before.name === 'skyriver.shuttle.hull') {
          const retained = before.emissiveTriangles.filter(record => !record.includes(',0.8999999761581421,1.2999999523162842,2'));
          expect(retained).toHaveLength(48);
          for (const record of retained) expect(actualHot).toContain(record);
          expect(actualHot).toHaveLength(72);
        } else expect(actualHot, before.name).toEqual(before.emissiveTriangles);
        mesh.geometry.computeBoundingBox();
        const bounds = [...mesh.geometry.boundingBox!.min.toArray(), ...mesh.geometry.boundingBox!.max.toArray()];
        if (before.name === 'skyriver.shuttle.hull') expect(bounds).toEqual([-4.15, -1.08, -6.11, 4.15, 1.72, 8.15].map(Math.fround));
        else bounds.forEach((x, i) => expect(x, before.name).toBeCloseTo(before.bounds[i]!, 5));
        expect(skyriverDeclaredStageRole(mesh)).toBe(before.role);
        const material = mesh.material as THREE.Material;
        expect(material.type).toBe(before.materialType);
        expect(material.transparent).toBe(before.transparent);
        expect(material.depthWrite).toBe(before.depthWrite);
      }
      for (const mesh of meshes) expect(skyriverDeclaredStageRole(mesh)).not.toBeNull();
    } finally { traffic.dispose(); shuttle.dispose(); }
  });

  it('keeps smooth glass reflection normals separate from winding and inside the existing clearance sphere', () => {
    const shuttle = createSkyriverShuttle(), hull = shuttle.objects[0]! as THREE.Mesh;
    try {
      const g = hull.geometry, p = g.getAttribute('position'), n = g.getAttribute('normal');
      const reflection = g.getAttribute('aSurfaceNormal'), glass = g.getAttribute('aGlass'), index = g.index!;
      expect(reflection.count).toBe(p.count); expect(glass.count).toBe(p.count);
      const sums = new Map<string, THREE.Vector3>();
      const key = (i: number) => [p.getX(i), p.getY(i), p.getZ(i)].join(',');
      const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
      let smoothCount = 0;
      let roofSmoothCount = 0;
      for (let at = 0; at < index.count; at += 3) {
        const ids = [index.getX(at), index.getX(at + 1), index.getX(at + 2)];
        if (glass.getX(ids[0]!) !== 1) continue;
        a.fromBufferAttribute(p, ids[0]!); b.fromBufferAttribute(p, ids[1]!); c.fromBufferAttribute(p, ids[2]!);
        const cross = new THREE.Vector3().crossVectors(b.sub(a), c.sub(a));
        for (const i of ids) {
          const sum = sums.get(key(i)) ?? new THREE.Vector3(); sum.add(cross); sums.set(key(i), sum);
        }
      }
      for (let i = 0; i < p.count; i += 1) {
        expect(Math.hypot(p.getX(i), p.getY(i), p.getZ(i))).toBeLessThan(CLEARANCE_SHUTTLE_RADIUS_M);
        expect([0, 1]).toContain(glass.getX(i));
        const actual = new THREE.Vector3().fromBufferAttribute(reflection, i);
        expect(actual.length()).toBeCloseTo(1, 5);
        if (glass.getX(i) === 1) {
          const expected = sums.get(key(i))!.clone().normalize();
          expect(actual.distanceTo(expected)).toBeLessThan(2e-6);
          if (actual.distanceTo(new THREE.Vector3().fromBufferAttribute(n, i)) > 0.01) smoothCount += 1;
        } else if (actual.distanceTo(new THREE.Vector3().fromBufferAttribute(n, i)) > 0.01) {
          roofSmoothCount += 1;
        }
      }
      expect(smoothCount).toBeGreaterThan(100);
      expect(roofSmoothCount).toBeGreaterThan(40);
      const material = hull.material as THREE.MeshBasicMaterial;
      const shader = { vertexShader: THREE.ShaderLib.basic.vertexShader, fragmentShader: THREE.ShaderLib.basic.fragmentShader, uniforms: {} };
      Reflect.apply(material.onBeforeCompile, material, [shader, null]);
      expect(shader.vertexShader).toContain('aSurfaceNormal');
      expect(shader.fragmentShader).toContain('uniform vec3 uPickupColor[8];');
      expect(shader.fragmentShader).toContain('diffuseColor.rgb += pickup;');
      expect(shader.fragmentShader).toContain('localAreaLight( uPickupPosition[i].w, distanceM )');
      expect(shader.fragmentShader).toContain('fixtureSurfaceLight( vGlassWorldPosition, pickupNormal )');
      expect(shader.fragmentShader).toContain('uniform vec4 uTrafficLampPos[4];');
      expect(shader.fragmentShader).toContain('diffuseColor.rgb += roofEnv + tailBounce + fixturePool + trafficSweep + rainGlint;');
      const count = Reflect.get(shader.uniforms, 'uPickupCount') as { value: number };
      expect(count.value).toBe(0);
      const trafficLampCount = Reflect.get(shader.uniforms, 'uTrafficLampCount') as { value: number };
      expect(trafficLampCount.value).toBe(0);
    } finally { shuttle.dispose(); }
  });

  it('shows each emissive throat before any dark rear cap and retains its surrounding collar', () => {
    const shuttle = createSkyriverShuttle(), hull = shuttle.objects[0]! as THREE.Mesh;
    try {
      for (const [x, y, z] of SHUTTLE_NOZZLE_ROOTS_LOCAL) {
        const origin = new THREE.Vector3(x, y, z - 20);
        const core = nearestIndexedHit(hull.geometry, origin);
        expect(core, `No throat hit at x=${x}`).not.toBeNull();
        expect(core!.point.z).toBeCloseTo(-6.063, 6);
        for (const rgb of core!.colours) {
          expect(Math.max(...rgb), `Dark cap is the first hit at ${core!.point.toArray()}`).toBeGreaterThan(1);
          expect(rgb[0]).toBeGreaterThan(rgb[1]!); expect(rgb[1]).toBeGreaterThan(rgb[2]!);
          [1.5, 0.32, 0.07].forEach((channel, i) => expect(rgb[i]).toBeCloseTo(channel, 6));
        }
        for (const [dx, dy] of [[-0.6, 0], [0.6, 0], [0, -0.3], [0, 0.3]]) {
          const collar = nearestIndexedHit(hull.geometry, new THREE.Vector3(x + dx!, y + dy!, z - 20));
          expect(collar, `No collar hit at ${x + dx!},${y + dy!}`).not.toBeNull();
          expect(collar!.point.z).toBeCloseTo(-6.11, 6);
          for (const rgb of collar!.colours) expect(Math.max(...rgb)).toBeLessThan(0.9);
        }
      }
    } finally { shuttle.dispose(); }
  });

  it('keeps physical nozzle roots inside their pod and welds the slowed pose to the drawn hull', () => {
    expect(SHUTTLE_NOZZLE_ROOTS_LOCAL).toEqual([[-2.05, -0.42, -6.1], [2.05, -0.42, -6.1]]);
    const sample = baseline.samples.find(s => s.seed === 424242 && s.tick === 1200)!;
    const pose = initializedPresenter(sample.seed).present(frame(sample), 1);
    const shuttle = createSkyriverShuttle();
    const hull = shuttle.objects[0]! as THREE.Mesh;
    const p = hull.geometry.getAttribute('position');
    try {
      for (const root of SHUTTLE_NOZZLE_ROOTS_LOCAL) {
        const xs: number[] = [], ys: number[] = [], zs: number[] = [];
        for (let i = 0; i < p.count; i += 1) {
          const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
          if (Math.abs(x - root[0]) <= 0.9 && z < -5.5) { xs.push(x); ys.push(y); zs.push(z); }
        }
        expect(xs.length).toBeGreaterThan(0);
        for (const [axis, centre] of [[xs, root[0]], [ys, root[1]], [zs, root[2]]] as const) {
          expect(Math.min(...axis)).toBeLessThanOrEqual(centre + 1e-6);
          expect(Math.max(...axis)).toBeGreaterThanOrEqual(centre - 1e-6);
        }
      }
      shuttle.setPose(pose.x, pose.y, pose.z, pose.yaw, pose.pitch * SHUTTLE_DRAW_PITCH_SHARE, pose.roll);
      hull.updateMatrixWorld(true);
      const wake = createWorldWakeSamples(); sampleWorldWake(pose, 7.25, wake);
      for (let nozzle = 0; nozzle < 2; nozzle += 1) {
        const v = new THREE.Vector3(...SHUTTLE_NOZZLE_ROOTS_LOCAL[nozzle]!).applyMatrix4(hull.matrixWorld);
        const centers = nozzle === 0 ? wake.leftCenters : wake.rightCenters;
        [v.x, v.y, v.z].forEach((x, i) => expect(centers[i]).toBe(Math.fround(x)));
      }
    } finally { shuttle.dispose(); }
  });
});
