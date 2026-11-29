import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { PackCatalog } from '@chisel/contracts/catalog'
import { COLOR_DIRECTION } from '@chisel/contracts/colorDirection'
import { CONTEXT_PACK_KEYS } from '@chisel/contracts/packs'
import { PACK_LOOKS, packLookFor, parsePackLooks, patchedLayoutIds, stageLightingFor } from './stageLighting'

const catalogs = Object.fromEntries(CONTEXT_PACK_KEYS.map((pack) => [
  pack,
  JSON.parse(readFileSync(resolve(import.meta.dirname, '../../public/catalog', pack, 'catalog.json'), 'utf8')) as PackCatalog,
]))
const layoutsOf = (pack: keyof typeof catalogs) => catalogs[pack]!.constructionKit?.layouts ?? []

describe('stage look data', () => {
  it('keeps the old day rig for the five-pack overview', () => {
    const { overview, ambientGround } = COLOR_DIRECTION
    expect(stageLightingFor('all')).toEqual({
      hemisphere: { sky: overview.fill, ground: ambientGround, intensity: 1.15 },
      key: { position: [-5, 9, 4], color: overview.key, intensity: 2.9 },
      directionals: [
        { position: [4, 3, 3], color: overview.fill, intensity: 0.56 },
        { position: [4, 6, -6], color: overview.rim, intensity: 1.4 },
      ],
      practicals: false,
      exposure: 1,
      specular: 1,
    })
  })

  it.each(CONTEXT_PACK_KEYS)('names only real %s layouts in its layout patches', (pack) => {
    const ids = new Set(layoutsOf(pack).map(({ id }) => id))
    for (const id of patchedLayoutIds(pack)) expect(ids, `${pack} look patches unknown layout "${id}"`).toContain(id)
  })

  it('patches Skullgate canyon lighting and gives every Monsters layout its biome fog without altering other base lighting', () => {
    const base = PACK_LOOKS.monsters.base
    for (const layout of layoutsOf('monsters')) {
      const look = packLookFor('monsters', layout)
      expect(look.route.fog).toBeDefined()
      if (layout.id === 'skullgate-ossuary') {
        expect(look.route.sky).not.toEqual(base.route.sky)
        expect(look.route.clouds).not.toBeNull()
        expect(look.lighting.key.intensity).toBeGreaterThan(base.lighting.key.intensity)
        // The patch names no exposure, so the base value stays.
        expect(look.lighting.exposure).toBe(base.lighting.exposure)
      } else if (layout.id === 'ash-king-colonnade') {
        expect(look.lighting.hemisphere.intensity).toBeGreaterThan(base.lighting.hemisphere.intensity)
        expect(look.route.sky).toEqual(base.route.sky)
        expect(look.route.clouds).toBeNull()
      } else {
        expect(look.lighting).toEqual(base.lighting)
        expect(look.route.sky).toEqual(base.route.sky)
        expect(look.route.clouds).toBeNull()
      }
    }
  })

  it('gives the Cyberpunk large-layout rig to large layouts only', () => {
    for (const layout of layoutsOf('cyberpunk')) {
      const look = packLookFor('cyberpunk', layout)
      const large = Math.max(layout.width, layout.depth) >= 24
      expect(look.lighting.practicals).toBe(!large)
      expect(look.lighting.directionals.length).toBe(large ? 2 : 0)
      // Both sizes share the purple city sky.
      expect(look.route.sky).toEqual(PACK_LOOKS.cyberpunk.base.route.sky)
    }
  })

  it('keeps the sun as the first light and the day packs brighter in the sun than in the sky fill', () => {
    for (const pack of ['medieval', 'ww2', 'sim'] as const) {
      const { lighting, route } = packLookFor(pack)
      expect(lighting.key.intensity / lighting.hemisphere.intensity).toBeGreaterThan(2.9 / 1.15)
      expect(route.clouds).not.toBeNull()
    }
  })

  it('fails loudly on malformed look data', () => {
    const good = structuredClone(PACK_LOOKS) as Record<string, unknown>
    expect(() => parsePackLooks(good)).not.toThrow()
    const { medieval: _, ...missing } = good
    expect(() => parsePackLooks(missing)).toThrow()
    const badColor = structuredClone(good) as { sim: { base: { route: { sky: { horizon: string } } } } }
    badColor.sim.base.route.sky.horizon = 'blue'
    expect(() => parsePackLooks(badColor)).toThrow(/#rrggbb/)
    const unknownField = structuredClone(good) as { ww2: { base: { lighting: Record<string, unknown> } } }
    unknownField.ww2.base.lighting.bloom = 1
    expect(() => parsePackLooks(unknownField)).toThrow()
    const twin = structuredClone(good) as { sim: { base: { lighting: { directionals: unknown[] } } } }
    twin.sim.base.lighting.directionals.push(twin.sim.base.lighting.directionals[0])
    expect(() => parsePackLooks(twin)).toThrow(/one light twice/)
    const badPatch = structuredClone(good) as { monsters: { layouts: Record<string, unknown> } }
    badPatch.monsters.layouts['skullgate-ossuary'] = { lighting: { key: { intensity: -1 } } }
    expect(() => parsePackLooks(badPatch)).toThrow()
  })
})
