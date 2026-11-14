/**
 * @file spawnParam.ts — the `?spawn=x,y,z,yawDeg` free-flight start pose.
 *
 * `parseSpawnParam` is the boundary for the URL value. It returns a validated pose or throws a named
 * error. It never clamps and never falls back to the default start.
 *
 * Conventions:
 *   - x, y, z are metres in the world frame.
 *   - yawDeg is degrees in [-360, 360]. 0 points along +Z. Positive yaw turns toward +X, so 90 points
 *     along +X. The craft starts level, with zero pitch.
 *   - Every value is rounded to the 1e-6 grid here. The session config stores the same grid, so the
 *     boot path and the simulation read identical numbers.
 */
import { SKYRIVER_FLIGHT_BOUNDS } from './flightBounds';

/** A validated free-flight start pose. Values sit on the 1e-6 grid. */
export interface SkyriverSpawn {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yawDeg: number;
}

/** Grid units per metre (or per degree). The session config stores the grid as integers. */
export const SKYRIVER_SPAWN_GRID_PER_UNIT = 1_000_000;

/** Largest yaw magnitude accepted, degrees. */
export const SKYRIVER_SPAWN_YAW_LIMIT_DEG = 360;

const DECIMAL_PATTERN = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/;
const FIELD_NAMES = ['x', 'y', 'z', 'yawDeg'] as const;

function fail(code: string): never {
  throw new Error(code);
}

/**
 * Checks a pose against the flyable volume and the yaw limit. Used by the URL boundary and by the
 * simulation, so a pose from session bytes gets the same check as a pose from the URL.
 *
 * Every field must be finite first. NaN fails each comparison below, so a NaN would pass the bounds
 * check without this step.
 */
export function checkSpawnPose(spawn: SkyriverSpawn): void {
  for (const name of FIELD_NAMES) {
    const value = spawn[name];
    if (!Number.isFinite(value)) fail(`SKYRIVER_SPAWN_INVALID: ${name}=${value} is not a finite number`);
    // The session bytes store the grid. A value off the grid would start the simulation at a point
    // that differs from the point in the session bytes, so it is refused, not rounded.
    if (Math.round(value * SKYRIVER_SPAWN_GRID_PER_UNIT) / SKYRIVER_SPAWN_GRID_PER_UNIT !== value) {
      fail(`SKYRIVER_SPAWN_INVALID: ${name}=${value} is not on the 1e-6 grid`);
    }
  }
  const bounds = SKYRIVER_FLIGHT_BOUNDS;
  const axes: readonly [string, number, number, number][] = [
    ['x', spawn.x, bounds.minX, bounds.maxX],
    ['y', spawn.y, bounds.minY, bounds.maxY],
    ['z', spawn.z, bounds.minZ, bounds.maxZ],
  ];
  for (const [name, value, min, max] of axes) {
    if (value < min || value > max) {
      fail(`SKYRIVER_SPAWN_INVALID: ${name}=${value} is outside the flight bounds [${min}, ${max}] m`);
    }
  }
  if (Math.abs(spawn.yawDeg) > SKYRIVER_SPAWN_YAW_LIMIT_DEG) {
    fail(`SKYRIVER_SPAWN_INVALID: yawDeg=${spawn.yawDeg} is outside [-${SKYRIVER_SPAWN_YAW_LIMIT_DEG}, ${SKYRIVER_SPAWN_YAW_LIMIT_DEG}]`);
  }
}

/**
 * A spawn needs free flight, then a valid pose. The session boundary and the simulation both call
 * this, so one rule decides both. The mode is a plain string here to keep this module free of the
 * simulation's types.
 */
export function checkSpawnStart(spawn: SkyriverSpawn, startMode: string): void {
  if (startMode !== 'freefly') fail(`SKYRIVER_SPAWN_MODE: spawn needs freefly, got ${startMode}`);
  checkSpawnPose(spawn);
}

function parseField(text: string, name: string): number {
  const trimmed = text.trim();
  if (!DECIMAL_PATTERN.test(trimmed)) {
    fail(`SKYRIVER_SPAWN_INVALID: ${name} is not a decimal number: "${text}"`);
  }
  const value = Number(trimmed);
  if (!Number.isFinite(value)) fail(`SKYRIVER_SPAWN_INVALID: ${name} is not finite: "${text}"`);
  return value;
}

/** Rounds to the grid. Zero is kept positive so one value has one byte pattern. */
function onGrid(value: number): number {
  const units = Math.round(value * SKYRIVER_SPAWN_GRID_PER_UNIT);
  return (units === 0 ? 0 : units) / SKYRIVER_SPAWN_GRID_PER_UNIT;
}

/**
 * Parses the `spawn` and `mode` URL values.
 *
 * Returns null when `spawn` is absent. Throws a named error for any other bad input:
 * `SKYRIVER_SPAWN_MODE` when the mode is not freefly, and `SKYRIVER_SPAWN_INVALID` for a wrong count,
 * a value that is not a finite decimal, or a value outside the flight bounds.
 */
export function parseSpawnParam(raw: string | null, mode: string | null): SkyriverSpawn | null {
  if (raw === null) return null;
  if (mode !== 'freefly') {
    fail(`SKYRIVER_SPAWN_MODE: ?spawn= needs ?mode=freefly, got mode=${mode ?? '(absent, autopilot)'}`);
  }
  const parts = raw.split(',');
  if (parts.length !== FIELD_NAMES.length) {
    fail(`SKYRIVER_SPAWN_INVALID: expected 4 numbers x,y,z,yawDeg, got ${parts.length}`);
  }
  const [x, y, z, yawDeg] = FIELD_NAMES.map((name, index) => parseField(parts[index]!, name)) as [number, number, number, number];
  const spawn: SkyriverSpawn = Object.freeze({ x: onGrid(x), y: onGrid(y), z: onGrid(z), yawDeg: onGrid(yawDeg) });
  checkSpawnPose(spawn);
  return spawn;
}
