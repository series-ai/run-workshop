import { useEffect, useRef } from 'react'
import type { RosterUnitEntry } from '../catalog'

/**
 * Crisp nearest-neighbor pixel-art preview of a Hero Commander's SE idle frame.
 * The canvas scales the cell by an integer factor so pixels stay sharp.
 */
export function HeroSpriteThumb({
  entry,
  img,
  size = 32,
  maxScale = 2,
  className = 'md-hero-sprite',
}: {
  readonly entry: RosterUnitEntry | undefined
  readonly img: HTMLImageElement | undefined
  readonly size?: number
  readonly maxScale?: number
  readonly className?: string
}) {
  const ref = useRef<HTMLCanvasElement | null>(null)
  useEffect(() => {
    const c = ref.current
    if (!c) return
    const ctx = c.getContext('2d')
    if (!ctx) return
    ctx.clearRect(0, 0, c.width, c.height)
    if (!entry || !img) return
    ctx.imageSmoothingEnabled = false
    const sx = 0
    const sy = 3 * entry.cellH // Row 3 = SE iconic 3/4 hero angle
    const fit = Math.floor(Math.min(c.width / entry.cellW, c.height / entry.cellH))
    const scale = Math.max(1, Math.min(maxScale, fit))
    const dw = entry.cellW * scale
    const dh = entry.cellH * scale
    ctx.drawImage(img, sx, sy, entry.cellW, entry.cellH, Math.floor((c.width - dw) / 2), Math.floor((c.height - dh) / 2), dw, dh)
  }, [entry, img, maxScale])
  return <canvas ref={ref} width={size} height={size} className={className} aria-hidden="true" />
}
