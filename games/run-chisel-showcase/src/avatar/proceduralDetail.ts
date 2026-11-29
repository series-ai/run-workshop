import { DataTexture, LinearFilter, LinearMipmapLinearFilter, RepeatWrapping, RGBAFormat, UnsignedByteType } from 'three'

let cachedDetailTexture: DataTexture | undefined

function hash2(x: number, y: number): number {
  const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123
  return n - Math.floor(n)
}

function tileNoise(u: number, v: number, freq: number): number {
  const x = u * freq
  const y = v * freq
  const xi = Math.floor(x)
  const yi = Math.floor(y)
  const xf = x - xi
  const yf = y - yi
  const sx = xf * xf * (3 - 2 * xf)
  const sy = yf * yf * (3 - 2 * yf)
  const w = (k: number) => ((k % freq) + freq) % freq
  const a = hash2(w(xi), w(yi))
  const b = hash2(w(xi + 1), w(yi))
  const c = hash2(w(xi), w(yi + 1))
  const d = hash2(w(xi + 1), w(yi + 1))
  return (a * (1 - sx) + b * sx) * (1 - sy) + (c * (1 - sx) + d * sx) * sy
}

/**
 * Shared 256×256 tileable architectural micro-detail DataTexture (0 KB added to GLBs, ~256 KB VRAM,
 * 0 extra draw calls) packed into RGBA channels for world-space triplanar sampling in `polyMaterial.ts`:
 *   R — coursed ashlar/brick masonry block tone & mortar cavity (vertical walls)
 *   G — lapped roof tile/shingle courses & weathered streaking (sloped roofs)
 *   B — organic stone/asphalt/wood micro-grit & subtle directional grain (horizontal surfaces)
 *   A — broad weathered blotch/moss patina mask
 */
export function getSharedArchitecturalDetailTexture(): DataTexture {
  if (cachedDetailTexture) return cachedDetailTexture
  const size = 256
  const data = new Uint8Array(size * size * 4)

  const rows = 8
  const cols = 4
  const shingleRows = 10
  const shingleCols = 8

  for (let py = 0; py < size; py++) {
    const v = py / size
    for (let px = 0; px < size; px++) {
      const u = px / size

      // R: Ashlar / brick masonry courses with staggered joints + strong per-block limestone value shift.
      const row = Math.floor(v * rows)
      const rv = (v * rows) - row
      const su = (u * cols + (row % 2) * 0.5) % cols
      const col = Math.floor(su)
      const cu = su - col
      const blockTone = 0.40 + hash2(col * 13 + 3, row * 29 + 7) * 0.34
      const hJoint = Math.min(rv, 1 - rv)
      const vJoint = Math.min(cu, 1 - cu)
      const mortar = (hJoint < 0.075 || vJoint < 0.038) ? 0.10 : 1.0
      const grit = (tileNoise(u, v, 32) - 0.5) * 0.16
      const rVal = Math.max(0, Math.min(1, blockTone * mortar + grit + (mortar < 0.5 ? 0.06 : 0.0)))

      // G: Overlapping slate roof shingle courses with distinct per-tile tone & crisp lap shadow.
      const sRow = Math.floor(v * shingleRows)
      const srv = (v * shingleRows) - sRow
      const ssu = (u * shingleCols + (sRow % 2) * 0.5) % shingleCols
      const sCol = Math.floor(ssu)
      const scu = ssu - sCol
      const shingleTone = 0.36 + hash2(sCol * 19 + 5, sRow * 37 + 11) * 0.32 + srv * 0.16
      const sSeam = (srv < 0.10 || scu < 0.055) ? 0.16 : 1.0
      const gVal = Math.max(0, Math.min(1, shingleTone * sSeam + (tileNoise(u, v, 24) - 0.5) * 0.12))

      // B: Fine stone/asphalt aggregate + subtle wood-plank grain.
      const fine = tileNoise(u, v, 48)
      const grain = tileNoise(u * 4, v, 12)
      const bVal = Math.max(0, Math.min(1, 0.50 + (fine - 0.5) * 0.34 + (grain - 0.5) * 0.22))

      // A: Broad weathering blotches (moss/grime variation).
      const broad = tileNoise(u, v, 6) * 0.65 + tileNoise(u, v, 14) * 0.35
      const aVal = Math.max(0, Math.min(1, broad))

      const idx = (py * size + px) * 4
      data[idx] = Math.round(rVal * 255)
      data[idx + 1] = Math.round(gVal * 255)
      data[idx + 2] = Math.round(bVal * 255)
      data[idx + 3] = Math.round(aVal * 255)
    }
  }

  const texture = new DataTexture(data, size, size, RGBAFormat, UnsignedByteType)
  texture.wrapS = RepeatWrapping
  texture.wrapT = RepeatWrapping
  texture.magFilter = LinearFilter
  texture.minFilter = LinearMipmapLinearFilter
  texture.generateMipmaps = true
  texture.needsUpdate = true
  cachedDetailTexture = texture
  return texture
}
