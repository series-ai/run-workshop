import { useThree } from '@react-three/fiber'
import { useEffect, useLayoutEffect, useMemo } from 'react'
import type { Material, MeshStandardMaterial } from 'three'
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js'
import type { PaletteColors } from '@chisel/contracts/palette'
import type { AssetRef } from '../assetSource'
import { assetRefFor } from '../avatar/composePolyAvatar'
import type { PolyOptics } from '../avatar/polyMaterial'
import { findStaticMesh, readGltf } from '../avatar/polyRig'
import { useAssetUrls } from '../useAssetUrl'
import { mergeStaticPlacements, pickStaticBatchPlacement, type StaticBatchRange } from './mergeStaticProps'
import { resolveCoplanarOffsets } from './resolveCoplanarZFighting'
import type { StaticChunk, StaticChunkItem } from './stageBatches'

export interface StaticChunkLook {
  palette: PaletteColors
  optics?: PolyOptics
}

export interface StageStaticChunksProps {
  chunks: readonly StaticChunk[]
  material: MeshStandardMaterial
  smoothMaterial?: MeshStandardMaterial
  translucentMaterial?: Material
  showRoofs: boolean
  showBackdrop?: boolean
  castShadows?: boolean
  receiveShadows?: boolean
  lookFor: (entry: StaticChunkItem) => StaticChunkLook
  onChunksCommitted?: () => void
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
  smoothMaterial,
  translucentMaterial,
  showRoofs,
  showBackdrop = false,
  castShadows = false,
  receiveShadows = false,
  lookFor,
  onChunksCommitted,
  onPick,
  refs,
  urlOf,
}: StageStaticChunksProps & { refs: readonly AssetRef[]; urlOf: ReadonlyMap<string, string> }) {
  const gl = useThree((state) => state.gl)
  const loaded = loadGlbsInParallel(refs, urlOf)

  const built = useMemo(() => {
    const geomFor = (entry: StaticChunkItem) => {
      const ref = assetRefFor(entry.item.pack, entry.item.leaf, entry.item.relativePath)
      const gltf = loaded.get(fileKey(ref))
      if (!gltf) throw new Error(`Static prop "${entry.item.id}" GLB is not loaded.`)
      return findStaticMesh(gltf, entry.item.nodeName).geometry
    }
    // Resolve coplanar z-fighting once across all opaque static chunks of the diorama so even
    // cross-chunk and roof-vs-wall overlaps receive clean watertight millimeter separation.
    const coplanarInputs = chunks.flatMap((chunk) =>
      chunk.layer === 'translucent'
        ? []
        : chunk.items.map((entry) => ({
            placementIndex: entry.placementIndex,
            placement: entry.placement,
            geometry: geomFor(entry),
          })),
    )
    const coplanarOffsets = resolveCoplanarOffsets(coplanarInputs)

    return chunks.map((chunk) => {
      const entries = chunk.items.map((entry) => {
        const geometry = geomFor(entry)
        const { palette, optics } = lookFor(entry)
        return {
          placementIndex: entry.placementIndex,
          placement: entry.placement,
          item: entry.item,
          geometry,
          palette,
          optics,
          positionOffset: coplanarOffsets.get(entry.placementIndex),
        }
      })
      return { key: chunk.key, layer: chunk.layer, merged: mergeStaticPlacements(entries) }
    })
    // `loaded` is resolved deterministically from `refs` and `urlOf`; keying on `urlOf` avoids rebuilding buffers on unrelated parent re-renders.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chunks, urlOf, lookFor])

  useLayoutEffect(() => {
    if (castShadows) {
      gl.shadowMap.needsUpdate = true
    }
    onChunksCommitted?.()
  }, [built, castShadows, gl, onChunksCommitted, showBackdrop, showRoofs])

  useEffect(() => () => {
    for (const { merged } of built) merged.geometry.dispose()
  }, [built])

  return (
    <>
      {built.map(({ key, layer, merged }) => {
        const isTranslucent = layer === 'translucent'
        const isBackdrop = layer === 'backdrop'
        const visible = layer === 'roof' ? showRoofs : isBackdrop ? showBackdrop : true
        const mat = isTranslucent && translucentMaterial
          ? translucentMaterial
          : layer === 'smooth' && smoothMaterial
            ? smoothMaterial
            : material
        return (
          <mesh
            key={key}
            geometry={merged.geometry}
            material={mat}
            visible={visible}
            castShadow={castShadows && !isTranslucent && !isBackdrop}
            receiveShadow={receiveShadows && !isTranslucent && !isBackdrop}
            renderOrder={isTranslucent ? 2 : 0}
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
        )
      })}
    </>
  )
}
