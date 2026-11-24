import type { WorldPropEntry } from '@chisel/contracts/catalog'
import type { PropPlacement } from './sceneLayouts'

/**
 * How the stage puts its placements into draw batches.
 * - `layout`: one instanced batch per static prop and material across the whole layout. Construction-kit
 *   layouts use it, so the overview draw calls follow the number of distinct props, not the layout area.
 * - `cell`: one instanced batch per static floor tile, material and square cell of `span` meters.
 *   The showcase scenes use it, so the close camera can cull floor cells outside its view.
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

/** A prop is static when it has no clips and its placement selects no clip. Only static props share a batch. */
function isStatic(item: WorldPropEntry, placement: PropPlacement): boolean {
  return !item.clips?.length && !placement.clip
}

/** The key of the shared batch of a placement, or `null` when the placement draws on its own. */
function sharedKey(rule: StageBatchRule, item: WorldPropEntry, placement: PropPlacement, materialKey: string, isFloorTile: (id: string) => boolean): string | null {
  if (!isStatic(item, placement)) return null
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
function singleKey(batches: ReadonlyMap<string, StageBatch>, materialKey: string, item: WorldPropEntry, placement: PropPlacement): string {
  const base = `single:${materialKey}/${item.id}@${placement.position.join(',')}`
  let key = base
  for (let copy = 2; batches.has(key); copy++) key = `${base}#${copy}`
  return key
}

/** Groups placements into draw batches. A placement that cannot share a batch gets a batch of its own. */
export function groupStagePlacements({ placements, props, rule, materialKeyFor, isFloorTile }: StageBatchInput): StageBatch[] {
  const batches = new Map<string, StageBatch>()
  placements.forEach((placement, index) => {
    const item = props.get(placement.id)
    if (!item) throw new Error(`Missing prop "${placement.id}" in the stage catalog.`)
    const materialKey = materialKeyFor(item, index)
    const key = sharedKey(rule, item, placement, materialKey, isFloorTile) ?? singleKey(batches, materialKey, item, placement)
    const batch = batches.get(key)
    if (batch) batch.placements.push(placement)
    else batches.set(key, { key, item, materialKey, firstIndex: index, placements: [placement] })
  })
  return [...batches.values()]
}
