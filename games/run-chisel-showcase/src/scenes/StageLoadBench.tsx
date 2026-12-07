import { Canvas, useThree } from '@react-three/fiber'
import { useEffect, useLayoutEffect, useMemo } from 'react'
import { BoxGeometry, BufferGeometry, Matrix4, OrthographicCamera, PCFSoftShadowMap, Vector3, type Material, type Mesh } from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { BUDGETS } from '@chisel/contracts/budgets'
import { COLOR_DIRECTION } from '@chisel/contracts/colorDirection'
import { createPolyMaterial } from '../avatar/polyMaterial'
import { STAGE_LOOK } from './stageLook'
import { STUDIO_GL } from './studio'

/**
 * A synthetic Context Stage load: `calls` static meshes with `triangles` triangles in total, in the
 * palette material, seen from above like a layout overview. The perf bench uses it to measure frame
 * time against the triangle count, the draw-call count, and an optional directional sun shadow map.
 * Each mesh is a merge of faceted boxes (12 triangles and 24 vertices each), so the vertex cost per
 * triangle is close to that of the flat-shaded pack props.
 */
export interface StageLoadBenchProps {
  triangles: number
  calls: number
  shadowMap?: boolean
  shadowMapSize?: number
}

/** The side of the square that the load covers, in meters. It is the size of a large kit layout. */
export const LOAD_AREA = 40
const BOX_TRIANGLES = 12
const PALETTE_COLUMNS = 7

function chunkGeometry(boxes: number, seed: number, cell: number): BufferGeometry {
  let state = (seed * 2654435761) >>> 0
  const random = () => ((state = (state * 1664525 + 1013904223) >>> 0) / 4294967296)
  const parts: BufferGeometry[] = []
  const matrix = new Matrix4()
  for (let i = 0; i < boxes; i++) {
    const box = new BoxGeometry(0.2 + random() * 0.9, 0.2 + random() * 2.4, 0.2 + random() * 0.9)
    const uv = box.getAttribute('uv')
    const column = Math.floor(random() * PALETTE_COLUMNS)
    for (let v = 0; v < uv.count; v++) uv.setXY(v, (column + 0.5) / PALETTE_COLUMNS, 0.35 + 0.3 * (v % 2))
    const height = (box.parameters.height ?? 1) / 2
    matrix.makeRotationY(random() * Math.PI).setPosition((random() - 0.5) * cell, height, (random() - 0.5) * cell)
    parts.push(box.applyMatrix4(matrix))
  }
  const merged = mergeGeometries(parts)
  parts.forEach((part) => part.dispose())
  if (!merged) throw new Error('The synthetic load boxes did not merge.')
  return merged
}

export function StageLoadBench({ triangles, calls, shadowMap = false, shadowMapSize = 2048 }: StageLoadBenchProps) {
  if (!Number.isInteger(calls) || calls < 1) throw new Error(`The load bench needs a positive draw-call count, not ${calls}.`)
  if (!Number.isFinite(triangles) || triangles < BOX_TRIANGLES) {
    throw new Error(`The load bench needs at least ${BOX_TRIANGLES} triangles, not ${triangles}.`)
  }
  const boxesPerCall = Math.max(1, Math.round(triangles / calls / BOX_TRIANGLES))
  const gl = useThree((state) => state.gl)
  const scene = useThree((state) => state.scene)
  const camera = useThree((state) => state.camera)
  const size = useThree((state) => state.size)
  const look = STAGE_LOOK.medieval
  const material = useMemo(() => createPolyMaterial(COLOR_DIRECTION.packs.medieval.props.default), [])
  useEffect(() => () => material.dispose(), [material])

  const chunks = useMemo(() => {
    const columns = Math.ceil(Math.sqrt(calls))
    const cell = LOAD_AREA / columns
    return Array.from({ length: calls }, (_, i) => ({
      geometry: chunkGeometry(boxesPerCall, i + 1, cell),
      position: [((i % columns) + 0.5) * cell - LOAD_AREA / 2, 0, (Math.floor(i / columns) + 0.5) * cell - LOAD_AREA / 2] as const,
    }))
  }, [boxesPerCall, calls])
  useEffect(() => () => chunks.forEach(({ geometry }) => geometry.dispose()), [chunks])

  useLayoutEffect(() => {
    gl.shadowMap.enabled = shadowMap
    gl.shadowMap.type = PCFSoftShadowMap
    scene.traverse((object) => {
      const mat = (object as Mesh).material as Material | Material[] | undefined
      for (const item of Array.isArray(mat) ? mat : mat ? [mat] : []) item.needsUpdate = true
    })
    return () => {
      gl.shadowMap.enabled = false
    }
  }, [gl, scene, shadowMap, shadowMapSize, chunks])

  useLayoutEffect(() => {
    if (!(camera instanceof OrthographicCamera)) throw new Error('The load bench needs the orthographic stage camera.')
    camera.position.copy(new Vector3(-1, 1.15, 1.3).normalize().multiplyScalar(100))
    camera.lookAt(0, 0, 0)
    camera.left = -size.width / 2
    camera.right = size.width / 2
    camera.top = size.height / 2
    camera.bottom = -size.height / 2
    camera.zoom = Math.min(size.width, size.height) / (LOAD_AREA * 1.45)
    camera.updateProjectionMatrix()
  }, [camera, size.width, size.height])

  const shadowExtent = LOAD_AREA * 0.72
  return (
    <group>
      <hemisphereLight args={[look.fill, COLOR_DIRECTION.ambientGround, 1.15]} />
      <directionalLight
        position={[-20, 36, 16]}
        intensity={2.9}
        color={look.key}
        castShadow={shadowMap}
        shadow-mapSize={[shadowMapSize, shadowMapSize]}
        shadow-camera-left={-shadowExtent}
        shadow-camera-right={shadowExtent}
        shadow-camera-top={shadowExtent}
        shadow-camera-bottom={-shadowExtent}
        shadow-camera-near={5}
        shadow-camera-far={95}
        shadow-bias={-0.0005}
      />
      <directionalLight position={[4, 3, 3]} intensity={0.56} color={look.fill} />
      <directionalLight position={[4, 6, -6]} intensity={1.4} color={look.rim} />
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.01, 0]} receiveShadow={shadowMap}>
        <planeGeometry args={[LOAD_AREA + 4, LOAD_AREA + 4]} />
        <meshStandardMaterial color="#6f7a5c" roughness={1} />
      </mesh>
      {chunks.map(({ geometry, position }, i) => (
        <mesh
          key={`${calls}-${boxesPerCall}-${i}`}
          geometry={geometry}
          material={material}
          position={[...position]}
          castShadow={shadowMap}
          receiveShadow={shadowMap}
        />
      ))}
    </group>
  )
}

function parsePositiveInt(params: URLSearchParams, name: string, fallback: number): number {
  const raw = params.get(name)
  if (!raw) return fallback
  const value = Number(raw)
  if (!Number.isInteger(value) || value < 1) throw new Error(`Invalid ?${name}=${raw}: expected a positive integer.`)
  return value
}

/** Standalone canvas driven by `?bench=load&tris=300000&calls=10&shadow=0&shadowSize=2048`. */
export function StageLoadBenchView() {
  const params = new URLSearchParams(window.location.search)
  const triangles = parsePositiveInt(params, 'tris', 150_000)
  const calls = parsePositiveInt(params, 'calls', 100)
  const shadowMap = params.get('shadow') === '1' || params.get('shadow') === 'true'
  const shadowMapSize = parsePositiveInt(params, 'shadowSize', 2048)
  const dprParam = params.get('dpr')
  const maxDpr = dprParam ? Number(dprParam) : BUDGETS.mobilePolicy.maxDpr
  if (!Number.isFinite(maxDpr) || maxDpr <= 0) throw new Error(`Invalid ?dpr=${dprParam}.`)

  return (
    <div style={{ width: '100vw', height: '100vh', background: STAGE_LOOK.medieval.glow }}>
      <Canvas
        orthographic
        shadows={shadowMap ? 'soft' : false}
        dpr={[1, maxDpr]}
        gl={STUDIO_GL}
        camera={{ near: 0.1, far: 220, position: [0, 9, 14] }}
      >
        <StageLoadBench triangles={triangles} calls={calls} shadowMap={shadowMap} shadowMapSize={shadowMapSize} />
      </Canvas>
    </div>
  )
}
