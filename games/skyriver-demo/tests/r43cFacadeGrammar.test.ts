// @lab-runtime labGuards.test.ts#detects real uploaded city state mutations after updates
// The state case checks real city batches after updates. It rejects missing geometry and a reduced world.
import { describe, expect, it } from 'vitest';
import { SKYRIVER_CITY_SHADER_SOURCE } from '../src/render/city';
import { windowPaneProfile } from '../src/render/structureMaterial';
import { withoutR43cFacadeGrammar } from './support/r43cFacadeGrammar';

// Native captures check the rectangle shapes and room mapping.
describe('R43c facade grammar boundary', () => {
  it('uses all pane families within each retained material family', () => {
    for (let material = 0; material < 4; material += 1) {
      const profiles = Array.from({ length: 256 }, (_, i) => windowPaneProfile(material * 16384 + i));
      expect(new Set(profiles.map(p => p.family)).size).toBe(4);
      expect(profiles.every(p => p.family !== p.secondary)).toBe(true);
      expect(new Set(profiles.map(p => p.bandFloors))).toEqual(new Set([3, 4]));
      expect(new Set(profiles.map(p => p.corner))).toEqual(new Set([0, 1]));
    }
  });

  it('rejects a changed approved grammar before restoring historical shader guards', () => {
    const source = SKYRIVER_CITY_SHADER_SOURCE.towerFragment;
    expect(() => withoutR43cFacadeGrammar(source.replace('const float area = 0.4756;', 'const float area = 0.4755;'), 'towerFragment'))
      .toThrow('R43C_PANE_DELTA_CHANGED');
  });

  it('uses one rectangle for the glass, room origin, and physical ray scale', () => {
    const source = SKYRIVER_CITY_SHADER_SOURCE.towerFragment;
    expect(source).toContain('float sd = pane.sd;');
    expect(source).toContain('dot( d, vTangentW ) / pane.roomSize.x');
    expect(source).toContain('d.y / pane.roomSize.y');
    expect(source).toContain('traceRoom( pane.uv, ray, room, mirror, fRatio, depth01 )');
    expect(source).toContain('floor( pane.bayId / vec2( 4.0, 7.0 ) )');
  });
});
