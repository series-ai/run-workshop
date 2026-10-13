'use strict';

// These floors use the fixed 1280x720 chase view. Pixel counts use a share of the buffer.
const LIMITS = Object.freeze({
  high: Object.freeze({ calls: 20, resolvedCars: 3 }),
  medium: Object.freeze({ calls: 18, resolvedCars: 2 }),
  low: Object.freeze({ calls: 12, resolvedCars: 1 }),
});

function labFailures(observation, { maxCalls = 32, minFps = 0 } = {}) {
  const limits = LIMITS[observation.tier];
  if (!limits) return ['SKYRIVER_LAB_TIER_INVALID'];
  const failures = [];
  const floor = (key, minimum, gate) => { if (!Number.isFinite(observation[key]) || observation[key] < minimum) failures.push(gate); };
  floor('calls', limits.calls, 'SKYRIVER_LAB_DRAW_FLOOR');
  if (!Number.isFinite(observation.calls) || observation.calls > Math.min(maxCalls, 32)) failures.push('SKYRIVER_LAB_DRAW_CEILING');
  floor('resolvedCars', limits.resolvedCars, 'SKYRIVER_LAB_RESOLVEDCARS_FLOOR');
  failures.push(...structureFailures(observation.structure));
  if (observation.hullAllocationMisses !== 0) failures.push('SKYRIVER_LAB_HULL_ALLOCATION');
  floor('samples', 1, 'SKYRIVER_LAB_EMPTY_PIXELS');
  floor('neonPixels', Math.max(1, observation.samples * .009), 'SKYRIVER_LAB_NEON_FLOOR');
  floor('windowPixels', Math.max(1, observation.samples * .0001), 'SKYRIVER_LAB_LIT_WINDOW_FLOOR');
  if (!Number.isFinite(observation.p5) || observation.p5 > 12) failures.push('SKYRIVER_LAB_BLACK_P5');
  if (minFps > 0) floor('fps', minFps, 'SKYRIVER_LAB_FPS_FLOOR');
  if (observation.glError !== 0) failures.push('SKYRIVER_LAB_GL_ERROR');
  return failures;
}

function structureFailures(structure) {
  if (!structure) return ['SKYRIVER_LAB_STRUCTURE_MISSING'];
  const failures = [];
  for (const [key, minimum] of Object.entries({ facades: 100, landmarks: 3, bridges: 3, signs: 20, worldSpanM: 10000 })) {
    if (!Number.isFinite(structure[key]) || structure[key] < minimum) failures.push(key === 'worldSpanM' ? 'SKYRIVER_LAB_WORLD_FOOTPRINT' : `SKYRIVER_LAB_${key.toUpperCase()}_FLOOR`);
  }
  return failures;
}

function assertLab(observation, options) {
  const failures = labFailures(observation, options);
  if (failures.length) {
    const error = new Error(failures.join(', '));
    error.name = 'SkyriverLabGuardError'; error.gates = failures;
    throw error;
  }
  return observation;
}

// This reconstructs the prior stated performance requirement. The old tools had no assertions.
function oldPerformancePredicate(observation) {
  return Number.isFinite(observation.calls) && observation.calls <= 32 && Number.isFinite(observation.fps) && observation.fps >= 55;
}
module.exports = { LIMITS, structureFailures, labFailures, assertLab, oldPerformancePredicate };
