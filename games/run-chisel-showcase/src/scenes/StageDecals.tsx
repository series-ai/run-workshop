import { useEffect, useMemo } from 'react'
import { CanvasTexture, DoubleSide, SRGBColorSpace } from 'three'
import type { ContextPackKey } from '@chisel/contracts/packs'
import { stageRouteDecalsFor, type RouteDecalSpec } from '@chisel/contracts/stageAtmosphere'

function makeSignTexture(spec: RouteDecalSpec): CanvasTexture {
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

function SignDecal({ spec }: { spec: RouteDecalSpec }) {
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

/** Crisp runtime-generated Canvas2D painted signage decals driven by `stage-atmosphere.json`. */
export function StageDecals({ context, layoutId }: { context: ContextPackKey; layoutId?: string }) {
  const decals = stageRouteDecalsFor(context, layoutId)
  if (decals.length === 0) return null
  return (
    <>
      {decals.map((spec) => <SignDecal key={spec.id} spec={spec} />)}
    </>
  )
}
