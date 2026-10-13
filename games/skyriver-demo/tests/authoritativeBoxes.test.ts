import { describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import { createSkyriverSimConfig } from '../src/sim/systems';
import { deriveCityLayout } from '../src/sim/derive';
import { presentCityLayout } from '../src/render/presentationLayout';
import { authoritativeBlockBoxes } from './support/drawnMassOracle';

function sha256(data: unknown): string {
  return createHash('sha256').update(JSON.stringify(data)).digest('hex');
}

describe('Authoritative block box set digest equality across consumers', () => {
  it.each([424242, 0, 2147483647, 4294967295])(
    'asserts sim, oracle, and presentation layout read identical boxes for seed %s',
    (seed) => {
      const simBoxes = createSkyriverSimConfig(seed, 'autopilot').boxes;
      const oracleBoxes = authoritativeBlockBoxes(seed);
      const layout = deriveCityLayout(seed);
      const presented = presentCityLayout(layout);
      const presentedBoxes = presented.boxes;

      expect(simBoxes).toBeDefined();
      expect(oracleBoxes).toBeDefined();
      expect(presentedBoxes).toBeDefined();

      const simDigest = sha256(simBoxes);
      const oracleDigest = sha256(oracleBoxes);
      const presentedDigest = sha256(presentedBoxes);

      expect(oracleDigest).toBe(simDigest);
      expect(presentedDigest).toBe(simDigest);
      expect(simBoxes).toEqual(oracleBoxes);
      expect(simBoxes).toEqual(presentedBoxes);
    },
  );
});
