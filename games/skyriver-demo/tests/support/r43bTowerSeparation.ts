import { withoutR43cFacadeGrammar, withoutR50Archetypes } from './r43cFacadeGrammar';
import windowDeltas from '../fixtures/r43b-window-shader-deltas.json';
import materialChromaDeltas from '../fixtures/r43b-material-chroma-shader-deltas.json';
import fixtureLightDeltas from '../fixtures/fixture-light-shader-deltas.json';

/** Remove only the approved far haze lines before the frozen shader checks. */
export function withoutR46bFarHaze(source: string, key: string): string {
  if (key !== 'towerFragment') return source;
  const approved = '    #ifdef USE_FOG\n'
    + '      farColor = mix( farColor, skyriverDepthBridgeColor(), step( 3.5, vLayer ) );\n'
    + '    #endif\n';
  const output = '    gl_FragColor = vec4( farColor, 1.0 );';
  if (source.split(approved).length !== 2 || source.split(approved + output).length !== 2) {
    throw new Error(`R46B_FAR_HAZE_DELTA_CHANGED:${key}`);
  }
  return source.replace(approved, '');
}

/** Remove the approved fixture and bridge blocks before the frozen shader checks. */
export function withoutR49BridgeLooks(source: string, key: string): string {
  source = withoutR50Archetypes(source, key);
  if (key === 'towerFragment' && source.includes('if ( vLayer > 0.5 )')) {
    if (source.split(fixtureLightDeltas.farCall).length !== 2) {
      throw new Error(`FIXTURE_LIGHT_FAR_DELTA_CHANGED:${key}`);
    }
    source = source.replace(fixtureLightDeltas.farCall, '');
  }
  if (key === 'towerFragment' || key === 'trimFragment') {
    for (const approved of [fixtureLightDeltas.block, fixtureLightDeltas.call]) {
      if (source.split(approved).length !== 2) {
        throw new Error(`FIXTURE_LIGHT_DELTA_CHANGED:${key}`);
      }
    }
    source = source.replace(fixtureLightDeltas.block, '').replace(fixtureLightDeltas.call, '');
  }
  if (key !== 'trimFragment') return source;
  const start = '  // R49 bridge looks: seeded per-bridge lighting language for kind 6.';
  const end = '  // R49 bridge looks end.';
  const startCount = source.split(start).length - 1;
  const endCount = source.split(end).length - 1;
  if (startCount !== 1 || endCount !== 1) {
    throw new Error(`R49_BRIDGE_LOOKS_DELTA_CHANGED:${key}`);
  }
  const from = source.indexOf(start);
  const to = source.indexOf(end) + end.length;
  const after = source[to] === '\n' ? to + 1 : to;
  return source.slice(0, from) + source.slice(after);
}

/** Remove only the frozen added material chroma slices. Keep all old shader bytes checked. */
export function withoutR43bMaterialChroma(source: string, key: string): string {
  const deltas = key === 'towerFragment' ? materialChromaDeltas.towerFragment : [];
  for (const { approved } of deltas) {
    if (source.split(approved).length !== 2) {
      throw new Error(`R43B_MATERIAL_CHROMA_DELTA_CHANGED:${key}`);
    }
  }
  for (const { approved, original } of deltas) source = source.replace(approved, original);
  return source;
}

/** Restore only the frozen R43b window changes before the R29 shader hash check. */
export function withoutR43bWindowCells(source: string, key: string): string {
  source = withoutR43cFacadeGrammar(source, key);
  source = withoutR46bFarHaze(source, key);
  const deltas = key === 'towerVertex' ? windowDeltas.towerVertex
    : key === 'towerFragment' ? windowDeltas.towerFragment : [];
  for (const { approved } of deltas) {
    if (source.split(approved).length !== 2) {
      throw new Error(`R43B_WINDOW_DELTA_CHANGED:${key}`);
    }
  }
  for (const { approved, original } of deltas) source = source.replace(approved, original);
  return source;
}
