import { useEffect, useState } from 'react'
import { resolveAssetUrl, type AssetRef } from './assetSource'

const NO_REFS: readonly AssetRef[] = []
const refKey = (refs: readonly AssetRef[]) => refs.map((r) => `${r.leafId}:${r.path}`).join('|')

/**
 * The URLs of `refs`, or `null` while they resolve. The result belongs to the refs it was resolved
 * for: when the refs change, the hook returns `null` on that same render, never the old URLs.
 * A reused element that read the old URL with a new item would look up the new node name in the old GLB.
 */
export function useAssetUrls(refs: readonly AssetRef[]): string[] | null {
  const key = refKey(refs)
  const [resolved, setResolved] = useState<{ key: string; urls: string[] } | null>(null)

  useEffect(() => {
    let alive = true
    Promise.all(refs.map((r) => resolveAssetUrl(r)))
      .then((urls) => {
        if (alive) setResolved({ key, urls })
      })
      .catch((err) => {
        console.error('Failed to resolve asset URLs:', err)
      })
    return () => {
      alive = false
    }
    // The key holds every ref, so the effect runs again only when a ref changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])

  return resolved?.key === key ? resolved.urls : null
}

/** The URL of `ref`, or `null` while it resolves or when `ref` is `null`. It never returns the URL of an earlier ref. */
export function useAssetUrl(ref: AssetRef | null): string | null {
  const urls = useAssetUrls(ref ? [ref] : NO_REFS)
  return ref ? urls?.[0] ?? null : null
}
