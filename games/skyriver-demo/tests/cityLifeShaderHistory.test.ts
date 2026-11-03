import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { SKYRIVER_CITY_SHADER_SOURCE } from '../src/render/city';
import deltas from './fixtures/city-life-shader-deltas.json';
import { withoutCityLife } from './support/cityLifeShaderHistory';

const hash = (source: string) => createHash('sha256').update(source).digest('hex');
const baseline = {
  towerFragment: '8ee41081bab7ea8444a2da3cde4aabef90d4aaad03cf734f52c16687384916de',
  trimVertex: '82915e56535c8e65f63b108ada3a3449f51658c49cd78e1cdbf056fc69959d7b',
  trimFragment: '9a701b0f0506d1c01d8858b8c1d95dd8c340e2e1947f033b4468e3f0edeba807',
} as const;

describe('city activity historical shader restoration', () => {
  it('pins the added delta receipt and the saved pre-change source', () => {
    const receipt = readFileSync(new URL('./fixtures/city-life-shader-deltas.json', import.meta.url), 'utf8');
    expect(hash(receipt)).toBe('646a08b912c6844d434a9a3a58f35b23f4de771ddda43608071e1a8358b6f311');
    expect(deltas.schema).toBe('city-life-shader-deltas/v1');
    expect(deltas.baselineCitySha256).toBe('0e4c3a318877ea4e3366382363c54bb6c51b6d094a33f715611b738678729285');
    expect(deltas.towerFragment).toHaveLength(4);
    expect(deltas.trimVertex).toHaveLength(3);
    expect(deltas.trimFragment).toHaveLength(12);
  });

  it.each(['towerFragment', 'trimVertex', 'trimFragment'] as const)('restores the actual saved %s export', key => {
    const source = SKYRIVER_CITY_SHADER_SOURCE[key];
    expect(source.length).toBeGreaterThan(key === 'trimVertex' ? 1000 : 10000);
    expect(hash(withoutCityLife(source, key))).toBe(baseline[key]);
  });

  it.each(['towerFragment', 'trimVertex', 'trimFragment'] as const)('rejects changed, missing and duplicate approved slices in %s', key => {
    const source = SKYRIVER_CITY_SHADER_SOURCE[key];
    for (const [index, row] of deltas[key].entries()) {
      expect(row.approved.length).toBeGreaterThan(40);
      expect(source.split(row.approved)).toHaveLength(2);
      const error = `CITY_LIFE_SHADER_DELTA_CHANGED:${key}:${index}`;
      expect(() => withoutCityLife(source.replace(row.approved, ''), key)).toThrow(error);
      expect(() => withoutCityLife(source.replace(row.approved, row.approved + row.approved), key)).toThrow(error);
      const changed = row.approved.replace(/\S/, '_');
      expect(changed).not.toBe(row.approved);
      expect(() => withoutCityLife(source.replace(row.approved, changed), key)).toThrow(error);
    }
  });

  it.each(['towerFragment', 'trimVertex', 'trimFragment'] as const)('preserves source changes outside approved slices in %s', key => {
    const source = SKYRIVER_CITY_SHADER_SOURCE[key];
    const original = key === 'trimVertex'
      ? '  vec3 transformed = vec3( position );'
      : '  vec3 viewDir = normalize( cameraPosition - vWorldPos );';
    const changed = key === 'trimVertex'
      ? '  vec3 transformed = vec3( position ) * 1.01;'
      : '  vec3 viewDir = normalize( cameraPosition - vWorldPos + vec3( 0.01 ) );';
    expect(source.split(original)).toHaveLength(2);
    const restored = withoutCityLife(source.replace(original, changed), key);
    expect(restored).toContain(changed);
    expect(hash(restored)).not.toBe(baseline[key]);
  });

  it('leaves every other shader source unchanged', () => {
    for (const [key, source] of Object.entries(SKYRIVER_CITY_SHADER_SOURCE)) {
      if (key !== 'towerFragment' && key !== 'trimVertex' && key !== 'trimFragment') expect(withoutCityLife(source, key)).toBe(source);
    }
  });
});
