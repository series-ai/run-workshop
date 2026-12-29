import { deflateSync, inflateSync } from 'node:zlib'

/** Small PNG codec for the exporter: it reads 8-bit indexed sheets and writes indexed or RGBA sheets. */
export interface IndexedImage {
  readonly w: number
  readonly h: number
  readonly data: Uint8Array
}

export interface RgbaImage {
  readonly w: number
  readonly h: number
  /** One `0xRRGGBBAA` value for each pixel. `0` is empty. */
  readonly data: Uint32Array
}

const SIGNATURE = Uint8Array.of(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)

const CRC_TABLE = Uint32Array.from({ length: 256 }, (_, n) => {
  let c = n
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c >>> 0
})

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff
  for (const b of bytes) c = CRC_TABLE[(c ^ b) & 0xff]! ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

function paeth(a: number, b: number, c: number): number {
  const p = a + b - c
  const pa = Math.abs(p - a)
  const pb = Math.abs(p - b)
  const pc = Math.abs(p - c)
  return pa <= pb && pa <= pc ? a : pb <= pc ? b : c
}

export function decodeIndexedPng(bytes: Uint8Array, label: string): IndexedImage {
  if (SIGNATURE.some((b, i) => bytes[i] !== b)) throw new Error(`${label}: not a PNG file`)
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  let w = 0
  let h = 0
  const idat: Uint8Array[] = []
  for (let at = 8; at < bytes.length; ) {
    const len = view.getUint32(at)
    const type = String.fromCharCode(...bytes.subarray(at + 4, at + 8))
    const body = bytes.subarray(at + 8, at + 8 + len)
    if (type === 'IHDR') {
      w = view.getUint32(at + 8)
      h = view.getUint32(at + 12)
      const [depth, color, , , interlace] = [body[8], body[9], body[10], body[11], body[12]]
      if (depth !== 8 || color !== 3 || interlace !== 0) {
        throw new Error(`${label}: expected an 8-bit indexed PNG, got depth ${depth} and color type ${color}`)
      }
    } else if (type === 'IDAT') idat.push(body)
    at += 12 + len
  }
  const raw = inflateSync(Buffer.concat(idat))
  if (raw.length !== (w + 1) * h) throw new Error(`${label}: pixel data has ${raw.length} bytes, expected ${(w + 1) * h}`)
  const data = new Uint8Array(w * h)
  for (let y = 0; y < h; y++) {
    const filter = raw[y * (w + 1)]!
    for (let x = 0; x < w; x++) {
      const v = raw[y * (w + 1) + 1 + x]!
      const a = x > 0 ? data[y * w + x - 1]! : 0
      const b = y > 0 ? data[(y - 1) * w + x]! : 0
      const c = x > 0 && y > 0 ? data[(y - 1) * w + x - 1]! : 0
      const add =
        filter === 0 ? 0 : filter === 1 ? a : filter === 2 ? b : filter === 3 ? (a + b) >> 1 : filter === 4 ? paeth(a, b, c) : -1
      if (add < 0) throw new Error(`${label}: unknown PNG filter ${filter}`)
      data[y * w + x] = (v + add) & 0xff
    }
  }
  return { w, h, data }
}

function chunk(type: string, body: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + body.length)
  const view = new DataView(out.buffer)
  view.setUint32(0, body.length)
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i)
  out.set(body, 8)
  view.setUint32(8 + body.length, crc32(out.subarray(4, 8 + body.length)))
  return out
}

/** Write an indexed PNG when the image has 256 colors or less, and an RGBA PNG when it has more. */
export function encodePng(img: RgbaImage): Uint8Array {
  const colors = new Map<number, number>([[0, 0]])
  for (const v of img.data) if (!colors.has(v)) colors.set(v, colors.size)
  const indexed = colors.size <= 256
  const bpp = indexed ? 1 : 4
  const raw = new Uint8Array((img.w * bpp + 1) * img.h)
  for (let y = 0; y < img.h; y++) {
    for (let x = 0; x < img.w; x++) {
      const v = img.data[y * img.w + x]!
      const at = y * (img.w * bpp + 1) + 1 + x * bpp
      if (indexed) raw[at] = colors.get(v)!
      else for (let k = 0; k < 4; k++) raw[at + k] = (v >>> (24 - k * 8)) & 0xff
    }
  }
  const ihdr = new Uint8Array(13)
  const view = new DataView(ihdr.buffer)
  view.setUint32(0, img.w)
  view.setUint32(4, img.h)
  ihdr[8] = 8
  ihdr[9] = indexed ? 3 : 6
  const parts = [SIGNATURE, chunk('IHDR', ihdr)]
  if (indexed) {
    const keys = [...colors.keys()]
    parts.push(chunk('PLTE', Uint8Array.from(keys.flatMap((v) => [v >>> 24, (v >>> 16) & 0xff, (v >>> 8) & 0xff]))))
    parts.push(chunk('tRNS', Uint8Array.from(keys.map((v) => v & 0xff))))
  }
  parts.push(chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', new Uint8Array(0)))
  return Buffer.concat(parts)
}

/** Read an index sheet of this exporter: the red channel of each color is the palette index. */
export function decodeRedChannel(bytes: Uint8Array, label: string): Uint8Array {
  const img = decodeIndexedPng(bytes, label)
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  for (let at = 8; at < bytes.length; at += 12 + view.getUint32(at)) {
    if (String.fromCharCode(...bytes.subarray(at + 4, at + 8)) !== 'PLTE') continue
    return Uint8Array.from(img.data, (v) => bytes[at + 8 + v * 3]!)
  }
  throw new Error(`${label}: no palette`)
}
