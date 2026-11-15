import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { SKYRIVER_CITY_SHADER_SOURCE } from '../src/render/city';
import deltas from './fixtures/city-life-shader-deltas.json';
import { withoutCityLife } from './support/cityLifeShaderHistory';

const hash = (source: string) => createHash('sha256').update(source).digest('hex');
// Saved at 23881cef. Re-recorded at 376d3c97 (the restored text keeps the later accepted commits; see evidence/t10a/diffs/PIN-*.diff). Superseded: towerFragment 8ee41081..., trimVertex 82915e56..., trimFragment 9a701b0f....
const baseline = {
  towerFragment: '26c132ad51923fd3ee4d927180c17cb1b52adef89bb504ea617e842dbd215066',
  trimVertex: '61cfae66c41425c64065f0a9f08992b371c4894578b11164f485a5fc013b24e6',
  trimFragment: '5dd6cf70a633cbf8f3aa47a6457529a004f03dd397995c9d570653a06ed2a769',
} as const;

describe('city activity historical shader restoration', () => {
  it('pins the added delta receipt and the saved pre-change source', () => {
    const receipt = readFileSync(new URL('./fixtures/city-life-shader-deltas.json', import.meta.url), 'utf8');
    // Re-recorded at 376d3c97: trimFragment row 0 gains vTerraceSurface (bb63bf8d). Superseded file hash: 646a08b9...
    expect(hash(receipt)).toBe('707d5ed0d503b14712328ca2ab5431b83c1fe34d6ca317bf89fa8ce829649592');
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
