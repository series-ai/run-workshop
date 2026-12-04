/**
 * Deterministic 96x64 (768x512 world px) Cohesive Macro-WFC + Dual-Grid Wang-16
 * Sector Generator for Heroes of the Fall.
 *
 * Pure integer arithmetic (zero floats / Math.sin / Math.cos / Math.random) so
 * every peer in a SyncPlay co-op room derives the exact same terrain from `f(seed)`
 * without serializing terrain geometry over the wire.
 */

import type { EnvObjectEntry, PlanetThemeId } from '../catalog'

export const TILE_PX = 8
export const MAP_TILES_W = 96
export const MAP_TILES_H = 64
export const WORLD_W = MAP_TILES_W * TILE_PX // 768
export const WORLD_H = MAP_TILES_H * TILE_PX // 512
export const SECTOR_W = 24
export const SECTOR_H = 16

export type EnvTileKind = 'primary' | 'secondary' | 'hazard' | 'accent' | 'cliff'
export type WfcSectorKind =
  | 'GRASS'
  | 'ROAD'
  | 'PLATEAU'
  | 'WATER'
  | 'CREEP'
  | 'BRIDGE_H'
  | 'RAMP_S'
  | 'RAMP_W'

export type PropZone = 'shoreline' | 'grove' | 'plateau' | 'creep' | 'road-flank'

export interface RampPlacement {
  readonly dir: 'S' | 'N' | 'E' | 'W'
  readonly tx: number
  readonly ty: number
}

export interface BridgePlacement {
  readonly orientation: 'h' | 'v'
  readonly tx: number
  readonly ty: number
}

export interface SectorPropPlacement {
  readonly id: string
  readonly sheet: string
  readonly stateMode: string
  readonly cellW: number
  readonly cellH: number
  readonly frames: number
  readonly x: number
  readonly y: number
  readonly blocksVision: boolean
  readonly blocksMovement: boolean
  readonly sector: WfcSectorKind
  readonly zone: PropZone
}

export interface SectorPoint {
  readonly tx: number
  readonly ty: number
  readonly x: number
  readonly y: number
}

export interface SectorLandmark {
  readonly id: string
  readonly kind: 'monolith' | 'watchtower' | 'medpad' | 'extract' | 'dropzone' | 'resource' | 'seaf' | 'refinery'
  readonly tx: number
  readonly ty: number
  readonly x: number
  readonly y: number
}

export interface StoryMarker {
  readonly kind: 'fallen-trooper' | 'wreck-scorch' | 'ichor-trail' | 'seaf-signpost' | 'crystal-flecks'
  readonly x: number
  readonly y: number
  /** Optional 8-way hint direction pointing toward the telegraphed POI/base */
  readonly dir8?: number
}

export interface GeneratedSector {
  readonly seed: number
  readonly theme: PlanetThemeId
  readonly usedFallback: boolean
  readonly allConnected: boolean
  readonly sectorW: number
  readonly sectorH: number
  readonly sectors: readonly WfcSectorKind[]
  readonly gridW: number // 97
  readonly gridH: number // 65
  readonly vertices: readonly EnvTileKind[]
  readonly ramps: readonly RampPlacement[]
  readonly bridges: readonly BridgePlacement[]
  readonly hazardTiles: ReadonlyArray<{ readonly tx: number; readonly ty: number; readonly variant: number }>
  readonly walkable: readonly boolean[] // 96 * 64
  readonly elevation: readonly number[] // 0 = low ground, 1 = plateau
  readonly visionBlockers: readonly boolean[] // cliff walls + sight-blocker flora
  readonly dropzone: SectorPoint
  readonly extractionPad: SectorPoint
  readonly refineryPad: SectorLandmark
  readonly seafBattery: SectorLandmark
  readonly resourceNodes: readonly SectorLandmark[]
  readonly monolithSpawns: readonly SectorPoint[]
  readonly watchtowers: readonly SectorLandmark[]
  readonly medpads: readonly SectorLandmark[]
  readonly props: readonly SectorPropPlacement[]
  /** Environmental storytelling breadcrumbs telegraphing kill-boxes, POIs & resource veins */
  readonly storyMarkers: readonly StoryMarker[]
  /** Deterministic walkable midfield patrol circuits for wandering Eldritch patrols */
  readonly patrolRoutes: readonly (readonly SectorPoint[])[]
  readonly patchStats: {
    readonly waterRegions: number
    readonly plateauRegions: number
    readonly creepRegions: number
  }
}

/** Pure 32-bit deterministic hash returning [0, 65535]. */
export function hash2iInt(x: number, y: number, seed = 0): number {
  let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 1442695041)) | 0
  h = Math.imul(h ^ (h >>> 13), 1274126177) | 0
  return ((h ^ (h >>> 16)) >>> 0) & 0xffff
}

function makePrng(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0)
  }
}

/** Integer-only smooth bilinear noise in [-1024, +1024] with period 8 tiles. */
function smoothNoiseInt(gx: number, gy: number, seed: number): number {
  const x0 = gx >> 3
  const y0 = gy >> 3
  const fx = gx & 7
  const fy = gy & 7
  // Smoothstep lookup for 0..7 in 0..256
  const SMOOTH = [0, 11, 40, 86, 142, 198, 239, 256] as const
  const ux = SMOOTH[fx]!
  const uy = SMOOTH[fy]!
  const a = (hash2iInt(x0, y0, seed) >> 5) - 1024
  const b = (hash2iInt(x0 + 1, y0, seed) >> 5) - 1024
  const c = (hash2iInt(x0, y0 + 1, seed) >> 5) - 1024
  const d = (hash2iInt(x0 + 1, y0 + 1, seed) >> 5) - 1024
  const top = a + (((b - a) * ux) >> 8)
  const bot = c + (((d - c) * ux) >> 8)
  return top + (((bot - top) * uy) >> 8)
}

const ALL_SECTORS: readonly WfcSectorKind[] = [
  'GRASS',
  'ROAD',
  'PLATEAU',
  'WATER',
  'CREEP',
  'BRIDGE_H',
  'RAMP_S',
  'RAMP_W',
]

type CardinalDir = 'N' | 'S' | 'E' | 'W'
const OPPOSITE: Record<CardinalDir, CardinalDir> = { N: 'S', S: 'N', E: 'W', W: 'E' }
const CARDINALS: ReadonlyArray<readonly [number, number, CardinalDir]> = [
  [0, -1, 'N'],
  [0, 1, 'S'],
  [1, 0, 'E'],
  [-1, 0, 'W'],
]
const DIAGONALS: ReadonlyArray<readonly [number, number]> = [
  [-1, -1],
  [1, -1],
  [-1, 1],
  [1, 1],
]

const ALLOWED_NEIGHBORS: Record<WfcSectorKind, Record<CardinalDir, readonly WfcSectorKind[]>> = {
  GRASS: {
    N: ['GRASS', 'ROAD', 'PLATEAU', 'WATER', 'CREEP', 'RAMP_S', 'RAMP_W'],
    S: ['GRASS', 'ROAD', 'PLATEAU', 'WATER', 'CREEP', 'RAMP_W'],
    E: ['GRASS', 'ROAD', 'PLATEAU', 'WATER', 'CREEP', 'BRIDGE_H', 'RAMP_W', 'RAMP_S'],
    W: ['GRASS', 'ROAD', 'PLATEAU', 'WATER', 'CREEP', 'BRIDGE_H', 'RAMP_S'],
  },
  ROAD: {
    N: ['GRASS', 'ROAD', 'PLATEAU', 'WATER', 'CREEP', 'RAMP_S', 'RAMP_W'],
    S: ['GRASS', 'ROAD', 'PLATEAU', 'WATER', 'CREEP', 'RAMP_W'],
    E: ['GRASS', 'ROAD', 'PLATEAU', 'WATER', 'CREEP', 'BRIDGE_H', 'RAMP_W', 'RAMP_S'],
    W: ['GRASS', 'ROAD', 'PLATEAU', 'WATER', 'CREEP', 'BRIDGE_H', 'RAMP_S'],
  },
  PLATEAU: {
    N: ['PLATEAU', 'GRASS', 'ROAD', 'CREEP', 'RAMP_W'],
    S: ['PLATEAU', 'GRASS', 'ROAD', 'CREEP', 'RAMP_S', 'RAMP_W'],
    E: ['PLATEAU', 'GRASS', 'ROAD', 'CREEP', 'RAMP_S'],
    W: ['PLATEAU', 'GRASS', 'ROAD', 'CREEP', 'RAMP_W', 'RAMP_S'],
  },
  WATER: {
    N: ['WATER', 'GRASS', 'ROAD', 'CREEP', 'BRIDGE_H'],
    S: ['WATER', 'GRASS', 'ROAD', 'CREEP', 'BRIDGE_H'],
    E: ['WATER', 'GRASS', 'ROAD', 'CREEP'],
    W: ['WATER', 'GRASS', 'ROAD', 'CREEP'],
  },
  CREEP: {
    N: ['CREEP', 'GRASS', 'ROAD', 'PLATEAU', 'WATER', 'RAMP_S', 'RAMP_W'],
    S: ['CREEP', 'GRASS', 'ROAD', 'PLATEAU', 'WATER', 'RAMP_W'],
    E: ['CREEP', 'GRASS', 'ROAD', 'PLATEAU', 'WATER', 'BRIDGE_H', 'RAMP_S'],
    W: ['CREEP', 'GRASS', 'ROAD', 'PLATEAU', 'WATER', 'BRIDGE_H', 'RAMP_S'],
  },
  BRIDGE_H: {
    N: ['WATER'],
    S: ['WATER'],
    E: ['ROAD', 'GRASS', 'CREEP'],
    W: ['ROAD', 'GRASS', 'CREEP'],
  },
  RAMP_S: {
    N: ['PLATEAU'],
    S: ['ROAD', 'GRASS', 'CREEP'],
    E: ['GRASS', 'ROAD', 'PLATEAU', 'CREEP'],
    W: ['GRASS', 'ROAD', 'PLATEAU', 'CREEP'],
  },
  RAMP_W: {
    N: ['GRASS', 'ROAD', 'PLATEAU', 'CREEP'],
    S: ['GRASS', 'ROAD', 'PLATEAU', 'CREEP'],
    E: ['PLATEAU'],
    W: ['ROAD', 'GRASS'],
  },
}

function getComponents(
  sectors: readonly WfcSectorKind[],
  target: WfcSectorKind,
  also?: WfcSectorKind,
): Array<Array<[number, number]>> {
  const seen = new Uint8Array(SECTOR_W * SECTOR_H)
  const out: Array<Array<[number, number]>> = []
  const match = (k: WfcSectorKind) => k === target || (also !== undefined && k === also)
  for (let y = 0; y < SECTOR_H; y++) {
    for (let x = 0; x < SECTOR_W; x++) {
      const i = y * SECTOR_W + x
      if (seen[i] || !match(sectors[i]!)) continue
      const comp: Array<[number, number]> = []
      const q: Array<[number, number]> = [[x, y]]
      seen[i] = 1
      while (q.length > 0) {
        const [cx, cy] = q.pop()!
        comp.push([cx, cy])
        for (const [dx, dy] of CARDINALS) {
          const nx = cx + dx
          const ny = cy + dy
          if (nx < 0 || nx >= SECTOR_W || ny < 0 || ny >= SECTOR_H) continue
          const ni = ny * SECTOR_W + nx
          if (!seen[ni] && match(sectors[ni]!)) {
            seen[ni] = 1
            q.push([nx, ny])
          }
        }
      }
      out.push(comp)
    }
  }
  return out
}

function solveSectorWfc(seed: number): { sectors: WfcSectorKind[]; usedFallback: boolean } {
  const riverCol = 8 + (Math.abs(seed) % 3) // 8, 9, or 10

  for (let attempt = 0; attempt < 20; attempt++) {
    const rand = makePrng(seed * 7919 + attempt * 104729 + 31)
    const domains: Set<WfcSectorKind>[] = Array.from({ length: SECTOR_W * SECTOR_H }, () => new Set(ALL_SECTORS))
    const idx = (x: number, y: number) => y * SECTOR_W + x

    const propagate = (queue: Array<[number, number]>): boolean => {
      while (queue.length > 0) {
        const [cx, cy] = queue.pop()!
        const srcDom = domains[idx(cx, cy)]!
        for (const [dx, dy, dir] of CARDINALS) {
          const nx = cx + dx
          const ny = cy + dy
          if (nx < 0 || nx >= SECTOR_W || ny < 0 || ny >= SECTOR_H) continue
          const dstDom = domains[idx(nx, ny)]!
          const opp = OPPOSITE[dir]
          let removed = false
          for (const cand of [...dstDom]) {
            let ok = false
            for (const src of srcDom) {
              if (ALLOWED_NEIGHBORS[src][dir].includes(cand) && ALLOWED_NEIGHBORS[cand][opp].includes(src)) {
                ok = true
                break
              }
            }
            if (!ok) {
              dstDom.delete(cand)
              removed = true
            }
          }
          if (dstDom.size === 0) return false
          if (removed) queue.push([nx, ny])
        }
      }
      return true
    }

    const force = (x: number, y: number, allowed: readonly WfcSectorKind[]): boolean => {
      if (x < 0 || x >= SECTOR_W || y < 0 || y >= SECTOR_H) return true
      const dom = domains[idx(x, y)]!
      let changed = false
      for (const k of [...dom]) {
        if (!allowed.includes(k)) {
          dom.delete(k)
          changed = true
        }
      }
      if (dom.size === 0) return false
      return changed ? propagate([[x, y]]) : true
    }

    let ok = true
    // 1. West Dropzone clearing (ROAD + GRASS)
    for (let y = 6; y <= 9; y++) {
      for (let x = 1; x <= 4; x++) {
        ok = ok && force(x, y, x <= 3 && y >= 7 && y <= 8 ? ['ROAD'] : ['ROAD', 'GRASS'])
      }
    }
    // 2. Central-West River with 3 clean horizontal bridges
    const b1 = 3
    const b2 = 8
    const b3 = 12
    for (let y = 0; y < SECTOR_H; y++) {
      if (y === b1 || y === b2 || y === b3) {
        ok = ok && force(riverCol, y, ['BRIDGE_H'])
        ok = ok && force(riverCol - 1, y, ['ROAD']) && force(riverCol + 1, y, ['ROAD'])
      } else {
        ok = ok && force(riverCol, y, ['WATER'])
      }
    }
    // 3. Central Extraction Plateau (sx=13..15, sy=6..8) with South & West ramps
    ok =
      ok &&
      force(14, 6, ['PLATEAU']) &&
      force(15, 6, ['PLATEAU']) &&
      force(14, 7, ['PLATEAU']) &&
      force(15, 7, ['PLATEAU']) &&
      force(14, 8, ['RAMP_S']) &&
      force(13, 7, ['RAMP_W'])

    // 4. Monolith #1: North-East Eldritch Plateau (sx=18..21, sy=1..3) with South ramp
    ok =
      ok &&
      force(19, 1, ['PLATEAU']) &&
      force(20, 1, ['PLATEAU']) &&
      force(21, 1, ['PLATEAU']) &&
      force(19, 2, ['PLATEAU']) &&
      force(20, 2, ['PLATEAU']) &&
      force(21, 2, ['PLATEAU']) &&
      force(19, 3, ['RAMP_S'])

    // 5. Monolith #2: South-East Blighted Hollow (CREEP)
    for (let y = 11; y <= 14; y++) {
      for (let x = 18; x <= 21; x++) {
        ok = ok && force(x, y, ['CREEP'])
      }
    }

    // 6. Monolith #3: Far-East Rift Citadel (CREEP + flank road)
    ok =
      ok &&
      force(20, 7, ['CREEP']) &&
      force(21, 7, ['CREEP']) &&
      force(20, 8, ['CREEP']) &&
      force(21, 8, ['CREEP']) &&
      force(19, 7, ['ROAD', 'CREEP']) &&
      force(19, 8, ['ROAD', 'CREEP'])

    // 7. North-West Tactical Plateau (sx=3..5, sy=1..2) with South ramp
    ok =
      ok &&
      force(3, 1, ['PLATEAU']) &&
      force(4, 1, ['PLATEAU']) &&
      force(5, 1, ['PLATEAU']) &&
      force(4, 2, ['RAMP_S'])

    if (!ok) continue

    const contextualWeight = (cx: number, cy: number, k: WfcSectorKind): number => {
      let sameCard = 0
      let sameDiag = 0
      let adjWater = 0
      let adjPlateau = 0
      let adjCreep = 0

      for (const [dx, dy] of CARDINALS) {
        const nx = cx + dx
        const ny = cy + dy
        if (nx < 0 || nx >= SECTOR_W || ny < 0 || ny >= SECTOR_H) continue
        const nd = domains[idx(nx, ny)]!
        if (nd.size === 1) {
          const nk = [...nd][0]!
          if (nk === k) sameCard++
          if (nk === 'WATER' || nk === 'BRIDGE_H') adjWater++
          if (nk === 'PLATEAU') adjPlateau++
          if (nk === 'CREEP') adjCreep++
        }
      }
      for (const [dx, dy] of DIAGONALS) {
        const nx = cx + dx
        const ny = cy + dy
        if (nx < 0 || nx >= SECTOR_W || ny < 0 || ny >= SECTOR_H) continue
        const nd = domains[idx(nx, ny)]!
        if (nd.size === 1 && [...nd][0]! === k) sameDiag++
      }

      if (k === 'GRASS') return 420 * (10 + sameCard * 28 + sameDiag * 10)
      if (k === 'ROAD') {
        const laneBonus = cy === 3 || cy === 8 || cy === 12 ? 22 : 10
        return (18 * laneBonus) * (10 + sameCard * 25)
      }
      if (k === 'WATER') {
        if (Math.abs(cx - riverCol) > 1) return 3
        return adjWater > 0 ? 110 * (10 + sameCard * 42 + sameDiag * 14) : 5
      }
      if (k === 'PLATEAU') {
        if (adjPlateau > 0) return 140 * (10 + sameCard * 46 + sameDiag * 16)
        return cy <= 1 || cy >= SECTOR_H - 2 ? 28 : 4
      }
      if (k === 'CREEP') {
        if (cx < 15) return 1
        return adjCreep > 0 ? 150 * (10 + sameCard * 48 + sameDiag * 18) : 12
      }
      return 6 // BRIDGE_H / RAMP_S / RAMP_W
    }

    let contradiction = false
    while (true) {
      let bestIdx = -1
      let bestScore = 0x7fffffff
      for (let i = 0; i < domains.length; i++) {
        const size = domains[i]!.size
        if (size <= 1) continue
        const cx = i % SECTOR_W
        const cy = (i / SECTOR_W) | 0
        let collapsedN = 0
        for (const [dx, dy] of CARDINALS) {
          const nx = cx + dx
          const ny = cy + dy
          if (nx >= 0 && nx < SECTOR_W && ny >= 0 && ny < SECTOR_H && domains[idx(nx, ny)]!.size === 1) {
            collapsedN++
          }
        }
        const score = size * 1000 - collapsedN * 240 + (rand() & 63)
        if (score < bestScore) {
          bestScore = score
          bestIdx = i
        }
      }
      if (bestIdx === -1) break

      const cx = bestIdx % SECTOR_W
      const cy = (bestIdx / SECTOR_W) | 0
      const dom = [...domains[bestIdx]!]
      const weights = dom.map((k) => contextualWeight(cx, cy, k))
      let total = 0
      for (const w of weights) total += w
      let pick = total > 0 ? rand() % total : 0
      let chosen = dom[0]!
      for (let j = 0; j < dom.length; j++) {
        pick -= weights[j]!
        if (pick < 0) {
          chosen = dom[j]!
          break
        }
      }
      if (!force(cx, cy, [chosen])) {
        contradiction = true
        break
      }
    }

    if (!contradiction) {
      const sectors = domains.map((d) => [...d][0] ?? 'GRASS')
      // Prune stray disconnected speckles
      const isLegal = (x: number, y: number, cand: WfcSectorKind) =>
        CARDINALS.every(([dx, dy, dir]) => {
          const nx = x + dx
          const ny = y + dy
          if (nx < 0 || nx >= SECTOR_W || ny < 0 || ny >= SECTOR_H) return true
          const nb = sectors[idx(nx, ny)]!
          return ALLOWED_NEIGHBORS[cand][dir].includes(nb) && ALLOWED_NEIGHBORS[nb][OPPOSITE[dir]].includes(cand)
        })

      for (const comp of getComponents(sectors, 'WATER', 'BRIDGE_H')) {
        if (comp.length <= 2 && !comp.some(([x, y]) => sectors[idx(x, y)] === 'BRIDGE_H')) {
          for (const [x, y] of comp) if (isLegal(x, y, 'GRASS')) sectors[idx(x, y)] = 'GRASS'
        }
      }
      for (const comp of getComponents(sectors, 'PLATEAU')) {
        const hasRamp = comp.some(([x, y]) =>
          CARDINALS.some(([dx, dy]) => {
            const nx = x + dx
            const ny = y + dy
            if (nx < 0 || nx >= SECTOR_W || ny < 0 || ny >= SECTOR_H) return false
            const k = sectors[idx(nx, ny)]!
            return k === 'RAMP_S' || k === 'RAMP_W'
          }),
        )
        if (!hasRamp && comp.length <= 2) {
          for (const [x, y] of comp) if (isLegal(x, y, 'GRASS')) sectors[idx(x, y)] = 'GRASS'
        }
      }
      for (const comp of getComponents(sectors, 'CREEP')) {
        if (comp.length <= 2 && comp.every(([x]) => x < 17)) {
          for (const [x, y] of comp) if (isLegal(x, y, 'GRASS')) sectors[idx(x, y)] = 'GRASS'
        }
      }
      return { sectors, usedFallback: false }
    }
  }

  // Deterministic safe fallback
  return {
    usedFallback: true,
    sectors: Array.from({ length: SECTOR_W * SECTOR_H }, (_, i) => {
      const x = i % SECTOR_W
      const y = (i / SECTOR_W) | 0
      if (x === 9) return y === 3 || y === 8 || y === 12 ? 'BRIDGE_H' : 'WATER'
      if (x >= 19 && x <= 21 && y >= 1 && y <= 2) return 'PLATEAU'
      if (x === 19 && y === 3) return 'RAMP_S'
      if (x >= 18 && y >= 6) return 'CREEP'
      if (y === 8) return 'ROAD'
      return 'GRASS'
    }),
  }
}

const BIOME_ECOLOGY: Record<
  PlanetThemeId,
  {
    readonly shoreline: readonly string[]
    readonly grove: readonly string[]
    readonly plateau: readonly string[]
    readonly creep: readonly string[]
    readonly roadFlank: readonly string[]
  }
> = {
  temperate: {
    shoreline: ['brush-reeds', 'river-boulders'],
    grove: ['tree-pine', 'tree-oak', 'stump-mossy', 'fern-cluster', 'fallen-log'],
    plateau: ['rock-mossy', 'ruin-wall-moss', 'tree-pine'],
    creep: ['fallen-log', 'stump-mossy', 'rock-mossy'],
    roadFlank: ['wreck-tank', 'wreck-droppod', 'prop-crates'],
  },
  tundra: {
    shoreline: ['ice-crystal-cluster', 'ice-spire'],
    grove: ['tree-frost-pine', 'snow-drift', 'frozen-stump', 'rock-frozen'],
    plateau: ['tundra-cairn', 'ice-spire', 'ice-crystal-cluster', 'rock-frozen'],
    creep: ['rock-frozen', 'frozen-stump', 'snow-drift'],
    roadFlank: ['wreck-droppod', 'wreck-tank', 'prop-crates'],
  },
  volcanic: {
    shoreline: ['sulfur-chimney', 'lava-pool-crack', 'obsidian-spire'],
    grove: ['tree-charred', 'ash-crater', 'scorched-ribs', 'basalt-columns'],
    plateau: ['basalt-columns', 'basalt-arch', 'obsidian-spire'],
    creep: ['ash-crater', 'lava-pool-crack', 'scorched-ribs'],
    roadFlank: ['wreck-tank', 'wreck-droppod', 'prop-crates'],
  },
  desert: {
    shoreline: ['tree-palm', 'dune-scrub'],
    grove: ['desert-cactus', 'dune-scrub', 'fossil-leviathan', 'buried-statue'],
    plateau: ['mesa-spire', 'ruin-obelisk', 'sun-brazier', 'ruin-arch'],
    creep: ['fossil-leviathan', 'buried-statue', 'dune-scrub'],
    roadFlank: ['wreck-droppod', 'prop-crates', 'wreck-tank'],
  },
}

function bfsReachable(walkable: readonly boolean[], startTx: number, startTy: number): Uint8Array {
  const vis = new Uint8Array(MAP_TILES_W * MAP_TILES_H)
  const sIdx = startTy * MAP_TILES_W + startTx
  if (!walkable[sIdx]) return vis
  const q: number[] = [sIdx]
  vis[sIdx] = 1
  for (let head = 0; head < q.length; head++) {
    const cur = q[head]!
    const cx = cur % MAP_TILES_W
    const cy = (cur / MAP_TILES_W) | 0
    for (const [dx, dy] of CARDINALS) {
      const nx = cx + dx
      const ny = cy + dy
      if (nx < 0 || nx >= MAP_TILES_W || ny < 0 || ny >= MAP_TILES_H) continue
      const ni = ny * MAP_TILES_W + nx
      if (!vis[ni] && walkable[ni]) {
        vis[ni] = 1
        q.push(ni)
      }
    }
  }
  return vis
}

export function generateSectorMap(
  theme: PlanetThemeId,
  rawSeed: number,
  envObjects: readonly EnvObjectEntry[],
): GeneratedSector {
  const seed = Number.isFinite(rawSeed) && Number.isSafeInteger(Math.floor(rawSeed))
    ? Math.max(1, Math.min(999999, Math.floor(rawSeed)))
    : 17
  const { sectors, usedFallback } = solveSectorWfc(seed)
  const gridW = MAP_TILES_W + 1
  const gridH = MAP_TILES_H + 1
  const vertices: EnvTileKind[] = new Array(gridW * gridH).fill('primary')

  const sectorAt = (sx: number, sy: number): WfcSectorKind =>
    sectors[Math.max(0, Math.min(SECTOR_H - 1, sy)) * SECTOR_W + Math.max(0, Math.min(SECTOR_W - 1, sx))]!

  const ramps: RampPlacement[] = []
  const bridges: BridgePlacement[] = []
  const locked: Array<{ x0: number; y0: number; x1: number; y1: number }> = []

  for (let sy = 0; sy < SECTOR_H; sy++) {
    for (let sx = 0; sx < SECTOR_W; sx++) {
      const k = sectorAt(sx, sy)
      if (k === 'RAMP_S') {
        const tx = sx * 4
        const ty = sy * 4
        ramps.push({ dir: 'S', tx, ty })
        locked.push({ x0: tx - 1, y0: ty - 2, x1: tx + 4, y1: ty + 3 })
      } else if (k === 'RAMP_W') {
        const tx = (sx + 1) * 4 - 1
        const ty = sy * 4
        ramps.push({ dir: 'W', tx, ty })
        locked.push({ x0: tx - 2, y0: ty - 1, x1: tx + 3, y1: ty + 4 })
      } else if (k === 'BRIDGE_H') {
        const tx = sx * 4
        const ty = sy * 4 + 1
        bridges.push({ orientation: 'h', tx, ty })
        locked.push({ x0: tx - 1, y0: ty - 1, x1: tx + 5, y1: ty + 3 })
      }
    }
  }

  const isLocked = (gx: number, gy: number) =>
    locked.some((z) => gx >= z.x0 && gx <= z.x1 && gy >= z.y0 && gy <= z.y1)

  // Vertex expansion with integer smooth noise contours
  for (let gy = 0; gy < gridH; gy++) {
    for (let gx = 0; gx < gridW; gx++) {
      let sxTile = gx
      let syTile = gy
      if (!isLocked(gx, gy)) {
        const jx = (smoothNoiseInt(gx, gy, seed + 101) * 3) >> 12 // approx -1..+1 tile
        const jy = (smoothNoiseInt(gx, gy, seed + 211) * 3) >> 12
        sxTile = Math.max(0, Math.min(MAP_TILES_W - 1, gx + jx))
        syTile = Math.max(0, Math.min(MAP_TILES_H - 1, gy + jy))
      }
      const sx = Math.min(SECTOR_W - 1, sxTile >> 2)
      const sy = Math.min(SECTOR_H - 1, syTile >> 2)
      const sec = sectorAt(sx, sy)
      let kind: EnvTileKind = 'primary'
      if (sec === 'PLATEAU') kind = 'cliff'
      else if (sec === 'WATER') kind = 'hazard'
      else if (sec === 'CREEP') kind = 'accent'
      else if (sec === 'ROAD') kind = 'secondary'
      else if (sec === 'BRIDGE_H') {
        const lx = gx - sx * 4
        kind = lx >= 1 && lx <= 3 ? 'hazard' : 'secondary'
      } else if (sec === 'RAMP_S') {
        kind = gy <= sy * 4 ? 'cliff' : 'secondary'
      } else if (sec === 'RAMP_W') {
        kind = gx >= (sx + 1) * 4 ? 'cliff' : 'secondary'
      }
      vertices[gy * gridW + gx] = kind
    }
  }

  // Enforce clean flat rims at ramp mouths
  for (const r of ramps) {
    if (r.dir === 'S') {
      for (let gx = r.tx; gx <= r.tx + 3; gx++) {
        if (gx < 0 || gx >= gridW) continue
        if (r.ty - 1 >= 0) vertices[(r.ty - 1) * gridW + gx] = 'cliff'
        if (r.ty < gridH) vertices[r.ty * gridW + gx] = 'cliff'
        if (r.ty + 1 < gridH) vertices[(r.ty + 1) * gridW + gx] = 'secondary'
        if (r.ty + 2 < gridH) vertices[(r.ty + 2) * gridW + gx] = 'secondary'
      }
    } else if (r.dir === 'W') {
      for (let gy = r.ty; gy <= r.ty + 3; gy++) {
        if (gy < 0 || gy >= gridH) continue
        if (r.tx + 1 < gridW) vertices[gy * gridW + (r.tx + 1)] = 'cliff'
        if (r.tx + 2 < gridW) vertices[gy * gridW + (r.tx + 2)] = 'cliff'
        if (r.tx >= 0) vertices[gy * gridW + r.tx] = 'secondary'
        if (r.tx - 1 >= 0) vertices[gy * gridW + (r.tx - 1)] = 'secondary'
      }
    }
  }

  // 2-pass morphological smoothing
  for (let pass = 0; pass < 2; pass++) {
    const next = [...vertices]
    for (let gy = 1; gy < gridH - 1; gy++) {
      for (let gx = 1; gx < gridW - 1; gx++) {
        if (isLocked(gx, gy)) continue
        const cur = vertices[gy * gridW + gx]!
        const nbs = [
          vertices[(gy - 1) * gridW + gx]!,
          vertices[(gy + 1) * gridW + gx]!,
          vertices[gy * gridW + (gx - 1)]!,
          vertices[gy * gridW + (gx + 1)]!,
        ]
        if (nbs.filter((k) => k === cur).length <= 1) {
          const counts = new Map<EnvTileKind, number>()
          for (const k of nbs) counts.set(k, (counts.get(k) ?? 0) + 1)
          let best = cur
          let bestC = 0
          for (const [k, c] of counts) {
            if (c > bestC) {
              bestC = c
              best = k
            }
          }
          next[gy * gridW + gx] = best
        }
      }
    }
    for (let i = 0; i < vertices.length; i++) vertices[i] = next[i]!
  }

  const vAt = (gx: number, gy: number) =>
    vertices[Math.max(0, Math.min(gridH - 1, gy)) * gridW + Math.max(0, Math.min(gridW - 1, gx))]!

  const inBridge = (tx: number, ty: number, pad = 0) =>
    bridges.some((b) =>
      b.orientation === 'h'
        ? tx >= b.tx - pad && tx < b.tx + 4 + pad && ty >= b.ty - pad && ty < b.ty + 2 + pad
        : tx >= b.tx - pad && tx < b.tx + 2 + pad && ty >= b.ty - pad && ty < b.ty + 4 + pad,
    )
  const inRamp = (tx: number, ty: number, pad = 0) =>
    ramps.some((r) =>
      r.dir === 'S' || r.dir === 'N'
        ? tx >= r.tx - pad && tx < r.tx + 3 + pad && ty >= r.ty - pad && ty < r.ty + 2 + pad
        : tx >= r.tx - pad && tx < r.tx + 2 + pad && ty >= r.ty - pad && ty < r.ty + 3 + pad,
    )

  const hazardTiles: Array<{ tx: number; ty: number; variant: number }> = []
  const walkable: boolean[] = new Array(MAP_TILES_W * MAP_TILES_H).fill(true)
  const elevation: number[] = new Array(MAP_TILES_W * MAP_TILES_H).fill(0)
  const visionBlockers: boolean[] = new Array(MAP_TILES_W * MAP_TILES_H).fill(false)

  for (let ty = 0; ty < MAP_TILES_H; ty++) {
    for (let tx = 0; tx < MAP_TILES_W; tx++) {
      const c = [vAt(tx, ty), vAt(tx + 1, ty), vAt(tx, ty + 1), vAt(tx + 1, ty + 1)]
      const hCount = c.filter((k) => k === 'hazard').length
      const cliffCount = c.filter((k) => k === 'cliff').length
      const ti = ty * MAP_TILES_W + tx
      if (hCount === 4 && !inBridge(tx, ty)) {
        const vr = hash2iInt(tx, ty, 811) & 15
        hazardTiles.push({ tx, ty, variant: vr > 13 ? 3 : vr > 9 ? 2 : vr > 5 ? 1 : 0 })
      }
      const isWater = hCount >= 2 && !inBridge(tx, ty)
      const isCliffWall = cliffCount > 0 && cliffCount < 4 && !inRamp(tx, ty)
      walkable[ti] = !isWater && !isCliffWall
      elevation[ti] = cliffCount === 4 ? 1 : 0
      visionBlockers[ti] = isCliffWall
    }
  }

  const mkPt = (tx: number, ty: number): SectorPoint => ({
    tx,
    ty,
    x: tx * TILE_PX + 4,
    y: ty * TILE_PX + 4,
  })

  const dropzone = mkPt(10, 32)
  const extractionPad = mkPt(58, 28)
  const monolithSpawns: SectorPoint[] = [
    mkPt(81, 8),  // NE Plateau Rift Monolith
    mkPt(82, 30), // Far-East Rift Citadel
    mkPt(79, 51), // SE Blighted Hollow
  ]

  // Verify BFS walkability from dropzone to extraction & all 3 monoliths
  const reach = bfsReachable(walkable, dropzone.tx, dropzone.ty)
  const checkPt = (pt: SectorPoint) => {
    for (let dy = -2; dy <= 2; dy++) {
      for (let dx = -2; dx <= 2; dx++) {
        const tx = Math.max(0, Math.min(MAP_TILES_W - 1, pt.tx + dx))
        const ty = Math.max(0, Math.min(MAP_TILES_H - 1, pt.ty + dy))
        if (reach[ty * MAP_TILES_W + tx]) return true
      }
    }
    return false
  }
  const allConnected = checkPt(extractionPad) && monolithSpawns.every(checkPt)

  // Capturable Neutral Watchtowers & Field Repair Pads
  const findCleanSpot = (tx0: number, ty0: number): SectorPoint => {
    for (let r = 0; r <= 8; r++) {
      for (let dy = -r; dy <= r; dy++) {
        for (let dx = -r; dx <= r; dx++) {
          const tx = Math.max(3, Math.min(MAP_TILES_W - 4, tx0 + dx))
          const ty = Math.max(3, Math.min(MAP_TILES_H - 4, ty0 + dy))
          if (walkable[ty * MAP_TILES_W + tx] && !inBridge(tx, ty, 1) && !inRamp(tx, ty, 1)) {
            return mkPt(tx, ty)
          }
        }
      }
    }
    return mkPt(tx0, ty0)
  }

  const wt1 = findCleanSpot(28, 18)
  const wt2 = findCleanSpot(52, 46)
  const mp1 = findCleanSpot(24, 46)
  const mp2 = findCleanSpot(62, 16)
  const refPt = findCleanSpot(15, 35)
  const res1 = findCleanSpot(23, 22)
  const res2 = findCleanSpot(36, 42)
  const seafPt = findCleanSpot(44, 21)

  const refineryPad: SectorLandmark = { id: 'refinery-1', kind: 'refinery', ...refPt }
  const seafBattery: SectorLandmark = { id: 'seaf-1', kind: 'seaf', ...seafPt }
  const resourceNodes: SectorLandmark[] = [
    { id: 'resource-1', kind: 'resource', ...res1 },
    { id: 'resource-2', kind: 'resource', ...res2 },
  ]
  const watchtowers: SectorLandmark[] = [
    { id: 'watchtower-1', kind: 'watchtower', ...wt1 },
    { id: 'watchtower-2', kind: 'watchtower', ...wt2 },
  ]
  const medpads: SectorLandmark[] = [
    { id: 'medpad-1', kind: 'medpad', ...mp1 },
    { id: 'medpad-2', kind: 'medpad', ...mp2 },
  ]

  // WFC-Ecological Biome Props (strict multi-tile footprint clearance + dense groves!)
  const objById = new Map(envObjects.map((o) => [o.id, o]))
  const props: SectorPropPlacement[] = []
  const rand = makePrng(seed * 31337 + 99)
  const keepClearPoints: SectorPoint[] = [
    dropzone,
    extractionPad,
    refPt,
    seafPt,
    res1,
    res2,
    ...monolithSpawns,
    wt1,
    wt2,
    mp1,
    mp2,
  ]

  const tileKinds = (tx: number, ty: number) => [vAt(tx, ty), vAt(tx + 1, ty), vAt(tx, ty + 1), vAt(tx + 1, ty + 1)]
  const isUniform = (tx: number, ty: number, k: EnvTileKind) => tileKinds(tx, ty).every((v) => v === k)
  const hasNearKind = (tx: number, ty: number, k: EnvTileKind, rad: number) => {
    for (let dy = -rad; dy <= rad; dy++) {
      for (let dx = -rad; dx <= rad; dx++) {
        if (dx === 0 && dy === 0) continue
        const gx = tx + dx
        const gy = ty + dy
        if (gx >= 0 && gx < gridW && gy >= 0 && gy < gridH && vAt(gx, gy) === k) return true
      }
    }
    return false
  }

  const canPlace = (o: EnvObjectEntry, px: number, py: number, zone: PropZone, minSep = 15): boolean => {
    const halfW = Math.max(4, o.cellW >> 1)
    const footH = Math.max(5, Math.min(10, (o.cellH * 55) / 100 | 0))
    const tx0 = (px - halfW) >> 3
    const tx1 = (px + halfW - 1) >> 3
    const ty0 = (py - footH) >> 3
    const ty1 = py >> 3
    const cx = px >> 3
    const cy = py >> 3
    if (tx0 < 2 || tx1 >= MAP_TILES_W - 2 || ty0 < 2 || ty1 >= MAP_TILES_H - 2) return false

    let allPlat = true
    let anyPlat = false
    for (let ty = ty0; ty <= ty1; ty++) {
      for (let tx = tx0; tx <= tx1; tx++) {
        if (!walkable[ty * MAP_TILES_W + tx]) return false
        if (inBridge(tx, ty, 1) || inRamp(tx, ty, 1)) return false
        const ks = tileKinds(tx, ty)
        if (ks.some((k) => k === 'hazard')) return false
        const cc = ks.filter((k) => k === 'cliff').length
        if (cc > 0 && cc < 4) return false
        if (cc === 4) anyPlat = true
        else allPlat = false
      }
    }
    if (anyPlat && !allPlat) return false

    const sec = sectorAt(cx >> 2, cy >> 2)
    if (zone === 'grove' && (sec !== 'GRASS' || !isUniform(cx, cy, 'primary'))) return false
    if (zone === 'shoreline' && (allPlat || !hasNearKind(cx, cy, 'hazard', 2))) return false
    if (zone === 'plateau' && (sec !== 'PLATEAU' || !allPlat)) return false
    if (zone === 'creep' && (sec !== 'CREEP' || !isUniform(cx, cy, 'accent'))) return false
    if (zone === 'road-flank' && (allPlat || !isUniform(cx, cy, 'primary') || !hasNearKind(cx, cy, 'secondary', 2))) {
      return false
    }

    for (const kp of keepClearPoints) {
      const dx = px - kp.x
      const dy = py - kp.y
      if (dx * dx + dy * dy < 38 * 38) return false
    }
    for (const p of props) {
      const dx = px - p.x
      const dy = py - p.y
      if (dx * dx + dy * dy < minSep * minSep) return false
    }
    return true
  }

  const addProp = (id: string, px: number, py: number, zone: PropZone) => {
    const o = objById.get(id)
    if (!o) return
    const cx = px >> 3
    const cy = py >> 3
    props.push({
      id: o.id,
      sheet: o.sheet,
      stateMode: o.stateMode,
      cellW: o.cellW,
      cellH: o.cellH,
      frames: o.frames,
      x: px,
      y: py,
      blocksVision: Boolean(o.blocksVision),
      blocksMovement: Boolean(o.blocksMovement),
      sector: sectorAt(cx >> 2, cy >> 2),
      zone,
    })
    if (o.blocksVision) visionBlockers[cy * MAP_TILES_W + cx] = true
  }

  const eco = BIOME_ECOLOGY[theme]
  const poolOf = (ids: readonly string[]) => ids.filter((id) => objById.has(id))
  const shorePool = poolOf(eco.shoreline)
  const grovePool = poolOf(eco.grove)
  const platPool = poolOf(eco.plateau)
  const creepPool = poolOf(eco.creep)
  const roadPool = poolOf(eco.roadFlank)

  // Shoreline props
  if (shorePool.length > 0) {
    for (let i = 0; i < 120 && props.length < 14; i++) {
      const tx = 4 + (rand() % (MAP_TILES_W - 8))
      const ty = 4 + (rand() % (MAP_TILES_H - 8))
      const id = shorePool[rand() % shorePool.length]!
      const o = objById.get(id)!
      if (canPlace(o, tx * 8 + 4, ty * 8 + 5, 'shoreline', 16)) addProp(id, tx * 8 + 4, ty * 8 + 5, 'shoreline')
    }
  }
  // Plateau landmarks
  if (platPool.length > 0) {
    let cnt = 0
    for (let i = 0; i < 120 && cnt < 10; i++) {
      const tx = 4 + (rand() % (MAP_TILES_W - 8))
      const ty = 4 + (rand() % (MAP_TILES_H - 8))
      const id = platPool[rand() % platPool.length]!
      const o = objById.get(id)!
      if (canPlace(o, tx * 8 + 4, ty * 8 + 5, 'plateau', 18)) {
        addProp(id, tx * 8 + 4, ty * 8 + 5, 'plateau')
        cnt++
      }
    }
  }
  // Dense multi-tree forest groves (inspired by Advance Wars & Warcraft II clumps!)
  if (grovePool.length > 0) {
    let groves = 0
    for (let g = 0; g < 90 && groves < 10; g++) {
      const ax = 36 + (rand() % (WORLD_W - 72))
      const ay = 28 + (rand() % (WORLD_H - 56))
      const lead = grovePool[rand() % grovePool.length]!
      const lo = objById.get(lead)!
      if (!canPlace(lo, ax, ay, 'grove', 20)) continue
      addProp(lead, ax, ay, 'grove')
      groves++
      const offsets: ReadonlyArray<readonly [number, number]> = [
        [-12, -5], [12, -4], [-10, 9], [11, 8], [0, -11], [15, 2],
      ]
      let added = 0
      for (const [ox, oy] of offsets) {
        if (added >= 3) break
        const cid = grovePool[rand() % grovePool.length]!
        const co = objById.get(cid)!
        if (canPlace(co, ax + ox, ay + oy, 'grove', 10)) {
          addProp(cid, ax + ox, ay + oy, 'grove')
          added++
        }
      }
    }
  }
  // Road flank wreckage & creep props
  if (roadPool.length > 0) {
    let cnt = 0
    for (let i = 0; i < 80 && cnt < 6; i++) {
      const px = 80 + (rand() % (WORLD_W - 160))
      const py = 36 + (rand() % (WORLD_H - 72))
      const id = roadPool[rand() % roadPool.length]!
      const o = objById.get(id)!
      if (canPlace(o, px, py, 'road-flank', 24)) {
        addProp(id, px, py, 'road-flank')
        cnt++
      }
    }
  }
  if (creepPool.length > 0) {
    let cnt = 0
    for (let i = 0; i < 80 && cnt < 8; i++) {
      const px = 480 + (rand() % 240)
      const py = 48 + (rand() % (WORLD_H - 96))
      const id = creepPool[rand() % creepPool.length]!
      const o = objById.get(id)!
      if (canPlace(o, px, py, 'creep', 20)) {
        addProp(id, px, py, 'creep')
        cnt++
      }
    }
  }

  // Environmental Storytelling & POI Telegraphing (Helldivers-2 battlefield breadcrumbs!)
  const storyMarkers: StoryMarker[] = []
  const pushMarkerIfWalkable = (kind: StoryMarker['kind'], mx: number, my: number, dir8?: number) => {
    const cx = Math.max(16, Math.min(WORLD_W - 16, mx | 0))
    const cy = Math.max(16, Math.min(WORLD_H - 16, my | 0))
    const tx = cx >> 3
    const ty = cy >> 3
    if (walkable[ty * MAP_TILES_W + tx]) {
      storyMarkers.push({ kind, x: cx, y: cy, dir8 })
    }
  }

  // 1. Monolith Kill-Box Telegraphing: fallen Vanguard bodies, scorched wrecks & ichor trails leading into each base!
  for (let mi = 0; mi < monolithSpawns.length; mi++) {
    const mp = monolithSpawns[mi]!
    const vx = dropzone.x - mp.x
    const vy = dropzone.y - mp.y
    const len = Math.max(1, Math.abs(vx) + Math.abs(vy))
    for (const [stepDist, offY, kind] of [
      [44, -8, 'ichor-trail'],
      [54, 10, 'fallen-trooper'],
      [72, -6, 'wreck-scorch'],
      [88, 8, 'fallen-trooper'],
      [104, -10, 'ichor-trail'],
    ] as const) {
      const mx = mp.x + Math.trunc((vx * stepDist) / len)
      const my = mp.y + Math.trunc((vy * stepDist) / len) + offY
      pushMarkerIfWalkable(kind, mx, my)
    }
    // Try placing a dramatic destroyed tank wreck prop on the outer kill-box approach!
    const wreckObj = objById.get('wreck-tank')
    if (wreckObj) {
      const wx = mp.x + Math.trunc((vx * 78) / len)
      const wy = mp.y + Math.trunc((vy * 78) / len) + (mi === 1 ? -10 : 10)
      if (canPlace(wreckObj, wx, wy, 'road-flank', 14)) {
        addProp('wreck-tank', wx, wy, 'road-flank')
      }
    }
  }

  // 2. SEAF Artillery POI Telegraphing: amber Vanguard road signposts leading from central crossing to SEAF site!
  for (const [fracNum, fracDen] of [[1, 3], [2, 3]] as const) {
    const sx = dropzone.x + 180 + Math.trunc(((seafBattery.x - (dropzone.x + 180)) * fracNum) / fracDen)
    const sy = dropzone.y + Math.trunc(((seafBattery.y - dropzone.y) * fracNum) / fracDen)
    pushMarkerIfWalkable('seaf-signpost', sx, sy, 0)
  }

  // 3. Crystal Resource Vein Flecks radiating around each mineral deposit
  for (const rn of resourceNodes) {
    for (const [ox, oy] of [[-18, -10], [18, -8], [-16, 12], [20, 10]] as const) {
      pushMarkerIfWalkable('crystal-flecks', rn.x + ox, rn.y + oy)
    }
  }

  // 4. Deterministic Walkable Midfield Patrol Circuits (Helldivers-2 wandering patrols!)
  const snapWalkablePt = (px: number, py: number): SectorPoint => {
    const baseTx = Math.max(4, Math.min(MAP_TILES_W - 5, px >> 3))
    const baseTy = Math.max(4, Math.min(MAP_TILES_H - 5, py >> 3))
    if (walkable[baseTy * MAP_TILES_W + baseTx]) {
      return { tx: baseTx, ty: baseTy, x: baseTx * 8 + 4, y: baseTy * 8 + 4 }
    }
    for (let r = 1; r <= 10; r++) {
      for (let dy = -r; dy <= r; dy++) {
        for (let dx = -r; dx <= r; dx++) {
          const tx = baseTx + dx
          const ty = baseTy + dy
          if (tx >= 4 && tx < MAP_TILES_W - 4 && ty >= 4 && ty < MAP_TILES_H - 4 && walkable[ty * MAP_TILES_W + tx]) {
            return { tx, ty, x: tx * 8 + 4, y: ty * 8 + 4 }
          }
        }
      }
    }
    return { tx: baseTx, ty: baseTy, x: baseTx * 8 + 4, y: baseTy * 8 + 4 }
  }

  const patrolRoutes: readonly (readonly SectorPoint[])[] = [
    // Route 0: Northern SEAF & Bridge Sweep
    [
      snapWalkablePt(530, 118),
      snapWalkablePt(seafBattery.x + 26, seafBattery.y + 16),
      snapWalkablePt(270, 110),
      snapWalkablePt(360, 224),
    ],
    // Route 1: Central Spine & Extraction Approach
    [
      snapWalkablePt(560, 256),
      snapWalkablePt(430, 256),
      snapWalkablePt(280, 256),
      snapWalkablePt(420, 340),
    ],
    // Route 2: Southern Flank & Resource Approach
    [
      snapWalkablePt(540, 392),
      snapWalkablePt(370, 388),
      snapWalkablePt(240, 382),
      snapWalkablePt(390, 286),
    ],
  ]

  return {
    seed,
    theme,
    usedFallback,
    allConnected,
    sectorW: SECTOR_W,
    sectorH: SECTOR_H,
    sectors,
    gridW,
    gridH,
    vertices,
    ramps,
    bridges,
    hazardTiles,
    walkable,
    elevation,
    visionBlockers,
    dropzone,
    extractionPad,
    refineryPad,
    seafBattery,
    resourceNodes,
    monolithSpawns,
    watchtowers,
    medpads,
    props,
    storyMarkers,
    patrolRoutes,
    patchStats: {
      waterRegions: getComponents(sectors, 'WATER', 'BRIDGE_H').length,
      plateauRegions: getComponents(sectors, 'PLATEAU').length,
      creepRegions: getComponents(sectors, 'CREEP').length,
    },
  }
}

export function isSectorWalkable(sector: GeneratedSector, px: number, py: number): boolean {
  const tx = px >> 3
  const ty = py >> 3
  if (tx < 0 || tx >= MAP_TILES_W || ty < 0 || ty >= MAP_TILES_H) return false
  return sector.walkable[ty * MAP_TILES_W + tx] ?? false
}
