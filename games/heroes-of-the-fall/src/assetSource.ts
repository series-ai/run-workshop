import RundotGameAPI from '@series-inc/rundot-game-sdk/api'

export const LEAF_2D = 'run-micro-rts/2D/space-scifi' as const
export const LEAF_UI = 'run-micro-rts/ui' as const

export interface AssetRef {
  readonly leafId: string
  readonly path: string
}

const urlCache = new Map<string, Promise<string>>()

function toCdnSubPath(ref: AssetRef): string {
  const leaf = ref.leafId.replace(/^\/+|\/+$/g, '')
  const rel = ref.path.replace(/^\/+/, '')
  return `${leaf}/${rel}`
}

/**
 * Resolve any runtime game asset through the standard RUN CDN (`public/cdn-assets/`).
 * - In local dev/preview (`MockCdnApi`), resolves to `cdn-assets/<path>` served by Vite.
 * - On RUN (`HostCdnApi`), resolves to the content-hashed Rundot CDN URL.
 */
export function resolveAssetUrl(ref: AssetRef): Promise<string> {
  const subPath = toCdnSubPath(ref)
  let pending = urlCache.get(subPath)
  if (!pending) {
    pending = RundotGameAPI.cdn.resolveAssetUrl(subPath).catch((err: unknown) => {
      urlCache.delete(subPath)
      throw err
    })
    urlCache.set(subPath, pending)
  }
  return pending
}

/** Batch-resolve asset URLs in a single Rundot CDN RPC before image preloading. */
export async function preloadAssetUrls(refs: readonly AssetRef[]): Promise<void> {
  const missing: string[] = []
  const seen = new Set<string>()
  for (const ref of refs) {
    const subPath = toCdnSubPath(ref)
    if (!urlCache.has(subPath) && !seen.has(subPath)) {
      seen.add(subPath)
      missing.push(subPath)
    }
  }
  if (missing.length === 0) return
  try {
    const results = await RundotGameAPI.cdn.resolveAssetUrls(missing)
    for (const r of results) {
      if (r.status === 'ok' && r.url) {
        urlCache.set(r.path, Promise.resolve(r.url))
      }
    }
  } catch {
    // Individual resolveAssetUrl calls will retry cleanly if batch resolution fails.
  }
}
