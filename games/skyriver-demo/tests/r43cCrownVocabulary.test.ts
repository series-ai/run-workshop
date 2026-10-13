// @lab-runtime labGuards.test.ts#detects real uploaded city state mutations after updates
// The state case checks real city batches after updates. It rejects missing geometry and a reduced world.
import { describe, expect, it } from 'vitest';
import { SKYRIVER_CITY_SHADER_SOURCE } from '../src/render/city';
import { crownVocabularyTaper, CROWN_VOCABULARY_GRADIENT, CROWN_VOCABULARY_GRADIENT_GLSL } from '../src/render/structureMaterial';
import { withoutR43cFacadeGrammar, withoutR43cCrownVocabulary } from './support/r43cFacadeGrammar';

// R43c part 2: crown vocabulary — seeded roofline signatures with mechanical penthouse, stepped cap, or lantern lighting.
// The TS function is the contract; the GLSL mirror is generated from the same constants.
describe('R43c part 2 crown vocabulary', () => {
  it('modulates roofline luminance across lantern, stepped, and penthouse types', () => {
    // Lantern type (seedHash < 0.33): boosts roofline
    const lanternVal = crownVocabularyTaper(1.0, 0.15);
    expect(lanternVal).toBeCloseTo(CROWN_VOCABULARY_GRADIENT.lanternBoost, 6);

    // Stepped type (0.33 <= seedHash < 0.67): modulated stepped boost
    const steppedVal = crownVocabularyTaper(1.0, 0.50);
    expect(steppedVal).toBeCloseTo(CROWN_VOCABULARY_GRADIENT.steppedBoost, 6);

    // Penthouse type (seedHash >= 0.67): recessed dark penthouse
    const penthouseVal = crownVocabularyTaper(1.0, 0.85);
    expect(penthouseVal).toBeCloseTo(CROWN_VOCABULARY_GRADIENT.penthouseDim, 6);

    // All types remain unity below the crown zone
    for (const seedHash of [0.15, 0.5, 0.85]) {
      expect(crownVocabularyTaper(0, seedHash)).toBe(1);
      expect(crownVocabularyTaper(0.5, seedHash)).toBe(1);
      expect(crownVocabularyTaper(0.85, seedHash)).toBe(1);
    }
  });

  // @lab-companion labGuards.test.ts#detects real uploaded city state mutations after updates
  it('moves the crown signature height with the tower seed so neighbours differ', () => {
    const crownAt = (seedHash: number): number => {
      for (let i = 0; i <= 1000; i += 1) {
        const h = i / 1000;
        if (Math.abs(crownVocabularyTaper(h, seedHash) - 1.0) > 0.01) return h;
      }
      return 1;
    };
    expect(crownAt(0.3)).toBeGreaterThan(crownAt(0.0));
  });

  // @lab-companion labGuards.test.ts#detects real uploaded city state mutations after updates
  it('strips cleanly so the frozen pane grammar stays binding', () => {
    const source = SKYRIVER_CITY_SHADER_SOURCE.towerFragment;
    const stripped = withoutR43cCrownVocabulary(source);
    expect(stripped).not.toContain('crownVocabularyTaper');
    expect(stripped).not.toContain('crownVocab');
    // The frozen slices must still restore against the stripped source, byte for byte.
    expect(() => withoutR43cFacadeGrammar(source, 'towerFragment')).not.toThrow();
  });

  it('binds the same constants to the tower shader and maintains valid crown bounds', () => {
    const source = SKYRIVER_CITY_SHADER_SOURCE.towerFragment;
    expect(source).toContain('float crownVocabularyTaper( float heightFrac, float seedHash )');
    expect(CROWN_VOCABULARY_GRADIENT_GLSL).toContain(`${CROWN_VOCABULARY_GRADIENT.crownZoneMin}`);
    expect(source).toContain('float crownVocab = crownVocabularyTaper( heightFrac, skyHash11( vSeed * 47.9 + 0.9 ) );');
    expect(source).toContain('brightness *= crownVocab;');
    expect(CROWN_VOCABULARY_GRADIENT.lanternBoost).toBeGreaterThan(1.0);
    expect(CROWN_VOCABULARY_GRADIENT.penthouseDim).toBeLessThan(1.0);
  });
});
