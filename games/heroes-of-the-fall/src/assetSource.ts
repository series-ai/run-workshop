import RundotGameAPI from '@series-inc/rundot-game-sdk/api'

/** Data files only: names, and the props that block movement. The simulation needs them. No image comes from this leaf. */
export const LEAF_2D = 'run-micro-rts/2D/space-scifi' as const

export interface AssetRef {
  readonly leafId: string
  readonly path: string
}

interface DeployedCdnLocation {
  readonly cdnAssetsBaseUrl: string
  readonly version: string
}

interface DeployedCdnManifest {
  readonly files: Readonly<Record<string, string | { readonly hash: string; readonly protected?: boolean }>>
}

const urlCache = new Map<string, Promise<string>>()
let deployedManifestPromise: Promise<DeployedCdnManifest> | null = null

const PER_APP_HOST_RE = /^[a-z0-9-]+\.h5-apps\.(?:[a-z0-9-]+\.)?getreel\.com$/i
const LEGACY_HOST_RE = /^h5-apps\.(?:[a-z0-9-]+\.)?getreel\.com$/i
const HTML_FILE_RE = /\.(html?|php|jsp|aspx?)$/i

function toCdnSubPath(ref: AssetRef): string {
  const leaf = ref.leafId.replace(/^\/+|\/+$/g, '')
  const rel = ref.path.replace(/^\/+/, '')
  return `${leaf}/${rel}`
}

/**
 * Detect when the game is loaded directly from a deployed RUN CDN URL
 * (per-app subdomain or legacy bucket path) — even without `?_pid=...`, where
 * the SDK falls back to `MockCdnApi` and returns relative `cdn-assets/...` paths
 * that 404 because `rundot deploy` stores content-hashed files indexed by
 * `cdn-assets/manifest_<version>.json`.
 */
export function detectDeployedCdnLocation(href?: string): DeployedCdnLocation | null {
  const rawHref = href ?? (typeof window !== 'undefined' ? window.location?.href : undefined)
  if (!rawHref) return null
  let parsed: URL
  try {
    parsed = new URL(rawHref)
  } catch {
    return null
  }
  const parts = parsed.pathname.split('/').filter(Boolean)
  if (parts.length > 0 && HTML_FILE_RE.test(parts[parts.length - 1]!)) {
    parts.pop()
  }
  if (PER_APP_HOST_RE.test(parsed.hostname)) {
    const version = parts[0]
    if (!version) return null
    return {
      cdnAssetsBaseUrl: `${parsed.origin}/cdn-assets`,
      version,
    }
  }
  if (LEGACY_HOST_RE.test(parsed.hostname) && parts.length >= 3) {
    const version = parts[parts.length - 1]!
    const gameId = parts[parts.length - 2]!
    const bucketPath = parts.slice(0, -2).join('/')
    return {
      cdnAssetsBaseUrl: `${parsed.origin}/${bucketPath}/${gameId}/cdn-assets`,
      version,
    }
  }
  return null
}

function resolveFromDeployedManifest(
  loc: DeployedCdnLocation,
  manifest: DeployedCdnManifest,
  subPath: string,
): string | null {
  const normalized = subPath.replace(/^\/+/, '')
  const entry = manifest.files[normalized]
  if (!entry) return null
  const hash = typeof entry === 'string' ? entry : entry.hash
  if (!hash) return null
  const extMatch = normalized.match(/\.([^.]+)$/)
  const ext = extMatch ? extMatch[1] : ''
  const hashedFilename = ext ? `${hash}.${ext}` : hash
  return `${loc.cdnAssetsBaseUrl}/${hashedFilename}`
}

/** A failed request is not kept: the next call tries again. */
function getDeployedManifest(loc: DeployedCdnLocation): Promise<DeployedCdnManifest> {
  if (deployedManifestPromise) return deployedManifestPromise
  const manifestUrl = `${loc.cdnAssetsBaseUrl}/manifest_${loc.version}.json`
  const request = (async (): Promise<DeployedCdnManifest> => {
    try {
      const res = await fetch(manifestUrl, {
        method: 'GET',
        headers: { Accept: 'application/json' },
        mode: 'cors',
        cache: 'default',
      })
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const data = (await res.json()) as Partial<DeployedCdnManifest> | null
      if (!data?.files || typeof data.files !== 'object') throw new Error('the file list is missing')
      return { files: data.files }
    } catch (err: unknown) {
      deployedManifestPromise = null
      throw new Error(`The CDN manifest ${manifestUrl} did not load.`, { cause: err })
    }
  })()
  deployedManifestPromise = request
  return request
}

function isFullUrl(url: string): boolean {
  return /^https?:\/\//i.test(url) || url.startsWith('data:') || url.startsWith('blob:')
}

/**
 * Resolve any runtime game asset through the standard RUN CDN (`public/cdn-assets/`).
 * - Inside hosted RUN (`HostCdnApi`), resolves to the content-hashed Rundot CDN URL.
 * - Direct deployed CDN URLs (no `_pid` host wrapper) resolve cleanly via
 *   `cdn-assets/manifest_<version>.json` on the same CDN origin instead of 404ing.
 * - In local dev/preview (`MockCdnApi`), resolves to `cdn-assets/<path>` served by Vite.
 */
export function resolveAssetUrl(ref: AssetRef): Promise<string> {
  const subPath = toCdnSubPath(ref)
  const cached = urlCache.get(subPath)
  if (cached) return cached
  const pending: Promise<string> = requestAssetUrl(subPath).catch((err: unknown) => {
    // The batch preload can put a good URL in this slot while this request is open. Keep that URL and use it.
    const current = urlCache.get(subPath)
    if (current && current !== pending) return current
    urlCache.delete(subPath)
    throw err
  })
  urlCache.set(subPath, pending)
  return pending
}

async function requestAssetUrl(subPath: string): Promise<string> {
  const deployedLoc = detectDeployedCdnLocation()
  if (!deployedLoc) return RundotGameAPI.cdn.resolveAssetUrl(subPath)
  let sdkUrl: string | null = null
  let sdkError: unknown = null
  try {
    sdkUrl = await RundotGameAPI.cdn.resolveAssetUrl(subPath)
  } catch (err: unknown) {
    sdkError = err
  }
  if (sdkUrl && isFullUrl(sdkUrl)) return sdkUrl
  const hashed = resolveFromDeployedManifest(deployedLoc, await getDeployedManifest(deployedLoc), subPath)
  if (hashed) return hashed
  if (sdkUrl) return sdkUrl
  throw sdkError ?? new Error(`No CDN URL for ${subPath}.`)
}

/** Batch-resolve asset URLs in a single Rundot CDN RPC (or manifest lookup) before image preloading. */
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
  const deployedLoc = detectDeployedCdnLocation()
  const unresolved = new Set(missing)
  try {
    for (const r of await RundotGameAPI.cdn.resolveAssetUrls(missing)) {
      if (r.status === 'ok' && r.url && (isFullUrl(r.url) || !deployedLoc)) {
        urlCache.set(r.path, Promise.resolve(r.url))
        unresolved.delete(r.path)
      }
    }
  } catch (err: unknown) {
    console.error('[HOTF] The batch URL request failed. Each asset now asks for its own URL.', err)
  }
  if (!deployedLoc || unresolved.size === 0) return
  try {
    const manifest = await getDeployedManifest(deployedLoc)
    for (const p of unresolved) {
      const hashed = resolveFromDeployedManifest(deployedLoc, manifest, p)
      if (hashed) urlCache.set(p, Promise.resolve(hashed))
    }
  } catch (err: unknown) {
    console.error('[HOTF] The CDN manifest failed. Each asset tries it again.', err)
  }
}
