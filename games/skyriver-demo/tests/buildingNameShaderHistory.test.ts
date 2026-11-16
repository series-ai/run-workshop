import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { SKYRIVER_CITY_SHADER_SOURCE } from '../src/render/city';
import { BUILDING_NAME_SHADER_DELTAS, withoutBuildingNames } from './support/buildingNameShaderHistory';
import { withoutR50Archetypes } from './support/r43cFacadeGrammar';

// Checkpoint 23881cef: exact raw shader template SHA-256 values, before the name rows.
// Re-recorded at 376d3c97. The restored text after the name rows keeps the template changes of the later accepted
// commits (80141c7a, 96d29439, b5e788cb, 0b60dc58, 1ebd9f6f, 169c0124). Evidence: evidence/t10a/diffs/name-checkpoint-residual-*.diff.
// Superseded values (23881cef state): towerVertex 12a0fcee..., towerFragment 3e8dd4de...
// Re-recorded at t12a (T12a street light, not yet committed): the street albedo, the lamp pool roll-off, the mirror
// highlight and the lamp gains changed the restored template. Superseded towerFragment: f2727463...
// Re-recorded at T12g (street glow and ground tint, on c2909f26): the street albedo uses neutral asphalt, the deck side
// faces are dark concrete, and the shared volume density text gained the smog height rule. All changed the restored
// tower template. Superseded towerFragment: f8928232....
const checkpoint = {
  towerVertex: '426713416918b51dfce3886ed5e541362bbd90d27b577b6a7838df07e7179d78',
// Re-recorded at t12i (urban deck top: neutral street tint; no material chroma, family gain or material gain on the deck top; no chroma rotation). Superseded towerFragment: ad7bc23fd4....
// t12j: puddle mask reads the world position. Superseded towerFragment: e369e4274c628655565e84e9b750de4262728eacf5ae602d885af88bed2da4bf.
// t15a and t15e: lamp pools, wall wash, near walls. Superseded towerFragment: 2e9aa4ff498e22c9b294e646d78333f49bbf37069c181c8f0a32c5f738c5d30d.
  towerFragment: '356032e41b125d7c736b22dd7789aa470ca4467d2813141f3575e6123224dcf5',
} as const;
const current = readFileSync(new URL('../src/render/city.ts', import.meta.url), 'utf8');
const keys = ['towerVertex', 'towerFragment'] as const;
function template(source: string, key: typeof keys[number]): string {
  const declaration = key === 'towerVertex' ? 'const TOWER_VERTEX = /* glsl */ `' : 'const TOWER_FRAGMENT = /* glsl */ `';
  const start = source.indexOf(declaration);
  const end = source.indexOf('\n`;', start + declaration.length);
  if (start < 0 || end < 0) throw new Error('BUILDING_NAME_SHADER_TEMPLATE_MISSING');
  return source.slice(start + declaration.length, end);
}

describe('building name shader history', () => {
  it.each(keys)('restores the exact checkpoint %s template', key => {
    expect(BUILDING_NAME_SHADER_DELTAS.towerVertex).toHaveLength(6);
    expect(BUILDING_NAME_SHADER_DELTAS.towerFragment).toHaveLength(5);
    const restored = withoutBuildingNames(template(current, key), key);
    expect(createHash('sha256').update(restored).digest('hex')).toBe(checkpoint[key]);
    expect(withoutBuildingNames(restored, key)).toBe(restored);
  });

  it.each(keys)('rejects each changed, missing or duplicated approved %s block', key => {
    const source = SKYRIVER_CITY_SHADER_SOURCE[key];
    for (const row of BUILDING_NAME_SHADER_DELTAS[key]) {
      expect(source.split(row.approved)).toHaveLength(2);
      const error = `BUILDING_NAME_SHADER_DELTA_CHANGED:${key}:${row.id}`;
      for (const replacement of ['', row.approved + row.approved, row.approved.replace(/\S/, '_')]) {
        expect(() => withoutBuildingNames(source.replace(row.approved, replacement), key)).toThrow(error);
      }
    }
  });

  it('rejects changed assignment and face gates in the flat name branch', () => {
    const source = SKYRIVER_CITY_SHADER_SOURCE.towerFragment;
    for (const [before, after] of [
      ['float nameBayInteriorMask = 1.0;', 'float nameBayInteriorMask = 0.5;'],
      ['if ( abs( vNameBay.z ) > 0.001 )', 'if ( abs( vNameBay.z ) > 0.1 )'],
      ['if ( abs( vFaceId - nameFace ) < 0.5 )', 'if ( abs( vFaceId - nameFace ) < 1.5 )'],
    ]) {
      expect(source.split(before)).toHaveLength(2);
      expect(() => withoutBuildingNames(source.replace(before, after), 'towerFragment'))
        .toThrow('BUILDING_NAME_SHADER_DELTA_CHANGED:towerFragment:pane-mask');
    }
  });

  it.each(keys)('rejects restored unused layer code in the current %s shader', key => {
    const source = SKYRIVER_CITY_SHADER_SOURCE[key];
    expect(source.length, 'real tower shader source').toBeGreaterThan(500);
    expect(source).not.toContain('aLayer');
    expect(source).not.toContain('vLayer');
    for (const extra of ['attribute float aLayer;', 'varying float vLayer;', '  vLayer = aLayer;']) {
      expect(() => withoutBuildingNames(source + '\n' + extra, key))
        .toThrow(`BUILDING_NAME_SHADER_UNUSED_LAYER_CHANGED:${key}`);
    }
  });

  it('restores both strength additions before the exact R50 inverse', () => {
    const restored = withoutBuildingNames(SKYRIVER_CITY_SHADER_SOURCE.towerFragment, 'towerFragment');
    expect(restored).toContain('S = clamp( uInteriorStrength * lod2Shell * grazingFade * vIsSide * vEmissionAllowed, 0.0, 1.0 );');
    expect(restored).not.toContain('vNameBay');
    expect(() => withoutR50Archetypes(SKYRIVER_CITY_SHADER_SOURCE.towerFragment, 'towerFragment')).not.toThrow();
  });

  it.each(keys)('preserves unrelated changes in %s', key => {
    const source = SKYRIVER_CITY_SHADER_SOURCE[key];
    const before = key === 'towerVertex' ? '  vSeed = aSeed;' : '  vec3 viewDir = normalize( cameraPosition - vWorldPos );';
    const after = before + '\n  // Keep this unrelated change.';
    expect(source.split(before)).toHaveLength(2);
    expect(withoutBuildingNames(source.replace(before, after), key)).toContain(after);
  });

  it.each(keys)('rejects extra name code in %s', key => {
    for (const extra of ['vNameBay.x', 'nameBayInteriorMask']) {
      expect(() => withoutBuildingNames(SKYRIVER_CITY_SHADER_SOURCE[key] + `\nfloat extra = ${extra};\n`, key))
        .toThrow('BUILDING_NAME_SHADER_UNAPPROVED_BLOCK');
    }
  });

  it('keeps unrelated shader exports unchanged', () => {
    expect(Object.keys(SKYRIVER_CITY_SHADER_SOURCE)).toHaveLength(11);
    for (const [key, source] of Object.entries(SKYRIVER_CITY_SHADER_SOURCE)) {
      if (key !== 'towerVertex' && key !== 'towerFragment') expect(withoutBuildingNames(source, key)).toBe(source);
    }
  });
});
