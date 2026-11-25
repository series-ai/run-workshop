import { useEffect, useMemo } from 'react'
import { CanvasTexture, DoubleSide, SRGBColorSpace } from 'three'
import type { ContextPackKey } from '@chisel/contracts/packs'

interface DecalSpec {
  id: string
  position: readonly [number, number, number]
  rotationY: number
  size: readonly [number, number]
  bg: string
  border: string
  text: string
  subtext?: string
  fg: string
  emissive?: boolean
}

const ROUTE_DECALS: Readonly<Partial<Record<`${ContextPackKey}/${string}`, readonly DecalSpec[]>>> = {
  'sim/alder_exchange': [
    { id: 'subway', position: [1.5, 2.38, 2.85], rotationY: 0, size: [1.9, 0.44], bg: '#162842', border: '#e8b93c', text: 'ALDER METRO', fg: '#f8fafc' },
    { id: 'walk', position: [-1.18, 2.25, 13.8], rotationY: 0, size: [0.46, 0.46], bg: '#181a1f', border: '#f4c430', text: 'WALK', fg: '#68ff96', emissive: true },
  ],
  'sim/halden_viaduct': [
    { id: 'bakery', position: [-14.2, 3.16, 17.65], rotationY: Math.PI, size: [2.2, 0.44], bg: '#1b3a2e', border: '#f0e6d2', text: 'HALDEN BAKERY', fg: '#fff8ea' },
    { id: 'walk-hv', position: [-9.2, 2.55, 14.72], rotationY: -Math.PI / 2, size: [0.46, 0.46], bg: '#181a1f', border: '#f4c430', text: 'WALK', fg: '#68ff96', emissive: true },
  ],
  'ww2/kestrel-head-front': [
    { id: 'boulangerie', position: [-17.92, 3.02, -16.1], rotationY: -Math.PI / 2, size: [2.4, 0.56], bg: '#c9a64b', border: '#3e2d1a', text: 'BOULANGERIE', subtext: 'PAIN · PÂTISSERIE', fg: '#1d222b' },
    { id: 'cafe', position: [-16.6, 2.74, -23.72], rotationY: 0, size: [2.1, 0.48], bg: '#2c3d34', border: '#d8ccb2', text: 'CAFÉ DU PORT', fg: '#f2ead8' },
  ],
  'ww2/alderwick-exchange': [
    { id: 'checkpoint', position: [-32.5, 2.38, 5.15], rotationY: Math.PI, size: [2.05, 0.48], bg: '#dcd2ba', border: '#4a3c2c', text: 'ALDERWICK', subtext: 'SECTOR CHECKPOINT', fg: '#231e18' },
  ],
  'cyberpunk/mercy_line': [
    { id: 'ramen', position: [-8.35, 2.02, 6.45], rotationY: 0.15, size: [1.35, 0.50], bg: '#190a24', border: '#ff52b8', text: 'ラーメン', subtext: 'CYBER RAMEN 24H', fg: '#ffe86b', emissive: true },
    { id: 'neon-bar', position: [-5.1, 2.75, 10.6], rotationY: Math.PI - 0.12, size: [1.65, 0.54], bg: '#0a1829', border: '#3ef4ff', text: 'MERCY LINE', subtext: 'SYNTH MARKET', fg: '#6ef8ff', emissive: true },
  ],
  'cyberpunk/floodline_interchange': [
    { id: 'noodle', position: [-4.65, 2.38, 14.35], rotationY: Math.PI / 2, size: [1.85, 0.54], bg: '#1c0c2a', border: '#ff4ad8', text: 'NOODLE 24H', subtext: '電脳市場 · OPEN', fg: '#78faff', emissive: true },
  ],
}

function makeSignTexture(spec: DecalSpec): CanvasTexture {
  const canvas = document.createElement('canvas')
  canvas.width = 512
  canvas.height = Math.max(128, Math.round(512 * (spec.size[1] / spec.size[0])))
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = spec.bg
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.strokeStyle = spec.border
  ctx.lineWidth = 14
  ctx.strokeRect(10, 10, canvas.width - 20, canvas.height - 20)
  ctx.fillStyle = spec.fg
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  if (spec.subtext) {
    ctx.font = `800 ${Math.round(canvas.height * 0.42)}px system-ui, -apple-system, sans-serif`
    ctx.fillText(spec.text, canvas.width / 2, canvas.height * 0.40)
    ctx.font = `700 ${Math.round(canvas.height * 0.21)}px system-ui, -apple-system, sans-serif`
    ctx.fillStyle = spec.border
    ctx.fillText(spec.subtext, canvas.width / 2, canvas.height * 0.75)
  } else {
    ctx.font = `800 ${Math.round(canvas.height * 0.50)}px system-ui, -apple-system, sans-serif`
    ctx.fillText(spec.text, canvas.width / 2, canvas.height * 0.52)
  }
  const texture = new CanvasTexture(canvas)
  texture.colorSpace = SRGBColorSpace
  texture.needsUpdate = true
  return texture
}

function SignDecal({ spec }: { spec: DecalSpec }) {
  const texture = useMemo(() => makeSignTexture(spec), [spec])
  useEffect(() => () => texture.dispose(), [texture])
  return (
    <mesh position={[...spec.position]} rotation={[0, spec.rotationY, 0]}>
      <planeGeometry args={[spec.size[0], spec.size[1]]} />
      {spec.emissive ? (
        <meshBasicMaterial map={texture} color="#dcdcdc" side={DoubleSide} />
      ) : (
        <meshStandardMaterial map={texture} roughness={0.78} metalness={0.05} side={DoubleSide} />
      )}
    </mesh>
  )
}

/** Crisp runtime-generated Canvas2D painted signage decals for hero desktop route showcases. */
export function StageDecals({ context, layoutId }: { context: ContextPackKey; layoutId?: string }) {
  const decals = layoutId ? ROUTE_DECALS[`${context}/${layoutId}`] : undefined
  if (!decals || decals.length === 0) return null
  return (
    <>
      {decals.map((spec) => <SignDecal key={spec.id} spec={spec} />)}
    </>
  )
}
