import { createRequire } from 'node:module';
import { advanceState, createInitialState, FLYER_COLLISION_RADIUS_M,
  type SkyriverSimConfig, type SkyriverState } from '../../src/sim/systems';
import { SKYRIVER_NEUTRAL_INPUT, type SkyriverInput } from '../../src/sim/input';
import { newTrafficForecastSample, type TrafficForecast } from '../../src/world/trafficForecast';
import { Vector3 } from 'three';

interface Point { readonly x: number; readonly y: number; readonly z: number }
export interface BurstSource extends Point {
  readonly id: number; readonly vx: number; readonly vy: number; readonly vz: number;
  readonly radiusM: number; readonly errorM: number;
}
interface Proof {
  createFixedTrafficForecast(rows: readonly BurstSource[]): TrafficForecast;
  buildThreatRecipe(scenario: string, states: readonly SkyriverState[], radiusM: number): readonly BurstSource[];
  relativeSweptGap(a: Point, b: Point, c: Point, d: Point, reachM: number): { readonly gapM: number };
}
const proof: Proof = createRequire(import.meta.url)('../../tools/render-evidence/player-evasion.cjs');
const fixtures = new WeakMap<SkyriverSimConfig, Map<string, RequiredBurstFixture | Error>>();
export interface RequiredBurstFixture {
  readonly rows: readonly BurstSource[];
  readonly inputAt: (tick: number) => SkyriverInput;
  readonly reference: readonly SkyriverState[];
  readonly latched: readonly SkyriverState[];
  readonly owner: SkyriverState['evasion']['participants'][number];
  readonly unassistedGapM: number;
  readonly axis: 'strafe' | 'lift';
  readonly inputValue: number;
}

function run(config: SkyriverSimConfig, forecast: TrafficForecast,
  inputAt: (tick: number) => SkyriverInput, frames: number, initialPitch: number | undefined): readonly SkyriverState[] {
  const local = { ...config, startMode: 1 as const, trafficForecast: forecast };
  const initial = createInitialState(local);
  const states = [initialPitch === undefined ? initial : { ...initial, flight: { ...initial.flight, pitch: initialPitch } }];
  for (let tick = 1; tick <= frames; tick++) states.push(advanceState(states.at(-1)!, [inputAt(tick)], local));
  return states;
}

/** Select a geometric witness. Do not inspect the released-input controller result. */
export function requiredTrafficBurst(config: SkyriverSimConfig, frames = 240, initialPitch?: number): RequiredBurstFixture {
  const key = `${frames}:${initialPitch ?? 'native'}`, retained = fixtures.get(config)?.get(key);
  if (retained instanceof Error) throw retained;
  if (retained) return retained;
  const empty = proof.createFixedTrafficForecast([]), radiusM = config.trafficForecast.radiusM(0);
  const choices = [
    ...[-.04, -.06, -.08, -.1, -.12, -.15, .04, .06, .08, .1, .12, .15].map(value => ({ axis: 'strafe' as const, value })),
    ...[-.04, -.08, -.12, .04, .08, .12].map(value => ({ axis: 'lift' as const, value })),
  ];
  for (const { axis, value } of choices) {
    const heldInput = (): SkyriverInput => ({ ...SKYRIVER_NEUTRAL_INPUT, [axis]: value });
    const heldReference = run(config, empty, heldInput, frames, initialPitch);
    const rows = proof.buildThreatRecipe('head-on', heldReference, radiusM);
    const forecast = proof.createFixedTrafficForecast(rows), latched = run(config, forecast, heldInput, frames, initialPitch);
    const owner = latched.slice(0, 16).flatMap(state => state.evasion.participants).find(actor => actor.id === 0);
    if (!owner) continue;
    const inputAt = (tick: number): SkyriverInput => tick <= 15 ? heldInput() : SKYRIVER_NEUTRAL_INPUT;
    const reference = run(config, empty, inputAt, frames, initialPitch);
    const a = newTrafficForecastSample(), b = newTrafficForecastSample();
    let gapM = Infinity;
    for (let tick = 1; tick <= 96; tick++) {
      forecast.sample(0, (tick - 1) / 30, a); forecast.sample(0, tick / 30, b);
      const first = latched[tick - 1]!.evasion.participants.find(actor => actor.id === 0) ?? a;
      const last = latched[tick]!.evasion.participants.find(actor => actor.id === 0) ?? b;
      gapM = Math.min(gapM, proof.relativeSweptGap(reference[tick - 1]!.flight, reference[tick]!.flight,
        first, last, FLYER_COLLISION_RADIUS_M + radiusM + 2.5).gapM);
    }
    if (gapM >= -.25 || gapM < -6) continue;
    const fixture = { rows, inputAt, reference, latched, owner, unassistedGapM: gapM, axis, inputValue: value };
    if (!fixtures.has(config)) fixtures.set(config, new Map());
    fixtures.get(config)!.set(key, fixture);
    return fixture;
  }
  const error = new Error('SHARED_TRAFFIC_GRAZING_OWNED_SOURCE_FIXTURE_MISSING');
  if (!fixtures.has(config)) fixtures.set(config, new Map());
  fixtures.get(config)!.set(key, error);
  throw error;
}

/** Rotate valid accepted source motion around the pitched carrier. City geometry stays real. */
export function pitchedVerticalBurst(config: SkyriverSimConfig) {
  const fixture = requiredTrafficBurst(config, 240, .04), state = fixture.latched[15]!;
  if (state.evasion.kind !== 'npc-only') throw new Error('SHARED_TRAFFIC_PINNED_NPC_CHECKPOINT_MISSING');
  const yaw = state.flight.yaw * Math.PI * 2, pitch = state.flight.pitch * Math.PI * 2;
  const axis = new Vector3(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch));
  const origin = new Vector3(state.flight.x, state.flight.y, state.flight.z);
  const q = (value: number): number => Math.round(value * 1e6) / 1e6;
  const rotate = (point: Point, translate: boolean): Point => {
    const result = new Vector3(point.x, point.y, point.z);
    if (translate) result.sub(origin);
    result.applyAxisAngle(axis, Math.PI * .5);
    if (translate) result.add(origin);
    return { x: q(result.x), y: q(result.y), z: q(result.z) };
  };
  const rows = fixture.rows.map(row => {
    const position = rotate(row, true), velocity = rotate({ x: row.vx, y: row.vy, z: row.vz }, false);
    return { ...row, ...position, vx: velocity.x, vy: velocity.y, vz: velocity.z };
  });
  const actors = state.evasion.participants.map(actor => {
    const position = rotate(actor, true), previous = rotate({ x: actor.previousX, y: actor.previousY, z: actor.previousZ }, true);
    const velocity = rotate({ x: actor.vx, y: actor.vy, z: actor.vz }, false);
    const target = rotate({ x: actor.targetX, y: actor.targetY, z: actor.targetZ }, false);
    return Object.freeze({ ...actor, ...position, previousX: previous.x, previousY: previous.y, previousZ: previous.z,
      vx: velocity.x, vy: velocity.y, vz: velocity.z, targetX: target.x, targetY: target.y, targetZ: target.z });
  });
  const participants = Object.freeze([actors[0]!, ...actors.slice(1)] as const);
  const initial: SkyriverState = Object.freeze({ ...state, evasion: Object.freeze({ ...state.evasion, participants }) });
  return { initial, rows, original: fixture };
}
