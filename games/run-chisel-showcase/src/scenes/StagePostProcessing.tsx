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
  vignette: number
  warmth: number
}

// Tuned for TRUE LINEAR HDR input (GTAO contact crevices -> UnrealBloom -> OutputPass -> sRGB grade).
const POST_CONFIG: Record<StageContext, PackPostConfig> = {
  medieval: { aoIntensity: 0.56, bloomStrength: 0.28, bloomRadius: 0.45, bloomThreshold: 0.92, contrast: 1.04, saturation: 1.08, vignette: 0.14, warmth: 0.028 },
  ww2: { aoIntensity: 0.62, bloomStrength: 0.22, bloomRadius: 0.40, bloomThreshold: 0.95, contrast: 1.05, saturation: 1.04, vignette: 0.16, warmth: 0.020 },
  sim: { aoIntensity: 0.52, bloomStrength: 0.18, bloomRadius: 0.36, bloomThreshold: 1.02, contrast: 1.04, saturation: 1.08, vignette: 0.10, warmth: 0.015 },
  cyberpunk: { aoIntensity: 0.55, bloomStrength: 0.56, bloomRadius: 0.55, bloomThreshold: 0.72, contrast: 1.06, saturation: 1.14, vignette: 0.20, warmth: -0.010 },
  monsters: { aoIntensity: 0.64, bloomStrength: 0.46, bloomRadius: 0.50, bloomThreshold: 0.78, contrast: 1.06, saturation: 1.08, vignette: 0.20, warmth: 0.012 },
  all: { aoIntensity: 0.40, bloomStrength: 0.15, bloomRadius: 0.35, bloomThreshold: 1.05, contrast: 1.03, saturation: 1.04, vignette: 0.08, warmth: 0.0 },
}

const GRADE_SHADER = {
  uniforms: {
    tDiffuse: { value: null },
    uContrast: { value: 1.04 },
    uSaturation: { value: 1.08 },
    uVignette: { value: 0.14 },
    uWarmth: { value: 0.02 },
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
    uniform float uVignette;
    uniform float uWarmth;
    varying vec2 vUv;

    void main() {
      vec4 tex = texture2D(tDiffuse, vUv);
      vec3 c = tex.rgb;
      c = clamp((c - 0.5) * uContrast + 0.5, 0.0, 1.0);
      float luma = dot(c, vec3(0.2126, 0.7152, 0.0722));
      vec3 warmTint = vec3(1.0 + uWarmth, 1.0 + uWarmth * 0.35, 1.0 - uWarmth * 0.65);
      vec3 coolTint = vec3(1.0 - abs(uWarmth) * 0.3, 1.0, 1.0 + abs(uWarmth) * 0.5);
      c *= mix(coolTint, warmTint, smoothstep(0.20, 0.80, luma));
      float luma2 = dot(c, vec3(0.2126, 0.7152, 0.0722));
      c = mix(vec3(luma2), c, uSaturation);
      vec2 d = vUv - 0.5;
      float vig = 1.0 - dot(d, d) * uVignette * 1.8;
      c *= clamp(vig, 0.80, 1.0);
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
      radius: 0.45,
      distanceExponent: 1.8,
      thickness: 1.1,
      scale: 1.05,
      samples: 16,
      distanceFallOff: 0.85,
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
    pipeline.gradePass.uniforms.uVignette!.value = cfg.vignette
    pipeline.gradePass.uniforms.uWarmth!.value = cfg.warmth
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
