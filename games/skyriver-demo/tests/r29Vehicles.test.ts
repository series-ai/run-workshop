// @lab-runtime r29RunnerEvents.test.ts#ingests both mode edges and preserves all drawn poses at 15 Hz
// The state case checks real vehicle presentation and mode transitions.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import baseline from './fixtures/r29-baseline.json';
import fleetMeshes from './fixtures/fleet-vehicle-meshes.json';
import cameraBaseline from './fixtures/r29-camera-baseline.json';
import simControl from './fixtures/r29b-sim-control.json';
import exportsBefore from './fixtures/r29-exports.json';
import * as trafficExports from '../src/render/traffic';
import * as shuttleExports from '../src/render/shuttle';
import * as flightExports from '../src/render/flightPresentation';
import { skyriverQualityFor, SkyriverQualityTier } from '../src/render/scene';
import { createSkyriverTraffic, TRAFFIC_QUALITY_TIERS } from '../src/render/traffic';
import { vehicleDefinition } from '../src/render/vehicles/vehicleCatalog';
import { VEHICLE_FINISH_GLSL } from '../src/render/vehicles/vehicleFinish';
import { createSkyriverShuttle, SHUTTLE_NOZZLE_ROOTS_LOCAL, SHUTTLE_WING_TIPS_LOCAL } from '../src/render/shuttle';
import { createSkyriverVolumetricEnvironment } from '../src/render/volumetricLight';
import { SKYRIVER_TRIM_SOURCE_COEFFICIENTS, skyriverLinearLuminance, skyriverScatterResponse } from '../src/render/renderLightSet';
import type { SkyriverLightSource, SkyriverTrimSourceTermId } from '../src/render/city';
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
import { idlePlayerEvasion } from '../src/sim/playerEvasion';
import { projectSkyriverState } from '../src/sim/runtime';
import type { SkyriverProjection } from '../src/sim/runtime';
import { interpolateSkyriverFlight } from '../src/sim/session';
import type { SkyriverRenderState } from '../src/sim/session';
import { skyriverDeclaredStageRole } from '../src/render/stageRoles';
import { createCameraPoseScratch, writeCameraPose, SKYRIVER_CAMERA_NO_SOLID_PLANNING } from '../src/render/cameraRig';
import { SKYRIVER_SIM_SOURCE_ROOT } from '../src/sim/identity';
import { SKYRIVER_SIM_MODULE_MANIFEST } from '../src/sim/module-manifest';
import { deriveCityLayout } from '../src/sim/derive';
import { presentCityLayout } from '../src/render/presentationLayout';
import { deriveCityAttachmentFamily } from '../src/world/cityGeometry';
import { AFFINE_STRIDE, packAffineY } from '../src/world/affine';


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
    evasion: idlePlayerEvasion(),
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
    flight: interpolation.flight, evasion: interpolation.evasion, camera: interpolation.camera, localSlot: 0, status: 'offline' };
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
interface GeometryRayHit {
  readonly distance: number;
  readonly point: THREE.Vector3;
  readonly colours: readonly (readonly number[])[];
  readonly parts: readonly number[];
}
function nearestGeometryHit(g: THREE.BufferGeometry, origin: THREE.Vector3): GeometryRayHit | null {
  const p = g.getAttribute('position'), c = g.getAttribute('color'), index = g.index;
  const cornerCount = index?.count ?? p.count;
  const ray = new THREE.Ray(origin, new THREE.Vector3(0, 0, 1));
  const a = new THREE.Vector3(), b = new THREE.Vector3(), d = new THREE.Vector3(), point = new THREE.Vector3();
  let nearest: GeometryRayHit | null = null;
  for (let at = 0; at < cornerCount; at += 3) {
    const ids = [0, 1, 2].map(offset => index ? index.getX(at + offset) : at + offset);
    a.fromBufferAttribute(p, ids[0]!); b.fromBufferAttribute(p, ids[1]!); d.fromBufferAttribute(p, ids[2]!);
    // The real hull material is DoubleSide. Both triangle directions can occlude the core.
    if (ray.intersectTriangle(a, b, d, false, point) === null) continue;
    const distance = origin.distanceTo(point);
    if (nearest !== null && nearest.distance <= distance) continue;
    nearest = { distance, point: point.clone(), colours: ids.map(i => [c.getX(i), c.getY(i), c.getZ(i)]),
      parts: ids.map(i => g.getAttribute('aPart').getX(i)) };
  }
  return nearest;
}

function checkTriangles(g: THREE.BufferGeometry): void {
  const p = g.getAttribute('position'), n = g.getAttribute('normal'), c = g.getAttribute('color');
  expect(n.count).toBe(p.count);
  expect(c.count).toBe(p.count);
  for (const attr of [p, n, c]) expect(Array.from(attr.array).every(Number.isFinite)).toBe(true);
  const index = g.index, cornerCount = index?.count ?? p.count;
  expect(cornerCount % 3).toBe(0);
  const a = new THREE.Vector3(), b = new THREE.Vector3(), d = new THREE.Vector3();
  const cross = new THREE.Vector3(), normal = new THREE.Vector3();
  for (let at = 0; at < cornerCount; at += 3) {
    const ids = [0, 1, 2].map(offset => index ? index.getX(at + offset) : at + offset);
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
   * the component set as argument five. It passes the declared historical hull reach as argument six.
   * Both arguments are required. Each endpoint includes the real contact back-off.
   *
   * All 64 samples and the whole seed, start mode, tick and boost cohort are retained, and
   * every comparison is still an exact endpoint equality. The authority is the component rows
   * themselves, never a broad-phase AABB. The fixture hash covers the original authority prefix.
   * Added components follow that prefix. The camera receives the complete current authority.
   */
  it('keeps all 64 historical camera endpoints with their declared original hull framing', () => {
    const historicalHullReachM = cameraBaseline.framingArgument.value;
    expect(cameraBaseline.samples).toHaveLength(64);
    expect(new Set(cameraBaseline.samples.map(sample => sample.flight.mode))).toEqual(new Set([0, 1]));
    expect(cameraBaseline.authorityArgument).toEqual({
      index: 5, name: 'authority', value: 'config.boxes', type: 'readonly SkyriverSolidComponent[]', required: true,
    });
    expect(cameraBaseline.framingArgument).toEqual({
      index: 6, name: 'hullReachM', value: historicalHullReachM, source: 'createSkyriverShuttle().hullReachM',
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
      // The fixture binds original rows. The live camera also receives the additions.
      expect(sample.authority.argument, label).toBe(5);
      expect(sample.authority.source, label).toBe('createSkyriverSimConfig(seed, startMode).boxes');
      expect(sample.framingArgument, `${label} historical hull reach`).toEqual({
        argument: 6, name: 'hullReachM', source: 'createSkyriverShuttle().hullReachM', value: historicalHullReachM,
      });
      const family = deriveCityAttachmentFamily(presentCityLayout(deriveCityLayout(sample.seed)));
      const original = config.boxes.slice(0, sample.authority.componentCount);
      const added = config.boxes.slice(sample.authority.componentCount);
      expect(original.length, `${label} historical count`).toBe(sample.authority.componentCount);
      expect(boxesDigest(original), `${label} historical authority rows`).toBe(sample.authority.boxesSha256);
      expect(config.boxes.length, `${label} complete authority`).toBe(sample.authority.componentCount + family.parts.length);
      expect(added.map(row => row.sourceIndex), `${label} added source indices`).toEqual(family.parts.map(part => part.sourceIndex));
      for (const [index, row] of added.entries()) {
        const part = family.parts[index]!;
        expect([row.id, row.sourceKind, row.sourceIndex], `${label} added identity`).toEqual([part.sourceIndex * 2 + 1, 1, part.sourceIndex]);
        const packed = new Float32Array(AFFINE_STRIDE);
        packAffineY(packed, 0, part.x, part.y, part.z, part.sx, part.sy, part.sz, part.headingRad);
        expect(row.matrix, `${label} added matrix`).toEqual(Array.from(packed));
      }

      const flight = { ...sample.flight, mode: fixtureMode(sample.flight.mode) };
      const actual = writeCameraPose(createCameraPoseScratch(), flight, sample.camera, sample.effects, config.boxes, historicalHullReachM);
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

  it('derives current camera framing from the real mesh and full engine gimbal bounds', () => {
    const shuttle = createSkyriverShuttle(), hull = shuttle.objects[0]! as THREE.Mesh;
    try {
      const p = hull.geometry.getAttribute('position'), engines = hull.geometry.getAttribute('aEngine');
      const bounds = new THREE.Box3();
      const point = new THREE.Vector3(), definition = vehicleDefinition('player');
      expect(CLEARANCE_SHUTTLE_RADIUS_M).toBe(14);
      for (let i = 0; i < p.count; i += 1) {
        point.fromBufferAttribute(p, i);
        bounds.expandByPoint(point);
        expect(point.length()).toBeLessThan(14);
      }
      for (const [index, side] of ([-1, 1] as const).entries()) {
        const joint = new THREE.Vector3(...definition.anchors.rearJoints[index]!);
        const ids = Array.from({ length: p.count }, (_, i) => i).filter(i => engines.getX(i) === side);
        expect(ids.length).toBeGreaterThan(100);
        const radius = Math.max(...ids.map(i => point.fromBufferAttribute(p, i).distanceTo(joint)));
        expect(joint.length() + radius).toBeLessThan(14);
        bounds.union(new THREE.Sphere(joint, radius).getBoundingBox(new THREE.Box3()));
      }
      const expected = { minX: bounds.min.x, minY: bounds.min.y, minZ: bounds.min.z,
        maxX: bounds.max.x, maxY: bounds.max.y, maxZ: bounds.max.z };
      expect(shuttle.hullBound).toEqual(expected);
      const reach = Math.hypot(Math.max(Math.abs(bounds.min.x), Math.abs(bounds.max.x)),
        Math.max(Math.abs(bounds.min.y), Math.abs(bounds.max.y)), Math.max(Math.abs(bounds.min.z), Math.abs(bounds.max.z)));
      expect(shuttle.hullReachM).toBeCloseTo(reach, 12);
      expect(cameraHullReachM).toBe(shuttle.hullReachM);
    } finally { shuttle.dispose(); }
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
        evasion: interpolation.evasion, camera: interpolation.camera, localSlot: 0, status: 'offline' }, 1) };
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

  it('keeps current fleet triangles, emissive records, bounds and draw roles on the actual meshes', () => {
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
        const current = fleetMeshes.find(row => row.name === before.name)!;
        expect(current).toBeDefined();
        expect(mesh.geometry.getAttribute('position').count).toBe(current.vertices);
        expect(mesh.geometry.index !== null).toBe(current.indexed);
        expect((mesh.geometry.index?.count ?? mesh.geometry.getAttribute('position').count) / 3).toBe(current.triangles);
        expect(current.triangles).toBeLessThanOrEqual(before.name === 'skyriver.shuttle.hull' ? 3602 : 800);
        expect(hotTriangles(mesh.geometry), before.name).toEqual(current.emissiveTriangles);
        mesh.geometry.computeBoundingBox();
        const bounds = [...mesh.geometry.boundingBox!.min.toArray(), ...mesh.geometry.boundingBox!.max.toArray()];
        bounds.forEach((x, i) => expect(x, before.name).toBeCloseTo(current.bounds[i]!, 5));
        expect(skyriverDeclaredStageRole(mesh)).toBe(before.role);
        const material = mesh.material as THREE.Material;
        expect(material.type).toBe(before.materialType);
        expect(material.transparent).toBe(before.transparent);
        expect(material.depthWrite).toBe(before.depthWrite);
      }
      for (const mesh of meshes) expect(skyriverDeclaredStageRole(mesh)).not.toBeNull();
    } finally { traffic.dispose(); shuttle.dispose(); }
  });

  it('keeps planar fleet glass normals aligned with actual faces inside the existing clearance sphere', () => {
    const shuttle = createSkyriverShuttle(), hull = shuttle.objects[0]! as THREE.Mesh;
    try {
      const g = hull.geometry, p = g.getAttribute('position'), n = g.getAttribute('normal');
      const reflection = g.getAttribute('aSurfaceNormal'), glass = g.getAttribute('aGlass'), index = g.index;
      const cornerCount = index?.count ?? p.count;
      expect(reflection.count).toBe(p.count); expect(glass.count).toBe(p.count);
      const sums = new Map<string, THREE.Vector3>();
      const key = (i: number) => [p.getX(i), p.getY(i), p.getZ(i)].join(',');
      const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
      let glassCount = 0;
      let smoothCount = 0;
      let roofSmoothCount = 0;
      for (let at = 0; at < cornerCount; at += 3) {
        const ids = [0, 1, 2].map(offset => index ? index.getX(at + offset) : at + offset);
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
        expect(glass.getX(i)).toBe(g.getAttribute('aPart').getX(i) === 2 ? 1 : 0);
        const actual = new THREE.Vector3().fromBufferAttribute(reflection, i);
        expect(actual.length()).toBeCloseTo(1, 5);
        if (glass.getX(i) === 1) {
          glassCount += 1;
          const expected = sums.get(key(i))!.clone().normalize();
          expect(actual.distanceTo(expected)).toBeLessThan(2e-6);
          if (actual.distanceTo(new THREE.Vector3().fromBufferAttribute(n, i)) > 0.01) smoothCount += 1;
        } else if (actual.distanceTo(new THREE.Vector3().fromBufferAttribute(n, i)) > 0.01) {
          roofSmoothCount += 1;
        }
      }
      // Six glass panes use two triangles per pane.
      expect(glassCount).toBe(6 * 2 * 3);
      expect(smoothCount).toBe(0);
      expect(roofSmoothCount).toBe(0);
      const material = hull.material as THREE.MeshBasicMaterial;
      expect(material.customProgramCacheKey()).toBe('skyriver-shuttle-planar-finish-v3');
      const shader = { vertexShader: THREE.ShaderLib.basic.vertexShader, fragmentShader: THREE.ShaderLib.basic.fragmentShader, uniforms: {} };
      Reflect.apply(material.onBeforeCompile, material, [shader, null]);
      expect(shader.vertexShader).toContain('aSurfaceNormal');
      expect(shader.fragmentShader).toContain(VEHICLE_FINISH_GLSL);
      expect(shader.fragmentShader).toContain('uniform vec3 uPickupColor[8];');
      expect(shader.fragmentShader).toContain('diffuseColor.rgb += pickup;');
      expect(shader.fragmentShader).toContain('localAreaLight( uPickupPosition[i].w, distanceM )');
      expect(shader.fragmentShader).toContain('fixtureSurfaceLight( vGlassWorldPosition, pickupNormal )');
      expect(shader.fragmentShader).toContain('uniform vec4 uTrafficLampPos[4];');
      expect(shader.fragmentShader).toContain('diffuseColor.rgb += roofEnv + tailBounce + fixturePool + trafficSweep;');
      expect(shader.fragmentShader).toContain('skyriverVolumetricAreaResponse( uPickupPosition[i].w, distanceM )');
      expect(shader.fragmentShader).toContain('skyriverSurfaceHazeColor(');
      const count = Reflect.get(shader.uniforms, 'uPickupCount') as { value: number };
      expect(count.value).toBe(0);
      const trafficLampCount = Reflect.get(shader.uniforms, 'uTrafficLampCount') as { value: number };
      expect(trafficLampCount.value).toBe(0);
    } finally { shuttle.dispose(); }
  });

  it('shows each blue engine core through the rear annulus and retains its metal collar', () => {
    const shuttle = createSkyriverShuttle(), hull = shuttle.objects[0]! as THREE.Mesh;
    try {
      const p = hull.geometry.getAttribute('position'), engines = hull.geometry.getAttribute('aEngine');
      for (const [engine, root] of SHUTTLE_NOZZLE_ROOTS_LOCAL.entries()) {
        const side = engine === 0 ? -1 : 1;
        const ids = Array.from({ length: p.count }, (_, i) => i).filter(i => engines.getX(i) === side);
        const mouthZ = Math.min(...ids.map(i => p.getZ(i)));
        const mouth = ids.filter(i => Math.abs(p.getZ(i) - mouthZ) < 1e-6);
        const radius = Math.max(...mouth.map(i => Math.hypot(p.getX(i) - root[0], p.getY(i) - root[1])));
        expect(radius).toBeGreaterThan(0.2); expect(radius).toBeLessThan(0.6);
        for (const offset of [-0.25, 0.25]) {
          const core = nearestGeometryHit(hull.geometry, new THREE.Vector3(root[0] + radius * offset, root[1], mouthZ - 20));
          expect(core).not.toBeNull();
          expect(core!.parts).toEqual([6, 6, 6]);
          expect(core!.point.z).toBeGreaterThan(mouthZ);
          for (const rgb of core!.colours) {
            expect(rgb[2]).toBeGreaterThan(rgb[1]!); expect(rgb[1]).toBeGreaterThan(rgb[0]!);
            expect(rgb[0]).toBeGreaterThan(0);
          }
        }
        for (const [dx, dy] of [[-0.9, 0], [0.9, 0], [0, -0.9], [0, 0.9]]) {
          const collar = nearestGeometryHit(hull.geometry, new THREE.Vector3(root[0] + radius * dx!, root[1] + radius * dy!, mouthZ - 20));
          expect(collar).not.toBeNull();
          expect(collar!.point.z).toBeCloseTo(mouthZ, 6);
          expect(collar!.parts).toEqual([5, 5, 5]);
          for (const rgb of collar!.colours) expect(Math.max(...rgb)).toBeLessThan(0.9);
        }
      }
    } finally { shuttle.dispose(); }
  });

  it('centres physical engine mouths on their joint axes and welds wing streams to the drawn hull', () => {
    const sample = baseline.samples.find(s => s.seed === 424242 && s.tick === 1200)!;
    const pose = initializedPresenter(sample.seed).present(frame(sample), 1);
    const shuttle = createSkyriverShuttle();
    const hull = shuttle.objects[0]! as THREE.Mesh;
    const p = hull.geometry.getAttribute('position');
    try {
      const engines = hull.geometry.getAttribute('aEngine');
      const definition = vehicleDefinition('player');
      expect(SHUTTLE_NOZZLE_ROOTS_LOCAL).toEqual(definition.anchors.rearRoots);
      for (const [engine, root] of SHUTTLE_NOZZLE_ROOTS_LOCAL.entries()) {
        const side = engine === 0 ? -1 : 1;
        const ids = Array.from({ length: p.count }, (_, i) => i).filter(i => engines.getX(i) === side);
        expect(ids.length).toBeGreaterThan(100);
        const mouthZ = Math.min(...ids.map(i => p.getZ(i)));
        const mouth = ids.filter(i => Math.abs(p.getZ(i) - mouthZ) < 1e-6);
        const xs = mouth.map(i => p.getX(i)), ys = mouth.map(i => p.getY(i));
        const measured = new THREE.Vector3((Math.min(...xs) + Math.max(...xs)) / 2,
          (Math.min(...ys) + Math.max(...ys)) / 2, mouthZ);
        expect(measured.distanceTo(new THREE.Vector3(...root))).toBeLessThan(1e-6);
        const joint = new THREE.Vector3(...definition.anchors.rearJoints[engine]!);
        const axis = measured.clone().sub(joint).normalize();
        expect(axis.x).toBeCloseTo(0, 6); expect(axis.y).toBeCloseTo(0, 6); expect(axis.z).toBeCloseTo(-1, 6);
        expect(Math.max(...xs) - Math.min(...xs)).toBeCloseTo(Math.max(...ys) - Math.min(...ys), 6);
      }
      shuttle.setPose(pose.x, pose.y, pose.z, pose.yaw, pose.pitch * SHUTTLE_DRAW_PITCH_SHARE, pose.roll);
      hull.updateMatrixWorld(true);
      const wake = createWorldWakeSamples(); sampleWorldWake(pose, 7.25, wake);
      for (let nozzle = 0; nozzle < 2; nozzle += 1) {
        const v = new THREE.Vector3(...SHUTTLE_WING_TIPS_LOCAL[nozzle]!).applyMatrix4(hull.matrixWorld);
        const centers = nozzle === 0 ? wake.leftCenters : wake.rightCenters;
        [v.x, v.y, v.z].forEach((x, i) => expect(centers[i]).toBe(Math.fround(x)));
      }
    } finally { shuttle.dispose(); }
  });

  it('selects the exact same top-8 pickup uniforms via Z-bucket index as the full-array scan across sparse outer-radius, arbitrary-axis, forward/backward, and tied 8th/9th-boundary poses', () => {
    const lights: SkyriverLightSource[] = [];
    // Sparse sources spaced every 220 m with varied X/Y/Z and non-Z axes so outer-radius sources (600..770 m) decide the top-8/9 ranking.
    const axes: readonly (readonly [number, number, number])[] = [
      [0, 0, 1],
      [0, 1, 0],
      [1, 0, 0],
      [0.6, 0.8, 0],
      [0.5773502691896258, 0.5773502691896258, 0.5773502691896258],
    ];
    for (let i = 0; i < 60; i += 1) {
      const z = -6600 + i * 220;
      const x = ((i * 97) % 440) - 220;
      const y = 120 + ((i * 53) % 500);
      const isSign = i % 3 !== 0;
      lights.push({
        id: `sparse-${i}`,
        role: isSign ? (i % 7 === 0 ? 'hero-sign' : 'ordinary-sign') : 'trim-flood',
        districtId: i % 6,
        x,
        y,
        z,
        axis: axes[i % axes.length]!,
        sizeM: isSign ? [14 + (i % 5) * 4, 18 + (i % 7) * 3, 1.5] : [8, 60, 8],
        emission: [0.4 + (i % 5) * 0.25, 0.3 + (i % 4) * 0.2, 0.5 + (i % 3) * 0.3],
        legacyEmission: [0.35, 0.4, 0.45],
      });
    }

    // Isolated 9-source cluster around z = 20000 with two tied 8th/9th-place sources in separate Z buckets (+/-620 m).
    for (let k = 0; k < 7; k += 1) {
      lights.push({
        id: `cluster-top-${k}`,
        role: 'hero-sign',
        districtId: 1,
        x: 20 + k * 15,
        y: 250,
        z: 20000 + (k - 3) * 40,
        axis: [0, 0, 1],
        sizeM: [30, 30, 1],
        emission: [3.0 + k * 0.2, 1.5, 1.0],
        legacyEmission: [2.0 + k * 0.1, 2.0, 2.0],
      });
    }
    // Earlier in array (lower row.order), placed in HIGHER Z bucket (+620 m from 20000):
    lights.push({
      id: 'tie-earlier-in-higher-bucket',
      role: 'hero-sign',
      districtId: 1,
      x: 50,
      y: 250,
      z: 20620,
      axis: [0, 1, 0],
      sizeM: [24, 24, 1],
      emission: [2.4, 1.1, 0.7],
      legacyEmission: [1.8, 0.3, 0.2],
    });
    // Later in array (higher row.order), placed in LOWER Z bucket (-620 m from 20000):
    lights.push({
      id: 'tie-later-in-lower-bucket',
      role: 'hero-sign',
      districtId: 1,
      x: 50,
      y: 250,
      z: 19380,
      axis: [0, 1, 0],
      sizeM: [24, 24, 1],
      emission: [2.4, 1.1, 0.7],
      legacyEmission: [1.8, 0.3, 0.2],
    });

    // Add an unbounded long source (halfLengthM > 512) near z = 0:
    lights.push({
      id: 'unbounded-ribbon',
      role: 'ordinary-sign',
      districtId: 2,
      x: -30,
      y: 260,
      z: 100,
      axis: [0, 0, 1],
      sizeM: [12, 1200, 2],
      emission: [1.8, 0.9, 2.1],
      legacyEmission: [1.1, 1.1, 1.1],
    });

    const env = createSkyriverVolumetricEnvironment();
    const shuttle = createSkyriverShuttle({ lights, volumetricEnv: env });
    const hull = shuttle.objects[0]! as THREE.Mesh;
    const material = hull.material as THREE.MeshBasicMaterial;
    const shader = { vertexShader: THREE.ShaderLib.basic.vertexShader, fragmentShader: THREE.ShaderLib.basic.fragmentShader, uniforms: {} as Record<string, { value: unknown }> };
    Reflect.apply(material.onBeforeCompile, material, [shader, null]);
    const uPickupCount = shader.uniforms.uPickupCount as { value: number };
    const uPickupPosition = shader.uniforms.uPickupPosition as { value: THREE.Vector4[] };
    const uPickupAxis = shader.uniforms.uPickupAxis as { value: THREE.Vector4[] };
    const uPickupColor = shader.uniforms.uPickupColor as { value: THREE.Vector3[] };

    const refCandidates = lights.map((source, order) => {
      const [sx, sy, sz] = source.sizeM;
      if (source.role === 'hero-sign' || source.role === 'ordinary-sign') {
        const litAreaM2 = Math.max(1e-3, sx * sy);
        const emission = source.emission as readonly [number, number, number];
        const legacyEmission = source.legacyEmission as readonly [number, number, number];
        return {
          source,
          order,
          litAreaM2,
          halfLengthM: Math.max(sx, sy) * 0.5,
          emission,
          legacyEmission,
          peakLuminance: skyriverLinearLuminance(emission),
          legacyLuminance: skyriverLinearLuminance(legacyEmission),
        };
      }
      const termId = source.role as SkyriverTrimSourceTermId;
      const coefficients = SKYRIVER_TRIM_SOURCE_COEFFICIENTS[termId];
      const sizeBoost = coefficients !== undefined && coefficients.sizeBoostAboveM !== null && sy >= coefficients.sizeBoostAboveM ? 1.5 : 1;
      const gain = coefficients !== undefined ? coefficients.gain * coefficients.pulseMean * sizeBoost : 1;
      const faceDuty = coefficients !== undefined ? coefficients.faceDuty : 0.35;
      const surfaceM2 = 2 * (sx * sy + sy * sz + sx * sz);
      const litAreaM2 = Math.max(1e-3, surfaceM2 * faceDuty);
      const emission: readonly [number, number, number] = [source.emission[0] * gain, source.emission[1] * gain, source.emission[2] * gain];
      const legacyEmission: readonly [number, number, number] = [source.legacyEmission[0] * gain, source.legacyEmission[1] * gain, source.legacyEmission[2] * gain];
      return {
        source,
        order,
        litAreaM2,
        halfLengthM: Math.max(sx, sy, sz) * 0.5,
        emission,
        legacyEmission,
        peakLuminance: skyriverLinearLuminance(emission),
        legacyLuminance: skyriverLinearLuminance(legacyEmission),
      };
    });

    const bruteForceRank = (hx: number, hy: number, hz: number, districtAllowed: boolean) => {
      const fadeStartM = env.uniforms.uEnvLightRange.value.x;
      const radiusM = env.uniforms.uEnvLightRange.value.y;
      const topNine: { row: (typeof refCandidates)[number]; score: number }[] = [];
      for (const row of refCandidates) {
        const source = row.source;
        const dx = hx - source.x, dy = hy - source.y, dz = hz - source.z;
        const half = row.halfLengthM;
        const along = Math.max(-half, Math.min(half, dx * source.axis[0] + dy * source.axis[1] + dz * source.axis[2]));
        const distance = Math.hypot(dx - source.axis[0] * along, dy - source.axis[1] * along, dz - source.axis[2] * along);
        if (distance >= radiusM) continue;
        const rangeWeight = 1 - THREE.MathUtils.smoothstep(distance, fadeStartM, radiusM);
        const lum = districtAllowed ? row.peakLuminance : row.legacyLuminance;
        const score = skyriverScatterResponse(row.litAreaM2, distance) * rangeWeight * lum;
        if (score <= 1e-6) continue;
        const last = topNine[topNine.length - 1];
        if (topNine.length < 9 || score > last!.score || (score === last!.score && row.order < last!.row.order)) {
          let insertAt = topNine.length;
          while (
            insertAt > 0
            && (score > topNine[insertAt - 1]!.score
              || (score === topNine[insertAt - 1]!.score && row.order < topNine[insertAt - 1]!.row.order))
          ) {
            insertAt -= 1;
          }
          if (topNine.length < 9) topNine.push({ row, score });
          for (let move = topNine.length - 1; move > insertAt; move -= 1) topNine[move] = topNine[move - 1]!;
          topNine[insertAt] = { row, score };
        }
      }
      const boundaryScore = topNine.length > 8 ? topNine[8]!.score : 0;
      const count = Math.min(8, topNine.length);
      return {
        count,
        positions: topNine.slice(0, count).map(({ row }) => [row.source.x, row.source.y, row.source.z, row.litAreaM2]),
        axes: topNine.slice(0, count).map(({ row }) => [...row.source.axis, row.halfLengthM]),
        colors: topNine.slice(0, count).map(({ row, score }) => {
          const weight = boundaryScore > 0 ? THREE.MathUtils.smoothstep(score, boundaryScore, boundaryScore * 1.5) : 1;
          const c = districtAllowed ? row.emission : row.legacyEmission;
          return [c[0] * weight, c[1] * weight, c[2] * weight];
        }),
      };
    };

    const wake = createWorldWakeSamples();
    const testPoses: readonly [number, number, number, boolean][] = [
      [0, 250, 0, true],
      [50, 250, 20000, true], // 8th/9th boundary tie at d = 620 m where later-index source is in lower Z bucket
      [-120, 310, -2400, true],
      [85, 190, 3200, false],
      [50, 250, 20000, false], // backward seek to 8th/9th tie pose with colour-off
      [0, 250, -500, true], // backward seek across buckets near unbounded ribbon
      [15, 420, -25000, true], // outside grid bounds
    ];
    try {
      for (const [x, y, z, districtAllowed] of testPoses) {
        shuttle.setPose(x, y, z, 0, 0, 0);
        shuttle.update({ boostVisual: 0, time: 1.0, districtAllowed, wake });
        const expected = bruteForceRank(x, y, z, districtAllowed);
        expect(uPickupCount.value).toBe(expected.count);
        for (let i = 0; i < expected.count; i += 1) {
          expect(uPickupPosition.value[i]!.toArray()).toEqual(expected.positions[i]);
          expect(uPickupAxis.value[i]!.toArray()).toEqual(expected.axes[i]);
          const actualColor = uPickupColor.value[i]!.toArray();
          expected.colors[i]!.forEach((c, ch) => expect(actualColor[ch]).toBeCloseTo(c, 6));
        }
      }
      // Explicitly verify that at [50, 250, 20000], 8th place (index 7) is the earlier-index source at z = 20620:
      shuttle.setPose(50, 250, 20000, 0, 0, 0);
      shuttle.update({ boostVisual: 0, time: 1.0, districtAllowed: true, wake });
      expect(uPickupCount.value).toBe(8);
      expect(uPickupPosition.value[7]!.z).toBe(20620);
    } finally {
      shuttle.dispose();
    }
  });

  it('wires volumetric environment and searchlight fixture uniforms into traffic hull material inside the distance gate', () => {
    const env = createSkyriverVolumetricEnvironment();
    const fixtureLights = {
      uFixtureOrigin: { value: Array.from({ length: 5 }, () => new THREE.Vector4()) },
      uFixtureAxis: { value: Array.from({ length: 5 }, () => new THREE.Vector4()) },
      uFixtureNearRadius: { value: new Float32Array(5) },
      uFixtureColor: { value: Array.from({ length: 5 }, () => new THREE.Vector3()) },
      uFixturePower: { value: 1 },
    };
    const traffic = createSkyriverTraffic({
      seed: 424242,
      quality: TRAFFIC_QUALITY_TIERS.low,
      maxImpostors: 64,
      fixtureLights,
      volumetricEnv: env,
    });
    try {
      const carMesh = traffic.objects[0] as THREE.InstancedMesh;
      expect(carMesh).toBeDefined();
      const material = carMesh.material as THREE.MeshBasicMaterial;
      expect(material.customProgramCacheKey()).toBe('skyriver-hull-planar-finish-v14');
      const shader = {
        vertexShader: THREE.ShaderLib.basic.vertexShader,
        fragmentShader: THREE.ShaderLib.basic.fragmentShader,
        uniforms: {} as Record<string, { value: unknown }>,
      };
      Reflect.apply(material.onBeforeCompile, material, [shader, null]);
      expect(shader.vertexShader).toContain('float fixedLamp = (1.0-step(.25,abs(aPart-4.0)))');
      expect(shader.vertexShader).toContain('+(1.0-step(.25,abs(aPart-7.0)))');
      expect(shader.vertexShader).toContain('trafficIdentityDeform(aAppearance, transformed, min(fixedLamp,1.0), aCabin)');
      expect(shader.fragmentShader).toContain(VEHICLE_FINISH_GLSL);
      expect(shader.fragmentShader).toContain('VehicleFinishSample carFinish = vehicleFinish(');
      expect(shader.vertexShader).toContain('attribute float aCabin;');
      expect(shader.fragmentShader.split('vec3 vehiclePaintPalette(')).toHaveLength(2);
      expect(shader.uniforms.uFixtureOrigin).toBe(fixtureLights.uFixtureOrigin);
      expect(shader.uniforms.uFixtureAxis).toBe(fixtureLights.uFixtureAxis);
      expect(shader.uniforms.uEnvDistrictTint).toBe(env.uniforms.uEnvDistrictTint);
      expect(shader.uniforms.uEnvScatterGain).toBe(env.uniforms.uEnvScatterGain);
      expect(shader.uniforms.uEnvBeamGain).toBe(env.uniforms.uEnvBeamGain);
      expect(shader.fragmentShader).toContain('float skyriverSurfacePhaseHG(');
      expect(shader.fragmentShader).toContain('vec3 fixtureSurfaceLight(');

      // Check that body light and haze stay inside the distance gate.
      const gateIdx = shader.fragmentShader.indexOf('if (vTrafficLamp < 0.5 && vTrafficGlass < 0.5 && clearcoatFade > 0.001) {');
      expect(gateIdx).toBeGreaterThan(-1);
      const gatedSlice = shader.fragmentShader.slice(gateIdx);
      expect(gatedSlice).toMatch(/fixtureSurfaceLight\(vTrafficWorld,\s*carNormal\)\s*\*\s*surfaceAlbedo\s*\*\s*uEnvBeamGain/);
      expect(gatedSlice).toMatch(/uEnvDistrictTint\s*\*\s*surfaceAlbedo\s*\*\s*\(uEnvScatterGain/);
    } finally {
      traffic.dispose();
    }
  });
});
