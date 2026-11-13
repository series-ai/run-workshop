import { afterAll, describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { advanceState, createInitialState, createSkyriverSimConfig, type SkyriverState } from '../src/sim/systems';
import { SKYRIVER_CHECKPOINT_MAX_BYTES, decodeSkyriverState, encodeSkyriverState, projectSkyriverState } from '../src/sim/runtime';
import { SKYRIVER_NEUTRAL_INPUT } from '../src/sim/input';
import { cameraPoseAt, createCameraPoseScratch, fitCameraFraming, SKYRIVER_CAMERA_NO_SOLID_PLANNING, writeCameraPose, type SkyriverCameraPoseScratch } from '../src/render/cameraRig';
import fleetMeshes from './fixtures/fleet-vehicle-meshes.json';
import { createSkyriverShuttle } from '../src/render/shuttle';
import { SHUTTLE_DRAW_PITCH_SHARE } from '../src/render/flightPresentation';
import { indexedDrawnBoxes, nearestDrawnBox, sweptDrawnSphereGap } from './support/drawnMassOracle';

const config = createSkyriverSimConfig(424242, 'freefly');
const framingShuttle = createSkyriverShuttle();
const hullCorners: number[] = [];
afterAll(() => framingShuttle.dispose());
// Exact flight fields from saved crown checkpoint 000. The test needs no proof file.
function crownCheckpoint(): SkyriverState {
  const initial = createInitialState(config);
  return { ...initial, flight: { ...initial.flight, x: 2725.387498, y: 1555.840942, z: -4430.434101,
    yaw: 0.17189, pitch: 0, speed: 150, routeU: 0, boostT: 0, freeWeight: 1 } };
}
function poseAt(state: SkyriverState, orbitYaw: number, orbitPitch: number, aspect: number, drawRoll = 0) {
  framingShuttle.setPose(state.flight.x, state.flight.y, state.flight.z, state.flight.yaw, state.flight.pitch * SHUTTLE_DRAW_PITCH_SHARE, drawRoll);
  framingShuttle.writeHullCorners(hullCorners);
  const drawnFlight = { ...state.flight, roll: drawRoll };
  const pose = writeCameraPose(createCameraPoseScratch(), drawnFlight, { orbitYaw, orbitPitch }, { boost: 0, time: 0 }, config.boxes, framingShuttle.hullReachM);
  fitCameraFraming(pose, hullCorners, aspect);
  return pose;
}
function actualHullVertices(state: SkyriverState, drawRoll = 0): THREE.Vector3[] {
  const shuttle = createSkyriverShuttle();
  try {
    shuttle.setPose(state.flight.x, state.flight.y, state.flight.z, state.flight.yaw, state.flight.pitch * SHUTTLE_DRAW_PITCH_SHARE, drawRoll);
    const hull = shuttle.objects.find(object => object.name === 'skyriver.shuttle.hull');
    if (!(hull instanceof THREE.Mesh)) throw new Error('ACTUAL_SHUTTLE_HULL_MISSING');
    hull.updateMatrixWorld(true);
    const attribute = hull.geometry.getAttribute('position');
    const expected = fleetMeshes.find(mesh => mesh.name === 'skyriver.shuttle.hull');
    expect(expected).toBeDefined();
    expect(attribute.count).toBe(expected!.vertices);
    expect(hull.geometry.index !== null).toBe(expected!.indexed);
    expect((hull.geometry.index?.count ?? attribute.count) / 3).toBe(expected!.triangles);
    expect(attribute.count, 'shuttle hull vertex count').toBeGreaterThan(0);
    return Array.from({ length: attribute.count }, (_, index) => new THREE.Vector3().fromBufferAttribute(attribute, index).applyMatrix4(hull.matrixWorld));
  } finally { shuttle.dispose(); }
}
function projectedBounds(vertices: readonly THREE.Vector3[], pose: SkyriverCameraPoseScratch, width: number, height: number) {
  // The real Three camera supplies the frustum. No rig projection computes expected bounds.
  const camera = new THREE.PerspectiveCamera(pose.fov, width / height, 0.1, 10000);
  camera.position.set(pose.position.x, pose.position.y, pose.position.z);
  camera.lookAt(pose.target.x, pose.target.y, pose.target.z);
  if (pose.roll !== 0) camera.rotateZ(pose.roll);
  camera.updateMatrixWorld(true); camera.updateProjectionMatrix();
  const points = vertices.map(vertex => vertex.clone().project(camera));
  return { outside: points.filter(point => Math.abs(point.x) > 1 + 1e-6 || Math.abs(point.y) > 1 + 1e-6 || point.z < -1 || point.z > 1).length,
    minX: Math.min(...points.map(point => point.x)), maxX: Math.max(...points.map(point => point.x)),
    minY: Math.min(...points.map(point => point.y)), maxY: Math.max(...points.map(point => point.y)) };
}
function measuredClearance(state: SkyriverState, pose: SkyriverCameraPoseScratch) {
  const boxes = indexedDrawnBoxes();
  return { lensGapM: nearestDrawnBox(boxes, pose.position).gapM - 8, boomGapM: sweptDrawnSphereGap(boxes, state.flight, pose.position, 8) };
}
function assertClear(state: SkyriverState, pose: SkyriverCameraPoseScratch) {
  const clearance = measuredClearance(state, pose);
  expect(indexedDrawnBoxes().length, 'drawn collision box population').toBeGreaterThan(0);
  expect(clearance.lensGapM, 'final lens').toBeGreaterThanOrEqual(-1e-5);
  expect(clearance.boomGapM, 'complete boom').toBeGreaterThanOrEqual(-1e-5);
}
function poseChange(a: SkyriverCameraPoseScratch, b: SkyriverCameraPoseScratch) {
  return { lensM: Math.hypot(a.position.x - b.position.x, a.position.y - b.position.y, a.position.z - b.position.z),
    targetM: Math.hypot(a.target.x - b.target.x, a.target.y - b.target.y, a.target.z - b.target.z), fovDeg: Math.abs(a.fov - b.fov) };
}

describe('real crown camera recovery continuity', () => {
  it('requires positive finite hull reach for solid authority and explicit zero reach for planning', () => {
    const state = crownCheckpoint(), camera = { orbitYaw: 0, orbitPitch: 0 }, effects = { boost: 0, time: 0 };
    for (const authority of [config.boxes, config.solids]) for (const reach of [0, -1, NaN, Infinity, -Infinity]) {
      expect(() => writeCameraPose(createCameraPoseScratch(), state.flight, camera, effects, authority, reach))
        .toThrow('SKYRIVER_CAMERA_AUTHORITY_REACH_INVALID');
    }
    // This call checks only the declared planning path.
    expect(() => writeCameraPose(createCameraPoseScratch(), state.flight, camera, effects, SKYRIVER_CAMERA_NO_SOLID_PLANNING, 0))
      .not.toThrow();
    for (const reach of [framingShuttle.hullReachM, NaN, Infinity, -Infinity]) {
      expect(() => writeCameraPose(createCameraPoseScratch(), state.flight, camera, effects, SKYRIVER_CAMERA_NO_SOLID_PLANNING, reach))
        .toThrow('SKYRIVER_CAMERA_PLANNING_REACH_NOT_ZERO');
    }
  });

  it('keeps all actual hull vertices visible at the saved mobile crop and nearby orbit poses', () => {
    const state = crownCheckpoint(), vertices = actualHullVertices(state), witness = [];
    for (const [width, height] of [[390, 844], [1440, 810]]) for (const delta of [-0.001, 0, 0.001]) {
      const pose = poseAt(state, 0.35 + delta, 0.05, width! / height!);
      const bounds = projectedBounds(vertices, pose, width!, height!);
      witness.push({ width, height, orbitYaw: 0.35 + delta, orbitPitch: 0.05, pose, bounds });
      assertClear(state, pose);
    }
    if (process.env.SKYRIVER_SAVE_CAMERA_WITNESS === '1') {
      mkdirSync('../../.plans/t2-evidence/physical-regressions', { recursive: true });
      writeFileSync('../../.plans/t2-evidence/physical-regressions/camera-crop-final-fit.json', JSON.stringify(witness, null, 2));
    }
    expect(witness.length, 'mobile crop witness population').toBeGreaterThan(0);
    for (const frame of witness) expect(frame.bounds.outside, `${frame.width}x${frame.height}:yaw${frame.orbitYaw}`).toBe(0);
  }, 60000);

  it('has bounded lens, aim and FOV changes at the saved contact, direction and wall gates', () => {
    const state = crownCheckpoint(), witness = [];
    for (const aspect of [390 / 844, 1440 / 810]) for (const [orbitYaw, orbitPitch] of [[0.1359907124, 0], [-0.10342814686975907, 0], [-0.10332882676681035, 0.05], [0.2617770523404471, 0.05], [0.3370526852541369, 0], [0.3489611196221086, 0.05]] as const) for (const delta of [1e-4, 1e-6, 1e-8, 1e-10]) {
      const left = poseAt(state, orbitYaw - delta, orbitPitch, aspect), right = poseAt(state, orbitYaw + delta, orbitPitch, aspect);
      const change = poseChange(left, right); witness.push({ aspect, orbitYaw, orbitPitch, delta, left, right, change });
      assertClear(state, left); assertClear(state, right);
    }
    if (process.env.SKYRIVER_SAVE_CAMERA_WITNESS === '1') {
      mkdirSync('../../.plans/t2-evidence/physical-regressions', { recursive: true });
      writeFileSync('../../.plans/t2-evidence/physical-regressions/camera-jump-final-fit.json', JSON.stringify(witness, null, 2));
    }
    expect(witness.length, 'camera gate sample count').toBeGreaterThan(0);
    for (const sample of witness) {
      expect(sample.change.lensM, `lens delta${sample.delta}`).toBeLessThanOrEqual(sample.delta * 100000 + 1e-4);
      expect(sample.change.targetM, `aim delta${sample.delta}`).toBeLessThanOrEqual(sample.delta * 100000 + 1e-4);
      expect(sample.change.fovDeg, `FOV delta${sample.delta}`).toBeLessThanOrEqual(sample.delta * 100000 + 1e-4);
    }
  }, 60000);

  it('fits actual pitched and banked hull vertices in both viewports', () => {
    const checkpoint = crownCheckpoint(), witness = [];
    for (const pitch of [-0.12, 0, 0.12]) for (const roll of [-0.08, 0.08]) {
      const state = { ...checkpoint, flight: { ...checkpoint.flight, pitch } };
      const vertices = actualHullVertices(state, roll);
      for (const [width, height] of [[390, 844], [1440, 810]]) {
        const pose = poseAt(state, 0.35, 0.05, width! / height!, roll);
        const bounds = projectedBounds(vertices, pose, width!, height!);
        witness.push({ width, height, pitch, roll, pose, bounds });
        assertClear(state, pose);
      }
    }
    if (process.env.SKYRIVER_SAVE_CAMERA_WITNESS === '1') {
      mkdirSync('../../.plans/t2-evidence/physical-regressions', { recursive: true });
      writeFileSync('../../.plans/t2-evidence/physical-regressions/camera-pitch-roll-final-fit.json', JSON.stringify(witness, null, 2));
    }
    expect(witness.length, 'pitched and banked witness population').toBeGreaterThan(0);
    for (const frame of witness) expect(frame.bounds.outside, `${frame.width}x${frame.height}:pitch${frame.pitch}:roll${frame.roll}`).toBe(0);
  }, 60000);

  it('has no hard pose change across the lawful orbit yaw range', () => {
    const state = crownCheckpoint(), witness = [];
    for (const aspect of [390 / 844, 1440 / 810]) for (const orbitPitch of [0, 0.05]) {
      const intervals = [];
      let leftYaw = -0.5, left = poseAt(state, leftYaw, orbitPitch, aspect);
      for (let index = 1; index <= 1000; index += 1) {
        const rightYaw = -0.5 + index / 1000, right = poseAt(state, rightYaw, orbitPitch, aspect);
        const change = poseChange(left, right);
        intervals.push({ leftYaw, rightYaw, change });
        leftYaw = rightYaw; left = right;
      }
      intervals.sort((a, b) => Math.max(b.change.lensM, b.change.targetM, b.change.fovDeg) - Math.max(a.change.lensM, a.change.targetM, a.change.fovDeg));
      for (const candidate of intervals.slice(0, 12)) {
        let lo = candidate.leftYaw, hi = candidate.rightYaw;
        for (let iteration = 0; iteration < 32; iteration += 1) {
          const mid = (lo + hi) / 2;
          const a = poseAt(state, lo, orbitPitch, aspect), b = poseAt(state, mid, orbitPitch, aspect), c = poseAt(state, hi, orbitPitch, aspect);
          const ab = poseChange(a, b), bc = poseChange(b, c);
          if (Math.max(ab.lensM, ab.targetM, ab.fovDeg) >= Math.max(bc.lensM, bc.targetM, bc.fovDeg)) hi = mid;
          else lo = mid;
        }
        const orbitYaw = (lo + hi) / 2;
        for (const delta of [1e-4, 1e-6, 1e-8, 1e-10]) {
          const left = poseAt(state, orbitYaw - delta, orbitPitch, aspect), right = poseAt(state, orbitYaw + delta, orbitPitch, aspect);
          witness.push({ aspect, orbitPitch, orbitYaw, delta, left, right, change: poseChange(left, right), leftClearance: measuredClearance(state, left), rightClearance: measuredClearance(state, right) });
        }
      }
    }
    if (process.env.SKYRIVER_SAVE_CAMERA_WITNESS === '1') {
      mkdirSync('../../.plans/t2-evidence/physical-regressions', { recursive: true });
      writeFileSync('../../.plans/t2-evidence/physical-regressions/camera-orbit-range-final-fit.json', JSON.stringify(witness, null, 2));
    }
    expect(witness.length, 'orbit sample count').toBeGreaterThan(0);
    for (const sample of witness) {
      assertClear(state, sample.left); assertClear(state, sample.right);
      expect(sample.change.lensM, `lens aspect${sample.aspect}:pitch${sample.orbitPitch}:yaw${sample.orbitYaw}:delta${sample.delta}`).toBeLessThanOrEqual(sample.delta * 100000 + 1e-4);
      expect(sample.change.targetM, `aim aspect${sample.aspect}:pitch${sample.orbitPitch}:yaw${sample.orbitYaw}:delta${sample.delta}`).toBeLessThanOrEqual(sample.delta * 100000 + 1e-4);
      expect(sample.change.fovDeg, `FOV aspect${sample.aspect}:pitch${sample.orbitPitch}:yaw${sample.orbitYaw}:delta${sample.delta}`).toBeLessThanOrEqual(sample.delta * 100000 + 1e-4);
    }
  }, 120000);

  it.each([{ label: 'saved', dx: 0, dy: 0, dz: 0 }, { label: 'nearby', dx: 12, dy: 2, dz: 4 }])('keeps the actual hull visible below the uploaded overhead trim at $label before and after restore and neutral movement', ({ label, dx, dy, dz }) => {
    const initial = createInitialState(config);
    const state = { ...initial, flight: { ...initial.flight, x: 907.729675 + dx, y: 968.495386 + dy, z: -3013.398682 + dz,
      yaw: 0, pitch: 0, speed: 150, routeU: 0, boostT: 0, freeWeight: 1 } };
    const bytes = encodeSkyriverState(state), restored = decodeSkyriverState(state.tick, bytes);
    expect(bytes.byteLength).toBeLessThanOrEqual(SKYRIVER_CHECKPOINT_MAX_BYTES);
    expect(bytes.byteLength, 'encoded state byte length').toBeGreaterThan(0);
    expect(restored).toEqual(state); expect(encodeSkyriverState(restored)).toEqual(bytes);
    const next = advanceState(state, [SKYRIVER_NEUTRAL_INPUT], config);
    expect(advanceState(restored, [SKYRIVER_NEUTRAL_INPUT], config)).toEqual(next);
    const witness = [];
    for (const [phase, sample] of [['initial', state], ['restored', restored], ['neutralNext', next]] as const) {
      expect(nearestDrawnBox(indexedDrawnBoxes(), sample.flight).gapM - 14, `lawful overhead flight:${phase}`).toBeGreaterThanOrEqual(-1e-5);
      const vertices = actualHullVertices(sample);
      for (const [width, height] of [[390, 844], [1440, 810]]) {
        const pose = poseAt(sample, 0, 0, width! / height!);
        const projection = projectSkyriverState(sample, null), r5Pose = createCameraPoseScratch();
        cameraPoseAt(projection, projection, 1, { boost: 0, time: 0 }, config.boxes, framingShuttle.hullReachM, r5Pose);
        fitCameraFraming(r5Pose, hullCorners, width! / height!);
        expect(r5Pose, `overhead R5 authority:${phase}:${width}`).toEqual(pose);
        const bounds = projectedBounds(vertices, pose, width!, height!);
        const down = createCameraPoseScratch();
        down.position = { x: sample.flight.x, y: sample.flight.y - 28, z: sample.flight.z };
        down.target = { x: sample.flight.x, y: sample.flight.y, z: sample.flight.z };
        down.distance = 28; down.fov = 62; down.roll = 0;
        const alternate = { pose: down, bounds: projectedBounds(vertices, down, width!, height!), clearance: measuredClearance(sample, down) };
        witness.push({ phase, state: sample, width, height, hullReachM: framingShuttle.hullReachM, pose, bounds, clearance: measuredClearance(sample, pose), alternate });
      }
    }
    for (const width of [390, 1440]) {
      expect(witness.find(frame => frame.phase === 'restored' && frame.width === width)!.pose)
        .toEqual(witness.find(frame => frame.phase === 'initial' && frame.width === width)!.pose);
    }
    if (process.env.SKYRIVER_SAVE_CAMERA_WITNESS === '1' || process.env.SKYRIVER_SAVE_OVERHEAD_BEFORE === '1') {
      const base = '../../.plans/t2-evidence/physical-regressions';
      mkdirSync(base, { recursive: true });
      const file = `${base}/camera-overhead-${label === 'saved' ? '' : 'nearby-'}${process.env.SKYRIVER_SAVE_OVERHEAD_BEFORE === '1' ? 'before' : 'final'}.json`;
      const sourceSha256 = createHash('sha256').update(readFileSync('src/render/cameraRig.ts')).digest('hex');
      if (!file.endsWith('-before.json') || !existsSync(file)) writeFileSync(file, JSON.stringify({ sourceSha256, label, witness }, (_key, value: unknown) => typeof value === 'number' && !Number.isFinite(value) ? String(value) : value, 2));
    }
    expect(witness.length, 'overhead trim witness population').toBeGreaterThan(0);
    for (const frame of witness) {
      expect(frame.clearance.lensGapM, `overhead lens:${frame.phase}`).toBeGreaterThanOrEqual(-1e-5);
      expect(frame.clearance.boomGapM, `overhead boom:${frame.phase}`).toBeGreaterThanOrEqual(-1e-5);
      expect(frame.alternate.clearance.lensGapM, `alternate overhead lens:${label}:${frame.phase}`).toBeGreaterThanOrEqual(-1e-5);
      expect(frame.alternate.clearance.boomGapM, `alternate overhead boom:${label}:${frame.phase}`).toBeGreaterThanOrEqual(-1e-5);
      expect(frame.alternate.bounds.outside, `alternate overhead ${label}:${frame.phase}:${frame.width}x${frame.height}`).toBe(0);
      expect(frame.bounds.outside, `overhead ${label}:${frame.phase}:${frame.width}x${frame.height}`).toBe(0);
    }
  }, 60000);

  it('recomputes the same clear pose from exact restored checkpoint bytes', () => {
    const state = crownCheckpoint(), restored = decodeSkyriverState(state.tick, encodeSkyriverState(state));
    expect(config.boxes.length, 'collision box population').toBeGreaterThan(0);
    for (const aspect of [390 / 844, 1440 / 810]) for (const orbitYaw of [0.1359907124, 0.25, 0.35]) for (const orbitPitch of [0, 0.05]) {
      const expected = poseAt(state, orbitYaw, orbitPitch, aspect);
      poseAt(state, orbitYaw + 0.1, orbitPitch - 0.02, aspect);
      const actual = poseAt(restored, orbitYaw, orbitPitch, aspect);
      expect(actual).toEqual(expected); assertClear(restored, actual);
    }
  }, 60000);
});
