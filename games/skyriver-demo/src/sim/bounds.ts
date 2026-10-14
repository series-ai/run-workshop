/**
 * @file bounds.ts — simulation rate, the flyable volume, and the visual corridor.
 *
 * Plan anchors (.plans/open-city.html): D2 "flight bounds must allow the existing world tour and the
 * near-city landmarks", and "keep the old visual corridor constants separate from the sim flight
 * bounds".
 *
 * `CHASM_BOUNDS` keeps its documented meaning — the flyable volume free flight clamps to — and now
 * actually covers the world the craft flies in, which the old 728 by 800 by 1878 m box did not: the
 * tour route climbs to 2262 m and travels 12.8 km, so the simulation could not physically fly its
 * own tour inside it. The lot grid and the traffic swarm read `SKYRIVER_VISUAL_CORRIDOR` instead,
 * which holds the old values.
 */
export const SKYRIVER_TICK_RATE = 30;

export { SKYRIVER_VISUAL_CORRIDOR } from '../world/corridor';

/**
 * The flyable volume. Derived from the loop's own extent and the presented lot bands
 * (world/flightBounds.ts), so it reaches every interactive crown without adding one drawn mass.
 */
export { SKYRIVER_FLIGHT_BOUNDS as CHASM_BOUNDS, SKYRIVER_FLIGHT_BOUNDS } from '../world/flightBounds';

/** Supported session start modes. */
export const SKYRIVER_START_MODES = Object.freeze(['autopilot', 'freefly'] as const);
