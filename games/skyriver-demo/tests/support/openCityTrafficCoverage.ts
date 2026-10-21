import { Box3, InstancedBufferAttribute, InstancedBufferGeometry, InstancedMesh, Matrix4, Mesh, PerspectiveCamera, Ray, ShaderMaterial, Vector3 } from 'three';
import { deriveBlockBoxes } from '../../src/sim/derive';
import { createTrafficFullBoxIndex, type TrafficFullBoxIndex } from './trafficFullBoxOracle';
import { IMPOSTOR_WEB_PATH, impostorPosition, type ImpostorAttributes, type ImpostorPose } from '../../src/render/trafficStreams';
import { trafficWebModel } from '../../src/render/trafficWebs';
import { projectTrafficLampKernel } from '../../src/render/trafficAppearanceModel';
import { TRAFFIC_APPEARANCE_PROFILES } from '../../src/render/trafficAppearance';
import { HULL_DRAW_DISTANCE_M } from '../../src/render/lightHandover';
import { TRAFFIC_QUALITY_TIERS } from '../../src/render/traffic';
import type { SkyriverTraffic, TrafficQuality } from '../../src/render/trafficTypes';

export const S2_VOLUME_BOUNDS = Object.freeze({ minX: -9620, maxX: 12647, minY: -2800, maxY: 10000, minZ: -12030, maxZ: 10236 });
export const S2_BANDS = [
  { name: 'hull', min: 0, max: 50, distance: 33 },
  { name: 'hull-twin', min: 50, max: 300, distance: 180 },
  { name: 'twin-impostor', min: 300, max: 1200, distance: 1110 },
  { name: 'takeover', min: 1200, max: 1500, distance: 1240 },
  { name: 'far', min: 1500, max: 3000, distance: 2650 },
] as const;
export interface S2Region {
  readonly name: string;
  readonly group: 'cardinal' | 'center' | 'corner' | 'altitude' | 'boundary';
  readonly position: readonly [number, number, number];
  readonly target: readonly [number, number, number];
  readonly up?: readonly [number, number, number];
  readonly fov?: number;
}

/**
 * Fixed whole-volume camera positions across the S2 volume.
 * Viewpoints do not follow vehicle positions.
 * All boundary and corner cameras face inward toward the city center.
 */
export const S2_REGIONS: readonly S2Region[] = Object.freeze([
  // Cardinal directions (facing inward toward volume center).
  { name: 'north', group: 'cardinal', position: [1513, 3600, 7500], target: [1513, 3600, 6500] },
  { name: 'south', group: 'cardinal', position: [1513, 3600, -8500], target: [1513, 3600, -7500] },
  { name: 'east', group: 'cardinal', position: [9500, 3600, -897], target: [8500, 3600, -897] },
  { name: 'west', group: 'cardinal', position: [-7000, 3600, -1397], target: [-6000, 3600, -1397] },

  // Center volume.
  { name: 'center', group: 'center', position: [1513, 3600, -897], target: [1513, 3600, -1897] },

  // Four volume corners (facing inward toward volume center).
  { name: 'corner-ne', group: 'corner', position: [9000, 3600, 7000], target: [8000, 3600, 6000] },
  { name: 'corner-nw', group: 'corner', position: [-7000, 3600, 7000], target: [-6000, 3600, 6000] },
  { name: 'corner-se', group: 'corner', position: [9000, 3600, -9000], target: [8000, 3600, -8000] },
  { name: 'corner-sw', group: 'corner', position: [-7000, 3600, -9000], target: [-6000, 3600, -8000] },

  // Altitude bands.
  { name: 'altitude-low', group: 'altitude', position: [2513, -1500, -397], target: [2513, -1500, -1397] },
  { name: 'altitude-mid', group: 'altitude', position: [1513, 3600, -897], target: [2513, 3600, -897] },
  { name: 'altitude-high', group: 'altitude', position: [1513, 8500, -897], target: [1513, 8500, -1897] },

  // Six outer boundary regions (reversed to face inward toward city volume).
  { name: 'boundary-minX', group: 'boundary', position: [-9200, 3600, -397], target: [-8200, 3600, -397] },
  { name: 'boundary-maxX', group: 'boundary', position: [12200, 3600, -897], target: [11200, 3600, -897] },
  { name: 'boundary-minY', group: 'boundary', position: [2513, -2500, -397], target: [2513, -1500, -397], up: [0, 0, -1] },
  { name: 'boundary-maxY', group: 'boundary', position: [1513, 9600, -897], target: [1513, 8600, -897], up: [0, 0, 1] },
  { name: 'boundary-minZ', group: 'boundary', position: [1513, 3600, -11600], target: [1513, 3600, -10600] },
  { name: 'boundary-maxZ', group: 'boundary', position: [500, 3600, 9800], target: [500, 3600, 8800] },
]);


export interface SubmittedFrame {
  readonly id: number;
  readonly position: Vector3;
  readonly relative: Vector3;
  readonly distance: number;
  readonly presence: number;
  readonly hull: number;
  readonly twin: number;
  readonly brightness: number;
  readonly extent: number;
  readonly scale: number;
}
export interface FixedObservation {
  readonly region: string;
  readonly tier: string;
  readonly sourceIds: number[];
  readonly persistentIds: number[];
  readonly worldSourceIds: number[];
  readonly depthVisibleWorldSourceIds: number[];
  readonly expectedTargetCount: number;
  readonly time: number;
  readonly targetCount: number;
  readonly submittedCount: number;
  readonly fadeK: number;
}
export interface BandObservation {
  readonly region: string;
  readonly band: string;
  readonly sourceIds: number[];
  cases: number;
  attemptedFrames: number;
  resolvedFrames: number;
  readonly directions: string[];
  readonly angles: string[];
  readonly speeds: number[];
  tierTraces: number;
}
export interface TrafficVolumeAssayResult {
  readonly seed: number;
  readonly bounds: typeof S2_VOLUME_BOUNDS;
  readonly worldSourceCount: number;
  readonly fixedCameraObservations: FixedObservation[];
  readonly bandObservations: BandObservation[];
  readonly cameraViolations: string[];
  readonly failures: string[];
  failureCount: number;
  extensionCases: number;
  extensionAttemptedFrames: number;
  extensionResolvedFrames: number;
  extensionChangeFrames: number;
  extensionFadeFrames: number;
  tierTraces: number;
  tierChanges: number;
  fixedUpdates: number;
  handoverWarmUpdates: number;
  sourceMembershipFrames: number;
  readonly scope: string;
}

export function smooth(a: number, b: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}
export function extractGpuBuffers(traffic: SkyriverTraffic, seed = 424242): {
  readonly geometry: InstancedBufferGeometry;
  readonly material: ShaderMaterial;
  readonly cpuCount: number;
  readonly attrs: ImpostorAttributes;
} {
  const mesh = traffic.objects.find((object) => object.name === 'skyriver.traffic.impostors');
  if (!(mesh instanceof Mesh) || !(mesh.geometry instanceof InstancedBufferGeometry) || !(mesh.material instanceof ShaderMaterial)) {
    throw new Error('TRAFFIC_IMPOSTOR_BUFFERS_MISSING');
  }
  const geometry = mesh.geometry;
  const cpuCount = Number(geometry.userData.cpuTwinCount);
  if (!Number.isInteger(cpuCount) || cpuCount < 1 || !['city', 'sky'].includes(geometry.userData.impostorPlacement)) throw new Error('LAB-UPLOAD-CONTRACT: missing CPU count or placement');
  const attr = (name: string, width: number): Float32Array => {
    const value = geometry.getAttribute(name);
    if (!(value instanceof InstancedBufferAttribute) || !(value.array instanceof Float32Array)) {
      throw new Error(`MISSING_BUFFER_ATTRIBUTE_${name}`);
    }
    return value.array.subarray(cpuCount * width);
  };
  const flow = attr('aFlow', 4);
  const count = flow.length / 4;
  return {
    geometry,
    material: mesh.material,
    cpuCount,
    attrs: {
      seed,
      placement: geometry.userData.impostorPlacement,
      count,
      streamArcPhaseSeed: attr('aImp', 4),
      flow,
      route: attr('aRoute', 4),
      appearance: attr('aAppearance', 1),
      row: Float32Array.from({ length: count }, (_, i) => flow[i * 4]!),
    },
  };
}

export function computeGpuAlpha(
  geometry: InstancedBufferGeometry,
  material: ShaderMaterial,
  cpuCount: number,
  localId: number,
): number {
  const fromAttr = geometry.getAttribute('aFromAlpha');
  if (!fromAttr || !material.uniforms.uTargetCount || !material.uniforms.uFadeK) throw new Error('LAB-UPLOAD-CONTRACT: missing tier fade inputs');
  const from = fromAttr.getX(cpuCount + localId);
  const target = Number(material.uniforms.uTargetCount.value);
  const k = Number(material.uniforms.uFadeK.value);
  if (!Number.isFinite(from) || !Number.isFinite(target) || !Number.isFinite(k)) throw new Error('LAB-UPLOAD-CONTRACT: invalid tier fade inputs');
  return from * (1 - k) + (localId < target ? 1 : 0) * k;
}

const gpuPopulationCache = new WeakMap<object, {
  target: number;
  count: number;
  firstFrom: number;
  webLastFrom: number;
  lastFrom: number;
  fromSum: number;
  lastPositiveFrom: number;
}>();

/** Read every uploaded row. Uniform values stay fixed during this synchronous audit. */
export function readGpuPopulation(geometry: InstancedBufferGeometry, material: ShaderMaterial,
  cpuCount: number, count: number): { population: number; lastPositive: number } {
  const fromAttr = geometry.getAttribute('aFromAlpha');
  if (!fromAttr || !material.uniforms.uTargetCount || !material.uniforms.uFadeK) throw new Error('LAB-UPLOAD-CONTRACT: missing tier fade inputs');
  const target = Number(material.uniforms.uTargetCount.value), k = Number(material.uniforms.uFadeK.value);
  if (!Number.isFinite(target) || !Number.isFinite(k)) throw new Error('LAB-UPLOAD-CONTRACT: invalid tier fade inputs');
  const firstFrom = count > 0 ? fromAttr.getX(cpuCount) : 0;
  const webLastIdx = Math.min(count - 1, Math.max(0, Number(geometry.userData.webCohortCount ?? 1) - 1));
  const webLastFrom = count > 0 ? fromAttr.getX(cpuCount + webLastIdx) : 0;
  const lastFrom = count > 0 ? fromAttr.getX(cpuCount + count - 1) : 0;
  if (!Number.isFinite(firstFrom) || !Number.isFinite(webLastFrom) || !Number.isFinite(lastFrom)) {
    throw new Error('LAB-UPLOAD-CONTRACT: invalid tier fade inputs');
  }
  let cached = gpuPopulationCache.get(fromAttr);
  if (!cached || cached.target !== target || cached.count !== count
    || cached.firstFrom !== firstFrom || cached.webLastFrom !== webLastFrom || cached.lastFrom !== lastFrom) {
    let fromSum = 0, lastPositiveFrom = -1;
    for (let local = 0; local < count; local += 1) {
      const from = fromAttr.getX(cpuCount + local);
      if (!Number.isFinite(from)) throw new Error('LAB-UPLOAD-CONTRACT: invalid tier fade inputs');
      fromSum += from;
      if (from > 0) lastPositiveFrom = local;
    }
    cached = { target, count, firstFrom, webLastFrom, lastFrom, fromSum, lastPositiveFrom };
    gpuPopulationCache.set(fromAttr, cached);
  }
  const population = cached.fromSum * (1 - k) + Math.min(count, Math.max(0, target)) * k;
  const lastPositive = Math.max(k > 0 ? Math.min(count, Math.floor(target)) - 1 : -1, k < 1 ? cached.lastPositiveFrom : -1);
  return { population, lastPositive };
}


const DT = 1 / 60;
const DIRECTIONS = ['toward', 'receding', 'left-to-right', 'right-to-left', 'ascending', 'descending', 'head-on', 'tail-away'] as const;
const ELEVATIONS = [-70, -35, 0, 35, 70];
const AZIMUTHS = [0, 72, 144, 216, 288];
const SPEEDS = [40, 260, 270];
const intensityCache = new WeakMap<ShaderMaterial, (seed: number, gain: number, facing: number, head: boolean, presence: number, far: number) => number>();

function intensity(material: ShaderMaterial): NonNullable<ReturnType<typeof intensityCache.get>> {
  const cached = intensityCache.get(material);
  if (cached) return cached;
  const branch = material.vertexShader.split('float localID =')[1];
  const expression = branch?.match(/vIntensity\s*=\s*([^;]+);/)?.[1];
  const facingSource = material.vertexShader.match(/float trafficLampFacingGain\([^)]*\)\s*\{([^}]+)\}/)?.[1];
  const bands = [...(facingSource ?? '').matchAll(/smoothstep\(\s*([-\d.]+),\s*([-\d.]+),\s*(-?facing)\s*\)/g)];
  if (!expression || bands.length !== 2) throw new Error('LAB-SHADER-CONTRACT: missing live independent intensity');
  const evaluate = new Function('seed', 'lampGain', 'facing', 'head', 'tierPresence', 'farBrightness', 'fract', 'trafficLampFacingGain', `return (${expression});`) as (...args: unknown[]) => number;
  const fn = (seed: number, gain: number, facing: number, head: boolean, presence: number, far: number): number => evaluate(seed, gain, facing, head, presence, far,
    (x: number) => x - Math.floor(x), (f: number, h: boolean) => { const b = bands[h ? 0 : 1]!; return smooth(Number(b[1]), Number(b[2]), f * (b[3]!.startsWith('-') ? -1 : 1)); });
  intensityCache.set(material, fn);
  return fn;
}

export function updateVolumeView(traffic: SkyriverTraffic, view: PerspectiveCamera, time: number): void {
  view.updateProjectionMatrix();
  view.updateMatrixWorld(true);
  const angle = 2 / (view.projectionMatrix.elements[5]! * 720);
  traffic.setPixelAngle(angle, angle);
  traffic.setCameraFrame(view.matrixWorldInverse.elements, view.near, view.projectionMatrix.elements);
  traffic.update(time, view.position);
}

const independentPoseByAttrs = new WeakMap<ImpostorAttributes, Map<number, Map<number, ImpostorPose>>>();

export function independentSourcePose(buffers: ReturnType<typeof extractGpuBuffers>, localId: number, time: number): ImpostorPose {
  let byTime = independentPoseByAttrs.get(buffers.attrs);
  if (!byTime) {
    byTime = new Map<number, Map<number, ImpostorPose>>();
    independentPoseByAttrs.set(buffers.attrs, byTime);
  }
  let atTime = byTime.get(time);
  if (!atTime) {
    if (byTime.size >= 16) {
      const oldest = byTime.keys().next().value;
      if (oldest !== undefined) byTime.delete(oldest);
    }
    atTime = new Map<number, ImpostorPose>();
    byTime.set(time, atTime);
  }
  const cached = atTime.get(localId);
  if (cached) return cached;
  const pose: ImpostorPose = { x: 0, y: 0, z: 0, dx: 0, dy: 0, dz: 0 };
  impostorPosition(buffers.attrs, localId, time, pose);
  if (atTime.size < 256) atTime.set(localId, pose);
  return pose;
}

function checkBox(box: Box3, boxes: readonly Box3[], index: TrafficFullBoxIndex, id: number): void {
  for (const boxId of index.query(box)) if (boxes[boxId]!.intersectsBox(box)) throw new Error(`LAB-CLEARANCE: source${id} intersects box${boxId}`);
}

const sourceClearanceCache = new WeakMap<object, Set<string>>();

/** Read the same submitted state for the matrix and the mutation controls. */
export function assertRegionBandRuntimeGate(
  traffic: SkyriverTraffic, view: PerspectiveCamera, id: number, time: number,
  buffers = extractGpuBuffers(traffic), boxes: readonly Box3[] = [], index = createTrafficFullBoxIndex(boxes),
): SubmittedFrame {
  const lastObj = traffic.objects.at(-1);
  const field = lastObj?.name === 'skyriver.traffic.impostors' ? lastObj : traffic.objects.find(object => object.name === 'skyriver.traffic.impostors');
  if (!(field instanceof Mesh) || !field.visible || !buffers.material.visible || id >= buffers.geometry.instanceCount) throw new Error('LAB-DRAW-PREFIX: source is not submitted');
  const state = buffers.geometry.getAttribute('aTwinState');
  const poses = buffers.geometry.getAttribute('aTwinPose');
  const cpu = id < buffers.cpuCount;
  const local = id - buffers.cpuCount;
  const near = cpu || state.getZ(id) > 0;
  if ((near && state.getW(id) !== id) || (!cpu && buffers.attrs.flow[local * 4]! < 0)) throw new Error('LAB-SOURCE-IDENTITY: submitted source was severed');
  const native = cpu ? null : independentSourcePose(buffers, local, time);
  const matrix = new Matrix4();
  let scale: number;
  let type: number;
  if (near) {
    matrix.fromArray(poses.array, id * 16);
    const evidence = traffic.carEvidence(id);
    if (!evidence?.poseEvaluated) throw new Error('LAB-POSE: uploaded pose has no current source');
    scale = evidence.physicalScale;
    type = evidence.profileIndex;
  } else {
    const appearance = buffers.attrs.appearance[local]!;
    type = Math.floor(appearance);
    scale = (appearance - type) * 8;
    const forward = new Vector3(native!.dx, native!.dy ?? 0, native!.dz).normalize();
    const right = new Vector3(0, 1, 0).cross(forward).normalize();
    const up = forward.clone().cross(right).normalize();
    matrix.makeBasis(right.multiplyScalar(scale), up.multiplyScalar(scale), forward.multiplyScalar(scale));
    matrix.setPosition(native!.x, native!.y, native!.z);
  }
  const position = new Vector3().setFromMatrixPosition(matrix);
  if (native && near && position.distanceTo(new Vector3(native.x, native.y, native.z)) > 0.01) throw new Error('LAB-POSE-OWNER: near override differs from native source');
  const distance = position.distanceTo(view.position);
  const relative = position.clone().sub(view.position);
  const farUniform = buffers.material.uniforms.uFarFalloff?.value as { x: number; y: number };
  const far = near ? 1 : 1 - smooth(farUniform.x, farUniform.y, distance);
  const tier = cpu ? 1 : computeGpuAlpha(buffers.geometry, buffers.material, buffers.cpuCount, local);
  const presence = near ? state.getZ(id) : tier * far;
  const hull = near ? state.getX(id) : 0;
  const twin = near ? state.getY(id) : presence;
  if (!(presence > 0)) throw new Error('LAB-VISIBLE-PRESENCE: source has no submitted presence');
  if (Math.abs(hull + twin - presence) > 1e-5) throw new Error('LAB-SHARE-SUM: uploaded shares disagree');
  if (!cpu && Math.abs(presence - tier * (1 - smooth(farUniform.x, farUniform.y, distance))) > 1e-5) throw new Error('LAB-REPLACEMENT: independent source faded without replacement');
  let clearanceSet = boxes.length > 0 ? sourceClearanceCache.get(buffers.attrs) : undefined;
  if (boxes.length > 0 && !clearanceSet) {
    clearanceSet = new Set<string>();
    sourceClearanceCache.set(buffers.attrs, clearanceSet);
  }
  const clearanceKey = !cpu ? `${id}:${time}` : '';
  const needClearance = boxes.length > 0 && (cpu || !clearanceSet!.has(clearanceKey));
  let extent = 0;
  if (hull > 0) {
    const evidence = traffic.carEvidence(id);
    const mesh = traffic.objects.find(object => object.name === evidence?.hullMeshName);
    if (!(mesh instanceof InstancedMesh) || !mesh.visible || (Array.isArray(mesh.material) ? mesh.material.every(material => !material.visible) : !mesh.material.visible) || !evidence || evidence.hullSlot < 0 || evidence.hullSlot >= mesh.count) throw new Error('LAB-HULL-ALLOCATION: source has no submitted hull');
    const fade = mesh.geometry.getAttribute('aFade').getX(evidence.hullSlot);
    if (Math.abs(fade - hull) > 1e-5) throw new Error('LAB-HULL-FADE: uploaded fade differs from share');
    const actual = new Matrix4();
    mesh.getMatrixAt(evidence.hullSlot, actual);
    if (actual.elements.some((v, i) => Math.abs(v - matrix.elements[i]!) > 0.002)) throw new Error('LAB-HULL-OWNER: hull and twin rows differ');
    const actualScale = new Vector3().setFromMatrixScale(actual);
    if (Math.max(Math.abs(actualScale.x - scale), Math.abs(actualScale.y - scale), Math.abs(actualScale.z - scale)) > 0.002) throw new Error('LAB-PHYSICAL-SCALE: submitted hull scale changed');
    if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
    const bound = mesh.geometry.boundingBox!;
    if (Math.min(...bound.getSize(new Vector3()).toArray()) * scale <= 0.1) throw new Error('LAB-PHYSICAL-VOLUME: hull is empty');
    if (needClearance) checkBox(bound.clone().applyMatrix4(actual), boxes, index, id);
    const xs: number[] = [], ys: number[] = [];
    for (const x of [bound.min.x, bound.max.x]) for (const y of [bound.min.y, bound.max.y]) for (const z of [bound.min.z, bound.max.z]) {
      const projected = new Vector3(x, y, z).applyMatrix4(actual).project(view);
      xs.push(projected.x); ys.push(projected.y);
    }
    extent = Math.max((Math.max(...xs) - Math.min(...xs)) * 640, (Math.max(...ys) - Math.min(...ys)) * 360);
  }
  const sourceProfile = traffic.objects[type];
  if (!(sourceProfile instanceof InstancedMesh)) throw new Error('LAB-PHYSICAL-PROFILE: source has no hull geometry');
  if (!sourceProfile.geometry.boundingBox) sourceProfile.geometry.computeBoundingBox();
  if (needClearance) checkBox(sourceProfile.geometry.boundingBox!.clone().applyMatrix4(matrix), boxes, index, id);
  const nearFloor = distance < 50 ? 0.9 : distance < 250 ? 0.5 : 0;
  if (hull / presence < nearFloor) throw new Error(`LAB-HULL-REGIME: ${distance}m requires allocated hull ratio${nearFloor}`);
  const direction = new Vector3(matrix.elements[8]!, matrix.elements[9]!, matrix.elements[10]!).normalize();
  const bank = cpu ? buffers.geometry.getAttribute('aTwinLight').getY(id) : 0;
  const angle = 2 / (view.projectionMatrix.elements[5]! * 720);
  let brightness = 0;
  for (const side of ['head', 'tail'] as const) {
    const lamp = projectTrafficLampKernel({ position: position.toArray() as [number, number, number], direction: direction.toArray() as [number, number, number], bankRadians: bank,
      typeIndex: type, physicalScale: scale, side, clampPitch: false, facingLengthFloorM: 1,
      camera: { position: view.position.toArray() as [number, number, number], viewMatrix: view.matrixWorldInverse.elements, projectionMatrix: view.projectionMatrix.elements,
        pixelAngleBuffer: angle, pixelAngleCss: angle, bufferWidthPx: 1280, bufferHeightPx: 720, cssWidthPx: 1280, cssHeightPx: 720 } });
    if (needClearance) {
      const physicalLamp = TRAFFIC_APPEARANCE_PROFILES[type]![side === 'head' ? 'front' : 'rear'];
      const halfWidth = ((physicalLamp.kind === 'pair' ? physicalLamp.centreXM : 0) + physicalLamp.widthM / 2) * scale;
      const halfHeight = physicalLamp.heightM / 2 * scale;
      const r = new Vector3(0, 1, 0).cross(direction).normalize();
      const u = direction.clone().cross(r).normalize();
      const half = new Vector3(Math.abs(r.x) * halfWidth + Math.abs(u.x) * halfHeight + Math.abs(direction.x) * 0.05,
        Math.abs(r.y) * halfWidth + Math.abs(u.y) * halfHeight + Math.abs(direction.y) * 0.05,
        Math.abs(r.z) * halfWidth + Math.abs(u.z) * halfHeight + Math.abs(direction.z) * 0.05);
      const center = new Vector3(...lamp.lampWorld);
      checkBox(new Box3(center.clone().sub(half), center.clone().add(half)), boxes, index, id);
    }
    if (lamp.inView && lamp.facingGain > 0) {
      brightness += cpu ? presence * lamp.lampGain * lamp.facingGain : intensity(buffers.material)(buffers.attrs.streamArcPhaseSeed[local * 4 + 3]!, lamp.lampGain, lamp.facing, side === 'head', near ? presence : tier, far);
      extent = Math.max(extent, 2 * Math.max(...lamp.filterHalfSizeCssPx));
    }
  }
  if (needClearance && !cpu) clearanceSet!.add(clearanceKey);
  const projected = position.clone().project(view);
  if (Math.abs(projected.x) > 1 || Math.abs(projected.y) > 1 || position.clone().applyMatrix4(view.matrixWorldInverse).z >= -view.near || extent < 1 || !(brightness > 0)) throw new Error('LAB-RESOLVED-SOURCE: submitted source is not resolved in view');
  return { id, position, relative, distance, presence, hull, twin, brightness, extent, scale };
}

const rayScratchHit = new Vector3();
const rayScratchStart = new Vector3();
const rayScratchEnd = new Vector3();
const rayScratchBounds = new Box3();

/** A clear ray to a real lamp is a conservative visibility witness against every owner box. */
function hasClearLamp(buffers: ReturnType<typeof extractGpuBuffers>, view: PerspectiveCamera, local: number,
  time: number, boxes: readonly Box3[], index: TrafficFullBoxIndex): boolean {
  const source = independentSourcePose(buffers, local, time);
  const packed = buffers.attrs.appearance[local]!;
  const typeIndex = Math.floor(packed), physicalScale = (packed - typeIndex) * 8;
  const angle = 2 / (view.projectionMatrix.elements[5]! * 720);
  for (const side of ['head', 'tail'] as const) {
    const lamp = projectTrafficLampKernel({ position: [source.x, source.y, source.z],
      direction: [source.dx, source.dy ?? 0, source.dz], bankRadians: 0, typeIndex, physicalScale,
      side, clampPitch: false, facingLengthFloorM: 1, camera: { position: view.position.toArray() as [number, number, number],
        viewMatrix: view.matrixWorldInverse.elements, projectionMatrix: view.projectionMatrix.elements,
        pixelAngleBuffer: angle, pixelAngleCss: angle, bufferWidthPx: 1280, bufferHeightPx: 720, cssWidthPx: 1280, cssHeightPx: 720 } });
    if (!lamp.inView || lamp.facingGain <= 0) continue;
    const target = new Vector3(...lamp.lampWorld), delta = target.clone().sub(view.position), distance = delta.length();
    if (distance <= view.near) continue;
    const ray = new Ray(view.position.clone(), delta.clone().divideScalar(distance));
    const segments = distance > 800 ? 8 : 2;
    let blocked = false;
    for (let seg = 0; seg < segments && !blocked; seg += 1) {
      rayScratchStart.copy(view.position).addScaledVector(delta, seg / segments);
      rayScratchEnd.copy(view.position).addScaledVector(delta, (seg + 1) / segments);
      rayScratchBounds.setFromPoints([rayScratchStart, rayScratchEnd]);
      for (const owner of index.query(rayScratchBounds, 0)) {
        const hit = ray.intersectBox(boxes[owner]!, rayScratchHit);
        if (hit && view.position.distanceTo(hit) < distance - 0.001) { blocked = true; break; }
      }
    }
    if (!blocked) return true;
  }
  return false;
}

function setTier(traffic: SkyriverTraffic, quality: TrafficQuality, cpuCount: number): void {
  traffic.setQuality({ ...quality, carCount: Math.min(cpuCount, quality.carCount), thrusterBudget: Math.min(cpuCount, quality.thrusterBudget) });
}
function fixedCamera(view: PerspectiveCamera, region: S2Region): void {
  view.position.set(...region.position);
  view.up.set(...(region.up ?? [0, 1, 0]));
  view.lookAt(...region.target);
}

export function auditOpenCityTrafficVolume(traffic: SkyriverTraffic, seed = 424242, startTime = 0, mode: 'full' | 'fixed' = 'full'): TrafficVolumeAssayResult {
  const boxes = deriveBlockBoxes(seed).map(b => new Box3(new Vector3(b.minX, b.minY, b.minZ), new Vector3(b.maxX, b.maxY, b.maxZ)));
  const index = createTrafficFullBoxIndex(boxes);
  const buffers = extractGpuBuffers(traffic, seed);
  const webs = trafficWebModel(seed);
  const view = new PerspectiveCamera(62, 1280 / 720, 0.1, 14000);
  const worldSourceCount = Number(buffers.geometry.userData.webCohortCount), tourCapacity = Number(buffers.geometry.userData.tourCapacity);
  if (!Number.isInteger(worldSourceCount) || worldSourceCount < 1 || !Number.isInteger(tourCapacity) || tourCapacity < 1 || worldSourceCount + tourCapacity !== buffers.attrs.count) throw new Error('LAB-WORLD-BUDGET-CONTRACT: missing or invalid production cohort counts');
  for (let local = 0; local < buffers.attrs.count; local += 1) if ((buffers.attrs.streamArcPhaseSeed[local * 4] === IMPOSTOR_WEB_PATH) !== (local < worldSourceCount)) throw new Error('LAB-WORLD-IDENTITY: uploaded web prefix differs from declared allocation');
  const budget = (requested: number): number => worldSourceCount + Math.min(tourCapacity, Math.max(0, requested >= buffers.cpuCount ? requested - buffers.cpuCount : requested));
  const result: TrafficVolumeAssayResult = { seed, bounds: S2_VOLUME_BOUNDS, worldSourceCount, fixedCameraObservations: [], bandObservations: [], cameraViolations: [], failures: [], failureCount: 0,
    extensionCases: 0, extensionAttemptedFrames: 0, extensionResolvedFrames: 0, extensionChangeFrames: 0, extensionFadeFrames: 0, tierTraces: 0, tierChanges: 0, fixedUpdates: 0, handoverWarmUpdates: 0, sourceMembershipFrames: 0,
    scope: mode === 'fixed' ? 'Fixed-view density probe only. No handover cases or tier traces were executed.' : 'Full added grid:18 regions x5 bands x8 camera movement directions x25 elevation/azimuth pairs x3 speeds x8 real frames. Eight observed identities cycle through each region/band. One176-frame High to Low to High trace per region/band. Counts record only executed observations.' };
  let time = startTime;
  const fail = (label: string, error: unknown): void => { result.failureCount += 1; if (result.failures.length < 100) result.failures.push(`${label}: ${String(error)}`); };
  const probePos = new Vector3(), probeProjected = new Vector3(), probeViewPos = new Vector3();
  for (const region of S2_REGIONS) {
    fixedCamera(view, region);
    const cameraBox = new Box3().setFromCenterAndSize(view.position, new Vector3(8, 8, 8));
    try { checkBox(cameraBox, boxes, index, -1); } catch (error) { result.cameraViolations.push(`${region.name}: ${error}`); }
    let candidates: number[] = [];
    for (const [name, quality] of [['high', TRAFFIC_QUALITY_TIERS.high], ['medium', TRAFFIC_QUALITY_TIERS.medium], ['low', TRAFFIC_QUALITY_TIERS.low]] as const) {
      setTier(traffic, quality, buffers.cpuCount);
      for (let frame = 0; frame < 80; frame += 1) {
        if (frame === 0 || frame === 79) updateVolumeView(traffic, view, time);
        result.fixedUpdates += 1;
        time += DT;
      }
      const sourceIds: number[] = [], persistentIds: number[] = [], worldSourceIds: number[] = [], depthVisibleWorldSourceIds: number[] = [];
      const targetCount = Number(buffers.material.uniforms.uTargetCount!.value);
      const fadeK = Number(buffers.material.uniforms.uFadeK!.value);
      const observedTime = time - DT;
      for (let local = 0; local < buffers.attrs.count; local += 1) {
        const id = buffers.cpuCount + local;
        if (id >= buffers.geometry.instanceCount || computeGpuAlpha(buffers.geometry, buffers.material, buffers.cpuCount, local) <= 0) continue;
        if (local < worldSourceCount) {
          const curve = Math.round(buffers.attrs.route[local * 4]!);
          const cr = webs.centreRadius;
          const cBase = curve * 4;
          const cdx = cr[cBase]! - view.position.x, cdy = cr[cBase + 1]! - view.position.y, cdz = cr[cBase + 2]! - view.position.z;
          const maxR = 3000 + cr[cBase + 3]! + 50;
          if (cdx * cdx + cdy * cdy + cdz * cdz > maxR * maxR) continue;
        }
        const p = independentSourcePose(buffers, local, observedTime);
        const dx = p.x - view.position.x, dy = p.y - view.position.y, dz = p.z - view.position.z;
        const distSq = dx * dx + dy * dy + dz * dz;
        if (distSq > 9000000) continue;
        probePos.set(p.x, p.y, p.z);
        probeProjected.copy(probePos).project(view);
        if (Math.abs(probeProjected.x) > 0.95 || Math.abs(probeProjected.y) > 0.95 || probeViewPos.copy(probePos).applyMatrix4(view.matrixWorldInverse).z >= -view.near) continue;
        let gateChecked = false, gatePassed = false;
        if (local < worldSourceCount && hasClearLamp(buffers, view, local, observedTime, boxes, index)) {
          gateChecked = true;
          try {
            assertRegionBandRuntimeGate(traffic, view, id, observedTime, buffers, boxes, index);
            gatePassed = true;
            depthVisibleWorldSourceIds.push(id);
          } catch (error) { fail(`${region.name}/${name}/depth-source${id}`, error); }
        }
        if (distSq < 62500) continue;
        try {
          if (!gateChecked) assertRegionBandRuntimeGate(traffic, view, id, observedTime, buffers, boxes, index);
          else if (!gatePassed) continue;
          sourceIds.push(id);
          if (local < worldSourceCount) worldSourceIds.push(id);
          if (local < targetCount && local < worldSourceCount) persistentIds.push(id);
        } catch (error) { fail(`${region.name}/${name}/source${id}`, error); }
      }
      for (let id = 0; id < buffers.cpuCount; id += 1) {
        const car = traffic.carEvidence(id);
        if (!car?.poseEvaluated || (car.cpu?.totalShare ?? 0) <= 0) continue;
        const position = new Vector3(...car.position);
        const projected = position.clone().project(view);
        if (position.distanceTo(view.position) > 3000 || Math.abs(projected.x) > 0.95 || Math.abs(projected.y) > 0.95 || position.clone().applyMatrix4(view.matrixWorldInverse).z >= -view.near) continue;
        try { assertRegionBandRuntimeGate(traffic, view, id, observedTime, buffers, boxes, index); sourceIds.push(id); }
        catch (error) { fail(`${region.name}/${name}/source${id}`, error); }
      }
      result.fixedCameraObservations.push({ region: region.name, tier: name, sourceIds, persistentIds, worldSourceIds, depthVisibleWorldSourceIds, expectedTargetCount: budget(quality.impostors), time: observedTime, targetCount, submittedCount: buffers.geometry.instanceCount, fadeK });
      if (name === 'low') candidates = [...persistentIds];
    }
    if (mode === 'fixed') continue;
    const regionTime = time;
    setTier(traffic, TRAFFIC_QUALITY_TIERS.high, buffers.cpuCount);
    updateVolumeView(traffic, view, regionTime); result.handoverWarmUpdates += 1;
    updateVolumeView(traffic, view, regionTime + 1.4); result.handoverWarmUpdates += 1;
    candidates = candidates.filter(id => {
      try { return assertRegionBandRuntimeGate(traffic, view, id, regionTime + 1.4, buffers, boxes, index).distance <= 3000; }
      catch (error) {
        if (!String(error).includes('LAB-RESOLVED-SOURCE')) fail(`${region.name}/handover-selection/source${id}`, error);
        return false;
      }
    }).slice(0, 8);
    const verifiedCandidateSet = new Set<number>(candidates);
    const highTarget = budget(TRAFFIC_QUALITY_TIERS.high.impostors);
    for (const band of S2_BANDS) {
      const ids = new Set<number>(), directions = new Set<string>(), angles = new Set<string>(), speeds = new Set<number>();
      const record: BandObservation = { region: region.name, band: band.name, sourceIds: [], cases: 0, attemptedFrames: 0, resolvedFrames: 0, directions: [], angles: [], speeds: [], tierTraces: 0 };
      result.bandObservations.push(record);
      if (candidates.length < 8) { fail(`${region.name}/${band.name}`, `only${candidates.length} persistent region sources; handover was not executed`); continue; }
      let caseIndex = 0;
      const run = (id: number, elevation: number, azimuth: number, speed: number, direction: typeof DIRECTIONS[number], frames: number, fade: boolean): void => {
        const expectedTarget = fade ? highTarget : worldSourceCount;
        if (fade || Number(buffers.material.uniforms.uFadeK!.value) !== 1 || Number(buffers.material.uniforms.uTargetCount!.value) !== expectedTarget || !verifiedCandidateSet.has(id)) {
          traffic.setImpostorCount(fade ? null : 0);
          setTier(traffic, TRAFFIC_QUALITY_TIERS.high, buffers.cpuCount);
          fixedCamera(view, region);
          updateVolumeView(traffic, view, regionTime); result.handoverWarmUpdates += 1;
          updateVolumeView(traffic, view, regionTime + 1.4); result.handoverWarmUpdates += 1;
          try {
            const member = assertRegionBandRuntimeGate(traffic, view, id, regionTime + 1.4, buffers, boxes, index);
            if (member.distance > 3000) throw new Error('LAB-REGION-MEMBERSHIP: source is outside the fixed region');
            result.sourceMembershipFrames += 1;
          } catch (error) { fail(`${region.name}/${band.name}/membership/source${id}`, error); return; }
        } else {
          result.handoverWarmUpdates += 2;
          result.sourceMembershipFrames += 1;
        }
        const e = elevation * Math.PI / 180, a = azimuth * Math.PI / 180;
        const forward = new Vector3(Math.sin(a) * Math.cos(e), Math.sin(e), Math.cos(a) * Math.cos(e));
        const right = forward.clone().cross(new Vector3(0, 1, 0)).normalize();
        const up = right.clone().cross(forward).normalize();
        const headingPose = independentSourcePose(buffers, id - buffers.cpuCount, regionTime + 1.5);
        const sourceHeading = new Vector3(headingPose.dx, headingPose.dy ?? 0, headingPose.dz).normalize();
        const axis = direction.includes('left') || direction.includes('right') ? right
          : direction === 'ascending' || direction === 'descending' ? up
          : direction === 'head-on' || direction === 'tail-away' ? sourceHeading : forward;
        const sign = ['toward', 'head-on', 'right-to-left', 'descending'].includes(direction) ? -1 : 1;
        const velocity = axis.clone().multiplyScalar(speed * sign);
        let previous: SubmittedFrame | undefined, older: SubmittedFrame | undefined;
        let previousPopulation: number | undefined;
        let completed = true;
        const base = forward.clone().multiplyScalar(band.distance);
        if (!fade) base.addScaledVector(velocity, -DT * (frames - 1) / 2);
        for (let frame = 0; frame < frames; frame += 1) {
          const t = regionTime + 1.5 + frame * DT;
          if (fade && (frame === 8 || frame === 96)) { setTier(traffic, frame === 8 ? TRAFFIC_QUALITY_TIERS.low : TRAFFIC_QUALITY_TIERS.high, buffers.cpuCount); result.tierChanges += 1; }
          const native = independentSourcePose(buffers, id - buffers.cpuCount, t);
          const relative = fade ? base.clone() : base.clone().addScaledVector(velocity, frame * DT);
          view.up.set(0, 1, 0);
          const sourcePosition = band.distance < HULL_DRAW_DISTANCE_M
            ? new Vector3(Math.fround(native.x), Math.fround(native.y), Math.fround(native.z))
            : new Vector3(native.x, native.y, native.z);
          view.position.copy(sourcePosition).sub(relative);
          view.lookAt(view.position.clone().add(forward));
          if (!fade && band.distance >= HULL_DRAW_DISTANCE_M && buffers.geometry.getAttribute('aTwinState').getZ(id) === 0) {
            view.updateProjectionMatrix();
            view.updateMatrixWorld(true);
            buffers.material.uniforms.uTime!.value = t;
          } else {
            updateVolumeView(traffic, view, t);
          }
          result.extensionAttemptedFrames += 1; record.attemptedFrames += 1;
          const k = Number(buffers.material.uniforms.uFadeK!.value), target = Number(buffers.material.uniforms.uTargetCount!.value);
          if (fade && k > 0 && k < 1) result.extensionFadeFrames += 1;
          let population = 0, lastPositive = -1;
          if (fade) {
            ({ population, lastPositive } = readGpuPopulation(buffers.geometry, buffers.material, buffers.cpuCount, buffers.attrs.count));
            if (buffers.geometry.instanceCount <= buffers.cpuCount + lastPositive) fail(`${region.name}/${band.name}/tier`, 'positive population was cut from the submitted prefix');
            if (previousPopulation !== undefined && Math.abs(population - previousPopulation) > 251) fail(`${region.name}/${band.name}/tier`, `population step${population - previousPopulation}`);
            previousPopulation = population;
            if ((frame === 8 || frame === 96) && k >= 1) fail(`${region.name}/${band.name}/tier`, 'tier changed without fade');
            if ((frame === 95 || frame === frames - 1) && k !== 1) fail(`${region.name}/${band.name}/tier`, 'complete fade did not settle');
            if (frame === 95 && target !== budget(TRAFFIC_QUALITY_TIERS.low.impostors)) fail(`${region.name}/${band.name}/tier`, `Low target${target}`);
            if (frame === frames - 1 && target !== buffers.attrs.count) fail(`${region.name}/${band.name}/tier`, `High recovery${target}`);
          }
          try {
            const current = assertRegionBandRuntimeGate(traffic, view, id, t, buffers, boxes, index);
            if (!(current.distance > band.min && current.distance <= band.max)) throw new Error('LAB-BAND: source left declared band');
            if (Math.abs(computeGpuAlpha(buffers.geometry, buffers.material, buffers.cpuCount, id - buffers.cpuCount) - 1) > 1e-5) throw new Error('LAB-PERSISTENT-PRESENCE: Low-prefix source faded');
            ids.add(id); result.extensionResolvedFrames += 1; record.resolvedFrames += 1;
            const before = previous, beforeOlder = older;
            older = previous; previous = current;
            if (before) {
              if (Math.abs(current.hull - before.hull) > 1e-6 || Math.abs(current.twin - before.twin) > 1e-6) result.extensionChangeFrames += 1;
              if (current.position.distanceTo(before.position) >= 14) throw new Error('LAB-MOTION: source step exceeds14m');
              if (Math.abs(current.scale - before.scale) > 0.002) throw new Error('LAB-SCALE-CONTINUITY: physical size changed');
              if (Math.abs(current.presence - before.presence) >= 0.35 || (current.presence - before.presence) * (current.distance - before.distance) > 1e-6) throw new Error('LAB-MONOTONE-PRESENCE: source presence changes against distance');
              if (!fade && current.relative.clone().sub(before.relative).multiplyScalar(60).distanceTo(velocity) > 0.05) throw new Error('LAB-CAMERA-MOTION: measured speed differs');
              if (beforeOlder) {
                const turn = Math.acos(Math.max(-1, Math.min(1, current.relative.clone().normalize().dot(before.relative.clone().normalize()))));
                const oldTurn = Math.acos(Math.max(-1, Math.min(1, before.relative.clone().normalize().dot(beforeOlder.relative.clone().normalize()))));
                const allowance = (1.5 / 0.6 + 1.5 / 1.15) * (turn + oldTurn) * 1.15;
                if (Math.max(0, Math.abs(current.brightness - 2 * before.brightness + beforeOlder.brightness) - allowance) >= 0.08) throw new Error('LAB-BRIGHTNESS-CONTINUITY: three-frame lamp flicker');
              }
            }
          } catch (error) { completed = false; fail(`${region.name}/${band.name}/source${id}/e${elevation}/a${azimuth}/v${speed}/${direction}/frame${frame}`, error); }
        }
        result.extensionCases += 1; record.cases += 1;
        directions.add(direction); angles.add(`${elevation}/${azimuth}`); speeds.add(speed);
        if (fade && completed) { result.tierTraces += 1; record.tierTraces += 1; }
      };
      for (const direction of DIRECTIONS) for (const elevation of ELEVATIONS) for (const azimuth of AZIMUTHS) for (const speed of SPEEDS) {
        run(candidates[caseIndex % 8]!, elevation, azimuth, speed, direction, 8, false); caseIndex += 1;
      }
      run(candidates[0]!, 0, 0, 40, 'toward', 176, true);
      record.sourceIds.push(...ids); record.directions.push(...directions); record.angles.push(...angles); record.speeds.push(...speeds);
    }
    traffic.setImpostorCount(null);
  }
  return result;
}

export function formatTrafficVolumeReport(result: TrafficVolumeAssayResult): string {
  return JSON.stringify(result, null, 2);
}

/** Bound the continuous uploaded record without the production envelope evaluator. */
export function uploadedWebRecordOffset(curve: number, textureWidth: number): number {
  if (!Number.isInteger(curve) || curve < 0 || !Number.isInteger(textureWidth) || textureWidth < 5 || textureWidth % 5 !== 0) throw new Error('LAB-WEB-TEXTURE-ADDRESS: invalid curve or observed width');
  const curvesPerRow = textureWidth / 5;
  const row = Math.floor(curve / curvesPerRow);
  const column = curve % curvesPerRow * 5;
  return (row * textureWidth + column) * 4;
}

export function uploadedWebSegmentBounds(data: ArrayLike<number>, curve: number, segment: number, segmentCount: number, textureWidth: number): Box3 {
  const base = uploadedWebRecordOffset(curve, textureWidth);
  const spreadM = data[base + 16]!;
  if (!(spreadM >= 0) || !Number.isFinite(spreadM)) throw new Error('LAB-WEB-RECORD: invalid curve spread');
  const a = 2 * Math.PI * segment / segmentCount;
  const b = 2 * Math.PI * (segment + 1) / segmentCount;
  const trig = (start: number, end: number, cosine: boolean): readonly [number, number] => {
    const fn = cosine ? Math.cos : Math.sin;
    const points = [fn(start), fn(end)];
    const offset = cosine ? 0 : Math.PI / 2;
    for (let k = Math.ceil((start - offset) / Math.PI); k <= Math.floor((end - offset) / Math.PI); k += 1) points.push(fn(offset + k * Math.PI));
    return [Math.min(...points), Math.max(...points)];
  };
  const mul = (amplitude: number, range: readonly [number, number]): readonly [number, number] => {
    const terms = range.map(value => value * amplitude); return [Math.min(...terms), Math.max(...terms)];
  };
  const terms = [
    [mul(data[base + 4]!, trig(a, b, true)), mul(data[base + 8]!, trig(2 * a, 2 * b, true))],
    [mul(data[base + 5]!, trig(a + data[base + 7]!, b + data[base + 7]!, false)), mul(data[base + 9]!, trig(2 * a, 2 * b, false))],
    [mul(data[base + 6]!, trig(a, b, false)), mul(data[base + 10]!, trig(2 * a, 2 * b, false))],
  ];
  const low = terms.map(([first, second], axis) => data[base + axis]! + first![0] + second![0] + Math.min(0, data[base + 12 + axis]!) - spreadM);
  const high = terms.map(([first, second], axis) => data[base + axis]! + first![1] + second![1] + Math.max(0, data[base + 12 + axis]!) + spreadM);
  return new Box3(new Vector3(...low as [number, number, number]), new Vector3(...high as [number, number, number]));
}
