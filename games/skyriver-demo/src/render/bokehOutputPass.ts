/**
 * @file bokehOutputPass.ts - Low-draw-call depth-of-field bokeh and ACES output pass.
 *
 * Modes:
 *   - `off`: 1 draw call. Apply tone mapping and output color transfer with no blur.
 *   - `fused`: 1 draw call (0 extra draws, default). Apply subtle far-canyon optical softening
 *     (1.85 px maximum radius at 720p). Keep 0..930 m geometry and open-sky streaks sharp.
 *   - `fused-medium`: 1 draw call (0 extra draws). Apply balanced far-canyon optical softening
 *     (2.90 px maximum radius at 720p). Keep 0..630 m geometry and open-sky streaks sharp.
 *   - `half-res`: 2 draw calls (+1 draw). Gather half-resolution 24-tap bokeh and composite it
 *     in the output pass.
 */
import * as THREE from 'three';
import { FullScreenQuad, Pass } from 'three/examples/jsm/postprocessing/Pass.js';

export type SkyriverDofMode = 'off' | 'fused' | 'fused-medium' | 'half-res';

export interface SkyriverDofFocusState {
  readonly mode: SkyriverDofMode;
  readonly focusDistanceM: number;
  readonly clearSpanM: number;
  readonly fullBlurSpanM: number;
  readonly bokehBoost: number;
  readonly maxRadiusPx: number;
  readonly extraDraws: number;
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
 * Mode 0 (`off`): apply tone mapping and sRGB transfer.
 * Mode 1 (`fused` / `fused-medium`): gather 16-tap Gaussian-weighted Vogel bokeh in tone-mapped
 * linear display light, then apply sRGB transfer.
 * Mode 2 (`half-res`): composite sharp foreground with half-resolution bokeh, then apply tone
 * mapping and sRGB transfer.
 */
const OUTPUT_FRAGMENT = /* glsl */ `
precision highp float;

uniform sampler2D tDiffuse;
uniform sampler2D tBokeh;
uniform int uDofMode;

#include <tonemapping_pars_fragment>
#include <colorspace_pars_fragment>

varying vec2 vUv;

${SHARED_COC_GLSL}
${TONE_MAP_FN_GLSL}

const int FUSED_TAPS = 16;
const float GOLDEN_ANGLE = 2.39996323;

vec3 gatherFusedDisplayBokeh( vec3 centerDisplayRgb, float centerCoc ) {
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
    vec2 sampleUv = clamp( vUv + dir * ( tapDistPx * texel ), texel * 0.5, 1.0 - texel * 0.5 );

    float sampleDepth01 = texture2D( tDepth, sampleUv ).r;
    float sampleCoc = skyriverCoc01( sampleDepth01, sampleUv );
    float sampleRadiusPx = sampleCoc * maxRadiusPx;

    float featherPx = 0.75;
    float visW = smoothstep( tapDistPx - featherPx, tapDistPx + featherPx, sampleRadiusPx );
    float radialW = exp( -2.1 * rNorm * rNorm );

    vec3 sampleDisplayRgb = skyriverToneMap( texture2D( tDiffuse, sampleUv ).rgb );
    float luma = dot( sampleDisplayRgb, vec3( 0.2126, 0.7152, 0.0722 ) );
    float hiW = 1.0 + uBokehBoost * smoothstep( 0.55, 0.98, luma ) * sampleCoc;
    float w = visW * radialW * hiW;

    accumRgb += sampleDisplayRgb * w;
    totalWeight += w;
  }

  return accumRgb / max( totalWeight, 1e-4 );
}

void main() {
  vec4 baseSample = texture2D( tDiffuse, vUv );
  vec4 outColor = vec4( 0.0, 0.0, 0.0, baseSample.a );

  if ( uDofMode == 1 ) {
    vec3 centerDisplay = skyriverToneMap( baseSample.rgb );
    float coc = skyriverCoc01( texture2D( tDepth, vUv ).r, vUv );
    outColor.rgb = gatherFusedDisplayBokeh( centerDisplay, coc );
  } else if ( uDofMode == 2 ) {
    vec3 hdrRgb = baseSample.rgb;
    float fullCoc = skyriverCoc01( texture2D( tDepth, vUv ).r, vUv );
    if ( fullCoc > 0.01 ) {
      vec3 halfBokeh = texture2D( tBokeh, vUv ).rgb;
      float blend = smoothstep( 0.01, 0.25, fullCoc );
      hdrRgb = mix( hdrRgb, halfBokeh, blend );
    }
    outColor.rgb = skyriverToneMap( hdrRgb );
  } else {
    outColor.rgb = skyriverToneMap( baseSample.rgb );
  }

  #ifdef SRGB_TRANSFER
    outColor = sRGBTransferOETF( outColor );
  #endif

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

  private readonly camera: THREE.PerspectiveCamera;
  private readonly depthTexture: () => THREE.Texture | null;
  private readonly depthValid: () => boolean;

  private mode: SkyriverDofMode = 'fused';
  private focusDistanceM = 31;
  private boostVisual = 0;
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
        toneMappingExposure: { value: 1 },
        uDofMode: { value: 0 },
        uFullResolution: { value: sharedResolution },
        uCameraRange: { value: sharedCameraRange },
        uFocusParams: { value: sharedFocusParams },
        uShuttleGuard: { value: sharedShuttleGuard },
        uBokehBoost: { value: 0.25 },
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
    this.gatherMaterial.dispose();
    this.material.dispose();
    this.gatherQuad.dispose();
    this.outputQuad.dispose();
  }
}
