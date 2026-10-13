import { Box3, InstancedBufferAttribute, InstancedBufferGeometry, InstancedMesh, Matrix4, Mesh, PerspectiveCamera, ShaderChunk, ShaderMaterial, Vector3, Vector4 } from 'three';
import { describe, expect, it } from 'vitest';
import { createSkyriverTraffic, TRAFFIC_QUALITY_TIERS } from '../src/render/traffic';
import { impostorPosition, type ImpostorAttributes, type ImpostorPose } from '../src/render/trafficStreams';
import { TRAFFIC_APPEARANCE_PROFILES } from '../src/render/trafficAppearance';
import { projectTrafficLampKernel } from '../src/render/trafficAppearanceModel';
import { deriveBlockBoxes } from '../src/sim/derive';
import { autopilotTrackPose } from '../src/render/flightPresentation';
import type { TrafficCarEvidence, TrafficQuality } from '../src/render/trafficTypes';
import { assertBandPopulation, assertNearHullShare, observesResolvedUpload } from './support/labTrafficRegimes';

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

function smooth(a: number, b: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

function create(count: number): Traffic {
  return createSkyriverTraffic({ seed: SEED, quality: { ...TRAFFIC_QUALITY_TIERS.high, carCount: count, thrusterBudget: count }, maxCarCount: count, maxThrusterBudget: count, maxImpostors: 20000 });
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
  return { geometry, material: mesh.material, cpuCount, attrs: { seed: SEED, placement: 'city', count, streamArcPhaseSeed: attr('aImp', 4), flow, route: attr('aRoute', 4), appearance: attr('aAppearance', 1), row: Float32Array.from({ length: count }, (_, i) => flow[i * 4]!) } };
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
  mesh.geometry.computeBoundingBox();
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
  expect(position.distanceTo(new Vector3(...car.position)), 'Twin and hull positions differ').toBeLessThan(0.002);
  const hull = state.getX(0), twin = state.getY(0), sum = state.getZ(0);
  expect(state.getW(0), 'Permanent row identity changed').toBe(0);
  expect(hull + twin, 'Hull and twin shares do not sum').toBeCloseTo(sum, 5);
  const distance = position.distanceTo(view.position);
  assertNearHullShare(distance, hull);
  const expected = 1 - smooth(2500, 6500, distance);
  expect(sum, `No replacement at ${distance.toFixed(2)} m`).toBeCloseTo(expected, 5);
  expect(car.allBehindNear, 'Tracked car is behind the near plane').toBe(false);
  expect(sum, 'Resolved car has no presence').toBeGreaterThan(0);
  if (hull > 0) {
    expect(car.drawn, 'Hull share has no uploaded hull').toBe(true);
    const mesh = traffic.objects[car.profileIndex] as InstancedMesh;
    const fade = mesh.geometry.getAttribute('aFade');
    expect(fade.getX(car.hullSlot), 'Hull buffer does not carry its share').toBeCloseTo(hull, 5);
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
  expect(Math.max(hullExtent(traffic, car, view), lampExtent), 'Neither hull nor lamp is resolved').toBeGreaterThanOrEqual(1);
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
    expect(buffers.geometry.instanceCount, 'Positive alpha population was cut from the draw').toBeGreaterThan(buffers.cpuCount + lastDrawn);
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
  expect(measured.distanceTo(velocity), `Wrong measured movement for ${direction}`).toBeLessThan(0.05);
  expect(measured.dot(velocity.clone().normalize()), 'Wrong speed or direction').toBeCloseTo(velocity.length(), 1);
  expect(current.position.distanceTo(before.position), 'Car teleported in one frame').toBeLessThan(14);
  expect(Math.abs(current.sum - before.sum), 'Presence changed in one frame').toBeLessThan(0.35);
  expect((current.sum - before.sum) * (current.distance - before.distance), 'Resolved presence moves against the distance trend').toBeLessThanOrEqual(1e-6);
  if (direction === 'head-on' || direction === 'tail-away') {
    const row = geometry.getAttribute('aTwinPose');
    const fwd = new Vector3(row.array[8]!, row.array[9]!, row.array[10]!).normalize();
    const facing = fwd.dot(view.position.clone().sub(current.position).normalize());
    expect(facing * (direction === 'head-on' ? 1 : -1), 'Hull faces the wrong end').toBeGreaterThan(0.2);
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
  const roof = Math.max(...deriveBlockBoxes(SEED).map((box) => box.maxY));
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
    update(traffic, view, time);
    const target = new Vector3(...evidence(traffic).position);
    const relative = relative0.clone().addScaledVector(velocity, frame * DT);
    view.position.copy(target).sub(relative);
    view.lookAt(view.position.clone().add(forward));
    update(traffic, view, time);
    try {
      const current = cpuFrame(traffic, view, buffers.geometry);
      if (frames === CASE_FRAMES) {
        expect(current.distance, 'Case left its declared distance band').toBeGreaterThan(testCase.band.min);
        expect(current.distance, 'Case left its declared distance band').toBeLessThanOrEqual(testCase.band.max);
      }
      if (before) {
        assertMotion(before, current, velocity, testCase.direction, view, buffers.geometry);
        if (Math.abs(current.hull - before.hull) > 1e-6 || Math.abs(current.twin - before.twin) > 1e-6) coverage.changes += 1;
        if (older) {
          expect(Math.abs(current.brightness - 2 * before.brightness + older.brightness), 'Three-frame lamp flicker').toBeLessThan(0.08);
          expect(Math.min(current.brightness, before.brightness, older.brightness), 'Three-frame lamp blackout').toBeGreaterThan(0);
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
      if (previousPopulation !== undefined) expect(Math.abs(population - previousPopulation), 'Single-frame tier population loss').toBeLessThanOrEqual(251);
      if (targetCount !== previousTarget) expect(k, 'Tier changed without a fade').toBeLessThan(1);
      if (frames === FADE_FRAMES && k > 0 && k < 1) coverage.fadeFrames += 1;
      expect(alpha(buffers.geometry, buffers.material, buffers.cpuCount, 0), 'Low has no persistent distance layer').toBeCloseTo(1, 5);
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
  it('fits the WebGL 2 minimum uniform budget with renderer space reserved', () => {
    const traffic = create(CPU_COUNT);
    try {
      const { material } = gpu(traffic);
      const boxes = deriveBlockBoxes(SEED);
      const extents = material.uniforms.uTrafficBlockExtents!.value as readonly Vector4[];
      const roofs = material.uniforms.uTrafficBlockRoofs!.value as readonly number[];
      expect(material.uniforms.uTrafficBlockCount!.value, 'Drawn traffic does not use the authoritative box count').toBe(boxes.length);
      expect(extents.slice(0, boxes.length).map((box) => box.toArray()), 'The GPU box positions differ from collision space').toEqual(boxes.map((box) => [box.minX, box.maxX, box.minZ, box.maxZ]));
      expect(roofs.slice(0, boxes.length), 'The GPU box roofs differ from collision space').toEqual(boxes.map((box) => box.maxY));
      const main = material.vertexShader.slice(material.vertexShader.indexOf('void main() {')).replace(/\s+/g, '');
      const clearance = 'vec4clearance=trafficBlockClearance(pos,5.0*bodyScale+0.5);pos.y=clearance.x;dir=normalize(vec3(dir.x,dot(clearance.yzw,dir),dir.z));';
      expect(main, 'The drawn impostor does not use the collision clearance result').toContain(clearance);
      expect(main.indexOf(clearance), 'Clearance runs after the camera gate').toBeLessThan(main.indexOf('vec3toCam='));
      expect(main, 'The lamp kernel does not use the corrected pose').toContain('trafficLampKernel(pos,dir,bank,');
      const budget = uniformVectorBudget([material.vertexShader, material.fragmentShader], material.defines);
      expect(budget.declared, 'The shader uniform budget parser observed no declarations').toBeGreaterThan(128);
      expect(budget.total, 'Traffic uniforms exceed the WebGL 2 minimum').toBeLessThanOrEqual(256);
      const oldVertex = material.vertexShader.replace(/(uTrafficBlockExtents\s*\[)\s*64\s*(\])/, '$1128$2').replace(/(uTrafficBlockRoofs\s*\[)\s*64\s*(\])/, '$1128$2');
      expect(oldVertex, 'The 128-box uniform mutation was not applied').not.toBe(material.vertexShader);
      expect(uniformVectorBudget([oldVertex, material.fragmentShader], material.defines).total, 'The oversized shader mutation passed the budget gate').toBeGreaterThan(256);
      console.log(`FLIER UNIFORMS: declared=${budget.declared}, reserved=${budget.reserved}, total=${budget.total}, minimum=256`);
    } finally { traffic.dispose(); }
  });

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
    const traffic = create(CPU_COUNT);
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
    let lamps = 0;
    let movementSteps = 0;
    let nearBoxSamples = 0;
    const violations: string[] = [];
    const record = (label: string, bounds: Box3): void => {
      for (let id = 0; id < boxes.length; id += 1) {
        const box = boxes[id]!;
        if (bounds.max.x > box.min.x - 30 && bounds.min.x < box.max.x + 30 && bounds.max.z > box.min.z - 30 && bounds.min.z < box.max.z + 30) nearBoxSamples += 1;
        if (bounds.intersectsBox(box) && violations.length < 20) violations.push(`${label}/box${id}`);
      }
    };
    const hullBox = (car: TrafficCarEvidence): Box3 => meshes[car.profileIndex]!.geometry.boundingBox!.clone().applyMatrix4(new Matrix4().fromArray(car.prospectiveHullMatrix!));
    const independentLampBounds = (p: ImpostorPose, packed: number, side: 'front' | 'rear'): Box3 => {
      const type = Math.floor(packed), scale = (packed - type) * 8;
      const profile = TRAFFIC_APPEARANCE_PROFILES[type]![side];
      const f = new Vector3(p.dx, p.dy, p.dz).normalize();
      const r = new Vector3(0, 1, 0).cross(f).normalize();
      const u = f.clone().cross(r).normalize();
      const center = new Vector3(p.x, p.y, p.z).addScaledVector(f, profile.zM * scale).addScaledVector(u, profile.yM * scale);
      const halfWidth = ((profile.kind === 'pair' ? profile.centreXM : 0) + profile.widthM / 2) * scale;
      const halfHeight = profile.heightM / 2 * scale;
      const extent = new Vector3(Math.abs(r.x) * halfWidth + Math.abs(u.x) * halfHeight + Math.abs(f.x) * 0.05,
        Math.abs(r.y) * halfWidth + Math.abs(u.y) * halfHeight + Math.abs(f.y) * 0.05,
        Math.abs(r.z) * halfWidth + Math.abs(u.z) * halfHeight + Math.abs(f.z) * 0.05);
      return new Box3(center.clone().sub(extent), center.add(extent));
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
          for (let id = 0; id < 2400; id += 1) {
            const car = traffic.carEvidence(id);
            expect(car?.prospectiveHullMatrix, `Missing source pose ${scenario}/${id}`).not.toBeNull();
            if (!car?.prospectiveHullMatrix) continue;
            hulls += 1;
            record(`cpu/${scenario}/t${second}/id${id}`, hullBox(car));
            if (second % 20 === 0) previousPositions[id] = new Vector3(...car.position);
          }
          if (second % 20 === 0) {
            update(traffic, view, second + DT);
            for (let id = 0; id < 2400; id += 1) {
              const car = traffic.carEvidence(id)!;
              if (!previousPositions[id]) continue;
              expect(new Vector3(...car.position).distanceTo(previousPositions[id]!), `Collision avoidance teleports ${scenario}/${id}`).toBeLessThan(14);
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
          expect(Math.hypot(next.x - p.x, next.y - p.y, next.z - p.z), `Independent collision avoidance teleports ${id}`).toBeLessThan(14);
          movementSteps += 1;
        }
      }
      console.log(`FLIER COLLISION: hulls=${hulls}, lamps=${lamps}, boundedSteps=${movementSteps}, nearBoxes=${nearBoxSamples}`);
      expect(hulls, 'Not all fleet source hulls were checked').toBe(3 * 61 * 2400);
      expect(lamps, 'Not all uploaded independent lamps were checked').toBe(61 * buffers.attrs.count * 2);
      expect(movementSteps, 'Collision avoidance movement was not checked').toBeGreaterThan(90000);
      expect(nearBoxSamples, 'No traffic volume reached the authoritative city').toBeGreaterThan(10000);
      expect(violations, 'Source hulls or independent lamps enter authoritative collision boxes').toEqual([]);
    } finally { traffic.dispose(); }
  }, 1200000);
});
