import { restoreHistoricalFarFacade } from './support/openCityFacadePolicy';
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  SKYRIVER_ATMOSPHERE,
  SKYRIVER_FOG_PARS_FRAGMENT_SOURCE,
  SKYRIVER_OUTPUT_APPLY_GLSL,
  setSkyriverFogBypass,
  skyriverFogBypassed,
  skyriverFogUniforms,
} from '../src/render/atmosphere';
import { SKYRIVER_CITY_SHADER_SOURCE } from '../src/render/city';
import { withoutD8SightlineFog } from './support/d8SightlineFog';
import { withoutR43EdgeLighting } from './support/r43EdgeLighting';
import { SkyriverVolumeFogPass } from '../src/render/volumeFog';

const approvedExit = '  // D8: opaque fog removes distant surface detail before material work.\n'
  + '  #ifdef USE_FOG\n'
  + '    if ( vFogDepth >= 18000.0 && skyriverFogBypassGate() > 0.5 ) {\n'
  + '      gl_FragColor = vec4( 0.0, 0.0, 0.0, 1.0 );\n'
  + '\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n#include <dithering_fragment>\n\n'
  + '      #include <fog_fragment>\n'
  + '      return;\n'
  + '    }\n'
  + '  #endif\n';

describe('D8 sightline fog successor', () => {
  it('pins the approved sightline start and end in metres', () => {
    expect(SKYRIVER_ATMOSPHERE.sightlineStartM).toBe(12000);
    expect(SKYRIVER_ATMOSPHERE.sightlineEndM).toBe(18000);
    expect(SKYRIVER_OUTPUT_APPLY_GLSL).toBe('\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n#include <dithering_fragment>\n');
  });

  it('removes exactly one approved exit immediately before material work', () => {
    const source = SKYRIVER_CITY_SHADER_SOURCE.towerFragment;
    expect(source.split(approvedExit)).toHaveLength(2);
    expect(source.split('void main() {\n' + approvedExit + '  vec3 viewDir = normalize( cameraPosition - vWorldPos );')).toHaveLength(2);
    const original = source.replace(approvedExit, '');
    expect(withoutD8SightlineFog(source, 'towerFragment')).toBe(original);
    expect(original).toContain('void main() {\n  vec3 viewDir = normalize( cameraPosition - vWorldPos );');
    expect(() => withoutR43EdgeLighting(restoreHistoricalFarFacade(source, 'towerFragment'), 'towerFragment')).not.toThrow();
  });

  it.each([
    ['missing exit', ''],
    ['duplicate exit', approvedExit + approvedExit],
    ['changed cutoff', approvedExit.replace('18000.0', '16000.0')],
    ['changed bypass threshold', approvedExit.replace('> 0.5', '> 0.0')],
    ['reversed bypass', approvedExit.replace('> 0.5', '< 0.5')],
    ['changed opacity', approvedExit.replace('vec4( 0.0, 0.0, 0.0, 1.0 )', 'vec4( 0.0, 0.0, 0.0, 0.0 )')],
    ['changed fog color input', approvedExit.replace('vec4( 0.0, 0.0, 0.0, 1.0 )', 'vec4( 1.0, 0.0, 0.0, 1.0 )')],
    ['missing return', approvedExit.replace('      return;\n', '')],
    ['changed return', approvedExit.replace('      return;\n', '      discard;\n')],
    ['missing fog include', approvedExit.replace('      #include <fog_fragment>\n', '')],
    ['changed output apply', approvedExit.replace('#include <colorspace_fragment>\n', '')],
    ['changed fog condition', approvedExit.replace('USE_FOG', 'USE_COLOR')],
  ])('rejects %s before the saved hash checks', (_name, changedExit) => {
    const changed = SKYRIVER_CITY_SHADER_SOURCE.towerFragment.replace(approvedExit, changedExit);
    expect(() => withoutD8SightlineFog(changed, 'towerFragment')).toThrow('D8_SIGHTLINE_FOG_DELTA_CHANGED:towerFragment');
    expect(() => withoutR43EdgeLighting(changed, 'towerFragment')).toThrow('D8_SIGHTLINE_FOG_DELTA_CHANGED:towerFragment');
  });

  it('rejects an exit moved before main', () => {
    const source = SKYRIVER_CITY_SHADER_SOURCE.towerFragment.replace(approvedExit, '');
    expect(() => withoutD8SightlineFog(approvedExit + source, 'towerFragment')).toThrow('D8_SIGHTLINE_FOG_DELTA_CHANGED:towerFragment');
  });

  it('rejects an exit moved after material work starts', () => {
    const source = SKYRIVER_CITY_SHADER_SOURCE.towerFragment.replace(approvedExit, '');
    const changed = source.replace('  // Both cell dimensions must resolve before pane and room detail appears.\n', approvedExit + '  // Both cell dimensions must resolve before pane and room detail appears.\n');
    expect(() => withoutD8SightlineFog(changed, 'towerFragment')).toThrow('D8_SIGHTLINE_FOG_DELTA_CHANGED:towerFragment');
  });

  it('keeps all bytes outside the approved exit', () => {
    const source = SKYRIVER_CITY_SHADER_SOURCE.towerFragment;
    const changed = source.replace('float detail =', 'float unapprovedDetail =');
    expect(withoutD8SightlineFog(changed, 'towerFragment')).toBe(changed.replace(approvedExit, ''));
    expect(withoutD8SightlineFog(changed, 'towerFragment')).toContain('float unapprovedDetail =');
  });

  it('leaves every non-tower shader unchanged', () => {
    expect(Object.keys(SKYRIVER_CITY_SHADER_SOURCE)).toHaveLength(11);
    for (const [key, source] of Object.entries(SKYRIVER_CITY_SHADER_SOURCE)) {
      if (key === 'towerFragment') continue;
      expect(withoutD8SightlineFog(source, key)).toBe(source);
    }
  });

  it('pins native fog depth closure and its bypass gate', () => {
    expect(SKYRIVER_FOG_PARS_FRAGMENT_SOURCE).toContain('float depthClosure = smoothstep( 12000.0, 18000.0, vFogDepth );');
    expect(SKYRIVER_FOG_PARS_FRAGMENT_SOURCE).toContain('return max( clamp( 1.0 - exp( - density * vFogDepth ), 0.0, 1.0 ), depthClosure ) * skyriverFogBypassGate();');
    expect(SKYRIVER_FOG_PARS_FRAGMENT_SOURCE).toContain('float skyriverFogBypassGate() {\n    return 1.0 - clamp( uSkyFogBypass, 0.0, 1.0 );\n  }');
  });

  it('updates native volume pass state and controls the shared fog bypass', () => {
    const previous = skyriverFogBypassed();
    const pass = new SkyriverVolumeFogPass({
      camera: new THREE.PerspectiveCamera(50, 1280 / 720, 1, 60000),
      depthTexture: () => null,
      depthValid: () => false,
      beamView: () => ({ searchlightCount: 0, read: (_slot, out) => out }),
    });
    try {
      pass.setSize(1280, 720);
      expect(pass.stats().physicalSize).toEqual({ width: 1280, height: 720 });
      setSkyriverFogBypass(false);
      expect(skyriverFogBypassed()).toBe(false);
      setSkyriverFogBypass(true);
      expect(skyriverFogBypassed()).toBe(true);
      expect(skyriverFogUniforms().uSkyFogBypass!.value).toBe(1);
      setSkyriverFogBypass(false);
      expect(skyriverFogBypassed()).toBe(false);
    } finally {
      setSkyriverFogBypass(previous);
      pass.dispose();
    }
  });
});
