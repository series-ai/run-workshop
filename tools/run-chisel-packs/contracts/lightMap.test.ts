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
        for (const { offset } of entry.halos) {
          offset.forEach((value, axis) => {
            expect(value, `${pack}/${id} halo offset ${JSON.stringify(offset)}`).toBeGreaterThanOrEqual(prop!.bounds.min[axis]! - OFFSET_MARGIN_M)
            expect(value, `${pack}/${id} halo offset ${JSON.stringify(offset)}`).toBeLessThanOrEqual(prop!.bounds.max[axis]! + OFFSET_MARGIN_M)
          })
        }
      }
    })
  }

  it('rejects an entry with no emissive region and no halo, and an unknown halo kind', () => {
    const base = { version: 1, pack: 'sim', gain: { halo: 0.4, emissive: 0.5 } }
    expect(() => lightMapSchema.parse({ ...base, props: { prop_lamp: { halos: [] } } })).toThrow(/emissive region or at least one halo/)
    expect(() => lightMapSchema.parse({
      ...base,
      props: { prop_lamp: { halos: [{ kind: 'spot', offset: [0, 1, 0], color: '#ffe2a8', radius: 1, intensity: 0.5 }] } },
    })).toThrow()
  })
})
