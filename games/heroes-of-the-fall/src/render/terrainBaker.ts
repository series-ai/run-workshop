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

  // Track chosen ground variants & rare flecks so identical micro-marks never clump side-by-side.
  const pickedVariant = new Uint8Array(MAP_TILES_W * MAP_TILES_H)
  const hasFleck = new Uint8Array(MAP_TILES_W * MAP_TILES_H)
  const isLandGround = new Uint8Array(MAP_TILES_W * MAP_TILES_H)

  const pickCalmVariant = (tx: number, ty: number, salt: number): number => {
    const r = hash2iInt(tx, ty, salt) & 31
    // ~56% pure calm base (v=0), ~22% soft whisper (v=1), ~12.5% quiet shade (v=2), ~9.5% quiet wisp (v=3)
    let v = r < 18 ? 0 : r < 25 ? 1 : r < 29 ? 2 : 3
    if (v > 0) {
      const idx = ty * MAP_TILES_W + tx
      const west = tx > 0 ? pickedVariant[idx - 1]! : 0
      const north = ty > 0 ? pickedVariant[idx - MAP_TILES_W]! : 0
      const nw = tx > 0 && ty > 0 ? pickedVariant[idx - MAP_TILES_W - 1]! : 0
      if (west === v || north === v || nw === v) v = 0
    }
    pickedVariant[ty * MAP_TILES_W + tx] = v
    return v
  }

  // Pass 1 — Layer 0: Wang-16 Ground Transitions
  for (let ty = 0; ty < MAP_TILES_H; ty++) {
    for (let tx = 0; tx < MAP_TILES_W; tx++) {
      const raw: readonly EnvTileKind[] = [at(tx, ty), at(tx + 1, ty), at(tx, ty + 1), at(tx + 1, ty + 1)]
      const nonCliff = raw.filter((k) => k !== 'cliff')
      const fallback: EnvTileKind = nonCliff[0] ?? 'primary'
      const nw = raw[0] === 'cliff' ? fallback : raw[0]!
      const ne = raw[1] === 'cliff' ? fallback : raw[1]!
      const sw = raw[2] === 'cliff' ? fallback : raw[2]!
      const se = raw[3] === 'cliff' ? fallback : raw[3]!

      const maskOf = (k: EnvTileKind) =>
        (nw === k ? 1 : 0) | (ne === k ? 2 : 0) | (sw === k ? 4 : 0) | (se === k ? 8 : 0)

      const hMask = maskOf('hazard')
      if (hMask === 15) {
        const vr = hash2iInt(tx, ty, 313) & 15
        const hv = vr < 8 ? 0 : vr < 12 ? 1 : vr < 14 ? 2 : 3
        drawAtlas(hv, 1, tx, ty)
      } else if (hMask > 0) {
        const secCnt = [nw, ne, sw, se].filter((k) => k === 'secondary' || k === 'accent').length
        drawAtlas(hMask, secCnt > 1 ? 7 : 5, tx, ty)
      } else {
        isLandGround[ty * MAP_TILES_W + tx] = 1
        const v = pickCalmVariant(tx, ty, 313 + (sector.seed & 255))
        const aMask = maskOf('accent')
        if (aMask === 15) {
          drawAtlas(8 + v, 0, tx, ty)
        } else if (aMask > 0) {
          const priCnt = [nw, ne, sw, se].filter((k) => k === 'primary').length
          drawAtlas(aMask, priCnt >= 2 ? 4 : 3, tx, ty)
        } else {
          const pMask = maskOf('primary')
          if (pMask === 15) {
            const idx = ty * MAP_TILES_W + tx
            const fl = hash2iInt(tx, ty, 77 + (sector.seed & 127)) & 63
            const nearFleck =
              (tx > 0 && hasFleck[idx - 1] === 1) ||
              (ty > 0 && hasFleck[idx - MAP_TILES_W] === 1) ||
              (tx > 0 && ty > 0 && hasFleck[idx - MAP_TILES_W - 1] === 1)
            if (fl === 63 && !nearFleck) {
              hasFleck[idx] = 1
              drawAtlas(14 + (hash2iInt(tx, ty, 911) & 1), 1, tx, ty)
            } else {
              drawAtlas(4 + v, 0, tx, ty)
            }
          } else if (pMask > 0) {
            drawAtlas(pMask, 2, tx, ty)
          } else {
            // Untouched dirt stays clean & natural (no random dark pothole craters stamped on open ground)
            drawAtlas(v, 0, tx, ty)
          }
        }
      }
    }
  }

  // Pass 1.5 — Subtle broad macro tonal clouding (pixel-snapped 4x4px blocks over 7-tile organic cells)
  // Gives wide grass & dirt plains natural breadth without introducing any small repetitive markers.
  const macroSeed = (sector.seed * 73 + 19) & 1023
  const sampleMacro = (px: number, py: number): number => {
    const cell = 56
    const gx = Math.floor(px / cell)
    const gy = Math.floor(py / cell)
    const fx = (px - gx * cell) / cell
    const fy = (py - gy * cell) / cell
    const sx = fx * fx * (3 - 2 * fx)
    const sy = fy * fy * (3 - 2 * fy)
    const n00 = (hash2iInt(gx, gy, macroSeed) & 255) / 255
    const n10 = (hash2iInt(gx + 1, gy, macroSeed) & 255) / 255
    const n01 = (hash2iInt(gx, gy + 1, macroSeed) & 255) / 255
    const n11 = (hash2iInt(gx + 1, gy + 1, macroSeed) & 255) / 255
    const top = n00 + (n10 - n00) * sx
    const bot = n01 + (n11 - n01) * sx
    return top + (bot - top) * sy
  }
  for (let ty = 0; ty < MAP_TILES_H; ty++) {
    for (let tx = 0; tx < MAP_TILES_W; tx++) {
      if (isLandGround[ty * MAP_TILES_W + tx] === 0) continue
      const bx0 = tx * TILE_PX
      const by0 = ty * TILE_PX
      for (let sy = 0; sy < TILE_PX; sy += 4) {
        for (let sx = 0; sx < TILE_PX; sx += 4) {
          const m = sampleMacro(bx0 + sx + 2, by0 + sy + 2)
          if (m < 0.36) {
            ctx.fillStyle = m < 0.24 ? 'rgba(10, 18, 14, 0.085)' : 'rgba(10, 18, 14, 0.045)'
            ctx.fillRect(bx0 + sx, by0 + sy, 4, 4)
          } else if (m > 0.66) {
            ctx.fillStyle = m > 0.78 ? 'rgba(255, 250, 224, 0.042)' : 'rgba(255, 250, 224, 0.022)'
            ctx.fillRect(bx0 + sx, by0 + sy, 4, 4)
          }
        }
      }
    }
  }

  // Pass 2 — Layer 1: Alpha-Transparent High-Ground Plateaus & Cliffs
  for (let ty = 0; ty < MAP_TILES_H; ty++) {
    for (let tx = 0; tx < MAP_TILES_W; tx++) {
      const raw: readonly EnvTileKind[] = [at(tx, ty), at(tx + 1, ty), at(tx, ty + 1), at(tx + 1, ty + 1)]
      const cMask =
        (raw[0] === 'cliff' ? 1 : 0) |
        (raw[1] === 'cliff' ? 2 : 0) |
        (raw[2] === 'cliff' ? 4 : 0) |
        (raw[3] === 'cliff' ? 8 : 0)
      if (cMask === 15) {
        const pr = hash2iInt(tx, ty, 617) & 31
        const pv = pr < 18 ? 0 : pr < 25 ? 1 : pr < 29 ? 2 : 3
        const acc = hash2iInt(tx, ty, 41) & 31
        if (acc === 31) drawAtlas(4 + (pv & 3), 1, tx, ty)
        else drawAtlas(12 + pv, 0, tx, ty)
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
