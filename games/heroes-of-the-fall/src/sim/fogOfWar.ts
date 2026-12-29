/**
 * Deterministic 3-State Shared Co-Op Fog of War on 96x64 tile grid.
 *
 *   0 = Unexplored (pitch shroud)
 *   1 = Explored Memory (dimmed Bayer-dithered terrain; enemies hidden)
 *   2 = Live Visible (fully lit; enemies & structures live)
 *
 * Pure integer Bresenham LOS with high-ground (+3 tile sight bonus & see-over-low-cliffs)
 * and sight-blocker flora/cliff occlusion.
 */

import { MAP_TILES_H, MAP_TILES_W, type GeneratedSector } from './sectorGen'

export const FOG_UNEXPLORED = 0
export const FOG_EXPLORED = 1
export const FOG_VISIBLE = 2

export interface VisionEmitter {
  readonly tx: number
  readonly ty: number
  readonly radiusTiles: number
  readonly ignoresOcclusion?: boolean
}

function hasLineOfSight(
  sector: GeneratedSector,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  srcElev: number,
): boolean {
  let cx = x0
  let cy = y0
  const dx = Math.abs(x1 - x0)
  const dy = Math.abs(y1 - y0)
  const sx = x0 < x1 ? 1 : -1
  const sy = y0 < y1 ? 1 : -1
  let err = dx - dy

  while (cx !== x1 || cy !== y1) {
    const e2 = err << 1
    if (e2 > -dy) {
      err -= dy
      cx += sx
    }
    if (e2 < dx) {
      err += dx
      cy += sy
    }
    if (cx === x1 && cy === y1) return true
    const ti = cy * MAP_TILES_W + cx
    if (sector.visionBlockers[ti] && srcElev === 0) return false
    if (sector.elevation[ti]! > srcElev) return false
  }
  return true
}

/**
 * Computes a fresh 96x64 3-state Fog of War array from persisted `explored` bitmask
 * and active friendly vision emitters, returning updated `{ fog, explored }`.
 */
export function computeCoopFog(
  sector: GeneratedSector,
  prevExplored: Uint8Array,
  emitters: readonly VisionEmitter[],
): { fog: Uint8Array; explored: Uint8Array } {
  const count = MAP_TILES_W * MAP_TILES_H
  const explored = new Uint8Array(prevExplored)
  const fog = new Uint8Array(count)

  // Restore explored memory first
  for (let i = 0; i < count; i++) {
    if ((explored[i >> 3]! & (1 << (i & 7))) !== 0) {
      fog[i] = FOG_EXPLORED
    }
  }

  for (const em of emitters) {
    const stx = Math.max(0, Math.min(MAP_TILES_W - 1, em.tx))
    const sty = Math.max(0, Math.min(MAP_TILES_H - 1, em.ty))
    const srcElev = em.ignoresOcclusion ? 2 : sector.elevation[sty * MAP_TILES_W + stx] ?? 0
    const rad = em.radiusTiles + (srcElev === 1 && !em.ignoresOcclusion ? 3 : 0)
    const r2 = rad * rad
    const minX = Math.max(0, stx - rad)
    const maxX = Math.min(MAP_TILES_W - 1, stx + rad)
    const minY = Math.max(0, sty - rad)
    const maxY = Math.min(MAP_TILES_H - 1, sty + rad)

    for (let ty = minY; ty <= maxY; ty++) {
      const dy = ty - sty
      for (let tx = minX; tx <= maxX; tx++) {
        const dx = tx - stx
        if (dx * dx + dy * dy > r2) continue
        const ti = ty * MAP_TILES_W + tx
        if (fog[ti] === FOG_VISIBLE) continue
        if (em.ignoresOcclusion || hasLineOfSight(sector, stx, sty, tx, ty, srcElev)) {
          fog[ti] = FOG_VISIBLE
          explored[ti >> 3] = explored[ti >> 3]! | (1 << (ti & 7))
        }
      }
    }
  }

  return { fog, explored }
}

export function isPointVisibleInFog(fog: Uint8Array, px: number, py: number): boolean {
  const tx = Math.max(0, Math.min(MAP_TILES_W - 1, px >> 3))
  const ty = Math.max(0, Math.min(MAP_TILES_H - 1, py >> 3))
  return fog[ty * MAP_TILES_W + tx] === FOG_VISIBLE
}
