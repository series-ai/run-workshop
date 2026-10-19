import { Box3, DataTexture, InstancedMesh, Matrix4, PerspectiveCamera, Vector3 } from 'three';
import { TRAFFIC_QUALITY_TIERS } from '../../src/render/traffic';
import { IMPOSTOR_WEB_PATH } from '../../src/render/trafficStreams';
import type { SkyriverTraffic } from '../../src/render/trafficTypes';
import { computeGpuAlpha, extractGpuBuffers, updateVolumeView, uploadedWebRecordOffset } from './openCityTrafficCoverage';

type Buffers = ReturnType<typeof extractGpuBuffers>;
export type FlowPosition = readonly [number, number, number];
export interface OffCorridorFlowRow {
  readonly id: number;
  readonly position: FlowPosition;
  readonly twinPosition: FlowPosition | null;
  readonly hullPosition: FlowPosition | null;
}
export interface OffCorridorFlowFrame {
  readonly time: number;
  readonly rows: readonly OffCorridorFlowRow[];
}
export interface OffCorridorFlowTrace {
  readonly region: string;
  readonly cameraSpeed: number;
  readonly witnessIds: number[];
  frames: number;
  presenceFrames: number;
  minimumPresent: number;
  nativeObservations: number;
  twinObservations: number;
  hullObservations: number;
  velocityPairs: number;
  oneSecondPairs: number;
  minimumSpeedMps: number;
  maximumSpeedMps: number;
  failureCount: number;
  readonly failures: string[];
}

// Product speed uses absolute world displacement. It does not use the uploaded speed parameter.
const MIN_SPEED_MPS = 20;
const MAX_SPEED_MPS = 400;
// Float32 spacing below 16384 m is at most 0.000977 m per axis. This covers vector rounding.
const POSITION_TOLERANCE_M = 0.004;
const distance = (a: FlowPosition, b: FlowPosition): number => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

// Read the submitted texture and source attributes. No production position evaluator is used.
export function uploadedWebPosition(buffers: Buffers, local: number, time: number): { x: number; y: number; z: number } {
  const texture: unknown = buffers.material.uniforms.uWebs?.value;
  if (!(texture instanceof DataTexture)) throw Error('FLOW-TEXTURE: no submitted web texture');
  const data: unknown = texture.image.data;
  const width = texture.image.width;
  if (!(data instanceof Float32Array) || !Number.isInteger(width) || width < 5 || width % 5 !== 0) throw Error('FLOW-TEXTURE: invalid Float32 record layout');
  const attrs = buffers.attrs, slot = local * 4;
  const curve = attrs.route[slot]!;
  if (attrs.streamArcPhaseSeed[slot] !== IMPOSTOR_WEB_PATH || !Number.isInteger(curve) || curve < 0) throw Error('FLOW-TEXTURE: expected an actual web identity');
  const recordsPerRow = width / 5;
  const record = Math.floor(curve / recordsPerRow) * width * 4 + (curve % recordsPerRow) * 20;
  if (record + 19 >= data.length || !(data[record + 3]! > 0) || !Number.isFinite(time)) throw Error('FLOW-TEXTURE: incomplete record or clock');
  const cycle = attrs.streamArcPhaseSeed[slot + 1]! + time * attrs.flow[slot + 1]! * attrs.route[slot + 2]! / data[record + 3]!;
  const phase = cycle - Math.floor(cycle);
  const angle = phase * (2 * Math.PI);
  let fork = 0;
  if (attrs.route[slot + 1] !== 0) {
    const delta = phase - data[record + 11]!;
    const progress = delta - Math.floor(delta);
    const length = data[record + 15]!;
    if (!(length > 0)) throw Error('FLOW-TEXTURE: invalid fork support');
    if (progress < length) {
      const edge = Math.min(progress, length - progress) / (length / 2);
      fork = edge ** 3 * (10 - 15 * edge + 6 * edge ** 2);
    }
  }
  const spread = 2 * data[record + 16]!;
  return {
    x: data[record]! + data[record + 4]! * Math.cos(angle) + data[record + 8]! * Math.cos(2 * angle)
      + data[record + 12]! * fork + (attrs.streamArcPhaseSeed[slot + 3]! - .5) * spread,
    y: data[record + 1]! + data[record + 5]! * Math.sin(angle + data[record + 7]!) + data[record + 9]! * Math.sin(2 * angle)
      + data[record + 13]! * fork + (attrs.flow[slot]! - .5) * spread,
    z: data[record + 2]! + data[record + 6]! * Math.sin(angle) + data[record + 10]! * Math.sin(2 * angle)
      + data[record + 14]! * fork + (attrs.streamArcPhaseSeed[slot + 2]! - .5) * spread,
  };
}

export function assertOffCorridorSameCar(row: OffCorridorFlowRow): void {
  if (!row.position.every(Number.isFinite)) throw Error(`FLOW-IDENTITY: source${row.id} has no finite native position`);
  for (const [name, position] of [['twin', row.twinPosition], ['hull', row.hullPosition]] as const) {
    if (position && (!position.every(Number.isFinite) || distance(position, row.position) > POSITION_TOLERANCE_M)) {
      throw Error(`FLOW-OWNER: source${row.id}/${name} differs from its native world position`);
    }
  }
}

export function assertOffCorridorIdentity(frame: OffCorridorFlowFrame, ids: readonly number[]): void {
  const observed = new Set(frame.rows.map(row => row.id));
  if (observed.size !== frame.rows.length || ids.some(id => !observed.has(id))) throw Error('FLOW-IDENTITY: a fixed witness is absent or duplicated');
}

function motionRows(before: OffCorridorFlowFrame, current: OffCorridorFlowFrame, ids: readonly number[], seconds: number): number[] {
  assertOffCorridorIdentity(before, ids);
  assertOffCorridorIdentity(current, ids);
  if (Math.abs(current.time - before.time - seconds) > 1e-9) throw Error('FLOW-CLOCK: the observation clock did not advance by its declared interval');
  const previous = new Map(before.rows.map(row => [row.id, row]));
  const measured: number[] = [];
  for (const row of current.rows) {
    if (!ids.includes(row.id)) continue;
    assertOffCorridorSameCar(row);
    const old = previous.get(row.id)!;
    assertOffCorridorSameCar(old);
    const travel = distance(old.position, row.position);
    if (travel <= POSITION_TOLERANCE_M * 2) throw Error(`FLOW-STEP: source${row.id} did not move on the consecutive source clock`);
    for (const [name, a, b] of [['native', old.position, row.position], ['twin', old.twinPosition, row.twinPosition],
      ['hull', old.hullPosition, row.hullPosition]] as const) {
      if (!a || !b) continue;
      const displacement = distance(a, b);
      if (displacement + POSITION_TOLERANCE_M * 2 < MIN_SPEED_MPS * seconds
        || displacement - POSITION_TOLERANCE_M * 2 > MAX_SPEED_MPS * seconds) {
        throw Error(`FLOW-SPEED: source${row.id}/${name} ${Number(displacement / seconds).toFixed(3)} m/s outside product band20..400 over${seconds.toFixed(6)}s`);
      }
    }
    measured.push(travel / seconds);
  }
  return measured;
}
export function assertOffCorridorVelocityPair(before: OffCorridorFlowFrame, current: OffCorridorFlowFrame, ids: readonly number[]): number[] {
  return motionRows(before, current, ids, 1 / 60);
}
export function assertOffCorridorOneSecond(before: OffCorridorFlowFrame, current: OffCorridorFlowFrame, ids: readonly number[]): number[] {
  return motionRows(before, current, ids, 1);
}

export function readOffCorridorFlowRow(traffic: SkyriverTraffic, buffers: Buffers, id: number): OffCorridorFlowRow {
  const local = id - buffers.cpuCount;
  if (local < 0 || local >= buffers.attrs.count || id >= buffers.geometry.instanceCount
    || computeGpuAlpha(buffers.geometry, buffers.material, buffers.cpuCount, local) <= 0) throw Error(`FLOW-IDENTITY: source${id} is absent from the submitted native prefix`);
  const shaderTime: unknown = buffers.material.uniforms.uTime?.value;
  if (typeof shaderTime !== 'number' || !Number.isFinite(shaderTime)) throw Error('FLOW-CLOCK: no finite submitted shader time');
  const native = uploadedWebPosition(buffers, local, shaderTime);
  const position: FlowPosition = [native.x, native.y, native.z];
  const state = buffers.geometry.getAttribute('aTwinState');
  let twinPosition: FlowPosition | null = null, hullPosition: FlowPosition | null = null;
  if (state.getZ(id) > 0) {
    if (state.getW(id) !== id) throw Error(`FLOW-IDENTITY: native twin${id} changed identity`);
    const pose = buffers.geometry.getAttribute('aTwinPose');
    const offset = id * 16;
    twinPosition = [pose.array[offset + 12]!, pose.array[offset + 13]!, pose.array[offset + 14]!];
    if (state.getX(id) > 0) {
      const owner = traffic.carEvidence(id);
      const mesh = traffic.objects.find(object => object.name === owner?.hullMeshName);
      if (!owner?.poseEvaluated || !(mesh instanceof InstancedMesh) || !mesh.visible || owner.hullSlot < 0
        || owner.hullSlot >= mesh.count || mesh.geometry.getAttribute('aFade').getX(owner.hullSlot) <= 0) {
        throw Error(`FLOW-OWNER: source${id} has no actual allocated hull`);
      }
      const matrix = new Matrix4();
      mesh.getMatrixAt(owner.hullSlot, matrix);
      matrix.premultiply(mesh.matrixWorld);
      hullPosition = [matrix.elements[12]!, matrix.elements[13]!, matrix.elements[14]!];
    }
  }
  return { id, position, twinPosition, hullPosition };
}

const REGIONS = [
  { name: 'corner-nw', start: [-7000, 3600, 7000], axis: [1, 0, 0] },
  { name: 'west', start: [-7000, 3600, -1397], axis: [1, 0, 0] },
  { name: 'altitude-high', start: [1513, 8500, -897], axis: [0, 0, -1] },
] as const;

// Read curve bounds once. Per-frame work then uses only fixed witnesses and these local sources.
function localSources(buffers: Buffers, start: Vector3, end: Vector3): number[] {
  const image: unknown = buffers.material.uniforms.uWebs?.value?.image;
  if (!image || typeof image !== 'object' || !('data' in image) || !('width' in image)
    || !(image.data instanceof Float32Array) || typeof image.width !== 'number') throw Error('FLOW-PRESELECTION: uploaded web texture is absent');
  const data = image.data;
  const cameraBounds = new Box3().setFromPoints([start, end]).expandByScalar(3000);
  const curves = new Map<number, boolean>();
  const candidates: number[] = [];
  for (let local = 0; local < buffers.attrs.count; local += 1) {
    if (buffers.attrs.streamArcPhaseSeed[local * 4] !== IMPOSTOR_WEB_PATH) continue;
    const curve = Math.round(buffers.attrs.route[local * 4]!);
    let intersects = curves.get(curve);
    if (intersects === undefined) {
      const base = uploadedWebRecordOffset(curve, image.width);
      const centre = new Vector3(data[base]!, data[base + 1]!, data[base + 2]!);
      const spread = data[base + 16]!;
      const extent = new Vector3(...[0, 1, 2].map(axis => Math.abs(data[base + 4 + axis]!)
        + Math.abs(data[base + 8 + axis]!) + Math.abs(data[base + 12 + axis]!) + spread) as [number, number, number]);
      intersects = cameraBounds.intersectsBox(new Box3(centre.clone().sub(extent), centre.clone().add(extent)));
      curves.set(curve, intersects);
    }
    if (intersects) candidates.push(buffers.cpuCount + local);
  }
  return candidates;
}

function presentRows(traffic: SkyriverTraffic, buffers: Buffers, view: PerspectiveCamera, candidates: readonly number[], minimum: number): number[] {
  const rows: number[] = [];
  const material = traffic.objects.find(object => object.name === 'skyriver.traffic.impostors');
  if (!material?.visible || !buffers.material.visible) return rows;
  const time = Number(buffers.material.uniforms.uTime!.value);
  const far = buffers.material.uniforms.uFarFalloff!.value as { x: number; y: number };
  for (const id of candidates) {
    const local = id - buffers.cpuCount;
    if (id >= buffers.geometry.instanceCount || computeGpuAlpha(buffers.geometry, buffers.material, buffers.cpuCount, local) <= 0) continue;
    const source = uploadedWebPosition(buffers, local, time);
    const point = new Vector3(source.x, source.y, source.z);
    const distanceM = point.distanceTo(view.position);
    if (distanceM > Math.min(3000, far.y) || distanceM < view.near) continue;
    const projected = point.project(view);
    if (projected.z < -1 || projected.z > 1 || Math.abs(projected.x) > 1 || Math.abs(projected.y) > 1) continue;
    rows.push(id);
    if (rows.length >= minimum) break;
  }
  return rows;
}

export function auditOffCorridorFlow(create: () => SkyriverTraffic): OffCorridorFlowTrace[] {
  const traces: OffCorridorFlowTrace[] = [];
  for (const region of REGIONS) for (const speed of [40, 260, 270]) {
    const traffic = create();
    const buffers = extractGpuBuffers(traffic);
    const view = new PerspectiveCamera(62, 1280 / 720, .1, 14000);
    const start = new Vector3(...region.start), axis = new Vector3(...region.axis);
    const end = start.clone().addScaledVector(axis, speed * 479 / 60);
    const candidates = localSources(buffers, start, end);
    const trace: OffCorridorFlowTrace = { region: region.name, cameraSpeed: speed, witnessIds: [], frames: 0,
      presenceFrames: 0, minimumPresent: Infinity, nativeObservations: 0, twinObservations: 0, hullObservations: 0,
      velocityPairs: 0, oneSecondPairs: 0, minimumSpeedMps: Infinity, maximumSpeedMps: 0, failureCount: 0, failures: [] };
    const fail = (frame: number, error: unknown): void => {
      trace.failureCount += 1;
      if (trace.failures.length < 12) trace.failures.push(`frame${frame}: ${String(error)}`);
    };
    const history: OffCorridorFlowFrame[] = [];
    let previousCamera: Vector3 | null = null;
    try {
      view.position.copy(start); view.lookAt(start.clone().add(axis));
      traffic.setAnchor(start.x, start.y, start.z, Math.atan2(axis.x, axis.z) / (Math.PI * 2), speed);
      updateVolumeView(traffic, view, 0); updateVolumeView(traffic, view, 88.6);
      for (let frame = 0; frame < 480; frame += 1) {
        const time = 90 + frame / 60;
        view.position.copy(start).addScaledVector(axis, speed * frame / 60);
        view.lookAt(view.position.clone().add(axis));
        traffic.setAnchor(view.position.x, view.position.y, view.position.z, Math.atan2(axis.x, axis.z) / (Math.PI * 2), speed);
        const quality = frame < 120 || frame >= 300 ? TRAFFIC_QUALITY_TIERS.high : TRAFFIC_QUALITY_TIERS.low;
        if (frame === 120 || frame === 300) traffic.setQuality({ ...quality, carCount: 64, thrusterBudget: 64 });
        updateVolumeView(traffic, view, time);
        trace.frames += 1;
        if (previousCamera && Math.abs(view.position.distanceTo(previousCamera) * 60 - speed) > .0001) fail(frame, 'FLOW-CAMERA: measured camera speed differs');
        previousCamera = view.position.clone();
        const present = presentRows(traffic, buffers, view, candidates, 8);
        trace.minimumPresent = Math.min(trace.minimumPresent, present.length);
        if (present.length >= 8) trace.presenceFrames += 1; else fail(frame, 'FLOW-POPULATION: fewer than8 current submitted world sources');
        if (frame === 0) trace.witnessIds.push(...present.slice(0, 8));
        if (trace.witnessIds.length < 8) fail(frame, 'FLOW-IDENTITY: fewer than8 fixed initial on-screen witnesses');
        const observed = new Map<number, OffCorridorFlowRow>();
        for (const id of trace.witnessIds) {
          try {
            const row = readOffCorridorFlowRow(traffic, buffers, id);
            observed.set(id, row); trace.nativeObservations += 1;
            assertOffCorridorSameCar(row);
          } catch (error) { fail(frame, error); }
        }
        const states = buffers.geometry.getAttribute('aTwinState');
        for (const id of candidates) {
          if (id >= buffers.geometry.instanceCount || states.getZ(id) <= 0 || states.getW(id) !== id) continue;
          try {
            const row = observed.get(id) ?? readOffCorridorFlowRow(traffic, buffers, id);
            if (row.twinPosition) trace.twinObservations += 1;
            if (row.hullPosition) trace.hullObservations += 1;
            assertOffCorridorSameCar(row);
          } catch (error) { fail(frame, error); }
        }
        const current: OffCorridorFlowFrame = { time, rows: [...observed.values()] };
        const before = history.at(-1);
        if (before) {
          trace.velocityPairs += current.rows.filter(row => before.rows.some(old => old.id === row.id)).length;
          for (const row of current.rows) {
            const old = before.rows.find(candidate => candidate.id === row.id);
            if (old) {
              const measured = distance(old.position, row.position) * 60;
              trace.minimumSpeedMps = Math.min(trace.minimumSpeedMps, measured);
              trace.maximumSpeedMps = Math.max(trace.maximumSpeedMps, measured);
            }
          }
          try { assertOffCorridorVelocityPair(before, current, trace.witnessIds); } catch (error) { fail(frame, error); }
        }
        if (frame >= 60) {
          trace.oneSecondPairs += current.rows.filter(row => history[frame - 60]!.rows.some(old => old.id === row.id)).length;
          try { assertOffCorridorOneSecond(history[frame - 60]!, current, trace.witnessIds); } catch (error) { fail(frame, error); }
        }
        history.push(current);
      }
    } finally { traffic.dispose(); }
    traces.push(trace);
    console.log(`FLOW TRACE ${region.name}/v${speed}: frames=${trace.frames} fixed=${trace.witnessIds.length} present=${trace.minimumPresent} speed=${trace.minimumSpeedMps.toFixed(3)}..${trace.maximumSpeedMps.toFixed(3)} hull=${trace.hullObservations} twin=${trace.twinObservations} failures=${trace.failureCount}`);
  }
  return traces;
}
