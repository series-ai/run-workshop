import { hash2iInt } from '../../sim/sectorGen'
import { drawPixelCircle } from '../../spriteCache'
import type { Bit8Art } from './art'

/**
 * Fill a blast radius with copies of one burst sprite, at one art pixel for one world pixel. The
 * center starts first and the rim follows, so the blast grows and all bursts keep the pixel size.
 */
export function drawBlast(ctx: CanvasRenderingContext2D, art: Bit8Art, id: string, x: number, y: number, radius: number, t: number): void {
  const life = 0.6
  const rings = Math.max(1, Math.round(radius / 15))
  const seed = Math.round(x) * 31 + Math.round(y)
  for (let ring = rings; ring >= 0; ring--) {
    const start = ((1 - life) * ring) / rings
    const local = (t - start) / life
    if (local < 0 || local >= 1) continue
    const count = ring === 0 ? 1 : ring * 5
    for (let i = 0; i < count; i++) {
      const jitter = hash2iInt(ring, i, seed)
      const angle = ((i + (jitter & 7) / 16) / count) * Math.PI * 2
      const reach = ring === 0 ? 0 : (radius * ring) / rings - 9
      if (ring === 0 && id === 'fx:explosion' && radius >= 16) {
        art.drawFx(ctx, 'fx:explosion-lg', x, y, local)
        continue
      }
      art.drawFx(ctx, id, x + Math.cos(angle) * reach, y + Math.sin(angle) * reach * 0.85, local + ((jitter >> 4) & 3) * 0.04)
    }
  }
}

/**
 * Vertical beam from the sky: `t` from 0 to 1 plays the charge, the beam and the end. The beam sprite
 * repeats up to the height, because its columns do not change along the beam.
 */
export function drawBeam(ctx: CanvasRenderingContext2D, art: Bit8Art, x: number, y: number, height: number, t: number): void {
  if (t < 0 || t >= 1) return
  const s = art.need('fx:beam')
  const name = t < 0.12 ? 'charge' : t < 0.6 ? 'idle' : 'fade'
  const local = name === 'charge' ? t / 0.12 : name === 'idle' ? ((t - 0.12) * 5) % 1 : (t - 0.6) / 0.4
  const step = s.body.h
  for (let up = 0; up < height; up += step) art.drawFx(ctx, 'fx:beam', x, y - up, local, name)
  if (name !== 'charge') art.drawFxLoop(ctx, 'fx:impact', x, y, t * 900)
}

/** Ring that breaks into shorter dashes as it ends. No pixel is transparent. */
export function fadeRing(ctx: CanvasRenderingContext2D, x: number, y: number, radius: number, color: string, t: number, pixelSize = 1): void {
  if (t >= 1) return
  const gap = Math.floor(Math.max(0, t - 0.25) * 9)
  drawPixelCircle(ctx, x, y, radius, color, { pixelSize, dashOn: gap === 0 ? 0 : Math.max(1, 6 - gap), dashOff: gap })
}

const ditherCache = new Map<string, CanvasPattern>()

/** Pattern of square dots. `stride` 2, 4 or 8 gives 1/2, 1/8 or 1/32 of the area. */
function dotPattern(ctx: CanvasRenderingContext2D, color: string, stride: 2 | 4 | 8, block: number): CanvasPattern {
  const key = `${color}|${stride}|${block}`
  const hit = ditherCache.get(key)
  if (hit) return hit
  const c = document.createElement('canvas')
  c.width = c.height = stride * block
  const p = c.getContext('2d')
  if (!p) throw new Error('No 2D context for a dither pattern')
  p.fillStyle = color
  p.fillRect(0, 0, block, block)
  p.fillRect((stride / 2) * block, (stride / 2) * block, block, block)
  const pattern = ctx.createPattern(c, 'repeat')
  if (!pattern) throw new Error('No dither pattern')
  if (ditherCache.size > 48) ditherCache.clear()
  ditherCache.set(key, pattern)
  return pattern
}

/**
 * Dotted frame at the edge of the screen: a flash or a low-health warning. The dots become fewer
 * toward the center. `strength` from 0 to 1 sets the depth.
 */
export function drawEdgeDither(ctx: CanvasRenderingContext2D, w: number, h: number, color: string, strength: number): void {
  const step = Math.max(4, Math.round((Math.min(w, h) * 0.07 * Math.min(1, strength)) / 4) * 4)
  const strides = [2, 4, 8] as const
  strides.forEach((stride, i) => {
    const a = i * step
    ctx.fillStyle = dotPattern(ctx, color, stride, 2)
    ctx.fillRect(a, a, w - 2 * a, step)
    ctx.fillRect(a, h - a - step, w - 2 * a, step)
    ctx.fillRect(a, a + step, step, h - 2 * (a + step))
    ctx.fillRect(w - a - step, a + step, step, h - 2 * (a + step))
  })
}

/** Column of light from the sky to a point: a bright core, and dots at its sides. */
export function drawSkyBeam(ctx: CanvasRenderingContext2D, x: number, y: number, half: number, height: number, side: string, core: string): void {
  const ix = Math.round(x)
  const top = Math.round(y - height)
  if (half > 1) {
    ctx.fillStyle = dotPattern(ctx, side, 2, 1)
    ctx.fillRect(ix - half, top, half * 2, height)
  }
  ctx.fillStyle = side
  ctx.fillRect(ix - 1, top, 2, height)
  ctx.fillStyle = core
  ctx.fillRect(ix, top, 1, height)
}
