import type { WorldPropEntry } from '@chisel/contracts/catalog'
import type { PropPlacement } from './sceneLayouts'

/** Axis-aligned rectangle on the ground plane, in meters. */
export interface GroundRect {
  minX: number
  maxX: number
  minZ: number
  maxZ: number
}

/** Linear fog. `color` is a CSS hex color. Three.js mixes it in the output (sRGB) color space. */
export interface StageFogSettings {
  color: string
  near: number
  far: number
}

/** The eye-level atmosphere of one construction-kit layout. */
export interface RouteAtmosphere {
  fog: StageFogSettings
  /** sRGB sky colors. The horizon is the fog color, so the fogged ground meets the sky without a seam. */
  sky: { horizon: string; zenith: string }
  /** A ground plane around the layout. It has a hole at `hole`, so pits and water in the layout stay open. */
  apron: { color: string; hole: GroundRect; reach: number }
}

/** A piece whose top is at or below this height is ground: a floor tile, a road, water or a pit. */
const GROUND_TOP = 0.35
/** Fog starts at this fraction of the layout span and is opaque at FOG_FAR of the span. */
const FOG_NEAR = 0.3
const FOG_FAR = 1.1
const MIN_FOG_NEAR = 8
const MIN_FOG_DEPTH = 16
/** The apron goes past the opaque fog distance by this margin, so its outer edge is never visible. */
const APRON_MARGIN = 12
/** Share of the backdrop color at the zenith. The close-view CSS sky uses the same mix. */
const ZENITH_BACKDROP = 0.38

/**
 * Fog that has no effect. The overview cameras are at most a few hundred meters from the layout,
 * so the fog factor is zero there. It keeps the fog shader variant on, so a change to the route
 * view changes uniforms only and compiles no shader.
 */
export const NO_FOG = (color: string): StageFogSettings => ({ color, near: 10_000, far: 10_001 })

/**
 * The ground rectangle of a layout: the rotated bounds of its ground pieces on the XZ plane.
 * A layout without ground pieces uses the bounds of all its pieces.
 */
export function layoutGroundRect(placements: readonly PropPlacement[], props: ReadonlyMap<string, WorldPropEntry>): GroundRect {
  const bounded = placements.map((placement) => {
    const item = props.get(placement.id)
    if (!item) throw new Error(`Missing prop "${placement.id}" in the stage catalog.`)
    return { placement, bounds: item.bounds }
  })
  const ground = bounded.filter(({ placement, bounds }) => placement.position[1] + bounds.max[1] <= GROUND_TOP)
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

function hexChannels(hex: string): [number, number, number] {
  const match = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex)
  if (!match) throw new Error(`"${hex}" is not a #rrggbb color.`)
  return [parseInt(match[1]!, 16), parseInt(match[2]!, 16), parseInt(match[3]!, 16)]
}

/** Mixes two #rrggbb colors in sRGB, as CSS `color-mix(in srgb, ...)` does. */
export function mixSrgb(from: string, to: string, amount: number): string {
  const a = hexChannels(from)
  const b = hexChannels(to)
  return `#${a.map((x, i) => Math.round(x + (b[i]! - x) * amount).toString(16).padStart(2, '0')).join('')}`
}

/**
 * The eye-level atmosphere of a layout. The fog has the pack glow color, so it matches the stage
 * background. The fog scales with the layout span: the far layout edge fades, and the apron past it
 * is opaque fog before the horizon.
 */
export function routeAtmosphere(look: { glow: string; backdrop: string }, groundColor: string, hole: GroundRect): RouteAtmosphere {
  const span = Math.max(hole.maxX - hole.minX, hole.maxZ - hole.minZ)
  const near = Math.max(MIN_FOG_NEAR, span * FOG_NEAR)
  const far = Math.max(near + MIN_FOG_DEPTH, span * FOG_FAR)
  return {
    fog: { color: look.glow, near, far },
    sky: { horizon: look.glow, zenith: mixSrgb(look.glow, look.backdrop, ZENITH_BACKDROP) },
    apron: { color: groundColor, hole, reach: far + APRON_MARGIN },
  }
}

/**
 * Vertices and triangles of a flat ring on the plane y = `height`: a square of half-size
 * `reach` past the hole on each side, with the hole open. All faces point up.
 */
export function apronMesh(hole: GroundRect, reach: number, height: number): { positions: Float32Array; indices: Uint16Array } {
  const { minX, maxX, minZ, maxZ } = hole
  if (!(maxX > minX && maxZ > minZ && reach > 0)) throw new Error(`The apron needs a non-empty hole and a positive reach, not ${JSON.stringify({ hole, reach })}.`)
  // Corners in order around the ring: inner 0-3, outer 4-7.
  const corners: [number, number][] = [
    [minX, minZ], [maxX, minZ], [maxX, maxZ], [minX, maxZ],
    [minX - reach, minZ - reach], [maxX + reach, minZ - reach], [maxX + reach, maxZ + reach], [minX - reach, maxZ + reach],
  ]
  const positions = new Float32Array(corners.flatMap(([x, z]) => [x, height, z]))
  const indices: number[] = []
  for (let side = 0; side < 4; side++) {
    const inner = side
    const innerNext = (side + 1) % 4
    const outer = side + 4
    const outerNext = innerNext + 4
    // (inner, innerNext, outer) and (innerNext, outerNext, outer) give normals that point up (+Y).
    indices.push(inner, innerNext, outer, innerNext, outerNext, outer)
  }
  return { positions, indices: new Uint16Array(indices) }
}
