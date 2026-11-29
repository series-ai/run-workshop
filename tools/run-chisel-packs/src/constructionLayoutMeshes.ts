import { join } from 'node:path'
import { Mesh, type Material } from 'three'
import type { PackCatalog } from '../contracts/catalog'
import type { ConstructionLayout } from '../contracts/constructionKit'
import { leafFor, type ContextPackKey } from '../contracts/packs'
import { loadGlbHeadless } from './animationAudit'
import { STAGE_DIR } from './paths'

/** What a layout mesh was placed from. The route checks use it to name the piece in a report. */
export interface PlacementTag {
  /** `<prop id>#<placement index>` */
  label: string
  id: string
  hideWithRoof: boolean
}

/**
 * Loads the exported GLB meshes of a pack once per prop and places one mesh for each layout placement.
 * Each mesh has its `PlacementTag` in `userData.placement`.
 */
export function layoutMeshLoader(pack: ContextPackKey, catalog: PackCatalog, material: Material) {
  const props = new Map(catalog.props.map((prop) => [prop.id, prop]))
  const sources = new Map<string, Promise<Mesh>>()
  const source = (id: string) => {
    let pending = sources.get(id)
    if (!pending) {
      const prop = props.get(id)
      if (!prop) throw new Error(`Missing prop "${id}" in the ${pack} catalog.`)
      const path = join(STAGE_DIR, leafFor(pack, prop.leaf).id, prop.relativePath)
      pending = loadGlbHeadless(path).then((gltf) => {
        const node = gltf.scene.getObjectByName(prop.nodeName)
        if (!(node instanceof Mesh)) throw new Error(`Missing mesh "${prop.nodeName}" in ${path}`)
        return node
      })
      sources.set(id, pending)
    }
    return pending
  }
  return (layout: ConstructionLayout): Promise<Mesh[]> => Promise.all(layout.props.map(async (placement, index) => {
    const mesh = new Mesh((await source(placement.id)).geometry, material)
    mesh.position.set(...placement.position)
    mesh.rotation.y = placement.rotationY ?? 0
    const tag: PlacementTag = { label: `${placement.id}#${index}`, id: placement.id, hideWithRoof: !!placement.hideWithRoof }
    mesh.userData.placement = tag
    mesh.updateMatrixWorld(true)
    return mesh
  }))
}
