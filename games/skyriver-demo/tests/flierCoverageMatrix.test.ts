import { auditAmbientTraffic, assertAmbientFrames, observeAmbientFrame } from './support/ambientTrafficCoverage';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { Box3, DataTexture, FloatType, RGBAFormat, NearestFilter, InstancedBufferAttribute, InstancedBufferGeometry, InstancedMesh, Matrix4, Mesh, PerspectiveCamera, Ray, ShaderChunk, ShaderMaterial, Vector3, Vector4 } from 'three';
import { describe, expect, it } from 'vitest';
import { carTrafficPlan, createSkyriverTraffic, TRAFFIC_QUALITY_TIERS, type CarPlan } from '../src/render/traffic';
import { impostorPosition, renderTrafficModel, hash01, newFlowSample, sampleStreamFlow, cpuHopShare, pathOfBakedRow, evaluateCanyonPose, sampleStreamPath, sampleWarpRow, IMPOSTOR_PATHS, IMPOSTOR_RINGS, STREAMS, STREAM_VARIANTS, LANE_ROW_0, WARP_ROW, STREAM_PATH_STEP_M, IMPOSTOR_WEB_PATH, type ImpostorAttributes, type ImpostorPose } from '../src/render/trafficStreams';
import { TRAFFIC_APPEARANCE_PROFILES, trafficIndividuality } from '../src/render/trafficAppearance';
import { projectTrafficLampKernel } from '../src/render/trafficAppearanceModel';
import { deriveBlockBoxes, deriveCitySolidQuery, deriveTrafficParams } from '../src/sim/derive';
import { createTrafficFullBoxIndex } from './support/trafficFullBoxOracle';
import { deriveTrafficCorridorObstacles, trafficPathTableTube, trafficWarpTube, trafficTubeCubeBlocker, type TrafficRouteCertificate, type TrafficRouteTube } from '../src/render/trafficBlockClearance';
import { CANYON_LOOP_LENGTH_M, warpCanyon } from '../src/render/canyonWarp';
import { routeAltitude, routeLateral } from '../src/render/routeProfile';
import { autopilotTrackPose } from '../src/render/flightPresentation';
import type { TrafficCarEvidence, TrafficQuality } from '../src/render/trafficTypes';
import { assertBandPopulation, assertNearHullShare, observesResolvedUpload } from './support/labTrafficRegimes';
import { auditOpenCityTrafficVolume, assertRegionBandRuntimeGate, extractGpuBuffers, formatTrafficVolumeReport,
  independentSourcePose, readGpuPopulation, updateVolumeView, uploadedWebSegmentBounds, uploadedWebRecordOffset } from './support/openCityTrafficCoverage';

import { trafficWebModel, TRAFFIC_WEB_SEGMENTS, TRAFFIC_WEB_FLOAT_MARGIN_M, TRAFFIC_WEB_ROUTE_CLASS, TRAFFIC_WEB_SOURCE_COUNT, TRAFFIC_WEB_FLOAT32_DRIFT_ALLOWANCE_M, TRAFFIC_WEB_CLASSES, TRAFFIC_WEB_CELL_COUNT } from '../src/render/trafficWebs';
import { assertIndividualityDistribution, observeTrafficIndividuality } from './support/trafficIndividuality';

type Traffic = ReturnType<typeof createSkyriverTraffic>;
type Direction = 'toward' | 'receding' | 'left-to-right' | 'right-to-left' | 'ascending' | 'descending' | 'head-on' | 'tail-away';
interface Band { name: string; min: number; max: number; distance: number; }
interface Case { band: Band; direction: Direction; elevation: number; azimuth: number; speed: number; }
interface Frame { relative: Vector3; position: Vector3; hull: number; twin: number; sum: number; distance: number; brightness: number; }
interface Coverage { cases: number; resolved: number; changes: number; fadeFrames: number; bands: Map<string, number>; populations: Map<string, Set<number>>; directions: Map<Direction, number>; angles: Set<string>; speeds: Set<number>; }

const SEED = 424242;
const DT = 1 / 60;
const CPU_COUNT = 128;
const CASE_FRAMES = 8;
const FADE_FRAMES = 180;
const DIRECTIONS: readonly Direction[] = ['toward', 'receding', 'left-to-right', 'right-to-left', 'ascending', 'descending', 'head-on', 'tail-away'];
const ELEVATIONS = [-70, -35, 0, 35, 70];
const AZIMUTHS = [0, 72, 144, 216, 288];
const SPEEDS = [40, 260, 270];
const BANDS: readonly Band[] = [
  { name: 'hull', min: 0, max: 50, distance: 44 },
  { name: 'hull-twin', min: 50, max: 300, distance: 180 },
  { name: 'twin-impostor', min: 300, max: 1200, distance: 1110 },
  { name: 'takeover', min: 1200, max: 1500, distance: 1240 },
  { name: 'far', min: 1500, max: 3000, distance: 2650 },
];
const CASES: Case[] = BANDS.flatMap((band) => DIRECTIONS.flatMap((direction) => ELEVATIONS.flatMap((elevation) => AZIMUTHS.flatMap((azimuth) => SPEEDS.map((speed) => ({ band, direction, elevation, azimuth, speed }))))));
const upperSourceCandidates = new WeakMap<ImpostorAttributes, number[]>();
let cachedRoofY: number | undefined;
function roofY(): number {
  if (cachedRoofY === undefined) {
    let max = -Infinity;
    for (const box of deriveBlockBoxes(SEED)) if (box.maxY > max) max = box.maxY;
    cachedRoofY = max;
  }
  return cachedRoofY;
}

function smooth(a: number, b: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

function create(count: number, impostorPlacement: 'city' | 'sky' = 'city'): Traffic {
  return createSkyriverTraffic({ seed: SEED, quality: { ...TRAFFIC_QUALITY_TIERS.high, carCount: count, thrusterBudget: count }, maxCarCount: count, maxThrusterBudget: count, maxImpostors: 20000, impostorPlacement });
}

function tier(traffic: Traffic, quality: TrafficQuality, count: number): void {
  traffic.setQuality({ ...quality, carCount: Math.min(count, quality.carCount), thrusterBudget: Math.min(count, quality.thrusterBudget) });
}

function update(traffic: Traffic, view: PerspectiveCamera, time: number): void {
  view.updateMatrixWorld(true);
  const angle = 2 / (view.projectionMatrix.elements[5]! * 720);
  traffic.setPixelAngle(angle, angle);
  traffic.setCameraFrame(view.matrixWorldInverse.elements, view.near, view.projectionMatrix.elements);
  traffic.update(time, view.position);
}

function gpu(traffic: Traffic): { geometry: InstancedBufferGeometry; material: ShaderMaterial; cpuCount: number; attrs: ImpostorAttributes } {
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
  return { geometry, material: mesh.material, cpuCount, attrs: { seed: SEED, placement: geometry.userData.impostorPlacement, count, streamArcPhaseSeed: attr('aImp', 4), flow, route: attr('aRoute', 4), appearance: attr('aAppearance', 1), row: Float32Array.from({ length: count }, (_, i) => flow[i * 4]!) } };
}

function pose(attrs: ImpostorAttributes, id: number, time: number): ImpostorPose {
  const result = { x: 0, y: 0, z: 0, dx: 0, dy: 0, dz: 0 };
  impostorPosition(attrs, id, time, result);
  return result;
}

function basis(testCase: Case): { forward: Vector3; right: Vector3; up: Vector3; velocity: Vector3 } {
  const e = testCase.elevation * Math.PI / 180;
  const a = testCase.azimuth * Math.PI / 180;
  const forward = new Vector3(Math.sin(a) * Math.cos(e), Math.sin(e), Math.cos(a) * Math.cos(e));
  const right = forward.clone().cross(new Vector3(0, 1, 0)).normalize();
  const up = right.clone().cross(forward).normalize();
  const axis = testCase.direction === 'left-to-right' || testCase.direction === 'right-to-left' ? right
    : testCase.direction === 'ascending' || testCase.direction === 'descending' ? up : forward;
  const negative = testCase.direction === 'toward' || testCase.direction === 'head-on' || testCase.direction === 'right-to-left' || testCase.direction === 'descending';
  return { forward, right, up, velocity: axis.clone().multiplyScalar(testCase.speed * (negative ? -1 : 1)) };
}

function startRelative(testCase: Case, forward: Vector3, velocity: Vector3, frames: number): Vector3 {
  const travel = testCase.speed * DT * (frames - 1);
  const radial = Math.abs(velocity.clone().normalize().dot(forward)) > 0.9;
  if (frames === FADE_FRAMES) {
    const distance = radial && velocity.dot(forward) < 0 ? Math.max(testCase.band.distance, travel + 30)
      : !radial ? Math.max(testCase.band.distance, travel * 1.9) : testCase.band.distance;
    return forward.clone().multiplyScalar(distance);
  }
  if (testCase.band.name === 'hull' && radial) {
    return forward.clone().multiplyScalar(velocity.dot(forward) < 0 ? 49 : 16);
  }
  const relative = forward.clone().multiplyScalar(testCase.band.distance);
  if (!radial) relative.addScaledVector(velocity, -DT * (Math.min(frames, CASE_FRAMES) - 1) / 2);
  else if (velocity.dot(forward) > 0 && testCase.band.name === 'twin-impostor') relative.addScaledVector(velocity, -DT * (CASE_FRAMES - 1));
  return relative;
}

function evidence(traffic: Traffic): TrafficCarEvidence {
  const result = traffic.carEvidence(0);
  if (result === null || !result.poseEvaluated || result.prospectiveHullMatrix === null) throw new Error('Missing current prospective hull row');
  return result;
}

function hullExtent(traffic: Traffic, car: TrafficCarEvidence, view: PerspectiveCamera): number {
  const mesh = traffic.objects[car.profileIndex];
  if (!(mesh instanceof InstancedMesh)) throw new Error('Missing hull profile');
  if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
  const bounds = mesh.geometry.boundingBox!;
  const matrix = new Matrix4().fromArray(car.prospectiveHullMatrix!);
  const points: Vector3[] = [];
  for (const x of [bounds.min.x, bounds.max.x]) for (const y of [bounds.min.y, bounds.max.y]) for (const z of [bounds.min.z, bounds.max.z]) points.push(new Vector3(x, y, z).applyMatrix4(matrix).project(view));
  const xs = points.map((p) => p.x), ys = points.map((p) => p.y);
  return Math.max((Math.max(...xs) - Math.min(...xs)) * 640, (Math.max(...ys) - Math.min(...ys)) * 360);
}

function cpuFrame(traffic: Traffic, view: PerspectiveCamera, geometry: InstancedBufferGeometry): Frame {
  const car = evidence(traffic);
  const poseRow = geometry.getAttribute('aTwinPose');
  const state = geometry.getAttribute('aTwinState');
  const position = new Vector3(poseRow.array[12]!, poseRow.array[13]!, poseRow.array[14]!);
  if (!(position.distanceTo(new Vector3(...car.position)) < 0.002)) expect(position.distanceTo(new Vector3(...car.position)), 'Twin and hull positions differ').toBeLessThan(0.002);
  const hull = state.getX(0), twin = state.getY(0), sum = state.getZ(0);
  if (state.getW(0) !== 0) expect(state.getW(0), 'Permanent row identity changed').toBe(0);
  if (!(Math.abs(hull + twin - sum) < 5e-6)) expect(hull + twin, 'Hull and twin shares do not sum').toBeCloseTo(sum, 5);
  const distance = position.distanceTo(view.position);
  assertNearHullShare(distance, hull);
  const expected = 1 - smooth(2500, 6500, distance);
  if (!(Math.abs(sum - expected) < 5e-6)) expect(sum, `No replacement at ${distance.toFixed(2)} m`).toBeCloseTo(expected, 5);
  if (car.allBehindNear !== false) expect(car.allBehindNear, 'Tracked car is behind the near plane').toBe(false);
  if (!(sum > 0)) expect(sum, 'Resolved car has no presence').toBeGreaterThan(0);
  if (hull > 0) {
    if (car.drawn !== true) expect(car.drawn, 'Hull share has no uploaded hull').toBe(true);
    const mesh = traffic.objects[car.profileIndex] as InstancedMesh;
    const fade = mesh.geometry.getAttribute('aFade');
    if (!(Math.abs(fade.getX(car.hullSlot) - hull) < 5e-6)) expect(fade.getX(car.hullSlot), 'Hull buffer does not carry its share').toBeCloseTo(hull, 5);
  }
  const relative = position.clone().sub(view.position);
  // Both lamp ends contribute. The shares are read from the uploaded rows.
  const fwd = new Vector3(poseRow.array[8]!, poseRow.array[9]!, poseRow.array[10]!).normalize();
  const light = geometry.getAttribute('aTwinLight');
  const angle = 2 / (view.projectionMatrix.elements[5]! * 720);
  let brightness = 0;
  let lampExtent = 0;
  for (const side of ['head', 'tail'] as const) {
    const lamp = projectTrafficLampKernel({ position: position.toArray() as [number, number, number], direction: fwd.toArray() as [number, number, number], bankRadians: light.getY(0), typeIndex: car.profileIndex, physicalScale: car.physicalScale, side, facingLengthFloorM: 1, clampPitch: false, camera: { position: view.position.toArray() as [number, number, number], viewMatrix: view.matrixWorldInverse.elements, projectionMatrix: view.projectionMatrix.elements, pixelAngleBuffer: angle, pixelAngleCss: angle, bufferWidthPx: 1280, bufferHeightPx: 720, cssWidthPx: 1280, cssHeightPx: 720 } });
    if (lamp.inView && lamp.facingGain > 0) {
      brightness += (hull + twin) * lamp.lampGain * lamp.facingGain;
      lampExtent = Math.max(lampExtent, 2 * Math.max(...lamp.filterHalfSizeCssPx));
    }
  }
  const resolvedExtent = Math.max(hullExtent(traffic, car, view), lampExtent);
  if (!(resolvedExtent >= 1)) expect(resolvedExtent, 'Neither hull nor lamp is resolved').toBeGreaterThanOrEqual(1);
  return { relative, position, hull, twin, sum, distance, brightness };
}

function alpha(geometry: InstancedBufferGeometry, material: ShaderMaterial, cpuCount: number, id: number): number {
  const from = geometry.getAttribute('aFromAlpha').getX(cpuCount + id);
  const target = Number(material.uniforms.uTargetCount!.value);
  const k = Number(material.uniforms.uFadeK!.value);
  return from * (1 - k) + (id < target ? 1 : 0) * k;
}

// @lab-companion labTrafficState.test.ts#observes distinct resolved cars in each distance band
function populationAudit(buffers: ReturnType<typeof gpu>): () => number {
  let capturedTarget = -1;
  let fromSum = 0;
  let lastPositive = -1;
  return () => {
    const k = Number(buffers.material.uniforms.uFadeK!.value);
    const target = Number(buffers.material.uniforms.uTargetCount!.value);
    if (capturedTarget !== target) {
      fromSum = 0;
      lastPositive = -1;
      const from = buffers.geometry.getAttribute('aFromAlpha');
      for (let id = 0; id < buffers.attrs.count; id += 1) {
        const a = from.getX(buffers.cpuCount + id);
        fromSum += a;
        if (a > 0) lastPositive = id;
      }
      capturedTarget = target;
    }
    const lastDrawn = Math.max(target - 1, k < 1 ? lastPositive : -1);
    if (!(buffers.geometry.instanceCount > buffers.cpuCount + lastDrawn)) expect(buffers.geometry.instanceCount, 'Positive alpha population was cut from the draw').toBeGreaterThan(buffers.cpuCount + lastDrawn);
    return fromSum * (1 - k) + target * k;
  };
}

function independentIntensity(material: ShaderMaterial): (distance: number, presence: number, seed: number, lampGain: number, facing: number, head: boolean) => number {
  const branch = material.vertexShader.split('float localID =')[1];
  if (!branch) throw new Error('Missing independent shader branch');
  const expression = branch.match(/vIntensity\s*=\s*([^;]+);/)?.[1];
  if (!expression) throw new Error('Missing independent intensity expression');
  const facingSource = material.vertexShader.match(/float trafficLampFacingGain\([^)]*\)\s*\{([^}]+)\}/)?.[1];
  if (!facingSource) throw new Error('Missing actual facing gain');
  const bands = [...facingSource.matchAll(/smoothstep\(\s*([-\d.]+),\s*([-\d.]+),\s*(-?facing)\s*\)/g)];
  if (bands.length !== 2) throw new Error('Changed facing shader contract');
  const facingGain = (facing: number, head: boolean): number => {
    const match = bands[head ? 0 : 1]!;
    return smooth(Number(match[1]), Number(match[2]), facing * (match[3]!.startsWith('-') ? -1 : 1));
  };
  // Evaluate the actual uploaded shader expression. A new factor must have a defined input.
  const evaluate = new Function('seed', 'lampGain', 'facing', 'head', 'tierPresence', 'farBrightness', 'handover', 'fract', 'trafficLampFacingGain', `return (${expression});`) as (...args: unknown[]) => number;
  return (distance, presence, seed, lampGain, facing, head) => evaluate(seed, lampGain, facing, head, presence, 1 - smooth(2500, 6500, distance), smooth(1080, 1300, distance), (x: number) => x - Math.floor(x), facingGain);
}

function uniformVectorBudget(sources: readonly string[], defines: Readonly<Record<string, unknown>>): { declared: number; reserved: number; total: number } {
  const chunks = ShaderChunk as unknown as Record<string, string>;
  const inline = (source: string): string => source.replace(/#include\s+<(\w+)>/g, (_, name: string) => {
    const chunk = chunks[name];
    if (chunk === undefined) throw new Error(`Unknown shader chunk ${name}`);
    return inline(chunk);
  });
  const source = sources.map(inline).join('\n').replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, '');
  const constants = new Map<string, number>();
  for (const [name, value] of Object.entries(defines)) if (/^\d+$/.test(String(value))) constants.set(name, Number(value));
  for (const match of source.matchAll(/^\s*#define\s+(\w+)\s+(\d+)\s*$/gm)) constants.set(match[1]!, Number(match[2]));
  for (const match of source.matchAll(/\bconst\s+int\s+(\w+)\s*=\s*(\d+)\s*;/g)) constants.set(match[1]!, Number(match[2]));
  const uniforms = new Map<string, number>();
  for (const match of source.matchAll(/\buniform\s+(?:(?:lowp|mediump|highp)\s+)?(\w+)\s+(\w+)\s*(?:\[\s*(\w+)\s*\])?\s*;/g)) {
    const [, type, name, array] = match;
    const matrix = type!.match(/^mat([234])(?:x[234])?$/);
    const vectors = matrix ? Number(matrix[1]) : 1;
    const elements = array === undefined ? 1 : /^\d+$/.test(array) ? Number(array) : constants.get(array);
    if (elements === undefined || elements < 1) throw new Error(`Unresolved uniform array ${name}[${array}]`);
    const cost = vectors * elements;
    if (uniforms.has(name!) && uniforms.get(name!) !== cost) throw new Error(`Conflicting uniform declaration ${name}`);
    uniforms.set(name!, cost);
  }
  const declared = [...uniforms.values()].reduce((sum, cost) => sum + cost, 0);
  // Chunk uniforms are included above. Reserve32 more vectors for renderer matrices and state.
  const reserved = 32;
  return { declared, reserved, total: declared + reserved };
}

function assertMotion(before: Frame, current: Frame, velocity: Vector3, direction: Direction, view: PerspectiveCamera, geometry: InstancedBufferGeometry): void {
  const measured = current.relative.clone().sub(before.relative).multiplyScalar(60);
  if (!(measured.distanceTo(velocity) < 0.05)) expect(measured.distanceTo(velocity), `Wrong measured movement for ${direction}`).toBeLessThan(0.05);
  if (!(Math.abs(measured.dot(velocity.clone().normalize()) - velocity.length()) < 0.05)) expect(measured.dot(velocity.clone().normalize()), 'Wrong speed or direction').toBeCloseTo(velocity.length(), 1);
  if (!(current.position.distanceTo(before.position) < 14)) expect(current.position.distanceTo(before.position), 'Car teleported in one frame').toBeLessThan(14);
  if (!(Math.abs(current.sum - before.sum) < 0.35)) expect(Math.abs(current.sum - before.sum), 'Presence changed in one frame').toBeLessThan(0.35);
  if (!((current.sum - before.sum) * (current.distance - before.distance) <= 1e-6)) expect((current.sum - before.sum) * (current.distance - before.distance), 'Resolved presence moves against the distance trend').toBeLessThanOrEqual(1e-6);
  if (direction === 'head-on' || direction === 'tail-away') {
    const row = geometry.getAttribute('aTwinPose');
    const fwd = new Vector3(row.array[8]!, row.array[9]!, row.array[10]!).normalize();
    const facing = fwd.dot(view.position.clone().sub(current.position).normalize());
    if (!(facing * (direction === 'head-on' ? 1 : -1) > 0.2)) expect(facing * (direction === 'head-on' ? 1 : -1), 'Hull faces the wrong end').toBeGreaterThan(0.2);
  }
}

function runCase(traffic: Traffic, buffers: ReturnType<typeof gpu>, testCase: Case, startTime: number, frames: number, coverage: Coverage, failures: string[]): void {
  const view = new PerspectiveCamera(62, 1280 / 720, 0.1, 14000);
  const { forward, velocity } = basis(testCase);
  const relative0 = startRelative(testCase, forward, velocity, frames);
  const yaw = Math.atan2(forward.x, forward.z) / (2 * Math.PI) + (testCase.direction === 'head-on' ? 0.5 : 0);
  let before: Frame | undefined;
  let older: Frame | undefined;
  let resolved = 0;
  let previousPopulation: number | undefined;
  let previousTarget = Number(buffers.material.uniforms.uTargetCount!.value);
  const populationAuditFrame = populationAudit(buffers);
  const caseFailures: string[] = [];
  tier(traffic, TRAFFIC_QUALITY_TIERS.high, CPU_COUNT);
  const roof = roofY();
  const candidates = upperSourceCandidates.get(buffers.attrs) ?? [];
  let anchorId = candidates.find((id) => pose(buffers.attrs, id, startTime).y > roof + 160) ?? -1;
  if (anchorId < 0) for (let id = 0; id < buffers.attrs.count; id += 1) {
    if (pose(buffers.attrs, id, startTime).y > roof + 160) {
      anchorId = id;
      candidates.unshift(id);
      upperSourceCandidates.set(buffers.attrs, candidates);
      break;
    }
  }
  expect(anchorId, 'No actual source car supports the upper open-city angle matrix').toBeGreaterThanOrEqual(0);
  for (let frame = 0; frame < frames; frame += 1) {
    const time = startTime + frame * DT;
    if (frames === FADE_FRAMES && frame === 8) tier(traffic, TRAFFIC_QUALITY_TIERS.low, CPU_COUNT);
    if (frames === FADE_FRAMES && frame === 96) tier(traffic, TRAFFIC_QUALITY_TIERS.high, CPU_COUNT);
    const independent = pose(buffers.attrs, anchorId, time);
    // The public anchor API moves an escort with the presented shuttle.
    // The camera motion is measured from the resulting uploaded car position.
    traffic.setAnchor(independent.x, independent.y, independent.z, yaw, testCase.speed);
    view.position.set(independent.x, independent.y + 50000, independent.z);
    update(traffic, view, time);
    const target = new Vector3(...evidence(traffic).position);
    const relative = relative0.clone().addScaledVector(velocity, frame * DT);
    view.position.copy(target).sub(relative);
    view.lookAt(view.position.clone().add(forward));
    update(traffic, view, time);
    try {
      const current = cpuFrame(traffic, view, buffers.geometry);
      if (frames === CASE_FRAMES) {
        if (!(current.distance > testCase.band.min)) expect(current.distance, 'Case left its declared distance band').toBeGreaterThan(testCase.band.min);
        if (!(current.distance <= testCase.band.max)) expect(current.distance, 'Case left its declared distance band').toBeLessThanOrEqual(testCase.band.max);
      }
      if (before) {
        assertMotion(before, current, velocity, testCase.direction, view, buffers.geometry);
        if (Math.abs(current.hull - before.hull) > 1e-6 || Math.abs(current.twin - before.twin) > 1e-6) coverage.changes += 1;
        if (older) {
          if (!(Math.abs(current.brightness - 2 * before.brightness + older.brightness) < 0.08)) expect(Math.abs(current.brightness - 2 * before.brightness + older.brightness), 'Three-frame lamp flicker').toBeLessThan(0.08);
          if (!(Math.min(current.brightness, before.brightness, older.brightness) > 0)) expect(Math.min(current.brightness, before.brightness, older.brightness), 'Three-frame lamp blackout').toBeGreaterThan(0);
        }
      }
      const actualBand = BANDS.find((band) => current.distance > band.min && current.distance <= band.max);
      if (actualBand) {
        coverage.bands.set(actualBand.name, (coverage.bands.get(actualBand.name) ?? 0) + 1);
        const ids = coverage.populations.get(actualBand.name) ?? new Set<number>();
        if (observesResolvedUpload(traffic, evidence(traffic).carId)) ids.add(evidence(traffic).carId);
        coverage.populations.set(actualBand.name, ids);
      }
      resolved += 1;
      coverage.resolved += 1;
      coverage.directions.set(testCase.direction, (coverage.directions.get(testCase.direction) ?? 0) + 1);
      older = before;
      before = current;
      const k = Number(buffers.material.uniforms.uFadeK!.value);
      const targetCount = Number(buffers.material.uniforms.uTargetCount!.value);
      const from = buffers.geometry.getAttribute('aFromAlpha');
      const population = populationAuditFrame();
      if (previousPopulation !== undefined && !(Math.abs(population - previousPopulation) <= 251)) expect(Math.abs(population - previousPopulation), 'Single-frame tier population loss').toBeLessThanOrEqual(251);
      if (targetCount !== previousTarget && !(k < 1)) expect(k, 'Tier changed without a fade').toBeLessThan(1);
      if (frames === FADE_FRAMES && k > 0 && k < 1) coverage.fadeFrames += 1;
      const a0 = alpha(buffers.geometry, buffers.material, buffers.cpuCount, 0);
      if (!(Math.abs(a0 - 1) < 5e-6)) expect(a0, 'Low has no persistent distance layer').toBeCloseTo(1, 5);
      previousPopulation = population;
      previousTarget = targetCount;
    } catch (error) {
      caseFailures.push(`frame${frame}: ${String(error)}`);
      if (failures.length < 20) failures.push(`${testCase.band.name}/${testCase.direction}/e${testCase.elevation}/a${testCase.azimuth}/v${testCase.speed}/f${frame}: ${String(error)}`);
    }
  }
  expect(resolved, `A declared matrix case has no resolved observations: ${testCase.band.name}/${testCase.direction}/e${testCase.elevation}/a${testCase.azimuth}/v${testCase.speed}\n${caseFailures.join('\n')}`).toBe(frames);
  coverage.cases += 1;
  coverage.angles.add(`${testCase.elevation}/${testCase.azimuth}`);
  coverage.speeds.add(testCase.speed);
}

describe('permanent flier coverage matrix', () => {
  // @lab-companion labTrafficIndividuality.test.ts#rejects collapsed native identities while real submitted cars remain present
  it('observes distinct native colour identities in CPU and independent submitted cars', () => {
    const traffic = createSkyriverTraffic({ seed: SEED,
      quality: { ...TRAFFIC_QUALITY_TIERS.high, carCount: 64, thrusterBudget: 64 },
      maxCarCount: 64, maxThrusterBudget: 64, maxImpostors: 128,
      impostorPlacement: 'city', cityWebCount: TRAFFIC_WEB_SOURCE_COUNT });
    try {
      const report = observeTrafficIndividuality(traffic,
        (appearance, seed) => ({ special: trafficIndividuality(appearance, seed).special > 0 }));
      expect(report.fixedScale.ids.size, 'LAB-IDENTITY-FIXED-SCALE-POPULATION: submitted fixed-size world cars').toBeGreaterThanOrEqual(64);
      expect(report.fixedScale.packedAppearances.size, 'LAB-IDENTITY-FIXED-SCALE: all observed world cars share one profile and scale').toBe(1);
      for (const [branch, population] of Object.entries(report)) {
        expect(population.ids.size, `${branch}: LAB-IDENTITY-POPULATION: distinct submitted cars`).toBeGreaterThanOrEqual(64);
        expect(population.signatures.size, `${branch}: LAB-IDENTITY-SIGNATURES: distinct native identities`).toBeGreaterThanOrEqual(32);
        expect(population.paintSignatures.size, `${branch}: LAB-IDENTITY-PAINT-SIGNATURES: distinct native paint`).toBeGreaterThanOrEqual(32);
        expect(population.hueFamilies.size, `${branch}: LAB-IDENTITY-HUE-FAMILIES: native paint hue families`).toBeGreaterThanOrEqual(6);
        expect(population.specialCount, `${branch}: LAB-IDENTITY-RARE-POPULATION: rare cars are present`).toBeGreaterThanOrEqual(1);
        expect(population.specialCount / population.ids.size, `${branch}: LAB-IDENTITY-RARE-SHARE: rare cars remain bounded`).toBeLessThanOrEqual(0.15);
        expect(population.rows.filter(row => row.hullAppearance === row.twinAppearance && row.hullSeed === row.twinSeed).length,
          `${branch}: LAB-IDENTITY-SAME-CAR: submitted hull and twin agree exactly`).toBeGreaterThanOrEqual(64);
        assertIndividualityDistribution(population);
        console.log(`FLIER IDENTITY ${branch}: cars=${population.ids.size} signatures=${population.signatures.size} paint=${population.paintSignatures.size} hues=${population.hueFamilies.size} specials=${population.specialCount}`);
      }
    } finally { traffic.dispose(); }
  }, 300000);

  it('binds the complete source route certificate successor within the WebGL 2 budget', () => {
    const SOURCE_COUNT = TRAFFIC_QUALITY_TIERS.high.carCount;
    expect(SOURCE_COUNT).toBe(2400);
    for (const { placement, cityWebCount } of [
      { placement: 'city', cityWebCount: 0 },
      { placement: 'sky', cityWebCount: 0 },
      { placement: 'city', cityWebCount: TRAFFIC_WEB_SOURCE_COUNT },
    ] as const) {
      const constructorStart = performance.now(), traffic = createSkyriverTraffic({ seed: SEED, quality: TRAFFIC_QUALITY_TIERS.high, maxCarCount: SOURCE_COUNT, maxThrusterBudget: SOURCE_COUNT, maxImpostors: TRAFFIC_QUALITY_TIERS.high.impostors, impostorPlacement: placement, cityWebCount });
      console.log(`FLIER CERTIFICATE COLD ms=${performance.now() - constructorStart}`);
      try {
        const { material, geometry, attrs } = gpu(traffic), source = deriveBlockBoxes(SEED), obstacles = deriveTrafficCorridorObstacles(SEED);
        const certificate = geometry.userData.trafficRouteCertificate as TrafficRouteCertificate & {
          schema: string;
          bindings: readonly { family: string; sourceCount: number; tubeCount: number }[];
          rings: readonly { ringId: number; minimumY: number; lampReachM: number; maximumComponentY: number; marginM: number }[];
          webs: readonly { curveId: number; footprintKind: string; cell: number; centre: readonly number[]; radii: readonly number[];
            lengthM: number; boundRadiusM: number; arcTubeCount: number; sourceCount: number; reachM: number; declaredReachM: number; provenReachM: number; spreadM: number; classIndex: number; className: string; profile: number | null; scale: number | null }[];
          webVolume: { curveCount: number; populatedCells: number; cellCount: number; componentCount: number; ownerDigest: string; segmentsPerCurve: number };
          escortFollow: { speedMps: number; marginM: number; sourceCount: number };
          chaseLateralShifts: readonly { sourceId: number; shiftM: number }[];
          cpuFreeHomes: readonly { sourceId: number; originalHomeX: number; originalHomeY: number; placedHomeX: number; placedHomeY: number; driftM: number; climbM: number }[];
          chaseFreeFallbackHomes: readonly { sourceId: number; originalHomeX: number; originalHomeY: number; placedHomeX: number; placedHomeY: number }[];
        };
        expect(certificate, 'The drawn geometry has no real source-route certificate').toBeDefined();
        expect(certificate.seed).toBe(SEED);
        expect(certificate.componentCount).toBe(source.length);
        expect(certificate.ownerIds).toEqual(source.map(box => box.id));
        expect(certificate.ownerDigest).toBe(obstacles.ownerDigest);
        expect(certificate.accounting).toEqual({ eligible: source.length });
        expect(certificate.overlapPairCount).toBe(0);
        const boxes = source.map(box => new Box3(new Vector3(box.minX, box.minY, box.minZ), new Vector3(box.maxX, box.maxY, box.maxZ)));
        const meshes = traffic.objects.filter((object): object is InstancedMesh => object instanceof InstancedMesh);
        expect(meshes.length).toBe(TRAFFIC_APPEARANCE_PROFILES.length);
        const hullReach = meshes.map(mesh => {
          mesh.geometry.computeBoundingBox(); const bounds = mesh.geometry.boundingBox!;
          let reach = 0;
          for (const x of [bounds.min.x, bounds.max.x]) for (const y of [bounds.min.y, bounds.max.y]) for (const z of [bounds.min.z, bounds.max.z])
            reach = Math.max(reach, Math.hypot(x, y, z));
          return reach;
        });
        const lampProfileReach = TRAFFIC_APPEARANCE_PROFILES.map(profile => {
          let reach = 0;
          for (const lamp of [profile.front, profile.rear]) {
            const centres = lamp.kind === 'pair' ? [-lamp.centreXM, lamp.centreXM] : [0];
            for (const centre of centres) for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1])
              reach = Math.max(reach, Math.hypot(centre + sx * lamp.widthM / 2,
                lamp.yM + sy * lamp.heightM / 2, lamp.zM + sz * .05));
          }
          return reach;
        });
        const profileReach = hullReach.map((reach, id) => Math.max(reach, lampProfileReach[id]!));
        const lampBoxLocalReach = TRAFFIC_APPEARANCE_PROFILES.map(profile => Math.max(...[profile.front, profile.rear].map(lamp =>
          Math.hypot(lamp.zM, lamp.yM) + (lamp.kind === 'pair' ? Math.abs(lamp.centreXM) : 0) + lamp.widthM / 2 + lamp.heightM / 2)));
        const lampReach = Math.max(...Array.from(attrs.appearance, packed =>
          lampBoxLocalReach[Math.floor(packed)]! * (packed - Math.floor(packed)) * 8 + .05));
        expect(TRAFFIC_APPEARANCE_PROFILES[hullReach.indexOf(Math.max(...hullReach))]!.name).toBe('flatbed');
        expect(Math.max(...hullReach)).toBeCloseTo(4.662595890603394, 12);
        traffic.update(0, new Vector3(0, 1500, 0));
        const actualCpuReach = new Float64Array(SOURCE_COUNT);
        let transformedSources = 0;
        for (let id = 0; id < SOURCE_COUNT; id++) {
          const car = traffic.carEvidence(id);
          if (!car?.prospectiveHullMatrix) throw new Error(`TRAFFIC_ORIGIN_SPHERE_SOURCE_MISSING:${id}`);
          const matrix = new Matrix4().fromArray(car.prospectiveHullMatrix), centre = new Vector3(...car.position);
          actualCpuReach[id] = profileReach[car.profileIndex]! * car.physicalScale;
          const radius = actualCpuReach[id]! + 1;
          const local = meshes[car.profileIndex]!.geometry.boundingBox!;
          for (const x of [local.min.x, local.max.x]) for (const y of [local.min.y, local.max.y]) for (const z of [local.min.z, local.max.z])
            expect(new Vector3(x, y, z).applyMatrix4(matrix).distanceTo(centre)).toBeLessThan(radius);
          for (const lamp of [TRAFFIC_APPEARANCE_PROFILES[car.profileIndex]!.front, TRAFFIC_APPEARANCE_PROFILES[car.profileIndex]!.rear]) {
            const centres = lamp.kind === 'pair' ? [-lamp.centreXM, lamp.centreXM] : [0];
            for (const x of centres) for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1])
              expect(new Vector3(x + sx * lamp.widthM / 2, lamp.yM + sy * lamp.heightM / 2, lamp.zM + sz * .05)
                .applyMatrix4(matrix).distanceTo(centre)).toBeLessThan(radius);
          }
          transformedSources++;
        }
        expect(transformedSources).toBe(SOURCE_COUNT);
        const model = renderTrafficModel(SEED), intervals = model.table.width - 1;
        expect(intervals * STREAM_PATH_STEP_M).toBe(CANYON_LOOP_LENGTH_M);
        const required = new Map<string, readonly (readonly [number, number])[]>();
        const tableInputs = new Map<string, { rows: readonly number[]; lateralMin: number; lateralMax: number; hop?: { start: number; ramp: number; parity: 'even' | 'odd'; a: readonly [number, number]; b: readonly [number, number] } }>();
        const routeKey = (family: string, id: number, sourceId?: number, parity?: string) => `${family}/${id}${sourceId === undefined ? '' : `/${sourceId}`}${parity === undefined ? '' : `/${parity}`}`;
        const whole = [[0, CANYON_LOOP_LENGTH_M]] as const;
        const roles = new Map<CarPlan['role'], number>(), plan: CarPlan = { role: 'free', stream: 255 };
        const params = deriveTrafficParams(SEED, SOURCE_COUNT), flow = newFlowSample();
        const shifts = new Map<number, number>();
        expect(certificate.chaseLateralShifts.map(s => s.sourceId)).toEqual(
          [...new Set(certificate.chaseLateralShifts.map(s => s.sourceId))].sort((a, b) => a - b));
        for (const { sourceId, shiftM } of certificate.chaseLateralShifts) {
          carTrafficPlan(SEED, sourceId, plan);
          expect(plan.role).toBe('chase-stream'); expect(sourceId).toBeGreaterThanOrEqual(0); expect(sourceId).toBeLessThan(SOURCE_COUNT);
          expect(Number.isFinite(shiftM)).toBe(true); expect(shiftM).not.toBe(0); expect(Math.fround(shiftM)).toBe(shiftM);
          expect(shiftM * 16).toBe(Math.round(shiftM * 16)); shifts.set(sourceId, shiftM);
        }
        const freeIds = Array.from({ length: SOURCE_COUNT }, (_, id) => id).filter(id => {
          carTrafficPlan(SEED, id, plan); return plan.role === 'free' || plan.role === 'escort';
        });
        expect(Object.isFrozen(certificate.cpuFreeHomes)).toBe(true);
        expect(certificate.cpuFreeHomes.map(home => home.sourceId)).toEqual(freeIds);
        const freeHomes = new Map(certificate.cpuFreeHomes.map(home => [home.sourceId, home]));
        for (const id of freeIds) {
          const home = freeHomes.get(id)!, h = (channel: number) => hash01(id ^ SEED, channel);
          expect(Object.isFrozen(home)).toBe(true);
          const drift = Math.fround(12 + h(0x31) * 50), climb = Math.fround(6 + h(0x34) * 34);
          expect(home.driftM).toBe(drift); expect(home.climbM).toBe(climb);
          expect(home.originalHomeX).toBe(Math.fround((h(0x21) * 2 - 1) * Math.max(0, 340 - drift - 18)));
          const low = 120 + climb + 18, high = 2600 - climb - 18;
          expect(home.originalHomeY).toBe(Math.fround(low + Math.pow(h(0x22), .9) * (high - low)));
          expect(home.placedHomeY, 'Ordinary free placement changed its seeded height').toBe(home.originalHomeY);
          expect([home.placedHomeX, home.placedHomeY].map(Math.fround)).toEqual([home.placedHomeX, home.placedHomeY]);
          expect(Math.abs(home.placedHomeX) + drift + 18).toBeLessThanOrEqual(340);
          const car = traffic.carEvidence(id)!;
          expect(car.poseEvaluated).toBe(true); expect(car.sourceStream).toBe(255);
          expect(car.sourceOriginM).toBe(Math.fround(params.phase[id]!) * CANYON_LOOP_LENGTH_M);
          const x = home.placedHomeX + drift * Math.sin(Math.fround(h(0x33) * 2 * Math.PI));
          const y = home.placedHomeY + climb * Math.sin(Math.fround(h(0x36) * 2 * Math.PI));
          const warp = { x: 0, z: 0, heading: 0 }; warpCanyon(x, car.sourceOriginM, warp);
          expect(car.position, `Free source ${id} did not use its actual certified home`).toEqual([Math.fround(warp.x), Math.fround(y), Math.fround(warp.z)]);
        }
        const freeCohorts = new Map<number, readonly number[]>(), coveredFreeSources = new Set<number>();
        const fallbackIds = Array.from({ length: SOURCE_COUNT }, (_, id) => id).filter(id => {
          carTrafficPlan(SEED, id, plan); return plan.role === 'chase-free';
        });
        expect(certificate.chaseFreeFallbackHomes.map(home => home.sourceId)).toEqual(fallbackIds);
        const checkChaseFreePosition = (id: number, time: number, anchored: boolean): void => {
          const home = certificate.chaseFreeFallbackHomes.find(h => h.sourceId === id)!;
          const h = (channel: number) => hash01(id ^ SEED, channel);
          let originalX = (h(0x21) * 2 - 1) * 175, originalY = (h(0x22) * 2 - 1) * 70;
          if (Math.abs(originalX) < 35 && Math.abs(originalY) < 20) originalY = Math.sign(originalY || 1) * (20 + h(0x23) * 30);
          if (originalY < -10 && Math.abs(originalX) < 110) originalX = Math.sign(originalX || 1) * (110 + h(0x24) * 100);
          expect(home.originalHomeX).toBe(Math.fround(originalX)); expect(home.originalHomeY).toBe(Math.fround(originalY));
          expect([home.placedHomeX, home.placedHomeY].map(Math.fround)).toEqual([home.placedHomeX, home.placedHomeY]);
          const direction = h(0x11) < .3 ? -1 : 1;
          const speed = Math.fround(direction > 0 ? 90 + h(0x25) * 110 : 60 + h(0x25) * 80);
          const drift = Math.fround(12 + h(0x31) * 50) * Math.sin(time * Math.fround(2 * Math.PI / (20 + h(0x32) * 20)) + Math.fround(h(0x33) * 2 * Math.PI));
          const climb = Math.fround(6 + h(0x34) * 34) * Math.sin(time * Math.fround(2 * Math.PI / (20 + h(0x35) * 20)) + Math.fround(h(0x36) * 2 * Math.PI));
          const car = traffic.carEvidence(id)!;
          expect(car.poseEvaluated).toBe(true); expect(car.sourceStream).toBe(255);
          expect(car.sourceSignedSpeedMps).toBe(direction * speed);
          if (!anchored) expect(car.sourceOriginM).toBe(Math.fround(params.phase[id]!) * CANYON_LOOP_LENGTH_M);
          const v = anchored ? car.sourceOriginM + Math.fround(params.phase[id]!) * (CANYON_LOOP_LENGTH_M / 9) + direction * speed * time
            : car.sourceOriginM + direction * speed * time;
          const x = anchored ? routeLateral(v) + home.originalHomeX + drift * .6 : home.placedHomeX + drift;
          const y = anchored ? routeAltitude(v) + home.originalHomeY + climb * .6 : home.placedHomeY + climb;
          const warp = { x: 0, z: 0, heading: 0 };
          warpCanyon(Math.max(-340, Math.min(340, x)), v, warp);
          expect(car.position, `Chase-free ${id} used the wrong ${anchored ? 'anchored' : 'fallback'} home`).toEqual([Math.fround(warp.x), Math.fround(y), Math.fround(warp.z)]);
        };
        for (const id of fallbackIds) checkChaseFreePosition(id, 0, false);
        const addCpu = (family: string, route: number, id: number, ranges = whole as readonly (readonly [number, number])[]) =>
          required.set(routeKey(family, route, id), ranges);
        for (let id = 0; id < SOURCE_COUNT; id++) {
          carTrafficPlan(SEED, id, plan);
          roles.set(plan.role, (roles.get(plan.role) ?? 0) + 1);
          const h = (channel: number) => hash01(id ^ (SEED | 0), channel), row = Math.fround(h(0x43));
          const appearance = Math.fround((Math.fround(h(0x21) * 2 - 1) + 1) * .5);
          const phase = Math.fround(params.phase[id]!);
          const envelope = (bakedRow: number, pass: number, forkBits: number): readonly [number, number] => {
            const descriptor = model.streams[pathOfBakedRow(bakedRow)]!;
            const spacing = descriptor.widthM / Math.max(1, descriptor.rows - 1);
            const rowIndex = Math.min(descriptor.rows - 1, Math.floor(row * descriptor.rows));
            const fixed = (rowIndex - (descriptor.rows - 1) / 2) * spacing + (appearance - .5) * spacing * .6;
            const scatter = (flow.scatterRow - .5) * descriptor.widthM;
            return [Math.min(fixed, forkBits ? scatter : fixed) + Math.min(0, pass) - 3,
              Math.max(fixed, forkBits ? scatter : fixed) + Math.max(0, pass) + 3];
          };
          if (plan.role === 'stream') {
            const slot = phase * STREAMS[plan.stream]![8]!, pulse = Math.floor(slot);
            const fill = .22 + .4 * hash01(plan.stream * 97 + pulse, 0x9a11);
            const offset = hash01(plan.stream * 131 + pulse, 0x9a12) * (1 - fill);
            const clusteredPhase = Math.fround((pulse + offset + Math.pow(slot - pulse, .8) * fill) / STREAMS[plan.stream]![8]!);
            sampleStreamFlow(model, { path: plan.stream, index: id, salt: model.carSalt, pulse,
              row, phase: clusteredPhase, appearanceSeed: appearance, hopShare: cpuHopShare(id), allowForks: true }, flow);
            for (const baked of new Set([flow.bakedRowA, flow.bakedRowB])) {
              addCpu('cpu-stream-row', baked, id);
              const [lateralMin, lateralMax] = envelope(baked, Math.fround(flow.passAmplitudeM), flow.forkBits);
              tableInputs.set(routeKey('cpu-stream-row', baked, id), { rows: [baked], lateralMin, lateralMax });
            }
            if (flow.hop) {
              const hopId = model.hops.findIndex(hop => hop.a === plan.stream && hop.b === flow.hopTarget);
              expect(hopId).toBeGreaterThanOrEqual(0);
              const hop = model.hops[hopId]!, start = Math.fround(hop.startM), ramp = Math.fround(hop.rampM), end = start + ramp;
              expect(start).toBeGreaterThanOrEqual(0); expect(end, 'Actual CPU hop crosses the no-wrap evaluator domain').toBeLessThanOrEqual(CANYON_LOOP_LENGTH_M);
              const ranges = [[start, end]] as const, route = plan.stream * STREAM_VARIANTS + flow.forkBits;
              const a = envelope(flow.bakedRowA, Math.fround(flow.passAmplitudeM), flow.forkBits);
              const b = envelope(flow.bakedRowB, Math.fround(flow.passAmplitudeM), flow.forkBits);
              for (const parity of ['even', 'odd'] as const) {
                const key = routeKey('cpu-hop', route, id, parity); required.set(key, ranges);
                tableInputs.set(key, { rows: [flow.bakedRowA, flow.bakedRowB], lateralMin: Math.min(a[0], b[0]), lateralMax: Math.max(a[1], b[1]),
                  hop: { start, ramp, parity, a, b } });
              }
            }
          } else if (plan.role === 'chase-stream') {
            for (let path = 0; path < STREAMS.length; path++) {
              sampleStreamFlow(model, { path, index: id, salt: model.carSalt,
                pulse: Math.floor(phase * STREAMS[path]![8]!), row, phase, appearanceSeed: appearance,
                hopShare: 0, allowForks: false }, flow);
              addCpu('cpu-chase-stream-row', path, id);
              const [rawMin, rawMax] = envelope(path * STREAM_VARIANTS, flow.passAmplitudeM, 0), shift = shifts.get(id) ?? 0;
              tableInputs.set(routeKey('cpu-chase-stream-row', path, id), { rows: [path * STREAM_VARIANTS], lateralMin: rawMin + shift, lateralMax: rawMax + shift });
              if (path === plan.stream) {
                addCpu('cpu-chase-stream-fallback', path, id);
                const [lateralMin, lateralMax] = envelope(path * STREAM_VARIANTS, Math.fround(flow.passAmplitudeM), 0);
                tableInputs.set(routeKey('cpu-chase-stream-fallback', path, id), { rows: [path * STREAM_VARIANTS], lateralMin, lateralMax });
              }
            }
          }
          if (plan.role === 'chase-free') {
            addCpu('cpu-chase-free', id, id); addCpu('cpu-chase-free-fallback', id, id);
          } else if (plan.role === 'free' || plan.role === 'escort') addCpu('cpu-free', id, id);
        }
        addCpu('cpu-escort3', 3, 3);
        const nativeGroups = new Map<string, { ids: number[]; ranges: readonly (readonly [number, number])[];
          rows: readonly number[]; lateralMin: number; lateralMax: number; reach: number }>();
        const nativeKey = (family: string, route: number, profile: number) => `${family}/${route}/gpu-profile-${profile}`;
        let nativeBranches = 0;
        for (let id = 0; id < attrs.count; id++) {
          const path = attrs.streamArcPhaseSeed[id * 4]!;
          if (path >= IMPOSTOR_PATHS.length) continue;
          const profile = Math.floor(attrs.appearance[id]!), scale = (attrs.appearance[id]! - profile) * 8;
          const rowA = attrs.route[id * 4]!, rowB = attrs.route[id * 4 + 1]!;
          const phase = attrs.streamArcPhaseSeed[id * 4 + 2]!, seed = attrs.streamArcPhaseSeed[id * 4 + 3]!;
          const scatter = phase * 41.7 + seed * 17.3 - Math.floor(phase * 41.7 + seed * 17.3);
          const pass = (attrs.flow[id * 4 + 2]! < 0 ? -1 : 1) * attrs.flow[id * 4 + 3]!;
          const forkBits = path < STREAMS.length ? rowA % STREAM_VARIANTS : 0;
          const nativeEnvelope = (baked: number): readonly [number, number] => {
            expect(Number.isInteger(baked)).toBe(true); expect(baked).toBeGreaterThanOrEqual(0); expect(baked).toBeLessThan(WARP_ROW);
            const descriptor = model.streams[pathOfBakedRow(baked)]!;
            const spacing = descriptor.widthM / Math.max(1, descriptor.rows - 1);
            const index = Math.min(descriptor.rows - 1, Math.floor(attrs.flow[id * 4]! * descriptor.rows));
            const fixed = (index - (descriptor.rows - 1) / 2) * spacing + (seed - .5) * spacing * .6;
            const displaced = (scatter - .5) * descriptor.widthM;
            const enabled = baked % STREAM_VARIANTS & ((1 << (model.forks[pathOfBakedRow(baked)]?.length ?? 0)) - 1);
            return [Math.min(fixed, enabled ? displaced : fixed) + Math.min(0, pass) - 3,
              Math.max(fixed, enabled ? displaced : fixed) + Math.max(0, pass) + 3];
          };
          const addNative = (family: string, route: number, rows: readonly number[], ranges: readonly (readonly [number, number])[]) => {
            const key = nativeKey(family, route, profile), envelopes = rows.map(nativeEnvelope);
            const min = Math.min(...envelopes.map(e => e[0])), max = Math.max(...envelopes.map(e => e[1]));
            const group = nativeGroups.get(key);
            if (group) {
              expect(group.rows).toEqual(rows); expect(group.ranges).toEqual(ranges);
              group.ids.push(id); group.lateralMin = Math.min(group.lateralMin, min);
              group.lateralMax = Math.max(group.lateralMax, max); group.reach = Math.max(group.reach, lampBoxLocalReach[profile]! * scale + .05);
            } else nativeGroups.set(key, { ids: [id], ranges, rows, lateralMin: min, lateralMax: max, reach: lampBoxLocalReach[profile]! * scale + .05 });
            nativeBranches++;
          };
          for (const row of new Set([rowA, rowB])) addNative('gpu-path-row', row, [row], whole);
          if (rowA !== rowB) {
            const start = attrs.route[id * 4 + 2]!, end = start + attrs.route[id * 4 + 3]!;
            expect(start, 'Uploaded hop starts below the real no-wrap evaluator domain').toBeGreaterThanOrEqual(0);
            expect(end, 'Uploaded hop crosses the real no-wrap evaluator seam').toBeLessThanOrEqual(CANYON_LOOP_LENGTH_M);
            const ranges: readonly (readonly [number, number])[] = end <= CANYON_LOOP_LENGTH_M
              ? [[start, end]] : [[0, end - CANYON_LOOP_LENGTH_M], [start, CANYON_LOOP_LENGTH_M]];
            const hopId = model.hops.findIndex(hop => hop.a === pathOfBakedRow(rowA) && hop.b === pathOfBakedRow(rowB));
            expect(hopId).toBeGreaterThanOrEqual(0);
            addNative('gpu-hop', hopId * STREAM_VARIANTS + forkBits, [rowA, rowB], ranges);
          }
        }
        expect([...nativeGroups.values()].reduce((n, group) => n + group.ids.length, 0)).toBe(nativeBranches);
        const nativeCoverage = new Map<string, Set<number>>();
        for (const key of nativeGroups.keys()) for (const side of ['front', 'rear'])
          for (const parity of key.startsWith('gpu-hop/') ? ['even', 'odd'] : ['any']) nativeCoverage.set(`${key}/${side}/${parity}`, new Set());
        const nativeCohorts = new Map<string, readonly number[]>();
        type Range = readonly [number, number];
        const productRange = (a: Range, b: Range): Range => {
          const v = [a[0] * b[0], a[0] * b[1], a[1] * b[0], a[1] * b[1]];
          return [Math.min(...v), Math.max(...v)];
        };
        const addRange = (a: Range, b: Range): Range => [a[0] + b[0], a[1] + b[1]];
        const blendRange = (a: Range, b: Range, w: Range): Range => {
          const v = w.flatMap(weight => a.flatMap(x => b.map(y => (1 - weight) * x + weight * y)));
          return [Math.min(...v), Math.max(...v)];
        };
        const checkRange = (actual: Range, expected: Range, label: string): void => {
          const e = 128 * Number.EPSILON * Math.max(1, ...actual.map(Math.abs), ...expected.map(Math.abs));
          if (!actual.every(Number.isFinite) || actual[0] > actual[1] || actual[0] > expected[0] + e || actual[1] < expected[1] - e)
            throw new Error(`TRAFFIC_ORIENTATION_RANGE_OMITS:${label}:actual=${actual.join(',')}:expected=${expected.join(',')}`);
        };
        const trigBounds = (range: Range, cosine = false): Range => {
          const f = cosine ? Math.cos : Math.sin, points = [range[0], range[1]], origin = cosine ? 0 : Math.PI / 2;
          for (let k = Math.ceil((range[0] - origin) / Math.PI); k <= Math.floor((range[1] - origin) / Math.PI); k++) points.push(origin + k * Math.PI);
          const values = points.map(f); return [Math.min(...values), Math.max(...values)];
        };
        const negate = (range: Range): Range => [-range[1], -range[0]];
        const absoluteMaximum = (range: Range): number => Math.max(Math.abs(range[0]), Math.abs(range[1]));
        let physicalLampBounds = 0;
        const smooth = (u: number): number => u <= 0 ? 0 : u >= 1 ? 1 : u ** 3 * (10 - 15 * u + 6 * u ** 2);
        const smoothRate = (u: number): number => u <= 0 || u >= 1 ? 0 : 30 * u ** 2 * (1 - u) ** 2;
        const independentFork = (row: number, start: number, end: number): { weight: Range; rate: Range } => {
          const path = pathOfBakedRow(row), bits = row % STREAM_VARIANTS;
          let weight: Range = [0, 0], rate: Range = [0, 0];
          for (const [bit, fork] of (model.forks[path] ?? []).entries()) {
            if (!(bits & (1 << bit))) continue;
            if (fork.lengthM < fork.rampM * 2) throw new Error('TRAFFIC_FORK_RAMPS_OVERLAP');
            const points = [start, end];
            for (const lap of [-1, 0, 1]) {
              const base = fork.startM + lap * CANYON_LOOP_LENGTH_M;
              for (const d of [0, fork.rampM / 2, fork.rampM, fork.lengthM - fork.rampM,
                fork.lengthM - fork.rampM / 2, fork.lengthM]) if (d + base >= start && d + base <= end) points.push(d + base);
            }
            const values: number[] = [], rates: number[] = [];
            for (const point of points) {
              let value = 0, rateValue = 0;
              for (const lap of [-1, 0, 1]) {
                const d = point - fork.startM - lap * CANYON_LOOP_LENGTH_M;
                const up = smooth(d / fork.rampM), down = smooth((d - fork.lengthM + fork.rampM) / fork.rampM);
                value += up * (1 - down);
                rateValue += (smoothRate(d / fork.rampM) * (1 - down) - up * smoothRate((d - fork.lengthM + fork.rampM) / fork.rampM)) / fork.rampM;
              }
              values.push(value); rates.push(rateValue);
            }
            weight = addRange(weight, [Math.min(...values), Math.max(...values)]);
            rate = addRange(rate, [Math.min(...rates), Math.max(...rates)]);
          }
          return { weight, rate };
        };
        type CohortInput = { speed: Range; passRate: number; scale: Range;
          offsets: { fixedX: Range; fixedY: Range; dx: Range; dy: Range; lateral: Range }[]; memberLateral: Range[][] };
        const cohortInputs = new Map<readonly number[], CohortInput>();
        const cohortInput = (ids: readonly number[], rows: readonly number[]): CohortInput => {
          const cached = cohortInputs.get(ids); if (cached) return cached;
          const speeds: number[] = [], scales: number[] = [], memberLateral: Range[][] = [];
          let passRate = 0;
          const offsets = rows.map(() => ({ fixedX: [Infinity, -Infinity] as [number, number],
            fixedY: [Infinity, -Infinity] as [number, number], dx: [Infinity, -Infinity] as [number, number],
            dy: [Infinity, -Infinity] as [number, number], lateral: [Infinity, -Infinity] as [number, number] }));
          const extend = (range: [number, number], lo: number, hi = lo): void => { range[0] = Math.min(range[0], lo); range[1] = Math.max(range[1], hi); };
          for (const id of ids) {
            const path = attrs.streamArcPhaseSeed[id * 4]!, seed = attrs.streamArcPhaseSeed[id * 4 + 3]!, phase = attrs.streamArcPhaseSeed[id * 4 + 2]!;
            speeds.push(IMPOSTOR_PATHS[path]![2]! * attrs.flow[id * 4 + 1]!);
            const packed = attrs.appearance[id]!; scales.push((packed - Math.floor(packed)) * 8);
            passRate = Math.max(passRate, Math.abs(attrs.flow[id * 4 + 3]!) * Math.PI / Math.abs(attrs.flow[id * 4 + 2]!));
            const pass = Math.sign(attrs.flow[id * 4 + 2]!) * attrs.flow[id * 4 + 3]!;
            const scatter = phase * 41.7 + seed * 17.3 - Math.floor(phase * 41.7 + seed * 17.3);
            const member: Range[] = [];
            for (const [i, row] of rows.entries()) {
              const descriptor = model.streams[pathOfBakedRow(row)]!, spacing = descriptor.widthM / Math.max(1, descriptor.rows - 1);
              const ri = Math.min(descriptor.rows - 1, Math.floor(attrs.flow[id * 4]! * descriptor.rows));
              const fixedX = (ri - (descriptor.rows - 1) / 2) * spacing + (seed - .5) * spacing * .6, fixedY = ri % 2 ? 3 : -3;
              const scatterX = (scatter - .5) * descriptor.widthM, scatterY = (scatter - .5) * 6, offset = offsets[i]!;
              extend(offset.fixedX, fixedX); extend(offset.fixedY, fixedY); extend(offset.dx, scatterX - fixedX); extend(offset.dy, scatterY - fixedY);
              const enabled = row % STREAM_VARIANTS & ((1 << (model.forks[pathOfBakedRow(row)]?.length ?? 0)) - 1);
              const lateral: Range = [Math.min(fixedX, enabled ? scatterX : fixedX) + Math.min(0, pass) - 3,
                Math.max(fixedX, enabled ? scatterX : fixedX) + Math.max(0, pass) + 3];
              extend(offset.lateral, lateral[0], lateral[1]); member.push(lateral);

            }
            memberLateral.push(member);
          }
          const result = { speed: [Math.min(...speeds), Math.max(...speeds)] as Range,
            scale: [Math.min(...scales), Math.max(...scales)] as Range, passRate, offsets, memberLateral };
          cohortInputs.set(ids, result); return result;
        };
        let orientationChecks = 0;
        const checkOrientation = (tube: Extract<TrafficRouteTube, { footprintKind: 'gpu-lamp-oriented-box' }>, rows: readonly number[]): void => {
          const proof = tube.orientationProof, interval = Math.floor(tube.arcStartM / STREAM_PATH_STEP_M);
          const fs = tube.arcStartM / STREAM_PATH_STEP_M - interval, fe = tube.arcEndM / STREAM_PATH_STEP_M - interval;
          const at = (row: number, column: number, fraction: number): number => {
            const i = (row * model.table.width + interval) * 4 + column;
            return model.table.data[i]! * (1 - fraction) + model.table.data[i + 4]! * fraction;
          };
          const rowRange = (row: number, column: number): Range => {
            const v = [at(row, column, fs), at(row, column, fe)]; return [Math.min(...v), Math.max(...v)];
          };
          const heading0 = Math.atan2(at(WARP_ROW, 3, fs), at(WARP_ROW, 2, fs));
          let heading1 = Math.atan2(at(WARP_ROW, 3, fe), at(WARP_ROW, 2, fe));
          while (heading1 - heading0 > Math.PI) heading1 -= 2 * Math.PI;
          while (heading1 - heading0 < -Math.PI) heading1 += 2 * Math.PI;
          checkRange(proof.warpHeadingRangeRad, [Math.min(heading0, heading1), Math.max(heading0, heading1)], 'warp');
          if (proof.rowSlopeRanges.map(r => r.row).join(',') !== rows.join(',')) throw new Error('TRAFFIC_ORIENTATION_ROWS_CHANGED');
          const forks = rows.map(row => independentFork(row, tube.arcStartM, tube.arcEndM));
          for (const [index, row] of rows.entries()) {
            checkRange(proof.rowSlopeRanges[index]!.dxdv, rowRange(row, 2), 'row-x');
            checkRange(proof.rowSlopeRanges[index]!.dydv, rowRange(row, 3), 'row-y');
            for (const list of [proof.forkWeightRanges, proof.forkRateRanges]) {
              if (list[index]?.row !== row) throw new Error('TRAFFIC_ORIENTATION_FORK_ROW_CHANGED');
              checkRange(list[index]!.weight, forks[index]!.weight, 'fork-weight');
              checkRange(list[index]!.rate, forks[index]!.rate, 'fork-rate');
            }
          }
          let weights: Range = [0, 0], hopRates: Range = [0, 0];
          if (tube.routeClass === 'gpu-hop') {
            const id = tube.nativeIds[0]!, start = attrs.route[id * 4 + 2]!, ramp = attrs.route[id * 4 + 3]!;
            const u0 = (tube.arcStartM - start) / ramp, u1 = (tube.arcEndM - start) / ramp;
            const values = [smooth(u0), smooth(u1)], rateValues = [smoothRate(u0) / ramp, smoothRate(u1) / ramp];
            if (u0 <= .5 && u1 >= .5) rateValues.push(1.875 / ramp);
            weights = [Math.min(...values), Math.max(...values)]; hopRates = [Math.min(...rateValues), Math.max(...rateValues)];
            if (tube.lapParity === 'odd') { weights = [1 - weights[1], 1 - weights[0]]; hopRates = [-hopRates[1], -hopRates[0]]; }
          }
          checkRange(proof.hopWeightRange, weights, 'hop-weight'); checkRange(proof.hopRateRange, hopRates, 'hop-rate');
          checkRange(proof.driftRateRangeMps, [-1.2, 1.2], 'drift'); checkRange(proof.bobRateRangeMps, [-.66, .66], 'bob');
          const cohort = cohortInput(tube.nativeIds, rows);
          checkRange(proof.alongSpeedRangeMps, cohort.speed, 'signed-speed');
          checkRange(proof.passRateRangeMps, [-cohort.passRate, cohort.passRate], 'pass');
          const offsets = rows.map((row, i) => {
            const input = cohort.offsets[i]!;
            return { x: addRange(rowRange(row, 0), addRange(input.fixedX, productRange(input.dx, forks[i]!.weight))),
              y: addRange(rowRange(row, 1), addRange(input.fixedY, productRange(input.dy, forks[i]!.weight))),
              sx: addRange(rowRange(row, 2), productRange(input.dx, forks[i]!.rate)),
              sy: addRange(rowRange(row, 3), productRange(input.dy, forks[i]!.rate)) };
          });
          let sx = offsets[0]!.sx, sy = offsets[0]!.sy;
          if (offsets.length === 2) {
            const dx: Range = [offsets[1]!.x[0] - offsets[0]!.x[1], offsets[1]!.x[1] - offsets[0]!.x[0]];
            const dy: Range = [offsets[1]!.y[0] - offsets[0]!.y[1], offsets[1]!.y[1] - offsets[0]!.y[0]];
            sx = addRange(blendRange(offsets[0]!.sx, offsets[1]!.sx, weights), productRange(dx, hopRates));
            sy = addRange(blendRange(offsets[0]!.sy, offsets[1]!.sy, weights), productRange(dy, hopRates));
          }
          if (cohort.speed[0] <= 0 && cohort.speed[1] >= 0) throw new Error('TRAFFIC_COHORT_SPEED_CROSSES_ZERO');
          const divideRange = (a: Range, b: Range): Range => productRange(a, [1 / b[1], 1 / b[0]]);
          const across = addRange(productRange(sx, cohort.speed), [-cohort.passRate - 1.2, cohort.passRate + 1.2]);
          const upRate = addRange(productRange(sy, cohort.speed), [-.66, .66]);
          const q = divideRange(across, cohort.speed), absoluteSpeed: Range = [Math.min(...cohort.speed.map(Math.abs)), Math.max(...cohort.speed.map(Math.abs))];
          const vertical = divideRange(upRate, absoluteSpeed);
          checkRange(proof.normalizedLateralRatio, q, 'lateral-ratio'); checkRange(proof.normalizedVerticalRatio, vertical, 'vertical-ratio');
          const turn = cohort.speed[0] > 0 ? 0 : Math.PI;
          checkRange(proof.yawRangeRad, [Math.min(heading0, heading1) + turn + Math.atan(q[0]),
            Math.max(heading0, heading1) + turn + Math.atan(q[1])], 'yaw');
          const qs = [q[0], q[1]], vs = [vertical[0], vertical[1]];
          if (q[0] <= 0 && q[1] >= 0) qs.push(0);
          const pitches = qs.flatMap(x => vs.map(y => Math.atan2(y, Math.sqrt(1 + x * x))));
          checkRange(proof.pitchRangeRad, [Math.min(...pitches), Math.max(...pitches)], 'pitch');
          const rowX = rows.map(row => rowRange(row, 0)), rowY = rows.map(row => rowRange(row, 1));
          const memberLateral = rows.length === 2 ? cohort.memberLateral.map(member => blendRange(member[0]!, member[1]!, weights)) : [];
          const lateral: Range = rows.length === 2 ? [Math.min(...memberLateral.map(range => range[0])), Math.max(...memberLateral.map(range => range[1]))]
            : cohort.offsets[0]!.lateral;
          const localX = addRange(rows.length === 2 ? blendRange(rowX[0]!, rowX[1]!, weights) : rowX[0]!, lateral);
          const localY = addRange(rows.length === 2 ? blendRange(rowY[0]!, rowY[1]!, weights) : rowY[0]!, [-8, 8]);
          const clampedX: Range = [Math.max(-340, Math.min(340, localX[0])), Math.max(-340, Math.min(340, localX[1]))];
          const heading: Range = [Math.min(heading0, heading1), Math.max(heading0, heading1)], origin = proof.originBounds;
          const expectedOrigin = [addRange(rowRange(WARP_ROW, 0), productRange(clampedX, trigBounds(heading, true))),
            localY, addRange(rowRange(WARP_ROW, 1), negate(productRange(clampedX, trigBounds(heading))))];
          const originAxes: Range[] = [[origin.minX, origin.maxX], [origin.minY, origin.maxY], [origin.minZ, origin.maxZ]];
          for (const [axis, expected] of expectedOrigin.entries()) checkRange(originAxes[axis]!, expected!, `origin-${tube.routeClass}-${tube.routeId}-${tube.arcStartM}-${tube.arcEndM}-${tube.lampSide}-${tube.lapParity ?? 'any'}-${axis}`);
          const side = TRAFFIC_APPEARANCE_PROFILES[Math.floor(attrs.appearance[tube.nativeIds[0]!]!)]![tube.lampSide];
          const sinYaw = trigBounds(proof.yawRangeRad), cosYaw = trigBounds(proof.yawRangeRad, true);
          const sinPitch = trigBounds(proof.pitchRangeRad), cosPitch = trigBounds(proof.pitchRangeRad, true);
          const forward = [productRange(sinYaw, cosPitch), sinPitch, productRange(cosYaw, cosPitch)];
          const right: Range[] = [cosYaw, [0, 0], negate(sinYaw)];
          const up = [productRange(negate(sinYaw), sinPitch), cosPitch, productRange(negate(cosYaw), sinPitch)];
          const width = ((side.kind === 'pair' ? Math.abs(side.centreXM) : 0) + side.widthM / 2) * cohort.scale[1];
          const height = side.heightM / 2 * cohort.scale[1];
          const lampAxes: Range[] = [[tube.minX, tube.maxX], [tube.minY, tube.maxY], [tube.minZ, tube.maxZ]];
          for (let axis = 0; axis < 3; axis++) {
            const centreOffset = addRange(productRange(forward[axis]!, productRange(cohort.scale, [side.zM, side.zM])),
              productRange(up[axis]!, productRange(cohort.scale, [side.yM, side.yM])));
            const extent = absoluteMaximum(right[axis]!) * width + absoluteMaximum(up[axis]!) * height + absoluteMaximum(forward[axis]!) * .05;
            checkRange(lampAxes[axis]!, addRange(originAxes[axis]!, [centreOffset[0] - extent, centreOffset[1] + extent]), `physical-side-${axis}`);
          }
          physicalLampBounds += tube.nativeIds.length;
          orientationChecks++;
        };
        const webTexture = material.uniforms.uWebs!.value as DataTexture;
        expect(webTexture).toBeInstanceOf(DataTexture);
        expect(webTexture.type).toBe(FloatType); expect(webTexture.format).toBe(RGBAFormat);
        expect([webTexture.minFilter, webTexture.magFilter]).toEqual([NearestFilter, NearestFilter]);
        expect(webTexture.flipY).toBe(false); expect(webTexture.generateMipmaps).toBe(false);
        const webData: unknown = webTexture.image.data;
        if (!(webData instanceof Float32Array)) throw new Error('TRAFFIC_WEB_TEXTURE_MISSING');
        const webModel = cityWebCount > 0 ? trafficWebModel(SEED) : null;
        expect(webTexture.image.width, 'Web texture exceeds the minimum device extent').toBeLessThanOrEqual(2048);
        expect(webTexture.image.height, 'Web texture exceeds the minimum device extent').toBeLessThanOrEqual(2048);
        if (webModel) {
          expect(webModel.curveCount, 'LAB-CERTIFICATE-TEXTURE-POPULATION: packed real curves are present').toBeGreaterThanOrEqual(1);
          expect(webTexture.image.width % 5, 'Packed row contains complete five-texel records').toBe(0);
          expect(webTexture.image.height).toBe(Math.ceil(webModel.curveCount / (webTexture.image.width / 5)));
          expect(material.defines.WEB_CURVES_PER_ROW).toBe(webTexture.image.width / 5);
          expect(material.defines.WEB_TEXELS_PER_CURVE).toBe(5);
        } else {
          expect([webTexture.image.width, webTexture.image.height], 'The caller without web sources has no world cohort texture').toEqual([1, 1]);
        }
        const webGroups = new Map<number, { ids: number[]; reach: number }>();
        for (let id = 0; id < attrs.count; id += 1) if (attrs.streamArcPhaseSeed[id * 4] === IMPOSTOR_WEB_PATH) {
          const curve = attrs.route[id * 4]!;
          expect(Number.isInteger(curve)).toBe(true); expect(curve).toBeGreaterThanOrEqual(0); expect(curve).toBeLessThan(webModel!.curveCount);
          const profile = Math.floor(attrs.appearance[id]!), scale = (attrs.appearance[id]! - profile) * 8;
          const record = uploadedWebRecordOffset(curve, webTexture.image.width), declared = webData[record + 17]!;
          const reach = lampBoxLocalReach[profile]! * scale + .05;
          expect(hullReach[profile]! * scale, 'Real web hull exceeds its curve reach').toBeLessThanOrEqual(declared);
          expect(reach, 'Real web lamps exceed their curve reach').toBeLessThanOrEqual(declared);
          const curveDefinition = webModel!.curves[curve]!;
          if (curveDefinition.profile !== null) { expect(profile).toBe(curveDefinition.profile); expect(scale).toBe(curveDefinition.scale); expect(declared).toBe(Math.fround(5.2)); }
          const group = webGroups.get(curve) ?? { ids: [], reach: 0 };
          group.ids.push(id); group.reach = Math.max(group.reach, reach); webGroups.set(curve, group);
        }
        const webSegments = new Map<number, Set<number>>();
        const tourOffset = cityWebCount > 0 ? attrs.streamArcPhaseSeed.findIndex((_, index) => index % 4 === 0 && attrs.streamArcPhaseSeed[index] !== IMPOSTOR_WEB_PATH) / 4 : 0;
        const nativeWitnesses = [[9232, 1239839.5457741427], [14663, 15]].map(([id, time]) => [id! + tourOffset, time!]).flatMap(([id, time]) => {
          const path = attrs.streamArcPhaseSeed[id! * 4]!, arcM = attrs.streamArcPhaseSeed[id! * 4 + 1]! * CANYON_LOOP_LENGTH_M
            + IMPOSTOR_PATHS[path]![2]! * attrs.flow[id! * 4 + 1]! * time!;
          const lap = Math.floor(arcM / CANYON_LOOP_LENGTH_M), arc = arcM - lap * CANYON_LOOP_LENGTH_M;
          const rowA = attrs.route[id! * 4]!, rowB = attrs.route[id! * 4 + 1]!, start = attrs.route[id! * 4 + 2]!, end = start + attrs.route[id! * 4 + 3]!;
          const hop = rowA !== rowB && arc >= start && arc < end;
          const routeId = hop ? model.hops.findIndex(h => h.a === pathOfBakedRow(rowA) && h.b === pathOfBakedRow(rowB)) * STREAM_VARIANTS + rowA % STREAM_VARIANTS
            : lap % 2 !== 0 ? rowB : rowA;
          const actual = pose(attrs, id!, time!), f = new Vector3(actual.dx, actual.dy, actual.dz).normalize();
          const r = new Vector3(0, 1, 0).cross(f).normalize(), up = f.clone().cross(r).normalize();
          const packed = attrs.appearance[id!]!, profile = Math.floor(packed), scale = (packed - profile) * 8;
          return (['front', 'rear'] as const).map(side => {
            const lamp = TRAFFIC_APPEARANCE_PROFILES[profile]![side];
            const centre = new Vector3(actual.x, actual.y, actual.z).addScaledVector(f, lamp.zM * scale).addScaledVector(up, lamp.yM * scale);
            const width = ((lamp.kind === 'pair' ? Math.abs(lamp.centreXM) : 0) + lamp.widthM / 2) * scale, height = lamp.heightM / 2 * scale;
            const extent = new Vector3(...(['x', 'y', 'z'] as const).map(axis => Math.abs(r[axis]) * width + Math.abs(up[axis]) * height + Math.abs(f[axis]) * .05) as [number, number, number]);
            return { id: id!, time: time!, arc, side, routeId, routeClass: hop ? 'gpu-hop' : 'gpu-path-row',
              parity: hop ? lap % 2 !== 0 ? 'odd' : 'even' : undefined,
              bounds: new Box3(centre.clone().sub(extent), centre.clone().add(extent)), checked: 0 };
          });
        });
        const cpuCohorts = new Map<string, readonly number[]>(), cpuBranchMembers = new Map<string, Set<number>>();
        const cpuTableInputs = new Map<string, ReturnType<typeof tableInputs.get>>();
        const observed = new Map<string, Array<readonly [number, number]>>();
        const index = createTrafficFullBoxIndex(boxes), classes = new Map<string, number>();
        let tubes = 0, pairs = 0;
        const replayStart = performance.now();
        const bounds = new Box3(), centers = new Box3(), expandedCenters = new Box3();
        const cpuCohortKeys = new Map<string, { keys: readonly string[]; reach: number }>();
        const freeCohortEnvelopes = new Map<number, { driftMin: number; driftMax: number; climbMin: number; climbMax: number }>();
        certificate.forEachTube((tube, testedPairs) => {
          const r = tube.reachM + 1;
          bounds.min.set(tube.minX - r, tube.minY - r, tube.minZ - r);
          bounds.max.set(tube.maxX + r, tube.maxY + r, tube.maxZ + r);
          const ids = index.query(bounds, 0);
          if (testedPairs !== ids.length) expect(testedPairs, 'The certificate changed its full source candidate count').toBe(ids.length);
          const cpuFootprint = tube.routeClass.startsWith('cpu-');
          const expectedFootprint = cpuFootprint ? 'cpu-hull-cube' : tube.routeClass === TRAFFIC_WEB_ROUTE_CLASS ? 'gpu-lamp-world-cube' : 'gpu-lamp-oriented-box';
          if (tube.footprintKind !== expectedFootprint) expect(tube.footprintKind).toBe(expectedFootprint);
          centers.min.set(tube.minX, tube.minY, tube.minZ);
          centers.max.set(tube.maxX, tube.maxY, tube.maxZ);
          for (const id of ids) {
            if (boxes[id]!.intersectsBox(bounds)) {
              expect(boxes[id]!.intersectsBox(bounds), `Certified complete physical Box3 contacts source ${id}`).toBe(false);
            }
          }
          if (tube.routeClass === TRAFFIC_WEB_ROUTE_CLASS) {
            if (tube.footprintKind !== 'gpu-lamp-world-cube') expect(tube.footprintKind).toBe('gpu-lamp-world-cube');
            const curveId = Math.floor(tube.routeId / TRAFFIC_WEB_SEGMENTS), segment = tube.routeId % TRAFFIC_WEB_SEGMENTS;
            const group = webGroups.get(curveId);
            if (!group) throw new Error(`TRAFFIC_WEB_COHORT_UNKNOWN:${curveId}`);
            if (tube.sourceIds.length !== 0) expect(tube.sourceIds).toEqual([]);
            if (tube.lapParity !== undefined) expect(tube.lapParity).toBeUndefined();
            let covered = webSegments.get(curveId);
            if (!covered) {
              expect(tube.nativeIds, 'Web tube native IDs differ from the actual uploaded curve membership').toEqual(group.ids);
              expect(Object.isFrozen(tube.nativeIds)).toBe(true);
              covered = new Set<number>();
              webSegments.set(curveId, covered);
            } else if (tube.nativeIds.length !== group.ids.length || tube.nativeIds.some((id, i) => id !== group.ids[i])) {
              expect(tube.nativeIds, 'Web tube native IDs differ from the actual uploaded curve membership').toEqual(group.ids);
            }
            const recordOffset = uploadedWebRecordOffset(curveId, webTexture.image.width);
            const length = webData[recordOffset + 3]!;
            if (Math.abs(tube.arcStartM - segment / TRAFFIC_WEB_SEGMENTS * length) >= 0.005) expect(tube.arcStartM).toBeCloseTo(segment / TRAFFIC_WEB_SEGMENTS * length, 2);
            if (Math.abs(tube.arcEndM - (segment + 1) / TRAFFIC_WEB_SEGMENTS * length) >= 0.005) expect(tube.arcEndM).toBeCloseTo((segment + 1) / TRAFFIC_WEB_SEGMENTS * length, 2);
            const independent = uploadedWebSegmentBounds(webData, curveId, segment, TRAFFIC_WEB_SEGMENTS, webTexture.image.width);
            expandedCenters.copy(centers).expandByScalar(TRAFFIC_WEB_FLOAT_MARGIN_M);
            if (!expandedCenters.containsBox(independent)) {
              expect(expandedCenters.containsBox(independent), 'Continuous Float32 web envelope is omitted').toBe(true);
            }
            if (Math.abs(tube.reachM - group.reach) >= 5e-13) expect(tube.reachM).toBeCloseTo(group.reach, 12);
            if (!(tube.reachM > 0)) expect(tube.reachM).toBeGreaterThan(0);
            if (!(tube.reachM <= webData[recordOffset + 17]!)) expect(tube.reachM).toBeLessThanOrEqual(webData[recordOffset + 17]!);
            if (covered.has(segment)) expect(covered.has(segment), 'Web arc is duplicated').toBe(false);
            covered.add(segment);
            tubes += 1; pairs += ids.length; classes.set(tube.routeClass, (classes.get(tube.routeClass) ?? 0) + 1);
            return;
          }
          const sourceIds = tube.sourceIds;
          const nativeIds = tube.nativeIds;
          const cpu = tube.routeClass.startsWith('cpu-');
          let expectedReach = lampReach;
          let keys: readonly string[] = [];
          if (cpu) {
            if (nativeIds.length !== 0) expect(nativeIds).toEqual([]);
            if (!Array.isArray(sourceIds)) expect(Array.isArray(sourceIds), 'CPU cohort has no source IDs').toBe(true);
            if (!sourceIds || sourceIds.length === 0) throw new Error('TRAFFIC_CPU_COHORT_EMPTY');
            const branch = `${tube.routeClass}/${tube.routeId}/${tube.lapParity ?? 'any'}`, cohortKey = `${branch}/${sourceIds[0]}`;
            const previousMembers = cpuCohorts.get(cohortKey);
            if (previousMembers) {
              if (previousMembers !== sourceIds) expect(sourceIds, 'A fixed CPU cohort changed within its branch').toEqual(previousMembers);
            } else {
              expect(sourceIds).toEqual([...new Set(sourceIds)].sort((a, b) => a - b));
              expect(Object.isFrozen(sourceIds), 'CPU source cohort membership is mutable').toBe(true);
              const covered = cpuBranchMembers.get(branch) ?? new Set<number>();
              for (const id of sourceIds) { expect(covered.has(id), `Duplicate CPU branch source ${branch}/${id}`).toBe(false); covered.add(id); }
              cpuBranchMembers.set(branch, covered); cpuCohorts.set(cohortKey, sourceIds);
              let reach = 0;
              const builtKeys: string[] = [];
              for (const id of sourceIds) {
                expect(Number.isInteger(id)).toBe(true); expect(id).toBeGreaterThanOrEqual(0); expect(id).toBeLessThan(SOURCE_COUNT);
                if (tube.routeClass === 'cpu-hop') expect(['even', 'odd']).toContain(tube.lapParity);
                const key = routeKey(tube.routeClass, tube.routeClass === 'cpu-free' ? id : tube.routeId, id, tube.routeClass === 'cpu-hop' ? tube.lapParity : undefined); builtKeys.push(key);
                expect(required.has(key), `Unexpected car route ${key}`).toBe(true);
                reach = Math.max(reach, actualCpuReach[id]!);
              }
              cpuCohortKeys.set(cohortKey, { keys: builtKeys, reach });
            }
            const cachedCohort = cpuCohortKeys.get(cohortKey)!;
            keys = cachedCohort.keys;
            expectedReach = cachedCohort.reach;
            if (tube.routeClass === 'cpu-free') {
              if (tube.routeId !== sourceIds[0]) expect(tube.routeId, 'The free route ID does not identify its diagnostic cohort').toBe(sourceIds[0]);
              const previous = freeCohorts.get(tube.routeId);
              if (previous) {
                if (previous !== sourceIds) expect(sourceIds, 'A CPU free cohort changed within its complete loop').toEqual(previous);
              } else {
                for (const id of sourceIds) {
                  expect(freeHomes.has(id), `Unknown real free source ${id}`).toBe(true);
                  expect(coveredFreeSources.has(id), `Duplicate complete free source ${id}`).toBe(false); coveredFreeSources.add(id);
                }
                freeCohorts.set(tube.routeId, sourceIds);
                const homes = sourceIds.map(id => freeHomes.get(id)!);
                freeCohortEnvelopes.set(tube.routeId, {
                  driftMin: Math.min(...homes.map(home => home.placedHomeX - home.driftM)),
                  driftMax: Math.max(...homes.map(home => home.placedHomeX + home.driftM)),
                  climbMin: Math.min(...homes.map(home => home.placedHomeY - home.climbM)),
                  climbMax: Math.max(...homes.map(home => home.placedHomeY + home.climbM)),
                });
              }
              const env = freeCohortEnvelopes.get(tube.routeId)!;
              const expected = trafficWarpTube(tube.arcStartM, tube.arcEndM,
                env.driftMin, env.driftMax, env.climbMin, env.climbMax,
                0, 'independent-complete-free-envelope', tube.routeId);
              const roundoff = 128 * Number.EPSILON * Math.max(1, ...[expected.minX, expected.maxX, expected.minY, expected.maxY, expected.minZ, expected.maxZ].map(Math.abs));
              for (const name of ['minX', 'minY', 'minZ'] as const) if (tube[name] > expected[name] + roundoff) expect(tube[name], `Missing complete free cohort envelope ${tube.routeId}/${name}`).toBeLessThanOrEqual(expected[name] + roundoff);
              for (const name of ['maxX', 'maxY', 'maxZ'] as const) if (tube[name] < expected[name] - roundoff) expect(tube[name], `Missing complete free cohort envelope ${tube.routeId}/${name}`).toBeGreaterThanOrEqual(expected[name] - roundoff);
            }
          } else {
            if (sourceIds.length !== 0) expect(sourceIds).toEqual([]);
            if (!Array.isArray(nativeIds)) expect(Array.isArray(nativeIds), 'GPU cohort has no native IDs').toBe(true);
            if (!nativeIds || nativeIds.length === 0) throw new Error('TRAFFIC_GPU_COHORT_EMPTY');
            const profile = Math.floor(attrs.appearance[nativeIds[0]!]!);
            const parentKey = nativeKey(tube.routeClass, tube.routeId, profile), group = nativeGroups.get(parentKey);
            if (group === undefined) expect(group, `Unexpected GPU cohort ${parentKey}`).toBeDefined();
            if (!group || tube.footprintKind !== 'gpu-lamp-oriented-box') throw new Error('TRAFFIC_GPU_COHORT_UNKNOWN');
            if (tube.lampSide !== 'front' && tube.lampSide !== 'rear') expect(['front', 'rear']).toContain(tube.lampSide);
            const parity = tube.routeClass === 'gpu-hop' ? tube.lapParity : 'any';
            if (tube.routeClass === 'gpu-hop' && parity !== 'even' && parity !== 'odd') expect(['even', 'odd']).toContain(parity);
            const coverageKey = `${parentKey}/${tube.lampSide}/${parity}`;
            const key = `${coverageKey}/cohort-${nativeIds[0]}`;
            const previous = nativeCohorts.get(key);
            if (!previous) {
              expect(nativeIds).toEqual([...new Set(nativeIds)].sort((a, b) => a - b));
              expect(Object.isFrozen(nativeIds)).toBe(true);
              const covered = nativeCoverage.get(coverageKey);
              if (!covered) throw new Error('TRAFFIC_GPU_SIDE_OR_PARITY_UNKNOWN');
              for (const id of nativeIds) {
                expect(group.ids.includes(id), `Unknown real native ${id}`).toBe(true);
                expect(covered.has(id), `Duplicate real native branch ${coverageKey}/${id}`).toBe(false); covered.add(id);
              }
              nativeCohorts.set(key, nativeIds); required.set(key, group.ranges);
            } else if (previous !== nativeIds) expect(nativeIds, 'A fixed native cohort changed within its partition').toEqual(previous);
            checkOrientation(tube, group.rows);
            for (const witness of nativeWitnesses) if (witness.routeClass === tube.routeClass && witness.routeId === tube.routeId
              && witness.side === tube.lampSide && witness.parity === tube.lapParity
              && witness.arc >= tube.arcStartM && witness.arc < tube.arcEndM && nativeIds.includes(witness.id)) {
              for (const axis of ['x', 'y', 'z'] as const) {
                const lo = axis === 'x' ? tube.minX : axis === 'y' ? tube.minY : tube.minZ;
                const hi = axis === 'x' ? tube.maxX : axis === 'y' ? tube.maxY : tube.maxZ;
                checkRange([lo, hi], [witness.bounds.min[axis], witness.bounds.max[axis]], `coupled-native-${witness.id}-${tube.lampSide}-${axis}`);
              }
              for (const sourceId of index.query(witness.bounds, 0)) expect(boxes[sourceId]!.intersectsBox(witness.bounds), `Named native ${witness.id} contacts ${sourceId}`).toBe(false);
              witness.checked++;
            }

            expectedReach = 0; keys = [key];
          }
          if (cpu) {
            const cohortKey = `${tube.routeClass}/${tube.routeId}/${tube.lapParity ?? 'any'}/${sourceIds[0]}`;
            if (!cpuTableInputs.has(cohortKey)) {
              const members = keys.map(key => tableInputs.get(key)), valid = members.filter((input): input is NonNullable<typeof input> => input !== undefined);
              if (valid.length > 0) {
                expect(valid.length, 'A table cohort contains an unbound source').toBe(keys.length);
                for (const input of valid) expect(input.rows).toEqual(valid[0]!.rows);
                if (valid[0]!.hop) expect(sourceIds.length, 'CPU hops must retain their actual source correlation').toBe(1);
                cpuTableInputs.set(cohortKey, { ...valid[0]!, lateralMin: Math.min(...valid.map(input => input.lateralMin)),
                  lateralMax: Math.max(...valid.map(input => input.lateralMax)) });
              } else cpuTableInputs.set(cohortKey, undefined);
            }
            const input = cpuTableInputs.get(cohortKey);
            if (input) {
              const interval = Math.floor(tube.arcStartM / STREAM_PATH_STEP_M);
              const rowRanges = (row: number, column: number): Range => {
                const i = (row * model.table.width + interval) * 4 + column;
                const at = (arc: number) => model.table.data[i]! * (1 - (arc / STREAM_PATH_STEP_M - interval))
                  + model.table.data[i + 4]! * (arc / STREAM_PATH_STEP_M - interval);
                const values = [at(tube.arcStartM), at(tube.arcEndM)]; return [Math.min(...values), Math.max(...values)];
              };
              let weights: Range = [0, 1], lateral: Range = [input.lateralMin, input.lateralMax];
              if (input.hop) {
                const hop = input.hop;
                weights = [smooth((tube.arcStartM - hop.start) / hop.ramp), smooth((tube.arcEndM - hop.start) / hop.ramp)];
                if (hop.parity === 'odd') weights = [1 - weights[1], 1 - weights[0]];
                lateral = blendRange(hop.a, hop.b, weights);
              }
              const component = (column: number): Range => input.rows.length === 1 ? rowRanges(input.rows[0]!, column)
                : blendRange(rowRanges(input.rows[0]!, column), rowRanges(input.rows[1]!, column), weights);
              const x = addRange(component(0), lateral), clamped: Range = [Math.max(-340, Math.min(340, x[0])), Math.max(-340, Math.min(340, x[1]))];
              const fraction0 = tube.arcStartM / STREAM_PATH_STEP_M - interval, fraction1 = tube.arcEndM / STREAM_PATH_STEP_M - interval;
              const h = (fraction: number): number => {
                const i = (WARP_ROW * model.table.width + interval) * 4;
                return Math.atan2(model.table.data[i + 3]! * (1 - fraction) + model.table.data[i + 7]! * fraction,
                  model.table.data[i + 2]! * (1 - fraction) + model.table.data[i + 6]! * fraction);
              };
              const h0 = h(fraction0); let h1 = h(fraction1);
              while (h1 - h0 > Math.PI) h1 -= 2 * Math.PI; while (h1 - h0 < -Math.PI) h1 += 2 * Math.PI;
              const angle: Range = [Math.min(h0, h1), Math.max(h0, h1)];
              const worldX = addRange(rowRanges(WARP_ROW, 0), productRange(clamped, trigBounds(angle, true)));
              const worldY = addRange(component(1), [-8, 8]);
              const worldZ = addRange(rowRanges(WARP_ROW, 1), negate(productRange(clamped, trigBounds(angle))));
              const expected = { minX: worldX[0], maxX: worldX[1], minY: worldY[0], maxY: worldY[1], minZ: worldZ[0], maxZ: worldZ[1] };
              const lo = ['minX', 'minY', 'minZ'] as const, hi = ['maxX', 'maxY', 'maxZ'] as const;
              const roundoff = 128 * Number.EPSILON * Math.max(1, Math.abs(expected.minX), Math.abs(expected.maxX),
                Math.abs(expected.minY), Math.abs(expected.maxY), Math.abs(expected.minZ), Math.abs(expected.maxZ));
              for (const name of lo) if (tube[name] > expected[name] + roundoff) expect(tube[name], `Missing source envelope ${tube.routeClass}/${tube.routeId}/${name}`).toBeLessThanOrEqual(expected[name] + roundoff);
              for (const name of hi) if (tube[name] < expected[name] - roundoff) expect(tube[name], `Missing source envelope ${tube.routeClass}/${tube.routeId}/${name}`).toBeGreaterThanOrEqual(expected[name] - roundoff);
            }
          }
          if (Math.abs(tube.reachM - expectedReach) >= 5e-13) expect(tube.reachM, `Wrong real source-origin reach ${tube.routeClass}/${tube.routeId}`).toBeCloseTo(expectedReach, 12);
          if (!(tube.arcStartM < tube.arcEndM)) expect(tube.arcStartM).toBeLessThan(tube.arcEndM);
          const span = [tube.arcStartM, tube.arcEndM] as const;
          for (const key of keys) {
            if (!required.has(key)) expect(required.has(key), `Unexpected route ${key}`).toBe(true);
            let spans = observed.get(key);
            if (!spans) { spans = []; observed.set(key, spans); }
            spans.push(span);
          }
          const intervalEndM = (Math.floor(tube.arcStartM / STREAM_PATH_STEP_M) + 1) * STREAM_PATH_STEP_M;
          if (tube.arcEndM > intervalEndM) expect(tube.arcEndM, 'Route crosses a packed interval').toBeLessThanOrEqual(intervalEndM);
          if (cpu) { if (!(tube.reachM > 0)) expect(tube.reachM).toBeGreaterThan(0); } else if (tube.reachM !== 0) expect(tube.reachM).toBe(0);
          tubes++; pairs += ids.length;
          classes.set(tube.routeClass, (classes.get(tube.routeClass) ?? 0) + 1);
        });
        for (const [key, covered] of nativeCoverage) {
          const parent = key.slice(0, key.lastIndexOf('/', key.lastIndexOf('/') - 1));
          expect([...covered].sort((a, b) => a - b), `Missing actual native side/parity ${key}`).toEqual(nativeGroups.get(parent)!.ids);
        }
        expect([...observed.keys()].sort()).toEqual([...required.keys()].sort());
        console.log(`FLIER CERTIFICATE REPLAY ms=${performance.now() - replayStart}`);
        expect([...coveredFreeSources].sort((a, b) => a - b)).toEqual(freeIds);
        for (const witness of nativeWitnesses) {
          expect(witness.checked, `Missing coupled native ${witness.id}/${witness.side} interval`).toBe(1);
          console.log(`COUPLED NATIVE BOX3 id=${witness.id} side=${witness.side} arc=${witness.arc} time=${witness.time} clear=true`);
        }
        let requiredIntervals = 0, observedIntervals = 0;
        for (const [key, ranges] of required) {
          const spans = observed.get(key)!.sort((a, b) => a[0] - b[0]);
          let cursor = 0;
          for (const [start, end] of ranges) {
            let next = start;
            while (cursor < spans.length && spans[cursor]![0] < end) {
              const span = spans[cursor++]!;
              expect(span[0], `Missing or duplicate route span ${key}`).toBe(next);
              expect(span[1]).toBeLessThanOrEqual(end); next = span[1];
            }
            expect(next, `Route ${key} omits its tail`).toBe(end);
            requiredIntervals += Math.ceil(end / STREAM_PATH_STEP_M) - Math.floor(start / STREAM_PATH_STEP_M);
          }
          expect(cursor).toBe(spans.length);
          observedIntervals += new Set(spans.map(([start]) => Math.floor(start / STREAM_PATH_STEP_M))).size;
        }
        expect(observedIntervals).toBe(requiredIntervals);
        expect([...classes.keys()].sort()).toEqual(['cpu-chase-free', 'cpu-chase-free-fallback', 'cpu-chase-stream-row', 'cpu-chase-stream-fallback',
          'cpu-escort3', 'cpu-free', 'cpu-stream-row', 'cpu-hop', 'gpu-hop', 'gpu-path-row', ...(webGroups.size > 0 ? [TRAFFIC_WEB_ROUTE_CLASS] : [])].sort());
        let canyonCars = 0, ringCars = 0, webCars = 0;
        for (let id = 0; id < attrs.count; id++) {
          const packed = attrs.appearance[id]!, profile = Math.floor(packed), scale = (packed - profile) * 8;
          expect(profile).toBeGreaterThanOrEqual(0); expect(profile).toBeLessThan(TRAFFIC_APPEARANCE_PROFILES.length);
          expect(scale).toBeGreaterThanOrEqual(1.5); expect(scale).toBeLessThanOrEqual(2.5);
          expect(lampBoxLocalReach[profile]! * scale + .05).toBeLessThanOrEqual(lampReach);
          const path = attrs.streamArcPhaseSeed[id * 4]!;
          expect(Number.isInteger(path)).toBe(true);
          expect(path).toBeGreaterThanOrEqual(0); expect(path).toBeLessThanOrEqual(IMPOSTOR_WEB_PATH);
          if (path === IMPOSTOR_WEB_PATH) webCars++; else if (path < IMPOSTOR_PATHS.length) canyonCars++; else ringCars++;
        }
        expect(canyonCars).toBeGreaterThan(0);
        if (placement === 'sky') expect(ringCars).toBeGreaterThan(0);
        else expect(ringCars, 'The city placement has no upper ring sources').toBe(0);
        expect(attrs.placement).toBe(placement);
        const familyCounts = {
          'cpu-stream': roles.get('stream')!, 'cpu-chase-stream': roles.get('chase-stream')!,
          'gpu-canyon': canyonCars, 'cpu-chase-free': roles.get('chase-free')!,
          'cpu-free': roles.get('free')! + roles.get('escort')!, 'cpu-escort3': 1,
          'gpu-city-webs': webCars, 'gpu-rings': ringCars, 'cpu-twins': SOURCE_COUNT, 'anchor-escorts': 3,
        };
        const familyClasses: Record<keyof typeof familyCounts, readonly string[]> = {
          'cpu-stream': ['cpu-stream-row', 'cpu-hop'], 'cpu-chase-stream': ['cpu-chase-stream-row', 'cpu-chase-stream-fallback'],
          'gpu-canyon': ['gpu-path-row', 'gpu-hop'], 'cpu-chase-free': ['cpu-chase-free', 'cpu-chase-free-fallback'],
          'cpu-free': ['cpu-free'], 'cpu-escort3': ['cpu-escort3'], 'gpu-city-webs': [TRAFFIC_WEB_ROUTE_CLASS], 'gpu-rings': [], 'cpu-twins': [], 'anchor-escorts': [],
        };
        expect(certificate.schema).toBe('skyriver-traffic-routes-v1');
        expect(certificate.bindings.map(b => b.family).sort()).toEqual(Object.keys(familyCounts).sort());
        for (const family of Object.keys(familyCounts) as Array<keyof typeof familyCounts>) {
          const binding = certificate.bindings.find(b => b.family === family)!;
          expect(binding.sourceCount, `Wrong real source count for ${family}`).toBe(familyCounts[family]);
          expect(binding.tubeCount).toBe(familyClasses[family].reduce((n, c) => n + (classes.get(c) ?? 0), 0));
        }
        expect(certificate.webVolume).toEqual({ curveCount: webModel?.curveCount ?? 0, populatedCells: new Set((webModel?.curves ?? []).map(curve => curve.cell)).size,
          cellCount: TRAFFIC_WEB_CELL_COUNT, componentCount: source.length, ownerDigest: obstacles.ownerDigest, segmentsPerCurve: TRAFFIC_WEB_SEGMENTS,
          textureWidth: webTexture.image.width, textureHeight: webTexture.image.height,
          classCurveCounts: TRAFFIC_WEB_CLASSES.map((_, index) => (webModel?.curves ?? []).filter(curve => curve.classIndex === index).length) });
        expect(certificate.webs.map(proof => proof.curveId)).toEqual([...webGroups.keys()].sort((a, b) => a - b));
        for (const proof of certificate.webs) {
          const group = webGroups.get(proof.curveId)!, base = uploadedWebRecordOffset(proof.curveId, webTexture.image.width);
          expect(proof.footprintKind).toBe('gpu-lamp-world-cube');
          expect(proof.sourceCount).toBe(group.ids.length); expect(proof.reachM).toBeCloseTo(group.reach, 12);
          expect(proof.centre.map(Math.fround)).toEqual(Array.from(webData.slice(base, base + 3)));
          expect(proof.radii.map(Math.fround)).toEqual(Array.from(webData.slice(base + 4, base + 7)));
          expect(Math.fround(proof.lengthM)).toBe(webData[base + 3]);
          expect(proof.cell).toBe(webModel!.curves[proof.curveId]!.cell);
          expect(proof.arcTubeCount).toBe(TRAFFIC_WEB_SEGMENTS); expect(webSegments.get(proof.curveId)?.size).toBe(TRAFFIC_WEB_SEGMENTS);
          expect(Math.fround(proof.declaredReachM)).toBe(webData[base + 17]);
          expect(proof.provenReachM).toBeCloseTo(proof.declaredReachM + TRAFFIC_WEB_FLOAT32_DRIFT_ALLOWANCE_M, 12);
          expect(Math.fround(proof.spreadM)).toBe(webData[base + 16]);
          expect(proof.classIndex).toBe(webData[base + 18]); expect(proof.className).toBe(TRAFFIC_WEB_CLASSES[proof.classIndex]!.name);
          expect(proof.profile).toBe(webModel!.curves[proof.curveId]!.profile); expect(proof.scale).toBe(webModel!.curves[proof.curveId]!.scale);
        }
        expect([...webGroups.values()].reduce((count, group) => count + group.ids.length, 0)).toBe(webCars);
        if (cityWebCount > 0) expect(webCars, 'LAB-WEB-POPULATION: city web sources are present').toBeGreaterThan(0);
        else expect(webCars, 'The sky placement retains its original sources').toBe(0);
        const maximumY = Math.max(...source.map(box => box.maxY));
        expect(certificate.rings.map(r => r.ringId)).toEqual([0, 1, 2, 3, 4, 5]);
        for (const [id, ring] of IMPOSTOR_RINGS.entries()) {
          const proof = certificate.rings[id]!, minimumY = ring[1]! - Math.abs(ring[7]!) - 12 - 15 - 6;
          expect(proof.minimumY).toBe(minimumY); expect(proof.maximumComponentY).toBe(maximumY);
          expect(proof.lampReachM).toBeCloseTo(lampReach, 12);
          expect(proof.marginM).toBeCloseTo(minimumY - lampReach - maximumY, 10);
          expect(proof.marginM).toBeGreaterThanOrEqual(1);
        }
        expect(certificate.escortFollow).toEqual({ speedMps: 360, marginM: 1, sourceCount: 3 });
        expect(tubes).toBeGreaterThan(0);
        expect(certificate.tubeCount).toBe(tubes);
        expect(certificate.candidatePairCount).toBe(pairs);
        expect(certificate.excludedPairCount).toBe(source.length * tubes - pairs);
        expect(certificate.routeClasses).toEqual([...classes].sort(([a], [b]) => a.localeCompare(b))
          .map(([routeClass, tubeCount]) => ({ routeClass, tubeCount })));
        expect(certificate.tubeDigest).toMatch(/^[0-9a-f]{8}$/);
        expect(material.uniforms.uPaths!.value).toBeInstanceOf(DataTexture);
        const data = material.uniforms.uPaths!.value as DataTexture;
        expect(data.image.data).toBe(model.table.data);
        expect([data.image.width, data.image.height]).toEqual([model.table.width, WARP_ROW + 1]);
        expect(data.type).toBe(FloatType);
        expect(data.format).toBe(RGBAFormat);
        expect([data.minFilter, data.magFilter]).toEqual([NearestFilter, NearestFilter]);
        expect(data.flipY).toBe(false);
        expect(data.generateMipmaps).toBe(false);
        expect(Object.keys(material.uniforms).filter(name => name.startsWith('uTrafficBlock'))).toEqual([]);
        expect(material.vertexShader).not.toContain('trafficBlockClearance');
        expect(material.vertexShader).not.toContain('uTrafficBlockField');
        const shader = material.vertexShader.replace(/\s+/g, '');
        expect(shader).toContain('texelFetch(uPaths,ivec2(int(i0),row),0)');
        expect(shader).toContain('texelFetch(uPaths,ivec2(int(i0)+1,row),0)');
        expect(shader).toContain('ringPose(k-NSTREAMS,pos,dir,canyonArcM);');
        const budget = uniformVectorBudget([material.vertexShader, material.fragmentShader], material.defines);
        expect(budget).toEqual({ declared: 76, reserved: 32, total: 108 });
        expect(budget.total, 'Traffic uniforms exceed the WebGL 2 minimum').toBeLessThanOrEqual(256);
        const oversized = material.vertexShader.replace(/uniform\s+vec4\s+uRingA\s*\[\s*NRINGS\s*\]\s*;/, 'uniform vec4 uRingA[257];')
          .replace('uRingA[ ring ]', 'uRingA[int(mod(uTime, 257.0))]');
        expect(oversized, 'The active ring allocation mutation was not applied').not.toBe(material.vertexShader);
        expect(oversized).toContain('uRingA[int(mod(uTime, 257.0))]');
        expect(uniformVectorBudget([oversized, material.fragmentShader], material.defines).total,
          'The oversized active shader passed the budget gate').toBeGreaterThan(256);
        const anchor = new Vector3(3359.4136905670166, 200, -2935.427501678467);
        const previous = new Map<number, Vector3>();
        let escortHulls = 0;
        for (let frame = 0; frame < 30; frame++) {
          traffic.setAnchor(anchor.x + frame * 4.5, anchor.y, anchor.z, 0, 270);
          traffic.update(frame * DT, anchor);
          for (const id of fallbackIds) checkChaseFreePosition(id, frame * DT, cityWebCount === 0);
          for (let id = 0; id < 3; id++) {
            const car = traffic.carEvidence(id);
            expect(car?.prospectiveHullMatrix, 'The corner anchor lost a real escort source hull').not.toBeNull();
            if (!car?.prospectiveHullMatrix) throw new Error('TRAFFIC_CORNER_ESCORT_SOURCE_MISSING');
            const local = meshes[car.profileIndex]!.geometry.boundingBox!;
            const hull = local.clone().applyMatrix4(new Matrix4().fromArray(car.prospectiveHullMatrix));
            let reach = 0;
            for (const x of [local.min.x, local.max.x]) for (const y of [local.min.y, local.max.y]) for (const z of [local.min.z, local.max.z])
              reach = Math.max(reach, Math.hypot(x, y, z) * car.physicalScale);
            for (const sourceId of index.query(hull, 0)) expect(boxes[sourceId]!.intersectsBox(hull), `Corner escort ${id} hits source ${sourceId}`).toBe(false);
            const current = new Vector3(...car.position), before = previous.get(id);
            const currentCube = new Box3(current.clone().addScalar(-reach), current.clone().addScalar(reach));
            for (const sourceId of index.query(currentCube, 0)) expect(boxes[sourceId]!.intersectsBox(currentCube)).toBe(false);
            if (before) {
              const delta = current.clone().sub(before), distance = delta.length();
              expect(distance, `Corner escort ${id} exceeds the motion limit`).toBeLessThan(14);
              const swept = currentCube.clone().union(new Box3(before.clone().addScalar(-reach), before.clone().addScalar(reach)));
              if (distance > 0) for (const sourceId of index.query(swept, 0)) {
                const hit = new Ray(before, delta.clone().normalize()).intersectBox(boxes[sourceId]!.clone().expandByScalar(reach), new Vector3());
                expect(hit === null || before.distanceTo(hit) > distance, `Corner escort ${id} sweep hits ${sourceId}`).toBe(true);
              }
            }
            previous.set(id, current); escortHulls++;
          }
        }
        expect(escortHulls).toBe(90);
        const authority = deriveCitySolidQuery(SEED);
        let chaseWitnesses = 0;
        for (const [id, arc, time] of [[95, 4105.05, 68469.70362642725], [90, 4106, 160925.4126105566]]) {
          const witnessTraffic = create(SOURCE_COUNT);
          try {
            carTrafficPlan(SEED, id!, plan);
            const rank = plan.stream;
            expect(plan.role).toBe('chase-stream');
            const centre = { cx: 0, cy: 0, sx: 0, sy: 0 }, warp = { x: 0, z: 0, sin: 0, cos: 0 };
            sampleStreamPath(model.table, 2 * STREAM_VARIANTS, arc! / STREAM_PATH_STEP_M, centre);
            sampleWarpRow(model.table, arc! / STREAM_PATH_STEP_M, warp);
            const anchorX = warp.x + centre.cx * warp.cos, anchorZ = warp.z - centre.cx * warp.sin;
            let anchorY: number | undefined;
            for (let offset = 0; offset <= 600 && anchorY === undefined; offset++) for (const sign of [-1, 1]) {
              const y = centre.cy + offset * sign;
              const distances = STREAMS.map((_, stream) => {
                const p = { cx: 0, cy: 0, sx: 0, sy: 0 };
                sampleStreamPath(model.table, stream * STREAM_VARIANTS, arc! / STREAM_PATH_STEP_M, p);
                return { stream, distance: Math.abs(p.cy - y) + .3 * Math.abs(p.cx - centre.cx) };
              }).sort((a, b) => a.distance - b.distance || a.stream - b.stream);
              if (distances[rank]?.stream === 2 && authority.gap(anchorX, y, anchorZ) > 14) { anchorY = y; break; }
            }
            expect(anchorY, 'The named chase witness has no lawful stream2 anchor').toBeDefined();
            if (anchorY === undefined) throw new Error('TRAFFIC_CHASE_WITNESS_ANCHOR_MISSING');
            witnessTraffic.setAnchor(anchorX, anchorY, anchorZ, 0, 270, arc!, centre.cx);
            witnessTraffic.update(time!, new Vector3(anchorX, anchorY, anchorZ));
            const car = witnessTraffic.carEvidence(id!);
            expect(car?.sourceStream).toBe(2); expect(car?.requested).toBe(true); expect(car?.admitted).toBe(true);
            if (!car?.prospectiveHullMatrix) throw new Error('TRAFFIC_CHASE_WITNESS_HULL_MISSING');
            const matrix = new Matrix4().fromArray(car.prospectiveHullMatrix);
            const hull = meshes[car.profileIndex]!.geometry.boundingBox!.clone().applyMatrix4(matrix);
            for (const sourceId of index.query(hull, 0))
              expect(boxes[sourceId]!.intersectsBox(hull), `Real coupled chase ${id} hits full source ${sourceId}`).toBe(false);
            const witnessCertificate = gpu(witnessTraffic).geometry.userData.trafficRouteCertificate as typeof certificate;
            const shift = witnessCertificate.chaseLateralShifts.find(s => s.sourceId === id)?.shiftM ?? 0;
            expect(shift, `Named chase ${id} has no constant repair`).not.toBe(0);
            const h = (channel: number) => hash01(id! ^ SEED, channel), phase = Math.fround(params.phase[id!]!);
            const appearance = Math.fround((Math.fround(h(0x21) * 2 - 1) + 1) * .5), row = Math.fround(h(0x43));
            sampleStreamFlow(model, { path: 2, index: id!, salt: model.carSalt, pulse: Math.floor(phase * STREAMS[2]![8]!),
              row, phase, appearanceSeed: appearance, hopShare: 0, allowForks: false }, flow);
            const base = { x: 0, y: 0, dxdv: 0, dydv: 0, xRate: 0, yRate: 0, arcM: 0, lap: 0, wrappedM: 0, hopWeight: 0, branchWeight: 0 };
            evaluateCanyonPose(model, flow, arc!, time!, phase, appearance, row, base);
            const unshifted = new Vector3(Math.fround(warp.x + base.x * warp.cos), Math.fround(base.y), Math.fround(warp.z - base.x * warp.sin));
            const control = matrix.clone().setPosition(unshifted), controlHull = meshes[car.profileIndex]!.geometry.boundingBox!.clone().applyMatrix4(control);
            const componentId = source.findIndex(b => b.id === 6574);
            expect(boxes[componentId]!.intersectsBox(controlHull), `Zero-shift control ${id} lost its full Box3 defect`).toBe(true);
            const radius = profileReach[car.profileIndex]! * car.physicalScale;
            const pointTube: TrafficRouteTube = { routeClass: 'coupled-chase-control', footprintKind: 'cpu-hull-cube', routeId: id!,
              sourceIds: [], nativeIds: [], arcStartM: arc!, arcEndM: arc!, minX: unshifted.x, maxX: unshifted.x,
              minY: unshifted.y, maxY: unshifted.y, minZ: unshifted.z, maxZ: unshifted.z, reachM: radius };
            expect(boxes[componentId]!.distanceToPoint(unshifted), 'Sphere control did not reproduce the Box3 proof defect').toBeGreaterThan(radius + 1);
            expect(trafficTubeCubeBlocker(obstacles, pointTube)).not.toBeNull();
            console.log(`COUPLED CHASE BOX3 car=${id} arc=${arc} time=${time} shift=${shift} clear=true`);
            chaseWitnesses++;
          } finally { witnessTraffic.dispose(); }
        }
        expect(chaseWitnesses).toBe(2);
        if (placement === 'sky') {
          const ringId = Array.from({ length: attrs.count }, (_, id) => id)
            .find(id => attrs.streamArcPhaseSeed[id * 4]! >= IMPOSTOR_PATHS.length);
          expect(ringId, 'The sky case has a real ring source').toBeDefined();
          if (ringId === undefined) throw new Error('TRAFFIC_RING_SOURCE_MISSING');
          const time = 1.3, ringPose = pose(attrs, ringId, time);
          const view = new PerspectiveCamera(62, 1280 / 720, 0.1, 14000);
          view.position.set(ringPose.x, ringPose.y, ringPose.z + 40);
          view.lookAt(new Vector3(ringPose.x, ringPose.y, ringPose.z));
          update(traffic, view, 0); update(traffic, view, time);
          const car = traffic.carEvidence(SOURCE_COUNT + ringId);
          expect(car, 'The ring has a real near hull row').not.toBeNull();
          if (car === null) throw new Error('TRAFFIC_RING_HULL_MISSING');
          const distance = new Vector3(...car.position).distanceTo(view.position);
          assertNearHullShare(distance, car.cpu?.hullShare ?? 0);
          expect(observesResolvedUpload(traffic, SOURCE_COUNT + ringId)).toBe(true);
          const ring = IMPOSTOR_RINGS[car.sourceStream - IMPOSTOR_PATHS.length]!;
          expect(car.sourceSignedSpeedMps).toBe(ring[2]! * attrs.flow[ringId * 4 + 1]!);
          expect(car.sourceOriginM).toBe(attrs.streamArcPhaseSeed[ringId * 4 + 1]! * (Math.PI * 2 * ring[0]!));
        }

        console.log(`FLIER ROUTE CERTIFICATE components=${source.length} requiredIntervals=${requiredIntervals} routeIDs=${required.size} freeCohorts=${freeCohorts.size} freeSources=${coveredFreeSources.size} nativeGroups=${nativeGroups.size} nativeBranches=${nativeBranches} orientationChecks=${orientationChecks} physicalLampBounds=${physicalLampBounds} canyonCars=${canyonCars} ringCars=${ringCars} tubes=${tubes} candidates=${pairs} excluded=${certificate.excludedPairCount} digest=${certificate.tubeDigest}`);
        console.log(`FLIER UNIFORMS declared=${budget.declared} reserved=${budget.reserved} total=${budget.total} minimum=256`);
      } finally { traffic.dispose(); }
    }
  }, 300000);

  it('keeps actual independent shader light coverage in every distance band', () => {
    const traffic = create(CPU_COUNT);
    try {
      const buffers = gpu(traffic);
      const evaluate = independentIntensity(buffers.material);
      const oldShader = buffers.material.clone();
      oldShader.vertexShader = oldShader.vertexShader.replace(/\*\s*tierPresence\s*\*\s*farBrightness/, '* tierPresence * farBrightness * handover');
      expect(oldShader.vertexShader, 'The old defect mutation was not applied').not.toBe(buffers.material.vertexShader);
      const oldEvaluate = independentIntensity(oldShader);
      expect(oldEvaluate(1100, 1, 0.35, 1, 1, true), 'The original takeover defect was not reproduced').toBeLessThan(evaluate(1100, 1, 0.35, 1, 1, true) * 0.1);
      oldShader.dispose();
      const distances = [25, 175, 750, 1000, 1080, 1100, 1200, 1250, 1300, 1450, 1600, 2500, 2900];
      for (const seed of [0.1, 0.35, 0.7]) {
        const full = evaluate(1600, 1, seed, 1, 1, true);
        expect(full, 'Shader has no active independent lamp').toBeGreaterThan(0);
        for (const distance of distances) {
          const expected = full * (1 - smooth(2500, 6500, distance));
          expect(evaluate(distance, 1, seed, 1, 1, true), `Independent lamp fades without replacement at ${distance} m`).toBeCloseTo(expected, 8);
          for (let frame = 0; frame <= 72; frame += 1) {
            const presence = frame / 72;
            expect(evaluate(distance, presence, seed, 1, 1, true), 'Shader tier light does not follow its continuous uploaded alpha').toBeCloseTo(expected * presence, 8);
          }
        }
      }
    } finally { traffic.dispose(); }
  });

  it('keeps native independent lamps resolved and continuous at every angle and camera speed', () => {
    const traffic = create(CPU_COUNT);
    const buffers = gpu(traffic);
    const view = new PerspectiveCamera(62, 1280 / 720, 0.1, 14000);
    const evaluate = independentIntensity(buffers.material);
    const from = buffers.geometry.getAttribute('aFromAlpha');
    update(traffic, view, 0);
    update(traffic, view, 1.3);
    const independentCases = CASES.filter((testCase) => testCase.direction !== 'head-on' && testCase.direction !== 'tail-away');
    let time = 1.4;
    let resolved = 0;
    const bands = new Map<string, number>();
    try {
      for (const testCase of independentCases) {
        const { forward, velocity } = basis(testCase);
        const start = startRelative(testCase, forward, velocity, CASE_FRAMES);
        let previous: { position: Vector3; relative: Vector3; brightness: number } | undefined;
        let olderBrightness: number | undefined;
        let previousCameraAngle = 0;
        const packed = buffers.attrs.appearance[0]!;
        const type = Math.floor(packed), scale = (packed - type) * 8;
        for (let frame = 0; frame < CASE_FRAMES; frame += 1) {
          const p = pose(buffers.attrs, 0, time);
          const position = new Vector3(p.x, p.y, p.z);
          const relative = start.clone().addScaledVector(velocity, frame * DT);
          view.position.copy(position).sub(relative);
          view.lookAt(view.position.clone().add(forward));
          update(traffic, view, time);
          const distance = position.distanceTo(view.position);
          expect(distance, 'Native independent case left its band').toBeGreaterThan(testCase.band.min);
          expect(distance, 'Native independent case left its band').toBeLessThanOrEqual(testCase.band.max);
          const presence = alpha(buffers.geometry, buffers.material, buffers.cpuCount, 0);
          expect(presence, 'Persistent native independent row lost its tier presence').toBeCloseTo(1, 5);
          const angle = 2 / (view.projectionMatrix.elements[5]! * 720);
          let brightness = 0;
          let extent = 0;
          for (const side of ['head', 'tail'] as const) {
            const lamp = projectTrafficLampKernel({ position: [p.x, p.y, p.z], direction: [p.dx, p.dy ?? 0, p.dz], bankRadians: 0, typeIndex: type, physicalScale: scale, side, clampPitch: false, facingLengthFloorM: 1, camera: { position: view.position.toArray() as [number, number, number], viewMatrix: view.matrixWorldInverse.elements, projectionMatrix: view.projectionMatrix.elements, pixelAngleBuffer: angle, pixelAngleCss: angle, bufferWidthPx: 1280, bufferHeightPx: 720, cssWidthPx: 1280, cssHeightPx: 720 } });
            if (lamp.inView && lamp.facingGain > 0) {
              brightness += evaluate(distance, presence, buffers.attrs.streamArcPhaseSeed[3]!, lamp.lampGain, lamp.facing, side === 'head');
              extent = Math.max(extent, 2 * Math.max(...lamp.filterHalfSizeCssPx));
            }
          }
          expect(extent, 'Native independent lamp is not resolved').toBeGreaterThanOrEqual(1);
          expect(brightness, 'Native independent lamp has no drawn light').toBeGreaterThan(0);
          if (previous) {
            expect(position.distanceTo(previous.position), 'Native independent car teleports').toBeLessThan(14);
            expect(relative.clone().sub(previous.relative).multiplyScalar(60).distanceTo(velocity), 'Native independent case did not use its camera movement').toBeLessThan(0.05);
            if (olderBrightness !== undefined) {
              const cameraAngle = Math.acos(Math.max(-1, Math.min(1, relative.clone().normalize().dot(previous.relative.clone().normalize()))));
              const facingDerivativeBound = 1.5 / (0.7 - 0.1) + 1.5 / (0.3 + 0.85);
              const angularAllowance = facingDerivativeBound * (cameraAngle + previousCameraAngle) * 1.15;
              const curvature = Math.abs(brightness - 2 * previous.brightness + olderBrightness);
              expect(Math.max(0, curvature - angularAllowance), `Native independent lamp flickers over three frames: ${testCase.band.name}/${testCase.direction}/e${testCase.elevation}/a${testCase.azimuth}/v${testCase.speed}/f${frame}/t${time}, light=[${olderBrightness},${previous.brightness},${brightness}], range=${distance}`).toBeLessThan(0.08);
              previousCameraAngle = cameraAngle;
            }
            olderBrightness = previous.brightness;
          }
          previous = { position, relative, brightness };
          resolved += 1;
          bands.set(testCase.band.name, (bands.get(testCase.band.name) ?? 0) + 1);
          time += DT;
        }
      }
      expect(resolved, 'Native independent matrix skipped frames').toBe(independentCases.length * CASE_FRAMES);
      expect(independentCases.length, 'Native independent matrix skipped movement, angles or speeds').toBe(2250);
      for (const band of BANDS) expect(bands.get(band.name), 'Missing native independent band coverage').toBe(3600);
      expect(Number.isFinite(from.getX(buffers.cpuCount)), 'The uploaded tier alpha is invalid').toBe(true);
      console.log(`NATIVE INDEPENDENT MATRIX: cases=${independentCases.length}, resolved=${resolved}, bands=${JSON.stringify(Object.fromEntries(bands))}`);
    } finally { traffic.dispose(); }
  }, 1200000);

  it('keeps light continuous at the collision field seams from the adversarial audit', () => {
    const traffic = create(2400);
    const buffers = gpu(traffic);
    const evaluate = independentIntensity(buffers.material);
    const view = new PerspectiveCamera(62, 1280 / 720, 0.1, 14000);
    update(traffic, view, 0);
    update(traffic, view, 1.3);
    const fixtures = [{ id: 1394, time: 18.616666666666667 }, { id: 13328, time: 29.7 }];
    let observations = 0;
    let resolvedTriples = 0;
    const failures: string[] = [];
    try {
      for (const fixture of fixtures) {
        const center = pose(buffers.attrs, fixture.id, fixture.time);
        const packed = buffers.attrs.appearance[fixture.id]!;
        const type = Math.floor(packed), scale = (packed - type) * 8;
        for (const band of BANDS) for (const elevation of ELEVATIONS) for (const azimuth of AZIMUTHS) {
          const { forward } = basis({ band, elevation, azimuth, direction: 'toward', speed: 40 });
          view.position.set(center.x, center.y, center.z).addScaledVector(forward, -band.distance);
          view.lookAt(center.x, center.y, center.z);
          view.updateMatrixWorld(true);
          const angle = 2 / (view.projectionMatrix.elements[5]! * 720);
          let resolved = true;
          const sides = { head: [] as number[], tail: [] as number[] };
          for (const offset of [-DT, 0, DT]) {
            const time = fixture.time + offset;
            const p = pose(buffers.attrs, fixture.id, time);
            update(traffic, view, time);
            const distance = view.position.distanceTo(new Vector3(p.x, p.y, p.z));
            let maxExtent = 0;
            for (const side of ['head', 'tail'] as const) {
              const lamp = projectTrafficLampKernel({ position: [p.x, p.y, p.z], direction: [p.dx, p.dy ?? 0, p.dz], bankRadians: 0, typeIndex: type, physicalScale: scale, side, clampPitch: false, facingLengthFloorM: 1, camera: { position: view.position.toArray() as [number, number, number], viewMatrix: view.matrixWorldInverse.elements, projectionMatrix: view.projectionMatrix.elements, pixelAngleBuffer: angle, pixelAngleCss: angle, bufferWidthPx: 1280, bufferHeightPx: 720, cssWidthPx: 1280, cssHeightPx: 720 } });
              const brightness = lamp.inView ? evaluate(distance, 1, buffers.attrs.streamArcPhaseSeed[fixture.id * 4 + 3]!, lamp.lampGain, lamp.facing, side === 'head') : 0;
              sides[side].push(brightness);
              if (brightness > 0) maxExtent = Math.max(maxExtent, Math.max(...lamp.filterHalfSizeCssPx) * 2);
              observations += 1;
            }
            resolved &&= maxExtent >= 1;
          }
          if (resolved) resolvedTriples += 1;
          for (const side of ['head', 'tail'] as const) {
            const lights = sides[side];
            const curvature = Math.abs(lights[2]! - 2 * lights[1]! + lights[0]!);
            if (curvature >= 0.08 && failures.length < 20) failures.push(`id${fixture.id}/t${fixture.time}/${band.name}/e${elevation}/a${azimuth}/${side}: light=[${lights.join(',')}], curvature=${curvature}`);
          }
        }
      }
      expect(observations, 'Collision seam observers were skipped').toBe(2 * 5 * 25 * 3 * 2);
      expect(observations, 'LAB-SEAM-POPULATION: lamp observations are present').toBeGreaterThan(0);
      expect(resolvedTriples, 'LAB-SEAM-REGIME: resolved triples are present').toBeGreaterThan(0);
      expect(resolvedTriples, 'Collision seam test did not resolve its cars').toBe(2 * 5 * 25);
      expect(failures, 'Collision clearance causes three-frame lamp flicker').toEqual([]);
    } finally { traffic.dispose(); }
  }, 1200000);

  it('covers every distance, movement, angle and speed, plus both complete tier fades', () => {
    const traffic = create(CPU_COUNT, 'sky');
    const coverage: Coverage = { cases: 0, resolved: 0, changes: 0, fadeFrames: 0, bands: new Map(), populations: new Map(), directions: new Map(), angles: new Set(), speeds: new Set() };
    const failures: string[] = [];
    try {
      const buffers = gpu(traffic);
      const independentBranch = buffers.material.vertexShader.split('float localID =')[1]!;
      expect(independentBranch, 'Independent cars still fade without a same-car replacement').not.toMatch(/\*\s*handover\b/);
      expect(independentBranch, 'A positive lamp cutoff can cut a tier fade early').not.toMatch(/vIntensity\s*<=\s*0\.[0-9]*[1-9][0-9]*/);
      const warmView = new PerspectiveCamera(62, 1280 / 720, 0.1, 14000);
      update(traffic, warmView, 0);
      update(traffic, warmView, 1.3);
      let time = 1.4;
      for (const testCase of CASES) {
        runCase(traffic, buffers, testCase, time, CASE_FRAMES, coverage, failures);
        time += CASE_FRAMES * DT;
      }
      for (const band of BANDS) for (const direction of DIRECTIONS) for (const speed of SPEEDS) {
        runCase(traffic, buffers, { band, direction, speed, elevation: 0, azimuth: 0 }, time, FADE_FRAMES, coverage, failures);
        time += FADE_FRAMES * DT;
      }
      console.log(`FLIER MATRIX: cases=${coverage.cases}, resolved=${coverage.resolved}, changes=${coverage.changes}, fadeFrames=${coverage.fadeFrames}, bands=${JSON.stringify(Object.fromEntries(coverage.bands))}, directions=${JSON.stringify(Object.fromEntries(coverage.directions))}`);
      expect(coverage.cases, 'Declared cases were skipped').toBe(CASES.length + BANDS.length * DIRECTIONS.length * SPEEDS.length);
      expect(coverage.resolved, 'Fewer than 30000 resolved frames').toBeGreaterThanOrEqual(30000);
      expect(coverage.changes, 'Fewer than 2000 real share changes').toBeGreaterThanOrEqual(2000);
      expect(coverage.fadeFrames, 'Both 72-frame tier fades were not sampled').toBeGreaterThanOrEqual(120 * 140);
      expect(coverage.angles.size, 'Missing open-city angles').toBe(25);
      expect(coverage.speeds.size, 'Missing cruise or boost speeds').toBe(3);
      for (const band of BANDS) expect(coverage.bands.get(band.name), `No resolved ${band.name} observations`).toBeGreaterThanOrEqual(1000);
      for (const band of BANDS) assertBandPopulation(band.name, coverage.populations.get(band.name) ?? new Set(), 1);
      // Each band also observes eight source identities through the real upload path.
      const populationView = new PerspectiveCamera(62, 1280 / 720, 0.1, 14000);
      update(traffic, populationView, time);
      for (const band of BANDS) {
        const population = new Set<number>();
        for (const id of [10, 11, 12, 13, 14, 15, 16, 17]) {
          const car = traffic.carEvidence(id)!;
          populationView.position.copy(new Vector3(...car.position)).add(new Vector3(0, 0, band.distance));
          populationView.lookAt(new Vector3(...car.position));
          update(traffic, populationView, time);
          const distance = new Vector3(...traffic.carEvidence(id)!.position).distanceTo(populationView.position);
          expect(distance, 'LAB-POPULATION-BAND: source remains in its band').toBeGreaterThan(band.min);
          expect(distance, 'LAB-POPULATION-BAND: source remains in its band').toBeLessThanOrEqual(band.max);
          if (observesResolvedUpload(traffic, id)) population.add(id);
        }
        assertBandPopulation(band.name, population, 8);
      }
      for (const direction of DIRECTIONS) expect(coverage.directions.get(direction), `No measured ${direction} observations`).toBeGreaterThanOrEqual(3000);
      expect(failures, 'Flier matrix defects').toEqual([]);
    } finally { traffic.dispose(); }
  }, 1200000);

  it('keeps the real High to Low to High fleet population continuous through every fade frame', () => {
    const traffic = create(2400);
    const view = new PerspectiveCamera(62, 1280 / 720, 0.1, 14000);
    view.position.set(0, 1500, 3000);
    view.lookAt(0, 1500, 0);
    const buffers = gpu(traffic);
    update(traffic, view, 0);
    update(traffic, view, 1.3);
    let previous = Number(buffers.material.uniforms.uTargetCount!.value);
    let fadeFrames = 0;
    const from = buffers.geometry.getAttribute('aFromAlpha');
    try {
      for (let frame = 0; frame < FADE_FRAMES; frame += 1) {
        if (frame === 8) tier(traffic, TRAFFIC_QUALITY_TIERS.low, 2400);
        if (frame === 96) tier(traffic, TRAFFIC_QUALITY_TIERS.high, 2400);
        update(traffic, view, 1.4 + frame * DT);
        let population = 0;
        let lastPositive = -1;
        const k = Number(buffers.material.uniforms.uFadeK!.value);
        const target = Number(buffers.material.uniforms.uTargetCount!.value);
        for (let id = 0; id < buffers.attrs.count; id += 1) {
          const a = from.getX(buffers.cpuCount + id) * (1 - k) + (id < target ? 1 : 0) * k;
          if (a > 0) lastPositive = id;
          population += a;
        }
        expect(buffers.geometry.instanceCount, 'The real fleet cut a positive alpha row').toBeGreaterThan(buffers.cpuCount + lastPositive);
        expect(Math.abs(population - previous), 'The real fleet lost population in one frame').toBeLessThanOrEqual(251);
        if (k > 0 && k < 1) fadeFrames += 1;
        previous = population;
      }
      expect(fadeFrames, 'The full fleet fade audit did not cover both complete fades').toBeGreaterThanOrEqual(140);
      expect(previous, 'High did not recover its full distance layer').toBeCloseTo(buffers.attrs.count, 3);
    } finally { traffic.dispose(); }
  });

  it('keeps every source hull and independent lamp outside authoritative boxes over sixty seconds', () => {
    const traffic = create(2400);
    const view = new PerspectiveCamera(62, 1280 / 720, 0.1, 14000);
    const boxes = deriveBlockBoxes(SEED).map((box) => new Box3(new Vector3(box.minX, box.minY, box.minZ), new Vector3(box.maxX, box.maxY, box.maxZ)));
    const buffers = gpu(traffic);
    const meshes = traffic.objects.filter((object): object is InstancedMesh => object instanceof InstancedMesh);
    for (const mesh of meshes) mesh.geometry.computeBoundingBox();
    const track = { cutFade: 0, v: 0, lateral: 0, x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0 };
    let hulls = 0;
    let independentHulls = 0;
    let lamps = 0;
    let movementSteps = 0;
    let nearBoxSamples = 0;
    const violations: string[] = [];
    const collisionIndex = createTrafficFullBoxIndex(boxes);
    const record = (label: string, bounds: Box3): void => {
      for (const id of collisionIndex.query(bounds)) {
        const box = boxes[id]!;
        if (bounds.max.x > box.min.x - 30 && bounds.min.x < box.max.x + 30 && bounds.max.z > box.min.z - 30 && bounds.min.z < box.max.z + 30) nearBoxSamples += 1;
        if (bounds.intersectsBox(box) && violations.length < 20) violations.push(`${label}/box${id}`);
      }
    };
    const scratchHullBox = new Box3(), scratchHullMatrix = new Matrix4();
    const scratchLampBox = new Box3();
    const hullBox = (car: TrafficCarEvidence): Box3 => scratchHullBox.copy(meshes[car.profileIndex]!.geometry.boundingBox!).applyMatrix4(scratchHullMatrix.fromArray(car.prospectiveHullMatrix!));
    const independentLampBounds = (p: ImpostorPose, packed: number, side: 'front' | 'rear'): Box3 => {
      const type = Math.floor(packed), scale = (packed - type) * 8;
      const profile = TRAFFIC_APPEARANCE_PROFILES[type]![side];
      const dy = p.dy ?? 0;
      const fl = Math.hypot(p.dx, dy, p.dz) || 1;
      const fx = p.dx / fl, fy = dy / fl, fz = p.dz / fl;
      const rl = Math.hypot(fz, -fx) || 1;
      const rx = fz / rl, rz = -fx / rl;
      const ux = fy * rz, uy = fz * rx - fx * rz, uz = -fy * rx;
      const ul = Math.hypot(ux, uy, uz) || 1;
      const unx = ux / ul, uny = uy / ul, unz = uz / ul;
      const zScale = profile.zM * scale, yScale = profile.yM * scale;
      const cx = p.x + fx * zScale + unx * yScale;
      const cy = p.y + fy * zScale + uny * yScale;
      const cz = p.z + fz * zScale + unz * yScale;
      const halfWidth = ((profile.kind === 'pair' ? profile.centreXM : 0) + profile.widthM / 2) * scale;
      const halfHeight = profile.heightM / 2 * scale;
      const ex = Math.abs(rx) * halfWidth + Math.abs(unx) * halfHeight + Math.abs(fx) * 0.05;
      const ey = Math.abs(uny) * halfHeight + Math.abs(fy) * 0.05;
      const ez = Math.abs(rz) * halfWidth + Math.abs(unz) * halfHeight + Math.abs(fz) * 0.05;
      scratchLampBox.min.set(cx - ex, cy - ey, cz - ez);
      scratchLampBox.max.set(cx + ex, cy + ey, cz + ez);
      return scratchLampBox;
    };
    try {
      for (const scenario of ['tour40', 'tour260', 'free'] as const) {
        for (let second = 0; second <= 60; second += 1) {
          const speed = scenario === 'tour40' ? 40 : 260;
          if (scenario === 'free') Object.assign(track, { x: 250, y: 480, z: 120, yaw: 0, v: 0, lateral: 250 });
          else autopilotTrackPose(second * speed, track);
          traffic.setAnchor(track.x, track.y, track.z, track.yaw, speed, track.v, track.lateral);
          view.position.set(track.x, track.y + 20, track.z - 60);
          view.lookAt(track.x, track.y, track.z + 100);
          update(traffic, view, second);
          const previousPositions: Vector3[] = [];
          const cpuSlots = meshes.map(() => new Set<number>());
          for (let id = 0; id < 2400; id += 1) {
            const car = traffic.carEvidence(id);
            if (car?.prospectiveHullMatrix === null || car?.prospectiveHullMatrix === undefined) expect(car?.prospectiveHullMatrix, `Missing source pose ${scenario}/${id}`).not.toBeNull();
            if (!car?.prospectiveHullMatrix) continue;
            hulls += 1;
            if (car.hullSlot >= 0) cpuSlots[car.profileIndex]!.add(car.hullSlot);
            record(`cpu/${scenario}/t${second}/id${id}`, hullBox(car));
            if (second % 20 === 0) previousPositions[id] = new Vector3(...car.position);
          }
          for (const [profile, mesh] of meshes.entries()) {
            const matrix = new Matrix4(), fade = mesh.geometry.getAttribute('aFade');
            for (let slot = 0; slot < mesh.count; slot += 1) {
              if (cpuSlots[profile]!.has(slot)) continue;
              if (!(fade.getX(slot) > 0)) expect(fade.getX(slot), 'The independent hull has a positive uploaded fade').toBeGreaterThan(0);
              mesh.getMatrixAt(slot, matrix);
              record(`independent-hull/${scenario}/t${second}/profile${profile}/slot${slot}`,
                scratchHullBox.copy(mesh.geometry.boundingBox!).applyMatrix4(matrix));
              independentHulls += 1;
            }
          }
          if (second % 20 === 0) {
            update(traffic, view, second + DT);
            for (let id = 0; id < 2400; id += 1) {
              const car = traffic.carEvidence(id)!;
              if (!previousPositions[id]) continue;
              if (!(new Vector3(...car.position).distanceTo(previousPositions[id]!) < 14)) expect(new Vector3(...car.position).distanceTo(previousPositions[id]!), `Collision avoidance teleports ${scenario}/${id}`).toBeLessThan(14);
              movementSteps += 1;
            }
          }
        }
      }
      for (let second = 0; second <= 60; second += 1) for (let id = 0; id < buffers.attrs.count; id += 1) {
        const p = pose(buffers.attrs, id, second);
        for (const side of ['front', 'rear'] as const) {
          record(`independent/t${second}/id${id}/${side}`, independentLampBounds(p, buffers.attrs.appearance[id]!, side));
          lamps += 1;
        }
        if (second % 20 === 0) {
          const next = pose(buffers.attrs, id, second + DT);
          if (!(Math.hypot(next.x - p.x, next.y - p.y, next.z - p.z) < 14)) expect(Math.hypot(next.x - p.x, next.y - p.y, next.z - p.z), `Independent collision avoidance teleports ${id}`).toBeLessThan(14);
          movementSteps += 1;
        }
      }
      console.log(`FLIER COLLISION: hulls=${hulls}, independentHulls=${independentHulls}, lamps=${lamps}, boundedSteps=${movementSteps}, nearBoxes=${nearBoxSamples}`);
      expect(hulls, 'Not all fleet source hulls were checked').toBe(3 * 61 * 2400);
      expect(independentHulls, 'The collision audit observes real independent near hulls').toBeGreaterThan(0);
      expect(lamps, 'Not all uploaded independent lamps were checked').toBe(61 * buffers.attrs.count * 2);
      expect(movementSteps, 'Collision avoidance movement was not checked').toBeGreaterThan(90000);
      expect(nearBoxSamples, 'No traffic volume reached the authoritative city').toBeGreaterThan(10000);
      expect(violations, 'Source hulls or independent lamps enter authoritative collision boxes').toEqual([]);
    } finally { traffic.dispose(); }
  }, 1200000);

  it('asserts whole-volume S2 grid presence gates with literal per-band per-region population floors', () => {
    const traffic = createSkyriverTraffic({ seed: SEED, quality: { ...TRAFFIC_QUALITY_TIERS.high, carCount: 64, thrusterBudget: 64 }, maxCarCount: 64, maxThrusterBudget: 64, maxImpostors: TRAFFIC_QUALITY_TIERS.high.impostors, impostorPlacement: 'city', cityWebCount: TRAFFIC_WEB_SOURCE_COUNT });
    try {
      const result = auditOpenCityTrafficVolume(traffic, SEED);
      const reportPath = process.env.T4_TRAFFIC_REPORT_PATH;
      if (reportPath) {
        fs.mkdirSync(path.dirname(reportPath), { recursive: true });
        fs.writeFileSync(reportPath, formatTrafficVolumeReport(result), 'utf8');
      }
      console.log(`S2 EXTENSION: cases=${result.extensionCases}, attempted=${result.extensionAttemptedFrames}, resolved=${result.extensionResolvedFrames}, changes=${result.extensionChangeFrames}, fadeFrames=${result.extensionFadeFrames}, traces=${result.tierTraces}, tierChanges=${result.tierChanges}, fixedUpdates=${result.fixedUpdates}`);
      const fixedPopulation = result.fixedCameraObservations.reduce((sum, row) => sum + row.sourceIds.length, 0);
      expect(fixedPopulation, 'LAB-VOLUME-POPULATION: fixed submitted population is present').toBeGreaterThan(0);
      expect(result.worldSourceCount, 'LAB-WORLD-POPULATION: permanent uploaded world sources are present').toBeGreaterThanOrEqual(1);
      expect(result.worldSourceCount, 'Production world cohort matches the actual uploaded prefix').toBe(TRAFFIC_WEB_SOURCE_COUNT);
      expect(result.extensionResolvedFrames, 'LAB-EXTENSION-POPULATION: real handover frames are present').toBeGreaterThan(0);
      expect(result.cameraViolations, 'Fixed S2 cameras must stay in free space').toEqual([]);
      expect(result.fixedCameraObservations.length, 'Each region must observe all three settled tiers').toBe(54);
      for (const row of result.fixedCameraObservations) {
        expect(row.sourceIds.length, `${row.region}/${row.tier}: fixed view has no resolved submitted source within3km`).toBeGreaterThanOrEqual(1);
        expect(row.fadeK, `${row.region}/${row.tier}: tier did not settle`).toBe(1);
        expect(row.targetCount, `${row.region}/${row.tier}: actual tier population differs`).toBe(row.expectedTargetCount);
        expect(row.worldSourceIds.length, `${row.region}/${row.tier}: submitted world sources are present`).toBeGreaterThanOrEqual(1);
        expect(row.depthVisibleWorldSourceIds.length, `${row.region}/${row.tier}: LAB-DEPTH-POPULATION: world lamps have a clear owner-box ray`).toBeGreaterThanOrEqual(1);
      }
      expect(result.bandObservations.length, 'Each region must have five independent band records').toBe(90);
      for (const row of result.bandObservations) {
        expect(row.sourceIds.length, `${row.region}/${row.band}: observed identity floor`).toBeGreaterThanOrEqual(8);
        expect(row.directions.length, `${row.region}/${row.band}: movement directions`).toBe(8);
        expect(row.angles.length, `${row.region}/${row.band}: elevation and azimuth pairs`).toBe(25);
        expect(row.speeds.length, `${row.region}/${row.band}: camera speeds`).toBe(3);
        expect(row.cases, `${row.region}/${row.band}: full Cartesian cases and tier trace`).toBe(601);
        expect(row.resolvedFrames, `${row.region}/${row.band}: every actual handover frame resolves`).toBe(4976);
        expect(row.tierTraces, `${row.region}/${row.band}: complete High to Low to High trace`).toBe(1);
      }
      expect(result.extensionCases, 'Actual extension case count').toBe(54090);
      expect(result.extensionAttemptedFrames, 'Actual extension frame count').toBe(447840);
      expect(result.extensionResolvedFrames, 'Every attempted extension frame resolves').toBe(447840);
      expect(result.extensionFadeFrames, 'Both real tier fades were observed').toBeGreaterThanOrEqual(90 * 140);
      expect(result.tierChanges, 'Both tier changes ran in each trace').toBe(180);
      expect(result.failureCount, 'Submitted traffic and continuity failure count').toBe(0);
      expect(result.failures, 'Submitted traffic or continuity failures').toEqual([]);
    } finally { traffic.dispose(); }
  }, 3600000);

  it('rejects whole-volume S2 coverage mutations when presence or identity is severed', () => {
    const traffic = createSkyriverTraffic({ seed: SEED, quality: { ...TRAFFIC_QUALITY_TIERS.high, carCount: 64, thrusterBudget: 64 }, maxCarCount: 64, maxThrusterBudget: 64, maxImpostors: TRAFFIC_QUALITY_TIERS.high.impostors, impostorPlacement: 'city', cityWebCount: TRAFFIC_WEB_SOURCE_COUNT });
    const buffers = extractGpuBuffers(traffic, SEED);
    const view = new PerspectiveCamera(62, 1280 / 720, 0.1, 14000);
    const time = 1.4;
    const sourceId = buffers.cpuCount;
    try {
      updateVolumeView(traffic, view, 0);
      updateVolumeView(traffic, view, 1.3);
      const place = (distance: number): void => {
        const p = independentSourcePose(buffers, 0, time);
        view.position.set(p.x, p.y, p.z + distance);
        view.lookAt(p.x, p.y, p.z);
        updateVolumeView(traffic, view, time);
      };
      const gate = (): number => assertRegionBandRuntimeGate(traffic, view, sourceId, time, buffers).extent;
      const prove = (name: string, inject: () => () => void, message: string): void => {
        expect(gate(), `LAB-MUTATION-CONTROL: ${name} healthy source resolves`).toBeGreaterThanOrEqual(1);
        const restore = inject();
        try { expect(gate, `LAB-MUTATION-RED: ${name}`).toThrow(message); }
        finally { restore(); }
        expect(gate(), `LAB-MUTATION-RESTORE: ${name} healthy source resolves`).toBeGreaterThanOrEqual(1);
        console.log(`LAB MUTATION ${name}: healthy=GREEN injected=RED restored=GREEN`);
      };
      place(33);
      prove('volume/sever-near-source-identity', () => {
        const row = buffers.geometry.getAttribute('aTwinState'); const original = row.getW(sourceId);
        row.setW(sourceId, -1); return () => row.setW(sourceId, original);
      }, 'LAB-SOURCE-IDENTITY');
      prove('volume/remove-hull-prefix', () => {
        const car = traffic.carEvidence(sourceId)!;
        const mesh = traffic.objects.find(object => object.name === car.hullMeshName) as InstancedMesh;
        const count = mesh.count; mesh.count = car.hullSlot; return () => { mesh.count = count; };
      }, 'LAB-HULL-ALLOCATION');
      prove('volume/zero-hull-matrix-axes', () => {
        const car = traffic.carEvidence(sourceId)!;
        const mesh = traffic.objects.find(object => object.name === car.hullMeshName) as InstancedMesh;
        const original = new Matrix4(); mesh.getMatrixAt(car.hullSlot, original);
        const broken = original.clone();
        for (const axis of [0, 1, 2, 4, 5, 6, 8, 9, 10]) broken.elements[axis] = 0;
        mesh.setMatrixAt(car.hullSlot, broken); return () => mesh.setMatrixAt(car.hullSlot, original);
      }, 'LAB-HULL-OWNER');
      place(2650);
      prove('volume/sever-native-source-identity', () => {
        const flow = buffers.geometry.getAttribute('aFlow'); const original = flow.getX(sourceId);
        flow.setX(sourceId, -1); return () => flow.setX(sourceId, original);
      }, 'LAB-SOURCE-IDENTITY');
      prove('volume/zero-native-material-presence', () => {
        const target = buffers.material.uniforms.uTargetCount!.value, k = buffers.material.uniforms.uFadeK!.value;
        buffers.material.uniforms.uTargetCount!.value = 0; buffers.material.uniforms.uFadeK!.value = 1;
        return () => { buffers.material.uniforms.uTargetCount!.value = target; buffers.material.uniforms.uFadeK!.value = k; };
      }, 'LAB-VISIBLE-PRESENCE');
      prove('volume/remove-independent-draw-prefix', () => {
        const count = buffers.geometry.instanceCount; buffers.geometry.instanceCount = sourceId;
        return () => { buffers.geometry.instanceCount = count; };
      }, 'LAB-DRAW-PREFIX');
      const populationGate = (): number => readGpuPopulation(buffers.geometry, buffers.material,
        buffers.cpuCount, buffers.attrs.count).population;
      const from = buffers.geometry.getAttribute('aFromAlpha');
      let invalidFadeControls = 0;
      for (const local of [0, TRAFFIC_WEB_SOURCE_COUNT - 1, buffers.attrs.count - 1]) {
        expect(populationGate(), 'Full fade input audit healthy population floor').toBeGreaterThanOrEqual(86000);
        const row = buffers.cpuCount + local, original = from.getX(row);
        from.setX(row, NaN);
        try { expect(populationGate, 'Full fade input audit rejects an invalid first or last cohort row').toThrow('LAB-UPLOAD-CONTRACT'); }
        finally { from.setX(row, original); }
        expect(populationGate(), 'Full fade input audit restored population floor').toBeGreaterThanOrEqual(86000);
        invalidFadeControls += 1;
      }
      expect(invalidFadeControls, 'Full fade input audit has three real buffer mutations').toBe(3);
    } finally { traffic.dispose(); }
  });
});


describe('ambient world traffic tracking matrix', () => {
  it('keeps seeded uploaded poses independent of player anchors and camera headings', () => {
    const options = { seed: SEED, quality: { ...TRAFFIC_QUALITY_TIERS.high, carCount: 64, thrusterBudget: 64 },
      maxCarCount: 64, maxThrusterBudget: 64, maxImpostors: TRAFFIC_QUALITY_TIERS.high.impostors,
      impostorPlacement: 'city' as const, cityWebCount: TRAFFIC_WEB_SOURCE_COUNT };
    const baseline = createSkyriverTraffic(options);
    const counterfactual = createSkyriverTraffic(options);
    try {
      const result = auditAmbientTraffic(baseline, counterfactual);
      const reportPath = process.env.T4_AMBIENT_REPORT_PATH;
      if (reportPath) {
        fs.mkdirSync(path.dirname(reportPath), { recursive: true });
        fs.writeFileSync(reportPath, JSON.stringify(result, null, 2));
        const escape = (value: string): string => value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
        const summary = { frames: result.frames.length, cpuRows: result.comparedCpuRows,
          worldNearRows: result.comparedWorldNearRows, nativeRows: result.comparedNativeRows,
          movedSources: result.movedSources, minNearPoseSectorCount: result.minNearPoseSectorCount,
          worldCount: result.minWorldCount, nearEntries: result.nearEntries, nearEntrySectors: result.nearEntrySectors, branchNearEntrySectors: result.branchNearEntrySectors, failures: result.failures.length };
        fs.writeFileSync(reportPath.replace(/\.json$/, '.html'), `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Ambient traffic proof</title><style>body{font:16px system-ui;background:#101623;color:#e7edf8;max-width:1100px;margin:40px auto;padding:20px}pre{white-space:pre-wrap;overflow-wrap:anywhere}.table{max-width:100%;overflow-x:auto}table{border-collapse:collapse}td,th{padding:9px;border:1px solid #53617a}a{color:#9bcaff}</style><h1>Ambient traffic proof</h1><p>This probe uses two real traffic runtimes at the same source time. Player anchors and view headings differ. Camera positions agree. Near pose counts include rows rejected by the view. Submitted counts remain separate. All near rows take part in each comparison. First and last frames retain all rows. Other frames retain every entry and eight fixed CPU witnesses. This proof does not measure depth-visible pixels.</p><pre>${escape(JSON.stringify(summary, null, 2))}</pre><div class="table"><table><tr><th>Time</th><th>CPU rows</th><th>World near rows</th><th>Position delta m</th><th>Heading delta</th><th>Changed origins</th><th>Baseline near sectors</th><th>Baseline submitted sectors</th></tr>${result.frames.map(frame => `<tr><td>${frame.baseline.time}</td><td>${frame.comparison.cpuRows}</td><td>${frame.comparison.worldNearRows}</td><td>${frame.comparison.maxPositionDeltaM}</td><td>${frame.comparison.maxHeadingDelta}</td><td>${frame.comparison.changedOrigins}</td><td>${escape(JSON.stringify(frame.baseline.nearPoseSectors))}</td><td>${escape(JSON.stringify(frame.baseline.frustumSubmittedSectors))}</td></tr>`).join('')}</table></div><h2>Failures</h2><pre>${escape(result.failures.join('\n') || 'None')}</pre><p><a href="${escape(path.basename(reportPath))}">Exact row data</a></p></html>`);
      }
      expect(result.frames.length, 'Ambient real same-time frame pairs').toBeGreaterThanOrEqual(480);
      expect(result.comparedCpuRows, 'Ambient uploaded CPU identity floor').toBeGreaterThanOrEqual(30720);
      expect(result.comparedWorldNearRows, 'Ambient actual near world pose floor').toBeGreaterThanOrEqual(3840);
      expect(result.comparedNativeRows, 'Ambient uploaded native identity floor').toBeGreaterThanOrEqual(3840);
      expect(result.minWorldCount, 'Ambient permanent uploaded world population floor').toBeGreaterThanOrEqual(86000);
      expect(result.nearEntries, 'Ambient actual near pose entry population floor').toBeGreaterThanOrEqual(8);
      for (const sector of ['front', 'back', 'left', 'right'] as const) {
        expect(result.nearEntrySectors[sector], `Ambient actual ${sector} near pose entry floor`).toBeGreaterThanOrEqual(1);
      }
      for (const [branch, entries] of result.branchNearEntrySectors.entries()) {
        for (const sector of ['front', 'back', 'left', 'right'] as const) {
          expect(entries[sector], `Ambient branch${branch} actual ${sector} consecutive entry floor`).toBeGreaterThanOrEqual(1);
        }
      }
      expect(result.movedSources, 'Ambient sources move on real paths').toBeGreaterThanOrEqual(1);
      expect(result.minNearPoseSectorCount, 'Ambient front back and side near pose floor in every frame').toBeGreaterThanOrEqual(1);
      expect(result.failures, 'Ambient player and camera pose invariance').toEqual([]);
      const last = result.frames.at(-1)!;
      const buffers = extractGpuBuffers(counterfactual, SEED);
      const view = new PerspectiveCamera(62, 1280 / 720, 0.1, 14000);
      view.position.fromArray(last.counterfactual.camera);
      const yaw = last.counterfactual.cameraYawTurns * Math.PI * 2;
      view.lookAt(view.position.x + Math.sin(yaw), view.position.y, view.position.z + Math.cos(yaw));
      view.updateMatrixWorld(true);
      const gate = (): void => assertAmbientFrames(last.baseline, observeAmbientFrame(counterfactual, buffers, view,
        last.counterfactual.time, last.counterfactual.anchor, last.counterfactual.cameraYawTurns));
      gate();
      const poses = buffers.geometry.getAttribute('aTwinPose');
      const original = Array.from(poses.array.slice(0, 16));
      // Inject a real uploaded pose that follows the player. Keep the real identity and shares.
      poses.array[12] = last.counterfactual.anchor.position[0] + 38;
      poses.array[13] = last.counterfactual.anchor.position[1] + 8;
      poses.array[14] = last.counterfactual.anchor.position[2] + 60;
      poses.array[8] = Math.sin(last.counterfactual.anchor.yawTurns * Math.PI * 2);
      poses.array[9] = 0;
      poses.array[10] = Math.cos(last.counterfactual.anchor.yawTurns * Math.PI * 2);
      try { expect(gate, 'Ambient real tracking mutation is red').toThrow('AMBIENT-TRACKING'); }
      finally { for (let i = 0; i < 16; i += 1) poses.array[i] = original[i]!; }
      gate();
      console.log(`AMBIENT MATRIX: frames=${result.frames.length} cpuRows=${result.comparedCpuRows} worldNearRows=${result.comparedWorldNearRows} nativeRows=${result.comparedNativeRows} sectorFloor=${result.minNearPoseSectorCount} branchEntrySectors=${JSON.stringify(result.branchNearEntrySectors)} nearEntries=${result.nearEntries} entrySectors=${JSON.stringify(result.nearEntrySectors)} mutation=GREEN/RED/GREEN`);
    } finally { baseline.dispose(); counterfactual.dispose(); }
  }, 300000);
});


describe('fixed off-corridor source regression', () => {
  it('keeps nonempty off-corridor source membership fixed across camera positions and headings', () => {
    const options = { seed: SEED, quality: { ...TRAFFIC_QUALITY_TIERS.high, carCount: 64, thrusterBudget: 64 },
      maxCarCount: 64, maxThrusterBudget: 64, maxImpostors: 20000,
      impostorPlacement: 'city' as const, cityWebCount: 86000 };
    const traffic = createSkyriverTraffic(options);
    const view = new PerspectiveCamera(62, 1280 / 720, 0.1, 14000);
    const region = new Vector3(-7000, 3600, 7000);
    const time = 1.3;
    try {
      const buffers = gpu(traffic);
      const observe = (): { id: number; source: number[]; position: number[] }[] => {
        const members: { id: number; source: number[]; position: number[] }[] = [];
        const count = Math.min(buffers.attrs.count, buffers.geometry.instanceCount - buffers.cpuCount);
        for (let id = 0; id < count; id += 1) {
          if (alpha(buffers.geometry, buffers.material, buffers.cpuCount, id) <= 0) continue;
          const position = pose(buffers.attrs, id, time);
          if (new Vector3(position.x, position.y, position.z).distanceTo(region) > 1800) continue;
          const source = [...buffers.attrs.streamArcPhaseSeed.slice(id * 4, id * 4 + 4),
            ...buffers.attrs.flow.slice(id * 4, id * 4 + 4), ...buffers.attrs.route.slice(id * 4, id * 4 + 4)];
          members.push({ id: buffers.cpuCount + id, source, position: [position.x, position.y, position.z] });
        }
        return members;
      };
      traffic.setAnchor(-7300, 4300, 6500, 0, 90, 2000, 0);
      view.position.set(-7300, 4300, 6500);
      view.lookAt(-7300, 4300, 7500);
      update(traffic, view, 0);
      update(traffic, view, time);
      const first = observe();
      expect(first.length, 'LAB-FIXED-REGION-POPULATION: submitted off-corridor source floor').toBeGreaterThanOrEqual(8);
      traffic.setAnchor(-6200, 4000, 7600, 0.75, 90, 6000, 0);
      view.position.set(-6200, 4000, 7600);
      view.lookAt(-7200, 4000, 7600);
      update(traffic, view, time);
      const second = observe();
      expect(second.length, 'LAB-FIXED-REGION-POPULATION: changed-view submitted source floor').toBeGreaterThanOrEqual(8);
      expect(second, 'LAB-FIXED-REGION-MEMBERSHIP: same-time source records and world poses stay fixed').toEqual(first);
    } finally { traffic.dispose(); }
  }, 300000);
});

import { auditOffCorridorFlow, uploadedWebPosition, assertOffCorridorIdentity, assertOffCorridorVelocityPair, assertOffCorridorOneSecond,
  assertOffCorridorSameCar, readOffCorridorFlowRow, type OffCorridorFlowFrame } from './support/offCorridorTrafficFlow';

describe('off-corridor world flow', () => {
  const factory = (): Traffic => { return createSkyriverTraffic({ seed: SEED,
    quality: { ...TRAFFIC_QUALITY_TIERS.high, carCount: 64, thrusterBudget: 64 },
    maxCarCount: 64, maxThrusterBudget: 64, maxImpostors: 20000,
    impostorPlacement: 'city', cityWebCount: 86000 }); };

  it('keeps natural world speed through nine independent moving-flight traces', () => {
    const traces = auditOffCorridorFlow(factory);
    expect(traces.length, 'FLOW-TRACE-POPULATION: three regions and three speeds execute').toBe(9);
    expect(traces.reduce((sum, trace) => sum + trace.frames, 0), 'FLOW-FRAME-POPULATION: actual added consecutive frames').toBe(4320);
    for (const trace of traces) {
      const label = `${trace.region}/v${trace.cameraSpeed}`;
      expect(trace.witnessIds.length, `${label}: FLOW-ID-POPULATION fixed initial on-screen sources`).toBeGreaterThanOrEqual(8);
      expect(trace.frames, `${label}: FLOW-FRAME-POPULATION consecutive60Hz observations`).toBe(480);
      expect(trace.minimumPresent, `${label}: FLOW-RENDER-POPULATION current submitted world sources in every frame`).toBeGreaterThanOrEqual(8);
      expect(trace.presenceFrames, `${label}: FLOW-RENDER-FRAMES every frame observes live presence`).toBe(480);
      expect(trace.nativeObservations, `${label}: FLOW-NATIVE-POPULATION fixed source observations`).toBeGreaterThanOrEqual(3840);
      expect(trace.velocityPairs, `${label}: FLOW-VELOCITY-POPULATION consecutive identity pairs`).toBeGreaterThanOrEqual(3832);
      expect(trace.oneSecondPairs, `${label}: FLOW-SECOND-POPULATION one-second identity pairs`).toBeGreaterThanOrEqual(3360);
      expect(trace.hullObservations, `${label}: FLOW-HULL-POPULATION actual allocated hulls`).toBeGreaterThanOrEqual(8);
      expect(trace.twinObservations, `${label}: FLOW-TWIN-POPULATION actual near-pose rows`).toBeGreaterThanOrEqual(8);
    }
    const failures = traces.flatMap(trace => trace.failures.map(failure => `${trace.region}/v${trace.cameraSpeed}: ${failure}`));
    expect(failures, failures.join('\n')).toEqual([]);
    expect(traces.reduce((sum, trace) => sum + trace.failureCount, 0), 'Every source obeys the literal20..400m/s product band and same-car pose rules').toBe(0);
  }, 300000);

  it('rejects parked slowed stepped pinned and missing actual source mutations', () => {
    const traffic = factory();
    const buffers = extractGpuBuffers(traffic, SEED);
    const view = new PerspectiveCamera(62, 1280 / 720, .1, 14000);
    // The first web native row is fixed by cohort order. It is not selected by observed speed.
    const id = buffers.cpuCount;
    const ids = [id];
    const startTime = 20;
    const place = (time: number): void => {
      const source = uploadedWebPosition(buffers, id - buffers.cpuCount, time);
      view.position.set(source.x, source.y, source.z + 33);
      view.lookAt(source.x, source.y, source.z);
      updateVolumeView(traffic, view, time);
    };
    const capture = (time: number): OffCorridorFlowFrame => ({ time, rows: [readOffCorridorFlowRow(traffic, buffers, id)] });
    let mutations = 0;
    try {
      place(0); place(1.3); place(startTime);
      const before = capture(startTime);
      expect(before.rows.length, 'FLOW-MUTATION-POPULATION actual native identity').toBeGreaterThanOrEqual(1);
      expect(before.rows.filter(row => row.hullPosition).length, 'FLOW-MUTATION-HULL-POPULATION real allocated hull').toBeGreaterThanOrEqual(1);
      expect(before.rows.filter(row => row.twinPosition).length, 'FLOW-MUTATION-TWIN-POPULATION real uploaded twin').toBeGreaterThanOrEqual(1);
      const nextTime = startTime + 1 / 60;
      const gate = (): void => {
        const current = capture(nextTime);
        assertOffCorridorIdentity(current, ids);
        assertOffCorridorSameCar(current.rows[0]!);
        assertOffCorridorVelocityPair(before, current, ids);
      };
      const prove = (name: string, inject: () => () => void, message: string): void => {
        place(nextTime); gate();
        const restore = inject();
        try { expect(gate, `FLOW-MUTATION-RED ${name}`).toThrow(message); }
        finally { restore(); place(nextTime); }
        gate(); mutations += 1;
        console.log(`FLOW MUTATION ${name}: healthy=GREEN injected=RED restored=GREEN`);
      };
      prove('parked-native-clock', () => { place(startTime); return () => {}; }, 'FLOW-STEP');
      prove('clock0.1', () => { place(startTime + 1 / 600); return () => {}; }, 'FLOW-SPEED');
      prove('clock-step0.25', () => { place(Math.floor(nextTime * 4) / 4); return () => {}; }, 'FLOW-STEP');
      prove('pinned-hull', () => {
        const owner = traffic.carEvidence(id)!;
        const mesh = traffic.objects.find(object => object.name === owner.hullMeshName);
        if (!(mesh instanceof InstancedMesh)) throw Error('FLOW-MUTATION-HULL-REQUIRED');
        const original = new Matrix4(); mesh.getMatrixAt(owner.hullSlot, original);
        const pinned = original.clone().setPosition(...before.rows[0]!.hullPosition!);
        mesh.setMatrixAt(owner.hullSlot, pinned);
        return () => mesh.setMatrixAt(owner.hullSlot, original);
      }, 'FLOW-OWNER');
      prove('pinned-twin', () => {
        const pose = buffers.geometry.getAttribute('aTwinPose');
        const offset = id * 16 + 12;
        const original = Array.from(pose.array.slice(offset, offset + 3));
        pose.array.set(before.rows[0]!.twinPosition!, offset);
        return () => pose.array.set(original, offset);
      }, 'FLOW-OWNER');
      prove('missing-fixed-id', () => {
        const count = buffers.geometry.instanceCount;
        buffers.geometry.instanceCount = id;
        return () => { buffers.geometry.instanceCount = count; };
      }, 'FLOW-IDENTITY');
      place(startTime + 1);
      const oneSecond = capture(startTime + 1);
      assertOffCorridorOneSecond(before, oneSecond, ids);
      expect(mutations, 'FLOW-MUTATION-POPULATION all six actual fault controls ran').toBe(6);
    } finally { traffic.dispose(); }
  }, 300000);
});

import { CAPTURED_CLOSE_PASSES, closePassMaterial } from './support/trafficClosePassFixtures';

describe('captured close-pass lamp continuity', () => {
  it('keeps all four fixed physical pose and camera triples continuous', () => {
    console.log('CLOSE PASS SOURCE LOADED: captured source modules are fixed for this run');
    const traffic = createSkyriverTraffic({ seed: SEED,
      quality: { ...TRAFFIC_QUALITY_TIERS.high, carCount: 64, thrusterBudget: 64 },
      maxCarCount: 64, maxThrusterBudget: 64, maxImpostors: 20000 });
    const failures: string[] = [];
    let frameCount = 0, lampCount = 0, inViewLamps = 0;
    try {
      const buffers = extractGpuBuffers(traffic, SEED), installed = closePassMaterial(buffers.material);
      for (const fixture of CAPTURED_CLOSE_PASSES) {
        const model: number[] = [], shader: number[] = [], relative: Vector3[] = [];
        for (const frame of fixture.frames) {
          const view = new PerspectiveCamera(62, 1280 / 720, .1, 14000);
          view.position.set(...frame.camera);
          view.lookAt(view.position.clone().add(new Vector3(...fixture.cameraForward)));
          view.updateMatrixWorld(true);
          const angle = 2 / (view.projectionMatrix.elements[5]! * 720);
          let modelBrightness = 0, shaderBrightness = 0;
          for (const [sideIndex, side] of (['head', 'tail'] as const).entries()) {
            const lamp = projectTrafficLampKernel({ position: frame.position, direction: frame.direction,
              bankRadians: 0, typeIndex: fixture.profileIndex, physicalScale: fixture.physicalScale,
              side, clampPitch: false, facingLengthFloorM: 1,
              camera: { position: frame.camera, viewMatrix: view.matrixWorldInverse.elements,
                projectionMatrix: view.projectionMatrix.elements, pixelAngleBuffer: angle, pixelAngleCss: angle,
                bufferWidthPx: 1280, bufferHeightPx: 720, cssWidthPx: 1280, cssHeightPx: 720 } });
            for (let axis = 0; axis < 3; axis += 1) expect(lamp.lampWorld[axis], `${fixture.name}: physical emitter endpoint stays fixed`).toBeCloseTo(frame.physicalLampWorld[sideIndex]![axis]!, 7);
            for (let axis = 0; axis < 4; axis += 1) expect(lamp.centerClip[axis], `${fixture.name}: actual physical emitter projection stays fixed`).toBeCloseTo(frame.physicalCenterClip[sideIndex]![axis]!, 6);
            const facing = installed.facing(frame.position, lamp.lampWorld, frame.direction, frame.camera);
            expect(facing, `${fixture.name}: actual material and model use the same angular origin`).toBeCloseTo(lamp.facing, 7);
            if (lamp.inView) {
              inViewLamps += 1;
              modelBrightness += installed.intensity(fixture.appearanceSeed, lamp.lampGain, lamp.facing, side === 'head');
              shaderBrightness += installed.intensity(fixture.appearanceSeed, lamp.lampGain, facing, side === 'head');
            }
            lampCount += 1;
          }
          model.push(modelBrightness); shader.push(shaderBrightness);
          relative.push(new Vector3(...frame.position).sub(new Vector3(...frame.camera)));
          frameCount += 1;
        }
        const turn = Math.acos(Math.max(-1, Math.min(1, relative[2]!.clone().normalize().dot(relative[1]!.clone().normalize()))));
        const oldTurn = Math.acos(Math.max(-1, Math.min(1, relative[1]!.clone().normalize().dot(relative[0]!.clone().normalize()))));
        const allowance = (1.5 / 0.6 + 1.5 / 1.15) * (turn + oldTurn) * 1.15;
        for (const [channel, values] of [['model', model], ['material', shader]] as const) {
          const curvature = Math.max(0, Math.abs(values[2]! - 2 * values[1]! + values[0]!) - allowance);
          if (!(curvature < 0.08)) failures.push(`${fixture.name}/${channel}: curvature${curvature}, light=[${values.join(',')}], allowance${allowance}`);
          console.log(`CLOSE PASS FACING ${fixture.name}/${channel}: light=[${values.join(',')}] residual=${curvature} limit=0.08`);
        }
      }
      expect(CAPTURED_CLOSE_PASSES.length, 'CLOSE-PASS-CASE-POPULATION: all four captured failures execute').toBe(4);
      expect(frameCount, 'CLOSE-PASS-FRAME-POPULATION: three actual frames per captured case').toBe(12);
      expect(lampCount, 'CLOSE-PASS-LAMP-POPULATION: both physical lamp groups in every frame').toBe(24);
      expect(inViewLamps, 'CLOSE-PASS-VISIBLE-POPULATION: both captured physical lamps stay in view').toBe(24);
      expect(failures, failures.join('\n')).toEqual([]);
    } finally { traffic.dispose(); }
  }, 180000);
});
