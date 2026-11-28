import { describe, expect, it } from 'vitest'
import type { EnvObjectEntry } from './catalog'
import { generateWfcBattleMap, isWalkableGround, MAP_PRESETS, MAP_TILES_H, MAP_TILES_W, TILE_PX } from './terrainGen'

const MOCK_OBJECTS: EnvObjectEntry[] = [
  { id: 'mineral-blue', name: 'Mineral', category: 'resource', biome: 'any', stateMode: 'depletion', blocksMovement: true, blocksVision: false, cellW: 16, cellH: 14, frames: 4, sheet: 'environment/objects/obj-mineral-blue.png' },
  { id: 'mineral-gold', name: 'Gold', category: 'resource', biome: 'any', stateMode: 'depletion', blocksMovement: true, blocksVision: false, cellW: 16, cellH: 14, frames: 4, sheet: 'environment/objects/obj-mineral-gold.png' },
  { id: 'gas-geyser', name: 'Gas', category: 'resource', biome: 'any', stateMode: 'animated', blocksMovement: true, blocksVision: false, cellW: 16, cellH: 14, frames: 3, sheet: 'environment/objects/obj-gas-geyser.png' },
  { id: 'magma-vent', name: 'Magma', category: 'resource', biome: 'volcanic', stateMode: 'animated', blocksMovement: true, blocksVision: false, cellW: 16, cellH: 13, frames: 3, sheet: 'environment/objects/obj-magma-vent.png' },
  { id: 'neutral-watchtower', name: 'Tower', category: 'objective', biome: 'any', stateMode: 'animated', blocksMovement: true, blocksVision: false, cellW: 16, cellH: 15, frames: 3, sheet: 'environment/objects/obj-neutral-watchtower.png' },
  { id: 'tree-pine', name: 'Pine', category: 'flora', biome: 'temperate', stateMode: 'static', blocksMovement: true, blocksVision: true, cellW: 13, cellH: 16, frames: 1, sheet: 'environment/objects/obj-tree-pine.png' },
  { id: 'brush-reeds', name: 'Reeds', category: 'flora', biome: 'temperate', stateMode: 'static', blocksMovement: false, blocksVision: true, cellW: 15, cellH: 11, frames: 1, sheet: 'environment/objects/obj-brush-reeds.png' },
  { id: 'rock-mossy', name: 'Mossy Rock', category: 'flora', biome: 'temperate', stateMode: 'static', blocksMovement: true, blocksVision: false, cellW: 14, cellH: 11, frames: 1, sheet: 'environment/objects/obj-rock-mossy.png' },
  { id: 'wreck-tank', name: 'Wreck Tank', category: 'wreckage', biome: 'any', stateMode: 'static', blocksMovement: true, blocksVision: false, cellW: 18, cellH: 13, frames: 1, sheet: 'environment/objects/obj-wreck-tank.png' },
  { id: 'obstacle-rocks', name: 'Rocks', category: 'obstacle', biome: 'temperate', stateMode: 'damage', blocksMovement: true, blocksVision: false, cellW: 24, cellH: 13, frames: 3, sheet: 'environment/objects/obj-obstacle-rocks.png' },
]

describe('Cohesive WFC + Dual-Grid Wang-16 terrain generator', () => {
  it('generates deterministic, low-patch multi-elevation battlefields across all 4 presets', () => {
    for (const preset of MAP_PRESETS) {
      for (const seed of [7, 19, 42]) {
        const m1 = generateWfcBattleMap('temperate', preset.id, seed, MOCK_OBJECTS)
        const m2 = generateWfcBattleMap('temperate', preset.id, seed, MOCK_OBJECTS)
        expect(m1.usedFallback).toBe(false)
        expect(m1.vertices).toEqual(m2.vertices)
        expect(m1.gridW).toBe(MAP_TILES_W + 1)
        expect(m1.gridH).toBe(MAP_TILES_H + 1)
        expect(m1.ramps.length).toBeGreaterThanOrEqual(1)
        expect(m1.props.length).toBeGreaterThanOrEqual(8)

        // Cohesive region bounds — no confetti fragmentation!
        expect(m1.patchStats.creepRegions).toBeLessThanOrEqual(1)
        expect(m1.patchStats.waterRegions).toBeLessThanOrEqual(preset.id === 'shattered-basins' ? 3 : 2)
        expect(m1.patchStats.plateauRegions).toBeLessThanOrEqual(4)

        // All 3 faction base centers must be walkable
        for (const b of m1.bases) {
          expect(isWalkableGround(m1, b.x, b.y)).toBe(true)
        }
      }
    }
  })

  it('enforces strict WFC terrain & sector rules for every placed biome element', () => {
    const m = generateWfcBattleMap('temperate', 'wfc-frontier', 7, MOCK_OBJECTS)
    const vAt = (gx: number, gy: number) => m.vertices[gy * m.gridW + gx]!

    for (const p of m.props) {
      const tx = Math.floor(p.x / TILE_PX)
      const ty = Math.floor(p.y / TILE_PX)
      // Every prop sits strictly on walkable ground, never inside water or cliff walls
      expect(isWalkableGround(m, p.x, p.y)).toBe(true)
      const corners = [vAt(tx, ty), vAt(tx + 1, ty), vAt(tx, ty + 1), vAt(tx + 1, ty + 1)]
      expect(corners.every((k) => k !== 'hazard')).toBe(true)
      const cliffCnt = corners.filter((k) => k === 'cliff').length
      expect(cliffCnt === 0 || cliffCnt === 4).toBe(true)

      if (p.zone === 'grove') {
        expect(p.sector).toBe('GRASS')
        expect(corners.every((k) => k === 'primary')).toBe(true)
      } else if (p.zone === 'plateau') {
        expect(p.sector).toBe('PLATEAU')
        expect(cliffCnt).toBe(4)
      } else if (p.zone === 'creep') {
        expect(p.sector).toBe('CREEP')
        expect(corners.every((k) => k === 'accent')).toBe(true)
      } else if (p.zone === 'shoreline') {
        expect(cliffCnt).toBe(0)
      }
    }
  })

  it('produces varied maps across different seeds', () => {
    const a = generateWfcBattleMap('volcanic', 'wfc-frontier', 1, MOCK_OBJECTS)
    const b = generateWfcBattleMap('volcanic', 'wfc-frontier', 9, MOCK_OBJECTS)
    expect(a.sectors).not.toEqual(b.sectors)
  })
})
