/**
 * @file atmosphere.ts — "Neon Rain" sky, altitude-graded haze, god rays, searchlights, rain streaks.
 *
 * Plan anchors (.plans/skyriver-syncplay-demo.html):
 *   R3  — altitude-graded haze, god-ray billboards, sparse neon; <= 16 draw calls for city + atmosphere.
 *   R7  — quality tiers are presentation-only (god rays on/off, DPR clamp).
 *   Design "Sim <-> render split" — nothing here feeds simulation; float math is fine.
 *   T3  — "skydome, god rays, searchlights" with a single shared height-fog implementation.
 *
 * Approved visual direction (supersedes the plan's pale-daylight phrasing): night, light rain, thick
 * atmosphere. Haze is a deep blue-grey, near-opaque in the depths and clearer high up, tinted by the
 * neon it scatters. God rays pour through the canyon gaps; two searchlights creep across the towers.
 *
 * Draw-call budget: 4.
 *   Sky 1 + beams 1 + fixtures 1 + rain streaks 1 (all tiers).
 * Every multi-element pass is one instanced mesh, so the count does not move with element counts.
 *
 * Shared fog contract (one implementation, used by city.ts and by T4's traffic materials):
 *   - `installSkyriverFogChunks()` replaces THREE.ShaderChunk.fog_* with the altitude-graded version.
 *     It declares `skyriverFogFactor()` / `skyriverFogColor()` in fog_pars_fragment, so additive
 *     materials can attenuate with the same density curve instead of mixing toward the haze colour.
 *   - `applySkyriverFog(material)` wires the uniforms. The depths colour/density ride three's own
 *     `fogColor` / `fogDensity` (refreshed from `scene.fog`, so built-in materials need nothing extra);
 *     the high-altitude pair and the grading window are the `uSkyFog*` extras.
 *
 * WebGL is only touched inside the class constructors, so importing this module under node (vitest)
 * is safe. `installSkyriverFogChunks()` mutates three's global chunk table and therefore runs from
 * the constructor, before the first program compiles.
 */
import * as THREE from 'three';
import { SkyriverLightFixtures } from './lightFixtures';
import { SKYRIVER_FIXTURE_BEAM_RATIO } from './fixtureLighting';

import type { SkyriverCityLayout } from '../sim/derive';
import type { SkyriverFrame, SkyriverQualitySettings } from './scene';
import { warpCanyon, warpDirection, type WarpOut } from './canyonWarp';
import { SKYRIVER_TICK_RATE } from '../sim/systems';
import {
  SKYRIVER_DISTRICT_HAZE_BLEND_M,
  SKYRIVER_DISTRICT_SATURATION,
  deriveSkyriverDistrictModel,
  skyriverBuildWorldHazeSites,
  skyriverDistrictHazeMixAt,
  skyriverGlslFloat,
  skyriverHeldHazeTint,
  skyriverWriteHeldHazeTint,
  type SkyriverDistrictColourSwitch,
  type SkyriverDistrictModel,
  type SkyriverHeldHazeTint,
  type SkyriverMutableHeldHazeTint,
} from './districts';
import {
  SKYRIVER_DEPTH_FADE_GLSL,
  SkyriverDepthSnapshot,
} from './depthFade';
import { skyriverDeclareStageRole } from './stageRoles';
import {
  DISTRICT_AIR_AVENUE_DECK_GAIN,
  DISTRICT_AIR_EASE_TIME_S,
  districtAirAt,
  districtAirUniforms,
  easeToward,
  type DistrictAir,
  type DistrictAirSample,
  type DistrictAirTint,
} from '../world/districtAir';
import {
  SKYRIVER_AIR_TINT_GLSL,
  SKYRIVER_BEAM_OPTICS_GLSL,
  SKYRIVER_VOLUME_DENSITY_GLSL,
} from './volumetricLight';

/** T7-3: god rays and searchlights are derived in canyon space and bent onto the loop here. */
const atmosphereWarp: WarpOut = { x: 0, z: 0, heading: 0 };
const atmosphereDir = { x: 0, z: 0 };

/** Draw calls this module may spend (plan R3 shares 16 with city and traffic; T3 owns 4 here). */
export const SKYRIVER_ATMOSPHERE_DRAW_CALL_BUDGET = 4;

/**
 * Tunables, exported so a node-only check can assert them without a GL context.
 * Distances are metres; `CHASM_BOUNDS.minY` is 60 and towers reach 1900, so the grading window
 * covers the whole flyable volume.
 */
export const SKYRIVER_ATMOSPHERE = Object.freeze({
  /** Haze grading window: y below this is full depths murk, y above floor+range is the clear end. */
  fogFloorY: 40,
  // T6R: the presented canyon walls rise to ~3.5 km (presentationLayout.ts), so the grade spans more.
  fogRangeY: 1900,
  /**
   * FogExp2 densities. The factor is `1 - exp( -(density * depth)^2 )`, so density is read as "one
   * over the distance at which the haze is most of the way in": ~380 m in the depths, ~1.8 km high
   * up. The depths being ~5x denser is what closes off the canyon floor without a ground plane.
   */
  // T6R: ~0.0026 closed the canyon at ~400 m, which hid every light river and the vanishing point.
  // The haze now reads as a luminous volume about 1.2 km deep, still opaque toward the depths.
  // T6R-2: exponential, not exp-squared. Exp-squared saturates to a flat wall of haze colour by
  // ~2 km (the "flat blue monolith" in the vanishing slot); exponential keeps grading, so near,
  // mid and far masses separate into layers. Below the canyon floor band the density triples
  // (see skyriverFogFactor) and the colour sinks to the deep tone: the bottom reads as void.
  fogDensityLow: 0.00078,
  // R12 height fog: clears quickly above ~1800 m so the pristine tops read clean.
  fogDensityHigh: 0.0001,
  /** D8: distant surfaces reach opaque fog at this view depth, metres. */
  sightlineEndM: 18000,
  /** Start the smooth transition to opaque fog, metres. */
  sightlineStartM: 12000,
  /**
   * Must sit between the camera's near and far planes: the dome is drawn with depth testing off,
   * but the near plane still clips it in the vertex stage, and a radius under `camera.near` leaves
   * nothing on screen but the clear colour.
   */
  skydomeRadius: 5000,
  godRayMaxCount: 14,
  /** T6R-2: five, mounted over the autopilot straights so 2-3 always cross the chase view. */
  searchlightCount: 5,
  /** Searchlight sweep period in seconds; slow enough to read as "creeping". */
  searchlightPeriodS: 23,
  drawCallBudget: SKYRIVER_ATMOSPHERE_DRAW_CALL_BUDGET,
});

/**
 * The palette. Everything is a deep blue-grey lifted just off black: the haze has to read as a
 * substance between the player and the far wall, so it cannot be darker than the concrete it hides.
 * The "high" variants are lighter as well as thinner — that difference is what makes altitude read.
 */
// T6R contrast pass: the haze is a lit volume, brighter than the near-black concrete, so towers and
// their ribs silhouette against it (Neon Rain still); a faint teal/magenta neon cast tints the depths.
// T7-5 value range: the haze sits near black so emissives carry the frame (concept p5 ~8).
const COLOR_FOG_LOW = 0x070b11;
const COLOR_FOG_HIGH = 0x06090e;
/** T6R-2: the depths — what the haze sinks to below the canyon floor band. */
/** R17: the depths cooled from brown to a dark steel (the top-down 'brown ring'). */
const COLOR_FOG_DEEP = 0x0c0f15;
/** R17 twilight: navy-indigo zenith, pale steel-blue horizon, a dusk band toward the view. */
const COLOR_SKY_ZENITH = 0x0d1131;
const COLOR_SKY_HORIZON = 0x1e2a3e;
const COLOR_SKY_DUSK = 0x34405a;
const COLOR_SKY_DEPTHS = 0x0b0e14;
/** Neon the wet overcast throws back down. The one place warmth is allowed into the blue. */
const COLOR_SKY_NEON = 0x2c3a52;
const COLOR_RAIN = 0x8fa6bd;

/**
 * R16 ambient III: exposure is traded back down (R14 raised it 1.35 -> 2.2 so emissives carried the
 * mids; the operator still read the base tones as too strong). Every emissive term is raised by the
 * same ratio, so lights keep their level while concrete, haze fill and dark glass fall ~14%.
 */
export const SKYRIVER_EXPOSURE = 1.9;
export const SKYRIVER_EMISSIVE_GAIN = 2.2 / SKYRIVER_EXPOSURE;

export const SKYRIVER_FOG_MIDBAND = Object.freeze({
  center: 950,
  legacySpread: 380,
  broadSpread: 560,
  gateStart: 400,
  gateEnd: 700,
});
export const SKYRIVER_FOG_DITHER_LEVELS = 255;
/**
 * The weight the R20 fog shader gives the shared region tint:
 * `color * mix(vec3(1), uSkyFogRegionTint, SKYRIVER_FOG_REGION_TINT_WEIGHT * uSkyFogMurkAllowed)`.
 *
 * The fog GLSL interpolates this constant and `SkyriverAtmosphere.hazeEvidence` reads the same one,
 * so the evidence cannot keep reporting a weight the shader no longer applies.
 */
export const SKYRIVER_FOG_REGION_TINT_WEIGHT = 0.12;

/**
 * The low fog deck gain of the analytic fog: the avenue deck strength, read from the shared constant.
 * The district deck scale multiplies it (`uSkyFogDeckGain` = this x the scale).
 */
export const SKYRIVER_FOG_DECK_GAIN = DISTRICT_AIR_AVENUE_DECK_GAIN;

/**
 * T5e: a camera that moves further than this in one update is a jump (a teleport, a view change),
 * not a flight. The district air snaps to its target then, instead of easing across the jump.
 */
export const SKYRIVER_DISTRICT_AIR_SNAP_M = 250;

function fogSmoothstep(edge0: number, edge1: number, value: number): number {
  const t = Math.min(1, Math.max(0, (value - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

export function skyriverFogMidbandResponse(height: number, murkAllowed = true): number {
  const oldOffset = (height - SKYRIVER_FOG_MIDBAND.center) / SKYRIVER_FOG_MIDBAND.legacySpread;
  const broadOffset = (height - SKYRIVER_FOG_MIDBAND.center) / SKYRIVER_FOG_MIDBAND.broadSpread;
  const oldResponse = Math.exp(-oldOffset * oldOffset);
  const broadCandidate = Math.exp(-broadOffset * broadOffset);
  const broadResponse = oldResponse + Math.max(0, broadCandidate - oldResponse)
    * fogSmoothstep(SKYRIVER_FOG_MIDBAND.gateStart, SKYRIVER_FOG_MIDBAND.gateEnd, height);
  return murkAllowed ? broadResponse : oldResponse;
}

export function skyriverFogDither(
  samples: readonly [number, number, number],
  fogFactor: number,
  deepFactor = 0,
): number {
  return ((2 * samples[0] - samples[1] - samples[2]) / 4)
    * Math.min(1, Math.max(0, fogFactor))
    * (1 - Math.min(1, Math.max(0, deepFactor)))
    / SKYRIVER_FOG_DITHER_LEVELS;
}

/** Region systems can set a shared haze tint without changing the fog material contract. */
export function setSkyriverFogRegionTint(tint: THREE.Color): void {
  (fogExtraUniforms.uSkyFogRegionTint!.value as THREE.Color).copy(tint);
}

export function setSkyriverFogMurkAllowed(allowed: boolean): void {
  fogExtraUniforms.uSkyFogMurkAllowed!.value = allowed ? 1 : 0;
}

/**
 * R23: suppresses the shared analytic haze for the duration of one render stage.
 *
 * Set true for the opaque stage only, where the volume pass marches the same density field and
 * blends absorption over the raw opaque colour. The transparent stage clears it again and keeps its
 * own-source analytic attenuation, which is an explicit approximation rather than marched
 * absorption. The off and Low paths never touch it.
 */
export function setSkyriverFogBypass(bypass: boolean): void {
  fogExtraUniforms.uSkyFogBypass!.value = bypass ? 1 : 0;
}

/** The bypass state actually bound in the shared fog uniforms. */
export function skyriverFogBypassed(): boolean {
  return (fogExtraUniforms.uSkyFogBypass!.value as number) > 0.5;
}

/** Rain velocity and field size use world metres and simulation seconds. */
const RAIN_FIELD_M = 192;
const RAIN_DROP_COUNT = 16384;

/** Shared GLSL. city.ts imports these so both modules hash identically and stay cheap. */
export const SKYRIVER_HASH_GLSL = /* glsl */ `
float skyHash11( float n ) {
  return fract( sin( n * 127.1 ) * 43758.5453123 );
}
float skyHash12( vec2 p ) {
  return fract( sin( dot( p, vec2( 127.1, 311.7 ) ) ) * 43758.5453123 );
}
float skyValueNoise( vec2 p ) {
  vec2 i = floor( p );
  vec2 f = fract( p );
  f = f * f * ( 3.0 - 2.0 * f );
  float a = skyHash12( i );
  float b = skyHash12( i + vec2( 1.0, 0.0 ) );
  float c = skyHash12( i + vec2( 0.0, 1.0 ) );
  float d = skyHash12( i + vec2( 1.0, 1.0 ) );
  return mix( mix( a, b, f.x ), mix( c, d, f.x ), f.y );
}
`;

/**
 * Output chunks, split into declarations and application. Exported so city.ts and T4's materials end
 * on the same tone map and colour space as three's own shaders: ACES rolls the neon highlights off
 * instead of clipping them to white, and dithering kills the banding a near-black sky otherwise
 * shows on a phone panel.
 *
 * Only dithering needs declaring. For a non-raw ShaderMaterial three's own fragment prefix already
 * injects `tonemapping_pars_fragment` plus the `toneMapping()` function, and
 * `colorspace_pars_fragment` plus `linearToOutputTexel()` (WebGLProgram, "required here because it
 * is used by the ... function defined below"); including those again is a redefinition error.
 * `dithering_pars_fragment` is not in the prefix, is guarded by the DITHERING define, and its
 * `dithering()` calls `rand()` — which lives in `common` — so `common` has to come first.
 */
export const SKYRIVER_OUTPUT_PARS_GLSL = /* glsl */ `
#include <common>
#include <dithering_pars_fragment>
`;

export const SKYRIVER_OUTPUT_APPLY_GLSL = /* glsl */ `
#include <tonemapping_fragment>
#include <colorspace_fragment>
#include <dithering_fragment>
`;

// --- shared altitude-graded fog -------------------------------------------------------------------

/**
 * Declarations plus the two shared accessors. `skyriverFogFactor()` is the single density
 * implementation: the opaque mix (city, traffic) and the additive attenuation (signs, beams) both
 * call it, so one curve controls the whole scene.
 */
const FOG_PARS_FRAGMENT = /* glsl */ `
#ifdef USE_FOG
  uniform vec3 fogColor;
  uniform float fogDensity;
  uniform vec3 uSkyFogColorHigh;
  uniform float uSkyFogDensityHigh;
  uniform float uSkyFogFloorY;
  uniform float uSkyFogRangeY;
  uniform vec3 uSkyFogColorDeep;
  uniform float uSkyFogMurkAllowed;
  uniform vec3 uSkyFogRegionTint;
  uniform float uSkyFogBypass;
  uniform vec3 uSkyFogBridgeHorizon;
  uniform float uSkyFogDeckGain;
  uniform vec3 uSkyFogAirTint;
  uniform float uSkyFogAirWeight;
  varying float vFogDepth;
  varying float vSkyFogHeight;

  // T5e: the district air tint, shared with the volume pass (see SKYRIVER_AIR_TINT_GLSL).
  ${SKYRIVER_AIR_TINT_GLSL}

  /**
   * R23: 0 while the analytic haze applies, 1 while the physical volume owns absorption.
   *
   * The R23 opaque stage sets the bypass, marches the same density field itself, and blends the
   * result over the raw opaque colour — so an opaque pixel is attenuated exactly once. It is
   * cleared again before the transparent stage, which keeps its own-source analytic attenuation.
   * Off and Low never set it, so the legacy path is the pre-R23 arithmetic.
   */
  float skyriverFogBypassGate() {
    return 1.0 - clamp( uSkyFogBypass, 0.0, 1.0 );
  }

  float skyriverFogGrade() {
    float h = clamp( ( vSkyFogHeight - uSkyFogFloorY ) / uSkyFogRangeY, 0.0, 1.0 );
    // R12: smoothstep — thick through the low city, clearing fast toward the pristine heights.
    return h * h * ( 3.0 - 2.0 * h );
  }
  /** 0 above the canyon floor band, 1 deep in the void below it. */
  float skyriverFogDeep() {
    return smoothstep( 0.0, -900.0, vSkyFogHeight );
  }
  float skyriverFogFactor() {
    float density = mix( fogDensity, uSkyFogDensityHigh, skyriverFogGrade() );
    // T7-3: the depths are *thinner* haze, not thicker (cycle-4: black void) — so the grime's lit
    // rooms carry down into them as a field of distant warm lights.
    density *= 1.0 - 0.45 * skyriverFogDeep();
    // R12: a thick warm smog layer over the grime and the deck.
    density *= 1.0 + uSkyFogDeckGain * ( 1.0 - smoothstep( 120.0, 600.0, vSkyFogHeight ) ) * ( 1.0 - skyriverFogDeep() );
    // The one gate: at bypass the shared analytic haze contributes nothing, in this single place,
    // so the opaque mix, the landmark wash's penetration term and every other reader agree.
    float depthClosure = smoothstep( ${SKYRIVER_ATMOSPHERE.sightlineStartM.toFixed(1)}, ${SKYRIVER_ATMOSPHERE.sightlineEndM.toFixed(1)}, vFogDepth );
    return max( clamp( 1.0 - exp( - density * vFogDepth ), 0.0, 1.0 ), depthClosure ) * skyriverFogBypassGate();
  }
  vec3 skyriverFogColor() {
    vec3 color = mix( fogColor, uSkyFogColorHigh, skyriverFogGrade() );
    // Neon the haze has scattered: magenta low in the canyon, cyan through the middle band.
    float h = vSkyFogHeight;
    // Squares, not pow(): GLSL pow() is undefined for a negative base, and one NaN pixel blacks out
    // the whole frame once the bloom blur spreads it (found in T7).
    float lowBand = ( h - 250.0 ) / 260.0;
    float oldMidBand = ( h - ${SKYRIVER_FOG_MIDBAND.center.toFixed(1)} ) / ${SKYRIVER_FOG_MIDBAND.legacySpread.toFixed(1)};
    float broadMidBand = ( h - ${SKYRIVER_FOG_MIDBAND.center.toFixed(1)} ) / ${SKYRIVER_FOG_MIDBAND.broadSpread.toFixed(1)};
    // R16 ambient III: the scattered-light terms of the haze are the ambient the operator still read
    // in the low half of the lap (fog colour ~0.03-0.055 linear lands at 48-68/255 after ACES + sRGB,
    // and every distant pixel is fogged). Low-band colours cut to a quarter, mid and high to ~60%;
    // density untouched.
    color += vec3( 0.01, 0.0, 0.0075 ) * exp( - lowBand * lowBand );
    float oldMidResponse = exp( - oldMidBand * oldMidBand );
    float broadCandidate = exp( - broadMidBand * broadMidBand );
    float broadMidResponse = oldMidResponse + max( broadCandidate - oldMidResponse, 0.0 )
      * smoothstep( ${SKYRIVER_FOG_MIDBAND.gateStart.toFixed(1)}, ${SKYRIVER_FOG_MIDBAND.gateEnd.toFixed(1)}, h );
    color += vec3( 0.0, 0.018, 0.024 ) * mix( oldMidResponse, broadMidResponse, uSkyFogMurkAllowed );
    // T7-3 strata: warm smog over the grime, cool clean air in the pristine heights.
    float grimeAir = 1.0 - smoothstep( 300.0, 800.0, h );
    // R17: the grime smog is a near-neutral grey at the old smog's luminance; warmth stays in the lit
    // rooms, not the air.
    color = mix( color, vec3( 0.0062, 0.0055, 0.0053 ), grimeAir * 0.55 );
    color = mix( color, vec3( 0.014, 0.02, 0.03 ), smoothstep( 1800.0, 2700.0, h ) * 0.45 );
    // R12: the service deck's light scattering up into the low haze — a warm glow just above it.
    // R17: the deck's scattered light is a neutral grey, not orange: down the canyon it was the amber
    // 'distance' the operator read (same luminance, no hue).
    color += vec3( 0.0083, 0.0079, 0.0086 ) * exp( - max( h - 40.0, 0.0 ) / 220.0 ) * ( 1.0 - skyriverFogDeep() * 0.6 );
    color = mix( color, uSkyFogColorDeep, skyriverFogDeep() );
    color = skyriverAirTinted( color, uSkyFogAirTint, uSkyFogAirWeight );
    return color * mix( vec3( 1.0 ), uSkyFogRegionTint, ${skyriverGlslFloat(SKYRIVER_FOG_REGION_TINT_WEIGHT)} * uSkyFogMurkAllowed );
  }
  // The extra city layer takes its color from the horizon haze.
  vec3 skyriverDepthBridgeColor() {
    float depth = 1.0 - exp( - max( vFogDepth, 0.0 ) * uSkyFogDensityHigh );
    float grade = mix( 0.65, 1.0, skyriverFogGrade() );
    vec3 color = mix( uSkyFogColorDeep, uSkyFogBridgeHorizon, ( 0.24 + 0.5 * depth ) * grade );
    color = skyriverAirTinted( color, uSkyFogAirTint, uSkyFogAirWeight );
    return color * mix( vec3( 1.0 ), uSkyFogRegionTint, ${skyriverGlslFloat(SKYRIVER_FOG_REGION_TINT_WEIGHT)} * uSkyFogMurkAllowed );
  }
  float skyriverFogInterleavedGradient( vec2 pixel ) {
    return fract( 52.9829189 * fract( dot( pixel, vec2( 0.06711056, 0.00583715 ) ) ) );
  }
  // A three-tap high-pass removes the constant term and concentrates dither energy at pixel scale.
  float skyriverFogDither( vec2 pixel ) {
    float centre = skyriverFogInterleavedGradient( pixel );
    float right = skyriverFogInterleavedGradient( pixel + vec2( 1.0, 0.0 ) );
    float up = skyriverFogInterleavedGradient( pixel + vec2( 0.0, 1.0 ) );
    return ( 2.0 * centre - right - up ) * 0.25;
  }
#endif
`;

const FOG_FRAGMENT = /* glsl */ `
#ifdef USE_FOG
  float fogFactor = skyriverFogFactor();
  gl_FragColor.rgb = mix( gl_FragColor.rgb, skyriverFogColor(), fogFactor );
  float dither = skyriverFogDither( floor( gl_FragCoord.xy ) );
  float ditherGate = 1.0 - skyriverFogDeep();
  gl_FragColor.rgb += vec3( dither * fogFactor * ditherGate * uSkyFogMurkAllowed / ${SKYRIVER_FOG_DITHER_LEVELS.toFixed(1)} );
#endif
`;

const FOG_PARS_VERTEX = /* glsl */ `
#ifdef USE_FOG
  varying float vFogDepth;
  varying float vSkyFogHeight;
#endif
`;

/**
 * Works for object-space materials (built-in or ours) by recomputing world position from
 * `transformed`: `worldpos_vertex` only defines `worldPosition` behind envmap/shadow defines, so it
 * cannot be relied on here. Shaders that build world positions themselves assign the two varyings
 * directly instead of including this chunk.
 */
const FOG_VERTEX = /* glsl */ `
#ifdef USE_FOG
  vFogDepth = - mvPosition.z;
  #ifdef USE_INSTANCING
    vSkyFogHeight = ( modelMatrix * instanceMatrix * vec4( transformed, 1.0 ) ).y;
  #else
    vSkyFogHeight = ( modelMatrix * vec4( transformed, 1.0 ) ).y;
  #endif
#endif
`;

/** The installed fog chunk, so a node check can assert the one tint weight it carries. */
export const SKYRIVER_FOG_PARS_FRAGMENT_SOURCE = FOG_PARS_FRAGMENT;

let fogChunksInstalled = false;

/** Idempotent. Must run before the first program compiles, so every constructor here calls it. */
export function installSkyriverFogChunks(): void {
  if (fogChunksInstalled) return;
  THREE.ShaderChunk.fog_pars_vertex = FOG_PARS_VERTEX;
  THREE.ShaderChunk.fog_vertex = FOG_VERTEX;
  THREE.ShaderChunk.fog_pars_fragment = FOG_PARS_FRAGMENT;
  THREE.ShaderChunk.fog_fragment = FOG_FRAGMENT;
  fogChunksInstalled = true;
}

/** The extras three does not refresh itself. Shared by reference, so one write updates every material. */
const fogExtraUniforms: Record<string, THREE.IUniform> = {
  uSkyFogColorHigh: { value: new THREE.Color(COLOR_FOG_HIGH) },
  uSkyFogDensityHigh: { value: SKYRIVER_ATMOSPHERE.fogDensityHigh },
  uSkyFogFloorY: { value: SKYRIVER_ATMOSPHERE.fogFloorY },
  uSkyFogRangeY: { value: SKYRIVER_ATMOSPHERE.fogRangeY },
  uSkyFogColorDeep: { value: new THREE.Color(COLOR_FOG_DEEP) },
  uSkyFogBridgeHorizon: { value: new THREE.Color(COLOR_SKY_HORIZON) },
  uSkyFogRegionTint: { value: new THREE.Color(1, 1, 1) },
  uSkyFogMurkAllowed: { value: 1 },
  /** R23 opaque-stage analytic bypass. See `skyriverFogBypassGate` in the fog chunk. */
  uSkyFogBypass: { value: 0 },
  /** T5e: linear RGB multiplier on the fog colour and the sky. (1, 1, 1) is the avenue air. */
  uSkyFogAirTint: { value: new THREE.Color(1, 1, 1) },
  /** T12g: the urban weight of the fog chroma. 0 is the avenue fog, 1 is the full district chroma. */
  uSkyFogAirWeight: { value: 0 },
  /** T5e: the low fog deck gain. SKYRIVER_FOG_DECK_GAIN is the avenue air. */
  uSkyFogDeckGain: { value: SKYRIVER_FOG_DECK_GAIN },
  /** T5f: the district multiplier on the volume pass deck term. 1 is the avenue deck. */
  uSkyFogDeckScale: { value: 1 },
  /** T5f: the district multiplier on the volume pass density. 1 is the avenue smog. */
  uSkyFogSmogScale: { value: 1 },
  /** T12g: the district deck height the smog height rule counts from, metres. */
  uSkyFogSmogDeckY: { value: 0 },
};

/**
 * The district air uniforms the volume pass shares with the analytic fog. They are the same objects as
 * in `fogExtraUniforms`, so `updateDistrictAir` writes each one once per frame for both paths.
 */
export const skyriverDistrictAirUniforms = {
  uSkyFogAirTint: fogExtraUniforms.uSkyFogAirTint!,
  uSkyFogAirWeight: fogExtraUniforms.uSkyFogAirWeight!,
  uSkyFogDeckScale: fogExtraUniforms.uSkyFogDeckScale!,
  uSkyFogSmogScale: fogExtraUniforms.uSkyFogSmogScale!,
  uSkyFogSmogDeckY: fogExtraUniforms.uSkyFogSmogDeckY!,
} as const;

/**
 * Three's own fog uniforms. ShaderMaterial does not get these from the shader library, and
 * `refreshFogUniforms` writes into them unconditionally once `material.fog === true`, so every
 * ShaderMaterial in the scene must carry them or the renderer throws.
 */
function ownFogUniforms(): Record<string, THREE.IUniform> {
  return {
    fogColor: { value: new THREE.Color(COLOR_FOG_LOW) },
    fogDensity: { value: SKYRIVER_ATMOSPHERE.fogDensityLow },
    ...fogExtraUniforms,
  };
}

/**
 * `fog` lives on the concrete material classes, not on the `Material` base, so it is narrowed rather
 * than cast away. A material class without it cannot be fogged and is left alone.
 */
function enableFog(material: THREE.Material): void {
  if ('fog' in material) (material as THREE.Material & { fog: boolean }).fog = true;
}

/** The uniform block a ShaderMaterial must merge in to use the shared fog. */
export function skyriverFogUniforms(): Record<string, THREE.IUniform> {
  return ownFogUniforms();
}

/**
 * Opts a material into the shared fog.
 *
 * ShaderMaterials get the uniforms merged directly. Built-in materials (anything T4 reaches for) get
 * only the extras injected on compile — three refreshes `fogColor` / `fogDensity` from `scene.fog`.
 */
export function applySkyriverFog(material: THREE.Material): void {
  installSkyriverFogChunks();
  enableFog(material);

  if (material instanceof THREE.ShaderMaterial) {
    for (const [name, uniform] of Object.entries(ownFogUniforms())) {
      if (material.uniforms[name] === undefined) material.uniforms[name] = uniform;
    }
    return;
  }

  const previous = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    previous.call(material, shader, renderer);
    for (const [name, uniform] of Object.entries(fogExtraUniforms)) {
      shader.uniforms[name] = uniform;
    }
  };
}

// --- shared beam pass (god rays and searchlights) --------------------------------------------------

/**
 * Low searchlights and god rays use one axial quad per shaft.
 * High and Medium searchlights use the fog march.
 * The quad estimates the fog chord and camera absorption.
 */
const BEAM_VERTEX = /* glsl */ `
attribute vec3 aStart;
attribute vec3 aAxis;
attribute vec3 aSize;   // length, width at the source, width at the far end
attribute vec3 aColor;
attribute float aSeed;
attribute vec3 aParams; // R18: intensity, softness, fade start (per beam; god rays and searchlights share one draw)
attribute float aIsSearchlight;

varying vec3 vWorldPos;
varying vec3 vBeamOrigin;
varying vec3 vBeamAxis;
varying vec3 vBeamSize;
varying vec3 vBeamColor;
varying float vBeamSeed;
varying vec3 vBeamParams;
varying float vIsSearchlight;
varying vec2 vBeamCoord; // x: signed lateral offset (m), y: axial distance along shaft (m)
#ifndef USE_FOG
  varying float vFogDepth;
#endif

#include <fog_pars_vertex>

void main() {
  vec3 axis = normalize( aAxis );
  float lengthM = max( aSize.x, 1.0 );
  float r0 = max( aSize.y * 0.5, 0.1 );

  // Soft emitter cap extends the quad 1 source radius behind the emitter
  float t = position.y + 0.5;
  float along = - r0 + t * ( lengthM + r0 );
  float alongNorm = clamp( along / lengthM, 0.0, 1.0 );
  float width = along <= 0.0 ? aSize.y : mix( aSize.y, aSize.z, alongNorm );

  vec3 centre = aStart + axis * along;
  // Evaluate the billboard lateral vector once per shaft at the closest point along the axis to the
  // camera, so all four vertices of the 2-triangle quad share one planar basis without bowtie twist.
  float camAlong = clamp( dot( cameraPosition - aStart, axis ), 0.0, lengthM );
  vec3 toCam = cameraPosition - ( aStart + axis * camAlong );
  vec3 right = cross( axis, toCam );
  float len = length( right );

  // Handle axial cross-product degeneracy with a finite perpendicular
  vec3 fallbackPerp = abs( axis.y ) < 0.99 ? vec3( 0.0, 1.0, 0.0 ) : vec3( 1.0, 0.0, 0.0 );
  vec3 perp = normalize( cross( axis, fallbackPerp ) );
  right = len > 1e-4 ? right / len : perp;

  float s = position.x * 2.0;
  float lateralM = s * 0.5 * width;
  vec3 world = centre + right * lateralM;

  vWorldPos = world;
  vBeamOrigin = aStart;
  vBeamAxis = axis;
  vBeamSize = aSize;
  vBeamColor = aColor;
  vBeamSeed = aSeed;
  vBeamParams = aParams;
  vIsSearchlight = aIsSearchlight;
  vBeamCoord = vec2( lateralM, along );

  vec4 mvPosition = viewMatrix * vec4( world, 1.0 );
  vFogDepth = - mvPosition.z;
  #ifdef USE_FOG
    vSkyFogHeight = world.y;
  #endif
  gl_Position = projectionMatrix * mvPosition;
}
`;

const BEAM_FRAGMENT = /* glsl */ `
uniform float uTime;
uniform float uSearchlightQuadEnergy;

varying vec3 vWorldPos;
varying vec3 vBeamOrigin;
varying vec3 vBeamAxis;
varying vec3 vBeamSize;
varying vec3 vBeamColor;
varying float vBeamSeed;
varying vec3 vBeamParams;
varying float vIsSearchlight;
varying vec2 vBeamCoord;
#ifndef USE_FOG
  varying float vFogDepth;
#endif

${SKYRIVER_VOLUME_DENSITY_GLSL}
#include <fog_pars_fragment>
#ifndef USE_FOG
  uniform vec3 uSkyFogRegionTint;
#endif
${SKYRIVER_BEAM_OPTICS_GLSL}
${SKYRIVER_DEPTH_FADE_GLSL}
${SKYRIVER_OUTPUT_PARS_GLSL}
${SKYRIVER_HASH_GLSL}

void main() {
  gl_FragDepth = gl_FragCoord.z;
  if ( vIsSearchlight > 0.5 && uSearchlightQuadEnergy <= 0.0 ) discard;
  vec3 camToPoint = vWorldPos - cameraPosition;
  float camDist = length( camToPoint );
  vec3 camDir = camDist > 1e-4 ? camToPoint / camDist : vec3( 0.0, 1.0, 0.0 );

  vec3 beamAxis = normalize( vBeamAxis );
  vec3 toPoint = vWorldPos - vBeamOrigin;
  float along = dot( toPoint, beamAxis );
  float lengthM = max( vBeamSize.x, 1.0 );
  float alongNorm = clamp( along / lengthM, 0.0, 1.0 );
  float r = length( toPoint - beamAxis * along );

  float r0 = max( vBeamSize.y * 0.5, 0.1 );
  float r1 = max( vBeamSize.z * 0.5, r0 );
  float coneRadius = mix( r0, r1, alongNorm );
  float localWidth = mix( vBeamSize.y, vBeamSize.z, alongNorm );
  float distToEmitter = length( vec2( r, along ) );

  // Smooth axial entry ramp across the source aperture eliminates the hard step at along = 0.0.
  float softness = vBeamParams.y;
  float radial = skyriverBeamRadial( r, coneRadius, softness );
  float falloff = skyriverBeamFalloff( r0, coneRadius );
  float entryRamp = smoothstep( - r0, max( r0 * 2.5, 14.0 ), along );
  float alongFade = entryRamp * skyriverBeamAlongFade( alongNorm, vBeamParams.z );
  float capFade = smoothstep( - r0, r0 * 0.6, along ) * smoothstep( 1.0, 0.65, r / max( coneRadius, 0.1 ) );
  float emitterGlow = skyriverEmitterGlow( distToEmitter, r0 ) * capFade;
  float beamSpatial = skyriverBeamSpatial( radial, falloff, alongFade, emitterGlow );

  // Henyey-Greenstein forward phase
  vec3 lightDir = distToEmitter > 1e-3 ? toPoint / distToEmitter : vBeamAxis;
  float cosTheta = - dot( camDir, lightDir );
  float hg = skyriverPhaseHG( cosTheta );

  // Source colour tending toward neutral haze with distance
  vec3 beamColor = skyriverBeamColor( vBeamColor, uSkyFogRegionTint, distToEmitter, camDist );

  // Clip the camera chord at both ends of the source cone.
  float sinViewAxis = max( length( cross( camDir, vBeamAxis ) ), 0.12 );
  float halfChord = localWidth * 0.5 / sinViewAxis;
  float axialSpeed = max( abs( dot( camDir, vBeamAxis ) ), 1e-4 );
  float chordBefore = min( halfChord, max( along, 0.0 ) / axialSpeed );
  float chordAfter = min( halfChord, max( lengthM - along, 0.0 ) / axialSpeed );
  // The core and penumbra average about 0.32 of their central value across a chord.
  float chordLength = min( chordBefore + chordAfter, lengthM ) * 0.32;
  if ( uVisibilityFadeEnabled > 0.5 ) {
    // Reverse views reach the axial caps in the opposite order.
    if ( dot( camDir, beamAxis ) < 0.0 ) {
      float swapChord = chordBefore;
      chordBefore = chordAfter;
      chordAfter = swapChord;
    }
    float fullChord = max( chordBefore + chordAfter, 1e-6 );
    float rayPerViewMeter = camDist / max( vFogDepth, 1e-6 );
    float nearPlane = uVisibilityCameraRange.x;
    float farPlane = uVisibilityCameraRange.y;
    float chordFront = max( camDist - chordBefore, nearPlane * rayPerViewMeter );
    float chordBack = camDist + chordAfter;
    float sceneDepth = texture2D( uVisibilityDepth, gl_FragCoord.xy / max( uVisibilityResolution, vec2( 1.0 ) ) ).r;
    if ( sceneDepth < 0.9999999 ) {
      chordBack = min( chordBack, skyriverLinearViewDepth( sceneDepth ) * rayPerViewMeter );
    }
    float visibleChord = max( chordBack - chordFront, 0.0 );
    if ( visibleChord <= 1e-6 ) discard;
    // Keep the original energy cap when the complete chord is visible.
    chordLength *= min( visibleChord / fullChord, 1.0 );
    float frontViewDepth = max( chordFront / max( rayPerViewMeter, 1e-6 ), nearPlane );
    // Test the foreground air against opaque depth instead of the quad center.
    gl_FragDepth = clamp( farPlane * ( frontViewDepth - nearPlane )
      / max( frontViewDepth * ( farPlane - nearPlane ), 1e-6 ), 0.0, 1.0 );
  }

  // Local density and density-dependent integrated path response: 1 - exp(-density * pathLength)
  float localDensity = volumeDensityAt( vWorldPos, uTime, chordLength, 1.0, 1.0, 0.0 );
  float deltaTau = max( localDensity * chordLength, 0.0 );
  float pathResponse = 1.0 - exp( - deltaTau );

  // Sample the same moving air along the camera path.
  float fogOpticalDepth = volumePathOpticalDepth( cameraPosition, vWorldPos, uTime, 1.0, 1.0, 0.0 );
  float cameraTransmission = exp( - fogOpticalDepth );

  float nearFade = smoothstep( 28.0, 160.0, vFogDepth );

  // Searchlight quads multiply uSearchlightQuadEnergy; god rays use separate modest gain
  float intensity = vBeamParams.x;
  float quadGain = vIsSearchlight > 0.5
    ? ( SEARCHLIGHT_RADIANCE_GAIN * uSearchlightQuadEnergy )
    : GOD_RAY_RADIANCE_GAIN;

  vec3 radiance = beamColor * ( intensity * quadGain * beamSpatial * hg * BEAM_SCATTER_GAIN );
  vec3 scatter = radiance * ( pathResponse * nearFade * cameraTransmission );

  gl_FragColor = vec4( scatter, 1.0 );

  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

interface BeamFieldOptions {
  readonly name: string;
  readonly capacity: number;
  readonly depthFade: SkyriverDepthSnapshot;
}

/** Per-beam look: brightness, Gaussian softness across the shaft, where it starts to fade along it. */
interface BeamLook {
  readonly intensity: number;
  readonly softness: number;
  readonly fadeStart: number;
}
/**
 * One drawn beam, exactly as its instance attributes hold it.
 *
 * R23 needs the searchlights as light sources. No public beam getter existed, so this is a
 * read-only view over the same records `BeamField.write` puts on the GPU — the origins, axes, cone
 * widths and look parameters the shafts are actually drawn from. Searchlights occupy slots 0..4;
 * the god rays follow them in the same batch.
 */
export interface SkyriverBeamRecord {
  readonly slot: number;
  readonly start: readonly [number, number, number];
  readonly axis: readonly [number, number, number];
  readonly lengthM: number;
  readonly widthStartM: number;
  readonly widthEndM: number;
  readonly colorLinear: readonly [number, number, number];
  readonly seed: number;
  readonly intensity: number;
  readonly softness: number;
  readonly fadeStart: number;
}

/** The writable twin of `SkyriverBeamRecord`: a caller-owned scratch slot for `read`. */
export interface SkyriverMutableBeamRecord {
  slot: number;
  start: [number, number, number];
  axis: [number, number, number];
  lengthM: number;
  widthStartM: number;
  widthEndM: number;
  colorLinear: [number, number, number];
  seed: number;
  intensity: number;
  softness: number;
  fadeStart: number;
}

/**
 * The read-only searchlight view. `read` fills a caller-owned record, so a per-frame refresh of
 * every selected cone allocates nothing.
 */
export interface SkyriverBeamView {
  readonly searchlightCount: number;
  read(slot: number, out: SkyriverMutableBeamRecord): SkyriverBeamRecord;
  /** Sets drawn searchlight quad energy. Staged volume fog sets zero to avoid double counting. */
  setSearchlightQuadEnergy?(energy: number): void;
}

/** Allocates one mutable beam record. Handy for callers that need a scratch slot. */
export function skyriverBeamRecord(): SkyriverMutableBeamRecord {
  return {
    slot: 0,
    start: [0, 0, 0],
    axis: [0, 1, 0],
    lengthM: 1,
    widthStartM: 1,
    widthEndM: 1,
    colorLinear: [0, 0, 0],
    seed: 0,
    intensity: 0,
    softness: 1,
    fadeStart: 0.5,
  };
}

/** T7-2/T7-3: searchlights soft and weak (they dominated the frame); god rays brighter, wider. */
const SEARCHLIGHT_LOOK: BeamLook = { intensity: 0.025, softness: 8.0, fadeStart: 0.45 };
const GOD_RAY_LOOK: BeamLook = { intensity: 0.17, softness: 7.0, fadeStart: 0.5 };

/**
 * One instanced quad field = one draw call, regardless of beam count. Used twice: static god rays in
 * the canyon gaps, and the creeping searchlights whose axes are rewritten each frame.
 */
class BeamField {
  readonly mesh: THREE.Mesh;
  readonly material: THREE.ShaderMaterial;
  private readonly geometry: THREE.InstancedBufferGeometry;
  private readonly start: Float32Array;
  private readonly axis: Float32Array;
  private readonly size: Float32Array;
  private readonly color: Float32Array;
  private readonly seed: Float32Array;
  private readonly params: Float32Array;
  private readonly paramsAttr: THREE.InstancedBufferAttribute;
  private readonly startAttr: THREE.InstancedBufferAttribute;
  private readonly axisAttr: THREE.InstancedBufferAttribute;
  private readonly sizeAttr: THREE.InstancedBufferAttribute;
  private readonly colorAttr: THREE.InstancedBufferAttribute;
  private readonly seedAttr: THREE.InstancedBufferAttribute;
  private readonly isSearchlight: Float32Array;
  private readonly isSearchlightAttr: THREE.InstancedBufferAttribute;

  constructor(options: BeamFieldOptions) {
    installSkyriverFogChunks();

    const quad = new THREE.PlaneGeometry(1, 1);
    this.geometry = new THREE.InstancedBufferGeometry();
    this.geometry.index = quad.index;
    this.geometry.setAttribute('position', quad.getAttribute('position'));
    this.geometry.setAttribute('uv', quad.getAttribute('uv'));
    this.geometry.instanceCount = 0;

    this.start = new Float32Array(options.capacity * 3);
    this.axis = new Float32Array(options.capacity * 3);
    this.size = new Float32Array(options.capacity * 3);
    this.color = new Float32Array(options.capacity * 3);
    this.seed = new Float32Array(options.capacity);
    this.params = new Float32Array(options.capacity * 3);
    this.paramsAttr = new THREE.InstancedBufferAttribute(this.params, 3);
    this.isSearchlight = new Float32Array(options.capacity);
    this.isSearchlightAttr = new THREE.InstancedBufferAttribute(this.isSearchlight, 1);

    this.startAttr = new THREE.InstancedBufferAttribute(this.start, 3);
    this.axisAttr = new THREE.InstancedBufferAttribute(this.axis, 3);
    this.sizeAttr = new THREE.InstancedBufferAttribute(this.size, 3);
    this.colorAttr = new THREE.InstancedBufferAttribute(this.color, 3);
    this.seedAttr = new THREE.InstancedBufferAttribute(this.seed, 1);
    this.axisAttr.setUsage(THREE.DynamicDrawUsage);

    this.geometry.setAttribute('aStart', this.startAttr);
    this.geometry.setAttribute('aAxis', this.axisAttr);
    this.geometry.setAttribute('aSize', this.sizeAttr);
    this.geometry.setAttribute('aColor', this.colorAttr);
    this.geometry.setAttribute('aSeed', this.seedAttr);
    this.geometry.setAttribute('aParams', this.paramsAttr);
    this.geometry.setAttribute('aIsSearchlight', this.isSearchlightAttr);

    this.material = new THREE.ShaderMaterial({
      name: options.name,
      vertexShader: BEAM_VERTEX,
      fragmentShader: BEAM_FRAGMENT,
      uniforms: {
        uTime: { value: 0 },
        uSearchlightQuadEnergy: { value: 1 },
        ...options.depthFade.uniforms,
        ...ownFogUniforms(),
      },
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      depthTest: true,
      side: THREE.DoubleSide,
      fog: true,
    });

    this.mesh = new THREE.Mesh(this.geometry, this.material);
    this.mesh.name = options.name;
    // The quad is rebuilt in world space in the vertex shader, so the object-space bounds three
    // would cull against are meaningless. Culling off also keeps the draw-call count fixed, which is
    // what the A3 smoke test asserts.
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 5;
    this.mesh.onBeforeRender = (renderer) => options.depthFade.capture(renderer);
    quad.dispose();
  }

  get count(): number {
    return this.geometry.instanceCount;
  }

  setCount(count: number): void {
    this.geometry.instanceCount = count;
  }

  write(
    index: number,
    start: THREE.Vector3,
    axis: THREE.Vector3,
    length: number,
    widthNear: number,
    widthFar: number,
    color: THREE.Color,
    seed: number,
    look: BeamLook,
    isSearchlight = 0,
  ): void {
    const v = index * 3;
    this.params[v] = look.intensity;
    this.params[v + 1] = look.softness;
    this.params[v + 2] = look.fadeStart;
    this.start[v] = start.x;
    this.start[v + 1] = start.y;
    this.start[v + 2] = start.z;
    this.axis[v] = axis.x;
    this.axis[v + 1] = axis.y;
    this.axis[v + 2] = axis.z;
    this.size[v] = length;
    this.size[v + 1] = widthNear;
    this.size[v + 2] = widthFar;
    this.color[v] = color.r;
    this.color[v + 1] = color.g;
    this.color[v + 2] = color.b;
    this.seed[index] = seed;
    this.isSearchlight[index] = isSearchlight;
  }

  /** Call once after a batch of `write`s. */
  commit(): void {
    this.startAttr.needsUpdate = true;
    this.axisAttr.needsUpdate = true;
    this.sizeAttr.needsUpdate = true;
    this.colorAttr.needsUpdate = true;
    this.seedAttr.needsUpdate = true;
    this.paramsAttr.needsUpdate = true;
    this.isSearchlightAttr.needsUpdate = true;
  }

  /** Upload the current aim and source power. */
  commitAxes(): void {
    this.axisAttr.needsUpdate = true;
    this.paramsAttr.needsUpdate = true;
  }

  /**
   * Reads one drawn beam's own attribute record into `out`. R23's read-only view over the same
   * `aStart` / `aAxis` / `aSize` / `aColor` / `aSeed` / `aParams` records the GPU draws — not a
   * second cone model derived alongside it.
   */
  readRecord(slot: number, out: SkyriverMutableBeamRecord): SkyriverBeamRecord {
    const index = Math.max(0, Math.min(this.seed.length - 1, Math.floor(slot)));
    const v = index * 3;
    out.slot = index;
    out.start[0] = this.start[v]!;
    out.start[1] = this.start[v + 1]!;
    out.start[2] = this.start[v + 2]!;
    out.axis[0] = this.axis[v]!;
    out.axis[1] = this.axis[v + 1]!;
    out.axis[2] = this.axis[v + 2]!;
    out.lengthM = this.size[v]!;
    out.widthStartM = this.size[v + 1]!;
    out.widthEndM = this.size[v + 2]!;
    out.colorLinear[0] = this.color[v]!;
    out.colorLinear[1] = this.color[v + 1]!;
    out.colorLinear[2] = this.color[v + 2]!;
    out.seed = this.seed[index]!;
    out.intensity = this.params[v]!;
    out.softness = this.params[v + 1]!;
    out.fadeStart = this.params[v + 2]!;
    return out;
  }

  setTime(time: number): void {
    this.material.uniforms.uTime.value = time;
  }

  dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
  }
}

// --- skydome --------------------------------------------------------------------------------------

const SKY_VERTEX = /* glsl */ `
varying vec3 vSkyWorld;
void main() {
  vec4 world = modelMatrix * vec4( position, 1.0 );
  vSkyWorld = world.xyz - cameraPosition;
  gl_Position = projectionMatrix * viewMatrix * world;
}
`;

const SKY_FRAGMENT = /* glsl */ `
uniform vec3 uZenith;
uniform vec3 uHorizon;
uniform vec3 uDepths;
uniform vec3 uNeon;
uniform float uTime;
uniform vec3 uDusk;
uniform vec2 uForward;
uniform float uSkylineSeed;
uniform float uSkylineYaw;
uniform float uSkylineAltitude;
uniform vec3 uSkyFogRegionTint;
uniform float uSkyFogMurkAllowed;
uniform vec3 uSkyFogAirTint;
uniform float uSkyFogAirWeight;

varying vec3 vSkyWorld;

// T5e: the same luminance-keeping air tint as the fog chunk (SKYRIVER_AIR_TINT_GLSL).
${SKYRIVER_AIR_TINT_GLSL}

${SKYRIVER_OUTPUT_PARS_GLSL}
${SKYRIVER_HASH_GLSL}

// Integer periods close the skyline at every azimuth.
float skylineProfile( float azimuth, float cells, float seed ) {
  float station = fract( azimuth / 6.28318530718 ) * cells;
  float block = floor( station );
  float local = fract( station );
  float identity = skyHash11( mod( block, cells ) + seed );
  float district = 0.5 + 0.5 * sin( azimuth * 7.0 + seed );
  float top = 0.024 + identity * identity * 0.075 + district * 0.025;
  float crown = step( 0.57, identity ) * ( 1.0 - smoothstep( 0.13, 0.28, abs( local - 0.5 ) ) ) * 0.026;
  float spire = step( 0.86, identity ) * ( 1.0 - smoothstep( 0.015, 0.07, abs( local - 0.5 ) ) ) * 0.027;
  return top + crown + spire;
}

// Periodic identities close both bridge bands at the azimuth seam.
float skylineBridgeRoof( float azimuth, float cells, float seed, float slab ) {
  float station = fract( azimuth / 6.28318530718 ) * cells;
  float block = floor( station );
  float local = fract( station );
  float identity = skyHash11( mod( block, cells ) + seed );
  float district = 0.5 + 0.5 * sin( azimuth * 5.0 + seed );
  float roof = mix( 3800.0, 5000.0, slab ) + identity * mix( 1300.0, 2200.0, slab ) + district * 600.0;
  float crown = step( 0.65, identity ) * ( 1.0 - smoothstep( 0.14, 0.26, abs( local - 0.5 ) ) );
  float spire = step( 0.93, identity ) * ( 1.0 - smoothstep( 0.02, 0.06, abs( local - 0.5 ) ) );
  return roof + crown * slab * 550.0 + spire * slab * 900.0;
}

void main() {
  vec3 dir = normalize( vSkyWorld );
  float h = dir.y;

  // Layer 1: the sky itself. R17 twilight (operator: "evening, not void"): deep navy-indigo
  // overhead, easing to a pale steel-blue horizon, plus a dusk band on the horizon that brightens
  // toward the way the camera looks (the vanishing point). A rarefied lift at the top of the frame,
  // not ambient light: nothing else reads the sky colour.
  vec3 color = mix( uHorizon, uZenith, pow( clamp( h, 0.0, 1.0 ), 0.55 ) );
  float duskBand = exp( - max( h, 0.0 ) * 9.0 ) * smoothstep( -0.06, 0.02, h );
  vec2 flatDir = dir.xz / max( length( dir.xz ), 1e-4 );
  float toward = pow( max( dot( flatDir, uForward ), 0.0 ), 3.0 );
  color += uDusk * duskBand * ( 0.35 + 0.65 * toward );
  // Layer 2: below the horizon the canyon depths swallow the light. There is no canyon floor, so
  // looking straight down this is all the player sees — it has to read as haze too thick to see
  // through, not as nothing rendered, so it stays a dimmed version of the murk rather than black.
  color = mix( color, uDepths, smoothstep( 0.02, -0.35, h ) );
  // Neon the city throws back into the overcast, concentrated in the horizon band.
  color += uNeon * ( 0.2 * exp( - abs( h ) * 4.2 ) );

  // Rain cloud mottle, two cheap octaves. Without it the gradient bands badly on a phone panel.
  vec2 cloudUv = vec2( atan( dir.z, dir.x ) * 1.6, h * 3.4 );
  float cloud = skyValueNoise( cloudUv * 1.7 + vec2( uTime * 0.004, 0.0 ) ) * 0.66
    + skyValueNoise( cloudUv * 4.1 - vec2( uTime * 0.009, 0.0 ) ) * 0.34;
  color += ( cloud - 0.5 ) * 0.045 * smoothstep( -0.1, 0.5, h );

  // Three distant cities share the haze grade. They emit no light.
  float azimuth = atan( dir.z, dir.x ) + uSkylineYaw;
  for ( int layer = 0; layer < 3; layer ++ ) {
    float depth = float( layer );
    float profile = skylineProfile( azimuth + depth * 0.39, 173.0 + depth * 108.0, uSkylineSeed + depth * 91.7 );
    float top = profile * ( 1.0 + depth * 0.23 ) - 0.022 - uSkylineAltitude / ( 42000.0 - depth * 8500.0 );
    float coverage = 1.0 - smoothstep( top - 0.002, top + 0.002, h );
    vec3 silhouette = mix( uDepths, uHorizon, 0.77 - depth * 0.10 );
    silhouette += uDusk * duskBand * ( 0.16 + 0.22 * toward );
    // Fade below the band into the existing canyon haze.
    float band = smoothstep( -0.32, -0.06, h );
    color = mix( color, silhouette, coverage * band * ( 0.56 + depth * 0.09 ) );
  }

  // Draw the pale bridge first. The lower, wider foreground band overlaps its base.
  for ( int layer = 0; layer < 2; layer ++ ) {
    float nearBand = float( layer );
    float distanceM = mix( 12000.0, 9000.0, nearBand );
    float roof = skylineBridgeRoof( azimuth + nearBand * 0.73,
      mix( 139.0, 83.0, nearBand ), uSkylineSeed + 311.0 + nearBand * 197.0, 1.0 - nearBand );
    float slope = ( roof - uSkylineAltitude ) / distanceM;
    float top = slope / sqrt( 1.0 + slope * slope );
    float edge = max( fwidth( h ) * 1.5, 0.0015 );
    float coverage = 1.0 - smoothstep( top - edge, top + edge, h );
    float grade = smoothstep( 40.0, 1940.0, uSkylineAltitude );
    vec3 silhouette = mix( uDepths, uHorizon, mix( 0.74, 0.52, nearBand ) * mix( 0.78, 1.0, grade ) );
    silhouette *= mix( vec3( 1.0 ), uSkyFogRegionTint, ${skyriverGlslFloat(SKYRIVER_FOG_REGION_TINT_WEIGHT)} * uSkyFogMurkAllowed );
    // Wide fades hide the base of each layer in the existing depth haze.
    float base = smoothstep( -0.48, -0.08, h );
    color = mix( color, silhouette, coverage * base * mix( 0.68, 0.78, nearBand ) );
  }

  // T5e: the district air tints the whole sky, the far silhouettes included, at the air's luminance.
  color = skyriverAirTinted( color, uSkyFogAirTint, uSkyFogAirWeight );
  gl_FragColor = vec4( max( color, vec3( 0.0 ) ), 1.0 );

  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <dithering_fragment>
}
`;

// --- rain streaks ---------------------------------------------------------------------------------

const RAIN_VERTEX = /* glsl */ `
attribute vec3 aRainOrigin;
uniform float uRainTime;
uniform vec3 uRainCamera;
uniform float uAspect;
varying vec2 vRainUv;
varying float vRainOpacity;
void main() {
  vRainUv = uv;
  vec3 velocity = vec3( 6.0, -55.0, 0.0 );
  // Camera translation selects the visible periodic volume. Rotation cannot move a drop.
  vec3 offset = mod( aRainOrigin + velocity * uRainTime - uRainCamera + ${(RAIN_FIELD_M * 0.5).toFixed(1)}, ${RAIN_FIELD_M.toFixed(1)} ) - ${(RAIN_FIELD_M * 0.5).toFixed(1)};
  vec3 world = uRainCamera + offset;
  vec4 head = projectionMatrix * viewMatrix * vec4( world, 1.0 );
  vec4 tail = projectionMatrix * viewMatrix * vec4( world - velocity * 0.07, 1.0 );
  vRainOpacity = ( 1.0 - smoothstep( ${((RAIN_FIELD_M * 0.35) ** 2).toFixed(2)}, ${((RAIN_FIELD_M * 0.5) ** 2).toFixed(2)}, dot( offset, offset ) ) )
    * smoothstep( 2.0, 8.0, min( head.w, tail.w ) );
  if ( head.w <= 1.0 || tail.w <= 1.0 ) {
    vRainOpacity = 0.0;
    gl_Position = vec4( 2.0, 2.0, 2.0, 1.0 );
    return;
  }
  vec2 delta = ( head.xy / head.w - tail.xy / tail.w ) * vec2( uAspect, 1.0 );
  vec2 side = vec2( -delta.y, delta.x ) / max( length( delta ), 0.00001 );
  vec4 clip = mix( head, tail, uv.y );
  clip.xy += side / vec2( uAspect, 1.0 ) * position.x * 0.003 * clip.w;
  gl_Position = clip;
}
`;

const RAIN_FRAGMENT = /* glsl */ `
uniform float uIntensity;
uniform vec3 uColor;
uniform float uRainOn;
varying vec2 vRainUv;
varying float vRainOpacity;
${SKYRIVER_OUTPUT_PARS_GLSL}
void main() {
  float across = 1.0 - smoothstep( 0.05, 0.5, abs( vRainUv.x - 0.5 ) );
  float tail = 1.0 - smoothstep( 0.0, 1.0, vRainUv.y );
  vec3 color = uColor * ( across * tail * vRainOpacity * uIntensity * uRainOn );
  gl_FragColor = vec4( color, 1.0 );
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

function createRainGeometry(): THREE.InstancedBufferGeometry {
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute([
    -0.5, -0.5, 0, 0.5, -0.5, 0, -0.5, 0.5, 0, 0.5, 0.5, 0,
  ], 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 1, 1], 2));
  geometry.setIndex([0, 1, 2, 2, 1, 3]);
  const origins = new Float32Array(RAIN_DROP_COUNT * 3);
  for (let i = 0; i < origins.length; i += 1) origins[i] = hash1(i * 7.137 + 19.73) * RAIN_FIELD_M;
  geometry.setAttribute('aRainOrigin', new THREE.InstancedBufferAttribute(origins, 3));
  geometry.instanceCount = RAIN_DROP_COUNT;
  return geometry;
}

// --- god-ray placement ----------------------------------------------------------------------------

export interface SkyriverGodRayAnchor {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  /** Lateral sign of the canyon wall the gap belongs to. */
  readonly side: -1 | 1;
}

/**
 * Finds the vertical seams in the near wall of each side: the midpoints between neighbouring towers
 * in the column closest to the corridor. Those are the gaps light can actually fall through.
 *
 * Pure and GL-free, so a node check can count them. Derived from the committed layout only — no
 * fresh randomness, so every peer sees the same shafts.
 */
export function deriveGodRayAnchors(layout: SkyriverCityLayout): readonly SkyriverGodRayAnchor[] {
  const anchors: SkyriverGodRayAnchor[] = [];

  for (const side of [-1, 1] as const) {
    const wall = layout.towers
      .filter((tower) => Math.sign(tower.x) === side)
      .sort((a, b) => Math.abs(a.x) - Math.abs(b.x) || a.z - b.z);
    if (wall.length === 0) continue;

    // Inner column only: a seam behind another tower is not a gap the player can see through.
    const innerX = Math.abs(wall[0].x);
    const inner = wall
      .filter((tower) => Math.abs(tower.x) < innerX + layout.cell * 0.5)
      .sort((a, b) => a.z - b.z);

    // Every other seam, so the shafts stay sparse rather than becoming a picket fence.
    for (let i = 0; i + 1 < inner.length; i += 2) {
      const a = inner[i];
      const b = inner[i + 1];
      anchors.push({
        x: side * (Math.abs(a.x) - a.width * 0.5),
        y: Math.min(a.height, b.height),
        z: (a.z + b.z) * 0.5,
        side,
      });
    }
  }

  // Spread evenly around the whole loop rather than taking the first few seams.
  const stride = Math.max(1, Math.floor(anchors.length / SKYRIVER_ATMOSPHERE.godRayMaxCount));
  return anchors.filter((_, i) => i % stride === 0).slice(0, SKYRIVER_ATMOSPHERE.godRayMaxCount);
}

// --- atmosphere -----------------------------------------------------------------------------------

export interface SkyriverAtmosphereOptions {
  readonly layout: SkyriverCityLayout;
  readonly quality: SkyriverQualitySettings;
  readonly depthFade: SkyriverDepthSnapshot;
  /** The scene's one R22 colour-switch flag. The atmosphere reads it and never writes it. */
  readonly colourSwitch: SkyriverDistrictColourSwitch;
}

export interface SkyriverAtmosphereStats {
  readonly godRays: number;
  readonly searchlights: number;
  readonly rainStreaks: boolean;
  readonly meshes: number;
  readonly drawCalls: number;
  readonly drawCallBudget: number;
  readonly districtAir: SkyriverDistrictAirStats;
}

/**
 * T5e: the district air the atmosphere last wrote. `target` is what `districtAirAt` gave at the
 * camera. `eased` is the district air after the ease. `bound` is the air the shared uniforms carry:
 * the eased district air mixed with the avenue air by the eased `urbanWeight`.
 */
export interface SkyriverDistrictAirStats {
  readonly colourOn: boolean;
  readonly camera: readonly [number, number];
  readonly snaps: number;
  readonly snapDistanceM: number;
  readonly easeTimeS: number;
  readonly target: DistrictAirSample;
  readonly eased: DistrictAirSample;
  readonly bound: {
    readonly fogTintRgb: DistrictAirTint;
    readonly fogDeckGain: number;
    readonly smogScale: number;
    readonly urbanWeight: number;
    /** The value written to `uSkyFogDeckGain`: SKYRIVER_FOG_DECK_GAIN x bound.fogDeckGain. */
    readonly deckUniform: number;
  };
}

/** The avenue air: today's values. (1, 1, 1) tint, deck and smog multipliers 1, no urban weight. */
const AVENUE_AIR_SAMPLE: DistrictAirSample = Object.freeze({
  fogTintRgb: Object.freeze([1, 1, 1]) as DistrictAirTint,
  fogDeckGain: 1,
  smogScale: 1,
  smogDeckY: 0,
  urbanWeight: 0,
});
/** Below this distance a settled ease snaps to its target, so the avenue air is exact again. */
const AIR_SETTLE_EPSILON = 1e-7;

/** The actual bound haze tint and its refresh history, in both colour-switch states. */
export interface SkyriverDistrictHazeEvidence {
  readonly api: string;
  readonly basis: 'world-xz';
  readonly spatialSampleCount: number;
  readonly worldPosition: readonly [number, number];
  readonly districtAllowed: boolean;
  readonly boundTint: readonly [number, number, number];
  readonly tintSaturation: number;
  readonly shaderWeight: number;
  readonly effectiveSaturation: number;
  /**
   * The per-channel factor the fog colour is actually multiplied by, min and max over the three
   * channels: `1 + shaderWeight * (boundTint - 1)` with the murk on, and exactly 1 with it off.
   * Y(fogColor x factor) lies between these two numbers for every fog colour, which is the honest
   * bound on what the tint does to the haze brightness.
   */
  readonly channelFactorRange: readonly [number, number];
  /** max(|factor - 1|) over the three channels: how far from neutral the multiplication goes. */
  readonly maxChannelDeviation: number;
  readonly murkAllowed: boolean;
  readonly blendWidthM: number;
  readonly tickRate: number;
  readonly refreshHz: number | null;
  readonly bucket: number;
  readonly lastTick: number;
  readonly routeV: number;
  readonly districtId: number;
  readonly neighbourId: number;
  readonly neighbourWeight: number;
  readonly boundaryDistanceM: number;
  readonly legacyRegion: number;
  /**
   * The held tint record the R23 marcher reads, copied out of the live record.
   *
   * `boundTint` above is read back from the fog uniform; this is the record the volume pass's
   * district profile is built from. The two must agree on every frame, which is exactly what makes
   * the marcher's air the held R22 haze and not a second per-frame sample.
   */
  readonly held: {
    readonly districtAllowed: boolean;
    readonly districtId: number;
    readonly tintLinear: readonly [number, number, number];
    readonly tick: number;
    readonly bucket: number;
    readonly version: number;
  };
  readonly updates: readonly {
    readonly reason: string;
    readonly tick: number;
    readonly bucket: number;
    readonly routeV: number;
    readonly districtId: number;
    readonly neighbourId: number;
    readonly neighbourWeight: number;
    readonly boundaryDistanceM: number;
    readonly tint: readonly [number, number, number];
    readonly atMs: number;
  }[];
  readonly resets: readonly { readonly reason: string; readonly tick: number; readonly atMs: number }[];
  readonly limits: readonly string[];
}

/**
 * Sky, haze, and the volumetric light passes.
 *
 * `fog` is exposed so the scene can hand it to `THREE.Scene.fog`: the depths colour and density live
 * there and three refreshes them into every fogged material, which is what lets T4's built-in
 * materials share this implementation without importing anything.
 */
export class SkyriverAtmosphere {
  readonly group = new THREE.Group();
  readonly fog: THREE.FogExp2;

  private readonly skyMaterial: THREE.ShaderMaterial;
  /**
   * R23 declares a typed stage role per drawn mesh, so the three meshes this module owns are
   * readable. The sky is opaque-stage (depth test and write off, `fog = false`, renderOrder -1000);
   * the beam batch and the rain overlay are transparent. Their materials and flags are unchanged.
   */
  readonly skyMesh: THREE.Mesh;
  private readonly beams: BeamField;
  readonly fixtures: SkyriverLightFixtures;
  private readonly rainMaterial: THREE.ShaderMaterial;
  /** World rain ribbons. The near precipitation layer draws after the city. */
  readonly rainMesh: THREE.Mesh;

  private quality: SkyriverQualitySettings;
  private readonly anchors: readonly SkyriverGodRayAnchor[];

  private readonly rainScratch = new THREE.Vector3();
  private skylineYaw = 0;
  private skylineLastYaw: number | null = null;

  /** Preallocated scratch. The update path must not allocate (plan R7 CPU budget). */
  private readonly scratchStart = new THREE.Vector3();
  private readonly scratchAxis = new THREE.Vector3();
  private readonly scratchColor = new THREE.Color();
  private readonly searchlightOrigins: readonly THREE.Vector3[];
  private readonly searchlightLook = { ...SEARCHLIGHT_LOOK };
  private readonly searchlightView: SkyriverBeamView = {
    searchlightCount: SKYRIVER_ATMOSPHERE.searchlightCount,
    read: (slot, out) => this.beams.readRecord(slot, out),
    setSearchlightQuadEnergy: energy => { this.beams.material.uniforms.uSearchlightQuadEnergy.value = energy; },
  };
  private readonly fogRegionTint = new THREE.Color(1, 1, 1);
  private fogTintRegion = Number.NaN;
  private fogTintElapsed = 0;

  /** T5e: the district air. Seeded from the layout, eased per update, written to the fog uniforms. */
  private readonly airSeed: number;
  private airPrimed = false;
  private airCameraX = Number.NaN;
  private airCameraZ = Number.NaN;
  private airSnaps = 0;
  private airTarget: DistrictAirSample = AVENUE_AIR_SAMPLE;
  private airR = 1;
  private airG = 1;
  private airB = 1;
  private airDeck = 1;
  private airSmog = 1;
  private airUrban = 0;
  private airDeckY = 0;
  private airBound: DistrictAir & { readonly urbanWeight: number } = { ...AVENUE_AIR_SAMPLE, fogTintRgb: [1, 1, 1], urbanWeight: 0 };

  /** The district palette forms a continuous world-XZ field. Route data serves diagnostics only. */
  private readonly districts: SkyriverDistrictModel;
  /** Each site stores world X, world Z, and its three tint channels. */
  private readonly hazeSites: Float64Array;
  /** R22: the scene's colour flag, held once (see SkyriverDistrictColourSwitch). Read-only here. */
  private readonly colourSwitch: SkyriverDistrictColourSwitch;
  private hazeBucket = Number.NaN;
  private hazeTick = Number.NaN;
  private hazeRouteV = 0;
  private hazeWorldX = 0;
  private hazeWorldZ = 0;
  /**
   * The held tint record every other module reads instead of re-sampling the district map.
   *
   * It is written in exactly two places — `applyDistrictHazeTint` for the district state and the
   * neutral colour-off write below — so the bound uniform and this record cannot disagree.
   */
  private readonly heldTint: SkyriverMutableHeldHazeTint = skyriverHeldHazeTint();
  private readonly hazeUpdates: {
    readonly reason: string;
    readonly tick: number;
    readonly bucket: number;
    readonly routeV: number;
    readonly districtId: number;
    readonly neighbourId: number;
    readonly neighbourWeight: number;
    readonly boundaryDistanceM: number;
    readonly tint: readonly [number, number, number];
    readonly atMs: number;
  }[] = [];
  private readonly hazeResets: {
    readonly reason: string;
    readonly tick: number;
    readonly atMs: number;
  }[] = [];

  constructor({ layout, quality, depthFade, colourSwitch }: SkyriverAtmosphereOptions) {
    installSkyriverFogChunks();
    this.quality = quality;
    this.group.name = 'skyriver.atmosphere';
    this.anchors = deriveGodRayAnchors(layout);
    this.districts = deriveSkyriverDistrictModel(layout.seed);
    this.hazeSites = skyriverBuildWorldHazeSites(this.districts);
    this.colourSwitch = colourSwitch;
    this.airSeed = layout.seed;
    // The first update writes the tint for whichever state the switch starts in, so only a change
    // needs applying here.
    colourSwitch.onChange((allowed) => this.applyDistrictColour(allowed));

    this.fog = new THREE.FogExp2(COLOR_FOG_LOW, SKYRIVER_ATMOSPHERE.fogDensityLow);

    // Skydome. Recentred on the camera every frame, so its radius is a fixed distance from the eye
    // and it can never reach the far plane however far the shuttle flies.
    const skyGeometry = new THREE.SphereGeometry(SKYRIVER_ATMOSPHERE.skydomeRadius, 32, 16);
    this.skyMaterial = new THREE.ShaderMaterial({
      name: 'skyriver.sky',
      vertexShader: SKY_VERTEX,
      fragmentShader: SKY_FRAGMENT,
      uniforms: {
        uZenith: { value: new THREE.Color(COLOR_SKY_ZENITH) },
        uHorizon: { value: new THREE.Color(COLOR_SKY_HORIZON) },
        uDepths: { value: new THREE.Color(COLOR_SKY_DEPTHS) },
        uNeon: { value: new THREE.Color(COLOR_SKY_NEON) },
        uDusk: { value: new THREE.Color(COLOR_SKY_DUSK) },
        uForward: { value: new THREE.Vector2(0, 1) },
        uSkylineSeed: { value: layout.seed % 997 },
        uSkylineYaw: { value: 0 },
        uSkylineAltitude: { value: 0 },
        uSkyFogRegionTint: fogExtraUniforms.uSkyFogRegionTint,
        uSkyFogMurkAllowed: fogExtraUniforms.uSkyFogMurkAllowed,
        uSkyFogAirTint: fogExtraUniforms.uSkyFogAirTint,
        uSkyFogAirWeight: fogExtraUniforms.uSkyFogAirWeight,
        uTime: { value: 0 },
      },
      side: THREE.BackSide,
      depthTest: false,
      depthWrite: false,
      dithering: true,
      // The sky is the haze, so it must not be fogged on top of itself.
      fog: false,
    });
    this.skyMesh = new THREE.Mesh(skyGeometry, this.skyMaterial);
    this.skyMesh.name = 'skyriver.sky';
    this.skyMesh.frustumCulled = false;
    this.skyMesh.renderOrder = -1000;
    // R23 draw role. Opaque-stage sky: depth test and write off, fog false, renderOrder -1000. Its clear depth is what caps the volume range toward the sky.
    skyriverDeclareStageRole(this.skyMesh, 'opaque');
    this.group.add(this.skyMesh);

    // R18: searchlights and god rays share one beam field (one draw call; the call went to the GPU
    // impostor traffic). Searchlights fill slots [0, S), god rays [S, S + G), so the tiers without
    // god rays just draw the first S instances.
    this.beams = new BeamField({
      name: 'skyriver.beams',
      capacity: SKYRIVER_ATMOSPHERE.searchlightCount + SKYRIVER_ATMOSPHERE.godRayMaxCount,
      depthFade,
    });
    // R23 draw role: transparent additive, depth test on, depthWrite off.
    skyriverDeclareStageRole(this.beams.mesh, 'transparent');
    this.group.add(this.beams.mesh);
    this.fixtures = new SkyriverLightFixtures(layout);
    this.group.add(this.fixtures.mesh);
    this.searchlightOrigins = this.fixtures.anchors.map(anchor => anchor.lens);
    this.writeGodRays();
    this.writeSearchlights(0);

    const rainGeometry = createRainGeometry();
    this.rainMaterial = new THREE.ShaderMaterial({
      name: 'skyriver.rain',
      vertexShader: RAIN_VERTEX,
      fragmentShader: RAIN_FRAGMENT,
      uniforms: {
        uRainTime: { value: 0 },
        uRainCamera: { value: new THREE.Vector3() },
        uAspect: { value: 1 },
        // T7-5: rain at half strength — it was lifting the blacks.
        uIntensity: { value: 0.05 },
        uColor: { value: new THREE.Color(COLOR_RAIN) },
        uRainOn: { value: 1 },
        uBoost: { value: 0 },
      },
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthTest: false,
      depthWrite: false,
      fog: false,
    });
    this.rainMesh = new THREE.Mesh(rainGeometry, this.rainMaterial);
    this.rainMesh.name = 'skyriver.rain';
    this.rainMesh.frustumCulled = false;
    this.rainMesh.renderOrder = 1000;
    // World rain draws last with depth and fog disabled.
    skyriverDeclareStageRole(this.rainMesh, 'transparent');
    this.group.add(this.rainMesh);

    this.setQuality(quality);
  }

  setQuality(quality: SkyriverQualitySettings): void {
    this.quality = quality;
    this.updateBeamCount();
    this.rainMaterial.uniforms.uRainOn.value = quality.rainStreaks ? 1 : 0;
    this.updateScreenPass();
  }

  setMurkAllowed(allowed: boolean): void {
    setSkyriverFogMurkAllowed(allowed);
  }

  /** The one drawn beam batch: god rays and searchlights. Role: transparent, additive. */
  get beamMesh(): THREE.Mesh {
    return this.beams.mesh;
  }

  /**
   * The read-only searchlight view R23 reads its cone sources from.
   *
   * It reads the same instance attributes the shafts are drawn from, every frame, so a selected
   * searchlight's axis is never a frozen copy. Slots 0..4 are the searchlights; `searchlightCount`
   * is the actual number of origins this layout produced.
   */
  beamView(): SkyriverBeamView {
    return this.searchlightView;
  }

  /** The widened-haze state actually bound in the shared fog uniforms. */
  murkAllowed(): boolean {
    return (fogExtraUniforms.uSkyFogMurkAllowed!.value as number) > 0.5;
  }

  /** Searchlights always; god rays only on the tiers that have them (they sit after the lights). */
  private updateBeamCount(): void {
    this.beams.setCount(this.searchlightOrigins.length + (this.quality.godRays ? this.anchors.length : 0));
  }

  /** The rain / speed-line screen pass draws when either is live. */
  private updateScreenPass(): void {
    this.rainMesh.visible = this.quality.rainStreaks || this.rainMaterial.uniforms.uBoost.value > 0.02;
  }

  resize(width: number, height: number): void {
    this.rainMaterial.uniforms.uAspect.value = height > 0 ? width / height : 1;
  }

  update(frame: SkyriverFrame): void {
    const { time, camera } = frame;
    this.hazeRouteV = frame.routeV;
    this.hazeWorldX = camera.position.x;
    this.hazeWorldZ = camera.position.z;
    // ARCH-4: the tick is current on both paths, so a 'switch' update entry, its bucket and the
    // reset log can never record a tick from before a stretch with the districts off.
    const previousTick = this.hazeTick;
    this.hazeTick = frame.tick;
    if (this.colourSwitch.allowed) {
      this.updateDistrictHazeTint(frame, previousTick);
    } else {
      this.updateFogRegionTint(frame.dt, camera.position.z);
      this.writeNeutralHeldTint();
    }
    this.updateDistrictAir(camera.position.x, camera.position.z, frame.dt);

    // One copy, no allocation: the dome is a unit sphere riding the camera.
    this.skyMesh.position.copy(camera.position);
    this.skyMaterial.uniforms.uTime.value = time;
    // The dusk band leans toward the camera's horizontal view direction.
    camera.getWorldDirection(this.rainScratch);
    const fx = this.rainScratch.x;
    const fz = this.rainScratch.z;
    const fl = Math.hypot(fx, fz);
    if (fl > 1e-4) {
      (this.skyMaterial.uniforms.uForward.value as THREE.Vector2).set(fx / fl, fz / fl);
      const yaw = Math.atan2(fz, fx);
      if (this.skylineLastYaw !== null) {
        const delta = yaw - this.skylineLastYaw;
        this.skylineYaw += Math.atan2(Math.sin(delta), Math.cos(delta));
      }
      this.skylineLastYaw = yaw;
    }
    this.skyMaterial.uniforms.uSkylineYaw.value = this.skylineYaw * 0.012 + time * 0.00018;
    this.skyMaterial.uniforms.uSkylineAltitude.value = camera.position.y;

    this.beams.setTime(time);
    this.writeSearchlights(time);

    if (this.quality.rainStreaks) this.updateRain(frame);
  }

  private updateFogRegionTint(dt: number, worldZ: number): void {
    const region = Math.floor(worldZ / 5000);
    if (!Number.isFinite(this.fogTintRegion)) {
      this.applyFogRegionTint(region);
      return;
    }
    this.fogTintElapsed += dt;
    if (this.fogTintElapsed < 1) return;
    this.fogTintElapsed = 0;
    if (region === this.fogTintRegion) return;
    this.applyFogRegionTint(region);
  }

  /**
   * R22 colour A/B, haze side. Synchronous: it discards the refresh bucket and writes the shared
   * tint for the state requested, so the next `scene.update` at the same tick and the same alpha
   * draws with the new haze instead of waiting for a timer the frozen frame never advances.
   *
   * Registered on the scene's `SkyriverDistrictColourSwitch`: the atmosphere never decides the
   * state, so the haze and the city can never be in two different colour states.
   */
  private applyDistrictColour(allowed: boolean): void {
    this.resetDistrictHazeTint(allowed ? 'district-haze-on' : 'district-haze-off');
    if (allowed) {
      this.applyDistrictHazeTint(this.hazeRouteV, this.hazeTick, 'switch');
    } else {
      this.applyFogRegionTint(Math.floor(this.hazeWorldZ / 5000));
      this.writeNeutralHeldTint();
    }
  }

  /**
   * The colour-off held record: neutral, no district, no sampled tick.
   *
   * Idempotent, so calling it on every colour-off frame never looks like a tint refresh. The legacy
   * world-Z region tint still goes to the fog uniform on its own 1 s timer; it is not a district
   * tint, so no reader may scatter with it.
   */
  private writeNeutralHeldTint(): void {
    skyriverWriteHeldHazeTint(this.heldTint, false, -1, 1, 1, 1, Number.NaN, Number.NaN);
  }

  /**
   * The held district haze tint: what is bound now, not a fresh sample.
   *
   * Returns the live record, which is mutated in place on a refresh — the caller must read it, not
   * keep it as a snapshot. `version` is the change counter a caller keys its own cache off.
   */
  heldHazeTint(): SkyriverHeldHazeTint {
    return this.heldTint;
  }

  /** Drops the refresh bucket. Called on a colour switch, a time reversal and a scene reset. */
  resetDistrictHazeTint(reason: string): void {
    this.hazeBucket = Number.NaN;
    this.fogTintRegion = Number.NaN;
    this.fogTintElapsed = 0;
    this.hazeResets.push({
      reason,
      tick: Number.isFinite(this.hazeTick) ? this.hazeTick : -1,
      atMs: typeof performance === 'undefined' ? 0 : performance.now(),
    });
    if (this.hazeResets.length > 16) this.hazeResets.shift();
  }

  /** Bind the tint at the presented position. Fog and volume read the same record. */
  private updateDistrictHazeTint(frame: SkyriverFrame, previousTick: number): void {
    const reversed = frame.tick < previousTick;
    if (reversed) this.resetDistrictHazeTint('time-reversal');
    this.applyDistrictHazeTint(frame.routeV, frame.tick, reversed ? 'time-reversal' : 'position');
  }

  /** Positive spatial weights keep the tint continuous across route projection changes. */
  private writeWorldHazeTint(): void {
    const radius = SKYRIVER_DISTRICT_HAZE_BLEND_M * 0.5;
    const radiusSquared = radius * radius;
    let totalWeight = 0;
    let red = 0;
    let green = 0;
    let blue = 0;
    for (let offset = 0; offset < this.hazeSites.length; offset += 5) {
      const dx = this.hazeWorldX - this.hazeSites[offset]!;
      const dz = this.hazeWorldZ - this.hazeSites[offset + 1]!;
      const ratio = radiusSquared / (radiusSquared + dx * dx + dz * dz);
      const weight = ratio * ratio;
      totalWeight += weight;
      red += weight * this.hazeSites[offset + 2]!;
      green += weight * this.hazeSites[offset + 3]!;
      blue += weight * this.hazeSites[offset + 4]!;
    }
    this.fogRegionTint.setRGB(red / totalWeight, green / totalWeight, blue / totalWeight);
  }

  private applyDistrictHazeTint(routeV: number, tick: number, reason: string): void {
    const bucket = Number.isFinite(tick) ? Math.floor(tick / SKYRIVER_TICK_RATE) : Number.NaN;
    this.hazeBucket = bucket;
    const blend = skyriverDistrictHazeMixAt(this.districts, routeV);
    this.writeWorldHazeTint();
    const { r, g, b } = this.fogRegionTint;
    setSkyriverFogRegionTint(this.fogRegionTint);
    // The same three numbers that just went to the uniform, so a reader of the held record and the
    // fog shader can never scatter in two different districts' air.
    skyriverWriteHeldHazeTint(
      this.heldTint, true, blend.districtId, r, g, b, tick, bucket,
    );
    this.hazeUpdates.push({
      reason,
      tick: Number.isFinite(tick) ? tick : -1,
      bucket,
      routeV,
      districtId: blend.districtId,
      neighbourId: blend.neighbourId,
      neighbourWeight: blend.neighbourWeight,
      boundaryDistanceM: blend.boundaryDistanceM,
      tint: [r, g, b],
      atMs: typeof performance === 'undefined' ? 0 : performance.now(),
    });
    if (this.hazeUpdates.length > 16) this.hazeUpdates.shift();
  }

  /** The actual bound tint, its refresh bucket, its update log and its reset log, in both states. */
  hazeEvidence(): SkyriverDistrictHazeEvidence {
    const bound = fogExtraUniforms.uSkyFogRegionTint!.value as THREE.Color;
    const murkAllowed = (fogExtraUniforms.uSkyFogMurkAllowed!.value as number) > 0.5;
    const latest = this.hazeUpdates[this.hazeUpdates.length - 1];
    // What the shader actually multiplies the fog colour by, read from the bound tint and the one
    // shader weight — not from the tint alone, and not from a hand-copied number.
    const weight = murkAllowed ? SKYRIVER_FOG_REGION_TINT_WEIGHT : 0;
    const factors = [bound.r, bound.g, bound.b].map((channel) => 1 + weight * (channel - 1));
    return {
      api: 'setSkyriverFogRegionTint (world-XZ tint shared by fog and volume)',
      basis: 'world-xz',
      spatialSampleCount: this.hazeSites.length / 5,
      worldPosition: [this.hazeWorldX, this.hazeWorldZ],
      districtAllowed: this.colourSwitch.allowed,
      boundTint: [bound.r, bound.g, bound.b],
      tintSaturation: SKYRIVER_DISTRICT_SATURATION.haze,
      shaderWeight: SKYRIVER_FOG_REGION_TINT_WEIGHT,
      effectiveSaturation: SKYRIVER_FOG_REGION_TINT_WEIGHT * SKYRIVER_DISTRICT_SATURATION.haze,
      channelFactorRange: [Math.min(...factors), Math.max(...factors)],
      maxChannelDeviation: Math.max(...factors.map((factor) => Math.abs(factor - 1))),
      murkAllowed,
      blendWidthM: SKYRIVER_DISTRICT_HAZE_BLEND_M,
      tickRate: SKYRIVER_TICK_RATE,
      refreshHz: null,
      bucket: this.hazeBucket,
      lastTick: this.hazeTick,
      routeV: this.hazeRouteV,
      districtId: latest?.districtId ?? -1,
      neighbourId: latest?.neighbourId ?? -1,
      neighbourWeight: latest?.neighbourWeight ?? 0,
      boundaryDistanceM: latest?.boundaryDistanceM ?? -1,
      legacyRegion: this.fogTintRegion,
      held: {
        districtAllowed: this.heldTint.districtAllowed,
        districtId: this.heldTint.districtId,
        tintLinear: [this.heldTint.tintLinear[0], this.heldTint.tintLinear[1], this.heldTint.tintLinear[2]],
        tick: this.heldTint.tick,
        bucket: this.heldTint.bucket,
        version: this.heldTint.version,
      },
      updates: [...this.hazeUpdates],
      resets: [...this.hazeResets],
      limits: Object.freeze([
        'The R20 fog shader applies this tint as color * mix(vec3(1), uSkyFogRegionTint, SKYRIVER_FOG_REGION_TINT_WEIGHT * uSkyFogMurkAllowed), and shaderWeight here is that same constant. With ?murk=0 the tint is off, which is the existing R20 contract, not an R22 change.',
        'The tint is a per-channel multiplication of the finished fog colour, not a replacement of it, and not a luminance-preserving recolour. Y(tint) is 1, but that does NOT make Y(fogColor x tint) equal Y(fogColor): the two are equal only where the fog colour is neutral, and the skyriver fog colour is not. The honest statement is the bound: Y(fogColor x factor) / Y(fogColor) lies inside channelFactorRange for every fog colour, so maxChannelDeviation is the most the haze brightness can move at the worst district hue. Density and the height colour terms are untouched, and the tint is applied after them.',
        'The colour-off path writes the R20 world-Z region tint for the current camera region at once instead of waiting out its 1 s timer. The value is the same function of the region, so the only difference from a pre-R22 build is refresh latency, not the tint itself.',
      ]),
    };
  }

  private applyFogRegionTint(region: number): void {
    this.fogTintRegion = region;
    const seed = region * 17.17 + 3.71;
    this.fogRegionTint.setRGB(
      1 + (hash1(seed) - 0.5) * 0.02,
      1 + (hash1(seed + 11.3) - 0.5) * 0.02,
      1 + (hash1(seed + 29.7) - 0.5) * 0.02,
    );
    setSkyriverFogRegionTint(this.fogRegionTint);
  }

  /** Drop positions depend on the presented time and world camera position only. */
  private updateRain(frame: SkyriverFrame): void {
    const u = this.rainMaterial.uniforms;
    u.uRainTime.value = frame.time;
    (u.uRainCamera.value as THREE.Vector3).copy(frame.camera.position);
  }

  /** T7-2: boost drama level 0..1 (flightPresentation boostVisual). Pure per frame; no state. */
  setBoost(level: number): void {
    this.rainMaterial.uniforms.uBoost.value = level;
    this.updateScreenPass();
  }

  stats(): SkyriverAtmosphereStats {
    // Sky, fixtures, the shared beam field, and optional rain.
    const drawCalls = 2
      + 1
      + (this.quality.rainStreaks ? 1 : 0);
    return {
      godRays: this.quality.godRays ? this.anchors.length : 0,
      searchlights: this.searchlightOrigins.length,
      rainStreaks: this.quality.rainStreaks,
      meshes: 4,
      drawCalls,
      drawCallBudget: SKYRIVER_ATMOSPHERE_DRAW_CALL_BUDGET,
      districtAir: this.districtAirStats(),
    };
  }

  /**
   * T5e: the district air the uniforms carry, for the smog. The smog batch is owned by the scene, so
   * the scene reads this once per update and writes it to the smog strength.
   */
  airSmogScale(): number {
    return this.airBound.smogScale;
  }

  /** T5e: the district air the shared fog uniforms carry now, and the target and the ease behind it. */
  districtAirStats(): SkyriverDistrictAirStats {
    const bound = this.airBound;
    return {
      colourOn: this.colourSwitch.allowed,
      camera: [this.airCameraX, this.airCameraZ],
      snaps: this.airSnaps,
      snapDistanceM: SKYRIVER_DISTRICT_AIR_SNAP_M,
      easeTimeS: DISTRICT_AIR_EASE_TIME_S,
      target: this.airTarget,
      eased: {
        fogTintRgb: [this.airR, this.airG, this.airB],
        fogDeckGain: this.airDeck,
        smogScale: this.airSmog,
        smogDeckY: this.airDeckY,
        urbanWeight: this.airUrban,
      },
      bound: {
        fogTintRgb: bound.fogTintRgb,
        fogDeckGain: bound.fogDeckGain,
        smogScale: bound.smogScale,
        urbanWeight: bound.urbanWeight,
        deckUniform: SKYRIVER_FOG_DECK_GAIN * bound.fogDeckGain,
      },
    };
  }

  /**
   * T5e. The renderer's air step, once per update. The target is `districtAirAt` at the camera, or the
   * avenue air while the district colour is off (the R22 A/B). The eased air follows the target with
   * a 1.5 s time constant. A camera jump of more than SKYRIVER_DISTRICT_AIR_SNAP_M snaps instead, so a
   * view change is the same frame at any wall-clock pace. The shared uniforms then get the avenue air
   * mixed with the eased district air by the eased `urbanWeight`.
   */
  private updateDistrictAir(x: number, z: number, dtS: number): void {
    const target = this.colourSwitch.allowed ? districtAirAt(this.airSeed, x, z) : AVENUE_AIR_SAMPLE;
    const movedM = Math.hypot(x - this.airCameraX, z - this.airCameraZ);
    const values = [target.fogTintRgb[0], target.fogTintRgb[1], target.fogTintRgb[2], target.fogDeckGain, target.smogScale, target.urbanWeight, target.smogDeckY];
    if (!this.airPrimed || !(movedM <= SKYRIVER_DISTRICT_AIR_SNAP_M)) {
      if (this.airPrimed) this.airSnaps += 1;
      this.airPrimed = true;
      this.airR = values[0]!;
      this.airG = values[1]!;
      this.airB = values[2]!;
      this.airDeck = values[3]!;
      this.airSmog = values[4]!;
      this.airUrban = values[5]!;
      this.airDeckY = values[6]!;
    } else {
      this.airR = settleAir(easeToward(this.airR, values[0]!, dtS), values[0]!);
      this.airG = settleAir(easeToward(this.airG, values[1]!, dtS), values[1]!);
      this.airB = settleAir(easeToward(this.airB, values[2]!, dtS), values[2]!);
      this.airDeck = settleAir(easeToward(this.airDeck, values[3]!, dtS), values[3]!);
      this.airSmog = settleAir(easeToward(this.airSmog, values[4]!, dtS), values[4]!);
      this.airUrban = settleAir(easeToward(this.airUrban, values[5]!, dtS), values[5]!);
      this.airDeckY = settleAir(easeToward(this.airDeckY, values[6]!, dtS), values[6]!);
    }
    this.airCameraX = x;
    this.airCameraZ = z;
    this.airTarget = target;

    // One sample, one function: the analytic fog and the volume pass read the same uniform values.
    const uniforms = districtAirUniforms({
      fogTintRgb: [this.airR, this.airG, this.airB],
      fogDeckGain: this.airDeck,
      smogScale: this.airSmog,
      smogDeckY: this.airDeckY,
      urbanWeight: this.airUrban,
    });
    this.airBound = {
      fogTintRgb: uniforms.fogChromaRgb,
      fogDeckGain: uniforms.deckScale,
      smogScale: uniforms.smogScale,
      smogDeckY: uniforms.smogDeckY,
      urbanWeight: this.airUrban,
    };
    const tint = uniforms.fogChromaRgb;
    (fogExtraUniforms.uSkyFogAirTint!.value as THREE.Color).setRGB(tint[0], tint[1], tint[2]);
    fogExtraUniforms.uSkyFogAirWeight!.value = uniforms.fogWeight;
    fogExtraUniforms.uSkyFogDeckGain!.value = uniforms.analyticDeckGain;
    fogExtraUniforms.uSkyFogDeckScale!.value = uniforms.deckScale;
    fogExtraUniforms.uSkyFogSmogScale!.value = uniforms.smogScale;
    fogExtraUniforms.uSkyFogSmogDeckY!.value = uniforms.smogDeckY;
  }

  dispose(): void {
    this.skyMesh.geometry.dispose();
    this.skyMaterial.dispose();
    this.beams.dispose();
    this.fixtures.dispose();
    this.rainMesh.geometry.dispose();
    this.rainMaterial.dispose();
  }

  // --- internals ----------------------------------------------------------------------------------

  /** Shafts fall from above the wall into the canyon, angled inwards over the corridor. */
  private writeGodRays(): void {
    for (let i = 0; i < this.anchors.length; i += 1) {
      const anchor = this.anchors[i];
      // Hash the index rather than drawing fresh randomness: placement must stay seed-derived.
      const jitter = hash1(i * 7.13 + 0.37);
      const length = 1500 + jitter * 420;

      warpCanyon(anchor.x, anchor.z, atmosphereWarp);
      this.scratchStart.set(atmosphereWarp.x, anchor.y + 240, atmosphereWarp.z);
      warpDirection(-anchor.side * (0.16 + jitter * 0.2), (jitter - 0.5) * 0.22, atmosphereWarp.heading, atmosphereDir);
      this.scratchAxis.set(atmosphereDir.x, -1, atmosphereDir.z).normalize();
      // Cool rain-lit white, drifting a little toward the cyan end of the neon.
      this.scratchColor.setRGB(0.52 + jitter * 0.1, 0.63 + jitter * 0.08, 0.78);

      this.beams.write(
        SKYRIVER_ATMOSPHERE.searchlightCount + i,
        this.scratchStart,
        this.scratchAxis,
        length,
        34 + jitter * 20,
        88 + jitter * 48,
        this.scratchColor,
        jitter,
        GOD_RAY_LOOK,
        0,
      );
    }
    this.beams.commit();
  }

  /** Slow yaw plus a shallow pitch wobble. Cosmetic per-frame motion, float math, no allocation. */
  private writeSearchlights(time: number): void {
    const period = SKYRIVER_ATMOSPHERE.searchlightPeriodS;
    this.searchlightLook.intensity = this.fixtures.power.value * SKYRIVER_FIXTURE_BEAM_RATIO;

    for (let i = 0; i < this.searchlightOrigins.length; i += 1) {
      const origin = this.searchlightOrigins[i];
      const seed = hash1(i * 3.77 + 1.19);
      const phase = (time / (period * (0.8 + seed * 0.5))) + seed * 6.2831853;
      const yaw = Math.sin(phase) * 0.9;
      const pitch = -0.75 - 0.35 * (0.5 + 0.5 * Math.sin(phase * 0.61 + seed * 4.0));

      const cosPitch = Math.cos(pitch);
      // Use the mount frame for the horizontal aim.
      const anchor = this.fixtures.anchors[i]!;
      warpDirection(Math.cos(yaw) * cosPitch * -anchor.side, Math.sin(yaw) * cosPitch, anchor.heading, atmosphereDir);
      this.scratchAxis.set(atmosphereDir.x, Math.sin(pitch), atmosphereDir.z).normalize();
      this.scratchStart.copy(origin);
      this.scratchColor.setRGB(0.62 + seed * 0.2, 0.68, 0.74 - seed * 0.22);

      this.beams.write(
        i,
        this.scratchStart,
        this.scratchAxis,
        2600 + seed * 500,
        10 + seed * 6,
        150 + seed * 80,
        this.scratchColor,
        seed,
        this.searchlightLook,
        1,
      );
    }
    // Set all attributes at time zero. Later frames update aim and power.
    if (time === 0) this.beams.commit();
    else this.beams.commitAxes();
    this.fixtures.update(this.beamView());
  }
}

/** Snaps a settled ease onto its target, so a value that has arrived stays exactly on it. */
function settleAir(eased: number, target: number): number {
  return Math.abs(eased - target) < AIR_SETTLE_EPSILON ? target : eased;
}

/** Deterministic scalar hash, the CPU twin of `skyHash11`. Keeps placement off Math.random. */
function hash1(n: number): number {
  const s = Math.sin(n * 127.1) * 43758.5453123;
  return s - Math.floor(s);
}
