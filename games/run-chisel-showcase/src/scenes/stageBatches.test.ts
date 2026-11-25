import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { PackCatalog, WorldPropEntry } from '@chisel/contracts/catalog'
import { CONTEXT_PACK_KEYS } from '@chisel/contracts/packs'
import {
  groupStagePlacements,
  partitionStagePlacements,
  STATIC_CHUNK_SPAN_M,
  type StageBatchRule,
  type StagePropPlacement,
} from './stageBatches'
import { INITIAL_ROOFS, stageRoofs } from './stageRoofs'
import type { PropPlacement } from './sceneLayouts'

const item = (id: string, clips?: string[]) => ({ id, clips }) as unknown as WorldPropEntry
const PROPS = new Map([
  item('prop_floor'),
  item('prop_crate'),
  item('prop_roof'),
  item('prop_windmill', ['Spin']),
].map((entry) => [entry.id, entry]))
const at = (id: string, x: number, z: number, extra: Partial<StagePropPlacement> = {}): StagePropPlacement => ({
  id,
  position: [x, 0, z],
  ...extra,
})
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

describe('static spatial chunk partitioning', () => {
  it('merges distinct static prop IDs in the same cell into one chunk and separates roofs and animated props', () => {
    const placements: StagePropPlacement[] = [
      at('prop_floor', -5, -5),
      at('prop_crate', 5, 5),
      at('prop_roof', 0, 0, { hideWithRoof: true }),
      at('prop_windmill', 2, 2),
      at('prop_crate', 3, 3, { clip: 'Open' }),
      at('prop_windmill', 4, 4, { hideWithRoof: true }),
      at('prop_crate', 20, 0), // outside [-12, +12) -> cell (1, 0)
    ]
    const { staticChunks, animated } = partitionStagePlacements({ placements, props: PROPS, layoutPropCount: 6 })

    expect(staticChunks.map((c) => [c.key, c.layer, c.items.length])).toEqual([
      ['base/0/0', 'base', 2],
      ['roof/0/0', 'roof', 1],
      ['base/1/0', 'base', 1],
    ])
    // The 7th placement is at index 6 >= layoutPropCount(6), so it is flagged as backdrop.
    expect(staticChunks[2]!.items[0]!.isBackdrop).toBe(true)
    expect(staticChunks[0]!.items.every((entry) => !entry.isBackdrop)).toBe(true)

    // Animated props and placements with an explicit clip stay out of static chunks.
    expect(animated.map((a) => [a.item.id, a.placementIndex, a.hideWithRoof])).toEqual([
      ['prop_windmill', 3, false],
      ['prop_crate', 4, false],
      ['prop_windmill', 5, true],
    ])
  })

  it('toggles roof chunks cleanly for overview and route preview without rebuilding base chunks', () => {
    const placements: StagePropPlacement[] = [
      at('prop_floor', 0, 0),
      at('prop_crate', 2, 2),
      at('prop_roof', 0, 0, { hideWithRoof: true }),
      at('prop_roof', 2, 2, { hideWithRoof: true }),
    ]
    const { staticChunks } = partitionStagePlacements({ placements, props: PROPS })
    const visibleFor = (showRoofs: boolean) => staticChunks.filter((c) => c.layer === 'base' || showRoofs)

    // Overview starts with roofs off -> only base chunks visible.
    let roofs = INITIAL_ROOFS
    expect(visibleFor(roofs.overview).map((c) => c.key)).toEqual(['base/0/0'])

    // Toggle roofs on in overview -> base + roof chunks visible.
    roofs = stageRoofs(roofs, { type: 'toggle', view: 'overview' })
    expect(visibleFor(roofs.overview).map((c) => c.key)).toEqual(['base/0/0', 'roof/0/0'])

    // Reset to overview off, then enter route preview -> route opens with roofs revealed.
    roofs = stageRoofs(roofs, { type: 'select-layout' })
    expect(visibleFor(roofs.overview).map((c) => c.key)).toEqual(['base/0/0'])
    roofs = stageRoofs(roofs, { type: 'open-route' })
    expect(visibleFor(roofs.route).map((c) => c.key)).toEqual(['base/0/0', 'roof/0/0'])
    // Leaving route preview restores overview roof state (off).
    expect(visibleFor(roofs.overview).map((c) => c.key)).toEqual(['base/0/0'])
  })

  it('separates translucent props into a single chunk and layout backdrop props into backdrop chunks', () => {
    const placements: StagePropPlacement[] = [
      at('prop_floor', 0, 0),
      at('prop_crate', 2, 0),
      at('prop_crate', 30, 0),
      at('prop_roof', 40, 0, { backdrop: true }),
    ]
    const { staticChunks } = partitionStagePlacements({
      placements,
      props: PROPS,
      isTranslucent: (id) => id === 'prop_crate',
    })
    expect(staticChunks.map((c) => [c.key, c.layer, c.items.length])).toEqual([
      ['base/0/0', 'base', 1],
      ['translucent/0/0', 'translucent', 2],
      ['backdrop/0/0', 'backdrop', 1],
    ])
  })

  it('rejects unknown props and invalid chunk spans loudly', () => {
    expect(() => partitionStagePlacements({ placements: [at('prop_missing', 0, 0)], props: PROPS })).toThrow(/prop_missing/)
    expect(() => partitionStagePlacements({ placements: [], props: PROPS, chunkSpan: 0 })).toThrow(/chunk span/)
  })
})

describe('construction-kit layouts', () => {
  const catalogs = CONTEXT_PACK_KEYS.map((pack) => JSON.parse(readFileSync(resolve(import.meta.dirname, '../../public/catalog', pack, 'catalog.json'), 'utf8')) as PackCatalog)
  const layouts = catalogs.flatMap((catalog) => (catalog.constructionKit?.layouts ?? []).map((layout) => ({ catalog, layout })))

  it.each(layouts.map(({ catalog, layout }) => [`${catalog.pack}/${layout.id}`, catalog, layout] as const))(
    '%s partitions every placement into static spatial chunks or animated entries cleanly',
    (_, catalog, layout) => {
      const props = new Map(catalog.props.map((prop) => [prop.id, prop]))
      const { staticChunks, animated } = partitionStagePlacements({
        placements: layout.props,
        props,
        chunkSpan: STATIC_CHUNK_SPAN_M,
      })

      const staticEntries = staticChunks.flatMap((chunk) => chunk.items)
      const totalAssigned = staticEntries.length + animated.length
      expect(totalAssigned).toBe(layout.props.length)

      // Every placement index appears exactly once.
      const seenIndices = new Set([
        ...staticEntries.map((entry) => entry.placementIndex),
        ...animated.map((entry) => entry.placementIndex),
      ])
      expect(seenIndices.size).toBe(layout.props.length)

      // Roof chunks hold only hideWithRoof placements; base chunks hold only non-roof placements.
      for (const chunk of staticChunks) {
        for (const entry of chunk.items) {
          expect(Boolean(entry.placement.hideWithRoof)).toBe(chunk.layer === 'roof')
          expect(entry.item.clips?.length ?? 0).toBe(0)
          expect(entry.placement.clip).toBeUndefined()
        }
      }

      // Animated placements all carry clips (either on prop or placement).
      for (const entry of animated) {
        expect(Boolean(entry.item.clips?.length || entry.placement.clip)).toBe(true)
      }

      // Spatial chunking keeps static draw calls bounded well below the old per-prop-ID count.
      expect(staticChunks.length).toBeLessThanOrEqual(24)
    },
  )
})
