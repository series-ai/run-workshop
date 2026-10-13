// @lab-runtime labGuards.test.ts#detects real uploaded city state mutations after updates
// The state case checks real city batches after updates. It rejects missing geometry and a reduced world.
import { describe, expect, it } from 'vitest';
import { SKYRIVER_CITY_SHADER_SOURCE } from '../src/render/city';
import { shaftTaperFactor, SHAFT_TAPER_GRADIENT, SHAFT_TAPER_GRADIENT_GLSL } from '../src/render/structureMaterial';
import { withoutR43cFacadeGrammar, withoutR43cShaftTaper } from './support/r43cFacadeGrammar';

// R43c part 2: shaft taper — a narrowing taper toward the top that gives towers visual height.
// The TS function is the contract; the GLSL mirror is generated from the same constants.
describe('R43c part 2 shaft taper', () => {
  it('tapers luminance smoothly toward the top and remains unity below the taper start', () => {
    for (const seedHash of [0, 0.25, 0.5, 0.75, 1]) {
      const start = SHAFT_TAPER_GRADIENT.taperStartMin + SHAFT_TAPER_GRADIENT.taperStartRange * seedHash;
      expect(shaftTaperFactor(0, seedHash)).toBe(1);
      expect(shaftTaperFactor(start * 0.5, seedHash)).toBe(1);
      expect(shaftTaperFactor(start, seedHash)).toBe(1);
      expect(shaftTaperFactor(1.0, seedHash)).toBeCloseTo(SHAFT_TAPER_GRADIENT.taperFloor, 6);
      // Monotone descent above start
      let prev = 1.0;
      for (let i = 1; i <= 20; i += 1) {
        const h = start + (1.0 - start) * (i / 20);
        const val = shaftTaperFactor(h, seedHash);
        expect(val).toBeLessThanOrEqual(prev);
        prev = val;
      }
    }
  });

  // @lab-companion labGuards.test.ts#detects real uploaded city state mutations after updates
  it('moves the taper start height with the tower seed so neighbours differ', () => {
    const taperAt = (seedHash: number): number => {
      for (let i = 0; i <= 1000; i += 1) {
        const h = i / 1000;
        if (shaftTaperFactor(h, seedHash) < 0.999) return h;
      }
      return 1;
    };
    expect(taperAt(1)).toBeGreaterThan(taperAt(0));
    expect(Math.abs(taperAt(0) - SHAFT_TAPER_GRADIENT.taperStartMin)).toBeLessThan(0.04);
  });

  // @lab-companion labGuards.test.ts#detects real uploaded city state mutations after updates
  it('strips cleanly so the frozen pane grammar stays binding', () => {
    const source = SKYRIVER_CITY_SHADER_SOURCE.towerFragment;
    const stripped = withoutR43cShaftTaper(source);
    expect(stripped).not.toContain('shaftTaperFactor');
    expect(stripped).not.toContain('shaftTaper');
    // The frozen slices must still restore against the stripped source, byte for byte.
    expect(() => withoutR43cFacadeGrammar(source, 'towerFragment')).not.toThrow();
  });

  it('binds the same constants to the tower shader and maintains valid taper bounds', () => {
    const source = SKYRIVER_CITY_SHADER_SOURCE.towerFragment;
    expect(source).toContain('float shaftTaperFactor( float heightFrac, float seedHash )');
    expect(SHAFT_TAPER_GRADIENT_GLSL).toContain(`${SHAFT_TAPER_GRADIENT.taperStartMin} + ${SHAFT_TAPER_GRADIENT.taperStartRange} * seedHash`);
    expect(source).toContain('float shaftTaper = shaftTaperFactor( heightFrac, skyHash11( vSeed * 43.1 + 0.4 ) );');
    expect(source).toContain('brightness *= shaftTaper;');
    expect(SHAFT_TAPER_GRADIENT.taperFloor).toBeGreaterThan(0.5);
    expect(SHAFT_TAPER_GRADIENT.taperFloor).toBeLessThan(1.0);
  });
});
