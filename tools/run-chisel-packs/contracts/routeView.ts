import type { WorldPropEntry } from './catalog'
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

/** Axis-aligned rectangle on the ground plane, in meters. */
export interface GroundRect {
  minX: number
  maxX: number
  minZ: number
  maxZ: number
}

/** A piece whose top is at or below this height is ground: a floor tile, a road, water or a pit. */
export const GROUND_TOP_M = 0.35

/** A layout placement as the ground rectangle reads it. Kit layouts and showcase scenes both fit it. */
export interface GroundPlacement {
  id: string
  position: readonly [number, number, number]
  rotationY?: number
  scale?: readonly [number, number, number]
  backdrop?: boolean
}

/**
 * The ground rectangle of a layout: the rotated bounds of its ground pieces on the XZ plane.
 * Distant `backdrop` props are excluded so far skylines do not distort ground bounds or fog span.
 * A layout without ground pieces uses the bounds of all its non-backdrop pieces.
 */
export function layoutGroundRect(placements: readonly GroundPlacement[], props: ReadonlyMap<string, Pick<WorldPropEntry, 'bounds'>>): GroundRect {
  const active = placements.filter((placement) => !placement.backdrop)
  const source = active.length > 0 ? active : placements
  const bounded = source.map((placement) => {
    const item = props.get(placement.id)
    if (!item) throw new Error(`Missing prop "${placement.id}" in the stage catalog.`)
    return { placement, bounds: item.bounds }
  })
  const ground = bounded.filter(({ placement, bounds }) => placement.position[1] + bounds.max[1] <= GROUND_TOP_M)
  const pieces = ground.length > 0 ? ground : bounded
  if (pieces.length === 0) throw new Error('A layout without pieces has no ground rectangle.')
  const rect: GroundRect = { minX: Infinity, maxX: -Infinity, minZ: Infinity, maxZ: -Infinity }
  for (const { placement, bounds } of pieces) {
    const [px, , pz] = placement.position
    const [sx, , sz] = placement.scale ?? [1, 1, 1]
    const sin = Math.sin(placement.rotationY ?? 0)
    const cos = Math.cos(placement.rotationY ?? 0)
    for (const x of [bounds.min[0] * sx, bounds.max[0] * sx]) {
      for (const z of [bounds.min[2] * sz, bounds.max[2] * sz]) {
        const wx = px + cos * x + sin * z
        const wz = pz - sin * x + cos * z
        rect.minX = Math.min(rect.minX, wx)
        rect.maxX = Math.max(rect.maxX, wx)
        rect.minZ = Math.min(rect.minZ, wz)
        rect.maxZ = Math.max(rect.maxZ, wz)
      }
    }
  }
  return rect
}

/** Fog starts at this fraction of the layout span and is opaque at `FOG_FAR` of the span. */
const FOG_NEAR = 0.3
const FOG_FAR = 1.1
const MIN_FOG_NEAR = 8
const MIN_FOG_DEPTH = 16

/**
 * The fog range of the route preview of a layout, in meters from the eye. It scales with the layout
 * span, so the far layout edge fades. A surface past `far` shows only the fog color.
 */
export function routeFogRange(rect: GroundRect): { near: number; far: number } {
  const span = Math.max(rect.maxX - rect.minX, rect.maxZ - rect.minZ)
  const near = Math.max(MIN_FOG_NEAR, span * FOG_NEAR)
  return { near, far: Math.max(near + MIN_FOG_DEPTH, span * FOG_FAR) }
}
