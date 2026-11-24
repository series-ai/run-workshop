import { describe, expect, it } from 'vitest'
import { castsBlobShadow } from './StagePropShadows'

const bounds = (height: number) => ({ bounds: { min: [-2, 0, -2], max: [2, height, 2], size: [4, height, 4] } }) as Parameters<typeof castsBlobShadow>[1]

describe('castsBlobShadow', () => {
  it('casts no blob from a ground piece, so a walkway gets no dark radial smudge', () => {
    expect(castsBlobShadow({ id: 'prop_sim_env_walk_path', position: [13, 0, 15] }, bounds(0.2))).toBe(false)
    expect(castsBlobShadow({ id: 'prop_cyberpunk_env_glow_pool_cyan', position: [0, 0.02, 0] }, bounds(0.03))).toBe(false)
  })

  it('casts a blob from a prop that stands on the ground', () => {
    expect(castsBlobShadow({ id: 'prop_park_gazebo', position: [17, 0.2, 15] }, bounds(2.6))).toBe(true)
  })

  it('casts no blob from a floor tile or a raised prop', () => {
    expect(castsBlobShadow({ id: 'prop_crate', position: [0, 0.8, 0] }, bounds(0.6))).toBe(false)
  })
})
