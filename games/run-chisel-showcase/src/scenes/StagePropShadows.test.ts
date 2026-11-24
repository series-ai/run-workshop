import { describe, expect, it } from 'vitest'
import { castsBlobShadow } from './StagePropShadows'

const box = (width: number, height: number, depth: number) =>
  ({ bounds: { min: [-width / 2, 0, -depth / 2], max: [width / 2, height, depth / 2], size: [width, height, depth] } }) as Parameters<typeof castsBlobShadow>[1]
const bounds = (height: number) => box(4, height, 4)

describe('castsBlobShadow', () => {
  it('casts no blob from a ground piece, so a walkway gets no dark radial smudge', () => {
    expect(castsBlobShadow({ id: 'prop_sim_env_walk_path', position: [13, 0, 15] }, bounds(0.2))).toBe(false)
    expect(castsBlobShadow({ id: 'prop_cyberpunk_env_glow_pool_cyan', position: [0, 0.02, 0] }, bounds(0.03))).toBe(false)
  })

  it('casts a blob from a solid prop that stands on the ground', () => {
    expect(castsBlobShadow({ id: 'prop_city_sedan', position: [-6, 0.1, -12.7] }, box(2, 1.5, 4.2))).toBe(true)
    expect(castsBlobShadow({ id: 'prop_stock_rack', position: [-2.9, 0.16, -18.7] }, box(1.68, 1.9, 0.62))).toBe(true)
    expect(castsBlobShadow({ id: 'prop_sim_env_wall_shelving', position: [3.2, 0.16, -19.58] }, box(2.02, 2.46, 0.48))).toBe(true)
  })

  it('casts no blob from a walk-in structure, so its open floor gets no dark smudge', () => {
    expect(castsBlobShadow({ id: 'prop_sim_env_park_pergola', position: [-11, 0.2, -17] }, box(2, 2.5, 2))).toBe(false)
    expect(castsBlobShadow({ id: 'prop_sim_env_boatwright_shop', position: [-1, 0, -18] }, box(6, 3.8, 4))).toBe(false)
    expect(castsBlobShadow({ id: 'prop_sim_env_shop_recess', position: [-1, 0.16, -15.76] }, box(2, 2.8, 1.5))).toBe(false)
    expect(castsBlobShadow({ id: 'prop_sim_env_tram_shelter', position: [6, 0.2, 12.6] }, box(3.7, 2.6, 1.6))).toBe(false)
  })

  it('reads the placement scale: a narrow copy of a structure is solid', () => {
    expect(castsBlobShadow({ id: 'prop_sim_env_park_pergola', position: [0, 0, 0], scale: [0.6, 1, 1] }, box(2, 2.5, 2))).toBe(true)
  })

  it('keeps explicit contact footprints for large solid props above the walk-in size threshold', () => {
    expect(castsBlobShadow({ id: 'prop_city_bus', position: [0, 0.09, 0] }, box(2.85, 3.1, 6.4))).toBe(true)
    expect(castsBlobShadow({ id: 'prop_lantern_noodle_bar', position: [0, 0.1, 0] }, box(3.8, 2.8, 2.0))).toBe(true)
  })

  it('casts no blob from a floor tile or a raised prop', () => {
    expect(castsBlobShadow({ id: 'prop_crate', position: [0, 0.8, 0] }, bounds(0.6))).toBe(false)
  })
})
