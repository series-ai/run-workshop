import { withoutBuildingNames } from './support/buildingNameShaderHistory';
// @lab-runtime labGuards.test.ts#detects real uploaded city state mutations after updates
import { describe, expect, it } from 'vitest';
import { SKYRIVER_CITY_SHADER_SOURCE } from '../src/render/city';
import fixtureLightDeltas from './fixtures/fixture-light-shader-deltas.json';
import boxSurfaceDeltas from './fixtures/box-surface-shader-deltas.json';
import { withoutBoxSurfaceShading } from './support/boxSurfaceShading';
import { restoreHistoricalFarFacade } from './support/openCityFacadePolicy';
import { withoutR49BridgeLooks } from './support/r43bTowerSeparation';
import { withoutCityLife } from './support/cityLifeShaderHistory';

const keys = ['towerFragment', 'trimFragment'] as const;
const liveFixtureCall = '  color += fixtureSurfaceLight( vWorldPos, surfaceNormal );\n';
const historicalFarWithFixture = (): string => {
  const restored = restoreHistoricalFarFacade(SKYRIVER_CITY_SHADER_SOURCE.towerFragment, 'towerFragment');
  const output = '    gl_FragColor = vec4( farColor, 1.0 );\n';
  return restored.replace(output, fixtureLightDeltas.farCall + output);
};

describe('fixture surface shader byte guards', () => {
  it('observes two live surface shaders with one frozen light block and call each', () => {
    expect(keys.length, 'Live surface shader population').toBeGreaterThanOrEqual(2);
    expect(fixtureLightDeltas.block.length, 'Frozen light block byte floor').toBeGreaterThanOrEqual(1000);
    expect(fixtureLightDeltas.call.length, 'Frozen light call byte floor').toBeGreaterThanOrEqual(50);
    expect(fixtureLightDeltas.farCall.length, 'Frozen far light call byte floor').toBeGreaterThanOrEqual(50);
    expect(historicalFarWithFixture().split(fixtureLightDeltas.farCall).length).toBe(2);
    for (const key of keys) {
      const source = SKYRIVER_CITY_SHADER_SOURCE[key];
      expect(source.split(fixtureLightDeltas.block).length).toBe(2);
      expect(source.split(liveFixtureCall).length).toBe(2);
      expect(withoutBoxSurfaceShading(withoutCityLife(source, key), key).split(fixtureLightDeltas.call).length).toBe(2);
      const stripped = withoutR49BridgeLooks(source, key);
      expect(stripped.length, 'Retained surface shader byte floor').toBeGreaterThanOrEqual(1000);
      expect(stripped).not.toContain('fixtureSurfaceLight');
      expect(stripped).not.toContain('uFixtureOrigin');
    }
  });

  // @lab-companion fixtureLightShader.test.ts#observes two live surface shaders with one frozen light block and call each
  it.each(keys)('rejects changed light math in %s', key => {
    const source = SKYRIVER_CITY_SHADER_SOURCE[key];
    const changed = source.replace('uFixturePower * 0.30 * pool', 'uFixturePower * 0.60 * pool');
    expect(() => withoutR49BridgeLooks(changed, key)).toThrow('FIXTURE_LIGHT_DELTA_CHANGED');
  });

  // @lab-companion fixtureLightShader.test.ts#observes two live surface shaders with one frozen light block and call each
  it.each(keys)('rejects a missing or duplicate light block in %s', key => {
    const source = SKYRIVER_CITY_SHADER_SOURCE[key];
    const missing = source.replace(fixtureLightDeltas.block, '');
    const duplicate = source.replace(fixtureLightDeltas.block, fixtureLightDeltas.block.repeat(2));
    expect(() => withoutR49BridgeLooks(missing, key)).toThrow('FIXTURE_LIGHT_DELTA_CHANGED');
    expect(() => withoutR49BridgeLooks(duplicate, key)).toThrow('FIXTURE_LIGHT_DELTA_CHANGED');
  });

  // @lab-companion fixtureLightShader.test.ts#observes two live surface shaders with one frozen light block and call each
  it.each(keys)('rejects a changed surface normal in the light call in %s', key => {
    const source = SKYRIVER_CITY_SHADER_SOURCE[key];
    const changed = source.replace(liveFixtureCall, '  color += fixtureSurfaceLight( vWorldPos, -surfaceNormal );\n');
    expect(() => withoutR49BridgeLooks(changed, key)).toThrow('FIXTURE_LIGHT_DELTA_CHANGED');
  });

  // @lab-companion fixtureLightShader.test.ts#observes two live surface shaders with one frozen light block and call each
  it.each(keys)('rejects a missing or duplicate light call in %s', key => {
    const source = SKYRIVER_CITY_SHADER_SOURCE[key];
    const missing = source.replace(liveFixtureCall, '');
    const duplicate = source.replace(liveFixtureCall, liveFixtureCall.repeat(2));
    expect(() => withoutR49BridgeLooks(missing, key)).toThrow('FIXTURE_LIGHT_DELTA_CHANGED');
    expect(() => withoutR49BridgeLooks(duplicate, key)).toThrow('FIXTURE_LIGHT_DELTA_CHANGED');
  });

  // @lab-companion fixtureLightShader.test.ts#observes two live surface shaders with one frozen light block and call each
  it('rejects a missing far light call', () => {
    const missing = historicalFarWithFixture().replace(fixtureLightDeltas.farCall, '');
    expect(() => withoutR49BridgeLooks(missing, 'towerFragment')).toThrow('FIXTURE_LIGHT_FAR_DELTA_CHANGED');
  });

  // @lab-companion fixtureLightShader.test.ts#observes two live surface shaders with one frozen light block and call each
  it('rejects a changed far light call', () => {
    const changed = historicalFarWithFixture().replace(fixtureLightDeltas.farCall,
      '    farColor += fixtureSurfaceLight( vWorldPos, -vNormalW );\n');
    expect(() => withoutR49BridgeLooks(changed, 'towerFragment')).toThrow('FIXTURE_LIGHT_FAR_DELTA_CHANGED');
  });

  // @lab-companion fixtureLightShader.test.ts#observes two live surface shaders with one frozen light block and call each
  it('rejects a duplicate far light call', () => {
    const duplicate = historicalFarWithFixture().replace(fixtureLightDeltas.farCall, fixtureLightDeltas.farCall.repeat(2));
    expect(() => withoutR49BridgeLooks(duplicate, 'towerFragment')).toThrow('FIXTURE_LIGHT_FAR_DELTA_CHANGED');
  });
});

// These checks use the surface delta from a separate implementation worker.
describe('box surface shader delta guards', () => {
  it.each(['towerVertex', 'towerFragment', 'trimVertex', 'trimFragment'] as const)(
    'rejects modified, missing, or duplicate approved blocks in %s', key => {
      const source = withoutCityLife(withoutBuildingNames(SKYRIVER_CITY_SHADER_SOURCE[key], key), key);
      const rows = boxSurfaceDeltas.shaders[key];
      expect(rows.length).toBeGreaterThanOrEqual(2);
      const restored = withoutBoxSurfaceShading(source, key);
      expect(withoutBoxSurfaceShading(restored, key)).toBe(restored);
      for (const row of rows) {
        expect(source.split(row.approved)).toHaveLength(2);
        expect(() => withoutBoxSurfaceShading(source.replace(row.approved, row.approved.slice(0, 1) + '/* changed */' + row.approved.slice(1)), key)).toThrow();
        expect(() => withoutBoxSurfaceShading(source.replace(row.approved, ''), key)).toThrow();
        expect(() => withoutBoxSurfaceShading(source.replace(row.approved, row.approved.repeat(2)), key)).toThrow();
      }
    },
  );
});
