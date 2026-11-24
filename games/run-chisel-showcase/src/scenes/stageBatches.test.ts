import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { PackCatalog, WorldPropEntry } from '@chisel/contracts/catalog'
import { CONTEXT_PACK_KEYS } from '@chisel/contracts/packs'
import { groupStagePlacements, type StageBatchRule } from './stageBatches'
import type { PropPlacement } from './sceneLayouts'

const item = (id: string, clips?: string[]) => ({ id, clips }) as unknown as WorldPropEntry
const PROPS = new Map([
  item('prop_floor'),
  item('prop_crate'),
  item('prop_windmill', ['Spin']),
].map((entry) => [entry.id, entry]))
const at = (id: string, x: number, z: number, extra: Partial<PropPlacement> = {}): PropPlacement => ({ id, position: [x, 0, z], ...extra })
const group = (placements: PropPlacement[], rule: StageBatchRule, materialKeyFor: (entry: WorldPropEntry, index: number) => string = (entry) => entry.id === 'prop_floor' ? 'floor' : 'base') =>
  groupStagePlacements({ placements, props: PROPS, rule, materialKeyFor, isFloorTile: (id) => id === 'prop_floor' })

describe('layout batches', () => {
  it('puts every static placement of one prop and material in one batch across the layout', () => {
    const batches = group([at('prop_crate', -30, -30), at('prop_floor', 0, 0), at('prop_crate', 30, 30), at('prop_floor', 40, -40)], { kind: 'layout' })
    expect(batches.map(({ key, placements }) => [key, placements.length])).toEqual([['base/prop_crate', 2], ['floor/prop_floor', 2]])
    expect(batches[0]!.firstIndex).toBe(0)
    expect(batches[1]!.firstIndex).toBe(1)
  })

  it('keeps animated props and placements with a clip as single props', () => {
    const batches = group([
      at('prop_windmill', 0, 0), at('prop_windmill', 1, 0),
      at('prop_crate', 0, 1, { clip: 'Open' }), at('prop_crate', 0, 2), at('prop_crate', 0, 3),
    ], { kind: 'layout' })
    expect(batches.map(({ key, placements }) => [key, placements.length])).toEqual([
      ['single:base/prop_windmill@0,0,0', 1], ['single:base/prop_windmill@1,0,0', 1], ['single:base/prop_crate@0,0,1', 1], ['base/prop_crate', 2],
    ])
  })

  it('splits one prop into one batch per material', () => {
    const batches = group([at('prop_crate', 0, 0), at('prop_crate', 1, 0), at('prop_crate', 2, 0)], { kind: 'layout' }, (_, index) => index === 1 ? 'backdrop:prop_crate' : 'base')
    expect(batches.map(({ key, placements }) => [key, placements.length])).toEqual([['base/prop_crate', 2], ['backdrop:prop_crate/prop_crate', 1]])
  })

  it('keeps each placement transform in the batch', () => {
    const tilted = at('prop_crate', 4, 5, { rotationY: 1.2, scale: [2, 1, 3] })
    const [batch] = group([at('prop_crate', 0, 0), tilted], { kind: 'layout' })
    expect(batch!.placements[1]).toBe(tilted)
  })

  it('keys a single prop by its placement, not by its list index', () => {
    // A roof toggle removes placements before the animated props. A key by list index then moves
    // the element of one animated prop to another prop, and the reused element loads the wrong GLB.
    const PROPS_WITH_LAMP = new Map([...PROPS, ['prop_lamp', item('prop_lamp', ['Flicker'])]])
    const keys = (placements: PropPlacement[]) => new Map(groupStagePlacements({
      placements, props: PROPS_WITH_LAMP, rule: { kind: 'layout' }, materialKeyFor: () => 'base', isFloorTile: () => false,
    }).filter(({ placements: [first] }) => first!.id !== 'prop_crate').map(({ key, item: entry, placements: [first] }) => [key, `${entry.id}@${first!.position.join(',')}`]))
    const roof = at('prop_crate', 0, 0)
    const windmill = at('prop_windmill', 1, 0)
    const lamp = at('prop_lamp', 2, 0)
    const withRoof = keys([roof, windmill, lamp])
    const withoutRoof = keys([windmill, lamp])
    expect([...withoutRoof]).toEqual([...withRoof])
    const swapped = keys([lamp, windmill])
    for (const [key, prop] of swapped) expect(withRoof.get(key)).toBe(prop)
  })

  it('gives two single placements at the same spot their own keys', () => {
    const batches = group([at('prop_windmill', 0, 0), at('prop_windmill', 0, 0)], { kind: 'layout' })
    expect(new Set(batches.map(({ key }) => key)).size).toBe(2)
  })

  it('fails loudly on a prop that the catalog does not have', () => {
    expect(() => group([at('prop_missing', 0, 0)], { kind: 'layout' })).toThrow(/prop_missing/)
  })
})

describe('cell batches', () => {
  it('batches floor tiles per cell and keeps other props single', () => {
    const batches = group([
      at('prop_floor', 0.5, 0.5), at('prop_floor', 5.5, 5.5), at('prop_floor', 6.5, 0.5), at('prop_floor', -0.5, 0.5),
      at('prop_crate', 0.5, 0.5), at('prop_crate', 1.5, 0.5),
    ], { kind: 'cell', span: 6 })
    expect(batches.map(({ key, placements }) => [key, placements.length])).toEqual([
      ['floor/prop_floor/0/0', 2], ['floor/prop_floor/1/0', 1], ['floor/prop_floor/-1/0', 1],
      ['single:base/prop_crate@0.5,0,0.5', 1], ['single:base/prop_crate@1.5,0,0.5', 1],
    ])
  })
})

describe('construction-kit layouts', () => {
  const catalogs = CONTEXT_PACK_KEYS.map((pack) => JSON.parse(readFileSync(resolve(import.meta.dirname, '../../public/catalog', pack, 'catalog.json'), 'utf8')) as PackCatalog)
  const layouts = catalogs.flatMap((catalog) => (catalog.constructionKit?.layouts ?? []).map((layout) => ({ catalog, layout })))

  it.each(layouts.map(({ catalog, layout }) => [`${catalog.pack}/${layout.id}`, catalog, layout] as const))(
    '%s keeps every placement in exactly one batch with roofs on and off',
    (_, catalog, layout) => {
      const props = new Map(catalog.props.map((prop) => [prop.id, prop]))
      for (const placements of [layout.props, layout.props.filter(({ hideWithRoof }) => !hideWithRoof)] as readonly PropPlacement[][]) {
        const batches = groupStagePlacements({ placements, props, rule: { kind: 'layout' }, materialKeyFor: () => 'base', isFloorTile: () => false })
        expect(batches.flatMap((batch) => batch.placements).sort((a, b) => placements.indexOf(a) - placements.indexOf(b))).toEqual([...placements])
        const staticIds = new Set(placements.filter(({ id, clip }) => !clip && !props.get(id)!.clips?.length).map(({ id }) => id))
        const animated = placements.filter(({ id, clip }) => clip || props.get(id)!.clips?.length).length
        expect(batches).toHaveLength(staticIds.size + animated)
      }
    },
  )
})
