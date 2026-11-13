import { createRequire } from 'node:module';
import { beforeAll, describe, expect, it } from 'vitest';
import { advanceState, createInitialState, createSkyriverSimConfig, FLYER_COLLISION_RADIUS_M,
  MAX_CONTACT_PATH, type SkyriverSimConfig, type SkyriverState } from '../src/sim/systems';
import { SKYRIVER_NEUTRAL_INPUT, type SkyriverInput } from '../src/sim/input';
import { createTrafficForecast, newTrafficForecastSample, type TrafficForecast } from '../src/world/trafficForecast';
import { createFiniteTrafficNeighborhood, createTrafficNeighborhoodWorkspace,
  SHARED_TRAFFIC_LIMITS, type TrafficNeighborhoodRequest, type NeighborhoodView } from '../src/world/trafficNeighborhood';
import type { SkyriverSolidComponent } from '../src/world/solidQuery';
import { PlayerEvasionCoordinator, samplePlayerEvasionPulse, playerEvasionRoll, playerEvasionTier, sampleEvasionPulse, interpolatePlayerEvasion, idlePlayerEvasion } from '../src/sim/playerEvasion';
import { requiredTrafficBurst, pitchedVerticalBurst } from './support/requiredTrafficBurst';
import { createSkyriverRuntime, encodeSkyriverState, decodeSkyriverState } from '../src/sim/runtime';
import { currentEvasionThreats } from '../src/sim/evasionThreat';
import { createSkyriverIdentity } from '../src/sim/identity';
import { InstancedMesh, Matrix4, Mesh, PerspectiveCamera, Vector3 } from 'three';
import { createSkyriverTraffic } from '../src/render/traffic';

interface Point { readonly x: number; readonly y: number; readonly z: number }
interface FixedSource extends Point {
  readonly id: number; readonly vx: number; readonly vy: number; readonly vz: number;
  readonly radiusM: number; readonly errorM: number;
  readonly fromTimeS?: number;
}
interface CityOracle {
  readonly componentCount: number;
  sweep(a: Point, b: Point, radiusM: number): { readonly gapM: number; readonly sourceId: number | null };
}
interface Proof {
  createFixedTrafficForecast(rows: readonly FixedSource[]): TrafficForecast;
  buildThreatRecipe(scenario: string, states: readonly SkyriverState[], radiusM: number): readonly FixedSource[];
  createCityOracle(rows: readonly SkyriverSolidComponent[]): CityOracle;
  relativeSweptGap(a: Point, b: Point, c: Point, d: Point, radiusM: number): { readonly gapM: number };
}
const proof: Proof = createRequire(import.meta.url)('../tools/render-evidence/player-evasion.cjs');
const DT = 1 / 30, FRAMES = 240;
const difference = (a: Point, b: Point): Point => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
const magnitude = (p: Point): number => Math.hypot(p.x, p.y, p.z);
const interpolate = (a: Point, b: Point, t: number): Point => ({ x: a.x + (b.x - a.x) * t,
  y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t });
let config: SkyriverSimConfig, city: CityOracle, empty: TrafficForecast, reference: readonly SkyriverState[], npcRadiusM: number;

function trace(forecast: TrafficForecast, frames = FRAMES,
  inputAt: (tick: number) => SkyriverInput = () => SKYRIVER_NEUTRAL_INPUT,
  initial?: SkyriverState): readonly SkyriverState[] {
  const local = { ...config, trafficForecast: forecast };
  const states = [initial ?? createInitialState(local)];
  for (let tick = 1; tick <= frames; tick++) states.push(advanceState(states.at(-1)!, [inputAt(tick)], local));
  return states;
}

function pathFrom(forecast: TrafficForecast, id: number, tick: number, steps = 138): Float64Array {
  const path = new Float64Array((steps + 1) * 3), point = newTrafficForecastSample();
  for (let step = 0; step <= steps; step++) {
    forecast.position(id, (tick - 1 + step) * DT, point);
    path.set([point.x, point.y + 32, point.z], step * 3);
  }
  return path;
}

function select(ids: readonly number[]) {
  return (_view: NeighborhoodView) => ({ status: 'complete' as const, count: ids.length, ids: Int32Array.from(ids) });
}

function accepted(state: SkyriverState, forecast: TrafficForecast, id: number) {
  const native = newTrafficForecastSample();
  forecast.sample(id, state.tick * DT, native);
  return { native, pose: state.evasion.participants.find(actor => actor.id === id) ?? native };
}

function assertCarrierProgress(states: readonly SkyriverState[], intended: readonly SkyriverState[]): void {
  for (let tick = 1; tick < states.length; tick++) {
    const a = states[tick - 1]!, b = states[tick]!, c = intended[tick - 1]!, d = intended[tick]!;
    const carrier = difference(difference(b.flight, a.flight), difference(b.evasion, a.evasion));
    const expected = difference(d.flight, c.flight);
    const yaw = b.flight.yaw * Math.PI * 2, pitch = b.flight.pitch * Math.PI * 2;
    const forward = { x: Math.sin(yaw) * Math.cos(pitch), y: Math.sin(pitch), z: Math.cos(yaw) * Math.cos(pitch) };
    const dot = (p: Point): number => p.x * forward.x + p.y * forward.y + p.z * forward.z;
    expect(dot(carrier), `carrier travel at${b.tick}`).toBeGreaterThanOrEqual(dot(expected) - .001);
    expect(b.flight.speed, `carrier speed at${b.tick}`).toBeGreaterThanOrEqual(d.flight.speed - .000001);
  }
}

function assertSweptClear(states: readonly SkyriverState[], forecast: TrafficForecast, ids: readonly number[]): void {
  for (let tick = 1; tick < states.length; tick++) {
    const before = states[tick - 1]!, after = states[tick]!;
    const player = [{ ...before.flight, t: 0 }, ...after.contactPath, { ...after.flight, t: 1 }];
    for (let segment = 1; segment < player.length; segment++) {
      const hit = city.sweep(player[segment - 1]!, player[segment]!, FLYER_COLLISION_RADIUS_M);
      expect(hit.gapM, `player solid${hit.sourceId} at${after.tick}`).toBeGreaterThanOrEqual(-.0001);
    }
    for (const id of ids) {
      const a = accepted(before, forecast, id), b = accepted(after, forecast, id);
      const reach = FLYER_COLLISION_RADIUS_M + a.native.radiusM + 2 + a.native.errorM
        + forecast.segmentErrorM(id, DT, before.tick * DT);
      for (let segment = 1; segment < player.length; segment++) {
        const p = player[segment - 1]!, q = player[segment]!;
        expect(proof.relativeSweptGap(p, q, interpolate(a.pose, b.pose, p.t), interpolate(a.pose, b.pose, q.t), reach).gapM,
          `player/source${id} at${after.tick}`).toBeGreaterThanOrEqual(-.0001);
      }
      const hit = city.sweep(a.pose, b.pose, a.native.radiusM + 2 + a.native.errorM);
      expect(hit.gapM, `NPC${id}/solid${hit.sourceId} at${after.tick}`).toBeGreaterThanOrEqual(-.0001);
    }
    for (let left = 0; left < ids.length; left++) for (let right = left + 1; right < ids.length; right++) {
      const a = accepted(before, forecast, ids[left]!), b = accepted(after, forecast, ids[left]!);
      const c = accepted(before, forecast, ids[right]!), d = accepted(after, forecast, ids[right]!);
      const reach = a.native.radiusM + c.native.radiusM + 2 + a.native.errorM + c.native.errorM
        + forecast.segmentErrorM(a.native.id, DT, before.tick * DT) + forecast.segmentErrorM(c.native.id, DT, before.tick * DT);
      expect(proof.relativeSweptGap(a.pose, b.pose, c.pose, d.pose, reach).gapM,
        `NPC${ids[left]}/${ids[right]} at${after.tick}`).toBeGreaterThanOrEqual(-.0001);
    }
  }
}

function localNpcPair(): readonly FixedSource[] {
  const delta = difference(reference[64]!.flight, reference[62]!.flight), length = magnitude(delta);
  const direction = { x: delta.x / length, y: delta.y / length, z: delta.z / length }, target = reference[63]!.flight;
  return [-1, 1].map((sign, id) => ({ id,
    x: target.x + direction.z * 45 - sign * direction.x * 210,
    y: target.y - sign * direction.y * 210,
    z: target.z - direction.x * 45 - sign * direction.z * 210,
    vx: sign * direction.x * 100, vy: sign * direction.y * 100, vz: sign * direction.z * 100,
    radiusM: config.trafficForecast.radiusM(id), errorM: .25 }));
}

function burstTrace(initialPitch?: number) {
  const fixture = requiredTrafficBurst(config, FRAMES, initialPitch), forecast = proof.createFixedTrafficForecast(fixture.rows);
  const local = { ...config, startMode: 1 as const, trafficForecast: forecast };
  const states = [fixture.reference[0]!];
  for (let tick = 1; tick <= FRAMES; tick++) states.push(advanceState(states.at(-1)!, [fixture.inputAt(tick)], local));
  return { fixture, forecast, local, states };
}

function initializeCity(): void {
  if (config) return;
  config = createSkyriverSimConfig(424242, 'autopilot');
  city = proof.createCityOracle(config.boxes);
  empty = proof.createFixedTrafficForecast([]);
  reference = trace(empty);
  npcRadiusM = config.trafficForecast.radiusM(0);
  expect(city.componentCount).toBeGreaterThan(22000);
}

describe('shared neighborhood over actual providers', () => {
  it('returns real native knots and keeps plan storage intact when the guard uses another workspace', () => {
    const source = createTrafficForecast(424242, { cpuCount: 16, webCount: 64, tourCount: 32 });
    const tick = 301, path = pathFrom(source, 0, tick);
    const plan = createTrafficNeighborhoodWorkspace(source.count), guard = createTrafficNeighborhoodWorkspace(source.count);
    const request: TrafficNeighborhoodRequest = { kind: 'plan', tick, playerPath: path, playerRadiusM: FLYER_COLLISION_RADIUS_M, accepted: [], selectActors: select([0]) };
    const result = source.neighborhood(request, plan);
    expect(result.status).toBe('complete');
    expect(result.view.steps).toBe(138);
    expect(result.counts.transactions).toBe(1);
    expect(result.actorCount).toBe(1);
    const ids = Array.from(result.view.ids.slice(0, result.view.count));
    expect(ids).toEqual([...ids].sort((a, b) => a - b));
    expect(new Set(ids).size).toBe(ids.length);
    const slot = ids.indexOf(0), stride = 139 * 3;
    expect(slot).toBeGreaterThanOrEqual(0);
    const point = newTrafficForecastSample();
    for (const step of [0, 1, 54, 66, 72, 108, 137, 138]) {
      source.position(0, (tick - 1 + step) * DT, point);
      const at = slot * stride + step * 3;
      expect(magnitude(difference({ x: result.view.nominal[at]!, y: result.view.nominal[at + 1]!, z: result.view.nominal[at + 2]! }, point))).toBeLessThan(.000001);
    }
    const saved = Array.from(result.view.nominal.slice(0, result.view.count * stride));
    const short = source.neighborhood({ kind: 'guard', tick: tick + 1, playerPath: path.slice(0, 6), playerRadiusM: FLYER_COLLISION_RADIUS_M, accepted: [] }, guard);
    expect(short.status).toBe('complete');
    expect(short.view.steps).toBe(1);
    expect(short.counts.positionEvaluations).toBeLessThanOrEqual(4096);
    expect(Array.from(result.view.nominal.slice(0, result.view.count * stride))).toEqual(saved);
    expect(result.counts.sourceRowsVisited).toBeLessThanOrEqual(65536);
    expect(result.counts.uniqueCandidates).toBeLessThanOrEqual(1024);
    expect(result.counts.retainedSources).toBeLessThanOrEqual(128);
    expect(result.counts.positionEvaluations).toBeLessThanOrEqual(144384);
    for (let row = 0; row < result.view.count; row++) {
      const id = result.view.ids[row]!;
      for (let step = 1; step <= 138; step++) {
        source.position(id, (tick - 1 + step - .5) * DT, point);
        const at = row * stride + step * 3;
        const midpoint = { x: (result.view.nominal[at - 3]! + result.view.nominal[at]!) * .5,
          y: (result.view.nominal[at - 2]! + result.view.nominal[at + 1]!) * .5,
          z: (result.view.nominal[at - 1]! + result.view.nominal[at + 2]!) * .5 };
        expect(magnitude(difference(point, midpoint)), `native interval${id}/${step}`)
          .toBeLessThanOrEqual(result.view.segmentErrorM[row * 138 + step - 1]! + .0001);
      }
    }
  }, 120000);

  it('retains a rejected candidate after actor expansion without resampling its table or losing actor identity', () => {
    const focus = { x: 0, y: 1400, z: 0 };
    const rows = [{ id: 11, x: focus.x + 90 }, { id: 3, x: focus.x + 130 }].map(row => ({ ...row,
      y: focus.y, z: focus.z, vx: 0, vy: 0, vz: 0, radiusM: 10, errorM: .25 }));
    const source = proof.createFixedTrafficForecast(rows);
    let sampleCalls = 0, positionCalls = 0;
    const knots = new Set<string>();
    const observed = { ...source,
      sample(...args: Parameters<TrafficForecast['sample']>) { sampleCalls++; source.sample(...args); },
      position(...args: Parameters<TrafficForecast['position']>) {
        positionCalls++;
        const key = `${args[0]}:${Math.round(args[1] / DT)}`;
        expect(knots.has(key), 'a source knot cannot be evaluated again after region expansion').toBe(false);
        knots.add(key); source.position(...args);
      },
    };
    const finite = createFiniteTrafficNeighborhood([11, 3], observed);
    const path = new Float64Array(139 * 3);
    for (let step = 0; step <= 138; step++) path.set([focus.x, focus.y, focus.z], step * 3);
    let selectionCalls = 0;
    const result = finite({ kind: 'plan', tick: 1, playerPath: path, playerRadiusM: FLYER_COLLISION_RADIUS_M, accepted: [],
      selectActors(view) {
        selectionCalls++;
        expect(Array.from(view.ids.slice(0, view.count)), 'observer3 is outside initial discovery').toEqual([11]);
        return { status: 'complete', count: 1, ids: view.ids };
      } }, createTrafficNeighborhoodWorkspace(source.count));
    expect(result.status).toBe('complete');
    expect(selectionCalls).toBe(1);
    expect(Array.from(result.view.ids.slice(0, result.view.count))).toEqual([3, 11]);
    expect(result.view.ids[result.actorSlots[0]!], 'a resort cannot replace selected actor11 with observer3').toBe(11);
    expect(sampleCalls).toBe(0);
    expect(positionCalls).toBe(278);
    expect(positionCalls).toBe(knots.size);
    expect(result.counts.positionEvaluations).toBe(sampleCalls + positionCalls);
    expect(result.counts.tableSamples).toBe(278);
    expect(result.counts.uniqueCandidates).toBe(2);
  });

  it('includes off-sensor accepted actors and checks their observers through the complete return path', () => {
    const focus = { x: 0, y: 1400, z: 0 };
    const source = proof.createFixedTrafficForecast([
      { id: 0, x: focus.x + 200, y: focus.y, z: focus.z, vx: 0, vy: 0, vz: 0, radiusM: 10, errorM: .25 },
      { id: 1, x: focus.x + 205, y: focus.y, z: focus.z, vx: 0, vy: 0, vz: 0, radiusM: 10, errorM: .25 },
    ]);
    const path = new Float64Array(139 * 3), offsets = new Float64Array(139 * 3);
    for (let step = 0; step <= 138; step++) path.set([focus.x, focus.y, focus.z], step * 3);
    const actual = { x: focus.x + 201, y: focus.y + 1, z: focus.z };
    const result = createFiniteTrafficNeighborhood([1], source)({ kind: 'plan', tick: 1, playerPath: path,
      playerRadiusM: FLYER_COLLISION_RADIUS_M, accepted: [{ id: 0, offsets, position: actual }], selectActors: select([0]) },
    createTrafficNeighborhoodWorkspace(source.count));
    expect(result.status).toBe('complete');
    expect(Array.from(result.view.ids.slice(0, result.view.count))).toEqual([0, 1]);
    expect(Array.from(result.view.accepted.slice(0, 3))).toEqual([actual.x, actual.y, actual.z]);
    expect(result.view.steps).toBe(138);
    expect(result.counts.tableSamples).toBe(278);
  });

  it('clears dirty workspace rows when a later query has an empty known set', () => {
    const focus = { x: 0, y: 1400, z: 0 }, source = proof.createFixedTrafficForecast([
      { id: 0, x: focus.x, y: focus.y, z: focus.z, vx: 0, vy: 0, vz: 0, radiusM: 10, errorM: .25 },
    ]);
    const workspace = createTrafficNeighborhoodWorkspace(source.count), path = new Float64Array(139 * 3);
    for (let step = 0; step <= 138; step++) path.set([focus.x, focus.y, focus.z], step * 3);
    const request: TrafficNeighborhoodRequest = { kind: 'plan', tick: 1, playerPath: path, playerRadiusM: FLYER_COLLISION_RADIUS_M, accepted: [], selectActors: select([]) };
    expect(createFiniteTrafficNeighborhood([0], source)(request, workspace).view.count).toBe(1);
    const result = createFiniteTrafficNeighborhood([], source)(request, workspace);
    expect(result.status).toBe('complete');
    expect(result.view.count).toBe(0);
    expect(result.actorCount).toBe(0);
    expect(result.counts.positionEvaluations).toBe(0);
    expect(result.counts.tableSamples).toBe(0);
    expect(result.counts.uniqueCandidates).toBe(0);
  });

  it('uses the real finite collector and rejects excess retained neighbors without approving a truncated set', () => {
    const focus = { x: 0, y: 1400, z: 0 };
    const rows = Array.from({ length: 129 }, (_, id) => ({ id, x: focus.x, y: focus.y, z: focus.z,
      vx: 0, vy: 0, vz: 0, radiusM: 10, errorM: .25 }));
    const source = proof.createFixedTrafficForecast(rows);
    const finite = createFiniteTrafficNeighborhood(rows.map(r => r.id), source);
    const path = new Float64Array(139 * 3);
    for (let i = 0; i <= 138; i++) path.set([focus.x, focus.y, focus.z], i * 3);
    const result = finite({ kind: 'plan', tick: 1, playerPath: path, playerRadiusM: FLYER_COLLISION_RADIUS_M, accepted: [], selectActors: select([]) }, createTrafficNeighborhoodWorkspace(source.count));
    expect(result.status).toBe('neighbor-capacity');
    expect(result.counts.transactions).toBe(1);
    expect(result.view.count).toBeLessThanOrEqual(128);
    expect(result.counts.sourceRowsVisited).toBeGreaterThanOrEqual(129);
    expect(result.actorCount).toBe(0);
  });
});

describe('fresh guard contact accounting', () => {
  it.each([{ name: 'unchanged contact', distance: 6, x: 0, y: 0, newConflicts: 0 },
    { name: 'less deep contact', distance: 6, x: 0, y: 2, newConflicts: 0 },
    { name: 'deeper contact', distance: 6, x: 2, y: 0, newConflicts: 1 },
    { name: 'new contact', distance: 10, x: 4, y: 0, newConflicts: 1 }])
    ('keeps raw and new-or-worsened counts separate for $name', ({ distance, x, y, newConflicts }) => {
      const rows = [{ id: 0, x: 0, y: 1400, z: 0, vx: 30, vy: 0, vz: 0, radiusM: 2, errorM: .25 },
        { id: 1, x: distance, y: 1400, z: 0, vx: 0, vy: 0, vz: 0, radiusM: 2, errorM: .25 }];
      const source = proof.createFixedTrafficForecast(rows), player = Float64Array.from([0, 1400, -80, 1, 1400, -80]);
      const collect = createFiniteTrafficNeighborhood([0, 1], source);
      const r = collect({ kind: 'guard', tick: 1, playerPath: player, playerRadiusM: FLYER_COLLISION_RADIUS_M,
        accepted: [{ id: 0, offsets: Float64Array.from([0, 0, 0, x, y, 0]) }] }, createTrafficNeighborhoodWorkspace(2));
      expect(r.status).toBe('complete'); expect(r.view.count).toBe(2);
      const baseline = new Float64Array(r.view.count * 6);
      for (let row = 0; row < r.view.count; row++) for (let step = 0; step <= 1; step++) {
        const p = newTrafficForecastSample(); source.sample(r.view.ids[row]!, step * DT, p);
        baseline.set([p.x, p.y, p.z], row * 6 + step * 3);
      }
      const sample = (table: Float64Array, slot: number, step: number): Point => ({ x: table[slot * 6 + step * 3]!, y: table[slot * 6 + step * 3 + 1]!, z: table[slot * 6 + step * 3 + 2]! });
      const a = Array.from(r.view.ids.slice(0, r.view.count)).indexOf(0), b = 1 - a;
      const reach = 2 + 2 + .25 * 4 + 2.06;
      const nativeGap = proof.relativeSweptGap(sample(baseline, a, 0), sample(baseline, a, 1), sample(baseline, b, 0), sample(baseline, b, 1), reach).gapM;
      const trialGap = proof.relativeSweptGap(sample(r.view.accepted, a, 0), sample(r.view.accepted, a, 1), sample(r.view.accepted, b, 0), sample(r.view.accepted, b, 1), reach).gapM;
      expect(trialGap).toBeLessThan(0);
      if (newConflicts) expect(nativeGap >= 0 || trialGap < nativeGap - .1).toBe(true);
      else expect(trialGap).toBeGreaterThanOrEqual(nativeGap - .000001);
      const guard = currentEvasionThreats(r.view, player, new Set([0]), FLYER_COLLISION_RADIUS_M, r.counts, { player, accepted: baseline });
      expect(guard.conflicts).toBe(1); expect(guard.newOrWorsenedConflicts).toBe(newConflicts);
      expect(guard.minimumGapM).toBeCloseTo(trialGap, 8);
      const withoutBaseline = currentEvasionThreats(r.view, player, new Set([0]), FLYER_COLLISION_RADIUS_M, r.counts);
      expect(withoutBaseline.newOrWorsenedConflicts).toBe(withoutBaseline.conflicts);
    });
});

describe('joint traffic motion through the real city simulation', () => {
  beforeAll(initializeCity, 180000);
  it('publishes no certificate for a full-expansion solve rejection in the actual native route', () => {
    const native = { ...config, evasionCoordinator: new PlayerEvasionCoordinator() };
    expect(native.trafficForecast.count).toBe(106000);
    let state = createInitialState(native), previous = state;
    for (let tick = 1; tick <= 18; tick++) {
      previous = state;
      state = advanceState(state, [SKYRIVER_NEUTRAL_INPUT], native);
    }
    const record = native.evasionCoordinator.evidence();
    expect(record.planningTick).toBe(18);
    expect(record.planningStatus).toBe('complete');
    expect(record.planningCoverage).toBe('full');
    expect(record.planning.retainedSources).toBeGreaterThan(0);
    expect(record.planning.infeasibleCertificates).toBeGreaterThan(0);
    expect(record.planning.plans).toBe(0);
    expect(record.planningCertificate).toBeNull();
    const targets = (value: SkyriverState) => value.evasion.participants.map(actor =>
      [actor.id, actor.startTick, actor.targetX, actor.targetY, actor.targetZ]);
    expect(targets(state)).toEqual(targets(previous));
    expect(state.evasion.kind).not.toBe('assisted');
  }, 180000);
  it('defers optional NPC-only work when a genuine player threat needs the shared response slots', () => {
    const mandatory = proof.buildThreatRecipe('head-on', reference, npcRadiusM);
    const optional = localNpcPair().map((row, index) => ({ ...row, id: index + 1, radiusM: npcRadiusM }));
    const source = proof.createFixedTrafficForecast([...mandatory, ...optional]);
    let planning: { status: string; ids: number[]; mandatory: number; optional: number; deferred: number; proposals: number } | null = null;
    const watched: TrafficForecast = { ...source, neighborhood(request, workspace) {
      const result = source.neighborhood(request, workspace);
      if (request.kind === 'plan') planning = { status: result.status,
        ids: Array.from(result.actorSlots.slice(0, result.actorCount), row => result.view.ids[row]!),
        mandatory: result.counts.mandatoryPlayerActors, optional: result.counts.recruitedNpcOnlyActors,
        deferred: result.counts.peerDiscoveryDeferred, proposals: result.counts.proposalCount };
      return result;
    } };
    const local = { ...config, trafficForecast: watched };
    advanceState(reference[14]!, [SKYRIVER_NEUTRAL_INPUT], local);
    expect(planning).not.toBeNull();
    const record = planning as { status: string; ids: number[]; mandatory: number; optional: number; deferred: number; proposals: number } | null;
    expect(record!.status).toBe('complete');
    expect(record!.ids).toContain(0);
    expect(record!.mandatory).toBeGreaterThanOrEqual(1);
    expect(record!.optional).toBe(0);
    expect(record!.deferred).toBe(1);
    expect(record!.ids.length).toBeLessThanOrEqual(16);
    // Deferred peer control is explicit. It does not certify the untouched NPC pair.
  });

  it('keeps an initially contacting player source eligible for a checked NPC response', () => {
    const before = reference[14]!, point = before.flight;
    const rows: FixedSource[] = [{ id: 0, x: point.x, y: point.y, z: point.z,
      vx: 0, vy: 0, vz: 0, radiusM: npcRadiusM, errorM: .25 }];
    const fixed = proof.createFixedTrafficForecast(rows);
    const source: TrafficForecast = { ...fixed, neighborhood: createFiniteTrafficNeighborhood([0], fixed) };
    const state = advanceState(before, [SKYRIVER_NEUTRAL_INPUT], { ...config, trafficForecast: source });
    expect(state.evasion.participants.some(actor => actor.id === 0)).toBe(true);
    expect(state.flight).toEqual(reference[15]!.flight);
    const evidence = config.evasionCoordinator.evidence();
    expect(evidence.planning.mandatoryPlayerActors).toBe(1);
    expect(evidence.planning.playerThreats).toBe(1);
    expect(evidence.guardConflicts).toBeGreaterThan(0);
    expect(evidence.guardNewOrWorsenedConflicts).toBe(0);
  });

  it('opens a player-safe gap when its mandatory NPC starts in contact with a static observer', () => {
    const before = reference[14]!, row = proof.buildThreatRecipe('head-on', reference, npcRadiusM)[0]!;
    const t0 = before.tick * DT;
    const observer: FixedSource = { id: 1, x: row.x + row.vx * t0, y: row.y + row.vy * t0,
      z: row.z + row.vz * t0, vx: 0, vy: 0, vz: 0, radiusM: npcRadiusM, errorM: .25 };
    const source = proof.createFixedTrafficForecast([row, observer]);
    const state = advanceState(before, [SKYRIVER_NEUTRAL_INPUT], { ...config, trafficForecast: source });
    const actor = state.evasion.participants.find(a => a.id === 0);
    expect(actor, 'an existing NPC overlap cannot suppress a mandatory player response').toBeDefined();
    expect(state.evasion.kind).toBe('npc-only');
    expect(state.flight).toEqual(reference[15]!.flight);
    const evidence = config.evasionCoordinator.evidence();
    expect(evidence.planningCoverage).toBe('full');
    expect(evidence.planningCertificate).toBeNull();
    expect(evidence.guardConflicts).toBeGreaterThan(0);
    expect(evidence.guardNewOrWorsenedConflicts).toBe(0);
    const pulse = { p: 0, v: 0, a: 0 }, points: Point[] = [], native: Point[] = [];
    for (let step = 0; step <= 138; step++) {
      const p = newTrafficForecastSample(); source.sample(0, t0 + step * DT, p);
      native.push({ x: p.x, y: p.y, z: p.z });
      sampleEvasionPulse(step * DT, pulse);
      const q = (v: number): number => Math.round(v * 1e6) / 1e6;
      points.push({ x: q(p.x + actor!.targetX * pulse.p), y: q(p.y + actor!.targetY * pulse.p), z: q(p.z + actor!.targetZ * pulse.p) });
    }
    const pairReach = npcRadiusM * 2 + 1 + 2.06;
    expect(magnitude(difference(native[0]!, observer)) - pairReach).toBeLessThan(0);
    let originalPlayerGap = Infinity, trialPlayerGap = Infinity, initialContacts = 0, laterClear = 0;
    for (let step = 1; step <= 138; step++) {
      const baselineGap = proof.relativeSweptGap(native[step - 1]!, native[step]!, observer, observer, pairReach).gapM;
      const trialGap = proof.relativeSweptGap(points[step - 1]!, points[step]!, observer, observer, pairReach).gapM;
      if (baselineGap < 0) { initialContacts++; expect(trialGap).toBeGreaterThanOrEqual(baselineGap - .0001); }
      else { laterClear++; expect(trialGap).toBeGreaterThanOrEqual(-.0001); }
      const a = reference[before.tick + step - 1]!.flight, b = reference[before.tick + step]!.flight;
      const playerReach = FLYER_COLLISION_RADIUS_M + npcRadiusM + .5 + 2.06;
      originalPlayerGap = Math.min(originalPlayerGap, proof.relativeSweptGap(a, b, native[step - 1]!, native[step]!, playerReach).gapM);
      trialPlayerGap = Math.min(trialPlayerGap, proof.relativeSweptGap(a, b, points[step - 1]!, points[step]!, playerReach).gapM);
      expect(city.sweep(points[step - 1]!, points[step]!, npcRadiusM + .5 + 2.06).gapM).toBeGreaterThanOrEqual(-.0001);
    }
    expect(initialContacts).toBeGreaterThan(0); expect(laterClear).toBeGreaterThan(0);
    expect(originalPlayerGap).toBeLessThan(0); expect(trialPlayerGap).toBeGreaterThanOrEqual(-.0001);
  }, 120000);

  it.each([{ actors: 16, edges: 2040, stage: 'initial graph', owned: false },
    { actors: 2, edges: 381, stage: 'outer solve', owned: false },
    { actors: 2, edges: 381, stage: 'outer solve with a retained lease', owned: true }])
    ('stops at the exact solver budget in $stage without a new committed target', ({ actors, edges, stage, owned }) => {
      let before = reference[14]!;
      const target = reference[63]!.flight, newActors = actors - (owned ? 1 : 0);
      const controlled = new Set([...Array.from({ length: newActors }, (_, id) => id), ...(owned ? [127] : [])]);
      const delta = difference(reference[64]!.flight, reference[62]!.flight), h = Math.hypot(delta.x, delta.z);
      const offset = FLYER_COLLISION_RADIUS_M + npcRadiusM + .5 + 2.06 + 4;
      const rows: FixedSource[] = Array.from({ length: 128 }, (_, id) => {
        if (id >= newActors) return { id, x: target.x + delta.z / h * offset, y: target.y,
          z: target.z - delta.x / h * offset, vx: 0, vy: 0, vz: 0, radiusM: npcRadiusM, errorM: .25 };
        if (actors === 16) return { id, x: target.x, y: target.y, z: target.z, vx: 0, vy: 0, vz: 0, radiusM: npcRadiusM, errorM: .25 };
        const angle = id * Math.PI * 2 / newActors;
        const x = (Math.cos(angle) * delta.x + Math.sin(angle) * delta.z) / h * 96;
        const z = (Math.cos(angle) * delta.z - Math.sin(angle) * delta.x) / h * 96;
        return { id, x: target.x + x, y: target.y, z: target.z + z, vx: -x / (63 * DT), vy: 0,
          vz: -z / (63 * DT), radiusM: npcRadiusM, errorM: .25 };
      });
      const fixed = proof.createFixedTrafficForecast(rows);
      const source: TrafficForecast = { ...fixed, neighborhood: createFiniteTrafficNeighborhood(rows.map(row => row.id), fixed) };
      if (owned) {
        const q = (value: number): number => Math.round(value * 1e6) / 1e6;
        const tx = q(delta.z / h * .5), tz = q(-delta.x / h * .5), sourcePoint = newTrafficForecastSample();
        source.sample(127, before.tick * DT, sourcePoint);
        const now = { p: 0, v: 0, a: 0 }, old = { ...now };
        sampleEvasionPulse(before.tick * DT, now); sampleEvasionPulse((before.tick - 1) * DT, old);
        const actor = { id: 127, startTick: 0, targetX: tx, targetY: 0, targetZ: tz,
          previousX: q(sourcePoint.x + tx * old.p), previousY: q(sourcePoint.y), previousZ: q(sourcePoint.z + tz * old.p),
          x: q(sourcePoint.x + tx * now.p), y: q(sourcePoint.y), z: q(sourcePoint.z + tz * now.p),
          vx: q(tx * now.v), vy: 0, vz: q(tz * now.v) };
        before = { ...before, evasion: { ...idlePlayerEvasion(), kind: 'npc-only', participants: [actor] } };
        expect(() => encodeSkyriverState(before)).not.toThrow();
      }
      const at = rows.map(row => {
        const p = newTrafficForecastSample(); source.sample(row.id, 63 * DT, p); return p;
      });
      let possibleEdges = 0;
      for (let a = -1; a < 128; a++) for (let b = Math.max(a + 1, 0); b < 128; b++) {
        if (a >= 0 && !controlled.has(a) && !controlled.has(b)) continue;
        const first = a < 0 ? target : at[a]!, second = at[b]!;
        const reach = (a < 0 ? FLYER_COLLISION_RADIUS_M : npcRadiusM + .5) + npcRadiusM + .5 + 2.06;
        const extra = (a < 0 ? 8 : a < newActors ? 32 : 0) + (b < newActors ? 32 : 0);
        if (magnitude(difference(first, second)) <= reach + extra) possibleEdges++;
      }
      expect(possibleEdges, 'actual trajectory witnesses cover the full candidate safety graph').toBe(edges);
      let returned: { status: string; coverage: string; checks: number } | null = null;
      const observed: TrafficForecast = { ...source, neighborhood(request, workspace) {
        const r = source.neighborhood(request, workspace);
        if (request.kind === 'plan') returned = { status: r.status, coverage: r.coverage, checks: r.counts.safetySegmentChecks };
        return r;
      } };
      let state: SkyriverState | null = null;
      expect(() => { state = advanceState(before, [SKYRIVER_NEUTRAL_INPUT], { ...config, trafficForecast: observed }); }).not.toThrow();
      const evidence = config.evasionCoordinator.evidence();
      expect(evidence.planning.mandatoryPlayerActors).toBe(actors);
      expect(evidence.planning.safetySegmentChecks).toBe(SHARED_TRAFFIC_LIMITS.solverSafetySegmentChecks);
      expect(evidence.planningStatus).toBe('work-limit');
      expect(evidence.planningCoverage).toBe('incomplete');
      expect(evidence.planningLimitReason).toBe('solver-segments');
      const actual = state as SkyriverState | null;
      if (owned) {
        expect(actual!.evasion.participants).toHaveLength(1);
        const prior = before.evasion.participants[0]!, next = actual!.evasion.participants[0]!;
        expect([next.id, next.startTick, next.targetX, next.targetY, next.targetZ])
          .toEqual([prior.id, prior.startTick, prior.targetX, prior.targetY, prior.targetZ]);
        const pulse = { p: 0, v: 0, a: 0 }, point = newTrafficForecastSample();
        sampleEvasionPulse(actual!.tick * DT, pulse); source.sample(127, actual!.tick * DT, point);
        const q = (value: number): number => Math.round(value * 1e6) / 1e6;
        expect([next.x, next.y, next.z]).toEqual([q(point.x + prior.targetX * pulse.p), q(point.y), q(point.z + prior.targetZ * pulse.p)]);
        expect(magnitude(difference(next, prior))).toBeGreaterThan(.000001);
        expect(evidence.guardTick).toBe(actual!.tick);
        expect(evidence.guardNewOrWorsenedConflicts).toBe(0);
      } else expect(actual!.evasion).toEqual(before.evasion);
      expect(actual!.flight).toEqual(reference[15]!.flight);
      if (stage.startsWith('outer solve')) {
        const initial = returned as { status: string; coverage: string; checks: number } | null;
        expect(initial!.status).toBe('complete'); expect(initial!.coverage).toBe('full');
        expect(initial!.checks).toBeGreaterThan(0);
        expect(initial!.checks).toBeLessThan(SHARED_TRAFFIC_LIMITS.solverSafetySegmentChecks);
        expect(evidence.planning.proposalCount).toBeGreaterThan(0);
      } else expect((returned as { status: string } | null)!.status).toBe('work-limit');
    });

  it('separates an NPC-only conflict with distinct responses while the player keeps its entire path', () => {
    const rows = localNpcPair(), source = proof.createFixedTrafficForecast(rows), states = trace(source);
    let nativePairGap = Infinity, nativePlayerGap = Infinity;
    for (let tick = 1; tick <= 138; tick++) {
      const a = accepted(reference[tick - 1]!, source, 0), b = accepted(reference[tick]!, source, 0);
      const c = accepted(reference[tick - 1]!, source, 1), d = accepted(reference[tick]!, source, 1);
      nativePairGap = Math.min(nativePairGap, proof.relativeSweptGap(a.native, b.native, c.native, d.native,
        a.native.radiusM + c.native.radiusM + 3).gapM);
      for (const [first, last] of [[a, b], [c, d]]) nativePlayerGap = Math.min(nativePlayerGap,
        proof.relativeSweptGap(reference[tick - 1]!.flight, reference[tick]!.flight, first!.native, last!.native,
          FLYER_COLLISION_RADIUS_M + first!.native.radiusM + 2.5).gapM);
    }
    expect(nativePairGap, 'the unchanged NPC pair must collide').toBeLessThan(-5);
    expect(nativePlayerGap, 'the player is not the cause of this group conflict').toBeGreaterThan(0);
    const active = states.filter(s => s.evasion.kind === 'npc-only');
    expect(active.length, 'phase idle must still advance accepted NPC activity').toBeGreaterThan(60);
    expect(active.some(s => s.evasion.participants.length > 0)).toBe(true);
    expect(active.some(s => {
      const a = accepted(s, source, 0), b = accepted(s, source, 1);
      return magnitude(difference(difference(a.pose, a.native), difference(b.pose, b.native))) > 2;
    })).toBe(true);
    for (let tick = 0; tick < states.length; tick++) {
      expect(states[tick]!.evasion.phase).toBe('idle');
      expect(magnitude(states[tick]!.evasion)).toBe(0);
      expect(states[tick]!.evasion.bankSign).toBe(0);
      expect(states[tick]!.flight).toEqual(reference[tick]!.flight);
    }
    assertCarrierProgress(states, reference);
    assertSweptClear(states, source, [0, 1]);
    expect(states.at(-1)!.evasion.kind).toBe('idle');
  }, 120000);

  it('lets NPCs open a zero-player gap before using player assistance', () => {
    const source = proof.createFixedTrafficForecast(proof.buildThreatRecipe('head-on', reference, npcRadiusM));
    const states = trace(source);
    expect(states.some(s => s.evasion.kind === 'npc-only')).toBe(true);
    expect(states.every(s => s.evasion.kind !== 'assisted'), 'the open city allows a zero-player solution').toBe(true);
    expect(states.some(s => s.evasion.participants.some(p => Math.hypot(p.targetX, p.targetY, p.targetZ) > 1))).toBe(true);
    assertCarrierProgress(states, reference);
    assertSweptClear(states, source, [0]);
  }, 120000);

  it('guards the true first accepted segment and the final return segment with fresh endpoints', () => {
    const source = proof.createFixedTrafficForecast(proof.buildThreatRecipe('head-on', reference, npcRadiusM));
    const guards = new Map<number, { ids: number[]; first: Point[]; last: Point[]; positions: (Point | undefined)[] }>();
    const planningCalls = new Map<number, number>();
    const watched: TrafficForecast = { ...source,
      query() { throw new Error('SHARED_TRAFFIC_LEGACY_QUERY_USED'); },
      neighborhood(request, workspace) {
      const result = source.neighborhood(request, workspace);
      if (request.kind === 'plan') planningCalls.set(request.tick, (planningCalls.get(request.tick) ?? 0) + 1);
      if (request.kind === 'guard') {
        expect(guards.has(request.tick), 'one owned guard transaction per actual tick').toBe(false);
        expect(result.counts.transactions).toBe(1);
        expect(result.view.steps).toBe(1);
        const ids = request.accepted.map(actor => actor.id);
        const rows = ids.map(id => Array.from(result.view.ids.slice(0, result.view.count)).indexOf(id));
        expect(rows.every(row => row >= 0), 'all active and just-released source IDs remain in the guard').toBe(true);
        guards.set(request.tick, { ids,
          first: rows.map(row => ({ x: result.view.accepted[row * 6]!, y: result.view.accepted[row * 6 + 1]!, z: result.view.accepted[row * 6 + 2]! })),
          last: rows.map(row => ({ x: result.view.accepted[row * 6 + 3]!, y: result.view.accepted[row * 6 + 4]!, z: result.view.accepted[row * 6 + 5]! })),
          positions: request.accepted.map(actor => actor.position ? { ...actor.position } : undefined) });
      }
      return result;
    } };
    const local = { ...config, trafficForecast: watched }, states = [createInitialState(local)];
    let firstSegment = false, lastSegment = false;
    for (let tick = 1; tick <= FRAMES; tick++) {
      const before = states.at(-1)!, after = advanceState(before, [SKYRIVER_NEUTRAL_INPUT], local);
      states.push(after);
      const evidence = local.evasionCoordinator.evidence();
      expect(Object.isFrozen(evidence)).toBe(true);
      expect(local.evasionCoordinator.evidence()).toBe(evidence);
      if (tick % 3 === 0) {
        expect(planningCalls.get(tick), `one planning transaction at${tick}`).toBe(1);
        expect(evidence.planning.transactions).toBe(1);
        expect(evidence.planning.proposalCount).toBeLessThanOrEqual(16);
        expect(evidence.planning.solverSweeps).toBeLessThanOrEqual(evidence.planning.proposalCount * 6);
        expect(evidence.planning.discoveryPairs).toBeLessThanOrEqual(8128);
        expect(evidence.planning.retainedEdges).toBeLessThanOrEqual(2040);
      }
      if (before.evasion.kind === 'idle' && after.evasion.kind === 'idle') continue;
      expect(local.evasionCoordinator.evidence().guardTick, `guard evidence on${tick}`).toBe(tick);
      const guard = guards.get(tick);
      expect(guard, `the final return edge still needs a guard on${tick}`).toBeDefined();
      const ids = [...new Set([...before.evasion.participants, ...after.evasion.participants].map(actor => actor.id))].sort((a, b) => a - b);
      expect([...guard!.ids].sort((a, b) => a - b)).toEqual(ids);
      for (const id of ids) {
        const row = guard!.ids.indexOf(id), a = accepted(before, source, id), b = accepted(after, source, id);
        expect(guard!.positions[row], `explicit accepted start for${id}/${tick}`).toBeDefined();
        expect(magnitude(difference(guard!.positions[row]!, a.pose))).toBeLessThan(.00001);
        expect(magnitude(difference(guard!.first[row]!, a.pose))).toBeLessThan(.00001);
        expect(magnitude(difference(guard!.last[row]!, b.pose))).toBeLessThan(.00001);
        if (!before.evasion.participants.some(actor => actor.id === id)) firstSegment = true;
        if (!after.evasion.participants.some(actor => actor.id === id)) lastSegment = true;
      }
    }
    expect(firstSegment).toBe(true);
    expect(lastSegment).toBe(true);
    assertSweptClear(states, source, [0]);
  }, 120000);

  it('bounds each NPC offset velocity, acceleration and jerk through admission and release', () => {
    const source = proof.createFixedTrafficForecast(proof.buildThreatRecipe('head-on', reference, npcRadiusM));
    const states = trace(source), velocities = states.map(state => {
      const row = accepted(state, source, 0);
      return { x: row.pose.vx - row.native.vx, y: row.pose.vy - row.native.vy, z: row.pose.vz - row.native.vz };
    });
    const acceleration = velocities.slice(1).map((v, i) => {
      const delta = difference(v, velocities[i]!);
      return { x: delta.x / DT, y: delta.y / DT, z: delta.z / DT };
    });
    expect(Math.max(...velocities.map(magnitude))).toBeGreaterThan(1);
    expect(Math.max(...velocities.map(magnitude))).toBeLessThanOrEqual(27.273);
    expect(Math.max(...acceleration.map(magnitude))).toBeLessThanOrEqual(45.001);
    for (let i = 1; i < acceleration.length; i++)
      expect(magnitude(difference(acceleration[i]!, acceleration[i - 1]!)) / DT).toBeLessThanOrEqual(180.34);
    for (let tick = 1; tick < states.length; tick++) {
      const before = accepted(states[tick - 1]!, source, 0), after = accepted(states[tick]!, source, 0);
      const step = difference(difference(after.pose, after.native), difference(before.pose, before.native));
      expect(magnitude(step)).toBeLessThanOrEqual(1.001);
    }
  }, 120000);

  it('uses a small full-speed player burst when an already accepted NPC curve blocks the current carrier', () => {
    const { fixture, forecast, states } = burstTrace();
    expect(fixture.unassistedGapM).toBeLessThan(-.25);
    expect(fixture.unassistedGapM).toBeGreaterThanOrEqual(-6);
    const active = states.filter(state => state.evasion.kind === 'assisted');
    expect(active.length, 'zero-player motion cannot change the pinned NPC curve').toBeGreaterThan(0);
    expect(Math.max(...active.map(state => magnitude(state.evasion)))).toBeGreaterThan(.25);
    expect(Math.max(...active.map(state => magnitude(state.evasion)))).toBeLessThanOrEqual(8.00001);
    expect(active.length).toBeLessThanOrEqual(68);
    const first = active[0]!.evasion;
    expect(Math.abs(first.bankSign)).toBe(1);
    for (const state of active) {
      expect(state.evasion.startTick).toBe(first.startTick);
      expect(state.evasion.bankSign).toBe(first.bankSign);
    }
    for (const state of states) for (const actor of state.evasion.participants) {
      expect(actor.startTick).toBe(fixture.owner.startTick);
      expect([actor.targetX, actor.targetY, actor.targetZ]).toEqual([fixture.owner.targetX, fixture.owner.targetY, fixture.owner.targetZ]);
    }
    assertCarrierProgress(states, fixture.reference);
    assertSweptClear(states, forecast, [0]);
    expect(states.at(-1)!.evasion.phase).toBe('idle');
    expect(magnitude(states.at(-1)!.evasion)).toBe(0);
  }, 120000);

  it('keeps a pitched carrier at full pace and commits a perpendicular new player target', () => {
    const fixture = pitchedVerticalBurst(config), forecast = proof.createFixedTrafficForecast(fixture.rows);
    expect(encodeSkyriverState(decodeSkyriverState(fixture.initial.tick, encodeSkyriverState(fixture.initial))))
      .toEqual(encodeSkyriverState(fixture.initial));
    const states = trace(forecast, FRAMES, undefined, fixture.initial);
    const intended = trace(empty, FRAMES, undefined, { ...fixture.initial, evasion: reference[0]!.evasion });
    const first = states.findIndex(state => state.evasion.kind === 'assisted');
    expect(first).toBeGreaterThan(0);
    const delta = difference(intended[first]!.flight, intended[first - 1]!.flight);
    expect(Math.abs(delta.y / DT), 'the fixture must exercise nonzero vertical carrier speed').toBeGreaterThan(5);
    const e = states[first]!.evasion, target = { x: e.targetX, y: e.targetY, z: e.targetZ };
    expect(Math.abs(target.y) / magnitude(target), 'a lateral-only proposal would not exercise the pitched up basis').toBeGreaterThan(.5);
    const cosine = (target.x * delta.x + target.y * delta.y + target.z * delta.z) / (magnitude(target) * magnitude(delta));
    expect(Math.abs(cosine), 'new target is perpendicular at commit, before later manual steering').toBeLessThan(.00001);
    assertCarrierProgress(states, intended);
    assertSweptClear(states, forecast, [0]);
  }, 120000);

  it('finishes an accepted burst on the current manually changed carrier without a bank-sign flip', () => {
    const original = burstTrace(), first = original.states.findIndex(s => s.evasion.kind === 'assisted');
    expect(first).toBeGreaterThan(15);
    const at = first + 6, player = original.states[at]!.flight, actor = accepted(original.states[at]!, original.forecast, 0).pose;
    const yaw = player.yaw * Math.PI * 2;
    const side = (actor.x - player.x) * Math.cos(yaw) - (actor.z - player.z) * Math.sin(yaw);
    const turn = side >= 0 ? -.03 : .03;
    const inputAt = (tick: number): SkyriverInput => ({ ...original.fixture.inputAt(tick), yawRate: tick > at && tick <= at + 12 ? turn : 0 });
    const intended = trace(empty, FRAMES, inputAt, original.fixture.reference[0]);
    const states = trace(original.forecast, FRAMES, inputAt, original.fixture.reference[0]);
    const initialAssist = original.states[first]!.evasion;
    for (const state of states.filter(s => s.evasion.kind === 'assisted')) {
      expect(state.evasion.startTick).toBe(initialAssist.startTick);
      expect(state.evasion.bankSign).toBe(initialAssist.bankSign);
    }
    expect(magnitude(difference(intended.at(-1)!.flight, original.fixture.reference.at(-1)!.flight)), 'the new carrier differs from the old route').toBeGreaterThan(1);
    const last = states.at(-1)!;
    expect(last.evasion.phase).toBe('idle');
    expect(magnitude(last.evasion)).toBe(0);
    expect(Math.hypot(last.evasion.vx, last.evasion.vy, last.evasion.vz, last.evasion.ax, last.evasion.ay, last.evasion.az)).toBe(0);
    expect(magnitude(difference(last.flight, intended.at(-1)!.flight))).toBeLessThan(.005);
    assertCarrierProgress(states, intended);
    assertSweptClear(states, original.forecast, [0]);
  }, 120000);

  it('interpolates the final player return without weakening the canonical zero-player state', () => {
    const { states } = burstTrace();
    const edge = states.findIndex((s, i) => i > 0 && states[i - 1]!.evasion.kind === 'assisted' && s.evasion.kind !== 'assisted');
    expect(edge).toBeGreaterThan(0);
    const before = states[edge - 1]!.evasion, after = states[edge]!.evasion;
    const first = interpolatePlayerEvasion(before, after, 0), middle = interpolatePlayerEvasion(before, after, .5), last = interpolatePlayerEvasion(before, after, 1);
    expect(magnitude(difference(first, before))).toBeLessThan(.000001);
    expect(magnitude(difference(last, after))).toBeLessThan(.000001);
    expect(magnitude(before)).toBeGreaterThan(0);
    expect(magnitude(middle)).toBeGreaterThan(0);
    expect(magnitude(middle)).toBeLessThan(magnitude(before) + .000001);
    expect(middle.kind).toBe(after.kind);
    expect(magnitude(after)).toBe(0);
    expect(after.bankSign).toBe(0);
    expect(encodeSkyriverState(decodeSkyriverState(states[edge]!.tick, encodeSkyriverState(states[edge]!))))
      .toEqual(encodeSkyriverState(states[edge]!));
  }, 120000);

  it('uses source point and segment errors in the fresh guard solid sweep', () => {
    const rows = proof.buildThreatRecipe('head-on', reference, npcRadiusM), source = proof.createFixedTrafficForecast(rows);
    const states = trace(source, 21), before = states[21]!;
    expect(before.evasion.participants.some(a => a.id === 0)).toBe(true);
    const radii: number[] = [];
    const solids: typeof config.solids = { ...config.solids, sweep(...args: Parameters<typeof config.solids.sweep>) {
      radii.push(args[6]); return config.solids.sweep(...args);
    } };
    const state = advanceState(before, [SKYRIVER_NEUTRAL_INPUT], { ...config, trafficForecast: source, solids });
    const evidence = config.evasionCoordinator.evidence(), point = newTrafficForecastSample();
    source.sample(0, before.tick * DT, point);
    const required = point.radiusM + point.errorM + source.segmentErrorM(0, DT, before.tick * DT) + 2.06;
    expect(radii.some(radius => Math.abs(radius - required) < .0000001)).toBe(true);
    expect(evidence.planningTick).not.toBe(state.tick);
    expect(evidence.guardTick).toBe(state.tick);
    expect(evidence.guardNewOrWorsenedConflicts).toBe(0);
    const a = before.evasion.participants[0]!, b = state.evasion.participants[0]!;
    expect(city.sweep(a, b, required).gapM).toBeGreaterThanOrEqual(-.0001);
  }, 120000);

  it('submits the accepted NPC pose and tangent while the player phase stays idle', () => {
    const rows = proof.buildThreatRecipe('head-on', reference, npcRadiusM);
    const source = proof.createFixedTrafficForecast(rows);
    const states = trace(source);
    const native = createTrafficForecast(424242, { cpuCount: 128, webCount: 0, tourCount: 0 });
    const mixed = {
      sample(...args: Parameters<TrafficForecast['sample']>) { (args[0] === 0 ? source : native).sample(...args); },
      position(...args: Parameters<TrafficForecast['position']>) { (args[0] === 0 ? source : native).position(...args); },
      radiusM(id: number) { return (id === 0 ? source : native).radiusM(id); },
      segmentErrorM(id: number, duration: number, time: number) { return (id === 0 ? source : native).segmentErrorM(id, duration, time); },
    };
    const renderSource: TrafficForecast = { ...mixed, count: 128, cpuCount: 128,
      query() { throw new Error('SHARED_TRAFFIC_RENDER_LEGACY_QUERY'); },
      neighborhood: createFiniteTrafficNeighborhood(Array.from({ length: 128 }, (_, id) => id), mixed) };
    const traffic = createSkyriverTraffic({ seed: 424242, quality: { carCount: 128, thrusterBudget: 128, trails: 'all', impostors: 1 },
      maxCarCount: 128, maxThrusterBudget: 128, maxImpostors: 128, cityWebCount: 0 });
    const camera = new PerspectiveCamera(62, 16 / 9, 1, 14000);
    let departure = false, recovery = false;
    try {
      for (const tick of [12, 30, 60, 78, 105, 132]) {
        const state = states[tick]!, actor = state.evasion.participants.find(p => p.id === 0);
        expect(actor, `the source is still controlled at${tick}`).toBeDefined();
        expect(state.evasion.phase).toBe('idle');
        camera.position.set(actor!.x, actor!.y + 20, actor!.z + 150);
        camera.lookAt(actor!.x, actor!.y, actor!.z); camera.updateMatrixWorld(true);
        traffic.setCameraFrame(camera.matrixWorldInverse.elements, camera.near, camera.projectionMatrix.elements);
        traffic.setPixelAngle(2 / (camera.projectionMatrix.elements[5]! * 900), 2 / (camera.projectionMatrix.elements[5]! * 720));
        traffic.setEvasion(state.evasion, renderSource, tick * DT);
        traffic.update(tick * DT, camera.position);
        const evidence = traffic.carEvidence(0);
        expect(evidence?.drawn).toBe(true);
        expect(evidence!.hullSlot).toBeGreaterThanOrEqual(0);
        const hull = traffic.objects.find(object => object.name === evidence!.hullMeshName);
        expect(hull).toBeInstanceOf(InstancedMesh);
        if (!(hull instanceof InstancedMesh)) throw new Error('SHARED_TRAFFIC_SUBMITTED_HULL_REQUIRED');
        const matrix = new Matrix4().fromArray(hull.instanceMatrix.array, evidence!.hullSlot * 16);
        expect(new Vector3().setFromMatrixPosition(matrix).distanceTo(new Vector3(actor!.x, actor!.y, actor!.z))).toBeLessThan(.002);
        const forward = new Vector3().fromArray(matrix.elements, 8).normalize();
        expect(forward.dot(new Vector3(actor!.vx, actor!.vy, actor!.vz).normalize())).toBeGreaterThan(.9999);
        expect(evidence!.streakSlot).toBeGreaterThanOrEqual(0);
        const streaks = traffic.objects.find(object => object.name === 'skyriver.traffic.streaks');
        if (!(streaks instanceof Mesh)) throw new Error('SHARED_TRAFFIC_SUBMITTED_STREAKS_REQUIRED');
        const pos = streaks.geometry.getAttribute('aCarPos'), dir = streaks.geometry.getAttribute('aCarDir'), slot = evidence!.streakSlot;
        expect(new Vector3(pos.getX(slot), pos.getY(slot), pos.getZ(slot)).distanceTo(new Vector3(actor!.x, actor!.y, actor!.z))).toBeLessThan(.002);
        expect(new Vector3(dir.getX(slot), dir.getY(slot), dir.getZ(slot)).normalize().dot(new Vector3(actor!.vx, actor!.vy, actor!.vz).normalize())).toBeGreaterThan(.9999);
        if (tick - actor!.startTick < 72) { departure = true; expect(evidence!.motion?.mode).toBe('avoid'); }
        else { recovery = true; expect(evidence!.motion?.mode).toBe('recover'); }
      }
    } finally { traffic.dispose(); }
    expect(departure).toBe(true); expect(recovery).toBe(true);
  }, 120000);
});

describe('strict v5 state and real SDK restoration', () => {
  beforeAll(initializeCity, 180000);
  it('encodes kind and latched bank sign, and rejects contradictory binary state', () => {
    const joint = burstTrace(), npc = joint.states.find(s => s.evasion.kind === 'npc-only')!, assisted = joint.states.find(s => s.evasion.kind === 'assisted')!;
    expect(npc).toBeDefined(); expect(assisted).toBeDefined();
    const header = 20 + (11 + MAX_CONTACT_PATH * 4) * 8;
    for (const [state, code] of [[joint.states[0]!, 0], [npc, 1], [assisted, 2]] as const) {
      const bytes = encodeSkyriverState(state), view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
      expect(view.getUint16(4, false)).toBe(5);
      expect(view.getUint8(header + 2)).toBe(code);
      expect(view.getUint8(header + 3)).toBe(state.evasion.bankSign === -1 ? 2 : state.evasion.bankSign);
      expect(encodeSkyriverState(decodeSkyriverState(state.tick, bytes))).toEqual(bytes);
    }
    const rejects = (state: SkyriverState, mutate: (bytes: Uint8Array, view: DataView) => void): void => {
      const bytes = encodeSkyriverState(state).slice(); mutate(bytes, new DataView(bytes.buffer));
      expect(() => decodeSkyriverState(state.tick, bytes)).toThrow(/SKYRIVER_CHECKPOINT_INVALID/);
    };
    rejects(assisted, (_bytes, view) => view.setUint8(header + 2, 3));
    rejects(assisted, (_bytes, view) => view.setUint8(header + 3, 0));
    rejects(assisted, (_bytes, view) => view.setUint8(header + 3, 3));
    rejects(assisted, (_bytes, view) => view.setUint8(header, 0));
    rejects(npc, (_bytes, view) => view.setUint8(header + 3, 1));
    rejects(npc, (_bytes, view) => view.setUint8(header + 1, 0));
    rejects(joint.states[0]!, (_bytes, view) => view.setUint8(header, 1));
    rejects(joint.states[0]!, (bytes) => { bytes[header + 12 + 13 * 8] = 1; });
    rejects(assisted, (_bytes, view) => view.setUint16(4, 4, false));
    rejects(assisted, (_bytes, view) => view.setFloat64(header + 12, NaN, false));
    const base = proof.buildThreatRecipe('head-on', reference, npcRadiusM)[0]!;
    const direction = difference(reference[64]!.flight, reference[62]!.flight), horizontal = Math.hypot(direction.x, direction.z);
    const pairRows = [-1, 1].map((sign, id) => ({ ...base, id,
      x: base.x + sign * direction.z / horizontal * 12,
      z: base.z - sign * direction.x / horizontal * 12, radiusM: config.trafficForecast.radiusM(id) }));
    const pair = trace(proof.createFixedTrafficForecast(pairRows)).find(s => s.evasion.participants.length === 2);
    expect(pair, 'the duplicate-ID boundary needs a real two-participant checkpoint').toBeDefined();
    rejects(pair!, bytes => {
      const first = header + 12 + 13 * 8, participantBytes = 104;
      bytes.copyWithin(first + participantBytes, first, first + participantBytes);
    });
  }, 120000);

  it('serializes an oblique eight-meter seed from the full native provider through the SDK', () => {
    const native = createSkyriverSimConfig(99, 'freefly');
    expect(native.trafficForecast.count).toBe(106000);
    let state = createInitialState(native), previous = state;
    const inputAt = (frame: number): SkyriverInput => ({ ...SKYRIVER_NEUTRAL_INPUT,
      throttle: 1, modeToggle: frame % 2 === 0, boost: frame % 4 < 2 });
    let acceptedTicks = 0;
    for (let frame = 0; frame < 333; frame++) {
      previous = state;
      state = advanceState(state, [inputAt(frame)], native);
      if (state.evasion.participants.length) {
        acceptedTicks++;
        expect(() => encodeSkyriverState(state), `native tick${state.tick}`).not.toThrow();
      }
    }
    const actor = state.evasion.participants.find(a => a.id === 1455);
    expect(actor, 'the actual oblique native witness must still be admitted').toBeDefined();
    expect(actor!.startTick).toBe(332);
    expect(Math.abs(actor!.targetX)).toBeGreaterThan(1);
    expect(Math.abs(actor!.targetZ)).toBeGreaterThan(1);
    expect(Math.hypot(actor!.targetX, actor!.targetY, actor!.targetZ)).toBeCloseTo(8, 5);
    expect(acceptedTicks).toBeGreaterThan(0);
    const runtime = createSkyriverRuntime(createSkyriverIdentity(99, 'freefly'));
    const checkpoint = runtime.hydrateCheckpoint(previous.tick, encodeSkyriverState(previous));
    runtime.restore(checkpoint); runtime.release(checkpoint);
    const result = runtime.advance([{ frame: state.tick, inputs: [inputAt(332)], commands: [], checksum: true }])[0]!;
    const bytes = runtime.serializeCheckpoint(result.checkpoint);
    expect(bytes).toEqual(encodeSkyriverState(state));
    expect(encodeSkyriverState(decodeSkyriverState(state.tick, bytes))).toEqual(bytes);
    runtime.release(result.checkpoint);
  }, 180000);

  it('rejects non-derived player motion and expired leases while retaining actual phase checkpoints', () => {
    const states = burstTrace().states;
    const header = 20 + (11 + MAX_CONTACT_PATH * 4) * 8;
    const fields = ['x', 'y', 'z', 'vx', 'vy', 'vz', 'ax', 'ay', 'az'] as const;
    const selected = ['depart', 'hold', 'recover'].map(phase => states.find(s => s.evasion.kind === 'assisted' && s.evasion.phase === phase)!);
    for (const state of selected) {
      expect(state).toBeDefined();
      const original = encodeSkyriverState(state);
      expect(encodeSkyriverState(decodeSkyriverState(state.tick, original))).toEqual(original);
      for (const [index, field] of fields.entries()) {
        const bytes = original.slice(), view = new DataView(bytes.buffer);
        view.setFloat64(header + 12 + (3 + index) * 8, state.evasion[field] + 1, false);
        expect(() => decodeSkyriverState(state.tick, bytes), `${state.evasion.phase}/${field}`).toThrow(/SKYRIVER_CHECKPOINT_INVALID/);
        expect(() => encodeSkyriverState({ ...state, evasion: { ...state.evasion, [field]: state.evasion[field] + 1 } }))
          .toThrow(/SKYRIVER_STATE_INVALID/);
      }
    }
    const npc = states.find(s => s.evasion.kind === 'npc-only')!;
    expect(npc).toBeDefined();
    const seed = { ...npc, tick: npc.evasion.participants[0]!.startTick };
    expect(decodeSkyriverState(seed.tick, encodeSkyriverState(seed)).evasion).toEqual(seed.evasion);
    const expiredTick = npc.evasion.participants[0]!.startTick + 138;
    expect(() => encodeSkyriverState({ ...npc, tick: expiredTick })).toThrow(/SKYRIVER_STATE_INVALID/);
    const expired = encodeSkyriverState(npc).slice();
    new DataView(expired.buffer).setUint32(8, expiredTick, false);
    expect(() => decodeSkyriverState(expiredTick, expired)).toThrow(/SKYRIVER_CHECKPOINT_INVALID/);
  }, 120000);

  it('hydrates active phases into dirty scratch and reproduces exact future canonical bytes', () => {
    const joint = burstTrace(), states = joint.states;
    const checkpoints = new Map<string, SkyriverState>();
    for (const state of states) if (!checkpoints.has(`${state.evasion.kind}:${state.evasion.phase}`)) checkpoints.set(`${state.evasion.kind}:${state.evasion.phase}`, state);
    expect([...checkpoints.keys()].sort()).toEqual(['assisted:depart', 'assisted:hold', 'assisted:recover', 'idle:idle', 'npc-only:idle']);
    for (const [phase, state] of checkpoints) {
      const a = createSkyriverRuntime({ ...createSkyriverIdentity(424242, 'freefly'), trafficForecast: proof.createFixedTrafficForecast(joint.fixture.rows) });
      const b = createSkyriverRuntime({ ...createSkyriverIdentity(424242, 'freefly'), trafficForecast: proof.createFixedTrafficForecast(joint.fixture.rows) });
      for (let tick = 1; tick <= 37; tick++) {
        const result = b.advance([{ frame: tick, inputs: [{ ...SKYRIVER_NEUTRAL_INPUT, strafe: .2 }], commands: [], checksum: true }])[0]!;
        b.release(result.checkpoint);
      }
      const bytes = encodeSkyriverState(state);
      expect(bytes.length).toBeLessThanOrEqual(8192);
      for (const runtime of [a, b]) {
        const checkpoint = runtime.hydrateCheckpoint(state.tick, bytes);
        runtime.restore(checkpoint); runtime.release(checkpoint);
      }
      for (let tick = state.tick + 1; tick <= Math.min(state.tick + 24, FRAMES); tick++) {
        const frame = { frame: tick, inputs: [joint.fixture.inputAt(tick)], commands: [], checksum: true };
        const x = a.advance([frame])[0]!, y = b.advance([frame])[0]!;
        expect(a.serializeCheckpoint(x.checkpoint), `${phase} tick${tick}`).toEqual(b.serializeCheckpoint(y.checkpoint));
        expect(a.serializeCheckpoint(x.checkpoint), `${phase} independent trace tick${tick}`).toEqual(encodeSkyriverState(states[tick]!));
        a.release(x.checkpoint); b.release(y.checkpoint);
      }
    }
  }, 180000);
});

describe('published short player pulse and retained NPC law', () => {
  it.each([{ distance: 2, leg: 18 }, { distance: 4, leg: 23 }, { distance: 8, leg: 31 }])
    ('keeps the $distance m player pulse within its physical and body-bank limits', ({ distance, leg }) => {
      const duration = (leg * 2 + 6) * DT, departure = leg * DT;
      const actual = { p: 0, v: 0, a: 0 }, before = { ...actual }, after = { ...actual };
      const tier = playerEvasionTier(distance);
      expect(tier.departureTicks).toBe(leg);
      expect(tier.holdTicks).toBe(6);
      expect(tier.returnTicks).toBe(leg);
      for (const time of [0, duration, duration + DT]) {
        samplePlayerEvasionPulse(time, distance, actual);
        expect(actual.p).toBeCloseTo(0, 10);
        expect(actual.v).toBeCloseTo(0, 10);
        expect(actual.a).toBeCloseTo(0, 10);
        expect(Math.abs(playerEvasionRoll(time, distance, 1))).toBe(0);
      }
      samplePlayerEvasionPulse(departure + DT, distance, actual);
      expect(actual).toEqual({ p: 1, v: 0, a: 0 });
      for (let sample = 1; sample < (leg * 2 + 6) * 8; sample++) {
        const time = sample * DT / 8, epsilon = .0001;
        samplePlayerEvasionPulse(time, distance, actual);
        samplePlayerEvasionPulse(time - epsilon, distance, before);
        samplePlayerEvasionPulse(time + epsilon, distance, after);
        expect(actual.p).toBeGreaterThanOrEqual(0);
        expect(actual.p).toBeLessThanOrEqual(1.00000001);
        expect(Math.abs(actual.v) * distance).toBeLessThanOrEqual(18);
        expect(Math.abs(actual.a) * distance).toBeLessThanOrEqual(45);
        expect(Math.abs(after.a - before.a) * distance / (2 * epsilon)).toBeLessThanOrEqual(600.01);
        expect(Math.abs((after.p - before.p) / (2 * epsilon) - actual.v)).toBeLessThan(.0001);
        const roll = playerEvasionRoll(time, distance, 1), opposite = playerEvasionRoll(time, distance, -1);
        expect(roll).toBe(-opposite);
        expect(Math.abs(roll)).toBeLessThanOrEqual(.600001);
        // Roll is quantized to1e-6. A finite difference includes that known bound.
        const rollStep = DT / 8;
        const previous = playerEvasionRoll(time - rollStep, distance, 1);
        expect(Math.abs(roll - previous) / rollStep).toBeLessThanOrEqual(.80025);
      }
    });

  it('retains the NPC66+6+66 tick motion and separate jerk limit', () => {
    const point = { p: 0, v: 0, a: 0 }, a = { ...point }, b = { ...point };
    sampleEvasionPulse(2.2 + DT, point);
    expect(point).toEqual({ p: 1, v: 0, a: 0 });
    sampleEvasionPulse(4.6, point);
    expect(point.p).toBeCloseTo(0, 10);
    expect(point.v).toBeCloseTo(0, 10);
    expect(point.a).toBeCloseTo(0, 10);
    for (let sample = 1; sample < 138 * 8; sample++) {
      const t = sample * DT / 8, epsilon = .0001;
      sampleEvasionPulse(t - epsilon, a); sampleEvasionPulse(t + epsilon, b);
      expect(Math.abs(b.a - a.a) * 32 / (2 * epsilon)).toBeLessThanOrEqual(180.32);
    }
  });
});
