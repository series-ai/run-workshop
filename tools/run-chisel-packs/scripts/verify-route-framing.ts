/**
 * Checks the framing of each route end view against the exported meshes, with every roof piece in place.
 *
 * For the last stop of every main and alternate route of every construction-kit layout, the script
 * casts a cone of rays from the route preview eye toward its look target (see src/routeFraming.ts).
 * A route end fails when the median hit distance is under 1.5 m, or when one piece within 2 m takes
 * more than half of the rays. It also lists, as warnings, the roof-tagged pieces that stand at eye
 * level beside a route: turning roofs off opens those walls.
 *
 *   npm run verify:framing [-- <pack>] [-- --out <file>]
 *
 * It writes a JSON report (default: out/route-framing.json) and exits with status 1 when a route end fails.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { DoubleSide, MeshBasicMaterial } from 'three'
import { buildManifestSchema } from '../contracts/catalog'
import { CONTEXT_PACK_KEYS, type ContextPackKey } from '../contracts/packs'
import { layoutRoutes, routeView } from '../contracts/routeView'
import { withConstructionKit } from '../src/constructionKitCatalog'
import { layoutMeshLoader } from '../src/constructionLayoutMeshes'
import { META_DIR, TOOL_ROOT } from '../src/paths'
import { FRAMING_RULES, measureRouteFraming, roofTaggedWalls, type FramingProblem } from '../src/routeFraming'

function parseArgs(argv: string[]) {
  const outIndex = argv.indexOf('--out')
  if (outIndex >= 0 && !argv[outIndex + 1]) throw new Error('--out requires a file path.')
  const outFile = resolve(outIndex >= 0 ? argv[outIndex + 1]! : join(TOOL_ROOT, 'out/route-framing.json'))
  const positional = argv.filter((_, i) => i !== outIndex && i !== outIndex + 1)
  const pack = positional[0]
  if (pack !== undefined && !CONTEXT_PACK_KEYS.some((key) => key === pack)) {
    throw new Error(`Unknown pack "${pack}". Choose one of ${CONTEXT_PACK_KEYS.join(', ')}.`)
  }
  return { outFile, packs: pack ? [pack as ContextPackKey] : [...CONTEXT_PACK_KEYS] }
}

const describe = (problem: FramingProblem) => problem.kind === 'close median'
  ? `median hit ${problem.medianM.toFixed(2)} m < ${FRAMING_RULES.minMedianM} m`
  : `${problem.piece} fills ${Math.round(problem.share * 100)}% of the view within ${FRAMING_RULES.nearM} m`

async function main() {
  const { outFile, packs } = parseArgs(process.argv.slice(2))
  const manifest = buildManifestSchema.parse(JSON.parse(readFileSync(join(META_DIR, 'manifest.json'), 'utf8')))
  const material = new MeshBasicMaterial({ side: DoubleSide })
  const ends: { pack: string; layout: string; route: string; medianM: number | null; nearest: { piece: string; share: number } | null; problems: string[] }[] = []
  const roofWalls: { pack: string; layout: string; piece: string; id: string; hits: number; routes: string[] }[] = []

  for (const pack of packs) {
    const entry = manifest.packs.find((catalog) => catalog.pack === pack)
    const kit = entry && withConstructionKit(entry).constructionKit
    if (!entry || !kit) throw new Error(`Missing construction layouts for ${pack}.`)
    const loadLayout = layoutMeshLoader(pack, entry, material)
    for (const layout of kit.layouts) {
      const meshes = await loadLayout(layout)
      const routes = layoutRoutes(layout)
      for (const { name, route, endTarget } of routes) {
        const result = measureRouteFraming(routeView(route, route.length - 1, endTarget), meshes)
        const problems = result.problems.map(describe)
        ends.push({
          pack, layout: layout.id, route: name,
          medianM: Number.isFinite(result.medianM) ? +result.medianM.toFixed(2) : null,
          nearest: result.nearest && { piece: result.nearest.piece, share: +result.nearest.share.toFixed(2) },
          problems,
        })
        const median = Number.isFinite(result.medianM) ? `${result.medianM.toFixed(2)} m` : 'sky'
        console.log(`${problems.length ? 'FAIL' : 'ok  '} ${pack}/${layout.id}/${name} · median ${median}${problems.length ? ` · ${problems.join('; ')}` : ''}`)
      }
      for (const [piece, { id, hits, routes: seen }] of roofTaggedWalls(routes, meshes)) {
        roofWalls.push({ pack, layout: layout.id, piece, id, hits, routes: [...seen] })
      }
    }
  }
  material.dispose()

  for (const { pack, layout, piece, hits, routes } of roofWalls) {
    console.log(`WARN ${pack}/${layout}: roof-tagged ${piece} is a wall at eye level (${hits} probe hits; ${routes.join(', ')})`)
  }
  const failing = ends.filter(({ problems }) => problems.length)
  mkdirSync(dirname(outFile), { recursive: true })
  writeFileSync(outFile, JSON.stringify({ checkedAt: new Date().toISOString(), rules: FRAMING_RULES, ends, roofWalls }, null, 2) + '\n')
  console.log(`${ends.length - failing.length}/${ends.length} route ends pass. ${roofWalls.length} roof-tagged eye-level pieces. Wrote ${outFile}`)
  if (failing.length) {
    throw new Error(`${failing.length} route end(s) fail the framing check:\n`
      + failing.map(({ pack, layout, route, problems }) => `  ${pack}/${layout}/${route}: ${problems.join('; ')}`).join('\n'))
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error)
  process.exitCode = 1
})
