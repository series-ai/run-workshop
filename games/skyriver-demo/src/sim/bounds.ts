/**
 * Simulation rate and T3 S1 flight limits.
 * D3 authorizes this volume stage. V10 must pass before declaration.
 * The law "free-flight box untouched" is superseded by Open City T3 volume stages.
 * The visual recipe uses separate corridor constants.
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
