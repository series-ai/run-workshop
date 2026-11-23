import type { ConstructionLayout } from '@chisel/contracts/constructionKit'

type Point = ConstructionLayout['route'][number]

export function isLargeLayout(layout?: ConstructionLayout) {
  return !!layout && Math.max(layout.width, layout.depth) >= 24
}

export function routeView(route: Point[], stop: number, endTarget?: Point) {
  const [x, y, z] = route[stop]!
  const position: Point = [x, y + 1.6, z]
  const next = route[stop + 1]
  if (!next && endTarget) return { position, target: endTarget }
  const [nearX, nearY, nearZ] = next ?? route[stop - 1]!
  const sign = next ? 1 : -1
  const dx = sign * (nearX - x)
  const dz = sign * (nearZ - z)
  const distance = Math.hypot(dx, dz)
  const rise = Math.max(-distance * 0.25, Math.min(distance * 0.25, sign * (nearY - y)))
  const target: Point = [x + dx, position[1] + rise - distance * 0.09, z + dz]
  return { position, target }
}
