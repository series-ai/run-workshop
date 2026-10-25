import { CROWN_VOCABULARY_GRADIENT_GLSL, FINS_PILASTERS_GRADIENT_GLSL, PODIUM_BASE_GRADIENT_GLSL, SETBACK_TIERS_GRADIENT_GLSL, SHAFT_TAPER_GRADIENT_GLSL, SKY_TERRACE_GRADIENT_GLSL, WINDOW_DENSITY_GRADIENT_GLSL } from '../../src/render/structureMaterial';
import deltas from '../fixtures/r43c-pane-shader-deltas.json';





/**
 * R43c part 2 adds the fins and pilasters to the tower fragment shader. It is purely
 * additive, so historical pane checks strip it first and then see the approved source unchanged.
 */
const FINS_PILASTERS_ADDITIONS: readonly string[] = [
  `
${FINS_PILASTERS_GRADIENT_GLSL}`,
  `
  // R43c part 2 — fins and pilasters: vertical ribs at edges and bays providing edge separation.
  float uFrac = clamp( ( vSurf.x + vFaceHalf.x ) / max( 2.0 * vFaceHalf.x, 0.001 ), 0.0, 1.0 );
  float finPilaster = finsPilastersTaper( uFrac, skyHash11( vSeed * 53.3 + 0.3 ) );
  brightness *= finPilaster;`,
];

/** Remove the R43c part 2 fins and pilasters from the tower fragment shader. */
export function withoutR43cFinsPilasters(source: string): string {
  for (const addition of FINS_PILASTERS_ADDITIONS) {
    if (source.split(addition).length !== 2) throw new Error('R43C_FINS_PILASTERS_CHANGED');
    source = source.replace(addition, '');
  }
  return source;
}

/**
 * R43c part 2 adds the crown vocabulary to the tower fragment shader. It is purely
 * additive, so historical pane checks strip it first and then see the approved source unchanged.
 */
const CROWN_VOCABULARY_ADDITIONS: readonly string[] = [
  `
${CROWN_VOCABULARY_GRADIENT_GLSL}`,
  `
  // R43c part 2 — crown vocabulary: seeded roofline signatures with penthouse, stepped cap, or lantern lighting.
  float crownVocab = crownVocabularyTaper( heightFrac, skyHash11( vSeed * 47.9 + 0.9 ) );
  brightness *= crownVocab;`,
];

/** Remove the R43c part 2 crown vocabulary from the tower fragment shader. */
export function withoutR43cCrownVocabulary(source: string): string {
  for (const addition of CROWN_VOCABULARY_ADDITIONS) {
    if (source.split(addition).length !== 2) throw new Error('R43C_CROWN_VOCABULARY_CHANGED');
    source = source.replace(addition, '');
  }
  return source;
}

/**
 * R43c part 2 adds the shaft taper to the tower fragment shader. It is purely
 * additive, so historical pane checks strip it first and then see the approved source unchanged.
 */
const SHAFT_TAPER_ADDITIONS: readonly string[] = [
  `
${SHAFT_TAPER_GRADIENT_GLSL}`,
  `
  // R43c part 2 — shaft taper: a narrowing taper toward the top that gives towers visual height.
  float shaftTaper = shaftTaperFactor( heightFrac, skyHash11( vSeed * 43.1 + 0.4 ) );
  brightness *= shaftTaper;`,
];

/** Remove the R43c part 2 shaft taper from the tower fragment shader. */
export function withoutR43cShaftTaper(source: string): string {
  for (const addition of SHAFT_TAPER_ADDITIONS) {
    if (source.split(addition).length !== 2) throw new Error('R43C_SHAFT_TAPER_CHANGED');
    source = source.replace(addition, '');
  }
  return source;
}

/**
 * R43c part 2 adds the setback tiers to the tower fragment shader. It is purely
 * additive, so historical pane checks strip it first and then see the approved source unchanged.
 */
const SETBACK_TIERS_ADDITIONS: readonly string[] = [
  `
${SETBACK_TIERS_GRADIENT_GLSL}`,
  `
  // R43c part 2 — setback tiers: stepped massing breaks that give each tower distinct volumetric tiers.
  float setbackTier = setbackTiersTaper( heightFrac, skyHash11( vSeed * 37.3 + 0.9 ) );
  brightness *= setbackTier;`,
];

/** Remove the R43c part 2 setback tiers from the tower fragment shader. */
export function withoutR43cSetbackTiers(source: string): string {
  for (const addition of SETBACK_TIERS_ADDITIONS) {
    if (source.split(addition).length !== 2) throw new Error('R43C_SETBACK_TIERS_CHANGED');
    source = source.replace(addition, '');
  }
  return source;
}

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
    const r50Start = '  // R50 skyscraper architectural archetypes';
    const r50End = '  // R50 skyscraper architectural archetypes end.\n';
    while (source.includes(r50Start)) {
      const from = source.indexOf(r50Start);
      const to = source.indexOf(r50End, from) + r50End.length;
      source = source.slice(0, from) + source.slice(to);
    }
    source = withoutR43cFinsPilasters(source);
    source = withoutR43cCrownVocabulary(source);
    source = withoutR43cShaftTaper(source);
    source = withoutR43cSetbackTiers(source);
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
