/** Remove only the approved D8 fog exit before the saved shader checks. */
export function withoutD8SightlineFog(source: string, key: string): string {
  if (key !== 'towerFragment') return source;
  const approved = '  // D8: opaque fog removes distant surface detail before material work.\n'
    + '  #ifdef USE_FOG\n'
    + '    if ( vFogDepth >= 18000.0 && skyriverFogBypassGate() > 0.5 ) {\n'
    + '      gl_FragColor = vec4( 0.0, 0.0, 0.0, 1.0 );\n'
    + '\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n#include <dithering_fragment>\n\n'
    + '      #include <fog_fragment>\n'
    + '      return;\n'
    + '    }\n'
    + '  #endif\n';
  const main = 'void main() {\n';
  const material = '  // R15 far-city layers:';
  if (source.split(approved).length !== 2 || source.split(main).length !== 2
    || source.split(main + approved + material).length !== 2) {
    throw new Error(`D8_SIGHTLINE_FOG_DELTA_CHANGED:${key}`);
  }
  return source.replace(approved, '');
}
