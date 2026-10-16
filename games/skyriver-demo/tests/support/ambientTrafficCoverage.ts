import { InstancedMesh, Matrix4, PerspectiveCamera, Vector3 } from 'three';
import type { SkyriverTraffic } from '../../src/render/trafficTypes';
import { IMPOSTOR_WEB_PATH } from '../../src/render/trafficStreams';
import { computeGpuAlpha, extractGpuBuffers, independentSourcePose, updateVolumeView } from './openCityTrafficCoverage';

type Buffers = ReturnType<typeof extractGpuBuffers>;
type Sector = 'front' | 'back' | 'left' | 'right';
export interface AmbientAnchor {
  readonly position: readonly [number, number, number];
  readonly yawTurns: number;
  readonly canyonV: number;
}
export interface AmbientRow {
  readonly id: number;
  readonly kind: 'cpu' | 'world-near';
  readonly position: readonly [number, number, number];
  readonly forward: readonly [number, number, number];
  readonly enteredNearPose: boolean;
  readonly cameraOffset: readonly [number, number, number];
  readonly anchorOffset: readonly [number, number, number];
  readonly anchorHeadingAgreement: number;
  readonly sourceOriginM: number;
  readonly sourceStream: number;
  readonly admitted: boolean;
  readonly drawn: boolean;
  readonly frustumSubmitted: boolean;
  readonly hullAllocated: boolean;
  readonly uploadedPose: number[];
  readonly uploadedHull: number[] | null;
  readonly uploadedHullFade: number;
  readonly shares: readonly [number, number, number];
}
export interface AmbientFrame {
  readonly rowsScope: 'all-near-poses' | 'entries-and-eight-cpu-witnesses';
  readonly time: number;
  readonly anchor: AmbientAnchor;
  readonly camera: readonly [number, number, number];
  readonly cameraYawTurns: number;
  readonly drawPrefix: number;
  readonly worldCount: number;
  readonly rows: AmbientRow[];
  readonly nearEntrySectors: Record<Sector, number>;
  readonly nearPoseSectors: Record<Sector, number>;
  readonly frustumSubmittedSectors: Record<Sector, number>;
  readonly nativeWitnesses: { readonly id: number; readonly tuple: number[]; readonly pose: number[] }[];
}
export interface AmbientComparison {
  readonly cpuRows: number;
  readonly worldNearRows: number;
  readonly nativeRows: number;
  readonly maxPositionDeltaM: number;
  readonly maxHeadingDelta: number;
  readonly changedOrigins: number;
  readonly failures: string[];
}
export interface AmbientAudit {
  readonly warmupUpdates: number;
  readonly frames: { readonly baseline: AmbientFrame; readonly counterfactual: AmbientFrame; readonly comparison: AmbientComparison }[];
  readonly failures: string[];
  readonly comparedCpuRows: number;
  readonly comparedWorldNearRows: number;
  readonly comparedNativeRows: number;
  readonly nearEntries: number;
  readonly nearEntrySectors: Record<Sector, number>;
  readonly branchNearEntrySectors: readonly Record<Sector, number>[];
  readonly movedSources: number;
  readonly minNearPoseSectorCount: number;
  readonly minWorldCount: number;
}

function offsets(position: Vector3, origin: Vector3, yawTurns: number): [number, number, number] {
  const dx = position.x - origin.x, dz = position.z - origin.z;
  const yaw = yawTurns * Math.PI * 2;
  return [dx * Math.sin(yaw) + dz * Math.cos(yaw), position.y - origin.y,
    dx * Math.cos(yaw) - dz * Math.sin(yaw)];
}
function sector(offset: readonly number[]): Sector {
  return Math.abs(offset[0]!) >= Math.abs(offset[2]!)
    ? offset[0]! >= 0 ? 'front' : 'back' : offset[2]! >= 0 ? 'right' : 'left';
}
function emptySectors(): Record<Sector, number> { return { front: 0, back: 0, left: 0, right: 0 }; }

/** Read near poses before view rejection. Count submitted rows in a separate field. */
export function observeAmbientFrame(traffic: SkyriverTraffic, buffers: Buffers, view: PerspectiveCamera,
  time: number, anchor: AmbientAnchor, cameraYawTurns: number, previousNearIds?: ReadonlySet<number>): AmbientFrame {
  const poses = buffers.geometry.getAttribute('aTwinPose');
  const states = buffers.geometry.getAttribute('aTwinState');
  const drawPrefix = buffers.geometry.instanceCount;
  let worldCount = 0;
  for (let local = 0; local < Math.min(buffers.attrs.count, drawPrefix - buffers.cpuCount); local += 1) {
    if (buffers.attrs.streamArcPhaseSeed[local * 4] === IMPOSTOR_WEB_PATH
      && computeGpuAlpha(buffers.geometry, buffers.material, buffers.cpuCount, local) > 0) worldCount += 1;
  }
  const rows: AmbientRow[] = [];
  const nearPoseSectors = emptySectors(), nearEntrySectors = emptySectors(), frustumSubmittedSectors = emptySectors();
  const anchorPosition = new Vector3(...anchor.position);
  for (let id = 0; id < Math.min(drawPrefix, buffers.cpuCount + worldCount); id += 1) {
    if (states.getW(id) !== id) continue;
    const evidence = traffic.carEvidence(id);
    if (!evidence?.poseEvaluated) continue;
    const offset = id * 16;
    const position = new Vector3(poses.array[offset + 12]!, poses.array[offset + 13]!, poses.array[offset + 14]!);
    const forward = new Vector3(poses.array[offset + 8]!, poses.array[offset + 9]!, poses.array[offset + 10]!).normalize();
    const cameraOffset = offsets(position, view.position, cameraYawTurns);
    const anchorOffset = offsets(position, anchorPosition, anchor.yawTurns);
    const hull = states.getX(id), twin = states.getY(id), presence = states.getZ(id);
    const projected = position.clone().project(view);
    const frustumSubmitted = presence > 0 && Math.abs(projected.x) <= 1 && Math.abs(projected.y) <= 1
      && position.clone().applyMatrix4(view.matrixWorldInverse).z < -view.near;
    let hullAllocated = false;
    let uploadedHull: number[] | null = null, uploadedHullFade = 0;
    if (evidence.hullSlot >= 0) {
      const mesh = traffic.objects.find(object => object.name === evidence.hullMeshName);
      hullAllocated = mesh instanceof InstancedMesh && mesh.visible && evidence.hullSlot < mesh.count
        && mesh.geometry.getAttribute('aFade').getX(evidence.hullSlot) > 0;
      if (hullAllocated && mesh instanceof InstancedMesh) {
        const matrix = new Matrix4();
        mesh.getMatrixAt(evidence.hullSlot, matrix);
        uploadedHull = [...matrix.elements];
        uploadedHullFade = mesh.geometry.getAttribute('aFade').getX(evidence.hullSlot);
      }
    }
    const enteredNearPose = id >= buffers.cpuCount && previousNearIds !== undefined && !previousNearIds.has(id);
    rows.push({ id, kind: id < buffers.cpuCount ? 'cpu' : 'world-near', enteredNearPose, position: position.toArray(),
      forward: forward.toArray(), cameraOffset, anchorOffset,
      anchorHeadingAgreement: forward.x * Math.sin(anchor.yawTurns * Math.PI * 2)
        + forward.z * Math.cos(anchor.yawTurns * Math.PI * 2),
      sourceOriginM: evidence.sourceOriginM, sourceStream: evidence.sourceStream,
      admitted: evidence.admitted, drawn: evidence.drawn, frustumSubmitted, hullAllocated,
      uploadedPose: Array.from(poses.array.slice(offset, offset + 16)), uploadedHull, uploadedHullFade,
      shares: [hull, twin, presence] });
    if (id >= buffers.cpuCount) {
      nearPoseSectors[sector(cameraOffset)] += 1;
      if (enteredNearPose) nearEntrySectors[sector(cameraOffset)] += 1;
      if (frustumSubmitted) frustumSubmittedSectors[sector(cameraOffset)] += 1;
    }
  }
  const nativeWitnesses: AmbientFrame['nativeWitnesses'] = [];
  // Fixed uploaded world identities. These are not selected from visible rows.
  for (let sample = 0; sample < 8; sample += 1) {
    const local = Math.floor(sample * worldCount / 8);
    const native = independentSourcePose(buffers, local, time);
    const tuple = [...buffers.attrs.streamArcPhaseSeed.subarray(local * 4, local * 4 + 4),
      ...buffers.attrs.flow.subarray(local * 4, local * 4 + 4), ...buffers.attrs.route.subarray(local * 4, local * 4 + 4),
      buffers.attrs.appearance[local]!];
    nativeWitnesses.push({ id: buffers.cpuCount + local, tuple, pose: [native.x, native.y, native.z, native.dx, native.dy ?? 0, native.dz] });
  }
  return { rowsScope: 'all-near-poses', time, anchor, camera: view.position.toArray(), cameraYawTurns, drawPrefix, worldCount,
    rows, nearEntrySectors, nearPoseSectors, frustumSubmittedSectors, nativeWitnesses };
}

/** Compare permanent identities at the same source time. Shares may depend on the view. */
export function compareAmbientFrames(a: AmbientFrame, b: AmbientFrame): AmbientComparison {
  const second = new Map(b.rows.map(row => [row.id, row]));
  let cpuRows = 0, worldNearRows = 0, maxPositionDeltaM = 0, maxHeadingDelta = 0, changedOrigins = 0;
  const failures: string[] = [];
  if (a.time !== b.time) failures.push('AMBIENT-CLOCK: source times differ');
  for (const row of a.rows) {
    const other = second.get(row.id);
    if (!other) { failures.push(`AMBIENT-POSE-ADMISSION: source${row.id} lost its near pose`); continue; }
    if (row.kind === 'cpu') cpuRows += 1; else worldNearRows += 1;
    const distance = new Vector3(...row.position).distanceTo(new Vector3(...other.position));
    const heading = new Vector3(...row.forward).distanceTo(new Vector3(...other.forward));
    maxPositionDeltaM = Math.max(maxPositionDeltaM, distance);
    maxHeadingDelta = Math.max(maxHeadingDelta, heading);
    if (row.sourceOriginM !== other.sourceOriginM || row.sourceStream !== other.sourceStream) changedOrigins += 1;
    if (distance > 0.002 || heading > 0.00001 || row.sourceOriginM !== other.sourceOriginM || row.sourceStream !== other.sourceStream) {
      failures.push(`AMBIENT-TRACKING: source${row.id}: positionDeltaM=${distance}: headingDelta=${heading}: origins=${row.sourceOriginM},${other.sourceOriginM}: streams=${row.sourceStream},${other.sourceStream}`);
    }
  }
  const firstIds = new Set(a.rows.map(row => row.id));
  for (const row of b.rows) if (!firstIds.has(row.id)) failures.push(`AMBIENT-POSE-ADMISSION: source${row.id} gained a near pose`);
  for (let i = 0; i < a.nativeWitnesses.length; i += 1) {
    const row = a.nativeWitnesses[i]!, other = b.nativeWitnesses[i]!;
    if (row.id !== other.id || row.tuple.some((value, j) => value !== other.tuple[j])
      || row.pose.some((value, j) => value !== other.pose[j])) failures.push(`AMBIENT-NATIVE-TRACKING: source${row.id}`);
  }
  return { cpuRows, worldNearRows, nativeRows: a.nativeWitnesses.length,
    maxPositionDeltaM, maxHeadingDelta, changedOrigins, failures };
}
export function assertAmbientFrames(a: AmbientFrame, b: AmbientFrame): void {
  const result = compareAmbientFrames(a, b);
  if (result.cpuRows < 64 || result.worldNearRows < 8 || result.nativeRows < 8) throw new Error('AMBIENT-POPULATION: missing measured rows');
  if (result.failures.length > 0) throw new Error(result.failures.join('\n'));
}

/** Drive two real runtimes with different anchors and view headings. */
export function auditAmbientTraffic(a: SkyriverTraffic, b: SkyriverTraffic): AmbientAudit {
  const buffers = [extractGpuBuffers(a), extractGpuBuffers(b)] as const;
  const views = [new PerspectiveCamera(62, 1280 / 720, 0.1, 14000), new PerspectiveCamera(62, 1280 / 720, 0.1, 14000)];
  const frames: AmbientAudit['frames'] = [];
  const failures: string[] = [];
  let comparedCpuRows = 0, comparedWorldNearRows = 0, comparedNativeRows = 0, minNearPoseSectorCount = Infinity, minWorldCount = Infinity;
  let warmupUpdates = 0, nearEntries = 0;
  const nearEntrySectors = emptySectors();
  const branchNearEntrySectors = [emptySectors(), emptySectors()];
  const previousNearIds: Set<number>[] = [new Set(), new Set()];
  for (let branch = 0; branch < 2; branch += 1) {
    const traffic = branch === 0 ? a : b, view = views[branch]!;
    view.position.set(1513, 3600, -897);
    view.lookAt(1513 + branch, 3600, -896 + branch);
    traffic.setAnchor(branch === 0 ? 1513 : 3513, branch === 0 ? 3600 : 4600,
      branch === 0 ? -897 : 1103, branch * 0.25, 240, branch === 0 ? 1000 : 7000, 0);
    updateVolumeView(traffic, view, 0); warmupUpdates += 1;
    updateVolumeView(traffic, view, 90 - 1 / 60); warmupUpdates += 1;
    const warmAnchor: AmbientAnchor = { position: branch === 0 ? [1513, 3600, -897] : [3513, 4600, 1103],
      yawTurns: branch * 0.25, canyonV: branch === 0 ? 1000 : 7000 };
    const settled = observeAmbientFrame(traffic, buffers[branch]!, view, 90 - 1 / 60, warmAnchor,
      Math.atan2(branch, 1 + branch) / (Math.PI * 2));
    previousNearIds[branch] = new Set(settled.rows.filter(row => row.kind === 'world-near').map(row => row.id));
  }
  for (let frame = 0; frame < 480; frame += 1) {
    const time = 90 + frame / 60;
    const observations: AmbientFrame[] = [];
    for (let branch = 0; branch < 2; branch += 1) {
      const traffic = branch === 0 ? a : b, view = views[branch]!;
      const anchor: AmbientAnchor = { position: branch === 0 ? [1513 + frame * 4, 3600, -897]
        : [3513 - frame * 3, 4600, 1103], yawTurns: branch === 0 ? frame / 240 : 0.25 - frame / 240,
      canyonV: branch === 0 ? 1000 + frame * 4 : 7000 - frame * 3 };
      const cameraYawTurns = branch === 0 ? frame / 240 : 0.25 - frame / 240;
      view.position.set(1513 + frame * 2, 3600, -897);
      view.lookAt(view.position.x + Math.sin(cameraYawTurns * Math.PI * 2), view.position.y,
        view.position.z + Math.cos(cameraYawTurns * Math.PI * 2));
      traffic.setAnchor(...anchor.position, anchor.yawTurns, 240, anchor.canyonV, 0);
      updateVolumeView(traffic, view, time);
      const observation = observeAmbientFrame(traffic, buffers[branch]!, view, time, anchor, cameraYawTurns, previousNearIds[branch]);
      observations.push(observation);
      previousNearIds[branch] = new Set(observation.rows.filter(row => row.kind === 'world-near').map(row => row.id));
      for (const key of Object.keys(nearEntrySectors) as Sector[]) {
        nearEntrySectors[key] += observation.nearEntrySectors[key];
        branchNearEntrySectors[branch]![key] += observation.nearEntrySectors[key];
        nearEntries += observation.nearEntrySectors[key];
      }
    }
    const baseline = observations[0]!, counterfactual = observations[1]!;
    const comparison = compareAmbientFrames(baseline, counterfactual);
    const captureRows = (observation: AmbientFrame): AmbientFrame => frame === 0 || frame === 479
      ? observation
      : { ...observation, rowsScope: 'entries-and-eight-cpu-witnesses',
        rows: observation.rows.filter(row => row.enteredNearPose || row.kind === 'cpu' && row.id < 8) };
    frames.push({ baseline: captureRows(baseline), counterfactual: captureRows(counterfactual), comparison });
    failures.push(...comparison.failures.map(failure => `frame${frame}: ${failure}`));
    comparedCpuRows += comparison.cpuRows; comparedWorldNearRows += comparison.worldNearRows; comparedNativeRows += comparison.nativeRows;
    for (const observation of observations) {
      minNearPoseSectorCount = Math.min(minNearPoseSectorCount, ...Object.values(observation.nearPoseSectors));
      minWorldCount = Math.min(minWorldCount, observation.worldCount);
    }
  }
  const first = new Map(frames[0]!.baseline.rows.map(row => [row.id, row]));
  const movedSources = frames.at(-1)!.baseline.rows.filter(row => {
    const initial = first.get(row.id);
    return initial !== undefined && new Vector3(...initial.position).distanceTo(new Vector3(...row.position)) > 0.01;
  }).length;
  return { warmupUpdates, frames, failures, comparedCpuRows, comparedWorldNearRows, comparedNativeRows, movedSources,
    minNearPoseSectorCount, minWorldCount, nearEntries, nearEntrySectors, branchNearEntrySectors };
}
