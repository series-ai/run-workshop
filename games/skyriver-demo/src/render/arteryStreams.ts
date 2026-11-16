/**
 * @file arteryStreams.ts — far-field flier streams: one light per vehicle along the district arteries.
 *
 * One mesh, one draw call. Each sprite is one vehicle: a compact light core, a soft halo about three
 * times its width, and a short trail behind it. The light lies in a plane that faces the camera, so it
 * is round from every direction. The trail follows the travel direction as seen on screen, and it fades
 * when that length is under 1 px. The vertex shader places
 * the vehicle on its ribbon lane at (start + direction * speed * time) mod length, reads the lane
 * height and alpha from one float data texture, and sets the sprite size from the view. The CPU does
 * no work per car per frame. The car table and the profiles come from world/arteryLayout.ts.
 *
 * Head or tail: a vehicle flying toward the camera shows its head lights (white-warm, with amber or
 * cyan for the seed classes). A vehicle flying away shows its tail lights (red). The blend band is
 * ±0.05 of the facing value. The sky layers each fly one way, so one layer shows one colour family.
 *
 * This is presentation only. No simulation module imports this file, and no collision or evasion
 * reads it. Inside 200 m of the camera a sprite is invisible, so a player never meets one.
 *
 * Shader pieces copied from render/trafficAppearance.ts and render/traffic.ts: the facing bands, the
 * seed brightness and the output chunks. The colour constants are imported as exported values. The
 * far level is this file's own (see ARTERY_FAR_KNEE_M and ARTERY_FAR_END_M).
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
/** Trail length: the car speed times this time, metres. The length is clamped to the limits below. */
export const ARTERY_TRAIL_TIME_S = 0.1;
export const ARTERY_TRAIL_MIN_M = 4;
export const ARTERY_TRAIL_MAX_M = 9;
/** Width of the light core, metres. Its half width is at least ARTERY_CORE_WIDTH_M / 2. */
export const ARTERY_CORE_WIDTH_M = 1.6;
/** Screen minimum of the core, CSS pixels across. */
export const ARTERY_CORE_MIN_PX = 1.5;
/** The halo is this many times the core width, across. */
export const ARTERY_HALO_RATIO = 3;
/** Level of the halo and of the trail, relative to the core peak. */
export const ARTERY_HALO_LEVEL = 0.28;
export const ARTERY_TRAIL_LEVEL = 0.36;
/** The trail is this many core half widths across, at one sigma. */
export const ARTERY_TRAIL_SIGMA_RATIO = 0.6;
/** The level of the streams, on top of the traffic intensity. Tuned on the pictures. */
export const ARTERY_STREAM_GAIN = 0.20;
/**
 * T12h. The lowest level of a light that the minimum size rule enlarges. A light drawn at ARTERY_CORE_MIN_PX
 * emits its level times (true half width / drawn half width), with this floor. The power is 1, so a far stream
 * keeps its light: a square law would make it vanish.
 */
export const ARTERY_SIZE_LEVEL_FLOOR = 0.25;
/**
 * T12i. The size rule lowers a light only when the camera looks along its travel direction, where many cars
 * of one lane fall on the same pixels. The weight is 0 at the lower value and 1 at the upper value of
 * |cos| between the view direction to the car and its travel direction. Across the travel direction the
 * level is the level without the rule.
 */
export const ARTERY_ALONG_BAND: readonly [number, number] = Object.freeze([0.80, 0.97]);
/** Far level: 1 up to the knee, then it falls to the floor at the far knee. */
export const ARTERY_FAR_KNEE_M: readonly [number, number] = Object.freeze([3000, 6000]);
export const ARTERY_FAR_FLOOR = 0.35;
/** Far level: it falls from the floor to 0 over this band, metres. */
export const ARTERY_FAR_END_M: readonly [number, number] = Object.freeze([9000, 14000]);
/** Cyan head colour, a variety colour for the car seeds below ARTERY_CYAN_SEED_MAX. */
export const ARTERY_STREAM_CYAN_RGB: readonly [number, number, number] = Object.freeze([0.45, 0.95, 1.0]);

/**
 * The exact rule the vertex shader uses to place a car on its lane. The test has a TypeScript twin of
 * this rule and checks that this text is in the shader source.
 */
export const ARTERY_POSITION_RULE_GLSL = 'float p = mod( aCarA.y + dirSign * aCarA.z * uTime, lengthM );';
/** The exact near fade rule. The test checks this text against its twin. */
export const ARTERY_NEAR_RULE_GLSL = `float near = smoothstep( ${ARTERY_NEAR_FADE_M[0].toFixed(1)}, ${ARTERY_NEAR_FADE_M[1].toFixed(1)}, dist );`;
/** The exact trail length rule. The test checks this text against its twin. */
export const ARTERY_TRAIL_RULE_GLSL = `float lenW = clamp( aCarA.z * ${ARTERY_TRAIL_TIME_S.toFixed(2)}, ${ARTERY_TRAIL_MIN_M.toFixed(1)}, ${ARTERY_TRAIL_MAX_M.toFixed(1)} );`;
/** The exact far level rule. The test checks this text against its twin. */
export const ARTERY_FAR_RULE_GLSL = `float farLevel = ( 1.0 - ${(1 - ARTERY_FAR_FLOOR).toFixed(2)} * smoothstep( ${ARTERY_FAR_KNEE_M[0].toFixed(1)}, ${ARTERY_FAR_KNEE_M[1].toFixed(1)}, dist ) ) * ( 1.0 - smoothstep( ${ARTERY_FAR_END_M[0].toFixed(1)}, ${ARTERY_FAR_END_M[1].toFixed(1)}, dist ) );`;

function smoothstep01(edge0: number, edge1: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/** Trail length in metres for one speed. The TypeScript twin of the shader rule. */
export function arteryTrailLengthM(speedMs: number): number {
  return Math.min(ARTERY_TRAIL_MAX_M, Math.max(ARTERY_TRAIL_MIN_M, speedMs * ARTERY_TRAIL_TIME_S));
}

/**
 * Half width of the core at one distance, metres. The core is at least ARTERY_CORE_WIDTH_M / 2 and at
 * least ARTERY_CORE_MIN_PX full pixels across. The shader holds the same rule with 0.75 px of half width.
 */
export function arteryCoreHalfWidthM(distanceM: number, pixelAngleRad: number): number {
  return Math.max(ARTERY_CORE_WIDTH_M / 2, (ARTERY_CORE_MIN_PX / 2) * distanceM * pixelAngleRad);
}

/** Core width on screen, CSS pixels, at one distance. At least ARTERY_CORE_MIN_PX. */
export function arteryCoreScreenWidthPx(distanceM: number, pixelAngleRad: number): number {
  const metresPerPx = distanceM * pixelAngleRad;
  return (2 * arteryCoreHalfWidthM(distanceM, pixelAngleRad)) / metresPerPx;
}

/**
 * T12h. The level factor of a light at one distance: the true half width over the drawn half width, clamped to
 * [ARTERY_SIZE_LEVEL_FLOOR, 1]. It is 1 when the minimum size rule does not enlarge the light. The TypeScript twin
 * of `sizeLevel` in ARTERY_VERTEX_GLSL.
 */
export function arteryMinimumSizeLevel(distanceM: number, pixelAngleRad: number): number {
  const trueHalfM = ARTERY_CORE_WIDTH_M / 2;
  const drawnHalfM = arteryCoreHalfWidthM(distanceM, pixelAngleRad);
  return Math.min(1, Math.max(ARTERY_SIZE_LEVEL_FLOOR, trueHalfM / drawnHalfM));
}

/** T12i. Weight of the size rule, 0 across the travel direction and 1 along it. The twin of `alongWeight`. */
export function arteryAlongWeight(absFacing: number): number {
  return smoothstep01(ARTERY_ALONG_BAND[0], ARTERY_ALONG_BAND[1], absFacing);
}

/**
 * T12i. The level factor of a light with the weight of the size rule: 1 + (factor - 1) × weight. It is 1 for a
 * view across the travel direction. The twin of `sizeLevel` in ARTERY_VERTEX_GLSL.
 */
export function arteryStreamSizeLevel(distanceM: number, pixelAngleRad: number, absFacing: number): number {
  return 1 + (arteryMinimumSizeLevel(distanceM, pixelAngleRad) - 1) * arteryAlongWeight(absFacing);
}

/** Far level, 0 to 1, at one camera distance. The TypeScript twin of ARTERY_FAR_RULE_GLSL. */
export function arteryFarLevel(distanceM: number): number {
  const near = 1 - (1 - ARTERY_FAR_FLOOR) * smoothstep01(ARTERY_FAR_KNEE_M[0], ARTERY_FAR_KNEE_M[1], distanceM);
  const end = 1 - smoothstep01(ARTERY_FAR_END_M[0], ARTERY_FAR_END_M[1], distanceM);
  return near * end;
}

/** Vertex stage. The vehicle quad runs from ahead of the head to the trail end, and across the halo. */
export const ARTERY_VERTEX_GLSL = /* glsl */ `
attribute vec2 aCorner;      // x, y: 0 or 1. The quad spans the round light and the projected trail.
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
varying vec3 vHeadColour;
varying vec2 vPlaneM;        // metres from the light, in the plane that faces the camera
varying vec2 vTailV;         // trail end, metres in that plane: the trail runs from the light to this point
varying float vTrailFade;    // 0 when the trail is under 0.5 px on screen, 1 from 1 px
varying float vCoreM;        // core half width, metres
varying float vHaloM;        // halo radius, metres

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
  ${ARTERY_FAR_RULE_GLSL}

  float rank = float( gl_InstanceID );
  float inFrom = step( rank + 0.5, uCountFrom );
  float inTo = step( rank + 0.5, uCountTo );
  float presence = mix( inFrom, inTo, uFadeK );
  float alpha = alphaLane * endFade * near * presence;
  if ( alpha <= 0.0 ) {
    gl_Position = vec4( 2.0, 2.0, 2.0, 1.0 );
    return;
  }

  // Trail: the car speed times the trail time, clamped. The core and the halo are sized from the view.
  ${ARTERY_TRAIL_RULE_GLSL}
  vec4 vh = viewMatrix * vec4( pos, 1.0 );
  float depth = max( - vh.z, 1.0 );
  float coreM = max( ${(ARTERY_CORE_WIDTH_M / 2).toFixed(2)}, ${(ARTERY_CORE_MIN_PX / 2).toFixed(2)} * depth * uCssPixelAngle );
  float haloM = ${ARTERY_HALO_RATIO.toFixed(1)} * coreM;
  // T12h. A light the minimum size rule enlarges emits its level times the true over the drawn size, with a floor.
  // T12i. The rule applies with a weight: 1 when the camera looks along the travel direction, 0 across it.
  float alongWeight = smoothstep( ${ARTERY_ALONG_BAND[0].toFixed(2)}, ${ARTERY_ALONG_BAND[1].toFixed(2)}, abs( facing ) );
  float sizeRatio = clamp( ${(ARTERY_CORE_WIDTH_M / 2).toFixed(2)} / coreM, ${ARTERY_SIZE_LEVEL_FLOOR.toFixed(2)}, 1.0 );
  float sizeLevel = mix( 1.0, sizeRatio, alongWeight );

  // Billboard: the plane through the light faces the camera, and its axes are the view axes. The light is
  // round in this plane. The trail is the travel direction seen on screen, so it fades when its length
  // on screen is under 1 px. The quad spans the light and the trail end, with a halo radius of margin.
  vec3 camRight = vec3( viewMatrix[0].x, viewMatrix[1].x, viewMatrix[2].x );
  vec3 camUp = vec3( viewMatrix[0].y, viewMatrix[1].y, viewMatrix[2].y );
  vec2 tailV = - vec2( dot( dirW, camRight ), dot( dirW, camUp ) ) * lenW;
  vec2 lo = min( vec2( - haloM ), tailV ) - haloM;
  vec2 hi = max( vec2( haloM ), tailV ) + haloM;
  vec2 plane = mix( lo, hi, aCorner );
  vec3 worldPos = pos + camRight * plane.x + camUp * plane.y;
  vPlaneM = plane;
  vTailV = tailV;
  vTrailFade = smoothstep( 0.50, 1.00, length( tailV ) / ( depth * uCssPixelAngle ) );
  vCoreM = coreM;
  vHaloM = haloM;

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
  vIntensity = seedGain * gain * alpha * farLevel * sizeLevel;
  if ( vIntensity <= 0.0 ) {
    gl_Position = vec4( 2.0, 2.0, 2.0, 1.0 );
    return;
  }
  vec4 vv = viewMatrix * vec4( worldPos, 1.0 );

  #ifdef USE_FOG
    vFogDepth = - vv.z;
    vSkyFogHeight = pos.y;
  #endif
  gl_Position = projectionMatrix * vv;
}
`;

/** Fragment stage. The core is at the head. The halo is round. The trail fades to 0 at its end. */
export const ARTERY_FRAGMENT_GLSL = /* glsl */ `
uniform float uIntensity;
uniform float uFogPenetration;

varying float vHead;
varying float vIntensity;
varying vec3 vHeadColour;
varying vec2 vPlaneM;
varying vec2 vTailV;
varying float vTrailFade;
varying float vCoreM;
varying float vHaloM;

#include <fog_pars_fragment>
${SKYRIVER_OUTPUT_PARS_GLSL}

void main() {
  float r = length( vPlaneM );
  float sigma = ${(0.85).toFixed(2)} * vCoreM;
  float core = exp( - r * r / ( 2.0 * sigma * sigma ) );
  float halo = pow( max( 1.0 - r / vHaloM, 0.0 ), 1.5 );
  float sideSigma = ${ARTERY_TRAIL_SIGMA_RATIO.toFixed(2)} * vCoreM;
  float tailLen = max( length( vTailV ), 1e-4 );
  vec2 tailDir = vTailV / tailLen;
  float along = dot( vPlaneM, tailDir );
  float across = length( vPlaneM - along * tailDir );
  float trail = vTrailFade * smoothstep( 0.0, 1.0, along ) * pow( max( 1.0 - along / tailLen, 0.0 ), 2.0 ) * exp( - across * across / ( 2.0 * sideSigma * sideSigma ) );
  vec3 tailColour = vec3( ${TRAFFIC_STREAK_TAIL_RGB.map((v) => v.toFixed(3)).join(', ')} );
  vec3 lampColour = mix( tailColour, vHeadColour, vHead );
  vec3 colour = lampColour * ( ${ARTERY_HALO_LEVEL.toFixed(2)} * halo + ${ARTERY_TRAIL_LEVEL.toFixed(2)} * trail )
    + mix( lampColour, vec3( 1.0 ), 0.5 ) * core;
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

/** Data texture: the header and profile of every profile row (row = ARTERY_PROFILE_COUNT * artery + kind). */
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
      b[k * 4] = arteryCarLateralM(cars.lane[k]!);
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
