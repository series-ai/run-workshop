import { PINS } from './pins'

declare const __HOTF_ASSET_MODE__: 'local' | 'pinned' | undefined
declare const __HOTF_BUNDLED_FALLBACK__: boolean | undefined

export type AssetSource =
  | { kind: 'pinned'; pins: Readonly<Record<string, string>> }
  | { kind: 'local'; base: string }

export interface AssetRef {
  readonly leafId: string
  readonly path: string
}

export const ASSET_SOURCE: AssetSource =
  typeof __HOTF_ASSET_MODE__ !== 'undefined' && __HOTF_ASSET_MODE__ === 'pinned'
    ? { kind: 'pinned', pins: PINS }
    : { kind: 'local', base: 'jam' }

const HAS_BUNDLED_FALLBACK = typeof __HOTF_BUNDLED_FALLBACK__ !== 'undefined' && __HOTF_BUNDLED_FALLBACK__ === true

function encodePath(path: string): string {
  return path
    .split('/')
    .map((s) => encodeURIComponent(s).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`))
    .join('/')
}

const baseUrls = new Map<string, Promise<string>>()

async function resolvePinnedBaseUrl(leafId: string, version: string): Promise<string> {
  if (HAS_BUNDLED_FALLBACK) {
    // Private builds bundle runtime assets beside index.html under dist/jam/ for instant same-origin loading
    // while jam-ready-assets packs are still pending CDN publication.
    return `jam/${encodePath(leafId)}`
  }
  const { default: RundotGameAPI } = await import('@series-inc/rundot-game-sdk/api')
  const url = await RundotGameAPI.assetLibrary.getPackBaseUrl(leafId, version)
  if (!url) throw new Error(`Asset library returned empty URL for ${leafId}`)
  return url.replace(/\/+$/, '')
}

export async function resolveAssetUrl(ref: AssetRef, source: AssetSource = ASSET_SOURCE): Promise<string> {
  if (source.kind === 'local') {
    return `${source.base}/${encodePath(ref.leafId)}/${encodePath(ref.path)}`
  }
  const version = source.pins[ref.leafId]
  if (!version) throw new Error(`No published jam-ready-assets pin for "${ref.leafId}"`)
  let base = baseUrls.get(ref.leafId)
  if (!base) {
    base = resolvePinnedBaseUrl(ref.leafId, version).catch((err: unknown) => {
      baseUrls.delete(ref.leafId)
      throw err
    })
    baseUrls.set(ref.leafId, base)
  }
  return `${await base}/${encodePath(ref.path)}`
}
