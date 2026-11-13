import { createRequire } from 'node:module';
import { beforeAll, describe, expect, it } from 'vitest';
import { createSyncplayRunner } from '@series-inc/rundot-syncplay';
import { Matrix4, Vector3 } from 'three';
import { advanceState, createInitialState, createSkyriverSimConfig, startModeToMode, FLYER_COLLISION_RADIUS_M,
  type SkyriverSimConfig, type SkyriverState } from '../src/sim/systems';
import { createSkyriverIdentity } from '../src/sim/identity';
import { createSkyriverRuntime, encodeSkyriverState, type SkyriverProjection } from '../src/sim/runtime';
import { SKYRIVER_NEUTRAL_INPUT, decodeInput, encodeInput, type SkyriverInput } from '../src/sim/input';
import { createTrafficForecast, newTrafficForecastSample, type TrafficForecast } from '../src/world/trafficForecast';
import type { SkyriverSolidComponent } from '../src/world/solidQuery';
import { insideFlightBounds } from '../src/world/flightBounds';
import { requiredTrafficBurst } from './support/requiredTrafficBurst';
import { sampleEvasionPulse, samplePlayerEvasionPulse, type PlayerEvasionPose } from '../src/sim/playerEvasion';

interface Point { readonly x: number; readonly y: number; readonly z: number }
interface FixedThreat extends Point {
  readonly id: number; readonly vx: number; readonly vy: number; readonly vz: number;
  readonly radiusM: number; readonly errorM: number;
  readonly fromTimeS?: number;
}
interface CityOracle {
  readonly componentCount: number;
  sweep(a: Point, b: Point, radiusM: number): { readonly gapM: number; readonly sourceId: number | null };
}
interface ProofHelpers {
  createFixedTrafficForecast(rows: readonly FixedThreat[]): TrafficForecast;
  buildThreatRecipe(scenario: string, baseline: readonly SkyriverState[], radiusM: number): readonly FixedThreat[];
  createCityOracle(components: readonly SkyriverSolidComponent[]): CityOracle;
  relativeSweptGap(a0: Point, a1: Point, b0: Point, b1: Point, reachM: number): { readonly gapM: number; readonly fraction: number };
  traceGap(states: readonly { readonly tick: number; readonly flight: Point; readonly evasion: { readonly participants: readonly (Point & { readonly id: number })[] } }[],
    forecast: TrafficForecast, radiusM: number, accepted: boolean): { readonly gapM: number };
}
const proof: ProofHelpers = createRequire(import.meta.url)('../tools/render-evidence/player-evasion.cjs');
const SEED = 424242, FRAMES = 240, DT = 1 / 30;
const magnitude = (point: Point): number => Math.hypot(point.x, point.y, point.z);
const difference = (a: Point, b: Point): Point => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
const blend = (a: Point, b: Point, t: number): Point => ({ x: a.x + (b.x - a.x) * t,
  y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t });
let realConfig: SkyriverSimConfig, city: CityOracle, baseline: readonly SkyriverState[], npcRadiusM: number;

function runTrace(forecast: TrafficForecast, frames = FRAMES,
  inputAt: (tick: number) => SkyriverInput = () => SKYRIVER_NEUTRAL_INPUT,
  mode: 'autopilot' | 'freefly' = 'autopilot', initial?: SkyriverState): readonly SkyriverState[] {
  const config = { ...realConfig, startMode: startModeToMode(mode), trafficForecast: forecast };
  const states = [initial ?? createInitialState(config)];
  for (let tick = 1; tick <= frames; tick++) states.push(advanceState(states[states.length - 1]!, [inputAt(tick)], config));
  return states;
}

function assertFullSpeedProgress(states: readonly SkyriverState[], reference: readonly SkyriverState[], exactPlayerPath = false): void {
  expect(states.length).toBeLessThanOrEqual(reference.length);
  const forward = (state: SkyriverState): Point => {
    const yaw = state.flight.yaw * Math.PI * 2, pitch = state.flight.pitch * Math.PI * 2;
    return { x: Math.sin(yaw) * Math.cos(pitch), y: Math.sin(pitch), z: Math.cos(yaw) * Math.cos(pitch) };
  };
  const dot = (a: Point, b: Point): number => a.x * b.x + a.y * b.y + a.z * b.z;
  for (let tick = 1; tick < states.length; tick++) {
    const previous = states[tick - 1]!, current = states[tick]!, expected = reference[tick]!;
    const acceptedDelta = difference(current.flight, previous.flight);
    const assistDelta = difference(current.evasion, previous.evasion);
    const carrier = difference(acceptedDelta, assistDelta);
    const referenceDelta = difference(expected.flight, reference[tick - 1]!.flight);
    expect(dot(carrier, forward(current)), `forward travel tick${tick}`)
      .toBeGreaterThanOrEqual(dot(referenceDelta, forward(expected)) - 0.001);
    if (exactPlayerPath) expect(current.flight, `same-input player pose tick${tick}`).toEqual(expected.flight);
  }
}

function recipe(scenario: string, reference = baseline): readonly FixedThreat[] {
  return proof.buildThreatRecipe(scenario, reference, npcRadiusM);
}

function npcOnlyPair(): FixedThreat[] {
  const delta = difference(baseline[64]!.flight, baseline[62]!.flight), speed = magnitude(delta);
  const dir = { x: delta.x / speed, y: delta.y / speed, z: delta.z / speed }, target = baseline[63]!.flight;
  return [-1, 1].map((sign, index) => ({ id: index + 1,
    x: target.x + dir.z * 45 - sign * dir.x * 210,
    y: target.y - sign * dir.y * 210,
    z: target.z - dir.x * 45 - sign * dir.z * 210,
    vx: sign * dir.x * 100, vy: sign * dir.y * 100, vz: sign * dir.z * 100,
    radiusM: realConfig.trafficForecast.radiusM(index + 1), errorM: 0.25 }));
}

function outsidePeerFixture() {
  const rows = recipe('head-on'), source = proof.createFixedTrafficForecast(rows), firstPass = runTrace(source);
  const tick = 90, timeS = tick * DT, actor = firstPass[tick]!.evasion.participants.find(row => row.id === 0);
  if (!actor) throw Error('EVASION_YIELD_SPECIMEN_MISSING');
  const direction = { x: actor.targetX, y: actor.targetY, z: actor.targetZ }, amount = magnitude(direction);
  if (amount < 1) throw Error('EVASION_YIELD_SPECIMEN_NOT_MOVING');
  const native = newTrafficForecastSample(); source.sample(0, timeS, native);
  const radius = realConfig.trafficForecast.radiusM(1), reach = npcRadiusM + radius + 3;
  const target = { x: native.x + direction.x / amount * reach * 1.7,
    y: native.y + direction.y / amount * reach * 1.7, z: native.z + direction.z / amount * reach * 1.7 };
  const velocity = difference(baseline[64]!.flight, baseline[62]!.flight), scale = 100 / Math.hypot(velocity.x, velocity.z);
  const vx = velocity.z * scale, vz = -velocity.x * scale;
  const peer: FixedThreat = { id: 1, x: target.x - vx * timeS, y: target.y, z: target.z - vz * timeS,
    vx, vy: 0, vz, radiusM: radius, errorM: 0.25 };
  return { source, firstPass, forecast: proof.createFixedTrafficForecast([...rows, peer]), rows: [...rows, peer], reach };
}

function lateOwnedPeerFixture() {
  const rows = recipe('head-on'), firstForecast = proof.createFixedTrafficForecast(rows), firstPass = runTrace(firstForecast);
  const contactTick = 105, timeS = contactTick * DT;
  const actor = firstPass[contactTick]!.evasion.participants.find(value => value.id === 0);
  if (!actor) throw new Error('EVASION_LATE_OWNED_ACTOR_MISSING');
  const native = newTrafficForecastSample(); firstForecast.sample(0, timeS, native);
  const offset = new Vector3(actor.x - native.x, actor.y - native.y, actor.z - native.z);
  if (offset.length() <= 4) throw new Error('EVASION_LATE_OWNED_OFFSET_TOO_SMALL');
  const crossing = new Vector3(native.vx, native.vy, native.vz).cross(offset);
  if (crossing.length() < 1) throw new Error('EVASION_LATE_OWNED_CROSSING_DEGENERATE');
  crossing.normalize().multiplyScalar(100);
  const radiusM = realConfig.trafficForecast.radiusM(1), reach = npcRadiusM + radiusM + 3;
  const at = new Vector3(actor.x, actor.y, actor.z).addScaledVector(offset.normalize(), reach - 4);
  const peer: FixedThreat = { id: 1, x: at.x - crossing.x * timeS, y: at.y - crossing.y * timeS,
    z: at.z - crossing.z * timeS, vx: crossing.x, vy: crossing.y, vz: crossing.z,
    radiusM, errorM: .25, fromTimeS: 2.5 };
  return { rows, firstPass, firstForecast, peer, forecast: proof.createFixedTrafficForecast([...rows, peer]), reach };
}

function wallFixture(): { initial: SkyriverState; source: FixedThreat; normal: Point; hostId: number; blockedFrom: Point; blockedTo: Point } {
  const radius = npcRadiusM + 2.25, q = (value: number): number => Math.round(value * 1e6) / 1e6;
  for (const row of realConfig.boxes) {
    if (row.sourceKind !== 0 || row.maxY - row.minY < 500) continue;
    const matrix = new Matrix4().fromArray(row.matrix), inverse = matrix.clone().invert().elements;
    for (const axis of [0, 2] as const) {
      const tangent = new Vector3().fromArray(row.matrix, axis === 0 ? 8 : 0);
      if (tangent.length() < 420) continue;
      tangent.normalize();
      for (const sign of [-1, 1]) {
        const normal = new Vector3(inverse[axis]!, inverse[axis + 4]!, inverse[axis + 8]!).normalize().multiplyScalar(sign);
        const direction = tangent.clone();
        if (normal.x * direction.z - normal.z * direction.x < 0) direction.negate();
        const y = Math.max(row.minY + 100, Math.min(row.maxY - 100, 1000));
        const face = new Vector3(axis === 0 ? sign * 0.5 : 0, (y - row.matrix[13]!) / row.matrix[5]!, axis === 2 ? sign * 0.5 : 0).applyMatrix4(matrix);
        const start = face.clone().addScaledVector(normal, FLYER_COLLISION_RADIUS_M + 2.5).addScaledVector(direction, -80);
        const end = start.clone().addScaledVector(direction, 40 * 4.6);
        const npcStart = face.clone().addScaledVector(normal, radius + 0.5).addScaledVector(direction, 46);
        const npcEnd = npcStart.clone().addScaledVector(direction, -20 * 4.6);
        if (![start, end, npcStart, npcEnd].every(point => insideFlightBounds(point.x, point.y, point.z))) continue;
        if (realConfig.solids.sweep(start.x, start.y, start.z, end.x, end.y, end.z, FLYER_COLLISION_RADIUS_M + 2.25) !== null) continue;
        if (realConfig.solids.sweep(npcStart.x, npcStart.y, npcStart.z, npcEnd.x, npcEnd.y, npcEnd.z, radius) !== null) continue;
        const blockedTo = npcStart.clone().addScaledVector(direction, -44).addScaledVector(normal, -12);
        if (city.sweep(npcStart, blockedTo, radius).gapM >= 0) continue;
        const base = createInitialState({ ...realConfig, startMode: 1 });
        const initial: SkyriverState = { ...base, flight: { ...base.flight, x: q(start.x), y: q(start.y), z: q(start.z),
          yaw: q(Math.atan2(direction.x, direction.z) / (Math.PI * 2)), pitch: 0, mode: 1, speed: 40, freeWeight: 1 } };
        return { initial, normal, hostId: row.id, blockedFrom: npcStart, blockedTo,
          source: { id: 0, x: q(npcStart.x), y: q(npcStart.y), z: q(npcStart.z),
            vx: q(-direction.x * 20), vy: 0, vz: q(-direction.z * 20), radiusM: npcRadiusM, errorM: 0.25 } };
      }
    }
  }
  throw Error('EVASION_REAL_EXPOSED_WALL_FIXTURE_MISSING');
}

function assertSmoothNpcYield(states: readonly SkyriverState[], forecast: TrafficForecast, ids: readonly number[]): void {
  const nativeBefore = newTrafficForecastSample(), nativeAfter = newTrafficForecastSample();
  for (let index = 1; index < states.length; index++) for (const id of ids) {
    const before = states[index - 1]!, after = states[index]!;
    forecast.sample(id, before.tick * DT, nativeBefore); forecast.sample(id, after.tick * DT, nativeAfter);
    const a = before.evasion.participants.find(actor => actor.id === id) ?? nativeBefore;
    const b = after.evasion.participants.find(actor => actor.id === id) ?? nativeAfter;
    const offsetBefore = difference(a, nativeBefore), offsetAfter = difference(b, nativeAfter);
    expect(magnitude(difference(offsetAfter, offsetBefore)), `NPC yield step tick${after.tick} source${id}`).toBeLessThanOrEqual(1.001);
  }
}

function lateCrossingFixture(contactTick: number, fromTimeS: number) {
  const firstRows = recipe('head-on'), firstPass = runTrace(proof.createFixedTrafficForecast(firstRows));
  const timeS = contactTick * DT, direction = difference(firstPass[contactTick + 1]!.flight, firstPass[contactTick - 1]!.flight);
  const horizontal = Math.hypot(direction.x, direction.z), vx = direction.z / horizontal * 100, vz = -direction.x / horizontal * 100;
  const target = firstPass[contactTick]!.flight;
  const crossing: FixedThreat = { id: 1, x: target.x - vx * timeS, y: target.y, z: target.z - vz * timeS,
    vx, vy: 0, vz, radiusM: realConfig.trafficForecast.radiusM(1), errorM: 0.25, fromTimeS };
  return { firstPass, firstRows, crossing, forecast: proof.createFixedTrafficForecast([...firstRows, crossing]) };
}

function assertAcceptedClearance(states: readonly SkyriverState[], forecast: TrafficForecast, ids: readonly number[], trafficFromTick = 0): void {
  const nativeBefore = newTrafficForecastSample(), nativeAfter = newTrafficForecastSample();
  for (let index = 1; index < states.length; index++) {
    const before = states[index - 1]!, after = states[index]!;
    const nodes = [{ ...before.flight, t: 0 }, ...after.contactPath, { ...after.flight, t: 1 }];
    for (let segment = 1; segment < nodes.length; segment++) {
      const from = nodes[segment - 1]!, to = nodes[segment]!;
      const gap = city.sweep(from, to, FLYER_COLLISION_RADIUS_M);
      expect(gap.gapM, `player static sweep tick${after.tick} source${gap.sourceId}`).toBeGreaterThanOrEqual(-1e-4);
    }
    if (before.tick < trafficFromTick) continue;
    for (const id of ids) {
      forecast.sample(id, before.tick * DT, nativeBefore); forecast.sample(id, after.tick * DT, nativeAfter);
      const first = before.evasion.participants.find(actor => actor.id === id) ?? nativeBefore;
      const second = after.evasion.participants.find(actor => actor.id === id) ?? nativeAfter;
      const reach = FLYER_COLLISION_RADIUS_M + nativeBefore.radiusM + 2 + nativeBefore.errorM
        + forecast.segmentErrorM(id, DT, before.tick * DT);
      for (let segment = 1; segment < nodes.length; segment++) {
        const from = nodes[segment - 1]!, to = nodes[segment]!;
        const separation = proof.relativeSweptGap(from, to, blend(first, second, from.t), blend(first, second, to.t), reach);
        expect(separation.gapM, `dynamic sweep tick${after.tick} actor${id} t${separation.fraction}`).toBeGreaterThanOrEqual(-1e-4);
      }
      if (before.evasion.participants.some(actor => actor.id === id) || after.evasion.participants.some(actor => actor.id === id)) {
        const gap = city.sweep(first, second, nativeBefore.radiusM + 2 + nativeBefore.errorM);
        expect(gap.gapM, `NPC static sweep tick${after.tick} actor${id} source${gap.sourceId}`).toBeGreaterThanOrEqual(-1e-4);
      }
    }
    for (let left = 0; left < ids.length; left++) for (let right = left + 1; right < ids.length; right++) {
      const a0 = newTrafficForecastSample(), a1 = newTrafficForecastSample(), b0 = newTrafficForecastSample(), b1 = newTrafficForecastSample();
      forecast.sample(ids[left]!, before.tick * DT, a0); forecast.sample(ids[left]!, after.tick * DT, a1);
      forecast.sample(ids[right]!, before.tick * DT, b0); forecast.sample(ids[right]!, after.tick * DT, b1);
      const firstA = before.evasion.participants.find(actor => actor.id === ids[left]) ?? a0;
      const lastA = after.evasion.participants.find(actor => actor.id === ids[left]) ?? a1;
      const firstB = before.evasion.participants.find(actor => actor.id === ids[right]) ?? b0;
      const lastB = after.evasion.participants.find(actor => actor.id === ids[right]) ?? b1;
      const reach = a0.radiusM + b0.radiusM + 2 + a0.errorM + b0.errorM
        + forecast.segmentErrorM(a0.id, DT, before.tick * DT) + forecast.segmentErrorM(b0.id, DT, before.tick * DT);
      expect(proof.relativeSweptGap(firstA, lastA, firstB, lastB, reach).gapM,
        `NPC pair sweep tick${after.tick} sources${a0.id}/${b0.id}`).toBeGreaterThanOrEqual(-1e-4);
    }
  }
}

beforeAll(() => {
  realConfig = createSkyriverSimConfig(SEED, 'autopilot');
  npcRadiusM = realConfig.trafficForecast.radiusM(0);
  city = proof.createCityOracle(realConfig.boxes);
  baseline = runTrace(proof.createFixedTrafficForecast([]));
  expect(city.componentCount).toBeGreaterThan(22000);
  expect(npcRadiusM).toBeGreaterThan(0);
}, 180000);

describe('player evasion through the real simulation and city', () => {
  it('does not omit native sources that enter a curved moving sensor capsule', () => {
    const forecast = createTrafficForecast(SEED, { cpuCount: 16, webCount: 64, tourCount: 32 });
    const out = Array.from({ length: 128 }, newTrafficForecastSample), focus = newTrafficForecastSample(), point = newTrafficForecastSample();
    let witnessed = 0;
    for (const timeS of [0, 17, 91]) {
      forecast.sample(0, timeS, focus);
      const path = new Float64Array(47 * 3);
      for (let index = 0; index < 47; index++) {
        forecast.position(0, timeS + index * 0.1, point); path.set([point.x, point.y + 32, point.z], index * 3);
      }
      const result = forecast.query({ x: path[0]!, y: path[1]!, z: path[2]! }, 1200, timeS, out,
        { vx: focus.vx, vy: focus.vy, vz: focus.vz, horizonS: 4.6, radiusM: 64, path, pathStepS: 0.1 });
      expect(result.complete).toBe(true);
      const included = new Set(out.slice(0, result.count).map(row => row.id));
      for (let id = 0; id < forecast.count; id++) {
        let touches = false;
        for (let sample = 0; sample <= 92; sample++) {
          const t = sample * 0.05, lower = Math.min(45, Math.floor(t / 0.1)), share = (t - lower * 0.1) / 0.1;
          const a = lower * 3, b = a + 3;
          const player = { x: path[a]! + (path[b]! - path[a]!) * share,
            y: path[a + 1]! + (path[b + 1]! - path[a + 1]!) * share,
            z: path[a + 2]! + (path[b + 2]! - path[a + 2]!) * share };
          forecast.sample(id, timeS + t, point);
          if (magnitude(difference(point, player)) <= 64 + point.radiusM + point.errorM) { touches = true; break; }
        }
        if (touches) { witnessed++; expect(included.has(id), `native source${id} time${timeS}`).toBe(true); }
      }
    }
    expect(witnessed, 'nonempty real-source query witnesses').toBeGreaterThanOrEqual(3);
  }, 120000);

  it('bounds native path curvature at actual interval midpoints', () => {
    const forecast = createTrafficForecast(SEED, { cpuCount: 16, webCount: 64, tourCount: 32 });
    const a = newTrafficForecastSample(), b = newTrafficForecastSample(), middle = newTrafficForecastSample();
    let checked = 0;
    for (const timeS of [0, 17, 91]) for (const durationS of [1 / 30, 0.1, 0.2]) for (let id = 0; id < forecast.count; id++) {
      forecast.position(id, timeS, a); forecast.position(id, timeS + durationS, b);
      forecast.position(id, timeS + durationS * 0.5, middle);
      expect(magnitude(difference(middle, blend(a, b, 0.5))), `native chord error source${id} at${timeS}/${durationS}`)
        .toBeLessThanOrEqual(forecast.segmentErrorM(id, durationS, timeS) + 1e-4);
      checked++;
    }
    expect(checked).toBe(forecast.count * 9);
  }, 120000);

  it.each(['head-on', 'crossing', 'overtake'])('coordinates a physical %s gap; axial roll alone still fails', scenario => {
    const forecast = proof.createFixedTrafficForecast(recipe(scenario));
    const negative = proof.traceGap(baseline, forecast, FLYER_COLLISION_RADIUS_M, false);
    expect(negative.gapM, 'the fixed source must threaten the real unchanged centre path').toBeLessThan(-5);
    // Roll changes attitude. It does not move the authoritative sphere centre.
    const axialRollOnly = baseline.map(state => {
      const pose: PlayerEvasionPose = { ...state.evasion, roll: state.tick * Math.PI / 15 };
      return { tick: state.tick, flight: state.flight, evasion: pose };
    });
    expect(proof.traceGap(axialRollOnly, forecast, FLYER_COLLISION_RADIUS_M, false).gapM).toBe(negative.gapM);
    const states = runTrace(forecast);
    assertFullSpeedProgress(states, baseline);
    const peak = Math.max(...states.map(state => magnitude(state.evasion)));
    expect(peak).toBeLessThanOrEqual(8.00001);
    expect(states.some(state => state.evasion.participants.length > 0)).toBe(true);
    expect(states.some(state => state.evasion.participants.some(actor =>
      Math.hypot(actor.targetX, actor.targetY, actor.targetZ) > 1)), 'the joint path must contain actual translated traffic').toBe(true);
    assertAcceptedClearance(states, forecast, [0]);
  }, 120000);

  it('holds accepted targets and recovers without an offset, velocity or acceleration jump', () => {
    const states = runTrace(proof.createFixedTrafficForecast(recipe('head-on')));
    let active = 0;
    for (let tick = 1; tick < states.length; tick++) {
      const before = states[tick - 1]!.evasion, current = states[tick]!.evasion;
      if (current.participants.length > 0) active++;
      if (before.phase !== 'idle' && current.phase !== 'idle')
        expect([current.targetX, current.targetY, current.targetZ]).toEqual([before.targetX, before.targetY, before.targetZ]);
      expect(magnitude(current)).toBeLessThanOrEqual(8.00001);
      expect(Math.hypot(current.vx, current.vy, current.vz)).toBeLessThanOrEqual(18.00001);
      expect(Math.hypot(current.ax, current.ay, current.az)).toBeLessThanOrEqual(45.00001);
      // The reviewed player pulse has a separate 600 m/s^3 limit. The NPC law stays unchanged.
      expect(Math.hypot(current.ax - before.ax, current.ay - before.ay, current.az - before.az) / DT).toBeLessThanOrEqual(600.001);
      expect(magnitude(difference(current, before))).toBeLessThanOrEqual(1.1);
      expect(Math.abs(current.roll - before.roll) / DT).toBeLessThanOrEqual(.80001);
      for (const actor of current.participants) {
        const old = before.participants.find(value => value.id === actor.id);
        if (old) {
          expect(actor.startTick, `NPC${actor.id} keeps its accepted age`).toBe(old.startTick);
          expect([actor.targetX, actor.targetY, actor.targetZ]).toEqual([old.targetX, old.targetY, old.targetZ]);
        }
      }
    }
    expect(active).toBeGreaterThan(90);
    expect(states.at(-1)!.evasion.phase).toBe('idle');
    expect(magnitude(states.at(-1)!.evasion)).toBe(0);
    expect(magnitude(difference(states.at(-1)!.flight, states[0]!.flight))).toBeGreaterThan(500);
  }, 120000);

  it('keeps full forward progress without an unchecked dodge when sensing or participants overflow', () => {
    const source = recipe('head-on')[0]!;
    for (const count of [17, 129]) {
      const rows = Array.from({ length: count }, (_, id) => ({ ...source, id }));
      const states = runTrace(proof.createFixedTrafficForecast(rows), 30);
      expect(states.every(state => state.evasion.phase === 'idle'), `source count${count}`).toBe(true);
      assertFullSpeedProgress(states, baseline, true);
      expect(states.every(state => magnitude(state.evasion) === 0), `source count${count}: player offsets`).toBe(true);
      expect(states.every(state => state.evasion.participants.length === 0), `source count${count}: unexpected controlled IDs ${states.find(state => state.evasion.participants.length)?.evasion.participants.map(actor => actor.id).join(',')}`).toBe(true);
    }
  }, 120000);

  it('keeps full forward progress when a crossing source appears only one second before impact', () => {
    const fixture = lateCrossingFixture(105, 2.5), states = runTrace(fixture.forecast);
    const owner = fixture.firstPass[105]!.evasion.participants.find(actor => actor.id === 0);
    expect(owner, 'the first NPC is still returning when late information appears').toBeDefined();
    expect(105 - owner!.startTick).toBeGreaterThan(72);
    expect(105 - owner!.startTick).toBeLessThanOrEqual(138);
    assertFullSpeedProgress(states, baseline);
    assertSmoothNpcYield(states, fixture.forecast, [0, 1]);
  }, 120000);

  it('clears a new recovery crossing with a verified two-second response window', () => {
    const fixture = lateCrossingFixture(138, 2.5);
    const owner = fixture.firstPass[138]!.evasion.participants.find(actor => actor.id === 0);
    expect(owner, 'the original NPC return remains active').toBeDefined();
    expect(138 - owner!.startTick).toBeGreaterThan(72);
    expect(138 - owner!.startTick).toBeLessThanOrEqual(138);
    const states = runTrace(fixture.forecast);
    assertFullSpeedProgress(states, baseline);
    assertSmoothNpcYield(states, fixture.forecast, [0, 1]);
    expect(states.some(state => state.evasion.participants.some(actor => actor.id === 1))).toBe(true);
    assertAcceptedClearance(states, fixture.forecast, [0, 1], 75);
    for (let tick = 0; tick < 75; tick++) expect(states[tick]!.flight).toEqual(fixture.firstPass[tick]!.flight);
  }, 120000);

  it('keeps the earlier dodge clear when the same later crossing is known from the start', () => {
    const fixture = lateCrossingFixture(138, 0), states = runTrace(fixture.forecast);
    assertFullSpeedProgress(states, baseline);
    assertSmoothNpcYield(states, fixture.forecast, [0, 1]);
    assertAcceptedClearance(states, fixture.forecast, [0, 1]);
  }, 120000);

  it('rejects the joint path when its required NPC yield enters a real tower wall', () => {
    const fixture = wallFixture(), forecast = proof.createFixedTrafficForecast([fixture.source]);
    const blocked = city.sweep(fixture.blockedFrom, fixture.blockedTo, npcRadiusM + 2.25);
    expect(blocked.gapM, `wall witness${fixture.hostId}`).toBeLessThan(0);
    const config = { ...realConfig, startMode: 1 as const, trafficForecast: forecast };
    const states = [fixture.initial];
    for (let tick = 1; tick <= 180; tick++) states.push(advanceState(states.at(-1)!, [{ ...SKYRIVER_NEUTRAL_INPUT, throttle: -1 }], config));
    for (const state of states) if (state.evasion.phase !== 'idle') {
      const target = state.evasion;
      expect(target.targetX * fixture.normal.x + target.targetZ * fixture.normal.z,
        `wall-blocked outward gap tick${state.tick}`).toBeLessThan(1);
    }
    assertAcceptedClearance(states, forecast, [0]);
  }, 120000);

  it('permits an NPC-only response beside a real wall when the unchanged player path only lacks the extra planner margin', () => {
    const fixture = wallFixture(), q = (value: number): number => Math.round(value * 1e6) / 1e6;
    const initial: SkyriverState = { ...fixture.initial, flight: { ...fixture.initial.flight,
      x: q(fixture.initial.flight.x - fixture.normal.x * 1.5),
      z: q(fixture.initial.flight.z - fixture.normal.z * 1.5) } };
    const source = proof.createFixedTrafficForecast([fixture.source]), none = proof.createFixedTrafficForecast([]);
    const input = { ...SKYRIVER_NEUTRAL_INPUT, throttle: -1 };
    const states = [initial], intended = [initial];
    for (let tick = 1; tick <= 180; tick++) {
      states.push(advanceState(states.at(-1)!, [input], { ...realConfig, trafficForecast: source }));
      intended.push(advanceState(intended.at(-1)!, [input], { ...realConfig, trafficForecast: none }));
    }
    expect(city.sweep(initial.flight, intended[1]!.flight, FLYER_COLLISION_RADIUS_M).gapM).toBeGreaterThanOrEqual(-.0001);
    expect(city.sweep(initial.flight, intended[1]!.flight, FLYER_COLLISION_RADIUS_M + 2.06).gapM).toBeLessThan(0);
    expect(states.some(state => state.evasion.participants.length > 0)).toBe(true);
    expect(states.every(state => state.evasion.kind !== 'assisted')).toBe(true);
    assertFullSpeedProgress(states, intended, true);
    assertAcceptedClearance(states, source, [0]);
  }, 120000);

  it('keeps a moving gap clear between two real-radius traffic actors', () => {
    const base = recipe('head-on')[0]!, direction = difference(baseline[64]!.flight, baseline[62]!.flight);
    const horizontal = Math.hypot(direction.x, direction.z), side = { x: direction.z / horizontal, z: -direction.x / horizontal };
    const rows = [-1, 1].map((sign, id) => ({ ...base, id, x: base.x + sign * side.x * 12,
      z: base.z + sign * side.z * 12, radiusM: realConfig.trafficForecast.radiusM(id) }));
    const forecast = proof.createFixedTrafficForecast(rows), states = runTrace(forecast);
    expect(states.some(state => state.evasion.participants.length === 2)).toBe(true);
    expect(states.some(state => {
      const [a, b] = state.evasion.participants;
      return a && b && Math.hypot(a.targetX - b.targetX, a.targetY - b.targetY, a.targetZ - b.targetZ) > 2;
    }), 'both player-blocking sources need distinct accepted gaps').toBe(true);
    assertAcceptedClearance(states, forecast, [0, 1]);
  }, 120000);

  it('checks a yielding actor against a peer outside the player sensor capsule', () => {
    const { source, firstPass, forecast, reach } = outsidePeerFixture();
    let oldYieldGap = Infinity, nativeGap = Infinity;
    const a0 = newTrafficForecastSample(), a1 = newTrafficForecastSample(), b0 = newTrafficForecastSample(), b1 = newTrafficForecastSample();
    for (let index = 1; index <= 138; index++) {
      source.sample(0, (index - 1) * DT, a0); source.sample(0, index * DT, a1);
      forecast.sample(1, (index - 1) * DT, b0); forecast.sample(1, index * DT, b1);
      const before = firstPass[index - 1]!.evasion.participants.find(row => row.id === 0) ?? a0;
      const after = firstPass[index]!.evasion.participants.find(row => row.id === 0) ?? a1;
      nativeGap = Math.min(nativeGap, proof.relativeSweptGap(a0, a1, b0, b1, reach).gapM);
      oldYieldGap = Math.min(oldYieldGap, proof.relativeSweptGap(before, after, b0, b1, reach).gapM);
    }
    expect(nativeGap, 'native pair is clear before the yield').toBeGreaterThan(0);
    expect(oldYieldGap, 'the original yield would hit the peer').toBeLessThan(0);
    const path = new Float64Array(139 * 3);
    for (let index = 0; index <= 138; index++) { const point = baseline[index]!.flight; path.set([point.x, point.y, point.z], index * 3); }
    const first = baseline[0]!.flight, next = baseline[1]!.flight, out = Array.from({ length: 128 }, newTrafficForecastSample);
    const result = forecast.query(first, 1200, 0, out, { vx: (next.x - first.x) / DT, vy: (next.y - first.y) / DT,
      vz: (next.z - first.z) / DT, horizonS: 4.6, radiusM: 64, path, pathStepS: DT });
    expect(out.slice(0, result.count).some(row => row.id === 1), 'peer is outside the player motion capsule').toBe(false);
    assertAcceptedClearance(runTrace(forecast), forecast, [0, 1]);
  }, 120000);

  it('responds to a new head-on threat while an unchanged owned return has a later deferred crossing', () => {
    const fixture = lateOwnedPeerFixture(), before = fixture.firstPass[44]!, at = baseline[86]!.flight;
    const delta = difference(baseline[87]!.flight, baseline[85]!.flight), length = magnitude(delta);
    const velocity = { x: -delta.x / length * 100, y: -delta.y / length * 100, z: -delta.z / length * 100 };
    const source2: FixedThreat = { id: 2, x: at.x - velocity.x * 86 * DT, y: at.y - velocity.y * 86 * DT,
      z: at.z - velocity.z * 86 * DT, vx: velocity.x, vy: velocity.y, vz: velocity.z,
      radiusM: realConfig.trafficForecast.radiusM(2), errorM: .25, fromTimeS: 1.4 };
    const rows = [...fixture.rows, { ...fixture.peer, fromTimeS: 1.4 }, source2];
    const forecast = proof.createFixedTrafficForecast(rows), a = newTrafficForecastSample(), b = newTrafficForecastSample();
    const p = newTrafficForecastSample(), q = newTrafficForecastSample();
    let firstOverlap = Infinity, playerDiscoveryGap = Infinity, newPlayerThreatGap = Infinity;
    const reach = npcRadiusM + fixture.peer.radiusM + 1 + 2.06;
    for (let step = 1; step <= 138; step++) {
      const tick = before.tick + step;
      forecast.sample(0, (tick - 1) * DT, a); forecast.sample(0, tick * DT, b);
      forecast.sample(1, (tick - 1) * DT, p); forecast.sample(1, tick * DT, q);
      const old = fixture.firstPass[tick - 1]!.evasion.participants.find(actor => actor.id === 0) ?? a;
      const next = fixture.firstPass[tick]!.evasion.participants.find(actor => actor.id === 0) ?? b;
      if (proof.relativeSweptGap(old, next, p, q, reach).gapM < 0) firstOverlap = Math.min(firstOverlap, step);
      if (step <= 54) {
        playerDiscoveryGap = Math.min(playerDiscoveryGap, proof.relativeSweptGap(baseline[tick - 1]!.flight,
          baseline[tick]!.flight, p, q, 96 + FLYER_COLLISION_RADIUS_M + fixture.peer.radiusM + .5).gapM);
        forecast.sample(2, (tick - 1) * DT, a); forecast.sample(2, tick * DT, b);
        newPlayerThreatGap = Math.min(newPlayerThreatGap, proof.relativeSweptGap(baseline[tick - 1]!.flight,
          baseline[tick]!.flight, a, b, FLYER_COLLISION_RADIUS_M + source2.radiusM + .5 + 2.06).gapM);
      }
    }
    expect(firstOverlap).toBeGreaterThan(54); expect(firstOverlap).toBeLessThan(138);
    expect(playerDiscoveryGap).toBeGreaterThan(0); expect(newPlayerThreatGap).toBeLessThan(0);
    const state = advanceState(before, [SKYRIVER_NEUTRAL_INPUT], { ...realConfig, trafficForecast: forecast });
    const response = state.evasion.participants.find(actor => actor.id === 2);
    expect(response, 'the independent immediate threat needs its first-tick response').toBeDefined();
    const owner = before.evasion.participants.find(actor => actor.id === 0)!, kept = state.evasion.participants.find(actor => actor.id === 0)!;
    expect([kept.startTick, kept.targetX, kept.targetY, kept.targetZ]).toEqual([owner.startTick, owner.targetX, owner.targetY, owner.targetZ]);
    const evidence = realConfig.evasionCoordinator.evidence();
    expect(evidence.planningCoverage).toBe('full'); expect(evidence.planningCertificate).toBeNull();
    expect(evidence.planning.deferredUnchangedHazards).toBeGreaterThan(0);
    expect(evidence.planningActorIds).toContain(2); expect(evidence.planningActorIds).not.toContain(1);
    expect(state.flight.speed).toBe(baseline[45]!.flight.speed);
    const pulse = { p: 0, v: 0, a: 0 }, playerPulse = { ...pulse };
    const targets: Point[] = [], players: Point[] = [];
    const q6 = (value: number): number => Math.round(value * 1e6) / 1e6;
    for (let step = 0; step <= 138; step++) {
      forecast.sample(2, (before.tick + step) * DT, a); sampleEvasionPulse(step * DT, pulse);
      targets.push({ x: q6(a.x + response!.targetX * pulse.p), y: q6(a.y + response!.targetY * pulse.p), z: q6(a.z + response!.targetZ * pulse.p) });
      if (state.evasion.kind === 'assisted') samplePlayerEvasionPulse(step * DT, magnitude({ x: state.evasion.targetX, y: state.evasion.targetY, z: state.evasion.targetZ }), playerPulse);
      else playerPulse.p = 0;
      const carrier = baseline[before.tick + step]!.flight;
      players.push({ x: q6(carrier.x + state.evasion.targetX * playerPulse.p), y: q6(carrier.y + state.evasion.targetY * playerPulse.p), z: q6(carrier.z + state.evasion.targetZ * playerPulse.p) });
    }
    for (let step = 1; step <= 138; step++) {
      expect(proof.relativeSweptGap(players[step - 1]!, players[step]!, targets[step - 1]!, targets[step]!,
        FLYER_COLLISION_RADIUS_M + source2.radiusM + .5 + 2.06).gapM).toBeGreaterThanOrEqual(-.0001);
      expect(city.sweep(targets[step - 1]!, targets[step]!, source2.radiusM + .5 + 2.06).gapM).toBeGreaterThanOrEqual(-.0001);
    }
  }, 120000);

  it('finds a newly known peer outside player96 m discovery before it hits an owned NPC', () => {
    const fixture = lateOwnedPeerFixture();
    const a = newTrafficForecastSample(), b = newTrafficForecastSample(), p = newTrafficForecastSample(), q = newTrafficForecastSample();
    let nativeGap = Infinity, oldAcceptedGap = Infinity, playerDiscoveryGap = Infinity;
    for (let tick = 76; tick <= FRAMES; tick++) {
      fixture.firstForecast.sample(0, (tick - 1) * DT, a); fixture.firstForecast.sample(0, tick * DT, b);
      fixture.forecast.sample(1, (tick - 1) * DT, p); fixture.forecast.sample(1, tick * DT, q);
      const first = fixture.firstPass[tick - 1]!.evasion.participants.find(actor => actor.id === 0) ?? a;
      const last = fixture.firstPass[tick]!.evasion.participants.find(actor => actor.id === 0) ?? b;
      nativeGap = Math.min(nativeGap, proof.relativeSweptGap(a, b, p, q, fixture.reach).gapM);
      oldAcceptedGap = Math.min(oldAcceptedGap, proof.relativeSweptGap(first, last, p, q, fixture.reach).gapM);
      playerDiscoveryGap = Math.min(playerDiscoveryGap, proof.relativeSweptGap(fixture.firstPass[tick - 1]!.flight,
        fixture.firstPass[tick]!.flight, p, q, 96 + FLYER_COLLISION_RADIUS_M + p.radiusM + p.errorM + .25).gapM);
    }
    expect(nativeGap, 'native paths are clear; the existing accepted yield creates the hazard').toBeGreaterThan(0);
    expect(oldAcceptedGap, 'continuing the old owned path would hit the newly known peer').toBeLessThan(-.5);
    expect(playerDiscoveryGap, 'the peer remains outside the entire player96 m tube').toBeGreaterThan(0);
    const states = runTrace(fixture.forecast);
    expect(states.some(state => state.evasion.participants.some(actor => actor.id === 1)), 'owned future hazards cannot use the unchanged shortcut').toBe(true);
    for (let tick = 0; tick <= 75; tick++) expect(states[tick]!).toEqual(fixture.firstPass[tick]!);
    const owner = fixture.firstPass[75]!.evasion.participants.find(actor => actor.id === 0)!;
    for (const state of states) for (const actor of state.evasion.participants.filter(actor => actor.id === 0)) {
      expect(actor.startTick).toBe(owner.startTick);
      expect([actor.targetX, actor.targetY, actor.targetZ]).toEqual([owner.targetX, owner.targetY, owner.targetZ]);
    }
    assertFullSpeedProgress(states, baseline, true);
    assertSmoothNpcYield(states, fixture.forecast, [0, 1]);
    assertAcceptedClearance(states, fixture.forecast, [0, 1], 75);
    const seed = fixture.firstPass[75]!;
    if (seed.evasion.kind !== 'npc-only') throw new Error('EVASION_OWNED_QUOTA_CHECKPOINT_MISSING');
    const q6 = (value: number): number => Math.round(value * 1e6) / 1e6;
    const extras = [160, 180, 200].map((at, index) => {
      const id = index + 2, base = baseline[at]!.flight, radiusM = realConfig.trafficForecast.radiusM(id);
      const position = [160, -160].map(dy => ({ x: base.x, y: base.y + dy, z: base.z }))
        .find(p => insideFlightBounds(p.x, p.y + 2, p.z) && city.sweep(p, { ...p, y: p.y + 2 }, radiusM + 2.25).gapM >= 0);
      if (!position) throw new Error('EVASION_OWNED_QUOTA_AIR_FIXTURE_MISSING');
      return { id, ...position, vx: 0, vy: 0, vz: 0, radiusM, errorM: .25 };
    });
    const beforePulse = { p: 0, v: 0, a: 0 }, nowPulse = { ...beforePulse };
    sampleEvasionPulse(14 * DT, beforePulse); sampleEvasionPulse(15 * DT, nowPulse);
    const extraActors = extras.map(row => Object.freeze({ id: row.id, startTick: 60,
      targetX: 0, targetY: 2, targetZ: 0,
      previousX: row.x, previousY: q6(row.y + 2 * beforePulse.p), previousZ: row.z,
      x: row.x, y: q6(row.y + 2 * nowPulse.p), z: row.z,
      vx: 0, vy: q6(2 * nowPulse.v), vz: 0 }));
    const allActors = [...seed.evasion.participants, ...extraActors].sort((a, b) => a.id - b.id);
    const initial: SkyriverState = { ...seed, evasion: { ...seed.evasion,
      participants: Object.freeze([allActors[0]!, ...allActors.slice(1)] as const) } };
    const fullForecast = proof.createFixedTrafficForecast([...fixture.rows, fixture.peer, ...extras]);
    const withFourLeases = runTrace(fullForecast, FRAMES - 75, undefined, 'autopilot', initial);
    expect(withFourLeases.some(state => state.evasion.participants.some(actor => actor.id === 1)
      && state.evasion.participants.length >= 5), 'owned safety recruitment must bypass the four optional-peer lease quota').toBe(true);
    assertFullSpeedProgress(withFourLeases, fixture.firstPass.slice(75), true);
    assertSmoothNpcYield(withFourLeases, fullForecast, [0, 1, 2, 3, 4]);
    assertAcceptedClearance(withFourLeases, fullForecast, [0, 1, 2, 3, 4], 75);
  }, 120000);

  it('keeps full forward progress when the responder corridor overflows the shared peer union', () => {
    const fixture = outsidePeerFixture(), first = fixture.rows[0]!, peer = fixture.rows[1]!;
    const rows = [first, ...Array.from({ length: 129 }, (_, index) => ({ ...peer, id: index + 1,
      radiusM: realConfig.trafficForecast.radiusM(index + 1) }))];
    const forecast = proof.createFixedTrafficForecast(rows), states = runTrace(forecast, 30);
    expect(states.every(state => state.evasion.phase === 'idle')).toBe(true);
    expect(states.every(state => state.evasion.participants.length === 0)).toBe(true);
    assertFullSpeedProgress(states, baseline, true);
    expect(states.every(state => magnitude(state.evasion) === 0)).toBe(true);
  }, 120000);

  it('starts a checked full-speed traffic gap despite an idle cooldown', () => {
    const forecast = proof.createFixedTrafficForecast(recipe('head-on'));
    const initial = createInitialState(realConfig);
    const states = runTrace(forecast, FRAMES, undefined, 'autopilot', {
      ...initial, evasion: { ...initial.evasion, cooldownUntil: 60 },
    });
    expect(states.slice(0, 60).some(state => state.evasion.participants.length > 0), 'cooldown cannot suppress a feasible traffic gap').toBe(true);
    assertFullSpeedProgress(states, baseline);
    assertSmoothNpcYield(states, forecast, [0]);
    assertAcceptedClearance(states, forecast, [0]);
  }, 120000);

  it('adds a later traffic response after manual NPC-only yield without restarting the older NPC', () => {
    const inputAt = (tick: number): SkyriverInput => ({ ...SKYRIVER_NEUTRAL_INPUT, strafe: tick <= 30 ? 0.15 : 0 });
    const reference = runTrace(proof.createFixedTrafficForecast([]), FRAMES, inputAt, 'freefly');
    const firstRows = recipe('head-on', reference), firstForecast = proof.createFixedTrafficForecast(firstRows);
    const firstPass = runTrace(firstForecast, FRAMES, inputAt, 'freefly');
    const firstOwner = firstPass.slice(0, 31).flatMap(state => state.evasion.participants).find(actor => actor.id === 0);
    expect(firstOwner, 'manual steering must first start a real NPC-only yield').toBeDefined();
    expect(firstPass.slice(0, 31).every(state => magnitude(state.evasion) === 0)).toBe(true);
    const contactTick = 108, timeS = contactTick * DT, target = reference[contactTick]!.flight;
    const direction = difference(reference[contactTick + 1]!.flight, reference[contactTick - 1]!.flight);
    const horizontal = Math.hypot(direction.x, direction.z), vx = direction.z / horizontal * 100, vz = -direction.x / horizontal * 100;
    const later: FixedThreat = { id: 1, x: target.x - vx * timeS, y: target.y, z: target.z - vz * timeS,
      vx, vy: 0, vz, radiusM: realConfig.trafficForecast.radiusM(1), errorM: 0.25, fromTimeS: 1 };
    const laterOnly = proof.createFixedTrafficForecast([later]), control = runTrace(laterOnly, FRAMES, inputAt, 'freefly');
    expect(control.slice(31).some(state => state.evasion.participants.some(actor => actor.id === 1)), 'the later source has a feasible physical response').toBe(true);
    assertAcceptedClearance(control, laterOnly, [1]);
    const forecast = proof.createFixedTrafficForecast([...firstRows, later]), states = runTrace(forecast, FRAMES, inputAt, 'freefly');
    expect(states.slice(0, 31).every(state => magnitude(state.evasion) === 0)).toBe(true);
    expect(states.slice(31).some(state => state.evasion.participants.some(actor => actor.id === 0)
      && state.evasion.participants.some(actor => actor.id === 1)), 'the older NPC-only plan cannot block the later response').toBe(true);
    for (const state of states) for (const actor of state.evasion.participants.filter(actor => actor.id === 0)) {
      expect(actor.startTick, `older NPC start tick at${state.tick}`).toBe(firstOwner!.startTick);
      expect([actor.targetX, actor.targetY, actor.targetZ]).toEqual([firstOwner!.targetX, firstOwner!.targetY, firstOwner!.targetZ]);
    }
    assertFullSpeedProgress(states, reference);
    assertSmoothNpcYield(states, forecast, [0, 1]);
    assertAcceptedClearance(states, forecast, [0, 1]);
  }, 120000);

  it('dodges an already-owned NPC after manual release without changing its accepted yield', () => {
    const fixture = requiredTrafficBurst(realConfig), forecast = proof.createFixedTrafficForecast(fixture.rows);
    const firstOwner = fixture.owner, reference = fixture.reference;
    expect(fixture.unassistedGapM, 'the already accepted NPC curve threatens the released-input player path').toBeLessThan(-.25);
    expect(fixture.unassistedGapM, 'the witnessed deficit stays inside the approved8 m player range').toBeGreaterThanOrEqual(-6);
    const states = runTrace(forecast, FRAMES, fixture.inputAt, 'freefly');
    expect(states.slice(0, 16).every(state => magnitude(state.evasion) === 0)).toBe(true);
    expect(states.slice(16).some(state => magnitude(state.evasion) > .25 && state.evasion.participants.some(actor => actor.id === 0)),
      'an owned-only conflict must allow a checked player dodge').toBe(true);
    for (const state of states) for (const actor of state.evasion.participants) {
      expect(actor.id, 'this fixture contains exactly one source').toBe(0);
      expect(actor.startTick, `owned source start at${state.tick}`).toBe(firstOwner.startTick);
      expect([actor.targetX, actor.targetY, actor.targetZ]).toEqual([firstOwner.targetX, firstOwner.targetY, firstOwner.targetZ]);
    }
    assertFullSpeedProgress(states, reference);
    assertSmoothNpcYield(states, forecast, [0]);
    assertAcceptedClearance(states, forecast, [0]);
  }, 120000);

  it('keeps the player maneuver free for a real player threat', () => {
    const pair = npcOnlyPair(), quiet = runTrace(proof.createFixedTrafficForecast(pair));
    expect(quiet.every(state => state.evasion.phase === 'idle'), 'an NPC-only encounter does not claim player departure').toBe(true);
    const later = baseline[138]!.flight, delta = difference(baseline[139]!.flight, baseline[137]!.flight), scale = 100 / magnitude(delta), timeS = 138 * DT;
    const vx = -delta.x * scale, vy = -delta.y * scale, vz = -delta.z * scale;
    const threat: FixedThreat = { id: 0, x: later.x - vx * timeS, y: later.y - vy * timeS, z: later.z - vz * timeS,
      vx, vy, vz, radiusM: npcRadiusM, errorM: 0.25, fromTimeS: 2.5 };
    const control = runTrace(proof.createFixedTrafficForecast([threat]));
    expect(control.slice(75).some(state => state.evasion.participants.some(actor => actor.id === 0)), 'the later threat is feasible without peer traffic').toBe(true);
    const forecast = proof.createFixedTrafficForecast([...pair, threat]), states = runTrace(forecast);
    expect(states.slice(75).some(state => state.evasion.participants.some(actor => actor.id === 0))).toBe(true);
    assertAcceptedClearance(states, forecast, [0, 1, 2], 75);
  }, 120000);

  it('restores exact canonical bytes and future poses at every reached maneuver phase', () => {
    const fixture = requiredTrafficBurst(realConfig), forecast = proof.createFixedTrafficForecast(fixture.rows);
    const reference = runTrace(forecast, FRAMES, fixture.inputAt, 'freefly');
    const runtime = createSkyriverRuntime({ ...createSkyriverIdentity(SEED, 'freefly'), trafficForecast: forecast });
    const checkpoints = new Map<string, SkyriverState>();
    for (const state of reference) if (!checkpoints.has(state.evasion.phase)) checkpoints.set(state.evasion.phase, state);
    expect([...checkpoints.keys()].sort()).toEqual(['depart', 'hold', 'idle', 'recover']);
    for (const [phase, start] of checkpoints) {
      const imported = runtime.hydrateCheckpoint(start.tick, encodeSkyriverState(start));
      runtime.restore(imported); runtime.release(imported);
      for (let tick = start.tick + 1; tick < reference.length; tick++) {
        const result = runtime.advance([{ frame: tick, inputs: [fixture.inputAt(tick)], commands: [], checksum: true }])[0]!;
        expect(runtime.serializeCheckpoint(result.checkpoint), `restored ${phase} tick${tick}`).toEqual(encodeSkyriverState(reference[tick]!));
        expect(runtime.inspect(result.checkpoint).evasion.participants).toEqual(reference[tick]!.evasion.participants);
        runtime.release(result.checkpoint);
      }
    }
  }, 120000);

  it('makes traffic yield to directional manual input without automatic player steering or slowdown', () => {
    const inputAt = (): SkyriverInput => ({ ...SKYRIVER_NEUTRAL_INPUT, strafe: 0.15 });
    const reference = runTrace(proof.createFixedTrafficForecast([]), 150, inputAt, 'freefly');
    const rows = recipe('head-on', reference), forecast = proof.createFixedTrafficForecast(rows);
    expect(proof.traceGap(reference, forecast, FLYER_COLLISION_RADIUS_M, false).gapM).toBeLessThan(-5);
    const states = runTrace(forecast, 150, inputAt, 'freefly');
    expect(states.some(state => state.evasion.participants.some(actor => magnitude({ x: actor.targetX, y: actor.targetY, z: actor.targetZ }) > 1)),
      'real NPC yield is required while the pilot steers').toBe(true);
    expect(states.every(state => magnitude(state.evasion) === 0), 'manual input keeps player assist offset at zero').toBe(true);
    assertFullSpeedProgress(states, reference, true);
    assertSmoothNpcYield(states, forecast, [0]);
    assertAcceptedClearance(states, forecast, [0]);
  }, 120000);

  it('honors free-flight steering, brake and boost during departure and recovery', () => {
    const fixture = requiredTrafficBurst(realConfig), forecast = proof.createFixedTrafficForecast(fixture.rows);
    const settled = runTrace(forecast, FRAMES, fixture.inputAt, 'freefly');
    const onset = settled.find(state => state.evasion.kind === 'assisted');
    expect(onset, 'the independently witnessed pinned source requires an assist').toBeDefined();
    const start = onset!.tick;
    const inputAt = (tick: number): SkyriverInput => ({ ...fixture.inputAt(tick),
      yawRate: tick > start + 6 && tick < start + 24 ? .15 : 0,
      brake: tick >= start + 40 && tick < start + 50, boost: tick >= start + 80 && tick < start + 100 });
    const freeBaseline = runTrace(proof.createFixedTrafficForecast([]), FRAMES, fixture.inputAt, 'freefly');
    const states = runTrace(forecast, FRAMES, inputAt, 'freefly');
    expect(states.some(state => state.evasion.phase === 'depart')).toBe(true);
    expect(Math.abs(states[start + 30]!.flight.yaw - freeBaseline[start + 30]!.flight.yaw)).toBeGreaterThan(.001);
    expect(states[start + 49]!.flight.speed).toBeLessThan(states[start + 39]!.flight.speed);
    expect(states[start + 90]!.flight.boostT).toBeGreaterThan(0);
    expect(states.every(state => Math.abs(state.evasion.roll) < Math.PI / 2)).toBe(true);
    for (let tick = 1; tick < states.length; tick++)
      expect(magnitude(difference(states[tick]!.evasion, states[tick - 1]!.evasion))).toBeLessThanOrEqual(1.1);
    expect(states.at(-1)!.evasion.phase).toBe('idle');
  }, 120000);

  it.each(['npc-only', 'assisted'] as const)('produces the same %s bytes at 30, 60 and 120 Hz runner updates', async kind => {
    const fixture = kind === 'assisted' ? requiredTrafficBurst(realConfig) : null;
    const rows = fixture?.rows ?? recipe('head-on'), traces: Uint8Array[][] = [];
    const inputAt = fixture?.inputAt ?? (() => SKYRIVER_NEUTRAL_INPUT);
    const startMode = kind === 'assisted' ? 'freefly' : 'autopilot';
    const expected = runTrace(proof.createFixedTrafficForecast(rows), FRAMES, inputAt, startMode);
    for (const hz of [30, 60, 120]) {
      const bundle = createSkyriverIdentity(SEED, startMode), forecast = proof.createFixedTrafficForecast(rows);
      let runtime: ReturnType<typeof createSkyriverRuntime> | null = null;
      const runner = createSyncplayRunner<SkyriverState, SkyriverInput, unknown, SkyriverProjection, SkyriverProjection, never>({
        checksumMode: 'per-tick', maxOfflineStepsPerUpdate: 2,
        runtimeFactory: (identity, sessionConfigBytes) => {
          runtime = createSkyriverRuntime({ identity, sessionConfigBytes, trafficForecast: forecast });
          return { runtime, dispose() {} };
        },
        defaultInput: SKYRIVER_NEUTRAL_INPUT, encodeInput, decodeInput, localInputForTick: (_slot, tick) => inputAt(tick),
        presentation: { project: projection => projection, interpolate: (_previous, current) => current },
      });
      const bytes: Uint8Array[] = [], reached = new Set<string>();
      try {
        await runner.start({ mode: 'offline', ...bundle, playerCount: 1, localSlot: 0, checksumMode: 'per-tick', maxCatchUpFrames: 2 });
        for (let frame = 0; frame < FRAMES * hz / 30 + 4; frame++) {
          if (runner.getRenderState().tick >= FRAMES) break;
          const previousTick = runner.getRenderState().tick;
          runner.update(1000 / hz);
          if (runner.getRenderState().tick === previousTick) continue;
          if (runtime === null) throw Error('EVASION_REAL_RUNTIME_MISSING');
          const currentRuntime: ReturnType<typeof createSkyriverRuntime> = runtime;
          const checkpoint = currentRuntime.capture();
          bytes.push(currentRuntime.serializeCheckpoint(checkpoint));
          reached.add(currentRuntime.inspect(checkpoint).evasion.kind);
          currentRuntime.release(checkpoint);
        }
        expect(bytes.length).toBe(FRAMES);
        expect(reached.has(kind), `the real${hz} Hz runner must reach${kind}`).toBe(true);
        expect(bytes.at(-1)).toEqual(encodeSkyriverState(expected.at(-1)!));
      } finally { await runner.dispose(); }
      traces.push(bytes);
    }
    expect(traces[1]).toEqual(traces[0]);
    expect(traces[2]).toEqual(traces[0]);
  }, 120000);
});
