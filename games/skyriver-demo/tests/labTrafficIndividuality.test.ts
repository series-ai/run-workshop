import { describe, expect, it } from 'vitest';
import { createSkyriverTraffic, TRAFFIC_QUALITY_TIERS } from '../src/render/traffic';
import { trafficIndividuality } from '../src/render/trafficAppearance';
import { TRAFFIC_WEB_SOURCE_COUNT } from '../src/render/trafficWebs';
import { assertIndividualityDistribution, observeTrafficIndividuality } from './support/trafficIndividuality';

describe('lab traffic individuality mutations', () => {
  it('rejects collapsed native identities while real submitted cars remain present', () => {
    const traffic = createSkyriverTraffic({ seed: 424242,
      quality: { ...TRAFFIC_QUALITY_TIERS.high, carCount: 64, thrusterBudget: 64 },
      maxCarCount: 64, maxThrusterBudget: 64, maxImpostors: 128,
      impostorPlacement: 'city', cityWebCount: TRAFFIC_WEB_SOURCE_COUNT });
    const classify = (appearance: number, seed: number) => ({ special: trafficIndividuality(appearance, seed).special > 0 });
    try {
      const healthy = observeTrafficIndividuality(traffic, classify);
      expect(healthy.fixedScale.ids.size, 'LAB-IDENTITY-FIXED-SCALE-POPULATION: submitted fixed-size world cars').toBeGreaterThanOrEqual(64);
      expect(healthy.fixedScale.packedAppearances.size, 'LAB-IDENTITY-FIXED-SCALE: one submitted profile and scale').toBe(1);
      for (const population of Object.values(healthy)) {
        expect(population.ids.size, 'LAB-IDENTITY-POPULATION: healthy distinct submitted cars').toBeGreaterThanOrEqual(64);
        expect(population.hueFamilies.size, 'LAB-IDENTITY-HUE-FAMILIES: healthy native paint').toBeGreaterThanOrEqual(6);
        expect(population.signatures.size, 'LAB-IDENTITY-SIGNATURES: healthy native identities').toBeGreaterThanOrEqual(32);
        expect(population.paintSignatures.size, 'LAB-IDENTITY-PAINT-SIGNATURES: healthy native paint').toBeGreaterThanOrEqual(32);
        expect(population.specialCount, 'LAB-IDENTITY-RARE-POPULATION: healthy rare cars').toBeGreaterThanOrEqual(1);
        expect(population.specialCount / population.ids.size, 'LAB-IDENTITY-RARE-SHARE: healthy bounded rare share').toBeLessThanOrEqual(0.15);
        assertIndividualityDistribution(population);
      }
      const collapsed = observeTrafficIndividuality(traffic, classify, true);
      for (const population of Object.values(collapsed)) {
        expect(population.ids.size, 'LAB-IDENTITY-MUTATION-POPULATION: submitted cars remain present').toBeGreaterThanOrEqual(64);
        expect(population.signatures.size, 'LAB-IDENTITY-MUTATION-APPLIED: native identities collapse').toBe(1);
        expect(population.paintSignatures.size, 'LAB-IDENTITY-MUTATION-PAINT: native paint collapses').toBe(1);
        expect(population.rows.filter(row => row.hullAppearance === row.twinAppearance && row.hullSeed === row.twinSeed).length,
          'LAB-IDENTITY-MUTATION-RELATION: hull and twin still agree').toBeGreaterThanOrEqual(64);
        expect(() => assertIndividualityDistribution(population), 'LAB-IDENTITY-MUTATION-RED').toThrow('LAB-IDENTITY-DISTRIBUTION');
      }
      const restored = observeTrafficIndividuality(traffic, classify);
      for (const population of Object.values(restored)) assertIndividualityDistribution(population);
      expect(restored.cpu.rows, 'LAB-IDENTITY-RESTORE: exact CPU submitted identities and paint').toEqual(healthy.cpu.rows);
      expect(restored.independent.rows, 'LAB-IDENTITY-RESTORE: exact independent submitted identities and paint').toEqual(healthy.independent.rows);
      expect(restored.fixedScale.rows, 'LAB-IDENTITY-RESTORE: exact fixed-size submitted identities and paint').toEqual(healthy.fixedScale.rows);
      console.log(`LAB IDENTITY MUTATION: cpu=${healthy.cpu.ids.size} independent=${healthy.independent.ids.size} fixedScale=${healthy.fixedScale.ids.size} healthy=GREEN injected=RED restored=GREEN`);
    } finally { traffic.dispose(); }
  }, 300000);
});
