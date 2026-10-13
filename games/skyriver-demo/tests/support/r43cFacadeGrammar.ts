import { PODIUM_BASE_GRADIENT_GLSL, SKY_TERRACE_GRADIENT_GLSL, WINDOW_DENSITY_GRADIENT_GLSL } from '../../src/render/structureMaterial';
import deltas from '../fixtures/r43c-pane-shader-deltas.json';

/**
 * R43c part 2 adds the sky terraces at setbacks to the tower fragment shader. It is purely
 * additive, so historical pane checks strip it first and then see the approved source unchanged.
 */
const SKY_TERRACE_ADDITIONS: readonly string[] = [
  `
${SKY_TERRACE_GRADIENT_GLSL}`,
  `
  // R43c part 2 — sky terraces at setbacks: an illuminated band marking designed massing breaks.
  float terraceTaper = skyTerraceTaper( heightFrac, skyHash11( vSeed * 29.1 + 0.3 ) );
  brightness *= terraceTaper;`,
];

/** Remove the R43c part 2 sky terraces at setbacks from the tower fragment shader. */
export function withoutR43cSkyTerrace(source: string): string {
  for (const addition of SKY_TERRACE_ADDITIONS) {
    if (source.split(addition).length !== 2) throw new Error('R43C_SKY_TERRACE_CHANGED');
    source = source.replace(addition, '');
  }
  return source;
}

/**
 * R43c part 2 adds the podium / base treatment to the tower fragment shader. It is purely
 * additive, so historical pane checks strip it first and then see the approved source unchanged.
 */
const PODIUM_BASE_ADDITIONS: readonly string[] = [
  `
${PODIUM_BASE_GRADIENT_GLSL}`,
  `
  // R43c part 2 — podium / base treatment: lower floors form an active, brightly lit podium.
  float podiumTaper = podiumBaseTaper( heightFrac, skyHash11( vSeed * 19.3 + 0.7 ) );
  lit = min( 1.0, lit * podiumTaper );`,
  `
  brightness *= podiumTaper;`,
];

/** Remove the R43c part 2 podium / base treatment from the tower fragment shader. */
export function withoutR43cPodiumBase(source: string): string {
  for (const addition of PODIUM_BASE_ADDITIONS) {
    if (source.split(addition).length !== 2) throw new Error('R43C_PODIUM_BASE_CHANGED');
    source = source.replace(addition, '');
  }
  return source;
}

/**
 * R43c part 2 adds the vertical density gradient to the tower fragment shader. It is purely
 * additive, so historical pane checks strip it first and then see the approved source unchanged.
 * The slices are exact: if the term is edited without editing them, the strip throws.
 */
const DENSITY_GRADIENT_ADDITIONS: readonly string[] = [
  `
${WINDOW_DENSITY_GRADIENT_GLSL}`,
  `
  // R43c part 2 — vertical density gradient: real buildings are not equally lit to the roof.
  // Each face thins and dims its lit floors toward a seeded crown, so neighbours end their lit
  // runs at different heights. heightFrac is the pane height within its own facade face.
  float heightFrac = clamp( ( vSurf.y + vFaceHalf.y ) / max( 2.0 * vFaceHalf.y, 0.001 ), 0.0, 1.0 );
  float crownTaper = windowDensityTaper( heightFrac, skyHash11( vSeed * 13.7 + 0.5 ) );
  lit *= step( skyHash11( paneHash * 3.7 + 11.0 ), crownTaper );`,
  `
  brightness *= crownTaper;`,
];

/** Remove the R43c part 2 vertical density gradient from the tower fragment shader. */
export function withoutR43cDensityGradient(source: string): string {
  for (const addition of DENSITY_GRADIENT_ADDITIONS) {
    if (source.split(addition).length !== 2) throw new Error('R43C_DENSITY_GRADIENT_CHANGED');
    source = source.replace(addition, '');
  }
  return source;
}

/** Restore only the frozen pane grammar slices for historical shader checks. */
export function withoutR43cFacadeGrammar(source: string, key: string): string {
  if (key === 'towerFragment') {
    source = withoutR43cSkyTerrace(source);
    source = withoutR43cPodiumBase(source);
    source = withoutR43cDensityGradient(source);
  }
  const rows = key === 'towerVertex' ? deltas.towerVertex
    : key === 'towerFragment' ? deltas.towerFragment : [];
  for (const { approved } of rows) {
    if (source.split(approved).length !== 2) throw new Error(`R43C_PANE_DELTA_CHANGED:${key}`);
  }
  for (const { approved, original } of rows) source = source.replace(approved, original);
  return source;
}
