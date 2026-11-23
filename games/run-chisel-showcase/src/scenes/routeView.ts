import type { ConstructionLayout } from '@chisel/contracts/constructionKit'

type Point = ConstructionLayout['route'][number]

export function isLargeLayout(layout?: ConstructionLayout) {
  return !!layout && Math.max(layout.width, layout.depth) >= 24
}

export function routeView(route: Point[], stop: number) {
  const [x, y, z] = route[stop]!
  const [aheadX, aheadY, aheadZ] = route[stop + 1] ?? route[stop - 1]!
  const distance = Math.hypot(aheadX - x, aheadZ - z)
  const rise = Math.max(-distance * 0.25, Math.min(distance * 0.25, aheadY - y))
  const position: Point = [x, y + 1.6, z]
  const target: Point = [aheadX, position[1] + rise - distance * 0.09, aheadZ]
  return { position, target }
}
