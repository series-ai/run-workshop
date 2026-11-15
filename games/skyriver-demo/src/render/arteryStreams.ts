/**
 * @file arteryStreams.ts — far-field rivers of light along the district arteries.
 *
 * One mesh, one draw call. Each sprite is one car. The vertex shader places it on its ribbon lane
 * at (start + direction * speed * time) mod length, reads the lane height and alpha from one float
 * data texture, and draws a short streak of light behind the car along its travel direction. The CPU
 * does no work per car per frame. The car table and the profiles come from world/arteryLayout.ts.
 *
 * This is presentation only. No simulation module imports this file, and no collision or evasion
 * reads it. Inside 200 m of the camera a sprite is invisible, so a player never meets one.
 *
 * Shader pieces copied from render/trafficAppearance.ts and render/traffic.ts: the facing bands, the
 * seed brightness, the output chunks, and the streak idea of the traffic trail (a capsule from the
 * lamp back along the motion, tapered, with a minimum on-screen width). The colour constants are
 * imported as exported values. The far falloff band is this file's own, so the level holds from
 * 2 km to 6 km (see ARTERY_STREAM_FAR_BAND_M).
 */
import * as THREE from 'three';

import {
  ARTERY_CAR_TOTAL,
  ARTERY_CYAN_SEED_MAX,
  ARTERY_AMBER_SEED_MAX,
  ARTERY_END_FADE_M,
  ARTERY_NEAR_FADE_M,
  ARTERY_PROFILE_COUNT,
  ARTERY_SAMPLE_M,
  arteryCarLateralM,
  deriveArteryLayout,
  type ArteryLayout,
} from '../world/arteryLayout';
import { SKYRIVER_EMISSIVE_GAIN, SKYRIVER_OUTPUT_APPLY_GLSL, SKYRIVER_OUTPUT_PARS_GLSL, applySkyriverFog, installSkyriverFogChunks, skyriverFogUniforms } from './atmosphere';
import {
  IMPOSTOR_INTENSITY,
  TRAFFIC_FOG_PENETRATION,
  TRAFFIC_GPU_SEED_BRIGHTNESS_BASE,
  TRAFFIC_GPU_SEED_BRIGHTNESS_MULTIPLIER,
  TRAFFIC_GPU_SEED_BRIGHTNESS_SPAN,
  TRAFFIC_LAMP_HEAD_FACING_BAND,
  TRAFFIC_LAMP_TAIL_FACING_BAND,
  TRAFFIC_STREAK_HEAD_WARM_RGB,
  TRAFFIC_STREAK_HEAD_WHITE_RGB,
  TRAFFIC_STREAK_TAIL_RGB,
} from './trafficAppearance';
import { skyriverDeclareStageRole } from './stageRoles';

export const SKYRIVER_ARTERY_STREAMS_MESH_NAME = 'skyriver.city.arteryStreams';

/** Sprites in the buffers. A step uses a prefix of them. */
export const ARTERY_STREAM_CAPACITY = ARTERY_CAR_TOTAL;
/** A step change fades over this many seconds. */
export const ARTERY_STREAM_FADE_S = 0.6;
/** Streak length: the car speed times this time, metres. */
export const ARTERY_STREAK_TIME_S = 0.35;
/** Streak length limits, metres. */
export const ARTERY_STREAK_LENGTH_MIN_M = 12;
export const ARTERY_STREAK_LENGTH_MAX_M = 30;
/** A streak longer than this on screen is never made, even to reach the pixel minimum, metres. */
export const ARTERY_STREAK_EXTEND_CAP_M = 60;
/** Streak width, metres. */
export const ARTERY_STREAK_WIDTH_M = 1.2;
/** Screen minimums of a streak, CSS pixels: full width and length. */
export const ARTERY_STREAK_MIN_WIDTH_PX = 1.5;
export const ARTERY_STREAK_MIN_LENGTH_PX = 4;
/** Width of the streak tail as a share of the head width. */
export const ARTERY_STREAK_TAIL_WIDTH = 0.45;
/** The level of the streams, on top of the traffic intensity. Tuned on the pictures. */
export const ARTERY_STREAM_GAIN = 0.4;
/** The level falls from 1 to 0 across this band of distance, metres. */
export const ARTERY_STREAM_FAR_BAND_M: readonly [number, number] = Object.freeze([6000, 10000]);
/** The level rises a little with distance over this band, metres. */
export const ARTERY_STREAM_RISE_BAND_M: readonly [number, number] = Object.freeze([1500, 3000]);
/** Level gain at the far end of the rise band. */
export const ARTERY_STREAM_RISE_GAIN = 1.0;
/** Cyan head colour, a variety colour for the car seeds below ARTERY_CYAN_SEED_MAX. */
export const ARTERY_STREAM_CYAN_RGB: readonly [number, number, number] = Object.freeze([0.45, 0.95, 1.0]);

/**
 * The exact rule the vertex shader uses to place a car on its lane. The test has a TypeScript twin of
 * this rule and checks that this text is in the shader source.
 */
export const ARTERY_POSITION_RULE_GLSL = 'float p = mod( aCarA.y + dirSign * aCarA.z * uTime, lengthM );';
/** The exact near fade rule. The test checks this text against its twin. */
export const ARTERY_NEAR_RULE_GLSL = `float near = smoothstep( ${ARTERY_NEAR_FADE_M[0].toFixed(1)}, ${ARTERY_NEAR_FADE_M[1].toFixed(1)}, dist );`;
/** The exact streak length rule. The test checks this text against its twin. */
export const ARTERY_STREAK_LENGTH_GLSL = `float lenW = clamp( aCarA.z * ${ARTERY_STREAK_TIME_S.toFixed(2)}, ${ARTERY_STREAK_LENGTH_MIN_M.toFixed(1)}, ${ARTERY_STREAK_LENGTH_MAX_M.toFixed(1)} );`;

/** Streak length in metres for one speed, before the screen minimum. The TypeScript twin of the shader rule. */
export function arteryStreakLengthM(speedMs: number): number {
  const raw = speedMs * ARTERY_STREAK_TIME_S;
  return Math.min(ARTERY_STREAK_LENGTH_MAX_M, Math.max(ARTERY_STREAK_LENGTH_MIN_M, raw));
}

/**
 * The screen minimum rule, as a twin. At a distance, one CSS pixel is `distance * pixelAngle` metres.
 * The streak width is at least the pixel width rule, and its projected length is at least the pixel
 * length rule. Returns the projected size in CSS pixels for a streak that lies across the view.
 */
export function arteryStreakScreenSize(
  speedMs: number,
  distanceM: number,
  pixelAngleRad: number,
): { widthPx: number; lengthPx: number } {
  const metresPerPx = distanceM * pixelAngleRad;
  const halfWidthM = Math.max(ARTERY_STREAK_WIDTH_M / 2, 0.5 * ARTERY_STREAK_MIN_WIDTH_PX * metresPerPx);
  const widthPx = (2 * halfWidthM) / metresPerPx;
  const lengthM = Math.max(arteryStreakLengthM(speedMs), ARTERY_STREAK_MIN_LENGTH_PX * metresPerPx);
  return { widthPx, lengthPx: lengthM / metresPerPx };
}

/** Vertex stage. Pieces are copied from the traffic impostor and streak rules. */
export const ARTERY_VERTEX_GLSL = /* glsl */ `
attribute vec2 aCorner;      // x: 0 at the head, 1 at the tail; y: -1..1 across the streak
attribute vec4 aCarA;        // profile row, start along the artery (m), speed (m/s), appearance seed
attribute vec4 aCarB;        // signed lane lateral (m), lateral jitter (m), vertical jitter (m), flight sign

uniform sampler2D uProfile;  // header texels 0 and 1, then one altitude and alpha texel per sample
uniform float uTime;
uniform float uCountFrom;    // sprites of the old step
uniform float uCountTo;      // sprites of the new step
uniform float uFadeK;        // step fade progress 0..1
uniform float uCssPixelAngle;

varying float vHead;         // 1 at a white head light, 0 at a red tail light
varying float vIntensity;
varying vec2 vCorner;
varying vec3 vHeadColour;

#include <fog_pars_vertex>

void main() {
  int row = int( aCarA.x );
  vec4 headerA = texelFetch( uProfile, ivec2( 0, row ), 0 );
  vec4 headerB = texelFetch( uProfile, ivec2( 1, row ), 0 );
  float lengthM = headerB.x;
  float lastSample = headerB.y;
  float dirSign = aCarB.w;
  ${ARTERY_POSITION_RULE_GLSL}
  float fi = p / ${ARTERY_SAMPLE_M.toFixed(1)};
  float i0 = floor( fi );
  float f = fi - i0;
  float i1 = min( i0 + 1.0, lastSample );
  vec4 s0 = texelFetch( uProfile, ivec2( int( i0 ) + 2, row ), 0 );
  vec4 s1 = texelFetch( uProfile, ivec2( int( i1 ) + 2, row ), 0 );
  float altitude = mix( s0.x, s1.x, f );
  float alphaLane = mix( s0.y, s1.y, f );
  float endFade = smoothstep( 0.0, ${ARTERY_END_FADE_M.toFixed(1)}, p ) * smoothstep( 0.0, ${ARTERY_END_FADE_M.toFixed(1)}, lengthM - p );

  vec2 dirH = headerA.zw;
  vec2 normalH = vec2( - dirH.y, dirH.x );
  vec2 horizontal = headerA.xy + dirH * p + normalH * ( aCarB.x + aCarB.y );
  vec3 pos = vec3( horizontal.x, altitude + aCarB.z, horizontal.y );
  vec3 dirW = vec3( dirH.x, 0.0, dirH.y ) * dirSign;

  vec3 toCam = cameraPosition - pos;
  float dist = length( toCam );
  float facing = dot( dirW, toCam / max( dist, 1.0 ) );
  ${ARTERY_NEAR_RULE_GLSL}

  float rank = float( gl_InstanceID );
  float inFrom = step( rank + 0.5, uCountFrom );
  float inTo = step( rank + 0.5, uCountTo );
  float presence = mix( inFrom, inTo, uFadeK );
  float alpha = alphaLane * endFade * near * presence;
  if ( alpha <= 0.0 ) {
    gl_Position = vec4( 2.0, 2.0, 2.0, 1.0 );
    return;
  }

  // Streak: from the lamp back along the motion. Its length is the speed times the time, and it
  // grows, up to the cap, until its projected length is at least the pixel minimum.
  ${ARTERY_STREAK_LENGTH_GLSL}
  vec4 vh = viewMatrix * vec4( pos, 1.0 );
  vec2 ph = vh.xy / max( - vh.z, 1.0 ) / uCssPixelAngle;
  vec3 tailW = pos - dirW * lenW;
  vec4 vt = viewMatrix * vec4( tailW, 1.0 );
  vec2 pt = vt.xy / max( - vt.z, 1.0 ) / uCssPixelAngle;
  float lpx = length( pt - ph );
  for ( int k = 0; k < 3; k ++ ) {
    if ( lpx >= ${ARTERY_STREAK_MIN_LENGTH_PX.toFixed(1)} ) break;
    lenW = min( lenW * min( ${ARTERY_STREAK_MIN_LENGTH_PX.toFixed(1)} / max( lpx, 1e-3 ), 4.0 ), ${ARTERY_STREAK_EXTEND_CAP_M.toFixed(1)} );
    tailW = pos - dirW * lenW;
    vt = viewMatrix * vec4( tailW, 1.0 );
    pt = vt.xy / max( - vt.z, 1.0 ) / uCssPixelAngle;
    lpx = length( pt - ph );
  }

  float depth = max( - vh.z, 1.0 );
  float halfM = max( ${(ARTERY_STREAK_WIDTH_M / 2).toFixed(2)}, 0.5 * ${ARTERY_STREAK_MIN_WIDTH_PX.toFixed(2)} * depth * uCssPixelAngle );
  vec3 sideW = cross( dirW, toCam );
  sideW = length( sideW ) > 1e-4 ? normalize( sideW ) : vec3( 0.0, 1.0, 0.0 );

  float u = aCorner.x;
  float taper = mix( 1.0, ${ARTERY_STREAK_TAIL_WIDTH.toFixed(2)}, u );
  vec3 centreW = mix( pos, tailW, u );
  vec3 worldPos = centreW + sideW * ( aCorner.y * halfM * taper );
  vec4 vv = viewMatrix * vec4( worldPos, 1.0 );
  vCorner = vec2( u, aCorner.y );

  float headGain = smoothstep( ${TRAFFIC_LAMP_HEAD_FACING_BAND[0].toFixed(2)}, ${TRAFFIC_LAMP_HEAD_FACING_BAND[1].toFixed(2)}, facing );
  float tailGain = smoothstep( ${TRAFFIC_LAMP_TAIL_FACING_BAND[0].toFixed(2)}, ${TRAFFIC_LAMP_TAIL_FACING_BAND[1].toFixed(2)}, - facing );
  float headWeight = smoothstep( -0.05, 0.05, facing );
  float gain = mix( tailGain, headGain, headWeight );
  vHead = headWeight;
  float seed = aCarA.w;
  vec3 whiteWarm = vec3( ${TRAFFIC_STREAK_HEAD_WHITE_RGB.map((v) => v.toFixed(2)).join(', ')} );
  vec3 amber = vec3( ${TRAFFIC_STREAK_HEAD_WARM_RGB.map((v) => v.toFixed(2)).join(', ')} );
  vec3 cyan = vec3( ${ARTERY_STREAM_CYAN_RGB.map((v) => v.toFixed(2)).join(', ')} );
  vHeadColour = seed < ${ARTERY_AMBER_SEED_MAX.toFixed(2)} ? amber : ( seed < ${ARTERY_CYAN_SEED_MAX.toFixed(2)} ? cyan : whiteWarm );
  float seedGain = ${TRAFFIC_GPU_SEED_BRIGHTNESS_BASE.toFixed(2)} + ${TRAFFIC_GPU_SEED_BRIGHTNESS_SPAN.toFixed(2)} * fract( seed * ${TRAFFIC_GPU_SEED_BRIGHTNESS_MULTIPLIER.toFixed(2)} );
  float rise = mix( 1.0, ${ARTERY_STREAM_RISE_GAIN.toFixed(2)}, smoothstep( ${ARTERY_STREAM_RISE_BAND_M[0].toFixed(1)}, ${ARTERY_STREAM_RISE_BAND_M[1].toFixed(1)}, dist ) );
  float farBrightness = 1.0 - smoothstep( ${ARTERY_STREAM_FAR_BAND_M[0].toFixed(1)}, ${ARTERY_STREAM_FAR_BAND_M[1].toFixed(1)}, dist );
  // Area gain: a streak wider than the 1.5 px minimum spreads its light over more pixels, so it is
  // dimmer per pixel. Below about 600 m the width is more than 1.5 px and the gain falls.
  float widthPx = 2.0 * halfM / max( depth * uCssPixelAngle, 1e-6 );
  float areaGain = min( 1.0, ${ARTERY_STREAK_MIN_WIDTH_PX.toFixed(2)} / max( widthPx, 1e-3 ) );
  vIntensity = seedGain * gain * alpha * rise * farBrightness * areaGain;
  if ( vIntensity <= 0.0 ) {
    gl_Position = vec4( 2.0, 2.0, 2.0, 1.0 );
    return;
  }

  #ifdef USE_FOG
    vFogDepth = - vv.z;
    vSkyFogHeight = pos.y;
  #endif
  gl_Position = projectionMatrix * vv;
}
`;

/** Fragment stage. The head is at u = 0 and is brightest. The tail fades toward u = 1. */
export const ARTERY_FRAGMENT_GLSL = /* glsl */ `
uniform float uIntensity;
uniform float uFogPenetration;

varying float vHead;
varying float vIntensity;
varying vec2 vCorner;
varying vec3 vHeadColour;

#include <fog_pars_fragment>
${SKYRIVER_OUTPUT_PARS_GLSL}

void main() {
  float u = vCorner.x;
  float v = abs( vCorner.y );
  float body = 1.0 - smoothstep( 0.55, 1.0, v );
  float fall = mix( 1.0, 0.12, pow( u, 0.7 ) );
  float core = ( 1.0 - smoothstep( 0.0, 0.35, u ) ) * ( 1.0 - smoothstep( 0.0, 0.5, v ) );
  vec3 tailColour = vec3( ${TRAFFIC_STREAK_TAIL_RGB.map((v) => v.toFixed(3)).join(', ')} );
  vec3 lampColour = mix( tailColour, vHeadColour, vHead );
  vec3 colour = lampColour * body * fall + mix( lampColour, vec3( 1.0 ), 0.5 ) * core * 0.3;
  gl_FragColor = vec4( colour * ( vIntensity * uIntensity ), 1.0 );
${SKYRIVER_OUTPUT_APPLY_GLSL}
  #ifdef USE_FOG
    gl_FragColor.rgb *= pow( max( 1.0 - skyriverFogFactor(), 0.0 ), uFogPenetration );
  #endif
}
`;

export interface ArteryStreamStats {
  readonly arteries: number;
  readonly totalLengthKm: number;
  readonly usableLengthKm: number;
  /** Sprites drawn now. During a fade this is the larger of the old and new counts. */
  readonly spritesInUse: number;
  /** The step value: the sprite count the current step asks for. */
  readonly stepSprites: number;
  /** Fade progress 0..1 of the last step change. */
  readonly fadeK: number;
  readonly capacity: number;
  readonly drawCalls: 1;
}

/** Data texture: the header and profile of every profile row (row = 3 * artery + kind). */
function buildProfileTexture(layout: ArteryLayout): THREE.DataTexture {
  const rows = layout.arteries.length * ARTERY_PROFILE_COUNT;
  let width = 2;
  for (const artery of layout.arteries) width = Math.max(width, artery.lastSample + 3);
  const data = new Float32Array(width * rows * 4);
  for (const artery of layout.arteries) {
    for (const profile of artery.profiles) {
      const row = artery.index * ARTERY_PROFILE_COUNT + profile.kind;
      const at = (column: number): number => (row * width + column) * 4;
      const h0 = at(0);
      data[h0] = artery.startX;
      data[h0 + 1] = artery.startZ;
      data[h0 + 2] = artery.dirX;
      data[h0 + 3] = artery.dirZ;
      const h1 = at(1);
      data[h1] = artery.lengthM;
      data[h1 + 1] = artery.lastSample;
      for (let i = 0; i <= artery.lastSample; i += 1) {
        const s = at(i + 2);
        data[s] = profile.heightM[i]!;
        data[s + 1] = profile.alpha[i]!;
      }
    }
  }
  const texture = new THREE.DataTexture(data, width, rows, THREE.RGBAFormat, THREE.FloatType);
  texture.minFilter = THREE.NearestFilter;
  texture.magFilter = THREE.NearestFilter;
  texture.generateMipmaps = false;
  texture.needsUpdate = true;
  return texture;
}

export class SkyriverArteryStreams {
  readonly layout: ArteryLayout;
  readonly mesh: THREE.Mesh;
  readonly material: THREE.ShaderMaterial;
  private readonly geometry: THREE.InstancedBufferGeometry;
  private readonly profile: THREE.DataTexture;
  private readonly attributeA: THREE.InstancedBufferAttribute;
  private readonly attributeB: THREE.InstancedBufferAttribute;
  private countFrom = 0;
  private countTo = 0;
  private fadeS = ARTERY_STREAM_FADE_S;
  private started = false;

  constructor(seed: number) {
    installSkyriverFogChunks();
    this.layout = deriveArteryLayout(seed);
    this.profile = buildProfileTexture(this.layout);

    const cars = this.layout.cars;
    const a = new Float32Array(ARTERY_STREAM_CAPACITY * 4);
    const b = new Float32Array(ARTERY_STREAM_CAPACITY * 4);
    for (let k = 0; k < cars.count; k += 1) {
      const row = cars.artery[k]! * ARTERY_PROFILE_COUNT + cars.profile[k]!;
      const direction = cars.direction[k] === -1 ? -1 : 1;
      a[k * 4] = row;
      a[k * 4 + 1] = cars.startM[k]!;
      a[k * 4 + 2] = cars.speedMs[k]!;
      a[k * 4 + 3] = cars.seed[k]!;
      b[k * 4] = arteryCarLateralM(direction, cars.lane[k]!);
      b[k * 4 + 1] = cars.jitterLateralM[k]!;
      b[k * 4 + 2] = cars.jitterVerticalM[k]!;
      b[k * 4 + 3] = direction;
    }
    if (cars.count !== ARTERY_STREAM_CAPACITY) throw new Error('ARTERY_STREAM_CAPACITY_MISMATCH');

    this.attributeA = new THREE.InstancedBufferAttribute(a, 4);
    this.attributeB = new THREE.InstancedBufferAttribute(b, 4);
    this.geometry = new THREE.InstancedBufferGeometry();
    this.geometry.setAttribute('aCorner', new THREE.BufferAttribute(new Float32Array([0, -1, 0, 1, 1, 1, 1, -1]), 2));
    this.geometry.setIndex([0, 1, 2, 0, 2, 3]);
    this.geometry.setAttribute('aCarA', this.attributeA);
    this.geometry.setAttribute('aCarB', this.attributeB);
    this.geometry.instanceCount = 0;

    this.material = new THREE.ShaderMaterial({
      name: SKYRIVER_ARTERY_STREAMS_MESH_NAME,
      vertexShader: ARTERY_VERTEX_GLSL,
      fragmentShader: ARTERY_FRAGMENT_GLSL,
      uniforms: {
        uProfile: { value: this.profile },
        uTime: { value: 0 },
        uCountFrom: { value: 0 },
        uCountTo: { value: 0 },
        uFadeK: { value: 1 },
        uCssPixelAngle: { value: 0.0012 },
        uIntensity: { value: IMPOSTOR_INTENSITY * SKYRIVER_EMISSIVE_GAIN * ARTERY_STREAM_GAIN },
        uFogPenetration: { value: TRAFFIC_FOG_PENETRATION },
        ...skyriverFogUniforms(),
      },
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      depthTest: true,
      side: THREE.DoubleSide,
      fog: true,
    });
    applySkyriverFog(this.material);

    this.mesh = new THREE.Mesh(this.geometry, this.material);
    this.mesh.name = SKYRIVER_ARTERY_STREAMS_MESH_NAME;
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 9;
    skyriverDeclareStageRole(this.mesh, 'transparent');
  }

  /**
   * A step change. The old and new counts cross-fade over ARTERY_STREAM_FADE_S. The first call before
   * the first frame sets the count at once, so the boot step does not fade in.
   */
  setSprites(count: number): void {
    if (!Number.isInteger(count) || count < 0 || count > ARTERY_STREAM_CAPACITY) {
      throw new Error(`ARTERY_STREAM_SPRITES_OUT_OF_RANGE:${String(count)}`);
    }
    if (count === this.countTo) return;
    if (!this.started) {
      this.countFrom = count;
      this.countTo = count;
      this.fadeS = ARTERY_STREAM_FADE_S;
    } else {
      // A change during a fade starts again from the last requested count. Sprites between the two
      // counts may step once in that case. Step changes are seconds apart, so this does not occur.
      this.countFrom = this.countTo;
      this.countTo = count;
      this.fadeS = 0;
    }
    this.material.uniforms.uCountFrom!.value = this.countFrom;
    this.material.uniforms.uCountTo!.value = this.countTo;
    this.material.uniforms.uFadeK!.value = this.fadeS >= ARTERY_STREAM_FADE_S ? 1 : 0;
    this.geometry.instanceCount = Math.max(this.countFrom, this.countTo);
  }

  /** Per frame. `time` is the sim time in seconds. `dt` is the frame delta. Sizes are CSS pixels. */
  update(time: number, dt: number, camera: THREE.PerspectiveCamera, cssHeightPx: number): void {
    if (!(cssHeightPx > 0)) throw new Error('ARTERY_STREAM_CSS_HEIGHT_INVALID');
    this.started = true;
    const pixelAngle = 2 / camera.projectionMatrix.elements[5]! / cssHeightPx;
    this.material.uniforms.uCssPixelAngle!.value = pixelAngle;
    this.material.uniforms.uTime!.value = time;
    if (this.fadeS < ARTERY_STREAM_FADE_S) {
      this.fadeS = Math.min(ARTERY_STREAM_FADE_S, this.fadeS + Math.max(0, dt));
      const k = this.fadeS / ARTERY_STREAM_FADE_S;
      this.material.uniforms.uFadeK!.value = k;
      if (k >= 1) {
        this.countFrom = this.countTo;
        this.material.uniforms.uCountFrom!.value = this.countFrom;
        this.geometry.instanceCount = this.countTo;
      }
    }
  }

  /** Sprites drawn by the mesh now. During a fade this is the larger of the old and new counts. */
  drawnCount(): number {
    return this.geometry.instanceCount;
  }

  stats(): ArteryStreamStats {
    return {
      arteries: this.layout.arteries.length,
      totalLengthKm: this.layout.totalLengthM / 1000,
      usableLengthKm: this.layout.totalUsableM / 1000,
      spritesInUse: this.drawnCount(),
      stepSprites: this.countTo,
      fadeK: this.fadeS >= ARTERY_STREAM_FADE_S ? 1 : this.fadeS / ARTERY_STREAM_FADE_S,
      capacity: ARTERY_STREAM_CAPACITY,
      drawCalls: 1,
    };
  }

  /** Frees the geometry, the material and the profile texture. */
  dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
    this.profile.dispose();
  }
}
