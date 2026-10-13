// @lab-runtime labGuards.test.ts#detects real uploaded city state mutations after updates
// The state case checks real city batches after updates. It rejects missing geometry and a reduced world.
import { describe, expect, it } from 'vitest';
import { SKYRIVER_CITY_SHADER_SOURCE } from '../src/render/city';
import { podiumBaseTaper, PODIUM_BASE_GRADIENT, PODIUM_BASE_GRADIENT_GLSL } from '../src/render/structureMaterial';
import { withoutR43cFacadeGrammar, withoutR43cPodiumBase } from './support/r43cFacadeGrammar';

// R43c part 2: podium and base treatment — the lower floors get an active, brightly lit
// base/podium module. The TS function is the contract; the GLSL mirror is generated from the same constants.
describe('R43c part 2 podium and base treatment', () => {
  it('boosts lighting at the street-level base and decays monotonically to unity at the shaft', () => {
    for (const seedHash of [0, 0.13, 0.4, 0.77, 1]) {
      const rows = Array.from({ length: 64 }, (_, i) => podiumBaseTaper(i / 63, seedHash));
      expect(rows[0]).toBeCloseTo(PODIUM_BASE_GRADIENT.podiumBoostFloor, 6);
      for (let i = 1; i < rows.length; i += 1) expect(rows[i]!).toBeLessThanOrEqual(rows[i - 1]!);
      const last = rows[rows.length - 1]!;
      expect(last).toBe(1);
    }
    expect(podiumBaseTaper(0, 0)).toBeCloseTo(PODIUM_BASE_GRADIENT.podiumBoostFloor, 6);
    expect(podiumBaseTaper(0.25, 0)).toBe(1);
    expect(podiumBaseTaper(0.25, 1)).toBe(1);
  });

  // @lab-companion labGuards.test.ts#detects real uploaded city state mutations after updates
  it('moves the podium transition height with the tower seed so neighbours differ', () => {
    const podiumAt = (seedHash: number): number => {
      for (let i = 0; i <= 1000; i += 1) {
        const h = i / 1000;
        if (podiumBaseTaper(h, seedHash) <= 1.0) return h;
      }
      return 1;
    };
    const maxH0 = PODIUM_BASE_GRADIENT.podiumStartMin + PODIUM_BASE_GRADIENT.podiumFade;
    const maxH1 = PODIUM_BASE_GRADIENT.podiumStartMin + PODIUM_BASE_GRADIENT.podiumStartRange + PODIUM_BASE_GRADIENT.podiumFade;
    expect(Math.abs(podiumAt(0) - maxH0)).toBeLessThan(0.002);
    expect(Math.abs(podiumAt(1) - maxH1)).toBeLessThan(0.002);
    expect(podiumAt(1)).toBeGreaterThan(podiumAt(0));
  });

  // @lab-companion labGuards.test.ts#detects real uploaded city state mutations after updates
  it('strips cleanly so the frozen pane grammar stays binding', () => {
    const source = SKYRIVER_CITY_SHADER_SOURCE.towerFragment;
    const stripped = withoutR43cPodiumBase(source);
    expect(stripped).not.toContain('podiumBaseTaper');
    expect(stripped).not.toContain('podiumTaper');
    // The frozen slices must still restore against the stripped source, byte for byte.
    expect(() => withoutR43cFacadeGrammar(source, 'towerFragment')).not.toThrow();
  });

  it('binds the same constants to the tower shader and maintains valid boost bounds', () => {
    const source = SKYRIVER_CITY_SHADER_SOURCE.towerFragment;
    expect(source).toContain('float podiumBaseTaper( float heightFrac, float seedHash )');
    expect(PODIUM_BASE_GRADIENT_GLSL).toContain(`${PODIUM_BASE_GRADIENT.podiumStartMin} + ${PODIUM_BASE_GRADIENT.podiumStartRange} * seedHash`);
    expect(source).toContain('float podiumTaper = podiumBaseTaper( heightFrac, skyHash11( vSeed * 19.3 + 0.7 ) );');
    expect(source).toContain('lit = min( 1.0, lit * podiumTaper );');
    expect(source).toContain('brightness *= podiumTaper;');
    expect(PODIUM_BASE_GRADIENT.podiumBoostFloor).toBeGreaterThan(1);
    expect(PODIUM_BASE_GRADIENT.podiumBoostFloor).toBeLessThanOrEqual(2);
  });
});
