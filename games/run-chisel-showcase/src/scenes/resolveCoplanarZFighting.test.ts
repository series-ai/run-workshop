import { BoxGeometry } from 'three'
import { describe, expect, it } from 'vitest'
import { resolveCoplanarOffsets } from './resolveCoplanarZFighting'

describe('resolveCoplanarOffsets', () => {
  it('leaves non-overlapping abutting tiles untouched at zero offset', () => {
    const slab = new BoxGeometry(2, 0.16, 2)
    slab.translate(0, 0.08, 0)
    const offsets = resolveCoplanarOffsets([
      { placementIndex: 0, placement: { id: 'prop_cobble_road_tile', position: [0, 0, 0] }, geometry: slab },
      { placementIndex: 1, placement: { id: 'prop_cobble_road_tile', position: [2, 0, 0] }, geometry: slab },
    ])
    expect(offsets.size).toBe(0)
    slab.dispose()
  })

  it('separates overlapping floor slabs and pushes ground tiles downward below structures', () => {
    const slab = new BoxGeometry(2, 0.16, 2)
    slab.translate(0, 0.08, 0)
    const offsets = resolveCoplanarOffsets([
      { placementIndex: 0, placement: { id: 'prop_cobble_road_tile', position: [0, 0, 0] }, geometry: slab },
      { placementIndex: 1, placement: { id: 'prop_timber_hall', position: [0.4, 0, 0] }, geometry: slab },
    ])
    // Structure stays anchored; floor tile drops downward cleanly.
    expect(offsets.get(1)).toBeUndefined()
    const groundOff = offsets.get(0)
    expect(groundOff).toBeDefined()
    expect(groundOff![1]).toBeLessThanOrEqual(-0.0044)
    slab.dispose()
  })

  it('separates coplanar overlapping vertical walls along their shared normal', () => {
    const wall = new BoxGeometry(4, 3, 1)
    wall.translate(0, 1.5, 0)
    const offsets = resolveCoplanarOffsets([
      { placementIndex: 0, placement: { id: 'prop_townhouse_a', position: [0, 0, 0] }, geometry: wall },
      { placementIndex: 1, placement: { id: 'prop_townhouse_b', position: [2, 0, 0] }, geometry: wall },
    ])
    expect(offsets.size).toBe(1)
    const shifted = offsets.get(1)!
    expect(Math.abs(shifted[2])).toBeGreaterThanOrEqual(0.0044)
    wall.dispose()
  })

  it('separates 45-degree rotated oblique coplanar overlaps', () => {
    const panel = new BoxGeometry(4, 2, 0.5)
    panel.translate(0, 1, 0)
    const angle = Math.PI / 4
    const offsets = resolveCoplanarOffsets([
      { placementIndex: 0, placement: { id: 'prop_hedge_a', position: [0, 0, 0], rotationY: angle }, geometry: panel },
      { placementIndex: 1, placement: { id: 'prop_hedge_b', position: [1, 0, -1], rotationY: angle }, geometry: panel },
    ])
    expect(offsets.size).toBe(1)
    const shifted = offsets.get(1)!
    // Normal for 45° rotated panel is (sin(45°), 0, cos(45°)) -> dot(n, shifted) must exceed 4.4mm
    const normalSep = Math.abs(Math.SQRT1_2 * shifted[0] + Math.SQRT1_2 * shifted[2])
    expect(normalSep).toBeGreaterThanOrEqual(0.0044)
    panel.dispose()
  })
})
