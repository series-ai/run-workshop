// @lab-runtime labGuards.test.ts#detects real uploaded city state mutations after updates
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { SKYRIVER_CITY_SHADER_SOURCE } from '../src/render/city';
import deleted from './fixtures/open-city-facade-deletion.json';
import { restoreHistoricalFarFacade } from './support/openCityFacadePolicy';
import { withoutR49BridgeLooks } from './support/r43bTowerSeparation';
import { withoutBoxSurfaceShading } from './support/boxSurfaceShading';

// Saved at 5c5e8a30. Re-recorded at 376d3c97 (the restored text keeps the later accepted commits; see evidence/t10a/diffs/PIN-*.diff). Superseded: 9954721a....
// Re-recorded at t12a (T12a street light, not yet committed): the street light text of the tower shader changed. Superseded: 36f7a8f1....
// Re-recorded at T12g (street glow and ground tint, on c2909f26): the street albedo, the deck side text and the shared
// volume density text (the smog height rule) of the tower shader changed outside the approved blocks. Superseded: 9a1efd6b....
// Re-recorded at t12i (urban deck top: neutral street tint; no material chroma, family gain or material gain on the deck top; no chroma rotation). Superseded towerFragment: 23c3bfef93....
// t12j: puddle mask reads the world position. Superseded towerFragment: 199a8c2080500d9bea885b03642d65c558c9401a3a2c65090709ddea6e3bc9d3.
// t15a and t15e: lamp pools, wall wash, near walls. Superseded towerFragment: 69dd981cf4451b1e3cad13606ffab6b904f5f8c3016733af12837de91a7c2fd6.
const historicalFragmentSha256 = '3f47ebc264a59dec254b65010344ac6896f991dda59bb3d3f08a9a1b5e443f3d';
const hash = (source: string) => createHash('sha256').update(source).digest('hex');
const commonStart = '  vec3 viewDir = normalize( cameraPosition - vWorldPos );\n\n'
  + '  // Both cell dimensions must resolve before pane and room detail appears.\n';

describe('open city facade deletion receipt', () => {
  // @lab-companion labGuards.test.ts#detects real uploaded city state mutations after updates
  it('restores exactly the approved branch for the historical shader guards', () => {
    const source = SKYRIVER_CITY_SHADER_SOURCE.towerFragment;
    expect(source.length, 'LAB-OPEN-CITY-COMMON-SHADER-SOURCE-POPULATION').toBeGreaterThanOrEqual(10000);
    expect(deleted.towerFragment.length, 'LAB-OPEN-CITY-DELETED-BRANCH-POPULATION').toBeGreaterThanOrEqual(4000);
    const restored = restoreHistoricalFarFacade(withoutR49BridgeLooks(source, 'towerFragment'), 'towerFragment');
    expect(hash(restored)).toBe(historicalFragmentSha256);
    expect(restored.split(deleted.towerFragment)).toHaveLength(2);
    expect(source).not.toContain('if ( vLayer > 0.5 )');
  });

  // @lab-companion labGuards.test.ts#detects real uploaded city state mutations after updates
  it('preserves unapproved common shader edits for the historical hash rejection', () => {
    const source = SKYRIVER_CITY_SHADER_SOURCE.towerFragment;
    const controls = [
      ['float detail = smoothstep( 1.1, 4.5, cellPixels );', 'float detail = smoothstep( 1.2, 4.5, cellPixels );'],
      ['float interiorDepthMix = interiorDepthWeight( viewDepth, uInteriorFade );', 'float interiorDepthMix = 1.0;'],
      ['float crownTaper = windowDensityTaper(', 'float crownTaper = 0.0 * windowDensityTaper('],
    ] as const;
    expect(controls.length, 'LAB-OPEN-CITY-COMMON-MUTATION-POPULATION').toBeGreaterThanOrEqual(3);
    for (const [from, to] of controls) {
      expect(source.split(from)).toHaveLength(2);
      const changed = source.replace(from, to);
      const restored = restoreHistoricalFarFacade(changed, 'towerFragment');
      expect(restored).toContain(to);
      expect(hash(restored)).not.toBe(historicalFragmentSha256);
    }
  });

  // @lab-companion labGuards.test.ts#detects real uploaded city state mutations after updates
  it('rejects a restored static layer branch and a changed or duplicate seam', () => {
    const source = withoutBoxSurfaceShading(SKYRIVER_CITY_SHADER_SOURCE.towerFragment, 'towerFragment');
    expect(source.length, 'LAB-OPEN-CITY-SEAM-SOURCE-POPULATION').toBeGreaterThanOrEqual(10000);
    const restored = restoreHistoricalFarFacade(withoutR49BridgeLooks(source, 'towerFragment'), 'towerFragment');
    expect(() => restoreHistoricalFarFacade(restored, 'towerFragment')).toThrow('OPEN_CITY_FACADE_STATIC_LAYER_BRANCH_PRESENT');
    expect(() => restoreHistoricalFarFacade(source.replace(commonStart, ''), 'towerFragment')).toThrow('OPEN_CITY_FACADE_COMMON_SEAM_CHANGED');
    expect(() => restoreHistoricalFarFacade(source.replace(commonStart, commonStart + commonStart), 'towerFragment')).toThrow('OPEN_CITY_FACADE_COMMON_SEAM_CHANGED');
  });

  // @lab-companion labGuards.test.ts#detects real uploaded city state mutations after updates
  it('leaves all other shader sources unchanged', () => {
    let checked = 0;
    for (const [key, source] of Object.entries(SKYRIVER_CITY_SHADER_SOURCE)) {
      if (key === 'towerFragment') continue;
      expect(restoreHistoricalFarFacade(source, key)).toBe(source);
      checked += 1;
    }
    expect(checked, 'LAB-OPEN-CITY-UNCHANGED-SHADER-POPULATION').toBeGreaterThanOrEqual(10);
  });
});
