import { describe, expect, it } from 'vitest'
import { CrowdSpread, MAX_OFFSET, OFFSET_SPEED } from '../crowd'

type Point = readonly [id: number, x: number, y: number]
const FRAME = 1 / 60
const unit = (id: number, over: object = {}) => ({ id, kind: 'E01' as const, isAir: false, isColossal: false, ...over })

function run(crowd: CrowdSpread, points: readonly Point[], frames: number, anchor: number | null = null): void {
  const at = new Map(points.map(([id, x, y]) => [id, { x, y }]))
  for (let i = 0; i < frames; i++) crowd.update(points.map(([id]) => unit(id)), (id) => at.get(id)!, anchor, FRAME)
}
const drawn = (crowd: CrowdSpread, [id, x, y]: Point) => [x + crowd.of(id)[0], y + crowd.of(id)[1]] as const
const gap = (a: readonly [number, number], b: readonly [number, number]) => Math.hypot(a[0] - b[0], a[1] - b[1])

describe('crowd offsets', () => {
  it('leaves units with free space at their true positions', () => {
    const crowd = new CrowdSpread()
    run(crowd, [[1, 0, 0], [2, 12, 0], [3, 0, 12]], 120)
    for (const id of [1, 2, 3]) expect(crowd.of(id)).toEqual([0, 0])
  })

  it('separates units on the same point and obeys the limit', () => {
    const crowd = new CrowdSpread()
    const points: Point[] = [[1, 50, 50], [2, 50, 50]]
    run(crowd, points, 120)
    expect(gap(drawn(crowd, points[0]!), drawn(crowd, points[1]!))).toBeGreaterThan(7)
    const heap = Array.from({ length: 30 }, (_, i): Point => [i + 1, 50 + (i % 3), 50 + (i % 2)])
    run(crowd, heap, 240)
    for (const [id] of heap) expect(Math.hypot(...crowd.of(id))).toBeLessThanOrEqual(MAX_OFFSET + 1e-9)
  })

  it('does not use the order of the units in the state', () => {
    const points = Array.from({ length: 12 }, (_, i): Point => [i + 1, 50 + ((i * 5) % 9), 50 + ((i * 7) % 6)])
    const [a, b] = [new CrowdSpread(), new CrowdSpread()]
    run(a, points, 90)
    run(b, [...points].reverse(), 90)
    for (const [id] of points) expect(a.of(id)).toEqual(b.of(id))
  })

  it('moves slowly, also when the crowd is gone and after a slow frame', () => {
    const crowd = new CrowdSpread()
    const near: Point[] = [[1, 50, 50], [2, 51, 50], [3, 50, 51]]
    const far: Point[] = [[1, 50, 50], [2, 90, 50], [3, 50, 90]]
    for (const points of [near, far]) {
      for (let i = 0; i < 60; i++) {
        const before = near.map(([id]) => crowd.of(id))
        run(crowd, points, 1)
        near.forEach(([id], n) => expect(gap(before[n]!, crowd.of(id))).toBeLessThanOrEqual(OFFSET_SPEED * FRAME + 1e-9))
      }
    }
    for (const [id] of near) expect(crowd.of(id)).toEqual([0, 0])
    const at = new Map(near.map(([id, x, y]) => [id, { x, y }]))
    crowd.update(near.map(([id]) => unit(id)), (id) => at.get(id)!, null, 5)
    for (const [id] of near) expect(Math.hypot(...crowd.of(id))).toBeLessThanOrEqual(OFFSET_SPEED / 30 + 1e-9)
  })

  it('does not shake when positions change by less than one pixel', () => {
    const crowd = new CrowdSpread()
    const points: Point[] = [[1, 50, 50], [2, 54, 51], [3, 49, 55]]
    run(crowd, points, 120)
    const rest = points.map(([id]) => crowd.of(id))
    for (let i = 0; i < 60; i++) run(crowd, points.map(([id, x, y]): Point => [id, x + (i % 2) * 0.1, y]), 1)
    points.forEach(([id], n) => expect(crowd.of(id)).toEqual(rest[n]))
  })

  it('keeps the hero of the player, the turrets and the titans at their true positions', () => {
    const crowd = new CrowdSpread()
    const units = [unit(1), unit(2, { kind: 'turret' }), unit(3, { isColossal: true }), unit(4), unit(5, { isAir: true })]
    for (let i = 0; i < 120; i++) crowd.update(units, () => ({ x: 50, y: 50 }), 1, FRAME)
    for (const id of [1, 2, 3, 5]) expect(crowd.of(id)).toEqual([0, 0])
    expect(Math.hypot(...crowd.of(4))).toBeGreaterThan(0)
  })
})
