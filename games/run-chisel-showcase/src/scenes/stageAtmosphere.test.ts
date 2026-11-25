import { describe, expect, it } from 'vitest'
import type { WorldPropEntry } from '@chisel/contracts/catalog'
import { apronMesh, CLOUD_DISTANCE, cloudPuffs, layoutGroundRect, NO_FOG, routeAtmosphere } from './stageAtmosphere'
import type { PropPlacement } from './sceneLayouts'

const prop = (id: string, min: [number, number, number], max: [number, number, number]) =>
  [id, { id, bounds: { min, max, size: [max[0] - min[0], max[1] - min[1], max[2] - min[2]] } } as unknown as WorldPropEntry] as const
const PROPS = new Map([
  prop('tile', [-1, -0.1, -1], [1, 0.05, 1]),
  prop('tower', [-3, 0, -3], [3, 12, 3]),
])
const at = (id: string, x: number, z: number, extra: Partial<PropPlacement> = {}): PropPlacement => ({ id, position: [x, 0, z], ...extra })

describe('layoutGroundRect', () => {
  it('uses the ground pieces only, so a tall piece past the floor does not widen the hole', () => {
    expect(layoutGroundRect([at('tile', 0, 0), at('tile', 4, 2), at('tower', 20, 0)], PROPS)).toEqual({ minX: -1, maxX: 5, minZ: -1, maxZ: 3 })
  })

  it('applies rotation and scale to the bounds', () => {
    const rect = layoutGroundRect([at('tile', 10, 0, { rotationY: Math.PI / 4, scale: [2, 1, 1] })], PROPS)
    const reach = (2 + 1) / Math.SQRT2
    expect(rect.minX).toBeCloseTo(10 - reach)
    expect(rect.maxX).toBeCloseTo(10 + reach)
    expect(rect.minZ).toBeCloseTo(-reach)
    expect(rect.maxZ).toBeCloseTo(reach)
  })

  it('treats a raised tile as a structure, and uses all pieces when there is no ground', () => {
    expect(layoutGroundRect([at('tile', 0, 0, { position: [0, 2, 0] }), at('tower', 10, 0)], PROPS)).toEqual({ minX: -1, maxX: 13, minZ: -3, maxZ: 3 })
  })

  it('fails loudly on a missing prop or an empty layout', () => {
    expect(() => layoutGroundRect([at('missing', 0, 0)], PROPS)).toThrow(/missing/)
    expect(() => layoutGroundRect([], PROPS)).toThrow(/without pieces/)
  })
})

describe('routeAtmosphere', () => {
  const sky = { horizon: '#c9d6d6', zenith: '#5f93c4' }
  const look = { sky, clouds: null }

  it('matches the fog color to the sky horizon', () => {
    const atmosphere = routeAtmosphere(look, '#666b58', { minX: -20, maxX: 20, minZ: -15, maxZ: 15 })
    expect(atmosphere.fog.color).toBe(sky.horizon)
    expect(atmosphere.sky).toEqual(sky)
    expect(atmosphere.clouds).toBeNull()
  })

  it('scales the fog with the layout span and takes the apron past the opaque fog', () => {
    const small = routeAtmosphere(look, '#666b58', { minX: -12, maxX: 12, minZ: -12, maxZ: 12 })
    const large = routeAtmosphere(look, '#666b58', { minX: -33, maxX: 33, minZ: -18, maxZ: 18 })
    expect(large.fog.near).toBeGreaterThan(small.fog.near)
    expect(large.fog.far).toBeCloseTo(66 * 1.1)
    for (const { fog, apron } of [small, large]) {
      expect(fog.near).toBeGreaterThanOrEqual(8)
      expect(fog.far - fog.near).toBeGreaterThanOrEqual(16)
      expect(apron.reach).toBeGreaterThan(fog.far)
    }
  })

  it('keeps the no-effect fog past every overview camera', () => {
    expect(NO_FOG('#000000').near).toBeGreaterThan(1000)
  })

  it('excludes backdrop placements from layoutGroundRect and applies route fog overrides', () => {
    const rect = layoutGroundRect([at('tile', 0, 0), { ...at('tile', 60, 0), backdrop: true }], PROPS)
    expect(rect).toEqual({ minX: -1, maxX: 1, minZ: -1, maxZ: 1 })
    const atmosphere = routeAtmosphere({
      sky: { horizon: '#2b2630', zenith: '#0f0c13' },
      clouds: null,
      fog: { color: '#1b3a32', near: 14, far: 48 },
    }, '#222222', { minX: -20, maxX: 20, minZ: -15, maxZ: 15 })
    expect(atmosphere.fog).toEqual({ color: '#1b3a32', near: 14, far: 48 })
    expect(atmosphere.sky.horizon).toBe('#1b3a32')
    expect(atmosphere.apron.reach).toBeGreaterThan(48)
  })
})

describe('apronMesh', () => {
  const hole = { minX: -4, maxX: 6, minZ: -2, maxZ: 3 }
  const { positions, indices } = apronMesh(hole, 10, -0.02)
  const vertex = (i: number) => [positions[i * 3]!, positions[i * 3 + 1]!, positions[i * 3 + 2]!] as const

  it('points every face up', () => {
    for (let t = 0; t < indices.length; t += 3) {
      const [a, b, c] = [vertex(indices[t]!), vertex(indices[t + 1]!), vertex(indices[t + 2]!)]
      const u = [b[0] - a[0], b[2] - a[2]]
      const v = [c[0] - a[0], c[2] - a[2]]
      expect(u[1]! * v[0]! - u[0]! * v[1]!).toBeGreaterThan(0)
    }
  })

  it('covers the ring area and leaves the hole open', () => {
    let area = 0
    for (let t = 0; t < indices.length; t += 3) {
      const [a, b, c] = [vertex(indices[t]!), vertex(indices[t + 1]!), vertex(indices[t + 2]!)]
      area += Math.abs((b[0] - a[0]) * (c[2] - a[2]) - (c[0] - a[0]) * (b[2] - a[2])) / 2
    }
    expect(area).toBeCloseTo(30 * 25 - 10 * 5)
    expect(new Set(Array.from({ length: 8 }, (_, i) => vertex(i)[1]))).toEqual(new Set([Math.fround(-0.02)]))
  })

  it('rejects an empty hole', () => {
    expect(() => apronMesh({ minX: 0, maxX: 0, minZ: 0, maxZ: 1 }, 5, 0)).toThrow(/non-empty hole/)
  })
})

describe('cloudPuffs', () => {
  const layer = { count: 9, elevation: [6, 20] as const, seed: 11 }

  it('gives the same sky for the same seed and a different sky for another seed', () => {
    expect(cloudPuffs(layer)).toEqual(cloudPuffs(layer))
    expect(cloudPuffs({ ...layer, seed: 12 })).not.toEqual(cloudPuffs(layer))
  })

  it('keeps every cluster above the horizon, in its band and around the full ring', () => {
    const puffs = cloudPuffs(layer)
    expect(puffs.length).toBeGreaterThanOrEqual(layer.count * 3)
    expect(puffs.length).toBeLessThanOrEqual(layer.count * 5)
    const azimuths = new Set<number>()
    for (const { center, radii } of puffs) {
      const elevation = Math.asin(center[1] / CLOUD_DISTANCE) * 180 / Math.PI
      expect(elevation).toBeGreaterThanOrEqual(layer.elevation[0])
      expect(elevation).toBeLessThan(layer.elevation[1] + 3)
      // The bottom of the puff stays above the horizon.
      expect(center[1] - radii[1]).toBeGreaterThan(0)
      azimuths.add(Math.floor((Math.atan2(center[0], -center[2]) + Math.PI) / (Math.PI / 2)))
    }
    expect(azimuths.size).toBe(4)
  })
})
