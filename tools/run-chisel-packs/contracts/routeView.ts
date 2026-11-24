import type { ConstructionLayout } from './constructionKit'

type Point = ConstructionLayout['route'][number]

/** Eye height above an authored route point, in meters. */
export const ROUTE_EYE_HEIGHT = 1.6
/** Vertical field of view of the route preview camera, in degrees. */
export const ROUTE_FOV_DEG = 68

export function isLargeLayout(layout?: Pick<ConstructionLayout, 'width' | 'depth'>) {
  return !!layout && Math.max(layout.width, layout.depth) >= 24
}

/**
 * The eye position and look target of the route preview at one stop. The showcase camera and the
 * framing check use this one rule, so the check measures the view that the preview shows.
 */
export function routeView(route: readonly Point[], stop: number, endTarget?: Point): { position: Point; target: Point } {
  const point = route[stop]
  if (!point) throw new Error(`Route stop ${stop} is outside a route of ${route.length} points.`)
  const [x, y, z] = point
  const position: Point = [x, y + ROUTE_EYE_HEIGHT, z]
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

/** Every route of a layout: the main route as `main`, then each named alternate route. */
export function layoutRoutes(layout: ConstructionLayout): { name: string; route: Point[]; endTarget?: Point }[] {
  return [
    { name: 'main', route: layout.route, endTarget: layout.routeEndTargets?.main },
    ...Object.entries(layout.alternateRoutes ?? {}).map(([name, route]) => ({
      name, route, endTarget: layout.routeEndTargets?.alternates?.[name],
    })),
  ]
}
