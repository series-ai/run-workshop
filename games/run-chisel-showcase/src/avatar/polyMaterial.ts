import { CanvasTexture, Color, FrontSide, MeshBasicMaterial, MeshStandardMaterial, PlaneGeometry, Vector3 } from 'three'
import { COLOR_DIRECTION } from '@chisel/contracts/colorDirection'
import { PALETTE_REGIONS, type PaletteColors } from '@chisel/contracts/palette'

/**
 * 7-region UV palette shader (visual rule S3).
 *   uv.x selects one of seven palette colors (skin, hair, primary, secondary, accent, metal, eye).
 *   uv.y is a baked shade ramp: 0.15 is the darkest value and 0.85 is the brightest value.
 * The shader cache reuses the same material code for each palette and finish.
 * The material draws front faces only. Open cloth has a modelled inner lining (see polykit.py).
 */

const PROGRAM_KEY = 'run-chisel-atlas-v4'
const LIGHTWEIGHT_LIGHTING = new URLSearchParams(globalThis.location?.search).get('lighting') === 'fast'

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

/**
 * Look constants of the shared program. Every value is a GLSL literal, so all materials compile
 * to one program.
 *   darkFloor:  linear RGB that the shader adds to very dark palette colors. Dark leather, fur and
 *               chitin then keep visible facets against a dark background.
 *   rim:        view-space rim. A facet that turns away from the camera gets a cool edge value.
 *   metal:      the metal region has lower roughness and a vertical studio reflection.
 */
const LOOK = {
  darkFloor: 'vec3(0.020, 0.022, 0.030)',
  darkFloorLuma: 0.1,
  rimStrength: 0.62,
  rimPower: 2.6,
  rimTint: 'vec3(0.030, 0.040, 0.060)',
  metalBoost: 1.18,
  metalRoughness: 0.34,
  metalness: 0.25,
  metalSky: 0.5,
  eyeRoughness: 0.26,
} as const

const glsl = (value: number) => value.toFixed(8)
const SHADE = COLOR_DIRECTION.shade

interface PolySpecularUniforms {
  /** Scale of the direct specular light. 1 is the plain finish; a lower value is a matte finish. */
  uPolySpecular: { value: number }
}

interface PolyUniforms extends PolySpecularUniforms {
  uPolyPalette: { value: Color[] }
}

export interface PolyOptics {
  /** Use the eye region for glazing on this prop. */
  glass?: number
  /**
   * Palette region that emits light on a fixture. The shader adds `strength` times the region color
   * to the lit color, and the region skips tone mapping, so a saturated sign keeps its hue.
   */
  glow?: { region: keyof PaletteColors; strength: number }
}

function uniformsOf(material: MeshStandardMaterial): PolyUniforms {
  const uniforms = material.userData.polyUniforms as Partial<PolyUniforms> | undefined
  if (!uniforms?.uPolyPalette || !uniforms.uPolySpecular) {
    throw new Error('This material is not a poly palette material. Make it with createPolyMaterial().')
  }
  return uniforms as PolyUniforms
}

function specularUniformOf(material: MeshStandardMaterial): PolySpecularUniforms {
  const uniforms = material.userData.polyUniforms as Partial<PolySpecularUniforms> | undefined
  if (!uniforms?.uPolySpecular) {
    throw new Error('This material is not a poly material. Make it with createPolyMaterial() or createMergedPolyMaterial().')
  }
  return uniforms as PolySpecularUniforms
}

/** Replace one shader chunk. A missing chunk is an error: a silent miss gives a wrong look. */
function inject(source: string, chunk: string, replacement: string): string {
  if (!source.includes(chunk)) throw new Error(`The three.js shader has no "${chunk}" chunk for the poly palette shader.`)
  return source.replace(chunk, replacement)
}

export function createPolyMaterial(palette: PaletteColors, optics?: PolyOptics): MeshStandardMaterial {
  const uniforms: PolyUniforms = {
    uPolyPalette: { value: PALETTE_REGIONS.map((region) => new Color(palette[region] ?? '#1f2634')) },
    uPolySpecular: { value: 1 },
  }
  const material = new MeshStandardMaterial({ color: 0xffffff, metalness: 0, roughness: 0.82, side: FrontSide })
  material.name = 'Poly_Atlas_Mat'
  material.userData.polyUniforms = uniforms
  const glowRegion = optics?.glow ? PALETTE_REGIONS.indexOf(optics.glow.region) : -1
  const polyOptics = new Vector3(optics?.glass ?? 0, optics?.glow?.strength ?? 0, glowRegion)
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uPolyPalette = uniforms.uPolyPalette
    shader.uniforms.uPolyOptics = { value: polyOptics }
    shader.uniforms.uPolySpecular = uniforms.uPolySpecular
    let vertex = inject(shader.vertexShader, '#include <common>', '#include <common>\nvarying vec2 vPolyUv;')
    vertex = inject(vertex, '#include <begin_vertex>', '#include <begin_vertex>\nvPolyUv = uv;')
    shader.vertexShader = vertex

    let fragment = inject(
      shader.fragmentShader,
      '#include <common>',
      '#include <common>\nuniform vec3 uPolyPalette[7];\nuniform vec3 uPolyOptics;\nuniform float uPolySpecular;\nvarying vec2 vPolyUv;',
    )
    // The sun and rim lights make a white sheen on a large flat face at a grazing view. A matte
    // finish scales the direct specular down. It is a uniform, so every finish shares one program.
    fragment = inject(
      fragment,
      '#include <lights_fragment_end>',
      `#include <lights_fragment_end>
        reflectedLight.directSpecular *= uPolySpecular;`,
    )
    fragment = inject(
      fragment,
      '#include <color_fragment>',
      `#include <color_fragment>
        int polyRegion = int(clamp(floor(vPolyUv.x * 7.0), 0.0, 6.0));
        float polyRamp = clamp((vPolyUv.y - ${glsl(SHADE.uvMin)}) / ${glsl(SHADE.uvMax - SHADE.uvMin)}, 0.0, 1.0);
        float polyMetal = polyRegion == 5 ? 1.0 : 0.0;
        float polyEye = polyRegion == 6 ? 1.0 : 0.0;
        float polyGlass = uPolyOptics.x;
        float polyGlowStrength = uPolyOptics.y;
        // 1 on the emissive region of a fixture. uPolyOptics.z is -1 when the material emits no light.
        float polyEmits = (1.0 - step(0.5, abs(float(polyRegion) - uPolyOptics.z))) * step(0.0001, polyGlowStrength);
        vec3 polyBase = uPolyPalette[polyRegion];
        float polyLuma = dot(polyBase, vec3(0.2126, 0.7152, 0.0722));
        polyBase += ${LOOK.darkFloor} * (1.0 - smoothstep(0.0, ${glsl(LOOK.darkFloorLuma)}, polyLuma));
        diffuseColor.rgb = polyBase * mix(${glsl(SHADE.dark)}, ${glsl(SHADE.bright)}, polyRamp) * mix(1.0, ${glsl(LOOK.metalBoost)}, polyMetal);`,
    )
    fragment = inject(
      fragment,
      '#include <metalnessmap_fragment>',
      `#include <metalnessmap_fragment>
        roughnessFactor = mix(mix(roughnessFactor, ${glsl(LOOK.metalRoughness)}, polyMetal), ${glsl(LOOK.eyeRoughness)}, polyEye);
        metalnessFactor = mix(metalnessFactor, ${glsl(LOOK.metalness)}, polyMetal);`,
    )
    // The emissive region skips tone mapping: neutral tone mapping turns a bright saturated color to white.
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
        outgoingLight += (diffuseColor.rgb * 0.75 + ${LOOK.rimTint}) * polyRim * ${glsl(LOOK.rimStrength)};
        float polySky = smoothstep(-0.25, 0.9, reflect(-polyView, polyNormal).y);
        outgoingLight += diffuseColor.rgb * polyMetal * polySky * ${glsl(LOOK.metalSky)};
        outgoingLight += polyBase * polyEmits * polyGlowStrength;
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
  specularUniformOf(material).uPolySpecular.value = specular
}

/**
 * Shared material for statically merged world props. Every lighting, rim, metal, glass, specular and
 * emissive term matches `createPolyMaterial()`, except the resolved linear palette color and
 * optics (`glass`, `glowStrength`) come from per-vertex attributes (`aPolyBase`, `aPolyOptics`)
 * baked at merge time so props with different palettes share one material and one draw call.
 */
export function createMergedPolyMaterial(): MeshStandardMaterial {
  const uniforms: PolySpecularUniforms = { uPolySpecular: { value: 1 } }
  const material = new MeshStandardMaterial({ color: 0xffffff, metalness: 0, roughness: 0.82, side: FrontSide })
  material.name = 'Poly_Atlas_Merged_Mat'
  material.userData.polyUniforms = uniforms
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uPolySpecular = uniforms.uPolySpecular
    let vertex = inject(
      shader.vertexShader,
      '#include <common>',
      '#include <common>\nattribute vec3 aPolyBase;\nattribute vec2 aPolyOptics;\nvarying vec2 vPolyUv;\nvarying vec3 vPolyBase;\nvarying vec2 vPolyOptics;',
    )
    vertex = inject(
      vertex,
      '#include <begin_vertex>',
      '#include <begin_vertex>\nvPolyUv = uv;\nvPolyBase = aPolyBase;\nvPolyOptics = aPolyOptics;',
    )
    shader.vertexShader = vertex

    let fragment = inject(
      shader.fragmentShader,
      '#include <common>',
      '#include <common>\nuniform float uPolySpecular;\nvarying vec2 vPolyUv;\nvarying vec3 vPolyBase;\nvarying vec2 vPolyOptics;',
    )
    fragment = inject(
      fragment,
      '#include <lights_fragment_end>',
      `#include <lights_fragment_end>
        reflectedLight.directSpecular *= uPolySpecular;`,
    )
    fragment = inject(
      fragment,
      '#include <color_fragment>',
      `#include <color_fragment>
        int polyRegion = int(clamp(floor(vPolyUv.x * 7.0), 0.0, 6.0));
        float polyRamp = clamp((vPolyUv.y - ${glsl(SHADE.uvMin)}) / ${glsl(SHADE.uvMax - SHADE.uvMin)}, 0.0, 1.0);
        float polyMetal = polyRegion == 5 ? 1.0 : 0.0;
        float polyEye = polyRegion == 6 ? 1.0 : 0.0;
        float polyGlass = vPolyOptics.x;
        float polyGlowStrength = vPolyOptics.y;
        float polyEmits = step(0.0001, polyGlowStrength);
        vec3 polyBase = vPolyBase;
        float polyLuma = dot(polyBase, vec3(0.2126, 0.7152, 0.0722));
        polyBase += ${LOOK.darkFloor} * (1.0 - smoothstep(0.0, ${glsl(LOOK.darkFloorLuma)}, polyLuma));
        diffuseColor.rgb = polyBase * mix(${glsl(SHADE.dark)}, ${glsl(SHADE.bright)}, polyRamp) * mix(1.0, ${glsl(LOOK.metalBoost)}, polyMetal);`,
    )
    fragment = inject(
      fragment,
      '#include <metalnessmap_fragment>',
      `#include <metalnessmap_fragment>
        roughnessFactor = mix(mix(roughnessFactor, ${glsl(LOOK.metalRoughness)}, polyMetal), ${glsl(LOOK.eyeRoughness)}, polyEye);
        metalnessFactor = mix(metalnessFactor, ${glsl(LOOK.metalness)}, polyMetal);`,
    )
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
        outgoingLight += (diffuseColor.rgb * 0.75 + ${LOOK.rimTint}) * polyRim * ${glsl(LOOK.rimStrength)};
        float polySky = smoothstep(-0.25, 0.9, reflect(-polyView, polyNormal).y);
        outgoingLight += diffuseColor.rgb * polyMetal * polySky * ${glsl(LOOK.metalSky)};
        outgoingLight += polyBase * polyEmits * polyGlowStrength;
        #include <opaque_fragment>`,
    )
    shader.fragmentShader = fragment
  }
  material.customProgramCacheKey = () => LIGHTWEIGHT_LIGHTING ? `${PROGRAM_KEY}-merged-fast` : `${PROGRAM_KEY}-merged`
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
  const context = canvas.getContext('2d')
  if (!context) throw new Error('A 2D canvas is necessary for the blob shadow texture.')
  const gradient = context.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2)
  gradient.addColorStop(0, 'rgba(0, 0, 0, 0.62)')
  gradient.addColorStop(0.55, 'rgba(0, 0, 0, 0.3)')
  gradient.addColorStop(1, 'rgba(0, 0, 0, 0)')
  context.fillStyle = gradient
  context.fillRect(0, 0, size, size)
  const geometry = new PlaneGeometry(1, 1)
  geometry.rotateX(-Math.PI / 2)
  const material = new MeshBasicMaterial({
    map: new CanvasTexture(canvas),
    transparent: true,
    depthWrite: false,
    toneMapped: false,
  })
  blobShadow = { geometry, material }
  return blobShadow
}
