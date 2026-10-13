/** Construct the world configuration from pure flight functions and cleared blocks. */
import { deriveBlockBoxes } from './derive';
import { deriveFlightPath, startModeToMode, type SkyriverStartMode, type SkyriverSimConfig } from './systemsCore';

export * from './systemsCore';

export function createSkyriverSimConfig(seed: number, startMode: SkyriverStartMode): SkyriverSimConfig {
  const path = deriveFlightPath(seed);
  return Object.freeze({
    seed,
    startMode: startModeToMode(startMode),
    path,
    boxes: deriveBlockBoxes(seed),
  });
}
