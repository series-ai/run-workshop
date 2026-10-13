/** Shared flight bounds and simulation rate. */
export const SKYRIVER_TICK_RATE = 30;

/** The flyable volume. Free flight clamps to it; the autopilot path is generated inside it. */
export const CHASM_BOUNDS = Object.freeze({
  minX: -364,
  maxX: 364,
  minY: 122,
  maxY: 2000,
  minZ: -400,
  maxZ: 400,
});

/** Supported session start modes. */
export const SKYRIVER_START_MODES = Object.freeze(['autopilot', 'freefly'] as const);
