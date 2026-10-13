// @lab-runtime labGuards.test.ts#detects real uploaded city state mutations after updates
// The state case checks real city batches after updates. It rejects missing geometry and a reduced world.
import { describe, expect, it } from 'vitest';
import { SKYRIVER_CITY_SHADER_SOURCE } from '../src/render/city';
import { windowDensityTaper, WINDOW_DENSITY_GRADIENT, WINDOW_DENSITY_GRADIENT_GLSL } from '../src/render/structureMaterial';
import { withoutR43cDensityGradient, withoutR43cFacadeGrammar } from './support/r43cFacadeGrammar';

// R43c part 2: real buildings are not equally lit to the roof. Each facade face thins and dims
// its lit floors toward a seeded crown height, so two neighbours end their lit runs at different
// heights. The TS function is the contract; the GLSL mirror is generated from the same constants.
describe('R43c part 2 vertical density gradient', () => {
  it('keeps every facade fully lit at its base and dims monotonically to the crown', () => {
    for (const seedHash of [0, 0.13, 0.4, 0.77, 1]) {
      const rows = Array.from({ length: 64 }, (_, i) => windowDensityTaper(i / 63, seedHash));
      expect(rows[0]).toBe(1);
      for (let i = 1; i < rows.length; i += 1) expect(rows[i]!).toBeLessThanOrEqual(rows[i - 1]!);
      const last = rows[rows.length - 1]!;
      expect(last).toBeGreaterThanOrEqual(WINDOW_DENSITY_GRADIENT.crownDimFloor);
      expect(last).toBeLessThan(1);
    }
    expect(windowDensityTaper(1, 0)).toBeCloseTo(WINDOW_DENSITY_GRADIENT.crownDimFloor, 6);
    expect(windowDensityTaper(1, 0)).toBeLessThan(windowDensityTaper(1, 1));
  });

  // @lab-companion labGuards.test.ts#detects real uploaded city state mutations after updates
  it('moves the crown height with the tower seed so neighbours differ', () => {
    const crownAt = (seedHash: number): number => {
      for (let i = 0; i <= 1000; i += 1) {
        const h = i / 1000;
        if (windowDensityTaper(h, seedHash) < 1) return h;
      }
      return 1;
    };
    expect(Math.abs(crownAt(0) - WINDOW_DENSITY_GRADIENT.crownStartMin)).toBeLessThan(0.002);
    expect(Math.abs(crownAt(1) - (WINDOW_DENSITY_GRADIENT.crownStartMin + WINDOW_DENSITY_GRADIENT.crownStartRange))).toBeLessThan(0.002);
    expect(crownAt(1)).toBeGreaterThan(crownAt(0));
  });

  // @lab-companion labGuards.test.ts#detects real uploaded city state mutations after updates
  it('strips cleanly so the frozen pane grammar stays binding', () => {
    const source = SKYRIVER_CITY_SHADER_SOURCE.towerFragment;
    const stripped = withoutR43cDensityGradient(source);
    expect(stripped).not.toContain('windowDensityTaper');
    expect(stripped).not.toContain('crownTaper');
    // The frozen slices must still restore against the stripped source, byte for byte.
    expect(() => withoutR43cFacadeGrammar(source, 'towerFragment')).not.toThrow();
  });

  it('binds the same constants to the tower shader and never widens the dim floor', () => {
    const source = SKYRIVER_CITY_SHADER_SOURCE.towerFragment;
    expect(source).toContain('float windowDensityTaper( float heightFrac, float seedHash )');
    expect(WINDOW_DENSITY_GRADIENT_GLSL).toContain(`${WINDOW_DENSITY_GRADIENT.crownStartMin} + ${WINDOW_DENSITY_GRADIENT.crownStartRange} * seedHash`);
    expect(source).toContain('float crownTaper = windowDensityTaper( heightFrac, skyHash11( vSeed * 13.7 + 0.5 ) );');
    expect(source).toContain('lit *= step( skyHash11( paneHash * 3.7 + 11.0 ), crownTaper );');
    expect(source).toContain('brightness *= crownTaper;');
    // The gradient may only dim: it must never raise a pane above its ungraded brightness.
    expect(WINDOW_DENSITY_GRADIENT.crownDimFloor).toBeGreaterThan(0);
    expect(WINDOW_DENSITY_GRADIENT.crownDimFloor).toBeLessThanOrEqual(1);
  });
});
