import { useFrame, useThree } from '@react-three/fiber'
import { useEffect, useMemo } from 'react'
import { HalfFloatType, Vector2, WebGLRenderTarget } from 'three'
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js'
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js'
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js'
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js'
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js'
import type { StageContext } from './stageLook'

interface PackPostConfig {
  bloomStrength: number
  bloomRadius: number
  bloomThreshold: number
  contrast: number
  saturation: number
  vignette: number
  warmth: number
}

// Tuned for TRUE LINEAR HDR input (before OutputPass applies NeutralToneMapping + linear->sRGB).
const POST_CONFIG: Record<StageContext, PackPostConfig> = {
  medieval: { bloomStrength: 0.28, bloomRadius: 0.45, bloomThreshold: 0.92, contrast: 1.04, saturation: 1.08, vignette: 0.14, warmth: 0.028 },
  ww2: { bloomStrength: 0.22, bloomRadius: 0.40, bloomThreshold: 0.95, contrast: 1.05, saturation: 1.04, vignette: 0.16, warmth: 0.020 },
  sim: { bloomStrength: 0.18, bloomRadius: 0.36, bloomThreshold: 1.02, contrast: 1.04, saturation: 1.08, vignette: 0.10, warmth: 0.015 },
  cyberpunk: { bloomStrength: 0.56, bloomRadius: 0.55, bloomThreshold: 0.72, contrast: 1.06, saturation: 1.14, vignette: 0.20, warmth: -0.010 },
  monsters: { bloomStrength: 0.46, bloomRadius: 0.50, bloomThreshold: 0.78, contrast: 1.06, saturation: 1.08, vignette: 0.20, warmth: 0.012 },
  all: { bloomStrength: 0.15, bloomRadius: 0.35, bloomThreshold: 1.05, contrast: 1.03, saturation: 1.04, vignette: 0.08, warmth: 0.0 },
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
      // Gentle sRGB contrast lift preserving shadow readability.
      c = clamp((c - 0.5) * uContrast + 0.5, 0.0, 1.0);
      // Warm sunlit highlight / cool shadow split matching Synty promotional grading.
      float luma = dot(c, vec3(0.2126, 0.7152, 0.0722));
      vec3 warmTint = vec3(1.0 + uWarmth, 1.0 + uWarmth * 0.35, 1.0 - uWarmth * 0.65);
      vec3 coolTint = vec3(1.0 - abs(uWarmth) * 0.3, 1.0, 1.0 + abs(uWarmth) * 0.5);
      c *= mix(coolTint, warmTint, smoothstep(0.20, 0.80, luma));
      // Subtle vibrance lift.
      float luma2 = dot(c, vec3(0.2126, 0.7152, 0.0722));
      c = mix(vec3(luma2), c, uSaturation);
      // Soft optical edge vignette.
      vec2 d = vUv - 0.5;
      float vig = 1.0 - dot(d, d) * uVignette * 1.8;
      c *= clamp(vig, 0.80, 1.0);
      gl_FragColor = vec4(clamp(c, 0.0, 1.0), tex.a);
    }
  `,
}

/**
 * Linear HDR Selective UnrealBloom -> OutputPass (tone mapping + linear-to-sRGB) -> subtle cinematic
 * color grade for desktop route showcase views. Kept off on mobile viewports (`<= 640px`) and
 * isometric overviews so mobile stays strictly zero-postprocessing per `budgets.json`.
 */
export function StagePostProcessing({ context }: { context: StageContext }) {
  const gl = useThree((s) => s.gl)
  const scene = useThree((s) => s.scene)
  const camera = useThree((s) => s.camera)
  const size = useThree((s) => s.size)
  const cfg = POST_CONFIG[context]

  const pipeline = useMemo(() => {
    const pixelRatio = gl.getPixelRatio()
    const rt = new WebGLRenderTarget(
      Math.max(1, Math.floor(size.width * pixelRatio)),
      Math.max(1, Math.floor(size.height * pixelRatio)),
      { type: HalfFloatType, samples: 4 },
    )
    const composer = new EffectComposer(gl, rt)
    composer.setPixelRatio(pixelRatio)
    composer.setSize(size.width, size.height)
    const renderPass = new RenderPass(scene, camera)
    const bloomPass = new UnrealBloomPass(
      new Vector2(Math.max(1, size.width), Math.max(1, size.height)),
      cfg.bloomStrength,
      cfg.bloomRadius,
      cfg.bloomThreshold,
    )
    const outputPass = new OutputPass()
    const gradePass = new ShaderPass(GRADE_SHADER)
    composer.addPass(renderPass)
    composer.addPass(bloomPass)
    composer.addPass(outputPass)
    composer.addPass(gradePass)
    return { composer, renderPass, bloomPass, outputPass, gradePass, rt }
    // Rebuild only when renderer or scene changes; camera/size/config update cleanly in effects below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gl, scene])

  useEffect(() => {
    pipeline.renderPass.camera = camera
  }, [pipeline, camera])

  useEffect(() => {
    const pixelRatio = gl.getPixelRatio()
    pipeline.composer.setPixelRatio(pixelRatio)
    pipeline.composer.setSize(size.width, size.height)
    pipeline.bloomPass.resolution.set(Math.max(1, size.width), Math.max(1, size.height))
  }, [gl, pipeline, size.width, size.height])

  useEffect(() => {
    pipeline.bloomPass.strength = cfg.bloomStrength
    pipeline.bloomPass.radius = cfg.bloomRadius
    pipeline.bloomPass.threshold = cfg.bloomThreshold
    pipeline.gradePass.uniforms.uContrast!.value = cfg.contrast
    pipeline.gradePass.uniforms.uSaturation!.value = cfg.saturation
    pipeline.gradePass.uniforms.uVignette!.value = cfg.vignette
    pipeline.gradePass.uniforms.uWarmth!.value = cfg.warmth
  }, [pipeline, cfg])

  useEffect(() => () => {
    pipeline.bloomPass.dispose()
    pipeline.outputPass.dispose()
    pipeline.gradePass.dispose()
    pipeline.composer.dispose()
    pipeline.rt.dispose()
  }, [pipeline])

  useFrame(() => {
    pipeline.renderPass.camera = camera
    pipeline.composer.render()
  }, 1)

  return null
}
