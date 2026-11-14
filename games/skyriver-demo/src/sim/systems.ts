/** Construct the world configuration from the seeded route and the authoritative solid set. */
import { deriveCitySolids, skyriverSolidQueryFor } from '../world/solids';
import type { SkyriverSolidQuery } from '../world/solidQuery';
import { checkSpawnStart, type SkyriverSpawn } from '../world/spawnParam';
import {
  deriveFlightPath,
  skyriverTourCruiseMps,
  startModeToMode,
  type SkyriverSimConfig,
  type SkyriverStartMode,
} from './systemsCore';
import { createTrafficForecast } from '../world/trafficForecast';
import { PlayerEvasionCoordinator } from './playerEvasion';

export * from './systemsCore';

/**
 * One authority per session: `boxes` is the full component set and `solids` is the index built over
 * that same frozen array, so the simulation, the renderer's uploads and the camera sweep cannot be
 * looking at different cities.
 */
export function createSkyriverSimConfig(
  seed: number,
  startMode: SkyriverStartMode,
  spawn?: SkyriverSpawn,
): SkyriverSimConfig {
  const boxes = deriveCitySolids(seed).components;
  const solids = skyriverSolidQueryFor(boxes);
  if (spawn !== undefined) assertSpawnStart(spawn, startMode, solids);
  return Object.freeze({
    trafficForecast: createTrafficForecast(seed),
    evasionCoordinator: new PlayerEvasionCoordinator(),
    evasionPrediction: new Float64Array(139 * 3),
    seed,
    startMode: startModeToMode(startMode),
    boxes,
    solids,
    cruiseMps: skyriverTourCruiseMps(deriveFlightPath(seed)),
    ...(spawn === undefined ? {} : { spawn }),
  });
}

/**
 * A spawn is valid only in free flight, inside the flyable volume, and outside every solid. The solid
 * test uses the same query the simulation collides with. A point on a surface counts as inside.
 */
function assertSpawnStart(spawn: SkyriverSpawn, startMode: SkyriverStartMode, solids: SkyriverSolidQuery): void {
  checkSpawnStart(spawn, startMode);
  const gap = solids.gap(spawn.x, spawn.y, spawn.z);
  if (gap <= 0) {
    throw new Error(`SKYRIVER_SPAWN_INSIDE_SOLID: x=${spawn.x} y=${spawn.y} z=${spawn.z} gap=${gap} m`);
  }
}
