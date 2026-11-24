import { Box3, Raycaster, Vector3, type Object3D } from 'three'
import type { ConstructionLayout } from '../contracts/constructionKit'
import { ROUTE_EYE_HEIGHT, type GroundRect } from '../contracts/routeView'

type Point = ConstructionLayout['route'][number]

/**
 * The framing rules of a route end view. A ray that hits nothing within `farM` sees open sky and
 * counts as infinitely far.
 * - `minMedianM`: the median hit distance of the cone must be at least this far.
 * - `nearM` and `maxNearShare`: one piece within `nearM` must not take more than this share of the rays.
 */
export const FRAMING_RULES = {
  minMedianM: 1.5,
  nearM: 2,
  maxNearShare: 0.5,
  /** Angles of the ray rings around the look direction, in degrees. The route camera has a 68° vertical view. */
  ringsDeg: [6, 12, 18],
  raysPerRing: 8,
  farM: 200,
} as const

export type FramingProblem =
  | { kind: 'close median'; medianM: number }
  | { kind: 'one near surface'; piece: string; share: number }

export interface RouteFraming {
  /** Median hit distance of the cone in meters. `Infinity` when more than half the rays see sky. */
  medianM: number
  /** The piece with the most hits within `nearM`, and its share of all rays. */
  nearest: { piece: string; share: number } | null
  problems: FramingProblem[]
}

/** Unit directions of a cone around `forward`: the center ray, then each ring of rays. */
export function rayCone(forward: Vector3, ringsDeg: readonly number[], raysPerRing: number): Vector3[] {
  const axis = forward.clone().normalize()
  if (!Number.isFinite(axis.x) || axis.lengthSq() === 0) throw new Error('The look direction of a route view has no length.')
  const helper = Math.abs(axis.y) > 0.99 ? new Vector3(1, 0, 0) : new Vector3(0, 1, 0)
  const right = new Vector3().crossVectors(axis, helper).normalize()
  const up = new Vector3().crossVectors(right, axis)
  const rays = [axis.clone()]
  for (const degrees of ringsDeg) {
    const angle = (degrees * Math.PI) / 180
    for (let i = 0; i < raysPerRing; i++) {
      const phi = (2 * Math.PI * i) / raysPerRing
      rays.push(axis.clone().multiplyScalar(Math.cos(angle))
        .addScaledVector(right, Math.sin(angle) * Math.cos(phi))
        .addScaledVector(up, Math.sin(angle) * Math.sin(phi))
        .normalize())
    }
  }
  return rays
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b)
  const middle = Math.floor(sorted.length / 2)
  return sorted.length % 2 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2
}

/** The name of the piece a ray hit. A layout mesh carries its placement label in `userData.placement.label`. */
function pieceName(object: Object3D): string {
  const label: unknown = object.userData.placement?.label
  return typeof label === 'string' ? label : object.name || object.uuid
}

/**
 * Casts a cone of rays from the eye toward the look target against the layout meshes. The meshes must
 * have current world matrices and a double-sided material, so an eye inside a piece hits its inside.
 */
export function measureRouteFraming(view: { position: Point; target: Point }, meshes: readonly Object3D[], rules = FRAMING_RULES): RouteFraming {
  const eye = new Vector3(...view.position)
  const forward = new Vector3(...view.target).sub(eye)
  const ray = new Raycaster()
  ray.far = rules.farM
  const distances: number[] = []
  const nearCounts = new Map<string, number>()
  for (const direction of rayCone(forward, rules.ringsDeg, rules.raysPerRing)) {
    ray.set(eye, direction)
    const hit = ray.intersectObjects(meshes as Object3D[], false)[0]
    distances.push(hit ? hit.distance : Infinity)
    if (hit && hit.distance < rules.nearM) {
      const piece = pieceName(hit.object)
      nearCounts.set(piece, (nearCounts.get(piece) ?? 0) + 1)
    }
  }
  const medianM = median(distances)
  let nearest: RouteFraming['nearest'] = null
  for (const [piece, count] of nearCounts) {
    const share = count / distances.length
    if (!nearest || share > nearest.share) nearest = { piece, share }
  }
  const problems: FramingProblem[] = []
  if (medianM < rules.minMedianM) problems.push({ kind: 'close median', medianM })
  if (nearest && nearest.share > rules.maxNearShare) problems.push({ kind: 'one near surface', ...nearest })
  return { medianM, nearest, problems }
}

/**
 * The edge-void rule of a route end view. It uses the ray cone of `FRAMING_RULES`, so a route end can
 * no longer pass the median rule only because its rays look past the map edge.
 * A ray at or below the horizon is void when it leaves the layout bounds and hits no geometry before
 * the route fog is opaque. Such a ray shows the ground apron and fog past the map edge, not a
 * destination. A ray above the horizon that hits nothing sees sky, which is not void.
 * - `maxVoidShare`: a route end fails when void rays are more than this share of the whole cone.
 * - `pitFloorM`: a ray that goes below this height inside the bounds goes into a pit or water,
 *   not past the map edge.
 */
export const EDGE_VOID_RULES = {
  maxVoidShare: 0.35,
  pitFloorM: -0.5,
} as const

/**
 * The distance along a ray at which it is last inside the rectangle on the XZ plane, or `null` when
 * the ray never is inside it.
 */
function exitDistance(origin: Vector3, direction: Vector3, rect: GroundRect): number | null {
  let enter = 0
  let leave = Infinity
  for (const [o, d, min, max] of [[origin.x, direction.x, rect.minX, rect.maxX], [origin.z, direction.z, rect.minZ, rect.maxZ]] as const) {
    if (Math.abs(d) < 1e-9) {
      if (o < min || o > max) return null
      continue
    }
    const a = (min - o) / d
    const b = (max - o) / d
    enter = Math.max(enter, Math.min(a, b))
    leave = Math.min(leave, Math.max(a, b))
  }
  return leave >= enter ? leave : null
}

export interface EdgeVoid {
  /** Void rays as a share of the whole cone. */
  share: number
  voidRays: number
  rays: number
  problem: { kind: 'edge void'; share: number } | null
}

/**
 * Measures how much of a route end view looks past the layout edge into the void. `bounds` is the
 * layout ground rectangle, and `fogFarM` is the distance at which the route fog is opaque. Geometry
 * outside the bounds, such as a backdrop ridge, stops a ray as a hit inside the bounds does.
 */
export function measureEdgeVoid(
  view: { position: Point; target: Point },
  meshes: readonly Object3D[],
  bounds: GroundRect,
  fogFarM: number,
  rules = EDGE_VOID_RULES,
  cone = FRAMING_RULES,
): EdgeVoid {
  const eye = new Vector3(...view.position)
  const forward = new Vector3(...view.target).sub(eye)
  const ray = new Raycaster()
  ray.far = fogFarM
  const fan = rayCone(forward, cone.ringsDeg, cone.raysPerRing)
  let voidRays = 0
  for (const direction of fan) {
    if (direction.y > 0) continue
    ray.set(eye, direction)
    if (ray.intersectObjects(meshes as Object3D[], false).length > 0) continue
    const leave = exitDistance(eye, direction, bounds)
    // The ray drops into a pit or water inside the bounds when it is below the pit floor where it leaves them.
    if (leave !== null && eye.y + direction.y * leave < rules.pitFloorM) continue
    voidRays++
  }
  const share = voidRays / fan.length
  return {
    share,
    voidRays,
    rays: fan.length,
    problem: share > rules.maxVoidShare ? { kind: 'edge void', share } : null,
  }
}

/** Compass directions of the eye-level wall probe. */
const WALL_PROBE_DIRECTIONS = 16
/** The probe sees a tagged piece within this distance of the eye. */
const WALL_PROBE_M = 10
/** Spacing of the wall probe along each route, in meters. */
const WALL_PROBE_SPACING = 1
/** A hit face with a smaller vertical normal component is a wall face, not a roof slope or a ceiling. */
const WALL_FACE_MAX_NORMAL_Y = 0.35
/** A wall stands on the floor: its lowest point is at most this far above the floor of the walker. */
const WALL_BASE_ABOVE_FLOOR_M = 0.5

/**
 * Finds the roof-tagged pieces that stand as walls at eye level beside a route. The probe casts level
 * rays at eye height in all compass directions along each route. It reports a `hideWithRoof` piece
 * when a ray hits it first within `WALL_PROBE_M`, the hit face is vertical, and the piece reaches down
 * to the floor of the walker. Turning roofs off opens such a wall into the fog. A roof seen from a
 * raised route has a sloped face or a base above the walker floor, so the probe does not report it.
 * It returns the hit count for each piece label, with the routes that see it.
 */
export function roofTaggedWalls(routes: readonly { name: string; route: readonly Point[] }[], meshes: readonly Object3D[]) {
  const ray = new Raycaster()
  ray.far = WALL_PROBE_M
  const eye = new Vector3()
  const direction = new Vector3()
  const normal = new Vector3()
  const bottoms = new Map<Object3D, number>()
  const bottomOf = (object: Object3D) => {
    let bottom = bottoms.get(object)
    if (bottom === undefined) {
      bottom = new Box3().setFromObject(object).min.y
      bottoms.set(object, bottom)
    }
    return bottom
  }
  const found = new Map<string, { id: string; hits: number; routes: Set<string> }>()
  for (const { name, route } of routes) {
    for (let i = 1; i < route.length; i++) {
      const start = new Vector3(...route[i - 1]!)
      const end = new Vector3(...route[i]!)
      const steps = Math.max(1, Math.ceil(start.distanceTo(end) / WALL_PROBE_SPACING))
      for (let step = i === 1 ? 0 : 1; step <= steps; step++) {
        eye.lerpVectors(start, end, step / steps)
        const floor = eye.y
        eye.y += ROUTE_EYE_HEIGHT
        for (let k = 0; k < WALL_PROBE_DIRECTIONS; k++) {
          const angle = (2 * Math.PI * k) / WALL_PROBE_DIRECTIONS
          ray.set(eye, direction.set(Math.cos(angle), 0, Math.sin(angle)))
          const hit = ray.intersectObjects(meshes as Object3D[], false)[0]
          const tag = hit?.object.userData.placement
          if (!hit?.face || !tag?.hideWithRoof) continue
          normal.copy(hit.face.normal).transformDirection(hit.object.matrixWorld)
          if (Math.abs(normal.y) > WALL_FACE_MAX_NORMAL_Y || bottomOf(hit.object) > floor + WALL_BASE_ABOVE_FLOOR_M) continue
          const entry = found.get(tag.label) ?? { id: tag.id, hits: 0, routes: new Set<string>() }
          entry.hits++
          entry.routes.add(name)
          found.set(tag.label, entry)
        }
      }
    }
  }
  return found
}
