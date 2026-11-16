/**
 * @file city.ts — the brutalist canyon: instanced tower slabs, structural trim, and neon signs.
 *
 * Plan anchors (.plans/skyriver-syncplay-demo.html):
 *   R3 — seeded brutalist canyon from instanced modules, sparse neon, <= 16 draw calls shared with traffic.
 *   Design "City / traffic model" — "instanced unit-box towers + trim kit + procedural window hash shader".
 *   Design "Sim <-> render split" — the layout is derived once at boot, never inside step().
 *   T3 — city renderer; verify <= 10 draw calls city-only (this module spends 3).
 *
 * Approved visual direction: concrete mega-slabs with structural ribs and connecting gantries — a
 * kilometre-deep vertical canyon, not Kowloon clutter. Mostly desaturated concrete lost in the dark,
 * sparse lit window grids, wet surfaces catching the neon, and spaced signs.
 *
 * Draw-call budget: 8 owned, 3 spent.
 *   towers 1 + trim 1 + neon signs 1. Every pass is a single instanced mesh, so the count does not
 *   move with instance counts.
 *
 * Zero assets: the window grid, the ribs, the wet streaks and the sign faces are all generated in
 * the fragment shader from an instance-seeded hash. There is no texture and no image file.
 *
 * NO ROADS. Nothing here renders a horizontal surface at or near the flight corridor. Gantries are
 * narrow structural catwalks between towers inside the wall; T6R cantilevers stop at |x| >= 412,
 * clear of `CHASM_BOUNDS` (|x| <= 400); and there is no ground plane — the depths are closed off by
 * the altitude-graded haze in atmosphere.ts instead. T6R skybridges are the one exception that
 * spans the canyon: empty structures above every traffic river (>= 1900 m) and outside the
 * free-flight box (|z| >= 600), so no vehicle ever rides one. Vehicles are T4's, not created here.
 *
 * Layout ownership: `deriveCityLayout` (committed T2, src/sim/derive.ts) is the single source of
 * tower placement and is consumed verbatim. It carries no trim or signage fields, and T2 is not
 * ours to edit, so trim and signs are derived here from the same seed through the same root-entry
 * `DeterministicRandom`, on their own `fork()` labels so the T2 streams are untouched. Both
 * derivations are pure, GL-free and cached per seed at module level.
 */
import { DeterministicRandom } from '@series-inc/rundot-syncplay';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { deriveCityOccupation, deriveCityTerraceOccupation, buildCityOccupationGeometry, type CityOccupationSite, type CityTerraceOccupationSite } from './cityOccupation';
import { deriveBuildingIdentities, buildBuildingIdentityGeometry, type BuildingIdentity } from './buildingIdentity';
import { signDisplayHeight, SIGN_HOLOGRAM_DRIFT_M } from './signPresentation';
import { SkyriverSignOrder, readSignDesignRows } from './signOrder';
import { selectSignMediaCampaign, signMediaCampaignCategoryIndex } from './signMedia';
import { getFrameTimeline } from '../diagnostics/frameTimeline';

import {
  decodeCard,
  encodeCard,
  MATERIAL_CHROMA_GLSL,
  quantize,
  SKYRIVER_STRUCTURE_MATERIAL_GLSL,
  STRUCTURE_MATERIAL_BASE_GAIN,
  windowCellProfile,
  WINDOW_CELL_PROFILE_GLSL,
  WINDOW_DENSITY_GRADIENT_GLSL,
  PODIUM_BASE_GRADIENT_GLSL,
  SKY_TERRACE_GRADIENT_GLSL,
  SETBACK_TIERS_GRADIENT_GLSL,
  SHAFT_TAPER_GRADIENT_GLSL,
  CROWN_VOCABULARY_GRADIENT_GLSL,
  FINS_PILASTERS_GRADIENT_GLSL,
  WINDOW_PANE_PROFILE_GLSL,
  WINDOW_PANE_GEOMETRY_GLSL,
} from './structureMaterial.js';
import {
  SKYRIVER_RENDER_DISTRICT_STREET_ACCENT_RGB,
  SKYRIVER_RENDER_DISTRICT_STREET_LAMP_RGB,
  WINDOW_PALETTE_GLSL,
  windowPaletteCode,
  windowPaletteCodeFromQ,
  windowPaletteHash,
  windowPaletteMean,
} from './windowPalette';
import {
  URBAN_ASPHALT_DASH_LUMA, URBAN_ASPHALT_GLSL, URBAN_ASPHALT_LOT_LUMA, URBAN_ASPHALT_STREET_LUMA,
  URBAN_DECK_SIDE_LUMA, URBAN_FRAME_ROLE_DECK, URBAN_FRAME_ROLE_STAGE, URBAN_LAMP_DECK_GAIN, URBAN_LAMP_GLSL,
  URBAN_LAMP_WALL_GAIN,
  URBAN_FACADE_WASH_SHARE,
  URBAN_FACADE_PROBE_M,
  URBAN_LAMP_SPACING_GAIN_POWER,
  urbanLampDisplayCorrectionTwin,
} from '../world/urbanStreetLight';
import { deriveUrbanDeckIndex } from '../world/urbanMasses';

import type { SkyriverCityLayout } from '../sim/derive';
import {
  SKYRIVER_HASH_GLSL,
  SKYRIVER_EMISSIVE_GAIN,
  SKYRIVER_OUTPUT_APPLY_GLSL,
  SKYRIVER_OUTPUT_PARS_GLSL,
  SKYRIVER_ATMOSPHERE,
  applySkyriverFog,
  installSkyriverFogChunks,
  skyriverFogUniforms,
} from './atmosphere';
import { skyriverDeclareStageRole } from './stageRoles';
import { SKYRIVER_STRUCTURED_LIGHT_GLSL } from './structuredLight';
import { createFixtureLightUniforms, SKYRIVER_FIXTURE_LIGHT_GLSL, type SkyriverFixtureLightUniforms } from './fixtureLighting';
import {
  createSkyriverVolumetricEnvironment,
  SKYRIVER_VOLUME_DENSITY_GLSL,
  SKYRIVER_VOLUMETRIC_SURFACE_GLSL,
  type SkyriverVolumetricEnvironment,
} from './volumetricLight';
import type { SkyriverFrame, SkyriverQualitySettings } from './scene';
import { HERO_HORIZONTAL_CELLS, HERO_VERTICAL_CELLS, createSignAtlas, type SignAtlas } from './signAtlas';
import { growWallBillboards, type SignDisplayBox, planSignDesign, SIGN_CAMPAIGN_LIGHT, SIGN_SPECIES, SIGN_SHAPES } from './signDesign';
import { createSignCaseGeometry, signCaseProtected } from './signCaseGeometry';
import { applySignDesignMaterial, createSignDepthMaterial } from './signShaders';
import { createInteriorAtlas, type InteriorAtlas } from './interiorAtlas';
import { FACADE_STEP_MASK_BAND_M } from './facadeGeometry';
import {
  SKYRIVER_INTERIOR_AVERAGE_GAIN,
  SKYRIVER_INTERIOR_DARKROOM_SPILL,
  SKYRIVER_INTERIOR_DIM_SHARE,
  SKYRIVER_INTERIOR_FADE,
  SKYRIVER_INTERIOR_RESPONSE_GLSL,
  SKYRIVER_INTERIOR_SHEEN_GAIN,
} from './interiorResponse';
import {
  IMPOSTOR_BODY_PX,
  IMPOSTOR_CAP,
  IMPOSTOR_COLUMNS,
  IMPOSTOR_CROWN_PX,
  IMPOSTOR_FLAT,
  IMPOSTOR_ROWS,
  IMPOSTOR_SPIRE,
  createImpostorAtlas,
  type ImpostorAtlas,
} from './impostorAtlas';
import { warpCanyon, type WarpOut } from './canyonWarp';
import {
  SKYRIVER_DISTRICT_COLOUR_GLSL,
  SKYRIVER_DISTRICT_COUNT,
  SKYRIVER_DISTRICT_DISTANCE_GRADE_GLSL,
  SKYRIVER_DISTRICT_SATURATION,
  SKYRIVER_DISTRICT_SOURCE_TERMS,
  SKYRIVER_DISTRICT_UNIT_HUE,
  SKYRIVER_DISTRICT_UNTOUCHED_TERMS,
  SKYRIVER_LUMA,
  SKYRIVER_RENDER_DISTRICT_COUNT,
  SKYRIVER_RENDER_DISTRICT_DECK_Y,
  SKYRIVER_RENDER_DISTRICT_LAMP_SATURATION,
  SKYRIVER_RENDER_DISTRICT_UNIT_HUE,
  assignSkyriverSignDistricts,
  deriveSkyriverDistrictModel,
  skyriverDistanceGradeBrightness,
  skyriverDistanceGradeK,
  skyriverDistrictAt,
  skyriverDistrictDistanceGrade,
  skyriverDistrictIdAt,
  skyriverDistrictSignEmission,
  skyriverGlslFloat,
  skyriverHexToLinear,
  skyriverLegacyDistanceGrade,
  skyriverLinearY,
  skyriverRecolorPreservingY,
  skyriverSignFinalEmission,
  skyriverTowerDistrictId,
  type SkyriverDistrict,
  type SkyriverDistrictColourSwitch,
  type SkyriverDistrictModel,
  type SkyriverDistrictSignAssignment,
  type SkyriverLinearRgb,
} from './districts';
import { SKYRIVER_SHOWCASE_BEND_V } from './flightConstants';

/**
 * D8 recipe boundary: the GL-free physical recipe now lives in src/world/cityGeometry.ts. This module
 * keeps the shader sources, the four instanced draw batches and the SkyriverCity class, and
 * re-exports the recipe so every existing `render/city` import keeps resolving.
 */
export * from '../world/cityGeometry';
import {
  SKYRIVER_COMPONENT_TRIM,
  collectPromotedFarTowers,
  deriveFarCardedMassKeys,
  deriveCityAttachmentFamily,
  deriveCityTerraceFamily,
  SKYRIVER_TRIM_ROOF_PLANT,
  SKYRIVER_TRIM_RAILING,
  farTowerKey,
} from '../world/cityGeometry';
import { deriveBlockBoxes, type SkyriverSolidComponent } from '../world/solids';
import { AFFINE_STRIDE } from '../world/affine';

import {
  FAR_DEPTH_LAYER,
  IMPOSTOR_MIN_LAYER,
  MEGA_TINT,
  SKYRIVER_CITY,
  SKYRIVER_CITY_DRAW_CALL_BUDGET,
  SKYRIVER_CONTACT_AO,
  SKYRIVER_INTERIOR_TRANSITION_DURATION_S,
  SKYRIVER_SHOWCASE_BASE_M,
  SKYRIVER_SIGN_BANNER,
  SKYRIVER_SIGN_STRIP,
  SKYRIVER_TRIM_BAND_COLD_SEED,
  SKYRIVER_TRIM_FLOOD,
  SkyriverCityStats,
  SkyriverCityTrims,
  SkyriverDistrictPalette,
  SkyriverDistrictPaletteEntry,
  SkyriverDistrictRoleEvidence,
  SkyriverDistrictSourceCounts,
  SkyriverDistrictSourceEvidence,
  SkyriverFacadeFace,
  SkyriverFarTower,
  SkyriverGeometryIdentity,
  SkyriverInteriorMode,
  SkyriverInteriorTransitionDiagnostic,
  SkyriverInteriorTransitionState,
  SkyriverLightSource,
  SkyriverNeonSigns,
  SkyriverRoofDetailDerivation,
  SkyriverRoofDetailEvidence,
  SkyriverTrimOwner,
  SkyriverTrimPlacement,
  buildSignDistrictInput,
  buildingSeedOf,
  deriveAvenueBoxRows,
  deriveCityMasses,
  deriveCityTrims,
  deriveDrawnTowerMasses,
  deriveFacadeFaces,
  deriveFarTowers,
  deriveHeroBlades,
  deriveNeonSigns,
  deriveRoofDetails,
  districtSourceTerm,
  fail,
  hash1,
  hashNumbers,
  hashText,
  hex32,
  isLowBaseMass,
  massSeedIndexCache,
  megaAnchorCache,
  ownerOf,
  placeNeonSign,
  placeTrim,
  roofDetailBlocksHero,
  roofDetailBox,
  roofDetailHeroBoxCache,
  roofDetailStratumIndex,
  signIdentity,
  skyriverInteriorSettledParameters,
  skyriverTrimBlocksHero,
  skyriverTrimIsLargeLight,
  skyriverTrimSourceGroups,
  skyriverTrimSourceTermId,
  smoothstep01,
  trimMaterialOwnerSeed,
} from '../world/cityGeometry';

const SKYRIVER_DISTANCE_GRADE_GLSL = SKYRIVER_DISTRICT_COLOUR_GLSL + SKYRIVER_DISTRICT_DISTANCE_GRADE_GLSL;

// Surface shading uses the box frame in metres. The physical box stays unchanged.
const BOX_SURFACE_VARYINGS_GLSL = /* glsl */ `
varying vec3 vBoxLocalM;
flat varying vec3 vBoxHalfM;
flat varying vec3 vBoxAxisX;
flat varying vec3 vBoxAxisY;
`;

const BOX_SURFACE_VERTEX_GLSL = /* glsl */ `
  vBoxLocalM = position * aSize;
  vBoxHalfM = aSize * 0.5;
  mat3 boxFrame = mat3( modelMatrix ) * mat3( instanceMatrix );
  // Remove instance scale before the fragment shader rotates a bevel normal.
  vBoxAxisX = normalize( boxFrame[ 0 ] );
  vBoxAxisY = normalize( boxFrame[ 1 ] );
`;

const BOX_SURFACE_FRAGMENT_GLSL = /* glsl */ `
vec3 boxSurfaceNormal( vec3 faceNormal, float radiusM, float strength ) {
  float radius = min( radiusM, min( vBoxHalfM.x, min( vBoxHalfM.y, vBoxHalfM.z ) ) * 0.24 );
  radius = max( radius, 1e-5 );
  vec3 bevel = sign( vBoxLocalM ) * max( abs( vBoxLocalM ) - ( vBoxHalfM - radius ), vec3( 0.0 ) );
  vec3 axisX = normalize( vBoxAxisX );
  vec3 axisY = normalize( vBoxAxisY );
  vec3 axisZ = normalize( cross( axisX, axisY ) );
  vec3 bevelWorld = normalize( axisX * bevel.x + axisY * bevel.y + axisZ * bevel.z );
  // Fade unresolved detail. The bevel width stays in metres at every distance.
  vec3 metresPerPixel = fwidth( vBoxLocalM );
  float pixelFootprint = max( metresPerPixel.x, max( metresPerPixel.y, metresPerPixel.z ) );
  float resolved = smoothstep( 0.3, 1.2, radius / max( pixelFootprint, 1e-5 ) );
  return normalize( mix( faceNormal, bevelWorld, resolved * clamp( strength, 0.0, 1.0 ) ) );
}

float boxSurfaceDiffuse( vec3 surfaceNormal ) {
  vec3 skyDirection = normalize( vec3( -0.42, 0.8, 0.42 ) );
  return 0.72 + 0.44 * max( dot( surfaceNormal, skyDirection ), 0.0 )
    + 0.12 * max( surfaceNormal.y, 0.0 );
}
`;

// --- T5b/T5c urban chroma: shared by the tower and the far-card fragment shaders -------------------
// The output tone curve (ACES, exposure 1.9) desaturates bright colour. urbanChromaKeep adds chroma about
// the emission's own Rec.709 luminance, up to a scale that keeps every channel at or above zero. The
// scale is applied to the channel differences, so the hue is kept exactly and no channel is clamped.
// Only urban fragments call it (gate on the district).
const URBAN_CHROMA_GLSL = /* glsl */ `
const vec3 URBAN_LUMA = vec3( 0.2126, 0.7152, 0.0722 );
// Urban districts are the ids from 5 up (the avenue districts are 0 .. 4).
const float URBAN_FIRST_DISTRICT = 4.5;
// T5c: an urban pane is lit at a moderate level beyond the interior range (URBAN_PANE_LEVEL of the
// T5b emission). Its chroma gain is URBAN_PANE_GAIN. Dim glass is URBAN_DIM_GLASS, linear.
const float URBAN_PANE_GAIN = 2.0;
const float URBAN_PANE_LEVEL = 0.35;
const float URBAN_DIM_GLASS = 0.04;
// Luminance above URBAN_KNEE_START rolls off to URBAN_KNEE_MAX (linear, before the tone curve).
const float URBAN_KNEE_START = 0.05;
const float URBAN_KNEE_MAX = 0.18;

// A soft knee on the luminance of an urban pane. The whole colour is scaled by one factor, so its hue is kept.
// The knee is continuous with slope one at URBAN_KNEE_START.
float urbanKneeY( float y ) {
  if ( y <= URBAN_KNEE_START ) return y;
  float span = URBAN_KNEE_MAX - URBAN_KNEE_START;
  return URBAN_KNEE_START + span * tanh( ( y - URBAN_KNEE_START ) / span );
}

vec3 urbanPaneKnee( vec3 c, float gate ) {
  float y = dot( c, URBAN_LUMA );
  if ( gate <= 0.0 || y <= 1e-6 ) return c;
  return c * mix( 1.0, urbanKneeY( y ) / y, gate );
}

vec3 urbanChromaKeep( vec3 c, float gain ) {
  float y = dot( c, URBAN_LUMA );
  if ( y <= 1e-6 ) return c;
  vec3 d = c - vec3( y );
  // The largest scale that keeps each channel at or above zero (c >= 0 gives -y / d >= 1 for d < 0).
  float s = gain;
  if ( d.r < 0.0 ) s = min( s, -y / d.r );
  if ( d.g < 0.0 ) s = min( s, -y / d.g );
  if ( d.b < 0.0 ) s = min( s, -y / d.b );
  return vec3( y ) + d * s;
}
`;

const TOWER_VERTEX = /* glsl */ `
// Roof depth step per level, in clip z per unit w. Six 24-bit clip steps. Window depth is z / 2 + 0.5,
// so the stored depth moves three 24-bit steps per level.
const float ROOF_DEPTH_BIAS = 6.0 / 16777216.0;
attribute float aSeed;
attribute vec3 aTint;
attribute vec3 aSize;   // width, height, depth in metres
attribute float aBuilding; // R16 per-building identity seed (interior culture)
attribute vec4 aStepEdges; // R19.9: actual tier edges at the bottom and top of this mass; zw: T5c deck centre (urban)
attribute float aDistrict; // R22 colour district, from this mass's own canyon anchor
attribute float aMaterial; // R25 seeded material owner
attribute float aEmissionAllowed; // R31: equipment has no self-emission
// aNameBay: centre U/Y and signed face half-extents of an avenue sign bay. An urban mass (aDistrict >= 4.5)
// has no name bay, so its slot carries the T5b street numbers instead: lots per side, alley, street and
// lamp spacing, metres. Zero for a stage box. See SkyriverCity.writeTowers.
attribute vec4 aNameBay;

flat varying vec4 vStreetGrid;
flat varying vec4 vDeckFrame;
varying vec2 vSurf;      // position on the face, metres
varying float vSeed;
varying vec3 vTint;
varying vec3 vNormalW;
varying vec3 vWorldPos;
varying float vUp;       // 0 at the base, 1 at the parapet
varying float vIsSide;   // 1 on a facade, 0 on the roof
varying float vFaceId;
varying vec2 vFaceHalf;  // half extents of this face in vSurf metres
varying vec3 vTangentW;  // T7-4: world direction of increasing vSurf.x (interior mapping frame)
varying float vBuilding;
varying vec2 vStepEdges;
varying float vDistrict;
flat varying float vMaterial;
flat varying float vWindowPalette;
flat varying vec4 vWindowCell;
flat varying vec4 vWindowPane;
flat varying float vEmissionAllowed;
flat varying vec4 vNameBay;
varying float vMassHeight; // whole mass height, metres (aSize.y)

${BOX_SURFACE_VARYINGS_GLSL}

#include <fog_pars_vertex>
${WINDOW_PALETTE_GLSL}
${WINDOW_CELL_PROFILE_GLSL}
${WINDOW_PANE_PROFILE_GLSL}

void main() {
  vec3 transformed = vec3( position );
${BOX_SURFACE_VERTEX_GLSL}
  // The slab is a unit box, so object space times the instance extents is metres from the centre.
  vec3 local = transformed * aSize;
  vec3 n = normal;
  float ax = abs( n.x );
  float ay = abs( n.y );

  if ( ay > 0.5 ) {
    // Roof or underside: no windows, no ribs that would read as a facade.
    vSurf = vec2( local.x, local.z );
    vFaceHalf = 0.5 * aSize.xz;
    vIsSide = 0.0;
    vFaceId = 4.0;
  } else if ( ax > 0.5 ) {
    vSurf = vec2( local.z, local.y );
    vFaceHalf = 0.5 * aSize.zy;
    vIsSide = 1.0;
    vFaceId = n.x > 0.0 ? 0.0 : 1.0;
  } else {
    vSurf = vec2( local.x, local.y );
    vFaceHalf = 0.5 * aSize.xy;
    vIsSide = 1.0;
    vFaceId = n.z > 0.0 ? 2.0 : 3.0;
  }

  vSeed = aSeed;
  vTint = aTint;
  vMassHeight = aSize.y;
  vBuilding = aBuilding;
  vStepEdges = aStepEdges.xy;
  vDistrict = aDistrict;
  vMaterial = aMaterial;
  vEmissionAllowed = aEmissionAllowed;
  // T5b: the split of aNameBay. Avenue masses keep their name bay. Urban masses hold street numbers.
  bool urbanMass = aDistrict >= 4.5;
  vNameBay = urbanMass ? vec4( 0.0 ) : aNameBay;
  // T5c: an urban instance packs its frame into the same slots. aNameBay.x = role * 1000 + lots * 100 + lamp
  // spacing (exact integers), aNameBay.yzw = alley, street and deck width, aStepEdges.zw = the deck centre.
  float urbanRole = urbanMass ? floor( aNameBay.x / 1000.0 ) : 0.0;
  vStreetGrid = urbanMass ? vec4( mod( floor( aNameBay.x / 100.0 ), 10.0 ), aNameBay.y, aNameBay.z, mod( aNameBay.x, 100.0 ) ) : vec4( 0.0 );
  vDeckFrame = urbanMass ? vec4( aStepEdges.zw, aNameBay.w, urbanRole ) : vec4( 0.0 );
  float ownerQ = floor(clamp(aMaterial, 0.0, 1.0 - 1.0 / 65536.0) * 65536.0);
  vWindowPalette = windowPaletteCodeFromQ(ownerQ, aDistrict);
  vWindowCell = windowCellProfile(ownerQ);
  vWindowPane = windowPaneProfile(ownerQ);

  // No world-space lift. Roof levels are a depth-only bias, applied after the projection below.
  vec4 objectPos = instanceMatrix * vec4( transformed, 1.0 );
  vec4 world = modelMatrix * objectPos;
  vWorldPos = world.xyz;
  // T6R-2: graded on world altitude, not per box — walls now run down into the void, and setback
  // tiers and crowns must share one lit-floor profile with the slab they belong to.
  vUp = clamp( world.y / 2600.0, 0.0, 1.0 );
  // Unit-box axial normals stay correct after scale and yaw. Normalize the result.
  vNormalW = normalize( mat3( modelMatrix ) * ( mat3( instanceMatrix ) * n ) );
  vec3 tangentObject = ax > 0.5 ? vec3( 0.0, 0.0, 1.0 ) : vec3( 1.0, 0.0, 0.0 );
  vTangentW = normalize( mat3( modelMatrix ) * ( mat3( instanceMatrix ) * tangentObject ) );

  vec4 mvPosition = modelViewMatrix * objectPos;
  #include <fog_vertex>
  gl_Position = projectionMatrix * mvPosition;
  // Roof depth bias. Only top-face vertices (normal up) move, and only in clip depth. The screen
  // position stays the same. The level is 0 to 7 per mass, from its seed, so each roof gets its own
  // depth step. ROOF_DEPTH_BIAS is one level step in clip z per unit w. Side and bottom faces keep z.
  float roofLevel = floor( 8.0 * fract( aSeed * 17.71 ) );
  gl_Position.z -= step( 0.5, n.y ) * ( roofLevel + 1.0 ) * ROOF_DEPTH_BIAS * gl_Position.w;
}
`;

/** Read the debug amplitude once at the material boundary. */
export function parseSkyriverRimAmplitude(value: string | null): number {
  if (value === null || value.trim() === '') return 1;
  const amplitude = Number(value);
  return Number.isFinite(amplitude) && amplitude >= 0 && amplitude <= 10 ? amplitude : 1;
}

const TOWER_FRAGMENT = /* glsl */ `
#define EMISSIVE_GAIN ${SKYRIVER_EMISSIVE_GAIN.toFixed(4)}
uniform float uTime;
uniform float uRibSpacing;
uniform float uProjScale;
uniform float uConcreteLevel;
uniform vec3 uConcreteAmbient;
uniform vec3 uWetTint;
uniform float uContactAllowed;
uniform float uRimAmplitude;
uniform vec3 uStreetLampRgb[ ${SKYRIVER_RENDER_DISTRICT_COUNT} ]; // T5b: lamp colour per district. T15e: display-corrected (urbanLampDisplayCorrectionTwin)
uniform float uStreetDeckY[ ${SKYRIVER_RENDER_DISTRICT_COUNT} ];  // T5b: ground deck top per district, metres
uniform vec3 uStreetAccentRgb[ ${SKYRIVER_RENDER_DISTRICT_COUNT} ]; // T5c: accent lamp colour per district, unit luminance

flat varying vec4 vStreetGrid;
flat varying vec4 vDeckFrame;
varying vec2 vSurf;
varying float vSeed;
varying vec3 vTint;
varying vec3 vNormalW;
varying vec3 vWorldPos;
varying float vUp;
varying float vIsSide;
varying float vFaceId;
varying vec2 vFaceHalf;
varying vec3 vTangentW;
varying float vBuilding;
varying vec2 vStepEdges;
varying float vDistrict;
flat varying float vMaterial;
flat varying float vWindowPalette;
flat varying vec4 vWindowCell;
flat varying vec4 vWindowPane;
flat varying float vEmissionAllowed;
flat varying vec4 vNameBay;
varying float vMassHeight;

// --- T7-4 interior mapping ------------------------------------------------------------------------
// Every window cell is a box room [0,1]^3 (x across, y up, z depth from the glass). The view ray is
// expressed in the facade's tangent frame, one slab test finds the wall/floor/ceiling it hits, and a
// cut-out furniture plane at mid-depth sits in front of the back wall. See interiorAtlas.ts.
uniform sampler2D uInterior;
uniform vec2 uInteriorFade;      // view-depth fade window (start, end), metres
uniform float uInteriorStrength; // 0 = off (low tier), 1 = on
#define INTERIOR_COLUMNS 8.0
#define INTERIOR_ROWS 5.0
#define ROOM_DEPTH_M 7.0

vec4 interiorTap( float room, vec2 local, vec4 rect ) {
  // rect = (u0, v0, u1, v1) inside the room cell; local in [0,1]^2 within that part.
  vec2 inPart = mix( rect.xy, rect.zw, clamp( local, 0.02, 0.98 ) );
  float column = mod( room, INTERIOR_COLUMNS );
  float row = floor( room / INTERIOR_COLUMNS );
  vec2 uv = vec2( ( column + inPart.x ) / INTERIOR_COLUMNS, 1.0 - ( row + 1.0 ) / INTERIOR_ROWS + inPart.y / INTERIOR_ROWS );
  return texture2D( uInterior, uv );
}

/** Traces one room. Returns the lit interior colour for unit light; depth01 is the hit depth. */
vec3 traceRoom( vec2 cellLocal, vec3 ray, float room, float mirror, float fRatio, out float depth01 ) {
  vec3 o = vec3( cellLocal, 0.0 );
  if ( mirror > 0.5 ) { o.x = 1.0 - o.x; ray.x = - ray.x; }
  vec3 r = vec3(
    sign( ray.x ) * max( abs( ray.x ), 1e-4 ),
    sign( ray.y ) * max( abs( ray.y ), 1e-4 ),
    max( ray.z, 1e-4 )
  );
  // Slab test against the inner box: each axis exits through the wall the ray heads toward.
  vec3 tAxis = ( step( 0.0, r ) - o ) / r;
  float t = min( tAxis.x, min( tAxis.y, tAxis.z ) );
  vec3 p = o + r * t;
  // Spider-Man 3D interior LOD: Stage 2 analytic 3D room shell (0 texture fetches)
  float cornerSeam = min( min( p.x, 1.0 - p.x ), min( p.y, 1.0 - p.y ) );
  float roomCornerAo = mix( 0.70, 1.0, smoothstep( 0.0, 0.14, cornerSeam ) ) * mix( 0.78, 1.0, smoothstep( 0.0, 0.16, 1.0 - p.z ) );
  vec2 sillInner = min( ( o + r * 0.07 ).xy, 1.0 - ( o + r * 0.07 ).xy );
  float frameShadow = mix( 0.72, 1.0, smoothstep( 0.0, 0.09, min( sillInner.x, sillInner.y ) ) );
  vec3 shellRoom;
  {
    float shellDepth = mix( 1.0, 0.46, p.z ) * roomCornerAo * frameShadow;
    vec3 shellTone = mix( vec3( 0.19, 0.15, 0.11 ), vec3( 0.14, 0.16, 0.19 ), clamp( ( room - 8.0 ) / 18.0, 0.0, 1.0 ) );
    float ceilFix = 0.0;
    float shellPlane;
    if ( tAxis.z <= tAxis.x && tAxis.z <= tAxis.y ) {
      float wallPanel = 0.86 + 0.14 * step( 0.08, fract( p.x * 3.0 ) );
      shellPlane = 1.0 * wallPanel;
    } else if ( tAxis.x <= tAxis.y ) {
      shellPlane = 0.66;
    } else if ( r.y < 0.0 ) {
      shellPlane = 0.50;
    } else {
      shellPlane = 0.92;
      float isPrist = step( 21.5, room ) * ( 1.0 - step( 31.5, room ) );
      float pristLines = 1.0 - smoothstep( 0.015, 0.045, min( abs( p.x - 0.25 ), abs( p.x - 0.75 ) ) );
      float midTroffer = ( 1.0 - smoothstep( 0.14, 0.20, abs( p.x - 0.5 ) ) ) * ( 1.0 - smoothstep( 0.08, 0.14, abs( p.z - 0.46 ) ) );
      ceilFix = mix( midTroffer, pristLines, isPrist ) * 0.65;
    }
    shellRoom = shellTone * ( shellPlane * shellDepth ) + vec3( 0.95, 0.92, 0.86 ) * ( ceilFix * frameShadow );
    float tfShell = 0.5 / r.z;
    if ( tfShell < t ) {
      vec2 pfShell = ( o + r * tfShell ).xy;
      float deskMask = step( 0.16, pfShell.x ) * step( pfShell.x, 0.84 ) * step( 0.0, pfShell.y ) * ( 1.0 - smoothstep( 0.24, 0.30, pfShell.y ) );
      shellRoom = mix( shellRoom, shellTone * 0.15, deskMask * 0.84 );
    }
  }
  if ( fRatio <= 0.06 ) {
    depth01 = p.z;
    return shellRoom;
  }
  // Spider-Man 3D interior LOD end.
  vec3 c;
  float shadePlane;
  if ( tAxis.z <= tAxis.x && tAxis.z <= tAxis.y ) {
    c = interiorTap( room, p.xy, vec4( 0.0, 0.5, 0.5, 1.0 ) ).rgb;
    shadePlane = 1.0;
  } else if ( tAxis.x <= tAxis.y ) {
    c = interiorTap( room, vec2( p.z, p.y ), vec4( 0.0, 0.0, 0.25, 0.5 ) ).rgb;
    shadePlane = 0.72;
  } else if ( r.y < 0.0 ) {
    c = interiorTap( room, vec2( p.x, p.z ), vec4( 0.25, 0.0, 0.625, 0.25 ) ).rgb;
    shadePlane = 0.6;
  } else {
    c = interiorTap( room, vec2( p.x, p.z ), vec4( 0.25, 0.25, 0.625, 0.5 ) ).rgb;
    shadePlane = 0.95;
  }
  depth01 = p.z;
  float planeDepthShade = shadePlane * mix( 1.0, 0.5, p.z );
  vec3 detailedWall = c * planeDepthShade;
  // Spider-Man 3D interior LOD: Stage 1 wall/ceiling atlas + analytic mid-room silhouette (1 texture fetch)
  detailedWall *= roomCornerAo * frameShadow;
  vec3 stage1Room = detailedWall;
  {
    float tfMid = 0.5 / r.z;
    if ( tfMid < t ) {
      vec2 pfMid = ( o + r * tfMid ).xy;
      float deskMid = step( 0.16, pfMid.x ) * step( pfMid.x, 0.84 ) * step( 0.0, pfMid.y ) * ( 1.0 - smoothstep( 0.24, 0.30, pfMid.y ) );
      stage1Room = mix( detailedWall, detailedWall * 0.14, deskMid * 0.85 );
    }
  }
  if ( fRatio <= 0.34 ) {
    return mix( shellRoom, stage1Room, smoothstep( 0.06, 0.28, fRatio ) );
  }
  // Spider-Man 3D interior LOD end.
  // Keep the room shape dark before surface detail.
  vec3 coarseWall = vec3( 0.18 ) * planeDepthShade;
  vec3 coarseRoom = coarseWall;
  vec3 detailedRoom = detailedWall;

  // Furniture plane at mid-depth: in front of whatever the ray reached behind it.
  float tf = 0.5 / r.z;
  if ( tf < t ) {
    vec2 pf = ( o + r * tf ).xy;
    if ( pf.x > 0.0 && pf.x < 1.0 && pf.y > 0.0 && pf.y < 1.0 ) {
      vec4 f = interiorTap( room, pf, vec4( 0.5, 0.5, 1.0, 1.0 ) );
      coarseRoom = coarseWall * ( 1.0 - f.a );
      detailedRoom = mix( detailedWall, f.rgb * 0.85, f.a );
      depth01 = mix( depth01, 0.5, f.a );
    }
  }
  // R50 skyscraper architectural archetypes: 3-stage room LOD (box shell -> wall atlas + soft silhouette -> full furniture)
  detailedRoom += max( detailedRoom - detailedWall * 0.85, vec3( 0.0 ) ) * 0.70;
  coarseRoom = stage1Room;
  fRatio = smoothstep( 0.34, 0.72, fRatio );
  // R50 skyscraper architectural archetypes end.
  return mix( coarseRoom, detailedRoom, fRatio );
}

#define HERO_MAX 12
uniform vec4 uHeroBlades[ HERO_MAX ];   // x, centre y, z, half height
uniform vec3 uHeroColors[ HERO_MAX ];
uniform int uHeroCount;
uniform float uHeroWeight[ HERO_MAX ];
// R13 landmark face-wash: [world x, world z, half size, strength] per mega-tower.
uniform vec4 uMegaWash[ 4 ];
uniform vec3 uMegaTint;

${BOX_SURFACE_VARYINGS_GLSL}

#include <fog_pars_fragment>
${SKYRIVER_OUTPUT_PARS_GLSL}
${SKYRIVER_HASH_GLSL}
${SKYRIVER_STRUCTURED_LIGHT_GLSL}
${SKYRIVER_FIXTURE_LIGHT_GLSL}
${SKYRIVER_INTERIOR_RESPONSE_GLSL}
${SKYRIVER_STRUCTURE_MATERIAL_GLSL}
${BOX_SURFACE_FRAGMENT_GLSL}
${MATERIAL_CHROMA_GLSL}
${WINDOW_PALETTE_GLSL}
${SKYRIVER_DISTANCE_GRADE_GLSL}
${WINDOW_PANE_GEOMETRY_GLSL}
${WINDOW_DENSITY_GRADIENT_GLSL}
${PODIUM_BASE_GRADIENT_GLSL}
${SKY_TERRACE_GRADIENT_GLSL}
${SETBACK_TIERS_GRADIENT_GLSL}
${SHAFT_TAPER_GRADIENT_GLSL}
${CROWN_VOCABULARY_GRADIENT_GLSL}
${FINS_PILASTERS_GRADIENT_GLSL}
// R50 skyscraper architectural archetypes: unified volumetric surface lighting
${SKYRIVER_VOLUMETRIC_SURFACE_GLSL}
${SKYRIVER_VOLUME_DENSITY_GLSL}
// R50 skyscraper architectural archetypes end.

/** Rounded-box signed distance in cell units; the window glass. */
float windowSdf( vec2 cellLocal, float ribbon ) {
  const float radius = 0.055;
  // T7-4: the pristine heights glaze in near-continuous ribbons (curtain wall), not punched windows.
  vec2 halfExtent = mix( vWindowCell.zw, vec2( 0.495, 0.36 ), ribbon );
  vec2 d = abs( cellLocal - 0.5 ) - halfExtent + radius;
  return length( max( d, 0.0 ) ) + min( max( d.x, d.y ), 0.0 ) - radius;
}

// Projected-size fade for roof panel detail. Detail below about 1.5 px is the plain roof field.
float roofDetailFade( float sizePixels ) {
  return smoothstep( 1.5, 2.5, sizePixels );
}

// Procedural roof albedo. A per-building value and hue shift, a lighter parapet rim, a panel grid
// whose seams and tile tone fade out when they are under about 1.5 px, and darker mechanical pads.
// Hash and step math only: no texture fetch and no loop.
vec3 roofAlbedo( vec2 surf, vec2 halfSize, vec3 tint, float seed, float building, float viewDepth, float projScale, float level ) {
  float valueSeed = skyHash11( seed * 91.7 + building * 13.1 );
  float hueSeed = skyHash11( seed * 37.3 + building * 7.9 );
  vec3 hueShift = vec3( 1.0 + 0.12 * ( hueSeed - 0.5 ), 1.0 + 0.12 * ( fract( hueSeed * 3.7 ) - 0.5 ), 1.0 + 0.12 * ( fract( hueSeed * 7.3 ) - 0.5 ) );
  vec3 field = tint * level * ( 0.72 + 0.56 * valueSeed ) * hueShift;
  // Parapet rim: a coping about 2.5 m wide along each roof edge.
  float edgeM = min( halfSize.x - abs( surf.x ), halfSize.y - abs( surf.y ) );
  float rim = 1.0 - smoothstep( 1.8, 2.6, edgeM );
  // Panel grid: tiles of 6 to 14 m, with 0.25 m seams.
  float tileM = 6.0 + 8.0 * skyHash11( seed * 19.1 + building * 3.3 );
  vec2 tileUv = ( surf + halfSize + vec2( valueSeed, hueSeed ) * tileM ) / tileM;
  vec2 tileFrac = fract( tileUv );
  vec2 seamDistM = min( tileFrac, 1.0 - tileFrac ) * tileM;
  float seamWidthM = 0.25;
  float pixelsPerM = projScale / max( viewDepth, 1.0 );
  float seamPixels = seamWidthM * pixelsPerM;
  float seam = ( 1.0 - smoothstep( 0.0, seamWidthM, min( seamDistM.x, seamDistM.y ) ) ) * roofDetailFade( seamPixels );
  // Tile tone fades with the tile's projected size, so a sub-pixel tile reads as the plain field.
  float tileFade = roofDetailFade( tileM * pixelsPerM );
  float tileTone = mix( 1.0, 0.9 + 0.2 * skyHash12( floor( tileUv ) + vec2( seed * 17.0 ) ), tileFade );
  // Mechanical pads: about one 30 m cell in three holds a darker rectangle, 5 to 12 m wide.
  vec2 padCell = floor( ( surf + halfSize ) / 30.0 );
  float padHash = skyHash12( padCell * vec2( 1.7, 2.3 ) + vec2( seed * 71.0 + building * 0.37 ) );
  vec2 padCentre = ( padCell + 0.2 + 0.6 * vec2( fract( padHash * 13.1 ), fract( padHash * 7.7 ) ) ) * 30.0 - halfSize;
  vec2 padHalf = vec2( 2.5 + 3.5 * fract( padHash * 5.3 ), 2.5 + 3.5 * fract( padHash * 9.1 ) );
  // The pad edge is soft over one pixel. The pad contrast fades with the pad's own projected size.
  vec2 padEdge = padHalf - abs( surf - padCentre );
  float pad = step( 0.67, padHash ) * smoothstep( 0.0, 1.0 / max( pixelsPerM, 1e-5 ), padEdge.x )
    * smoothstep( 0.0, 1.0 / max( pixelsPerM, 1e-5 ), padEdge.y );
  float padFade = roofDetailFade( 2.0 * min( padHalf.x, padHalf.y ) * pixelsPerM );
  float shade = tileTone * ( 1.0 - 0.3 * seam ) * mix( 1.0, 1.35, rim ) * mix( 1.0, mix( 1.0, 0.7, pad ), padFade );
  return field * shade;
}

// --- T5b urban street: the lit ground deck and the lamp foot glow ---------------------------------
// An urban ground deck is one box of the tower batch, and its top face is the street. The deck's
// street numbers (vStreetGrid) rebuild its lot grid. The formula is the one in
// src/world/urbanStreetLight.ts, written here in GLSL. Everything is deck-local metres, with no loop
// over lamps and no texture read. Detail under about 1.5 px fades to its average.
${URBAN_CHROMA_GLSL}
const float URBAN_DECK_INSET_M = 2.0;
const float URBAN_BUILDABLE_MIN_M = 80.0;
// T5d. Share of the street albedo and of the sky bounce that the street base keeps. The rest is lamp light.
const float URBAN_STREET_BASE_GAIN = 0.3;
const float URBAN_STREET_AMBIENT_GAIN = 0.3;
// T5c lamp light: the lamp states and the gains of one lamp (deck, and facade at deck height).
${URBAN_LAMP_GLSL}
const float URBAN_LAMP_DECK_GAIN = ${URBAN_LAMP_DECK_GAIN.toFixed(4)};
const float URBAN_LAMP_WALL_GAIN = ${URBAN_LAMP_WALL_GAIN.toFixed(4)};
// T15e. The spacing gain of a deck: (spacing / ref)^p. TypeScript twin: urbanLampSpacingGainTwin.
float urbanSpacingGain( float spacing ) {
  return pow( spacing / URBAN_LAMP_REF_SPACING_M, ${URBAN_LAMP_SPACING_GAIN_POWER.toFixed(1)} );
}

vec3 streetLampRgb( float district ) {
  vec3 c = uStreetLampRgb[ 0 ];
  for ( int i = 1; i < ${SKYRIVER_RENDER_DISTRICT_COUNT}; i ++ ) {
    c = mix( c, uStreetLampRgb[ i ], step( float( i ) - 0.5, district ) );
  }
  return c;
}

vec3 streetAccentRgb( float district ) {
  vec3 c = uStreetAccentRgb[ 0 ];
  for ( int i = 1; i < ${SKYRIVER_RENDER_DISTRICT_COUNT}; i ++ ) {
    c = mix( c, uStreetAccentRgb[ i ], step( float( i ) - 0.5, district ) );
  }
  return c;
}

// The deck key of the lamp hashes: the deck centre, folded so the hash argument stays small.
vec2 urbanDeckKey() {
  return vec2( urbanExactMod( floor( vDeckFrame.x ), 997.0 ), urbanExactMod( floor( vDeckFrame.y ), 991.0 ) );
}

float streetDeckY( float district ) {
  float y = uStreetDeckY[ 0 ];
  for ( int i = 1; i < ${SKYRIVER_RENDER_DISTRICT_COUNT}; i ++ ) {
    y = mix( y, uStreetDeckY[ i ], step( float( i ) - 0.5, district ) );
  }
  return y;
}

struct StreetLots {
  float n;
  float buildable;
  float span;
  float pitch;
  float halfM;
  float cx;
  float cz;
  float ux;
  float uz;
  float ix;
  float iz;
};

// The lot grid of one deck. p is deck-local x and z, metres from the deck centre.
StreetLots streetLots( vec2 p, float deckWidth, vec4 grid ) {
  StreetLots L;
  L.n = max( grid.x, 1.0 );
  float cellSize = deckWidth + URBAN_DECK_INSET_M;
  L.buildable = max( URBAN_BUILDABLE_MIN_M, cellSize - grid.z );
  L.span = ( L.buildable - grid.y * ( L.n - 1.0 ) ) / L.n;
  L.pitch = L.span + grid.y;
  L.halfM = 0.5 * L.span;
  float ix = clamp( floor( p.x / L.pitch + 0.5 * ( L.n - 1.0 ) + 0.5 ), 0.0, L.n - 1.0 );
  float iz = clamp( floor( p.y / L.pitch + 0.5 * ( L.n - 1.0 ) + 0.5 ), 0.0, L.n - 1.0 );
  L.cx = ( ix - 0.5 * ( L.n - 1.0 ) ) * L.pitch;
  L.cz = ( iz - 0.5 * ( L.n - 1.0 ) ) * L.pitch;
  L.ux = p.x - L.cx;
  L.uz = p.y - L.cz;
  L.ix = ix;
  L.iz = iz;
  return L;
}

${URBAN_ASPHALT_GLSL}
// The street albedo, before light: neutral dark asphalt (the kit tint enters at 15 %) and pavement, a faint paving grid that fades out beyond
// 60 m, a dashed centre line, and a dark kerb. The lot and the street differ by 10 %, so no tile reads.
vec3 urbanStreetAlbedo( StreetLots L, vec2 p, vec3 tint, float deckWidth, vec4 grid, float pixelsPerM, float viewDist ) {
  float inLot = step( abs( L.ux ), L.halfM ) * step( abs( L.uz ), L.halfM );
  vec3 base = mix( urbanAsphalt( tint, ${URBAN_ASPHALT_STREET_LUMA.toFixed(5)} ), urbanAsphalt( tint, ${URBAN_ASPHALT_LOT_LUMA.toFixed(5)} ), inLot );
  // Paving joints every 4 m inside a lot. A joint is 0.05 m wide. They fade out beyond 60 m.
  vec2 lotLocal = vec2( L.ux, L.uz ) + vec2( L.halfM );
  vec2 jd = abs( fract( lotLocal / 4.0 + vec2( 0.5 ) ) - vec2( 0.5 ) ) * 4.0;
  float jointLine = max( 1.0 - smoothstep( 0.025, 0.05, jd.x ), 1.0 - smoothstep( 0.025, 0.05, jd.y ) );
  float jointCover = mix( 0.025, jointLine, roofDetailFade( 0.05 * pixelsPerM ) ) * inLot * ( 1.0 - smoothstep( 40.0, 60.0, viewDist ) );
  base *= 1.0 - 0.2 * jointCover;
  // Dashed centre lines: 0.3 m wide, 6 m dash and 6 m gap. Each alley centre has one, and so does the
  // centre of the outer street band at each deck border.
  float ka = floor( p.x / L.pitch + 0.5 * ( L.n - 1.0 ) );
  float kz = floor( p.y / L.pitch + 0.5 * ( L.n - 1.0 ) );
  float alleyX = step( 0.0, ka ) * step( ka, L.n - 2.0 );
  float alleyZ = step( 0.0, kz ) * step( kz, L.n - 2.0 );
  float xAlley = ( ka + 0.5 - 0.5 * ( L.n - 1.0 ) ) * L.pitch;
  float zAlley = ( kz + 0.5 - 0.5 * ( L.n - 1.0 ) ) * L.pitch;
  float borderM = 0.25 * L.buildable + 0.5 * ( 0.5 * deckWidth );
  float dashAlongZ = step( mod( p.y + 1000.0, 12.0 ), 6.0 );
  float dashAlongX = step( mod( p.x + 1000.0, 12.0 ), 6.0 );
  float lineX = max( alleyX * ( 1.0 - smoothstep( 0.12, 0.18, abs( p.x - xAlley ) ) ),
    1.0 - smoothstep( 0.12, 0.18, abs( abs( p.x ) - borderM ) ) ) * dashAlongZ;
  float lineZ = max( alleyZ * ( 1.0 - smoothstep( 0.12, 0.18, abs( p.y - zAlley ) ) ),
    1.0 - smoothstep( 0.12, 0.18, abs( abs( p.y ) - borderM ) ) ) * dashAlongX;
  float dash = mix( 0.025, max( lineX, lineZ ), roofDetailFade( 0.3 * pixelsPerM ) ) * ( 1.0 - inLot );
  base = mix( base, urbanAsphalt( tint, ${URBAN_ASPHALT_DASH_LUMA.toFixed(5)} ), dash );
  // A thin kerb along each lot edge, outside the lot.
  float sdfLot = max( abs( L.ux ) - L.halfM, abs( L.uz ) - L.halfM );
  float kerb = mix( 0.1, 1.0 - smoothstep( 0.08, 0.2, abs( sdfLot ) ), roofDetailFade( 0.2 * pixelsPerM ) ) * ( 1.0 - inLot );
  base = mix( base, base * 0.5, kerb );
  return base;
}

// T5c lamp field. One lamp stands on each lot edge, every spacing along the edge. Each point takes two
// candidates: the lamp on its nearest x-edge (A) and on its nearest z-edge (B). A pool is the core
// 1 / (1 + (r / r0)^2)^2 times a roll-off exp(-(d / R)^2) (T15a; T12a had exp(-(d / R)^6)). Its half level lies near
// 10.5 m, and neighbour pools merge into one low level along the street (T15a).
// A lamp cell is off, dimmer or accented by its own hash (urbanLampState). The centre of a pool is
// brighter and nearer white; its outer part keeps the lamp colour. On the deck, a low-frequency noise
// breaks the pool into puddles. heightM is the height of a facade point above the deck.
float urbanLampPool( float d, float r0 ) {
  float u = 1.0 + d * d / ( r0 * r0 );
  return 1.0 / ( u * u );
}

// T5d. The light of one lamp at distance d. Its own hash cell gives its state; an off lamp gives zero.
// T12a: the pool has a roll-off beyond its core, and the head adds its mirror highlight on the wet deck.
// w is the head relative to the ground point; G holds the mirror frame and the puddle gate.
vec3 urbanLampTerm( vec2 cell, float d, float r0, vec3 w, StreetGlint G, vec3 lampRgb, vec3 accentRgb ) {
  vec3 st = urbanLampCellState( cell );
  vec3 col = mix( lampRgb, accentRgb, st.z );
  // T15a: the peak is URBAN_LAMP_POOL_PEAK of the core, and the centre turns toward white by URBAN_LAMP_HOT_CENTRE_SHARE.
  float pool = URBAN_LAMP_POOL_PEAK * urbanLampPool( d, r0 ) * urbanLampTail( d ) * st.x * st.y;
  vec3 pooled = mix( col, vec3( 1.0 ), URBAN_LAMP_HOT_CENTRE_SHARE * urbanLampPool( d, 0.35 * r0 ) ) * pool;
  float glint = urbanLampGlint( w, G ) * st.x * st.y * G.gate * URBAN_GLINT_GAIN;
  return pooled + col * glint;
}

// T5d. The lamp on the x-edge of lot column jx, on side es (-1 or +1), in lot row jr. Its index along the
// edge is the one of that row. The term is zero when the column or row lies outside the deck.
vec3 urbanLampEdgeX( StreetLots L, vec2 p, float jx, float es, float jr, float spacing, float segments,
  float r0, StreetGlint G, vec3 lampRgb, vec3 accentRgb, vec2 deckKey ) {
  float inside = step( 0.0, jx ) * step( jx, L.n - 1.0 ) * step( 0.0, jr ) * step( jr, L.n - 1.0 );
  float cx = ( jx - 0.5 * ( L.n - 1.0 ) ) * L.pitch;
  float cz = ( jr - 0.5 * ( L.n - 1.0 ) ) * L.pitch;
  float k = clamp( floor( ( p.y - cz + L.halfM ) / spacing ), 0.0, segments );
  float lampZ = cz - L.halfM + min( ( k + 0.5 ) * spacing, L.span );
  float d = length( vec2( p.x - ( cx + es * L.halfM ), p.y - lampZ ) );
  vec3 w = vec3( cx + es * L.halfM - p.x, URBAN_LAMP_HEIGHT_M, lampZ - p.y );
  // Key: column, side and index along the edge for x; row for the row. Unique for every lamp.
  vec2 cell = vec2( ( 2.0 * jx + step( 0.0, es ) ) * 64.0 + k, 2.0 * jr ) + deckKey;
  return inside * urbanLampTerm( cell, d, r0, w, G, lampRgb, accentRgb );
}

// T5d. The lamp on the z-edge of lot row jz, on side es (-1 or +1), in lot column jc.
vec3 urbanLampEdgeZ( StreetLots L, vec2 p, float jz, float es, float jc, float spacing, float segments,
  float r0, StreetGlint G, vec3 lampRgb, vec3 accentRgb, vec2 deckKey ) {
  float inside = step( 0.0, jz ) * step( jz, L.n - 1.0 ) * step( 0.0, jc ) * step( jc, L.n - 1.0 );
  float cz = ( jz - 0.5 * ( L.n - 1.0 ) ) * L.pitch;
  float cx = ( jc - 0.5 * ( L.n - 1.0 ) ) * L.pitch;
  float k = clamp( floor( ( p.x - cx + L.halfM ) / spacing ), 0.0, segments );
  float lampX = cx - L.halfM + min( ( k + 0.5 ) * spacing, L.span );
  float d = length( vec2( p.x - lampX, p.y - ( cz + es * L.halfM ) ) );
  vec3 w = vec3( lampX - p.x, URBAN_LAMP_HEIGHT_M, cz + es * L.halfM - p.y );
  // Key: column and index along the edge for x; row and side for z. Odd y keeps z apart from x.
  vec2 cell = vec2( jc * 64.0 + k, 2.0 * ( 2.0 * jz + step( 0.0, es ) ) + 1.0 ) + deckKey;
  return inside * urbanLampTerm( cell, d, r0, w, G, lampRgb, accentRgb );
}

// T5d. The lamp field of one deck point. A point takes the lamps of the two lot columns and the two lot rows
// that face it across the nearest boundary on each axis: eight lamps in all, no loop. The set is the same
// for both sides of an alley, so no pool is cut at a lot or alley edge.
vec3 urbanLampField( StreetLots L, vec2 p, float spacing, vec3 lampRgb, vec3 accentRgb, vec2 deckKey,
  float gain, float heightM, float puddle, StreetGlint G ) {
  float r0 = URBAN_LAMP_POOL_SCALE * spacing;
  float rp = min( r0, URBAN_LAMP_POOL_MAX_M );
  float segments = floor( L.span / spacing );
  float sx = L.ux >= 0.0 ? 1.0 : -1.0;
  float sz = L.uz >= 0.0 ? 1.0 : -1.0;
  vec3 light = vec3( 0.0 );
  light += urbanLampEdgeX( L, p, L.ix, sx, L.iz, spacing, segments, rp, G, lampRgb, accentRgb, deckKey );
  light += urbanLampEdgeX( L, p, L.ix, sx, L.iz + sz, spacing, segments, rp, G, lampRgb, accentRgb, deckKey );
  light += urbanLampEdgeX( L, p, L.ix + sx, -sx, L.iz, spacing, segments, rp, G, lampRgb, accentRgb, deckKey );
  light += urbanLampEdgeX( L, p, L.ix + sx, -sx, L.iz + sz, spacing, segments, rp, G, lampRgb, accentRgb, deckKey );
  light += urbanLampEdgeZ( L, p, L.iz, sz, L.ix, spacing, segments, rp, G, lampRgb, accentRgb, deckKey );
  light += urbanLampEdgeZ( L, p, L.iz, sz, L.ix + sx, spacing, segments, rp, G, lampRgb, accentRgb, deckKey );
  light += urbanLampEdgeZ( L, p, L.iz + sz, -sz, L.ix, spacing, segments, rp, G, lampRgb, accentRgb, deckKey );
  light += urbanLampEdgeZ( L, p, L.iz + sz, -sz, L.ix + sx, spacing, segments, rp, G, lampRgb, accentRgb, deckKey );
  float wet = mix( 1.0, mix( 0.6, 1.0, skyValueNoise( p * 0.06 + deckKey * 0.01 ) ), puddle );
  // T15a: the wash falls to zero by URBAN_FACADE_WASH_HEIGHT_M (urbanFacadeWash, TypeScript twin urbanFacadeWashTwin).
  float fall = urbanFacadeWash( heightM );
  return gain * fall * wet * light;
}

// T12a. The mirror frame of a point on a surface that faces up. viewDir points from the surface to the eye.
// gate is the puddle mask on the deck top, and zero on a facade.
StreetGlint urbanStreetGlint( vec3 viewDir, float gate ) {
  StreetGlint G;
  G.mirror = vec3( -viewDir.x, viewDir.y, -viewDir.z );
  vec3 h = vec3( viewDir.x, 0.0, viewDir.z );
  G.along = h / max( length( h ), 1e-4 );
  G.cosView = viewDir.y;
  G.gate = gate;
  return G;
}

void main() {
  // D8: opaque fog removes distant surface detail before material work.
  #ifdef USE_FOG
    if ( vFogDepth >= ${SKYRIVER_ATMOSPHERE.sightlineEndM.toFixed(1)} && skyriverFogBypassGate() > 0.5 ) {
      gl_FragColor = vec4( 0.0, 0.0, 0.0, 1.0 );
${SKYRIVER_OUTPUT_APPLY_GLSL}
      #include <fog_fragment>
      return;
    }
  #endif
  vec3 viewDir = normalize( cameraPosition - vWorldPos );
  vec3 surfaceNormal = boxSurfaceNormal( vNormalW, 0.9, uRimAmplitude );

  // Both cell dimensions must resolve before pane and room detail appears.
  vec2 cellSize = vWindowCell.xy;
  vec2 cellUv = vSurf / cellSize;
  float viewDepth = max( vFogDepth, 1.0 );
  vec2 cellPixelsXY = min( cellSize * uProjScale / viewDepth,
    1.0 / max( fwidth( cellUv ), vec2( 1e-4 ) ) );
  float cellPixels = min( cellPixelsXY.x, cellPixelsXY.y );
  float detail = smoothstep( 1.1, 4.5, cellPixels );
  float fineDetail = smoothstep( 2.5, 9.0, cellPixels );

  vec2 cell = floor( cellUv );
  vec2 cellLocal = fract( cellUv );
  // Top band: an exposed top (stepTop false) gets a window-free band, one floor high and capped at
  // 12 percent of the mass height, and a lighter cornice stripe 0.6 m under it. Masses with a tier
  // on top (stepTop true) keep their windows, so a stacked facade shows no belt at its joints.
  float bandM = min( 5.0, 0.12 * 2.0 * vFaceHalf.y );
  float exposedTop = 1.0 - step( 0.5, vStepEdges.y );
  float topDistM = vFaceHalf.y - vSurf.y;
  float topBand = vIsSide * exposedTop * ( 1.0 - smoothstep( bandM + 0.48, bandM + 0.6, topDistM ) );
  float cornice = vIsSide * exposedTop * step( bandM, topDistM ) * ( 1.0 - step( bandM + 0.6, topDistM ) );
  vec4 paneProfile = vWindowPane;
  if ( ( floor( vWorldPos.y / cellSize.y ) + 0.5 ) * cellSize.y < 150.0 ) paneProfile.x = paneProfile.y;
  WindowPane pane = windowPaneGeometry( vSurf, cellSize, vFaceHalf,
    vWorldPos.y - vSurf.y, paneProfile );
  float paneStepMask = 1.0;
  float bottomStepClearance = vFaceHalf.y + vSurf.y - pane.uv.y * pane.roomSize.y;
  float topStepClearance = vFaceHalf.y - vSurf.y - ( 1.0 - pane.uv.y ) * pane.roomSize.y;
  if ( vIsSide > 0.5 && vStepEdges.x > 0.5 && bottomStepClearance < ${FACADE_STEP_MASK_BAND_M.toFixed(1)} ) paneStepMask = 0.0;
  if ( vIsSide > 0.5 && vStepEdges.y > 0.5 && topStepClearance < ${FACADE_STEP_MASK_BAND_M.toFixed(1)} ) paneStepMask = 0.0;
  paneStepMask *= 1.0 - topBand;
  // Reserve the whole intersecting pane cell, including its unresolved mean.
  float nameBayInteriorMask = 1.0;
  if ( abs( vNameBay.z ) > 0.001 ) {
    float nameFace = ( vNameBay.z > 0.0 ? 0.0 : 2.0 ) + ( vNameBay.w > 0.0 ? 0.0 : 1.0 );
    if ( abs( vFaceId - nameFace ) < 0.5 ) {
      vec2 nameHalf = abs( vNameBay.zw );
      vec2 paneMin = vSurf - pane.uv * pane.roomSize;
      vec2 paneMax = paneMin + pane.roomSize;
      float namePaneOverlap = step( paneMin.x, vNameBay.x + nameHalf.x )
        * step( vNameBay.x - nameHalf.x, paneMax.x )
        * step( paneMin.y, vNameBay.y + nameHalf.y )
        * step( vNameBay.y - nameHalf.y, paneMax.y );
      nameBayInteriorMask = 1.0 - namePaneOverlap;
      paneStepMask *= nameBayInteriorMask;
    }
  }
  // Per-face offset so opposite facades never mirror each other.
  vec2 faceOffset = vec2( vFaceId * 311.0 + vSeed * 613.0, vFaceId * 97.0 - vSeed * 271.0 );

  // --- R16 building culture ------------------------------------------------------------------------
  // One seeded identity per building (its slab, tiers, crowns and annexes share vBuilding), so
  // neighbours stop pattern-matching: a subtle glass colour (warm / cool / teal / amber) that also
  // leans the window-glow temperature, a luminance profile (even, dim, busy, spotty), and a family
  // of room archetypes. The far window average and the room fade-in both carry the tint, so the
  // transition compounds the identity instead of revealing one global room set.
  float culture = fract( vBuilding * 7.31 );
  vec3 glassTint = culture < 0.25 ? vec3( 1.0, 0.84, 0.66 )
    : ( culture < 0.5 ? vec3( 0.7, 0.83, 1.0 ) : ( culture < 0.75 ? vec3( 0.62, 1.0, 0.88 ) : vec3( 1.0, 0.72, 0.4 ) ) );
  float tempLean = culture < 0.25 ? 0.2 : ( culture < 0.5 ? 0.74 : ( culture < 0.75 ? 0.6 : 0.06 ) );
  vec3 cultureGlow = mix( vec3( 1.0 ), glassTint, 0.45 );
  float profile = floor( fract( vBuilding * 13.7 + 0.37 ) * 4.0 );
  float litScale = profile < 0.5 ? 1.0 : ( profile < 1.5 ? 0.5 : ( profile < 2.5 ? 1.5 : 0.85 ) );
  float brightScale = profile < 0.5 ? 1.0 : ( profile < 1.5 ? 0.7 : ( profile < 2.5 ? 1.0 : 1.35 ) );
  float blockGate = profile < 1.5 ? 0.52 : ( profile < 2.5 ? 0.42 : 0.7 );

  // --- concrete ---------------------------------------------------------------------------------
  // Vertical structural ribs: a deep groove with a lighter arris, the brutalist read.
  float ribWave = abs( fract( vSurf.x / uRibSpacing ) - 0.5 ) * 2.0;
  float groove = smoothstep( 0.78, 0.97, ribWave );
  float arris = smoothstep( 0.62, 0.76, ribWave ) * ( 1.0 - groove );
  // Floor-slab banding on the window pitch.
  float slabWave = abs( fract( vSurf.y / cellSize.y + 0.5 ) - 0.5 ) * 2.0;
  float slab = smoothstep( 0.84, 0.99, slabWave ) * detail;

  float grain = skyValueNoise( vSurf * 0.07 + faceOffset * 0.013 ) * ( 0.5 + 0.5 * ( 1.0 - detail ) );
  if ( detail > 0.0 ) grain += skyValueNoise( vSurf * 0.31 ) * 0.5 * detail;
  vec3 concrete = vTint * uConcreteLevel * ( 0.78 + 0.44 * grain );
  concrete *= 1.0 - 0.52 * groove * vIsSide - 0.22 * slab * vIsSide;
  concrete += vTint * uConcreteLevel * 0.35 * arris * vIsSide;
  // Sky bounce, strongest high up where the overcast is actually visible. A roof faces straight at
  // the overcast and so catches far more of it than a facade — without that the view down the
  // canyon is a single black mass instead of stepped roof planes.
  // R14 darkness pass: the sky fill is a trace, not a light (operator: too much ambient).
  float skyBounce = ( 0.08 + 0.42 * smoothstep( 0.1, 1.0, vUp ) ) * mix( 1.0, 0.6, vIsSide );
  concrete += uConcreteAmbient * skyBounce;
  // Roofs are gravel and plant decking: matte, so they take none of the facade's rib relief.
  concrete *= mix( 0.9, 1.0, vIsSide );
  // One world light direction shades broad faces and their bevels.
  float faceShade = boxSurfaceDiffuse( surfaceNormal );
  concrete *= faceShade;
  // Roofs take the procedural albedo instead of the flat mass tint. The sky bounce stays.
  if ( vIsSide < 0.5 ) {
    concrete = ( roofAlbedo( vSurf, vFaceHalf, vTint, vSeed, vBuilding, viewDepth, uProjScale, 4.0 * uConcreteLevel ) + uConcreteAmbient * skyBounce ) * faceShade;
  }
  // T5b: an urban ground deck top is the street surface, not a roof. Avenue masses have no street numbers.
  if ( vStreetGrid.x > 0.5 && vIsSide < 0.5 && surfaceNormal.y > 0.5 && abs( vDeckFrame.w - 1.0 ) < 0.5 ) {
    float deckWidth = 2.0 * vFaceHalf.x;
    StreetLots lots = streetLots( vSurf, deckWidth, vStreetGrid );
    // T5d: dark wet asphalt. The base takes a small share of the albedo and of the sky bounce, so the level
    // between the lamp pools stays low. The lamp pools add the light.
    concrete = ( URBAN_STREET_BASE_GAIN * urbanStreetAlbedo( lots, vSurf, vec3( 1.0 ), deckWidth, vStreetGrid, uProjScale / viewDepth, viewDepth )
      + URBAN_STREET_AMBIENT_GAIN * uConcreteAmbient * skyBounce ) * faceShade;
  }

  // T12g: a deck side face is dark concrete. The district tint stays on the deck top only, so a height
  // step between two districts shows no bright tint on its edge.
  // T15a: the side face is a retaining wall. Vertical ribs stand every 8 m (0.3 m wide, faded to their
  // average when the rib is under about 1.5 px). The wall stays dark: URBAN_DECK_SIDE_LUMA.
  if ( vStreetGrid.x > 0.5 && vIsSide > 0.5 && abs( vDeckFrame.w - 1.0 ) < 0.5 ) {
    float ribDistM = abs( fract( vSurf.x / 8.0 + 0.5 ) - 0.5 ) * 8.0;
    float rib = ( 1.0 - smoothstep( 0.15, 0.3, ribDistM ) ) * roofDetailFade( 0.3 * uProjScale / viewDepth );
    concrete = vec3( ${URBAN_DECK_SIDE_LUMA.toFixed(4)} ) * ( 0.85 + 0.3 * grain ) * ( 1.0 - 0.35 * rib ) * faceShade;
  }

  // --- T7-3 strata -----------------------------------------------------------------------------
  // LOW GRIME (< ~600 m): warm brown, stained by vertical runs of soot, ledges and AC boxes;
  // MID CITY: as before; HIGH PRISTINE (> ~1800 m): clean, pale, cool, smooth mega-slab faces with
  // large panel joints.
  float grime = 1.0 - smoothstep( 420.0, 780.0, vWorldPos.y );
  float pristine = smoothstep( 1750.0, 2250.0, vWorldPos.y );
  // These terms have no contribution outside the grime stratum.
  if ( grime * vIsSide > 0.0 ) {
    float stain = skyValueNoise( vec2( vSurf.x * 0.11 + vSeed * 13.0, vSurf.y * 0.008 ) );
    float soot = skyValueNoise( vec2( vSurf.x * 0.4, vSurf.y * 0.05 ) + faceOffset * 0.02 );
    vec3 grimeTone = vec3( 0.62, 0.45, 0.31 ) * uConcreteLevel * 2.4 * ( 0.45 + 0.75 * stain ) * ( 0.7 + 0.5 * soot );
    float ledge = smoothstep( 0.86, 0.94, cellLocal.y ) * ( 1.0 - smoothstep( 0.97, 1.0, cellLocal.y ) );
    float acBox = step( 0.72, skyHash12( cell * vec2( 1.3, 0.7 ) + faceOffset ) )
      * step( 0.2, cellLocal.x ) * step( cellLocal.x, 0.55 ) * step( 0.55, cellLocal.y ) * step( cellLocal.y, 0.86 );
    grimeTone += vec3( 0.5, 0.4, 0.3 ) * uConcreteLevel * ( ledge * 1.6 + acBox * 1.2 ) * detail;
    // R16 ambient III: the grime floor drops (0.4 -> 0.28).
    concrete = mix( concrete, grimeTone * 0.28 + uConcreteAmbient * 0.15, grime * vIsSide );
  }
  // R14: tiny linear values still land at 40-50/255 after ACES + sRGB; the base tones are the real
  // 'ambient', so they go near black and the emissives carry the frame.
  // R16: pristine glass/concrete a further ~30% down.
  vec3 cleanTone = vec3( 0.005, 0.0056, 0.0078 ) * ( 0.92 + 0.08 * grain ) + uConcreteAmbient * 0.15;
  float joint = max(
    1.0 - smoothstep( 0.0, 0.6, abs( fract( vSurf.x / 36.0 ) - 0.5 ) * 36.0 - 17.4 ),
    1.0 - smoothstep( 0.0, 0.6, abs( fract( vSurf.y / 48.0 ) - 0.5 ) * 48.0 - 23.4 )
  ) * fineDetail;
  // Reduce unresolved material fill. Keep the resolved surface level.
  cleanTone *= ( 1.0 - 0.35 * joint ) * mix( 0.5, 1.0, detail );
  concrete = mix( concrete, cleanTone * ( 0.55 + 0.45 * faceShade ), pristine * vIsSide );

  // R12: the structural bands are a darker, smoother concrete with a thin lit soffit line under each.
  float bandRow = mod( floor( pane.bayId.y + vSeed * 37.0 ), 12.0 );
  concrete *= mix( 1.0, 0.55, step( bandRow, 1.4 ) * vIsSide );
  // Top band: a plain, slightly darker concrete. The cornice stripe under it is lighter.
  concrete *= mix( 1.0, 0.78, topBand );
  concrete *= mix( 1.0, 1.3, cornice );

  // --- wet reflection ---------------------------------------------------------------------------
  // Rain-slick facades: a grazing-angle sheen, broken into vertical runnels and heavier low down
  // where the water has had further to run.
  float fresnel = pow( 1.0 - clamp( dot( surfaceNormal, viewDir ), 0.0, 1.0 ), 4.0 );
  float runnel = skyHash11( floor( vSurf.x / 2.6 ) + vSeed * 131.0 + vFaceId * 17.0 );
  float wet = mix( 0.42, smoothstep( 0.58, 1.0, runnel ), fineDetail )
    * mix( 1.0, wetMicrodetail( vWorldPos, vSeed ), fineDetail )
    * ( 0.3 + 0.7 * ( 1.0 - smoothstep( 0.0, 0.45, vUp ) ) );
  // Overcast reflection is neutral. Local signs supply the colored reflection below.
  vec3 sheen = vec3( dot( uWetTint, vec3( 0.2126, 0.7152, 0.0722 ) ) * 0.12 );
  vec3 wetSheen = sheen * fresnel * ( 0.2 + 0.8 * wet ) * vIsSide * paneStepMask * ( 1.0 - 0.6 * smoothstep( 1750.0, 2250.0, vWorldPos.y ) ) * 0.45;

  // Roofs: a faint reflection of the sky tint, stronger at grazing angles. Walls keep their own sheen.
  wetSheen += uWetTint * ( 0.05 * ( 0.2 + 0.8 * fresnel ) * ( 1.0 - vIsSide ) );

  // T7 mass: a contact shadow along the foot of every box (under terraces, crowns, seam blocks) —
  // the deep recesses that make stacked massing read as weight, not decals.
  float footHeight = vSurf.y + vFaceHalf.y;
  float legacyFoot = mix( ${SKYRIVER_CONTACT_AO.legacyMinimum.toFixed(2)}, 1.0,
    smoothstep( 0.0, ${SKYRIVER_CONTACT_AO.legacyHeightM.toFixed(1)}, footHeight ) );
  float tunedFoot = mix( ${SKYRIVER_CONTACT_AO.tunedMinimum.toFixed(2)}, 1.0,
    smoothstep( 0.0, ${SKYRIVER_CONTACT_AO.tunedHeightM.toFixed(1)}, footHeight ) );
  float contactFoot = mix( legacyFoot, tunedFoot, uContactAllowed );
  float topEdgeDistance = max( vFaceHalf.y - vSurf.y, 0.0 );
  float topEdge = 1.0 - ${SKYRIVER_CONTACT_AO.topEdgeDarken.toFixed(2)}
    * ( 1.0 - smoothstep( 0.0, ${SKYRIVER_CONTACT_AO.topEdgeWidthM.toFixed(1)}, topEdgeDistance ) ) * uContactAllowed;
  float contactAo = mix( 1.0, contactFoot * topEdge, vIsSide );

  // Combined non-emissive material: C0 reference, C1 proposed with family, edge, weather response
  vec3 matC0 = ( concrete + wetSheen ) * contactAo;
  float q = quantizeMaterialSeed( vMaterial );
  float matFamily, matB, matW, matF, matEdge;
  vec3 matChroma;
  structureMaterialProfile( q, vFaceId, matFamily, matB, matW, matF, matEdge, matChroma );
  vec3 matC1 = ( concrete * matChroma + wetSheen * matChroma * ( 1.0 + 0.05 * matW ) ) * contactAo;
  // T12i: an urban deck top is the street surface. It takes no material chroma, no family gain and no
  // material gain. Every deck top gets the same neutral asphalt at the shared base gain.
  bool urbanDeckTop = vStreetGrid.x > 0.5 && vIsSide < 0.5 && surfaceNormal.y > 0.5 && abs( vDeckFrame.w - 1.0 ) < 0.5;
  vec3 color = urbanDeckTop ? matC0 * ${STRUCTURE_MATERIAL_BASE_GAIN.toFixed(2)} : normalizeFamilyMaterial( matC0, matC1, matB, matW, matF, matFamily );
  vec3 materialBase = color;

  // A soft screen-width catch keeps distant masses separate after the metric bevel fades.
  vec2 hazeEdgePixels = max( vFaceHalf - abs( vSurf ), vec2( 0.0 ) )
    / max( fwidth( vSurf ), vec2( 1e-4 ) );
  float hazeEdge = 1.0 - smoothstep( 0.6, 6.0, min( hazeEdgePixels.x, hazeEdgePixels.y ) );
  hazeEdge *= smoothstep( 150.0, 500.0, viewDepth ) * vEmissionAllowed;
  hazeEdge *= mix( 0.45, 1.0, smoothstep( 0.3, 0.7, grain ) );
  vec3 edgeAir = vec3( 0.55, 0.64, 0.72 ) * hazeEdge * 0.006;
  color += edgeAir;
  materialBase += edgeAir;

  // Hero blade light: coloured spill on the concrete around each giant sign, and the windows behind
  // and beside it go dark so the sign owns its patch of wall.
  vec3 heroSpill = vec3( 0.0 );
  float heroShadow = 0.0;
  // R50 skyscraper architectural archetypes: volumetric hero haze state
  float volViewRange = skyriverVolumetricRangeWeight( viewDepth );
  vec3 volHeroSpill = vec3( 0.0 );
  // R50 skyscraper architectural archetypes end.
  for ( int i = 0; i < HERO_MAX; i ++ ) {
    if ( i >= uHeroCount ) break;
    vec4 blade = uHeroBlades[ i ];
    vec3 nearest = vec3( blade.x, clamp( vWorldPos.y, blade.y - blade.w, blade.y + blade.w ), blade.z );
    float d = length( vWorldPos - nearest );
    float response = localAreaLight( max( blade.w * 48.0, 1.0 ), d );
    if ( response > 0.0 ) { heroSpill += uHeroColors[ i ] * response * lightBreakup( vWorldPos, blade.x * 0.01 + blade.z * 0.007 ); }
    heroShadow = max( heroShadow, response * uHeroWeight[ i ] );
    // R50 skyscraper architectural archetypes: single-loop volumetric hero haze accumulation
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
  }
  color += heroSpill * 0.2 * contactAo;
  // T7 wet sheen: the rain-slick facade mirrors the nearest giant sign's colour at grazing angles.
  vec3 wetSpill = heroSpill / ( 1.0 + length( heroSpill ) )
    * ( 0.3 + 0.7 * wet ) * paneStepMask;
  color += wetSpill * fresnel * 0.65 * vIsSide * contactAo;
  // R50 skyscraper architectural archetypes: volumetric hero haze and altitude density apply
  if ( volViewRange > 0.0 ) {
    float altDensityNorm = clamp( volumeDensity( vWorldPos.y ) / VOL_DENSITY_LOW, 0.0, 1.5 );
    vec3 volHeroTerm = volHeroSpill * volViewRange * ( 0.65 + 0.35 * altDensityNorm ) * contactAo;
    color += volHeroTerm;
    materialBase += volHeroTerm;
  }
  // R50 skyscraper architectural archetypes end.

  // --- window grid ------------------------------------------------------------------------------
  // Coarse blocks gate whole stacks dark, so the lit windows stay sparse and clustered instead of
  // speckling evenly over every slab.
  float blockHash = skyHash12( floor( pane.bayId / vec2( 4.0, 7.0 ) ) + faceOffset * 0.37 );
  float blockLive = step( blockGate, blockHash );

  float sd = pane.sd;
  // R12: no glass in the structural bands (spandrel), computed again below for the lit gate.
  float bandFloor = mod( floor( pane.bayId.y + vSeed * 37.0 ), 12.0 );
  sd = mix( sd, 1.0, step( bandFloor, 1.4 ) * vIsSide );
  float paneAa = max( 0.012, 0.5 * fwidth( sd ) );
  float glass = ( 1.0 - smoothstep( -paneAa, paneAa, sd ) ) * vIsSide * blockLive * paneStepMask;
  // Soft halo: the glow the wet haze smears around every lit pane.
  float halo = ( 1.0 - smoothstep( -0.02, 0.3, sd ) ) * vIsSide * blockLive * paneStepMask;

  float paneHash = skyHash12( pane.bayId + faceOffset );
  // Dark at street level, brightest through the mid-high floors, thinning again at the parapet.
  // T7-3 strata: the grime is crowded with small warm lit rooms (and carries city light down into
  // the void), the mid city is as before, the pristine heights are nearly dark glass.
  // R12 deck glow: below ~120 m (the service deck and the wall feet) the rooms crowd and burn warm.
  float deckZone = 1.0 - smoothstep( 70.0, 160.0, vWorldPos.y );
  // R16 ambient III: the deck and void glow thinned (0.24 -> 0.1, 0.06 -> 0.04): their far average
  // was the warm fill lifting the low half of the lap.
  float litShare = ( mix( 0.14, 0.1, smoothstep( 300.0, 900.0, vWorldPos.y ) ) * ( 1.0 - 0.8 * pristine ) + 0.1 * deckZone
    + 0.04 * ( 1.0 - smoothstep( -600.0, 0.0, vWorldPos.y ) ) ) * litScale;
  // T7-2 lit runs: a floor lights in runs of 3-9 panes (an office, a corridor) sharing one colour
  // temperature, with the odd dark pane inside a run. Per-pane hashing read as confetti noise.
  float runLength = 3.0 + floor( skyHash12( vec2( pane.bayId.y, faceOffset.x ) ) * 7.0 );
  float runId = floor( ( pane.bayId.x + floor( skyHash11( pane.bayId.y * 7.3 + faceOffset.y ) * 9.0 ) ) / runLength );
  float runHash = skyHash12( vec2( runId, pane.bayId.y ) + faceOffset * 1.31 );
  // Permanent rooms and visiting room runs share the original mean occupancy.
  // Each run has its own 32–80 second cycle. Adjacent rooms do not switch together.
  float residentRun = step( 1.0 - litShare * 0.86, runHash );
  float visitingRun = step( 1.0 - litShare * 1.85, runHash ) * ( 1.0 - residentRun );
  float roomVisit = 0.0;
  if ( visitingRun > 0.5 && vIsSide > 0.5 && vEmissionAllowed > 0.5 ) {
    float roomPhase = fract( uTime / ( 32.0 + runHash * 48.0 ) + runHash * 31.7 );
    roomVisit = smoothstep( 0.04, 0.07, roomPhase ) * ( 1.0 - smoothstep( 0.34, 0.37, roomPhase ) );
  }
  float lit = ( residentRun + visitingRun * roomVisit ) * step( 0.12, paneHash ) * 0.97;
  // R43c part 2 — vertical density gradient: real buildings are not equally lit to the roof.
  // Each face thins and dims its lit floors toward a seeded crown, so neighbours end their lit
  // runs at different heights. heightFrac is the pane height within its own facade face.
  float heightFrac = clamp( ( vSurf.y + vFaceHalf.y ) / max( 2.0 * vFaceHalf.y, 0.001 ), 0.0, 1.0 );
  float crownTaper = windowDensityTaper( heightFrac, skyHash11( vSeed * 13.7 + 0.5 ) );
  lit *= step( skyHash11( paneHash * 3.7 + 11.0 ), crownTaper );
  // R43c part 2 — podium / base treatment: lower floors form an active, brightly lit podium.
  float podiumTaper = podiumBaseTaper( heightFrac, skyHash11( vSeed * 19.3 + 0.7 ) );
  lit = min( 1.0, lit * podiumTaper );

  // --- R12 tower shape hierarchy -----------------------------------------------------------------
  // Structural bands: every ~12 floors (per-tower phase) a floor-and-a-half of dark spandrel with
  // no windows. Between bands, each zone of a tower is either a lit zone or a dark-glass run, so a
  // tower reads as stacked shapes in depth rather than one even noise of windows. Mid-city lit
  // fraction drops to about half (the dark zones), the grime stays crowded.
  float floorIndex = floor( pane.bayId.y + vSeed * 37.0 );
  float bandPhase = mod( floorIndex, 12.0 );
  float structuralBand = step( bandPhase, 1.4 ) * vIsSide;
  float zone = floor( floorIndex / 12.0 );
  // R16 ambient III: fewer crowded grime zones (0.35 -> 0.15): at play distance their fine grid of
  // lit rooms averaged into a warm grey floor over the whole low half of the lap.
  float zoneLit = step( 0.5 - 0.15 * grime, skyHash12( vec2( zone, vSeed * 71.0 + vFaceId ) ) );
  lit *= zoneLit * ( 1.0 - structuralBand ) * paneStepMask;
  // T15a: a stage facade near the street keeps lit windows in its first floors above the deck. The share is
  // URBAN_NEAR_LIT_SHARE_HOT in neon-market (5) and velvet-terraces (8), and URBAN_NEAR_LIT_SHARE_OTHER elsewhere.
  // The hash is time-free, so the share does not change with the visiting-room cycle. Above URBAN_NEAR_LIT_BAND_M
  // the rule is off and the zone gate decides again.
  if ( vIsSide > 0.5 && vStreetGrid.x > 0.5 && abs( vDeckFrame.w - 2.0 ) < 0.5 ) {
    float nearAbove = vWorldPos.y - streetDeckY( vDistrict );
    float nearHot = max( step( abs( vDistrict - 5.0 ), 0.5 ), step( abs( vDistrict - 8.0 ), 0.5 ) );
    float nearShare = mix( URBAN_NEAR_LIT_SHARE_OTHER, URBAN_NEAR_LIT_SHARE_HOT, nearHot );
    float nearHash = skyHash12( pane.bayId * vec2( 1.7, 2.9 ) + faceOffset * 0.61 + vec2( 23.0, 7.0 ) );
    float nearLit = step( 1.0 - nearShare, nearHash ) * 0.97;
    lit = max( lit, nearLit * step( 0.0, nearAbove ) * step( nearAbove, URBAN_NEAR_LIT_BAND_M ) );
  }

  // Colour temperature, per run: mostly warm interior light, some cold office pale, sparse neon.
  float tempHash = skyHash11( runHash * 311.7 + vSeed * 53.0 );
  // Grime rooms are sodium and warm; pristine panes are cold.
  tempHash = mix( mix( tempHash, tempHash * 0.45, grime ), 0.55 + 0.4 * tempHash, pristine );
  // R16: each building leans its window temperatures toward its culture.
  tempHash = mix( tempHash, tempLean, 0.4 );
  // T6R: a wider spread of colour temperatures, so lit panes read as rooms, not as one decal.
  // T7-5: saturated temperatures — near-white panes read as grey glare under ACES and bloom.
  vec3 sodium = vec3( 1.0, 0.42, 0.1 );
  vec3 warm = vec3( 1.0, 0.6, 0.24 );
  vec3 pale = vec3( 0.5, 0.68, 1.0 );
  vec3 cold = vec3( 0.25, 0.5, 1.0 );
  vec3 neonCyan = vec3( 0.22, 0.95, 1.0 );
  vec3 neonMagenta = vec3( 1.0, 0.24, 0.72 );
  vec3 paneColor = sodium;
  paneColor = mix( paneColor, warm, step( 0.18, tempHash ) );
  paneColor = mix( paneColor, pale, step( 0.48, tempHash ) );
  paneColor = mix( paneColor, cold, step( 0.7, tempHash ) );
  paneColor = mix( paneColor, neonCyan, step( 0.86, tempHash ) );
  paneColor = mix( paneColor, neonMagenta, step( 0.94, tempHash ) );
  paneColor *= cultureGlow;

  float brightness = ( 0.45 + 0.55 * skyHash11( runHash * 71.3 + 2.0 ) ) * ( 0.85 + 0.15 * paneHash ) * brightScale;
  brightness *= crownTaper;
  brightness *= podiumTaper;
  // R43c part 2 — sky terraces at setbacks: an illuminated band marking designed massing breaks.
  float terraceTaper = skyTerraceTaper( heightFrac, skyHash11( vSeed * 29.1 + 0.3 ) );
  brightness *= terraceTaper;
  // R43c part 2 — setback tiers: stepped massing breaks that give each tower distinct volumetric tiers.
  float setbackTier = setbackTiersTaper( heightFrac, skyHash11( vSeed * 37.3 + 0.9 ) );
  brightness *= setbackTier;
  // R43c part 2 — shaft taper: a narrowing taper toward the top that gives towers visual height.
  float shaftTaper = shaftTaperFactor( heightFrac, skyHash11( vSeed * 43.1 + 0.4 ) );
  brightness *= shaftTaper;
  // R43c part 2 — crown vocabulary: seeded roofline signatures with penthouse, stepped cap, or lantern lighting.
  float crownVocab = crownVocabularyTaper( heightFrac, skyHash11( vSeed * 47.9 + 0.9 ) );
  brightness *= crownVocab;
  // R43c part 2 — fins and pilasters: vertical ribs at edges and bays providing edge separation.
  float uFrac = clamp( ( vSurf.x + vFaceHalf.x ) / max( 2.0 * vFaceHalf.x, 0.001 ), 0.0, 1.0 );
  float finPilaster = finsPilastersTaper( uFrac, skyHash11( vSeed * 53.3 + 0.3 ) );
  brightness *= finPilaster;
  // R50 skyscraper architectural archetypes: 5 distinct megacity styles per building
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
  // R17 crown readability: on the landmark towers the top 60 m of every stage is a dark band (no
  // lit panes), so the crown rim's light separates cleanly from the facade texture below it.
  float crownGap = ( 1.0 - step( 0.02, distance( vTint, uMegaTint ) ) ) * ( 1.0 - smoothstep( 50.0, 64.0, vFaceHalf.y - vSurf.y ) ) * vIsSide;
  lit *= 1.0 - crownGap;
  lit *= 1.0 - topBand;
  float glassRaw = ( 1.0 - smoothstep( -paneAa, paneAa, sd ) ) * paneStepMask;
  float interiorDepthMix = interiorDepthWeight( viewDepth, uInteriorFade );
  float roomHash = skyHash12( pane.roomId * vec2( 1.7, 2.3 ) + faceOffset * 0.71 );
  float dimShare = mix( ${SKYRIVER_INTERIOR_DIM_SHARE.mid.toFixed(2)}, ${SKYRIVER_INTERIOR_DIM_SHARE.grime.toFixed(2)}, grime );
  dimShare = mix( dimShare, ${SKYRIVER_INTERIOR_DIM_SHARE.pristine.toFixed(2)}, pristine );
  float dim = ( 1.0 - lit ) * step( 1.0 - dimShare, skyHash11( roomHash * 53.0 + 11.0 ) ) * ( 1.0 - topBand );
  float screen = step( 0.7, skyHash11( roomHash * 19.0 ) );
  float screenActive = screen * ( 1.0 - grime ) * ( 1.0 - pristine );

  vec3 d = normalize( vWorldPos - cameraPosition );
  float grazingFade = smoothstep( 0.1, 0.3, - dot( d, vNormalW ) );
  float S = clamp( uInteriorStrength * interiorDepthMix * grazingFade * vIsSide * vEmissionAllowed * nameBayInteriorMask, 0.0, 1.0 );
  float furnitureDepthMix = interiorDepthWeight( viewDepth, vec2( 0.4 * uInteriorFade.x, uInteriorFade.x ) );
  float furniturePixelMix = smoothstep( 4.0, 10.0, cellPixels );
  float F = clamp( S * furnitureDepthMix * furniturePixelMix, 0.0, 1.0 );
  float fRatio = F / max( S, 1e-4 );
  // R50 skyscraper architectural archetypes: gradual 3-tier room LOD fade-in
  // The room ramps follow the fade band. Full detail holds to the fade start. The shell silhouette
  // reaches past the fade end, so rooms still read as rooms at flight distance.
  float lod2ShellDepth = 1.0 - smoothstep( 0.65 * uInteriorFade.x, 2.0 * uInteriorFade.y, viewDepth );
  float lod2ShellPixels = smoothstep( 1.1, 3.2, cellPixels );
  float lod2Shell = lod2ShellDepth * lod2ShellPixels;
  S = clamp( uInteriorStrength * lod2Shell * grazingFade * vIsSide * vEmissionAllowed * nameBayInteriorMask, 0.0, 1.0 );
  float lod1MidDepth = 1.0 - smoothstep( uInteriorFade.x, 1.2 * uInteriorFade.y, viewDepth );
  float lod1MidPixels = smoothstep( 1.8, 4.4, cellPixels );
  float lod1Mid = lod1MidDepth * lod1MidPixels;
  float lod0NearDepth = 1.0 - smoothstep( uInteriorFade.x, uInteriorFade.y, viewDepth );
  float lod0NearPixels = smoothstep( 2.6, 6.8, cellPixels );
  float lod0Near = lod0NearDepth * lod0NearPixels;
  fRatio = clamp( 0.34 * lod1Mid + 0.66 * lod0Near, 0.0, 1.0 );
  vec3 r50InteriorNatural = vec3( 0.0 );
  float r50InteriorChromaMix = 0.0;
  // R50 skyscraper architectural archetypes end.

  // T5b: 1 on an urban facade, 0 on an avenue facade and on every roof.
  float urbanGate = step( URBAN_FIRST_DISTRICT, vDistrict ) * vIsSide;
  float screenBlueRoom = interiorScreenBlueEnergy( interiorDepthMix, screenActive, dim, uInteriorStrength ) * vIsSide * paneStepMask;
  float screenBluePane = screenBlueRoom * glassRaw;
  vec3 resolved = paneColor * ( lit * brightness ) * ( glass + halo * 0.28 ) * ( 1.0 - heroShadow );
  resolved += interiorScreenMean( interiorPaneScreenInput( screenBluePane * ( 1.0 - heroShadow ) ) );

  // --- T7-4 interiors: within uInteriorFade of the camera, the glass shows a traced room. -----------
  if ( S > 0.001 && glassRaw > 0.001 ) {
    vec3 ray = vec3( dot( d, vTangentW ) / pane.roomSize.x, d.y / pane.roomSize.y, - dot( d, vNormalW ) / ROOM_DEPTH_M );
    // Strata pick the room set: grime 0-9, mid 10-21, pristine 22-31 (dithered at the borders).
    float bandPick = vWorldPos.y + ( skyHash11( roomHash * 91.0 ) - 0.5 ) * 160.0;
    // R16: each stratum's set includes the new archetypes (grime + noodle, laundry, workshop; mid +
    // server, karaoke, gym, grow; pristine + gallery, server), and each building draws from its own
    // family of 5 consecutive archetypes in that set.
    float setSize = bandPick < 600.0 ? 13.0 : ( bandPick > 1800.0 ? 12.0 : 16.0 );
    float k = mod( floor( vBuilding * 97.0 ) + floor( roomHash * 5.0 ), setSize );
    float room = bandPick < 600.0
      ? ( k < 10.0 ? k : ( k < 10.5 ? 33.0 : ( k < 11.5 ? 35.0 : 39.0 ) ) )
      : ( bandPick > 1800.0
        ? ( k < 10.0 ? 22.0 + k : ( k < 10.5 ? 38.0 : 32.0 ) )
        : ( k < 12.0 ? 10.0 + k : ( k < 14.5 ? 32.0 + 2.0 * ( k - 12.0 ) : 37.0 ) ) );
    float mirror = step( 0.5, skyHash11( roomHash * 37.0 + 3.0 ) );
    float depth01;
    vec3 roomColor = traceRoom( pane.uv, ray, room, mirror, fRatio, depth01 );
    // Existing lit runs stay intact. Non-screen dim lamps keep their pane tint.
    vec3 screenSource = interiorScreenSource( interiorDepthMix, sin( uTime * 7.0 + roomHash * 40.0 ) );
    vec3 dimLight = mix( paneColor * 0.55, screenSource, screenActive );
    // Pristine floors: only the thin cool ceiling light lines are on.
    dimLight = mix( dimLight, vec3( 0.55, 0.75, 1.0 ) * 0.08, pristine );
    // Exposure is set against the facade's 0.55 window scale below: lit rooms read as rooms, dim
    // rooms as lamp-lit silhouettes, dark rooms as shapes in the city's spill light.
    vec3 roomLight = paneColor * ( lit * blockLive * brightness * 7.0 ) + dimLight * dim * 5.5
      + vec3( ${SKYRIVER_INTERIOR_DARKROOM_SPILL[0].toFixed(2)}, ${SKYRIVER_INTERIOR_DARKROOM_SPILL[1].toFixed(2)}, ${SKYRIVER_INTERIOR_DARKROOM_SPILL[2].toFixed(2)} ) * glassTint * mix( 1.0, 0.25, pristine );
    // The glass colour sits over the whole room (the building's culture), not only its lamps.
    vec3 interior = roomColor * roomLight * glassTint;
    vec3 screenAtlas = roomColor * screenSource * ( screenActive * dim * 5.5 * ( 1.0 - pristine ) ) * glassTint;
    interior -= screenAtlas;
    vec3 matchedScreenMean = interiorScreenMean( interiorPaneScreenInput( screenBlueRoom ) );
    // Start at the pane mean, then reveal atlas detail as the room resolves.
    interior += mix( matchedScreenMean, screenAtlas, fRatio );
    // Keep grazing glass sheen low.
    interior += sheen * fresnel * ${SKYRIVER_INTERIOR_SHEEN_GAIN.toFixed(2)};
    vec3 resolvedInterior = ( interior * glassRaw + paneColor * ( lit * blockLive * brightness ) * halo * 0.1 ) * ( 1.0 - heroShadow );
    resolved = mix( resolved, resolvedInterior, S );
    // Spider-Man 3D interior LOD: close-up room presence, task-lit bays, and true room chroma
    float closeRoomLod = clamp( 0.42 * lod1Mid + 0.58 * lod0Near, 0.0, 1.0 );
    float litFloor = mix( brightness, max( brightness, 0.62 ), closeRoomLod );
    float nightShift = ( 1.0 - lit ) * ( 1.0 - dim ) * blockLive * step( 0.44, skyHash11( roomHash * 79.0 + 5.0 ) );
    float tempPick = skyHash11( roomHash * 43.0 + floorIndex * 0.17 );
    vec3 warmBulb = vec3( 1.0, 0.75, 0.45 );
    vec3 coolTube = vec3( 0.74, 0.88, 1.0 );
    vec3 taskHue = tempPick < 0.58 ? warmBulb : ( tempPick < 0.86 ? coolTube : vec3( 0.45, 0.82, 1.0 ) );
    vec3 liveRoomLight = mix( warmBulb, coolTube, step( 0.55, tempPick ) ) * ( lit * blockLive * litFloor * 3.8 )
      + mix( warmBulb * 0.72, screenSource * 2.4, screenActive ) * ( dim * 1.65 )
      + taskHue * ( nightShift * closeRoomLod * 0.95 )
      + vec3( 0.28, 0.36, 0.52 ) * ( closeRoomLod * ( 0.78 + 0.55 * fresnel ) );
    vec3 richRoom = roomColor * liveRoomLight * mix( vec3( 1.0 ), glassTint, 0.42 );
    vec3 glassSkyRefl = mix( vec3( 0.010, 0.018, 0.032 ), vec3( 0.036, 0.058, 0.095 ), clamp( d.y * 0.5 + 0.5, 0.0, 1.0 ) );
    richRoom += glassSkyRefl * ( 0.18 + 0.82 * fresnel ) * closeRoomLod + sheen * fresnel * 0.12;
    r50InteriorNatural = ( richRoom * glassRaw + paneColor * ( lit * blockLive * brightness ) * halo * 0.08 ) * ( 1.0 - heroShadow );
    r50InteriorChromaMix = S * clamp( 0.32 + 0.68 * closeRoomLod, 0.0, 1.0 );
    // Spider-Man 3D interior LOD end.
  }
  // R22: ONE equal-luminance recolour of the finished pane-and-room emission. Atlas colour, room
  // light, glass tint, screen light and the R19.7 fade are already inside resolved, so the old
  // sodium / cold / neon pane chroma is replaced by neutral light with a weak district tint without
  // touching occupancy, window runs, room detail, screen energy or any fade.
  resolved = skyriverDistrictTint( resolved, vDistrict, DISTRICT_PANE_SATURATION );
  // One palette owns panes, silhouette rooms, furniture lamps and screens through every fade.
  resolved = recolourWindow(resolved, windowPaletteUnit(vWindowPalette, roomHash), uDistrictColour);
  // T7-5 pristine glass: the curtain wall reflects the cool night sky at grazing angles.
  // R14: a hint only — at 0.02-0.065 linear this sheet covered every high tower in 40-70/255 grey.
  color += vec3( 0.003, 0.006, 0.012 ) * glassRaw * pristine * ( 0.25 + 0.75 * fresnel ) * vIsSide * paneStepMask;
  materialBase += vec3( 0.003, 0.006, 0.012 ) * glassRaw * pristine * ( 0.25 + 0.75 * fresnel ) * vIsSide * paneStepMask;
  // What the grid averages out to once it stops resolving: lit share times mean pane brightness,
  // in the mean pane colour. Distant walls read as a dim glow rather than a field of sparks.
  // R12: the far average keeps the zone and band structure, so distant towers read as shapes.
  vec3 averaged = vec3( 0.86, 0.72, 0.56 ) * cultureGlow * ( litShare * 0.3 * blockLive * vIsSide * zoneLit * ( 1.0 - structuralBand ) );
  // T7: dimmer panes — under bloom they compete with the signage otherwise.
  // T7-5 value range: emissives carry the frame — panes at 2x the T7 level.
  // Pristine heights stay calm: their panes run at a third of the mid-city level.
  // R14: the far-field window average (a uniform fill) is cut; resolved panes keep their punch.
  // R16 ambient III: the unresolved fill is cut again (0.55 -> 0.3; it is ambient, not a light) and
  // the resolved panes and rooms take the emissive gain of the exposure trade.
  averaged += interiorScreenMean( interiorAverageScreenInput( screenBluePane ) );
  // The same rule for the unresolved mean, so the room fade boundary does not cross a warm average.
  averaged = skyriverDistrictTint( averaged, vDistrict, DISTRICT_PANE_SATURATION );
  averaged = recolourWindow(averaged, windowPaletteMean(vWindowPalette), uDistrictColour);
  averaged = mix( averaged, urbanChromaKeep( averaged, URBAN_PANE_GAIN ), urbanGate );
  // R50 skyscraper architectural archetypes: far average occupancy
  averaged *= archFarOcc * 0.28 * ( 1.0 - topBand );
  vec3 districtAnchoredInterior = mix(
    r50InteriorNatural,
    skyriverDistrictTint( r50InteriorNatural, vDistrict, DISTRICT_PANE_SATURATION ),
    0.30
  );
  vec3 paletteHarmonizedInterior = mix( districtAnchoredInterior, resolved * 0.92, 0.20 );
  resolved = mix( resolved * 0.48, paletteHarmonizedInterior, r50InteriorChromaMix );
  // R50 skyscraper architectural archetypes end.
  // T5c: an urban pane narrower than about 1.5 px fades to its average, so no single pixel is a pane.
  float urbanPaneFade = smoothstep( 1.0, 1.6, cellPixels * 2.0 * vWindowCell.z );
  float detailMix = mix( detail, detail * urbanPaneFade, urbanGate );
  // T5b/T5c: an urban pane is lit at URBAN_PANE_LEVEL of its T5b emission at every distance. Its emission
  // sits on the tone curve's shoulder otherwise, so it reads as white. Beyond the interior range (factor
  // 1 - S) the palette hue is also kept after the tone curve.
  float urbanFar = urbanGate * ( 1.0 - S );
  resolved = mix( resolved, urbanChromaKeep( resolved, URBAN_PANE_GAIN ), urbanFar ) * mix( 1.0, URBAN_PANE_LEVEL, urbanGate );
  // T5c: the room tracing multiplies the light by about seven, so the level alone does not bound a pane. The knee does.
  resolved = urbanPaneKnee( resolved, urbanGate );
  // T5c: urban glass is dim and tinted by the district palette, so a facade reads as rows of panes
  // with frames. It is present only where the pane resolves.
  color += windowPaletteMean( vWindowPalette ) * URBAN_DIM_GLASS * urbanFar * glassRaw * urbanPaneFade * ( 1.0 - heroShadow ) * vEmissionAllowed;
  color += mix( averaged * ( 1.0 - heroShadow ) * ${SKYRIVER_INTERIOR_AVERAGE_GAIN.toFixed(2)}, resolved * EMISSIVE_GAIN, detailMix ) * 1.55 * ( 1.0 - 0.65 * pristine ) * paneStepMask * vEmissionAllowed;

  // R43b: retain the complete light sum and rotate only material chroma.
  float materialProtection = materialChromaProtection( materialBase, color );
  // T12i: an urban deck top takes no chroma rotation.
  if ( urbanDeckTop ) materialProtection = 1.0;
  if ( materialProtection < 1.0 ) {
    float materialRetainedY;
    color += rotateMaterialChroma( materialBase, matFamily, materialProtection, materialRetainedY ) - materialBase;
  }

  // T15a: a stage facade point with no glass (a tier edge band) is a wall, not a hole. It takes a dark panel surface:
  // joints every URBAN_WALL_PANEL_M, a darker plinth below 1.2 m, and faint streaks from the top. All stay below
  // 0.03 display luminance without lamp light. Each feature fades to its average when it is under about 1.5 px.
  float panelNoGlass = step( 0.5, vStreetGrid.x ) * vIsSide * step( abs( vDeckFrame.w - 2.0 ), 0.5 ) * ( 1.0 - paneStepMask );
  if ( panelNoGlass > 0.0 ) {
    float pxm = uProjScale / viewDepth;
    float panelU = fract( vSurf.x / URBAN_WALL_PANEL_M );
    float jointM = min( panelU, 1.0 - panelU ) * URBAN_WALL_PANEL_M;
    float jointLine = 1.0 - smoothstep( 0.03, 0.06, jointM );
    float joint = mix( 0.2, jointLine, roofDetailFade( 0.05 * pxm ) );
    float footM = max( vWorldPos.y - streetDeckY( vDistrict ), 0.0 );
    float plinth = ( 1.0 - smoothstep( 1.1, 1.3, footM ) ) * roofDetailFade( 1.2 * pxm );
    float fromTop = vFaceHalf.y - vSurf.y;
    float streak = skyValueNoise( vec2( vSurf.x * 1.7, vSurf.y * 0.08 ) ) * ( 1.0 - smoothstep( 0.0, 25.0, fromTop ) );
    vec3 panel = vec3( 0.010 ) * ( 0.85 + 0.3 * grain ) * ( 1.0 - 0.35 * joint ) * ( 1.0 - 0.4 * plinth ) * ( 1.0 + 0.25 * streak ) * faceShade;
    color = mix( color, panel, panelNoGlass );
  }
  // T5c: an urban deck top gets its lamp pools. A stage facade gets the light of the same lamp field at its
  // foot, which falls with height. Both are added after the material chroma step, in the lamp colour.
  if ( vStreetGrid.x > 0.5 && vIsSide < 0.5 && surfaceNormal.y > 0.5 && abs( vDeckFrame.w - 1.0 ) < 0.5 ) {
    float deckWidth = 2.0 * vFaceHalf.x;
    StreetLots lots = streetLots( vSurf, deckWidth, vStreetGrid );
    // T12a: the puddles hold the mirror highlights and a faint sky reflection. Dry asphalt has neither.
    float puddleMask = smoothstep( 0.42, 0.7, skyValueNoise( vWorldPos.xz * 0.05 ) );
    vec3 deckLampRgb = streetLampRgb( vDistrict );
    color += urbanLampField( lots, vSurf, vStreetGrid.w, deckLampRgb, streetAccentRgb( vDistrict ),
      urbanDeckKey(), URBAN_LAMP_DECK_GAIN * urbanSpacingGain( vStreetGrid.w ), 0.0, 1.0, urbanStreetGlint( viewDir, puddleMask ) );
    color += deckLampRgb * URBAN_GLINT_SKY_GAIN * puddleMask * ( 0.25 + 0.75 * fresnel );
  }
  // T15a: a deck side face of an urban deck takes the same wash, measured down from the deck top, and a line of light
  // along its top edge at URBAN_SIDE_TOP_LINE_SHARE of the lamp pool peak.
  bool urbanSideDeck = vStreetGrid.x > 0.5 && vIsSide > 0.5 && abs( vDeckFrame.w - 1.0 ) < 0.5;
  if ( urbanGate > 0.0 && vStreetGrid.x > 0.5 && ( abs( vDeckFrame.w - 2.0 ) < 0.5 || urbanSideDeck ) ) {
    vec2 foot = vWorldPos.xz - vDeckFrame.xy;
    // T15a: the wash is the light of the lit street 3 m in front of the wall, in the wall's outward direction. It
    // follows the pools that light the street, so a facade far from a lamp still takes the street's light.
    vec2 outward = normalize( vNormalW.xz + vec2( 1e-5 ) );
    vec2 probe = foot + outward * URBAN_FACADE_PROBE_M;
    StreetLots wall = streetLots( probe, vDeckFrame.z, vStreetGrid );
    float heightM = urbanSideDeck ? max( streetDeckY( vDistrict ) - vWorldPos.y, 0.0 ) : max( vWorldPos.y - streetDeckY( vDistrict ), 0.0 );
    // T15e: one rule for every urban district. The wash is URBAN_FACADE_WASH_SHARE times ( 0.5 times the mean lamp
    // level of the deck + 0.5 times the lamp field at the probe ), in the lamp colour, times the height fall.
    // The probe field is taken at zero height (fall one), and the fall is applied once, below.
    vec3 washRgb = streetLampRgb( vDistrict );
    float washGain = URBAN_LAMP_DECK_GAIN * urbanSpacingGain( vStreetGrid.w );
    vec3 probeLight = urbanLampField( wall, probe, vStreetGrid.w, washRgb, streetAccentRgb( vDistrict ),
      urbanDeckKey(), washGain, 0.0, 0.0, urbanStreetGlint( viewDir, 0.0 ) );
    vec3 meanLight = washRgb * washGain * urbanLampCellMean( vStreetGrid.w ) * ( 1.0 - URBAN_LAMP_OFF_SHARE );
    color += URBAN_FACADE_WASH_SHARE * urbanFacadeWash( heightM ) * ( 0.5 * meanLight + 0.5 * probeLight );
  }
  if ( urbanSideDeck ) {
    float topLine = 1.0 - smoothstep( 0.1, 0.6, vFaceHalf.y - vSurf.y );
    float poolPeakGain = URBAN_LAMP_DECK_GAIN * urbanSpacingGain( vStreetGrid.w ) * URBAN_LAMP_POOL_PEAK;
    color += streetLampRgb( vDistrict ) * poolPeakGain * URBAN_SIDE_TOP_LINE_SHARE * topLine;
  }
  color = skyriverDistanceGrade( color, viewDepth, 0.0 );
  // R50 skyscraper architectural archetypes: tower district haze rim and volumetric beam envelope
  vec3 colorBeforeFixture = color;
  // R50 skyscraper architectural archetypes end.
  color += fixtureSurfaceLight( vWorldPos, surfaceNormal );
  // R50 skyscraper architectural archetypes: apply beam gain scale and district haze rim
  if ( volViewRange > 0.0 ) {
    float altDensityNorm = clamp( volumeDensity( vWorldPos.y ) / VOL_DENSITY_LOW, 0.0, 1.5 );
    vec3 fixtureContribution = color - colorBeforeFixture;
    color += fixtureContribution * ( ( uEnvBeamGain - 1.0 ) * volViewRange );
    color += uEnvDistrictTint * ( uEnvScatterGain * 0.004 * fresnel * volViewRange * altDensityNorm * contactAo );
  }
  // R50 skyscraper architectural archetypes end.
  // Aviation lights: steady red dots at the four corners of a roof on masses taller than 600 m.
  // Only about 30 percent of such masses carry them, so they stay sparse.
  float aviationRoof = ( 1.0 - vIsSide ) * step( 600.0, vMassHeight ) * step( 0.7, skyHash11( vBuilding * 57.1 + vSeed * 3.0 ) )
    * ( 1.0 - smoothstep( 0.8, 1.6, length( vFaceHalf - abs( vSurf ) ) ) );
  color += vec3( 1.0, 0.06, 0.04 ) * 2.2 * aviationRoof;
  gl_FragColor = vec4( max( color, vec3( 0.0 ) ), 1.0 );

${SKYRIVER_OUTPUT_APPLY_GLSL}
  #include <fog_fragment>
  // The landmark wash follows the drawn stage rim and closes at 200 m.
  float megaMatch = 1.0 - step( 0.02, distance( vTint, uMegaTint ) );
  if ( megaMatch > 0.5 ) {
    float wash = 0.0;
    for ( int i = 0; i < 4; i ++ ) {
      vec4 m = uMegaWash[ i ];
      float dxz = length( vWorldPos.xz - m.xy );
      wash = max( wash, m.w * step( dxz, m.z * 1.5 ) );
    }
    // The drawn stage rim is 6 m wide. Its center is 2.5 m above the stage top.
    // The rim center is 1.3 m outside the facade. Face bounds are the uploaded stage bounds.
    float ledgeHeight = max( vFaceHalf.y - vSurf.y + 2.5, 0.0 );
    float roofEdge = max( min( vFaceHalf.x - abs(vSurf.x), vFaceHalf.y - abs(vSurf.y) ), 0.0 );
    float ledgeDistance = mix( length(vec2(roofEdge + 1.3, 2.5)), length(vec2(1.3, ledgeHeight)), vIsSide );
    float ledgeArea = max( vFaceHalf.x * 2.0 * 6.0, 1.0 );
    float ledgeResponse = localAreaLight( ledgeArea, ledgeDistance )
      * lightBreakup( vWorldPos, vSeed );
    float face = vIsSide * ledgeResponse * 0.3;
    // Saturated cool cyan-blue: a coloured floodlight, so the landmark is colour as well as light.
    vec3 washColor = vec3( 0.12, 0.55, 1.0 ) * face + vec3( 0.5, 0.8, 1.0 ) * ( 1.0 - vIsSide ) * ledgeResponse * 0.5;
    #ifdef USE_FOG
      float through = pow( max( 1.0 - skyriverFogFactor(), 0.0 ), 0.3 );
    #else
      float through = 1.0;
    #endif
    // Close by, the wash eases off so the face keeps its windows instead of reading as a flat slab.
    float near = 0.35 + 0.65 * smoothstep( 250.0, 900.0, vFogDepth );
    // R50 skyscraper architectural archetypes: restrain landmark floodlight wash
    wash *= 0.22;
    // R50 skyscraper architectural archetypes end.
    // R22 keeps the face and roof source roles at equal luminance.
    gl_FragColor.rgb += skyriverDistrictTint( washColor * wash * through * near * EMISSIVE_GAIN,
      vDistrict, DISTRICT_WASH_SATURATION );
  }
}
`;

// --- R16 far-city impostor cards ------------------------------------------------------------------
// Each far tower is a crossed pair of alpha-tested quads (from the card base up to the tower's top),
// sampling one baked silhouette of impostorAtlas.ts: the crown section at the top, then the body
// tile repeated down the card on a metric scale. Per-layer dim and haze grade the depth.

const IMPOSTOR_VERTEX = /* glsl */ `
attribute vec4 aCard;   // variant, layer, u flip, R22 colour district

varying vec2 vCardUv;
varying vec2 vCardSize; // width, height, metres
varying float vVariant;
varying float vCardLayer;
varying float vCardDistrict;

#include <fog_pars_vertex>

void main() {
  vec3 transformed = vec3( position );
  vCardUv = vec2( aCard.z > 0.5 ? 1.0 - uv.x : uv.x, uv.y );
  vCardSize = vec2( length( instanceMatrix[ 0 ].xyz ), length( instanceMatrix[ 1 ].xyz ) );
  vVariant = aCard.x;
  vCardLayer = aCard.y;
  vCardDistrict = aCard.w;
  vec4 mvPosition = modelViewMatrix * ( instanceMatrix * vec4( transformed, 1.0 ) );
  #include <fog_vertex>
  gl_Position = projectionMatrix * mvPosition;
}
`;

const IMPOSTOR_FRAGMENT = /* glsl */ `
uniform sampler2D uAtlas;
uniform vec3 uLayerDim;
uniform vec3 uLayerHaze;
uniform float uEmissive;

varying vec2 vCardUv;
varying vec2 vCardSize;
varying float vVariant;
varying float vCardLayer;
varying float vCardDistrict;

#include <fog_pars_fragment>
${SKYRIVER_OUTPUT_PARS_GLSL}
${SKYRIVER_STRUCTURE_MATERIAL_GLSL}
${WINDOW_PALETTE_GLSL}
${SKYRIVER_DISTANCE_GRADE_GLSL}
${URBAN_CHROMA_GLSL}

#define CARD_COLUMNS ${IMPOSTOR_COLUMNS.toFixed(1)}
#define CARD_ROWS ${IMPOSTOR_ROWS.toFixed(1)}
#define CROWN_PX ${IMPOSTOR_CROWN_PX.toFixed(1)}
#define BODY_PX ${IMPOSTOR_BODY_PX.toFixed(1)}
#define CELL_H ${(IMPOSTOR_CROWN_PX + IMPOSTOR_BODY_PX).toFixed(1)}

void main() {
  // Metres down from the card's top, in card widths: the crown section first, then the body tile.
  float down = ( 1.0 - vCardUv.y ) * vCardSize.y / max( vCardSize.x, 1.0 );
  float crownW = CROWN_PX / ( CELL_H / 8.0 );
  float bodyW = BODY_PX / ( CELL_H / 8.0 );
  // Pixel row in the cell, continuous (for the mip gradient) and wrapped (for the lookup).
  float rowCont = down < crownW ? down / crownW * CROWN_PX : CROWN_PX + ( down - crownW ) / bodyW * BODY_PX;
  float row = down < crownW ? rowCont : CROWN_PX + mod( rowCont - CROWN_PX, BODY_PX );
  float variant = floor( vVariant );
  float cardQ = floor( fract( vVariant ) * 65536.0 );
  float column = mod( variant, CARD_COLUMNS );
  float cellRow = floor( variant / CARD_COLUMNS );
  vec2 uvCont = vec2( ( column + clamp( vCardUv.x, 0.01, 0.99 ) ) / CARD_COLUMNS, 1.0 - ( cellRow * CELL_H + rowCont ) / ( CELL_H * CARD_ROWS ) );
  vec2 uv = vec2( uvCont.x, 1.0 - ( cellRow * CELL_H + row ) / ( CELL_H * CARD_ROWS ) );
  // Gradients from the unwrapped coordinate: no smeared seam where the body tile repeats.
  vec4 card = textureGrad( uAtlas, uv, dFdx( uvCont ), dFdy( uvCont ) );
  if ( card.a < 0.5 ) discard;
  // Keep the far silhouette. Only the upper cap's sampled emission is dark.
  card.rgb *= 1.0 - smoothstep( 0.90, 0.92, vCardUv.y );
  float dim = vCardLayer < 1.5 ? uLayerDim.x : ( vCardLayer < 2.5 ? uLayerDim.y : uLayerDim.z );
  float haze = vCardLayer < 1.5 ? uLayerHaze.x : ( vCardLayer < 2.5 ? uLayerHaze.y : uLayerHaze.z );
  // Windows a little under the R15 boxes' level: on a card every lit window resolves as a dot.
  // R22: the baked card carries the old warm / cold window chroma. Desaturating the sampled
  // emission at equal luminance keeps its silhouette, its sampled brightness and its alpha test.
  vec3 cardBase0 = vec3( 0.004, 0.005, 0.007 );
  float cardFamily, cardB, cardW, cardF, cardEdge;
  vec3 cardChroma;
  structureMaterialProfile( cardQ, 0.0, cardFamily, cardB, cardW, cardF, cardEdge, cardChroma );
  vec3 cardBase1 = cardBase0 * cardChroma;
  vec3 cardBase = normalizeFamilyMaterial( cardBase0, cardBase1, cardB, cardW, cardF, cardFamily );
  float cardPalette = windowPaletteCodeFromQ(cardQ, vCardDistrict);
  vec3 cardWindow = recolourWindow(skyriverDistrictTint( card.rgb * 1.1 * dim * uEmissive, vCardDistrict, DISTRICT_FAR_CARD_SATURATION ),
    windowPaletteMean(cardPalette), uDistrictColour);
  // T5b: urban far cards keep their palette hue after the tone curve. Avenue cards are unchanged.
  vec3 color = cardBase + mix( cardWindow, urbanChromaKeep( cardWindow, URBAN_PANE_GAIN ), step( URBAN_FIRST_DISTRICT, vCardDistrict ) );
  color = skyriverDistanceGrade( color, vFogDepth, vCardLayer < 2.5 ? 0.55 : 0.7 );
  gl_FragColor = vec4( color, 1.0 );
${SKYRIVER_OUTPUT_APPLY_GLSL}
  #include <fog_fragment>
  #ifdef USE_FOG
    // Deeper layers sink further into the haze than distance alone gives them. This uLayerHaze mix
    // is independent of the shared analytic fog, so R23's opaque bypass has to gate it as well —
    // otherwise a far card would still be hazed inside the stage that marches its absorption.
    gl_FragColor.rgb = mix( gl_FragColor.rgb, skyriverFogColor(), haze * skyriverFogBypassGate() );
  #endif
}
`;

/**
 * The far-card fragment source, exported so a node check can assert that R23's opaque analytic
 * bypass also gates this card's INDEPENDENT uLayerHaze mix. That term does not go through
 * `fog_fragment`, so bypassing the shared fog alone would leave far cards hazed inside the very
 * stage that marches their absorption.
 */
export const SKYRIVER_IMPOSTOR_FRAGMENT_SOURCE = IMPOSTOR_FRAGMENT;

/** Card base altitude, metres: below every wall foot the haze hides; cards run from here to the top. */
const IMPOSTOR_BASE_Y = -600;


/** Two crossed unit quads (x in [-0.5, 0.5], y in [0, 1]): one along the canyon, one across it. */
function buildCardGeometry(): THREE.BufferGeometry {
  const geometry = new THREE.BufferGeometry();
  const position = new Float32Array([
    -0.5, 0, 0, 0.5, 0, 0, 0.5, 1, 0, -0.5, 1, 0,
    0, 0, -0.5, 0, 0, 0.5, 0, 1, 0.5, 0, 1, -0.5,
  ]);
  const uv = new Float32Array([0, 0, 1, 0, 1, 1, 0, 1, 0, 0, 1, 0, 1, 1, 0, 1]);
  geometry.setAttribute('position', new THREE.BufferAttribute(position, 3));
  geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geometry.setIndex([0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7]);
  return geometry;
}

// --- trim shader ----------------------------------------------------------------------------------

const TRIM_VERTEX = /* glsl */ `
uniform float uTime;
attribute float aSeed;
attribute float aKind;
attribute vec3 aSize;
attribute float aDistrict; // R22 colour district, from this trim owner's canyon anchor
attribute float aMaterial;
attribute float aTerraceSurface;
flat varying float vTerraceSurface;

varying vec3 vTrimLocal;
varying vec3 vNormalW;
varying vec3 vWorldPos;
varying float vSeed;
varying float vKind;
varying vec3 vSizeM;
varying float vDistrict;
flat varying float vMaterial;
flat varying vec4 vActivity;

${BOX_SURFACE_VARYINGS_GLSL}

#include <fog_pars_vertex>

void main() {
  vec3 transformed = vec3( position );
${BOX_SURFACE_VERTEX_GLSL}
  vTrimLocal = transformed;
  vSizeM = aSize;
  vSeed = aSeed;
  vKind = aKind;
  vTerraceSurface = aTerraceSurface;
  vDistrict = aDistrict;
  vMaterial = aMaterial;

  // These clocks use only instance data. Keep them out of the fragment shader.
  vActivity = vec4( -30.0, 0.0, 1.0, 0.2 );
  if ( aSeed >= 0.64 && ( ( aKind > 0.5 && aKind < 1.5 ) || ( aKind > 4.5 && aKind < 6.5 ) ) ) {
    float serviceLength = max( aSize.x, max( aSize.y, aSize.z ) ) + 60.0;
    vActivity.x = fract( uTime * 9.0 / serviceLength + aSeed * 13.0 ) * serviceLength - 30.0;
  }
  if ( aKind < 0.5 ) {
    float beaconPhase = fract( uTime * 0.22 + aSeed * 7.0 );
    vActivity.y = ( 1.0 - smoothstep( 0.015, 0.07, abs( beaconPhase - 0.12 ) ) )
      + ( 1.0 - smoothstep( 0.015, 0.07, abs( beaconPhase - 0.30 ) ) );
  }
  if ( aKind > 6.5 && aKind < 7.5 && aSeed >= 0.7 ) {
    float balconyPhase = fract( uTime / ( 38.0 + aSeed * 29.0 ) + aSeed * 19.0 );
    float balconyVisit = smoothstep( 0.03, 0.06, balconyPhase ) * ( 1.0 - smoothstep( 0.68, 0.71, balconyPhase ) );
    vActivity.z = 0.18 + 1.2 * balconyVisit;
  }
  if ( aKind > 1.5 && aKind < 2.5 && aSeed >= 0.4 ) {
    float statusPhase = fract( uTime * 0.16 + aSeed * 23.0 );
    vActivity.w = 0.2 + 0.8 * ( 1.0 - smoothstep( 0.10, 0.16, statusPhase ) );
  }

  vec4 world = modelMatrix * instanceMatrix * vec4( transformed, 1.0 );
  vWorldPos = world.xyz;
  vNormalW = normalize( mat3( modelMatrix ) * ( mat3( instanceMatrix ) * normal ) );

  vec4 mvPosition = modelViewMatrix * ( instanceMatrix * vec4( transformed, 1.0 ) );
  #include <fog_vertex>
  gl_Position = projectionMatrix * mvPosition;
}
`;

const TRIM_FRAGMENT = /* glsl */ `
${SKYRIVER_FIXTURE_LIGHT_GLSL}
#define EMISSIVE_GAIN ${SKYRIVER_EMISSIVE_GAIN.toFixed(4)}
uniform float uTime;
uniform vec3 uConcreteAmbient;
uniform vec3 uWetTint;
uniform float uConcreteLevel;

varying vec3 vTrimLocal;
varying vec3 vNormalW;
varying vec3 vWorldPos;
varying float vSeed;
varying float vKind;
varying vec3 vSizeM;
varying float vDistrict;
flat varying float vMaterial;
flat varying float vTerraceSurface;
flat varying vec4 vActivity;

${BOX_SURFACE_VARYINGS_GLSL}

#include <fog_pars_fragment>
${SKYRIVER_OUTPUT_PARS_GLSL}
${SKYRIVER_HASH_GLSL}
${SKYRIVER_DISTRICT_COLOUR_GLSL}
${SKYRIVER_STRUCTURE_MATERIAL_GLSL}
${BOX_SURFACE_FRAGMENT_GLSL}
// R50 skyscraper architectural archetypes: unified volumetric surface lighting
${SKYRIVER_VOLUMETRIC_SURFACE_GLSL}
${SKYRIVER_VOLUME_DENSITY_GLSL}
// R50 skyscraper architectural archetypes end.

void main() {
  vec3 viewDir = normalize( cameraPosition - vWorldPos );
  vec3 surfaceNormal = boxSurfaceNormal( vNormalW, 0.14, 1.0 );
  // Metres along the instance's longest axis: the run of a gantry or the rise of a mast.
  float longest = max( vSizeM.x, max( vSizeM.y, vSizeM.z ) );
  float run = vSizeM.y >= longest - 0.001
    ? ( vTrimLocal.y + 0.5 ) * vSizeM.y
    : ( vSizeM.z >= longest - 0.001 ? ( vTrimLocal.z + 0.5 ) * vSizeM.z : ( vTrimLocal.x + 0.5 ) * vSizeM.x );

  float grain = skyValueNoise( vec2( run * 0.25, vSeed * 40.0 ) );
  vec3 base = vec3( 0.26, 0.27, 0.29 ) * uConcreteLevel * ( 0.7 + 0.6 * grain );
  base += uConcreteAmbient * 0.2;
  base *= boxSurfaceDiffuse( surfaceNormal );

  float fresnel = pow( 1.0 - clamp( dot( surfaceNormal, viewDir ), 0.0, 1.0 ), 4.0 );
  base += uWetTint * fresnel * 0.2;

  float matFamily, matB, matW, matF, matEdge;
  vec3 matChroma;
  structureMaterialProfile(quantizeMaterialSeed(vMaterial), 0.0,
    matFamily, matB, matW, matF, matEdge, matChroma);
  vec3 color = normalizeFamilyMaterial(base, base * matChroma, matB, matW, matF, matFamily);

  // Gantry (1) and cantilever (5): a line of amber deck lights spaced every ~6 m down the run.
  float isGantry = ( step( 0.5, vKind ) * ( 1.0 - step( 1.5, vKind ) ) )
    + ( step( 4.5, vKind ) * ( 1.0 - step( 5.5, vKind ) ) );
  float lamp = 1.0 - smoothstep( 0.0, 0.12, abs( fract( run / 6.0 ) - 0.5 ) );
  float lampLive = step( 0.25, skyHash11( floor( run / 6.0 ) + vSeed * 83.0 ) );
  // Selected service decks show a slow light sequence within their existing lamps.
  float serviceSweep = 1.0 - smoothstep( 3.0, 18.0, abs( run - vActivity.x ) );
  float serviceLevel = mix( 1.0, 0.76 + 0.54 * serviceSweep, step( 0.64, vSeed ) );
  // R22 small lamp: neutral at the same luminance, amber only where the dock owns the light.
  color += skyriverDistrictLamp( vec3( 1.0, 0.68, 0.33 ) * ( isGantry * lamp * lampLive * serviceLevel * 0.9 * EMISSIVE_GAIN ), vDistrict );

  // Antenna: a slow aircraft-warning beacon at the mast head.
  float isAntenna = 1.0 - step( 0.5, vKind );
  float head = smoothstep( 0.86, 1.0, vTrimLocal.y + 0.5 );
  float blink = vActivity.y;
  color += vec3( 1.0, 0.16, 0.12 ) * ( isAntenna * head * blink * 1.5 * EMISSIVE_GAIN );

  // Rib (3): darker recess shading toward the facade, a lit arris on the outer edge.
  float isRib = step( 2.5, vKind ) * ( 1.0 - step( 3.5, vKind ) );
  color *= 1.0 - 0.35 * isRib * smoothstep( 0.2, -0.5, vTrimLocal.y );

  // Floor band (4): a strip of light along the soffit, in long hashed runs, warm or cold.
  float isBand = step( 3.5, vKind ) * ( 1.0 - step( 4.5, vKind ) );
  float soffit = step( vNormalW.y, -0.5 );
  float runLive = step( 0.35, skyHash11( floor( run / 22.0 ) + vSeed * 57.0 ) );
  vec3 bandLight = mix( vec3( 1.0, 0.72, 0.42 ), vec3( 0.55, 0.85, 1.0 ), step( ${skyriverGlslFloat(SKYRIVER_TRIM_BAND_COLD_SEED)}, vSeed ) );
  float edge = smoothstep( 0.5, 0.36, abs( vTrimLocal.y ) ) * ( 1.0 - soffit );
  // R22 large accent: the long soffit strips take the district hue at equal luminance.
  color += skyriverDistrictTint( bandLight * isBand * runLive * ( soffit * 0.55 + edge * 0.15 ) * EMISSIVE_GAIN,
    vDistrict, DISTRICT_TRIM_LARGE_SATURATION );

  // T7-4 balcony (7): a stained grime slab with a warm underlight here and there.
  float isBalcony = step( 6.5, vKind ) * ( 1.0 - step( 7.5, vKind ) );
  color = mix( color, vec3( 0.07, 0.05, 0.035 ) * ( 0.7 + 0.6 * grain ) + uConcreteAmbient * 0.15, isBalcony );
  float underLit = step( 0.72, skyHash11( floor( run / 7.0 ) + vSeed * 31.0 ) ) * step( vNormalW.y, -0.5 );
  color += skyriverDistrictLamp( vec3( 1.0, 0.62, 0.3 ) * underLit * isBalcony * vActivity.z * 0.5 * EMISSIVE_GAIN, vDistrict );
  // Railing (8): vertical bars every ~0.4 m and a top rail, painted on the thin rail box.
  float isRailing = step( 7.5, vKind ) * ( 1.0 - step( 8.5, vKind ) );
  float bars = step( 0.62, fract( run / 0.42 ) );
  float topRail = smoothstep( 0.38, 0.46, vTrimLocal.y );
  color = mix( color, mix( vec3( 0.02, 0.018, 0.016 ), vec3( 0.16, 0.13, 0.1 ), max( bars, topRail ) ), isRailing );

  // R11 flood (9): emissive cool-white floodlight strip, pulsing slowly at the spire tip.
  float isFlood = step( 8.5, vKind );
  float tip = smoothstep( 0.85, 1.0, vTrimLocal.y + 0.5 ) * step( 100.0, vSizeM.y );
  // R22: the floodlight strip is a large district accent; its red spire-tip warning is a separate
  // term and is never recoloured.
  vec3 floodStrip = skyriverDistrictTint(
    vec3( 0.75, 0.85, 1.05 ) * ( 1.0 + 0.5 * step( 50.0, vSizeM.y ) ) * ( 0.85 + 0.15 * sin( uTime * 1.3 + vSeed * 6.28 ) ) * EMISSIVE_GAIN,
    vDistrict, DISTRICT_TRIM_LARGE_SATURATION );
  vec3 floodWarning = vec3( 3.0, 0.4, 0.3 ) * tip * ( 0.5 + 0.5 * sin( uTime * 2.0 ) ) * EMISSIVE_GAIN;
  color = mix( color, floodStrip + floodWarning, isFlood );

  // Skybridge (6): a dark mass with a ribbon of cold windows on each side and blue underlights.
  float isBridge = step( 5.5, vKind ) * ( 1.0 - step( 6.5, vKind ) );
  float sideFace = step( 0.5, abs( vNormalW.z ) );
  float ribbon = smoothstep( 0.12, 0.08, abs( vTrimLocal.y - 0.05 ) );
  float pane = step( 0.3, fract( run / 4.0 ) ) * step( 0.3, skyHash11( floor( run / 4.0 ) + vSeed * 19.0 ) );
  color = mix( color, color * 0.55, isBridge );
  color += skyriverDistrictTint( vec3( 0.72, 0.86, 1.0 ) * ( isBridge * sideFace * ribbon * pane * serviceLevel * 1.1 * EMISSIVE_GAIN ),
    vDistrict, DISTRICT_TRIM_LARGE_SATURATION );
  float under = step( vNormalW.y, -0.5 ) * ( 1.0 - smoothstep( 0.0, 0.1, abs( fract( run / 12.0 ) - 0.5 ) ) );
  color += vec3( 0.3, 0.6, 1.0 ) * ( isBridge * under * serviceLevel * 1.4 * EMISSIVE_GAIN );
  // R49 bridge looks: seeded lighting for kind 6. Restyled bridges cancel the common
  // light terms, including their service level, before adding their own light.
  // Top faces stay unlit in every look.
  float bridgeLook = step( 0.34, vSeed ) + step( 0.67, vSeed );
  float lookRestyle = step( 0.5, bridgeLook );
  float look1 = step( 0.5, bridgeLook ) * ( 1.0 - step( 1.5, bridgeLook ) );
  float look2 = step( 1.5, bridgeLook );
  float topFace = step( 0.5, vNormalW.y );
  float notTop = 1.0 - topFace;
  color -= skyriverDistrictTint( vec3( 0.72, 0.86, 1.0 ) * ( isBridge * lookRestyle * sideFace * ribbon * pane * serviceLevel * 1.1 * EMISSIVE_GAIN ),
    vDistrict, DISTRICT_TRIM_LARGE_SATURATION );
  color -= vec3( 0.3, 0.6, 1.0 ) * ( isBridge * lookRestyle * under * serviceLevel * 1.4 * EMISSIVE_GAIN );
  float slotLights = step( 0.3, fract( run / 3.0 ) ) * step( 0.35, skyHash11( floor( run / 3.0 ) + vSeed * 31.0 ) );
  color += skyriverDistrictTint( vec3( 1.0, 0.68, 0.33 ) * ( isBridge * look1 * sideFace * notTop * slotLights * serviceLevel * 1.1 * EMISSIVE_GAIN ),
    vDistrict, DISTRICT_TRIM_LARGE_SATURATION );
  color += vec3( 1.0, 0.62, 0.28 ) * ( isBridge * look1 * notTop * under * serviceLevel * 0.9 * EMISSIVE_GAIN );
  float arris = smoothstep( 0.42, 0.48, abs( vTrimLocal.y ) );
  color += vec3( 0.65, 0.85, 1.0 ) * ( isBridge * look2 * notTop * arris * serviceLevel * 1.1 * EMISSIVE_GAIN );
  color += vec3( 1.0, 0.16, 0.12 ) * ( isBridge * look2 * sideFace * notTop * slotLights * serviceLevel * 0.7 * EMISSIVE_GAIN );
  // Structural shadow relief on skybridges (6) and mechanical greebles (2, 3): non-emissive Warren-truss and louver recesses.
  float trussCoord = fract( run / 10.0 ) - 0.5;
  float trussDiag = abs( abs( trussCoord ) * 2.0 - ( vTrimLocal.y + 0.5 ) );
  float bridgeTruss = isBridge * sideFace * notTop * ( 1.0 - smoothstep( 0.05, 0.12, trussDiag ) );
  float bridgeAbutment = isBridge * ( 1.0 - smoothstep( 0.0, 0.12, 0.5 - abs( vTrimLocal.x ) ) );
  color *= 1.0 - clamp( bridgeTruss * 0.42 + bridgeAbutment * 0.32, 0.0, 0.62 );
  float isMechGreeble = step( 1.5, vKind ) * ( 1.0 - step( 3.5, vKind ) );
  float louverGrill = ( 1.0 - smoothstep( 0.15, 0.32, abs( fract( ( vTrimLocal.y + 0.5 ) * 9.0 ) - 0.5 ) ) )
    * step( 0.2, 0.5 - abs( vTrimLocal.x ) );
  color *= 1.0 - isMechGreeble * louverGrill * 0.35;
  // Small roof-plant indicators stay on vertical cabinet faces, below the top edge.
  float isPlant = step( 1.5, vKind ) * ( 1.0 - step( 2.5, vKind ) );
  float plantFace = step( 0.5, abs( vNormalW.z ) );
  vec2 indicatorM = ( vTrimLocal.xy - vec2( 0.28, 0.25 ) ) * vSizeM.xy;
  float indicator = 1.0 - smoothstep( 0.12, 0.32, length( indicatorM ) );
  color += vec3( 1.0, 0.37, 0.08 ) * ( isPlant * plantFace * step( 0.4, vSeed ) * indicator * vActivity.w * 1.3 * EMISSIVE_GAIN );
  color -= floodStrip * isFlood * 0.65;
  color -= skyriverDistrictTint( bandLight * isBand * runLive * ( soffit * 0.55 + edge * 0.15 ) * EMISSIVE_GAIN,
    vDistrict, DISTRICT_TRIM_LARGE_SATURATION );
  // R49 bridge looks end.

  // Terrace matter uses the city surface response without service-deck lamps.
  if ( vTerraceSurface > 0.5 ) {
    vec3 terraceBase = base * mix( vec3( 1.0 ), vec3( 0.7, 0.76, 0.8 ), step( 1.5, vTerraceSurface ) );
    color = normalizeFamilyMaterial( terraceBase, terraceBase * matChroma, matB, matW, matF, matFamily );
  }

  // R50 skyscraper architectural archetypes: capture color before fixture light
  vec3 trimColorBeforeFixture = color;
  // R50 skyscraper architectural archetypes end.
  color += fixtureSurfaceLight( vWorldPos, surfaceNormal );
  // R50 skyscraper architectural archetypes: trim searchlight beam gain and district haze rim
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
  gl_FragColor = vec4( max( color, vec3( 0.0 ) ), 1.0 );

${SKYRIVER_OUTPUT_APPLY_GLSL}
  #include <fog_fragment>
}
`;

// --- neon sign shader -----------------------------------------------------------------------------

const SIGN_VERTEX = /* glsl */ `
attribute vec3 aCentre;
attribute vec2 aNormal;   // facade normal (flat signs) or canyon axis (blades), x and z
attribute vec2 aSize;     // across, up
attribute vec3 aColor;
attribute float aKind;
attribute float aSeed;
attribute vec4 aAtlas;    // T7: lettered atlas cell (u0, v0, u1, v1); u1 <= u0 means procedural
attribute vec4 aDistrictTint; // R22: unit-luminance target hue (rgb) and its saturation (w)

varying vec2 vSignUv;     // 0..1 across the sign face; outside that range is the halo
varying vec4 vAtlas;
varying vec2 vLocal;      // metres from the sign centre
varying vec3 vSignColor;
varying float vSignKind;
varying float vSignSeed;
varying vec3 vSignNormal;
varying vec3 vWorldPos;
varying vec2 vSignSize;
varying float vMargin;
varying vec4 vDistrictTint;

#include <fog_pars_vertex>

void main() {
  vec3 normalW = normalize( vec3( aNormal.x, 0.0, aNormal.y ) );
  // The normal is axis-aligned, so the in-plane tangent is a fixed 90 degree turn in xz.
  vec3 tangent = vec3( -normalW.z, 0.0, normalW.x );
  vec3 up = vec3( 0.0, 1.0, 0.0 );

  // T6R: the quad is grown by a halo margin, so every sign spills coloured light onto the wet
  // concrete and the haze around it — the scene is lit by its signage, not just decorated with it.
  float margin = clamp( 0.6 * min( aSize.x, aSize.y ), 3.0, 36.0 );
  vec2 extent = aSize + 2.0 * margin;
  vec2 local = position.xy * extent;
  vec3 world = aCentre + tangent * local.x + up * local.y;

  vLocal = local;
  vSignUv = local / aSize + 0.5;
  vSignColor = aColor;
  vSignKind = aKind;
  vSignSeed = aSeed;
  vSignNormal = normalW;
  vSignSize = aSize;
  vMargin = margin;
  vAtlas = aAtlas;
  vDistrictTint = aDistrictTint;
  vWorldPos = world;

  vec4 mvPosition = viewMatrix * vec4( world, 1.0 );
  #ifdef USE_FOG
    vFogDepth = - mvPosition.z;
    vSkyFogHeight = world.y;
  #endif
  gl_Position = projectionMatrix * mvPosition;
}
`;

const SIGN_FRAGMENT = /* glsl */ `
#define EMISSIVE_GAIN ${SKYRIVER_EMISSIVE_GAIN.toFixed(4)}
uniform float uTime;
uniform float uIntensity;
uniform float uHalo;
uniform float uFogPenetration;

varying vec2 vSignUv;
varying vec2 vLocal;
varying vec3 vSignColor;
varying float vSignKind;
varying float vSignSeed;
varying vec3 vSignNormal;
varying vec3 vWorldPos;
varying vec2 vSignSize;
varying float vMargin;
varying vec4 vAtlas;
varying vec4 vDistrictTint;
uniform sampler2D uAtlas;

#include <fog_pars_fragment>
${SKYRIVER_OUTPUT_PARS_GLSL}
${SKYRIVER_HASH_GLSL}
${SKYRIVER_STRUCTURED_LIGHT_GLSL}
${SKYRIVER_DISTRICT_COLOUR_GLSL}

float roundedRect( vec2 uv, vec2 halfExtent, float radius ) {
  vec2 d = abs( uv - 0.5 ) - halfExtent + radius;
  return length( max( d, 0.0 ) ) + min( max( d.x, d.y ), 0.0 ) - radius;
}

/**
 * A procedural glyph: up to five hashed strokes (alternating horizontal and vertical, with hashed
 * position and extent) inside a padded cell. Reads as kanji/katakana-like lettering, never as any
 * real text, and costs a handful of ALU ops. g is 0..1 across the cell; f is the feather in cell units.
 */
float glyph( vec2 g, float seed, float f ) {
  vec2 q = ( g - 0.5 ) / 0.78 + 0.5;
  float m = 0.0;
  for ( int i = 0; i < 5; i ++ ) {
    float fi = float( i );
    float live = step( 0.22, skyHash11( seed * 17.0 + fi * 3.1 ) );
    float a = skyHash11( seed * 29.0 + fi * 5.7 );
    float b = skyHash11( seed * 41.0 + fi * 7.3 );
    float c = skyHash11( seed * 53.0 + fi * 2.9 );
    vec2 p = mod( fi, 2.0 ) < 0.5 ? q : q.yx;
    float pos = 0.08 + 0.84 * a;
    float s0 = 0.04 + 0.42 * b;
    float s1 = 0.96 - 0.42 * c;
    float d = max( abs( p.y - pos ) - 0.075, max( s0 - p.x, p.x - s1 ) );
    m = max( m, live * ( 1.0 - smoothstep( -f, f, d ) ) );
  }
  // A box frame on some glyphs (the radical-in-a-box shapes).
  float boxed = step( 0.72, skyHash11( seed * 7.7 ) );
  float frame = abs( roundedRect( q, vec2( 0.44 ), 0.02 ) ) - 0.06;
  m = max( m, boxed * ( 1.0 - smoothstep( -f, f, frame ) ) );
  return m;
}

void main() {
  vec2 fw = fwidth( vSignUv );
  float feather = max( 0.5 / max( min( vSignSize.x, vSignSize.y ), 1.0 ), max( fw.x, fw.y ) * 1.2 );
  vec2 uv = vSignUv;
  float inside = step( 0.0, uv.x ) * step( uv.x, 1.0 ) * step( 0.0, uv.y ) * step( uv.y, 1.0 );

  float mask;
  float rows;
  if ( vSignKind < 0.5 ) {
    // Banner / blade: a vertical column of square glyph cells, like vertical kanji signage.
    rows = clamp( floor( vSignSize.y / vSignSize.x * 0.92 ), 2.0, 12.0 );
    float row = floor( uv.y * rows );
    vec2 cell = vec2( ( uv.x - 0.5 ) * 1.1 + 0.5, fract( uv.y * rows ) );
    float g = glyph( cell, row + vSignSeed * 131.0, feather * rows * 1.2 );
    float frame = 1.0 - smoothstep( -feather, feather, abs( roundedRect( uv, vec2( 0.47, 0.49 ), 0.03 ) ) - 0.012 );
    mask = max( g, frame );
  } else if ( vSignKind < 1.5 ) {
    // Panel: a lit tube border around a line of square glyph cells.
    rows = clamp( floor( vSignSize.x / vSignSize.y * 0.85 ), 2.0, 12.0 );
    float column = floor( uv.x * rows );
    vec2 cell = vec2( fract( uv.x * rows ), ( uv.y - 0.5 ) * 1.25 + 0.5 );
    float g = glyph( cell, column + vSignSeed * 97.0, feather * rows * 1.2 );
    float frame = 1.0 - smoothstep( -feather, feather, abs( roundedRect( uv, vec2( 0.485, 0.46 ), 0.1 ) ) - 0.02 );
    mask = max( g, frame );
  } else {
    // Outline: a hollow lit frame.
    rows = 1.0;
    float sd = abs( roundedRect( uv, vec2( 0.42, 0.38 ), 0.1 ) ) - 0.05;
    mask = 1.0 - smoothstep( -feather * 2.0, feather * 2.0, sd );
  }
  // Once the glyphs stop resolving, settle to their average coverage instead of shimmering.
  float glyphPixels = 1.0 / max( max( fw.x, fw.y ) * rows, 1e-5 );
  mask = mix( 0.5, mask, smoothstep( 3.0, 9.0, glyphPixels ) ) * inside;
  // T7: real lettering from the boot-drawn atlas (signAtlas.ts) replaces the hashed strokes. The
  // back face of a double-sided blade reads unmirrored, as a real two-faced sign does.
  if ( vAtlas.z > vAtlas.x ) {
    vec2 cell = clamp( uv, 0.0, 1.0 );
    if ( !gl_FrontFacing ) cell.x = 1.0 - cell.x;
    mask = texture2D( uAtlas, mix( vAtlas.xy, vAtlas.zw, cell ) ).r * inside;
  }

  // T7-2 halo: a radial (elliptical) falloff from the sign centre, faded to zero before the quad
  // edge — the T7 rectangle-distance spill read as glowing cards.
  vec2 q = vLocal / ( vSignSize * 0.5 + vMargin * 0.5 );
  vec2 edge = abs( vLocal ) / ( vSignSize * 0.5 + vMargin );
  float edgeFade = ( 1.0 - smoothstep( 0.65, 0.95, edge.x ) ) * ( 1.0 - smoothstep( 0.65, 0.95, edge.y ) );
  float halo = exp( - dot( q, q ) * 1.4 ) * edgeFade * ( 1.0 - inside * 0.5 )
    * ( 1.0 + 1.25 * ( lightBreakup( vWorldPos, vSignSeed ) - 1.0 ) );
  float plate = inside * 0.03;

  // Signs are double-sided: blades are seen from both canyon directions. Grazing views dim, but
  // never to nothing — the halo is volumetric, not a decal.
  vec3 viewDir = normalize( cameraPosition - vWorldPos );
  float facing = abs( dot( vSignNormal, viewDir ) );
  float angle = 0.3 + 0.7 * pow( facing, 0.5 );

  // A few tubes flicker; the rest breathe.
  float flickering = step( 0.9, skyHash11( vSignSeed * 29.0 + 5.0 ) );
  float flicker = mix(
    1.0 + 0.05 * sin( uTime * 2.3 + vSignSeed * 6.2831853 ),
    0.45 + 0.55 * step( 0.4, skyHash11( floor( uTime * 9.0 ) + vSignSeed * 7.0 ) ),
    flickering
  );

  // Tube core: where the lettering saturates it runs white-hot, the glow around it keeps the hue.
  // T7-5: keep the tubes saturated — ACES and bloom already push the cores toward white.
  vec3 hot = mix( vSignColor * vSignColor * 1.2, vec3( 1.0 ), 0.06 * smoothstep( 0.8, 1.0, mask ) );
  // R13: a big sign near the camera covers a lot of screen; ease its core and halo with proximity so
  // bloom does not wash it to white (keeps the R12 saturation discipline at sign-wall scale).
  #ifdef USE_FOG
    float signNear = mix( 0.72, 1.0, smoothstep( 120.0, 600.0, vFogDepth ) );
  #else
    float signNear = 1.0;
  #endif
  vec3 color = ( hot * mask * angle * uIntensity + vSignColor * ( plate + halo * uHalo * 0.85 ) ) * signNear * EMISSIVE_GAIN;
  // R22: the district hue replaces the chroma of the COMPLETE emission at equal linear luminance.
  // Core, halo, plate, facing angle, proximity ease and intensity are all already inside color;
  // an aColor change alone could not hold the luminance, because the core squares RGB and the
  // white-hot blend adds a neutral term on top of it.
  color = skyriverDistrictEmission( color, vDistrictTint.rgb, vDistrictTint.w );
  gl_FragColor = vec4( color * flicker, 1.0 );

  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #ifdef USE_FOG
    // Additive: the haze swallows distant signs rather than tinting them — but light carries further
    // than concrete, so the attenuation is a softened curve.
    gl_FragColor.rgb *= pow( max( 1.0 - skyriverFogFactor(), 0.0 ), uFogPenetration );
  #endif
}
`;

/**
 * The four city shader sources, exported so a node check can assert the R22 colour paths exist
 * without a GL context: which contributions are recoloured, which terms are deliberately left
 * alone (the red warnings, the blue skybridge underlight), and that no path tints a factor in
 * succession instead of recolouring the finished contribution once.
 */
export const SKYRIVER_CITY_SHADER_SOURCE = Object.freeze({
  towerVertex: TOWER_VERTEX,
  towerFragment: TOWER_FRAGMENT,
  trimVertex: TRIM_VERTEX,
  trimFragment: TRIM_FRAGMENT,
  signVertex: SIGN_VERTEX,
  signFragment: SIGN_FRAGMENT,
  impostorVertex: IMPOSTOR_VERTEX,
  impostorFragment: IMPOSTOR_FRAGMENT,
  districtColour: SKYRIVER_DISTRICT_COLOUR_GLSL,
  distanceGrade: SKYRIVER_DISTRICT_DISTANCE_GRADE_GLSL,
  windowPalette: WINDOW_PALETTE_GLSL,
});

// --- city -----------------------------------------------------------------------------------------

export interface SkyriverCityOptions {
  readonly layout: SkyriverCityLayout;
  readonly quality: SkyriverQualitySettings;
  /** The scene's one R22 colour-switch flag. The city reads it and never writes it. */
  readonly colourSwitch: SkyriverDistrictColourSwitch;
  readonly fixtureLights?: SkyriverFixtureLightUniforms;
  readonly volumetricEnv?: SkyriverVolumetricEnvironment;
}


/**
 * The uniform block every recoloured material carries. Fresh objects per material (three compares
 * uniform objects by identity), with the switch collected so one call flips all of them. The hue and
 * lamp arrays hold all renderer districts, loop and urban, in id order.
 */
function districtUniformBlock(allowed: boolean): {
  readonly uDistrictColour: { value: number };
  readonly uDistrictUnitHue: { value: THREE.Vector3[] };
  readonly uDistrictLampSaturation: { value: number[] };
  readonly uStreetLampRgb: { value: THREE.Vector3[] };
  readonly uStreetAccentRgb: { value: THREE.Vector3[] };
  readonly uStreetDeckY: { value: number[] };
} {
  // T15e: a lamp colour (and its accent) is scaled by its display correction, so the same gain gives the same
  // display luminance for each colour. The avenue entries are zero and stay zero.
  const lampVector = (rgb: readonly [number, number, number]): THREE.Vector3 => {
    if (rgb[0] + rgb[1] + rgb[2] <= 0) return new THREE.Vector3(0, 0, 0);
    const k = urbanLampDisplayCorrectionTwin(rgb);
    return new THREE.Vector3(rgb[0] * k, rgb[1] * k, rgb[2] * k);
  };
  const hues = SKYRIVER_RENDER_DISTRICT_UNIT_HUE.map((hue) => new THREE.Vector3(hue[0], hue[1], hue[2]));
  return {
    uDistrictColour: { value: allowed ? 1 : 0 },
    uDistrictUnitHue: { value: hues },
    uDistrictLampSaturation: { value: SKYRIVER_RENDER_DISTRICT_LAMP_SATURATION.slice() },
    uStreetLampRgb: {
      value: SKYRIVER_RENDER_DISTRICT_STREET_LAMP_RGB.map((rgb) => lampVector(rgb)),
    },
    uStreetAccentRgb: {
      value: SKYRIVER_RENDER_DISTRICT_STREET_ACCENT_RGB.map((rgb) => lampVector(rgb)),
    },
    uStreetDeckY: { value: SKYRIVER_RENDER_DISTRICT_DECK_Y.slice() },
  };
}

function instanceValues(
  geometry: THREE.BufferGeometry,
  name: string,
  slots: number,
  itemSize: number,
): Float32Array {
  const current = geometry.getAttribute(name);
  if (current === undefined) {
    const values = new Float32Array(slots * itemSize);
    const attribute = new THREE.InstancedBufferAttribute(values, itemSize);
    attribute.setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute(name, attribute);
    return values;
  }
  if (!(current instanceof THREE.InstancedBufferAttribute)
    || !(current.array instanceof Float32Array)
    || current.itemSize !== itemSize
    || current.array.length !== slots * itemSize) {
    throw new Error('SKYRIVER_INSTANCE_CAPACITY_CHANGED');
  }
  current.array.fill(0);
  current.needsUpdate = true;
  return current.array;
}

export class SkyriverCity {
  readonly group = new THREE.Group();
  readonly towerMesh: THREE.InstancedMesh;
  readonly trimMesh: THREE.InstancedMesh;
  readonly signMesh: THREE.Mesh;
  readonly signDepthMesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  /** R16: the far-city layers as impostor cards (one call). */
  readonly impostorMesh: THREE.InstancedMesh;

  private readonly towerMaterial: THREE.ShaderMaterial;
  private readonly impostorMaterial: THREE.ShaderMaterial;
  private readonly impostorAtlas: ImpostorAtlas;
  /** Far layers use canonical geometry. Cards remain available for diagnostics. */
  // Free flight can reach every far tower. Keep its canonical surfaces in the draw.
  private farMode: 'impostor' | 'geometry' = 'geometry';
  /** Target interior mode. */
  private roomMode: SkyriverInteriorMode = 'full';
  /** Current interpolated interior strength. */
  private currentInteriorStrength: number = 1;
  /** Current interpolated interior fade start distance in metres. */
  private currentInteriorFadeStart: number = SKYRIVER_INTERIOR_FADE.full[0];
  /** Current interpolated interior fade end distance in metres. */
  private currentInteriorFadeEnd: number = SKYRIVER_INTERIOR_FADE.full[1];
  /** True when an interior transition is active. */
  private interiorTransitioning = false;
  /** Presentation time of the last frame. Null before the first frame. */
  private lastPresentationTime: number | null = null;
  /** State object for interior parameter transitions. */
  private readonly interiorTransition: SkyriverInteriorTransitionState = {
    fromStrength: 1,
    fromFadeStart: SKYRIVER_INTERIOR_FADE.full[0],
    fromFadeEnd: SKYRIVER_INTERIOR_FADE.full[1],
    toStrength: 1,
    toFadeStart: SKYRIVER_INTERIOR_FADE.full[0],
    toFadeEnd: SKYRIVER_INTERIOR_FADE.full[1],
    startTime: Number.NaN,
    duration: SKYRIVER_INTERIOR_TRANSITION_DURATION_S,
  };
  private readonly trimMaterial: THREE.ShaderMaterial;
  private readonly signMaterial: THREE.ShaderMaterial;
  private readonly signGeometry: THREE.InstancedBufferGeometry;
  /** The boot sign atlas. The district detail mesh samples its texture; the city owns and disposes it. */
  readonly atlas: SignAtlas;
  private readonly interiorAtlas: InteriorAtlas;
  private readonly layout: SkyriverCityLayout;
  private readonly trims: SkyriverCityTrims;
  private readonly attachments: ReturnType<typeof deriveCityAttachmentFamily>;
  private readonly terraces: ReturnType<typeof deriveCityTerraceFamily>;
  private readonly roofDetailDerivation: SkyriverRoofDetailDerivation;
  private readonly signs: SkyriverNeonSigns;
  private readonly signOrder: SkyriverSignOrder;
  private readonly towerSourceIndices: number[] = [];
  private readonly buildingIdentities: readonly BuildingIdentity[];
  private readonly occupationSites: readonly CityOccupationSite[];
  private readonly terraceOccupationSites: readonly CityTerraceOccupationSite[];
  private readonly identitiesByMass = new Map<number, BuildingIdentity>();
  private readonly trimSourceIndices: number[] = [];
  /**
   * The authoritative physical set for this seed: the same frozen rows the simulation collides with
   * and the camera sweeps against. Every instance matrix this class uploads is copied out of here,
   * so "the solid is exactly what is drawn" is true by construction instead of by two derivations
   * agreeing.
   */
  private readonly authority: readonly SkyriverSolidComponent[];
  /** The avenue rows of the authority. Sign and decoration checks read these, not the urban rows. */
  private readonly avenueAuthority: readonly SkyriverSolidComponent[];
  /** Authority rows indexed by mass index and by trim index. */
  private readonly towerAuthority: (SkyriverSolidComponent | undefined)[] = [];
  private readonly trimAuthority: (SkyriverSolidComponent | undefined)[] = [];
  /** Mass index to far-tower key, for the masses a card may stand in for. */
  private readonly cardedMassKeys: ReadonlyMap<number, string>;
  /** Far towers currently drawn as their exact boxes because the viewer can approach them. */
  private readonly promotedFar = new Set<string>();
  /** The carded far towers, in upload order. */
  private readonly farCards: readonly SkyriverFarTower[];
  /** R22: the permanent colour map, its sign quota, and the one A/B switch over both. */
  private readonly districts: SkyriverDistrictModel;
  private readonly signDistricts: SkyriverDistrictSignAssignment;
  private readonly districtSwitches: { value: number }[] = [];
  /** R22: the scene's colour flag, held once (see SkyriverDistrictColourSwitch). Read-only here. */
  private readonly colourSwitch: SkyriverDistrictColourSwitch;
  /** Hero source colours as drawn before R22, and after the equal-luminance district recolour. */
  private readonly heroDistrictColours: THREE.Color[] = [];
  private readonly heroDistrictIds: number[] = [];
  /** Actual drawn source populations, counted as the instance buffers are written. */
  private readonly drawnTrimsByKind = new Int32Array(SKYRIVER_TRIM_FLOOD + 1);
  private readonly drawnTrimsByDistrict = new Int32Array(SKYRIVER_DISTRICT_COUNT);
  private readonly drawnMassesByDistrict = new Int32Array(SKYRIVER_RENDER_DISTRICT_COUNT);
  private readonly farCardsByDistrict = new Int32Array(SKYRIVER_DISTRICT_COUNT);
  /** Facade window cells on the drawn near-city masses: the pane and room source capacity. */
  private paneCellCapacity = 0;
  /** Drawn world centres, so a later round can light the air from the sources actually on screen. */
  private signWorldCentres = new Float32Array(0);
  private signDrawnSize = new Float32Array(0);
  private signCampaigns = new Int16Array(0);
  /**
   * The drawn sign's warped facade normal (x, z per sign) and the drawn trim's world long axis.
   *
   * R23 lights the air from these sources, so it needs the same rigid frame the instance was
   * written with — a sign on a canyon bend must light where it is drawn, not where it was derived.
   */
  private signDrawnNormal = new Float32Array(0);
  private trimDrawnAxis = new Float32Array(0);
  private trimWorldCentres = new Float32Array(0);
  private trimDrawnKind = new Float32Array(0);
  private trimDrawnSize = new Float32Array(0);
  private trimDrawnDistrict = new Float32Array(0);
  /** The drawn instances' own seeds: the trim shader selects the band's warm or cold source with it. */
  private trimDrawnSeed = new Float32Array(0);
  private roofDetailLegacyDrawnCount = 0;
  private roofDetailDrawIndices = new Int32Array(0);
  private roofDetailUploadedByStratum: [number, number, number] = [0, 0, 0];
  private roofDetailHeroExcludedByStratum: [number, number, number] = [0, 0, 0];

  constructor({
    layout,
    quality,
    colourSwitch,
    fixtureLights = createFixtureLightUniforms(),
    volumetricEnv = createSkyriverVolumetricEnvironment(),
  }: SkyriverCityOptions) {
    installSkyriverFogChunks();
    this.layout = layout;
    this.colourSwitch = colourSwitch;
    this.trims = deriveCityTrims(layout);
    this.attachments = deriveCityAttachmentFamily(layout);
    this.terraces = deriveCityTerraceFamily(layout);
    this.roofDetailDerivation = deriveRoofDetails(layout);
    // The authority, indexed for the upload loops. A drawn component with no authority row is a
    // broken invariant: it would be a mass or a trim the simulation cannot collide with.
    this.authority = deriveBlockBoxes(layout.seed);
    this.avenueAuthority = deriveAvenueBoxRows(layout);
    for (const row of this.authority) {
      const slot = row.sourceKind === SKYRIVER_COMPONENT_TRIM ? this.trimAuthority : this.towerAuthority;
      slot[row.sourceIndex] = row;
    }
    this.cardedMassKeys = deriveFarCardedMassKeys(layout);
    this.farCards = deriveFarTowers(layout).filter((far) => far.layer >= IMPOSTOR_MIN_LAYER);
    this.signs = deriveNeonSigns(layout);
    // R22: the colour map and the sign hue quota are derived from the finished geometry, so no
    // existing random stream moves and no sign changes place, size, kind or text seed.
    this.districts = deriveSkyriverDistrictModel(layout.seed);
    this.signDistricts = assignSkyriverSignDistricts(this.districts, buildSignDistrictInput(this.signs));
    this.atlas = createSignAtlas();
    this.interiorAtlas = createInteriorAtlas(layout.seed);
    this.group.name = 'skyriver.city';

    // T6R contrast: near-black concrete against the luminous haze (atmosphere.ts).
    // T6R-2: albedo crushed further toward black; the haze, signs and edges carry the read.
    // R16 ambient III: 0x020305 -> 0x010204.
    const concreteAmbient = new THREE.Color(0x010204);
    const wetTint = new THREE.Color(0x567ba3);

    // --- towers -----------------------------------------------------------------------------------
    // R13: landmark face-wash entries — bend 2 (the lap's second tight bend) is the showcase at full
    // strength; the others get a cheaper 55% wash.
    const megaWash: THREE.Vector4[] = [];
    const washWarp: WarpOut = { x: 0, z: 0, heading: 0 };
    const showcaseV = SKYRIVER_SHOWCASE_BEND_V;
    for (const anchor of megaAnchorCache.get(layout.seed) ?? []) {
      warpCanyon(anchor.x, anchor.v, washWarp);
      const isShowcase = Math.abs(anchor.v - showcaseV) < 1;
      megaWash.push(new THREE.Vector4(washWarp.x, washWarp.z, isShowcase ? SKYRIVER_SHOWCASE_BASE_M * 0.5 : 120, isShowcase ? 0.7 : 0.35));
    }
    while (megaWash.length < 4) megaWash.push(new THREE.Vector4(0, 0, 0, 0));
    // R12: all heroes are kept CPU-side in world space; each frame the 12 nearest to the camera are
    // uploaded, so the facade's spill loop stays at 12 however many heroes the lap carries.
    const heroBlades = deriveHeroBlades(layout);
    const heroColor = new THREE.Color();
    const heroUniforms = {
      blades: Array.from({ length: this.signs.heroCount }, (_, index) => {
        const owner = this.signs.owner[index]!;
        if (owner === null) fail('SKYRIVER_HERO_SIGN_OWNER');
        const world = placeNeonSign(owner, this.signs.cx[index]!, this.signs.cy[index]!, this.signs.cz[index]!,
          this.signs.nx[index]!, this.signs.nz[index]!);
        return new THREE.Vector4(world.x, world.y, world.z, this.signs.sh[index]! * .5);
      }),
      colors: heroBlades.map((b) => heroColor.setHex(b.color, THREE.SRGBColorSpace).clone()),
      count: heroBlades.length,
    };
    this.heroWorld = heroUniforms.blades.map((b) => b.clone());
    this.heroWorldColors = heroUniforms.colors.map((c) => c.clone());
    // R22: every hero takes its district's primary hue at its own final luminance, so the blade and
    // the spill it throws down the facade keep exactly the brightness they had before.
    for (let i = 0; i < this.heroWorldColors.length; i += 1) {
      const district = skyriverDistrictAt(this.districts, this.signs.anchorV[i]!);
      const old = this.heroWorldColors[i]!;
      const tinted = skyriverRecolorPreservingY(
        [old.r, old.g, old.b],
        SKYRIVER_DISTRICT_UNIT_HUE[district.primary],
        SKYRIVER_DISTRICT_SATURATION.hero,
      );
      this.heroDistrictIds.push(district.id);
      this.heroDistrictColours.push(new THREE.Color(tinted[0], tinted[1], tinted[2]));
    }
    // Seed the uniform in the state the switch starts in, so even the first frame is consistent.
    if (this.colourSwitch.allowed) {
      for (let i = 0; i < heroUniforms.colors.length; i += 1) {
        heroUniforms.colors[i]!.copy(this.heroDistrictColours[i]!);
      }
    }
    heroUniforms.blades = heroUniforms.blades.slice(0, 12);
    heroUniforms.colors = heroUniforms.colors.slice(0, 12);
    heroUniforms.count = Math.min(12, heroUniforms.count);
    this.heroTopCount = heroUniforms.count;
    for (let k = 0; k < this.heroTopCount; k += 1) {
      this.heroTopIndices[k] = k;
    }
    while (heroUniforms.blades.length < 12) {
      heroUniforms.blades.push(new THREE.Vector4(0, -1e5, 0, 0));
      heroUniforms.colors.push(new THREE.Color(0));
    }
    const towerGeometry = new THREE.BoxGeometry(1, 1, 1);
    const towerDistrict = districtUniformBlock(this.colourSwitch.allowed);
    this.districtSwitches.push(towerDistrict.uDistrictColour);
    this.towerMaterial = new THREE.ShaderMaterial({
      name: 'skyriver.city.towers',
      vertexShader: TOWER_VERTEX,
      fragmentShader: TOWER_FRAGMENT,
      uniforms: {
        ...fixtureLights,
        ...volumetricEnv.uniforms,
        uTime: { value: 0 },
        // Nominal pitch stays available to the frame identity report.
        uCellWidth: { value: SKYRIVER_CITY.windowCellWidthM },
        uCellHeight: { value: SKYRIVER_CITY.windowCellHeightM },
        uRibSpacing: { value: SKYRIVER_CITY.ribSpacingM },
        uProjScale: { value: 400 },
        // R16 ambient III: 0.011 -> 0.008.
        uConcreteLevel: { value: 0.008 },
        uConcreteAmbient: { value: concreteAmbient },
        uWetTint: { value: wetTint },
        uContactAllowed: { value: 1 },
        uRimAmplitude: { value: parseSkyriverRimAmplitude(
          typeof window === 'undefined' ? null : new URLSearchParams(window.location.search).get('rim'),
        ) },
        uInterior: { value: this.interiorAtlas.texture },
        uInteriorFade: { value: new THREE.Vector2(SKYRIVER_INTERIOR_FADE.full[0], SKYRIVER_INTERIOR_FADE.full[1]) },
        uInteriorStrength: { value: 1 },
        uMegaWash: { value: megaWash },
        uMegaTint: { value: new THREE.Color().setHex(MEGA_TINT, THREE.SRGBColorSpace) },
        uHeroBlades: { value: heroUniforms.blades },
        uHeroColors: { value: heroUniforms.colors },
        uHeroCount: { value: heroUniforms.count },
        uHeroWeight: { value: new Array<number>(12).fill(1) },
        ...towerDistrict,
        ...skyriverFogUniforms(),
      },
      fog: true,
    });
    this.towerMesh = new THREE.InstancedMesh(
      towerGeometry,
      this.towerMaterial,
      Math.max(deriveDrawnTowerMasses(layout).length, 1),
    );
    this.towerMesh.name = 'skyriver.city.towers';
    this.writeTowers();
    // R23 draw role. Opaque: the near-city masses, depth-writing.
    skyriverDeclareStageRole(this.towerMesh, 'opaque');
    this.group.add(this.towerMesh);

    // --- trim -------------------------------------------------------------------------------------
    const trimGeometry = new THREE.BoxGeometry(1, 1, 1);
    const trimDistrict = districtUniformBlock(this.colourSwitch.allowed);
    this.districtSwitches.push(trimDistrict.uDistrictColour);
    this.trimMaterial = new THREE.ShaderMaterial({
      name: 'skyriver.city.trim',
      vertexShader: TRIM_VERTEX,
      fragmentShader: TRIM_FRAGMENT,
      // Trim tops are coplanar with the roofs they sit on. A positive offset pushes the trim back,
      // so the roof wins the depth test where they overlap, and the trim still shows as a ledge.
      polygonOffset: true,
      polygonOffsetFactor: 2,
      polygonOffsetUnits: 4,
      uniforms: {
        ...fixtureLights,
        ...volumetricEnv.uniforms,
        uTime: { value: 0 },
        uConcreteLevel: { value: 0.03 },
        uConcreteAmbient: { value: concreteAmbient },
        uWetTint: { value: wetTint },
        ...trimDistrict,
        ...skyriverFogUniforms(),
      },
      fog: true,
    });
    this.trimMesh = new THREE.InstancedMesh(
      trimGeometry,
      this.trimMaterial,
      Math.max(this.trims.count + this.attachments.parts.length + this.terraces.parts.length, 1),
    );
    this.trimMesh.name = 'skyriver.city.trim';
    this.trimMesh.count = this.trims.count;
    this.writeTrims();
    // R23 draw role. Opaque: the structural kit and its emissive strips, depth-writing.
    skyriverDeclareStageRole(this.trimMesh, 'opaque');
    this.group.add(this.trimMesh);

    // --- neon signs -------------------------------------------------------------------------------
    const signDistrict = districtUniformBlock(this.colourSwitch.allowed);
    this.districtSwitches.push(signDistrict.uDistrictColour);
    this.signMaterial = new THREE.ShaderMaterial({
      name: 'skyriver.city.signs',
      vertexShader: SIGN_VERTEX,
      fragmentShader: SIGN_FRAGMENT,
      uniforms: {
        uTime: { value: 0 },
        // R12: lower core intensity — at 1.8 the tubes burned through ACES+bloom to white.
        uIntensity: { value: 1.05 },
        uHalo: { value: 0.75 },
        uFogPenetration: { value: 0.55 },
        uAtlas: { value: this.atlas.texture },
        ...signDistrict,
        ...skyriverFogUniforms(),
      },
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      depthTest: true,
      side: THREE.DoubleSide,
      fog: true,
    });
    this.signGeometry = this.buildSignGeometry();
    const signCentres = (this.signGeometry.getAttribute('aCentre') as THREE.InstancedBufferAttribute).array.slice();
    const signSizes = (this.signGeometry.getAttribute('aSize') as THREE.InstancedBufferAttribute).array.slice();
    const signData = readSignDesignRows(this.signMaterial.uniforms.uSignDesign!.value as THREE.DataTexture, this.signGeometry.instanceCount);
    const signDrift = new Float32Array(this.signGeometry.instanceCount);
    for (let source = 0; source < this.signGeometry.instanceCount; source += 1) {
      const height = signDisplayHeight(signSizes[source * 2]!, signSizes[source * 2 + 1]!, signData[source * 8]!);
      signCentres[source * 3 + 1]! += (height - signSizes[source * 2 + 1]!) * 0.5;
      signSizes[source * 2 + 1] = height;
      signDrift[source] = signData[source * 8 + 2]! > 19.5 ? SIGN_HOLOGRAM_DRIFT_M : 0;
    }
    this.buildingIdentities = deriveBuildingIdentities({
      layout: this.layout,
      reservations: this.terraces.sites.flatMap(site => site.reservations.map(row => row.box)),
      ads: { centres: signCentres, normals: (this.signGeometry.getAttribute('aNormal') as THREE.InstancedBufferAttribute).array,
        sizes: signSizes, verticalDriftM: signDrift },
    });
    this.signOrder = new SkyriverSignOrder(this.signGeometry, this.signMaterial);
    this.occupationSites = deriveCityOccupation(layout);
    this.terraceOccupationSites = deriveCityTerraceOccupation(layout);
    for (const identity of this.buildingIdentities) this.identitiesByMass.set(identity.hostMassIndex, identity);
    this.writeTowers();
    this.signMesh = new THREE.Mesh(this.signGeometry, this.signMaterial);
    this.signMesh.name = 'skyriver.city.signs';
    // Built in world space in the vertex shader, so three's object-space bounds mean nothing here.
    this.signMesh.frustumCulled = false;
    this.signMesh.renderOrder = 4;
    // R23 draw role. Transparent additive, depthWrite false, own-source analytic fog (penetration 0.55).
    skyriverDeclareStageRole(this.signMesh, 'transparent');
    this.group.add(this.signMesh);

    // --- R16 far-city impostor cards --------------------------------------------------------------
    this.impostorAtlas = createImpostorAtlas();
    const impostorDistrict = districtUniformBlock(this.colourSwitch.allowed);
    this.districtSwitches.push(impostorDistrict.uDistrictColour);
    this.impostorMaterial = new THREE.ShaderMaterial({
      name: 'skyriver.city.impostors',
      vertexShader: IMPOSTOR_VERTEX,
      fragmentShader: IMPOSTOR_FRAGMENT,
      uniforms: {
        uAtlas: { value: this.impostorAtlas.texture },
        // The R15 per-layer dims, plus extra haze for the deeper two.
        uLayerDim: { value: new THREE.Vector3(0.6, 0.34, 0.18) },
        uLayerHaze: { value: new THREE.Vector3(0.0, 0.12, 0.25) },
        uEmissive: { value: SKYRIVER_EMISSIVE_GAIN },
        ...impostorDistrict,
        ...skyriverFogUniforms(),
      },
      side: THREE.DoubleSide,
      fog: true,
    });
    this.impostorMesh = new THREE.InstancedMesh(buildCardGeometry(), this.impostorMaterial,
      Math.max(this.farCards.length, 1));
    this.impostorMesh.name = 'skyriver.city.impostors';
    this.impostorMesh.visible = this.farMode === 'impostor';
    this.writeImpostors(this.farCards);
    this.impostorMesh.frustumCulled = false;
    // R23 draw role. Opaque despite DoubleSide and the atlas alpha discard: it depth-writes.
    skyriverDeclareStageRole(this.impostorMesh, 'opaque');
    this.group.add(this.impostorMesh);

    applySkyriverFog(this.towerMaterial);
    applySkyriverFog(this.trimMaterial);
    applySkyriverFog(this.signMaterial);
    this.signDepthMesh = new THREE.Mesh(this.signGeometry, createSignDepthMaterial(this.signMaterial));
    this.signDepthMesh.name = 'skyriver.city.signDepth';
    this.signDepthMesh.frustumCulled = false;
    this.signDepthMesh.userData = this.signMesh.userData;
    applySkyriverFog(this.impostorMaterial);

    // R22: the materials above were built in the switch's current state, so only a change applies.
    colourSwitch.onChange((allowed) => this.applyDistrictColour(allowed));
    if (quality) {
      this.setInteriorMode(quality.interiors, true);
    }
  }

  /** New geometry is transferred to the shared opaque detail batch by the scene. */
  createArchitecturalDetailGeometry(): THREE.BufferGeometry {
    const names = buildBuildingIdentityGeometry(this.buildingIdentities);
    const occupation = buildCityOccupationGeometry(this.occupationSites, this.terraces.sites, this.terraceOccupationSites);
    const geometry = mergeGeometries([names, occupation]);
    names.dispose();
    occupation.dispose();
    if (geometry === null) throw new Error('SKYRIVER_CITY_DETAIL_GEOMETRY_MERGE');
    return geometry;
  }

  buildingIdentityEvidence(): readonly BuildingIdentity[] { return this.buildingIdentities; }

  occupationEvidence(): readonly CityOccupationSite[] { return this.occupationSites; }

  terraceEvidence(): ReturnType<typeof deriveCityTerraceFamily> { return this.terraces; }

  terraceOccupationEvidence(): readonly CityTerraceOccupationSite[] { return this.terraceOccupationSites; }

  /** Use canonical geometry by default. Cards support a diagnostic comparison. */
  setFarMode(mode: 'impostor' | 'geometry'): void {
    if (mode === this.farMode) return;
    this.farMode = mode;
    this.impostorMesh.visible = mode === 'impostor';
    this.writeTowers();
  }

  /**
   * Keeps the far representation honest for a viewer at this world point.
   *
   * A card may only stand in for a structure the viewer cannot approach, so the carded set is
   * recomputed from the real warped world distance and the two batches are rewritten when it
   * changes. In 'geometry' far mode every mass is already drawn, so there is nothing to promote.
   * Called from `update`, and callable directly by a probe that needs a specific viewpoint.
   */
  promoteFarRepresentation(x: number, y: number, z: number): boolean {
    if (this.farMode !== 'impostor') return false;
    if (!collectPromotedFarTowers(this.layout, x, y, z, this.promotedFar)) return false;
    this.writeTowers();
    this.writeImpostors(this.farCards);
    return true;
  }

  /**
   * Vertical pixels per metre at one metre of view depth: `drawingBufferHeight / (2 * tan(fov/2))`.
   * The tower shader needs it to know when the window grid is too small on screen to resolve.
   * The scene calls this on every resize and on any field-of-view change.
   */
  setProjectionScale(pixelsPerMetreAtUnitDepth: number): void {
    this.towerMaterial.uniforms.uProjScale.value = pixelsPerMetreAtUnitDepth;
  }

  /**
   * Set the interior mode.
   * Runtime tier changes start a smooth parameter transition.
   * Bootstrap and explicit immediate calls apply target values immediately.
   */
  setInteriorMode(mode: SkyriverInteriorMode, immediate = false): void {
    const target = skyriverInteriorSettledParameters(mode);
    const forceImmediate = immediate || this.lastPresentationTime === null;

    if (forceImmediate) {
      this.roomMode = mode;
      this.interiorTransitioning = false;
      this.currentInteriorStrength = target.strength;
      this.currentInteriorFadeStart = target.fadeStart;
      this.currentInteriorFadeEnd = target.fadeEnd;

      const t = this.interiorTransition;
      t.fromStrength = target.strength;
      t.fromFadeStart = target.fadeStart;
      t.fromFadeEnd = target.fadeEnd;
      t.toStrength = target.strength;
      t.toFadeStart = target.fadeStart;
      t.toFadeEnd = target.fadeEnd;
      t.startTime = Number.NaN;
      t.duration = SKYRIVER_INTERIOR_TRANSITION_DURATION_S;

      const u = this.towerMaterial.uniforms;
      u.uInteriorStrength!.value = target.strength;
      (u.uInteriorFade!.value as THREE.Vector2).set(target.fadeStart, target.fadeEnd);
      return;
    }

    // Repeated requests for the same target mode do not restart the transition.
    if (mode === this.roomMode) {
      return;
    }

    this.roomMode = mode;

    // Interrupted tier changes start from current parameters without discontinuity.
    const t = this.interiorTransition;
    t.fromStrength = this.currentInteriorStrength;
    t.fromFadeStart = this.currentInteriorFadeStart;
    t.fromFadeEnd = this.currentInteriorFadeEnd;
    t.toStrength = target.strength;
    t.toFadeStart = target.fadeStart;
    t.toFadeEnd = target.fadeEnd;
    t.startTime = Number.NaN;
    t.duration = SKYRIVER_INTERIOR_TRANSITION_DURATION_S;
    this.interiorTransitioning = true;
  }

  /**
   * Update interior parameters for the presentation time.
   */
  private updateInteriorTransition(time: number): void {
    this.lastPresentationTime = time;
    if (!this.interiorTransitioning) return;

    const t = this.interiorTransition;
    if (Number.isNaN(t.startTime)) {
      t.startTime = time;
    }

    const elapsed = time - t.startTime;
    const progress = t.duration > 0 ? Math.min(1, Math.max(0, elapsed / t.duration)) : 1;
    const smooth = smoothstep01(progress);

    if (progress >= 1) {
      this.currentInteriorStrength = t.toStrength;
      this.currentInteriorFadeStart = t.toFadeStart;
      this.currentInteriorFadeEnd = t.toFadeEnd;
      this.interiorTransitioning = false;
    } else {
      this.currentInteriorStrength = t.fromStrength + (t.toStrength - t.fromStrength) * smooth;
      this.currentInteriorFadeStart = t.fromFadeStart + (t.toFadeStart - t.fromFadeStart) * smooth;
      this.currentInteriorFadeEnd = t.fromFadeEnd + (t.toFadeEnd - t.fromFadeEnd) * smooth;
    }

    const u = this.towerMaterial.uniforms;
    u.uInteriorStrength!.value = this.currentInteriorStrength;
    (u.uInteriorFade!.value as THREE.Vector2).set(
      this.currentInteriorFadeStart,
      this.currentInteriorFadeEnd,
    );
  }

  setContactAllowed(allowed: boolean): void {
    this.towerMaterial.uniforms.uContactAllowed!.value = allowed ? 1 : 0;
  }

  /** The fade window currently in use, metres (for the debug stats). */
  interiorFade(): {
    readonly strength: number;
    readonly start: number;
    readonly end: number;
    readonly targetStrength: number;
    readonly targetStart: number;
    readonly targetEnd: number;
    readonly transitioning: boolean;
  } {
    const target = skyriverInteriorSettledParameters(this.roomMode);
    return {
      strength: this.currentInteriorStrength,
      start: this.currentInteriorFadeStart,
      end: this.currentInteriorFadeEnd,
      targetStrength: target.strength,
      targetStart: target.fadeStart,
      targetEnd: target.fadeEnd,
      transitioning: this.interiorTransitioning,
    };
  }

  /** Diagnostic record of target and current transition state. */
  interiorTransitionDiagnostic(): SkyriverInteriorTransitionDiagnostic {
    const target = skyriverInteriorSettledParameters(this.roomMode);
    const t = this.interiorTransition;
    let progress = 1;
    if (
      this.interiorTransitioning &&
      this.lastPresentationTime !== null &&
      !Number.isNaN(t.startTime) &&
      t.duration > 0
    ) {
      progress = Math.min(1, Math.max(0, (this.lastPresentationTime - t.startTime) / t.duration));
    }
    return {
      currentStrength: this.currentInteriorStrength,
      currentFade: [this.currentInteriorFadeStart, this.currentInteriorFadeEnd],
      targetMode: this.roomMode,
      targetStrength: target.strength,
      targetFade: [target.fadeStart, target.fadeEnd],
      transitioning: this.interiorTransitioning,
      progress,
    };
  }

  /** The interior mapping mode and the far-city mode actually applied, for the settings record. */
  currentRoomMode(): SkyriverInteriorMode {
    return this.roomMode;
  }

  currentFarMode(): 'impostor' | 'geometry' {
    return this.farMode;
  }

  // --- R22 districts ------------------------------------------------------------------------------

  /** The permanent colour map this city was built against. */
  districtModel(): SkyriverDistrictModel {
    return this.districts;
  }

  /** The one authoritative query, over a canyon route position in metres. */
  districtAt(v: number): SkyriverDistrict {
    return skyriverDistrictAt(this.districts, v);
  }

  /** Read palette identities from the actual uploaded geometry attributes. No render or update. */
  windowPaletteEvidence(): {
    readonly towers: readonly { slot: number; layer: number; ownerQ: number; district: number; code: number; hash: number; meanUnit: readonly number[] }[];
    readonly cards: readonly { slot: number; layer: number; ownerQ: number; district: number; code: number; hash: number; meanUnit: readonly number[] }[];
  } {
    const towerOwner = this.towerMesh.geometry.getAttribute('aMaterial');
    const towerDistrict = this.towerMesh.geometry.getAttribute('aDistrict');
    const layer = this.towerMesh.geometry.getAttribute('aLayer');
    const card = this.impostorMesh.geometry.getAttribute('aCard');
    const towers = Array.from({ length: this.towerMesh.count }, (_, slot) => {
      const owner = towerOwner.getX(slot), district = towerDistrict.getX(slot);
      const code = windowPaletteCode(owner, district);
      return { slot, layer: layer.getX(slot), ownerQ: quantize(owner), district, code,
        hash: windowPaletteHash(code), meanUnit: windowPaletteMean(code) };
    });
    const cards = Array.from({ length: this.impostorMesh.count }, (_, slot) => {
      const ownerQ = decodeCard(card.getX(slot)).q, district = card.getW(slot);
      const code = windowPaletteCodeFromQ(ownerQ, district);
      return { slot, layer: card.getY(slot), ownerQ, district, code,
        hash: windowPaletteHash(code), meanUnit: windowPaletteMean(code) };
    });
    return { towers, cards };
  }

  get districtColourAllowed(): boolean {
    return this.colourSwitch.allowed;
  }

  /**
   * Applies the R22 colour A/B state: synchronous, presentation only, idempotent.
   *
   * Registered on the scene's `SkyriverDistrictColourSwitch` — the city never decides the state, so
   * the frame and `renderSettings` always report the one flag. It writes one uniform per recoloured
   * material and selects the hero colour set the next update uploads. It touches no instance buffer,
   * no geometry, no sign placement, no random stream and no simulation state, so the next
   * `scene.update` at the same tick and the same alpha draws the same frame with only the colour
   * treatment changed.
   */
  private applyDistrictColour(allowed: boolean): void {
    const value = allowed ? 1 : 0;
    for (const uniform of this.districtSwitches) uniform.value = value;
    // The hero spill uniform is written per frame from the selected colour set; refresh it now so
    // the switch is complete even if nothing calls update() before the next read.
    const colors = this.towerMaterial.uniforms.uHeroColors!.value as THREE.Color[];
    const weights = this.towerMaterial.uniforms.uHeroWeight!.value as number[];
    const source = allowed ? this.heroDistrictColours : this.heroWorldColors;
    const count = this.towerMaterial.uniforms.uHeroCount!.value as number;
    for (let k = 0; k < count && k < this.heroTopCount; k += 1) {
      const index = this.heroTopIndices[k]!;
      const colour = source[index];
      // heroTopIndices indexes the same hero arrays this colour set was built from, so a miss means
      // the switch would leave the previous colour set bound on that slot: an internal invariant broke.
      if (colour === undefined) throw new Error(`SKYRIVER_HERO_COLOUR_INDEX:${index}`);
      colors[k]!.copy(colour).multiplyScalar(weights[k] ?? 1);
    }
  }

  /**
   * The bound scalar and vector uniform values of the four city materials.
   *
   * The R22 colour switch and the district hues are deliberately absent: this record goes into the
   * frame-identity hash of the A/B pair, so it must be byte-identical in both switch states. The
   * emitted colours live in sourceEvidence and the haze tint in hazeEvidence.
   */
  renderUniforms(): Readonly<Record<string, number | readonly number[]>> {
    const tower = this.towerMaterial.uniforms;
    const sign = this.signMaterial.uniforms;
    const trim = this.trimMaterial.uniforms;
    const impostor = this.impostorMaterial.uniforms;
    const fade = tower.uInteriorFade!.value as THREE.Vector2;
    const layerDim = impostor.uLayerDim!.value as THREE.Vector3;
    const layerHaze = impostor.uLayerHaze!.value as THREE.Vector3;
    return Object.freeze({
      towerCellWidth: tower.uCellWidth!.value as number,
      towerCellHeight: tower.uCellHeight!.value as number,
      towerRibSpacing: tower.uRibSpacing!.value as number,
      towerProjScale: tower.uProjScale!.value as number,
      towerConcreteLevel: tower.uConcreteLevel!.value as number,
      towerContactAllowed: tower.uContactAllowed!.value as number,
      towerInteriorStrength: tower.uInteriorStrength!.value as number,
      towerInteriorFade: Object.freeze([fade.x, fade.y]),
      towerHeroCount: tower.uHeroCount!.value as number,
      signIntensity: sign.uIntensity!.value as number,
      signHalo: sign.uHalo!.value as number,
      signFogPenetration: sign.uFogPenetration!.value as number,
      trimConcreteLevel: trim.uConcreteLevel!.value as number,
      impostorEmissive: impostor.uEmissive!.value as number,
      impostorLayerDim: Object.freeze([layerDim.x, layerDim.y, layerDim.z]),
      impostorLayerHaze: Object.freeze([layerHaze.x, layerHaze.y, layerHaze.z]),
    });
  }

  /** Actual drawn source populations, counted while the instance buffers were written. */
  sourceCounts(): SkyriverDistrictSourceCounts {
    const signsByDistrict = this.signDistricts.counts.map((entry) => entry.ordinary + entry.heroes);
    return {
      masses: this.towerMesh.count,
      massesByDistrict: Array.from(this.drawnMassesByDistrict),
      trims: this.trimMesh.count,
      trimsByKind: Array.from(this.drawnTrimsByKind),
      trimsByDistrict: Array.from(this.drawnTrimsByDistrict),
      ordinarySigns: this.signs.ordinaryCount,
      heroSigns: this.signs.heroCount,
      signsByDistrict,
      heroesByDistrict: this.districts.districts.map((district) =>
        this.heroDistrictIds.reduce((total, id) => total + (id === district.id ? 1 : 0), 0)),
      heroSpillSlots: (this.towerMaterial.uniforms.uHeroBlades!.value as THREE.Vector4[]).length,
      farCards: this.impostorMesh.count,
      farCardsByDistrict: Array.from(this.farCardsByDistrict),
      paneCells: this.paneCellCapacity,
      roomCells: this.paneCellCapacity,
      meaning: Object.freeze({
        masses: 'Drawn tower-batch instances (slabs, tiers, crowns, seam blocks and the far boxes still drawn as geometry).',
        trims: 'Drawn trim instances after the hero-sign clearance pass.',
        signs: 'Sign instances share one draw. Hero source IDs are below heroSigns. signOrderEvidence maps draw slots to source IDs.',
        paneCells: 'Facade window cells on emitting masses, from side area / seeded cell area. Equipment is excluded. This is procedural source capacity, not a per-instance population.',
        roomCells: 'The same cells: a room is the traced interior of one pane cell inside the R19.7 fade window.',
        farCards: 'R16 impostor card instances in the far-city draw.',
      }),
    };
  }

  /** The derived suffix and the actual instance slots written after hero clearance. */
  getRoofDetailEvidence(): SkyriverRoofDetailEvidence {
    const uploadedSuffixCount = this.roofDetailUploadedByStratum[0]
      + this.roofDetailUploadedByStratum[1]
      + this.roofDetailUploadedByStratum[2];
    const records = this.roofDetailDerivation.records.map((record, recordIndex) => {
      const drawIndex = this.roofDetailDrawIndices[recordIndex] ?? -1;
      if (drawIndex >= 0) {
        return Object.freeze({ ...record, drawIndex, drawState: 'drawn' as const });
      }
      return Object.freeze({ ...record, drawIndex: null, drawState: 'hero-excluded' as const });
    });
    return Object.freeze({
      ...this.roofDetailDerivation,
      legacyDrawnCount: this.roofDetailLegacyDrawnCount,
      uploadedTotalCount: this.trimMesh.count,
      uploadedSuffixCount,
      uploadedByStratum: Object.freeze([...this.roofDetailUploadedByStratum]) as readonly [number, number, number],
      heroExcludedByStratum: Object.freeze([...this.roofDetailHeroExcludedByStratum]) as readonly [number, number, number],
      records: Object.freeze(records),
    });
  }

  /**
   * Old and new FINAL emitted luminance per source role, the sign quota, and the distance grade.
   *
   * Signs and heroes are measured over every real instance, through the CPU twin of the complete
   * sign emission (core, white-hot blend, halo, plate, angle, intensity, proximity ease and the
   * emissive gain). The procedural roles are measured on the actual shader source vectors: the
   * recolour is applied to the finished contribution, so every scalar term in front of it
   * multiplies the old and the new value identically and the comparison holds for all of them.
   */
  sourceEvidence(): SkyriverDistrictSourceEvidence {
    const roles: SkyriverDistrictRoleEvidence[] = [];
    let worst = 0;
    const measureSigns = (
      id: string,
      role: string,
      from: number,
      to: number,
    ): void => {
      let oldSum = 0;
      let newSum = 0;
      let maxDelta = 0;
      let saturation = 0;
      for (let i = from; i < to; i += 1) {
        const source: SkyriverLinearRgb = [
          this.signs.color[i * 3]!, this.signs.color[i * 3 + 1]!, this.signs.color[i * 3 + 2]!,
        ];
        const hue: SkyriverLinearRgb = [
          this.signDistricts.unitHue[i * 3]!,
          this.signDistricts.unitHue[i * 3 + 1]!,
          this.signDistricts.unitHue[i * 3 + 2]!,
        ];
        const sat = this.signDistricts.saturation[i]!;
        const oldFinal = skyriverSignFinalEmission(source);
        const newFinal = skyriverDistrictSignEmission(source, hue, sat);
        const oldY = skyriverLinearY(oldFinal);
        const newY = skyriverLinearY(newFinal);
        oldSum += oldY;
        newSum += newY;
        maxDelta = Math.max(maxDelta, Math.abs(oldY - newY));
        saturation += sat;
      }
      const samples = Math.max(0, to - from);
      worst = Math.max(worst, maxDelta);
      roles.push({
        id,
        role,
        saturation: samples === 0 ? 0 : saturation / samples,
        samples,
        oldFinalY: oldSum,
        newFinalY: newSum,
        maxAbsoluteYDelta: maxDelta,
        measurement: 'Historical district reference at SKYRIVER_SIGN_EMISSION_REFERENCE. Excludes current campaign pixels, radiance control, and case surfaces. Saturation is the target mean.',
      });
    };
    measureSigns('hero-signs', 'hero sign face', 0, this.signs.heroCount);
    measureSigns('ordinary-signs', 'ordinary sign face', this.signs.heroCount, this.signs.count);

    let heroSpillOld = 0;
    let heroSpillNew = 0;
    let heroSpillDelta = 0;
    for (let i = 0; i < this.heroWorldColors.length; i += 1) {
      const oldY = skyriverLinearY([
        this.heroWorldColors[i]!.r, this.heroWorldColors[i]!.g, this.heroWorldColors[i]!.b,
      ]);
      const newY = skyriverLinearY([
        this.heroDistrictColours[i]!.r, this.heroDistrictColours[i]!.g, this.heroDistrictColours[i]!.b,
      ]);
      heroSpillOld += oldY;
      heroSpillNew += newY;
      heroSpillDelta = Math.max(heroSpillDelta, Math.abs(oldY - newY));
    }
    worst = Math.max(worst, heroSpillDelta);
    roles.push({
      id: 'hero-spill',
      role: 'hero facade spill source colour',
      saturation: SKYRIVER_DISTRICT_SATURATION.hero,
      samples: this.heroWorldColors.length,
      oldFinalY: heroSpillOld,
      newFinalY: heroSpillNew,
      maxAbsoluteYDelta: heroSpillDelta,
      measurement: 'Summed linear Y of the uHeroColors source colour over every hero. The shader multiplies it by a scalar distance falloff and a scalar weight, so the spill carries this luminance ratio exactly.',
    });

    for (const term of SKYRIVER_DISTRICT_SOURCE_TERMS) {
      // The district hue a term meets depends on where it is drawn; the delta does not. The reported
      // newFinalY is the one district that produced maxAbsoluteYDelta — the worst case, not the last
      // district visited, and not a sum over the five.
      const termOldY = skyriverLinearY(term.rgb);
      let maxDelta = 0;
      let worstNewY = termOldY;
      for (const district of this.districts.districts) {
        const tinted = skyriverRecolorPreservingY(
          term.rgb,
          SKYRIVER_DISTRICT_UNIT_HUE[district.primary],
          term.saturation,
        );
        const y = skyriverLinearY(tinted);
        const delta = Math.abs(y - termOldY);
        if (delta > maxDelta) {
          maxDelta = delta;
          worstNewY = y;
        }
      }
      worst = Math.max(worst, maxDelta);
      roles.push({
        id: term.id,
        role: term.role,
        saturation: term.saturation,
        samples: this.districts.districts.length,
        oldFinalY: termOldY,
        newFinalY: worstNewY,
        maxAbsoluteYDelta: maxDelta,
        measurement: 'Actual shader source vector, recoloured over all five district hues. oldFinalY is the one source luminance; newFinalY is the worst case of the five recoloured values, the one that produced maxAbsoluteYDelta. Neither is a sum. The recolour is applied to the finished contribution, so the scalar terms in front of it cancel in the comparison.',
      });
    }

    const distanceGrade: SkyriverDistrictSourceEvidence['distanceGrade'][number][] = [];
    const probes: SkyriverLinearRgb[] = [
      skyriverHexToLinear(0x2ff2ff), skyriverHexToLinear(0xff2fb4), skyriverHexToLinear(0xffb13c),
      [0.004, 0.005, 0.007], [1, 0.42, 0.1], [0, 0, 0],
    ];
    for (const [depthM, extra] of [[900, 0], [1500, 0], [2500, 0], [5000, 0], [2500, 0.35], [2500, 0.55], [2500, 0.7]] as const) {
      const k = skyriverDistanceGradeK(depthM, extra);
      let oldY = 0;
      let newY = 0;
      let delta = 0;
      for (const probe of probes) {
        const before = skyriverLinearY(skyriverLegacyDistanceGrade(probe, k));
        const after = skyriverLinearY(skyriverDistrictDistanceGrade(probe, k));
        oldY += before;
        newY += after;
        delta = Math.max(delta, Math.abs(before - after));
      }
      worst = Math.max(worst, delta);
      distanceGrade.push({
        depthM, extra, k,
        brightnessFactor: skyriverDistanceGradeBrightness(k),
        oldY, newY, absoluteDelta: delta,
      });
    }

    const byRole: Record<string, number> = {};
    for (const role of this.signDistricts.role) byRole[role] = (byRole[role] ?? 0) + 1;

    return {
      colourSpace: 'linear-rec709',
      luminanceCoefficients: [SKYRIVER_LUMA[0], SKYRIVER_LUMA[1], SKYRIVER_LUMA[2]],
      declaredRelativeTolerance: 1e-5,
      maxAbsoluteYDelta: worst,
      roles,
      signs: {
        ordinary: this.signs.ordinaryCount,
        heroes: this.signs.heroCount,
        byRole,
        brightAccents: this.signDistricts.brightAccents,
        brightAccentProxy: this.signDistricts.brightAccentProxy,
      },
      districts: this.signDistricts.counts,
      distanceGrade,
      untouched: SKYRIVER_DISTRICT_UNTOUCHED_TERMS.map((term) => ({ id: term.id, role: term.role, rgb: [...term.rgb] })),
      limits: Object.freeze([
        'R29 applies the building palette after the R22 pane, room and card recolour. These role saturations describe the R22 input. windowPaletteEvidence reports the actual building palette identities and means.',
        'These are source and CPU-twin values. They are not rendered pixel measurements, and a source weight is not image energy.',
        'Pane, room, trim, wash and far-card roles are procedural per pixel; their evidence is the actual shader source vector, not a per-instance population.',
        'Sign figures use the historical SKYRIVER_SIGN_EMISSION_REFERENCE. They do not measure current campaign pixels, radiance control, or case surfaces.',
        'Deltas are computed in double precision. The GPU evaluates the same expression in float32, hence the declared relative tolerance.',
      ]),
    };
  }

  /**
   * The actual emitted source palette, grouped by the hue each drawn source group now carries.
   *
   * Each entry's RGB is the group's mean emitted source colour normalised to a peak channel of 1,
   * and its weight is the instance count times that peak — so (source linear Y x weight) is exactly
   * the group's total source luminance, and the hue stays inside [0, 1] where a display-space hue
   * classification is defined. HDR source colours are therefore reported as direction plus weight,
   * never clipped.
   */
  sourcePalette(): SkyriverDistrictPalette {
    const groups = new Map<string, { sum: [number, number, number]; count: number; role: string; district: string }>();
    /** Colour-pure groups: two sources only share an entry when they emit the same hue. */
    const hueSignature = (rgb: SkyriverLinearRgb): string => {
      const peak = Math.max(rgb[0], rgb[1], rgb[2]);
      if (!(peak > 0)) return 'black';
      return rgb.map((channel) => (channel / peak).toFixed(3)).join('/');
    };
    const push = (group: string, role: string, district: string, rgb: SkyriverLinearRgb, instances = 1): void => {
      const key = `${group}:${hueSignature(rgb)}`;
      const entry = groups.get(key) ?? { sum: [0, 0, 0] as [number, number, number], count: 0, role, district };
      entry.sum[0] += rgb[0] * instances;
      entry.sum[1] += rgb[1] * instances;
      entry.sum[2] += rgb[2] * instances;
      entry.count += instances;
      groups.set(key, entry);
    };
    for (let i = 0; i < this.signs.count; i += 1) {
      const district = this.districts.districts[this.signDistricts.district[i]!]!;
      const role = this.signDistricts.role[i]!;
      const source: SkyriverLinearRgb = [
        this.signs.color[i * 3]!, this.signs.color[i * 3 + 1]!, this.signs.color[i * 3 + 2]!,
      ];
      const hue: SkyriverLinearRgb = [
        this.signDistricts.unitHue[i * 3]!,
        this.signDistricts.unitHue[i * 3 + 1]!,
        this.signDistricts.unitHue[i * 3 + 2]!,
      ];
      const emitted = this.colourSwitch.allowed
        ? skyriverRecolorPreservingY(source, hue, this.signDistricts.saturation[i]!)
        : source;
      push(`${district.name}:${role}-sign`, `${role} sign face`, district.name, emitted);
    }
    // Every instance of one term in one district emits the same colour, so the groups carry their
    // own instance counts. The floor band's warm and cold sources are two terms here, split by the
    // same seed threshold the trim shader uses.
    for (const group of skyriverTrimSourceGroups(this.trimDrawnKind, this.trimDrawnSeed, this.trimDrawnDistrict)) {
      const term = districtSourceTerm(group.termId);
      const district = this.districts.districts[group.districtId]!;
      const saturation = term.saturation === SKYRIVER_DISTRICT_SATURATION.trimSmall && district.primary === 'amber'
        ? SKYRIVER_DISTRICT_SATURATION.dockLamp
        : term.saturation;
      const emitted = this.colourSwitch.allowed
        ? skyriverRecolorPreservingY(term.rgb, SKYRIVER_DISTRICT_UNIT_HUE[district.primary], saturation)
        : term.rgb;
      push(`${district.name}:${group.termId}`, `${term.role} (${group.termId})`, district.name, emitted, group.count);
    }
    const entries: SkyriverDistrictPaletteEntry[] = [];
    for (const [id, entry] of groups) {
      const mean: SkyriverLinearRgb = [
        entry.sum[0] / entry.count, entry.sum[1] / entry.count, entry.sum[2] / entry.count,
      ];
      const peak = Math.max(mean[0], mean[1], mean[2]);
      if (!(peak > 0)) continue;
      entries.push({
        id,
        role: entry.role,
        district: entry.district,
        rgb: [mean[0] / peak, mean[1] / peak, mean[2] / peak],
        weight: entry.count * peak,
      });
    }
    return {
      label: `Skyriver R22 emitted source palette, seed ${this.districts.seed}, district colour ${this.colourSwitch.allowed ? 'on' : 'off'}`,
      colorSpace: 'linear',
      weightMeaning: 'Drawn instance count of the group times the group mean peak linear channel, so (source linear Y x weight) is the group total source luminance. RGB is the mean emitted source colour normalised to a peak of 1. A source count is not screen area and not rendered image energy.',
      limits: 'Procedural per-pixel sources (window panes, traced rooms, the far pane average, the landmark wash and the haze) have no instance count and are reported in sourceEvidence instead. The neutral ice-white sign group is kept in this table rather than dropped. Hue is unstable near grey, so read the neutral group by its role, not by its hue family.',
      entries: entries.sort((a, b) => a.id.localeCompare(b.id)),
    };
  }

  /**
   * The emissive sources a later round can light the air from: the drawn sign and hero faces, and
   * the large trim lights. World centres are the rigid transforms the instances were written with,
   * so a removed sign or a hero-cleared trim is absent here too.
   */
  lightSources(): readonly SkyriverLightSource[] {
    const sources: SkyriverLightSource[] = [];
    for (let i = 0; i < this.signs.count; i += 1) {
      const source: SkyriverLinearRgb = [
        this.signs.color[i * 3]!, this.signs.color[i * 3 + 1]!, this.signs.color[i * 3 + 2]!,
      ];
      const hue: SkyriverLinearRgb = [
        this.signDistricts.unitHue[i * 3]!,
        this.signDistricts.unitHue[i * 3 + 1]!,
        this.signDistricts.unitHue[i * 3 + 2]!,
      ];
      const campaign = this.signCampaigns[i] ?? -1;
      const proxy = campaign < 0 ? null : SIGN_CAMPAIGN_LIGHT[signMediaCampaignCategoryIndex(campaign)]!;
      const campaignEmission: SkyriverLinearRgb | null = proxy === null ? null
        : [proxy[0] * SKYRIVER_EMISSIVE_GAIN, proxy[1] * SKYRIVER_EMISSIVE_GAIN, proxy[2] * SKYRIVER_EMISSIVE_GAIN];
      const legacy = campaignEmission ?? skyriverSignFinalEmission(source);
      const tinted = campaignEmission ?? skyriverDistrictSignEmission(source, hue, this.signDistricts.saturation[i]!);
      sources.push({
        id: signIdentity(this.signs, i),
        role: i < this.signs.heroCount ? 'hero-sign' : 'ordinary-sign',
        districtId: this.signDistricts.district[i]!,
        x: this.signWorldCentres[i * 3] ?? 0,
        y: this.signWorldCentres[i * 3 + 1] ?? 0,
        z: this.signWorldCentres[i * 3 + 2] ?? 0,
        sizeM: [this.signDrawnSize[i*2]!, this.signDrawnSize[i*2+1]!, 0],
        // In the warped facade plane: across it for a strip, up it for a banner.
        axis: this.signDrawnSize[i*2]! >= this.signDrawnSize[i*2+1]!
          ? [-(this.signDrawnNormal[i * 2 + 1] ?? 0), 0, this.signDrawnNormal[i * 2] ?? 1]
          : [0, 1, 0],
        emission: tinted,
        legacyEmission: legacy,
      });
    }
    for (let i = 0; i < this.trimDrawnKind.length; i += 1) {
      const kind = this.trimDrawnKind[i]!;
      if (!skyriverTrimIsLargeLight(kind)) continue;
      // The band emits warm or cold by its own seed; this reads the shader's selector, not a guess.
      const id = skyriverTrimSourceTermId(kind, this.trimDrawnSeed[i]!);
      if (id === null) throw new Error(`SKYRIVER_TRIM_SOURCE_TERM_MISSING:${kind}`);
      const term = districtSourceTerm(id);
      const districtId = this.trimDrawnDistrict[i]!;
      const district = this.districts.districts[districtId]!;
      sources.push({
        id: `trim:${i}:${kind}`,
        role: id,
        districtId,
        x: this.trimWorldCentres[i * 3]!,
        y: this.trimWorldCentres[i * 3 + 1]!,
        z: this.trimWorldCentres[i * 3 + 2]!,
        sizeM: [this.trimDrawnSize[i * 3]!, this.trimDrawnSize[i * 3 + 1]!, this.trimDrawnSize[i * 3 + 2]!],
        axis: [this.trimDrawnAxis[i * 3]!, this.trimDrawnAxis[i * 3 + 1]!, this.trimDrawnAxis[i * 3 + 2]!],
        emission: skyriverRecolorPreservingY(term.rgb, SKYRIVER_DISTRICT_UNIT_HUE[district.primary], term.saturation),
        legacyEmission: term.rgb,
      });
    }
    return sources;
  }

  /**
   * Geometry, placement and text identity of every instanced pass. Colour treatment outputs
   * (`aColor`, `aDistrictTint`, `aDistrict`, `aCard.w`) are excluded on purpose: this hash is what
   * proves the colour A/B moved no geometry, so it must not move with the colour.
   */
  geometryIdentity(): SkyriverGeometryIdentity {
    const signs = this.signs;
    const signPlacement = new Float32Array(signs.count * 9);
    for (let i = 0; i < signs.count; i += 1) {
      signPlacement[i * 9] = signs.cx[i]!;
      signPlacement[i * 9 + 1] = signs.cy[i]!;
      signPlacement[i * 9 + 2] = signs.cz[i]!;
      signPlacement[i * 9 + 3] = signs.nx[i]!;
      signPlacement[i * 9 + 4] = signs.nz[i]!;
      signPlacement[i * 9 + 5] = signs.sw[i]!;
      signPlacement[i * 9 + 6] = signs.sh[i]!;
      signPlacement[i * 9 + 7] = signs.kind[i]!;
      signPlacement[i * 9 + 8] = signs.rootHalfWidthM[i]!;
    }
    // A renamed or dropped attribute must break this proof, not hash an empty buffer: the A/B
    // geometry-identity hash is only evidence while it covers every attribute it claims to cover.
    const attribute = (mesh: THREE.InstancedMesh | THREE.Mesh, name: string): ArrayLike<number> => {
      const found = mesh.geometry.getAttribute(name);
      if (found === undefined) throw new Error(`SKYRIVER_IDENTITY_ATTRIBUTE_MISSING:${name}`);
      return found.array;
    };
    let towerAttributes = 0x811c9dc5;
    for (const name of ['aSeed', 'aTint', 'aSize', 'aLayer', 'aBuilding', 'aStepEdges', 'aMaterial']) {
      towerAttributes = hashNumbers(towerAttributes, attribute(this.towerMesh, name));
    }
    let trimAttributes = 0x811c9dc5;
    for (const name of ['aSeed', 'aKind', 'aSize']) {
      trimAttributes = hashNumbers(trimAttributes, attribute(this.trimMesh, name));
    }
    // aCard.w is the district, so the card hash reads its first three components only.
    const cards = attribute(this.impostorMesh, 'aCard');
    const cardGeometry = new Float32Array(Math.floor(cards.length / 4) * 3);
    for (let i = 0; i * 4 < cards.length; i += 1) {
      cardGeometry[i * 3] = cards[i * 4]!;
      cardGeometry[i * 3 + 1] = cards[i * 4 + 1]!;
      cardGeometry[i * 3 + 2] = cards[i * 4 + 2]!;
    }
    let signText = hashNumbers(0x811c9dc5, this.signOrder.canonicalAttribute('aAtlas'));
    signText = hashNumbers(signText, signs.seedValue.slice(0, signs.count));
    signText = hashText(signText, signs.faceId.slice(0, signs.count));
    signText = hashText(signText, signs.buildingId.slice(0, signs.count));
    signText = hashText(signText, signs.compositionId.slice(0, signs.count));
    return {
      towers: hex32(hashNumbers(0x811c9dc5, this.towerMesh.instanceMatrix.array)),
      towerAttributes: hex32(towerAttributes),
      emissionPolicy: hex32(hashNumbers(0x811c9dc5, attribute(this.towerMesh, 'aEmissionAllowed'))),
      trims: hex32(hashNumbers(0x811c9dc5, this.trimMesh.instanceMatrix.array)),
      trimAttributes: hex32(trimAttributes),
      signPlacement: hex32(hashNumbers(hashNumbers(0x811c9dc5, signPlacement), this.signOrder.canonicalAttribute('aCentre'))),
      signText: hex32(signText),
      impostors: hex32(hashNumbers(0x811c9dc5, this.impostorMesh.instanceMatrix.array)),
      impostorCards: hex32(hashNumbers(0x811c9dc5, cardGeometry)),
      counts: {
        towers: this.towerMesh.count,
        trims: this.trimMesh.count,
        signs: this.signGeometry.instanceCount,
        impostors: this.impostorMesh.count,
      },
      excludes: Object.freeze([
        'aColor (the drawn source colour)',
        'aDistrictTint (R22 target hue and saturation)',
        'aDistrict (R22 district id on towers and trims)',
        'aCard.w (R22 district id on far cards)',
      ]),
    };
  }

  /** One uniform write per material. No allocation, nothing per instance. */
  private heroWorld: THREE.Vector4[] = [];
  private heroWorldColors: THREE.Color[] = [];
  private readonly heroTopIndices = new Int32Array(13);
  private readonly heroTopDistSq = new Float64Array(13);
  private heroTopCount = 0;

  update(frame: SkyriverFrame): void {
    const timeline = getFrameTimeline();
    const orderStart = timeline.isEnabled() ? performance.now() : 0;
    frame.camera.updateMatrixWorld();
    this.signOrder.update(frame.camera, frame.time);
    if (timeline.isEnabled()) timeline.addPhaseCost('signOrderCostMs', performance.now() - orderStart);
    const cam = frame.camera.position;
    // The far representation follows the viewer: a carded structure the camera can approach is
    // redrawn as its canonical boxes before the approach, never during it.
    this.promoteFarRepresentation(cam.x, cam.y, cam.z);
    // R12: select the 12 nearest hero signs and the 13th-nearest distance with zero allocations.
    const world = this.heroWorld;
    const topIndices = this.heroTopIndices;
    const topDistSq = this.heroTopDistSq;
    let topCount = 0;
    for (let i = 0; i < world.length; i += 1) {
      const h = world[i]!;
      const dx = h.x - cam.x;
      const dy = h.y - cam.y;
      const dz = h.z - cam.z;
      const distSq = dx * dx + dy * dy + dz * dz;
      if (topCount === 13 && distSq >= topDistSq[12]!) continue;
      let pos = topCount < 13 ? topCount : 12;
      while (pos > 0 && distSq < topDistSq[pos - 1]!) {
        topIndices[pos] = topIndices[pos - 1]!;
        topDistSq[pos] = topDistSq[pos - 1]!;
        pos -= 1;
      }
      topIndices[pos] = i;
      topDistSq[pos] = distSq;
      if (topCount < 13) topCount += 1;
    }
    const u = this.towerMaterial.uniforms;
    const blades = u.uHeroBlades!.value as THREE.Vector4[];
    const colors = u.uHeroColors!.value as THREE.Color[];
    const n = Math.min(12, topCount);
    this.heroTopCount = n;
    // R15 glitch fix: spill weight falls to zero toward the 12th-nearest sign, so a sign entering or
    // leaving the uploaded set does so with no light on the facades (no one-frame spill pop).
    const edge = topCount > 12 ? Math.sqrt(topDistSq[12]!) : Infinity;
    const heroColours = this.colourSwitch.allowed ? this.heroDistrictColours : this.heroWorldColors;
    const weights = u.uHeroWeight!.value as number[];
    for (let k = 0; k < n; k += 1) {
      const idx = topIndices[k]!;
      blades[k]!.copy(world[idx]!);
      const dist = Math.sqrt(topDistSq[k]!);
      const w = edge === Infinity ? 1 : 1 - THREE.MathUtils.smoothstep(dist, edge * 0.7, edge);
      // R22: the colour-off path uploads the pre-R22 hero colours, so the A/B pair differs in the
      // district recolour alone — same heroes, same order, same spill weights.
      colors[k]!.copy(heroColours[idx]!).multiplyScalar(w);
      weights[k] = w;
    }
    u.uHeroCount!.value = n;
    const { time } = frame;
    this.towerMaterial.uniforms.uTime.value = time;
    this.trimMaterial.uniforms.uTime.value = time;
    this.signMaterial.uniforms.uTime.value = time;
    this.updateInteriorTransition(time);
  }

  stats(): SkyriverCityStats {
    return {
      towers: this.towerMesh.count,
      trims: this.trimMesh.count,
      signs: this.signGeometry.instanceCount,
      meshes: 4,
      drawCalls: this.impostorMesh.visible ? 4 : 3,
      drawCallBudget: SKYRIVER_CITY_DRAW_CALL_BUDGET,
    };
  }

  signOrderEvidence(): ReturnType<SkyriverSignOrder['evidence']> { return this.signOrder.evidence(); }

  dispose(): void {
    this.towerMesh.geometry.dispose();
    this.towerMaterial.dispose();
    this.trimMesh.geometry.dispose();
    this.trimMaterial.dispose();
    this.signGeometry.dispose();
    this.signMaterial.dispose();
    this.signDepthMesh.material.dispose();
    this.atlas.dispose();
    this.interiorAtlas.dispose();
    this.impostorMesh.geometry.dispose();
    this.impostorMaterial.dispose();
    this.impostorAtlas.dispose();
    this.towerMesh.dispose();
    this.trimMesh.dispose();
    this.impostorMesh.dispose();
  }

  private writeImpostors(far: readonly SkyriverFarTower[]): void {
    this.farCardsByDistrict.fill(0);
    const matrix = new THREE.Matrix4();
    const cards = instanceValues(this.impostorMesh.geometry, 'aCard', Math.max(far.length, 1), 4);
    let i = 0;
    for (const f of far) {
      // A promoted far tower is drawn as its exact boxes, so its card must not also be drawn.
      if (this.promotedFar.has(farTowerKey(f.layer, f.x, f.v))) continue;
      warpCanyon(f.x, f.v, warp);
      quaternion.setFromAxisAngle(UP, warp.heading);
      position.set(warp.x, IMPOSTOR_BASE_Y, warp.z);
      scale.set(f.width, f.top - IMPOSTOR_BASE_Y, f.width);
      matrix.compose(position, quaternion, scale);
      this.impostorMesh.setMatrixAt(i, matrix);
      const range = f.shape === 2 ? IMPOSTOR_SPIRE : f.shape === 1 ? IMPOSTOR_CAP : IMPOSTOR_FLAT;
      const h = hash1(f.x * 0.0131 + f.v * 0.0071 + f.layer * 1.7);
      const variant = range[0] + Math.floor(h * (range[1] - range[0]));
      const q = quantize(Math.fround(buildingSeedOf(f.x, f.v)));
      cards[i * 4] = encodeCard(variant, q);
      cards[i * 4 + 1] = f.layer;
      cards[i * 4 + 2] = hash1(h * 91.7 + 3.1) < 0.5 ? 1 : 0;
      // R22: the card's fourth component was unused. It now carries the far tower's own district,
      // from its canyon v, so the far layers desaturate with the same map and keep one draw.
      cards[i * 4 + 3] = skyriverDistrictIdAt(this.districts, f.v);
      this.farCardsByDistrict[cards[i * 4 + 3]!] += 1;
      i += 1;
    }
    this.impostorMesh.count = i;
    this.impostorMesh.instanceMatrix.needsUpdate = true;
  }

  /** Raw source records for the uploaded sign audit. */
  signMountEvidence(): {
    readonly signs: SkyriverNeonSigns;
    readonly faces: readonly SkyriverFacadeFace[];
    readonly towers: readonly number[];
    readonly trims: readonly number[];
    readonly towerOwners: readonly SkyriverTrimOwner[];
    readonly trimOwners: readonly SkyriverTrimOwner[];
  } {
    const masses = deriveDrawnTowerMasses(this.layout);
    return { signs: this.signs, faces: deriveFacadeFaces(this.layout),
      towers: this.towerSourceIndices.slice(), trims: this.trimSourceIndices.slice(),
      towerOwners: this.towerSourceIndices.map(index => {
        const mass = masses[index]!;
        return ownerOf({ ...mass, materialOwner: mass.materialOwner ?? mass.building ?? buildingSeedOf(mass.x, mass.z) }, mass.anchorV ?? mass.z);
      }),
      trimOwners: this.trimSourceIndices.map(index => {
        const original = this.trims.owner[index];
        if (original) return original;
        const part = index >= this.terraces.sourceStart
          ? this.terraces.parts[index - this.terraces.sourceStart]!
          : this.attachments.parts[index - this.trims.count]!;
        if ((part.hostId & 1) === 1) return this.trims.owner[part.hostId >>> 1]!;
        const mass = masses[part.hostId >>> 1]!;
        return ownerOf({ ...mass, materialOwner: part.materialOwner }, part.anchorV);
      }),
    };
  }

  // --- internals ----------------------------------------------------------------------------------

  private writeTowers(): void {
    const masses = deriveDrawnTowerMasses(this.layout);
    const seedIndexMap = massSeedIndexCache.get(this.layout.seed);
    if (seedIndexMap === undefined) fail('SKYRIVER_CITY_SEED_INDEX_CACHE_MISSING');
    const tint = new THREE.Color();
    const slots = Math.max(masses.length, 1);
    const seeds = instanceValues(this.towerMesh.geometry, 'aSeed', slots, 1);
    const tints = instanceValues(this.towerMesh.geometry, 'aTint', slots, 3);
    const sizes = instanceValues(this.towerMesh.geometry, 'aSize', slots, 3);
    const layers = instanceValues(this.towerMesh.geometry, 'aLayer', slots, 1);
    const stepEdges = instanceValues(this.towerMesh.geometry, 'aStepEdges', slots, 4);
    const districts = instanceValues(this.towerMesh.geometry, 'aDistrict', slots, 1);

    const buildings = instanceValues(this.towerMesh.geometry, 'aBuilding', slots, 1);
    const materials = instanceValues(this.towerMesh.geometry, 'aMaterial', slots, 1);
    const emissionAllowed = instanceValues(this.towerMesh.geometry, 'aEmissionAllowed', slots, 1);
    const nameBays = instanceValues(this.towerMesh.geometry, 'aNameBay', slots, 4);
    const urbanDeckAt = deriveUrbanDeckIndex(this.layout.seed);
    this.drawnMassesByDistrict.fill(0);
    this.towerSourceIndices.length = 0;
    this.paneCellCapacity = 0;
    let i = 0;
    for (let m = 0; m < masses.length; m += 1) {
      const mass = masses[m]!;
      // R16: in impostor mode the far layers are cards (writeImpostors), not boxes — unless the
      // viewer can approach this one, in which case its canonical boxes are drawn instead.
      if (this.farMode === 'impostor' && (mass.layer ?? 0) >= IMPOSTOR_MIN_LAYER && (mass.layer ?? 0) < FAR_DEPTH_LAYER) {
        const key = this.cardedMassKeys.get(m);
        if (key === undefined || !this.promotedFar.has(key)) continue;
      }
      // T5b: one slot, two uses. An urban mass has no sign bay, so its slot holds its street numbers
      // (zero for a stage box). The shader splits the slot on aDistrict. Avenue masses keep their bay.
      const nameBay = this.identitiesByMass.get(m)?.bay;
      if (mass.urbanDistrictIndex !== undefined) {
        if (nameBay !== undefined) fail('SKYRIVER_URBAN_MASS_HAS_NAME_BAY');
        // A deck carries its own frame. A stage box finds the deck that holds its centre.
        const deckStreet = mass.streetGrid;
        const isDeck = deckStreet !== undefined;
        const frame = deckStreet !== undefined
          ? { cxM: mass.x, czM: mass.z, widthM: mass.width, streetGrid: deckStreet }
          : urbanDeckAt(mass.x, mass.z);
        if (frame === undefined) fail(`SKYRIVER_URBAN_STAGE_DECK_MISSING:${i}`);
        const numbers = frame.streetGrid;
        if (!Number.isInteger(numbers.lampSpacingM) || numbers.lampSpacingM <= 0 || numbers.lampSpacingM >= 100) {
          fail(`SKYRIVER_URBAN_LAMP_SPACING_PACK:${i}:${numbers.lampSpacingM}`);
        }
        const role = isDeck ? URBAN_FRAME_ROLE_DECK : URBAN_FRAME_ROLE_STAGE;
        nameBays[i * 4] = role * 1000 + numbers.lotsPerSide * 100 + numbers.lampSpacingM;
        nameBays[i * 4 + 1] = numbers.alleyWidthM;
        nameBays[i * 4 + 2] = numbers.streetWidthM;
        nameBays[i * 4 + 3] = frame.widthM;
        stepEdges[i * 4 + 2] = frame.cxM;
        stepEdges[i * 4 + 3] = frame.czM;
      } else {
        for (let axis = 0; axis < 4; axis++) nameBays[i * 4 + axis] = nameBay?.[axis] ?? 0;
        // An avenue mass has no deck frame. Only an urban mass keeps a deck centre in these slots.
        stepEdges[i * 4 + 2] = 0;
        stepEdges[i * 4 + 3] = 0;
      }
      layers[i] = mass.layer ?? 0;
      stepEdges[i * 4] = mass.stepBottom ? 1 : 0;
      stepEdges[i * 4 + 1] = mass.stepTop ? 1 : 0;
      // R16 interior culture: one seed per building (its slab, tiers, crowns and annexes share it).
      buildings[i] = mass.building ?? buildingSeedOf(mass.x, mass.z);
      // R25 material identity: canonical owner seed, separate from interior culture.
      materials[i] = Math.fround(mass.materialOwner ?? mass.building ?? buildingSeedOf(mass.x, mass.z));
      emissionAllowed[i] = mass.baseRecord?.kind === 'equipment'
        || mass.supportRole !== undefined
        || mass.crownRole === 'ordinary-dark-crown' || mass.artBacking !== undefined ? 0 : 1;
      // R22: an avenue mass takes the loop district at its base building's canyon anchor, so a slab,
      // its tiers, its crowns and its annexes always share one district. An urban box takes its own
      // archetype's district, from its building. Never the warped world z this mass is drawn at.
      districts[i] = skyriverTowerDistrictId(this.districts, mass);
      this.drawnMassesByDistrict[districts[i]!] += 1;
      if (emissionAllowed[i] === 1) {
        const sideArea = 2 * (mass.width + mass.depth) * mass.height;
        const cellProfile = windowCellProfile(quantize(materials[i]!));
        this.paneCellCapacity += Math.floor(sideArea / (cellProfile.widthM * cellProfile.heightM));
      }
      // T7-3: canyon space -> the winding loop. The placement is already decided and already rounded
      // to Float32 in the authority (world/solids.ts), so the upload copies those exact values
      // rather than composing a second matrix that would round differently.
      writeAuthorityMatrix(this.towerMesh.instanceMatrix.array as Float32Array, i, this.towerAuthority[m]);
      this.towerSourceIndices[i] = m;

      tint.setHex(mass.tint, THREE.SRGBColorSpace);
      tints[i * 3] = tint.r;
      tints[i * 3 + 1] = tint.g;
      tints[i * 3 + 2] = tint.b;

      sizes[i * 3] = mass.width;
      sizes[i * 3 + 1] = mass.height;
      sizes[i * 3 + 2] = mass.depth;

      // Seeded off the layout, not off a fresh stream: same seed, same facades, on every peer.
      let seedIndex = m;
      if (seedIndexMap.has(mass)) {
        const mappedIndex = seedIndexMap.get(mass);
        if (mappedIndex === undefined || !Number.isFinite(mappedIndex) || mappedIndex < 0) {
          fail('SKYRIVER_CITY_MASS_SEED_INDEX_MISSING');
        }
        seedIndex = mappedIndex;
      } else if (isLowBaseMass(mass)) {
        fail('SKYRIVER_CITY_MASS_SEED_INDEX_MISSING');
      }
      seeds[i] = hash1(mass.x * 0.173 + mass.z * 0.0411 + mass.height * 0.0017 + seedIndex * 0.37);
      i += 1;
    }

    this.towerMesh.count = i;
    this.towerMesh.instanceMatrix.needsUpdate = true;
    // Culling off keeps the draw-call count fixed, which is what the A3 smoke test asserts.
    this.towerMesh.frustumCulled = false;
  }

  private writeTrims(): void {
    const { count, cy, sx, sy, sz, kind, seedValue } = this.trims;
    const { oldTrimCount, records } = this.roofDetailDerivation;
    const recordsByTrimIndex = new Map(records.map((record) => [record.trimIndex, record] as const));
    const drawIndices = new Int32Array(records.length);
    drawIndices.fill(-1);
    const uploadedByStratum: [number, number, number] = [0, 0, 0];
    const heroExcludedByStratum: [number, number, number] = [0, 0, 0];
    const heroBoxes = roofDetailHeroBoxCache.get(this.layout.seed) ?? [];
    const slots = Math.max(count + this.attachments.parts.length + this.terraces.parts.length, 1);
    const terraceSurfaces = new Float32Array(slots);
    const seeds = new Float32Array(slots);
    const materials = new Float32Array(slots);
    const kinds = new Float32Array(slots);
    const sizes = new Float32Array(slots * 3);
    const districts = new Float32Array(slots);
    const centres = new Float32Array(slots * 3);
    const axes = new Float32Array(slots * 3);
    this.drawnTrimsByKind.fill(0);
    this.drawnTrimsByDistrict.fill(0);
    this.trimSourceIndices.length = 0;

    // T7-3: clear space around the hero signs (see skyriverTrimBlocksHero).
    const heroes = deriveHeroBlades(this.layout);
    let drawn = 0;
    let legacyDrawnCount = -1;
    const placed: SkyriverTrimPlacement = { x: 0, z: 0, heading: 0, length: 0 };
    for (let i = 0; i < count; i += 1) {
      const detailRecord = recordsByTrimIndex.get(i);
      if (detailRecord === undefined && skyriverTrimBlocksHero(this.trims, i, heroes)) continue;
      // R16: rigid in the owner's frame (spans: each end on its own building). See placeTrim.
      placeTrim(this.trims, i, placed);
      const alongSpan = placed.length > 0 && sz[i]! >= sx[i]!;
      const acrossSpan = placed.length > 0 && sx[i]! > sz[i]!;
      const ex = acrossSpan ? placed.length : sx[i]!;
      const ez = alongSpan ? placed.length : sz[i]!;
      if (detailRecord !== undefined) {
        const drawnBox = roofDetailBox(placed.x, cy[i]!, placed.z, ex, sy[i]!, ez, placed.heading);
        if (roofDetailBlocksHero(drawnBox, heroBoxes)) {
          heroExcludedByStratum[roofDetailStratumIndex(detailRecord.stratum)] += 1;
          continue;
        }
        if (legacyDrawnCount < 0) legacyDrawnCount = drawn;
      } else if (i === oldTrimCount) {
        legacyDrawnCount = drawn;
      }
      const row = this.trimAuthority[i];
      writeAuthorityMatrix(this.trimMesh.instanceMatrix.array as Float32Array, drawn, row);
      this.trimSourceIndices[drawn] = i;
      seeds[drawn] = seedValue[i]!;
      const owner = this.trims.owner[i]!;
      materials[drawn] = trimMaterialOwnerSeed(owner);
      kinds[drawn] = kind[i]!;
      // R22: the trim's owner anchor — the same building anchor its facade's rooms and signs use.
      districts[drawn] = skyriverDistrictIdAt(this.districts, this.trims.owner[i]!.anchorV);
      this.drawnTrimsByDistrict[districts[drawn]!] += 1;
      this.drawnTrimsByKind[kind[i]!] += 1;
      sizes[drawn * 3] = ex;
      sizes[drawn * 3 + 1] = sy[i]!;
      sizes[drawn * 3 + 2] = ez;
      // The world centre of the instance as uploaded, so a light derived from a trim sits on the
      // trim that was drawn.
      centres[drawn * 3] = row!.matrix[12]!;
      centres[drawn * 3 + 1] = row!.matrix[13]!;
      centres[drawn * 3 + 2] = row!.matrix[14]!;
      // The instance's own longest axis in world space, from the same heading the matrix composes
      // with. This is the axis the trim shader's `run` measures along, so a band's soffit strip and
      // the light R23 derives from it point the same way.
      const sinH = Math.sin(placed.heading);
      const cosH = Math.cos(placed.heading);
      if (sy[i]! >= ex && sy[i]! >= ez) {
        axes[drawn * 3] = 0;
        axes[drawn * 3 + 1] = 1;
        axes[drawn * 3 + 2] = 0;
      } else if (ez >= ex) {
        axes[drawn * 3] = sinH;
        axes[drawn * 3 + 1] = 0;
        axes[drawn * 3 + 2] = cosH;
      } else {
        axes[drawn * 3] = cosH;
        axes[drawn * 3 + 1] = 0;
        axes[drawn * 3 + 2] = -sinH;
      }
      if (detailRecord !== undefined) {
        const recordIndex = i - oldTrimCount;
        drawIndices[recordIndex] = drawn;
        uploadedByStratum[roofDetailStratumIndex(detailRecord.stratum)] += 1;
      }
      drawn += 1;
    }
    if (legacyDrawnCount < 0) legacyDrawnCount = drawn;
    for (const part of [...this.attachments.parts, ...this.terraces.parts]) {
      const row = this.trimAuthority[part.sourceIndex];
      writeAuthorityMatrix(this.trimMesh.instanceMatrix.array as Float32Array, drawn, row);
      this.trimSourceIndices[drawn] = part.sourceIndex;
      seeds[drawn] = part.seedValue / 0x100000000;
      if (part.sourceIndex >= this.terraces.sourceStart) {
        terraceSurfaces[drawn] = ['rail', 'post', 'cabinet'].includes(part.role) ? 2 : 1;
      }
      materials[drawn] = part.materialOwner;
      const kind = part.role === 'rail' ? SKYRIVER_TRIM_RAILING : SKYRIVER_TRIM_ROOF_PLANT;
      kinds[drawn] = kind;
      const district = skyriverDistrictIdAt(this.districts, part.anchorV);
      districts[drawn] = district;
      this.drawnTrimsByDistrict[district] += 1;
      this.drawnTrimsByKind[kind] += 1;
      sizes.set([part.sx, part.sy, part.sz], drawn * 3);
      centres.set(row!.matrix.slice(12, 15), drawn * 3);
      const axisOffset = part.sy >= part.sx && part.sy >= part.sz ? 4 : part.sz >= part.sx ? 8 : 0;
      const length = Math.hypot(row!.matrix[axisOffset]!, row!.matrix[axisOffset + 1]!, row!.matrix[axisOffset + 2]!);
      for (let axis = 0; axis < 3; axis += 1) axes[drawn * 3 + axis] = row!.matrix[axisOffset + axis]! / length;
      drawn += 1;
    }
    this.roofDetailLegacyDrawnCount = legacyDrawnCount;
    this.roofDetailDrawIndices = drawIndices;
    this.roofDetailUploadedByStratum = uploadedByStratum;
    this.roofDetailHeroExcludedByStratum = heroExcludedByStratum;
    this.trimMesh.count = drawn;
    this.trimWorldCentres = centres.slice(0, drawn * 3);
    this.trimDrawnAxis = axes.slice(0, drawn * 3);
    this.trimDrawnKind = kinds.slice(0, drawn);
    this.trimDrawnSize = sizes.slice(0, drawn * 3);
    this.trimDrawnDistrict = districts.slice(0, drawn);
    this.trimDrawnSeed = seeds.slice(0, drawn);

    this.trimMesh.instanceMatrix.needsUpdate = true;
    this.trimMesh.geometry.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seeds, 1));
    this.trimMesh.geometry.setAttribute('aMaterial', new THREE.InstancedBufferAttribute(materials, 1));
    this.trimMesh.geometry.setAttribute('aKind', new THREE.InstancedBufferAttribute(kinds, 1));
    this.trimMesh.geometry.setAttribute('aTerraceSurface', new THREE.InstancedBufferAttribute(terraceSurfaces, 1));
    this.trimMesh.geometry.setAttribute('aSize', new THREE.InstancedBufferAttribute(sizes, 3));
    this.trimMesh.geometry.setAttribute('aDistrict', new THREE.InstancedBufferAttribute(districts, 1));
    this.trimMesh.frustumCulled = false;
  }

  private buildSignGeometry(): THREE.InstancedBufferGeometry {
    const { count, cx, cy, cz, nx, nz, sw, sh, color, kind, seedValue } = this.signs;
    const quad = createSignCaseGeometry();
    const geometry = new THREE.InstancedBufferGeometry();
    geometry.index = quad.index;
    geometry.setAttribute('position', quad.getAttribute('position'));
    geometry.setAttribute('uv', quad.getAttribute('uv'));
    geometry.setAttribute('aCaseSurface', quad.getAttribute('aCaseSurface'));

    const totalCount = count;
    geometry.instanceCount = totalCount;

    const centres = new Float32Array(totalCount * 3);
    const normals = new Float32Array(totalCount * 2);
    const sizes = new Float32Array(totalCount * 2);
    const kinds = new Float32Array(totalCount);
    const atlasRects = new Float32Array(totalCount * 4);
    const designData = new Float32Array(Math.max(totalCount, 1) * 8);
    const districtTint = new Float32Array(totalCount * 4);
    const colorArray = new Float32Array(totalCount * 3);
    const seedArray = new Float32Array(totalCount);
    const caseEnabled = new Float32Array(totalCount);
    this.signCampaigns = new Int16Array(count).fill(-1);

    // Hero blades keep stable atlas slots; ordinary signs use the remaining cells.
    const heroes = deriveHeroBlades(this.layout);
    const { vertical, horizontal } = this.atlas;
    const verticalPool = vertical.length - HERO_VERTICAL_CELLS - 1;
    const horizontalPool = horizontal.length - HERO_HORIZONTAL_CELLS;
    const heroBuildings = new Set(this.signs.buildingId.slice(0, this.signs.heroCount));
    const mediaAtlas = applySignDesignMaterial.getMediaAtlas();

    for (let i = 0; i < count; i += 1) {
      const hero = heroes[i];
      const isHero = i < heroes.length && hero !== undefined;
      const isVertical = isHero ? hero.kind !== 'panel' : sh[i]! > sw[i]!;
      const building = this.signs.buildingId[i] ?? `sign-${i}`;
      let design = planSignDesign(building, seedValue[i]!, isVertical, heroBuildings.has(building));
      const atlasVertical = isVertical && design.species !== 'ticker';
      if (!atlasVertical && isVertical) design = planSignDesign(building, seedValue[i]!, false, heroBuildings.has(building));
      const rect = isHero
        ? hero.kind === 'panel' ? horizontal[hero.cell % HERO_HORIZONTAL_CELLS]! : vertical[hero.cell % HERO_VERTICAL_CELLS]!
        : atlasVertical ? vertical[design.cell]! : horizontal[design.cell]!;

      // Media motion class and phase derivation:
      // deriveMediaMotion produces approximately forty percent static signs and sixty percent across six animated motion classes.
      const seedVal = seedValue[i]!;
      const motion = applySignDesignMaterial.deriveMediaMotion(seedVal);
      let motionClass = isVertical && motion.motionClass === 3 ? 1 : motion.motionClass;
      if (isHero && motionClass === 0) motionClass = 2;
      if (isHero && motionClass === 4) motionClass = 1;

      // Ads majority of screens/holograms:
      // Main hero panels and ordinary panels with motion class 4 or high seed become ad screens.
      const isHeroPanel = isHero && hero.kind === 'panel';
      const isScreen = (isHeroPanel && hero.cell % 4 !== 3)
        || (!isHero && !isVertical && (motion.motionClass === 4 || (seedVal > 0.40 && mediaAtlas.horizontalAds.length > 0)));

      if (isScreen) {
        const adIdx = selectSignMediaCampaign(building, this.signs.anchorV[i]!, seedVal);
        this.signCampaigns[i] = adIdx;
        const ad = mediaAtlas.horizontalAds[adIdx]!;
        const f0 = ad.frames[0]!;
        const adRect: readonly [number, number, number, number] = [f0.u0, f0.v0, f0.u1, f0.v1];
        designData[i * 8] = 0;
        designData[i * 8 + 1] = 6; // Rectangular screen.
        designData[i * 8 + 2] = 10.0 + (isHero ? 4 : motionClass); // Screen media.
        designData[i * 8 + 3] = ad.frameCount * 10.0 + motion.phase;
        designData.set(adRect, i * 8 + 4);
      } else {
        designData[i * 8] = isHero ? 0 : SIGN_SPECIES.indexOf(design.species);
        designData[i * 8 + 1] = isHero ? 6 : SIGN_SHAPES.indexOf(design.shape);
        designData[i * 8 + 2] = motionClass;
        designData[i * 8 + 3] = motion.phase;
        designData.set(rect, i * 8 + 4);
      }

      const sourceRect = isHero ? rect : kind[i] === SKYRIVER_SIGN_BANNER
        ? vertical[HERO_VERTICAL_CELLS + 1 + Math.floor(seedValue[i]! * verticalPool) % verticalPool]!
        : kind[i] === SKYRIVER_SIGN_STRIP
          ? horizontal[HERO_HORIZONTAL_CELLS + Math.floor(seedValue[i]! * horizontalPool) % horizontalPool]!
          : [0, 0, -1, -1];
      atlasRects.set(sourceRect, i * 4);

      // T7-3: canyon space -> the winding loop; the facade normal turns with the local heading.
      const world = placeNeonSign(this.signs.owner[i]!, cx[i]!, cy[i]!, cz[i]!, nx[i]!, nz[i]!);
      centres[i * 3] = world.x;
      centres[i * 3 + 1] = world.y;
      centres[i * 3 + 2] = world.z;
      normals[i * 2] = world.nx;
      normals[i * 2 + 1] = world.nz;
      sizes[i * 2] = sw[i];
      sizes[i * 2 + 1] = sh[i];
      caseEnabled[i] = signCaseProtected(this.avenueAuthority,
        centres[i * 3]!, centres[i * 3 + 1]!, centres[i * 3 + 2]!,
        normals[i * 2]!, normals[i * 2 + 1]!, sizes[i * 2]!, sizes[i * 2 + 1]!) ? 1 : 0;
      kinds[i] = kind[i];

      districtTint[i * 4] = this.signDistricts.unitHue[i * 3]!;
      districtTint[i * 4 + 1] = this.signDistricts.unitHue[i * 3 + 1]!;
      districtTint[i * 4 + 2] = this.signDistricts.unitHue[i * 3 + 2]!;
      districtTint[i * 4 + 3] = this.signDistricts.saturation[i]!;

      colorArray[i * 3] = color[i * 3]!;
      colorArray[i * 3 + 1] = color[i * 3 + 1]!;
      colorArray[i * 3 + 2] = color[i * 3 + 2]!;
      const campaign = this.signCampaigns[i]!;
      if (campaign >= 0) colorArray.set(SIGN_CAMPAIGN_LIGHT[signMediaCampaignCategoryIndex(campaign)]!, i * 3);
      seedArray[i] = seedVal;
    }

    const displaySolids: SignDisplayBox[] = [];
    for (const mesh of [this.towerMesh,this.trimMesh]) {
      const matrices=mesh.instanceMatrix.array;
      const materials=mesh.geometry.getAttribute('aMaterial');
      const masses=deriveDrawnTowerMasses(this.layout);
      const avenueMassCount=deriveCityMasses(this.layout).length;
      for(let i=0;i<mesh.count;i++) {
        if (mesh === this.trimMesh && this.trimSourceIndices[i]! >= this.trims.count) continue;
        // Sign displays avoid the avenue only. An urban tower is not an avenue wall.
        if (mesh === this.towerMesh && this.towerSourceIndices[i]! >= avenueMassCount) continue;
        const j=i*16;
        const sx=Math.hypot(matrices[j]!,matrices[j+2]!);
        const sz=Math.hypot(matrices[j+8]!,matrices[j+10]!);
        if(sx===0||sz===0)continue;
        const anchor=mesh===this.towerMesh
          ? (masses[this.towerSourceIndices[i]!]!.anchorV??masses[this.towerSourceIndices[i]!]!.z)
          : this.trims.owner[this.trimSourceIndices[i]!]!.anchorV;
        displaySolids.push({owner:`${materials.getX(i)}:${anchor}`,
          x:matrices[j+12]!,y:matrices[j+13]!,z:matrices[j+14]!,
          halfWidth:sx*.5,halfHeight:Math.abs(matrices[j+5]!)*.5,halfDepth:sz*.5,
          ax:matrices[j]!/sx,az:matrices[j+2]!/sx,bx:matrices[j+8]!/sz,bz:matrices[j+10]!/sz});
      }
    }
    const boards=Array.from({length:count},(_,i)=>{
      const length=Math.hypot(normals[i*2]!,normals[i*2+1]!);
      const normalX=normals[i*2]!/length,normalZ=normals[i*2+1]!/length;
      const owner=this.signs.owner[i]!;
      if(owner===null)fail('SKYRIVER_SIGN_MOUNT_OWNER');
      return {owner:`${trimMaterialOwnerSeed(owner)}:${owner.anchorV}`,
        x:centres[i*3]!,y:centres[i*3+1]!,z:centres[i*3+2]!,nx:normalX,nz:normalZ,
        width:sizes[i*2]!,height:sizes[i*2+1]!,mode:this.signs.mount[i]!.mode};
    });
    const displays=growWallBillboards(boards,displaySolids);
    for(let i=0;i<count;i++) {
      const display=displays[i]!;
      if(display===boards[i])continue;
      centres[i*3]=display.x;
      centres[i*3+1]=display.y;
      centres[i*3+2]=display.z;
      sizes[i*2]=display.width;
      sizes[i*2+1]=display.height;
      caseEnabled[i]=signCaseProtected(this.avenueAuthority,display.x,centres[i*3+1]!,display.z,
        display.nx,display.nz,sizes[i*2]!,sizes[i*2+1]!)?1:0;
      const hero=this.heroWorld[i];
      if(hero)hero.set(display.x,centres[i*3+1]!,display.z,sizes[i*2+1]!*.5);
    }
    const initialHeroUniforms=this.towerMaterial.uniforms.uHeroBlades!.value as THREE.Vector4[];
    for(let i=0;i<Math.min(this.heroWorld.length,initialHeroUniforms.length);i++) {
      initialHeroUniforms[i]!.copy(this.heroWorld[i]!);
    }

    geometry.setAttribute('aCentre', new THREE.InstancedBufferAttribute(centres, 3));
    geometry.setAttribute('aNormal', new THREE.InstancedBufferAttribute(normals, 2));
    geometry.setAttribute('aSize', new THREE.InstancedBufferAttribute(sizes, 2));
    geometry.setAttribute('aColor', new THREE.InstancedBufferAttribute(colorArray, 3));
    geometry.setAttribute('aKind', new THREE.InstancedBufferAttribute(kinds, 1));
    geometry.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seedArray, 1));
    geometry.setAttribute('aCaseEnabled', new THREE.InstancedBufferAttribute(caseEnabled, 1));
    geometry.setAttribute('aAtlas', new THREE.InstancedBufferAttribute(atlasRects, 4));
    geometry.setAttribute('aDistrictTint', new THREE.InstancedBufferAttribute(districtTint, 4));

    applySignDesignMaterial(this.signMaterial, designData, mediaAtlas);
    this.signWorldCentres = centres.slice(0, count * 3);
    this.signDrawnNormal = normals.slice(0, count * 2);
    this.signDrawnSize = sizes.slice(0,count*2);
    for (let i = 0; i < this.signs.heroCount; i += 1) {
      const campaign = this.signCampaigns[i]!;
      if (campaign < 0) continue;
      const rgb = SIGN_CAMPAIGN_LIGHT[signMediaCampaignCategoryIndex(campaign)]!;
      this.heroWorldColors[i]!.setRGB(...rgb);
      this.heroDistrictColours[i]!.setRGB(...rgb);
    }

    quad.dispose();
    return geometry;
  }
}

/**
 * Copies an authority row's exact Float32 matrix into an instance buffer slot.
 *
 * A missing row means the renderer is about to draw a component the authoritative physical set does
 * not contain — the T1 defect in miniature — so it fails loudly rather than drawing a ghost.
 */
function writeAuthorityMatrix(
  target: Float32Array,
  slot: number,
  row: SkyriverSolidComponent | undefined,
): void {
  if (row === undefined) fail('SKYRIVER_CITY_COMPONENT_AUTHORITY_MISSING');
  const base = slot * AFFINE_STRIDE;
  for (let k = 0; k < AFFINE_STRIDE; k += 1) target[base + k] = row.matrix[k]!;
}

/** Construction-time scratch for the canyon -> loop warp (instance writes happen once, at boot). */
const warp: WarpOut = { x: 0, z: 0, heading: 0 };
const direction = { x: 0, z: 0 };
const quaternion = new THREE.Quaternion();
const position = new THREE.Vector3();
const scale = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);
