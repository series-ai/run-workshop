import { describe, expect, it } from 'vitest'
import { MAP_TILES_H, MAP_TILES_W, TILE_PX, WORLD_W, type EnvTileKind, type GeneratedSector } from '../../../sim/sectorGen'
import { TERRAIN_ROWS, TERRAIN_SHEET_W, type Bit8TerrainMeta } from '../format'
import { bakeBit8Terrain, edgeColumn, groundPieces } from '../terrain'

const GRID_W = MAP_TILES_W + 1
const GRID_H = MAP_TILES_H + 1

/** Colors: primary 1..4, secondary 5..8, hazard 9..12, accent 13..16, alternate edges of secondary 20..22, cliff 30. */
const meta: Bit8TerrainMeta = {
  sheet: 'terrain-test',
  palette: Array.from({ length: 32 }, (_, i) => `#0000${i.toString(16).padStart(2, '0')}`),
  liquid: 'water',
  level: { low: 0, high: 1 },
  ramps: { primary: [1, 2, 3, 4], secondary: [5, 6, 7, 8], hazard: [9, 10, 11, 12], accent: [13, 14, 15, 16] },
}
const inkAt = (data: Uint32Array, x: number, y: number): number => (data[y * WORLD_W + x]! >>> 16) & 0xff

/** Each Wang tile fills the quarters of its corners, so masks 3, 5, 10 and 12 are straight edges. */
const inMask = (mask: number, x: number, y: number): boolean => ((mask >> ((y < 4 ? 0 : 2) + (x < 4 ? 0 : 1))) & 1) === 1

function makeSheet(alternates: readonly number[]): Uint8Array {
  const sheet = new Uint8Array(TERRAIN_SHEET_W * TERRAIN_ROWS.end * TILE_PX)
  const tile = (row: number, col: number, ink: (x: number, y: number) => number) => {
    for (let y = 0; y < TILE_PX; y++) for (let x = 0; x < TILE_PX; x++) sheet[(row * TILE_PX + y) * TERRAIN_SHEET_W + col * TILE_PX + x] = ink(x, y)
  }
  for (const [name, color] of [['primary', 2], ['secondary', 6], ['hazard', 10], ['accent', 14]] as const) {
    const row = TERRAIN_ROWS[name]
    for (let mask = 0; mask < 16; mask++) {
      tile(row, mask, (x, y) => (inMask(mask, x, y) ? color : 0))
      tile(TERRAIN_ROWS.owner + row, mask, (x, y) => (inMask(mask, x, y) ? 1 : 0))
    }
    for (let v = 0; v < 4; v++) {
      tile(row + 1, v, () => color)
      tile(TERRAIN_ROWS.owner + row + 1, v, () => 1)
    }
  }
  for (const col of alternates) {
    const mask = [3, 5, 10, 12][Math.floor((col - 4) / 3)]!
    const alt = ((col - 4) % 3) + 1
    tile(TERRAIN_ROWS.secondary + 1, col, (x, y) => (inMask(mask, x, y) ? 19 + alt : 0))
    tile(TERRAIN_ROWS.owner + TERRAIN_ROWS.secondary + 1, col, (x, y) => (inMask(mask, x, y) ? 1 : 0))
  }
  for (let col = 0; col < 4; col++) for (let r = 0; r < 3; r++) tile(TERRAIN_ROWS.cliffs + r, col, () => 30)
  return sheet
}

const sector = (kind: (vx: number, vy: number) => EnvTileKind) =>
  ({
    seed: 77,
    theme: 'forests',
    gridW: GRID_W,
    gridH: GRID_H,
    vertices: Array.from({ length: GRID_W * GRID_H }, (_, i) => kind(i % GRID_W, Math.floor(i / GRID_W))),
  }) as unknown as GeneratedSector

const ALL_EDGES = Array.from({ length: 12 }, (_, i) => i + 4)
/** Secondary ground from vertex row 10 down: tile row 9 is one long edge with mask 12. */
const field = sector((_, y) => (y >= 10 ? 'secondary' : 'primary'))
const edgeInks = (sheet: Uint8Array): Set<number> => {
  const { ground } = bakeBit8Terrain(field, sheet, meta)
  return new Set(Array.from({ length: MAP_TILES_W }, (_, tx) => inkAt(ground.data, tx * TILE_PX + 2, 9 * TILE_PX + 6)))
}

describe('alternate edges', () => {
  it('gives columns 4 to 15 to the straight masks only', () => {
    const used = [3, 5, 10, 12].flatMap((mask) => [1, 2, 3].map((alt) => edgeColumn(mask, alt)))
    expect(used).toEqual(ALL_EDGES)
    expect([1, 7, 9, 15].map((mask) => edgeColumn(mask, 1))).toEqual([null, null, null, null])
    expect(edgeColumn(3, 0)).toBeNull()
  })

  it('uses the first tile and the 3 alternates on one long edge', () => {
    expect([...edgeInks(makeSheet(ALL_EDGES))].sort((a, b) => a - b)).toEqual([6, 20, 21, 22])
  })

  it('uses the first tile only when the sheet has no alternates', () => {
    expect([...edgeInks(makeSheet([]))]).toEqual([6])
  })

  it('refuses a sheet with a part of the alternates', () => {
    expect(() => edgeInks(makeSheet(ALL_EDGES.slice(1)))).toThrow(/11 of 12 alternate edges/)
  })
})

describe('ground', () => {
  it('fills each pixel, and is the same for the same sector', () => {
    const sheet = makeSheet(ALL_EDGES)
    const a = bakeBit8Terrain(field, sheet, meta)
    expect(a.ground.data.every((v) => v >>> 24 === 0xff)).toBe(true)
    expect(a.liquid).toBeNull()
    expect(bakeBit8Terrain(field, sheet, meta).ground.data).toEqual(a.ground.data)
  })

  it('puts liquid on the shape of the hazard vertices only', () => {
    const lake = sector((x, y) => (x >= 20 && x <= 24 && y >= 20 && y <= 24 ? 'hazard' : 'primary'))
    const { liquid } = bakeBit8Terrain(lake, makeSheet([]), meta)
    expect(liquid && [liquid.x, liquid.y, liquid.w, liquid.h]).toEqual([19 * 8 + 4, 19 * 8 + 4, 40, 40])
    for (const f of liquid!.frames) expect(f.every((v) => v !== 0)).toBe(true)
  })

  it('refuses a sheet of the wrong size', () => {
    expect(() => bakeBit8Terrain(field, new Uint8Array(8), meta)).toThrow(/has 8 pixels/)
  })
})

describe('ground pieces', () => {
  it('makes a bridge from a start, two middle parts and an end', () => {
    const pieces = groundPieces({
      theme: 'forests',
      dropzone: { x: 1, y: 2 },
      extractionPad: { x: 3, y: 4 },
      monolithSpawns: [],
      ramps: [],
      bridges: [{ tx: 5, ty: 6, orientation: 'v' }],
    } as unknown as GeneratedSector)
    expect(pieces.filter((p) => p.sprite.startsWith('bridge')).map((p) => [p.clip, p.x, p.y])).toEqual([
      ['idle', 40, 48], ['middle', 40, 56], ['middle', 40, 64], ['end', 40, 72],
    ])
  })
})
