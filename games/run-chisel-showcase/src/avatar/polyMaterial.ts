import { AdditiveBlending, CanvasTexture, Color, DoubleSide, FrontSide, MeshBasicMaterial, MeshStandardMaterial, PlaneGeometry, Vector2, Vector3 } from 'three'
import { COLOR_DIRECTION } from '@chisel/contracts/colorDirection'
import { PALETTE_REGIONS, type PaletteColors } from '@chisel/contracts/palette'
import { getSharedArchitecturalDetailTexture } from './proceduralDetail'

/**
 * 7-region UV palette shader (visual rule S3).
 *   uv.x selects one of seven palette colors (skin, hair, primary, secondary, accent, metal, eye).
 *   uv.y is a baked shade ramp: 0.15 is the darkest value and 0.85 is the brightest value.
 * The shader cache reuses the same material code for each palette and finish.
 * The material draws front faces only. Open cloth has a modelled inner lining (see polykit.py).
 */

const PROGRAM_KEY = 'run-chisel-atlas-v16'
const LIGHTWEIGHT_LIGHTING = new URLSearchParams(globalThis.location?.search).get('lighting') === 'fast'

export const MAX_INTERIOR_VOLUMES = 8

export interface PolyGlow {
  region: keyof PaletteColors
  strength: number
}

export interface PolyTranslucentOptics {
  opacity: number
  additive?: boolean
  fresnel?: number
}

export interface PolyInteriorVolume {
  min: readonly [number, number, number]
  max: readonly [number, number, number]
  shade?: number
}

export interface PolyOptics {
  /** Use the eye region for glazing on this prop. */
  glass?: number
  /** Single glowing palette region (legacy shorthand; `glows` supports 1–2 regions). */
  glow?: PolyGlow
  /** One or two palette regions that emit light without tone-mapping washout. */
  glows?: readonly PolyGlow[]
  /** Optional translucent/hologram pass parameters (used by merged translucent chunks). */
  translucent?: PolyTranslucentOptics
}

const DIFFUSE_LIGHTING = `#include <lights_physical_pars_fragment>
  void RE_Direct_Chisel(
    const in IncidentLight light, const in vec3 point, const in vec3 normal,
    const in vec3 view, const in vec3 clearcoatNormal, const in PhysicalMaterial surface,
    inout ReflectedLight reflected
  ) {
    float diffuse = saturate(dot(normal, light.direction));
    reflected.directDiffuse += diffuse * light.color * BRDF_Lambert(surface.diffuseColor);
  }
  #undef RE_Direct
  #define RE_Direct RE_Direct_Chisel
  #undef RE_IndirectSpecular
`

const SIMPLE_FINISH = `
  vec3 polyView = isOrthographic ? vec3(0.0, 0.0, 1.0) : normalize(vViewPosition);
  float facing = saturate(dot(normal, polyView));
  float edge = 1.0 - facing;
  float rim = edge * edge * mix(0.26, 0.52, edge);
  outgoingLight += (diffuseColor.rgb * 0.75 + vec3(0.022, 0.035, 0.051)) * rim;
  #if NUM_DIR_LIGHTS > 0
    vec3 key = directionalLights[0].direction;
    float highlight = saturate(dot(normal, normalize(key + polyView)));
    float broad = pow2(pow2(pow2(highlight)));
    float narrow = broad * broad;
    float gloss = (polyMetal * broad * 0.28 + polyEye * narrow * 0.08)
      * saturate(dot(normal, key)) * mix(0.35, 1.0, polyRamp);
    outgoingLight += gloss * directionalLights[0].color * mix(vec3(0.22), diffuseColor.rgb, polyMetal * 0.65);
  #endif
  float reflectedSky = smoothstep(-0.16, 0.58, dot(reflect(-polyView, normal), viewMatrix[1].xyz));
  outgoingLight += polyEye * vec3(0.09, 0.15, 0.18)
    * (0.08 + reflectedSky * (0.32 + 0.68 * edge * edge)) * polyGlass;
  outgoingLight += polyBase * polyEmits * polyGlowStrength;
  #include <opaque_fragment>
`

const LOOK = {
  darkFloor: 'vec3(0.020, 0.022, 0.030)',
  darkFloorLuma: 0.1,
  rimStrength: 0.50,
  rimPower: 2.5,
  rimTint: 'vec3(0.026, 0.036, 0.056)',
  metalBoost: 1.22,
  metalRoughness: 0.32,
  metalness: 0.42,
  metalSky: 0.62,
  metalGlint: 0.34,
  accentRoughness: 0.48,
  accentMetalness: 0.16,
  accentGlint: 0.18,
  leatherRoughness: 0.68,
  hairRoughness: 0.78,
  skinRoughness: 0.84,
  clothRoughness: 0.88,
  eyeRoughness: 0.22,
} as const

const glsl = (value: number) => value.toFixed(8)
const SHADE = COLOR_DIRECTION.shade

/** Shared world-space 3D procedural micro-grain + interior volume attenuation GLSL helpers. */
const STAGE_FRAGMENT_HELPERS = /* glsl */ `
  uniform float uPolySpecular;
  uniform float uPolyMetalRoughness;
  uniform float uPolyGrain;
  uniform float uPolyWetness;
  uniform sampler2D uPolyDetailMap;
  uniform int uInteriorCount;
  uniform float uInteriorWeight;
  uniform vec3 uInteriorMin[${MAX_INTERIOR_VOLUMES}];
  uniform vec3 uInteriorMax[${MAX_INTERIOR_VOLUMES}];
  uniform float uInteriorShade[${MAX_INTERIOR_VOLUMES}];
  varying vec3 vPolyWorldPos;
  varying vec3 vPolyWorldNormal;

  float polyHash3(vec3 p) {
    p = fract(p * 0.3183099 + 0.1);
    p *= 17.0;
    return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
  }

  float polyNoise3(vec3 x) {
    vec3 i = floor(x);
    vec3 f = fract(x);
    f = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(mix(polyHash3(i + vec3(0.0, 0.0, 0.0)), polyHash3(i + vec3(1.0, 0.0, 0.0)), f.x),
          mix(polyHash3(i + vec3(0.0, 1.0, 0.0)), polyHash3(i + vec3(1.0, 1.0, 0.0)), f.x), f.y),
      mix(mix(polyHash3(i + vec3(0.0, 0.0, 1.0)), polyHash3(i + vec3(1.0, 0.0, 1.0)), f.x),
          mix(polyHash3(i + vec3(0.0, 1.0, 1.0)), polyHash3(i + vec3(1.0, 1.0, 1.0)), f.x), f.y),
      f.z
    );
  }

  float polyInteriorFactor(vec3 worldPos) {
    float factor = 1.0;
    for (int i = 0; i < ${MAX_INTERIOR_VOLUMES}; i++) {
      if (i >= uInteriorCount) break;
      vec3 dMin = smoothstep(vec3(0.0), vec3(0.35), worldPos - uInteriorMin[i]);
      vec3 dMax = smoothstep(vec3(0.0), vec3(0.35), uInteriorMax[i] - worldPos);
      float inside = dMin.x * dMin.y * dMin.z * dMax.x * dMax.y * dMax.z;
      factor = min(factor, mix(1.0, uInteriorShade[i], inside * uInteriorWeight));
    }
    return factor;
  }
`

const PROCEDURAL_GRAIN_SNIPPET = /* glsl */ `
  float polyDetailRough = 0.0;
  float polyBumpH = 0.0;
  float polyBumpStrength = 0.0;
  float polyWallMask = 0.0;
  float polyCyberWall = 0.0;
  vec3 polyCyberEmit = vec3(0.0);
  if (uPolyGrain > 0.001) {
    float polyGrainFade = 1.0 - smoothstep(36.0, 92.0, length(vViewPosition));
    vec3 polyWN = abs(normalize(vPolyWorldNormal));
    // World-space triplanar sampling of the shared 256x256 procedural architectural detail map.
    vec2 polyWallUv = (polyWN.x > polyWN.z ? vPolyWorldPos.zy : vPolyWorldPos.xy) * 0.64;
    vec2 polyRoofUv = (polyWN.x > polyWN.z ? vPolyWorldPos.zy : vPolyWorldPos.xy) * 0.74;
    vec2 polyFlatUv = vPolyWorldPos.xz * 0.42;
    vec4 polyWallTex = texture2D(uPolyDetailMap, polyWallUv);
    vec4 polyRoofTex = texture2D(uPolyDetailMap, polyRoofUv);
    vec4 polyFlatTex = texture2D(uPolyDetailMap, polyFlatUv);
    float polyIsWall = 1.0 - smoothstep(0.30, 0.56, polyWN.y);
    float polyIsRoof = smoothstep(0.24, 0.48, vPolyWorldNormal.y) * (1.0 - smoothstep(0.84, 0.96, vPolyWorldNormal.y));
    float polyIsFlat = smoothstep(0.82, 0.96, polyWN.y);
    polyWallMask = polyIsWall * uPolyGrain * (1.0 - polyEmits);
    polyCyberWall = polyWallMask * uPolyWetness * (1.0 - polyEye);
    float polyRustic = 1.0 - uPolyWetness;
    float polyWeath = (polyFlatTex.a - 0.5) * 0.14;
    // Subtle wall-base grounding patina near y = 0..1.1 m so castle masonry & plaster sit naturally in earth/moss.
    float polyBasePatina = polyIsWall * (1.0 - smoothstep(0.05, 1.15, vPolyWorldPos.y)) * -0.10;
    // Low-frequency world-space macro breakup on ground/meadows to dissolve 2 m tile grids across outdoor packs.
    float polyMacro = (polyNoise3(vPolyWorldPos * 0.13) * 0.65 + polyNoise3(vPolyWorldPos * 0.29 + 7.3) * 0.35) - 0.5;
    float polyGroundBreak = polyIsFlat * polyMacro * 0.22;
    float polyMask = polyGrainFade * uPolyGrain * (1.0 - polyEmits) * (1.0 - polyEye);
    float polyRoofMask = polyGrainFade * uPolyGrain * (1.0 - polyEmits);

    // Sci-Fi Cyber City composite wall paneling, recessed tech seams, horizontal vent louvers & grated tiles.
    vec2 polyPanelCoord = (polyWN.x > polyWN.z ? vPolyWorldPos.zy : vPolyWorldPos.xy);
    vec2 polyPanelCell = fract(polyPanelCoord * vec2(0.82, 1.55));
    vec2 polyPanelId = floor(polyPanelCoord * vec2(0.82, 1.55));
    float polySeamX = smoothstep(0.0, 0.035, polyPanelCell.x) * smoothstep(0.0, 0.035, 1.0 - polyPanelCell.x);
    float polySeamY = smoothstep(0.0, 0.055, polyPanelCell.y) * smoothstep(0.0, 0.055, 1.0 - polyPanelCell.y);
    float polyPanelSeam = 1.0 - polySeamX * polySeamY;
    float polyPanelTone = (polyHash3(vec3(polyPanelId, 2.7)) - 0.5) * 0.16;
    float polyVentBand = smoothstep(0.58, 0.64, polyPanelCell.y) * (1.0 - smoothstep(0.84, 0.90, polyPanelCell.y))
      * smoothstep(0.14, 0.20, polyPanelCell.x) * (1.0 - smoothstep(0.80, 0.86, polyPanelCell.x));
    float polyVentLouver = polyVentBand * (0.5 + 0.5 * sin(polyPanelCoord.y * 54.0));
    float polyCyberWallH = 0.52 + polyPanelTone * 0.6 - polyPanelSeam * 0.42 - polyVentLouver * 0.22;

    // Procedural lit skyscraper/loft window grid on upper dark composite facades (y > 4.2m) + micro status LEDs.
    float polyDarkWall = polyCyberWall * (1.0 - smoothstep(0.16, 0.32, polyLuma));
    if (polyDarkWall > 0.01) {
      float polyUpperMask = smoothstep(4.2, 5.6, vPolyWorldPos.y);
      vec2 polyWinUv = polyPanelCoord * vec2(0.76, 0.72);
      vec2 polyWinCell = fract(polyWinUv);
      vec2 polyWinId = floor(polyWinUv);
      float polyFloorActive = step(0.24, polyHash3(vec3(0.0, polyWinId.y, 17.3)));
      float polySuiteSeed = polyHash3(vec3(floor(polyWinId.x * 0.5), polyWinId.y, 5.13));
      float polyWinSeed = mix(polySuiteSeed, polyHash3(vec3(polyWinId, 5.13)), 0.45);
      float polyWinHue = polyHash3(vec3(floor(polyWinId.x * 0.5), polyWinId.y, 11.7));
      float polyWinBox = smoothstep(0.14, 0.18, polyWinCell.x) * (1.0 - smoothstep(0.82, 0.86, polyWinCell.x))
        * smoothstep(0.20, 0.25, polyWinCell.y) * (1.0 - smoothstep(0.75, 0.80, polyWinCell.y));
      float polyMullion = 1.0 - (1.0 - smoothstep(0.025, 0.045, abs(polyWinCell.x - 0.5))) * 0.72;
      float polyWinLit = polyFloorActive * step(0.68, polyWinSeed) * polyWinBox * clamp(polyMullion, 0.25, 1.0) * polyUpperMask;
      vec3 polyWinCol = polyWinHue < 0.48
        ? vec3(1.18, 0.76, 0.26)
        : (polyWinHue < 0.80 ? vec3(0.22, 0.94, 1.15) : vec3(1.10, 0.26, 0.84));
      float polyWinGrad = mix(0.62, 1.18, polyWinCell.y);
      polyCyberEmit += polyWinCol * polyWinLit * polyWinGrad * 0.76 * polyDarkWall;

      // Subtle street-level tech panel micro-LED indicators along composite rib seams.
      float polyStreetBand = smoothstep(0.5, 1.0, vPolyWorldPos.y) * (1.0 - smoothstep(3.4, 4.2, vPolyWorldPos.y));
      float polyPipSeed = polyHash3(vec3(polyPanelId, 9.31));
      float polyPipBox = smoothstep(0.07, 0.085, polyPanelCell.x) * (1.0 - smoothstep(0.125, 0.14, polyPanelCell.x))
        * smoothstep(0.45, 0.47, polyPanelCell.y) * (1.0 - smoothstep(0.53, 0.55, polyPanelCell.y));
      vec3 polyPipCol = polyPipSeed > 0.92 ? vec3(0.28, 0.96, 1.10) : vec3(1.05, 0.44, 0.18);
      polyCyberEmit += polyPipCol * step(0.84, polyPipSeed) * polyPipBox * polyStreetBand * 0.85 * polyDarkWall * polyGrainFade;
    }

    vec2 polyTileCell = fract(vPolyWorldPos.xz * 0.5);
    float polyTileSeam = 1.0 - smoothstep(0.0, 0.028, polyTileCell.x) * smoothstep(0.0, 0.028, 1.0 - polyTileCell.x)
      * smoothstep(0.0, 0.028, polyTileCell.y) * smoothstep(0.0, 0.028, 1.0 - polyTileCell.y);
    float polyCyberFlatMod = -polyTileSeam * 0.16 + (polyMacro * 0.14);

    // Roughness contrast + screen-space bump height (medieval stone/shingles vs sci-fi composite panels).
    float polyRusticRough = (polyIsWall * (0.5 - polyWallTex.r) * 0.24 + polyIsRoof * (0.5 - polyRoofTex.g) * 0.28);
    float polyCyberRough = polyIsWall * (polyPanelSeam * 0.22 - polyPanelTone * 0.85 + polyVentLouver * 0.16);
    polyDetailRough = mix(polyRusticRough, polyCyberRough, uPolyWetness) * polyGrainFade * uPolyGrain * (1.0 - polyEmits);
    polyBumpH = mix(polyIsWall * polyWallTex.r + polyIsRoof * polyRoofTex.g, polyIsWall * polyCyberWallH, uPolyWetness);
    float polyBumpLuma = smoothstep(0.07, 0.24, dot(polyBase, vec3(0.2126, 0.7152, 0.0722)));
    float polyRusticBump = (polyIsWall * 0.008 + polyIsRoof * 0.012) * polyBumpLuma;
    float polyCyberBump = polyIsWall * 0.011;
    polyBumpStrength = mix(polyRusticBump, polyCyberBump, uPolyWetness) * polyGrainFade * uPolyGrain * (1.0 - polyEmits) * (1.0 - polyEye);

    float polyRusticAlbedo = polyIsWall * (polyWallTex.r - 0.5) * 0.34 * polyMask
      + polyIsRoof * (polyRoofTex.g - 0.5) * 0.38 * polyRoofMask
      + polyIsFlat * (polyFlatTex.b - 0.5) * 0.20 * polyMask
      + (polyWeath + polyBasePatina) * polyMask
      + polyGroundBreak * uPolyGrain * (1.0 - polyEmits);
    float polyCyberAlbedo = polyIsWall * (polyPanelTone - polyPanelSeam * 0.26 - polyVentLouver * 0.14) * polyMask
      + polyIsFlat * polyCyberFlatMod * polyMask
      + polyBasePatina * 0.75 * polyMask;
    diffuseColor.rgb *= (1.0 + mix(polyRusticAlbedo, polyCyberAlbedo, uPolyWetness));
    vec3 polyMineral = mix(vec3(0.955, 0.980, 1.035), vec3(1.045, 1.008, 0.945), polyWallTex.a);
    vec3 polyMeadowShift = mix(vec3(0.94, 0.99, 0.96), vec3(1.06, 1.02, 0.92), polyMacro + 0.5);
    diffuseColor.rgb *= mix(vec3(1.0), polyMineral, polyMask * 0.65 * polyRustic);
    diffuseColor.rgb *= mix(vec3(1.0), polyMeadowShift, polyIsFlat * uPolyGrain * 0.42 * (1.0 - polyEmits) * polyRustic);
  }
  float polyWetStreet = uPolyWetness * smoothstep(0.84, 0.97, vPolyWorldNormal.y) * (1.0 - smoothstep(3.1, 3.6, vPolyWorldPos.y)) * (1.0 - polyEmits);
  float polyWetNoise = polyNoise3(vPolyWorldPos * 0.42) * 0.62 + polyNoise3(vPolyWorldPos * 1.15 + 4.1) * 0.38;
  float polyWetPuddle = polyWetStreet * smoothstep(0.44, 0.66, polyWetNoise);
  diffuseColor.rgb *= mix(1.0, 0.78, polyWetPuddle);
  // Subtle recessed sub-floor glowing vent grates along wet Cyberpunk street tiles (Synty 01.png floor depth).
  if (polyWetStreet > 0.01 && vPolyWorldPos.y < 0.35) {
    vec2 polyGrateUv = vPolyWorldPos.xz * 0.5;
    vec2 polyGrateCell = fract(polyGrateUv);
    vec2 polyGrateId = floor(polyGrateUv);
    float polyGrateSeed = polyHash3(vec3(polyGrateId, 13.7));
    float polyGrateBox = smoothstep(0.32, 0.36, polyGrateCell.x) * (1.0 - smoothstep(0.64, 0.68, polyGrateCell.x))
      * smoothstep(0.36, 0.40, polyGrateCell.y) * (1.0 - smoothstep(0.60, 0.64, polyGrateCell.y));
    float polyGrateSlats = smoothstep(0.35, 0.65, sin(polyGrateCell.y * 44.0));
    float polyGrateMask = step(0.82, polyGrateSeed) * polyGrateBox * polyWetStreet;
    diffuseColor.rgb *= mix(1.0, 0.35, polyGrateMask);
    vec3 polyGrateCol = polyGrateSeed > 0.91 ? vec3(0.16, 0.86, 1.05) : vec3(1.05, 0.46, 0.14);
    polyCyberEmit += polyGrateCol * polyGrateMask * polyGrateSlats * 0.52;
  }
`

const BUMP_NORMAL_SNIPPET = /* glsl */ `
  #include <normal_fragment_maps>
  if (polyBumpStrength > 0.0001) {
    vec3 polyDPosX = dFdx(-vViewPosition);
    vec3 polyDPosY = dFdy(-vViewPosition);
    vec3 polyR1 = cross(polyDPosY, normal);
    vec3 polyR2 = cross(normal, polyDPosX);
    float polyDet = dot(polyDPosX, polyR1);
    if (abs(polyDet) > 1e-6) {
      float polyDBx = clamp(dFdx(polyBumpH), -0.10, 0.10);
      float polyDBy = clamp(dFdy(polyBumpH), -0.10, 0.10);
      vec3 polySurfGrad = sign(polyDet) * (polyDBx * polyR1 + polyDBy * polyR2);
      normal = normalize(abs(polyDet) * normal - polySurfGrad * polyBumpStrength);
    }
  }
`

const AERIAL_FOG_SNIPPET = /* glsl */ `
  #include <fog_fragment>
  #if defined(USE_FOG) && !defined(FOG_EXP2) && NUM_DIR_LIGHTS > 0
    float polyDayFog = smoothstep(0.32, 0.62, dot(fogColor, vec3(0.2126, 0.7152, 0.0722)));
    if (polyDayFog > 0.001) {
      vec3 polyFogViewDir = normalize(vPolyWorldPos - cameraPosition);
      vec3 polySunWorldDir = normalize((vec4(directionalLights[0].direction, 0.0) * viewMatrix).xyz);
      float polyMie = pow(max(dot(polyFogViewDir, polySunWorldDir), 0.0), 4.0);
      float polyHeightDamp = mix(1.0, 0.68, smoothstep(2.0, 22.0, vPolyWorldPos.y));
      float polyFogDist = smoothstep(fogNear, fogFar, vFogDepth) * polyHeightDamp;
      vec3 polyAerial = mix(fogColor, vec3(1.0, 0.89, 0.72), polyMie * 0.38);
      gl_FragColor.rgb = mix(gl_FragColor.rgb, polyAerial, polyFogDist * 0.24 * polyDayFog);
    }
  #endif
`

interface PolyStageUniforms {
  uPolySpecular: { value: number }
  uPolyMetalRoughness: { value: number }
  uPolyGrain: { value: number }
  uPolyWetness: { value: number }
  uInteriorCount: { value: number }
  uInteriorWeight: { value: number }
  uInteriorMin: { value: Vector3[] }
  uInteriorMax: { value: Vector3[] }
  uInteriorShade: { value: Float32Array }
}

interface PolyUniforms extends PolyStageUniforms {
  uPolyPalette: { value: Color[] }
}

function makeStageUniforms(grainDefault: number): PolyStageUniforms {
  const shade = new Float32Array(MAX_INTERIOR_VOLUMES)
  shade.fill(0.48)
  return {
    uPolySpecular: { value: 1 },
    uPolyMetalRoughness: { value: LOOK.metalRoughness },
    uPolyGrain: { value: grainDefault },
    uPolyWetness: { value: 0 },
    uInteriorCount: { value: 0 },
    uInteriorWeight: { value: 1 },
    uInteriorMin: { value: Array.from({ length: MAX_INTERIOR_VOLUMES }, () => new Vector3()) },
    uInteriorMax: { value: Array.from({ length: MAX_INTERIOR_VOLUMES }, () => new Vector3()) },
    uInteriorShade: { value: shade },
  }
}

function attachStageUniforms(target: Record<string, { value: unknown }>, uniforms: PolyStageUniforms): void {
  target.uPolySpecular = uniforms.uPolySpecular
  target.uPolyMetalRoughness = uniforms.uPolyMetalRoughness
  target.uPolyGrain = uniforms.uPolyGrain
  target.uPolyWetness = uniforms.uPolyWetness
  target.uPolyDetailMap = { value: getSharedArchitecturalDetailTexture() }
  target.uInteriorCount = uniforms.uInteriorCount
  target.uInteriorWeight = uniforms.uInteriorWeight
  target.uInteriorMin = uniforms.uInteriorMin
  target.uInteriorMax = uniforms.uInteriorMax
  target.uInteriorShade = uniforms.uInteriorShade
}

function uniformsOf(material: MeshStandardMaterial): PolyUniforms {
  const uniforms = material.userData.polyUniforms as Partial<PolyUniforms> | undefined
  if (!uniforms?.uPolyPalette || !uniforms.uPolySpecular) {
    throw new Error('This material is not a poly palette material. Make it with createPolyMaterial().')
  }
  return uniforms as PolyUniforms
}

function stageUniformsOf(material: MeshStandardMaterial): PolyStageUniforms {
  const uniforms = material.userData.polyUniforms as Partial<PolyStageUniforms> | undefined
  if (!uniforms?.uPolySpecular || !uniforms.uPolyMetalRoughness || !uniforms.uInteriorCount) {
    throw new Error('This material is not a poly material. Make it with createPolyMaterial() or createMergedPolyMaterial().')
  }
  return uniforms as PolyStageUniforms
}

/** Replace one shader chunk. A missing chunk is an error: a silent miss gives a wrong look. */
function inject(source: string, chunk: string, replacement: string): string {
  if (!source.includes(chunk)) throw new Error(`The three.js shader has no "${chunk}" chunk for the poly palette shader.`)
  return source.replace(chunk, replacement)
}

function resolveOpticsGlows(optics?: PolyOptics): readonly PolyGlow[] {
  if (optics?.glows && optics.glows.length > 0) return optics.glows
  if (optics?.glow) return [optics.glow]
  return []
}

export function createPolyMaterial(palette: PaletteColors, optics?: PolyOptics): MeshStandardMaterial {
  const uniforms: PolyUniforms = {
    ...makeStageUniforms(0),
    uPolyPalette: { value: PALETTE_REGIONS.map((region) => new Color(palette[region] ?? '#1f2634')) },
  }
  const material = new MeshStandardMaterial({ color: 0xffffff, metalness: 0, roughness: 0.82, side: FrontSide })
  material.name = 'Poly_Atlas_Mat'
  material.userData.polyUniforms = uniforms
  const glows = resolveOpticsGlows(optics)
  const glowRegion1 = glows[0] ? PALETTE_REGIONS.indexOf(glows[0].region) : -1
  const glowRegion2 = glows[1] ? PALETTE_REGIONS.indexOf(glows[1].region) : -1
  const polyOptics = new Vector3(optics?.glass ?? 0, glows[0]?.strength ?? 0, glowRegion1)
  const polyOptics2 = new Vector2(glows[1]?.strength ?? 0, glowRegion2)
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uPolyPalette = uniforms.uPolyPalette
    shader.uniforms.uPolyOptics = { value: polyOptics }
    shader.uniforms.uPolyOptics2 = { value: polyOptics2 }
    attachStageUniforms(shader.uniforms, uniforms)
    let vertex = inject(
      shader.vertexShader,
      '#include <common>',
      '#include <common>\nvarying vec2 vPolyUv;\nvarying vec3 vPolyWorldPos;\nvarying vec3 vPolyWorldNormal;',
    )
    vertex = inject(
      vertex,
      '#include <begin_vertex>',
      '#include <begin_vertex>\nvPolyUv = uv;\nvPolyWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvPolyWorldNormal = normalize(mat3(modelMatrix) * objectNormal);',
    )
    shader.vertexShader = vertex

    let fragment = inject(
      shader.fragmentShader,
      '#include <common>',
      `#include <common>\nuniform vec3 uPolyPalette[7];\nuniform vec3 uPolyOptics;\nuniform vec2 uPolyOptics2;\nvarying vec2 vPolyUv;\n${STAGE_FRAGMENT_HELPERS}`,
    )
    fragment = inject(
      fragment,
      '#include <lights_fragment_end>',
      `#include <lights_fragment_end>
        float polyInterior = uInteriorCount > 0 ? polyInteriorFactor(vPolyWorldPos) : 1.0;
        // Subtle baked-GI vertical gradient on outdoor walls (warm earth bounce near base, airy sky lift near crowns).
        float polyWallH = smoothstep(0.4, 9.5, vPolyWorldPos.y);
        vec3 polyWallBounce = mix(vec3(1.03, 1.00, 0.96), vec3(1.04, 1.05, 1.08), polyWallH);
        reflectedLight.indirectDiffuse *= mix(vec3(1.0), polyWallBounce, polyWallMask * 0.65);
        reflectedLight.directDiffuse *= polyInterior;
        reflectedLight.indirectDiffuse *= polyInterior;
        reflectedLight.directSpecular *= uPolySpecular * polyInterior;`,
    )
    fragment = inject(fragment, '#include <normal_fragment_maps>', BUMP_NORMAL_SNIPPET)
    fragment = inject(
      fragment,
      '#include <color_fragment>',
      `#include <color_fragment>
        int polyRegion = int(clamp(floor(vPolyUv.x * 7.0), 0.0, 6.0));
        float polyRamp = clamp((vPolyUv.y - ${glsl(SHADE.uvMin)}) / ${glsl(SHADE.uvMax - SHADE.uvMin)}, 0.0, 1.0);
        float polySkin = polyRegion == 0 ? 1.0 : 0.0;
        float polyHair = polyRegion == 1 ? 1.0 : 0.0;
        float polyLeather = polyRegion == 3 ? 1.0 : 0.0;
        float polyAccent = polyRegion == 4 ? 1.0 : 0.0;
        float polyMetal = polyRegion == 5 ? 1.0 : 0.0;
        float polyEye = polyRegion == 6 ? 1.0 : 0.0;
        float polyAvatarMask = 1.0 - step(0.01, uPolyGrain);
        float polyGlass = uPolyOptics.x;
        float polyEmit1 = (1.0 - step(0.5, abs(float(polyRegion) - uPolyOptics.z))) * step(0.0001, uPolyOptics.y);
        float polyEmit2 = (1.0 - step(0.5, abs(float(polyRegion) - uPolyOptics2.y))) * step(0.0001, uPolyOptics2.x);
        float polyGlowStrength = max(polyEmit1 * uPolyOptics.y, polyEmit2 * uPolyOptics2.x);
        float polyEmits = step(0.0001, polyGlowStrength);
        vec3 polyBase = uPolyPalette[polyRegion];
        float polyLuma = dot(polyBase, vec3(0.2126, 0.7152, 0.0722));
        polyBase += ${LOOK.darkFloor} * (1.0 - smoothstep(0.0, ${glsl(LOOK.darkFloorLuma)}, polyLuma));
        diffuseColor.rgb = polyBase * mix(${glsl(SHADE.dark)}, ${glsl(SHADE.bright)}, polyRamp) * mix(1.0, ${glsl(LOOK.metalBoost)}, polyMetal);
        // Deepen non-emissive human avatar eye hues (navy/emerald/brown) toward Synty dark-ink while keeping neon cyber eyes vibrant.
        float polyHumanEye = polyEye * polyAvatarMask * (1.0 - polyEmits) * (1.0 - smoothstep(0.16, 0.24, polyLuma));
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 0.32, polyHumanEye);
        ${PROCEDURAL_GRAIN_SNIPPET}`,
    )
    fragment = inject(
      fragment,
      '#include <metalnessmap_fragment>',
      `#include <metalnessmap_fragment>
        float polyBaseRough = ${glsl(LOOK.clothRoughness)};
        polyBaseRough = mix(polyBaseRough, ${glsl(LOOK.skinRoughness)}, polySkin * polyAvatarMask);
        polyBaseRough = mix(polyBaseRough, ${glsl(LOOK.hairRoughness)}, polyHair * polyAvatarMask);
        polyBaseRough = mix(polyBaseRough, ${glsl(LOOK.leatherRoughness)}, polyLeather * polyAvatarMask);
        polyBaseRough = mix(polyBaseRough, ${glsl(LOOK.accentRoughness)}, polyAccent * polyAvatarMask);
        float polyNonMetalRough = clamp(polyBaseRough + polyDetailRough, 0.44, 0.98);
        polyNonMetalRough = mix(polyNonMetalRough, clamp(0.54 + polyDetailRough, 0.34, 0.86), polyCyberWall);
        polyNonMetalRough = mix(polyNonMetalRough, mix(0.34, 0.09, polyWetPuddle), polyWetStreet);
        float polyMetalRough = clamp(uPolyMetalRoughness, 0.14, 0.96);
        float polyEyeRough = mix(${glsl(LOOK.eyeRoughness)}, 0.12, step(0.1, polyGlass));
        roughnessFactor = mix(mix(polyNonMetalRough, polyMetalRough, polyMetal), polyEyeRough, polyEye);
        metalnessFactor = mix(metalnessFactor, ${glsl(LOOK.accentMetalness)}, polyAccent * polyAvatarMask);
        metalnessFactor = mix(metalnessFactor, 0.14, polyCyberWall);
        metalnessFactor = mix(metalnessFactor, 0.24, polyWetPuddle);
        metalnessFactor = mix(metalnessFactor, ${glsl(LOOK.metalness)}, polyMetal);`,
    )
    fragment = inject(fragment, '#include <fog_fragment>', AERIAL_FOG_SNIPPET)
    fragment = inject(
      fragment,
      '#include <tonemapping_fragment>',
      `vec3 polyUntoned = gl_FragColor.rgb;
        #include <tonemapping_fragment>
        gl_FragColor.rgb = mix(gl_FragColor.rgb, min(polyUntoned, vec3(1.0)), polyEmits);`,
    )
    if (LIGHTWEIGHT_LIGHTING) {
      fragment = inject(fragment, '#include <lights_physical_pars_fragment>', DIFFUSE_LIGHTING)
      shader.fragmentShader = inject(fragment, '#include <opaque_fragment>', SIMPLE_FINISH)
      return
    }

    fragment = inject(
      fragment,
      '#include <opaque_fragment>',
      `vec3 polyView = normalize(vViewPosition);
        vec3 polyNormal = normalize(normal);
        float polyRim = pow(1.0 - clamp(dot(polyNormal, polyView), 0.0, 1.0), ${glsl(LOOK.rimPower)});
        float polyRimMask = mix(0.42, 1.0, smoothstep(-0.35, 0.65, vPolyWorldNormal.y));
        vec3 polyCyberRimCol = mix(vec3(0.46, 0.10, 0.44), vec3(0.08, 0.48, 0.58), smoothstep(-0.45, 0.45, vPolyWorldNormal.x - vPolyWorldNormal.z * 0.35));
        vec3 polyRimColor = mix(${LOOK.rimTint}, polyCyberRimCol * mix(0.68, 1.35, polyAvatarMask), uPolyWetness);
        outgoingLight += (diffuseColor.rgb * 0.68 + polyRimColor) * polyRim * ${glsl(LOOK.rimStrength)} * polyRimMask;
        float polySky = smoothstep(-0.25, 0.9, reflect(-polyView, polyNormal).y);
        outgoingLight += diffuseColor.rgb * polyMetal * polySky * ${glsl(LOOK.metalSky)};
        // Crisp stylized directional glint on forged steel & avatar brass/gold accents, plus warm skin terminator wrap.
        #if NUM_DIR_LIGHTS > 0
          vec3 polyKeyDir = directionalLights[0].direction;
          vec3 polyHalfVec = normalize(polyKeyDir + polyView);
          float polyKeyDot = saturate(dot(polyNormal, polyKeyDir));
          float polySpecCore = pow(saturate(dot(polyNormal, polyHalfVec)), 28.0) * polyKeyDot;
          float polyMetalSpec = polySpecCore * polyMetal * ${glsl(LOOK.metalGlint)};
          float polyAccentSpec = pow(saturate(dot(polyNormal, polyHalfVec)), 18.0) * polyKeyDot * polyAccent * polyAvatarMask * ${glsl(LOOK.accentGlint)};
          outgoingLight += directionalLights[0].color * (
            mix(vec3(0.55), diffuseColor.rgb, 0.55) * polyMetalSpec
            + mix(vec3(0.45), diffuseColor.rgb, 0.72) * polyAccentSpec
          ) * mix(0.35, 1.0, polyRamp) * uPolySpecular;
          float polySkinWrap = smoothstep(-0.25, 0.35, dot(polyNormal, polyKeyDir)) * (1.0 - polyKeyDot);
          outgoingLight += diffuseColor.rgb * vec3(0.16, 0.08, 0.05) * polySkin * polyAvatarMask * polySkinWrap * 0.45;
        #endif
        // Stylized low-poly edge bevel highlight from geometric facet normal (dual-neon cyan/magenta on wet cyber stages).
        float polyBevel = clamp(length(fwidth(normalize(vPolyWorldNormal))) * 0.44, 0.0, 0.34) * (1.0 - polyEmits);
        vec3 polyCyberEdgeTint = mix(vec3(0.28, 0.06, 0.26), vec3(0.06, 0.28, 0.34), smoothstep(-0.4, 0.4, vPolyWorldNormal.x + vPolyWorldNormal.z * 0.5));
        vec3 polyEdgeTint = mix(vec3(0.06, 0.07, 0.085), polyCyberEdgeTint, uPolyWetness);
        outgoingLight += (diffuseColor.rgb * mix(0.35, 0.58, polyMetal) + polyEdgeTint) * polyBevel;
        // Rain-slicked wet cyberpunk street specular neon bounce (Synty wet asphalt + anisotropic puddle streaks).
        if (polyWetStreet > 0.001) {
          float polyWetFresnel = pow(1.0 - clamp(dot(polyNormal, polyView), 0.0, 1.0), 2.3);
          vec2 polyCamXZ = normalize(vPolyWorldPos.xz - cameraPosition.xz + vec2(1e-4));
          vec3 polyStreakPos = vec3(vPolyWorldPos.x - polyCamXZ.x * 1.35, 0.0, vPolyWorldPos.z - polyCamXZ.y * 1.35);
          float polyNeonBand = polyNoise3(polyStreakPos * 0.26 + vec3(1.7, 0.0, 3.3));
          vec3 polyNeonRefl = mix(vec3(0.06, 0.68, 0.96), vec3(0.95, 0.14, 0.70), smoothstep(0.30, 0.70, polyNeonBand));
          float polyAmberBand = smoothstep(0.60, 0.84, polyNoise3(polyStreakPos * 0.36 + vec3(9.2, 0.0, 2.1)));
          polyNeonRefl = mix(polyNeonRefl, vec3(1.0, 0.56, 0.14), polyAmberBand * 0.58);
          float polyStreakGlint = 0.78 + 0.42 * smoothstep(0.55, 0.82, polyNoise3(vec3(vPolyWorldPos.xz * 0.9 - polyCamXZ * 2.4, 2.3)));
          outgoingLight += polyNeonRefl * polyWetFresnel * mix(0.15, 0.46, polyWetPuddle) * polyStreakGlint * polyWetStreet * uPolySpecular;
        }
        // Fresnel sky reflection + crisp sun glint on glazed windows & vehicle windshields.
        float polyGlassEdge = 1.0 - clamp(dot(polyNormal, polyView), 0.0, 1.0);
        float polyGlassSky = smoothstep(-0.18, 0.65, reflect(-polyView, polyNormal).y);
        float polyGlassGlint = 0.0;
        #if NUM_DIR_LIGHTS > 0
          vec3 polyHalf = normalize(directionalLights[0].direction + polyView);
          polyGlassGlint = pow(saturate(dot(polyNormal, polyHalf)), 44.0) * 0.65;
        #endif
        outgoingLight += polyEye * polyGlass * (
          vec3(0.18, 0.28, 0.36) * (0.14 + polyGlassSky * (0.48 + 0.52 * polyGlassEdge * polyGlassEdge))
          + vec3(0.95, 0.97, 1.0) * polyGlassGlint
        );
        outgoingLight += polyBase * polyEmits * polyGlowStrength + polyCyberEmit;
        #include <opaque_fragment>`,
    )
    shader.fragmentShader = fragment
  }
  material.customProgramCacheKey = () => LIGHTWEIGHT_LIGHTING ? `${PROGRAM_KEY}-fast` : PROGRAM_KEY
  return material
}

/** Set the scale of the direct specular light (1 is the plain finish, 0 has no sun specular). No shader compile occurs. */
export function setPolyMaterialSpecular(material: MeshStandardMaterial, specular: number): void {
  if (!(specular >= 0 && specular <= 1)) throw new Error(`The specular scale must be in [0, 1], not ${specular}.`)
  stageUniformsOf(material).uPolySpecular.value = specular
}

/** Set metallic region roughness (0.08..1). No shader compile occurs. */
export function setPolyMaterialMetalRoughness(material: MeshStandardMaterial, roughness: number): void {
  if (!(roughness >= 0.08 && roughness <= 1)) throw new Error(`Metal roughness must be in [0.08, 1], not ${roughness}.`)
  stageUniformsOf(material).uPolyMetalRoughness.value = roughness
}

/** Set world-space procedural micro-grain strength (0 = flat, 1 = standard patina). No shader compile occurs. */
export function setPolyMaterialGrain(material: MeshStandardMaterial, strength: number): void {
  if (!(strength >= 0 && strength <= 1)) throw new Error(`Grain strength must be in [0, 1], not ${strength}.`)
  stageUniformsOf(material).uPolyGrain.value = strength
}

/** Set rain-slicked neon street wetness & dual-neon edge rim strength (0 = dry, 1 = Cyberpunk wet night). */
export function setPolyMaterialWetness(material: MeshStandardMaterial, wetness: number): void {
  if (!(wetness >= 0 && wetness <= 1)) throw new Error(`Wetness must be in [0, 1], not ${wetness}.`)
  stageUniformsOf(material).uPolyWetness.value = wetness
}

/** Set interior darkening AABB volumes and overall blend weight (1 = roofs on, ~0.35 = cutaway). No shader compile occurs. */
export function setPolyMaterialInteriorVolumes(
  material: MeshStandardMaterial,
  volumes: readonly PolyInteriorVolume[] | undefined,
  weight = 1,
): void {
  const uniforms = stageUniformsOf(material)
  const list = volumes ?? []
  const count = Math.min(list.length, MAX_INTERIOR_VOLUMES)
  uniforms.uInteriorCount.value = count
  uniforms.uInteriorWeight.value = Math.max(0, Math.min(1, weight))
  for (let i = 0; i < count; i++) {
    const vol = list[i]!
    uniforms.uInteriorMin.value[i]!.set(...vol.min)
    uniforms.uInteriorMax.value[i]!.set(...vol.max)
    uniforms.uInteriorShade.value[i] = vol.shade ?? 0.48
  }
}

/**
 * Shared material for statically merged world props. Every lighting, rim, metal, glass, specular,
 * procedural grain, interior-volume, and emissive term matches `createPolyMaterial()`, except the
 * resolved linear palette color and optics (`glass`, per-vertex `glowStrength`) come from baked
 * vertex attributes (`aPolyBase`, `aPolyOptics`) so props with different palettes share one draw call.
 */
export function createMergedPolyMaterial(): MeshStandardMaterial {
  const uniforms = makeStageUniforms(1)
  const material = new MeshStandardMaterial({ color: 0xffffff, metalness: 0, roughness: 0.82, side: FrontSide })
  material.name = 'Poly_Atlas_Merged_Mat'
  material.userData.polyUniforms = uniforms
  material.onBeforeCompile = (shader) => {
    attachStageUniforms(shader.uniforms, uniforms)
    let vertex = inject(
      shader.vertexShader,
      '#include <common>',
      '#include <common>\nattribute vec3 aPolyBase;\nattribute vec2 aPolyOptics;\nvarying vec2 vPolyUv;\nvarying vec3 vPolyBase;\nvarying vec2 vPolyOptics;\nvarying vec3 vPolyWorldPos;\nvarying vec3 vPolyWorldNormal;',
    )
    vertex = inject(
      vertex,
      '#include <begin_vertex>',
      '#include <begin_vertex>\nvPolyUv = uv;\nvPolyBase = aPolyBase;\nvPolyOptics = aPolyOptics;\nvPolyWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvPolyWorldNormal = normalize(mat3(modelMatrix) * objectNormal);',
    )
    shader.vertexShader = vertex

    let fragment = inject(
      shader.fragmentShader,
      '#include <common>',
      `#include <common>\nvarying vec2 vPolyUv;\nvarying vec3 vPolyBase;\nvarying vec2 vPolyOptics;\n${STAGE_FRAGMENT_HELPERS}`,
    )
    fragment = inject(
      fragment,
      '#include <lights_fragment_end>',
      `#include <lights_fragment_end>
        float polyInterior = uInteriorCount > 0 ? polyInteriorFactor(vPolyWorldPos) : 1.0;
        // Subtle baked-GI vertical gradient on outdoor walls (warm earth bounce near base, airy sky lift near crowns).
        float polyWallH = smoothstep(0.4, 9.5, vPolyWorldPos.y);
        vec3 polyWallBounce = mix(vec3(1.03, 1.00, 0.96), vec3(1.04, 1.05, 1.08), polyWallH);
        reflectedLight.indirectDiffuse *= mix(vec3(1.0), polyWallBounce, polyWallMask * 0.65);
        reflectedLight.directDiffuse *= polyInterior;
        reflectedLight.indirectDiffuse *= polyInterior;
        reflectedLight.directSpecular *= uPolySpecular * polyInterior;`,
    )
    fragment = inject(fragment, '#include <normal_fragment_maps>', BUMP_NORMAL_SNIPPET)
    fragment = inject(
      fragment,
      '#include <color_fragment>',
      `#include <color_fragment>
        int polyRegion = int(clamp(floor(vPolyUv.x * 7.0), 0.0, 6.0));
        float polyRamp = clamp((vPolyUv.y - ${glsl(SHADE.uvMin)}) / ${glsl(SHADE.uvMax - SHADE.uvMin)}, 0.0, 1.0);
        float polySkin = polyRegion == 0 ? 1.0 : 0.0;
        float polyHair = polyRegion == 1 ? 1.0 : 0.0;
        float polyLeather = polyRegion == 3 ? 1.0 : 0.0;
        float polyAccent = polyRegion == 4 ? 1.0 : 0.0;
        float polyMetal = polyRegion == 5 ? 1.0 : 0.0;
        float polyEye = polyRegion == 6 ? 1.0 : 0.0;
        float polyAvatarMask = 1.0 - step(0.01, uPolyGrain);
        float polyGlass = vPolyOptics.x;
        float polyGlowStrength = vPolyOptics.y;
        float polyEmits = step(0.0001, polyGlowStrength);
        vec3 polyBase = vPolyBase;
        float polyLuma = dot(polyBase, vec3(0.2126, 0.7152, 0.0722));
        polyBase += ${LOOK.darkFloor} * (1.0 - smoothstep(0.0, ${glsl(LOOK.darkFloorLuma)}, polyLuma));
        diffuseColor.rgb = polyBase * mix(${glsl(SHADE.dark)}, ${glsl(SHADE.bright)}, polyRamp) * mix(1.0, ${glsl(LOOK.metalBoost)}, polyMetal);
        // Deepen non-emissive human avatar eye hues (navy/emerald/brown) toward Synty dark-ink while keeping neon cyber eyes vibrant.
        float polyHumanEye = polyEye * polyAvatarMask * (1.0 - polyEmits) * (1.0 - smoothstep(0.16, 0.24, polyLuma));
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 0.32, polyHumanEye);
        ${PROCEDURAL_GRAIN_SNIPPET}`,
    )
    fragment = inject(
      fragment,
      '#include <metalnessmap_fragment>',
      `#include <metalnessmap_fragment>
        float polyBaseRough = ${glsl(LOOK.clothRoughness)};
        polyBaseRough = mix(polyBaseRough, ${glsl(LOOK.skinRoughness)}, polySkin * polyAvatarMask);
        polyBaseRough = mix(polyBaseRough, ${glsl(LOOK.hairRoughness)}, polyHair * polyAvatarMask);
        polyBaseRough = mix(polyBaseRough, ${glsl(LOOK.leatherRoughness)}, polyLeather * polyAvatarMask);
        polyBaseRough = mix(polyBaseRough, ${glsl(LOOK.accentRoughness)}, polyAccent * polyAvatarMask);
        float polyNonMetalRough = clamp(polyBaseRough + polyDetailRough, 0.44, 0.98);
        polyNonMetalRough = mix(polyNonMetalRough, clamp(0.54 + polyDetailRough, 0.34, 0.86), polyCyberWall);
        polyNonMetalRough = mix(polyNonMetalRough, mix(0.34, 0.09, polyWetPuddle), polyWetStreet);
        float polyMetalRough = clamp(uPolyMetalRoughness, 0.14, 0.96);
        float polyEyeRough = mix(${glsl(LOOK.eyeRoughness)}, 0.12, step(0.1, polyGlass));
        roughnessFactor = mix(mix(polyNonMetalRough, polyMetalRough, polyMetal), polyEyeRough, polyEye);
        metalnessFactor = mix(metalnessFactor, ${glsl(LOOK.accentMetalness)}, polyAccent * polyAvatarMask);
        metalnessFactor = mix(metalnessFactor, 0.14, polyCyberWall);
        metalnessFactor = mix(metalnessFactor, 0.24, polyWetPuddle);
        metalnessFactor = mix(metalnessFactor, ${glsl(LOOK.metalness)}, polyMetal);`,
    )
    fragment = inject(fragment, '#include <fog_fragment>', AERIAL_FOG_SNIPPET)
    fragment = inject(
      fragment,
      '#include <tonemapping_fragment>',
      `vec3 polyUntoned = gl_FragColor.rgb;
        #include <tonemapping_fragment>
        gl_FragColor.rgb = mix(gl_FragColor.rgb, min(polyUntoned, vec3(1.0)), polyEmits);`,
    )
    if (LIGHTWEIGHT_LIGHTING) {
      fragment = inject(fragment, '#include <lights_physical_pars_fragment>', DIFFUSE_LIGHTING)
      shader.fragmentShader = inject(fragment, '#include <opaque_fragment>', SIMPLE_FINISH)
      return
    }

    fragment = inject(
      fragment,
      '#include <opaque_fragment>',
      `vec3 polyView = normalize(vViewPosition);
        vec3 polyNormal = normalize(normal);
        float polyRim = pow(1.0 - clamp(dot(polyNormal, polyView), 0.0, 1.0), ${glsl(LOOK.rimPower)});
        float polyRimMask = mix(0.42, 1.0, smoothstep(-0.35, 0.65, vPolyWorldNormal.y));
        vec3 polyCyberRimCol = mix(vec3(0.46, 0.10, 0.44), vec3(0.08, 0.48, 0.58), smoothstep(-0.45, 0.45, vPolyWorldNormal.x - vPolyWorldNormal.z * 0.35));
        vec3 polyRimColor = mix(${LOOK.rimTint}, polyCyberRimCol * mix(0.68, 1.35, polyAvatarMask), uPolyWetness);
        outgoingLight += (diffuseColor.rgb * 0.68 + polyRimColor) * polyRim * ${glsl(LOOK.rimStrength)} * polyRimMask;
        float polySky = smoothstep(-0.25, 0.9, reflect(-polyView, polyNormal).y);
        outgoingLight += diffuseColor.rgb * polyMetal * polySky * ${glsl(LOOK.metalSky)};
        // Crisp stylized directional glint on forged steel & avatar brass/gold accents, plus warm skin terminator wrap.
        #if NUM_DIR_LIGHTS > 0
          vec3 polyKeyDir = directionalLights[0].direction;
          vec3 polyHalfVec = normalize(polyKeyDir + polyView);
          float polyKeyDot = saturate(dot(polyNormal, polyKeyDir));
          float polySpecCore = pow(saturate(dot(polyNormal, polyHalfVec)), 28.0) * polyKeyDot;
          float polyMetalSpec = polySpecCore * polyMetal * ${glsl(LOOK.metalGlint)};
          float polyAccentSpec = pow(saturate(dot(polyNormal, polyHalfVec)), 18.0) * polyKeyDot * polyAccent * polyAvatarMask * ${glsl(LOOK.accentGlint)};
          outgoingLight += directionalLights[0].color * (
            mix(vec3(0.55), diffuseColor.rgb, 0.55) * polyMetalSpec
            + mix(vec3(0.45), diffuseColor.rgb, 0.72) * polyAccentSpec
          ) * mix(0.35, 1.0, polyRamp) * uPolySpecular;
          float polySkinWrap = smoothstep(-0.25, 0.35, dot(polyNormal, polyKeyDir)) * (1.0 - polyKeyDot);
          outgoingLight += diffuseColor.rgb * vec3(0.16, 0.08, 0.05) * polySkin * polyAvatarMask * polySkinWrap * 0.45;
        #endif
        // Stylized low-poly edge bevel highlight from geometric facet normal (dual-neon cyan/magenta on wet cyber stages).
        float polyBevel = clamp(length(fwidth(normalize(vPolyWorldNormal))) * 0.44, 0.0, 0.34) * (1.0 - polyEmits);
        vec3 polyCyberEdgeTint = mix(vec3(0.28, 0.06, 0.26), vec3(0.06, 0.28, 0.34), smoothstep(-0.4, 0.4, vPolyWorldNormal.x + vPolyWorldNormal.z * 0.5));
        vec3 polyEdgeTint = mix(vec3(0.06, 0.07, 0.085), polyCyberEdgeTint, uPolyWetness);
        outgoingLight += (diffuseColor.rgb * mix(0.35, 0.58, polyMetal) + polyEdgeTint) * polyBevel;
        // Rain-slicked wet cyberpunk street specular neon bounce (Synty wet asphalt + anisotropic puddle streaks).
        if (polyWetStreet > 0.001) {
          float polyWetFresnel = pow(1.0 - clamp(dot(polyNormal, polyView), 0.0, 1.0), 2.3);
          vec2 polyCamXZ = normalize(vPolyWorldPos.xz - cameraPosition.xz + vec2(1e-4));
          vec3 polyStreakPos = vec3(vPolyWorldPos.x - polyCamXZ.x * 1.35, 0.0, vPolyWorldPos.z - polyCamXZ.y * 1.35);
          float polyNeonBand = polyNoise3(polyStreakPos * 0.26 + vec3(1.7, 0.0, 3.3));
          vec3 polyNeonRefl = mix(vec3(0.06, 0.68, 0.96), vec3(0.95, 0.14, 0.70), smoothstep(0.30, 0.70, polyNeonBand));
          float polyAmberBand = smoothstep(0.60, 0.84, polyNoise3(polyStreakPos * 0.36 + vec3(9.2, 0.0, 2.1)));
          polyNeonRefl = mix(polyNeonRefl, vec3(1.0, 0.56, 0.14), polyAmberBand * 0.58);
          float polyStreakGlint = 0.78 + 0.42 * smoothstep(0.55, 0.82, polyNoise3(vec3(vPolyWorldPos.xz * 0.9 - polyCamXZ * 2.4, 2.3)));
          outgoingLight += polyNeonRefl * polyWetFresnel * mix(0.15, 0.46, polyWetPuddle) * polyStreakGlint * polyWetStreet * uPolySpecular;
        }
        // Fresnel sky reflection + crisp sun glint on glazed windows & vehicle windshields.
        float polyGlassEdge = 1.0 - clamp(dot(polyNormal, polyView), 0.0, 1.0);
        float polyGlassSky = smoothstep(-0.18, 0.65, reflect(-polyView, polyNormal).y);
        float polyGlassGlint = 0.0;
        #if NUM_DIR_LIGHTS > 0
          vec3 polyHalf = normalize(directionalLights[0].direction + polyView);
          polyGlassGlint = pow(saturate(dot(polyNormal, polyHalf)), 44.0) * 0.65;
        #endif
        outgoingLight += polyEye * polyGlass * (
          vec3(0.18, 0.28, 0.36) * (0.14 + polyGlassSky * (0.48 + 0.52 * polyGlassEdge * polyGlassEdge))
          + vec3(0.95, 0.97, 1.0) * polyGlassGlint
        );
        outgoingLight += polyBase * polyEmits * polyGlowStrength + polyCyberEmit;
        #include <opaque_fragment>`,
    )
    shader.fragmentShader = fragment
  }
  material.customProgramCacheKey = () => LIGHTWEIGHT_LIGHTING ? `${PROGRAM_KEY}-merged-fast` : `${PROGRAM_KEY}-merged`
  return material
}

/**
 * Shared additive translucent material for holograms, energy fields, and ritual flames merged
 * into a single translucent static chunk (`+1` draw call per layout). Reads per-vertex `aPolyBase`
 * and `aPolyOptics` (`x = opacity`, `y = fresnel boost`) with subtle horizontal scanlines and
 * crisp Fresnel rim brightening.
 */
export function createMergedTranslucentPolyMaterial(): MeshBasicMaterial {
  const material = new MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    side: DoubleSide,
    toneMapped: false,
  })
  material.name = 'Poly_Atlas_Translucent_Mat'
  material.onBeforeCompile = (shader) => {
    let vertex = inject(
      shader.vertexShader,
      '#include <common>',
      '#include <common>\nattribute vec3 aPolyBase;\nattribute vec2 aPolyOptics;\nvarying vec3 vPolyBase;\nvarying vec2 vPolyOptics;\nvarying vec3 vHoloViewNormal;\nvarying vec3 vHoloViewPos;\nvarying vec3 vHoloWorldPos;',
    )
    vertex = inject(
      vertex,
      '#include <begin_vertex>',
      '#include <begin_vertex>\nvPolyBase = aPolyBase;\nvPolyOptics = aPolyOptics;\nvHoloWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvHoloViewNormal = normalize(normalMatrix * normal);\nvHoloViewPos = -(modelViewMatrix * vec4(transformed, 1.0)).xyz;',
    )
    shader.vertexShader = vertex

    let fragment = inject(
      shader.fragmentShader,
      '#include <common>',
      '#include <common>\nvarying vec3 vPolyBase;\nvarying vec2 vPolyOptics;\nvarying vec3 vHoloViewNormal;\nvarying vec3 vHoloViewPos;\nvarying vec3 vHoloWorldPos;',
    )
    fragment = inject(
      fragment,
      '#include <color_fragment>',
      `#include <color_fragment>
        vec3 holoN = normalize(vHoloViewNormal);
        vec3 holoV = normalize(vHoloViewPos);
        float holoRim = pow(1.0 - abs(dot(holoN, holoV)), 1.65);
        float holoScan = 0.88 + 0.12 * sin(vHoloWorldPos.y * 34.0);
        float holoOpacity = clamp(vPolyOptics.x, 0.1, 0.95);
        float holoFresnel = vPolyOptics.y;
        diffuseColor.rgb = vPolyBase * (0.85 + holoRim * holoFresnel) * holoScan;
        diffuseColor.a = clamp(holoOpacity + holoRim * 0.35, 0.15, 0.98);`,
    )
    shader.fragmentShader = fragment
  }
  material.customProgramCacheKey = () => `${PROGRAM_KEY}-translucent`
  return material
}

/** Change the palette colors in place. No shader compile occurs. */
export function updatePolyMaterialPalette(material: MeshStandardMaterial, palette: PaletteColors): void {
  const colors = uniformsOf(material).uPolyPalette.value
  PALETTE_REGIONS.forEach((region, index) => colors[index]!.set(palette[region] ?? '#1f2634'))
}

export interface BlobShadowResources {
  /** Unit square on the XZ plane. Scale it to the footprint of the object. */
  geometry: PlaneGeometry
  material: MeshBasicMaterial
}

let blobShadow: BlobShadowResources | undefined

/** One radial-gradient texture and one quad for all blob shadows (performance rule P2). */
export function getSharedBlobShadowResources(): BlobShadowResources {
  if (blobShadow) return blobShadow
  const size = 64
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const context = canvas.getContext('2d')!
  const gradient = context.createRadialGradient(size / 2, size / 2, 2, size / 2, size / 2, size / 2)
  gradient.addColorStop(0, 'rgba(6, 9, 16, 0.50)')
  gradient.addColorStop(0.55, 'rgba(6, 9, 16, 0.25)')
  gradient.addColorStop(1, 'rgba(6, 9, 16, 0)')
  context.fillStyle = gradient
  context.fillRect(0, 0, size, size)
  const texture = new CanvasTexture(canvas)
  const geometry = new PlaneGeometry(1, 1)
  geometry.rotateX(-Math.PI / 2)
  const material = new MeshBasicMaterial({ map: texture, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1 })
  blobShadow = { geometry, material }
  return blobShadow
}
