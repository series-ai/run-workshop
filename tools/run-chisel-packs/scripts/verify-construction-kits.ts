import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { DoubleSide, MeshBasicMaterial } from 'three'
import { buildManifestSchema } from '../contracts/catalog'
import { CONTEXT_PACK_KEYS } from '../contracts/packs'
import { withConstructionKit } from '../src/constructionKitCatalog'
import { layoutMeshLoader } from '../src/constructionLayoutMeshes'
import { measureConstructionRoute } from '../src/constructionRoute'
import { META_DIR } from '../src/paths'

async function main() {
  const manifest = buildManifestSchema.parse(JSON.parse(readFileSync(join(META_DIR, 'manifest.json'), 'utf8')))
  const packFilter = process.argv[2]
  if (packFilter && !CONTEXT_PACK_KEYS.some((pack) => pack === packFilter)) {
    throw new Error(`Unknown kit "${packFilter}". Choose one of ${CONTEXT_PACK_KEYS.join(', ')}.`)
  }
  const selected = packFilter ? CONTEXT_PACK_KEYS.filter((pack) => pack === packFilter) : CONTEXT_PACK_KEYS
  const material = new MeshBasicMaterial({ side: DoubleSide })
  const failures: string[] = []

  for (const pack of selected) {
    const entry = manifest.packs.find((catalog) => catalog.pack === pack)
    const kit = entry && withConstructionKit(entry).constructionKit
    if (!entry || !kit) {
      failures.push(`Missing construction layouts for ${pack}.`)
      continue
    }
    const loadLayout = layoutMeshLoader(pack, entry, material)
    for (const layout of kit.layouts) {
      const meshes = await loadLayout(layout)
      const routes = [['', layout.route] as const, ...Object.entries(layout.alternateRoutes ?? {})]
      for (const [name, route] of routes) {
        const path = [pack, layout.id, name].filter(Boolean).join('/')
        const result = measureConstructionRoute(route, meshes)
        console.log(`${path} · ${result.samples} route samples · ${result.problems.length} problems`)
        for (const { kind, point } of result.problems.slice(0, 4)) {
          failures.push(`${path}: ${kind} near (${point.map((n) => n.toFixed(2)).join(', ')})`)
        }
      }
    }
  }

  material.dispose()
  if (failures.length) throw new Error(failures.join('\n'))
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error)
  process.exitCode = 1
})
