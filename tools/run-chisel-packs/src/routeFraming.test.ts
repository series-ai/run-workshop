import { BoxGeometry, DoubleSide, Mesh, MeshBasicMaterial, Vector3 } from 'three'
import { describe, expect, it } from 'vitest'
import { EDGE_VOID_RULES, FRAMING_RULES, measureEdgeVoid, measureRouteFraming, rayCone, roofTaggedWalls } from './routeFraming'

const material = new MeshBasicMaterial({ side: DoubleSide })
function box(label: string, size: [number, number, number], at: [number, number, number], hideWithRoof = false) {
  const mesh = new Mesh(new BoxGeometry(...size), material)
  mesh.position.set(...at)
  mesh.userData.placement = { label, id: label.split('#')[0], hideWithRoof }
  mesh.updateMatrixWorld(true)
  return mesh
}
const view = { position: [0, 1.6, 0] as [number, number, number], target: [0, 1.6, 10] as [number, number, number] }

describe('rayCone', () => {
  it('casts the center ray and each ring at its angle from the look direction', () => {
    const forward = new Vector3(1, -0.2, 3)
    const rays = rayCone(forward, [6, 12, 18], 8)
    expect(rays).toHaveLength(25)
    const axis = forward.clone().normalize()
    const angles = rays.map((ray) => Math.round((Math.acos(Math.min(1, ray.dot(axis))) * 180) / Math.PI))
    expect(angles).toEqual([0, ...Array(8).fill(6), ...Array(8).fill(12), ...Array(8).fill(18)])
    for (const ray of rays) expect(ray.length()).toBeCloseTo(1)
  })

  it('fails loudly on a look target at the eye', () => {
    expect(() => rayCone(new Vector3(), [6], 4)).toThrow(/no length/)
  })
})

describe('measureRouteFraming', () => {
  it('passes an open view and a far wall', () => {
    expect(measureRouteFraming(view, [])).toEqual({ medianM: Infinity, nearest: null, problems: [] })
    const far = measureRouteFraming(view, [box('prop_wall#0', [40, 20, 0.2], [0, 1.6, 6])])
    expect(far.problems).toEqual([])
    expect(far.medianM).toBeGreaterThan(5.9)
  })

  it('fails a wall 1 m in front of the eye on both rules', () => {
    const result = measureRouteFraming(view, [box('prop_wall#3', [40, 20, 0.2], [0, 1.6, 1])])
    expect(result.problems.map(({ kind }) => kind)).toEqual(['close median', 'one near surface'])
    expect(result.nearest).toEqual({ piece: 'prop_wall#3', share: 1 })
  })

  it('passes a thin post near the eye that covers only a vertical band of the view', () => {
    const result = measureRouteFraming(view, [box('prop_post#1', [0.1, 4, 0.1], [0, 1.6, 1])])
    expect(result.problems).toEqual([])
    // The center ray and the up and down rays of each ring hit the post.
    expect(result.nearest?.share).toBeCloseTo(7 / 25)
  })

  it('reports one near surface when one piece fills most of the cone but the median is far enough', () => {
    // Over half the rays hit a wall at 1.8 m. The median is 1.8 m, so only the surface rule fails.
    const result = measureRouteFraming(view, [box('prop_wall#2', [40, 20, 0.2], [0, 1.6, 1.8])])
    expect(result.medianM).toBeGreaterThan(FRAMING_RULES.minMedianM)
    expect(result.problems.map(({ kind }) => kind)).toEqual(['one near surface'])
  })
})

describe('measureEdgeVoid', () => {
  // A 20 m square floor around the eye. The view looks level along +Z, so 13 of the 25 cone rays are at or below the horizon.
  const bounds = { minX: -10, maxX: 10, minZ: -10, maxZ: 10 }
  const floor = box('prop_floor#0', [20, 0.1, 20], [0, -0.05, 0])

  it('counts the rays below the horizon that pass the map edge without a hit as void', () => {
    const result = measureEdgeVoid(view, [floor], bounds, 60)
    expect(result.rays).toBe(25)
    // The level rays and the rays 6° down pass the edge. The rays 12° and 18° down hit the floor inside the bounds.
    expect(result.voidRays).toBeGreaterThan(0)
    expect(result.share).toBeGreaterThan(EDGE_VOID_RULES.maxVoidShare)
    expect(result.problem).toEqual({ kind: 'edge void', share: result.share })
  })

  it('passes a view whose rays past the edge stop on a backdrop outside the bounds', () => {
    const backdrop = box('prop_ridge_backdrop#1', [80, 16, 1], [0, -2, 30])
    expect(measureEdgeVoid(view, [floor, backdrop], bounds, 60)).toMatchObject({ voidRays: 0, problem: null })
  })

  it('counts a backdrop past the opaque fog as void, because the view shows only fog there', () => {
    const backdrop = box('prop_ridge_backdrop#1', [80, 16, 1], [0, -2, 30])
    expect(measureEdgeVoid(view, [floor, backdrop], bounds, 20).problem?.kind).toBe('edge void')
  })

  it('ignores open sky above the horizon', () => {
    const wall = box('prop_wall#2', [40, 1.6, 0.2], [0, 0.8, 6])
    expect(measureEdgeVoid(view, [floor, wall], bounds, 60)).toMatchObject({ voidRays: 0, problem: null })
  })

  it('does not count a ray that drops into a pit inside the bounds', () => {
    const pit = { position: [0, 1.6, 0] as [number, number, number], target: [0, -4, 6] as [number, number, number] }
    expect(measureEdgeVoid(pit, [], bounds, 60).voidRays).toBe(0)
  })

  it('counts every ray below the horizon as void for an eye outside the bounds with nothing in view', () => {
    const outside = { position: [0, 1.6, 30] as [number, number, number], target: [0, 1.6, 40] as [number, number, number] }
    expect(measureEdgeVoid(outside, [floor], bounds, 60).voidRays).toBe(rayCone(new Vector3(0, 0, 1), FRAMING_RULES.ringsDeg, FRAMING_RULES.raysPerRing).filter(({ y }) => y <= 0).length)
  })
})

describe('roofTaggedWalls', () => {
  const route = [{ name: 'main', route: [[0, 0, 0], [0, 0, 6]] as [number, number, number][] }]

  it('finds a roof-tagged wall beside the route at eye level', () => {
    const found = roofTaggedWalls(route, [box('prop_upper_wall#4', [0.2, 3, 8], [1.5, 1.5, 3], true)])
    expect([...found.keys()]).toEqual(['prop_upper_wall#4'])
    expect(found.get('prop_upper_wall#4')).toMatchObject({ id: 'prop_upper_wall', routes: new Set(['main']) })
  })

  it('ignores a roof above the eye and an untagged wall', () => {
    expect(roofTaggedWalls(route, [
      box('prop_roof#0', [8, 0.3, 8], [0, 3.2, 3], true),
      box('prop_wall#1', [0.2, 3, 8], [1.5, 1.5, 3]),
    ]).size).toBe(0)
  })

  it('ignores a tagged roof seen at eye level from a raised route, because its base is above the walker floor', () => {
    expect(roofTaggedWalls(route, [box('prop_gable#2', [0.2, 2, 8], [3, 2, 3], true)]).size).toBe(0)
  })
})
