import type { Pack } from './pack.ts'
import type { Bit8Font } from '../../src/render/bit8/format.ts'

/**
 * The Bit8 font. Capital letters, digits and the first marks come from the `pixel-font` entity of
 * run-bit8-ui. The lowercase letters and the other marks that the copy of the game needs are drawn
 * here on the same 5x7 grid, with two rows below the baseline.
 */
export const FONT_ROWS = 9
const BASELINE = 7

/** Rows from the top. A glyph with fewer than 9 rows stops above the last rows. */
const EXTRA: Readonly<Record<string, string>> = {
  a: '...../...../.XXX./....X/.XXXX/X...X/.XXXX',
  b: 'X..../X..../XXXX./X...X/X...X/X...X/XXXX.',
  c: '..../..../.XXX/X.../X.../X.../.XXX',
  d: '....X/....X/.XXXX/X...X/X...X/X...X/.XXXX',
  e: '...../...../.XXX./X...X/XXXXX/X..../.XXX.',
  f: '..XX/.X../XXXX/.X../.X../.X../.X..',
  g: '...../...../.XXXX/X...X/X...X/X...X/.XXXX/....X/.XXX.',
  h: 'X..../X..../XXXX./X...X/X...X/X...X/X...X',
  i: 'X/./X/X/X/X/X',
  j: '..X/.../..X/..X/..X/..X/..X/..X/XX.',
  k: 'X.../X.../X..X/X.X./XX../X.X./X..X',
  l: 'X./X./X./X./X./X./.X',
  m: '...../...../XXXX./X.X.X/X.X.X/X.X.X/X.X.X',
  n: '...../...../XXXX./X...X/X...X/X...X/X...X',
  o: '...../...../.XXX./X...X/X...X/X...X/.XXX.',
  p: '...../...../XXXX./X...X/X...X/X...X/XXXX./X..../X....',
  q: '...../...../.XXXX/X...X/X...X/X...X/.XXXX/....X/....X',
  r: '..../..../X.XX/XX../X.../X.../X...',
  s: '..../..../.XXX/X.../.XX./...X/XXX.',
  t: '.X../.X../XXXX/.X../.X../.X../..XX',
  u: '...../...../X...X/X...X/X...X/X...X/.XXXX',
  v: '...../...../X...X/X...X/X...X/.X.X./..X..',
  w: '...../...../X...X/X.X.X/X.X.X/X.X.X/.X.X.',
  x: '...../...../X...X/.X.X./..X../.X.X./X...X',
  y: '...../...../X...X/X...X/X...X/X...X/.XXXX/....X/.XXX.',
  z: '..../..../XXXX/...X/.XX./X.../XXXX',
  '·': './././X/././.',
  '—': '......./......./......./XXXXXXX/......./......./.......',
  '–': '..../..../..../XXXX/..../..../....',
  '−': '..../..../..../XXXX/..../..../....',
  '°': '.X./X.X/.X./.../.../.../...',
  '✓': '...../....X/...XX/X.XX./XXX../.X.../.....',
  '▾': '...../...../XXXXX/.XXX./..X../...../.....',
  '▴': '...../...../..X../.XXX./XXXXX/...../.....',
  '▸': '.../X../XX./XXX/XX./X../...',
  '…': '...../...../...../...../...../...../X.X.X',
  '⋯': '...../...../...../X.X.X/...../...../.....',
  '×': '...../...../X...X/.X.X./..X../.X.X./X...X',
  '(': '.X/X./X./X./X./X./.X',
  ')': 'X./.X/.X/.X/.X/.X/X.',
  '[': 'XX/X./X./X./X./X./XX',
  ']': 'XX/.X/.X/.X/.X/.X/XX',
  '{': '.XX/.X./.X./X../.X./.X./.XX',
  '}': 'XX./.X./.X./..X/.X./.X./XX.',
  '<': '..X/.X./X../.X./..X/.../...',
  '>': 'X../.X./..X/.X./X../.../...',
  '=': '..../..../XXXX/..../XXXX/..../....',
  _: '...../...../...../...../...../...../...../XXXXX',
  "'": 'X/X/./././.',
  '’': 'X/X/./././.',
  '"': 'X.X/X.X/.../.../.../.../...',
  '#': '.X.X./.X.X./XXXXX/.X.X./XXXXX/.X.X./.X.X.',
  '&': '.XX../X..X./X.X../.X.../X.X.X/X..X./.XX.X',
  '*': '...../X.X.X/.XXX./XXXXX/.XXX./X.X.X/.....',
  '|': 'X/X/X/X/X/X/X',
  ';': '../../.X/../.X/.X/X.',
  '~': '...../...../.X..X/X.XX./...../...../.....',
  $: '..X../.XXXX/X.X../.XXX./..X.X/XXXX./..X..',
  '@': '.XXX./X...X/X.XXX/X.X.X/X.XXX/X..../.XXXX',
}

/** Digits keep one width, so a timer does not move. */
const isDigit = (c: string) => c >= '0' && c <= '9'

function fromRows(rows: readonly string[]): readonly [width: number, ...bits: number[]] {
  const width = rows[0]!.length
  if (rows.length > FONT_ROWS || rows.some((r) => r.length !== width || /[^.X]/.test(r))) throw new Error(`Bad glyph ${rows.join('/')}`)
  const bits = rows.map((r) => [...r].reduce((n, c, x) => n | (c === 'X' ? 1 << x : 0), 0))
  return [width, ...bits, ...new Array<number>(FONT_ROWS - rows.length).fill(0)]
}

/** Read the letter shapes of the pack: each glyph without its shadow. */
function packGlyphs(pack: Pack): Map<string, readonly string[]> {
  const font = pack.entities.get('pixel-font')
  const page = font?.tracks.find((t) => t.role === 'base')?.pages[0]
  if (!font || !page) throw new Error('run-bit8-ui has no pixel-font')
  const img = pack.image(page)
  const cellOf = (c: (typeof font.clips)[number]) => ({ x: c.block.col * font.cell.w, y: c.block.row * font.cell.h })
  // Each glyph has one shadow color, one pixel to the right and below. The other colors are the letter.
  const e = font.clips.find((c) => c.name === 'E')
  if (!e) throw new Error('pixel-font has no E')
  const at = cellOf(e)
  const first = Array.from({ length: font.cell.w * font.cell.h }, (_, i) => (at.y + ((i / font.cell.w) | 0)) * img.w + at.x + (i % font.cell.w)).find((i) => img.data[i] !== 0)
  if (first === undefined) throw new Error('pixel-font/E is empty')
  const shadow = img.data[first + img.w + 1]
  const boxes = font.clips.map((clip) => {
    const { x, y } = cellOf(clip)
    const px: [number, number][] = []
    for (let r = 0; r < font.cell.h; r++) {
      for (let c = 0; c < font.cell.w; c++) {
        const v = img.data[(y + r) * img.w + x + c]!
        if (v !== 0 && v !== shadow) px.push([c, r])
      }
    }
    return { name: clip.name, px }
  })
  const top = Math.min(...boxes.find((b) => b.name === 'E')!.px.map((p) => p[1]))
  const out = new Map<string, readonly string[]>()
  for (const { name, px } of boxes) {
    if (px.length === 0) throw new Error(`pixel-font/${name} has no core pixels`)
    let x0 = Math.min(...px.map((p) => p[0]))
    let x1 = Math.max(...px.map((p) => p[0]))
    if (isDigit(name) && x1 - x0 < 4) {
      x0 -= (4 - (x1 - x0)) >> 1
      x1 = x0 + 4
    }
    const on = new Set(px.map(([x, y]) => `${x},${y - top}`))
    out.set(
      name,
      Array.from({ length: 7 }, (_, r) => Array.from({ length: x1 - x0 + 1 }, (_, c) => (on.has(`${x0 + c},${r}`) ? 'X' : '.')).join('')),
    )
  }
  return out
}

export function buildFont(pack: Pack): Bit8Font {
  const glyphs: Record<string, readonly number[]> = { ' ': [3, ...new Array<number>(FONT_ROWS).fill(0)] }
  for (const [c, rows] of packGlyphs(pack)) glyphs[c] = fromRows(rows)
  for (const [c, rows] of Object.entries(EXTRA)) glyphs[c] ??= fromRows(rows.split('/'))
  return { rows: FONT_ROWS, glyphs }
}

const U = 100

class Bytes {
  private readonly parts: number[] = []
  u8(...v: number[]): this {
    for (const x of v) this.parts.push(x & 0xff)
    return this
  }
  u16(...v: number[]): this {
    for (const x of v) this.parts.push((x >> 8) & 0xff, x & 0xff)
    return this
  }
  u32(...v: number[]): this {
    for (const x of v) this.parts.push((x >>> 24) & 0xff, (x >>> 16) & 0xff, (x >>> 8) & 0xff, x & 0xff)
    return this
  }
  get length(): number {
    return this.parts.length
  }
  done(): Uint8Array {
    return Uint8Array.from(this.parts)
  }
}

/** One closed box for each run of pixels in a row. */
function outline(glyph: readonly number[]): { readonly bytes: Uint8Array; readonly points: number; readonly contours: number } {
  const [w, ...rows] = glyph as [number, ...number[]]
  const boxes: [number, number, number, number][] = []
  rows.forEach((bits, y) => {
    for (let x = 0; x < w; x++) {
      if (!((bits >> x) & 1)) continue
      let e = x
      while (e < w && (bits >> e) & 1) e++
      boxes.push([x * U, (BASELINE - 1 - y) * U, e * U, (BASELINE - y) * U])
      x = e
    }
  })
  if (boxes.length === 0) return { bytes: new Uint8Array(0), points: 0, contours: 0 }
  const b = new Bytes()
  b.u16(boxes.length, Math.min(...boxes.map((r) => r[0])), Math.min(...boxes.map((r) => r[1])), Math.max(...boxes.map((r) => r[2])), Math.max(...boxes.map((r) => r[3])))
  boxes.forEach((_, i) => b.u16(i * 4 + 3))
  b.u16(0)
  for (let i = 0; i < boxes.length * 4; i++) b.u8(1)
  const pts = boxes.flatMap(([x0, y0, x1, y1]) => [[x0, y0], [x0, y1], [x1, y1], [x1, y0]] as const)
  for (const axis of [0, 1] as const) {
    let last = 0
    for (const p of pts) {
      b.u16(p[axis] - last)
      last = p[axis]
    }
  }
  while (b.length % 4) b.u8(0)
  return { bytes: b.done(), points: pts.length, contours: boxes.length }
}

function checksum(bytes: Uint8Array): number {
  let sum = 0
  for (let i = 0; i < bytes.length; i += 4) {
    sum = (sum + (((bytes[i]! << 24) | ((bytes[i + 1] ?? 0) << 16) | ((bytes[i + 2] ?? 0) << 8) | (bytes[i + 3] ?? 0)) >>> 0)) >>> 0
  }
  return sum
}

/** Write a TrueType font. At a font size of 8 px, one font pixel is one CSS pixel. */
export function encodeTtf(font: Bit8Font): Uint8Array {
  const chars = Object.keys(font.glyphs).sort((a, b) => a.codePointAt(0)! - b.codePointAt(0)!)
  const notdef = [5, 31, 17, 17, 17, 17, 17, 31, 0, 0]
  const all = [notdef, ...chars.map((c) => font.glyphs[c]!)]
  const shapes = all.map(outline)

  const glyf = new Uint8Array(shapes.reduce((n, s) => n + s.bytes.length, 0))
  const loca = new Bytes()
  let at = 0
  for (const s of shapes) {
    loca.u32(at)
    glyf.set(s.bytes, at)
    at += s.bytes.length
  }
  loca.u32(at)
  const hmtx = new Bytes()
  all.forEach((g) => hmtx.u16((g[0]! + 1) * U, 0))

  const cmap = new Bytes()
  const segments = [...chars.map((c, i) => ({ code: c.codePointAt(0)!, glyph: i + 1 })), { code: 0xffff, glyph: 0 }]
  const n = segments.length
  const log = Math.floor(Math.log2(n))
  cmap.u16(0, 1, 3, 1).u32(12)
  cmap.u16(4, 16 + n * 8, 0, n * 2, 2 ** (log + 1), log, n * 2 - 2 ** (log + 1))
  segments.forEach((s) => cmap.u16(s.code))
  cmap.u16(0)
  segments.forEach((s) => cmap.u16(s.code))
  segments.forEach((s) => cmap.u16(s.code === 0xffff ? 1 : s.glyph - s.code))
  segments.forEach(() => cmap.u16(0))

  const names = [[1, 'Run Bit8'], [2, 'Regular'], [4, 'Run Bit8 Regular'], [6, 'RunBit8-Regular']] as const
  const name = new Bytes().u16(0, names.length, 6 + names.length * 12)
  let offset = 0
  for (const [id, text] of names) {
    name.u16(3, 1, 0x409, id, text.length * 2, offset)
    offset += text.length * 2
  }
  for (const [, text] of names) for (const c of text) name.u16(c.charCodeAt(0))

  const widest = Math.max(...all.map((g) => g[0]! + 1)) * U
  const head = new Bytes().u32(0x00010000, 0x00010000, 0, 0x5f0f3cf5).u16(0x000b, 800).u32(0, 0, 0, 0).u16(0, -200, widest, 700, 0, 8, 2, 1, 0)
  const hhea = new Bytes().u32(0x00010000).u16(700, -200, 0, widest, 0, 0, widest, 1, 0, 0, 0, 0, 0, 0, 0, all.length)
  const maxp = new Bytes().u32(0x00010000).u16(all.length, Math.max(...shapes.map((s) => s.points)), Math.max(...shapes.map((s) => s.contours)), 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0)
  const post = new Bytes().u32(0x00030000, 0).u16(-100, 100).u32(0, 0, 0, 0, 0)
  const os2 = new Bytes()
    .u16(4, 600, 400, 5, 0, 400, 400, 0, 100, 400, 400, 0, 300, 100, 300, 0)
    .u8(...new Array<number>(10).fill(0))
    .u32(0, 0, 0, 0)
    .u8(0x52, 0x55, 0x4e, 0x20)
    .u16(0x40, 32, 0xfffd, 700, -200, 0, 700, 200)
    .u32(1, 0)
    .u16(500, 700, 0, 32, 0)

  const tables: readonly (readonly [string, Uint8Array])[] = (
    [['OS/2', os2.done()], ['cmap', cmap.done()], ['glyf', glyf], ['head', head.done()], ['hhea', hhea.done()], ['hmtx', hmtx.done()], ['loca', loca.done()], ['maxp', maxp.done()], ['name', name.done()], ['post', post.done()]] as const
  ).map(([tag, bytes]) => [tag, bytes])
  const pad = (len: number) => (len + 3) & ~3
  const dir = new Bytes().u32(0x00010000).u16(tables.length, 128, 3, tables.length * 16 - 128)
  let pos = 12 + tables.length * 16
  for (const [tag, bytes] of tables) {
    dir.u8(...[...tag].map((c) => c.charCodeAt(0))).u32(checksum(bytes), pos, bytes.length)
    pos += pad(bytes.length)
  }
  const file = new Uint8Array(pos)
  file.set(dir.done())
  pos = 12 + tables.length * 16
  let headAt = 0
  for (const [tag, bytes] of tables) {
    if (tag === 'head') headAt = pos
    file.set(bytes, pos)
    pos += pad(bytes.length)
  }
  new DataView(file.buffer).setUint32(headAt + 8, (0xb1b0afba - checksum(file)) >>> 0)
  return file
}
