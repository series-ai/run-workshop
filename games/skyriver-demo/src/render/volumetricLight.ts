/**
 * @file volumetricLight.ts — Shared volumetric lighting constants, density field, beam optics, and surface environment.
 *
 * This module defines shared constants, uniforms, and GLSL helpers for volume fog, atmosphere, and vehicle surface shaders.
 */
import * as THREE from 'three';

/**
 * Fog field constants from R22.
 * The volume fog pass and atmosphere shaders use these values.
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
  /** Deck gain multiplier. */
  deckGain: 0.45,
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

/**
 * Steradians in a full sphere. The one constant the scatter proxy is normalised by.
 *
 * Exported so `SKYRIVER_SCATTER_RESPONSE_GLSL` is generated from this same value and the two cannot
 * drift apart.
 */
export const SKYRIVER_SCATTER_SPHERE_SR = 4 * Math.PI;

/**
 * The spatial scatter response of one source at one world distance.
 *
 * Units. `litAreaM2` is square metres of actually lit emitting surface; `distanceM` is metres of
 * world distance; the quotient is dimensionless. It reads as the share of the sphere around the
 * sample that the lit area subtends. It is a bounded geometric proxy, NOT a photometric
 * measurement: the source carries no SI radiometric unit, nothing here is calibrated against a
 * luminance meter, and the proxy has no orientation term, so a sample behind a one-sided facade
 * still receives its response.
 *
 * The two properties it exists for:
 *   - Bounded. 1 at zero distance, falling monotonically, so a sample beside a source receives the
 *     source's own emission and never a multiple of it.
 *   - Area-driven. Far away it goes as `litArea / (4 pi d^2)`, so a large lit facade reaches
 *     further than a small one on its own geometry, with no range clamp to fake the difference.
 *
 * `litArea / (litArea + 4 pi d^2)` is the same curve as `1 / (1 + (d / r)^2)` with
 * `r = skyriverScatterRadiusM(litArea)`. The area form is the one the shader runs, because it keeps
 * the unit visible where it is used.
 */
export function skyriverScatterResponse(litAreaM2: number, distanceM: number): number {
  const area = Math.max(0, litAreaM2);
  const distance = Math.max(0, distanceM);
  const denominator = area + SKYRIVER_SCATTER_SPHERE_SR * distance * distance;
  return denominator > 0 ? area / denominator : 0;
}

/**
 * The GLSL twin of `skyriverScatterResponse`, generated from the one exported sphere constant so
 * the marcher, surface shaders, and the CPU rank cannot drift apart.
 */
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
 * Shared GLSL helpers for surface shaders (`shuttle.ts` and `traffic.ts`).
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

/** GLSL definition of the shared volume density field. */
export const SKYRIVER_VOLUME_DENSITY_GLSL = /* glsl */ `
#define VOL_DENSITY_LOW ${SKYRIVER_VOLUME_FIELD.densityLow.toExponential(6)}
#define VOL_DENSITY_HIGH ${SKYRIVER_VOLUME_FIELD.densityHigh.toExponential(6)}
#define VOL_FLOOR_Y ${SKYRIVER_VOLUME_FIELD.floorY.toFixed(1)}
#define VOL_RANGE_Y ${SKYRIVER_VOLUME_FIELD.rangeY.toFixed(1)}
#define VOL_DEEP_THINNING ${SKYRIVER_VOLUME_FIELD.deepThinning.toFixed(4)}
#define VOL_DEEP_EDGE_Y ${SKYRIVER_VOLUME_FIELD.deepEdgeY.toFixed(1)}
#define VOL_DECK_GAIN ${SKYRIVER_VOLUME_FIELD.deckGain.toFixed(4)}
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

float volumeDensity( float h ) {
  float grade = volumeGrade( h );
  float deep = volumeDeep( h );
  float density = mix( VOL_DENSITY_LOW, VOL_DENSITY_HIGH, grade );
  density *= 1.0 - VOL_DEEP_THINNING * deep;
  density *= 1.0 + VOL_DECK_GAIN * ( 1.0 - smoothstep( VOL_DECK_START_Y, VOL_DECK_END_Y, h ) ) * ( 1.0 - deep );
  return max( density, 0.0 );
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

float skyriverPathOpticalDepth( float y0, float y1, float pathDistanceM ) {
  float yMid = 0.5 * ( y0 + y1 );
  float d0 = volumeDensity( y0 );
  float dMid = volumeDensity( yMid );
  float d1 = volumeDensity( y1 );
  return pathDistanceM * ( d0 + 4.0 * dMid + d1 ) / 6.0;
}
`;
