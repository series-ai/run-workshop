/**
 * Make `public/cdn-assets/run-bit8-hotf` and `src/assets/bit8` from the RUN Bit8 packs.
 *
 *   npm run art             write the leaf and list the ids that still need art
 *   npm run art -- --strict fail when an id has no Bit8 art
 *   npm run art -- --check  fail when the leaf in the repository is not complete (no packs necessary)
 *
 * BIT8_PACK_ROOTS can name other pack folders, with `:` between them. The first folder wins.
 */
import { existsSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { assertComplete, buildExport, writeFiles } from './bit8/export.ts'
import { packLibrary } from './bit8/pack.ts'

const LEAF = join(import.meta.dirname, '../public/cdn-assets/run-bit8-hotf')
const UI = join(import.meta.dirname, '../src/assets/bit8')
const roots = process.env.BIT8_PACK_ROOTS?.split(':') ?? [
  join(homedir(), 'dev/bit8-rts-bake'),
  join(homedir(), 'dev/jam-ready-assets-run-bit8'),
]

try {
  if (process.argv.includes('--check')) {
    const manifest = JSON.parse(readFileSync(join(LEAF, 'manifest.json'), 'utf8')) as { missing: string[] }
    assertComplete({ missing: manifest.missing.map((id) => ({ id, wants: 'art (see scripts/bit8/config.ts)' })) })
    console.log('Each id has Bit8 art.')
  } else {
    if (!roots.some((r) => existsSync(r))) throw new Error(`No pack folder: ${roots.join(', ')}`)
    const result = buildExport(packLibrary(roots))
    for (const m of result.missing) console.log(`missing  ${m.id.padEnd(24)} ${m.wants}`)
    for (const m of result.interim) console.log(`interim  ${m.id.padEnd(24)} ${m.wants} -> ${m.uses}`)
    if (process.argv.includes('--strict')) assertComplete(result)
    writeFiles(result.files, LEAF)
    writeFiles(result.uiFiles, UI)
    const bytes = [...result.files.values()].reduce((n, b) => n + b.length, 0)
    console.log(
      `${Object.keys(result.manifest.sprites).length} sprites, ${result.files.size} files, ${(bytes / 1024).toFixed(0)} KiB, ` +
        `${result.missing.length} missing, ${result.interim.length} interim`,
    )
  }
} catch (err) {
  console.error(err instanceof Error ? err.message : err)
  process.exit(1)
}
