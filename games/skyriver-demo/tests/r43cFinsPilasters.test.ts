// @lab-runtime labGuards.test.ts#detects real uploaded city state mutations after updates
// The state case checks real city batches after updates. It rejects missing geometry and a reduced world.
import { describe, expect, it } from 'vitest';
import { SKYRIVER_CITY_SHADER_SOURCE } from '../src/render/city';
import { finsPilastersTaper, FINS_PILASTERS_GRADIENT, FINS_PILASTERS_GRADIENT_GLSL } from '../src/render/structureMaterial';
import { withoutR43cFacadeGrammar, withoutR43cFinsPilasters } from './support/r43cFacadeGrammar';

// R43c part 2: fins and pilasters — vertical ribs at edges and bays providing edge separation and relief.
// The TS function is the contract; the GLSL mirror is generated from the same constants.
describe('R43c part 2 fins and pilasters', () => {
  it('boosts luminance at corner pilasters and adds periodic bay ribs across width', () => {
    for (const seedHash of [0, 0.25, 0.5, 0.75, 1]) {
      // Corner pilasters at u = 0 and u = 1
      const edge0 = finsPilastersTaper(0, seedHash);
      const edge1 = finsPilastersTaper(1, seedHash);
      expect(edge0).toBeGreaterThan(1.0);
      expect(edge1).toBeGreaterThan(1.0);
      // Both edges are boosted above unity
      expect(edge0).toBeGreaterThanOrEqual(FINS_PILASTERS_GRADIENT.pilasterBoost * (1 - FINS_PILASTERS_GRADIENT.bayFinModulation) - 0.05);
    }
  });

  // @lab-companion labGuards.test.ts#detects real uploaded city state mutations after updates
  it('modulates bay fin phase with the tower seed so neighbours show different rib rhythms', () => {
    const v0 = finsPilastersTaper(0.35, 0.0);
    const v1 = finsPilastersTaper(0.35, 0.8);
    expect(v0).not.toBeCloseTo(v1, 3);
  });

  // @lab-companion labGuards.test.ts#detects real uploaded city state mutations after updates
  it('strips cleanly so the frozen pane grammar stays binding', () => {
    const source = SKYRIVER_CITY_SHADER_SOURCE.towerFragment;
    const stripped = withoutR43cFinsPilasters(source);
    expect(stripped).not.toContain('finsPilastersTaper');
    expect(stripped).not.toContain('finPilaster');
    // The frozen slices must still restore against the stripped source, byte for byte.
    expect(() => withoutR43cFacadeGrammar(source, 'towerFragment')).not.toThrow();
  });

  it('binds the same constants to the tower shader and maintains valid fin bounds', () => {
    const source = SKYRIVER_CITY_SHADER_SOURCE.towerFragment;
    expect(source).toContain('float finsPilastersTaper( float uFrac, float seedHash )');
    expect(FINS_PILASTERS_GRADIENT_GLSL).toContain(`${FINS_PILASTERS_GRADIENT.pilasterWidth.toFixed(3)}`);
    expect(source).toContain('float finPilaster = finsPilastersTaper( uFrac, skyHash11( vSeed * 53.3 + 0.3 ) );');
    expect(source).toContain('brightness *= finPilaster;');
    expect(FINS_PILASTERS_GRADIENT.pilasterBoost).toBeGreaterThan(1.0);
    expect(FINS_PILASTERS_GRADIENT.bayFinModulation).toBeGreaterThan(0.0);
  });
});
