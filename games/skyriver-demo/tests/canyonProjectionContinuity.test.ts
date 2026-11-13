import { describe, expect, it } from 'vitest';
import { advanceState, createInitialState, createSkyriverSimConfig, type SkyriverState } from '../src/sim/systems';
import { SKYRIVER_CHECKPOINT_MAX_BYTES, decodeSkyriverState, encodeSkyriverState, projectSkyriverState } from '../src/sim/runtime';
import { SKYRIVER_NEUTRAL_INPUT, type SkyriverInput } from '../src/sim/input';
import { createFlightPresenter, type PresentedFlight } from '../src/render/flightPresentation';
import { interpolateSkyriverFlight, type SkyriverRenderState } from '../src/sim/session';
import { deriveSkyriverDistrictModel, skyriverDistrictAt } from '../src/render/districts';
import { CANYON_LOOP_LENGTH_M, warpCanyon, wrapCanyonV } from '../src/render/canyonWarp';
import { autopilotTrackPose, emptyTrackPose } from '../src/render/routeProfile';

const SEED = 424242;
const districtModel = deriveSkyriverDistrictModel(SEED);
const q = (value: number) => Math.round(value * 1e6) / 1e6;

// Segment distances use the full forward map. They do not use the inverse solver.
const line = Array.from({ length: 4097 }, (_, index) => {
  const v = index * CANYON_LOOP_LENGTH_M / 4096;
  return { v, ...warpCanyon(0, v, { x: 0, z: 0, heading: 0 }) };
});
function nearestLinePoint(x: number, z: number) {
  let distanceSq = Infinity, v = 0;
  for (let index = 0; index < line.length - 1; index += 1) {
    const a = line[index]!, b = line[index + 1]!, dx = b.x - a.x, dz = b.z - a.z;
    const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz)));
    const gapSq = (x - a.x - t * dx) ** 2 + (z - a.z - t * dz) ** 2;
    if (gapSq < distanceSq) { distanceSq = gapSq; v = a.v + (b.v - a.v) * t; }
  }
  let remoteDistanceM = Infinity;
  for (const point of line) if (Math.abs(wrapCanyonV(point.v - v)) > 1500)
    remoteDistanceM = Math.min(remoteDistanceM, Math.hypot(x - point.x, z - point.z));
  return { v, distanceM: Math.sqrt(distanceSq), remoteDistanceM };
}
function frameOf(previous: SkyriverState, current: SkyriverState, alpha: number): SkyriverRenderState {
  const from = projectSkyriverState(previous, null), to = projectSkyriverState(current, previous);
  return { tick: current.tick, previous: from, current: to, ...interpolateSkyriverFlight(from, to, alpha), localSlot: 0, status: 'offline' };
}
function assertProjection(frame: SkyriverRenderState, drawn: PresentedFlight, previous?: PresentedFlight) {
  const label = `tick${frame.tick}:alpha${frame.alpha}`;
  expect(line.length, 'canyon centerline sample count').toBeGreaterThan(0);
  expect([drawn.x, drawn.y, drawn.z], label).toEqual([frame.flight.x, frame.flight.y, frame.flight.z]);
  const nearest = nearestLinePoint(drawn.x, drawn.z);
  const reconstructed = warpCanyon(drawn.canyonX, drawn.canyonV, { x: 0, z: 0, heading: 0 });
  expect(Math.hypot(reconstructed.x - drawn.x, reconstructed.z - drawn.z), `${label}:round trip`).toBeLessThanOrEqual(0.05);
  expect(Math.abs(drawn.canyonX), `${label}:nearest stretch`).toBeLessThanOrEqual(nearest.distanceM + 0.05);
  expect(Math.abs(wrapCanyonV(drawn.canyonV - nearest.v)), `${label}:independent nearest arc`).toBeLessThan(8);
  const boundaryDistanceM = Math.min(...districtModel.districts.map(district => Math.abs(wrapCanyonV(district.startM - nearest.v))));
  if (boundaryDistanceM > 8)
    expect(skyriverDistrictAt(districtModel, drawn.canyonV).id, `${label}:district`).toBe(skyriverDistrictAt(districtModel, nearest.v).id);
  if (previous) {
    const movementM = Math.hypot(drawn.x - previous.x, drawn.y - previous.y, drawn.z - previous.z);
    // A unique local stretch permits a distance bound. Distant equidistant stretches do not.
    if (nearest.distanceM < 300 && nearest.remoteDistanceM - nearest.distanceM > 100 + 2 * movementM)
      expect(Math.abs(wrapCanyonV(drawn.canyonV - previous.canyonV)), `${label}:local continuity`).toBeLessThanOrEqual(4 + movementM * 2);
  }
}
function assertRestore(states: readonly SkyriverState[], inputs: readonly SkyriverInput[], start: number, config: ReturnType<typeof createSkyriverSimConfig>) {
  const original = states[start]!, bytes = encodeSkyriverState(original);
  expect(bytes.byteLength, 'encoded state byte length').toBeGreaterThan(0);
  expect(bytes.byteLength).toBeLessThanOrEqual(SKYRIVER_CHECKPOINT_MAX_BYTES);
  let restored = decodeSkyriverState(original.tick, bytes);
  const replay = createFlightPresenter(SEED), fresh = createFlightPresenter(SEED), observed = createFlightPresenter(SEED);
  replay.resetTimeline(2); observed.resetTimeline(1);
  // Past frames must not select the canyon stretch after a restore.
  for (let index = Math.max(1, start - 20); index <= start; index += 1) observed.present(frameOf(states[index - 1]!, states[index]!, 0.5), 1);
  observed.resetTimeline(2);
  for (let index = start + 1; index <= Math.min(start + 24, inputs.length); index += 1) {
    const previous = restored;
    restored = advanceState(restored, [inputs[index - 1]!], config);
    expect(restored, `restore tick${index}`).toEqual(states[index]);
    for (const alpha of [0.125, 0.5, 1]) {
      const frame = frameOf(previous, restored, alpha), expectedFrame = frameOf(states[index - 1]!, states[index]!, alpha);
      fresh.resetTimeline(index * 4 + (alpha === 0.125 ? 1 : alpha === 0.5 ? 2 : 3));
      const expected = { ...fresh.present(expectedFrame, index * 4 + (alpha === 0.125 ? 1 : alpha === 0.5 ? 2 : 3)) };
      expect(replay.present(frame, 2), `replay presentation:${index}:${alpha}`).toEqual(expected);
      expect(observed.present(frame, 2), `reset presentation:${index}:${alpha}`).toEqual(expected);
    }
  }
}

describe('actual canyon projection continuity', () => {
  it('keeps neutral tick 666 in the market district', () => {
    const config = createSkyriverSimConfig(SEED, 'autopilot'), presenter = createFlightPresenter(SEED);
    presenter.resetTimeline(1);
    let state = createInitialState(config);
    const witnesses: PresentedFlight[] = [];
    for (let tick = 1; tick <= 666; tick += 1) {
      const previous = state;
      state = advanceState(previous, [SKYRIVER_NEUTRAL_INPUT], config);
      if (tick < 665) continue;
      const frame = frameOf(previous, state, 1), drawn = { ...presenter.present(frame, 1) };
      assertProjection(frame, drawn, witnesses[0]); witnesses.push(drawn);
    }
    const before = witnesses[0]!, after = witnesses[1]!;
    expect(witnesses.length, 'presented flight witness population').toBeGreaterThan(0);
    // D3 pinned-motion record. The prior integer-trig step was 7.174781 m.
    expect(after.speed, 'LAB-PINNED-MOTION-SPEED-FLOOR: actual neutral flight').toBeGreaterThanOrEqual(200);
    expect(Math.hypot(after.x - before.x, after.y - before.y, after.z - before.z)).toBeCloseTo(7.144819, 5);
    expect(Math.abs(wrapCanyonV(after.canyonV - before.canyonV))).toBeLessThan(16);
    expect(skyriverDistrictAt(districtModel, before.canyonV).name).toBe('market');
    expect(skyriverDistrictAt(districtModel, after.canyonV).name).toBe('market');
  }, 60000);

  it('projects two complete actual tours and preserves restore epochs', () => {
    const config = createSkyriverSimConfig(SEED, 'autopilot'), presenter = createFlightPresenter(SEED);
    presenter.resetTimeline(1);
    const states = [createInitialState(config)], inputs: SkyriverInput[] = [];
    let laps = 0, previousDrawn: PresentedFlight | undefined;
    const districts = new Set<number>();
    for (let tick = 1; tick <= 6000 && laps < 2; tick += 1) {
      const previous = states.at(-1)!, current = advanceState(previous, [SKYRIVER_NEUTRAL_INPUT], config);
      if (previous.flight.routeU > CANYON_LOOP_LENGTH_M - 100 && current.flight.routeU < 100) laps += 1;
      expect(encodeSkyriverState(current).byteLength, `tour checkpoint${tick}`).toBeLessThanOrEqual(SKYRIVER_CHECKPOINT_MAX_BYTES);
      for (const alpha of [0.125, 0.5, 1]) {
        const frame = frameOf(previous, current, alpha), drawn = { ...presenter.present(frame, 1) };
        assertProjection(frame, drawn, previousDrawn);
        districts.add(skyriverDistrictAt(districtModel, drawn.canyonV).id); previousDrawn = drawn;
      }
      states.push(current); inputs.push(SKYRIVER_NEUTRAL_INPUT);
    }
    expect(states.length, 'tour state sequence population').toBeGreaterThan(0);
    expect(laps).toBe(2); expect(districts.size).toBe(5);
    for (const tick of [100, 665, 666, Math.floor((states.length - 1) / 2)]) assertRestore(states, inputs, tick, config);
  }, 120000);

  it('projects actual free flight and interrupted mode joins on each loop stretch', () => {
    const config = createSkyriverSimConfig(SEED, 'freefly'), presenter = createFlightPresenter(SEED);
    let epoch = 1;
    for (const v of [0, 1600, 3200, 4800, 6400, 8000, 9600, 11200]) {
      presenter.resetTimeline(epoch);
      const route = emptyTrackPose(); autopilotTrackPose(v, route);
      const initial = createInitialState(config);
      const states: SkyriverState[] = [{ ...initial, flight: { ...initial.flight, x: q(route.x), y: q(route.y), z: q(route.z),
        yaw: q(route.yaw), pitch: q(route.pitch), routeU: v, speed: 150 } }];
      expect(states.length, 'free flight state history population').toBeGreaterThan(0);
      const inputs: SkyriverInput[] = [];
      let previousDrawn: PresentedFlight | undefined;
      for (let tick = 1; tick <= 180; tick += 1) {
        const input = { ...SKYRIVER_NEUTRAL_INPUT, throttle: 1, yawRate: tick < 45 ? 0.3 : -0.2,
          modeToggle: [45, 65, 70, 130].includes(tick) };
        const previous = states.at(-1)!, current = advanceState(previous, [input], config);
        for (const alpha of [0.125, 0.5, 1]) {
          const frame = frameOf(previous, current, alpha);
          if (previous.flight.mode !== current.flight.mode) presenter.observeModeEdge(frame, epoch);
          const drawn = { ...presenter.present(frame, epoch) };
          assertProjection(frame, drawn, previousDrawn); previousDrawn = drawn;
        }
        expect(encodeSkyriverState(current).byteLength).toBeLessThanOrEqual(SKYRIVER_CHECKPOINT_MAX_BYTES);
        states.push(current); inputs.push(input);
      }
      for (const tick of [44, 45, 64, 69, 129]) assertRestore(states, inputs, tick, config);
      epoch += 1;
    }
  }, 120000);
});
