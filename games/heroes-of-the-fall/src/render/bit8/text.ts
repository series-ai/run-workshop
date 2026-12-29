import { bit8Manifest } from './art'

/** Text for the canvas, from the glyph table of the export. One glyph pixel is `unit` world pixels. */
function glyphOf(c: string): readonly number[] {
  const { glyphs } = bit8Manifest().font
  const g = glyphs[c] ?? glyphs['?']
  if (!g) throw new Error('The Bit8 font has no ? glyph')
  return g
}

/** Width in glyph pixels, without the space after the last glyph. */
export function measureText(text: string): number {
  let w = 0
  for (const c of text) w += glyphOf(c)[0]! + 1
  return Math.max(0, w - 1)
}

export function drawText(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, unit: number, color: string): void {
  ctx.fillStyle = color
  ctx.beginPath()
  let at = x
  for (const c of text) {
    const g = glyphOf(c)
    const w = g[0]!
    for (let row = 1; row < g.length; row++) {
      const bits = g[row]!
      for (let px = 0; px < w; px++) {
        if (!((bits >> px) & 1)) continue
        let end = px
        while (end < w && (bits >> end) & 1) end++
        ctx.rect(at + px * unit, y + (row - 1) * unit, (end - px) * unit, unit)
        px = end
      }
    }
    at += (w + 1) * unit
  }
  ctx.fill()
}
