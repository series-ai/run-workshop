/**
 * @file bokehOutputPass.ts - Low-draw-call depth-of-field bokeh, lens effects, and ACES output pass.
 *
 * Depth-of-field modes:
 *   - `off`: 1 draw call. Apply tone mapping and output color transfer with no blur.
 *   - `fused`: 1 draw call (0 extra draws, default). Apply subtle far-canyon optical softening
 *     (1.85 px maximum radius at 720p). Keep 0..930 m geometry and open-sky streaks sharp.
 *   - `fused-medium`: 1 draw call (0 extra draws). Apply balanced far-canyon optical softening
 *     (2.90 px maximum radius at 720p). Keep 0..630 m geometry and open-sky streaks sharp.
 *   - `half-res`: 2 draw calls (+1 draw). Gather half-resolution 24-tap bokeh and composite it
 *     in the output pass.
 *
 * Zero-draw output lens effects (enabled by default on staged frames):
 *   - `blueNoiseGrain`: Apply blue-noise sky/fog de-banding and micro-grain after sRGB transfer.
 *   - `chromaticShift`: Apply boost-linked radial red/blue shift near screen corners.
 *   - `vignette`: Apply speed-linked peripheral linear exposure falloff before tone mapping.
 *   - `canopyDrops`: Apply peripheral canopy raindrop refraction during High-tier rain.
 */
import * as THREE from 'three';
import { FullScreenQuad, Pass } from 'three/examples/jsm/postprocessing/Pass.js';
import {
  SKYRIVER_BLUE_NOISE_BYTES,
  SKYRIVER_BLUE_NOISE_HEIGHT,
  SKYRIVER_BLUE_NOISE_WIDTH,
} from './blueNoiseTile';

export type SkyriverDofMode = 'off' | 'fused' | 'fused-medium' | 'half-res';

export interface SkyriverLensFxConfig {
  readonly blueNoiseGrain: boolean;
  readonly chromaticShift: boolean;
  readonly vignette: boolean;
  readonly canopyDrops: boolean;
}

export const SKYRIVER_DEFAULT_LENS_FX: SkyriverLensFxConfig = Object.freeze({
  blueNoiseGrain: true,
  chromaticShift: true,
  vignette: true,
  canopyDrops: true,
});

export interface SkyriverDofFocusState {
  readonly mode: SkyriverDofMode;
  readonly focusDistanceM: number;
  readonly clearSpanM: number;
  readonly fullBlurSpanM: number;
  readonly bokehBoost: number;
  readonly maxRadiusPx: number;
  readonly extraDraws: number;
  readonly lensFx: SkyriverLensFxConfig;
  readonly lensFxActive: boolean;
}

export interface SkyriverBokehOutputPassOptions {
  readonly camera: THREE.PerspectiveCamera;
  readonly depthTexture: () => THREE.Texture | null;
  readonly depthValid: () => boolean;
}

const VERTEX_SHADER = /* glsl */ `
precision highp float;

uniform mat4 modelViewMatrix;
uniform mat4 projectionMatrix;

attribute vec3 position;
attribute vec2 uv;

varying vec2 vUv;

void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );
}
`;

const SHARED_COC_GLSL = /* glsl */ `
uniform sampler2D tDepth;
uniform vec2 uFullResolution;
uniform vec2 uCameraRange;
uniform vec4 uFocusParams; // x: focusDistM, y: clearSpanM, z: fullBlurSpanM, w: maxRadiusPx
uniform vec4 uShuttleGuard; // x: uvX, y: uvY, z: aspect, w: enabled (0 or 1)
uniform float uBokehBoost;

float skyriverViewDepth( float depth01 ) {
  float nearPlane = uCameraRange.x;
  float farPlane = uCameraRange.y;
  return nearPlane * farPlane / max( farPlane - depth01 * ( farPlane - nearPlane ), 1e-6 );
}

float skyriverCoc01( float depth01, vec2 sampleUv ) {
  // Open skydome pixels have no opaque geometry. Keep sky, rain streaks, and flying traffic sharp.
  if ( depth01 >= 0.999985 ) {
    return 0.0;
  }

  float viewDepth = skyriverViewDepth( depth01 );
  float clearEnd = uFocusParams.x + uFocusParams.y;
  float fullBlurEnd = clearEnd + max( uFocusParams.z, 1.0 );

  float farCoc = smoothstep( clearEnd, fullBlurEnd, viewDepth );
  if ( farCoc <= 0.0 ) {
    return 0.0;
  }

  // Keep shuttle engine plumes sharp when the craft is in front of distant canyon walls.
  vec2 guardDelta = vec2( ( sampleUv.x - uShuttleGuard.x ) * uShuttleGuard.z, sampleUv.y - uShuttleGuard.y );
  float plumeGuard = smoothstep( 0.06, 0.12, length( guardDelta ) );
  return farCoc * mix( 1.0, plumeGuard, uShuttleGuard.w );
}
`;

const TONE_MAP_FN_GLSL = /* glsl */ `
vec3 skyriverToneMap( vec3 color ) {
  #ifdef LINEAR_TONE_MAPPING
    return LinearToneMapping( color );
  #elif defined( REINHARD_TONE_MAPPING )
    return ReinhardToneMapping( color );
  #elif defined( CINEON_TONE_MAPPING )
    return CineonToneMapping( color );
  #elif defined( ACES_FILMIC_TONE_MAPPING )
    return ACESFilmicToneMapping( color );
  #elif defined( AGX_TONE_MAPPING )
    return AgXToneMapping( color );
  #elif defined( NEUTRAL_TONE_MAPPING )
    return NeutralToneMapping( color );
  #else
    return color;
  #endif
}
`;

/**
 * Half-resolution 24-tap Vogel disc gather shader for `half-res`.
 * Apply reversible Karis compression to prevent 1-pixel HDR emitter bloat.
 */
const HALF_RES_GATHER_FRAGMENT = /* glsl */ `
precision highp float;

uniform sampler2D tDiffuse;
varying vec2 vUv;

${SHARED_COC_GLSL}

const int TAP_COUNT = 24;
const float GOLDEN_ANGLE = 2.39996323;

vec3 karisCompress( vec3 hdr ) {
  float luma = dot( hdr, vec3( 0.2126, 0.7152, 0.0722 ) );
  return hdr / ( 1.0 + max( luma, 0.0 ) );
}

vec3 karisExpand( vec3 compressed ) {
  float luma = dot( compressed, vec3( 0.2126, 0.7152, 0.0722 ) );
  return compressed / max( 1.0 - min( luma, 0.985 ), 0.015 );
}

void main() {
  vec2 texel = 1.0 / max( uFullResolution, vec2( 1.0 ) );

  float d00 = texture2D( tDepth, vUv + vec2( -0.5, -0.5 ) * texel ).r;
  float d10 = texture2D( tDepth, vUv + vec2(  0.5, -0.5 ) * texel ).r;
  float d01 = texture2D( tDepth, vUv + vec2( -0.5,  0.5 ) * texel ).r;
  float d11 = texture2D( tDepth, vUv + vec2(  0.5,  0.5 ) * texel ).r;
  float bgDepth01 = max( max( d00, d10 ), max( d01, d11 ) );

  float centerCoc = skyriverCoc01( bgDepth01, vUv );
  float maxRadiusPx = uFocusParams.w;
  float searchRadiusPx = centerCoc * maxRadiusPx;

  vec3 baseRgb = texture2D( tDiffuse, vUv ).rgb;
  if ( searchRadiusPx < 0.35 ) {
    gl_FragColor = vec4( baseRgb, centerCoc );
    return;
  }

  float centerSampleCoc = skyriverCoc01( texture2D( tDepth, vUv ).r, vUv );
  float centerVis = smoothstep( 0.0, 0.12, centerSampleCoc );
  float totalWeight = max( 0.1, centerVis );
  vec3 accumRgb = karisCompress( baseRgb ) * totalWeight;

  for ( int i = 0; i < TAP_COUNT; i ++ ) {
    float fi = float( i );
    float rNorm = sqrt( ( fi + 0.5 ) / float( TAP_COUNT ) );
    float theta = fi * GOLDEN_ANGLE;
    vec2 dir = vec2( cos( theta ), sin( theta ) );
    float tapDistPx = rNorm * searchRadiusPx;
    vec2 sampleUv = clamp( vUv + dir * ( tapDistPx * texel ), texel * 0.5, 1.0 - texel * 0.5 );

    float sampleDepth01 = texture2D( tDepth, sampleUv ).r;
    float sampleCoc = skyriverCoc01( sampleDepth01, sampleUv );
    float sampleRadiusPx = sampleCoc * maxRadiusPx;

    float featherPx = 0.85;
    float visW = smoothstep( tapDistPx - featherPx, tapDistPx + featherPx, sampleRadiusPx );
    float radialW = exp( -1.8 * rNorm * rNorm );
    float w = visW * radialW;

    accumRgb += karisCompress( texture2D( tDiffuse, sampleUv ).rgb ) * w;
    totalWeight += w;
  }

  gl_FragColor = vec4( karisExpand( accumRgb / max( totalWeight, 1e-4 ) ), centerCoc );
}
`;

/**
 * Full-resolution output shader.
 * Combine depth-of-field bokeh, peripheral canopy raindrop refraction, boost-linked radial
 * chromatic shift, speed-linked corner vignette, ACES tone mapping, sRGB transfer, and
 * blue-noise de-banding grain in one output draw call.
 */
const OUTPUT_FRAGMENT = /* glsl */ `
precision highp float;

uniform sampler2D tDiffuse;
uniform sampler2D tBokeh;
uniform sampler2D tBlueNoise;
uniform int uDofMode;
uniform vec4 uLensFxFlags; // x: blueNoiseGrain, y: chromaticShift, z: vignette, w: canopyDrops
uniform vec4 uLensFxState; // x: boostVisual, y: timeSec, z: frameIndex, w: rainActive

#include <tonemapping_pars_fragment>
#include <colorspace_pars_fragment>

varying vec2 vUv;

${SHARED_COC_GLSL}
${TONE_MAP_FN_GLSL}

const int FUSED_TAPS = 16;
const float GOLDEN_ANGLE = 2.39996323;

vec2 hash22( vec2 p ) {
  vec3 p3 = fract( vec3( p.xyx ) * vec3( 0.1031, 0.1030, 0.0973 ) );
  p3 += dot( p3, p3.yzx + 33.33 );
  return fract( ( p3.xx + p3.yz ) * p3.zy );
}

/**
 * Compute peripheral canopy raindrop normal and specular rim offset.
 * Mask out the center flight window to keep aiming and canyon depth clear.
 */
vec3 evaluateCanopyDrops( vec2 uv, float timeSec, float boost ) {
  float aspect = uFullResolution.x / max( uFullResolution.y, 1.0 );
  vec2 centered = ( uv - 0.5 ) * vec2( aspect, 1.0 );
  float radial = length( centered );
  float rimMask = smoothstep( 0.44, 0.86, radial );
  if ( rimMask <= 0.001 ) {
    return vec3( 0.0 );
  }

  vec2 accumNormal = vec2( 0.0 );
  float accumSpec = 0.0;

  // Compute two layers of sliding canopy droplets pushed outward and downward by airspeed.
  for ( int layer = 0; layer < 2; layer ++ ) {
    float fl = float( layer );
    float gridScale = mix( 15.0, 24.0, fl );
    float fallSpeed = ( 0.55 + 0.35 * fl ) * ( 1.0 + 0.85 * boost );

    vec2 windUv = vec2( uv.x * aspect, uv.y ) * gridScale;
    windUv.y += timeSec * fallSpeed;
    windUv.x -= sign( centered.x ) * timeSec * 0.18 * ( 0.4 + boost );

    vec2 cellId = floor( windUv );
    vec2 cellLocal = fract( windUv ) - 0.5;
    vec2 rnd = hash22( cellId + fl * 37.0 );

    if ( rnd.x > 0.46 ) {
      float wiggle = sin( timeSec * ( 1.8 + rnd.y * 2.5 ) + rnd.x * 6.2831 ) * 0.11;
      vec2 dropPos = vec2( ( rnd.y - 0.5 ) * 0.52 + wiggle, ( fract( rnd.x * 7.13 ) - 0.5 ) * 0.36 );
      vec2 delta = ( cellLocal - dropPos ) * vec2( 1.0, 0.72 );
      float dist = length( delta );
      float dropRadius = mix( 0.13, 0.21, fract( rnd.x * 13.7 ) );
      float body = smoothstep( dropRadius, dropRadius * 0.18, dist );

      float wakeX = smoothstep( dropRadius * 0.58, 0.0, abs( cellLocal.x - dropPos.x ) );
      float wakeY = smoothstep( 0.0, 0.42, cellLocal.y - dropPos.y )
                  * smoothstep( 0.48, 0.08, cellLocal.y - dropPos.y );
      float wake = wakeX * wakeY * 0.42;

      vec2 n = ( delta / max( dist, 1e-3 ) ) * body;
      accumNormal += n * ( 1.0 - 0.28 * fl );
      accumSpec += ( smoothstep( dropRadius * 0.55, dropRadius * 0.92, dist ) * body + wake * 0.35 );
    }
  }

  return vec3( accumNormal * rimMask, min( accumSpec * rimMask, 1.0 ) );
}

vec3 sampleHdrWithVignette( vec2 sampleUv, float vigFactor ) {
  return texture2D( tDiffuse, sampleUv ).rgb * vigFactor;
}

vec3 gatherFusedDisplayBokeh( vec2 baseUv, vec3 centerDisplayRgb, float centerCoc, float vigFactor ) {
  float maxRadiusPx = uFocusParams.w;
  float searchRadiusPx = centerCoc * maxRadiusPx;
  if ( searchRadiusPx < 0.30 ) {
    return centerDisplayRgb;
  }

  vec2 texel = 1.0 / max( uFullResolution, vec2( 1.0 ) );
  float baseLuma = dot( centerDisplayRgb, vec3( 0.2126, 0.7152, 0.0722 ) );
  float totalWeight = 1.0 + uBokehBoost * smoothstep( 0.55, 0.98, baseLuma ) * centerCoc;
  vec3 accumRgb = centerDisplayRgb * totalWeight;

  for ( int i = 0; i < FUSED_TAPS; i ++ ) {
    float fi = float( i );
    float rNorm = sqrt( ( fi + 0.5 ) / float( FUSED_TAPS ) );
    float theta = fi * GOLDEN_ANGLE;
    vec2 dir = vec2( cos( theta ), sin( theta ) );
    float tapDistPx = rNorm * searchRadiusPx;
    vec2 sampleUv = clamp( baseUv + dir * ( tapDistPx * texel ), texel * 0.5, 1.0 - texel * 0.5 );

    float sampleDepth01 = texture2D( tDepth, sampleUv ).r;
    float sampleCoc = skyriverCoc01( sampleDepth01, sampleUv );
    float sampleRadiusPx = sampleCoc * maxRadiusPx;

    float featherPx = 0.75;
    float visW = smoothstep( tapDistPx - featherPx, tapDistPx + featherPx, sampleRadiusPx );
    float radialW = exp( -2.1 * rNorm * rNorm );

    vec3 sampleDisplayRgb = skyriverToneMap( sampleHdrWithVignette( sampleUv, vigFactor ) );
    float luma = dot( sampleDisplayRgb, vec3( 0.2126, 0.7152, 0.0722 ) );
    float hiW = 1.0 + uBokehBoost * smoothstep( 0.55, 0.98, luma ) * sampleCoc;
    float w = visW * radialW * hiW;

    accumRgb += sampleDisplayRgb * w;
    totalWeight += w;
  }

  return accumRgb / max( totalWeight, 1e-4 );
}

void main() {
  vec2 texel = 1.0 / max( uFullResolution, vec2( 1.0 ) );
  float boost = uLensFxState.x;
  float timeSec = uLensFxState.y;

  // Apply peripheral canopy raindrop refraction when High-tier rain is active.
  vec2 uv = vUv;
  float dropSpec = 0.0;
  if ( uLensFxFlags.w > 0.5 && uLensFxState.w > 0.5 ) {
    vec3 drop = evaluateCanopyDrops( vUv, timeSec, boost );
    uv = clamp( vUv + drop.xy * ( texel * 20.0 ), texel * 0.5, 1.0 - texel * 0.5 );
    dropSpec = drop.z;
  }

  // Apply speed-linked linear-light corner vignette before ACES tone mapping.
  float vigFactor = 1.0;
  if ( uLensFxFlags.z > 0.5 ) {
    vec2 vigDelta = ( vUv - 0.5 ) * vec2( 1.18, 1.0 );
    float vigR2 = dot( vigDelta, vigDelta );
    float vigStrength = mix( 0.22, 0.38, boost );
    vigFactor = clamp( 1.0 - vigStrength * smoothstep( 0.09, 0.62, vigR2 ), 0.68, 1.0 );
  }

  vec4 baseSample = texture2D( tDiffuse, uv );
  vec3 baseHdr = baseSample.rgb * vigFactor;
  if ( dropSpec > 0.001 ) {
    baseHdr += vec3( 0.055, 0.085, 0.115 ) * dropSpec;
  }
  vec4 outColor = vec4( 0.0, 0.0, 0.0, baseSample.a );

  if ( uDofMode == 1 ) {
    vec3 centerDisplay = skyriverToneMap( baseHdr );
    float coc = skyriverCoc01( texture2D( tDepth, uv ).r, uv );
    outColor.rgb = gatherFusedDisplayBokeh( uv, centerDisplay, coc, vigFactor );
  } else if ( uDofMode == 2 ) {
    vec3 hdrRgb = baseHdr;
    float fullCoc = skyriverCoc01( texture2D( tDepth, uv ).r, uv );
    if ( fullCoc > 0.01 ) {
      vec3 halfBokeh = texture2D( tBokeh, uv ).rgb * vigFactor;
      float blend = smoothstep( 0.01, 0.25, fullCoc );
      hdrRgb = mix( hdrRgb, halfBokeh, blend );
    }
    outColor.rgb = skyriverToneMap( hdrRgb );
  } else {
    outColor.rgb = skyriverToneMap( baseHdr );
  }

  // Apply radial chromatic shift near screen corners, scaling up during boost.
  if ( uLensFxFlags.y > 0.5 ) {
    vec2 fromCenter = uv - 0.5;
    float rCorner = length( fromCenter * vec2( 1.15, 1.0 ) );
    float edgeMask = smoothstep( 0.28, 0.82, rCorner );
    float maxShiftPx = mix( 0.60, 2.65, boost );
    float shiftPx = edgeMask * maxShiftPx;
    if ( shiftPx > 0.08 ) {
      vec2 dir = normalize( fromCenter + vec2( 1e-6 ) );
      vec2 shiftUv = dir * ( shiftPx * texel );
      vec2 uvR = clamp( uv + shiftUv, texel * 0.5, 1.0 - texel * 0.5 );
      vec2 uvB = clamp( uv - shiftUv, texel * 0.5, 1.0 - texel * 0.5 );
      outColor.r = skyriverToneMap( sampleHdrWithVignette( uvR, vigFactor ) ).r;
      outColor.b = skyriverToneMap( sampleHdrWithVignette( uvB, vigFactor ) ).b;
    }
  }

  #ifdef SRGB_TRANSFER
    outColor = sRGBTransferOETF( outColor );
  #endif

  // Apply blue-noise sky/fog de-banding and subtle sensor micro-grain after sRGB transfer.
  if ( uLensFxFlags.x > 0.5 ) {
    vec2 framePhi = fract( uLensFxState.z * vec2( 0.754877666, 0.569840291 ) ) * 64.0;
    vec2 noiseUv = ( floor( vUv * uFullResolution ) + floor( framePhi ) + 0.5 ) / 64.0;
    float bn = texture2D( tBlueNoise, noiseUv ).r * ( 255.0 / 256.0 ) + ( 0.5 / 256.0 );
    float bn2 = texture2D( tBlueNoise, noiseUv + vec2( 0.515625, 0.296875 ) ).r * ( 255.0 / 256.0 ) + ( 0.5 / 256.0 );
    float triNoise = ( bn + bn2 ) - 1.0;

    float srgbLuma = dot( outColor.rgb, vec3( 0.2126, 0.7152, 0.0722 ) );
    float grainEnv = mix( 0.45, 1.0, smoothstep( 0.01, 0.14, srgbLuma ) )
                   * ( 1.0 - 0.55 * smoothstep( 0.72, 1.0, srgbLuma ) );
    float amplitude = ( 3.4 / 255.0 ) * grainEnv;
    outColor.rgb = clamp( outColor.rgb + vec3( triNoise * amplitude ), 0.0, 1.0 );
  }

  gl_FragColor = outColor;
}
`;

interface DofModePreset {
  readonly clearBaseM: number;
  readonly clearBoostDropM: number;
  readonly spanBaseM: number;
  readonly spanBoostDropM: number;
  readonly radiusHeightShare: number;
  readonly minRadiusPx: number;
  readonly maxRadiusCapPx: number;
  readonly bokehBoost: number;
}

const DOF_PRESETS: Readonly<Record<Exclude<SkyriverDofMode, 'off'>, DofModePreset>> = Object.freeze({
  /** Subtle far-canyon softening (1.85 px at 720p, 2.78 px at 1080p). Keep 0..930 m sharp. */
  fused: Object.freeze({
    clearBaseM: 900,
    clearBoostDropM: 120,
    spanBaseM: 2600,
    spanBoostDropM: 350,
    radiusHeightShare: 0.00257,
    minRadiusPx: 1.4,
    maxRadiusCapPx: 3.6,
    bokehBoost: 0.25,
  }),
  /** Balanced far-canyon softening (2.90 px at 720p, 4.35 px at 1080p). Keep 0..630 m sharp. */
  'fused-medium': Object.freeze({
    clearBaseM: 600,
    clearBoostDropM: 90,
    spanBaseM: 2000,
    spanBoostDropM: 300,
    radiusHeightShare: 0.00403,
    minRadiusPx: 2.0,
    maxRadiusCapPx: 5.4,
    bokehBoost: 0.45,
  }),
  /** Half-resolution wide far-canyon bokeh (5.40 px at 720p, 8.10 px at 1080p). Keep 0..630 m sharp. */
  'half-res': Object.freeze({
    clearBaseM: 600,
    clearBoostDropM: 90,
    spanBaseM: 2000,
    spanBoostDropM: 300,
    radiusHeightShare: 0.0075,
    minRadiusPx: 3.5,
    maxRadiusCapPx: 9.5,
    bokehBoost: 0.45,
  }),
});

export class SkyriverBokehOutputPass extends Pass {
  readonly material: THREE.RawShaderMaterial;
  private readonly gatherMaterial: THREE.RawShaderMaterial;
  private readonly outputQuad: FullScreenQuad;
  private readonly gatherQuad: FullScreenQuad;
  private readonly halfTarget: THREE.WebGLRenderTarget;
  private readonly fallbackTexture: THREE.DataTexture;
  private readonly blueNoiseTexture: THREE.DataTexture;

  private readonly camera: THREE.PerspectiveCamera;
  private readonly depthTexture: () => THREE.Texture | null;
  private readonly depthValid: () => boolean;

  private mode: SkyriverDofMode = 'fused';
  private lensFx: SkyriverLensFxConfig = SKYRIVER_DEFAULT_LENS_FX;
  private lensFxActive = true;
  private focusDistanceM = 31;
  private boostVisual = 0;
  private timeSeconds = 0;
  private frameCounter = 0;
  private rainActive = true;
  private hasShuttleWorld = false;
  private readonly shuttleWorld = new THREE.Vector3();
  private readonly shuttleNdc = new THREE.Vector3();
  private fullWidth = 1;
  private fullHeight = 1;

  private cachedColorSpace: string | null = null;
  private cachedToneMapping: THREE.ToneMapping | null = null;

  constructor(options: SkyriverBokehOutputPassOptions) {
    super();
    this.camera = options.camera;
    this.depthTexture = options.depthTexture;
    this.depthValid = options.depthValid;

    this.fallbackTexture = new THREE.DataTexture(
      new Uint8Array([0, 0, 0, 255]),
      1,
      1,
      THREE.RGBAFormat,
    );
    this.fallbackTexture.needsUpdate = true;

    this.blueNoiseTexture = new THREE.DataTexture(
      SKYRIVER_BLUE_NOISE_BYTES,
      SKYRIVER_BLUE_NOISE_WIDTH,
      SKYRIVER_BLUE_NOISE_HEIGHT,
      THREE.RedFormat,
      THREE.UnsignedByteType,
    );
    this.blueNoiseTexture.name = 'skyriver.output.blueNoise';
    this.blueNoiseTexture.colorSpace = THREE.NoColorSpace;
    this.blueNoiseTexture.wrapS = THREE.RepeatWrapping;
    this.blueNoiseTexture.wrapT = THREE.RepeatWrapping;
    this.blueNoiseTexture.minFilter = THREE.NearestFilter;
    this.blueNoiseTexture.magFilter = THREE.NearestFilter;
    this.blueNoiseTexture.generateMipmaps = false;
    this.blueNoiseTexture.flipY = false;
    this.blueNoiseTexture.unpackAlignment = 1;
    this.blueNoiseTexture.needsUpdate = true;

    this.halfTarget = new THREE.WebGLRenderTarget(1, 1, {
      type: THREE.HalfFloatType,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: false,
      stencilBuffer: false,
    });
    this.halfTarget.texture.name = 'skyriver.bokeh.half';
    this.halfTarget.texture.generateMipmaps = false;

    const sharedResolution = new THREE.Vector2(1, 1);
    const sharedCameraRange = new THREE.Vector2(1, 14000);
    const sharedFocusParams = new THREE.Vector4(this.focusDistanceM, 900, 2600, 1.85);
    const sharedShuttleGuard = new THREE.Vector4(0.5, 0.35, 16 / 9, 0);

    this.gatherMaterial = new THREE.RawShaderMaterial({
      name: 'SkyriverBokehHalfGatherShader',
      uniforms: {
        tDiffuse: { value: this.fallbackTexture },
        tDepth: { value: this.fallbackTexture },
        uFullResolution: { value: sharedResolution },
        uCameraRange: { value: sharedCameraRange },
        uFocusParams: { value: sharedFocusParams },
        uShuttleGuard: { value: sharedShuttleGuard },
        uBokehBoost: { value: 0.25 },
      },
      vertexShader: VERTEX_SHADER,
      fragmentShader: HALF_RES_GATHER_FRAGMENT,
      depthTest: false,
      depthWrite: false,
    });

    this.material = new THREE.RawShaderMaterial({
      name: 'SkyriverBokehOutputShader',
      uniforms: {
        tDiffuse: { value: this.fallbackTexture },
        tDepth: { value: this.fallbackTexture },
        tBokeh: { value: this.halfTarget.texture },
        tBlueNoise: { value: this.blueNoiseTexture },
        toneMappingExposure: { value: 1 },
        uDofMode: { value: 0 },
        uFullResolution: { value: sharedResolution },
        uCameraRange: { value: sharedCameraRange },
        uFocusParams: { value: sharedFocusParams },
        uShuttleGuard: { value: sharedShuttleGuard },
        uBokehBoost: { value: 0.25 },
        uLensFxFlags: { value: new THREE.Vector4(1, 1, 1, 1) },
        uLensFxState: { value: new THREE.Vector4(0, 0, 0, 1) },
      },
      vertexShader: VERTEX_SHADER,
      fragmentShader: OUTPUT_FRAGMENT,
      depthTest: false,
      depthWrite: false,
    });

    this.gatherQuad = new FullScreenQuad(this.gatherMaterial);
    this.outputQuad = new FullScreenQuad(this.material);
  }

  setMode(mode: SkyriverDofMode): void {
    this.mode = mode;
  }

  getMode(): SkyriverDofMode {
    return this.mode;
  }

  setLensFx(patch: Partial<SkyriverLensFxConfig>): void {
    this.lensFx = Object.freeze({
      blueNoiseGrain: patch.blueNoiseGrain ?? this.lensFx.blueNoiseGrain,
      chromaticShift: patch.chromaticShift ?? this.lensFx.chromaticShift,
      vignette: patch.vignette ?? this.lensFx.vignette,
      canopyDrops: patch.canopyDrops ?? this.lensFx.canopyDrops,
    });
  }

  getLensFx(): SkyriverLensFxConfig {
    return this.lensFx;
  }

  /** Set frame time in seconds, High-tier rain status, and staged lens-effect gate. */
  setFrameTiming(timeSeconds: number, rainActive: boolean, lensFxActive = true): void {
    if (Number.isFinite(timeSeconds)) {
      this.timeSeconds = timeSeconds;
    }
    this.rainActive = rainActive;
    this.lensFxActive = lensFxActive;
  }

  /** Set focus distance from camera to shuttle, boost weight, and shuttle world position. */
  setFocus(
    focusDistanceM: number,
    boostVisual = 0,
    shuttleX?: number,
    shuttleY?: number,
    shuttleZ?: number,
  ): void {
    if (Number.isFinite(focusDistanceM) && focusDistanceM > 1) {
      this.focusDistanceM = focusDistanceM;
    }
    this.boostVisual = Math.min(1, Math.max(0, Number.isFinite(boostVisual) ? boostVisual : 0));
    if (
      shuttleX !== undefined
      && shuttleY !== undefined
      && shuttleZ !== undefined
      && Number.isFinite(shuttleX)
      && Number.isFinite(shuttleY)
      && Number.isFinite(shuttleZ)
    ) {
      this.shuttleWorld.set(shuttleX, shuttleY, shuttleZ);
      this.hasShuttleWorld = true;
    }
  }

  private resolveParams(activeMode: SkyriverDofMode): {
    readonly clearSpanM: number;
    readonly fullBlurSpanM: number;
    readonly bokehBoost: number;
    readonly maxRadiusPx: number;
  } {
    const presetMode = activeMode === 'off' ? 'fused' : activeMode;
    const preset = DOF_PRESETS[presetMode];
    const clearSpanM = preset.clearBaseM - this.boostVisual * preset.clearBoostDropM;
    const fullBlurSpanM = preset.spanBaseM - this.boostVisual * preset.spanBoostDropM;
    const maxRadiusPx = activeMode === 'off'
      ? 0
      : Math.min(
          preset.maxRadiusCapPx,
          Math.max(preset.minRadiusPx, this.fullHeight * preset.radiusHeightShare),
        );
    return {
      clearSpanM,
      fullBlurSpanM,
      bokehBoost: preset.bokehBoost,
      maxRadiusPx,
    };
  }

  state(): SkyriverDofFocusState {
    const rawDepth = this.depthTexture();
    const canRun = this.mode !== 'off' && this.depthValid() && rawDepth !== null;
    const activeMode: SkyriverDofMode = canRun ? this.mode : 'off';
    const resolved = this.resolveParams(activeMode);
    return {
      mode: this.mode,
      focusDistanceM: this.focusDistanceM,
      clearSpanM: resolved.clearSpanM,
      fullBlurSpanM: resolved.fullBlurSpanM,
      bokehBoost: resolved.bokehBoost,
      maxRadiusPx: resolved.maxRadiusPx,
      extraDraws: activeMode === 'half-res' ? 1 : 0,
      lensFx: this.lensFx,
      lensFxActive: this.lensFxActive,
    };
  }

  override setSize(width: number, height: number): void {
    this.fullWidth = Math.max(1, Math.floor(width));
    this.fullHeight = Math.max(1, Math.floor(height));
    const halfW = Math.max(1, Math.floor(this.fullWidth * 0.5));
    const halfH = Math.max(1, Math.floor(this.fullHeight * 0.5));
    this.halfTarget.setSize(halfW, halfH);
    (this.material.uniforms['uFullResolution']!.value as THREE.Vector2).set(
      this.fullWidth,
      this.fullHeight,
    );
  }

  private syncDefines(renderer: THREE.WebGLRenderer): void {
    if (
      this.cachedColorSpace === renderer.outputColorSpace
      && this.cachedToneMapping === renderer.toneMapping
    ) {
      return;
    }
    this.cachedColorSpace = renderer.outputColorSpace;
    this.cachedToneMapping = renderer.toneMapping;

    const defines: Record<string, string> = {};
    if (THREE.ColorManagement.getTransfer(renderer.outputColorSpace) === THREE.SRGBTransfer) {
      defines['SRGB_TRANSFER'] = '';
    }
    if (renderer.toneMapping === THREE.LinearToneMapping) {
      defines['LINEAR_TONE_MAPPING'] = '';
    } else if (renderer.toneMapping === THREE.ReinhardToneMapping) {
      defines['REINHARD_TONE_MAPPING'] = '';
    } else if (renderer.toneMapping === THREE.CineonToneMapping) {
      defines['CINEON_TONE_MAPPING'] = '';
    } else if (renderer.toneMapping === THREE.ACESFilmicToneMapping) {
      defines['ACES_FILMIC_TONE_MAPPING'] = '';
    } else if (renderer.toneMapping === THREE.AgXToneMapping) {
      defines['AGX_TONE_MAPPING'] = '';
    } else if (renderer.toneMapping === THREE.NeutralToneMapping) {
      defines['NEUTRAL_TONE_MAPPING'] = '';
    }

    this.material.defines = defines;
    this.material.needsUpdate = true;
  }

  override render(
    renderer: THREE.WebGLRenderer,
    writeBuffer: THREE.WebGLRenderTarget,
    readBuffer: THREE.WebGLRenderTarget,
  ): void {
    this.syncDefines(renderer);

    const rawDepth = this.depthTexture();
    const depthReady = this.mode !== 'off' && this.depthValid() && rawDepth !== null;
    const activeMode: SkyriverDofMode = depthReady ? this.mode : 'off';
    const resolved = this.resolveParams(activeMode);
    const depthTex = depthReady && rawDepth !== null ? rawDepth : this.fallbackTexture;

    const range = this.material.uniforms['uCameraRange']!.value as THREE.Vector2;
    range.set(this.camera.near, this.camera.far);

    const focus = this.material.uniforms['uFocusParams']!.value as THREE.Vector4;
    focus.set(this.focusDistanceM, resolved.clearSpanM, resolved.fullBlurSpanM, resolved.maxRadiusPx);

    const guard = this.material.uniforms['uShuttleGuard']!.value as THREE.Vector4;
    const aspect = this.fullWidth / Math.max(1, this.fullHeight);
    if (this.hasShuttleWorld && activeMode !== 'off') {
      this.shuttleNdc.copy(this.shuttleWorld).project(this.camera);
      if (this.shuttleNdc.z >= -1 && this.shuttleNdc.z <= 1) {
        guard.set(this.shuttleNdc.x * 0.5 + 0.5, this.shuttleNdc.y * 0.5 + 0.5, aspect, 1);
      } else {
        guard.set(0.5, 0.35, aspect, 0);
      }
    } else {
      guard.set(0.5, 0.35, aspect, 0);
    }

    const flags = this.material.uniforms['uLensFxFlags']!.value as THREE.Vector4;
    if (this.lensFxActive) {
      flags.set(
        this.lensFx.blueNoiseGrain ? 1 : 0,
        this.lensFx.chromaticShift ? 1 : 0,
        this.lensFx.vignette ? 1 : 0,
        this.lensFx.canopyDrops ? 1 : 0,
      );
    } else {
      flags.set(0, 0, 0, 0);
    }

    const fxState = this.material.uniforms['uLensFxState']!.value as THREE.Vector4;
    fxState.set(
      this.boostVisual,
      this.timeSeconds,
      this.frameCounter,
      this.rainActive ? 1 : 0,
    );
    this.frameCounter = (this.frameCounter + 1) % 4096;

    this.material.uniforms['uBokehBoost']!.value = resolved.bokehBoost;
    this.gatherMaterial.uniforms['uBokehBoost']!.value = resolved.bokehBoost;

    if (activeMode === 'half-res') {
      this.gatherMaterial.uniforms['tDiffuse']!.value = readBuffer.texture;
      this.gatherMaterial.uniforms['tDepth']!.value = depthTex;
      renderer.setRenderTarget(this.halfTarget);
      this.gatherQuad.render(renderer);
    }

    this.material.uniforms['tDiffuse']!.value = readBuffer.texture;
    this.material.uniforms['tDepth']!.value = depthTex;
    this.material.uniforms['tBokeh']!.value =
      activeMode === 'half-res' ? this.halfTarget.texture : this.fallbackTexture;
    this.material.uniforms['tBlueNoise']!.value = this.blueNoiseTexture;
    this.material.uniforms['toneMappingExposure']!.value = renderer.toneMappingExposure;
    this.material.uniforms['uDofMode']!.value =
      activeMode === 'fused' || activeMode === 'fused-medium'
        ? 1
        : activeMode === 'half-res'
          ? 2
          : 0;

    if (this.renderToScreen === true) {
      renderer.setRenderTarget(null);
      this.outputQuad.render(renderer);
    } else {
      renderer.setRenderTarget(writeBuffer);
      if (this.clear) {
        renderer.clear(renderer.autoClearColor, renderer.autoClearDepth, renderer.autoClearStencil);
      }
      this.outputQuad.render(renderer);
    }
  }

  async preparePrograms(renderer: THREE.WebGLRenderer): Promise<void> {
    const previousTarget = renderer.getRenderTarget();
    const proxyScene = new THREE.Scene();
    const ortho = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute(
      'position',
      new THREE.Float32BufferAttribute([-1, 3, 0, -1, -1, 0, 3, -1, 0], 3),
    );
    geometry.setAttribute(
      'uv',
      new THREE.Float32BufferAttribute([0, 2, 0, 0, 2, 0], 2),
    );
    const gatherMesh = new THREE.Mesh(geometry, this.gatherMaterial);
    proxyScene.add(gatherMesh);
    try {
      renderer.setRenderTarget(this.halfTarget);
      await renderer.compileAsync(proxyScene, ortho);
    } finally {
      geometry.dispose();
      renderer.setRenderTarget(previousTarget);
    }
  }

  override dispose(): void {
    this.halfTarget.dispose();
    this.fallbackTexture.dispose();
    this.blueNoiseTexture.dispose();
    this.gatherMaterial.dispose();
    this.material.dispose();
    this.gatherQuad.dispose();
    this.outputQuad.dispose();
  }
}
