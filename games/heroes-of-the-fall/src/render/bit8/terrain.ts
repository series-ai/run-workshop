import { hash2iInt, MAP_TILES_H, MAP_TILES_W, TILE_PX, WORLD_H, WORLD_W, type EnvTileKind, type GeneratedSector } from '../../sim/sectorGen'
import { TERRAIN_ROWS, TERRAIN_SHEET_W, type Bit8TerrainMeta } from './format'

/**
 * Draw the ground of one sector in Bit8 art. All work is on palette indices, so each shadow and each
 * height step is a move on a color ramp and not an alpha layer. The function has no DOM: the browser
 * and the export script use the same code.
 *
 * The ground must agree with `sector.walkable`. Water covers only the shape of hazard vertices. A cliff
 * face fills the wall tile below a plateau and the first 4 px of the next tile.
 */
export interface TerrainPixels {
  readonly w: number
  readonly h: number
  /** Little-endian RGBA, for `ImageData`. */
  readonly data: Uint32Array
}

export interface LiquidPixels {
  readonly x: number
  readonly y: number
  readonly w: number
  readonly h: number
  readonly frames: readonly Uint32Array[]
}

export interface BakedTerrain {
  readonly ground: TerrainPixels
  readonly liquid: LiquidPixels | null
}

export const LIQUID_FRAMES = 8
const abgr = (rgb: number): number => (0xff000000 | ((rgb & 0xff) << 16) | (rgb & 0xff00) | (rgb >>> 16)) >>> 0

/** Pick a full tile: 52 % plain, then three quiet variants. */
function variantAt(tx: number, ty: number, salt: number): number {
  const r = hash2iInt(tx, ty, salt) % 100
  return r < 52 ? 0 : r < 72 ? 1 : r < 88 ? 2 : 3
}

/** Column of an alternate tile for a straight edge, or null for the first tile and for a corner. */
export function edgeColumn(mask: number, alt: number): number | null {
  return alt === 0 || (mask !== 3 && mask !== 5 && mask !== 10 && mask !== 12) ? null : 3 + (mask >> 2) * 3 + alt
}

/** True when each alternate tile of a material has pixels in its mask. Half of the set is an error. */
function hasEdges(texel: (row: number, col: number, x: number, y: number) => number, row: number): boolean {
  let full = 0
  for (let col = 4; col < 16; col++) {
    let any = false
    for (let i = 0; i < TILE_PX * TILE_PX && !any; i++) any = texel(TERRAIN_ROWS.owner + row + 1, col, i & 7, i >> 3) !== 0
    if (any) full++
  }
  if (full !== 0 && full !== 12) throw new Error(`Terrain row ${row} has ${full} of 12 alternate edges`)
  return full === 12
}

function rampShift(ramps: readonly (readonly number[])[], step: number): Uint8Array {
  const lut = Uint8Array.from({ length: 256 }, (_, i) => i)
  for (const ramp of ramps) ramp.forEach((index, k) => (lut[index] = ramp[Math.max(0, Math.min(ramp.length - 1, k + step))]!))
  return lut
}

/**
 * Pixels of a tile that are on the plateau: from each high corner up to the rim. A rim with a gap, or a
 * rim over a corner, is an error.
 */
export function topShape(mask: number, rim: (x: number, y: number) => boolean): Uint8Array {
  const shape = new Uint8Array(TILE_PX * TILE_PX)
  if (mask === 15) return shape.fill(1)
  const last = TILE_PX - 1
  const corners = [[0, 0], [last, 0], [0, last], [last, last]] as const
  const queue = corners.filter((_, bit) => (mask >> bit) & 1).map(([x, y]): readonly [number, number] => [x, y])
  for (const [x, y] of queue) if (rim(x, y)) throw new Error(`The rim of mask ${mask} covers the corner ${x},${y}`)
  for (let next = queue.pop(); next; next = queue.pop()) {
    const [x, y] = next
    if (x < 0 || y < 0 || x > last || y > last || shape[y * TILE_PX + x] || rim(x, y)) continue
    shape[y * TILE_PX + x] = 1
    queue.push([x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1])
  }
  corners.forEach(([x, y], bit) => {
    if (((mask >> bit) & 1) === 0 && shape[y * TILE_PX + x]) throw new Error(`The rim of mask ${mask} has a gap`)
  })
  return shape
}

/** Ground under each vertex that has no ground of its own (cliff, or liquid when `solid`). */
function fillKinds(sector: GeneratedSector, solid: boolean): EnvTileKind[] {
  const { gridW, gridH } = sector
  const out = [...sector.vertices]
  const known = out.map((k) => k !== 'cliff' && !(solid && k === 'hazard'))
  let queue = known.flatMap((k, i) => (k ? [i] : []))
  while (queue.length > 0) {
    const next: number[] = []
    for (const i of queue) {
      const x = i % gridW
      const y = (i / gridW) | 0
      for (const [dx, dy] of [[0, -1], [1, 0], [0, 1], [-1, 0]] as const) {
        const nx = x + dx
        const ny = y + dy
        const n = ny * gridW + nx
        if (nx < 0 || ny < 0 || nx >= gridW || ny >= gridH || known[n]) continue
        known[n] = true
        out[n] = out[i]!
        next.push(n)
      }
    }
    queue = next
  }
  return out
}

/** True when a corner of the tile at this point is liquid. A scorch mark or a stain cannot stay there. */
export function isLiquidAt({ vertices, gridW }: Pick<GeneratedSector, 'vertices' | 'gridW'>, x: number, y: number): boolean {
  const i = Math.floor(y / TILE_PX) * gridW + Math.floor(x / TILE_PX)
  return [i, i + 1, i + gridW, i + gridW + 1].some((n) => vertices[n] === 'hazard')
}

export function bakeBit8Terrain(sector: GeneratedSector, sheet: Uint8Array, meta: Bit8TerrainMeta): BakedTerrain {
  if (sheet.length !== TERRAIN_SHEET_W * TERRAIN_ROWS.end * TILE_PX) throw new Error(`Terrain sheet of ${sector.theme} has ${sheet.length} pixels`)
  const { ramps, order } = meta
  const texel = (row: number, col: number, x: number, y: number): number => sheet[(row * TILE_PX + y) * TERRAIN_SHEET_W + col * TILE_PX + x]!
  const all = [ramps.primary, ramps.secondary, ramps.accent]
  const high = Uint8Array.from({ length: 256 }, (_, i) => i)
  for (const [from, to] of meta.top) high[from] = to
  const shade = rampShift(all, -1)

  const size = WORLD_W * WORLD_H
  const idx = new Uint8Array(size)
  const wet = new Uint8Array(size)
  const { gridW } = sector
  const ground = fillKinds(sector, true)
  const salt = 313 + (sector.seed & 255)
  const maskOf = (kinds: readonly EnvTileKind[], tx: number, ty: number, kind: EnvTileKind): number => {
    const i = ty * gridW + tx
    return (kinds[i] === kind ? 1 : 0) | (kinds[i + 1] === kind ? 2 : 0) | (kinds[i + gridW] === kind ? 4 : 0) | (kinds[i + gridW + 1] === kind ? 8 : 0)
  }

  // Sheets with more than one tile for a straight edge. An older sheet has empty tiles in that place.
  const edges = new Set<number>()
  for (const row of [TERRAIN_ROWS.primary, TERRAIN_ROWS.secondary, TERRAIN_ROWS.hazard, TERRAIN_ROWS.accent]) {
    if (!hasEdges(texel, row)) continue
    edges.add(row).add(TERRAIN_ROWS.owner + row)
  }

  // 1. Ground materials, and the shape of the liquid. The highest material with a pixel wins.
  // A corner belongs to its own material and to each lower one, so no base ground shows between two of them.
  const highestFirst = [...(['secondary', 'accent', 'hazard'] as const)].sort((a, b) => order[b] - order[a])
  const levels = ground.map((kind, i) => {
    const own = sector.vertices[i] === 'hazard' ? 'hazard' : kind
    if (own === 'cliff') throw new Error(`Vertex ${i} of ${sector.theme} has no ground`)
    return order[own]
  })
  for (let ty = 0; ty < MAP_TILES_H; ty++) {
    for (let tx = 0; tx < MAP_TILES_W; tx++) {
      const v = variantAt(tx, ty, salt)
      const first = ty * gridW + tx
      const corners = [first, first + 1, first + gridW, first + gridW + 1].map((i) => levels[i]!)
      // A material shows only in a tile where a corner has it. The shapes of two materials are not fully the
      // same, so without this rule the accent shows along each shore.
      const layers = highestFirst
        .filter((kind) => corners.includes(order[kind]))
        .map((kind) => ({
          row: kind === 'hazard' ? TERRAIN_ROWS.owner + TERRAIN_ROWS.hazard : TERRAIN_ROWS[kind],
          liquid: kind === 'hazard',
          mask: corners.reduce((bits, level, bit) => (level >= order[kind] ? bits | (1 << bit) : bits), 0),
        }))
      // All layers of a tile use the same edge. If one of them has only the first edge, all use that one.
      const alt = layers.every(({ row }) => edges.has(row)) ? hash2iInt(tx, ty, salt + 19) & 3 : 0
      const draw = (row: number, mask: number, x: number, y: number): number => {
        if (mask === 15) return texel(row + 1, v, x, y)
        const col = edgeColumn(mask, alt)
        return col === null ? texel(row, mask, x, y) : texel(row + 1, col, x, y)
      }
      for (let y = 0; y < TILE_PX; y++) {
        for (let x = 0; x < TILE_PX; x++) {
          const at = (ty * TILE_PX + y) * WORLD_W + tx * TILE_PX + x
          idx[at] = texel(TERRAIN_ROWS.primary + 1, v, x, y)
          for (const { row, liquid, mask } of layers) {
            const ink = draw(row, mask, x, y)
            if (ink === 0) continue
            if (liquid) wet[at] = 1
            else idx[at] = ink
            break
          }
        }
      }
    }
  }

  // 2. Plateaus. A rim goes up to 4 px into the tile below it, so all rims come after all ground.
  const top = new Uint8Array(size)
  const shapes = Array.from({ length: 16 }, (_, mask) => topShape(mask, (x, y) => texel(TERRAIN_ROWS.rim, mask, x, y) !== 0))
  const cliffMasks = Uint8Array.from({ length: MAP_TILES_W * MAP_TILES_H }, (_, i) => maskOf(sector.vertices, i % MAP_TILES_W, (i / MAP_TILES_W) | 0, 'cliff'))
  const stamp = (row: number, h: number, tx: number, ty: number, put: (at: number, v: number) => void) => {
    const mask = cliffMasks[ty * MAP_TILES_W + tx]!
    if (mask === 0 || mask === 15) return
    for (let y = 0; y < h && ty * TILE_PX + y < WORLD_H; y++) {
      for (let x = 0; x < TILE_PX; x++) {
        const v = texel(row, mask, x, y)
        if (v !== 0) put((ty * TILE_PX + y) * WORLD_W + tx * TILE_PX + x, v)
      }
    }
  }
  const eachTile = (visit: (tx: number, ty: number) => void) => {
    for (let ty = 0; ty < MAP_TILES_H; ty++) for (let tx = 0; tx < MAP_TILES_W; tx++) visit(tx, ty)
  }
  eachTile((tx, ty) => {
    const shape = shapes[cliffMasks[ty * MAP_TILES_W + tx]!]!
    const v = variantAt(tx, ty, salt + 7)
    for (let i = 0; i < TILE_PX * TILE_PX; i++) {
      if (!shape[i]) continue
      const at = (ty * TILE_PX + (i >> 3)) * WORLD_W + tx * TILE_PX + (i & 7)
      top[at] = 1
      idx[at] = high[texel(TERRAIN_ROWS.primary + 1, v, i & 7, i >> 3)]!
    }
  })
  const shaded = new Uint8Array(size)
  eachTile((tx, ty) => stamp(TERRAIN_ROWS.rimShadow, 16, tx, ty, (at) => (shaded[at] = 1)))
  for (let i = 0; i < size; i++) if (shaded[i] && !top[i]) idx[i] = shade[shade[idx[i]!]!]!
  eachTile((tx, ty) =>
    stamp((hash2iInt(tx, ty, 617) & 1) === 0 ? TERRAIN_ROWS.rim : TERRAIN_ROWS.rimAlt, 12, tx, ty, (at, v) => {
      idx[at] = v
      wet[at] = 0
    }),
  )

  // 3. To color.
  const colors = Uint32Array.from({ length: 256 }, (_, i) => (i > 0 && i < meta.palette.length ? abgr(parseInt(meta.palette[i]!.slice(1), 16)) : 0))
  const data = new Uint32Array(size)
  for (let i = 0; i < size; i++) {
    const v = wet[i] ? ramps.hazard[1]! : idx[i]!
    data[i] = colors[v]!
    if (data[i] === 0) throw new Error(`Terrain of ${sector.theme} has an empty pixel at ${i % WORLD_W},${(i / WORLD_W) | 0}`)
  }
  return { ground: { w: WORLD_W, h: WORLD_H, data }, liquid: bakeLiquid(sector, wet, ramps.hazard.map((i) => colors[i]!), meta.liquid) }
}

/** Distance from each liquid pixel to the nearest bank, up to 255. */
function bankDistance(wet: Uint8Array): Uint8Array {
  const d = new Uint8Array(wet.length)
  const at = (x: number, y: number) => (x < 0 || y < 0 || x >= WORLD_W || y >= WORLD_H ? 255 : d[y * WORLD_W + x]!)
  for (let y = 0; y < WORLD_H; y++) {
    for (let x = 0; x < WORLD_W; x++) {
      if (wet[y * WORLD_W + x]) d[y * WORLD_W + x] = Math.min(254, at(x - 1, y), at(x, y - 1)) + 1
    }
  }
  for (let y = WORLD_H - 1; y >= 0; y--) {
    for (let x = WORLD_W - 1; x >= 0; x--) {
      const i = y * WORLD_W + x
      if (d[i]) d[i] = Math.min(d[i]!, at(x + 1, y) + 1, at(x, y + 1) + 1)
    }
  }
  return d
}

/** Loop of the liquid. Each frame moves the marks, never the bank, so the coast does not shake. */
function bakeLiquid(sector: GeneratedSector, wet: Uint8Array, ramp: readonly number[], kind: 'water' | 'lava'): LiquidPixels | null {
  let x0 = WORLD_W
  let y0 = WORLD_H
  let x1 = -1
  let y1 = -1
  for (let i = 0; i < wet.length; i++) {
    if (!wet[i]) continue
    const x = i % WORLD_W
    const y = (i / WORLD_W) | 0
    if (x < x0) x0 = x
    if (x > x1) x1 = x
    if (y < y0) y0 = y
    if (y > y1) y1 = y
  }
  if (x1 < 0) return null
  const [dark, deep, shallow, foam] = ramp as [number, number, number, number]
  const dist = bankDistance(wet)
  const w = x1 - x0 + 1
  const h = y1 - y0 + 1
  const seed = sector.seed & 1023
  const frames = Array.from({ length: LIQUID_FRAMES }, () => new Uint32Array(w * h))
  for (let y = y0; y <= y1; y++) {
    // One mark for each 12x5 cell. It moves one pixel for each two frames and then starts again.
    const row = (y / 5) | 0
    const slide = hash2iInt(row, 3, seed) & 7
    for (let x = x0; x <= x1; x++) {
      const at = y * WORLD_W + x
      if (!wet[at]) continue
      const d = dist[at]!
      const bank = (y > 0 && !wet[at - WORLD_W]) || (y > 1 && !wet[at - 2 * WORLD_W])
      const roll = hash2iInt(((x + slide) / 12) | 0, row, seed)
      const inCell = (x + slide) % 12
      const onLine = y % 5 === ((roll >> 11) & 3)
      const len = 2 + ((roll >> 8) & 3)
      const crust = kind === 'lava' && (hash2iInt((x + 3) >> 3, (y + (x >> 3)) >> 2, seed) & 31) === 0
      for (let f = 0; f < LIQUID_FRAMES; f++) {
        const from = (((roll >> 4) + (f >> 1)) & 7) + 1
        const mark = onLine && inCell >= from && inCell < from + len
        const blink = ((roll >> 13) + f) & 7
        let c: number
        if (kind === 'water') {
          if (bank) c = dark
          else if (d === 1) c = ((x + y * 3 + f) >> 2) % 3 === 0 ? shallow : foam
          else if (d <= 3) c = shallow
          else if (mark && blink < 5) c = (roll & 7) === 0 && blink < 2 ? foam : shallow
          else c = deep
        } else if (bank || d === 1) c = dark
        else if (d <= 3) c = deep
        else if (mark) c = blink < 2 ? foam : shallow
        else c = crust ? dark : deep
        frames[f]![(y - y0) * w + x - x0] = c
      }
    }
  }
  return { x: x0, y: y0, w, h, frames }
}

/** A flat piece on the ground of a sector: a pad, a ramp or one part of a bridge. */
export interface GroundPiece {
  readonly sprite: string
  readonly clip: string
  readonly x: number
  readonly y: number
}

/** Pads, ramps and bridges. A bridge has a start, middle parts and an end, each one tile long. */
export function groundPieces(sector: Pick<GeneratedSector, 'theme' | 'dropzone' | 'extractionPad' | 'monolithSpawns' | 'ramps' | 'bridges'>): readonly GroundPiece[] {
  const { theme, dropzone, extractionPad } = sector
  return [
    ...sector.ramps.map((r) => ({ sprite: `ramp:${theme}`, clip: r.dir, x: r.tx * TILE_PX, y: r.ty * TILE_PX })),
    ...sector.bridges.flatMap((b) =>
      [0, 1, 2, 3].map((i) => ({
        sprite: `bridge:${theme}:${b.orientation}`,
        clip: i === 0 ? 'idle' : i === 3 ? 'end' : 'middle',
        x: (b.tx + (b.orientation === 'h' ? i : 0)) * TILE_PX,
        y: (b.ty + (b.orientation === 'h' ? 0 : i)) * TILE_PX,
      })),
    ),
    ...sector.monolithSpawns.map((m) => ({ sprite: 'pad:ritual', clip: 'idle', x: m.x, y: m.y })),
    { sprite: 'pad:dropzone', clip: 'idle', x: dropzone.x, y: dropzone.y },
    { sprite: 'pad:extraction', clip: 'idle', x: extractionPad.x, y: extractionPad.y },
  ]
}
