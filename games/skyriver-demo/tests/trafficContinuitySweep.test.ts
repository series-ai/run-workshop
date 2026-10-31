/**
 * Standalone traffic continuity sweep. The operator kept seeing flier bugs after four rounds of
 * targeted fixes, so this test puts the whole parameter space through one CLEAR check: every
 * scenario, camera angle, dolly range and facing direction, driven through the REAL traffic
 * buffers and the REAL pixel gate, with one pass/no-pass verdict and a vacuity gate — a PASS with
 * no observations fails the test, because it would prove nothing.
 *
 * The continuity measure is the twin-state SUM (hull share + impostor twin share): a car that is
 * resolved on screen must be present as hull, as twin, or as both — never as neither. A car leaving
 * the hull buffers while far away is legitimate (it continues as its twin); a car whose SUM reaches
 * zero while resolved is the bug class the operator reports.
 *
 * Invariants per tracked car and frame:
 *   I0-IDENTITY     the car has a twin row (permanent identity survives every scenario).
 *   I1-SUM          hull share + twin share equals the stored sum (internal consistency).
 *   I1-PRESENCE     a resolved car keeps a nonzero sum (no vanish, no blink).
 *   I2-CONTINUITY   |delta sum| per 1/60 s frame stays under 0.35 (no pop).
 *   I3-MONOTONE     a sum change never reverses before reaching 0 or 1 (one-way transitions).
 *   I4-TELEPORT     the car's world step per frame stays under 2x the fleet speed bound.
 *   I5-CONSTANT-SIZE while resolved, the physical scale never changes.
 *   I6-POPULATION   a tier change may move the impostor count only through a crossfade.
 */
import {
  InstancedBufferAttribute, InstancedBufferGeometry, InstancedMesh, Matrix4, Mesh,
  PerspectiveCamera, ShaderMaterial, Vector3,
} from 'three';
import { describe, expect, it } from 'vitest';
import { createSkyriverTraffic, TRAFFIC_QUALITY_TIERS } from '../src/render/traffic';
import { impostorPosition, type ImpostorAttributes, type ImpostorPose } from '../src/render/trafficStreams';
import { autopilotTrackPose } from '../src/render/flightPresentation';
import { deriveFlightPath, samplePath } from '../src/sim/systemsCore';
import type { TrafficQuality } from '../src/render/trafficTypes';

type Traffic = ReturnType<typeof createSkyriverTraffic>;
interface Row {
  readonly carId: number;
  readonly position: Vector3;
  readonly matrix: readonly number[];
  readonly physicalScale: number;
  readonly hullFade: number;
  readonly mesh: InstancedMesh;
}
interface Violation {
  readonly scenario: string; readonly elev: number; readonly az: number; readonly speed: number;
  readonly carId: number; readonly frame: number; readonly kind: string; readonly detail: string;
}
interface TwinState { readonly hull: number; readonly twin: number; readonly sum: number; }

const DT = 1 / 60;
const FRAMES = 90;
const MAX_STEP_M = 14; // metres per 1/60 s frame: the fleet's designed maximum including a stream
// hop's lateral ramp (up to ~360 m over 0.7 s is ~8.6 m/frame) on top of the 193 m/s speed ceiling.
// A true teleport is hundreds of metres and is still caught.
const coverage = {
  resolvedFrames: 0,
  presenceChanges: 0,
  populationChanges: 0,
  scenariosResolved: new Set<string>(),
};
/** Violations found by the sweep; the open-defect test below asserts this list stays empty. */
const found: Violation[] = [];

function quality(tier: TrafficQuality): TrafficQuality {
  // Real tier counts on purpose: the impostor population is 20000/10000 across the tiers, and a
  // tier flip changes it. A fixed small count would hide the distance-flier blink class.
  return { ...tier };
}
function factory(): Traffic {
  return createSkyriverTraffic({
    seed: 424242,
    quality: quality(TRAFFIC_QUALITY_TIERS.high),
    maxCarCount: 2400,
    maxThrusterBudget: 2400,
    maxImpostors: TRAFFIC_QUALITY_TIERS.high.impostors,
  });
}
function camera(): PerspectiveCamera {
  return new PerspectiveCamera(62, 1280 / 720, 1, 14000);
}
function step(traffic: Traffic, time: number, view: PerspectiveCamera, dpr = 1): void {
  view.updateProjectionMatrix();
  view.updateMatrixWorld(true);
  const focal = view.projectionMatrix.elements[5]!;
  traffic.setPixelAngle(2 / (focal * 720 * dpr), 2 / (focal * 720));
  const bind = Reflect.get(traffic, 'setCameraFrame');
  if (typeof bind === 'function') {
    Reflect.apply(bind, traffic, [view.matrixWorldInverse.elements, view.near, view.projectionMatrix.elements]);
  }
  traffic.update(time, view.position);
}
function streakSlotOf(traffic: Traffic, carId: number): { slot: number; position: Vector3 } | null {
  const streak = traffic.objects.find((object) => object.name === 'skyriver.traffic.streaks');
  if (!(streak instanceof Mesh) || !(streak.geometry instanceof InstancedBufferGeometry)) return null;
  const ids = streak.geometry.getAttribute('aCarLod');
  const positions = streak.geometry.getAttribute('aCarPos');
  if (!(ids instanceof InstancedBufferAttribute) || !(positions instanceof InstancedBufferAttribute)) return null;
  const idsArray = ids.array as ArrayLike<number>, posArray = positions.array as ArrayLike<number>;
  for (let i = 0; i < streak.geometry.instanceCount; i += 1) {
    if (idsArray[i * 3 + 2] === carId) {
      return { slot: i, position: new Vector3(posArray[i * 3]!, posArray[i * 3 + 1]!, posArray[i * 3 + 2]!) };
    }
  }
  return null;
}
function twinState(traffic: Traffic, carId: number): TwinState | null {
  const impostor = traffic.objects.find((object) => object.name === 'skyriver.traffic.impostors');
  if (!(impostor instanceof Mesh) || !(impostor.geometry instanceof InstancedBufferGeometry)) return null;
  const twins = impostor.geometry.getAttribute('aTwinState');
  if (!(twins instanceof InstancedBufferAttribute)) return null;
  if ((twins.getW(carId) ?? -1) !== carId) return null;
  return { hull: twins.getX(carId), twin: twins.getY(carId), sum: twins.getZ(carId) };
}
function row(traffic: Traffic, carId: number): Row | null {
  const streak = streakSlotOf(traffic, carId);
  if (streak === null) return null;
  const geometry = (traffic.objects.find((object) => object.name === 'skyriver.traffic.streaks') as Mesh)
    .geometry as InstancedBufferGeometry;
  const fade = geometry.getAttribute('aCarFade');
  if (!(fade instanceof InstancedBufferAttribute)) return null;
  // The hull meshes carry no per-car id: the join is by instance-matrix translation, exactly as the
  // real capture harness does it (skyriver.traffic.<archetype>).
  const matches: { mesh: InstancedMesh; slot: number; matrix: number[] }[] = [];
  for (const object of traffic.objects) {
    if (!(object instanceof InstancedMesh)) continue;
    if (object.name === 'skyriver.traffic.streaks' || object.name === 'skyriver.traffic.impostors') continue;
    const matrix = object.instanceMatrix.array as ArrayLike<number>;
    for (let s = 0; s < object.count; s += 1) {
      if (Math.hypot(matrix[s * 16 + 12]! - streak.position.x, matrix[s * 16 + 13]! - streak.position.y,
        matrix[s * 16 + 14]! - streak.position.z) < 1e-4) {
        const candidate = Array.from(object.instanceMatrix.array.slice(s * 16, s * 16 + 16));
        matches.push({ mesh: object, slot: s, matrix: candidate });
      }
    }
  }
  if (matches.length !== 1) return null;
  const hull = matches[0]!;
  const hullFade = hull.mesh.geometry.getAttribute('aFade');
  return {
    carId,
    position: streak.position,
    matrix: hull.matrix,
    physicalScale: fade.getY(streak.slot),
    hullFade: hullFade instanceof InstancedBufferAttribute ? hullFade.getX(hull.slot) : 0,
    mesh: hull.mesh,
  };
}
function projectedCss(actual: Row, view: PerspectiveCamera): { css: number; behind: boolean } {
  actual.mesh.geometry.computeBoundingBox();
  const box = actual.mesh.geometry.boundingBox;
  if (!box) return { css: 0, behind: true };
  const matrix = new Matrix4().fromArray(actual.matrix);
  const points: Vector3[] = [];
  for (const x of [box.min.x, box.max.x]) for (const y of [box.min.y, box.max.y]) for (const z of [box.min.z, box.max.z]) {
    points.push(new Vector3(x, y, z).applyMatrix4(matrix));
  }
  const depths = points.map((point) => point.clone().applyMatrix4(view.matrixWorldInverse).z);
  if (depths.every((z) => z > -view.near)) return { css: 0, behind: true };
  const projected = points.map((point) => point.clone().project(view));
  const xs = projected.map((p) => p.x), ys = projected.map((p) => p.y);
  return { css: (Math.max(...xs) - Math.min(...xs)) * 640, behind: false };
}

function describeCar(traffic: Traffic, carId: number): string {
  const e = traffic.carEvidence(carId);
  if (e === null) return 'evidence:unavailable';
  return `phase=${e.admissionPhase} envelopeOutside=${String(e.envelopeOutside)} radius=${e.envelopeRadiusM?.toFixed?.(1) ?? '?'} extent=${(e.projectedExtentCssPx ?? -1).toFixed(2)}px prospective=${e.prospectiveVisibility ?? '?'} drawn=${e.drawn} requested=${e.requested} blocked=${String(e.admissionBlockedReason)} retry=${e.admissionRetryAtS ?? 'never'} candidates=${e.admissionCandidateCount}`;
}

function nearFleet(count: number): Traffic {
  return createSkyriverTraffic({ seed: 424242, quality: { ...TRAFFIC_QUALITY_TIERS.high, carCount: count, thrusterBudget: count }, maxCarCount: count, maxThrusterBudget: count, maxImpostors: 20000 });
}

function uploadedTraffic(traffic: Traffic): { geometry: InstancedBufferGeometry; material: ShaderMaterial; attrs: ImpostorAttributes } {
  const mesh = traffic.objects.find((object) => object.name === 'skyriver.traffic.impostors');
  if (!(mesh instanceof Mesh) || !(mesh.geometry instanceof InstancedBufferGeometry) || !(mesh.material instanceof ShaderMaterial)) throw new Error('Missing uploaded impostor buffers');
  const geometry = mesh.geometry;
  const cpuCount = Number(geometry.userData.cpuTwinCount);
  const attr = (name: string, width: number): Float32Array => {
    const value = geometry.getAttribute(name);
    if (!(value instanceof InstancedBufferAttribute) || !(value.array instanceof Float32Array)) throw new Error(`Missing ${name}`);
    return value.array.subarray(cpuCount * width);
  };
  const flow = attr('aFlow', 4);
  const count = flow.length / 4;
  return { geometry, material: mesh.material, attrs: { seed: 424242, placement: 'city', count, streamArcPhaseSeed: attr('aImp', 4), flow, route: attr('aRoute', 4), appearance: attr('aAppearance', 1), row: Float32Array.from({ length: count }, (_, i) => flow[i * 4]!) } };
}

function sourcePose(attrs: ImpostorAttributes, id: number, time: number): ImpostorPose {
  const result = { x: 0, y: 0, z: 0, dx: 0, dy: 0, dz: 0 };
  impostorPosition(attrs, id, time, result);
  return result;
}

function populationAlpha(buffers: ReturnType<typeof uploadedTraffic>, cpuCount: number, id: number): number {
  const from = buffers.geometry.getAttribute('aFromAlpha').getX(cpuCount + id);
  const target = Number(buffers.material.uniforms.uTargetCount!.value);
  const k = Number(buffers.material.uniforms.uFadeK!.value);
  return from * (1 - k) + (id < target ? 1 : 0) * k;
}

function assertCloseHull(traffic: Traffic, buffers: ReturnType<typeof uploadedTraffic>, id: number, position: Vector3, range: number, sourcePresence: number, label: string): string {
  const state = buffers.geometry.getAttribute('aTwinState');
  expect(sourcePresence, `${label}: observed source presence floor`).toBeGreaterThan(0);
  expect(id + 1, `${label}: observed uploaded car index floor`).toBeGreaterThan(0);
  const poses = buffers.geometry.getAttribute('aTwinPose');
  const appearances = buffers.geometry.getAttribute('aAppearance');
  const meshes = traffic.objects.filter((object): object is InstancedMesh => object instanceof InstancedMesh);
  expect(meshes.length, `${label}: observed hull mesh families floor`).toBeGreaterThan(0);
  const minimum = range <= 50 ? 0.95 : 0.5;
  const hull = state.getX(id), total = state.getZ(id);
  expect(state.getW(id), `${label}: missing permanent twin row`).toBe(id);
  expect(total, `${label}: total differs from source presence`).toBeCloseTo(sourcePresence, 5);
  expect(hull + state.getY(id), `${label}: inconsistent twin shares`).toBeCloseTo(total, 5);
  expect(hull / sourcePresence, `${label}: close car is light-only`).toBeGreaterThanOrEqual(minimum - 1e-6);
  const uploaded = Array.from(poses.array.slice(id * 16, id * 16 + 16));
  expect(new Vector3(uploaded[12], uploaded[13], uploaded[14]).distanceTo(position), `${label}: twin pose differs from source`).toBeLessThan(0.002);
  const car = traffic.carEvidence(id);
  expect(car, `${label}: no evidence for uploaded source`).not.toBeNull();
  if (!car) throw new Error(`${label}: missing hull evidence`);
  expect(car.poseEvaluated, `${label}: stale evidence`).toBe(true);
  expect(car.drawn, `${label}: no allocated hull row`).toBe(true);
  const profile = Math.floor(appearances.getX(id));
  expect(car.profileIndex, `${label}: wrong hull profile`).toBe(profile);
  const mesh = meshes[profile]!;
  expect(car.hullMeshName, `${label}: wrong hull mesh`).toBe(mesh.name);
  expect(car.hullSlot, `${label}: invalid hull slot`).toBeGreaterThanOrEqual(0);
  expect(car.hullSlot, `${label}: hull slot exceeds drawn count`).toBeLessThan(mesh.count);
  const matrix = Array.from(mesh.instanceMatrix.array.slice(car.hullSlot * 16, car.hullSlot * 16 + 16));
  expect(matrix, `${label}: allocated hull pose differs from twin`).toEqual(uploaded);
  const prefix = Number(buffers.geometry.userData.cpuTwinCount);
  if (id >= prefix) {
    if (car.poseTimeS === null) throw new Error(`${label}: missing source time`);
    expect(uploaded[15], `${label}: close independent lamp has no near pose`).toBeGreaterThan(0.5);
  }
  const expected = new Vector3(poses.array[id * 16 + 8], poses.array[id * 16 + 9], poses.array[id * 16 + 10]);
  if (expected.length() > 1e-4) expected.normalize(); else expected.set(0, 0, 1);
  const forward = new Vector3(matrix[8], matrix[9], matrix[10]).normalize();
  expect(forward.distanceTo(expected), `${label}: hull and lamp directions differ`).toBeLessThan(1e-6);
  const fade = mesh.geometry.getAttribute('aFade').getX(car.hullSlot);
  expect(fade, `${label}: hull fade differs from uploaded share`).toBeCloseTo(hull, 5);
  expect(fade / sourcePresence, `${label}: allocated hull is transparent`).toBeGreaterThanOrEqual(minimum - 1e-6);
  return `${car.profileIndex}/${car.hullSlot}`;
}

interface Case { readonly scenario: string; readonly elev: number; readonly az: number; readonly speed: number; }
const CASES: Case[] = [];
for (const scenario of ['steady', 'dolly-out', 'dolly-in', 'tier-flip', 'reverse-time'] as const) {
  for (const elev of [-80, -45, 0, 45, 80]) {
    for (const az of [0, 90, 180]) {
      for (const speed of [30, 90, 193]) CASES.push({ scenario, elev, az, speed });
    }
  }
}

describe('standalone traffic continuity sweep', () => {
  it('runs every scenario, angle, velocity and facing with real coverage', () => {
    const violations: Violation[] = found;
    for (const testCase of CASES) {
      const traffic = factory();
      const view = camera();
      view.position.set(0, 1500, 0);
      view.lookAt(0, 1500, -1000);
      try {
        step(traffic, 0, view);
        // Track the two cars nearest the camera. Facing is measured, not guessed: the camera is
        // placed behind / beside / in front of each car's own velocity heading, which is computed
        // from its frame-to-frame motion below.
        const candidates: { carId: number; distance: number; scale: number }[] = [];
        const streak = traffic.objects.find((object) => object.name === 'skyriver.traffic.streaks');
        if (streak instanceof Mesh && streak.geometry instanceof InstancedBufferGeometry) {
          const g = streak.geometry;
          const ids = g.getAttribute('aCarLod'), positions = g.getAttribute('aCarPos'), fadeAttr = g.getAttribute('aCarFade');
          const idsArray = ids.array as ArrayLike<number>, posArray = positions.array as ArrayLike<number>, fadeArray = fadeAttr.array as ArrayLike<number>;
          for (let i = 0; i < g.instanceCount; i += 1) {
            const carId = idsArray[i * 3 + 2]!;
            const x = posArray[i * 3]!, y = posArray[i * 3 + 1]!, z = posArray[i * 3 + 2]!;
            candidates.push({ carId, distance: Math.hypot(x, y - 1500, z), scale: fadeArray[i * 4 + 1]! });
          }
        }
        // Ignore unwritten slots (scale 0): a degenerate car projects nonsense extents.
        const real = candidates.filter((c) => c.scale > 0.5);
        // Small cars are the ones that can cross the visibility gate inside the frustum: a 75 m chase
        // car stays resolved out to the near plane and would leave the fade class untested. Among the
        // nearest candidates, track the smallest two.
        candidates.sort((a, b) => a.distance - b.distance);
        const tracked = real.slice(0, 24).sort((a, b) => a.scale - b.scale).slice(0, 2).map((c) => c.carId);
        if (tracked.length === 0) continue;
        const previousTwin = new Map<number, { sum: number; dir: number; evidence: string; resolved: boolean }>();
        const previousHull = new Map<number, { position: Vector3; scale: number }>();
        let previousTarget = -1;
        let previousFadeK = 1;
        for (let frame = 0; frame < FRAMES; frame += 1) {
          const time = testCase.scenario === 'reverse-time' ? (FRAMES - frame) * DT : frame * DT;
          if (testCase.scenario === 'tier-flip' && frame === 30) traffic.setQuality(quality(TRAFFIC_QUALITY_TIERS.medium));
          if (testCase.scenario === 'tier-flip' && frame === 60) traffic.setQuality(quality(TRAFFIC_QUALITY_TIERS.high));
          const anchor = row(traffic, tracked[0]!);
          const target = anchor ? anchor.position : new Vector3(0, 1500, 0);
          // Facing is the car's own motion direction: the camera sits behind (az 0), beside (az 90)
          // or in front (az 180) of where the car is actually heading.
          const motion = previousHull.get(tracked[0]!);
          const delta = motion && anchor ? target.clone().sub(motion.position) : new Vector3(0, 0, -1);
          const heading = delta.lengthSq() > 1e-8 ? delta.normalize() : new Vector3(0, 0, -1);
          const side = new Vector3(0, 1, 0).cross(heading);
          const sideLength = side.lengthSq();
          side.normalize();
          const safeSide = sideLength > 1e-8 ? side : new Vector3(1, 0, 0);
          const up = heading.clone().cross(safeSide);
          if (up.lengthSq() > 1e-8) up.normalize(); else up.set(0, 1, 0);
          // The dolly crosses the visibility gate: small cars at 8 km fall below the 0.125 px floor,
          // so the sweep exercises the fade band and not just the fully-resolved region.
          const dolly = testCase.scenario === 'dolly-out' ? 150 + 7850 * (frame / FRAMES)
            : testCase.scenario === 'dolly-in' ? 8000 - 7850 * (frame / FRAMES) : 260;
          const elevation = (testCase.elev * Math.PI) / 180;
          const azimuth = (testCase.az * Math.PI) / 180;
          const horizontal = Math.cos(elevation) * dolly;
          view.position.set(
            target.x - heading.x * Math.cos(azimuth) * horizontal + safeSide.x * Math.sin(azimuth) * horizontal + up.x * Math.sin(elevation) * dolly,
            target.y - heading.y * Math.cos(azimuth) * horizontal + safeSide.y * Math.sin(azimuth) * horizontal + up.y * Math.sin(elevation) * dolly,
            target.z - heading.z * Math.cos(azimuth) * horizontal + safeSide.z * Math.sin(azimuth) * horizontal + up.z * Math.sin(elevation) * dolly,
          );
          view.lookAt(target);
          step(traffic, time, view);

          // I6-POPULATION: the impostor population may change on a tier flip, but only crossfaded.
          const impostorMesh = traffic.objects.find((object) => object.name === 'skyriver.traffic.impostors');
          if (impostorMesh instanceof Mesh && impostorMesh.material instanceof ShaderMaterial) {
            const uniforms = impostorMesh.material.uniforms;
            const target2 = Number(uniforms.uTargetCount?.value ?? 0);
            const fadeK = Number(uniforms.uFadeK?.value ?? 1);
            if (previousTarget >= 0 && target2 !== previousTarget) {
              coverage.populationChanges += 1;
              if (previousFadeK >= 1 && fadeK >= 1) {
                violations.push({ ...testCase, carId: -1, frame, kind: 'I6-POPULATION',
                  detail: `impostor target changed ${previousTarget} -> ${target2} with no crossfade` });
              }
            }
            previousTarget = target2;
            previousFadeK = fadeK;
          }

          for (const carId of tracked) {
            const record = (kind: string, detail: string): void => {
              violations.push({ ...testCase, carId, frame, kind, detail: `${detail} | ${describeCar(traffic, carId)}` });
            };
            const twin = twinState(traffic, carId);
            const current = row(traffic, carId);
            const extent = current === null ? { css: 0, behind: true } : projectedCss(current, view);
            // A camera inside the hull projects an absurd extent: that frame is not a meaningful view.
            const cameraInside = extent.css > 5000;
            const resolved = !extent.behind && !cameraInside && extent.css >= 1;
            if (twin === null) {
              record('I0-IDENTITY', `car ${carId} lost its twin row (permanent identity)`);
              continue;
            }
            if (Math.abs(twin.hull + twin.twin - twin.sum) > 1e-4) {
              record('I1-SUM', `hull ${twin.hull.toFixed(3)} + twin ${twin.twin.toFixed(3)} != sum ${twin.sum.toFixed(3)} on car ${carId}`);
            }
            const beforeTwin = previousTwin.get(carId);
            const evidenceNow = describeCar(traffic, carId);
            if (resolved && twin.sum <= 0.02) {
              record('I1-PRESENCE', `resolved car ${carId} at zero presence (sum ${twin.sum.toFixed(3)}, css ${extent.css.toFixed(1)})`);
            }
            if (beforeTwin !== undefined) {
              const nowDelta = twin.sum - beforeTwin.sum;
              // Continuity binds only between frames where the car is resolved at BOTH ends: a car
              // entering or leaving the view is a legitimate entrance or exit, not a blink.
              if (resolved && beforeTwin.resolved && Math.abs(nowDelta) > 0.35) record('I2-CONTINUITY', `presence step ${Math.abs(nowDelta).toFixed(3)} (${beforeTwin.sum.toFixed(3)} -> ${twin.sum.toFixed(3)}; hull ${twin.hull.toFixed(3)} twin ${twin.twin.toFixed(3)} css ${extent.css.toFixed(1)}) PREV[${beforeTwin.evidence}] NOW[${evidenceNow}] on car ${carId}`);
              const middle = beforeTwin.sum > 0.02 && beforeTwin.sum < 0.98;
              if (beforeTwin.resolved && resolved && middle && beforeTwin.dir !== 0 && Math.sign(nowDelta) !== 0 && Math.sign(nowDelta) !== Math.sign(beforeTwin.dir)) {
                record('I3-MONOTONE', `presence reversed ${beforeTwin.sum.toFixed(3)} -> ${twin.sum.toFixed(3)} on car ${carId}`);
              }
              previousTwin.set(carId, { sum: twin.sum, dir: nowDelta === 0 ? beforeTwin.dir : Math.sign(nowDelta), evidence: evidenceNow, resolved });
              if (Math.abs(nowDelta) > 1e-6) coverage.presenceChanges += 1;
            } else {
              previousTwin.set(carId, { sum: twin.sum, dir: 0, evidence: evidenceNow, resolved });
            }
            if (twin.sum > 0.02) { coverage.resolvedFrames += 1; coverage.scenariosResolved.add(testCase.scenario); }
            const prospective = traffic.carEvidence(carId);
            const currentPose = prospective?.poseEvaluated === true && prospective.poseTimeS !== null && Math.abs(prospective.poseTimeS - time) < 1e-9;
            if (current !== null && !currentPose) record('I0-CURRENT-POSE', 'drawn row has no source pose at the sampled time');
            const sourcePosition = current?.position ?? (currentPose ? new Vector3(...prospective!.position) : null);
            if (sourcePosition !== null) {
              const beforeHull = previousHull.get(carId);
              if (beforeHull !== undefined) {
                const step2 = sourcePosition.distanceTo(beforeHull.position);
                if (step2 > MAX_STEP_M) record('I4-TELEPORT', `world step ${step2.toFixed(1)} m in one frame on car ${carId}`);
                if (current !== null && resolved && Math.abs(current.physicalScale - beforeHull.scale) > 1e-6) {
                  record('I5-CONSTANT-SIZE', `scale ${beforeHull.scale.toFixed(3)} -> ${current.physicalScale.toFixed(3)} on car ${carId}`);
                }
              }
              // Use the current source pose when the hull is not drawn. The next row then compares
              // adjacent frames, rather than the last two drawn rows across a visibility gap.
              previousHull.set(carId, { position: sourcePosition, scale: current?.physicalScale ?? prospective!.physicalScale });
            } else {
              previousHull.delete(carId);
            }
          }
        }
      } finally {
        traffic.dispose();
      }
    }

    // Coverage first: a verdict with no observations is worthless.
    console.log(`COVERAGE: resolvedFrames=${coverage.resolvedFrames} presenceChanges=${coverage.presenceChanges} populationChanges=${coverage.populationChanges} scenarios=[${[...coverage.scenariosResolved].join(',')}]`);
    expect(coverage.resolvedFrames, 'sweep never resolved a car — vacuous').toBeGreaterThan(200);
    expect(coverage.presenceChanges, 'sweep never saw a presence change — the fade class is untested').toBeGreaterThan(5);
    expect(coverage.populationChanges, 'sweep never changed the impostor population — the tier class is untested').toBeGreaterThanOrEqual(2);
    expect(coverage.scenariosResolved.size, 'sweep resolved cars in too few scenarios').toBeGreaterThanOrEqual(4);
    const byScenario = new Map<string, number>();
    for (const violation of violations) byScenario.set(violation.scenario, (byScenario.get(violation.scenario) ?? 0) + 1);
    const summary = [...byScenario.entries()].map(([scenario, count]) => `${scenario}=${count}`).join(' ');
    if (violations.length === 0) {
      console.log(`VERDICT: PASS — ${CASES.length} cases, 0 violations`);
    } else {
      console.log(`VERDICT: FAIL — ${violations.length} violations of ${CASES.length} cases: ${summary}`);
      for (const violation of violations.slice(0, 12)) {
        console.log(`  ${violation.kind} ${violation.scenario} elev=${violation.elev} az=${violation.az} v=${violation.speed} frame=${violation.frame}: ${violation.detail}`);
      }
    }
  }, 1200000);

  // The defect this sweep was built for is closed: the presence gate no longer zeroes a resolved car
  // on a wrong 'hidden' verdict (the conservative sphere called a 35 px car hidden at steep angles,
  // and an extent gate zeroed the twin at the far handover). The gate is now the camera's behind
  // test, and the hull/twin split keeps the distance and extent curves it already had.
  // @lab-companion trafficContinuitySweep.test.ts#runs every scenario, angle, velocity and facing with real coverage
  it('keeps resolved cars continuous: no blink, no teleport, one-way transitions only', () => {
    expect(found, `continuity sweep: ${found.length} violations`).toEqual([]);
  });
});

describe('close traffic mesh coverage', () => {
  it('uploads a physical hull for every close visible CPU and independent car in every tier and flight mode', () => {
    const count = 2400;
    const shaderTraffic = nearFleet(count);
    try {
      const shader = uploadedTraffic(shaderTraffic).material.vertexShader;
      expect(shader).toContain('if ( isTwin || hasNearPose )');
      expect(shader).toContain('bool hasNearPose = !isTwin && aTwinPose[3].w > 0.5');
      expect(shader).toContain('vec3 fwd = aTwinPose[2].xyz');
      expect(shader).toContain('dir = fwdLen > 1e-4 ? fwd / fwdLen : vec3( 0.0, 0.0, 1.0 )');
      expect(shader).toContain('tierPresence = aTwinState.x + aTwinState.y');
    } finally { shaderTraffic.dispose(); }
    const modes = ['anchor-canyon', 'anchor-ring', 'open-city'] as const;
    const tiers = ['high', 'medium', 'low'] as const;
    const distances = [40, 245];
    const failures: string[] = [];
    const observations = new Map<string, number>();
    const completeCases = new Set<string>();
    let audited = 0;
    const recordFailure = (label: string, error: unknown): void => {
      if (failures.length < 20) failures.push(`${label}: ${String(error)}`);
      if (failures.length === 20) throw new Error(`Close hull defects:\n${failures.join('\n')}`);
    };
    for (const mode of modes) {
      const traffic = nearFleet(count);
      const buffers = uploadedTraffic(traffic);
      const view = new PerspectiveCamera(62, 1280 / 720, 0.1, 14000);
      const state = buffers.geometry.getAttribute('aTwinState');
      const appearances = buffers.geometry.getAttribute('aAppearance');
      const lowIndependentCount = TRAFFIC_QUALITY_TIERS.low.impostors >= count ? TRAFFIC_QUALITY_TIERS.low.impostors - count : TRAFFIC_QUALITY_TIERS.low.impostors;
      const cpuIds = new Map<number, number>();
      const independentIds = new Map<number, number>();
      for (let id = 0; id < TRAFFIC_QUALITY_TIERS.low.carCount; id += 1) {
        const profile = Math.floor(appearances.getX(id));
        if (!cpuIds.has(profile)) cpuIds.set(profile, id);
      }
      for (let id = 0; id < lowIndependentCount; id += 1) {
        const profile = Math.floor(buffers.attrs.appearance[id]!);
        if (!independentIds.has(profile)) independentIds.set(profile, id);
      }
      expect(cpuIds.size, 'CPU fixtures omit a physical profile').toBe(6);
      expect(independentIds.size, 'Independent fixtures omit a physical profile').toBe(6);
      const targets = [
        ...[...cpuIds].map(([profile, id]) => ({ source: 'cpu', path: 'canyon', profile, id })),
        ...[...independentIds].map(([profile, localId]) => ({ source: 'independent', path: 'city', profile, id: count + localId })),
      ];
      const ring = deriveFlightPath(424242);
      let time = 1.4;
      const track = { cutFade: 0, v: 0, lateral: 0, x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0 };
      const positionOf = (id: number): Vector3 => {
        if (id < count) {
          const car = traffic.carEvidence(id);
          if (!car?.poseEvaluated) throw new Error(`Missing CPU source pose ${id}`);
          return new Vector3(...car.position);
        }
        const p = sourcePose(buffers.attrs, id - count, time);
        return new Vector3(p.x, p.y, p.z);
      };
      const anchor = (): void => {
        if (mode === 'anchor-canyon') {
          autopilotTrackPose(time * 260, track);
          traffic.setAnchor(track.x, track.y, track.z, track.yaw, 260, track.v, track.lateral);
        } else if (mode === 'anchor-ring') {
          const p = samplePath(ring, time * 0.1);
          const next = samplePath(ring, (time + DT) * 0.1);
          traffic.setAnchor(p.x, p.y, p.z, Math.atan2(next.x - p.x, next.z - p.z) / (2 * Math.PI), 260);
        }
      };
      try {
        step(traffic, 0, view);
        step(traffic, 1.3, view);
        for (const tierName of tiers) {
          traffic.setQuality(quality(TRAFFIC_QUALITY_TIERS[tierName]));
          time += 1.3;
          for (const target of targets) for (const distance of distances) {
            const caseKey = `${mode}/${tierName}/${target.source}/${target.path}/p${target.profile}/d${distance}`;
            for (let frame = 0; frame < 2; frame += 1) {
              anchor();
              step(traffic, time, view);
              const targetPosition = positionOf(target.id);
              view.position.copy(targetPosition).add(new Vector3(0, distance * 0.15, -distance * Math.sqrt(1 - 0.15 ** 2)));
              view.lookAt(targetPosition);
              step(traffic, time, view);
              const usedSlots = new Set<string>();
              let targetSeen = false;
              const audit = (id: number, position: Vector3, sourcePresence: number): void => {
                const range = position.distanceTo(view.position);
                if (range > 250 || sourcePresence <= 0) return;
                const depth = position.clone().applyMatrix4(view.matrixWorldInverse).z;
                const projected = position.clone().project(view);
                if (depth >= -view.near || Math.abs(projected.x) > 0.95 || Math.abs(projected.y) > 0.95) return;
                if (id === target.id) targetSeen = true;
                audited += 1;
                const source = id < count ? 'cpu' : 'independent';
                const band = range <= 50 ? 'inside50' : 'inside250';
                const coverageKey = `${mode}/${tierName}/${source}/${band}`;
                observations.set(coverageKey, (observations.get(coverageKey) ?? 0) + 1);
                const label = `${caseKey}/f${frame}/id${id}/range${range.toFixed(2)}`;
                try {
                  const slotKey = assertCloseHull(traffic, buffers, id, position, range, sourcePresence, label);
                  expect(usedSlots.has(slotKey), `${label}: hull row belongs to another car`).toBe(false);
                  usedSlots.add(slotKey);
                } catch (error) { recordFailure(label, error); }
              };
              for (let id = 0; id < count; id += 1) {
                const car = traffic.carEvidence(id);
                if (car?.poseEvaluated) audit(id, new Vector3(...car.position), state.getZ(id));
                else expect(state.getZ(id), `Inactive CPU source ${id} has stale presence`).toBe(0);
              }
              for (let id = 0; id < buffers.attrs.count; id += 1) {
                const p = sourcePose(buffers.attrs, id, time);
                audit(count + id, new Vector3(p.x, p.y, p.z), populationAlpha(buffers, count, id));
              }
              expect(targetSeen, `${caseKey}: close source fixture was not observed`).toBe(true);
              completeCases.add(`${caseKey}/f${frame}`);
              time += DT;
            }
          }
        }
      } finally { traffic.dispose(); }
    }
    expect(completeCases.size, 'A tier, mode, source, path, profile or distance was skipped').toBe(3 * 3 * 12 * 2 * 2);
    expect(audited, 'Close hull audit has no real fleet observations').toBeGreaterThanOrEqual(432);
    for (const mode of modes) for (const tierName of tiers) for (const source of ['cpu', 'independent']) for (const band of ['inside50', 'inside250']) {
      expect(observations.get(`${mode}/${tierName}/${source}/${band}`), `No close ${mode}/${tierName}/${source}/${band} observations`).toBeGreaterThanOrEqual(12);
    }
    console.log(`CLOSE HULL MATRIX: cases=${completeCases.size}, observations=${audited}`);
    expect(failures, 'Close cars have no physical hull coverage').toEqual([]);
  }, 1200000);

  it('keeps persistent and retiring independent hull rows allocated through both close tier fades', () => {
    const count = 2400;
    const failures: string[] = [];
    let fadeFrames = 0;
    let retiringFadeFrames = 0;
    let observations = 0;
    for (const localId of [0, TRAFFIC_QUALITY_TIERS.low.impostors + 300]) for (const distance of [40, 245]) {
      const traffic = nearFleet(count);
      const buffers = uploadedTraffic(traffic);
      const view = new PerspectiveCamera(62, 1280 / 720, 0.1, 14000);
      let previous: { position: Vector3; hull: number; total: number } | undefined;
      try {
        step(traffic, 0, view);
        step(traffic, 1.3, view);
        for (let frame = 0; frame < 180; frame += 1) {
          if (frame === 8) traffic.setQuality(quality(TRAFFIC_QUALITY_TIERS.low));
          if (frame === 96) traffic.setQuality(quality(TRAFFIC_QUALITY_TIERS.high));
          const time = 1.4 + frame * DT;
          const p = sourcePose(buffers.attrs, localId, time);
          const position = new Vector3(p.x, p.y, p.z);
          view.position.copy(position).add(new Vector3(0, 0, -distance));
          view.lookAt(position);
          step(traffic, time, view);
          const presence = populationAlpha(buffers, count, localId);
          const state = buffers.geometry.getAttribute('aTwinState');
          const hull = state.getX(count + localId);
          const total = state.getZ(count + localId);
          const k = Number(buffers.material.uniforms.uFadeK!.value);
          if (k > 0 && k < 1) {
            fadeFrames += 1;
            if (localId >= TRAFFIC_QUALITY_TIERS.low.impostors) retiringFadeFrames += 1;
          }
          const label = `independent/id${localId}/d${distance}/f${frame}`;
          try {
            if (presence > 0) {
              observations += 1;
              assertCloseHull(traffic, buffers, count + localId, position, distance, presence, label);
            }
            if (previous) {
              expect(position.distanceTo(previous.position), `${label}: close source teleports`).toBeLessThan(14);
              expect(Math.abs(total - previous.total), `${label}: tier presence changes in one frame`).toBeLessThan(0.035);
              expect(Math.abs(hull - previous.hull), `${label}: tier hull changes in one frame`).toBeLessThan(0.035);
            }
          } catch (error) {
            if (failures.length < 20) failures.push(`${label}: ${String(error)}`);
            if (failures.length === 20) throw new Error(`Close tier fade defects:\n${failures.join('\n')}`);
          }
          previous = { position, hull, total };
        }
        expect(populationAlpha(buffers, count, localId), 'High did not restore the close independent source').toBeCloseTo(1, 5);
      } finally { traffic.dispose(); }
    }
    expect(fadeFrames, 'Persistent and retiring close fixtures skipped a complete tier fade').toBeGreaterThanOrEqual(4 * 140);
    expect(retiringFadeFrames, 'No retiring close source traversed both fades').toBeGreaterThanOrEqual(2 * 140);
    expect(observations, 'Near tier fade checked too few allocated hull rows').toBeGreaterThanOrEqual(600);
    expect(failures, 'Close tier fades lose their physical hull rows').toEqual([]);
  }, 1200000);

});
