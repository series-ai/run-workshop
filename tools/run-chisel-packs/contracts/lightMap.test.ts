import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { packCatalogSchema } from './catalog'
import { LIGHT_MAPS, lightMapSchema } from './lightMap'
import { CONTEXT_PACK_KEYS } from './packs'

/** A halo offset may sit this far outside the prop bounds, for a pool of light in front of a lamp. */
const OFFSET_MARGIN_M = 1.5

const catalogOf = (pack: string) => packCatalogSchema.parse(JSON.parse(readFileSync(
  join(import.meta.dirname, '../../../games/run-chisel-showcase/public/catalog', pack, 'catalog.json'), 'utf8',
)))

describe('light maps', () => {
  for (const pack of CONTEXT_PACK_KEYS) {
    it(`maps only ${pack} props that exist, with halos near the prop`, () => {
      const props = new Map(catalogOf(pack).props.map((prop) => [prop.id, prop]))
      for (const [id, entry] of Object.entries(LIGHT_MAPS[pack].props)) {
        const prop = props.get(id)
        expect(prop, `${pack}/${id} is not in the ${pack} catalog`).toBeDefined()
        for (const halo of entry.halos) {
          halo.offset.forEach((value, axis) => {
            expect(value, `${pack}/${id} halo offset ${JSON.stringify(halo.offset)}`).toBeGreaterThanOrEqual(prop!.bounds.min[axis]! - OFFSET_MARGIN_M)
            expect(value, `${pack}/${id} halo offset ${JSON.stringify(halo.offset)}`).toBeLessThanOrEqual(prop!.bounds.max[axis]! + OFFSET_MARGIN_M)
          })
          // Halo-discipline guardrail: keep glow halos tight so sculpted geometry never washes out.
          const maxRadius = halo.kind === 'glow' ? 3.5 : 4.5
          expect(halo.radius, `${pack}/${id} ${halo.kind} halo radius`).toBeLessThanOrEqual(maxRadius)
          expect(halo.intensity, `${pack}/${id} ${halo.kind} halo intensity`).toBeLessThanOrEqual(1.2)
        }
      }
    })
  }

  it('rejects an entry with no emissive region and no halo, and an unknown halo kind', () => {
    const base = { version: 1, pack: 'sim', gain: { halo: 0.4, emissive: 0.5 } }
    expect(() => lightMapSchema.parse({ ...base, props: { prop_lamp: { halos: [] } } })).toThrow(/emissive region, translucent optics, or at least one halo/)
    expect(() => lightMapSchema.parse({
      ...base,
      props: { prop_lamp: { halos: [{ kind: 'spot', offset: [0, 1, 0], color: '#ffe2a8', radius: 1, intensity: 0.5 }] } },
    })).toThrow()
  })

  it('accepts 2-region emissive arrays and translucent hologram entries', () => {
    const base = { version: 1, pack: 'cyberpunk', gain: { halo: 1, emissive: 1 } }
    const parsed = lightMapSchema.parse({
      ...base,
      props: {
        prop_neon_dual: {
          emissive: [{ region: 'accent', strength: 1.4 }, { region: 'eye', strength: 1.2 }],
          halos: [],
        },
        prop_holo_dragon: {
          translucent: { opacity: 0.52, additive: true, fresnel: 1.1 },
          halos: [],
        },
      },
    })
    expect(Array.isArray(parsed.props.prop_neon_dual?.emissive)).toBe(true)
    expect(parsed.props.prop_holo_dragon?.translucent?.opacity).toBe(0.52)
  })
})
