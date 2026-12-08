import { INITIAL_CRANE, stepCrane, type CraneState } from './scrapCrane';
import { INITIAL_FAN, stepFan, type FanState } from './airTest';
import { INITIAL_DROP, stepDrop, type DropState } from './dropTest';
import { INITIAL_SORT, stepSort, type SortState } from './sortLine';
import type { OpenYardPhysicsWorld } from './physics';
import type { YardBody } from './state';

export interface ShowcaseState {
  readonly crane: CraneState;
  readonly fan: FanState;
  readonly drop: DropState;
  readonly sort: SortState;
}

export const INITIAL_SHOWCASE: ShowcaseState = {
  crane: INITIAL_CRANE, fan: INITIAL_FAN, drop: INITIAL_DROP, sort: INITIAL_SORT,
};

export function stepShowcaseForces(physics: OpenYardPhysicsWorld, bodies: readonly YardBody[], state: ShowcaseState, frame: number): ShowcaseState {
  const crane = stepCrane(physics, bodies, state.crane, frame);
  const fan = stepFan(physics, bodies, state.fan, frame);
  const sort = stepSort(physics, bodies, state.sort, frame);
  return crane === state.crane && fan === state.fan && sort === state.sort ? state : { ...state, crane, fan, sort };
}

export function readShowcaseResults(physics: OpenYardPhysicsWorld, bodies: readonly YardBody[], state: ShowcaseState, frame: number): ShowcaseState {
  const drop = stepDrop(physics, bodies, state.drop, frame);
  return drop === state.drop ? state : { ...state, drop };
}

const record = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : {};
const natural = (value: unknown): boolean => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
const height = (value: unknown): boolean => typeof value === 'number' && Number.isFinite(value) && value >= 0;
const pair = (value: unknown, check: (entry: unknown) => boolean): boolean => Array.isArray(value) && value.length === 2 && value.every(check);
const oneOf = (value: unknown, options: readonly string[]): boolean => typeof value === 'string' && options.includes(value);
const peak = (value: unknown): boolean => value === null || height(value);

function rebound(value: unknown): boolean {
  const sample = record(value);
  return sample.kind === 'falling' || (sample.kind === 'rising' && height(sample.peak)) || (sample.kind === 'done' && peak(sample.peak));
}

/** Check station data before a snapshot enters the simulation. */
export function assertShowcase(value: unknown): asserts value is ShowcaseState {
  const showcase = record(value);
  const crane = record(showcase.crane);
  const cargo = record(crane.cargo);
  const fan = record(showcase.fan);
  const drop = record(showcase.drop);
  const sort = record(showcase.sort);
  const craneOk = (oneOf(crane.phase, ['pickup', 'no-metal', 'returning', 'lowering']) && !('cargo' in crane))
    || (oneOf(crane.phase, ['hoisting', 'traversing', 'release']) && typeof cargo.name === 'string'
      && typeof cargo.jointId === 'bigint' && cargo.jointId > 0n);
  const fanOk = oneOf(fan.mode, ['off', 'low', 'high']) && natural(fan.passes) && typeof fan.ballAbove === 'boolean';
  const dropOk = drop.kind === 'ready' || (drop.kind === 'measuring' && natural(drop.startedAt) && pair(drop.rebounds, rebound))
    || (drop.kind === 'result' && pair(drop.peaks, peak));
  const sortOk = oneOf(sort.lane, ['open', 'north', 'south']) && typeof sort.moving === 'boolean';
  if (!craneOk || !fanOk || !dropOk || !sortOk) throw new Error('WRECK_YARD_STATE_BYTES_INVALID: station data');
}
