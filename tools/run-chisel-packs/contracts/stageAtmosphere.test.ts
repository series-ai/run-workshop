import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { CONTEXT_PACK_KEYS, type ContextPackKey } from './packs'
import { STAGE_ATMOSPHERE, stageAtmosphereSchema, stageRouteLightsFor, stageRouteVolumetricsFor } from './stageAtmosphere'

function layoutIdsFor(pack: ContextPackKey): Set<string> {
  const file = join(import.meta.dirname, 'data/environment-levels', `${pack}.json`)
  const layouts = JSON.parse(readFileSync(file, 'utf8')) as Array<{ id: string }>
  return new Set(layouts.map((layout) => layout.id))
}

describe('stage atmosphere contract', () => {
  it('references only real pack/layout keys from environment-levels', () => {
    const byPack = new Map<ContextPackKey, Set<string>>(CONTEXT_PACK_KEYS.map((pack) => [pack, layoutIdsFor(pack)]))
    for (const key of Object.keys(STAGE_ATMOSPHERE.routes)) {
      const [pack, layoutId] = key.split('/') as [ContextPackKey, string]
      expect(byPack.get(pack)?.has(layoutId), `${key} is not a known environment layout`).toBe(true)
    }
  })

  it('keeps GTAO-safe Points volumetric bounds and exposes helper accessors', () => {
    const monstersVol = stageRouteVolumetricsFor('monsters', 'ash-king-colonnade')
    expect(monstersVol?.count).toBeLessThanOrEqual(64)
    expect(monstersVol?.opacity).toBeLessThanOrEqual(0.2)
    expect(stageRouteLightsFor('medieval', 'harrowgate').length).toBeGreaterThanOrEqual(3)
    expect(stageRouteLightsFor('medieval', undefined)).toEqual([])
  })

  it('rejects oversized volumetric opacity or unknown pack keys', () => {
    expect(() =>
      stageAtmosphereSchema.parse({
        version: 1,
        routes: {
          'unknown/foo': {},
        },
      }),
    ).toThrow()
    expect(() =>
      stageAtmosphereSchema.parse({
        version: 1,
        routes: {
          'monsters/ash-king-colonnade': {
            volumetrics: { center: [0, 2, 0], spread: [2, 2, 2], count: 24, color: '#58ff96', baseSize: 80, opacity: 0.75 },
          },
        },
      }),
    ).toThrow()
  })
})
