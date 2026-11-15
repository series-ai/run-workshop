import { motionBank, motionYawRate } from './thrustControl';
import type { TrafficEscortClearance, TrafficWorldPoint } from './trafficBlockClearance';
import type { TrafficAvoidanceDiagnostics, TrafficInteractionStats, TrafficPlayerMotion } from './trafficTypes';
import { sampleEvasionPulse, type EvasionParticipant, type PlayerEvasionPose } from '../sim/playerEvasion';

export const TRAFFIC_RESPONSE_RADIUS_M = 420;
export const TRAFFIC_RESPONSE_STEP_S = 1 / 30;
const HORIZON_S = 1.8;
const MAX_ACTIVE = 64;
const MAX_OFFSET_M = 24;
const MAX_TIME_OFFSET_S = 1.2;
const SAMPLE_S = 1 / 30;
const MAX_LEAD_M = 640;
const MAX_SENSED = 128;
const MAX_PEER_RESPONSES = 32;
const MAX_HAZARDS = 8;
const SENSOR_STEP_S = 0.1;
const OBSERVATION_LIFETIME_S = 0.15;
const ESCAPES: readonly (readonly [number, number, number])[] = [
  [1, 0, 0.55], [-1, 0, 0.55], [1, 0, 1.12], [-1, 0, 1.12],
  [0, 1, 0.65], [0, -1, 0.65], [0, 1, 1.12], [0, -1, 1.12],
];
const PREDICTION_TIMES = [0.2, 0.55, 0.9, HORIZON_S] as const;
const ESCAPE_HOLD_S = 0.6;
const OFFSET_ACCELERATION = 45;
const RESPONSE_JERK = 140;
const BANK_RATE = 0.55;
const BANK_ACCELERATION = 1.6;
const QUIET_CONTROLLER_S = 0.5;
const BANK_HANDOFF_S = 1;
const PREDICTION_STEPS = Math.ceil(HORIZON_S / TRAFFIC_RESPONSE_STEP_S);

interface ResponseDynamics {
  phase: number;
  rate: number;
  paceAcceleration: number;
  ox: number; oy: number; oz: number;
  ovx: number; ovy: number; ovz: number;
  oax: number; oay: number; oaz: number;
}
interface EscapeTarget { x: number; y: number; z: number; rate: number; side: -1 | 0 | 1 }

function advanceResponse(s: ResponseDynamics, target: EscapeTarget, baseSpeed: number): void {
  const dt = TRAFFIC_RESPONSE_STEP_S;
  const delay = s.rate - 1;
  let desiredRate = target.rate;
  const phaseRoom = delay < 0 ? s.phase + MAX_TIME_OFFSET_S : MAX_TIME_OFFSET_S - s.phase;
  const returnAcceleration = (delay < 0 ? 24 : 45) / baseSpeed;
  const stoppingPhase = delay * delay / (2 * returnAcceleration) + Math.abs(delay) * 0.35 + 0.025;
  if (phaseRoom < stoppingPhase) desiredRate = delay < 0 ? Math.max(1, desiredRate) : Math.min(1, desiredRate);
  const paceGoal = clamp((desiredRate - s.rate) * baseSpeed * 2, -45, 24);
  const previousPace = s.paceAcceleration;
  s.paceAcceleration += clamp(paceGoal - previousPace, -RESPONSE_JERK * dt, RESPONSE_JERK * dt);
  s.phase = clamp(s.phase + delay * dt + (2 * previousPace + s.paceAcceleration) * dt * dt / (6 * baseSpeed),
    -MAX_TIME_OFFSET_S, MAX_TIME_OFFSET_S);
  s.rate = Math.max(0, s.rate + (previousPace + s.paceAcceleration) * dt / (2 * baseSpeed));
  const omega = 2.2;
  let ax = omega * omega * (target.x - s.ox) - 2 * omega * s.ovx;
  let ay = omega * omega * (target.y - s.oy) - 2 * omega * s.ovy;
  let az = omega * omega * (target.z - s.oz) - 2 * omega * s.ovz;
  const accelerationSq = ax * ax + ay * ay + az * az;
  const scale = accelerationSq < OFFSET_ACCELERATION * OFFSET_ACCELERATION * (1 - 1e-12)
    ? 1 : Math.min(1, OFFSET_ACCELERATION / Math.max(1e-8, Math.hypot(ax, ay, az)));
  ax *= scale; ay *= scale; az *= scale;
  const jx = ax - s.oax, jy = ay - s.oay, jz = az - s.oaz;
  const jerkSq = jx * jx + jy * jy + jz * jz;
  const jerkScale = jerkSq < (RESPONSE_JERK * dt) ** 2 * (1 - 1e-12)
    ? 1 : Math.min(1, RESPONSE_JERK * dt / Math.max(1e-8, Math.hypot(jx, jy, jz)));
  ax = s.oax + jx * jerkScale; ay = s.oay + jy * jerkScale; az = s.oaz + jz * jerkScale;
  s.ox += s.ovx * dt + (2 * s.oax + ax) * dt * dt / 6;
  s.oy += s.ovy * dt + (2 * s.oay + ay) * dt * dt / 6;
  s.oz += s.ovz * dt + (2 * s.oaz + az) * dt * dt / 6;
  s.ovx += (s.oax + ax) * dt * 0.5;
  s.ovy += (s.oay + ay) * dt * 0.5;
  s.ovz += (s.oaz + az) * dt * 0.5;
  s.oax = ax; s.oay = ay; s.oaz = az;
}

export interface TrafficInteractionBounds extends TrafficWorldPoint { radiusM: number }

interface MovingSource extends TrafficWorldPoint {
  id: number;
  reach: number;
  time: number;
  vx: number;
  vy: number;
  vz: number;
}

interface Observation extends MovingSource { priority: number; seen: number }
interface Hazard extends MovingSource {
  threat: number;
  closestTime: number;
  gap: number;
  contactTime: number;
  priority: number;
}
interface AdmissionCandidate {
  sourceIndex: number;
  playerThreat: boolean;
  contactTime: number;
  gap: number;
  corridor: number;
  id: number;
}

export interface TrafficMotionResult extends TrafficWorldPoint {
  vx: number;
  vy: number;
  vz: number;
  baseVx: number;
  baseVy: number;
  baseVz: number;
  acceleration: number;
  yawRate: number;
  bank: number;
  headingX: number;
  headingY: number;
  headingZ: number;
  thrust: number;
  brake: number;
}

interface ResponseState extends ResponseDynamics {
  id: number;
  reach: number;
  time: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  speed: number;
  acceleration: number;
  yawRate: number;
  previousX: number; previousY: number; previousZ: number;
  previousVx: number; previousVy: number; previousVz: number;
  previousAcceleration: number; previousYawRate: number; previousBank: number;
  headingX: number; headingY: number; headingZ: number;
  previousHeadingX: number; previousHeadingY: number; previousHeadingZ: number;
  bank: number; bankRate: number;
  nativeBank: number; previousNativeBank: number;
  quietSince: number; handoffTime: number; handoffError: number; handoffRate: number;
  holdUntil: number;
  decisionTime: number; decisionHash: number; decisionThreat: number;
  heldX: number; heldY: number; heldZ: number; heldRate: number;
  mode: 'avoid' | 'recover';
  blocked: boolean;
  admission: 'player' | 'peer';
  cause: TrafficAvoidanceDiagnostics['cause'];
  neighborCount: number;
  threat: number;
  timeToContactS: number;
  side: -1 | 0 | 1;
  playerSide: -1 | 0 | 1;
  hazardId: number;
}

function responseMotionQuiet(s: ResponseState): boolean {
  return s.mode === 'recover' && !s.blocked && Math.abs(s.phase) < 0.002
    && Math.hypot(s.ox, s.oy, s.oz) < 0.03 && Math.abs(s.rate - 1) < 0.002
    && Math.hypot(s.ovx, s.ovy, s.ovz) < 0.03 && Math.hypot(s.oax, s.oay, s.oaz) < 0.03
    && Math.abs(s.paceAcceleration) < 0.03;
}

function handoffBankOffset(s: ResponseState, time: number): number {
  const u = clamp((time - s.handoffTime) / BANK_HANDOFF_S, 0, 1);
  const u2 = u * u, u3 = u2 * u;
  return s.handoffError * (1 - 3 * u2 + 2 * u3) + s.handoffRate * BANK_HANDOFF_S * (u - 2 * u2 + u3);
}

type SampleSource = (id: number, timeS: number, out: TrafficWorldPoint) => void;
const point = (): TrafficWorldPoint => ({ x: 0, y: 0, z: 0 });
const clamp = (n: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, n));
const movingSource = (): MovingSource => ({ id: -2, reach: 0, time: 0, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0 });
const NO_AVOIDANCE: TrafficAvoidanceDiagnostics = Object.freeze({ cause: 'none', neighborCount: 0,
  threat: 0, timeToContactS: null, side: 0, hazardId: -2 });
/** Convert positive longitudinal acceleration to a bounded light signal. */
export function trafficAccelerationSignal(accelerationMps2: number): number {
  return clamp((accelerationMps2 - 0.8) / 7.2, 0, 1);
}

/** Local response changes presentation only. Source routes remain fixed. */
export class TrafficInteraction {
  private readonly states = new Map<number, ResponseState>();
  private evasion: PlayerEvasionPose | null = null;
  private readonly evasionPulse = { p: 0, v: 0, a: 0 };
  private player: { timeS: number; radiusM: number; position: TrafficWorldPoint; velocity: TrafficWorldPoint } | null = null;
  private playerSpeed = 0;
  private playerLeadTime = 0;
  private playerLeadX = 0;
  private playerLeadY = 0;
  private playerLeadZ = 0;
  private playerLeadLengthSquared = 1e-8;
  private lastTime = -Infinity;
  private readonly before = point();
  private readonly after = point();
  private readonly from = point();
  private readonly goal = point();
  private readonly accepted = point();
  private readonly base = point();
  private readonly motion = newTrafficMotionResult();
  private readonly admissionPrevious = point();
  private readonly admissionMotion = newTrafficMotionResult();
  private readonly nativePoint = point();
  private readonly nativeMotion = newTrafficMotionResult();
  private readonly considered: Uint32Array;
  private readonly sensedNative: Float64Array;
  /** Participant index by id: the slot of the first participant with that id, or -1. */
  private readonly participantSlot: Int32Array;
  private readonly participantSlotIds: number[] = [];
  private participantsIndexed = true;
  private generation = 0;
  private fixedTime = NaN;
  private sensorTime = -Infinity;
  private readonly observations = new Map<number, Observation>();
  private readonly observationOrder: Observation[] = [];
  private readonly peers = Array.from({ length: MAX_SENSED }, movingSource);
  private peerCount = 0;
  private readonly stateSnapshot = new Map<number, MovingSource>();
  private readonly snapshotRows = Array.from({ length: MAX_ACTIVE }, movingSource);
  private readonly hazards: Hazard[] = Array.from({ length: MAX_HAZARDS }, () => ({ ...movingSource(), threat: 0, closestTime: 0, gap: Infinity, contactTime: Infinity, priority: 0 }));
  private hazardCount = 0;
  private readonly forecast: ResponseDynamics = { phase: 0, rate: 1, paceAcceleration: 0,
    ox: 0, oy: 0, oz: 0, ovx: 0, ovy: 0, ovz: 0, oax: 0, oay: 0, oaz: 0 };
  private readonly forecastTarget: EscapeTarget = { x: 0, y: 0, z: 0, rate: 1, side: 0 };
  private readonly forecastPath = new Float64Array((PREDICTION_STEPS + 1) * 4);
  private readonly prediction = { threat: 0, closestTime: 0, gap: Infinity, contactTime: Infinity, priority: 0 };
  private readonly admissionRows: AdmissionCandidate[] = Array.from({ length: MAX_SENSED }, () => ({
    sourceIndex: 0, playerThreat: false, contactTime: Infinity, gap: Infinity, corridor: 0, id: 0,
  }));
  private readonly admissionOrder: AdmissionCandidate[] = [];
  private readonly ownSource = movingSource();
  private readonly playerSource = movingSource();
  private readonly bounds: TrafficInteractionBounds = { x: 0, y: 0, z: 0, radiusM: 0 };
  private worstObservation: Observation | undefined;
  private worstDirty = true;
  private peerResponses = 0;
  private maxHazards = 0;
  private neighborRouteSamples = 0;
  private peerCandidatePairs = 0;
  private readonly escape = { x: 0, y: 0, z: 0, rate: 1, side: 0 as -1 | 0 | 1 };

  constructor(private readonly sampleSource: SampleSource, private readonly clearance: TrafficEscortClearance,
    sourceCount: number, private readonly immutableSourceStart = sourceCount) {
    this.considered = new Uint32Array(sourceCount);
    this.participantSlot = new Int32Array(sourceCount).fill(-1);
    // Only immutable routes can reuse exact samples between rendered frames.
    this.sensedNative = new Float64Array((sourceCount - immutableSourceStart) * 8).fill(NaN);
  }

  private reset(): void {
    this.states.clear(); this.observations.clear(); this.stateSnapshot.clear();
    this.peerCount = 0; this.peerResponses = 0; this.fixedTime = NaN; this.sensorTime = -Infinity;
    this.worstObservation = undefined; this.worstDirty = true;
    this.maxHazards = 0; this.neighborRouteSamples = 0; this.peerCandidatePairs = 0;
  }

  /** Canonical motion has one owner. Legacy response state cannot add a second displacement. */
  setEvasion(evasion: PlayerEvasionPose | null): void {
    if ((evasion === null) !== (this.evasion === null)) this.reset();
    this.evasion = evasion;
    this.indexParticipants();
  }

  /**
   * Maps each participant id to the first participant that has it. The map is built once per
   * setEvasion, so acceptedParticipant does not scan the list. A participant with an id outside
   * [0, participantSlot.length) turns the index off, and the scan answers instead.
   */
  private indexParticipants(): void {
    for (const id of this.participantSlotIds) this.participantSlot[id] = -1;
    this.participantSlotIds.length = 0;
    this.participantsIndexed = true;
    if (this.evasion === null) return;
    const participants = this.evasion.participants;
    for (let p = 0; p < participants.length; p += 1) {
      const id = participants[p]!.id;
      if (!Number.isInteger(id) || id < 0 || id >= this.participantSlot.length) {
        this.participantsIndexed = false;
        return;
      }
      if (this.participantSlot[id] === -1) {
        this.participantSlot[id] = p;
        this.participantSlotIds.push(id);
      }
    }
  }

  private acceptedParticipant(id: number): EvasionParticipant | undefined {
    const evasion = this.evasion;
    if (evasion === null) return undefined;
    if (this.participantsIndexed && Number.isInteger(id) && id >= 0 && id < this.participantSlot.length) {
      const slot = this.participantSlot[id]!;
      return slot === -1 ? undefined : evasion.participants[slot]!;
    }
    for (const actor of evasion.participants) if (actor.id === id) return actor;
    return undefined;
  }

  /** Cover the current and projected player positions with one bounded sphere. */
  queryBounds(timeS: number, out: TrafficInteractionBounds): boolean {
    const p = this.player;
    if (p === null) return false;
    const time = Math.floor((timeS + 1e-8) / TRAFFIC_RESPONSE_STEP_S) * TRAFFIC_RESPONSE_STEP_S;
    const dt = time - p.timeS;
    const speed = this.playerSpeed;
    const leadTime = this.playerLeadTime;
    out.x = p.position.x + p.velocity.x * (dt + leadTime * 0.5);
    out.y = p.position.y + p.velocity.y * (dt + leadTime * 0.5);
    out.z = p.position.z + p.velocity.z * (dt + leadTime * 0.5);
    out.radiusM = TRAFFIC_RESPONSE_RADIUS_M + speed * leadTime * 0.5;
    return true;
  }

  private corridorDistanceSquared(x: number, y: number, z: number, time: number): number {
    const p = this.player!;
    const dt = time - p.timeS;
    const dx = this.playerLeadX, dy = this.playerLeadY, dz = this.playerLeadZ;
    const rx = x - p.position.x - p.velocity.x * dt;
    const ry = y - p.position.y - p.velocity.y * dt;
    const rz = z - p.position.z - p.velocity.z * dt;
    const projection = clamp((rx * dx + ry * dy + rz * dz) / this.playerLeadLengthSquared, 0, 1);
    return (rx - dx * projection) ** 2 + (ry - dy * projection) ** 2 + (rz - dz * projection) ** 2;
  }

  setPlayerMotion(input: TrafficPlayerMotion | null): void {
    if (input === null) { this.player = null; this.reset(); return; }
    const { position: p, velocity: v, timeS, radiusM } = input;
    if (![p.x, p.y, p.z, v.x, v.y, v.z, timeS, radiusM].every(Number.isFinite) || radiusM <= 0 || radiusM > 100) {
      throw new Error('SKYRIVER_TRAFFIC_PLAYER_MOTION_INVALID');
    }
    const prior = this.player;
    if (prior !== null) {
      const dt = timeS - prior.timeS;
      const error = Math.hypot(p.x - prior.position.x - prior.velocity.x * dt,
        p.y - prior.position.y - prior.velocity.y * dt, p.z - prior.position.z - prior.velocity.z * dt);
      if (dt < 0 || dt > 2 || error > 80) this.reset();
    }
    if (this.player === null) this.player = { timeS, radiusM, position: point(), velocity: point() };
    this.player.timeS = timeS; this.player.radiusM = radiusM;
    this.player.position.x = p.x; this.player.position.y = p.y; this.player.position.z = p.z;
    this.player.velocity.x = v.x; this.player.velocity.y = v.y; this.player.velocity.z = v.z;
    this.playerSpeed = Math.hypot(v.x, v.y, v.z);
    this.playerLeadTime = this.playerSpeed > 0 ? Math.min(HORIZON_S, MAX_LEAD_M / this.playerSpeed) : 0;
    this.playerLeadX = v.x * this.playerLeadTime;
    this.playerLeadY = v.y * this.playerLeadTime;
    this.playerLeadZ = v.z * this.playerLeadTime;
    this.playerLeadLengthSquared = Math.max(1e-8,
      this.playerLeadX * this.playerLeadX + this.playerLeadY * this.playerLeadY + this.playerLeadZ * this.playerLeadZ);
  }

  begin(timeS: number): void {
    this.generation = (this.generation + 1) >>> 0;
    if (this.generation === 0) { this.considered.fill(0); this.generation = 1; }
    if (timeS < this.lastTime || timeS - this.lastTime > 2) this.reset();
    this.lastTime = timeS;
    if (this.evasion !== null) return;
    if (this.player === null) return;
    const tickTime = Math.ceil((timeS - 1e-8) / TRAFFIC_RESPONSE_STEP_S) * TRAFFIC_RESPONSE_STEP_S;
    if (Number.isNaN(this.fixedTime)) this.fixedTime = tickTime;
    this.refreshPeers(this.fixedTime);
    while (this.fixedTime + TRAFFIC_RESPONSE_STEP_S <= tickTime + 1e-8) {
      this.fixedTime += TRAFFIC_RESPONSE_STEP_S;
      this.refreshPeers(this.fixedTime);
      // Every response reads accepted peer poses from before this simultaneous step.
      this.snapshotStates();
      for (const state of this.states.values()) {
        if (state.time + TRAFFIC_RESPONSE_STEP_S <= this.fixedTime + 1e-8) this.step(state);
      }
      for (const [id, state] of this.states) {
        if (!responseMotionQuiet(state)) continue;
        this.sampleSource(id, state.time, this.base);
        if (Math.hypot(state.x - this.base.x, state.y - this.base.y, state.z - this.base.z) < 0.03) {
          if (Number.isNaN(state.quietSince) || state.time - state.quietSince < TRAFFIC_RESPONSE_STEP_S - 1e-8) continue;
          if (!Number.isNaN(state.handoffTime)) {
            if (this.lastTime - state.handoffTime < BANK_HANDOFF_S - 1e-8) continue;
          } else if (Math.abs(state.bank - state.nativeBank) > 0.0005
            || Math.abs(state.previousBank - state.previousNativeBank) > 0.0005) continue;
          if (state.admission === 'peer') this.peerResponses -= 1;
          this.states.delete(id);
        }
      }
    }
  }

  private snapshotStates(): void {
    this.stateSnapshot.clear();
    let slot = 0;
    for (const s of this.states.values()) {
      const row = this.snapshotRows[slot++]!;
      row.id = s.id; row.time = s.time; row.reach = s.reach;
      row.x = s.x; row.y = s.y; row.z = s.z; row.vx = s.vx; row.vy = s.vy; row.vz = s.vz;
      this.stateSnapshot.set(s.id, row);
    }
  }

  private observe(id: number, reach: number, time: number, position: TrafficWorldPoint,
    distanceSquared = this.corridorDistanceSquared(position.x, position.y, position.z, time)): void {
    if (distanceSquared > TRAFFIC_RESPONSE_RADIUS_M ** 2) return;
    const priority = Math.max(0, Math.sqrt(distanceSquared) - reach);
    let observation = this.observations.get(id);
    if (observation === undefined && this.observations.size >= MAX_SENSED) {
      if (this.worstDirty) {
        this.worstObservation = undefined;
        for (const row of this.observations.values()) {
          if (this.worstObservation === undefined || row.priority > this.worstObservation.priority
            || (row.priority === this.worstObservation.priority && row.id > this.worstObservation.id)) this.worstObservation = row;
        }
        this.worstDirty = false;
      }
      const worst = this.worstObservation!;
      if (priority > worst.priority || (priority === worst.priority && id >= worst.id)) return;
      this.observations.delete(worst.id);
      observation = worst;
    }
    if (observation === undefined) observation = { ...movingSource(), priority, seen: time };
    observation.id = id; observation.reach = reach; observation.time = time; observation.seen = time;
    observation.x = position.x; observation.y = position.y; observation.z = position.z; observation.priority = priority;
    this.observations.set(id, observation);
    this.worstDirty = true;
  }

  private refreshPeers(time: number): void {
    const sensorTime = Math.floor((time + 1e-8) / SENSOR_STEP_S) * SENSOR_STEP_S;
    if (sensorTime <= this.sensorTime + 1e-8) return;
    this.sensorTime = sensorTime;
    this.neighborRouteSamples = 0; this.peerCandidatePairs = 0;
    this.observationOrder.length = 0;
    for (const [id, observation] of this.observations) {
      if (time - observation.seen > OBSERVATION_LIFETIME_S + 1e-8) {
        this.observations.delete(id); this.worstDirty = true; continue;
      }
      this.observationOrder.push(observation);
    }
    this.observationOrder.sort((a, b) => a.priority - b.priority || a.id - b.id);
    this.peerCount = 0;
    for (const observation of this.observationOrder) {
      const peer = this.peers[this.peerCount++]!;
      peer.id = observation.id; peer.reach = observation.reach; peer.time = sensorTime;
      const state = this.states.get(peer.id);
      if (state !== undefined) {
        const dt = sensorTime - state.time;
        peer.x = state.x + state.vx * dt; peer.y = state.y + state.vy * dt; peer.z = state.z + state.vz * dt;
        peer.vx = state.vx; peer.vy = state.vy; peer.vz = state.vz;
      } else {
        this.sampleSource(peer.id, sensorTime, this.before);
        this.sampleSource(peer.id, sensorTime + SAMPLE_S, this.after);
        this.neighborRouteSamples += 2;
        peer.x = this.before.x; peer.y = this.before.y; peer.z = this.before.z;
        peer.vx = (this.after.x - this.before.x) / SAMPLE_S;
        peer.vy = (this.after.y - this.before.y) / SAMPLE_S;
        peer.vz = (this.after.z - this.before.z) / SAMPLE_S;
      }
    }
    this.snapshotStates();
    // Physical contact urgency owns admission. Corridor distance only breaks equal threats.
    this.admissionOrder.length = 0;
    if (this.states.size >= MAX_ACTIVE) return;
    for (let i = 0; i < this.peerCount; i += 1) {
      const source = this.peers[i]!;
      if (this.states.has(source.id)) continue;
      this.selectHazards(source, true);
      let playerThreat = false, contactTime = Infinity, gap = Infinity;
      for (let h = 0; h < this.hazardCount; h += 1) {
        const hazard = this.hazards[h]!;
        if (hazard.id === -1 && Number.isFinite(hazard.contactTime)) playerThreat = true;
        else if (hazard.gap <= 2 && Number.isFinite(hazard.contactTime)) {
          contactTime = Math.min(contactTime, hazard.contactTime);
          gap = Math.min(gap, hazard.gap);
        }
      }
      if (!playerThreat && !Number.isFinite(contactTime)) continue;
      const row = this.admissionRows[this.admissionOrder.length]!;
      row.sourceIndex = i; row.playerThreat = playerThreat; row.contactTime = contactTime; row.gap = gap;
      row.corridor = this.corridorDistanceSquared(source.x, source.y, source.z, sensorTime); row.id = source.id;
      this.admissionOrder.push(row);
    }
    this.admissionOrder.sort((a, b) => Number(b.playerThreat) - Number(a.playerThreat)
      || a.contactTime - b.contactTime || a.gap - b.gap || a.corridor - b.corridor || a.id - b.id);
    for (const candidate of this.admissionOrder) {
      if (this.states.size >= MAX_ACTIVE) break;
      if (!candidate.playerThreat && this.peerResponses >= MAX_PEER_RESPONSES) continue;
      this.admit(this.peers[candidate.sourceIndex]!, candidate.playerThreat ? 'player' : 'peer');
    }
  }

  private predict(own: MovingSource, hazard: MovingSource): void {
    const dt = own.time - hazard.time;
    const rx = hazard.x + hazard.vx * dt - own.x;
    const ry = hazard.y + hazard.vy * dt - own.y;
    const rz = hazard.z + hazard.vz * dt - own.z;
    const vx = hazard.vx - own.vx, vy = hazard.vy - own.vy, vz = hazard.vz - own.vz;
    const relativeSq = vx * vx + vy * vy + vz * vz;
    const approach = rx * vx + ry * vy + rz * vz;
    const physical = own.reach + hazard.reach;
    const distanceSq = rx * rx + ry * ry + rz * rz;
    this.prediction.gap = Infinity; this.prediction.contactTime = Infinity; this.prediction.priority = 0;
    if ((relativeSq < 9 || approach >= 0) && distanceSq > (physical + 4) ** 2) {
      this.prediction.threat = 0; this.prediction.closestTime = Infinity; return;
    }
    const closest = clamp(-approach / Math.max(1, relativeSq), 0, HORIZON_S);
    const separation = Math.hypot(rx + vx * closest, ry + vy * closest, rz + vz * closest);
    const gap = separation - physical;
    const contactRadius = physical + (hazard.id === -1 ? 8 : 2);
    if (distanceSq <= contactRadius * contactRadius) this.prediction.contactTime = 0;
    else if (relativeSq > 1e-8) {
      const discriminant = approach * approach - relativeSq * (distanceSq - contactRadius * contactRadius);
      if (discriminant >= 0) {
        const entry = (-approach - Math.sqrt(discriminant)) / relativeSq;
        if (entry >= 0 && entry <= HORIZON_S) this.prediction.contactTime = entry;
      }
    }
    if (hazard.id === -1) {
      const clearance = physical + 16;
      this.prediction.threat = clamp((clearance * 1.8 - separation) / clearance, 0, 1)
        * (1 - 0.15 * closest / HORIZON_S);
    } else this.prediction.threat = clamp((8 - gap) / 8, 0, 1) * (1 - 0.25 * closest / HORIZON_S);
    this.prediction.gap = gap;
    this.prediction.closestTime = closest;
    this.prediction.priority = Number.isFinite(this.prediction.contactTime)
      ? 100 + 20 * (1 - this.prediction.contactTime / HORIZON_S) + 10 * Math.max(0, -gap) / Math.max(1, physical)
      : this.prediction.threat;
  }

  private addHazard(source: MovingSource): void {
    if (this.prediction.threat <= 0.01) return;
    let slot = this.hazardCount;
    if (slot === MAX_HAZARDS) {
      slot = -1;
      for (let i = 0; i < this.hazardCount; i += 1) {
        const h = this.hazards[i]!;
        if (h.id === -1) continue;
        if (slot < 0 || h.priority < this.hazards[slot]!.priority
          || (h.priority === this.hazards[slot]!.priority && h.id > this.hazards[slot]!.id)) slot = i;
      }
      if (slot < 0 || this.prediction.priority < this.hazards[slot]!.priority) return;
    } else this.hazardCount += 1;
    const h = this.hazards[slot]!;
    h.id = source.id; h.reach = source.reach; h.time = source.time;
    h.x = source.x; h.y = source.y; h.z = source.z; h.vx = source.vx; h.vy = source.vy; h.vz = source.vz;
    h.threat = this.prediction.threat; h.closestTime = this.prediction.closestTime;
    h.gap = this.prediction.gap; h.contactTime = this.prediction.contactTime; h.priority = this.prediction.priority;
  }

  private selectHazards(own: MovingSource, countPairs = false): void {
    this.hazardCount = 0;
    const p = this.player!;
    const player = this.playerSource;
    player.id = -1; player.reach = p.radiusM; player.time = p.timeS;
    player.x = p.position.x; player.y = p.position.y; player.z = p.position.z;
    player.vx = p.velocity.x; player.vy = p.velocity.y; player.vz = p.velocity.z;
    this.predict(own, player); this.addHazard(player);
    for (let i = 0; i < this.peerCount; i += 1) {
      const peer = this.peers[i]!;
      if (peer.id === own.id) continue;
      const observed = this.observations.get(peer.id);
      if (observed === undefined || own.time - observed.seen > OBSERVATION_LIFETIME_S + 1e-8) continue;
      if (countPairs) this.peerCandidatePairs += 1;
      const snapshot = this.stateSnapshot.get(peer.id) ?? peer;
      this.predict(own, snapshot); this.addHazard(snapshot);
    }
    this.maxHazards = Math.max(this.maxHazards, this.hazardCount);
  }

  private admit(source: MovingSource, admission: 'player' | 'peer'): void {
    const x = Math.fround(source.x), y = Math.fround(source.y), z = Math.fround(source.z);
    if (!this.clearance.isClear(x, y, z, source.reach)) return;
    const previous = this.admissionPrevious;
    this.sampleSource(source.id, source.time - TRAFFIC_RESPONSE_STEP_S, previous);
    this.measure(source.id, source.time - TRAFFIC_RESPONSE_STEP_S, previous, this.admissionMotion);
    previous.x = Math.fround(previous.x); previous.y = Math.fround(previous.y); previous.z = Math.fround(previous.z);
    if (!this.clearance.isClear(previous.x, previous.y, previous.z, source.reach)) return;
    this.goal.x = x; this.goal.y = y; this.goal.z = z;
    const distance = Math.hypot(x - previous.x, y - previous.y, z - previous.z);
    this.clearance.sweep(previous, this.goal, source.reach, distance + 0.002, this.accepted);
    if (Math.hypot(this.accepted.x - x, this.accepted.y - y, this.accepted.z - z) > 0.002) return;
    this.measure(source.id, source.time, source, this.motion);
    this.states.set(source.id, { id: source.id, reach: source.reach, time: source.time,
      phase: 0, rate: 1, paceAcceleration: 0, x, y, z, vx: this.motion.vx, vy: this.motion.vy, vz: this.motion.vz,
      speed: Math.hypot(this.motion.vx, this.motion.vy, this.motion.vz), acceleration: this.motion.acceleration, yawRate: this.motion.yawRate, ox: 0, oy: 0, oz: 0,
      ovx: 0, ovy: 0, ovz: 0, oax: 0, oay: 0, oaz: 0,
      previousX: previous.x, previousY: previous.y, previousZ: previous.z,
      previousVx: this.admissionMotion.vx, previousVy: this.admissionMotion.vy, previousVz: this.admissionMotion.vz,
      previousAcceleration: this.admissionMotion.acceleration, previousYawRate: this.admissionMotion.yawRate, previousBank: this.admissionMotion.bank,
      previousHeadingX: this.admissionMotion.vx, previousHeadingY: this.admissionMotion.vy, previousHeadingZ: this.admissionMotion.vz,
      headingX: this.motion.vx, headingY: this.motion.vy, headingZ: this.motion.vz, bank: this.motion.bank,
      bankRate: clamp((this.motion.bank - this.admissionMotion.bank) / TRAFFIC_RESPONSE_STEP_S, -BANK_RATE, BANK_RATE),
      nativeBank: this.motion.bank, previousNativeBank: this.admissionMotion.bank, quietSince: NaN, handoffTime: NaN, handoffError: 0, handoffRate: 0,
      decisionTime: -Infinity, decisionHash: 0, decisionThreat: 0,
      holdUntil: source.time, heldX: 0, heldY: 0, heldZ: 0, heldRate: 1,
      mode: 'avoid', blocked: false, admission, cause: admission, neighborCount: 0,
      threat: 0, timeToContactS: Infinity, side: 0, playerSide: 0, hazardId: admission === 'player' ? -1 : -2 });
    if (admission === 'peer') this.peerResponses += 1;
    const state = this.states.get(source.id)!;
    if (state.time + TRAFFIC_RESPONSE_STEP_S <= this.fixedTime + 1e-8) this.step(state);
  }

  /** Observe local sources and admit direct player threats without a camera condition. */
  consider(id: number, reach: number, timeS: number): void {
    if (this.evasion !== null) return;
    if (this.player === null || this.considered[id] === this.generation) return;
    this.considered[id] = this.generation;
    const time = Math.floor((timeS + 1e-8) / TRAFFIC_RESPONSE_STEP_S) * TRAFFIC_RESPONSE_STEP_S;
    const state = this.states.get(id);
    if (state !== undefined) {
      const dt = time - state.time;
      this.base.x = state.x + state.vx * dt; this.base.y = state.y + state.vy * dt; this.base.z = state.z + state.vz * dt;
      this.observe(id, reach, time, this.base);
      return;
    }
    const sensedAt = (id - this.immutableSourceStart) * 8;
    if (sensedAt >= 0 && this.sensedNative[sensedAt] === time) {
      this.base.x = this.sensedNative[sensedAt + 1]!;
      this.base.y = this.sensedNative[sensedAt + 2]!;
      this.base.z = this.sensedNative[sensedAt + 3]!;
    } else {
      this.sampleSource(id, time, this.base);
      if (sensedAt >= 0) {
        this.sensedNative[sensedAt] = time;
        this.sensedNative[sensedAt + 1] = this.base.x;
        this.sensedNative[sensedAt + 2] = this.base.y;
        this.sensedNative[sensedAt + 3] = this.base.z;
        this.sensedNative[sensedAt + 4] = NaN;
      }
    }
    const distanceSquared = this.corridorDistanceSquared(this.base.x, this.base.y, this.base.z, time);
    if (distanceSquared > TRAFFIC_RESPONSE_RADIUS_M ** 2) return;
    this.observe(id, reach, time, this.base, distanceSquared);
    if (this.states.size >= MAX_ACTIVE) return;
    if (sensedAt >= 0 && this.sensedNative[sensedAt + 4] === time) {
      this.motion.vx = this.motion.baseVx = this.sensedNative[sensedAt + 5]!;
      this.motion.vy = this.motion.baseVy = this.sensedNative[sensedAt + 6]!;
      this.motion.vz = this.motion.baseVz = this.sensedNative[sensedAt + 7]!;
    } else {
      this.measureVelocity(id, time, this.motion);
      if (sensedAt >= 0) {
        this.sensedNative[sensedAt + 4] = time;
        this.sensedNative[sensedAt + 5] = this.motion.vx;
        this.sensedNative[sensedAt + 6] = this.motion.vy;
        this.sensedNative[sensedAt + 7] = this.motion.vz;
      }
    }
    const own = this.ownSource;
    own.id = id; own.reach = reach; own.time = time;
    own.x = this.base.x; own.y = this.base.y; own.z = this.base.z;
    own.vx = this.motion.vx; own.vy = this.motion.vy; own.vz = this.motion.vz;
    const p = this.player!;
    const player = this.playerSource;
    player.id = -1; player.reach = p.radiusM; player.time = p.timeS;
    player.x = p.position.x; player.y = p.position.y; player.z = p.position.z;
    player.vx = p.velocity.x; player.vy = p.velocity.y; player.vz = p.velocity.z;
    this.predict(own, player);
    if (this.prediction.threat > 0.01 && Number.isFinite(this.prediction.contactTime)) this.admit(own, 'player');
  }

  private measureVelocity(id: number, timeS: number, out: TrafficMotionResult): void {
    this.sampleSource(id, timeS - SAMPLE_S, this.before);
    this.sampleSource(id, timeS + SAMPLE_S, this.after);
    out.vx = (this.after.x - this.before.x) / (2 * SAMPLE_S);
    out.vy = (this.after.y - this.before.y) / (2 * SAMPLE_S);
    out.vz = (this.after.z - this.before.z) / (2 * SAMPLE_S);
    out.baseVx = out.vx; out.baseVy = out.vy; out.baseVz = out.vz;
  }

  private measure(id: number, timeS: number, centre: TrafficWorldPoint, out: TrafficMotionResult): void {
    this.sampleSource(id, timeS - SAMPLE_S, this.before);
    this.sampleSource(id, timeS + SAMPLE_S, this.after);
    out.vx = (this.after.x - this.before.x) / (2 * SAMPLE_S);
    out.vy = (this.after.y - this.before.y) / (2 * SAMPLE_S);
    out.vz = (this.after.z - this.before.z) / (2 * SAMPLE_S);
    const bankSample = 0.25;
    this.sampleSource(id, timeS - bankSample, this.before);
    this.sampleSource(id, timeS + bankSample, this.after);
    const previousSpeed = Math.hypot(centre.x - this.before.x, centre.y - this.before.y, centre.z - this.before.z) / bankSample;
    const nextSpeed = Math.hypot(this.after.x - centre.x, this.after.y - centre.y, this.after.z - centre.z) / bankSample;
    out.acceleration = (nextSpeed - previousSpeed) / bankSample;
    out.yawRate = motionYawRate(centre.x - this.before.x, centre.z - this.before.z,
      this.after.x - centre.x, this.after.z - centre.z, bankSample);
    out.bank = motionBank(out.yawRate, Math.hypot(out.vx, out.vy, out.vz));
    out.headingX = out.vx; out.headingY = out.vy; out.headingZ = out.vz;
    out.baseVx = out.vx; out.baseVy = out.vy; out.baseVz = out.vz;
    out.thrust = trafficAccelerationSignal(out.acceleration); out.brake = trafficAccelerationSignal(-out.acceleration);
  }

  resolve(id: number, timeS: number, base: TrafficWorldPoint, out: TrafficMotionResult, measure: boolean): void {
    out.x = base.x; out.y = base.y; out.z = base.z;
    out.vx = out.vy = out.vz = out.baseVx = out.baseVy = out.baseVz = 0;
    out.acceleration = out.thrust = out.brake = out.yawRate = out.bank = 0;
    out.headingX = out.headingY = out.headingZ = 0;
    if (this.evasion !== null) {
      const actor = this.acceptedParticipant(id);
      if (measure || actor !== undefined) this.measure(id, timeS, base, out);
      if (actor === undefined) return;
      out.x = actor.x; out.y = actor.y; out.z = actor.z;
      out.vx = actor.vx; out.vy = actor.vy; out.vz = actor.vz;
      out.headingX = actor.vx; out.headingY = actor.vy; out.headingZ = actor.vz;
      sampleEvasionPulse(timeS - actor.startTick / 30, this.evasionPulse);
      const sampleSpanS = 0.25;
      const ax = (this.after.x - 2 * base.x + this.before.x) / (sampleSpanS * sampleSpanS) + actor.targetX * this.evasionPulse.a;
      const ay = (this.after.y - 2 * base.y + this.before.y) / (sampleSpanS * sampleSpanS) + actor.targetY * this.evasionPulse.a;
      const az = (this.after.z - 2 * base.z + this.before.z) / (sampleSpanS * sampleSpanS) + actor.targetZ * this.evasionPulse.a;
      const speed = Math.hypot(actor.vx, actor.vy, actor.vz);
      out.acceleration = speed > 0.01 ? (actor.vx * ax + actor.vy * ay + actor.vz * az) / speed : 0;
      out.yawRate = motionYawRate(actor.vx, actor.vz, actor.vx + ax * SAMPLE_S, actor.vz + az * SAMPLE_S, SAMPLE_S);
      out.bank = motionBank(out.yawRate, speed);
      out.thrust = trafficAccelerationSignal(out.acceleration);
      out.brake = trafficAccelerationSignal(-out.acceleration);
      return;
    }
    const state = this.states.get(id);
    if (measure || state !== undefined) {
      if (state !== undefined && Number.isNaN(state.handoffTime)) this.measureVelocity(id, timeS, out);
      else this.measure(id, timeS, base, out);
    }
    if (state === undefined) return;
    const dt = TRAFFIC_RESPONSE_STEP_S;
    const alpha = clamp((timeS - state.time + dt) / dt, 0, 1);
    const a2 = alpha * alpha, a3 = a2 * alpha;
    const h0 = 2 * a3 - 3 * a2 + 1, h1 = -2 * a3 + 3 * a2;
    const t0 = (a3 - 2 * a2 + alpha) * dt, t1 = (a3 - a2) * dt;
    this.from.x = state.previousX; this.from.y = state.previousY; this.from.z = state.previousZ;
    if (state.blocked) {
      this.goal.x = state.previousX + (state.x - state.previousX) * alpha;
      this.goal.y = state.previousY + (state.y - state.previousY) * alpha;
      this.goal.z = state.previousZ + (state.z - state.previousZ) * alpha;
      out.vx = alpha < 1 ? (state.x - state.previousX) / dt : 0;
      out.vy = alpha < 1 ? (state.y - state.previousY) / dt : 0;
      out.vz = alpha < 1 ? (state.z - state.previousZ) / dt : 0;
    } else {
      this.goal.x = h0 * state.previousX + h1 * state.x + t0 * state.previousVx + t1 * state.vx;
      this.goal.y = h0 * state.previousY + h1 * state.y + t0 * state.previousVy + t1 * state.vy;
      this.goal.z = h0 * state.previousZ + h1 * state.z + t0 * state.previousVz + t1 * state.vz;
      const d0 = (6 * a2 - 6 * alpha) / dt, d1 = -d0;
      const v0 = 3 * a2 - 4 * alpha + 1, v1 = 3 * a2 - 2 * alpha;
      out.vx = d0 * state.previousX + d1 * state.x + v0 * state.previousVx + v1 * state.vx;
      out.vy = d0 * state.previousY + d1 * state.y + v0 * state.previousVy + v1 * state.vy;
      out.vz = d0 * state.previousZ + d1 * state.z + v0 * state.previousVz + v1 * state.vz;
    }
    const distance = Math.hypot(this.goal.x - this.from.x, this.goal.y - this.from.y, this.goal.z - this.from.z);
    this.clearance.sweep(this.from, this.goal, state.reach, distance + 0.002, this.accepted);
    out.x = this.accepted.x; out.y = this.accepted.y; out.z = this.accepted.z;
    if (Math.hypot(out.x - this.goal.x, out.y - this.goal.y, out.z - this.goal.z) > 0.002) out.vx = out.vy = out.vz = 0;
    const moving = Math.hypot(out.vx, out.vy, out.vz) > 0.5;
    out.headingX = moving ? out.vx : state.previousHeadingX + (state.headingX - state.previousHeadingX) * alpha;
    out.headingY = moving ? out.vy : state.previousHeadingY + (state.headingY - state.previousHeadingY) * alpha;
    out.headingZ = moving ? out.vz : state.previousHeadingZ + (state.headingZ - state.previousHeadingZ) * alpha;
    out.acceleration = state.previousAcceleration + (state.acceleration - state.previousAcceleration) * alpha;
    out.yawRate = state.previousYawRate + (state.yawRate - state.previousYawRate) * alpha;
    out.bank = Number.isNaN(state.handoffTime)
      ? state.previousBank + (state.bank - state.previousBank) * alpha
      : out.bank + handoffBankOffset(state, timeS);
    out.thrust = trafficAccelerationSignal(out.acceleration); out.brake = trafficAccelerationSignal(-out.acceleration);
  }

  private chooseEscape(s: ResponseState, baseSpeed: number, fvx: number, fvy: number, fvz: number): void {
    const escape = this.escape;
    escape.x = escape.y = escape.z = 0;
    escape.rate = 1 + clamp(-s.phase * 0.7, -0.12, 0.12); escape.side = 0;
    s.cause = 'none'; s.neighborCount = 0; s.threat = 0; s.timeToContactS = Infinity; s.hazardId = -2;
    if (this.hazardCount === 0) {
      if (s.time < s.holdUntil) {
        escape.x = s.heldX; escape.y = s.heldY; escape.z = s.heldZ;
        escape.rate = s.heldRate; escape.side = s.side;
      } else if (Math.hypot(s.ox, s.oy, s.oz) < 1) s.playerSide = 0;
      return;
    }
    let primary = this.hazards[0]!;
    let hasPlayer = false;
    for (let i = 0; i < this.hazardCount; i += 1) {
      const h = this.hazards[i]!;
      if (h.id === -1) hasPlayer = true; else s.neighborCount += 1;
      if (h.id === -1 || (primary.id !== -1 && h.priority > primary.priority)) primary = h;
      s.threat = Math.max(s.threat, h.threat);
      s.timeToContactS = Math.min(s.timeToContactS, Number.isFinite(h.contactTime) ? h.contactTime : h.closestTime);
    }
    s.cause = hasPlayer ? (s.neighborCount > 0 ? 'both' : 'player') : 'peer';
    s.hazardId = primary.id;
    let decisionHash = 0;
    for (let i = 0; i < this.hazardCount; i += 1) decisionHash = (decisionHash + Math.imul(this.hazards[i]!.id + 2, 2654435761)) | 0;
    if (s.time - s.decisionTime < SENSOR_STEP_S - 1e-8 && decisionHash === s.decisionHash
      && Math.abs(s.threat - s.decisionThreat) < 0.08) {
      escape.x = s.heldX; escape.y = s.heldY; escape.z = s.heldZ;
      escape.rate = s.heldRate; escape.side = s.side;
      s.holdUntil = s.time + ESCAPE_HOLD_S;
      return;
    }
    s.decisionTime = s.time; s.decisionHash = decisionHash; s.decisionThreat = s.threat;
    const horizontal = Math.hypot(fvx, fvz);
    const sideX = horizontal > 0.01 ? fvz / horizontal : 1;
    const sideZ = horizontal > 0.01 ? -fvx / horizontal : 0;
    if (hasPlayer && s.playerSide === 0) {
      const lateral = s.ox * sideX + s.oz * sideZ;
      if (Math.abs(lateral) > MAX_OFFSET_M * 0.25) s.playerSide = Math.sign(lateral) as -1 | 1;
    }
    const p = this.player!;
    const playerAge = s.time - p.timeS;
    const playerAhead = (p.position.x + p.velocity.x * playerAge - s.x) * fvx
      + (p.position.y + p.velocity.y * playerAge - s.y) * fvy
      + (p.position.z + p.velocity.z * playerAge - s.z) * fvz >= -(s.reach + p.radiusM);
    // Relative velocity gives reciprocal peers opposite world escape directions.
    let escapeX = s.vz - primary.vz, escapeZ = primary.vx - s.vx;
    if (Math.hypot(escapeX, escapeZ) < 1) {
      const t = primary.closestTime;
      const age = s.time - primary.time;
      escapeX = s.x + s.vx * t - primary.x - primary.vx * (age + t);
      escapeZ = s.z + s.vz * t - primary.z - primary.vz * (age + t);
    }
    let preferredSide = Math.sign(escapeX * sideX + escapeZ * sideZ);
    if (preferredSide === 0) {
      const worldSide = s.id < primary.id ? 1 : -1;
      preferredSide = primary.id >= 0 ? (Math.sign(sideX * worldSide) || Math.sign(sideZ * worldSide)) : (s.side || 1);
    }
    const primaryAge = s.time - primary.time + primary.closestTime;
    const awayY = s.y + s.vy * primary.closestTime - primary.y - primary.vy * primaryAge;
    const preferredVertical = primary.id >= 0 ? (s.id < primary.id ? 1 : -1) : (Math.sign(awayY) || 1);
    let best = Infinity, bestOverlap = Infinity, bestPlayerOverlap = Infinity;
    for (const candidate of ESCAPES) {
      const lateral = candidate[0], vertical = candidate[1];
      if (hasPlayer && (lateral === 0 || (s.playerSide !== 0 && lateral !== s.playerSide)
        || (playerAhead ? candidate[2] > 1 : candidate[2] < 1))) continue;
      const targetX = sideX * lateral * MAX_OFFSET_M * s.threat;
      const targetZ = sideZ * lateral * MAX_OFFSET_M * s.threat;
      const targetY = vertical * MAX_OFFSET_M * 0.5 * s.threat;
      const rate = 1 + (candidate[2] - 1) * s.threat;
      let score = Math.abs(rate - 1) * 0.02 + (vertical === 0 ? 0 : 0.025);
      if (lateral !== 0 && lateral !== preferredSide) score += primary.id >= 0 ? 0.12 : 0.025;
      if (vertical !== 0 && vertical !== preferredVertical) score += primary.id >= 0 ? 0.12 : 0.025;
      if (s.side !== 0 && lateral !== 0 && lateral !== s.side) score += 0.6;
      const forecast = this.forecast;
      forecast.phase = s.phase; forecast.rate = s.rate; forecast.paceAcceleration = s.paceAcceleration;
      forecast.ox = s.ox; forecast.oy = s.oy; forecast.oz = s.oz;
      forecast.ovx = s.ovx; forecast.ovy = s.ovy; forecast.ovz = s.ovz;
      forecast.oax = s.oax; forecast.oay = s.oay; forecast.oaz = s.oaz;
      const target = this.forecastTarget;
      target.x = targetX; target.y = targetY; target.z = targetZ; target.rate = rate;
      for (let tick = 0; tick <= PREDICTION_STEPS; tick += 1) {
        const at = tick * 4;
        this.forecastPath[at] = forecast.phase;
        this.forecastPath[at + 1] = forecast.ox; this.forecastPath[at + 2] = forecast.oy; this.forecastPath[at + 3] = forecast.oz;
        if (tick < PREDICTION_STEPS) advanceResponse(forecast, target, baseSpeed);
      }
      let worstOverlap = 0, playerOverlap = 0;
      for (let i = 0; i < this.hazardCount; i += 1) {
        const h = this.hazards[i]!;
        const radius = s.reach + h.reach + 4;
        const radiusSq = radius * radius;
        for (let sample = 0; sample <= PREDICTION_TIMES.length; sample += 1) {
          const t = sample < PREDICTION_TIMES.length ? PREDICTION_TIMES[sample]! : clamp(h.closestTime, 0.1, HORIZON_S);
          const tick = clamp(t / TRAFFIC_RESPONSE_STEP_S, 0, PREDICTION_STEPS);
          const lo = Math.floor(tick), hi = Math.min(PREDICTION_STEPS, lo + 1), blend = tick - lo;
          const at = lo * 4, next = hi * 4;
          const phase = this.forecastPath[at]! + (this.forecastPath[next]! - this.forecastPath[at]!) * blend;
          const ox = this.forecastPath[at + 1]! + (this.forecastPath[next + 1]! - this.forecastPath[at + 1]!) * blend;
          const oy = this.forecastPath[at + 2]! + (this.forecastPath[next + 2]! - this.forecastPath[at + 2]!) * blend;
          const oz = this.forecastPath[at + 3]! + (this.forecastPath[next + 3]! - this.forecastPath[at + 3]!) * blend;
          const along = baseSpeed * (t + phase - s.phase);
          const age = s.time - h.time + t;
          const dx = s.x + fvx * along + ox - s.ox - h.x - h.vx * age;
          const dy = s.y + fvy * along + oy - s.oy - h.y - h.vy * age;
          const dz = s.z + fvz * along + oz - s.oz - h.z - h.vz * age;
          const separationSq = dx * dx + dy * dy + dz * dz;
          const physicalOverlap = Math.max(0, s.reach + h.reach + 2 - Math.sqrt(separationSq));
          if (h.id === -1) playerOverlap = Math.max(playerOverlap, physicalOverlap);
          else worstOverlap = Math.max(worstOverlap, physicalOverlap);
          const overlap = Math.max(0, 1 - separationSq / radiusSq);
          score += h.threat * (overlap * overlap * 20 + 0.2 / (1 + separationSq / radiusSq));
        }
      }
      const playerTied = Math.abs(playerOverlap - bestPlayerOverlap) <= 0.02;
      if (playerOverlap < bestPlayerOverlap - 0.02 || (playerTied && (worstOverlap < bestOverlap - 0.25
        || (Math.abs(worstOverlap - bestOverlap) <= 0.25 && score < best)))) {
        best = score; bestOverlap = worstOverlap; bestPlayerOverlap = playerOverlap;
        escape.x = targetX; escape.y = targetY; escape.z = targetZ;
        escape.rate = rate; escape.side = Math.sign(lateral) as -1 | 0 | 1;
      }
    }
    if (hasPlayer) s.playerSide = escape.side;
    s.holdUntil = s.time + ESCAPE_HOLD_S;
    s.heldX = escape.x; s.heldY = escape.y; s.heldZ = escape.z; s.heldRate = escape.rate;
  }

  private step(s: ResponseState): void {
    const dt = TRAFFIC_RESPONSE_STEP_S;
    const time = s.time + dt;
    this.measureVelocity(s.id, time + s.phase, this.motion);
    const baseSpeed = Math.max(1, Math.hypot(this.motion.vx, this.motion.vy, this.motion.vz));
    const fvx = this.motion.vx / baseSpeed, fvy = this.motion.vy / baseSpeed, fvz = this.motion.vz / baseSpeed;
    const own = this.ownSource;
    own.id = s.id; own.reach = s.reach; own.time = s.time;
    own.x = s.x; own.y = s.y; own.z = s.z; own.vx = s.vx; own.vy = s.vy; own.vz = s.vz;
    this.selectHazards(own);
    if (this.corridorDistanceSquared(s.x, s.y, s.z, s.time) > TRAFFIC_RESPONSE_RADIUS_M ** 2) this.hazardCount = 0;
    this.chooseEscape(s, baseSpeed, fvx, fvy, fvz);
    s.previousX = s.x; s.previousY = s.y; s.previousZ = s.z;
    s.previousVx = s.vx; s.previousVy = s.vy; s.previousVz = s.vz;
    s.previousHeadingX = s.headingX; s.previousHeadingY = s.headingY; s.previousHeadingZ = s.headingZ;
    s.previousAcceleration = s.acceleration; s.previousYawRate = s.yawRate; s.previousBank = s.bank;
    s.previousNativeBank = s.nativeBank;
    const wasBlocked = s.blocked;
    advanceResponse(s, this.escape, baseSpeed);
    this.sampleSource(s.id, time + s.phase, this.base);
    this.measure(s.id, time + s.phase, this.base, this.motion);
    this.goal.x = this.base.x + s.ox; this.goal.y = this.base.y + s.oy; this.goal.z = this.base.z + s.oz;
    this.from.x = s.x; this.from.y = s.y; this.from.z = s.z;
    const goalDistance = Math.hypot(this.goal.x - s.x, this.goal.y - s.y, this.goal.z - s.z);
    this.clearance.sweep(this.from, this.goal, s.reach, goalDistance + 0.002, this.accepted);
    s.blocked = Math.hypot(this.accepted.x - this.goal.x, this.accepted.y - this.goal.y, this.accepted.z - this.goal.z) > 0.002;
    let vx = this.motion.vx * s.rate + s.ovx;
    let vy = this.motion.vy * s.rate + s.ovy;
    let vz = this.motion.vz * s.rate + s.ovz;
    if (wasBlocked && Math.hypot(vx, vy, vz) > 0.01) {
      const currentYaw = Math.atan2(s.headingX, s.headingZ);
      const nextYaw = Math.atan2(vx, vz);
      const difference = Math.atan2(Math.sin(nextYaw - currentYaw), Math.cos(nextYaw - currentYaw));
      const currentPitch = Math.atan2(s.headingY, Math.hypot(s.headingX, s.headingZ));
      const nextPitch = Math.atan2(vy, Math.hypot(vx, vz));
      if (Math.hypot(difference, nextPitch - currentPitch) > 0.04) {
        const turn = Math.min(1, 0.6 * dt / Math.hypot(difference, nextPitch - currentPitch));
        const yaw = currentYaw + difference * turn;
        const pitch = currentPitch + (nextPitch - currentPitch) * turn;
        s.headingX = Math.sin(yaw) * Math.cos(pitch);
        s.headingY = Math.sin(pitch); s.headingZ = Math.cos(yaw) * Math.cos(pitch);
        this.accepted.x = s.x; this.accepted.y = s.y; this.accepted.z = s.z;
        s.blocked = true;
      }
    }
    if (s.blocked) {
      vx = vy = vz = 0;
      s.rate = 0; s.paceAcceleration = 0;
      s.ox = this.accepted.x - this.base.x; s.oy = this.accepted.y - this.base.y; s.oz = this.accepted.z - this.base.z;
      s.ovx = s.ovy = s.ovz = s.oax = s.oay = s.oaz = 0;
    }
    const speed = Math.hypot(vx, vy, vz);
    s.acceleration = s.blocked ? -s.speed / dt : this.motion.acceleration * s.rate * s.rate + s.paceAcceleration
      + (s.oax * vx + s.oay * vy + s.oaz * vz) / Math.max(1, speed);
    s.yawRate = speed > 2 && s.speed > 2 ? motionYawRate(s.vx, s.vz, vx, vz, dt) : 0;
    s.mode = this.hazardCount > 0 || time < s.holdUntil ? 'avoid' : 'recover';
    const quietMotion = responseMotionQuiet(s);
    let nativeBank = this.motion.bank;
    let quiet = false;
    if (quietMotion) {
      this.sampleSource(s.id, time, this.nativePoint);
      this.measure(s.id, time, this.nativePoint, this.nativeMotion);
      nativeBank = this.nativeMotion.bank;
      quiet = Math.hypot(this.accepted.x - this.nativePoint.x, this.accepted.y - this.nativePoint.y,
        this.accepted.z - this.nativePoint.z) < 0.03
        && Math.hypot(vx - this.nativeMotion.vx, vy - this.nativeMotion.vy, vz - this.nativeMotion.vz) < 0.03;
    }
    const nativeBankRate = (nativeBank - s.nativeBank) / dt;
    if (quiet) {
      if (Number.isNaN(s.quietSince)) s.quietSince = time;
      if (Number.isNaN(s.handoffTime) && time - s.quietSince >= QUIET_CONTROLLER_S - 1e-8) {
        s.handoffTime = s.time;
        s.handoffError = s.bank - s.nativeBank;
        s.handoffRate = s.bankRate - nativeBankRate;
      }
    } else {
      s.quietSince = s.handoffTime = NaN;
    }
    if (!Number.isNaN(s.handoffTime)) {
      const u = clamp((time - s.handoffTime) / BANK_HANDOFF_S, 0, 1), u2 = u * u;
      s.bank = nativeBank + handoffBankOffset(s, time);
      s.bankRate = nativeBankRate + s.handoffError * (6 * u2 - 6 * u) / BANK_HANDOFF_S
        + s.handoffRate * (1 - 4 * u + 3 * u2);
    } else {
      const desiredBank = quietMotion ? nativeBank : speed > 2 ? motionBank(s.yawRate, speed) : 0;
      const desiredBankRate = clamp(quietMotion ? nativeBankRate + (s.nativeBank - s.bank) * 4
        : (desiredBank - s.bank) * 4, -BANK_RATE, BANK_RATE);
      s.bankRate = clamp(s.bankRate + clamp(desiredBankRate - s.bankRate,
        -BANK_ACCELERATION * dt, BANK_ACCELERATION * dt), -BANK_RATE, BANK_RATE);
      s.bank = clamp(s.bank + s.bankRate * dt, -0.35, 0.35);
    }
    s.nativeBank = nativeBank;
    if (speed > 0.5) { s.headingX = vx; s.headingY = vy; s.headingZ = vz; }
    s.x = this.accepted.x; s.y = this.accepted.y; s.z = this.accepted.z;
    s.vx = vx; s.vy = vy; s.vz = vz; s.speed = speed; s.time = time;
    s.mode = this.hazardCount > 0 || s.time < s.holdUntil ? 'avoid' : 'recover';
    s.side = this.escape.side;
  }

  writeEvidence(id: number, timeS: number, motion: TrafficMotionResult, target: Float64Array, sampledBase?: TrafficWorldPoint): void {
    const state = this.states.get(id);
    const at = id * 16;
    target[at] = motion.baseVx; target[at + 1] = motion.baseVy; target[at + 2] = motion.baseVz;
    target[at + 3] = motion.vx; target[at + 4] = motion.vy; target[at + 5] = motion.vz;
    target[at + 6] = motion.acceleration; target[at + 7] = motion.thrust; target[at + 8] = motion.brake;
    target[at + 9] = state?.phase ?? 0;
    target[at + 10] = state?.ox ?? 0; target[at + 11] = state?.oy ?? 0; target[at + 12] = state?.oz ?? 0;
    target[at + 13] = state === undefined ? 0 : state.mode === 'avoid' ? 1 : 2;
    target[at + 14] = state === undefined ? 0 : state.blocked ? 2 : 1;
    target[at + 15] = state?.time ?? timeS;
    const actor = this.acceptedParticipant(id);
    if (actor !== undefined) {
      if (sampledBase) {
        this.base.x = sampledBase.x; this.base.y = sampledBase.y; this.base.z = sampledBase.z;
      } else this.sampleSource(id, timeS, this.base);
      target[at + 10] = actor.x - this.base.x;
      target[at + 11] = actor.y - this.base.y;
      target[at + 12] = actor.z - this.base.z;
      target[at + 13] = timeS - actor.startTick / 30 >= 2.4 ? 2 : 1;
      target[at + 14] = 1;
    }
  }

  diagnostics(id: number): TrafficAvoidanceDiagnostics {
    const actor = this.acceptedParticipant(id);
    if (actor !== undefined) {
      const evasion = this.evasion!;
      const playerYield = evasion.targetX !== 0 || evasion.targetY !== 0 || evasion.targetZ !== 0;
      return { cause: playerYield ? 'player' : 'peer', neighborCount: evasion.participants.length - 1,
        threat: this.lastTime - actor.startTick / 30 >= 2.4 ? 0 : 1, timeToContactS: null,
        side: Math.sign(actor.targetX || actor.targetZ || actor.targetY) as -1 | 0 | 1,
        hazardId: playerYield ? -1 : evasion.participants[0]!.id };
    }
    const s = this.states.get(id);
    if (s === undefined) return NO_AVOIDANCE;
    return { cause: s.cause, neighborCount: s.neighborCount, threat: s.threat,
      timeToContactS: Number.isFinite(s.timeToContactS) ? s.timeToContactS : null, side: s.side, hazardId: s.hazardId };
  }

  stats(): TrafficInteractionStats {
    if (this.evasion !== null) {
      const count = this.evasion.participants.length;
      const playerYield = this.evasion.targetX !== 0 || this.evasion.targetY !== 0 || this.evasion.targetZ !== 0;
      return { sensedSources: count, activeResponses: count, peerResponses: playerYield ? 0 : count,
        maxHazards: 0, sensorRefreshTimeS: this.lastTime, neighborRouteSamples: 0, peerCandidatePairs: 0 };
    }
    let sensedSources = 0;
    for (let i = 0; i < this.peerCount; i += 1) {
      const observed = this.observations.get(this.peers[i]!.id);
      if (observed !== undefined && this.fixedTime - observed.seen <= OBSERVATION_LIFETIME_S + 1e-8) sensedSources += 1;
    }
    return { sensedSources, activeResponses: this.states.size, peerResponses: this.peerResponses,
      maxHazards: this.maxHazards, sensorRefreshTimeS: this.sensorTime,
      neighborRouteSamples: this.neighborRouteSamples, peerCandidatePairs: this.peerCandidatePairs };
  }

  has(id: number): boolean { return this.evasion === null ? this.states.has(id) : this.acceptedParticipant(id) !== undefined; }
  forEachActive(visit: (id: number) => void): void {
    if (this.evasion !== null) { for (const actor of this.evasion.participants) visit(actor.id); }
    else for (const id of this.states.keys()) visit(id);
  }
}

export function newTrafficMotionResult(): TrafficMotionResult {
  return { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, baseVx: 0, baseVy: 0, baseVz: 0, acceleration: 0, yawRate: 0, bank: 0, headingX: 0, headingY: 0, headingZ: 0, thrust: 0, brake: 0 };
}
