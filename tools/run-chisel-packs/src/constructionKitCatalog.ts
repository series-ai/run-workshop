import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { packCatalogSchema, type PackCatalog } from '../contracts/catalog'
import { constructionKitSchema } from '../contracts/constructionKit'
import { TOOL_ROOT } from './paths'

export function withConstructionKit(catalog: PackCatalog): PackCatalog {
  const path = join(TOOL_ROOT, 'contracts/data/kits', `${catalog.pack}.json`)
  if (!existsSync(path)) return catalog
  const kit = constructionKitSchema.parse(JSON.parse(readFileSync(path, 'utf8')))
  const levelsPath = join(TOOL_ROOT, 'contracts/data/environment-levels', `${catalog.pack}.json`)
  const levels = existsSync(levelsPath)
    ? constructionKitSchema.shape.layouts.parse(JSON.parse(readFileSync(levelsPath, 'utf8')))
    : []
  return packCatalogSchema.parse({
    ...catalog,
    constructionKit: { ...kit, layouts: [...kit.layouts, ...levels] },
  })
}
