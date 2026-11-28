import { useFrame } from '@react-three/fiber'
import { useEffect, useMemo, useRef } from 'react'
import { AdditiveBlending, BufferAttribute, BufferGeometry, Color, NormalBlending, ShaderMaterial } from 'three'
import type { ContextPackKey } from '@chisel/contracts/packs'
import {
  stageRouteParticlesFor,
  stageRouteSunbeamsFor,
  stageRouteVolumetricsFor,
  type RouteSunbeamSpec,
  type RouteVolumetricSpec,
} from '@chisel/contracts/stageAtmosphere'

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
function StageVolumetricMist({ spec }: { spec: RouteVolumetricSpec }) {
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

const BEAM_VERT = /* glsl */ `
  attribute float aScale;
  attribute float aPhase;
  uniform float uTime;
  uniform float uBaseSize;
  varying float vPhase;
  void main() {
    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
    gl_PointSize = clamp((aScale * uBaseSize) / max(6.0, -mvPosition.z) * 14.0, 90.0, 420.0);
    vPhase = aPhase + uTime * 0.22;
    gl_Position = projectionMatrix * mvPosition;
  }
`

const BEAM_FRAG = /* glsl */ `
  uniform vec3 uColor;
  uniform float uOpacity;
  uniform float uCos;
  uniform float uSin;
  varying float vPhase;
  void main() {
    vec2 p = gl_PointCoord * 2.0 - 1.0;
    // Rotate sprite into diagonal sun-ray space: narrow across beam width, long feathered shaft along ray axis.
    vec2 r = vec2(p.x * uCos - p.y * uSin, p.x * uSin + p.y * uCos);
    float across = exp(-r.x * r.x * 26.0);
    float along = clamp(1.0 - r.y * r.y, 0.0, 1.0);
    float fadeEnd = smoothstep(-1.0, -0.15, r.y) * smoothstep(1.0, 0.15, r.y);
    float shimmer = 0.86 + 0.14 * sin(vPhase * 3.14159);
    float alpha = across * along * fadeEnd * shimmer * uOpacity;
    if (alpha < 0.001) discard;
    gl_FragColor = vec4(uColor, alpha);
  }
`

/** GTAO-safe single-draw-call Points diagonal crepuscular sunbeams for outdoor daylight routes. */
function StageSunbeams({ spec }: { spec: RouteSunbeamSpec }) {
  const matRef = useRef<ShaderMaterial | null>(null)
  const res = useMemo(() => {
    const pts: number[] = []
    const scales: number[] = []
    const phases: number[] = []
    for (let i = 0; i < spec.count; i++) {
      const t = spec.count > 1 ? i / (spec.count - 1) - 0.5 : 0
      const jitter = Math.sin(i * 12.9898) * 0.5
      pts.push(
        spec.center[0] + t * spec.spread[0],
        spec.center[1] + jitter * spec.spread[1] * 0.4,
        spec.center[2] + Math.cos(i * 7.13) * spec.spread[2] * 0.5,
      )
      scales.push(0.85 + (i % 3) * 0.22)
      phases.push(i * 0.37)
    }
    const geometry = new BufferGeometry()
    geometry.setAttribute('position', new BufferAttribute(new Float32Array(pts), 3))
    geometry.setAttribute('aScale', new BufferAttribute(new Float32Array(scales), 1))
    geometry.setAttribute('aPhase', new BufferAttribute(new Float32Array(phases), 1))
    const rad = (spec.angleDeg * Math.PI) / 180
    const material = new ShaderMaterial({
      vertexShader: BEAM_VERT,
      fragmentShader: BEAM_FRAG,
      uniforms: {
        uTime: { value: 0 },
        uColor: { value: new Color(spec.color) },
        uBaseSize: { value: spec.baseSize },
        uOpacity: { value: spec.opacity },
        uCos: { value: Math.cos(rad) },
        uSin: { value: Math.sin(rad) },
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
  return <points geometry={res.geometry} material={res.material} renderOrder={2.35} frustumCulled={false} />
}

const RAIN_VERT = /* glsl */ `
  attribute float aPhase;
  attribute float aScale;
  uniform float uTime;
  uniform float uHeight;
  varying float vAlpha;
  void main() {
    float fall = fract(aPhase - uTime * 1.45);
    vec3 pos = position;
    pos.y += (fall - 0.5) * uHeight;
    pos.x += (fall - 0.5) * uHeight * 0.08;
    vec4 mvPosition = modelViewMatrix * vec4(pos, 1.0);
    gl_PointSize = clamp((30.0 * aScale) / max(2.2, -mvPosition.z) * 4.8, 12.0, 56.0);
    vAlpha = smoothstep(0.0, 0.14, fall) * smoothstep(1.0, 0.82, fall);
    gl_Position = projectionMatrix * mvPosition;
  }
`

const RAIN_FRAG = /* glsl */ `
  uniform vec3 uColor;
  uniform float uOpacity;
  varying float vAlpha;
  void main() {
    vec2 p = gl_PointCoord * 2.0 - 1.0;
    vec2 r = vec2(p.x * 0.996 - p.y * 0.085, p.x * 0.085 + p.y * 0.996);
    float streak = exp(-r.x * r.x * 115.0) * smoothstep(1.0, 0.15, abs(r.y));
    float alpha = streak * vAlpha * uOpacity;
    if (alpha < 0.004) discard;
    gl_FragColor = vec4(uColor, alpha);
  }
`

/** GTAO-safe 1-draw-call subtle diagonal neon rain curtain for wet Cyberpunk stages. */
function StageCyberRain({ center, spread }: { center: readonly [number, number, number]; spread: readonly [number, number, number] }) {
  const matRef = useRef<ShaderMaterial | null>(null)
  const res = useMemo(() => {
    const count = 160
    const positions = new Float32Array(count * 3)
    const phases = new Float32Array(count)
    const scales = new Float32Array(count)
    let seed = 42071
    const rnd = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0
      return seed / 4294967296
    }
    const sx = Math.max(spread[0], 10)
    const sy = Math.max(spread[1], 5.5)
    const sz = Math.max(spread[2], 10)
    for (let i = 0; i < count; i++) {
      positions[i * 3] = center[0] + (rnd() - 0.5) * sx
      positions[i * 3 + 1] = center[1] + 1.2 + (rnd() - 0.5) * sy * 0.45
      positions[i * 3 + 2] = center[2] + (rnd() - 0.5) * sz
      phases[i] = rnd()
      scales[i] = 0.72 + rnd() * 0.65
    }
    const geometry = new BufferGeometry()
    geometry.setAttribute('position', new BufferAttribute(positions, 3))
    geometry.setAttribute('aPhase', new BufferAttribute(phases, 1))
    geometry.setAttribute('aScale', new BufferAttribute(scales, 1))
    const material = new ShaderMaterial({
      vertexShader: RAIN_VERT,
      fragmentShader: RAIN_FRAG,
      uniforms: {
        uTime: { value: 0 },
        uColor: { value: new Color('#a4ecff') },
        uOpacity: { value: 0.22 },
        uHeight: { value: sy },
      },
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
    })
    return { geometry, material }
  }, [center, spread])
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
  return <points geometry={res.geometry} material={res.material} renderOrder={2.55} frustumCulled={false} />
}

/** One lightweight instanced Points draw call for atmospheric embers, steam, smoke wisps & dust motes. */
export function StageParticles({ context, layoutId }: { context: ContextPackKey; layoutId?: string }) {
  const spec = stageRouteParticlesFor(context, layoutId)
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

  const volSpec = stageRouteVolumetricsFor(context, layoutId)
  const beamSpec = stageRouteSunbeamsFor(context, layoutId)
  if (!resources && !volSpec && !beamSpec) return null
  return (
    <>
      {resources && <points geometry={resources.geometry} material={resources.material} renderOrder={2.5} frustumCulled={false} />}
      {context === 'cyberpunk' && spec && <StageCyberRain center={spec.center} spread={spec.spread} />}
      {volSpec && <StageVolumetricMist spec={volSpec} />}
      {beamSpec && <StageSunbeams spec={beamSpec} />}
    </>
  )
}
