import { useEffect, useState } from 'react'
import { preloadAssetUrls, resolveAssetUrl, type AssetRef } from './assetSource'

const imageCache = new Map<string, Promise<HTMLImageElement>>()
const resolvedImages = new Map<string, HTMLImageElement>()

export function loadSpriteImage(ref: AssetRef): Promise<HTMLImageElement> {
  const key = `${ref.leafId}::${ref.path}`
  let promise = imageCache.get(key)
  if (!promise) {
    promise = resolveAssetUrl(ref)
      .then(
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
      .catch((err) => {
        imageCache.delete(key)
        throw err
      })
    imageCache.set(key, promise)
  }
  return promise
}

export function isSpriteLoaded(ref: AssetRef): boolean {
  return resolvedImages.has(`${ref.leafId}::${ref.path}`)
}

export async function preloadSpriteBatch(
  refs: readonly AssetRef[],
  onProgress?: (loaded: number, total: number) => void,
): Promise<void> {
  const total = refs.length
  let loaded = 0
  if (total === 0) {
    onProgress?.(0, 0)
    return
  }
  onProgress?.(0, total)
  await preloadAssetUrls(refs)
  await Promise.all(
    refs.map((ref) =>
      loadSpriteImage(ref)
        .catch(() => undefined)
        .finally(() => {
          loaded++
          onProgress?.(loaded, total)
        }),
    ),
  )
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
    let missingCount = 0
    for (const r of refs) {
      const hit = resolvedImages.get(`${r.leafId}::${r.path}`)
      if (hit) next.set(r.path, hit)
      else missingCount++
    }
    setMap(new Map(next))
    if (missingCount === 0) {
      return () => {
        alive = false
      }
    }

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

const cursorCssCache = new Map<string, string>()

/**
 * Render frame 0 of a pixel-art RTS cursor sprite at crisp 2x integer scale into a
 * cached CSS `cursor: url(...) x y, fallback` value for zero-latency desktop cursors.
 */
export function buildPixelCursorCss(
  key: string,
  img: HTMLImageElement | undefined,
  cellW: number,
  cellH: number,
  hotX: number,
  hotY: number,
  fallback: string,
  scale = 2,
): string {
  if (!img || typeof document === 'undefined') return fallback
  const cacheKey = `${key}@${scale}`
  const cached = cursorCssCache.get(cacheKey)
  if (cached) return cached
  const c = document.createElement('canvas')
  c.width = cellW * scale
  c.height = cellH * scale
  const ctx = c.getContext('2d')
  if (!ctx) return fallback
  ctx.imageSmoothingEnabled = false
  ctx.drawImage(img, 0, 0, cellW, cellH, 0, 0, c.width, c.height)
  const css = `url("${c.toDataURL('image/png')}") ${Math.round(hotX * scale)} ${Math.round(hotY * scale)}, ${fallback}`
  cursorCssCache.set(cacheKey, css)
  return css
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
  ctx.beginPath()
  while (true) {
    ctx.rect(ix0 - off, iy0 - off, thickness, thickness)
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
  ctx.fill()
}

export function drawPixelDashedLine(
  ctx: CanvasRenderingContext2D,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  color: string,
  dashOn = 2,
  dashOff = 3,
  phase = 0,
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
  const period = Math.max(1, dashOn + dashOff)
  let step = 0
  ctx.fillStyle = color
  ctx.beginPath()
  while (true) {
    if (((step + phase) % period + period) % period < dashOn) {
      ctx.rect(ix0, iy0, 1, 1)
    }
    if (ix0 === ix1 && iy0 === iy1) break
    step++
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
  ctx.fill()
}

/**
 * Compute ordered clockwise integer-pixel perimeter offsets for a Bresenham/Midpoint circle.
 * Cached by integer radius so pixel rings stay O(r) with zero anti-aliasing or seam glitches.
 */
const circlePerimeterCache = new Map<number, ReadonlyArray<readonly [number, number]>>()

function getCirclePerimeter(radius: number): ReadonlyArray<readonly [number, number]> {
  const r = Math.max(1, Math.round(radius))
  const cached = circlePerimeterCache.get(r)
  if (cached) return cached

  // First octant: from top (0, -r) clockwise toward 45 deg (x <= y)
  const oct: Array<[number, number]> = []
  let x = 0
  let y = r
  let d = 1 - r
  while (x <= y) {
    oct.push([x, y])
    x++
    if (d < 0) {
      d += 2 * x + 1
    } else {
      y--
      d += 2 * (x - y) + 1
    }
  }

  const pts: Array<readonly [number, number]> = []
  const pushUnique = (px: number, py: number) => {
    const prev = pts[pts.length - 1]
    if (prev && prev[0] === px && prev[1] === py) return
    pts.push([px, py])
  }

  // Walk all 8 octants clockwise starting at 12 o'clock (0, -r)
  for (let i = 0; i < oct.length; i++) pushUnique(oct[i]![0], -oct[i]![1])
  for (let i = oct.length - 1; i >= 0; i--) pushUnique(oct[i]![1], -oct[i]![0])
  for (let i = 0; i < oct.length; i++) pushUnique(oct[i]![1], oct[i]![0])
  for (let i = oct.length - 1; i >= 0; i--) pushUnique(oct[i]![0], oct[i]![1])
  for (let i = 0; i < oct.length; i++) pushUnique(-oct[i]![0], oct[i]![1])
  for (let i = oct.length - 1; i >= 0; i--) pushUnique(-oct[i]![1], oct[i]![0])
  for (let i = 0; i < oct.length; i++) pushUnique(-oct[i]![1], -oct[i]![0])
  for (let i = oct.length - 1; i >= 0; i--) pushUnique(-oct[i]![0], -oct[i]![1])

  if (pts.length > 1) {
    const first = pts[0]!
    const last = pts[pts.length - 1]!
    if (first[0] === last[0] && first[1] === last[1]) pts.pop()
  }

  circlePerimeterCache.set(r, pts)
  return pts
}

export interface PixelCircleOptions {
  /** Solid pixel segment length in pixels (0 or undefined = solid circle). */
  dashOn?: number
  /** Gap length in pixels between dashes. */
  dashOff?: number
  /** Integer pixel phase shift along perimeter for stepped retro animation. */
  phase?: number
  /** Pixel block size (1 = crisp 1x1 world px, 2 = chunky 2x2 pixel ring). */
  pixelSize?: number
  /** Optional 0..1 clockwise progress arc starting at 12 o'clock. */
  progress?: number
  /** Optional 1px dark drop-shadow behind lit pixels for high contrast over terrain. */
  shadowColor?: string
  /** Optional cardinal N/S/E/W pixel tick pips along the perimeter. */
  cardinalTicks?: boolean
}

export function drawPixelCircle(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  color: string,
  opts: PixelCircleOptions = {},
): void {
  const icx = Math.round(cx)
  const icy = Math.round(cy)
  const step = Math.max(1, Math.round(opts.pixelSize ?? 1))
  const rGrid = Math.max(1, Math.round(radius / step))
  const pts = getCirclePerimeter(rGrid)
  const total = pts.length
  const maxIdx =
    opts.progress !== undefined
      ? Math.max(0, Math.min(total, Math.round(total * Math.max(0, Math.min(1, opts.progress)))))
      : total

  const dashOn = opts.dashOn ?? 0
  const dashOff = opts.dashOff ?? 0
  const dashed = dashOn > 0 && dashOff > 0
  const period = dashOn + dashOff
  const phase = Math.round(opts.phase ?? 0)
  const off = Math.floor(step / 2)

  if (opts.shadowColor) {
    ctx.fillStyle = opts.shadowColor
    ctx.beginPath()
    for (let i = 0; i < maxIdx; i++) {
      if (dashed && (((i - phase) % period) + period) % period >= dashOn) continue
      const p = pts[i]!
      ctx.rect(icx + p[0] * step - off, icy + p[1] * step - off + 1, step, step)
    }
    ctx.fill()
  }

  ctx.fillStyle = color
  ctx.beginPath()
  for (let i = 0; i < maxIdx; i++) {
    if (dashed && (((i - phase) % period) + period) % period >= dashOn) continue
    const p = pts[i]!
    ctx.rect(icx + p[0] * step - off, icy + p[1] * step - off, step, step)
  }

  if (opts.cardinalTicks) {
    const rr = rGrid * step
    // 3px pixel notches at N, S, E, W
    ctx.rect(icx - 1, icy - rr - 2, 3, 1)
    ctx.rect(icx, icy - rr - 1, 1, 3)
    ctx.rect(icx - 1, icy + rr + 2, 3, 1)
    ctx.rect(icx, icy + rr - 1, 1, 3)
    ctx.rect(icx - rr - 2, icy - 1, 1, 3)
    ctx.rect(icx - rr - 1, icy, 3, 1)
    ctx.rect(icx + rr + 2, icy - 1, 1, 3)
    ctx.rect(icx + rr - 1, icy, 3, 1)
  }
  ctx.fill()
}

/** Crisp integer-pixel ellipse perimeter (for grounded RTS unit halos). */
export function drawPixelEllipse(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  color: string,
): void {
  const icx = Math.round(cx)
  const icy = Math.round(cy)
  const irx = Math.max(1, Math.round(rx))
  const iry = Math.max(1, Math.round(ry))
  ctx.fillStyle = color
  ctx.beginPath()

  let x = 0
  let y = iry
  const rx2 = irx * irx
  const ry2 = iry * iry
  const twoRx2 = 2 * rx2
  const twoRy2 = 2 * ry2
  let px = 0
  let py = twoRx2 * y

  const plot4 = (ox: number, oy: number) => {
    ctx.rect(icx + ox, icy + oy, 1, 1)
    ctx.rect(icx - ox, icy + oy, 1, 1)
    ctx.rect(icx + ox, icy - oy, 1, 1)
    ctx.rect(icx - ox, icy - oy, 1, 1)
  }

  let p = Math.round(ry2 - rx2 * iry + 0.25 * rx2)
  while (px < py) {
    plot4(x, y)
    x++
    px += twoRy2
    if (p < 0) {
      p += ry2 + px
    } else {
      y--
      py -= twoRx2
      p += ry2 + px - py
    }
  }
  p = Math.round(ry2 * (x + 0.5) * (x + 0.5) + rx2 * (y - 1) * (y - 1) - rx2 * ry2)
  while (y >= 0) {
    plot4(x, y)
    y--
    py -= twoRx2
    if (p > 0) {
      p += rx2 - py
    } else {
      x++
      px += twoRy2
      p += rx2 - py + px
    }
  }
  ctx.fill()
}

const ditherDiscPatternCache = new Map<string, CanvasPattern | null>()
const RGBA_RE = /^rgba\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*,\s*([0-9.]+)\s*\)$/

/** Split `rgba(r, g, b, a)` into opaque `rgb(r, g, b)` + numeric alpha so fading explosions share 1 cached CanvasPattern! */
function splitColorAlpha(color: string): { readonly opaque: string; readonly alpha: number } {
  const m = RGBA_RE.exec(color)
  if (!m) return { opaque: color, alpha: 1 }
  const a = Number(m[4])
  return {
    opaque: `rgb(${m[1]},${m[2]},${m[3]})`,
    alpha: Number.isFinite(a) ? Math.max(0, Math.min(1, a)) : 1,
  }
}

function getPixelDitherPattern(ctx: CanvasRenderingContext2D, opaqueColor: string, stride: 2 | 4): CanvasPattern | null {
  const key = `${opaqueColor}|${stride}`
  if (ditherDiscPatternCache.has(key)) return ditherDiscPatternCache.get(key) ?? null
  if (ditherDiscPatternCache.size >= 64) {
    const oldest = ditherDiscPatternCache.keys().next().value
    if (oldest !== undefined) ditherDiscPatternCache.delete(oldest)
  }
  const c = document.createElement('canvas')
  c.width = stride
  c.height = stride
  const pctx = c.getContext('2d')
  if (!pctx) return null
  pctx.fillStyle = opaqueColor
  if (stride === 2) {
    pctx.fillRect(0, 0, 1, 1)
    pctx.fillRect(1, 1, 1, 1)
  } else {
    pctx.fillRect(0, 0, 1, 1)
    pctx.fillRect(2, 2, 1, 1)
  }
  const pat = ctx.createPattern(c, 'repeat')
  ditherDiscPatternCache.set(key, pat)
  return pat
}

/**
 * Stair-stepped pixel-art filled disc using a cached opaque 2x2 or 4x4 checkerboard dither pattern
 * with batched single-fill path + globalAlpha (zero per-frame canvas allocations during fading blasts!).
 */
export function drawPixelDitherDisc(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  color: string,
  stride: 2 | 4 = 2,
  pixelStep = 1,
): void {
  const { opaque, alpha } = splitColorAlpha(color)
  if (alpha <= 0.005) return
  const icx = Math.round(cx)
  const icy = Math.round(cy)
  const ir = Math.max(1, Math.round(radius))
  const step = Math.max(1, Math.round(pixelStep))
  const pat = getPixelDitherPattern(ctx, opaque, stride)
  const prevAlpha = ctx.globalAlpha
  if (alpha < 1) ctx.globalAlpha = prevAlpha * alpha
  ctx.fillStyle = pat ?? opaque
  ctx.beginPath()
  for (let dy = -ir; dy <= ir; dy += step) {
    const sq = ir * ir - dy * dy
    if (sq < 0) continue
    const halfW = Math.floor(Math.sqrt(sq) / step) * step
    ctx.rect(icx - halfW, icy + dy, halfW * 2 + step, step)
  }
  ctx.fill()
  if (alpha < 1) ctx.globalAlpha = prevAlpha
}

/** Crisp stepped pixel-art parabolic trajectory arc from Hero -> drop beacon target. */
export function drawPixelParabola(
  ctx: CanvasRenderingContext2D,
  x0: number,
  y0: number,
  cx: number,
  cy: number,
  x1: number,
  y1: number,
  color: string,
  shadowColor: string,
  phase = 0,
): void {
  const dist = Math.hypot(x1 - x0, y1 - y0)
  const steps = Math.max(6, Math.min(28, Math.round(dist / 7)))
  for (let i = 1; i < steps; i++) {
    const t = Math.min(0.98, (i + (phase % 1)) / steps)
    const mt = 1 - t
    const px = Math.round(mt * mt * x0 + 2 * mt * t * cx + t * t * x1)
    const py = Math.round(mt * mt * y0 + 2 * mt * t * cy + t * t * y1)
    ctx.fillStyle = shadowColor
    ctx.fillRect(px - 1, py, 2, 2)
    ctx.fillStyle = color
    ctx.fillRect(px - 1, py - 1, 2, 2)
  }
}

/** Crisp pixel-art corner brackets + outlined crosshair reticle at the target point. */
export function drawPixelReticle(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  color: string,
  bracketRadius = 5,
): void {
  const ix = Math.round(x)
  const iy = Math.round(y)
  const b = Math.max(3, Math.round(bracketRadius))

  // Dark 1px shadow behind crosshair & corners
  ctx.fillStyle = 'rgba(6, 8, 14, 0.85)'
  ctx.fillRect(ix - 3, iy, 7, 2)
  ctx.fillRect(ix, iy - 3, 2, 7)

  // Corner L-brackets
  ctx.fillStyle = color
  // Top-left
  ctx.fillRect(ix - b, iy - b, 3, 1)
  ctx.fillRect(ix - b, iy - b, 1, 3)
  // Top-right
  ctx.fillRect(ix + b - 2, iy - b, 3, 1)
  ctx.fillRect(ix + b, iy - b, 1, 3)
  // Bottom-left
  ctx.fillRect(ix - b, iy + b, 3, 1)
  ctx.fillRect(ix - b, iy + b - 2, 1, 3)
  // Bottom-right
  ctx.fillRect(ix + b - 2, iy + b, 3, 1)
  ctx.fillRect(ix + b, iy + b - 2, 1, 3)

  // Crisp white pixel crosshair center
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(ix - 3, iy, 7, 1)
  ctx.fillRect(ix, iy - 3, 1, 7)
}
