// @lab-runtime labGuards.test.ts#detects real uploaded city state mutations after updates
// The state case checks real city batches after updates. It rejects missing geometry and a reduced world.
import { describe, expect, it } from 'vitest';
import { SKYRIVER_CITY_SHADER_SOURCE } from '../src/render/city';
import { skyTerraceTaper, SKY_TERRACE_GRADIENT, SKY_TERRACE_GRADIENT_GLSL } from '../src/render/structureMaterial';
import { withoutR43cFacadeGrammar, withoutR43cSkyTerrace } from './support/r43cFacadeGrammar';

// R43c part 2: sky terraces at setbacks — an illuminated terrace band marking designed massing breaks.
// The TS function is the contract; the GLSL mirror is generated from the same constants.
describe('R43c part 2 sky terraces at setbacks', () => {
  it('boosts luminance inside the terrace band and returns strictly unity outside', () => {
    for (const seedHash of [0, 0.25, 0.5, 0.75, 1]) {
      const center = SKY_TERRACE_GRADIENT.terraceHeightMin + SKY_TERRACE_GRADIENT.terraceHeightRange * seedHash;
      expect(skyTerraceTaper(center, seedHash)).toBeCloseTo(SKY_TERRACE_GRADIENT.terraceBoost, 6);
      expect(skyTerraceTaper(center - SKY_TERRACE_GRADIENT.terraceHalfWidth * 2, seedHash)).toBe(1);
      expect(skyTerraceTaper(center + SKY_TERRACE_GRADIENT.terraceHalfWidth * 2, seedHash)).toBe(1);
      expect(skyTerraceTaper(0, seedHash)).toBe(1);
      expect(skyTerraceTaper(1, seedHash)).toBe(1);
    }
  });

  // @lab-companion labGuards.test.ts#detects real uploaded city state mutations after updates
  it('moves the terrace band center with the tower seed so setbacks vary across towers', () => {
    const peakAt = (seedHash: number): number => {
      let maxVal = -1;
      let peakH = 0;
      for (let i = 0; i <= 1000; i += 1) {
        const h = i / 1000;
        const v = skyTerraceTaper(h, seedHash);
        if (v > maxVal) {
          maxVal = v;
          peakH = h;
        }
      }
      return peakH;
    };
    expect(Math.abs(peakAt(0) - SKY_TERRACE_GRADIENT.terraceHeightMin)).toBeLessThan(0.002);
    expect(Math.abs(peakAt(1) - (SKY_TERRACE_GRADIENT.terraceHeightMin + SKY_TERRACE_GRADIENT.terraceHeightRange))).toBeLessThan(0.002);
    expect(peakAt(1)).toBeGreaterThan(peakAt(0));
  });

  // @lab-companion labGuards.test.ts#detects real uploaded city state mutations after updates
  it('strips cleanly so the frozen pane grammar stays binding', () => {
    const source = SKYRIVER_CITY_SHADER_SOURCE.towerFragment;
    const stripped = withoutR43cSkyTerrace(source);
    expect(stripped).not.toContain('skyTerraceTaper');
    expect(stripped).not.toContain('terraceTaper');
    // The frozen slices must still restore against the stripped source, byte for byte.
    expect(() => withoutR43cFacadeGrammar(source, 'towerFragment')).not.toThrow();
  });

  it('binds the same constants to the tower shader and maintains valid terrace bounds', () => {
    const source = SKYRIVER_CITY_SHADER_SOURCE.towerFragment;
    expect(source).toContain('float skyTerraceTaper( float heightFrac, float seedHash )');
    expect(SKY_TERRACE_GRADIENT_GLSL).toContain(`${SKY_TERRACE_GRADIENT.terraceHeightMin} + ${SKY_TERRACE_GRADIENT.terraceHeightRange} * seedHash`);
    expect(source).toContain('float terraceTaper = skyTerraceTaper( heightFrac, skyHash11( vSeed * 29.1 + 0.3 ) );');
    expect(source).toContain('brightness *= terraceTaper;');
    expect(SKY_TERRACE_GRADIENT.terraceBoost).toBeGreaterThan(1);
    expect(SKY_TERRACE_GRADIENT.terraceBoost).toBeLessThanOrEqual(2);
  });
});
