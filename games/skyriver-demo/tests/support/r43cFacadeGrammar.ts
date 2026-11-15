import { withoutBoxSurfaceShading } from './boxSurfaceShading';
import { CROWN_VOCABULARY_GRADIENT_GLSL, FINS_PILASTERS_GRADIENT_GLSL, PODIUM_BASE_GRADIENT_GLSL, SETBACK_TIERS_GRADIENT_GLSL, SHAFT_TAPER_GRADIENT_GLSL, SKY_TERRACE_GRADIENT_GLSL, WINDOW_DENSITY_GRADIENT_GLSL } from '../../src/render/structureMaterial';
import { SKYRIVER_VOLUME_DENSITY_GLSL, SKYRIVER_VOLUMETRIC_SURFACE_GLSL } from '../../src/render/volumetricLight';
import deltas from '../fixtures/r43c-pane-shader-deltas.json';
import { withoutCityLife } from './cityLifeShaderHistory';

/**
 * Blocks replaced by accepted changes. Kept as history. The gate reads only R50_TOWER_BLOCKS.
 * Block 6: 80141c7a added two comment lines after the header (room ramps follow the fade band); 0b60dc58 added the T5b gate line.
 * Block 7: 80141c7a added the top-band factor; 96d29439 added the T5c pane-fade lines after the end marker.
 */
const R50_TOWER_BLOCKS_SUPERSEDED: readonly { readonly block: number; readonly supersededBy: string; readonly text: string }[] = [
  { block: 6, supersededBy: '80141c7a, 0b60dc58', text: `  // R50 skyscraper architectural archetypes: gradual 3-tier room LOD fade-in
  float lod2ShellDepth = smoothstep( 1.20 * uInteriorFade.y, 0.85 * uInteriorFade.x, viewDepth );
  float lod2ShellPixels = smoothstep( 1.3, 4.8, cellPixels );
  float lod2Shell = pow( lod2ShellDepth * lod2ShellPixels, 1.35 );
  S = clamp( uInteriorStrength * lod2Shell * grazingFade * vIsSide * vEmissionAllowed, 0.0, 1.0 );
  float lod1MidDepth = smoothstep( 0.82 * uInteriorFade.y, 0.72 * uInteriorFade.x, viewDepth );
  float lod1MidPixels = smoothstep( 2.2, 6.2, cellPixels );
  float lod1Mid = lod1MidDepth * lod1MidPixels;
  float lod0NearDepth = smoothstep( 1.30 * uInteriorFade.x, 0.32 * uInteriorFade.x, viewDepth );
  float lod0NearPixels = smoothstep( 3.6, 10.5, cellPixels );
  float lod0Near = lod0NearDepth * lod0NearPixels;
  fRatio = clamp( 0.45 * lod1Mid + 0.55 * lod0Near, 0.0, 1.0 );
  // R50 skyscraper architectural archetypes end.
` },
  { block: 7, supersededBy: '80141c7a, 96d29439', text: `  // R50 skyscraper architectural archetypes: far average occupancy
  averaged *= archFarOcc * 0.28;
  resolved *= 0.48;
  // R50 skyscraper architectural archetypes end.
` },
];

/**
 * Approved R50 skyscraper architectural archetype and volumetric surface lighting blocks.
 * Each block is matched with exact leading indentation and trailing newline.
 */
const R50_TOWER_BLOCKS: readonly string[] = [
  `  // R50 skyscraper architectural archetypes: 3-stage room LOD (box shell -> wall atlas + soft silhouette -> full furniture)
  float lodWallMix = smoothstep( 0.08, 0.52, fRatio );
  float lodSilhouetteMix = smoothstep( 0.18, 0.65, fRatio );
  float lodFurnitureMix = smoothstep( 0.45, 1.0, fRatio );
  vec3 midLodRoom = mix( mix( coarseWall, detailedWall, lodWallMix ), coarseRoom, 0.55 * lodSilhouetteMix );
  coarseRoom = mix( coarseWall, midLodRoom, smoothstep( 0.0, 0.45, fRatio ) );
  fRatio = lodFurnitureMix;
  // R50 skyscraper architectural archetypes end.
`,
  `// R50 skyscraper architectural archetypes: unified volumetric surface lighting
${SKYRIVER_VOLUMETRIC_SURFACE_GLSL}
${SKYRIVER_VOLUME_DENSITY_GLSL}
// R50 skyscraper architectural archetypes end.
`,
  `  // R50 skyscraper architectural archetypes: volumetric hero haze state
  float volViewRange = skyriverVolumetricRangeWeight( viewDepth );
  vec3 volHeroSpill = vec3( 0.0 );
  // R50 skyscraper architectural archetypes end.
`,
  `    // R50 skyscraper architectural archetypes: single-loop volumetric hero haze accumulation
    if ( volViewRange > 0.0 ) {
      float volArea = skyriverVolumetricAreaResponse( max( blade.w * 48.0, 1.0 ), d );
      if ( volArea > 0.0 ) {
        vec3 lightDir = normalize( nearest - vWorldPos + vec3( 0.0, 1e-5, 0.0 ) );
        float phase = skyriverSurfacePhaseHG( dot( viewDir, -lightDir ) );
        vec3 hazeCol = skyriverSurfaceHazeColor( uHeroColors[ i ], d, viewDepth );
        volHeroSpill += hazeCol * pow( volArea, 0.68 ) * ( 0.08 + 0.06 * fresnel * phase );
      }
    }
    // R50 skyscraper architectural archetypes end.
`,
  `  // R50 skyscraper architectural archetypes: volumetric hero haze and altitude density apply
  if ( volViewRange > 0.0 ) {
    float altDensityNorm = clamp( volumeDensity( vWorldPos.y ) / VOL_DENSITY_LOW, 0.0, 1.5 );
    vec3 volHeroTerm = volHeroSpill * volViewRange * ( 0.65 + 0.35 * altDensityNorm ) * contactAo;
    color += volHeroTerm;
    materialBase += volHeroTerm;
  }
  // R50 skyscraper architectural archetypes end.
`,
  `  // R50 skyscraper architectural archetypes: 5 distinct megacity styles per building
  float archStyle = floor( fract( vBuilding * 19.37 + 0.13 ) * 5.0 );
  float archDetail = smoothstep( 0.6, 2.5, cellPixels ) * vIsSide;
  float archFarOcc = 1.0;
  if ( vIsSide > 0.5 ) {
    float uSym = abs( vSurf.x ) / max( vFaceHalf.x, 1.0 );
    float archShadow = 0.0;
    if ( archStyle < 0.5 ) {
      // Archetype 0: Neo-Militarism Exoskeletal Monolith — diagonal structural X-bracing & mechanical transfer floors
      float braceWave1 = abs( fract( ( vSurf.x + vSurf.y * 0.72 ) / 72.0 ) - 0.5 ) * 72.0;
      float braceWave2 = abs( fract( ( vSurf.x - vSurf.y * 0.72 ) / 72.0 ) - 0.5 ) * 72.0;
      float braceBar = ( 1.0 - smoothstep( 1.1, 2.2, min( braceWave1, braceWave2 ) ) ) * archDetail;
      float transferFloor = step( 0.88, fract( heightFrac * 4.0 + vSeed * 3.1 ) );
      float cornerPier = smoothstep( 0.84, 0.90, uSym );
      float mullionMask = clamp( max( braceBar, max( transferFloor, cornerPier ) ), 0.0, 1.0 );
      sd = mix( sd, 1.0, mullionMask );
      glass *= 1.0 - mullionMask;
      halo *= 1.0 - mullionMask;
      lit *= 1.0 - max( transferFloor, cornerPier );
      archShadow = max( braceBar * 0.45, max( transferFloor * 0.38, cornerPier * 0.35 ) );
      archFarOcc = 0.78;
    } else if ( archStyle < 1.5 ) {
      // Archetype 1: Corporate Curtain-Wall Tower — double-height 3D-room sky-lobby atriums & recessed spandrel breaks
      float atriumPhase = abs( fract( heightFrac * 3.0 + 0.22 ) - 0.5 );
      float skyLobby = step( atriumPhase, 0.042 ) * smoothstep( 0.14, 0.88, heightFrac ) * ( 1.0 - structuralBand );
      float mechAbove = step( 0.042, atriumPhase ) * ( 1.0 - step( 0.075, atriumPhase ) ) * smoothstep( 0.14, 0.88, heightFrac );
      lit *= 1.0 - mechAbove;
      brightness *= 1.0 + skyLobby * 0.28;
      archShadow = mechAbove * 0.42 * archDetail;
      archFarOcc = 1.05;
    } else if ( archStyle < 2.5 ) {
      // Archetype 2: Brutalist Megablock Hab-Stack — recessed vertical service core shaft & clustered hab blocks
      float shaftCenter = ( skyHash11( vBuilding * 31.7 ) - 0.5 ) * 0.44;
      float shaftDist = abs( ( vSurf.x / max( vFaceHalf.x, 1.0 ) ) - shaftCenter );
      float serviceCore = 1.0 - smoothstep( 0.09, 0.13, shaftDist );
      float galleryBreak = step( 0.90, fract( floorIndex / 8.0 ) );
      float coreMask = max( serviceCore, galleryBreak );
      sd = mix( sd, 1.0, coreMask );
      glass *= 1.0 - coreMask;
      halo *= 1.0 - coreMask;
      lit *= 1.0 - coreMask;
      archShadow = max( serviceCore * 0.52, galleryBreak * 0.36 ) * archDetail;
      archFarOcc = 0.82;
    } else if ( archStyle < 3.5 ) {
      // Archetype 3: Gotham Vertical Colonnade Spire — fluted concrete pilasters & tall vertical window bays
      float bayCol = mod( floor( pane.bayId.x + vSeed * 11.0 ), 3.0 );
      float stonePier = step( 1.9, bayCol );
      float crownGallery = smoothstep( 0.82, 0.92, heightFrac ) * ( 1.0 - smoothstep( 0.94, 0.98, heightFrac ) ) * ( 1.0 - stonePier );
      sd = mix( sd, 1.0, stonePier * archDetail );
      glass *= 1.0 - stonePier * archDetail;
      halo *= 1.0 - stonePier * archDetail;
      lit *= 1.0 - stonePier;
      brightness *= 1.0 + crownGallery * 0.25;
      archShadow = stonePier * 0.38 * archDetail;
      archFarOcc = 0.76;
    } else {
      // Archetype 4: Cyberpunk Fortress / Server Citadel — sheer armored concrete sheer-bays alternating with deep recessed window stacks
      float sheerBay = step( 0.35, sin( uFrac * 15.7079 + vSeed * 12.0 ) );
      sd = mix( sd, 1.0, sheerBay );
      glass *= 1.0 - sheerBay;
      halo *= 1.0 - sheerBay;
      lit *= 1.0 - sheerBay;
      archShadow = sheerBay * 0.44 * archDetail;
      archFarOcc = 0.68;
    }
    color *= 1.0 - archShadow;
    materialBase *= 1.0 - archShadow;
    halo *= 0.18;
  }
  // R50 skyscraper architectural archetypes end.
`,
  `  // R50 skyscraper architectural archetypes: gradual 3-tier room LOD fade-in
  // The room ramps follow the fade band. Full detail holds to the fade start. The shell silhouette
  // reaches past the fade end, so rooms still read as rooms at flight distance.
  float lod2ShellDepth = smoothstep( 1.20 * uInteriorFade.y, 0.85 * uInteriorFade.x, viewDepth );
  float lod2ShellPixels = smoothstep( 1.3, 4.8, cellPixels );
  float lod2Shell = pow( lod2ShellDepth * lod2ShellPixels, 1.35 );
  S = clamp( uInteriorStrength * lod2Shell * grazingFade * vIsSide * vEmissionAllowed, 0.0, 1.0 );
  float lod1MidDepth = smoothstep( 0.82 * uInteriorFade.y, 0.72 * uInteriorFade.x, viewDepth );
  float lod1MidPixels = smoothstep( 2.2, 6.2, cellPixels );
  float lod1Mid = lod1MidDepth * lod1MidPixels;
  float lod0NearDepth = smoothstep( 1.30 * uInteriorFade.x, 0.32 * uInteriorFade.x, viewDepth );
  float lod0NearPixels = smoothstep( 3.6, 10.5, cellPixels );
  float lod0Near = lod0NearDepth * lod0NearPixels;
  fRatio = clamp( 0.45 * lod1Mid + 0.55 * lod0Near, 0.0, 1.0 );
  // R50 skyscraper architectural archetypes end.

  // T5b: 1 on an urban facade, 0 on an avenue facade and on every roof.
`,
  `  // R50 skyscraper architectural archetypes: far average occupancy
  averaged *= archFarOcc * 0.28 * ( 1.0 - topBand );
  resolved *= 0.48;
  // R50 skyscraper architectural archetypes end.
  // T5c: an urban pane narrower than about 1.5 px fades to its average, so no single pixel is a pane.
  float urbanPaneFade = smoothstep( 1.0, 1.6, cellPixels * 2.0 * vWindowCell.z );
`,
  `  // R50 skyscraper architectural archetypes: tower district haze rim and volumetric beam envelope
  vec3 colorBeforeFixture = color;
  // R50 skyscraper architectural archetypes end.
`,
  `  // R50 skyscraper architectural archetypes: apply beam gain scale and district haze rim
  if ( volViewRange > 0.0 ) {
    float altDensityNorm = clamp( volumeDensity( vWorldPos.y ) / VOL_DENSITY_LOW, 0.0, 1.5 );
    vec3 fixtureContribution = color - colorBeforeFixture;
    color += fixtureContribution * ( ( uEnvBeamGain - 1.0 ) * volViewRange );
    color += uEnvDistrictTint * ( uEnvScatterGain * 0.004 * fresnel * volViewRange * altDensityNorm * contactAo );
  }
  // R50 skyscraper architectural archetypes end.
`,
  `    // R50 skyscraper architectural archetypes: restrain landmark floodlight wash
    wash *= 0.22;
    // R50 skyscraper architectural archetypes end.
`,
];

const R50_TRIM_BLOCKS: readonly string[] = [
  `// R50 skyscraper architectural archetypes: unified volumetric surface lighting
${SKYRIVER_VOLUMETRIC_SURFACE_GLSL}
${SKYRIVER_VOLUME_DENSITY_GLSL}
// R50 skyscraper architectural archetypes end.
`,
  `  // R50 skyscraper architectural archetypes: capture color before fixture light
  vec3 trimColorBeforeFixture = color;
  // R50 skyscraper architectural archetypes end.
`,
  `  // R50 skyscraper architectural archetypes: trim searchlight beam gain and district haze rim
  #ifdef USE_FOG
    float trimViewDepth = max( vFogDepth, 1.0 );
  #else
    float trimViewDepth = length( cameraPosition - vWorldPos );
  #endif
  float trimVolRange = skyriverVolumetricRangeWeight( trimViewDepth );
  if ( trimVolRange > 0.0 ) {
    float trimAltDensity = clamp( volumeDensity( vWorldPos.y ) / VOL_DENSITY_LOW, 0.0, 1.5 );
    vec3 trimFixtureContribution = color - trimColorBeforeFixture;
    color += trimFixtureContribution * ( ( uEnvBeamGain - 1.0 ) * trimVolRange );
    color += uEnvDistrictTint * ( uEnvScatterGain * 0.005 * fresnel * trimVolRange * trimAltDensity );
  }
  // R50 skyscraper architectural archetypes end.
`,
];

/** Remove only the approved R50 blocks before historical shader checks. */
export function withoutR50Archetypes(source: string, key: string): string {
  if ((key === 'trimVertex' && source.includes('vActivity'))
    || ((key === 'towerFragment' || key === 'trimFragment') && source.includes('R50 skyscraper architectural archetypes'))) {
    source = withoutCityLife(source, key);
  }
  source = withoutBoxSurfaceShading(source, key);
  const blocks = key === 'towerFragment' ? R50_TOWER_BLOCKS : key === 'trimFragment' ? R50_TRIM_BLOCKS : [];
  if (blocks.length === 0) return source;
  if (!source.includes('R50 skyscraper architectural archetypes')) return source;
  for (const block of blocks) {
    if (source.split(block).length !== 2) {
      throw new Error(`R50_ARCHETYPE_DELTA_CHANGED:${key}`);
    }
    source = source.replace(block, '');
  }
  if (source.includes('R50 skyscraper architectural archetypes')) {
    throw new Error(`R50_ARCHETYPE_UNAPPROVED_BLOCK:${key}`);
  }
  return source;
}

/**
 * R43c part 2 adds the fins and pilasters to the tower fragment shader. It is purely
 * additive, so historical pane checks strip it first and then see the approved source unchanged.
 */
const FINS_PILASTERS_ADDITIONS: readonly string[] = [
  `\n${FINS_PILASTERS_GRADIENT_GLSL}`,
  `\n  // R43c part 2 — fins and pilasters: vertical ribs at edges and bays providing edge separation.\n  float uFrac = clamp( ( vSurf.x + vFaceHalf.x ) / max( 2.0 * vFaceHalf.x, 0.001 ), 0.0, 1.0 );\n  float finPilaster = finsPilastersTaper( uFrac, skyHash11( vSeed * 53.3 + 0.3 ) );\n  brightness *= finPilaster;`,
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
  `\n${CROWN_VOCABULARY_GRADIENT_GLSL}`,
  `\n  // R43c part 2 — crown vocabulary: seeded roofline signatures with penthouse, stepped cap, or lantern lighting.\n  float crownVocab = crownVocabularyTaper( heightFrac, skyHash11( vSeed * 47.9 + 0.9 ) );\n  brightness *= crownVocab;`,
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
  `\n${SHAFT_TAPER_GRADIENT_GLSL}`,
  `\n  // R43c part 2 — shaft taper: a narrowing taper toward the top that gives towers visual height.\n  float shaftTaper = shaftTaperFactor( heightFrac, skyHash11( vSeed * 43.1 + 0.4 ) );\n  brightness *= shaftTaper;`,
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
  `\n${SETBACK_TIERS_GRADIENT_GLSL}`,
  `\n  // R43c part 2 — setback tiers: stepped massing breaks that give each tower distinct volumetric tiers.\n  float setbackTier = setbackTiersTaper( heightFrac, skyHash11( vSeed * 37.3 + 0.9 ) );\n  brightness *= setbackTier;`,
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
  `\n${SKY_TERRACE_GRADIENT_GLSL}`,
  `\n  // R43c part 2 — sky terraces at setbacks: an illuminated band marking designed massing breaks.\n  float terraceTaper = skyTerraceTaper( heightFrac, skyHash11( vSeed * 29.1 + 0.3 ) );\n  brightness *= terraceTaper;`,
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
  `\n${PODIUM_BASE_GRADIENT_GLSL}`,
  `\n  // R43c part 2 — podium / base treatment: lower floors form an active, brightly lit podium.\n  float podiumTaper = podiumBaseTaper( heightFrac, skyHash11( vSeed * 19.3 + 0.7 ) );\n  lit = min( 1.0, lit * podiumTaper );`,
  `\n  brightness *= podiumTaper;`,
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
  `\n${WINDOW_DENSITY_GRADIENT_GLSL}`,
  `\n  // R43c part 2 — vertical density gradient: real buildings are not equally lit to the roof.\n  // Each face thins and dims its lit floors toward a seeded crown, so neighbours end their lit\n  // runs at different heights. heightFrac is the pane height within its own facade face.\n  float heightFrac = clamp( ( vSurf.y + vFaceHalf.y ) / max( 2.0 * vFaceHalf.y, 0.001 ), 0.0, 1.0 );\n  float crownTaper = windowDensityTaper( heightFrac, skyHash11( vSeed * 13.7 + 0.5 ) );\n  lit *= step( skyHash11( paneHash * 3.7 + 11.0 ), crownTaper );`,
  `\n  brightness *= crownTaper;`,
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
  source = withoutR50Archetypes(source, key);
  if (key === 'towerFragment') {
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
