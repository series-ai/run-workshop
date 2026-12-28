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
let deployedManifestPromise: Promise<DeployedCdnManifest | null> | null = null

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

async function getDeployedManifest(loc: DeployedCdnLocation): Promise<DeployedCdnManifest | null> {
  if (!deployedManifestPromise) {
    const manifestUrl = `${loc.cdnAssetsBaseUrl}/manifest_${loc.version}.json`
    deployedManifestPromise = fetch(manifestUrl, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      mode: 'cors',
      cache: 'default',
    })
      .then(async (res) => {
        if (!res.ok) return null
        const data = (await res.json()) as Partial<DeployedCdnManifest>
        if (!data || !data.files || typeof data.files !== 'object') return null
        return data as DeployedCdnManifest
      })
      .catch(() => null)
  }
  return deployedManifestPromise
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
  let pending = urlCache.get(subPath)
  if (!pending) {
    pending = (async () => {
      const deployedLoc = detectDeployedCdnLocation()
      try {
        const sdkUrl = await RundotGameAPI.cdn.resolveAssetUrl(subPath)
        if (sdkUrl && (isFullUrl(sdkUrl) || !deployedLoc)) {
          return sdkUrl
        }
        if (deployedLoc) {
          const manifest = await getDeployedManifest(deployedLoc)
          const hashed = manifest ? resolveFromDeployedManifest(deployedLoc, manifest, subPath) : null
          if (hashed) return hashed
        }
        return sdkUrl
      } catch (err: unknown) {
        if (deployedLoc) {
          const manifest = await getDeployedManifest(deployedLoc)
          const hashed = manifest ? resolveFromDeployedManifest(deployedLoc, manifest, subPath) : null
          if (hashed) return hashed
        }
        urlCache.delete(subPath)
        throw err
      }
    })()
    urlCache.set(subPath, pending)
  }
  return pending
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
  try {
    const results = await RundotGameAPI.cdn.resolveAssetUrls(missing)
    const unresolvedOnDeployed: string[] = []
    for (const r of results) {
      if (r.status === 'ok' && r.url && (isFullUrl(r.url) || !deployedLoc)) {
        urlCache.set(r.path, Promise.resolve(r.url))
      } else if (deployedLoc) {
        unresolvedOnDeployed.push(r.path)
      }
    }
    if (deployedLoc && unresolvedOnDeployed.length > 0) {
      const manifest = await getDeployedManifest(deployedLoc)
      if (manifest) {
        for (const p of unresolvedOnDeployed) {
          const hashed = resolveFromDeployedManifest(deployedLoc, manifest, p)
          if (hashed) urlCache.set(p, Promise.resolve(hashed))
        }
      }
    }
  } catch {
    if (deployedLoc) {
      const manifest = await getDeployedManifest(deployedLoc)
      if (manifest) {
        for (const p of missing) {
          const hashed = resolveFromDeployedManifest(deployedLoc, manifest, p)
          if (hashed) urlCache.set(p, Promise.resolve(hashed))
        }
      }
    }
  }
}
