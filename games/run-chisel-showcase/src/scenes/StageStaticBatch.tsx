import { useEffect, useMemo } from 'react'
import type { MeshStandardMaterial } from 'three'
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js'
import type { PaletteColors } from '@chisel/contracts/palette'
import type { AssetRef } from '../assetSource'
import { assetRefFor } from '../avatar/composePolyAvatar'
import type { PolyOptics } from '../avatar/polyMaterial'
import { findStaticMesh, readGltf } from '../avatar/polyRig'
import { useAssetUrls } from '../useAssetUrl'
import { mergeStaticPlacements, pickStaticBatchPlacement, type StaticBatchRange } from './mergeStaticProps'
import type { StaticChunk, StaticChunkItem } from './stageBatches'

export interface StaticChunkLook {
  palette: PaletteColors
  optics?: PolyOptics
}

export interface StageStaticChunksProps {
  chunks: readonly StaticChunk[]
  material: MeshStandardMaterial
  showRoofs: boolean
  lookFor: (entry: StaticChunkItem) => StaticChunkLook
  onPick?: (hit: StaticBatchRange) => void
}

const fileKey = (ref: AssetRef) => `${ref.leafId}/${ref.path}`

function loadGlbsInParallel(refs: readonly AssetRef[], urlOf: ReadonlyMap<string, string>): ReadonlyMap<string, GLTF> {
  const pending: Promise<unknown>[] = []
  const loaded = new Map<string, GLTF>()
  for (const ref of refs) {
    const key = fileKey(ref)
    const url = urlOf.get(key)
    if (!url) throw new Error(`Missing resolved URL for static prop asset "${key}".`)
    try {
      loaded.set(key, readGltf(url))
    } catch (thrown) {
      if (!(thrown instanceof Promise)) throw thrown
      pending.push(thrown)
    }
  }
  if (pending.length > 0) throw Promise.all(pending)
  return loaded
}

/**
 * Loads all unique static prop GLBs of a diorama in parallel, then renders each spatial chunk
 * as one merged mesh sharing `material`. Roof chunks toggle `visible` without rebuilding buffers.
 */
export function StageStaticChunks(props: StageStaticChunksProps) {
  const refs = useMemo(() => {
    const unique = new Map<string, AssetRef>()
    for (const chunk of props.chunks) {
      for (const { item } of chunk.items) {
        const ref = assetRefFor(item.pack, item.leaf, item.relativePath)
        unique.set(fileKey(ref), ref)
      }
    }
    return [...unique.values()]
  }, [props.chunks])

  const urls = useAssetUrls(refs)
  const urlOf = useMemo(
    () => (urls && urls.length === refs.length ? new Map(refs.map((ref, i) => [fileKey(ref), urls[i]!])) : null),
    [refs, urls],
  )
  if (refs.length === 0 || !urlOf) return null
  return <LoadedStaticChunks {...props} refs={refs} urlOf={urlOf} />
}

function LoadedStaticChunks({
  chunks,
  material,
  showRoofs,
  lookFor,
  onPick,
  refs,
  urlOf,
}: StageStaticChunksProps & { refs: readonly AssetRef[]; urlOf: ReadonlyMap<string, string> }) {
  const loaded = loadGlbsInParallel(refs, urlOf)

  const built = useMemo(() => {
    return chunks.map((chunk) => {
      const entries = chunk.items.map((entry) => {
        const ref = assetRefFor(entry.item.pack, entry.item.leaf, entry.item.relativePath)
        const gltf = loaded.get(fileKey(ref))
        if (!gltf) throw new Error(`Static prop "${entry.item.id}" GLB is not loaded.`)
        const geometry = findStaticMesh(gltf, entry.item.nodeName).geometry
        const { palette, optics } = lookFor(entry)
        return {
          placementIndex: entry.placementIndex,
          placement: entry.placement,
          item: entry.item,
          geometry,
          palette,
          optics,
        }
      })
      return { key: chunk.key, layer: chunk.layer, merged: mergeStaticPlacements(entries) }
    })
  }, [chunks, loaded, lookFor])

  useEffect(() => () => {
    for (const { merged } of built) merged.geometry.dispose()
  }, [built])

  return (
    <>
      {built.map(({ key, layer, merged }) => (
        <mesh
          key={key}
          geometry={merged.geometry}
          material={material}
          visible={layer === 'base' || showRoofs}
          userData={{ staticBatchRanges: merged.ranges }}
          onClick={onPick ? (event) => {
            if (event.faceIndex == null) return
            const hit = pickStaticBatchPlacement(merged.ranges, event.faceIndex)
            if (hit) {
              event.stopPropagation()
              onPick(hit)
            }
          } : undefined}
        />
      ))}
    </>
  )
}
