import { useFrame, useThree } from '@react-three/fiber'
import { useEffect, useMemo } from 'react'
import { HalfFloatType, Vector2, WebGLRenderTarget } from 'three'
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js'
import { GTAOPass } from 'three/examples/jsm/postprocessing/GTAOPass.js'
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js'
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js'
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js'
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js'
import type { StageContext } from './stageLook'

interface PackPostConfig {
  aoIntensity: number
  bloomStrength: number
  bloomRadius: number
  bloomThreshold: number
  contrast: number
  saturation: number
  vibrance: number
  vignette: number
  warmth: number
  shadowLift: number
}

// Tuned for TRUE LINEAR HDR input (GTAO contact crevices -> UnrealBloom -> OutputPass -> sRGB filmic grade).
const POST_CONFIG: Record<StageContext, PackPostConfig> = {
  medieval: { aoIntensity: 0.62, bloomStrength: 0.28, bloomRadius: 0.68, bloomThreshold: 0.98, contrast: 1.05, saturation: 1.03, vibrance: 0.14, vignette: 0.13, warmth: 0.042, shadowLift: 0.014 },
  ww2: { aoIntensity: 0.68, bloomStrength: 0.25, bloomRadius: 0.46, bloomThreshold: 0.94, contrast: 1.08, saturation: 1.00, vibrance: 0.08, vignette: 0.22, warmth: 0.026, shadowLift: 0.005 },
  sim: { aoIntensity: 0.54, bloomStrength: 0.21, bloomRadius: 0.42, bloomThreshold: 0.95, contrast: 1.07, saturation: 1.15, vibrance: 0.16, vignette: 0.09, warmth: 0.026, shadowLift: 0.018 },
  cyberpunk: { aoIntensity: 0.72, bloomStrength: 0.36, bloomRadius: 0.54, bloomThreshold: 0.90, contrast: 1.08, saturation: 1.18, vibrance: 0.16, vignette: 0.20, warmth: -0.008, shadowLift: 0.015 },
  monsters: { aoIntensity: 0.64, bloomStrength: 0.46, bloomRadius: 0.50, bloomThreshold: 0.78, contrast: 1.06, saturation: 1.06, vibrance: 0.05, vignette: 0.20, warmth: 0.012, shadowLift: 0.004 },
  space: { aoIntensity: 0.58, bloomStrength: 0.34, bloomRadius: 0.52, bloomThreshold: 0.86, contrast: 1.07, saturation: 1.14, vibrance: 0.14, vignette: 0.16, warmth: -0.006, shadowLift: 0.014 },
  school: { aoIntensity: 0.50, bloomStrength: 0.20, bloomRadius: 0.44, bloomThreshold: 0.96, contrast: 1.05, saturation: 1.12, vibrance: 0.15, vignette: 0.08, warmth: 0.032, shadowLift: 0.018 },
  all: { aoIntensity: 0.42, bloomStrength: 0.15, bloomRadius: 0.35, bloomThreshold: 1.05, contrast: 1.03, saturation: 1.03, vibrance: 0.05, vignette: 0.08, warmth: 0.0, shadowLift: 0.004 },
}

const GRADE_SHADER = {
  uniforms: {
    tDiffuse: { value: null },
    uContrast: { value: 1.04 },
    uSaturation: { value: 1.04 },
    uVibrance: { value: 0.08 },
    uVignette: { value: 0.14 },
    uWarmth: { value: 0.02 },
    uShadowLift: { value: 0.008 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uContrast;
    uniform float uSaturation;
    uniform float uVibrance;
    uniform float uVignette;
    uniform float uWarmth;
    uniform float uShadowLift;
    varying vec2 vUv;

    void main() {
      vec4 tex = texture2D(tDiffuse, vUv);
      vec3 c = tex.rgb;
      // Soft filmic contrast with highlight shoulder rolloff (keeps sunlit limestone creamy, never hard-clipped).
      vec3 sCurve = c * c * (3.0 - 2.0 * c);
      c = mix(c, sCurve, clamp((uContrast - 1.0) * 3.0, 0.0, 0.45));
      // Subtle painterly cool lavender-mauve shadow lift so deep shadows read airy like Synty rather than muddy black.
      float luma = dot(c, vec3(0.2126, 0.7152, 0.0722));
      float shadowMask = pow(1.0 - clamp(luma, 0.0, 1.0), 2.4);
      c += vec3(0.96, 0.84, 1.24) * uShadowLift * shadowMask;
      // Split-tone grade: warm golden-apricot highlights against soft lavender-slate shadows.
      vec3 warmTint = vec3(1.0 + uWarmth, 1.0 + uWarmth * 0.34, 1.0 - uWarmth * 0.62);
      vec3 coolTint = vec3(1.0 - abs(uWarmth) * 0.18, 1.0 - abs(uWarmth) * 0.10, 1.0 + abs(uWarmth) * 0.44);
      c *= mix(coolTint, warmTint, smoothstep(0.18, 0.78, luma));
      // Perceptual vibrance + gentle saturation (lifts muted limestone & sky without oversaturating green lawns).
      float cMax = max(c.r, max(c.g, c.b));
      float cMin = min(c.r, min(c.g, c.b));
      float sat = cMax - cMin;
      float luma2 = dot(c, vec3(0.2126, 0.7152, 0.0722));
      float vibAmt = uSaturation + uVibrance * (1.0 - clamp(sat * 1.6, 0.0, 1.0));
      c = mix(vec3(luma2), c, vibAmt);
      vec2 d = vUv - 0.5;
      float vig = 1.0 - dot(d, d) * uVignette * 1.75;
      c *= clamp(vig, 0.82, 1.0);
      gl_FragColor = vec4(clamp(c, 0.0, 1.0), tex.a);
    }
  `,
}

/**
 * Desktop route post-processing pipeline:
 *   RenderPass -> GTAOPass (real-time contact AO) -> UnrealBloomPass -> OutputPass -> GradePass.
 * Strictly gated to desktop route views (`width > 640`) so S23 Ultra mobile stays `postProcessing: false`.
 */
export function StagePostProcessing({ context }: { context: StageContext }) {
  const gl = useThree((s) => s.gl)
  const scene = useThree((s) => s.scene)
  const camera = useThree((s) => s.camera)
  const size = useThree((s) => s.size)
  const cfg = POST_CONFIG[context]

  const pipeline = useMemo(() => {
    const pixelRatio = gl.getPixelRatio()
    const w = Math.max(1, size.width)
    const h = Math.max(1, size.height)
    const rt = new WebGLRenderTarget(
      Math.max(1, Math.floor(w * pixelRatio)),
      Math.max(1, Math.floor(h * pixelRatio)),
      { type: HalfFloatType, samples: 4 },
    )
    const composer = new EffectComposer(gl, rt)
    composer.setPixelRatio(pixelRatio)
    composer.setSize(w, h)
    const renderPass = new RenderPass(scene, camera)
    const gtaoPass = new GTAOPass(scene, camera, w, h)
    gtaoPass.output = GTAOPass.OUTPUT.Default
    gtaoPass.updateGtaoMaterial({
      radius: 0.95,
      distanceExponent: 1.6,
      thickness: 1.25,
      scale: 1.08,
      samples: 16,
      distanceFallOff: 0.90,
    })
    gtaoPass.updatePdMaterial({
      lumaPhi: 10,
      depthPhi: 2,
      normalPhi: 3,
      radius: 6,
      rings: 2,
      samples: 12,
    })
    gtaoPass.blendIntensity = cfg.aoIntensity
    const bloomPass = new UnrealBloomPass(
      new Vector2(w, h),
      cfg.bloomStrength,
      cfg.bloomRadius,
      cfg.bloomThreshold,
    )
    const outputPass = new OutputPass()
    const gradePass = new ShaderPass(GRADE_SHADER)
    composer.addPass(renderPass)
    composer.addPass(gtaoPass)
    composer.addPass(bloomPass)
    composer.addPass(outputPass)
    composer.addPass(gradePass)
    return { composer, renderPass, gtaoPass, bloomPass, outputPass, gradePass, rt }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gl, scene])

  useEffect(() => {
    pipeline.renderPass.camera = camera
    pipeline.gtaoPass.camera = camera
  }, [pipeline, camera])

  useEffect(() => {
    const pixelRatio = gl.getPixelRatio()
    const w = Math.max(1, size.width)
    const h = Math.max(1, size.height)
    pipeline.composer.setPixelRatio(pixelRatio)
    pipeline.composer.setSize(w, h)
    pipeline.gtaoPass.setSize(w, h)
    pipeline.bloomPass.resolution.set(w, h)
  }, [gl, pipeline, size.width, size.height])

  useEffect(() => {
    pipeline.gtaoPass.blendIntensity = cfg.aoIntensity
    pipeline.bloomPass.strength = cfg.bloomStrength
    pipeline.bloomPass.radius = cfg.bloomRadius
    pipeline.bloomPass.threshold = cfg.bloomThreshold
    pipeline.gradePass.uniforms.uContrast!.value = cfg.contrast
    pipeline.gradePass.uniforms.uSaturation!.value = cfg.saturation
    pipeline.gradePass.uniforms.uVibrance!.value = cfg.vibrance
    pipeline.gradePass.uniforms.uVignette!.value = cfg.vignette
    pipeline.gradePass.uniforms.uWarmth!.value = cfg.warmth
    pipeline.gradePass.uniforms.uShadowLift!.value = cfg.shadowLift
  }, [pipeline, cfg])

  useEffect(() => () => {
    pipeline.gtaoPass.dispose()
    pipeline.bloomPass.dispose()
    pipeline.outputPass.dispose()
    pipeline.gradePass.dispose()
    pipeline.composer.dispose()
    pipeline.rt.dispose()
  }, [pipeline])

  useFrame(() => {
    pipeline.renderPass.camera = camera
    pipeline.gtaoPass.camera = camera
    pipeline.composer.render()
  }, 1)

  return null
}
