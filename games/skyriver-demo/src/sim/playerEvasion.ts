/** Shared fixed-tick traffic planning. */
import { isCadenceTick } from '@series-inc/rundot-syncplay';
import { skyMath as Math } from '../world/pinnedMath';
import { SKYRIVER_SHUTTLE_CONTACT_RADIUS_M as PLAYER_RADIUS } from '../world/contactRadii';
import { newTrafficForecastSample, type TrafficForecast } from '../world/trafficForecast';
import {
  createTrafficNeighborhoodWorkspace,
  neighborhoodWork,
  NeighborhoodWorkStopped,
  emptyNeighborhoodCounts,
  relativeChordDistanceSquared,
  type ActorSelection,
  type NeighborhoodCounts,
  type NeighborhoodCoverage,
  type MotionBoundCertificate,
  type NeighborhoodStatus,
  type NeighborhoodView,
  type NeighborhoodWorkLimit,
  type TrafficNeighborhoodResult,
  type TrafficNeighborhoodWorkspace,
} from '../world/trafficNeighborhood';
import type { SkyriverSolidQuery } from '../world/solidQuery';
import { acceptedEvasionCorridors } from './evasionCorridor';
import { currentEvasionThreats } from './evasionThreat';
export const EVASION_MAX_PARTICIPANTS = 16, EVASION_SENSE_CAPACITY = 128, EVASION_PLAN_CADENCE_TICKS = 3;
const DT = 1 / 30, MARGIN = 2.06;
const CERTIFICATE_STEPS = [32, 112, 1, 54, 138] as const;
const GRAPH_BLOCK_STEPS = 8, GRAPH_BLOCKS = 18, GRAPH_BOUND_STRIDE = 7;
const q = (n: number): number => Math.round(n * 1e6) / 1e6;
const clamp = (n: number, a: number, b: number): number => Math.max(a, Math.min(b, n));
const norm = (x: number, y: number, z: number): number => Math.sqrt(x * x + y * y + z * z);
export interface EvasionParticipant {
  readonly id: number;
  readonly startTick: number;
  readonly targetX: number;
  readonly targetY: number;
  readonly targetZ: number;
  readonly previousX: number;
  readonly previousY: number;
  readonly previousZ: number;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly vx: number;
  readonly vy: number;
  readonly vz: number;
}
interface Common {
  /** The v5 checkpoint retains this field. Actor leases and player pulses control planning. */
  readonly cooldownUntil: number;
  readonly startTick: number;
  readonly targetX: number;
  readonly targetY: number;
  readonly targetZ: number;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly vx: number;
  readonly vy: number;
  readonly vz: number;
  readonly ax: number;
  readonly ay: number;
  readonly az: number;
  readonly roll: number;
  readonly participants: readonly EvasionParticipant[];
}
interface ZeroPlayer {
  readonly startTick: 0;
  readonly targetX: 0;
  readonly targetY: 0;
  readonly targetZ: 0;
  readonly x: 0;
  readonly y: 0;
  readonly z: 0;
  readonly vx: 0;
  readonly vy: 0;
  readonly vz: 0;
  readonly ax: 0;
  readonly ay: 0;
  readonly az: 0;
  readonly roll: 0;
}
export type PlayerEvasionState = (ZeroPlayer & {
  readonly kind: 'idle';
  readonly phase: 'idle';
  readonly bankSign: 0;
  readonly cooldownUntil: number;
  readonly participants: readonly [];
}) | (ZeroPlayer & {
  readonly kind: 'npc-only';
  readonly phase: 'idle';
  readonly bankSign: 0;
  readonly cooldownUntil: number;
  readonly participants: readonly [
    EvasionParticipant,
    ...EvasionParticipant[]
  ];
}) | (Common & {
  readonly kind: 'assisted';
  readonly phase: 'depart' | 'hold' | 'recover';
  readonly bankSign: -1 | 1;
});
export type PlayerEvasionPose = Common & {
  readonly kind: 'idle' | 'npc-only' | 'assisted';
  readonly phase: 'idle' | 'depart' | 'hold' | 'recover';
  readonly bankSign: -1 | 0 | 1;
};
const EMPTY: readonly [] = Object.freeze([]);
export function idlePlayerEvasion(cooldownUntil = 0): Extract<PlayerEvasionState, {
  kind: 'idle';
}> {
  return Object.freeze({ kind: 'idle', phase: 'idle', bankSign: 0, cooldownUntil, startTick: 0,
    targetX: 0, targetY: 0, targetZ: 0, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, ax: 0, ay: 0, az: 0, roll: 0, participants: EMPTY });
}
function withoutPlayer(participants: readonly EvasionParticipant[], cooldownUntil: number): PlayerEvasionState {
  const first = participants[0];
  if (!first)
    return idlePlayerEvasion(cooldownUntil);
  const owned: [
    EvasionParticipant,
    ...EvasionParticipant[]
  ] = [first, ...participants.slice(1)];
  return Object.freeze({ ...idlePlayerEvasion(cooldownUntil), kind: 'npc-only', participants: Object.freeze(owned) });
}
export interface EvasionStep {
  readonly tick: number;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly vx: number;
  readonly vy: number;
  readonly vz: number;
  readonly manual: boolean;
  readonly solids: SkyriverSolidQuery;
  readonly forecast: TrafficForecast;
  readonly nominalPath: Float64Array;
}
export interface EvasionPulse {
  p: number;
  v: number;
  a: number;
}
export const PLAYER_EVASION_TIERS = Object.freeze([
  Object.freeze({ distanceM: 2, departureTicks: 18, holdTicks: 6, returnTicks: 18 }),
  Object.freeze({ distanceM: 4, departureTicks: 23, holdTicks: 6, returnTicks: 23 }),
  Object.freeze({ distanceM: 8, departureTicks: 31, holdTicks: 6, returnTicks: 31 }),
]);
function smooth(t: number, d: number, o: EvasionPulse): void {
  const u = clamp(t / d, 0, 1), u2 = u * u;
  o.p = u2 * u * (10 + u * (-15 + 6 * u));
  o.v = 30 * u2 * (1 - u) * (1 - u) / d;
  o.a = 60 * u * (1 - 3 * u + 2 * u2) / (d * d);
}
function pulse(t: number, d: number, h: number, r: number, o: EvasionPulse): void {
  if (t <= 0 || t >= d + h + r) {
    o.p = o.v = o.a = 0;
    return;
  }
  if (t <= d)
    smooth(t, d, o);
  else if (t < d + h) {
    o.p = 1;
    o.v = o.a = 0;
  }
  else {
    smooth(d + h + r - t, r, o);
    o.v = -o.v;
  }
}
/** NPC departure, hold, and return law. */
export function sampleEvasionPulse(t: number, o: EvasionPulse): void { pulse(t, 2.2, .2, 2.2, o); }
export function playerEvasionTier(distanceM: number): typeof PLAYER_EVASION_TIERS[number] {
  if (!Number.isFinite(distanceM) || distanceM < 0 || distanceM > 8.000002)
    throw new Error('SKYRIVER_PLAYER_ASSIST_DISTANCE');
  return PLAYER_EVASION_TIERS[distanceM <= 2.000002 ? 0 : distanceM <= 4.000002 ? 1 : 2]!;
}
export function samplePlayerEvasionPulse(t: number, distanceM: number, o: EvasionPulse): void {
  const k = playerEvasionTier(distanceM);
  pulse(t, k.departureTicks * DT, k.holdTicks * DT, k.returnTicks * DT, o);
}
export function playerEvasionRoll(t: number, distanceM: number, bankSign: -1 | 1): number {
  const k = playerEvasionTier(distanceM), d = k.departureTicks * DT, o = { p: 0, v: 0, a: 0 };
  samplePlayerEvasionPulse(t, distanceM, o);
  return q(-bankSign * Math.min(.6, .8 * d / 3.079201435678004) * o.v / (1.875 / d));
}
export interface SharedTrafficEvidence {
  readonly planningTick: number | null;
  readonly planningStatus: NeighborhoodStatus | 'not-planned';
  readonly planningLimitReason: NeighborhoodWorkLimit | null;
  readonly planning: Readonly<NeighborhoodCounts>;
  readonly guardTick: number | null;
  readonly guardStatus: NeighborhoodStatus | 'not-checked';
  readonly guardLimitReason: NeighborhoodWorkLimit | null;
  readonly guard: Readonly<NeighborhoodCounts>;
  readonly guardConflicts: number;
  readonly guardNewOrWorsenedConflicts: number;
  readonly guardMinimumGapM: number | null;
  readonly unavoidableManualConflict: boolean;
  readonly activeNpcCount: number;
  readonly playerAssistActive: boolean;
  readonly playerOffsetM: number;
  readonly advancePositionEvaluations: number;
  readonly planningCertificate: MotionBoundCertificate | null;
  readonly planningCoverage: NeighborhoodCoverage | null;
  readonly planningActorIds: readonly number[];
}
export type { MotionBoundCertificate } from '../world/trafficNeighborhood';
function certificatePoint(x: number, y: number, z: number): readonly [
  number,
  number,
  number
] {
  const point: [
    number,
    number,
    number
  ] = [x, y, z];
  return Object.freeze(point);
}
export const EMPTY_SHARED_TRAFFIC_EVIDENCE: SharedTrafficEvidence = Object.freeze({
  planningTick: null, planningStatus: 'not-planned', planningLimitReason: null, planning: Object.freeze(emptyNeighborhoodCounts()),
  guardTick: null, guardStatus: 'not-checked', guardLimitReason: null, guard: Object.freeze(emptyNeighborhoodCounts()),
  guardConflicts: 0, guardNewOrWorsenedConflicts: 0, guardMinimumGapM: null, unavoidableManualConflict: false,
  activeNpcCount: 0, playerAssistActive: false, playerOffsetM: 0, advancePositionEvaluations: 0, planningCertificate: null, planningCoverage: null, planningActorIds: Object.freeze([])
});
export class PlayerEvasionCoordinator {
  private planWorkspace: TrafficNeighborhoodWorkspace | null = null;
  private guardWorkspace: TrafficNeighborhoodWorkspace | null = null;
  private readonly playerPath = new Float64Array(417);
  private readonly trialPlayer = new Float64Array(417);
  private readonly trial = new Float64Array(128 * 417);
  private readonly guardPath = new Float64Array(6);
  private readonly baselineGuardPath = new Float64Array(6);
  private readonly baselineGuardAccepted = new Float64Array(128 * 6);
  private readonly initialContacts = new Int8Array(129 * 128);
  private readonly graphIds = new Int32Array(128);
  private readonly graphRowMap = new Int16Array(128);
  private readonly graphWitness = new Int16Array(129 * 128);
  private readonly graphBounds = new Float64Array(129 * GRAPH_BLOCKS * GRAPH_BOUND_STRIDE);
  private graphRows = -1;
  private readonly offsets = Array.from({ length: 16 }, () => new Float64Array(417));
  private readonly shortOffsets = Array.from({ length: 16 }, () => new Float64Array(6));
  private readonly selectedIds = new Int32Array(16);
  private readonly selectedRows = new Int16Array(16);
  private readonly targets = new Float64Array(48);
  private readonly isNew = new Uint8Array(16);
  private readonly rowActor = new Int16Array(128);
  private readonly localRows = new Uint8Array(128 * 55);
  private readonly pairA = new Int16Array(8128);
  private readonly pairB = new Int16Array(8128);
  private readonly pairTime = new Float64Array(8128);
  private readonly pairOrder = new Int32Array(8128);
  private readonly edgeA = new Int16Array(2040);
  private readonly edgeB = new Int16Array(2040);
  private readonly edgeStep = new Int16Array(2040);
  private edgeCount = 0;
  private readonly npcPulse = new Float64Array(139);
  private readonly playerTierBound = new Float64Array(3 * 139);
  private planningCertificate: MotionBoundCertificate | null = null;
  private planningCoverage: NeighborhoodCoverage | null = null;
  private planningActorIds: readonly number[] = Object.freeze([]);
  private allowNewPlayer = false;
  private readonly p = { p: 0, v: 0, a: 0 };
  private readonly source = newTrafficForecastSample();
  private readonly velocityBefore = { x: 0, y: 0, z: 0 };
  private readonly velocityAfter = { x: 0, y: 0, z: 0 };
  private advancePositionEvaluations = 0;
  private previous: PlayerEvasionState = idlePlayerEvasion();
  private planningTick: number | null = null;
  private planningStatus: NeighborhoodStatus | 'not-planned' = 'not-planned';
  private planningLimitReason: NeighborhoodWorkLimit | null = null;
  private planningCounts: Readonly<NeighborhoodCounts> = Object.freeze(emptyNeighborhoodCounts());
  private lastEvidence: SharedTrafficEvidence = Object.freeze({
    planningTick: null, planningStatus: 'not-planned', planningLimitReason: null, planning: this.planningCounts,
    guardTick: null, guardStatus: 'not-checked', guardLimitReason: null, guard: Object.freeze(emptyNeighborhoodCounts()),
    guardConflicts: 0, guardNewOrWorsenedConflicts: 0, guardMinimumGapM: null, unavoidableManualConflict: false,
    activeNpcCount: 0, playerAssistActive: false, playerOffsetM: 0, advancePositionEvaluations: 0, planningCertificate: null, planningCoverage: null, planningActorIds: Object.freeze([])
  });
  constructor() {
    for (let s = 0; s <= 138; s++) {
      sampleEvasionPulse(s * DT, this.p);
      this.npcPulse[s] = this.p.p;
      for (let tierIndex = 0; tierIndex < PLAYER_EVASION_TIERS.length; tierIndex++) {
        const tier = PLAYER_EVASION_TIERS[tierIndex]!;
        samplePlayerEvasionPulse(s * DT, tier.distanceM, this.p);
        this.playerTierBound[tierIndex * 139 + s] = (tier.distanceM + 0.000002) * this.p.p;
      }
    }
  }
  evidence(): SharedTrafficEvidence { return this.lastEvidence; }
  step(previous: PlayerEvasionState, step: EvasionStep): PlayerEvasionState {
    this.advancePositionEvaluations = 0;
    if (!this.planWorkspace || this.planWorkspace.sourceCount !== step.forecast.count) {
      this.planWorkspace = createTrafficNeighborhoodWorkspace(step.forecast.count);
      this.guardWorkspace = createTrafficNeighborhoodWorkspace(step.forecast.count);
    }
    this.previous = previous;
    const selected = isCadenceTick(step.tick, EVASION_PLAN_CADENCE_TICKS) ? this.select(previous, step) : previous;
    let next = selected.kind === 'idle' ? selected : this.advance(selected, step);
    if (next.kind !== 'idle' || previous.kind !== 'idle') {
      const clear = this.guard(previous, next, step);
      if (!clear && selected !== previous)
        next = previous.kind === 'idle' ? previous : this.advance(previous, step);
    }
    else
      this.publish(null, 'not-checked', null, emptyNeighborhoodCounts(), 0, null, false);
    this.lastEvidence = Object.freeze({ ...this.lastEvidence, activeNpcCount: next.participants.length,
      playerAssistActive: next.kind === 'assisted', playerOffsetM: norm(next.x, next.y, next.z), advancePositionEvaluations: this.advancePositionEvaluations });
    return next;
  }
  private select(previous: PlayerEvasionState, step: EvasionStep): PlayerEvasionState {
    this.planningCertificate = null;
    this.initialContacts.fill(-1);
    this.graphRows = -1;
    this.graphWitness.fill(0);
    this.allowNewPlayer = !step.manual && previous.phase === 'idle';
    const distance = norm(previous.targetX, previous.targetY, previous.targetZ);
    for (let s = 0; s <= 138; s++) {
      if (previous.phase !== 'idle')
        samplePlayerEvasionPulse((step.tick - 1 - previous.startTick + s) * DT, distance, this.p);
      else
        this.p.p = 0;
      this.playerPath[s * 3] = step.nominalPath[s * 3]! + previous.targetX * this.p.p;
      this.playerPath[s * 3 + 1] = step.nominalPath[s * 3 + 1]! + previous.targetY * this.p.p;
      this.playerPath[s * 3 + 2] = step.nominalPath[s * 3 + 2]! + previous.targetZ * this.p.p;
    }
    this.playerPath[0] = step.x;
    this.playerPath[1] = step.y;
    this.playerPath[2] = step.z;
    const result = step.forecast.neighborhood({ kind: 'plan', tick: step.tick, playerPath: this.playerPath,
      playerRadiusM: PLAYER_RADIUS, accepted: acceptedEvasionCorridors(previous.participants, step.tick, 138, this.offsets, sampleEvasionPulse), selectActors: this.selectActors }, this.planWorkspace!);
    let plan = previous;
    let solverLimit: NeighborhoodWorkLimit | null = null;
    if (result.status === 'complete' && result.actorCount) {
      try {
        plan = this.solve(previous, step, result);
      }
      catch (error) {
        if (!(error instanceof NeighborhoodWorkStopped))
          throw error;
        solverLimit = error.reason;
      }
    }
    this.planningTick = step.tick;
    this.planningStatus = solverLimit ? 'work-limit' : result.status;
    this.planningLimitReason = solverLimit ?? result.limitReason;
    this.planningCoverage = solverLimit ? 'incomplete' : result.coverage;
    this.planningActorIds = Object.freeze(Array.from(result.actorIds.subarray(0, result.actorCount)));
    this.planningCertificate = result.certificate;
    this.planningCounts = Object.freeze({ ...result.counts });
    return plan;
  }
  private readonly selectActors = (v: NeighborhoodView): ActorSelection => {
    const counts = this.planWorkspace!.counts;
    let count = 0;
    const add = (id: number): boolean => {
      for (let i = 0; i < count; i++)
        if (this.selectedIds[i] === id)
          return true;
      if (count === 16)
        return false;
      this.selectedIds[count++] = id;
      return true;
    };
    for (const a of this.previous.participants)
      if (!add(a.id))
        return { status: 'actor-capacity' };
    let mandatoryOverflow = false;
    counts.mandatoryPlayerActors = count;
    for (let row = 0; row < v.count; row++) {
      for (let s = 1; s <= 54; s++) {
        counts.discoverySegmentChecks++;
        const at = row * 417 + s * 3, p = s * 3;
        const reach = PLAYER_RADIUS + v.radiusM[row]! + v.errorM[row]! + v.segmentErrorM[row * 138 + s - 1]! + MARGIN;
        if (relativeChordDistanceSquared(v.accepted[at - 3]! - this.playerPath[p - 3]!, v.accepted[at - 2]! - this.playerPath[p - 2]!, v.accepted[at - 1]! - this.playerPath[p - 1]!, v.accepted[at]! - this.playerPath[p]!, v.accepted[at + 1]! - this.playerPath[p + 1]!, v.accepted[at + 2]! - this.playerPath[p + 2]!) < reach * reach) {
          if (!this.previous.participants.some(a => a.id === v.ids[row]))
            counts.mandatoryPlayerActors++;
          counts.playerThreats++;
          if (!add(v.ids[row]!))
            mandatoryOverflow = true;
          break;
        }
      }
    }
    if (mandatoryOverflow)
      return { status: 'actor-capacity' };
    for (let a = 0; a < v.count; a++) {
      const owner = this.previous.participants.find(actor => actor.id === v.ids[a]);
      if (!owner)
        continue;
      const until = Math.max(0, Math.min(54, owner.startTick + 138 - (v.tick - 1)));
      for (let b = 0; b < v.count; b++) {
        if (a === b || this.previous.participants.some(actor => actor.id === v.ids[b]))
          continue;
        counts.discoveryPairs++;
        if (this.initiallyContacting(v, a, b)) {
          counts.preexistingNpcPairs++;
          continue;
        }
        for (let s = 1; s <= until; s++) {
          counts.discoverySegmentChecks++;
          const reach = this.reach(v, a, b, s);
          if (this.pair(v, a, b, s, false) >= reach * reach)
            continue;
          counts.ownedFutureHazards++;
          if (!add(v.ids[b]!))
            mandatoryOverflow = true;
          break;
        }
      }
    }
    if (mandatoryOverflow)
      return { status: 'actor-capacity' };
    if (counts.playerThreats > 0 || counts.ownedFutureHazards > 0) {
      counts.peerDiscoveryDeferred = 1;
      return this.finishSelection(v, count);
    }
    this.localRows.fill(0);
    for (let row = 0; row < v.count; row++)
      for (let s = 0; s <= 54; s++) {
        const at = row * 417 + s * 3, p = s * 3, dx = v.accepted[at]! - this.playerPath[p]!, dy = v.accepted[at + 1]! - this.playerPath[p + 1]!, dz = v.accepted[at + 2]! - this.playerPath[p + 2]!;
        this.localRows[row * 55 + s] = dx * dx + dy * dy + dz * dz <= 96 * 96 ? 1 : 0;
      }
    let pairCount = 0;
    for (let a = 0; a < v.count; a++)
      for (let b = a + 1; b < v.count; b++) {
        counts.discoveryPairs++;
        for (let s = 1; s <= 54; s++) {
          counts.discoverySegmentChecks++;
          const ai = a * 417 + s * 3, bi = b * 417 + s * 3, p = s * 3;
          if (!this.localRows[a * 55 + s] && !this.localRows[b * 55 + s] && !this.localRows[a * 55 + s - 1] && !this.localRows[b * 55 + s - 1])
            continue;
          const reach = v.radiusM[a]! + v.radiusM[b]! + v.errorM[a]! + v.errorM[b]!
            + v.segmentErrorM[a * 138 + s - 1]! + v.segmentErrorM[b * 138 + s - 1]! + MARGIN;
          if (relativeChordDistanceSquared(v.accepted[ai - 3]! - v.accepted[bi - 3]!, v.accepted[ai - 2]! - v.accepted[bi - 2]!, v.accepted[ai - 1]! - v.accepted[bi - 1]!, v.accepted[ai]! - v.accepted[bi]!, v.accepted[ai + 1]! - v.accepted[bi + 1]!, v.accepted[ai + 2]! - v.accepted[bi + 2]!) < reach * reach) {
            const x = v.accepted[ai - 3]! - v.accepted[bi - 3]!, y = v.accepted[ai - 2]! - v.accepted[bi - 2]!, z = v.accepted[ai - 1]! - v.accepted[bi - 1]!;
            const dx = v.accepted[ai]! - v.accepted[bi]! - x, dy = v.accepted[ai + 1]! - v.accepted[bi + 1]! - y, dz = v.accepted[ai + 2]! - v.accepted[bi + 2]! - z;
            const c = x * x + y * y + z * z - reach * reach, vv = dx * dx + dy * dy + dz * dz, dot = x * dx + y * dy + z * dz;
            const enter = c <= 0 ? 0 : vv > 0 ? clamp((-dot - Math.sqrt(Math.max(0, dot * dot - vv * c))) / vv, 0, 1) : 0;
            this.pairA[pairCount] = a;
            this.pairB[pairCount] = b;
            this.pairTime[pairCount] = (s - 1 + enter) * DT;
            this.pairOrder[pairCount] = pairCount;
            pairCount++;
            break;
          }
        }
      }
    this.pairOrder.subarray(0, pairCount).sort((a, b) => this.pairTime[a]! - this.pairTime[b]!
      || v.ids[this.pairA[a]!]! - v.ids[this.pairA[b]!]! || v.ids[this.pairB[a]!]! - v.ids[this.pairB[b]!]!);
    let admittedPeer = false;
    for (let pair = 0; pair < pairCount; pair++) {
      const key = this.pairOrder[pair]!, a = this.pairA[key]!, b = this.pairB[key]!;
      if (this.initiallyContacting(v, a, b)) {
        counts.preexistingNpcPairs++;
        counts.deferredNpcPairs++;
        continue;
      }
      const aOwned = this.previous.participants.some(row => row.id === v.ids[a]), bOwned = this.previous.participants.some(row => row.id === v.ids[b]);
      const aMovable = !aOwned && this.selectedIds.subarray(0, count).includes(v.ids[a]!);
      const bMovable = !bOwned && this.selectedIds.subarray(0, count).includes(v.ids[b]!);
      if (aMovable || bMovable)
        continue;
      if ((aOwned && bOwned) || counts.playerThreats > 0 || admittedPeer || count >= 4) {
        counts.deferredNpcPairs++;
        continue;
      }
      const id = bOwned ? v.ids[a]! : v.ids[b]!;
      if (add(id)) {
        counts.recruitedNpcOnlyActors++;
        admittedPeer = true;
      }
      else
        counts.deferredNpcPairs++;
    }
    return this.finishSelection(v, count);
  };
  private finishSelection(v: NeighborhoodView, count: number): ActorSelection {
    const counts = this.planWorkspace!.counts;
    this.selectedIds.subarray(0, count).sort();
    if (count === this.previous.participants.length && counts.playerThreats === 0 && counts.ownedFutureHazards === 0)
      return { status: 'unchanged', count, ids: this.selectedIds, playerThreats: 0, ownedFutureHazards: 0 };
    this.rowActor.fill(-1);
    for (let n = 0; n < count; n++) {
      const row = v.ids.subarray(0, v.count).indexOf(this.selectedIds[n]!);
      this.rowActor[row] = n;
      this.isNew[n] = this.previous.participants.some(actor => actor.id === v.ids[row]) ? 0 : 1;
    }
    if (!this.graph(v, count, counts, this.allowNewPlayer && counts.playerThreats > 0) && this.planningCertificate)
      return { status: 'no-target', count, ids: this.selectedIds, certificate: this.planningCertificate };
    this.graphRows = v.count;
    this.graphIds.set(v.ids.subarray(0, v.count));
    return { status: 'complete', count, ids: this.selectedIds };
  }
  private initiallyContacting(v: NeighborhoodView, a: number, b: number): boolean {
    const key = (a + 1) * 128 + b;
    if (this.initialContacts[key] !== -1)
      return this.initialContacts[key] === 1;
    const ai = a * 417, bi = b * 417;
    const dx = (a < 0 ? this.playerPath[0]! : v.accepted[ai]!) - v.accepted[bi]!;
    const dy = (a < 0 ? this.playerPath[1]! : v.accepted[ai + 1]!) - v.accepted[bi + 1]!;
    const dz = (a < 0 ? this.playerPath[2]! : v.accepted[ai + 2]!) - v.accepted[bi + 2]!;
    const contact = dx * dx + dy * dy + dz * dz < this.reach(v, a, b, 1) ** 2;
    this.initialContacts[key] = contact ? 1 : 0;
    return contact;
  }
  private endpointCanChange(a: number, b: number, allowPlayer: boolean): boolean {
    const aa = a < 0 ? -1 : this.rowActor[a]!, ba = this.rowActor[b]!;
    return (a < 0 && allowPlayer) || (aa >= 0 && this.isNew[aa] !== 0) || (ba >= 0 && this.isNew[ba] !== 0);
  }
  private permitsBaselineContact(v: NeighborhoodView, a: number, b: number, s: number): boolean {
    return this.initiallyContacting(v, a, b) || (a < 0 && s > 54 && (this.rowActor[b]! < 0 || this.isNew[this.rowActor[b]!] === 0));
  }
  private reach(v: NeighborhoodView, a: number, b: number, s: number): number {
    return (a < 0 ? PLAYER_RADIUS : v.radiusM[a]! + v.errorM[a]! + v.segmentErrorM[a * 138 + s - 1]!)
      + v.radiusM[b]! + v.errorM[b]! + v.segmentErrorM[b * 138 + s - 1]! + MARGIN;
  }
  private trialAt(v: NeighborhoodView, row: number, component: number): number {
    const actor = this.rowActor[row]!;
    return v.accepted[row * 417 + component]! + (actor >= 0 && this.isNew[actor]
      ? this.targets[actor * 3 + component % 3]! * this.npcPulse[Math.floor(component / 3)]! : 0);
  }
  private pair(v: NeighborhoodView, a: number, b: number, s: number, trial: boolean): number {
    const rows = trial ? this.trial : v.accepted, p = trial ? this.trialPlayer : this.playerPath, ai = a * 417 + s * 3, bi = b * 417 + s * 3, pi = s * 3;
    return relativeChordDistanceSquared((a < 0 ? p[pi - 3]! : trial ? this.trialAt(v, a, pi - 3) : rows[ai - 3]!) - (trial ? this.trialAt(v, b, pi - 3) : rows[bi - 3]!), (a < 0 ? p[pi - 2]! : trial ? this.trialAt(v, a, pi - 2) : rows[ai - 2]!) - (trial ? this.trialAt(v, b, pi - 2) : rows[bi - 2]!), (a < 0 ? p[pi - 1]! : trial ? this.trialAt(v, a, pi - 1) : rows[ai - 1]!) - (trial ? this.trialAt(v, b, pi - 1) : rows[bi - 1]!), (a < 0 ? p[pi]! : trial ? this.trialAt(v, a, pi) : rows[ai]!) - (trial ? this.trialAt(v, b, pi) : rows[bi]!), (a < 0 ? p[pi + 1]! : trial ? this.trialAt(v, a, pi + 1) : rows[ai + 1]!) - (trial ? this.trialAt(v, b, pi + 1) : rows[bi + 1]!), (a < 0 ? p[pi + 2]! : trial ? this.trialAt(v, a, pi + 2) : rows[ai + 2]!) - (trial ? this.trialAt(v, b, pi + 2) : rows[bi + 2]!));
  }
  private noTargetCertificate(v: NeighborhoodView, a: number, b: number, s: number, distanceSquared: number, requiredM: number, allowPlayer: boolean): MotionBoundCertificate | null {
    if (!this.endpointCanChange(a, b, allowPlayer) || this.permitsBaselineContact(v, a, b, s))
      return null;
    const ai = a * 417 + s * 3, bi = b * 417 + s * 3, pi = s * 3;
    const x0 = (a < 0 ? this.playerPath[pi - 3]! : v.accepted[ai - 3]!) - v.accepted[bi - 3]!;
    const y0 = (a < 0 ? this.playerPath[pi - 2]! : v.accepted[ai - 2]!) - v.accepted[bi - 2]!;
    const z0 = (a < 0 ? this.playerPath[pi - 1]! : v.accepted[ai - 1]!) - v.accepted[bi - 1]!;
    const dx = (a < 0 ? this.playerPath[pi]! : v.accepted[ai]!) - v.accepted[bi]! - x0;
    const dy = (a < 0 ? this.playerPath[pi + 1]! : v.accepted[ai + 1]!) - v.accepted[bi + 1]! - y0;
    const dz = (a < 0 ? this.playerPath[pi + 2]! : v.accepted[ai + 2]!) - v.accepted[bi + 2]! - z0;
    const chord2 = dx * dx + dy * dy + dz * dz;
    const fraction = chord2 > 1e-20 ? clamp(-(x0 * dx + y0 * dy + z0 * dz) / chord2, 0, 1) : 0;
    const gain = this.npcPulse[s - 1]! + (this.npcPulse[s]! - this.npcPulse[s - 1]!) * fraction;
    const aa = a < 0 ? -1 : this.rowActor[a]!, ba = this.rowActor[b]!;
    const newNpcA = aa >= 0 && this.isNew[aa] !== 0, newNpcB = ba >= 0 && this.isNew[ba] !== 0;
    const npcAdditionalAM = newNpcA ? 32.000002 * gain : 0, npcAdditionalBM = newNpcB ? 32.000002 * gain : 0;
    let playerAdditionalM = 0;
    if (a < 0 && allowPlayer)
      for (let tier = 0; tier < PLAYER_EVASION_TIERS.length; tier++) {
        const before = this.playerTierBound[tier * 139 + s - 1]!, after = this.playerTierBound[tier * 139 + s]!;
        playerAdditionalM = Math.max(playerAdditionalM, before + (after - before) * fraction);
      }
    const roundingMarginM = 0.00001;
    const maximumAdditionalM = npcAdditionalAM + npcAdditionalBM + playerAdditionalM + roundingMarginM;
    const baselineDistanceM = Math.sqrt(distanceSquared);
    if (baselineDistanceM + maximumAdditionalM >= requiredM)
      return null;
    return Object.freeze({ tick: v.tick, a: a < 0 ? -1 : v.ids[a]!, b: v.ids[b]!, segment: s, fraction,
      baselineDistanceM, maximumAdditionalM, requiredM,
      beforeA: certificatePoint(a < 0 ? this.playerPath[pi - 3]! : v.accepted[ai - 3]!, a < 0 ? this.playerPath[pi - 2]! : v.accepted[ai - 2]!, a < 0 ? this.playerPath[pi - 1]! : v.accepted[ai - 1]!),
      afterA: certificatePoint(a < 0 ? this.playerPath[pi]! : v.accepted[ai]!, a < 0 ? this.playerPath[pi + 1]! : v.accepted[ai + 1]!, a < 0 ? this.playerPath[pi + 2]! : v.accepted[ai + 2]!),
      beforeB: certificatePoint(v.accepted[bi - 3]!, v.accepted[bi - 2]!, v.accepted[bi - 1]!),
      afterB: certificatePoint(v.accepted[bi]!, v.accepted[bi + 1]!, v.accepted[bi + 2]!),
      newNpcA, newNpcB, playerAllowed: a < 0 && allowPlayer, npcPulseGain: gain,
      npcAdditionalAM, npcAdditionalBM, playerAdditionalM, roundingMarginM });
  }
  private buildGraphBounds(v: NeighborhoodView, counts: NeighborhoodCounts): void {
    for (let row = -1; row < v.count; row++) {
      const path = row < 0 ? this.playerPath : v.accepted, base = row < 0 ? 0 : row * 417;
      for (let block = 0; block < GRAPH_BLOCKS; block++) {
        const start = block * GRAPH_BLOCK_STEPS, end = Math.min(138, start + GRAPH_BLOCK_STEPS);
        const at = ((row + 1) * GRAPH_BLOCKS + block) * GRAPH_BOUND_STRIDE;
        let radius = row < 0 ? PLAYER_RADIUS : v.radiusM[row]! + v.errorM[row]!;
        for (let axis = 0; axis < 3; axis++) {
          this.graphBounds[at + axis] = Infinity;
          this.graphBounds[at + axis + 3] = -Infinity;
        }
        for (let point = start; point <= end; point++) {
          counts.graphBoundsSamples++;
          for (let axis = 0; axis < 3; axis++) {
            const value = path[base + point * 3 + axis]!;
            this.graphBounds[at + axis] = Math.min(this.graphBounds[at + axis]!, value);
            this.graphBounds[at + axis + 3] = Math.max(this.graphBounds[at + axis + 3]!, value);
          }
          if (row >= 0 && point > start)
            radius = Math.max(radius, v.radiusM[row]! + v.errorM[row]! + v.segmentErrorM[row * 138 + point - 1]!);
        }
        this.graphBounds[at + 6] = radius;
      }
    }
  }
  private graphBlockMayReach(a: number, b: number, block: number, extra: number): boolean {
    const ai = ((a + 1) * GRAPH_BLOCKS + block) * GRAPH_BOUND_STRIDE;
    const bi = ((b + 1) * GRAPH_BLOCKS + block) * GRAPH_BOUND_STRIDE;
    let distance = 0;
    for (let axis = 0; axis < 3; axis++) {
      const gap = Math.max(0, this.graphBounds[ai + axis]! - this.graphBounds[bi + axis + 3]!, this.graphBounds[bi + axis]! - this.graphBounds[ai + axis + 3]!);
      distance += gap * gap;
    }
    const radius = this.graphBounds[ai + 6]! + this.graphBounds[bi + 6]! + MARGIN + extra + 0.00001;
    return distance <= radius * radius;
  }
  private initialGraphKey(a: number, b: number): number {
    if (this.graphRows < 0)
      return -1;
    const oldA = a < 0 ? -1 : this.graphRowMap[a]!, oldB = this.graphRowMap[b]!;
    return oldB >= 0 && (a < 0 || oldA >= 0) ? (oldA + 1) * 128 + oldB : -1;
  }
  private graph(v: NeighborhoodView, actors: number, c: NeighborhoodCounts, allowPlayer: boolean): boolean {
    this.edgeCount = 0;
    c.groups = actors ? 1 : 0;
    // A proof can stop discovery. Without a proof, graph order stays unchanged.
    for (let a = 0; a < v.count; a++) {
      for (let b = a + 1; b < v.count; b++) {
        if (!this.endpointCanChange(a, b, allowPlayer) || this.initialGraphKey(a, b) >= 0 || this.initiallyContacting(v, a, b))
          continue;
        c.edgesTested++;
        for (const s of CERTIFICATE_STEPS) {
          neighborhoodWork(this.planWorkspace!, 'safetySegmentChecks');
          const reach = this.reach(v, a, b, s), distance = this.pair(v, a, b, s, false);
          if (distance >= reach * reach)
            continue;
          const certificate = this.noTargetCertificate(v, a, b, s, distance, reach, allowPlayer);
          if (certificate) {
            c.infeasibleCertificates++;
            c.retainedEdges = 0;
            this.planningCertificate = certificate;
            return false;
          }
        }
      }
    }
    this.buildGraphBounds(v, c);
    const edge = (a: number, b: number): boolean => {
      const cached = this.initialGraphKey(a, b);
      if (cached >= 0) {
        c.reusedGraphEdges++;
        const witness = this.graphWitness[cached]!;
        if (witness) {
          this.edgeA[this.edgeCount] = a;
          this.edgeB[this.edgeCount] = b;
          this.edgeStep[this.edgeCount++] = witness;
        }
        return true;
      }
      c.edgesTested++;
      const changeable = this.endpointCanChange(a, b, allowPlayer);
      const extra = (a < 0 ? allowPlayer ? 8.000002 : 0 : this.rowActor[a]! >= 0 && this.isNew[this.rowActor[a]!] ? 32.000002 : 0)
        + (this.rowActor[b]! >= 0 && this.isNew[this.rowActor[b]!] ? 32.000002 : 0);
      let possible = false, witness = 1, minimum = Infinity;
      for (let block = 0; block < GRAPH_BLOCKS; block++) {
        c.graphBlockTests++;
        if (!this.graphBlockMayReach(a, b, block, extra))
          continue;
        const start = block * GRAPH_BLOCK_STEPS, end = Math.min(138, start + GRAPH_BLOCK_STEPS);
        for (let s = start + 1; s <= end; s++) {
          neighborhoodWork(this.planWorkspace!, 'safetySegmentChecks');
          const reach = this.reach(v, a, b, s), distance = this.pair(v, a, b, s, false);
          if (!changeable) {
            if (distance < reach * reach) {
              c.deferredUnchangedHazards++;
              return true;
            }
            continue;
          }
          if (distance < reach * reach && !(a < 0 && s > 54 && (this.rowActor[b]! < 0 || this.isNew[this.rowActor[b]!] === 0))) {
            const certificate = this.noTargetCertificate(v, a, b, s, distance, reach, allowPlayer);
            if (certificate) {
              c.infeasibleCertificates++;
              c.retainedEdges = this.edgeCount;
              this.planningCertificate = certificate;
              return false;
            }
          }
          if (distance <= (reach + extra) * (reach + extra))
            possible = true;
          const gap = Math.sqrt(distance) - reach;
          if (gap < minimum) {
            minimum = gap;
            witness = s;
          }
        }
      }
      if (this.graphRows < 0)
        this.graphWitness[(a + 1) * 128 + b] = possible ? witness : 0;
      if (possible) {
        this.edgeA[this.edgeCount] = a;
        this.edgeB[this.edgeCount] = b;
        this.edgeStep[this.edgeCount++] = witness;
      }
      return true;
    };
    for (let b = 0; b < v.count; b++)
      if (!edge(-1, b))
        return false;
    for (let a = 0; a < v.count; a++)
      for (let b = a + 1; b < v.count; b++)
        if ((this.rowActor[a]! >= 0 || this.rowActor[b]! >= 0) && !edge(a, b))
          return false;
    c.retainedEdges = this.edgeCount;
    return true;
  }
  private fill(v: NeighborhoodView, actors: number, px: number, py: number, pz: number): void {
    this.trial.set(v.accepted.subarray(0, v.count * 417));
    this.trialPlayer.set(this.playerPath);
    const distance = norm(px, py, pz);
    for (let s = 1; s <= 138; s++) {
      if (distance) {
        samplePlayerEvasionPulse(s * DT, distance, this.p);
        this.trialPlayer[s * 3] += px * this.p.p;
        this.trialPlayer[s * 3 + 1] += py * this.p.p;
        this.trialPlayer[s * 3 + 2] += pz * this.p.p;
      }
      for (let n = 0; n < actors; n++)
        if (this.isNew[n]) {
          const at = this.selectedRows[n]! * 417 + s * 3, gain = this.npcPulse[s]!;
          this.trial[at] += this.targets[n * 3]! * gain;
          this.trial[at + 1] += this.targets[n * 3 + 1]! * gain;
          this.trial[at + 2] += this.targets[n * 3 + 2]! * gain;
        }
    }
  }
  private violates(v: NeighborhoodView, a: number, b: number, s: number): boolean {
    if (!this.endpointCanChange(a, b, this.allowNewPlayer && this.planWorkspace!.counts.playerThreats > 0))
      return false;
    const r = this.reach(v, a, b, s), d = this.pair(v, a, b, s, true);
    if (d >= r * r)
      return false;
    if (this.permitsBaselineContact(v, a, b, s)) {
      const baseline = this.pair(v, a, b, s, false);
      if (baseline < r * r)
        return d + 1e-8 < baseline;
    }
    return true;
  }
  private solve(previous: PlayerEvasionState, step: EvasionStep, result: TrafficNeighborhoodResult): PlayerEvasionState {
    const v = result.view, actors = result.actorCount, c = result.counts;
    this.rowActor.fill(-1);
    for (let n = 0; n < actors; n++) {
      const row = result.actorSlots[n]!;
      this.selectedRows[n] = row;
      this.rowActor[row] = n;
      this.isNew[n] = previous.participants.some(a => a.id === v.ids[row]) ? 0 : 1;
    }
    const sameGraph = this.graphRows === v.count && this.graphIds.subarray(0, v.count).every((id, row) => id === v.ids[row]);
    if (!sameGraph) {
      for (let row = 0; row < v.count; row++)
        this.graphRowMap[row] = this.graphIds.subarray(0, this.graphRows).indexOf(v.ids[row]!);
      this.initialContacts.fill(-1);
      if (!this.graph(v, actors, c, !step.manual && previous.phase === 'idle' && c.playerThreats > 0))
        return previous;
    }
    const speed = norm(step.vx, step.vy, step.vz), h = norm(step.vx, 0, step.vz);
    const rx = h > 1e-8 ? step.vz / h : 1, rz = h > 1e-8 ? -step.vx / h : 0;
    const ux = speed > 1e-8 ? step.vy * rz / speed : 0, uy = speed > 1e-8 ? h / speed : 1, uz = speed > 1e-8 ? -step.vy * rx / speed : 0;
    for (let proposal = 0; proposal < (step.manual || previous.phase !== 'idle' || !c.playerThreats ? 4 : 16); proposal++) {
      c.proposalCount++;
      const direction = proposal % 4, sign = direction % 2 ? -1 : 1;
      const tier = proposal < 4 ? 0 : PLAYER_EVASION_TIERS[Math.floor((proposal - 4) / 4)]!.distanceM;
      const px = tier * sign * (direction < 2 ? rx : ux), py = tier * sign * (direction < 2 ? 0 : uy), pz = tier * sign * (direction < 2 ? rz : uz);
      for (let n = 0; n < actors; n++) {
        const row = this.selectedRows[n]!, at = row * 417, vx = v.accepted[at + 3]! - v.accepted[at]!, vz = v.accepted[at + 5]! - v.accepted[at + 2]!, len = Math.sqrt(vx * vx + vz * vz);
        const seed = this.isNew[n] ? sign * (v.ids[row]! % 2 ? 8 : -8) : 0;
        this.targets[n * 3] = q(seed * (direction < 2 ? len > 1e-8 ? vz / len : rx : 0));
        this.targets[n * 3 + 1] = q(seed * (direction < 2 ? 0 : 1));
        this.targets[n * 3 + 2] = q(seed * (direction < 2 ? len > 1e-8 ? -vx / len : rz : 0));
      }
      this.fill(v, actors, px, py, pz);
      for (let sweep = 0; sweep < 6; sweep++) {
        c.solverSweeps++;
        let corrections = 0;
        for (let e = 0; e < this.edgeCount; e++) {
          const a = this.edgeA[e]!, b = this.edgeB[e]!;
          {
            const s = this.edgeStep[e]!;
            neighborhoodWork(this.planWorkspace!, 'safetySegmentChecks');
            if (!this.violates(v, a, b, s))
              continue;
            const ai = a * 417 + s * 3, bi = b * 417 + s * 3;
            const x0 = (a < 0 ? this.trialPlayer[s * 3 - 3]! : this.trialAt(v, a, s * 3 - 3)) - this.trialAt(v, b, s * 3 - 3), y0 = (a < 0 ? this.trialPlayer[s * 3 - 2]! : this.trialAt(v, a, s * 3 - 2)) - this.trialAt(v, b, s * 3 - 2), z0 = (a < 0 ? this.trialPlayer[s * 3 - 1]! : this.trialAt(v, a, s * 3 - 1)) - this.trialAt(v, b, s * 3 - 1);
            let dx = (a < 0 ? this.trialPlayer[s * 3]! : this.trialAt(v, a, s * 3)) - this.trialAt(v, b, s * 3) - x0, dy = (a < 0 ? this.trialPlayer[s * 3 + 1]! : this.trialAt(v, a, s * 3 + 1)) - this.trialAt(v, b, s * 3 + 1) - y0, dz = (a < 0 ? this.trialPlayer[s * 3 + 2]! : this.trialAt(v, a, s * 3 + 2)) - this.trialAt(v, b, s * 3 + 2) - z0;
            const chord2 = dx * dx + dy * dy + dz * dz, u = chord2 > 1e-20 ? clamp(-(x0 * dx + y0 * dy + z0 * dz) / chord2, 0, 1) : 0;
            dx = x0 + u * dx;
            dy = y0 + u * dy;
            dz = z0 + u * dz;
            const distance = norm(dx, dy, dz);
            if (distance < 1e-8) {
              dx = v.ids[b]! % 2 ? 1 : -1;
              dy = dz = 0;
            }
            else {
              dx /= distance;
              dy /= distance;
              dz /= distance;
            }
            const aa = a < 0 ? -1 : this.rowActor[a]!, ba = this.rowActor[b]!;
            const gain = this.npcPulse[s - 1]! + (this.npcPulse[s]! - this.npcPulse[s - 1]!) * u;
            const ga = aa >= 0 && this.isNew[aa] ? gain : 0;
            const gb = ba >= 0 && this.isNew[ba] ? -gain : 0;
            const den = ga * ga + gb * gb;
            if (den > 1e-10) {
              const required = this.permitsBaselineContact(v, a, b, s)
                ? Math.min(this.reach(v, a, b, s), Math.sqrt(this.pair(v, a, b, s, false))) : this.reach(v, a, b, s);
              const correction = Math.max(.05, required - distance + .05) / den;
              if (ga)
                this.moveTarget(aa, ga * correction, dx, dy, dz);
              if (gb)
                this.moveTarget(ba, gb * correction, dx, dy, dz);
              corrections++;
            }
          }
        }
        if (!corrections) {
          let refreshed = false;
          for (let edge = 0; edge < this.edgeCount; edge++) {
            const a = this.edgeA[edge]!, b = this.edgeB[edge]!;
            const aa = a < 0 ? -1 : this.rowActor[a]!, ba = this.rowActor[b]!;
            if (!(aa >= 0 && this.isNew[aa]) && !(ba >= 0 && this.isNew[ba]))
              continue;
            for (let s = 1; s <= 138; s++) {
              neighborhoodWork(this.planWorkspace!, 'safetySegmentChecks');
              if (this.violates(v, a, b, s)) {
                this.edgeStep[edge] = s;
                refreshed = true;
                break;
              }
            }
          }
          if (!refreshed)
            break;
        }
      }
      this.fill(v, actors, px, py, pz);
      if (!this.clear(v, actors, step, c, tier > 0))
        continue;
      c.plans++;
      return this.commit(previous, step, result, px, py, pz);
    }
    return previous;
  }
  private moveTarget(actor: number, amount: number, x: number, y: number, z: number): void {
    const at = actor * 3;
    let tx = this.targets[at]! + x * amount, ty = this.targets[at + 1]! + y * amount, tz = this.targets[at + 2]! + z * amount;
    const distance = norm(tx, ty, tz);
    if (distance > 32) {
      const scale = 32 / distance;
      tx *= scale;
      ty *= scale;
      tz *= scale;
    }
    this.targets[at] = q(tx);
    this.targets[at + 1] = q(ty);
    this.targets[at + 2] = q(tz);
  }
  private clear(v: NeighborhoodView, actors: number, step: EvasionStep, c: NeighborhoodCounts, newPlayerOffset: boolean): boolean {
    for (let e = 0; e < this.edgeCount; e++)
      for (let s = 1; s <= 138; s++) {
        neighborhoodWork(this.planWorkspace!, 'safetySegmentChecks');
        if (this.violates(v, this.edgeA[e]!, this.edgeB[e]!, s)) return false;
      }
    for (let s = 1; s <= 138; s++) {
      const p = s * 3;
      if (newPlayerOffset) {
        c.staticSweeps++;
        if (step.solids.sweep(this.trialPlayer[p - 3]!, this.trialPlayer[p - 2]!, this.trialPlayer[p - 1]!, this.trialPlayer[p]!, this.trialPlayer[p + 1]!, this.trialPlayer[p + 2]!, PLAYER_RADIUS + MARGIN))
          return false;
      }
      for (let n = 0; n < actors; n++) {
        if (!this.isNew[n])
          continue;
        const row = this.selectedRows[n]!, at = row * 417 + p;
        c.staticSweeps++;
        if (step.solids.sweep(this.trial[at - 3]!, this.trial[at - 2]!, this.trial[at - 1]!, this.trial[at]!, this.trial[at + 1]!, this.trial[at + 2]!, v.radiusM[row]! + v.errorM[row]! + v.segmentErrorM[row * 138 + s - 1]! + MARGIN))
          return false;
      }
    }
    return true;
  }
  private commit(previous: PlayerEvasionState, step: EvasionStep, r: TrafficNeighborhoodResult, px: number, py: number, pz: number): PlayerEvasionState {
    const participants = [...previous.participants], w = this.planWorkspace!;
    for (let n = 0; n < r.actorCount; n++) {
      if (!this.isNew[n] || norm(this.targets[n * 3]!, this.targets[n * 3 + 1]!, this.targets[n * 3 + 2]!) < 1e-6)
        continue;
      const id = r.view.ids[this.selectedRows[n]!]!, s = w.samples[w.sourceSlots[id]!]!;
      participants.push(Object.freeze({ id, startTick: step.tick - 1, targetX: this.targets[n * 3]!, targetY: this.targets[n * 3 + 1]!, targetZ: this.targets[n * 3 + 2]!,
        previousX: q(s.x), previousY: q(s.y), previousZ: q(s.z), x: q(s.x), y: q(s.y), z: q(s.z), vx: q(s.vx), vy: q(s.vy), vz: q(s.vz) }));
    }
    participants.sort((a, b) => a.id - b.id);
    const owned = Object.freeze(participants);
    if (previous.phase !== 'idle')
      return Object.freeze({ ...previous, participants: owned });
    if (norm(px, py, pz) > 0) {
      const bankSign = Math.sign(px * step.vz - pz * step.vx || py) < 0 ? -1 : 1;
      return Object.freeze({ ...previous, kind: 'assisted', phase: 'depart', bankSign, startTick: step.tick - 1,
        targetX: q(px), targetY: q(py), targetZ: q(pz), participants: owned });
    }
    return withoutPlayer(owned, previous.cooldownUntil);
  }
  private advance(plan: PlayerEvasionState, step: EvasionStep): PlayerEvasionState {
    const participants: EvasionParticipant[] = [];
    for (const a of plan.participants) {
      const elapsed = (step.tick - a.startTick) * DT;
      if (step.tick - a.startTick >= 138)
        continue;
      sampleEvasionPulse(elapsed, this.p);
      const sourceTime = step.tick * DT, derivativeStep = 1 / 600;
      step.forecast.position(a.id, sourceTime, this.source);
      step.forecast.position(a.id, sourceTime - derivativeStep, this.velocityBefore);
      step.forecast.position(a.id, sourceTime + derivativeStep, this.velocityAfter);
      this.advancePositionEvaluations += 3;
      this.source.vx = (this.velocityAfter.x - this.velocityBefore.x) / (2 * derivativeStep);
      this.source.vy = (this.velocityAfter.y - this.velocityBefore.y) / (2 * derivativeStep);
      this.source.vz = (this.velocityAfter.z - this.velocityBefore.z) / (2 * derivativeStep);
      participants.push(Object.freeze({ ...a, previousX: a.x, previousY: a.y, previousZ: a.z,
        x: q(this.source.x + a.targetX * this.p.p), y: q(this.source.y + a.targetY * this.p.p), z: q(this.source.z + a.targetZ * this.p.p),
        vx: q(this.source.vx + a.targetX * this.p.v), vy: q(this.source.vy + a.targetY * this.p.v), vz: q(this.source.vz + a.targetZ * this.p.v) }));
    }
    const owned = Object.freeze(participants);
    if (plan.phase === 'idle')
      return withoutPlayer(owned, plan.cooldownUntil);
    const elapsed = (step.tick - plan.startTick) * DT, distance = norm(plan.targetX, plan.targetY, plan.targetZ), k = playerEvasionTier(distance);
    if (step.tick - plan.startTick >= k.departureTicks + k.holdTicks + k.returnTicks)
      return withoutPlayer(owned, step.tick + 24);
    samplePlayerEvasionPulse(elapsed, distance, this.p);
    return Object.freeze({ ...plan, participants: owned, phase: step.tick - plan.startTick < k.departureTicks ? 'depart'
        : step.tick - plan.startTick < k.departureTicks + k.holdTicks ? 'hold' : 'recover',
      x: q(plan.targetX * this.p.p), y: q(plan.targetY * this.p.p), z: q(plan.targetZ * this.p.p),
      vx: q(plan.targetX * this.p.v), vy: q(plan.targetY * this.p.v), vz: q(plan.targetZ * this.p.v),
      ax: q(plan.targetX * this.p.a), ay: q(plan.targetY * this.p.a), az: q(plan.targetZ * this.p.a),
      roll: playerEvasionRoll(elapsed, distance, plan.bankSign) });
  }
  private guard(previous: PlayerEvasionState, next: PlayerEvasionState, step: EvasionStep): boolean {
    this.guardPath.set([step.x, step.y, step.z, step.x + step.vx * DT + next.x - previous.x,
      step.y + step.vy * DT + next.y - previous.y, step.z + step.vz * DT + next.z - previous.z]);
    const guardActors = [...next.participants];
    for (const actor of previous.participants)
      if (!guardActors.some(row => row.id === actor.id))
        guardActors.push(actor);
    const accepted = acceptedEvasionCorridors(guardActors, step.tick, 1, this.shortOffsets, sampleEvasionPulse).map(a => {
      const before = previous.participants.find(p => p.id === a.id), actor = guardActors.find(p => p.id === a.id)!;
      return { ...a, position: before ?? { x: actor.previousX, y: actor.previousY, z: actor.previousZ } };
    });
    const r = step.forecast.neighborhood({ kind: 'guard', tick: step.tick, playerPath: this.guardPath,
      playerRadiusM: PLAYER_RADIUS, accepted }, this.guardWorkspace!);
    const v = r.view, controlled = new Set(guardActors.map(a => a.id));
    this.baselineGuardAccepted.set(v.accepted.subarray(0, v.count * 6));
    for (let row = 0; row < v.count; row++) {
      const actor = previous.participants.find(a => a.id === v.ids[row]), at = row * 6;
      if (actor)
        sampleEvasionPulse((step.tick - actor.startTick) / 30, this.p);
      else
        this.p.p = 0;
      this.baselineGuardAccepted[at + 3] = v.nominal[at + 3]! + (actor?.targetX ?? 0) * this.p.p;
      this.baselineGuardAccepted[at + 4] = v.nominal[at + 4]! + (actor?.targetY ?? 0) * this.p.p;
      this.baselineGuardAccepted[at + 5] = v.nominal[at + 5]! + (actor?.targetZ ?? 0) * this.p.p;
    }
    const distance = norm(previous.targetX, previous.targetY, previous.targetZ);
    if (previous.phase !== 'idle')
      samplePlayerEvasionPulse((step.tick - previous.startTick) * DT, distance, this.p);
    else
      this.p.p = 0;
    this.baselineGuardPath.set([step.x, step.y, step.z,
      step.x + step.vx * DT + q(previous.targetX * this.p.p) - previous.x,
      step.y + step.vy * DT + q(previous.targetY * this.p.p) - previous.y,
      step.z + step.vz * DT + q(previous.targetZ * this.p.p) - previous.z]);
    const threats = currentEvasionThreats(v, this.guardPath, controlled, PLAYER_RADIUS, r.counts, { player: this.baselineGuardPath, accepted: this.baselineGuardAccepted });
    let conflicts = threats.conflicts, newOrWorsened = threats.newOrWorsenedConflicts;
    for (const a of guardActors) {
      const row = v.ids.subarray(0, v.count).indexOf(a.id);
      if (row < 0)
        continue;
      const at = row * 6;
      r.counts.staticSweeps++;
      if (step.solids.sweep(v.accepted[at]!, v.accepted[at + 1]!, v.accepted[at + 2]!, v.accepted[at + 3]!, v.accepted[at + 4]!, v.accepted[at + 5]!, v.radiusM[row]! + v.errorM[row]! + v.segmentErrorM[row]! + MARGIN)) {
        conflicts++;
        if (v.accepted[at + 3] !== this.baselineGuardAccepted[at + 3]
          || v.accepted[at + 4] !== this.baselineGuardAccepted[at + 4]
          || v.accepted[at + 5] !== this.baselineGuardAccepted[at + 5])
          newOrWorsened++;
      }
    }
    this.publish(step.tick, r.status, r.limitReason, r.counts, conflicts, threats.minimumGapM, step.manual && conflicts > 0, newOrWorsened);
    return r.status === 'complete' && newOrWorsened === 0;
  }
  private publish(tick: number | null, status: NeighborhoodStatus | 'not-checked', reason: NeighborhoodWorkLimit | null, counts: NeighborhoodCounts, conflicts: number, minimum: number | null, manual: boolean, newOrWorsened = 0): void {
    this.lastEvidence = Object.freeze({ planningTick: this.planningTick, planningStatus: this.planningStatus,
      planningLimitReason: this.planningLimitReason, planning: this.planningCounts, guardTick: tick, guardStatus: status,
      guardLimitReason: reason, guard: Object.freeze({ ...counts }), guardConflicts: conflicts, guardNewOrWorsenedConflicts: newOrWorsened,
      guardMinimumGapM: minimum, unavoidableManualConflict: manual,
      activeNpcCount: 0, playerAssistActive: false, playerOffsetM: 0, advancePositionEvaluations: 0,
      planningCertificate: this.planningCertificate, planningCoverage: this.planningCoverage, planningActorIds: this.planningActorIds });
  }
}
export function interpolatePlayerEvasion(previous: PlayerEvasionState, current: PlayerEvasionState, alpha: number): PlayerEvasionPose {
  const mix = (a: number, b: number): number => a + (b - a) * alpha;
  const participants = current.participants.map(a => {
    const b = previous.participants.find(p => p.id === a.id);
    return { ...a, x: mix(a.previousX, a.x), y: mix(a.previousY, a.y), z: mix(a.previousZ, a.z),
      vx: b ? mix(b.vx, a.vx) : a.vx, vy: b ? mix(b.vy, a.vy) : a.vy, vz: b ? mix(b.vz, a.vz) : a.vz };
  });
  return { ...current, participants, x: mix(previous.x, current.x), y: mix(previous.y, current.y), z: mix(previous.z, current.z),
    vx: mix(previous.vx, current.vx), vy: mix(previous.vy, current.vy), vz: mix(previous.vz, current.vz),
    ax: mix(previous.ax, current.ax), ay: mix(previous.ay, current.ay), az: mix(previous.az, current.az), roll: mix(previous.roll, current.roll) };
}
