import {
  hash2iInt,
  MAP_TILES_H,
  MAP_TILES_W,
  TILE_PX,
  WORLD_H,
  WORLD_W,
  type EnvTileKind,
  type GeneratedSector,
} from '../sim/sectorGen'

/**
 * Bakes Layer-0 (Wang-16 ground), Layer-1 (Alpha cliffs & plateaus),
 * Layer-2 (ramps + bridges with 16-bit cast water shadows), and Dune II / Z-style
 * foundation pads under Dropzone, Extraction Pad, and Rift Monoliths.
 */
export function bakeSectorTerrain(
  sector: GeneratedSector,
  atlas: HTMLImageElement,
  ramps: Partial<Record<'N' | 'S' | 'E' | 'W', HTMLImageElement>>,
  bridgeH: HTMLImageElement | null,
  bridgeV: HTMLImageElement | null,
): HTMLCanvasElement {
  const canvas = document.createElement('canvas')
  canvas.width = WORLD_W
  canvas.height = WORLD_H
  const ctx = canvas.getContext('2d')!
  ctx.imageSmoothingEnabled = false

  const at = (gx: number, gy: number): EnvTileKind => sector.vertices[gy * sector.gridW + gx]!
  const drawAtlas = (col: number, row: number, tx: number, ty: number) => {
    ctx.drawImage(atlas, col * TILE_PX, row * TILE_PX, TILE_PX, TILE_PX, tx * TILE_PX, ty * TILE_PX, TILE_PX, TILE_PX)
  }

  for (let ty = 0; ty < MAP_TILES_H; ty++) {
    for (let tx = 0; tx < MAP_TILES_W; tx++) {
      const raw: readonly EnvTileKind[] = [at(tx, ty), at(tx + 1, ty), at(tx, ty + 1), at(tx + 1, ty + 1)]
      const nonCliff = raw.filter((k) => k !== 'cliff')
      const fallback: EnvTileKind = nonCliff[0] ?? 'primary'
      const nw = raw[0] === 'cliff' ? fallback : raw[0]!
      const ne = raw[1] === 'cliff' ? fallback : raw[1]!
      const sw = raw[2] === 'cliff' ? fallback : raw[2]!
      const se = raw[3] === 'cliff' ? fallback : raw[3]!

      const vr = hash2iInt(tx, ty, 313) & 15
      const v = vr < 8 ? 0 : vr < 12 ? 1 : vr < 14 ? 2 : 3
      const maskOf = (k: EnvTileKind) =>
        (nw === k ? 1 : 0) | (ne === k ? 2 : 0) | (sw === k ? 4 : 0) | (se === k ? 8 : 0)

      // Pass 1 — Layer 0: Wang-16 Ground Transitions
      const hMask = maskOf('hazard')
      if (hMask === 15) {
        drawAtlas(v, 1, tx, ty)
      } else if (hMask > 0) {
        const secCnt = [nw, ne, sw, se].filter((k) => k === 'secondary' || k === 'accent').length
        drawAtlas(hMask, secCnt > 1 ? 7 : 5, tx, ty)
      } else {
        const aMask = maskOf('accent')
        if (aMask === 15) {
          drawAtlas(8 + v, 0, tx, ty)
        } else if (aMask > 0) {
          const priCnt = [nw, ne, sw, se].filter((k) => k === 'primary').length
          drawAtlas(aMask, priCnt >= 2 ? 4 : 3, tx, ty)
        } else {
          const pMask = maskOf('primary')
          if (pMask === 15) {
            const fl = hash2iInt(tx, ty, 77) & 31
            if (fl >= 29) drawAtlas(14 + (v & 1), 1, tx, ty)
            else drawAtlas(4 + v, 0, tx, ty)
          } else if (pMask > 0) {
            drawAtlas(pMask, 2, tx, ty)
          } else {
            const cr = hash2iInt(tx, ty, 505) & 31
            if (cr >= 30) drawAtlas(11 + (v % 3), 1, tx, ty)
            else drawAtlas(v, 0, tx, ty)
          }
        }
      }

      // Pass 2 — Layer 1: Alpha-Transparent High-Ground Plateaus & Cliffs
      const cMask =
        (raw[0] === 'cliff' ? 1 : 0) |
        (raw[1] === 'cliff' ? 2 : 0) |
        (raw[2] === 'cliff' ? 4 : 0) |
        (raw[3] === 'cliff' ? 8 : 0)
      if (cMask === 15) {
        const acc = hash2iInt(tx, ty, 41) & 15
        if (acc >= 14) drawAtlas(4 + (v & 3), 1, tx, ty)
        else drawAtlas(12 + v, 0, tx, ty)
      } else if (cMask > 0) {
        drawAtlas(cMask, 6, tx, ty)
      }
    }
  }

  // Pass 3 — Aligned 4-Way Ramps & Bridges with 16-Bit Cast Water Shadows
  for (const r of sector.ramps) {
    const img = ramps[r.dir]
    if (img) ctx.drawImage(img, r.tx * TILE_PX, r.ty * TILE_PX)
  }
  for (const b of sector.bridges) {
    if (b.orientation === 'h' && bridgeH) {
      // Classic 16-bit cast drop shadow onto water directly south of bridge deck
      ctx.fillStyle = 'rgba(10, 12, 24, 0.45)'
      ctx.fillRect((b.tx + 1) * TILE_PX, b.ty * TILE_PX + 15, TILE_PX * 2, 4)
      ctx.drawImage(bridgeH, 0, 0, TILE_PX, 16, b.tx * TILE_PX, b.ty * TILE_PX, TILE_PX, 16)
      ctx.drawImage(bridgeH, TILE_PX, 0, TILE_PX, 16, (b.tx + 1) * TILE_PX, b.ty * TILE_PX, TILE_PX, 16)
      ctx.drawImage(bridgeH, TILE_PX, 0, TILE_PX, 16, (b.tx + 2) * TILE_PX, b.ty * TILE_PX, TILE_PX, 16)
      ctx.drawImage(bridgeH, TILE_PX * 2, 0, TILE_PX, 16, (b.tx + 3) * TILE_PX, b.ty * TILE_PX, TILE_PX, 16)
    } else if (b.orientation === 'v' && bridgeV) {
      ctx.drawImage(bridgeV, b.tx * TILE_PX, b.ty * TILE_PX)
    }
  }

  // Pass 4 — Dune II / Z-style Foundation Aprons under Landmarks!
  const drawConcretePad = (cx: number, cy: number, halfW: number, halfH: number, accent: string) => {
    const x0 = Math.round(cx - halfW)
    const y0 = Math.round(cy - halfH)
    const w = halfW * 2
    const h = halfH * 2
    ctx.fillStyle = 'rgba(18, 22, 32, 0.55)'
    ctx.fillRect(x0 + 2, y0 + 2, w, h)
    ctx.fillStyle = '#384052'
    ctx.fillRect(x0, y0, w, h)
    ctx.fillStyle = '#4f5a70'
    ctx.fillRect(x0 + 1, y0 + 1, w - 2, h - 2)
    ctx.fillStyle = '#2d3444'
    ctx.fillRect(x0 + 3, y0 + 3, w - 6, h - 6)
    // Corner hazard brackets
    ctx.fillStyle = accent
    ctx.fillRect(x0 + 2, y0 + 2, 5, 1)
    ctx.fillRect(x0 + 2, y0 + 2, 1, 5)
    ctx.fillRect(x0 + w - 7, y0 + 2, 5, 1)
    ctx.fillRect(x0 + w - 3, y0 + 2, 1, 5)
    ctx.fillRect(x0 + 2, y0 + h - 3, 5, 1)
    ctx.fillRect(x0 + 2, y0 + h - 7, 1, 5)
    ctx.fillRect(x0 + w - 7, y0 + h - 3, 5, 1)
    ctx.fillRect(x0 + w - 3, y0 + h - 7, 1, 5)
  }

  // West Dropzone concrete landing slab
  drawConcretePad(sector.dropzone.x, sector.dropzone.y, 20, 16, '#56c2ff')
  // Central Extraction Beacon pad
  drawConcretePad(sector.extractionPad.x, sector.extractionPad.y, 22, 18, '#ffd24c')

  // Eldritch Runestone Ritual Circles beneath all 3 Rift Monoliths
  for (const mp of sector.monolithSpawns) {
    ctx.fillStyle = 'rgba(20, 12, 34, 0.72)'
    ctx.fillRect(mp.x - 18, mp.y - 12, 36, 24)
    ctx.strokeStyle = 'rgba(180, 88, 255, 0.55)'
    ctx.lineWidth = 1
    ctx.strokeRect(mp.x - 16.5, mp.y - 10.5, 33, 21)
    ctx.fillStyle = 'rgba(45, 240, 184, 0.32)'
    ctx.fillRect(mp.x - 12, mp.y - 1, 24, 2)
    ctx.fillRect(mp.x - 1, mp.y - 8, 2, 16)
  }

  return canvas
}
