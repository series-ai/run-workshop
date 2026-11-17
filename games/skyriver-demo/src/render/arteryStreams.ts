/**
 * @file arteryStreams.ts — far-field flier streams: one vehicle per sprite along the district arteries.
 *
 * Two draws, one instance buffer. The stream mesh draws the lights with additive blending. Its child hull
 * mesh draws the dark bodies of the near vehicles with normal blending (T15c). Both use the same geometry, so
 * the CPU does no work per car per frame. The vertex shader places each vehicle on its lane, reads the lane
 * height and alpha from one float data texture, and chooses the form of the vehicle from its size on screen.
 *
 * Forms (T15c). One sprite draws one vehicle, in three forms with smooth changes between them:
 *   - far: one light at the centre, with a short trail. The drawn pair would be under 1.5 px.
 *   - middle: two lights side by side across the travel direction, each with a trail.
 *   - near: a body (small flier 4 m, van 7 m, hauler 14 m) with a head pair at the front, a tail pair at the back,
 *     two to four lit cabin windows and a faint glow below. The body is drawn dark by the hull mesh.
 *
 * Colour (T15c). A vehicle that flies toward the camera shows white-warm head lights. A vehicle that flies away
 * shows red tail lights. The share of each colour is a smooth function of the facing. 9.5 % of the cars carry an
 * amber or a cyan beacon that blinks with the sim time.
 *
 * Distance (T15c). A vehicle nearer than 30 m is invisible. It fades in from 30 m to 60 m. The fade keeps the
 * streams away from the player, because the streams have no collision.
 *
 * Presentation only. No simulation module imports this file, and no collision or evasion reads it.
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
  TRAFFIC_STREAK_HEAD_WARM_RGB,
  TRAFFIC_STREAK_HEAD_WHITE_RGB,
} from './trafficAppearance';
import { SKYRIVER_URBAN_DISTRICT_ID_BASE } from './districts';
import { SKYRIVER_RENDER_DISTRICT_STREET_LAMP_RGB } from './windowPalette';

/** T15d. Tail light colour, linear RGB: a saturated red. Replaces the traffic tail colour for the lamps of this layer. */
export const ARTERY_TAIL_RGB: readonly [number, number, number] = Object.freeze([1.0, 0.06, 0.03]);
import { skyriverDeclareStageRole } from './stageRoles';

export const SKYRIVER_ARTERY_STREAMS_MESH_NAME = 'skyriver.city.arteryStreams';
export const SKYRIVER_ARTERY_HULLS_MESH_NAME = 'skyriver.city.arteryStreamHulls';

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
/** T15c. Screen minimum of the core from high above the layer. The camera is above the light by the band below. */
export const ARTERY_HIGH_MIN_PX = 2.2;
/** T15c. Height of the camera above the light where the high minimum starts and ends, metres. */
export const ARTERY_HIGH_ABOVE_M: readonly [number, number] = Object.freeze([300, 700]);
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
/** Cyan beacon colour, for the car seeds below ARTERY_CYAN_SEED_MAX. */
export const ARTERY_STREAM_CYAN_RGB: readonly [number, number, number] = Object.freeze([0.45, 0.95, 1.0]);
/** T15c. Head share band: a head light at facing above the upper value, a tail light below the lower value. */
export const ARTERY_DIR_BAND: readonly [number, number] = Object.freeze([-0.15, 0.15]);
/** T15d. Body on screen, CSS pixels: the hull and the near form fade in between the two values (none below 6 px). */
export const ARTERY_BODY_PX: readonly [number, number] = Object.freeze([6.0, 12.0]);
/** T15c. Pair on screen, CSS pixels: middle form between the two values. The pair is under 1.5 px at far. */
export const ARTERY_PAIR_PX: readonly [number, number] = Object.freeze([1.5, 3.0]);
/** T15c. Lights of a pair sit at this share of the body width from the centre line. */
export const ARTERY_LIGHT_SPREAD = 0.4;
/** T15c. Hull classes by seed: hauler below this share of the seed hash, van below the second share of the rest. */
export const ARTERY_HAULER_SHARE = 0.04;
export const ARTERY_VAN_SHARE = 0.40;
/** T15c. Body sizes by class, metres: length along the travel direction and width across it. */
export const ARTERY_BODY_SMALL_M: readonly [number, number] = Object.freeze([4, 1.8]);
export const ARTERY_BODY_VAN_M: readonly [number, number] = Object.freeze([7, 2.2]);
export const ARTERY_BODY_HAULER_M: readonly [number, number] = Object.freeze([14, 2.6]);
/** T15c. Opacity of the hull, 0 to 1. */
export const ARTERY_HULL_ALPHA = 0.92;

/**
 * Opacity of a hull inside its body shape: the near form weight times the visibility of the vehicle times
 * ARTERY_HULL_ALPHA. The visibility is the product of the lane, artery end, near fade and sprite count weights,
 * the same value that scales the lights. The twin of the hull alpha in ARTERY_FRAGMENT_GLSL.
 */
export function arteryHullOpacity(nearWeight: number, visibility: number): number {
  if (!(nearWeight >= 0 && nearWeight <= 1)) throw new Error(`SKYRIVER_ARTERY_HULL_NEAR:${nearWeight}`);
  if (!(visibility >= 0 && visibility <= 1)) throw new Error(`SKYRIVER_ARTERY_HULL_VISIBILITY:${visibility}`);
  return nearWeight * visibility * ARTERY_HULL_ALPHA;
}
/** T15f. Body height, a share of the body width. The silhouette is the projected box (a zonotope of three segments). */
export const ARTERY_BODY_HEIGHT_RATIO = 0.8;
/** T15f. Rim of light on the top edge of a hull: level of the district lamp colour (linear). */
export const ARTERY_RIM_LEVEL = 0.22;
/** T15f. Lamp colour, linear RGB, of an artery with no district index (a city line). */
export const ARTERY_LAMP_DEFAULT_RGB: readonly [number, number, number] = Object.freeze([1.0, 0.85, 0.6]);
/** T15f. Texel of the first sample. Texels 0 and 1 are the header, texel 2 holds the district lamp colour. */
export const ARTERY_PROFILE_FIRST_SAMPLE_TEXEL = 3;
/**
 * T15d. Edge window of the quad. The fragment multiplies every light term by this window. It is 1 inside 0.75 of
 * the quad half size, falls smoothly, and is 0 from 0.98. So no term has a hard edge at the quad border.
 */
export const ARTERY_EDGE_WINDOW: readonly [number, number] = Object.freeze([0.75, 0.98]);
/** T15d. Level of the glow below a near body, at its centre, before the output transform (linear). */
export const ARTERY_GLOW_LEVEL = 0.03;
/** T15d. Glow sigma as a share of the body width, and the glow centre below the body, metres. */
export const ARTERY_GLOW_SIGMA_RATIO = 0.5;
export const ARTERY_GLOW_OFFSET_M = 1.0;
/** T15c. Beacon blink: rate in cycles per sim second, and the lowest level between blinks. */
export const ARTERY_BEACON_BLINK_HZ = 0.8;
export const ARTERY_BEACON_LOW = 0.2;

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

/** Fractional part, as the shader's fract(). */
function fract01(x: number): number {
  return x - Math.floor(x);
}

/** Trail length in metres for one speed. The TypeScript twin of the shader rule. */
export function arteryTrailLengthM(speedMs: number): number {
  return Math.min(ARTERY_TRAIL_MAX_M, Math.max(ARTERY_TRAIL_MIN_M, speedMs * ARTERY_TRAIL_TIME_S));
}

/**
 * Half width of the core at one distance, metres. The core is at least ARTERY_CORE_WIDTH_M / 2 and at
 * least `minPx` full pixels across. The shader holds the same rule with the minimum of the height (see
 * arteryHighMinPx). The default minimum is ARTERY_CORE_MIN_PX.
 */
export function arteryCoreHalfWidthM(distanceM: number, pixelAngleRad: number, minPx: number = ARTERY_CORE_MIN_PX): number {
  return Math.max(ARTERY_CORE_WIDTH_M / 2, (minPx / 2) * distanceM * pixelAngleRad);
}

/** Core width on screen, CSS pixels, at one distance. At least ARTERY_CORE_MIN_PX. */
export function arteryCoreScreenWidthPx(distanceM: number, pixelAngleRad: number): number {
  const metresPerPx = distanceM * pixelAngleRad;
  return (2 * arteryCoreHalfWidthM(distanceM, pixelAngleRad)) / metresPerPx;
}

/**
 * T15c. The screen minimum of the core for a camera at one height above the light. It rises from
 * ARTERY_CORE_MIN_PX to ARTERY_HIGH_MIN_PX over ARTERY_HIGH_ABOVE_M. The twin of the shader's `highW` rule.
 */
export function arteryHighMinPx(aboveM: number): number {
  const w = smoothstep01(ARTERY_HIGH_ABOVE_M[0], ARTERY_HIGH_ABOVE_M[1], aboveM);
  return ARTERY_CORE_MIN_PX + (ARTERY_HIGH_MIN_PX - ARTERY_CORE_MIN_PX) * w;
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

/** T15c. Near fade, 0 to 1. The twin of ARTERY_NEAR_RULE_GLSL: 0 at 30 m and below, 1 at 60 m and above. */
export function arteryNearFade(distanceM: number): number {
  return smoothstep01(ARTERY_NEAR_FADE_M[0], ARTERY_NEAR_FADE_M[1], distanceM);
}

/**
 * T15d. Edge window at one point. `normX` and `normY` are the offset from the quad centre divided by the quad half
 * size. The window is 1 at 0.75 or less, and 0 at 0.98 or more. The twin of `edgeW` in ARTERY_FRAGMENT_GLSL.
 */
export function arteryEdgeWindow(normX: number, normY: number): number {
  return 1 - smoothstep01(ARTERY_EDGE_WINDOW[0], ARTERY_EDGE_WINDOW[1], Math.max(Math.abs(normX), Math.abs(normY)));
}

/** T15d. Quad of one vehicle in the plane that faces the camera, metres. The twin of the vertex rule for `lo` and `hi`. */
export interface ArteryQuadTwin {
  readonly lo: { readonly x: number; readonly y: number };
  readonly hi: { readonly x: number; readonly y: number };
  readonly coreM: number;
  readonly haloM: number;
  readonly tail: { readonly x: number; readonly y: number };
  readonly bodyL: number;
  readonly bodyW: number;
}

/**
 * T15d. The quad of a vehicle on a plane with travel axis along +x and lateral axis along +y. Its body extent is
 * `bodyR`, its halo `haloM`, and its trail end `tail`. The twin of `extM`, `lo` and `hi` in ARTERY_VERTEX_GLSL.
 */
export function arteryQuadTwin(coreM: number, bodyL: number, bodyW: number, tailX: number, tailY: number): ArteryQuadTwin {
  const haloM = ARTERY_HALO_RATIO * coreM;
  const bodyR = 0.5 * (bodyL + bodyW);
  const extM = Math.max(haloM, bodyR);
  const lo = { x: Math.min(-extM, tailX) - haloM, y: Math.min(-extM, tailY) - haloM };
  const hi = { x: Math.max(extM, tailX) + haloM, y: Math.max(extM, tailY) + haloM };
  return { lo, hi, coreM, haloM, tail: { x: tailX, y: tailY }, bodyL, bodyW };
}

/** T15d. One light term, scalar, before the colour: halo, core and trail, as in `lightAt` of ARTERY_FRAGMENT_GLSL. */
function arteryLightTwin(qx: number, qy: number, w: number, trailW: number, s: number, quad: ArteryQuadTwin): number {
  if (w <= 0) return 0;
  const rx = qx / s;
  const ry = qy / s;
  const r = Math.hypot(rx, ry);
  const sigma = 0.85 * quad.coreM;
  const core = Math.exp(-(r * r) / (2 * sigma * sigma));
  const halo = Math.pow(Math.max(1 - r / quad.haloM, 0), 1.5);
  const sideSigma = ARTERY_TRAIL_SIGMA_RATIO * quad.coreM;
  const tailLen = Math.max(Math.hypot(quad.tail.x, quad.tail.y), 1e-4);
  const dx = quad.tail.x / tailLen;
  const dy = quad.tail.y / tailLen;
  const along = qx * dx + qy * dy;
  const acrossX = qx - along * dx;
  const acrossY = qy - along * dy;
  const across = Math.hypot(acrossX, acrossY);
  const trail = smoothstep01(0, 1, along) * Math.pow(Math.max(1 - along / tailLen, 0), 2) * Math.exp(-(across * across) / (2 * sideSigma * sideSigma));
  return w * (ARTERY_HALO_LEVEL * halo + ARTERY_TRAIL_LEVEL * trail * trailW) + w * core;
}

/**
 * T15d. The scalar level of one form at one point q of the quad plane, with the edge window. The twin of the light
 * terms of ARTERY_FRAGMENT_GLSL: halo, core, trail, the pairs and the glow. Windows and markers lie inside the body
 * and take the same window. The far form has one light, the middle form a pair, and the near form a head or tail pair
 * and a glow. The lateral axis is +y, so the pair offset is along +y.
 */
export function arteryFormLevelTwin(form: 'far' | 'middle' | 'near', qx: number, qy: number, quad: ArteryQuadTwin): number {
  const centreX = 0.5 * (quad.lo.x + quad.hi.x);
  const centreY = 0.5 * (quad.lo.y + quad.hi.y);
  const halfX = Math.max(0.5 * (quad.hi.x - quad.lo.x), 1e-3);
  const halfY = Math.max(0.5 * (quad.hi.y - quad.lo.y), 1e-3);
  const window = arteryEdgeWindow((qx - centreX) / halfX, (qy - centreY) / halfY);
  const pairOffY = ARTERY_LIGHT_SPREAD * quad.bodyW;
  let level = 0;
  if (form === 'far') {
    level = arteryLightTwin(qx, qy, 1, 1, 1, quad);
  } else if (form === 'middle') {
    level = arteryLightTwin(qx, qy - pairOffY, 1, 1, 1, quad) + arteryLightTwin(qx, qy + pairOffY, 1, 1, 1, quad);
  } else {
    const endM = 0.5 * quad.bodyL - 0.6;
    const frontX = endM;
    const backX = -endM;
    level = arteryLightTwin(qx - frontX, qy - pairOffY, 1, 0, 0.15, quad) + arteryLightTwin(qx - frontX, qy + pairOffY, 1, 0, 0.15, quad)
      + arteryLightTwin(qx - backX, qy - pairOffY, 1, 0, 0.15, quad) + arteryLightTwin(qx - backX, qy + pairOffY, 1, 0, 0.15, quad);
    const glowX = qx;
    const glowY = qy + ARTERY_GLOW_OFFSET_M;
    const glowSigma = ARTERY_GLOW_SIGMA_RATIO * quad.bodyW;
    level += ARTERY_GLOW_LEVEL * Math.exp(-(glowX * glowX + glowY * glowY) / (2 * glowSigma * glowSigma));
  }
  return window * level;
}

/**
 * T15c. Share of the head light at one facing: 1 at 0.15 and above, 0 at −0.15 and below, 0.5 at 0. The tail share
 * is 1 minus this value. The twin of the head share in ARTERY_VERTEX_GLSL.
 */
export function arteryHeadShare(facing: number): number {
  return smoothstep01(ARTERY_DIR_BAND[0], ARTERY_DIR_BAND[1], facing);
}

/**
 * T15d. Paint of a hull, six colours by hash, linear RGB. Two dark greys, a deep blue, a dark red, an off-white and a
 * yellow cab colour. Each has a display luminance of 0.05 to 0.16 (sRGB encoded, Rec. 709). The shader holds the
 * same values in an if chain.
 */
export const ARTERY_PAINT_LINEAR: readonly (readonly [number, number, number])[] = Object.freeze([
  Object.freeze([0.010, 0.010, 0.012] as const),
  Object.freeze([0.016, 0.016, 0.018] as const),
  Object.freeze([0.004, 0.008, 0.030] as const),
  Object.freeze([0.035, 0.004, 0.004] as const),
  Object.freeze([0.018, 0.018, 0.017] as const),
  Object.freeze([0.020, 0.014, 0.001] as const),
]);

/** T15d. Paint index of a car seed, 0 to 5. The twin of `paintI` in ARTERY_FRAGMENT_GLSL. */
export function arteryPaintOf(seed: number): number {
  return Math.floor(fract01(seed * 53.1) * 6);
}

/** T15c. Hull class of a car seed: the twin of the class rule in ARTERY_VERTEX_GLSL. */
export type ArteryBodyClass = 'small' | 'van' | 'hauler';

export function arteryBodyClassOf(seed: number): ArteryBodyClass {
  if (fract01(seed * 97.3) < ARTERY_HAULER_SHARE) return 'hauler';
  if (fract01(seed * 31.7) < ARTERY_VAN_SHARE) return 'van';
  return 'small';
}

/** T15c. Beacon colour of a car seed, or null for a car without a beacon. The twin of the beacon rule. */
export function arteryBeaconOf(seed: number): 'amber' | 'cyan' | null {
  if (seed < ARTERY_AMBER_SEED_MAX) return 'amber';
  if (seed < ARTERY_CYAN_SEED_MAX) return 'cyan';
  return null;
}

/**
 * T15c. Form weights of one vehicle on screen: far (one light), middle (a pair) and near (a body). They sum to 1.
 * `bodyPx` is the larger screen extent of the body and `pairPx` the screen width of the pair. The twin of the
 * weights in ARTERY_VERTEX_GLSL.
 */
export function arteryFormWeights(bodyPx: number, pairPx: number): { readonly far: number; readonly mid: number; readonly near: number } {
  const near = smoothstep01(ARTERY_BODY_PX[0], ARTERY_BODY_PX[1], bodyPx);
  const mid = smoothstep01(ARTERY_PAIR_PX[0], ARTERY_PAIR_PX[1], pairPx) * (1 - near);
  return { far: 1 - near - mid, mid, near };
}

/**
 * T15c. Beacon level at one sim time: 0 for a car without a beacon, else a blink between ARTERY_BEACON_LOW and 1.
 * The twin of the beacon term in ARTERY_VERTEX_GLSL.
 */
export function arteryBeaconLevel(seed: number, timeS: number): number {
  if (arteryBeaconOf(seed) === null) return 0;
  const blink = 0.5 + 0.5 * Math.sin(2 * Math.PI * (timeS * ARTERY_BEACON_BLINK_HZ + seed * 7));
  return ARTERY_BEACON_LOW + (1 - ARTERY_BEACON_LOW) * blink;
}

/** Vertex stage. The vehicle quad runs from ahead of the head to the trail end, and across the halo. */
export const ARTERY_VERTEX_GLSL = /* glsl */ `
attribute vec2 aCorner;      // x, y: 0 or 1. The quad spans the vehicle and the projected trail.
attribute vec4 aCarA;        // profile row, start along the artery (m), speed (m/s), appearance seed
attribute vec4 aCarB;        // signed lane lateral (m), lateral jitter (m), vertical jitter (m, with the lane height), flight sign

uniform sampler2D uProfile;  // header texels 0 and 1, then one altitude and alpha texel per sample
uniform float uTime;
uniform float uCountFrom;    // sprites of the old step
uniform float uCountTo;      // sprites of the new step
uniform float uFadeK;        // step fade progress 0..1
uniform float uCssPixelAngle;

varying float vHead;         // head share: 1 at a head light, 0 at a tail light
varying float vIntensity;
varying vec3 vHeadColour;
varying vec2 vPlaneM;        // metres from the centre, in the plane that faces the camera
varying vec2 vTailV;         // trail end, metres in that plane: the trail runs from the light to this point
varying float vTrailFade;    // 0 when the trail is under 0.5 px on screen, 1 from 1 px
varying float vCoreM;        // core half width, metres
varying float vHaloM;        // halo radius, metres
varying vec4 vAxes;          // travel axis (x, y) and lateral axis (z, w) on the plane, metres per metre
varying vec4 vBody;          // body length, body width (m), body extent (m), hauler flag
varying vec4 vForm;          // far, middle and near weights, metres per CSS pixel
varying float vSeed;         // appearance seed, 0 to 1
varying vec3 vBeaconColour;
varying float vBeaconLevel;
varying vec2 vQuadC;         // T15d. quad centre in the plane, metres
varying vec2 vQuadH;         // T15d. quad half size in the plane, metres
varying vec4 vGenAB;         // T15f. projected box half extents: travel (xy) and lateral (zw), metres on the plane
varying vec2 vGenC;          // T15f. projected box half extent: up, metres on the plane
varying vec3 vLamp;          // T15f. district lamp colour, linear RGB
varying float vVisible;      // visibility of the vehicle, 0 to 1: lane, artery end, near fade and sprite count

#include <fog_pars_vertex>

void main() {
  int row = int( aCarA.x );
  vec4 headerA = texelFetch( uProfile, ivec2( 0, row ), 0 );
  vec4 headerB = texelFetch( uProfile, ivec2( 1, row ), 0 );
  vec4 headerC = texelFetch( uProfile, ivec2( 2, row ), 0 );
  float lengthM = headerB.x;
  float lastSample = headerB.y;
  float dirSign = aCarB.w;
  ${ARTERY_POSITION_RULE_GLSL}
  float fi = p / ${ARTERY_SAMPLE_M.toFixed(1)};
  float i0 = floor( fi );
  float f = fi - i0;
  float i1 = min( i0 + 1.0, lastSample );
  vec4 s0 = texelFetch( uProfile, ivec2( int( i0 ) + ${ARTERY_PROFILE_FIRST_SAMPLE_TEXEL}, row ), 0 );
  vec4 s1 = texelFetch( uProfile, ivec2( int( i1 ) + ${ARTERY_PROFILE_FIRST_SAMPLE_TEXEL}, row ), 0 );
  float altitude = mix( s0.x, s1.x, f );
  float alphaLane = mix( s0.y, s1.y, f );
  // T15f. The weight uses the distance from the nearer artery end (twin: arteryEndWeight in world/arteryLayout.ts).
  float endFade = smoothstep( 0.0, ${ARTERY_END_FADE_M.toFixed(1)}, min( p, lengthM - p ) );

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

  // Trail: the car speed times the trail time, clamped.
  ${ARTERY_TRAIL_RULE_GLSL}
  vec4 vh = viewMatrix * vec4( pos, 1.0 );
  float depth = max( - vh.z, 1.0 );
  float metresPerPx = depth * uCssPixelAngle;

  // T15c. Minimum core size: 1.5 px, and 1.6 px from high above the light.
  float highW = smoothstep( ${ARTERY_HIGH_ABOVE_M[0].toFixed(1)}, ${ARTERY_HIGH_ABOVE_M[1].toFixed(1)}, cameraPosition.y - pos.y );
  float minPx = mix( ${ARTERY_CORE_MIN_PX.toFixed(2)}, ${ARTERY_HIGH_MIN_PX.toFixed(2)}, highW );
  float coreM = max( ${(ARTERY_CORE_WIDTH_M / 2).toFixed(2)}, 0.5 * minPx * metresPerPx );
  float haloM = ${ARTERY_HALO_RATIO.toFixed(1)} * coreM;
  // T12h. A light the minimum size rule enlarges emits its level times the true over the drawn size, with a floor.
  // T12i. The rule applies with a weight: 1 when the camera looks along the travel direction, 0 across it.
  float alongWeight = smoothstep( ${ARTERY_ALONG_BAND[0].toFixed(2)}, ${ARTERY_ALONG_BAND[1].toFixed(2)}, abs( facing ) );
  float sizeRatio = clamp( ${(ARTERY_CORE_WIDTH_M / 2).toFixed(2)} / coreM, ${ARTERY_SIZE_LEVEL_FLOOR.toFixed(2)}, 1.0 );
  float sizeLevel = mix( 1.0, sizeRatio, alongWeight );

  // T15c. Vehicle class by hash: a hauler, a van, or a small flier.
  float seed = aCarA.w;
  float haulerF = 1.0 - step( ${ARTERY_HAULER_SHARE.toFixed(2)}, fract( seed * 97.3 ) );
  float vanF = ( 1.0 - haulerF ) * ( 1.0 - step( ${ARTERY_VAN_SHARE.toFixed(2)}, fract( seed * 31.7 ) ) );
  float bodyL = mix( mix( ${ARTERY_BODY_SMALL_M[0].toFixed(1)}, ${ARTERY_BODY_VAN_M[0].toFixed(1)}, vanF ), ${ARTERY_BODY_HAULER_M[0].toFixed(1)}, haulerF );
  float bodyW = mix( mix( ${ARTERY_BODY_SMALL_M[1].toFixed(2)}, ${ARTERY_BODY_VAN_M[1].toFixed(2)}, vanF ), ${ARTERY_BODY_HAULER_M[1].toFixed(2)}, haulerF );

  // T15c. The axes of the vehicle on the plane that faces the camera. The travel axis is the travel direction seen on
  // screen. The lateral axis is horizontal and across the travel direction.
  vec3 camRight = vec3( viewMatrix[0].x, viewMatrix[1].x, viewMatrix[2].x );
  vec3 camUp = vec3( viewMatrix[0].y, viewMatrix[1].y, viewMatrix[2].y );
  vec3 crossW = normalize( cross( dirW, vec3( 0.0, 1.0, 0.0 ) ) );
  vec2 fwdP = vec2( dot( dirW, camRight ), dot( dirW, camUp ) );
  vec2 sideP = vec2( dot( crossW, camRight ), dot( crossW, camUp ) );

  // T15f. The projected box is a zonotope of three segments: travel, lateral and up. Half extents, metres on the plane.
  // The up axis is the world up seen on the plane. A side view of a car now has its height.
  vec2 upP = vec2( camRight.y, camUp.y );
  float bodyH = ${ARTERY_BODY_HEIGHT_RATIO.toFixed(2)} * bodyW;
  vec2 genA = fwdP * ( 0.5 * bodyL );
  vec2 genB = sideP * ( 0.5 * bodyW );
  vec2 genC = upP * ( 0.5 * bodyH );
  vec2 bodyExt = abs( genA ) + abs( genB ) + abs( genC );

  // T15c. Form weights by the size on screen: a body (near), a pair (middle) or one light (far).
  float bodyPx = max( bodyL * length( fwdP ), bodyW * length( sideP ) ) / metresPerPx;
  float pairPx = ${(2 * ARTERY_LIGHT_SPREAD).toFixed(2)} * bodyW * length( sideP ) / metresPerPx;
  float nearW = smoothstep( ${ARTERY_BODY_PX[0].toFixed(1)}, ${ARTERY_BODY_PX[1].toFixed(1)}, bodyPx );
  float midW = smoothstep( ${ARTERY_PAIR_PX[0].toFixed(1)}, ${ARTERY_PAIR_PX[1].toFixed(1)}, pairPx ) * ( 1.0 - nearW );
  float farW = 1.0 - nearW - midW;

  // T15c. Head share by the facing band. The tail share is the rest.
  float headShare = smoothstep( ${ARTERY_DIR_BAND[0].toFixed(2)}, ${ARTERY_DIR_BAND[1].toFixed(2)}, facing );

  // Billboard: the plane through the vehicle faces the camera, and its axes are the view axes. The trail is the
  // travel direction seen on screen, so it fades when its length on screen is under 1 px. The quad spans the body
  // and the trail end, with a halo radius of margin.
  vec2 tailV = - vec2( dot( dirW, camRight ), dot( dirW, camUp ) ) * lenW;
  float bodyR = max( bodyExt.x, bodyExt.y );
  vec2 ext = max( bodyExt, vec2( haloM ) );
  vec2 lo = min( - ext, tailV ) - haloM;
  vec2 hi = max( ext, tailV ) + haloM;
  vec2 plane = mix( lo, hi, aCorner );
  vec3 worldPos = pos + camRight * plane.x + camUp * plane.y;
  vPlaneM = plane;
  vQuadC = 0.5 * ( lo + hi );
  vQuadH = max( 0.5 * ( hi - lo ), vec2( 0.001 ) );
  vTailV = tailV;
  vTrailFade = smoothstep( 0.50, 1.00, length( tailV ) / ( depth * uCssPixelAngle ) );
  vCoreM = coreM;
  vHaloM = haloM;
  vAxes = vec4( fwdP, sideP );
  vBody = vec4( bodyL, bodyW, bodyR, haulerF + 0.5 * vanF );
  vForm = vec4( farW, midW, nearW, metresPerPx );
  vHead = headShare;
  vGenAB = vec4( genA, genB );
  vGenC = genC;
  vLamp = headerC.rgb;
  vSeed = seed;
  vHeadColour = vec3( ${TRAFFIC_STREAK_HEAD_WHITE_RGB.map((v) => v.toFixed(2)).join(', ')} );

  // T15c. Beacons: the seeds below the cyan limit carry a beacon, amber below the amber limit. It blinks with the sim time.
  float beaconOn = 1.0 - step( ${ARTERY_CYAN_SEED_MAX.toFixed(3)}, seed );
  float amberF = 1.0 - step( ${ARTERY_AMBER_SEED_MAX.toFixed(3)}, seed );
  float blink = 0.5 + 0.5 * sin( 6.28318530718 * ( uTime * ${ARTERY_BEACON_BLINK_HZ.toFixed(2)} + seed * 7.0 ) );
  vBeaconLevel = beaconOn * ( ${ARTERY_BEACON_LOW.toFixed(2)} + ${(1 - ARTERY_BEACON_LOW).toFixed(2)} * blink );
  vBeaconColour = mix( vec3( ${ARTERY_STREAM_CYAN_RGB.map((v) => v.toFixed(2)).join(', ')} ), vec3( ${TRAFFIC_STREAK_HEAD_WARM_RGB.map((v) => v.toFixed(2)).join(', ')} ), amberF );

  float seedGain = ${TRAFFIC_GPU_SEED_BRIGHTNESS_BASE.toFixed(2)} + ${TRAFFIC_GPU_SEED_BRIGHTNESS_SPAN.toFixed(2)} * fract( seed * ${TRAFFIC_GPU_SEED_BRIGHTNESS_MULTIPLIER.toFixed(2)} );
  vIntensity = seedGain * alpha * farLevel * sizeLevel;
  // The hull fades with the same visibility as its lights, so a body never stays when its lights fade.
  vVisible = alpha;
  #ifdef ARTERY_HULL_PASS
    // The hull is drawn for the near form only.
    if ( nearW <= 0.0 ) {
      gl_Position = vec4( 2.0, 2.0, 2.0, 1.0 );
      return;
    }
  #else
    if ( vIntensity <= 0.0 ) {
      gl_Position = vec4( 2.0, 2.0, 2.0, 1.0 );
      return;
    }
  #endif
  vec4 vv = viewMatrix * vec4( worldPos, 1.0 );

  #ifdef USE_FOG
    vFogDepth = - vv.z;
    vSkyFogHeight = pos.y;
  #endif
  gl_Position = projectionMatrix * vv;
}
`;

/** Fragment stage. Lights, trails and beacons in the additive pass. The body and its hull in the hull pass. */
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
varying vec4 vAxes;
varying vec4 vBody;
varying vec4 vForm;
varying float vSeed;
varying vec3 vBeaconColour;
varying float vBeaconLevel;
varying vec2 vQuadC;
varying vec2 vQuadH;
varying vec4 vGenAB;
varying vec2 vGenC;
varying vec3 vLamp;
varying float vVisible;

#include <fog_pars_fragment>
${SKYRIVER_OUTPUT_PARS_GLSL}

/** T15f. Two-dimensional cross product. */
float cross2( vec2 x, vec2 y ) { return x.x * y.y - x.y * y.x; }

/**
 * T15f. Slab distance, metres, negative inside, of point p for the facet of the zonotope g1 + g2 + g3 whose normal
 * is perpendicular to segment s. A segment shorter than 1e-6 m gives no facet.
 */
float zonoSlab( vec2 s, vec2 g1, vec2 g2, vec2 g3, vec2 p ) {
  float len = length( s );
  if ( len < 1e-6 ) return - 1e3;
  vec2 n = vec2( - s.y, s.x ) / len;
  float support = abs( dot( n, g1 ) ) + abs( dot( n, g2 ) ) + abs( dot( n, g3 ) );
  return abs( dot( n, p ) ) - support;
}

/** One light at offset q from its centre: a core, a halo and a trail. The trail weight is 0 near the body. */
vec3 lightAt( vec2 q, float w, vec3 col, float trailW, float s ) {
  if ( w <= 0.0 ) return vec3( 0.0 );
  float r = length( q / s );
  float sigma = ${(0.85).toFixed(2)} * vCoreM;
  float core = exp( - r * r / ( 2.0 * sigma * sigma ) );
  float halo = pow( max( 1.0 - r / vHaloM, 0.0 ), 1.5 );
  float sideSigma = ${ARTERY_TRAIL_SIGMA_RATIO.toFixed(2)} * vCoreM;
  float tailLen = max( length( vTailV ), 1e-4 );
  vec2 tailDir = vTailV / tailLen;
  float along = dot( q, tailDir );
  float across = length( q - along * tailDir );
  float trail = vTrailFade * smoothstep( 0.0, 1.0, along ) * pow( max( 1.0 - along / tailLen, 0.0 ), 2.0 ) * exp( - across * across / ( 2.0 * sideSigma * sideSigma ) );
  return w * col * ( ${ARTERY_HALO_LEVEL.toFixed(2)} * halo + ${ARTERY_TRAIL_LEVEL.toFixed(2)} * trail * trailW )
    + w * mix( col, vec3( 1.0 ), 0.2 ) * core;
}

void main() {
  vec2 fwd = vAxes.xy;
  vec2 side = vAxes.zw;
  vec2 q = vPlaneM;
  // T15d. Edge window: 1 inside 0.75 of the quad half size, 0 from 0.98. Every term below is multiplied by it.
  vec2 qn = ( q - vQuadC ) / vQuadH;
  float edgeW = 1.0 - smoothstep( ${ARTERY_EDGE_WINDOW[0].toFixed(2)}, ${ARTERY_EDGE_WINDOW[1].toFixed(2)}, max( abs( qn.x ), abs( qn.y ) ) );
  float nearW = vForm.z;
  float trailNear = 1.0 - nearW;
  vec3 tailCol = vec3( ${ARTERY_TAIL_RGB.map((v) => v.toFixed(3)).join(', ')} );
  vec3 lampCol = mix( tailCol, vHeadColour, vHead );

#ifdef ARTERY_HULL_PASS
  // T15f. The silhouette is the projected box: a zonotope of three segments (travel vGenAB.xy, lateral vGenAB.zw,
  // up vGenC). A point is inside when it lies inside every slab. The shape features use normalised body coordinates:
  // a along the horizontal segment (-1 back, +1 front) and c up (-1 bottom, +1 top).
  vec2 gA = vGenAB.xy;
  vec2 gB = vGenAB.zw;
  vec2 gC = vGenC;
  float dBody = max( zonoSlab( gA, gA, gB, gC, q ), max( zonoSlab( gB, gA, gB, gC, q ), zonoSlab( gC, gA, gB, gC, q ) ) );
  float aa = vForm.w;
  float bodyM = 1.0 - smoothstep( - aa, aa, dBody );
  float useB = step( abs( cross2( gA, gC ) ), abs( cross2( gB, gC ) ) );
  vec2 gH = mix( gA, gB, useB );
  float den = cross2( gH, gC );
  den = den < 0.0 ? min( den, - 1e-5 ) : max( den, 1e-5 );
  float a = cross2( q, gC ) / den;
  float c = cross2( gH, q ) / den;
  float haulerH = step( 0.75, vBody.w );
  float vanH = step( 0.25, vBody.w ) * ( 1.0 - haulerH );
  float smallH = 1.0 - haulerH - vanH;
  // Glass: the cabin band at the front (van and hauler), and the canopy (small flier).
  float cabA0 = mix( 0.30, 0.55, haulerH );
  float cabA = smoothstep( cabA0 - 0.03, cabA0 + 0.03, a ) * ( 1.0 - smoothstep( 0.90, 0.94, a ) );
  float cabC = smoothstep( 0.08, 0.14, c ) * ( 1.0 - smoothstep( 0.70, 0.76, c ) );
  float canopyE = length( vec2( ( a + 0.10 ) / 0.50, ( c - 0.35 ) / 0.45 ) );
  float canopyM = 1.0 - smoothstep( 0.90, 1.00, canopyE );
  float glassM = max( ( 1.0 - smallH ) * cabA * cabC, smallH * canopyM );
  // Two-tone: the top is lighter than the belly.
  float topShade = mix( 0.55, 1.35, smoothstep( - 0.3, 0.5, c ) );
  // Paint by hash: six colours, linear RGB.
  float paintI = floor( fract( vSeed * 53.1 ) * 6.0 );
  vec3 paint = vec3( 0.010, 0.010, 0.012 );
  if ( paintI > 0.5 ) paint = vec3( 0.016, 0.016, 0.018 );
  if ( paintI > 1.5 ) paint = vec3( 0.004, 0.008, 0.030 );
  if ( paintI > 2.5 ) paint = vec3( 0.035, 0.004, 0.004 );
  if ( paintI > 3.5 ) paint = vec3( 0.018, 0.018, 0.017 );
  if ( paintI > 4.5 ) paint = vec3( 0.020, 0.014, 0.001 );
  // Hauler seams: the cargo segments.
  float seam = min( min( abs( a + 0.55 ), abs( a + 0.10 ) ), abs( a - 0.35 ) );
  float seamShade = mix( 1.0, smoothstep( 0.0, 0.05, seam ), haulerH );
  // Edge: the outer metre of the body is darker than its middle.
  float inner = smoothstep( - 0.35, - 0.05, dBody );
  vec3 bodyCol = paint * topShade * mix( 0.45, 1.0, inner ) * seamShade * 0.8;
  // Rim: a thin band on the top edge, in the district lamp colour.
  float rimM = smoothstep( 0.80, 0.95, c );
  vec3 glass = vec3( 0.30, 0.22, 0.12 ) * ( 0.85 + 0.15 * c );
  vec3 hullCol = mix( bodyCol, glass, glassM ) + vLamp * ${ARTERY_RIM_LEVEL.toFixed(2)} * rimM;
  gl_FragColor = vec4( hullCol, edgeW * bodyM * nearW * vVisible * ${ARTERY_HULL_ALPHA.toFixed(2)} );
${SKYRIVER_OUTPUT_APPLY_GLSL}
  #ifdef USE_FOG
    gl_FragColor.rgb *= pow( max( 1.0 - skyriverFogFactor(), 0.0 ), uFogPenetration );
  #endif
#else
  vec3 colour = vec3( 0.0 );
  // Far and middle forms: one light, or a pair across the travel direction.
  colour += lightAt( q, vForm.x, lampCol, trailNear, 1.0 );
  vec2 pairOff = side * ${ARTERY_LIGHT_SPREAD.toFixed(2)} * vBody.y;
  colour += lightAt( q - pairOff, vForm.y, lampCol, trailNear, 1.0 ) + lightAt( q + pairOff, vForm.y, lampCol, trailNear, 1.0 );
  // Near form: a head pair at the front end, a tail pair at the back end, by the head share.
  float endM = 0.5 * vBody.x - 0.6;
  vec2 frontC = fwd * endM;
  vec2 backC = - fwd * endM;
  float headW = nearW * vHead;
  float tailW = nearW * ( 1.0 - vHead );
  colour += lightAt( q - frontC - pairOff, headW, vHeadColour, 0.0, 0.15 ) + lightAt( q - frontC + pairOff, headW, vHeadColour, 0.0, 0.15 );
  colour += lightAt( q - backC - pairOff, tailW, tailCol, 0.0, 0.15 ) + lightAt( q - backC + pairOff, tailW, tailCol, 0.0, 0.15 );
  // T15d. Cabin windows are in the hull pass (normal blending, absolute display levels).
  // Glow below the body.
  // T15d. The glow is narrow (0.5 times the body width) so it fades inside the window of the quad.
  vec2 glowQ = q + vec2( 0.0, ${ARTERY_GLOW_OFFSET_M.toFixed(2)} );
  float glowSigma = ${ARTERY_GLOW_SIGMA_RATIO.toFixed(2)} * vBody.y;
  colour += vec3( 0.8, 0.5, 0.4 ) * ${ARTERY_GLOW_LEVEL.toFixed(3)} * nearW * exp( - dot( glowQ, glowQ ) / ( 2.0 * glowSigma * glowSigma ) );
  // Hauler marker lights along its side.
  float markers = 0.0;
  for ( int m = 0; m < 4; m += 1 ) {
    float along = ( float( m ) - 1.5 ) * 0.27 * vBody.x;
    vec2 mq = q - ( fwd * along + side * ( 0.5 * vBody.y ) );
    markers += exp( - dot( mq, mq ) / ( 2.0 * 0.3 * 0.3 ) );
  }
  colour += vec3( 1.0, 0.7, 0.35 ) * markers * step( 0.75, vBody.w ) * 0.6;
  // Beacon: at the centre, on the roof in the near form.
  vec2 beaconQ = q - vec2( 0.0, 1.2 ) * nearW;
  colour += vBeaconColour * vBeaconLevel * exp( - dot( beaconQ, beaconQ ) / ( 2.0 * 0.09 * vCoreM * vCoreM ) ) * 0.6;
  gl_FragColor = vec4( colour * ( vIntensity * uIntensity * edgeW ), 1.0 );
${SKYRIVER_OUTPUT_APPLY_GLSL}
  #ifdef USE_FOG
    gl_FragColor.rgb *= pow( max( 1.0 - skyriverFogFactor(), 0.0 ), uFogPenetration );
  #endif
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
  /** Stream draw plus hull draw. */
  readonly drawCalls: 2;
}

/** Data texture: the header and profile of every profile row (row = ARTERY_PROFILE_COUNT * artery + kind). */
/**
 * T15f. Lamp colour of an artery, linear RGB: the district lamp colour of its first district. A city line has no
 * district index, so it takes ARTERY_LAMP_DEFAULT_RGB. An unknown district index throws.
 */
function arteryLampRgbOf(artery: ArteryLayout['arteries'][number]): readonly [number, number, number] {
  const district = artery.districtIndices[0];
  if (district === undefined) return ARTERY_LAMP_DEFAULT_RGB;
  const rgb = SKYRIVER_RENDER_DISTRICT_STREET_LAMP_RGB[SKYRIVER_URBAN_DISTRICT_ID_BASE + district];
  if (rgb === undefined) throw new Error(`ARTERY_LAMP_DISTRICT_UNKNOWN:${district}`);
  return rgb;
}

function buildProfileTexture(layout: ArteryLayout): THREE.DataTexture {
  const rows = layout.arteries.length * ARTERY_PROFILE_COUNT;
  let width = ARTERY_PROFILE_FIRST_SAMPLE_TEXEL;
  for (const artery of layout.arteries) width = Math.max(width, artery.lastSample + ARTERY_PROFILE_FIRST_SAMPLE_TEXEL + 1);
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
      const h2 = at(2);
      const lamp = arteryLampRgbOf(artery);
      data[h2] = lamp[0];
      data[h2 + 1] = lamp[1];
      data[h2 + 2] = lamp[2];
      data[h2 + 3] = 1;
      for (let i = 0; i <= artery.lastSample; i += 1) {
        const s = at(i + ARTERY_PROFILE_FIRST_SAMPLE_TEXEL);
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
  /** The lights: additive blending. Its child is the hull mesh. */
  readonly mesh: THREE.Mesh;
  /** The dark bodies of the near vehicles: normal blending, same geometry and instances. */
  readonly hullMesh: THREE.Mesh;
  readonly material: THREE.ShaderMaterial;
  readonly hullMaterial: THREE.ShaderMaterial;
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
      b[k * 4] = arteryCarLateralM(cars.profile[k]!, cars.lane[k]!);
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

    // T15c. The hull shares the uniform objects, so one update drives both draws.
    this.hullMaterial = new THREE.ShaderMaterial({
      name: SKYRIVER_ARTERY_HULLS_MESH_NAME,
      vertexShader: ARTERY_VERTEX_GLSL,
      fragmentShader: ARTERY_FRAGMENT_GLSL,
      defines: { ARTERY_HULL_PASS: 1 },
      uniforms: this.material.uniforms,
      transparent: true,
      blending: THREE.NormalBlending,
      depthWrite: false,
      depthTest: true,
      side: THREE.DoubleSide,
      fog: true,
    });
    applySkyriverFog(this.hullMaterial);

    this.mesh = new THREE.Mesh(this.geometry, this.material);
    this.mesh.name = SKYRIVER_ARTERY_STREAMS_MESH_NAME;
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 9;
    skyriverDeclareStageRole(this.mesh, 'transparent');

    this.hullMesh = new THREE.Mesh(this.geometry, this.hullMaterial);
    this.hullMesh.name = SKYRIVER_ARTERY_HULLS_MESH_NAME;
    this.hullMesh.frustumCulled = false;
    this.hullMesh.renderOrder = 8;
    skyriverDeclareStageRole(this.hullMesh, 'transparent');
    this.mesh.add(this.hullMesh);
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
      drawCalls: 2,
    };
  }

  /** Frees the geometry, the materials and the profile texture. */
  dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
    this.hullMaterial.dispose();
    this.profile.dispose();
  }
}
