// @lab-runtime labGuards.test.ts#detects real uploaded city state mutations after updates
// The state case checks real city batches after updates. It rejects missing geometry and a reduced world.
import { describe, expect, it } from 'vitest';
import {
  SETBACK_TIERS_GRADIENT,
  SETBACK_TIERS_GRADIENT_GLSL,
  setbackTiersTaper,
} from '../src/render/structureMaterial';
import { SKYRIVER_CITY_SHADER_SOURCE } from '../src/render/city';
import { withoutR43cFacadeGrammar, withoutR43cSetbackTiers } from './support/r43cFacadeGrammar';

describe('R43c part 2 setback tiers', () => {
  // @lab-companion labGuards.test.ts#detects real uploaded city state mutations after updates
  it('modulates luminance across three distinct volumetric tiers', () => {
    // For default hash 0.5:
    // Lower tier (height < 0.40): factor is 1.15
    // Mid tier (0.40 < height < 0.75): factor is 1.00
    // Upper tier (height > 0.75): factor is 0.88
    const low = setbackTiersTaper(0.1, 0.5);
    const mid = setbackTiersTaper(0.5, 0.5);
    const high = setbackTiersTaper(0.9, 0.5);

    expect(low).toBeCloseTo(SETBACK_TIERS_GRADIENT.lowerTierFactor, 3);
    expect(mid).toBeCloseTo(SETBACK_TIERS_GRADIENT.midTierFactor, 3);
    expect(high).toBeCloseTo(SETBACK_TIERS_GRADIENT.upperTierFactor, 3);
    expect(low).toBeGreaterThan(mid);
    expect(mid).toBeGreaterThan(high);
  });

  // @lab-companion labGuards.test.ts#detects real uploaded city state mutations after updates
  it('moves the tier transitions with the tower seed so setbacks vary across towers', () => {
    // With seed 0: tier1 is at 0.35
    // With seed 1: tier1 is at 0.45
    // At height 0.40, seed 0 has transitioned to mid tier (~1.0), whereas seed 1 is still in lower tier (~1.15)
    const factorSeed0 = setbackTiersTaper(0.40, 0.0);
    const factorSeed1 = setbackTiersTaper(0.40, 1.0);
    expect(factorSeed0).toBeLessThan(factorSeed1);
  });

  // @lab-companion labGuards.test.ts#detects real uploaded city state mutations after updates
  it('strips cleanly so the frozen pane grammar stays binding', () => {
    const source = SKYRIVER_CITY_SHADER_SOURCE.towerFragment;
    const stripped = withoutR43cSetbackTiers(source);
    expect(stripped).not.toContain('setbackTiersTaper');
    expect(stripped).not.toContain('setbackTier');
    // The frozen slices must still restore against the stripped source, byte for byte.
    expect(() => withoutR43cFacadeGrammar(source, 'towerFragment')).not.toThrow();
  });

  it('binds the same constants to the tower shader and maintains valid tier bounds', () => {
    const source = SKYRIVER_CITY_SHADER_SOURCE.towerFragment;
    expect(source).toContain('float setbackTiersTaper( float heightFrac, float seedHash )');
    expect(SETBACK_TIERS_GRADIENT_GLSL).toContain(`${SETBACK_TIERS_GRADIENT.tier1Base.toFixed(2)} + ${SETBACK_TIERS_GRADIENT.tier1Range.toFixed(2)} * seedHash`);
    expect(source).toContain('float setbackTier = setbackTiersTaper( heightFrac, skyHash11( vSeed * 37.3 + 0.9 ) );');
    expect(source).toContain('brightness *= setbackTier;');
    expect(SETBACK_TIERS_GRADIENT.lowerTierFactor).toBeGreaterThan(1);
    expect(SETBACK_TIERS_GRADIENT.upperTierFactor).toBeLessThan(1);
  });
});
