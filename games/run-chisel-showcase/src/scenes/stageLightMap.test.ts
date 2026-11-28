import { describe, expect, it } from 'vitest'
import { LIGHT_MAPS, type LightMap } from '@chisel/contracts/lightMap'
import { CONTEXT_PACK_KEYS } from '@chisel/contracts/packs'
import { layoutHalos, propEmissive, propEmissives, propTranslucent } from './stageLightMap'

const MAP: LightMap = {
  version: 1,
  pack: 'cyberpunk',
  gain: { halo: 0.5, emissive: 0.8 },
  props: {
    prop_lamp: {
      emissive: { region: 'eye', strength: 1 },
      halos: [
        { kind: 'glow', offset: [1, 3, 0], color: '#40f5ce', radius: 0.6, intensity: 0.8 },
        { kind: 'floor', offset: [0, 0.02, 2], color: '#40f5ce', radius: 2, intensity: 0.4 },
      ],
    },
  },
}

describe('layoutHalos', () => {
  it('gives each placement of a mapped prop its halos and skips other props', () => {
    const halos = layoutHalos([
      { id: 'prop_lamp', position: [10, 1, 0] },
      { id: 'prop_crate', position: [0, 0, 0] },
      { id: 'prop_lamp', position: [-4, 0, 6] },
    ], MAP)
    expect(halos).toHaveLength(4)
    expect(halos[0]).toEqual({ kind: 'glow', position: [11, 4, 0], rotationY: 0, radius: 0.6, color: '#40f5ce', intensity: 0.4 })
    expect(halos[3]?.position).toEqual([-4, 0.02, 8])
  })

  it('turns the offset with the placement and scales it with the placement scale', () => {
    const [glow, floor] = layoutHalos([{ id: 'prop_lamp', position: [0, 0, 0], rotationY: Math.PI / 2, scale: [2, 1, 1] }], MAP)
    // A quarter turn about +Y moves prop +X to layout -Z, and prop +Z to layout +X.
    expect(glow!.position[0]).toBeCloseTo(0)
    expect(glow!.position[2]).toBeCloseTo(-2)
    expect(floor!.position[0]).toBeCloseTo(2)
    expect(glow!.radius).toBeCloseTo(1.2)
    expect(floor!.rotationY).toBeCloseTo(Math.PI / 2)
  })
})

describe('propEmissive', () => {
  it('applies the pack emissive gain and returns nothing for an unmapped prop', () => {
    expect(propEmissive(MAP, 'prop_lamp')).toEqual({ region: 'eye', strength: 0.8 })
    expect(propEmissive(MAP, 'prop_crate')).toBeUndefined()
  })

  it('returns 2-region emissives and translucent optics when configured', () => {
    const dualMap: LightMap = {
      ...MAP,
      props: {
        prop_sign: {
          emissive: [{ region: 'accent', strength: 1.5 }, { region: 'eye', strength: 1 }],
          translucent: { opacity: 0.55, fresnel: 1.0 },
          halos: [],
        },
      },
    }
    const glows = propEmissives(dualMap, 'prop_sign')
    expect(glows).toHaveLength(2)
    expect(glows[0]?.region).toBe('accent')
    expect(glows[0]?.strength).toBeCloseTo(1.2, 5)
    expect(glows[1]?.region).toBe('eye')
    expect(glows[1]?.strength).toBeCloseTo(0.8, 5)
    expect(propTranslucent(dualMap, 'prop_sign')).toEqual({ opacity: 0.55, fresnel: 1.0 })
  })
})

describe('LIGHT_MAPS', () => {
  it('has a light map for each context pack with at least one halo', () => {
    for (const pack of CONTEXT_PACK_KEYS) {
      expect(LIGHT_MAPS[pack].pack).toBe(pack)
      expect(Object.values(LIGHT_MAPS[pack].props).some(({ halos }) => halos.length > 0)).toBe(true)
    }
  })
})
