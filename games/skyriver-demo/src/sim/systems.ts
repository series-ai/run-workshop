/** Construct the world configuration from the seeded route and the authoritative solid set. */
import { deriveCitySolids, skyriverSolidQueryFor } from '../world/solids';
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
export function createSkyriverSimConfig(seed: number, startMode: SkyriverStartMode): SkyriverSimConfig {
  const boxes = deriveCitySolids(seed).components;
  return Object.freeze({
    trafficForecast: createTrafficForecast(seed),
    evasionCoordinator: new PlayerEvasionCoordinator(),
    evasionPrediction: new Float64Array(139 * 3),
    seed,
    startMode: startModeToMode(startMode),
    boxes,
    solids: skyriverSolidQueryFor(boxes),
    cruiseMps: skyriverTourCruiseMps(deriveFlightPath(seed)),
  });
}
