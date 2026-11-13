import { skyMath as Math } from './pinnedMath';
import type { TrafficForecastPoint, TrafficForecastSample } from './trafficForecast';
export const SHARED_TRAFFIC_LIMITS = Object.freeze({
  neighbors: 128, actors: 16, horizonSteps: 138, discoverySteps: 54,
  stepS: 1 / 30, localPairRadiusM: 96, npcOffsetM: 32,
  maxEdges: 2040, solverSweeps: 6, proposals: 16, fullTables: 128,
  solverSafetySegmentChecks: 65536,
  cellVisits: 4096, curveVisits: 32768, sourceRowsVisited: 65536,
  boundsTests: 524288, planningPositionEvaluations: 144384, guardPositionEvaluations: 4096,
});
export type NeighborhoodWorkLimit = 'cell-visits' | 'curve-visits' | 'source-rows' | 'bounds-tests' | 'candidate-tables' | 'position-evaluations' | 'solver-segments';
export type NeighborhoodStatus = 'complete' | 'no-target' | 'unchanged' | 'neighbor-capacity' | 'actor-capacity' | 'work-limit';
export type NeighborhoodCoverage = 'full' | 'discovery-certified' | 'discovery-unchanged' | 'incomplete';
export interface MotionBoundCertificate {
  readonly tick: number;
  readonly a: number;
  readonly b: number;
  readonly segment: number;
  readonly fraction: number;
  readonly baselineDistanceM: number;
  readonly maximumAdditionalM: number;
  readonly requiredM: number;
  readonly beforeA: readonly [
    number,
    number,
    number
  ];
  readonly afterA: readonly [
    number,
    number,
    number
  ];
  readonly beforeB: readonly [
    number,
    number,
    number
  ];
  readonly afterB: readonly [
    number,
    number,
    number
  ];
  readonly newNpcA: boolean;
  readonly newNpcB: boolean;
  readonly playerAllowed: boolean;
  readonly npcPulseGain: number;
  readonly npcAdditionalAM: number;
  readonly npcAdditionalBM: number;
  readonly playerAdditionalM: number;
  readonly roundingMarginM: number;
}
export interface NeighborhoodCounts {
  transactions: number;
  arcBinTests: number;
  cellVisits: number;
  curveVisits: number;
  sourceRowsVisited: number;
  boundsTests: number;
  uniqueCandidates: number;
  positionEvaluations: number;
  tableSamples: number;
  knotSamples: number;
  retainedSources: number;
  discoveryPairs: number;
  discoverySegmentChecks: number;
  deferredNpcPairs: number;
  mandatoryPlayerActors: number;
  recruitedNpcOnlyActors: number;
  preexistingNpcPairs: number;
  playerThreats: number;
  ownedFutureHazards: number;
  peerDiscoveryDeferred: number;
  infeasibleCertificates: number;
  edgesTested: number;
  retainedEdges: number;
  reusedGraphEdges: number;
  graphBlockTests: number;
  graphBoundsSamples: number;
  deferredUnchangedHazards: number;
  safetySegmentChecks: number;
  groups: number;
  plans: number;
  staticSweeps: number;
  solverSweeps: number;
  proposalCount: number;
}
export function emptyNeighborhoodCounts(): NeighborhoodCounts {
  return { transactions: 0, arcBinTests: 0, cellVisits: 0, curveVisits: 0, sourceRowsVisited: 0,
    boundsTests: 0, uniqueCandidates: 0, positionEvaluations: 0, tableSamples: 0,
    knotSamples: 0,
    retainedSources: 0, discoveryPairs: 0, discoverySegmentChecks: 0,
    deferredNpcPairs: 0, mandatoryPlayerActors: 0, recruitedNpcOnlyActors: 0,
    preexistingNpcPairs: 0,
    playerThreats: 0, ownedFutureHazards: 0, peerDiscoveryDeferred: 0,
    infeasibleCertificates: 0,
    edgesTested: 0, retainedEdges: 0, reusedGraphEdges: 0, graphBlockTests: 0, graphBoundsSamples: 0, deferredUnchangedHazards: 0, safetySegmentChecks: 0,
    groups: 0, plans: 0, staticSweeps: 0, solverSweeps: 0, proposalCount: 0 };
}
export interface AcceptedActorOffsets {
  readonly id: number;
  readonly offsets: Float64Array;
  readonly remainingSteps?: number;
  readonly position?: TrafficForecastPoint;
}
interface NeighborhoodGeometry {
  readonly tick: number;
  readonly playerPath: Float64Array;
  readonly playerRadiusM: number;
  readonly accepted: readonly AcceptedActorOffsets[];
}
export interface NeighborhoodView {
  readonly tick: number;
  readonly steps: 1 | 138;
  readonly count: number;
  readonly ids: Int32Array;
  readonly nominal: Float64Array;
  readonly accepted: Float64Array;
  readonly radiusM: Float64Array;
  readonly errorM: Float64Array;
  readonly segmentErrorM: Float64Array;
}
interface SelectedActors {
  readonly count: number;
  readonly ids: Int32Array;
}
export type ActorSelection = (SelectedActors & {
  readonly status: 'complete';
}) | (SelectedActors & {
  readonly status: 'no-target';
  readonly certificate: MotionBoundCertificate;
}) | (SelectedActors & {
  readonly status: 'unchanged';
  readonly playerThreats: 0;
  readonly ownedFutureHazards: 0;
}) | {
  readonly status: 'actor-capacity';
};
export type SelectActors = (view: NeighborhoodView) => ActorSelection;
export type TrafficNeighborhoodRequest = (NeighborhoodGeometry & {
  readonly kind: 'plan';
  readonly selectActors: SelectActors;
}) | (NeighborhoodGeometry & {
  readonly kind: 'guard';
});
interface NeighborhoodResultData {
  readonly view: NeighborhoodView;
  readonly actorCount: number;
  readonly actorSlots: Int16Array;
  readonly actorIds: Int32Array;
  readonly counts: NeighborhoodCounts;
}
export type TrafficNeighborhoodResult = NeighborhoodResultData & ({
  readonly status: 'complete';
  readonly coverage: 'full';
  readonly limitReason: null;
  readonly certificate: null;
} | {
  readonly status: 'no-target';
  readonly coverage: 'discovery-certified';
  readonly limitReason: null;
  readonly certificate: MotionBoundCertificate;
} | {
  readonly status: 'unchanged';
  readonly coverage: 'discovery-unchanged';
  readonly limitReason: null;
  readonly certificate: null;
} | {
  readonly status: 'neighbor-capacity' | 'actor-capacity';
  readonly coverage: 'incomplete';
  readonly limitReason: null;
  readonly certificate: null;
} | {
  readonly status: 'work-limit';
  readonly coverage: 'incomplete';
  readonly limitReason: NeighborhoodWorkLimit;
  readonly certificate: null;
});
export interface TrafficNeighborhoodRegion {
  readonly path: Float64Array;
  readonly steps: number;
  readonly radiusM: number;
}
export interface TrafficNeighborhoodSource {
  sample(id: number, timeS: number, out: TrafficForecastSample): void;
  position(id: number, timeS: number, out: TrafficForecastPoint): void;
  radiusM(id: number): number;
  segmentErrorM(id: number, durationS: number, timeS: number): number;
}
export interface TrafficNeighborhoodBackend extends TrafficNeighborhoodSource {
  visit(regions: readonly TrafficNeighborhoodRegion[], timeS: number, workspace: TrafficNeighborhoodWorkspace, candidate: (id: number) => void): void;
}
export class NeighborhoodWorkStopped extends Error {
  constructor(readonly reason: NeighborhoodWorkLimit) { super(`SKYRIVER_TRAFFIC_NEIGHBORHOOD_WORK:${reason}`); }
}
export function neighborhoodWork(workspace: TrafficNeighborhoodWorkspace, field: 'cellVisits' | 'curveVisits' | 'sourceRowsVisited' | 'boundsTests' | 'positionEvaluations' | 'safetySegmentChecks', amount = 1): void {
  const counts = workspace.counts;
  switch (field) {
    case 'cellVisits':
      if (counts.cellVisits + amount > SHARED_TRAFFIC_LIMITS.cellVisits)
        throw new NeighborhoodWorkStopped('cell-visits');
      counts.cellVisits += amount;
      return;
    case 'curveVisits':
      if (counts.curveVisits + amount > SHARED_TRAFFIC_LIMITS.curveVisits)
        throw new NeighborhoodWorkStopped('curve-visits');
      counts.curveVisits += amount;
      return;
    case 'sourceRowsVisited':
      if (counts.sourceRowsVisited + amount > SHARED_TRAFFIC_LIMITS.sourceRowsVisited)
        throw new NeighborhoodWorkStopped('source-rows');
      counts.sourceRowsVisited += amount;
      return;
    case 'boundsTests':
      if (counts.boundsTests + amount > SHARED_TRAFFIC_LIMITS.boundsTests)
        throw new NeighborhoodWorkStopped('bounds-tests');
      counts.boundsTests += amount;
      return;
    case 'safetySegmentChecks':
      if (counts.safetySegmentChecks + amount > SHARED_TRAFFIC_LIMITS.solverSafetySegmentChecks)
        throw new NeighborhoodWorkStopped('solver-segments');
      counts.safetySegmentChecks += amount;
      return;
    case 'positionEvaluations': {
      const limit = workspace.steps === 1 ? SHARED_TRAFFIC_LIMITS.guardPositionEvaluations : SHARED_TRAFFIC_LIMITS.planningPositionEvaluations;
      if (counts.positionEvaluations + amount > limit)
        throw new NeighborhoodWorkStopped('position-evaluations');
      counts.positionEvaluations += amount;
      return;
    }
  }
}
/** The table and result remain owned by this workspace until its next neighborhood call. */
export class TrafficNeighborhoodWorkspace {
  readonly capacity = 128 as const;
  readonly sourceSlots: Int32Array;
  readonly batchSeen: Uint8Array;
  readonly candidateIds = new Int32Array(SHARED_TRAFFIC_LIMITS.sourceRowsVisited);
  readonly fullSlots = new Int32Array(SHARED_TRAFFIC_LIMITS.sourceRowsVisited);
  readonly positions = new Float64Array(SHARED_TRAFFIC_LIMITS.fullTables * 139 * 3);
  readonly errors = new Float64Array(SHARED_TRAFFIC_LIMITS.fullTables * 138);
  readonly samples: TrafficForecastSample[] = [];
  readonly retained = new Uint8Array(SHARED_TRAFFIC_LIMITS.sourceRowsVisited);
  positionKeys = new Int32Array(262144);
  positionValues = new Float64Array(262144 * 3);
  positionMask = 0;
  readonly stackStart = new Int16Array(32);
  readonly stackEnd = new Int16Array(32);
  readonly stackNode = new Int16Array(32);
  readonly groupBounds = new WeakMap<readonly TrafficNeighborhoodRegion[], {
    steps: number;
    boxes: Float64Array;
    valid: Uint8Array;
  }>();
  readonly batchBoundsPool = [
    { steps: 0, boxes: new Float64Array(512 * 6), valid: new Uint8Array(512) },
    { steps: 0, boxes: new Float64Array(512 * 6), valid: new Uint8Array(512) },
  ];
  batchBoundsUsed = 0;
  readonly ids = new Int32Array(128);
  readonly nominal = new Float64Array(128 * 139 * 3);
  readonly accepted = new Float64Array(128 * 139 * 3);
  readonly radiusM = new Float64Array(128);
  readonly errorM = new Float64Array(128);
  readonly segmentErrorM = new Float64Array(128 * 138);
  readonly actorSlots = new Int16Array(16);
  readonly selectedIds = new Int32Array(16);
  readonly regions: TrafficNeighborhoodRegion[] = [];
  readonly point = { x: 0, y: 0, z: 0 };
  counts = emptyNeighborhoodCounts();
  steps: 1 | 138 = 138;
  candidateCount = 0;
  fullCount = 0;
  retainedCount = 0;
  status: NeighborhoodStatus = 'complete';
  limitReason: NeighborhoodWorkLimit | null = null;
  constructor(readonly sourceCount: number) {
    if (!Number.isInteger(sourceCount) || sourceCount < 0 || sourceCount > 0x7fffffff) {
      throw new Error('SKYRIVER_TRAFFIC_NEIGHBORHOOD_SOURCE_COUNT');
    }
    this.sourceSlots = new Int32Array(sourceCount);
    this.batchSeen = new Uint8Array(sourceCount);
  }
}
const prewarmedWorkspaces: TrafficNeighborhoodWorkspace[] = [];

export function prewarmTrafficNeighborhoodWorkspaces(sourceCount: number, count = 2): void {
  while (prewarmedWorkspaces.length < count) {
    prewarmedWorkspaces.push(new TrafficNeighborhoodWorkspace(sourceCount));
  }
}

export function createTrafficNeighborhoodWorkspace(sourceCount: number): TrafficNeighborhoodWorkspace {
  for (let i = 0; i < prewarmedWorkspaces.length; i++) {
    if (prewarmedWorkspaces[i]!.sourceCount === sourceCount) {
      return prewarmedWorkspaces.splice(i, 1)[0]!;
    }
  }
  return new TrafficNeighborhoodWorkspace(sourceCount);
}
export function relativeChordDistanceSquared(ax: number, ay: number, az: number, bx: number, by: number, bz: number): number {
  const dx = bx - ax, dy = by - ay, dz = bz - az;
  const v = dx * dx + dy * dy + dz * dz;
  const t = v > 1e-20 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy + az * dz) / v)) : 0;
  return (ax + t * dx) ** 2 + (ay + t * dy) ** 2 + (az + t * dz) ** 2;
}
function pointSlot(workspace: TrafficNeighborhoodWorkspace, id: number, s: number): number {
  const key = id * 139 + s + 1, mask = workspace.positionMask;
  let slot = Math.imul(key, 0x9e3779b1) & mask;
  while (workspace.positionKeys[slot] !== 0 && workspace.positionKeys[slot] !== key)
    slot = (slot + 1) & mask;
  return slot;
}
function cachedPoint(backend: TrafficNeighborhoodBackend, workspace: TrafficNeighborhoodWorkspace, id: number, s: number, timeS: number): number {
  const slot = pointSlot(workspace, id, s);
  if (!workspace.positionKeys[slot]) {
    neighborhoodWork(workspace, 'positionEvaluations');
    backend.position(id, timeS + s / 30, workspace.point);
    workspace.positionKeys[slot] = id * 139 + s + 1;
    workspace.positionValues[slot * 3] = workspace.point.x;
    workspace.positionValues[slot * 3 + 1] = workspace.point.y;
    workspace.positionValues[slot * 3 + 2] = workspace.point.z;
    workspace.counts.knotSamples++;
  }
  return slot * 3;
}
function sourceTable(backend: TrafficNeighborhoodBackend, workspace: TrafficNeighborhoodWorkspace, id: number, timeS: number): number {
  if (!Number.isInteger(id) || id < 0 || id >= workspace.sourceCount) {
    throw new Error(`SKYRIVER_TRAFFIC_NEIGHBORHOOD_SOURCE:${id}`);
  }
  const cached = workspace.sourceSlots[id]!;
  if (cached >= 0)
    return cached;
  if (workspace.candidateCount === workspace.candidateIds.length)
    throw new NeighborhoodWorkStopped('candidate-tables');
  const slot = workspace.candidateCount++;
  workspace.counts.uniqueCandidates++;
  workspace.sourceSlots[id] = slot;
  workspace.candidateIds[slot] = id;
  let sample = workspace.samples[slot];
  if (!sample) {
    sample = { id: -1, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, radiusM: 0, errorM: 0,
      accelerationBoundMps2: 0, sourceStream: -1, sourceOrigin: 0 };
    workspace.samples[slot] = sample;
  }
  sample.id = id;
  sample.radiusM = backend.radiusM(id);
  sample.errorM = backend.segmentErrorM(id, 0, timeS);
  return slot;
}
function groupBounds(workspace: TrafficNeighborhoodWorkspace, regions: readonly TrafficNeighborhoodRegion[]): {
  steps: number;
  boxes: Float64Array;
  valid: Uint8Array;
} {
  const held = workspace.groupBounds.get(regions);
  if (held)
    return held;
  const pooled = workspace.batchBoundsPool[workspace.batchBoundsUsed++];
  const result = pooled
    ? (pooled.steps = Math.max(...regions.map(region => region.steps)), pooled.valid.fill(0), pooled)
    : { steps: Math.max(...regions.map(region => region.steps)), boxes: new Float64Array(512 * 6), valid: new Uint8Array(512) };
  const build = (lo: number, hi: number, node: number): void => {
    const base = node * 6;
    for (let axis = 0; axis < 3; axis++) {
      result.boxes[base + axis] = Infinity;
      result.boxes[base + 3 + axis] = -Infinity;
    }
    for (const region of regions) {
      neighborhoodWork(workspace, 'boundsTests');
      if (lo >= region.steps)
        continue;
      result.valid[node] = 1;
      for (let s = lo; s <= Math.min(hi, region.steps); s++)
        for (let axis = 0; axis < 3; axis++) {
          const value = region.path[s * 3 + axis]!;
          result.boxes[base + axis] = Math.min(result.boxes[base + axis]!, value - region.radiusM);
          result.boxes[base + 3 + axis] = Math.max(result.boxes[base + 3 + axis]!, value + region.radiusM);
        }
    }
    if (hi - lo > 1) {
      const mid = (lo + hi) >>> 1;
      build(lo, mid, node * 2);
      build(mid, hi, node * 2 + 1);
    }
  };
  build(0, result.steps, 1);
  workspace.groupBounds.set(regions, result);
  return result;
}
function groupMember(backend: TrafficNeighborhoodBackend, workspace: TrafficNeighborhoodWorkspace, slot: number, regions: readonly TrafficNeighborhoodRegion[], timeS: number): boolean {
  const group = groupBounds(workspace, regions), sample = workspace.samples[slot]!, values = workspace.positionValues;
  let size = 1;
  workspace.stackStart[0] = 0;
  workspace.stackEnd[0] = group.steps;
  workspace.stackNode[0] = 1;
  while (size) {
    size--;
    const lo = workspace.stackStart[size]!, hi = workspace.stackEnd[size]!, node = workspace.stackNode[size]!;
    if (!group.valid[node])
      continue;
    neighborhoodWork(workspace, 'boundsTests');
    const a = cachedPoint(backend, workspace, sample.id, lo, timeS), b = cachedPoint(backend, workspace, sample.id, hi, timeS);
    const padding = sample.radiusM + sample.errorM + backend.segmentErrorM(sample.id, (hi - lo) / 30, timeS + hi / 30) + 0.02;
    let enter = 0, exit = 1;
    for (let axis = 0; axis < 3; axis++) {
      const delta = values[b + axis]! - values[a + axis]!;
      const min = group.boxes[node * 6 + axis]! - padding - values[a + axis]!;
      const max = group.boxes[node * 6 + axis + 3]! + padding - values[a + axis]!;
      if (delta === 0) {
        if (min > 0 || max < 0) {
          enter = 2;
          break;
        }
      }
      else {
        enter = Math.max(enter, Math.min(min / delta, max / delta));
        exit = Math.min(exit, Math.max(min / delta, max / delta));
      }
      if (enter > exit)
        break;
    }
    if (enter > exit)
      continue;
    if (hi - lo === 1) {
      for (const region of regions) {
        if (lo >= region.steps)
          continue;
        neighborhoodWork(workspace, 'boundsTests');
        const ai = lo * 3, bi = hi * 3;
        const radius = padding + region.radiusM;
        if (relativeChordDistanceSquared(values[a]! - region.path[ai]!, values[a + 1]! - region.path[ai + 1]!, values[a + 2]! - region.path[ai + 2]!, values[b]! - region.path[bi]!, values[b + 1]! - region.path[bi + 1]!, values[b + 2]! - region.path[bi + 2]!) <= radius * radius)
          return true;
      }
      continue;
    }
    const mid = (lo + hi) >>> 1;
    workspace.stackStart[size] = mid;
    workspace.stackEnd[size] = hi;
    workspace.stackNode[size] = node * 2 + 1;
    workspace.stackStart[size + 1] = lo;
    workspace.stackEnd[size + 1] = mid;
    workspace.stackNode[size + 1] = node * 2;
    size += 2;
  }
  return false;
}
function retain(backend: TrafficNeighborhoodBackend, workspace: TrafficNeighborhoodWorkspace, slot: number, timeS: number): void {
  if (workspace.retained[slot])
    return;
  if (workspace.retainedCount === 128) {
    workspace.status = 'neighbor-capacity';
    return;
  }
  if (workspace.fullCount === SHARED_TRAFFIC_LIMITS.fullTables)
    throw new NeighborhoodWorkStopped('candidate-tables');
  const full = workspace.fullCount++, stride = (workspace.steps + 1) * 3, id = workspace.candidateIds[slot]!;
  workspace.fullSlots[slot] = full;
  for (let s = 0; s <= workspace.steps; s++) {
    const cached = cachedPoint(backend, workspace, id, s, timeS), at = full * stride + s * 3;
    workspace.positions[at] = workspace.positionValues[cached]!;
    workspace.positions[at + 1] = workspace.positionValues[cached + 1]!;
    workspace.positions[at + 2] = workspace.positionValues[cached + 2]!;
    workspace.counts.tableSamples++;
    if (s)
      workspace.errors[full * workspace.steps + s - 1] = backend.segmentErrorM(id, 1 / 30, timeS + s / 30);
  }
  const sample = workspace.samples[slot]!, start = full * stride;
  sample.x = workspace.positions[start]!;
  sample.y = workspace.positions[start + 1]!;
  sample.z = workspace.positions[start + 2]!;
  sample.vx = (workspace.positions[start + 3]! - sample.x) * 30;
  sample.vy = (workspace.positions[start + 4]! - sample.y) * 30;
  sample.vz = (workspace.positions[start + 5]! - sample.z) * 30;
  workspace.retained[slot] = 1;
  workspace.retainedCount++;
}
function copyView(request: TrafficNeighborhoodRequest, workspace: TrafficNeighborhoodWorkspace): NeighborhoodView {
  let count = 0;
  for (let slot = 0; slot < workspace.candidateCount; slot++) {
    if (workspace.retained[slot])
      workspace.ids[count++] = workspace.candidateIds[slot]!;
  }
  workspace.ids.subarray(0, count).sort();
  const stride = (workspace.steps + 1) * 3;
  for (let row = 0; row < count; row++) {
    const id = workspace.ids[row]!, slot = workspace.sourceSlots[id]!;
    const full = workspace.fullSlots[slot]!, from = full * stride, to = row * stride;
    const nominal = workspace.positions.subarray(from, from + stride);
    workspace.nominal.set(nominal, to);
    workspace.accepted.set(nominal, to);
    const actor = request.accepted.find(value => value.id === id);
    if (actor) {
      for (let n = 0; n < stride; n++)
        workspace.accepted[to + n] += actor.offsets[n]!;
      if (actor.position) {
        workspace.accepted[to] = actor.position.x;
        workspace.accepted[to + 1] = actor.position.y;
        workspace.accepted[to + 2] = actor.position.z;
      }
    }
    workspace.radiusM[row] = workspace.samples[slot]!.radiusM;
    workspace.errorM[row] = workspace.samples[slot]!.errorM;
    workspace.segmentErrorM.set(workspace.errors.subarray(full * workspace.steps, (full + 1) * workspace.steps), row * workspace.steps);
  }
  workspace.counts.retainedSources = count;
  return { tick: request.tick, steps: workspace.steps, count, ids: workspace.ids,
    nominal: workspace.nominal, accepted: workspace.accepted,
    radiusM: workspace.radiusM, errorM: workspace.errorM, segmentErrorM: workspace.segmentErrorM };
}
function ownPathPadding(view: NeighborhoodView, row: number): number {
  let error = view.errorM[row]!;
  for (let s = 0; s < view.steps; s++)
    error = Math.max(error, view.errorM[row]! + view.segmentErrorM[row * view.steps + s]!);
  return error;
}
export function collectTrafficNeighborhood(backend: TrafficNeighborhoodBackend, request: TrafficNeighborhoodRequest, workspace: TrafficNeighborhoodWorkspace): TrafficNeighborhoodResult {
  const steps = request.kind === 'guard' ? 1 : 138;
  if (!Number.isInteger(request.tick) || request.tick < 1 || request.playerPath.length !== (steps + 1) * 3
    || !Number.isFinite(request.playerRadiusM) || request.playerRadiusM <= 0)
    throw new Error('SKYRIVER_TRAFFIC_NEIGHBORHOOD_REQUEST');
  workspace.steps = steps;
  workspace.sourceSlots.fill(-1);
  workspace.retained.fill(0);
  workspace.batchSeen.fill(0);
  workspace.fullSlots.fill(-1);
  workspace.fullCount = 0;
  const cacheSize = steps === 1 ? 8192 : 262144;
  if (workspace.positionKeys.length < cacheSize) {
    workspace.positionKeys = new Int32Array(cacheSize);
    workspace.positionValues = new Float64Array(cacheSize * 3);
  }
  workspace.positionMask = cacheSize - 1;
  workspace.positionKeys.fill(0, 0, cacheSize);
  workspace.batchBoundsUsed = 0;
  workspace.candidateCount = 0;
  workspace.retainedCount = 0;
  workspace.status = 'complete';
  workspace.limitReason = null;
  workspace.regions.length = 0;
  workspace.counts = emptyNeighborhoodCounts();
  workspace.counts.transactions = 1;
  const timeS = (request.tick - 1) / 30;
  let view: NeighborhoodView = { tick: request.tick, steps, count: 0, ids: workspace.ids,
    nominal: workspace.nominal, accepted: workspace.accepted, radiusM: workspace.radiusM,
    errorM: workspace.errorM, segmentErrorM: workspace.segmentErrorM };
  let actorCount = 0;
  let coverage: NeighborhoodCoverage = 'incomplete';
  let certificate: MotionBoundCertificate | null = null;
  try {
    if (request.accepted.length > 16)
      workspace.status = 'actor-capacity';
    workspace.regions.push({ path: request.playerPath, steps: request.kind === 'plan' ? 54 : 1,
      radiusM: request.kind === 'plan' ? 96 + request.playerRadiusM : request.playerRadiusM + 2.06 });
    for (const actor of request.accepted) {
      if (actor.offsets.length !== (steps + 1) * 3)
        throw new Error('SKYRIVER_TRAFFIC_NEIGHBORHOOD_ACCEPTED');
      const slot = sourceTable(backend, workspace, actor.id, timeS);
      retain(backend, workspace, slot, timeS);
    }
    view = copyView(request, workspace);
    for (const actor of request.accepted) {
      const row = view.ids.subarray(0, view.count).indexOf(actor.id), stride = (steps + 1) * 3;
      if (row >= 0)
        workspace.regions.push({ path: workspace.accepted.slice(row * stride, (row + 1) * stride),
          steps: request.kind === 'guard' ? 1 : Math.min(54, actor.remainingSteps ?? 54),
          radiusM: view.radiusM[row]! + ownPathPadding(view, row) + 2.06 });
    }
    let batch = 1;
    let activeRegions: readonly TrafficNeighborhoodRegion[] = workspace.regions.slice();
    const visit = (id: number): void => {
      if (workspace.status !== 'complete')
        return;
      if (workspace.batchSeen[id] === batch)
        return;
      workspace.batchSeen[id] = batch;
      const slot = sourceTable(backend, workspace, id, timeS);
      if (workspace.retained[slot])
        return;
      if (groupMember(backend, workspace, slot, activeRegions, timeS))
        retain(backend, workspace, slot, timeS);
    };
    if (workspace.status === 'complete')
      backend.visit(workspace.regions, timeS, workspace, visit);
    view = copyView(request, workspace);
    if (request.kind === 'plan' && workspace.status === 'complete') {
      const selection = request.selectActors(view);
      if (selection.status === 'actor-capacity')
        workspace.status = selection.status;
      else if (selection.count > 16 || selection.count < request.accepted.length)
        workspace.status = 'actor-capacity';
      else {
        actorCount = selection.count;
        workspace.selectedIds.set(selection.ids.subarray(0, actorCount));
        const selected = workspace.selectedIds.subarray(0, actorCount);
        for (let n = 0; n < actorCount; n++) {
          const id = selected[n]!, row = view.ids.subarray(0, view.count).indexOf(id);
          if (row < 0 || selected.subarray(0, n).includes(id))
            throw new Error(`SKYRIVER_TRAFFIC_NEIGHBORHOOD_ACTOR:${id}`);
          workspace.actorSlots[n] = row;
        }
        if (request.accepted.some(actor => !selected.includes(actor.id)))
          throw new Error('SKYRIVER_TRAFFIC_NEIGHBORHOOD_OWNERSHIP');
        if (selection.status === 'unchanged') {
          if (actorCount !== request.accepted.length || selection.playerThreats !== 0 || selection.ownedFutureHazards !== 0)
            throw new Error('SKYRIVER_TRAFFIC_NEIGHBORHOOD_UNCHANGED');
          workspace.status = 'unchanged';
          coverage = 'discovery-unchanged';
        }
        else if (selection.status === 'no-target') {
          workspace.status = 'no-target';
          certificate = selection.certificate;
          coverage = 'discovery-certified';
        }
        else {
          const stride = 139 * 3;
          const expanded: TrafficNeighborhoodRegion[] = [{ path: request.playerPath, steps: 138,
              radiusM: request.playerRadiusM + 8 + 2.06 }];
          for (let n = 0; n < actorCount; n++) {
            const row = workspace.actorSlots[n]!, owned = request.accepted.some(actor => actor.id === selected[n]);
            expanded.push({ path: workspace.accepted.slice(row * stride, (row + 1) * stride), steps: 138,
              radiusM: view.radiusM[row]! + ownPathPadding(view, row) + (owned ? 0 : 32) + 2.06 });
          }
          workspace.regions.push(...expanded);
          activeRegions = expanded;
          batch = 2;
          backend.visit(expanded, timeS, workspace, visit);
          // Recheck cached candidates against the new observer regions.
          for (let slot = 0; slot < workspace.candidateCount && workspace.status === 'complete'; slot++) {
            if (!workspace.retained[slot])
              visit(workspace.candidateIds[slot]!);
          }
          view = copyView(request, workspace);
          for (let n = 0; n < actorCount; n++)
            workspace.actorSlots[n] = view.ids.subarray(0, view.count).indexOf(selected[n]!);
          if (workspace.status === 'complete')
            coverage = 'full';
        }
      }
    }
    else if (request.kind === 'guard') {
      actorCount = request.accepted.length;
      coverage = workspace.status === 'complete' ? 'full' : 'incomplete';
      workspace.selectedIds.set(request.accepted.map(actor => actor.id));
      for (let n = 0; n < actorCount; n++)
        workspace.actorSlots[n] = view.ids.subarray(0, view.count).indexOf(request.accepted[n]!.id);
    }
  }
  catch (error) {
    if (!(error instanceof NeighborhoodWorkStopped))
      throw error;
    workspace.status = 'work-limit';
    workspace.limitReason = error.reason;
    view = copyView(request, workspace);
  }
  return finishTrafficNeighborhood(workspace, view, actorCount, coverage, certificate);
}
function finishTrafficNeighborhood(workspace: TrafficNeighborhoodWorkspace, view: NeighborhoodView, actorCount: number, coverage: NeighborhoodCoverage, certificate: MotionBoundCertificate | null): TrafficNeighborhoodResult {
  const result = { view, actorCount, actorSlots: workspace.actorSlots, actorIds: workspace.selectedIds, counts: workspace.counts };
  switch (workspace.status) {
    case 'complete':
      if (coverage !== 'full')
        throw new Error('SKYRIVER_TRAFFIC_NEIGHBORHOOD_COVERAGE');
      return { ...result, status: 'complete', coverage, limitReason: null, certificate: null };
    case 'no-target':
      if (!certificate)
        throw new Error('SKYRIVER_TRAFFIC_NEIGHBORHOOD_CERTIFICATE');
      return { ...result, status: 'no-target', coverage: 'discovery-certified', limitReason: null, certificate };
    case 'unchanged':
      return { ...result, status: 'unchanged', coverage: 'discovery-unchanged', limitReason: null, certificate: null };
    case 'work-limit':
      if (!workspace.limitReason)
        throw new Error('SKYRIVER_TRAFFIC_NEIGHBORHOOD_WORK_REASON');
      return { ...result, status: 'work-limit', coverage: 'incomplete', limitReason: workspace.limitReason, certificate: null };
    case 'neighbor-capacity':
    case 'actor-capacity':
      return { ...result, status: workspace.status, coverage: 'incomplete', limitReason: null, certificate: null };
  }
}
/** Finite providers reveal only their current known IDs. The closure owns no table storage. */
export function createFiniteTrafficNeighborhood(sourceIds: readonly number[], source: TrafficNeighborhoodSource): (request: TrafficNeighborhoodRequest, workspace: TrafficNeighborhoodWorkspace) => TrafficNeighborhoodResult {
  const backend: TrafficNeighborhoodBackend = {
    sample: (id, timeS, out) => source.sample(id, timeS, out),
    position: (id, timeS, out) => source.position(id, timeS, out),
    radiusM: id => source.radiusM(id),
    segmentErrorM: (id, durationS, timeS) => source.segmentErrorM(id, durationS, timeS),
    visit(_regions, _timeS, workspace, candidate) {
      for (const id of sourceIds) {
        neighborhoodWork(workspace, 'sourceRowsVisited');
        candidate(id);
      }
    }
  };
  return (request, workspace) => collectTrafficNeighborhood(backend, request, workspace);
}
