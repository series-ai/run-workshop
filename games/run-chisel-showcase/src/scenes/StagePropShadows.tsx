import { useLayoutEffect, useMemo, useRef } from 'react'
import { Matrix4, Object3D, type InstancedMesh } from 'three'
import type { WorldPropEntry } from '@chisel/contracts/catalog'
import { getSharedBlobShadowResources } from '../avatar/polyMaterial'
import { GROUND_TOP_M } from '@chisel/contracts/routeView'
import { isFloorTileId, type PropPlacement } from './sceneLayouts'

type Footprint = readonly [x: number, z: number, width: number, depth: number]

const SHADOW_HEIGHT = 0.012
const CONTACT_FOOTPRINTS: Readonly<Partial<Record<string, readonly Footprint[]>>> = {
  prop_city_bus: [
    [0, 0, 2.85, 6.4],
    [-0.95, -1.58, 0.64, 0.88], [0.95, -1.58, 0.64, 0.88],
    [-0.95, 1.46, 0.64, 0.88], [0.95, 1.46, 0.64, 0.88],
  ],
  prop_lantern_noodle_bar: [
    [0, 0, 3.8, 2.0],
    [0, -0.02, 2.95, 1.46],
  ],
}

/** A prop at least this tall (m) and at least `WALK_IN_SPAN` deep on both axes is a structure a person can walk into. */
const WALK_IN_HEIGHT = 2.2
const WALK_IN_SPAN = 1.4

/**
 * A placement casts a blob shadow when it stands on the ground and is a solid prop. Two kinds cast
 * none, because a radial blob 1.5 times their size draws a dark smudge where people walk:
 * - a ground piece (a path, a pavement, a pool of light: its top is at or below `GROUND_TOP_M`);
 * - a walk-in structure (a pergola, a shelter, a doorway recess, a shop with an open front): the blob
 *   center is on the open floor under it. Props with an explicit `CONTACT_FOOTPRINTS` entry keep
 *   their authored contact pads instead of the default radial blob.
 */
export function castsBlobShadow(placement: PropPlacement, item: Pick<WorldPropEntry, 'bounds'>): boolean {
  if (isFloorTileId(placement.id) || placement.position[1] >= 0.6) return false
  if (placement.position[1] + item.bounds.max[1] <= GROUND_TOP_M) return false
  if (CONTACT_FOOTPRINTS[placement.id]) return true
  const [sx, , sz] = placement.scale ?? [1, 1, 1]
  const [width, height, depth] = item.bounds.size
  return !(height >= WALK_IN_HEIGHT && Math.min(width * sx, depth * sz) >= WALK_IN_SPAN)
}

export function StagePropShadows({ placements, props }: {
  placements: readonly PropPlacement[]
  props: ReadonlyMap<string, WorldPropEntry>
}) {
  const { geometry, material } = getSharedBlobShadowResources()
  const batch = useRef<InstancedMesh>(null)
  const matrices = useMemo(() => {
    const parent = new Object3D()
    const local = new Object3D()
    return placements.flatMap((placement) => {
      const item = props.get(placement.id)
      if (!item) throw new Error(`Missing prop "${placement.id}" in the stage catalog.`)
      if (!castsBlobShadow(placement, item)) return []
      const [width, , depth] = item.bounds.size
      const footprints = CONTACT_FOOTPRINTS[placement.id] ?? [[0, 0, width * 1.5 + 0.2, depth * 1.5 + 0.2]]
      parent.position.set(...placement.position)
      parent.rotation.y = placement.rotationY ?? 0
      parent.scale.set(...(placement.scale ?? [1, 1, 1]))
      parent.updateMatrix()
      return footprints.map(([x, z, w, d]) => {
        local.position.set(x, SHADOW_HEIGHT, z)
        local.scale.set(w, 1, d)
        local.updateMatrix()
        return new Matrix4().multiplyMatrices(parent.matrix, local.matrix)
      })
    })
  }, [placements, props])

  useLayoutEffect(() => {
    const mesh = batch.current
    if (!mesh) return
    matrices.forEach((matrix, i) => mesh.setMatrixAt(i, matrix))
    mesh.instanceMatrix.needsUpdate = true
    mesh.computeBoundingSphere()
  }, [matrices])

  return matrices.length ? <instancedMesh ref={batch} args={[geometry, material, matrices.length]} /> : null
}
