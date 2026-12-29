import { useEffect, useRef } from 'react'
import { drawMissing, MISSING_SIZE, type Bit8Art } from '../render/bit8/art'
import { drawStill } from '../render/bit8/units'

const SOUTH_EAST = 3

/** Preview of a hero that looks to the south-east. The scale is an integer, so each art pixel stays square. */
export function HeroSpriteThumb({ id, art, size = 32 }: { readonly id: string; readonly art: Bit8Art | null; readonly size?: number }) {
  const ref = useRef<HTMLCanvasElement | null>(null)
  useEffect(() => {
    const ctx = ref.current?.getContext('2d')
    if (!ctx) return
    ctx.clearRect(0, 0, size, size)
    ctx.imageSmoothingEnabled = false
    if (!art) return
    const sprite = art.sprite(id)
    if (!sprite) {
      drawMissing(ctx, art.manifest, id, size >> 1, (size + MISSING_SIZE.rise) >> 1)
      return
    }
    const scale = Math.max(1, Math.floor(size / (sprite.rise + 2)))
    const x = Math.floor(size / 2)
    const y = Math.floor((size + sprite.rise * scale) / 2)
    drawStill(ctx, art, id, SOUTH_EAST, x, y, scale)
  }, [id, art, size])
  return <canvas ref={ref} width={size} height={size} className="md-hero-sprite" aria-hidden="true" />
}
