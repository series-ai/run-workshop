import type { WorldPropEntry } from '@chisel/contracts/catalog'
import type { PropPlacement } from './sceneLayouts'

/**
 * How the stage puts its placements into draw batches.
 * - `layout`: one instanced batch per static prop and material across the whole layout (legacy
 *   per-prop instancing helper, retained for callers that group by prop).
 * - `cell`: one instanced batch per static floor tile, material and square cell of `span` meters.
 */
export type StageBatchRule =
  | { kind: 'layout' }
  | { kind: 'cell'; span: number }

export interface StageBatch {
  /**
   * Stable React key. A shared batch has the key of its group. A single placement has the key of its
   * prop, material and position, so a filtered or reordered list never gives its element to another prop.
   */
  key: string
  item: WorldPropEntry
  materialKey: string
  /** Index of the first placement in the batch. It sets the animation time offset of a single prop. */
  firstIndex: number
  placements: PropPlacement[]
}

export interface StageBatchInput {
  placements: readonly PropPlacement[]
  props: ReadonlyMap<string, WorldPropEntry>
  rule: StageBatchRule
  /** Returns the key of the shared material for the placement at this index. */
  materialKeyFor: (item: WorldPropEntry, index: number) => string
  isFloorTile: (id: string) => boolean
}

export type StagePropPlacement = PropPlacement & { hideWithRoof?: boolean; backdrop?: boolean }

export type StaticChunkLayer = 'base' | 'roof' | 'backdrop' | 'translucent' | 'smooth'

export interface StaticChunkItem {
  placementIndex: number
  placement: StagePropPlacement
  item: WorldPropEntry
  isBackdrop: boolean
}

export interface StaticChunk {
  key: string
  layer: StaticChunkLayer
  cellX: number
  cellZ: number
  items: StaticChunkItem[]
}

export interface AnimatedStageItem {
  key: string
  placementIndex: number
  placement: StagePropPlacement
  item: WorldPropEntry
  hideWithRoof: boolean
  isBackdrop: boolean
}

export interface StagePlacementPartition {
  staticChunks: StaticChunk[]
  animated: AnimatedStageItem[]
}

/**
 * Centered spatial chunk span in meters for merged static geometry.
 * A 24 m span centered at the origin puts every 14 m showcase diorama into 1 chunk and every
 * 48-72 m construction-kit layout into ~7-18 static chunks, cutting draw calls by ~85-90% while
 * preserving eye-level frustum culling in route view.
 */
export const STATIC_CHUNK_SPAN_M = 24

/** A prop is static when it has no clips and its placement selects no clip. Only static props share a batch. */
export function isStaticPlacement(item: WorldPropEntry, placement: PropPlacement): boolean {
  return !item.clips?.length && !placement.clip
}

/** The key of the shared batch of a placement, or `null` when the placement draws on its own. */
function sharedKey(rule: StageBatchRule, item: WorldPropEntry, placement: PropPlacement, materialKey: string, isFloorTile: (id: string) => boolean): string | null {
  if (!isStaticPlacement(item, placement)) return null
  switch (rule.kind) {
    case 'layout':
      return `${materialKey}/${item.id}`
    case 'cell': {
      if (!isFloorTile(item.id)) return null
      const [x, , z] = placement.position
      return `${materialKey}/${item.id}/${Math.floor(x / rule.span)}/${Math.floor(z / rule.span)}`
    }
    default:
      throw new Error(`Unknown stage batch rule ${JSON.stringify(rule satisfies never)}.`)
  }
}

/** The key of a single placement. A second placement at the same spot gets the next free suffix. */
function singleKey(used: ReadonlySet<string> | ReadonlyMap<string, unknown>, prefix: string, item: WorldPropEntry, placement: PropPlacement): string {
  const base = `${prefix}/${item.id}@${placement.position.join(',')}`
  let key = base
  for (let copy = 2; used.has(key); copy++) key = `${base}#${copy}`
  return key
}

/**
 * Partitions diorama placements into merged static spatial chunks (separated into `base` and
 * `roof` layers so toggling roofs flips visibility without rebuilding geometry) and standalone
 * animated props that keep their own `AnimationMixer`.
 */
export function partitionStagePlacements({
  placements,
  props,
  layoutPropCount = placements.length,
  chunkSpan = STATIC_CHUNK_SPAN_M,
  isTranslucent,
  isSmooth,
}: {
  placements: readonly StagePropPlacement[]
  props: ReadonlyMap<string, WorldPropEntry>
  /** Placements at index >= layoutPropCount are tinted backdrop props. */
  layoutPropCount?: number
  chunkSpan?: number
  /** Returns true when a static prop renders in the merged additive translucent pass (e.g. holograms). */
  isTranslucent?: (id: string) => boolean
  /** Returns true when a static prop should render without architectural masonry grain (painted vehicles/ordnance). */
  isSmooth?: (id: string) => boolean
}): StagePlacementPartition {
  if (!Number.isFinite(chunkSpan) || chunkSpan <= 0) {
    throw new Error(`Invalid static chunk span ${chunkSpan}: expected a positive number.`)
  }
  const chunks = new Map<string, StaticChunk>()
  const animated: AnimatedStageItem[] = []
  const usedAnimatedKeys = new Set<string>()
  const halfSpan = chunkSpan / 2

  placements.forEach((placement, index) => {
    const item = props.get(placement.id)
    if (!item) throw new Error(`Missing prop "${placement.id}" in the stage catalog.`)
    const isBackdrop = index >= layoutPropCount
    const isLayoutBackdrop = Boolean(placement.backdrop)
    const hideWithRoof = Boolean(placement.hideWithRoof)

    if (!isStaticPlacement(item, placement)) {
      const key = singleKey(usedAnimatedKeys, isBackdrop ? 'anim:backdrop' : 'anim', item, placement)
      usedAnimatedKeys.add(key)
      animated.push({
        key,
        placementIndex: index,
        placement,
        item,
        hideWithRoof,
        isBackdrop,
      })
      return
    }

    if (!isBackdrop && isTranslucent?.(item.id)) {
      const key = 'translucent/0/0'
      let chunk = chunks.get(key)
      if (!chunk) {
        chunk = { key, layer: 'translucent', cellX: 0, cellZ: 0, items: [] }
        chunks.set(key, chunk)
      }
      chunk.items.push({ placementIndex: index, placement, item, isBackdrop })
      return
    }

    if (isLayoutBackdrop) {
      const key = 'backdrop/0/0'
      let chunk = chunks.get(key)
      if (!chunk) {
        chunk = { key, layer: 'backdrop', cellX: 0, cellZ: 0, items: [] }
        chunks.set(key, chunk)
      }
      chunk.items.push({ placementIndex: index, placement, item, isBackdrop })
      return
    }

    const layer: StaticChunkLayer = hideWithRoof
      ? 'roof'
      : (!isBackdrop && isSmooth?.(item.id))
        ? 'smooth'
        : 'base'
    const [x, , z] = placement.position
    const cellX = Math.floor((x + halfSpan) / chunkSpan)
    const cellZ = Math.floor((z + halfSpan) / chunkSpan)
    const key = `${layer}/${cellX}/${cellZ}`
    let chunk = chunks.get(key)
    if (!chunk) {
      chunk = { key, layer, cellX, cellZ, items: [] }
      chunks.set(key, chunk)
    }
    chunk.items.push({ placementIndex: index, placement, item, isBackdrop })
  })

  return { staticChunks: [...chunks.values()], animated }
}

/** Groups placements into per-prop draw batches. A placement that cannot share a batch gets a batch of its own. */
export function groupStagePlacements({ placements, props, rule, materialKeyFor, isFloorTile }: StageBatchInput): StageBatch[] {
  const batches = new Map<string, StageBatch>()
  placements.forEach((placement, index) => {
    const item = props.get(placement.id)
    if (!item) throw new Error(`Missing prop "${placement.id}" in the stage catalog.`)
    const materialKey = materialKeyFor(item, index)
    const key = sharedKey(rule, item, placement, materialKey, isFloorTile) ?? singleKey(batches, `single:${materialKey}`, item, placement)
    const batch = batches.get(key)
    if (batch) batch.placements.push(placement)
    else batches.set(key, { key, item, materialKey, firstIndex: index, placements: [placement] })
  })
  return [...batches.values()]
}
