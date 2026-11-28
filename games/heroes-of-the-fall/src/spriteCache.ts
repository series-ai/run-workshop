import { useEffect, useState } from 'react'
import { resolveAssetUrl, type AssetRef } from './assetSource'

const imageCache = new Map<string, Promise<HTMLImageElement>>()
const resolvedImages = new Map<string, HTMLImageElement>()

export function loadSpriteImage(ref: AssetRef): Promise<HTMLImageElement> {
  const key = `${ref.leafId}::${ref.path}`
  let promise = imageCache.get(key)
  if (!promise) {
    promise = resolveAssetUrl(ref).then(
      (url) =>
        new Promise<HTMLImageElement>((resolve, reject) => {
          const img = new Image()
          img.crossOrigin = 'anonymous'
          img.onload = () => {
            resolvedImages.set(key, img)
            resolve(img)
          }
          img.onerror = () => reject(new Error(`Failed to load sprite ${key} (${url})`))
          img.src = url
        }),
    )
    imageCache.set(key, promise)
  }
  return promise
}

export function useSpriteBatch(refs: readonly AssetRef[]): ReadonlyMap<string, HTMLImageElement> {
  const [map, setMap] = useState<ReadonlyMap<string, HTMLImageElement>>(() => {
    const init = new Map<string, HTMLImageElement>()
    for (const r of refs) {
      const hit = resolvedImages.get(`${r.leafId}::${r.path}`)
      if (hit) init.set(r.path, hit)
    }
    return init
  })

  useEffect(() => {
    let alive = true
    const next = new Map<string, HTMLImageElement>()
    for (const r of refs) {
      const hit = resolvedImages.get(`${r.leafId}::${r.path}`)
      if (hit) next.set(r.path, hit)
    }
    setMap(new Map(next))

    Promise.allSettled(
      refs.map((r) =>
        loadSpriteImage(r).then((img) => {
          next.set(r.path, img)
        }),
      ),
    ).then(() => {
      if (alive) setMap(new Map(next))
    })
    return () => {
      alive = false
    }
  }, [refs])

  return map
}

export function drawPixelLine(
  ctx: CanvasRenderingContext2D,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  color: string,
  thickness = 1,
): void {
  let ix0 = Math.round(x0)
  let iy0 = Math.round(y0)
  const ix1 = Math.round(x1)
  const iy1 = Math.round(y1)
  const dx = Math.abs(ix1 - ix0)
  const dy = Math.abs(iy1 - iy0)
  const sx = ix0 < ix1 ? 1 : -1
  const sy = iy0 < iy1 ? 1 : -1
  let err = dx - dy
  const off = Math.floor(thickness / 2)
  ctx.fillStyle = color
  while (true) {
    ctx.fillRect(ix0 - off, iy0 - off, thickness, thickness)
    if (ix0 === ix1 && iy0 === iy1) break
    const e2 = err * 2
    if (e2 > -dy) {
      err -= dy
      ix0 += sx
    }
    if (e2 < dx) {
      err += dx
      iy0 += sy
    }
  }
}
