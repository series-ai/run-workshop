import { CANYON_LOOP_LENGTH_M, canyonBendApexes } from './canyonWarp';

/** Minimum roof altitude in metres. */
export const SKYRIVER_ROOFLINE_MIN_M = 2500;

/** R13: the showcase bend (the lap's second tight bend, reached ~15 s in). */
export const SKYRIVER_SHOWCASE_BEND_V = (() => {
  const apexes = canyonBendApexes(900).map((a) => a.v).map((v) => ((v % CANYON_LOOP_LENGTH_M) + CANYON_LOOP_LENGTH_M) % CANYON_LOOP_LENGTH_M).sort((a, b) => a - b);
  const second = apexes[1] ?? apexes[0] ?? 0;
  return second > CANYON_LOOP_LENGTH_M / 2 ? second - CANYON_LOOP_LENGTH_M : second;
})();

/** Local nozzle positions and wake sample count. */
export const SHUTTLE_NOZZLE_ROOTS_LOCAL = Object.freeze([
  Object.freeze([-2.05, -0.42, -6.1] as const),
  Object.freeze([2.05, -0.42, -6.1] as const),
] as const);
export const SHUTTLE_WAKE_SAMPLE_COUNT = 32;
