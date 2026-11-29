import { layoutGroundRect, routeFogRange, type GroundRect } from '@chisel/contracts/routeView'
import type { CloudLayer, RouteLook } from './stageLighting'

export { layoutGroundRect, type GroundRect }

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
  /** A ring of faceted clouds in the sky, or `null` for a clear or night sky. */
  clouds: CloudLayer | null
  /** A ground plane around the layout. It has a hole at `hole`, so pits and water in the layout stay open. */
  apron: { color: string; hole: GroundRect; reach: number }
}

/** The apron goes past the opaque fog distance by this margin, so its outer edge is never visible. */
const APRON_MARGIN = 12

/**
 * Fog that has no effect. The overview cameras are at most a few hundred meters from the layout,
 * so the fog factor is zero there. It keeps the fog shader variant on, so a change to the route
 * view changes uniforms only and compiles no shader.
 */
export const NO_FOG = (color: string): StageFogSettings => ({ color, near: 10_000, far: 10_001 })

/**
 * The eye-level atmosphere of a layout. The fog has the sky horizon color, so the fogged ground meets
 * the sky without a seam. The fog scales with the layout span: the far layout edge fades, and the
 * apron past it is opaque fog before the horizon.
 */
export function routeAtmosphere({ sky, clouds, fog: fogOverride }: RouteLook, groundColor: string, hole: GroundRect): RouteAtmosphere {
  const range = routeFogRange(hole)
  const near = fogOverride?.near ?? range.near
  const far = Math.max(near + 1, fogOverride?.far ?? range.far)
  const color = fogOverride?.color ?? sky.horizon
  return {
    fog: { color, near, far },
    sky: { horizon: color, zenith: sky.zenith },
    clouds,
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

/** Distance of the cloud ring from the eye. The sky shader puts it on the far plane, so only its direction counts. */
export const CLOUD_DISTANCE = 100

/** One faceted puff of a cloud cluster: an ellipsoid in sky space around the eye. */
export interface CloudPuff {
  center: readonly [number, number, number]
  radii: readonly [number, number, number]
  /** Turn about +Y, in radians, so the facets of each puff differ. */
  turn: number
}

/** A small deterministic random source (mulberry32), so a pack has the same sky on every load. */
function random(seed: number): () => number {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = state
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/**
 * The puffs of a cloud ring. The clusters are spread around the horizon at even steps with a random
 * jitter, and each cluster is a row of three to five flat puffs. Each puff center stays in the
 * elevation band, so no cloud dips under the horizon fog.
 */
export function cloudPuffs(layer: { count: number; elevation: readonly [number, number]; seed: number }): CloudPuff[] {
  const next = random(layer.seed)
  const [low, high] = layer.elevation
  const toRad = Math.PI / 180
  const puffs: CloudPuff[] = []
  for (let cluster = 0; cluster < layer.count; cluster++) {
    const azimuth = (cluster + 0.2 + 0.6 * next()) / layer.count * Math.PI * 2
    const elevation = (low + (high - low) * next()) * toRad
    const width = 9 + 9 * next()
    const pieces = 3 + Math.floor(next() * 3)
    for (let piece = 0; piece < pieces; piece++) {
      const along = (piece / (pieces - 1) - 0.5) * width
      // The middle puffs are the tallest, so each cluster has a cumulus crown.
      const crown = 1 - Math.abs(piece / (pieces - 1) - 0.5)
      const a = azimuth + along / CLOUD_DISTANCE
      const e = elevation + (crown * 1.2 + next() * 0.6) * toRad
      const radius = 2.4 + 2.2 * crown + next() * 1.2
      puffs.push({
        center: [Math.cos(e) * Math.sin(a) * CLOUD_DISTANCE, Math.sin(e) * CLOUD_DISTANCE, -Math.cos(e) * Math.cos(a) * CLOUD_DISTANCE],
        radii: [radius * 1.35, radius * 0.62, radius],
        turn: next() * Math.PI,
      })
    }
  }
  return puffs
}
