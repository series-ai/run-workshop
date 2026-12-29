import { describe, expect, it } from 'vitest'
import { MAP_TILES_H, MAP_TILES_W, TILE_PX, WORLD_W, type EnvTileKind, type GeneratedSector } from '../../../sim/sectorGen'
import { TERRAIN_ROWS, TERRAIN_SHEET_W, type Bit8TerrainMeta } from '../format'
import { bakeBit8Terrain, edgeColumn, groundPieces, isLiquidAt, topShape } from '../terrain'

const GRID_W = MAP_TILES_W + 1
const GRID_H = MAP_TILES_H + 1

/** Colors: primary 1..4, secondary 5..8, hazard 9..12, accent 13..16, alternate edges of secondary 20..22, plateau top 25, rim 30, other rim 31. */
const meta: Bit8TerrainMeta = {
  sheet: 'terrain-test',
  palette: Array.from({ length: 32 }, (_, i) => `#0000${i.toString(16).padStart(2, '0')}`),
  liquid: 'water',
  top: [[2, 25]],
  order: { primary: 0, secondary: 1, accent: 2, hazard: 3 },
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
  // The rim of each mask fills its low quarters, so no plateau can flow over it.
  for (let mask = 1; mask < 15; mask++) tile(TERRAIN_ROWS.rim, mask, (x, y) => (inMask(mask, x, y) ? 0 : 30))
  // A straight plateau to the north has a rim from row 1 to row 11. Its shadow goes to row 13.
  for (const [row, ink] of [[TERRAIN_ROWS.rim, 30], [TERRAIN_ROWS.rimAlt, 31]] as const) {
    tile(row, 3, (_, y) => (y >= 1 ? ink : 0))
    tile(row + 1, 3, (_, y) => (y <= 3 ? ink : 0))
    tile(row, 12, (_, y) => (y === 4 ? ink : 0))
  }
  tile(TERRAIN_ROWS.rimShadow + 1, 3, (_, y) => (y <= 5 ? 1 : 0))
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
    const again = bakeBit8Terrain(field, sheet, meta).ground.data
    expect(Buffer.compare(Buffer.from(again.buffer), Buffer.from(a.ground.data.buffer))).toBe(0)
  })

  it('puts liquid on the shape of the hazard vertices only', () => {
    const lake = sector((x, y) => (x >= 20 && x <= 24 && y >= 20 && y <= 24 ? 'hazard' : 'primary'))
    const { liquid } = bakeBit8Terrain(lake, makeSheet([]), meta)
    expect(liquid && [liquid.x, liquid.y, liquid.w, liquid.h]).toEqual([19 * 8 + 4, 19 * 8 + 4, 40, 40])
    for (const f of liquid!.frames) expect(f.every((v) => v !== 0)).toBe(true)
  })

  it('puts the accent over the road, and the liquid over both', () => {
    const bands = sector((x) => (x >= 30 ? 'hazard' : x >= 20 ? 'accent' : x >= 10 ? 'secondary' : 'primary'))
    // Each material has a full tile here, so only the sequence decides which one shows.
    const sheet = makeSheet([])
    for (const row of [TERRAIN_ROWS.secondary, TERRAIN_ROWS.accent, TERRAIN_ROWS.owner + TERRAIN_ROWS.hazard]) {
      const ink = sheet[(row + 1) * TILE_PX * TERRAIN_SHEET_W]!
      sheet.fill(ink, row * TILE_PX * TERRAIN_SHEET_W, (row + 1) * TILE_PX * TERRAIN_SHEET_W)
    }
    const { ground, liquid } = bakeBit8Terrain(bands, sheet, meta)
    // Tile 19 has road and accent corners. Tile 29 has accent and liquid corners.
    expect([5, 15, 19, 25].map((tx) => inkAt(ground.data, tx * TILE_PX, 4))).toEqual([2, 6, 14, 14])
    expect(liquid?.x).toBe(29 * TILE_PX)
  })

  it('reads the sequence from the metadata', () => {
    const roadOnTop = { ...meta, order: { ...meta.order, secondary: 2, accent: 1 } }
    const sheet = makeSheet([])
    // The road and the accent fill the full tile, so the higher one covers the other.
    for (const row of [TERRAIN_ROWS.secondary, TERRAIN_ROWS.accent]) {
      const ink = sheet[(row + 1) * TILE_PX * TERRAIN_SHEET_W]!
      sheet.fill(ink, row * TILE_PX * TERRAIN_SHEET_W, (row + 1) * TILE_PX * TERRAIN_SHEET_W)
    }
    const bands = sector((x) => (x >= 20 ? 'accent' : 'secondary'))
    const seam = (m: Bit8TerrainMeta) => inkAt(bakeBit8Terrain(bands, sheet, m).ground.data, 19 * TILE_PX, 4)
    expect([seam(meta), seam(roadOnTop)]).toEqual([14, 6])
  })

  it('shows no base ground between the road and the accent', () => {
    const bands = sector((x) => (x >= 20 ? 'accent' : 'secondary'))
    const sheet = makeSheet([])
    // An accent tile that is smaller than its corners: the road must be below it.
    for (let y = 0; y < TILE_PX; y++) sheet[(TERRAIN_ROWS.accent * TILE_PX + y) * TERRAIN_SHEET_W + 10 * TILE_PX + 4] = 0
    const { ground } = bakeBit8Terrain(bands, sheet, meta)
    expect(Array.from({ length: 8 }, (_, x) => inkAt(ground.data, 19 * TILE_PX + x, 2))).toEqual([6, 6, 6, 6, 6, 14, 14, 14])
  })

  it('shows no accent and no road in a shore tile that has none of them', () => {
    const lake = sector((x) => (x >= 20 ? 'hazard' : 'primary'))
    const sheet = makeSheet([])
    // The two materials have a larger shape than the liquid.
    for (const [row, ink] of [[TERRAIN_ROWS.secondary, 6], [TERRAIN_ROWS.accent, 14]] as const) sheet.fill(ink, row * TILE_PX * TERRAIN_SHEET_W, (row + 1) * TILE_PX * TERRAIN_SHEET_W)
    const { ground, liquid } = bakeBit8Terrain(lake, sheet, meta)
    expect(Array.from({ length: 4 }, (_, x) => inkAt(ground.data, 19 * TILE_PX + x, 2))).toEqual([2, 2, 2, 2])
    expect(liquid?.x).toBe(19 * TILE_PX + 4)
  })

  it('uses the first edge when one layer of the tile has no alternates', () => {
    // Only the road has alternates (20 to 22). In the second field, each edge tile has a road and an accent corner.
    const inks = (kind: (vx: number, vy: number) => EnvTileKind) => {
      const { ground } = bakeBit8Terrain(sector(kind), makeSheet(ALL_EDGES), meta)
      return new Set(Array.from({ length: 28 }, (_, tx) => inkAt(ground.data, tx * TILE_PX + 2, 9 * TILE_PX + 6)))
    }
    expect(inks((_, y) => (y >= 10 ? 'secondary' : 'primary')).size).toBe(4)
    expect(inks((x, y) => (y >= 10 ? (x % 2 ? 'accent' : 'secondary') : 'primary'))).toEqual(new Set([6, 14]))
  })

  it('knows the tiles that have liquid', () => {
    const lake = sector((x, y) => (x >= 20 && x <= 24 && y >= 20 && y <= 24 ? 'hazard' : 'primary'))
    expect([[18, 20], [19, 19], [22, 22], [24, 24], [25, 24]].map(([tx, ty]) => isLiquidAt(lake, tx! * 8 + 3, ty! * 8 + 3))).toEqual([false, true, true, true, false])
  })

  it('refuses a sheet of the wrong size', () => {
    expect(() => bakeBit8Terrain(field, new Uint8Array(8), meta)).toThrow(/has 8 pixels/)
  })
})

describe('plateaus', () => {
  // Cliff vertices in rows 10 to 14: tile row 9 has mask 12 and tile row 14 has mask 3.
  const mesa = sector((_, y) => (y >= 10 && y <= 14 ? 'cliff' : 'primary'))
  const { ground } = bakeBit8Terrain(mesa, makeSheet([]), meta)
  const column = (x: number, from: number, count: number) => Array.from({ length: count }, (_, i) => inkAt(ground.data, x, from + i))

  it('draws the face over the first 4 px of the tile below, and then the shadow', () => {
    const face = inkAt(ground.data, 2, 14 * 8 + 1)
    expect([30, 31]).toContain(face)
    expect(column(2, 14 * 8, 15)).toEqual([25, ...Array.from({ length: 11 }, () => face), 1, 1, 2])
  })

  it('uses the map of the theme for the top only', () => {
    expect(column(2, 9 * 8, 8).map((v) => (v >= 30 ? 'rim' : v))).toEqual([2, 2, 2, 2, 'rim', 25, 25, 25])
    expect(inkAt(ground.data, 2, 12 * 8)).toBe(25)
  })

  it('uses both faces, and the same face for the same tile', () => {
    const faces = (g: Uint32Array) => Array.from({ length: MAP_TILES_W }, (_, tx) => inkAt(g, tx * 8, 14 * 8 + 1))
    expect(new Set(faces(ground.data))).toEqual(new Set([30, 31]))
    expect(faces(bakeBit8Terrain(mesa, makeSheet([]), meta).ground.data)).toEqual(faces(ground.data))
  })

  it('refuses a rim that has a gap or that covers a high corner', () => {
    expect(() => topShape(3, (x, y) => y === 4 && x !== 6)).toThrow(/has a gap/)
    expect(() => topShape(3, (_, y) => y === 0)).toThrow(/covers the corner/)
    expect(topShape(3, (_, y) => y === 1).reduce((a, b) => a + b, 0)).toBe(8)
    expect(topShape(0, () => false).some((v) => v === 1)).toBe(false)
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
