import type { TrafficEscortClearance, TrafficWorldPoint } from './trafficBlockClearance';
import type { TrafficAvoidanceDiagnostics, TrafficInteractionStats, TrafficPlayerMotion } from './trafficTypes';

export const TRAFFIC_RESPONSE_RADIUS_M = 420;
export const TRAFFIC_RESPONSE_STEP_S = 1 / 30;
const HORIZON_S = 1.3;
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
const PREDICTION_BLENDS = PREDICTION_TIMES.map((t) => 1 - Math.exp(-2.5 * t));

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
  closestBlend: number;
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
  thrust: number;
  brake: number;
}

interface ResponseState {
  id: number;
  reach: number;
  time: number;
  phase: number;
  rate: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  speed: number;
  acceleration: number;
  ox: number;
  oy: number;
  oz: number;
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
  private player: { timeS: number; radiusM: number; position: TrafficWorldPoint; velocity: TrafficWorldPoint } | null = null;
  private lastTime = -Infinity;
  private readonly centre = point();
  private readonly before = point();
  private readonly after = point();
  private readonly from = point();
  private readonly goal = point();
  private readonly accepted = point();
  private readonly base = point();
  private readonly motion = newTrafficMotionResult();
  private readonly considered: Uint32Array;
  private generation = 0;
  private fixedTime = NaN;
  private sensorTime = -Infinity;
  private readonly observations = new Map<number, Observation>();
  private readonly observationOrder: Observation[] = [];
  private readonly peers = Array.from({ length: MAX_SENSED }, movingSource);
  private peerCount = 0;
  private readonly stateSnapshot = new Map<number, MovingSource>();
  private readonly snapshotRows = Array.from({ length: MAX_ACTIVE }, movingSource);
  private readonly hazards: Hazard[] = Array.from({ length: MAX_HAZARDS }, () => ({ ...movingSource(), threat: 0, closestTime: 0, closestBlend: 0, gap: Infinity, contactTime: Infinity, priority: 0 }));
  private hazardCount = 0;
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

  constructor(private readonly sampleSource: SampleSource, private readonly clearance: TrafficEscortClearance, sourceCount: number) {
    this.considered = new Uint32Array(sourceCount);
  }

  private reset(): void {
    this.states.clear(); this.observations.clear(); this.stateSnapshot.clear();
    this.peerCount = 0; this.peerResponses = 0; this.fixedTime = NaN; this.sensorTime = -Infinity;
    this.worstObservation = undefined; this.worstDirty = true;
    this.maxHazards = 0; this.neighborRouteSamples = 0; this.peerCandidatePairs = 0;
  }

  /** Cover the current and projected player positions with one bounded sphere. */
  queryBounds(timeS: number, out: TrafficInteractionBounds): boolean {
    const p = this.player;
    if (p === null) return false;
    const time = Math.floor((timeS + 1e-8) / TRAFFIC_RESPONSE_STEP_S) * TRAFFIC_RESPONSE_STEP_S;
    const dt = time - p.timeS;
    const speed = Math.hypot(p.velocity.x, p.velocity.y, p.velocity.z);
    const leadTime = speed > 0 ? Math.min(HORIZON_S, MAX_LEAD_M / speed) : 0;
    out.x = p.position.x + p.velocity.x * (dt + leadTime * 0.5);
    out.y = p.position.y + p.velocity.y * (dt + leadTime * 0.5);
    out.z = p.position.z + p.velocity.z * (dt + leadTime * 0.5);
    out.radiusM = TRAFFIC_RESPONSE_RADIUS_M + speed * leadTime * 0.5;
    return true;
  }

  private corridorDistanceSquared(x: number, y: number, z: number, time: number): number {
    const p = this.player!;
    const dt = time - p.timeS;
    const speed = Math.hypot(p.velocity.x, p.velocity.y, p.velocity.z);
    const leadTime = speed > 0 ? Math.min(HORIZON_S, MAX_LEAD_M / speed) : 0;
    const dx = p.velocity.x * leadTime, dy = p.velocity.y * leadTime, dz = p.velocity.z * leadTime;
    const rx = x - p.position.x - p.velocity.x * dt;
    const ry = y - p.position.y - p.velocity.y * dt;
    const rz = z - p.position.z - p.velocity.z * dt;
    const projection = clamp((rx * dx + ry * dy + rz * dz) / Math.max(1e-8, dx * dx + dy * dy + dz * dz), 0, 1);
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
  }

  begin(timeS: number): void {
    this.generation = (this.generation + 1) >>> 0;
    if (this.generation === 0) { this.considered.fill(0); this.generation = 1; }
    if (timeS < this.lastTime || timeS - this.lastTime > 2) this.reset();
    this.lastTime = timeS;
    if (this.player === null) return;
    const tickTime = Math.floor((timeS + 1e-8) / TRAFFIC_RESPONSE_STEP_S) * TRAFFIC_RESPONSE_STEP_S;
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
        if (state.mode !== 'recover' || Math.abs(state.phase) >= 0.002 || Math.hypot(state.ox, state.oy, state.oz) >= 0.03
          || Math.abs(state.rate - 1) >= 0.002 || state.blocked) continue;
        this.sampleSource(id, state.time, this.base);
        if (Math.hypot(state.x - this.base.x, state.y - this.base.y, state.z - this.base.z) < 0.03) {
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

  private observe(id: number, reach: number, time: number, position: TrafficWorldPoint): void {
    const distanceSquared = this.corridorDistanceSquared(position.x, position.y, position.z, time);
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
    h.closestBlend = 1 - Math.exp(-2.5 * clamp(h.closestTime, 0.1, HORIZON_S));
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
    this.states.set(source.id, { id: source.id, reach: source.reach, time: source.time,
      phase: 0, rate: 1, x, y, z, vx: source.vx, vy: source.vy, vz: source.vz,
      speed: Math.hypot(source.vx, source.vy, source.vz), acceleration: 0, ox: 0, oy: 0, oz: 0,
      mode: 'avoid', blocked: false, admission, cause: admission, neighborCount: 0,
      threat: 0, timeToContactS: Infinity, side: 0, playerSide: 0, hazardId: admission === 'player' ? -1 : -2 });
    if (admission === 'peer') this.peerResponses += 1;
  }

  /** Observe local sources and admit direct player threats without a camera condition. */
  consider(id: number, reach: number, timeS: number): void {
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
    this.sampleSource(id, time, this.base);
    if (this.corridorDistanceSquared(this.base.x, this.base.y, this.base.z, time) > TRAFFIC_RESPONSE_RADIUS_M ** 2) return;
    this.observe(id, reach, time, this.base);
    if (this.states.size >= MAX_ACTIVE) return;
    this.measure(id, time, this.base, this.motion);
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

  private measure(id: number, timeS: number, centre: TrafficWorldPoint, out: TrafficMotionResult): void {
    this.sampleSource(id, timeS - SAMPLE_S, this.before);
    this.sampleSource(id, timeS + SAMPLE_S, this.after);
    out.vx = (this.after.x - this.before.x) / (2 * SAMPLE_S);
    out.vy = (this.after.y - this.before.y) / (2 * SAMPLE_S);
    out.vz = (this.after.z - this.before.z) / (2 * SAMPLE_S);
    const previousSpeed = Math.hypot(centre.x - this.before.x, centre.y - this.before.y, centre.z - this.before.z) / SAMPLE_S;
    const nextSpeed = Math.hypot(this.after.x - centre.x, this.after.y - centre.y, this.after.z - centre.z) / SAMPLE_S;
    out.acceleration = (nextSpeed - previousSpeed) / SAMPLE_S;
    out.baseVx = out.vx; out.baseVy = out.vy; out.baseVz = out.vz;
    out.thrust = trafficAccelerationSignal(out.acceleration); out.brake = trafficAccelerationSignal(-out.acceleration);
  }

  resolve(id: number, timeS: number, base: TrafficWorldPoint, out: TrafficMotionResult, measure: boolean): void {
    out.x = base.x; out.y = base.y; out.z = base.z;
    out.vx = out.vy = out.vz = out.baseVx = out.baseVy = out.baseVz = 0;
    out.acceleration = out.thrust = out.brake = 0;
    const state = this.states.get(id);
    if (measure || state !== undefined) this.measure(id, timeS, base, out);
    if (state === undefined) return;
    const elapsed = timeS - state.time;
    const dt = elapsed <= 1e-8 ? 0 : clamp(elapsed, 0, TRAFFIC_RESPONSE_STEP_S);
    if (dt === 0) {
      this.accepted.x = state.x; this.accepted.y = state.y; this.accepted.z = state.z;
    } else {
      this.from.x = state.x; this.from.y = state.y; this.from.z = state.z;
      this.goal.x = state.x + state.vx * dt;
      this.goal.y = state.y + state.vy * dt;
      this.goal.z = state.z + state.vz * dt;
      this.clearance.sweep(this.from, this.goal, state.reach, state.speed * dt, this.accepted);
    }
    out.x = this.accepted.x; out.y = this.accepted.y; out.z = this.accepted.z;
    out.vx = state.vx; out.vy = state.vy; out.vz = state.vz;
    out.acceleration = state.acceleration;
    out.thrust = trafficAccelerationSignal(state.acceleration); out.brake = trafficAccelerationSignal(-state.acceleration);
  }

  private chooseEscape(s: ResponseState, baseSpeed: number, fvx: number, fvy: number, fvz: number): void {
    const escape = this.escape;
    escape.x = escape.y = escape.z = 0;
    escape.rate = 1 + clamp(-s.phase * 0.7, -0.12, 0.12); escape.side = 0;
    s.cause = 'none'; s.neighborCount = 0; s.threat = 0; s.timeToContactS = Infinity; s.hazardId = -2;
    if (this.hazardCount === 0) { s.playerSide = 0; return; }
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
    const horizontal = Math.hypot(fvx, fvz);
    const sideX = horizontal > 0.01 ? fvz / horizontal : 1;
    const sideZ = horizontal > 0.01 ? -fvx / horizontal : 0;
    if (!hasPlayer) s.playerSide = 0;
    else if (s.playerSide === 0) {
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
      if (s.side !== 0 && lateral !== 0 && lateral !== s.side) score += 0.035;
      const speedDelta = baseSpeed * rate - s.speed;
      const acceleration = clamp(speedDelta / 0.75, -45, 24);
      const accelerationTime = Math.abs(acceleration) > 1e-8 ? Math.abs(speedDelta / acceleration) : 0;
      let worstOverlap = 0, playerOverlap = 0;
      for (let i = 0; i < this.hazardCount; i += 1) {
        const h = this.hazards[i]!;
        const radius = s.reach + h.reach + 4;
        const radiusSq = radius * radius;
        for (let sample = 0; sample <= PREDICTION_TIMES.length; sample += 1) {
          const t = sample < PREDICTION_TIMES.length ? PREDICTION_TIMES[sample]! : clamp(h.closestTime, 0.1, HORIZON_S);
          const ramp = Math.min(t, accelerationTime);
          const along = acceleration * ramp * ramp * 0.5 + speedDelta * Math.max(0, t - accelerationTime);
          const blend = sample < PREDICTION_TIMES.length ? PREDICTION_BLENDS[sample]! : h.closestBlend;
          const age = s.time - h.time + t;
          const dx = s.x + s.vx * t + fvx * along + (targetX - s.ox) * blend - h.x - h.vx * age;
          const dy = s.y + s.vy * t + fvy * along + (targetY - s.oy) * blend - h.y - h.vy * age;
          const dz = s.z + s.vz * t + fvz * along + (targetZ - s.oz) * blend - h.z - h.vz * age;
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
  }

  private step(s: ResponseState): void {
    const dt = TRAFFIC_RESPONSE_STEP_S;
    const time = s.time + dt;
    this.sampleSource(s.id, time + s.phase, this.centre);
    this.measure(s.id, time + s.phase, this.centre, this.motion);
    const baseSpeed = Math.max(1, Math.hypot(this.motion.vx, this.motion.vy, this.motion.vz));
    const fvx = this.motion.vx / baseSpeed, fvy = this.motion.vy / baseSpeed, fvz = this.motion.vz / baseSpeed;
    const own = this.ownSource;
    own.id = s.id; own.reach = s.reach; own.time = s.time;
    own.x = s.x; own.y = s.y; own.z = s.z; own.vx = s.vx; own.vy = s.vy; own.vz = s.vz;
    this.selectHazards(own);
    if (this.corridorDistanceSquared(s.x, s.y, s.z, s.time) > TRAFFIC_RESPONSE_RADIUS_M ** 2) this.hazardCount = 0;
    this.chooseEscape(s, baseSpeed, fvx, fvy, fvz);
    const desiredRate = this.escape.rate;
    s.rate += clamp(desiredRate - s.rate, -0.42 * dt, 0.28 * dt);
    const nextPhase = clamp(s.phase + (s.rate - 1) * dt, -MAX_TIME_OFFSET_S, MAX_TIME_OFFSET_S);
    const response = 1 - Math.exp(-dt * 2.5);
    const ox = s.ox + (this.escape.x - s.ox) * response;
    const oy = s.oy + (this.escape.y - s.oy) * response;
    const oz = s.oz + (this.escape.z - s.oz) * response;
    this.sampleSource(s.id, time + nextPhase, this.base);
    this.goal.x = this.base.x + ox; this.goal.y = this.base.y + oy; this.goal.z = this.base.z + oz;
    this.from.x = s.x; this.from.y = s.y; this.from.z = s.z;
    const goalDistance = Math.hypot(this.goal.x - s.x, this.goal.y - s.y, this.goal.z - s.z);
    const recoverySpeed = clamp((goalDistance - baseSpeed * s.rate * dt) * 2, 0, baseSpeed * 0.12);
    const targetSpeed = baseSpeed * s.rate + recoverySpeed;
    const maxSpeed = Math.max(0, s.speed + clamp(targetSpeed - s.speed, -45 * dt, 24 * dt));
    this.clearance.sweep(this.from, this.goal, s.reach, maxSpeed * dt, this.accepted);
    const vx = (this.accepted.x - s.x) / dt, vy = (this.accepted.y - s.y) / dt, vz = (this.accepted.z - s.z) / dt;
    const speed = Math.hypot(vx, vy, vz);
    s.acceleration = (speed - s.speed) / dt;
    s.blocked = speed * dt + 0.002 < Math.min(goalDistance, maxSpeed * dt);
    s.x = this.accepted.x; s.y = this.accepted.y; s.z = this.accepted.z;
    s.vx = vx; s.vy = vy; s.vz = vz; s.speed = speed;
    s.phase = nextPhase; s.ox = ox; s.oy = oy; s.oz = oz; s.time = time;
    s.mode = this.hazardCount > 0 ? 'avoid' : 'recover';
    s.side = this.escape.side;
  }

  writeEvidence(id: number, timeS: number, motion: TrafficMotionResult, target: Float64Array): void {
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
  }

  diagnostics(id: number): TrafficAvoidanceDiagnostics {
    const s = this.states.get(id);
    if (s === undefined) return NO_AVOIDANCE;
    return { cause: s.cause, neighborCount: s.neighborCount, threat: s.threat,
      timeToContactS: Number.isFinite(s.timeToContactS) ? s.timeToContactS : null, side: s.side, hazardId: s.hazardId };
  }

  stats(): TrafficInteractionStats {
    let sensedSources = 0;
    for (let i = 0; i < this.peerCount; i += 1) {
      const observed = this.observations.get(this.peers[i]!.id);
      if (observed !== undefined && this.fixedTime - observed.seen <= OBSERVATION_LIFETIME_S + 1e-8) sensedSources += 1;
    }
    return { sensedSources, activeResponses: this.states.size, peerResponses: this.peerResponses,
      maxHazards: this.maxHazards, sensorRefreshTimeS: this.sensorTime,
      neighborRouteSamples: this.neighborRouteSamples, peerCandidatePairs: this.peerCandidatePairs };
  }

  has(id: number): boolean { return this.states.has(id); }
  forEachActive(visit: (id: number) => void): void { for (const id of this.states.keys()) visit(id); }
}

export function newTrafficMotionResult(): TrafficMotionResult {
  return { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, baseVx: 0, baseVy: 0, baseVz: 0, acceleration: 0, thrust: 0, brake: 0 };
}
