import { useEffect, useRef, useState } from 'react'

/** Drawing calls on a bitmap. Each call sets whole pixels, so no edge has a partial color. */
export interface Plot {
  readonly w: number
  readonly h: number
  readonly dot: (x: number, y: number, size: number, color: string) => void
  readonly line: (x0: number, y0: number, x1: number, y1: number, size: number, color: string, dash?: number) => void
  readonly ring: (cx: number, cy: number, r: number, color: string, dash?: number) => void
  readonly disc: (cx: number, cy: number, r: number, color: string) => void
}

const SCALE = 2

function plotOn(ctx: CanvasRenderingContext2D, w: number, h: number): Plot {
  const dot: Plot['dot'] = (x, y, size, color) => {
    ctx.fillStyle = color
    ctx.fillRect(Math.round(x) - (size >> 1), Math.round(y) - (size >> 1), size, size)
  }
  return {
    w,
    h,
    dot,
    line: (x0, y0, x1, y1, size, color, dash = 0) => {
      const n = Math.max(1, Math.round(Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0))))
      for (let i = 0; i <= n; i++) {
        if (dash > 0 && Math.floor(i / dash) % 2 === 1) continue
        dot(x0 + ((x1 - x0) * i) / n, y0 + ((y1 - y0) * i) / n, size, color)
      }
    },
    ring: (cx, cy, r, color, dash = 0) => {
      const n = Math.ceil(r * 8)
      for (let i = 0; i < n; i++) {
        if (dash > 0 && Math.floor((i * dash * 2) / n) % 2 === 1) continue
        const a = (i / n) * Math.PI * 2
        dot(cx + Math.cos(a) * r, cy + Math.sin(a) * r, 1, color)
      }
    },
    disc: (cx, cy, r, color) => {
      ctx.fillStyle = color
      for (let y = -r; y <= r; y++) {
        const half = Math.floor(Math.sqrt(r * r - y * y))
        ctx.fillRect(Math.round(cx) - half, Math.round(cy) + y, half * 2 + 1, 1)
      }
    },
  }
}

/** A bitmap that fills its element. One bitmap pixel is two CSS pixels. */
export function PixelPlot({ className, label, draw }: { readonly className: string; readonly label?: string; readonly draw: (plot: Plot) => void }) {
  const ref = useRef<HTMLCanvasElement | null>(null)
  const [size, setSize] = useState({ w: 0, h: 0 })
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const measure = (): void => setSize({ w: Math.floor(el.clientWidth / SCALE), h: Math.floor(el.clientHeight / SCALE) })
    measure()
    const watch = new ResizeObserver(measure)
    watch.observe(el)
    return () => watch.disconnect()
  }, [])
  useEffect(() => {
    const el = ref.current
    if (!el || size.w === 0 || size.h === 0) return
    el.width = size.w
    el.height = size.h
    const ctx = el.getContext('2d')
    if (!ctx) throw new Error('PixelPlot has no 2D context')
    draw(plotOn(ctx, size.w, size.h))
  }, [size, draw])
  return <canvas ref={ref} className={className} aria-label={label} aria-hidden={label === undefined ? true : undefined} />
}
