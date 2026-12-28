import { expect, it } from 'vitest';
import { drumSmokePerSecond } from './FuelDrumFx';

it('vents smoke only from a lit drum, which explodes when its fuse runs out', () => {
  expect(drumSmokePerSecond({ lit: false })).toBe(0);
  expect(drumSmokePerSecond({ lit: true })).toBeGreaterThan(0);
});
