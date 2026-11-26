import { useFrame } from '@react-three/fiber'
import { useEffect, useMemo, useRef } from 'react'
import { AdditiveBlending, BufferAttribute, BufferGeometry, Color, NormalBlending, ShaderMaterial } from 'three'
import type { ContextPackKey } from '@chisel/contracts/packs'

interface ParticleSpec {
  center: readonly [number, number, number]
  spread: readonly [number, number, number]
  count: number
  color: string
  size: number
  opacity: number
  riseSpeed: number
  additive: boolean
}

const ROUTE_PARTICLES: Readonly<Partial<Record<`${ContextPackKey}/${string}`, ParticleSpec>>> = {
  'monsters/skullgate-ossuary': {
    center: [0, 3.8, 15.5], spread: [12, 3.5, 11], count: 85, color: '#ff9e3d', size: 9, opacity: 0.88, riseSpeed: 0.55, additive: true,
  },
  'monsters/ash-king-colonnade': {
    center: [0, 3.3, -7.2], spread: [10.5, 4.8, 12], count: 95, color: '#6eff9e', size: 8, opacity: 0.72, riseSpeed: 0.30, additive: true,
  },
  'cyberpunk/mercy_line': {
    center: [-6.5, 1.9, 8.2], spread: [6, 2.4, 5], count: 70, color: '#7ff6ff', size: 8, opacity: 0.36, riseSpeed: 0.38, additive: true,
  },
  'cyberpunk/floodline_interchange': {
    center: [0, 3.2, 12.0], spread: [9, 3.5, 12], count: 75, color: '#ff7ee6', size: 9, opacity: 0.40, riseSpeed: 0.42, additive: true,
  },
  'ww2/alderwick-exchange': {
    center: [-29.4, 2.4, -3.2], spread: [1.5, 2.2, 1.5], count: 32, color: '#8f8b84', size: 42, opacity: 0.20, riseSpeed: 0.65, additive: false,
  },
  'ww2/kestrel-head-front': {
    center: [-16.0, 2.2, -21.0], spread: [14, 2.8, 5], count: 55, color: '#d8cbb8', size: 7, opacity: 0.30, riseSpeed: 0.22, additive: false,
  },
  'medieval/harrowgate': {
    center: [-0.8, 4.2, 9.8], spread: [6.5, 2.2, 5.5], count: 55, color: '#ffe4a2', size: 6, opacity: 0.50, riseSpeed: 0.16, additive: true,
  },
}

const VERTEX = /* glsl */ `
  attribute float aPhase;
  attribute float aScale;
  uniform float uTime;
  uniform float uSize;
  uniform float uRise;
  uniform float uHeight;
  varying float vAlpha;
  void main() {
    float life = fract(aPhase + uTime * uRise * 0.16);
    vec3 pos = position;
    pos.y += (life - 0.5) * uHeight;
    pos.x += sin(uTime * 0.7 + aPhase * 19.0) * 0.18;
    pos.z += cos(uTime * 0.6 + aPhase * 13.0) * 0.18;
    vec4 mvPosition = modelViewMatrix * vec4(pos, 1.0);
    gl_PointSize = clamp((uSize * aScale) / max(1.8, -mvPosition.z) * 5.2, 2.0, 28.0);
    vAlpha = sin(life * 3.14159265);
    gl_Position = projectionMatrix * mvPosition;
  }
`

const FRAGMENT = /* glsl */ `
  uniform vec3 uColor;
  uniform float uOpacity;
  varying float vAlpha;
  void main() {
    vec2 p = gl_PointCoord * 2.0 - 1.0;
    float r2 = dot(p, p);
    if (r2 > 1.0) discard;
    float soft = (1.0 - r2) * (1.0 - r2);
    gl_FragColor = vec4(uColor, soft * vAlpha * uOpacity);
  }
`

interface VolumetricMistSpec {
  center: readonly [number, number, number]
  spread: readonly [number, number, number]
  count: number
  color: string
  baseSize: number
  opacity: number
}

/** Data-driven GTAO-safe Points-based volumetric haze columns (never use transparent Mesh planes before GTAOPass). */
const ROUTE_VOLUMETRICS: Readonly<Partial<Record<`${ContextPackKey}/${string}`, VolumetricMistSpec>>> = {
  'monsters/ash-king-colonnade': {
    center: [0, 2.2, -9.85], spread: [4.2, 5.4, 2.6], count: 24, color: '#58ff96', baseSize: 82, opacity: 0.068,
  },
}

const MIST_VERT = /* glsl */ `
  attribute float aScale;
  uniform float uTime;
  uniform float uBaseSize;
  uniform float uBaseY;
  uniform float uHeight;
  varying float vAlpha;
  void main() {
    vec3 pos = position;
    pos.x += sin(uTime * 0.35 + position.y * 0.8) * 0.14;
    vec4 mvPosition = modelViewMatrix * vec4(pos, 1.0);
    gl_PointSize = clamp((aScale * uBaseSize) / max(3.0, -mvPosition.z) * 5.2, 24.0, 240.0);
    vAlpha = 1.0 - smoothstep(uBaseY, uBaseY + uHeight, position.y);
    gl_Position = projectionMatrix * mvPosition;
  }
`

const MIST_FRAG = /* glsl */ `
  uniform vec3 uColor;
  uniform float uOpacity;
  varying float vAlpha;
  void main() {
    vec2 p = gl_PointCoord * 2.0 - 1.0;
    float r2 = dot(p, p);
    if (r2 > 1.0) discard;
    float g = pow(1.0 - r2, 2.3);
    gl_FragColor = vec4(uColor, g * uOpacity * (0.55 + 0.65 * vAlpha));
  }
`

/** GTAO-safe Points-based volumetric mist/light-haze column for any desktop hero route. */
function StageVolumetricMist({ spec }: { spec: VolumetricMistSpec }) {
  const matRef = useRef<ShaderMaterial | null>(null)
  const res = useMemo(() => {
    const pts: number[] = []
    const scales: number[] = []
    for (let i = 0; i < spec.count; i++) {
      const t = spec.count > 1 ? i / (spec.count - 1) : 0
      const angle = i * 2.39996
      const rx = (0.18 + t * 0.82) * spec.spread[0] * 0.5
      const rz = (0.18 + t * 0.82) * spec.spread[2] * 0.5
      pts.push(
        spec.center[0] + Math.cos(angle) * rx,
        spec.center[1] + t * spec.spread[1],
        spec.center[2] + Math.sin(angle) * rz,
      )
      scales.push(0.85 + t * 0.95)
    }
    const geometry = new BufferGeometry()
    geometry.setAttribute('position', new BufferAttribute(new Float32Array(pts), 3))
    geometry.setAttribute('aScale', new BufferAttribute(new Float32Array(scales), 1))
    const material = new ShaderMaterial({
      vertexShader: MIST_VERT,
      fragmentShader: MIST_FRAG,
      uniforms: {
        uTime: { value: 0 },
        uColor: { value: new Color(spec.color) },
        uBaseSize: { value: spec.baseSize },
        uBaseY: { value: spec.center[1] },
        uHeight: { value: spec.spread[1] },
        uOpacity: { value: spec.opacity },
      },
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
    })
    return { geometry, material }
  }, [spec])
  useEffect(() => {
    matRef.current = res.material
    return () => {
      res.geometry.dispose()
      res.material.dispose()
    }
  }, [res])
  useFrame((_, delta) => {
    if (matRef.current) matRef.current.uniforms.uTime!.value += Math.min(delta, 0.05)
  })
  return <points geometry={res.geometry} material={res.material} renderOrder={2.4} frustumCulled={false} />
}

/** One lightweight instanced Points draw call for atmospheric embers, steam, smoke wisps & dust motes. */
export function StageParticles({ context, layoutId }: { context: ContextPackKey; layoutId?: string }) {
  const spec = layoutId ? ROUTE_PARTICLES[`${context}/${layoutId}`] : undefined
  const matRef = useRef<ShaderMaterial | null>(null)

  const resources = useMemo(() => {
    if (!spec) return null
    const positions = new Float32Array(spec.count * 3)
    const phases = new Float32Array(spec.count)
    const scales = new Float32Array(spec.count)
    let seed = 1337
    const rnd = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0
      return seed / 4294967296
    }
    for (let i = 0; i < spec.count; i++) {
      positions[i * 3] = spec.center[0] + (rnd() - 0.5) * spec.spread[0]
      positions[i * 3 + 1] = spec.center[1] + (rnd() - 0.5) * spec.spread[1] * 0.4
      positions[i * 3 + 2] = spec.center[2] + (rnd() - 0.5) * spec.spread[2]
      phases[i] = rnd()
      scales[i] = 0.65 + rnd() * 0.75
    }
    const geometry = new BufferGeometry()
    geometry.setAttribute('position', new BufferAttribute(positions, 3))
    geometry.setAttribute('aPhase', new BufferAttribute(phases, 1))
    geometry.setAttribute('aScale', new BufferAttribute(scales, 1))
    const material = new ShaderMaterial({
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      uniforms: {
        uTime: { value: 0 },
        uColor: { value: new Color(spec.color) },
        uSize: { value: spec.size },
        uOpacity: { value: spec.opacity },
        uRise: { value: spec.riseSpeed },
        uHeight: { value: spec.spread[1] },
      },
      transparent: true,
      depthWrite: false,
      blending: spec.additive ? AdditiveBlending : NormalBlending,
    })
    return { geometry, material }
  }, [spec])

  useEffect(() => {
    matRef.current = resources?.material ?? null
    return () => {
      resources?.geometry.dispose()
      resources?.material.dispose()
    }
  }, [resources])

  useFrame((_, delta) => {
    if (matRef.current) matRef.current.uniforms.uTime!.value += Math.min(delta, 0.05)
  })

  const volSpec = layoutId ? ROUTE_VOLUMETRICS[`${context}/${layoutId}`] : undefined
  if (!resources && !volSpec) return null
  return (
    <>
      {resources && <points geometry={resources.geometry} material={resources.material} renderOrder={2.5} frustumCulled={false} />}
      {volSpec && <StageVolumetricMist spec={volSpec} />}
    </>
  )
}
