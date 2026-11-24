/**
 * Prints where each palette region of a prop is, so a pack author can place light-map halos.
 *
 * For each prop, the script reads the exported GLB and groups its vertices by palette region (the
 * `u` band of the UV). It prints the vertex count, the bounds and the center of each region in prop
 * space (meters, +Y up, the prop faces +Z), and the region color from color-direction.json. The
 * current light-map entry of the prop follows, when there is one.
 *
 *   npm run lights:probe -- <pack> <prop id> [<prop id> ...]
 *
 * Run `npm run build` first, so out/jam-stage has the GLBs.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { Mesh } from 'three'
import { buildManifestSchema } from '../contracts/catalog'
import { propPaletteFor } from '../contracts/colorDirection'
import { LIGHT_MAPS } from '../contracts/lightMap'
import { CONTEXT_PACK_KEYS, leafFor, type ContextPackKey } from '../contracts/packs'
import { PALETTE_REGIONS } from '../contracts/palette'
import { loadGlbHeadless } from '../src/animationAudit'
import { META_DIR, STAGE_DIR } from '../src/paths'

function parseArgs(argv: string[]) {
  const [pack, ...ids] = argv
  if (!pack || !CONTEXT_PACK_KEYS.some((key) => key === pack)) {
    throw new Error(`Name a pack first: one of ${CONTEXT_PACK_KEYS.join(', ')}.`)
  }
  if (ids.length === 0) throw new Error('Name at least one prop id after the pack.')
  return { pack: pack as ContextPackKey, ids }
}

const round = (value: number) => +value.toFixed(2)

async function main() {
  const { pack, ids } = parseArgs(process.argv.slice(2))
  const manifest = buildManifestSchema.parse(JSON.parse(readFileSync(join(META_DIR, 'manifest.json'), 'utf8')))
  const catalog = manifest.packs.find((entry) => entry.pack === pack)
  if (!catalog) throw new Error(`The manifest has no ${pack} pack. Run npm run build.`)
  for (const id of ids) {
    const prop = catalog.props.find((entry) => entry.id === id)
    if (!prop) throw new Error(`Missing prop "${id}" in the ${pack} catalog.`)
    const path = join(STAGE_DIR, leafFor(pack, prop.leaf).id, prop.relativePath)
    const node = (await loadGlbHeadless(path)).scene.getObjectByName(prop.nodeName)
    if (!(node instanceof Mesh)) throw new Error(`Missing mesh "${prop.nodeName}" in ${path}`)
    const position = node.geometry.getAttribute('position')
    const uv = node.geometry.getAttribute('uv')
    if (!uv) throw new Error(`The mesh of "${id}" has no UV attribute.`)
    const regions = PALETTE_REGIONS.map(() => ({ count: 0, min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity], sum: [0, 0, 0] }))
    for (let i = 0; i < position.count; i++) {
      const region = regions[Math.min(6, Math.max(0, Math.floor(uv.getX(i) * 7)))]!
      region.count++
      const point = [position.getX(i), position.getY(i), position.getZ(i)]
      point.forEach((value, axis) => {
        region.min[axis] = Math.min(region.min[axis]!, value)
        region.max[axis] = Math.max(region.max[axis]!, value)
        region.sum[axis] = region.sum[axis]! + value
      })
    }
    const palette = propPaletteFor(pack, id)
    console.log(`${pack}/${id} · bounds ${JSON.stringify(prop.bounds.min.map(round))} to ${JSON.stringify(prop.bounds.max.map(round))}`)
    regions.forEach((region, index) => {
      if (region.count === 0) return
      const name = PALETTE_REGIONS[index]!
      const center = region.sum.map((value) => round(value / region.count))
      console.log(`  ${name.padEnd(9)} ${palette[name]} · ${String(region.count).padStart(5)} vertices · center ${JSON.stringify(center)} · min ${JSON.stringify(region.min.map(round))} · max ${JSON.stringify(region.max.map(round))}`)
    })
    const entry = LIGHT_MAPS[pack].props[id]
    console.log(entry ? `  light map: ${JSON.stringify(entry)}` : '  light map: no entry')
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error)
  process.exitCode = 1
})
