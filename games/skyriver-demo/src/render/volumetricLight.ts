/**
 * @file volumetricLight.ts — Shared volumetric lighting constants, density field, beam optics, and surface environment.
 *
 * This module defines shared constants, uniforms, and GLSL helpers for volume fog, atmosphere, city, and vehicle surface shaders.
 */
import * as THREE from 'three';
import {
  DISTRICT_AIR_AVENUE_DECK_GAIN,
  DISTRICT_SMOG_BASE_CAP,
  DISTRICT_SMOG_FULL_M,
  DISTRICT_SMOG_ZERO_M,
} from '../world/districtAir';

/**
 * Fog field constants from R22.
 * The volume fog pass, atmosphere shaders, and city shaders use these values.
 */
export const SKYRIVER_VOLUME_FIELD = Object.freeze({
  densityLow: 0.00078,
  densityHigh: 0.0001,
  floorY: 40,
  rangeY: 1900,
  /** Deep void thinning factor. */
  deepThinning: 0.45,
  /** Deep edge elevation in metres. */
  deepEdgeY: -900,
  /** Deck gain at the avenue air. The district deck scale multiplies it in the volume pass. */
  deckGain: DISTRICT_AIR_AVENUE_DECK_GAIN,
  deckStartY: 120,
  deckEndY: 600,
});

/** Source radiance scale for the measured cone response. */
export const SEARCHLIGHT_RADIANCE_GAIN = 3072;

/** Shared conversion from source radiance to fog scatter. */
export const SKYRIVER_VOLUME_SCATTER_GAIN = 0.55;

/** Radiance gain for god rays. */
export const GOD_RAY_RADIANCE_GAIN = 8;

/** Common Henyey-Greenstein asymmetry parameter. */
export const SKYRIVER_BEAM_HG_G = 0.55;

/** Default volumetric local-light distance window in metres (fade start and outer cutoff radius). */
export const SKYRIVER_VOLUME_LIGHT_RANGE = Object.freeze({ fadeStartM: 350, radiusM: 780 });

/** Default volumetric local-light scatter gain multiplier. */
export const SKYRIVER_VOLUME_LOCAL_LIGHT_GAIN = 2.4;

/** Steradians in a full sphere (`4 * Math.PI`). */
export const SKYRIVER_SCATTER_SPHERE_SR = 4 * Math.PI;

/**
 * Computes the bounded geometric scatter response (`litAreaM2 / (litAreaM2 + 4 * pi * distanceM^2)`)
 * in the range `[0, 1]`.
 */
export function skyriverScatterResponse(litAreaM2: number, distanceM: number): number {
  const area = Math.max(0, litAreaM2);
  const distance = Math.max(0, distanceM);
  const denominator = area + SKYRIVER_SCATTER_SPHERE_SR * distance * distance;
  return denominator > 0 ? area / denominator : 0;
}

/** GLSL twin of `skyriverScatterResponse`. */
export const SKYRIVER_SCATTER_RESPONSE_GLSL = /* glsl */ `
#define VOL_SCATTER_SPHERE_SR ${SKYRIVER_SCATTER_SPHERE_SR}

float scatterResponse( float litAreaM2, float distanceM ) {
  float area = max( litAreaM2, 0.0 );
  float denominator = area + VOL_SCATTER_SPHERE_SR * distanceM * distanceM;
  return denominator > 0.0 ? area / denominator : 0.0;
}
`;

export interface SkyriverVolumetricEnvironmentUniforms {
  /** Linear RGB district haze tint from heldHazeTint (neutral [1, 1, 1] when colour-off). */
  readonly uEnvDistrictTint: { value: THREE.Vector3 };
  /** Combined volumetric scatter gain: SKYRIVER_VOLUME_SCATTER_GAIN * district.scatterScale. */
  readonly uEnvScatterGain: { value: number };
  /** Volumetric local-light gain: uLocalLightGain (default 2.4). */
  readonly uEnvLocalLightGain: { value: number };
  /** Searchlight gain scale: uSearchlightGainScale (default 1.0). */
  readonly uEnvBeamGain: { value: number };
  /** Volumetric local-light distance window: x = fadeStartM (350), y = radiusM (780). */
  readonly uEnvLightRange: { value: THREE.Vector2 };
}

export interface SkyriverVolumetricEnvironment {
  readonly uniforms: SkyriverVolumetricEnvironmentUniforms;
}

export function createSkyriverVolumetricEnvironment(): SkyriverVolumetricEnvironment {
  return {
    uniforms: {
      uEnvDistrictTint: { value: new THREE.Vector3(1, 1, 1) },
      uEnvScatterGain: { value: SKYRIVER_VOLUME_SCATTER_GAIN },
      uEnvLocalLightGain: { value: SKYRIVER_VOLUME_LOCAL_LIGHT_GAIN },
      uEnvBeamGain: { value: 1.0 },
      uEnvLightRange: {
        value: new THREE.Vector2(
          SKYRIVER_VOLUME_LIGHT_RANGE.fadeStartM,
          SKYRIVER_VOLUME_LIGHT_RANGE.radiusM,
        ),
      },
    },
  };
}

export function updateSkyriverVolumetricEnvironment(
  env: SkyriverVolumetricEnvironment,
  tintR: number,
  tintG: number,
  tintB: number,
  scatterScale: number,
  scatterGain: number,
  localLightGain: number,
  beamGain: number,
  fadeStartM: number,
  radiusM: number,
): void {
  const u = env.uniforms;
  u.uEnvDistrictTint.value.set(tintR, tintG, tintB);
  u.uEnvScatterGain.value = scatterGain * scatterScale;
  u.uEnvLocalLightGain.value = localLightGain;
  u.uEnvBeamGain.value = beamGain;
  u.uEnvLightRange.value.set(fadeStartM, radiusM);
}

/**
 * Shared GLSL helpers for surface shaders (`shuttle.ts`, `traffic.ts`, and `city.ts`).
 * Do not include in `volumeFog.ts` or `atmosphere.ts`, which already include `SKYRIVER_SCATTER_RESPONSE_GLSL`.
 */
export const SKYRIVER_VOLUMETRIC_SURFACE_GLSL = /* glsl */ `
uniform vec3 uEnvDistrictTint;
uniform float uEnvScatterGain;
uniform float uEnvLocalLightGain;
uniform float uEnvBeamGain;
uniform vec2 uEnvLightRange;

${SKYRIVER_SCATTER_RESPONSE_GLSL}

float skyriverSurfacePhaseHG( float cosTheta ) {
  float g = ${SKYRIVER_BEAM_HG_G};
  return ( 1.0 - g * g ) / pow( max( 1.0 + g * g - 2.0 * g * cosTheta, 1e-3 ), 1.5 );
}

vec3 skyriverSurfaceHazeColor( vec3 colorLinear, float distToEmitter, float distToCamera ) {
  vec3 hazeTint = vec3( dot( colorLinear, vec3( 0.2126, 0.7152, 0.0722 ) ) ) * uEnvDistrictTint;
  float hazeMix = 1.0 - exp( - ( distToEmitter + distToCamera ) * 0.0004 );
  return mix( colorLinear, hazeTint, hazeMix );
}

float skyriverVolumetricRangeWeight( float distanceM ) {
  return 1.0 - smoothstep( uEnvLightRange.x, uEnvLightRange.y, distanceM );
}

float skyriverVolumetricAreaResponse( float litAreaM2, float rawDistanceM ) {
  float softDistM = sqrt( rawDistanceM * rawDistanceM + 64.0 );
  float gainNorm = ( uEnvScatterGain * uEnvLocalLightGain ) / ${SKYRIVER_VOLUME_SCATTER_GAIN * SKYRIVER_VOLUME_LOCAL_LIGHT_GAIN};
  return scatterResponse( litAreaM2, softDistM ) * skyriverVolumetricRangeWeight( rawDistanceM ) * gainNorm;
}
`;

/**
 * The district air chroma, GLSL. The colour takes the chroma's hue at its own luminance. `weight` is the
 * urban weight: 0 returns the colour unchanged, 1 gives the full chroma, and between they mix linearly.
 * This is the GPU twin of `applyAirTint` in world/districtAir.ts. Shared by the analytic fog, the sky and
 * the volume pass.
 */
export const SKYRIVER_AIR_TINT_GLSL = /* glsl */ `
vec3 skyriverAirTinted( vec3 colour, vec3 chroma, float weight ) {
  float yColour = dot( colour, vec3( 0.2126, 0.7152, 0.0722 ) );
  float yChroma = dot( chroma, vec3( 0.2126, 0.7152, 0.0722 ) );
  vec3 target = chroma * ( yColour / max( yChroma, 1e-6 ) );
  return mix( colour, target, clamp( weight, 0.0, 1.0 ) );
}
`;

/**
 * GLSL definition of the shared volume density field.
 * `volumeDensityDeck` takes the district deck scale: 1 is the avenue deck, and `volumeDensity` is that
 * function at 1. `volumeDensityAt` and `volumePathOpticalDepth` take the deck scale and the smog
 * scale of the district air. The city shaders keep the avenue values through `volumeDensity`.
 */
export const SKYRIVER_VOLUME_DENSITY_GLSL = /* glsl */ `
#define VOL_DENSITY_LOW ${SKYRIVER_VOLUME_FIELD.densityLow.toExponential(6)}
#define VOL_DENSITY_HIGH ${SKYRIVER_VOLUME_FIELD.densityHigh.toExponential(6)}
#define VOL_FLOOR_Y ${SKYRIVER_VOLUME_FIELD.floorY.toFixed(1)}
#define VOL_RANGE_Y ${SKYRIVER_VOLUME_FIELD.rangeY.toFixed(1)}
#define VOL_DEEP_THINNING ${SKYRIVER_VOLUME_FIELD.deepThinning.toFixed(4)}
#define VOL_DEEP_EDGE_Y ${SKYRIVER_VOLUME_FIELD.deepEdgeY.toFixed(1)}
// The base deck gain at the avenue air. The district deck scale multiplies it.
#define VOL_DECK_GAIN_BASE ${SKYRIVER_VOLUME_FIELD.deckGain.toFixed(4)}
#define VOL_DECK_START_Y ${SKYRIVER_VOLUME_FIELD.deckStartY.toFixed(1)}
#define VOL_DECK_END_Y ${SKYRIVER_VOLUME_FIELD.deckEndY.toFixed(1)}

float volumeGrade( float h ) {
  float t = clamp( ( h - VOL_FLOOR_Y ) / VOL_RANGE_Y, 0.0, 1.0 );
  return t * t * ( 3.0 - 2.0 * t );
}

// The legacy field writes this as smoothstep( 0.0, -900.0, h ). GLSL leaves edge0 >= edge1
// undefined, so the intended inverse ratio is written out and then smoothed by hand.
float volumeDeep( float h ) {
  float t = clamp( h / VOL_DEEP_EDGE_Y, 0.0, 1.0 );
  return t * t * ( 3.0 - 2.0 * t );
}

// deckScale multiplies the deck term only. 1.0 is the avenue deck.
float volumeDensityDeck( float h, float deckScale ) {
  float grade = volumeGrade( h );
  float deep = volumeDeep( h );
  float density = mix( VOL_DENSITY_LOW, VOL_DENSITY_HIGH, grade );
  density *= 1.0 - VOL_DEEP_THINNING * deep;
  density *= 1.0 + VOL_DECK_GAIN_BASE * deckScale * ( 1.0 - smoothstep( VOL_DECK_START_Y, VOL_DECK_END_Y, h ) ) * ( 1.0 - deep );
  return max( density, 0.0 );
}

float volumeDensity( float h ) {
  return volumeDensityDeck( h, 1.0 );
}

float volumeHash( vec3 p ) {
  p = fract( p * vec3( 0.1031, 0.1030, 0.0973 ) );
  p += dot( p, p.yxz + 33.33 );
  return fract( ( p.x + p.y ) * p.z );
}

float volumeNoise( vec3 p ) {
  vec3 cell = floor( p );
  vec3 f = fract( p );
  f = f * f * ( 3.0 - 2.0 * f );
  return mix(
    mix( mix( volumeHash( cell ), volumeHash( cell + vec3( 1, 0, 0 ) ), f.x ),
      mix( volumeHash( cell + vec3( 0, 1, 0 ) ), volumeHash( cell + vec3( 1, 1, 0 ) ), f.x ), f.y ),
    mix( mix( volumeHash( cell + vec3( 0, 0, 1 ) ), volumeHash( cell + vec3( 1, 0, 1 ) ), f.x ),
      mix( volumeHash( cell + vec3( 0, 1, 1 ) ), volumeHash( cell + vec3( 1, 1, 1 ) ), f.x ), f.y ), f.z );
}

// The district smog at a height above its deck. GPU twin of districtSmogScaleAt in world/districtAir.ts.
// The base scale, capped, applies at every height. The part above the cap fades out between the two heights.
float skyriverSmogAt( float smogScale, float aboveDeckM ) {
  float base = min( smogScale, ${DISTRICT_SMOG_BASE_CAP.toFixed(2)} );
  float extra = smogScale - base;
  float fade = 1.0 - smoothstep( ${DISTRICT_SMOG_FULL_M.toFixed(1)}, ${DISTRICT_SMOG_ZERO_M.toFixed(1)}, aboveDeckM );
  return base + extra * fade;
}

// One moving air mass supplies both absorption and light scatter.
// Large integration intervals remove detail below their sampling scale.
// deckScale: the district deck multiplier. smogScale: the district smog multiplier on the whole density,
// with the height rule (skyriverSmogAt) counted from smogDeckY. Both are 1.0 at the avenue air.
float volumeDensityAt( vec3 world, float timeS, float footprintM, float deckScale, float smogScale, float smogDeckY ) {
  vec3 air = world - vec3( 3.2, 0.6, -1.8 ) * timeS;
  float broadWeight = 1.0 - smoothstep( 90.0, 360.0, footprintM );
  float fineWeight = 1.0 - smoothstep( 18.0, 84.0, footprintM );
  float modulation = 1.0;
  if ( broadWeight > 0.0 ) {
    modulation += ( volumeNoise( air / vec3( 180.0, 92.0, 180.0 ) ) - 0.5 ) * 0.82 * broadWeight;
  }
  if ( fineWeight > 0.0 ) {
    modulation += ( volumeNoise( air / vec3( 48.0, 24.0, 48.0 ) + vec3( 17.3, 9.1, 31.7 ) ) - 0.5 ) * 0.38 * fineWeight;
  }
  return volumeDensityDeck( world.y, deckScale ) * modulation * skyriverSmogAt( smogScale, world.y - smogDeckY );
}

float volumePathOpticalDepth( vec3 origin, vec3 endpoint, float timeS, float deckScale, float smogScale, float smogDeckY ) {
  float distanceM = length( endpoint - origin );
  float footprintM = distanceM / 3.0;
  float d0 = volumeDensityAt( mix( origin, endpoint, 0.15 ), timeS, footprintM, deckScale, smogScale, smogDeckY );
  float d1 = volumeDensityAt( mix( origin, endpoint, 0.50 ), timeS, footprintM, deckScale, smogScale, smogDeckY );
  float d2 = volumeDensityAt( mix( origin, endpoint, 0.85 ), timeS, footprintM, deckScale, smogScale, smogDeckY );
  return distanceM * ( d0 * 0.28 + d1 * 0.44 + d2 * 0.28 );
}
`;

/** Shared GLSL beam optics helpers. */
export const SKYRIVER_BEAM_OPTICS_GLSL = /* glsl */ `
#define SEARCHLIGHT_RADIANCE_GAIN ${SEARCHLIGHT_RADIANCE_GAIN.toFixed(1)}
#define GOD_RAY_RADIANCE_GAIN ${GOD_RAY_RADIANCE_GAIN.toFixed(1)}
#define BEAM_HG_G ${SKYRIVER_BEAM_HG_G.toFixed(2)}
#define BEAM_SCATTER_GAIN ${SKYRIVER_VOLUME_SCATTER_GAIN.toFixed(2)}

float skyriverPhaseHG( float cosTheta ) {
  float g = BEAM_HG_G;
  return ( 1.0 - g * g ) / pow( max( 1.0 + g * g - 2.0 * g * cosTheta, 1e-3 ), 1.5 );
}

float skyriverBeamRadialProfile( float u, float softness ) {
  float penumbra = exp( - 3.0 * u * u * softness / 8.0 ) * ( 1.0 - smoothstep( 0.7, 1.0, u ) );
  float core = exp( - 16.0 * u * u * softness / 8.0 );
  return penumbra + 1.5 * core;
}

float skyriverBeamRadial( float r, float coneRadius, float softness ) {
  float u = clamp( r / max( coneRadius, 1e-3 ), 0.0, 1.0 );
  return skyriverBeamRadialProfile( u, softness );
}

float skyriverBeamFalloff( float r0, float coneRadius ) {
  return ( r0 * r0 ) / max( coneRadius * coneRadius, 1e-4 );
}

float skyriverEmitterGlow( float distToEmitter, float r0 ) {
  return exp( - distToEmitter / max( 4.0 * r0, 1.0 ) );
}

float skyriverBeamAlongFade( float alongNorm, float fadeStart ) {
  return 1.0 - smoothstep( fadeStart, 1.0, alongNorm );
}

float skyriverBeamSpatial( float radial, float falloff, float alongFade, float emitterGlow ) {
  return alongFade * ( radial * falloff ) + emitterGlow * 0.4 * radial / 2.5;
}

vec3 skyriverBeamColor( vec3 colorLinear, vec3 tint, float distToEmitter, float distToCamera ) {
  vec3 hazeTint = vec3( dot( colorLinear, vec3( 0.2126, 0.7152, 0.0722 ) ) ) * tint;
  float hazeMix = 1.0 - exp( - ( distToEmitter + distToCamera ) * 0.0004 );
  return mix( colorLinear, hazeTint, hazeMix );
}
`;
