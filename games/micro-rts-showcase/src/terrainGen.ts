/**
 * Cohesive Constraint-based Wave Function Collapse (WFC) + Dual-Grid Wang-16
 * Auto-Tiling level generator, WFC-ecological biome prop placer, and canvas baker
 * for RUN Micro-RTS.
 *
 * Pipeline:
 *   1. Cohesive Macro-WFC collapses a 15x8 tactical sector grid (each sector = 4x4 tiles)
 *      using 4-neighbor adjacency constraints + strong Potts neighbor affinity + territorial
 *      macro-priors so landforms, rivers, plateaus, roads, and creep form clean strategic
 *      regions rather than noisy confetti patches.
 *   2. WFC-Legal Component Pruning eliminates any isolated 1-sector speckles of water,
 *      plateau, or disconnected creep while preserving every ramp and bridge invariant.
 *   3. Smooth Bilinear Contour Expansion maps sectors onto a 61x33 dual-grid vertex field
 *      (60x32 tiles = 480x256 px) with gentle low-frequency noise (strictly flat at ramp
 *      mouths and bridge abutments) + 2-pass morphological & micro-island smoothing.
 *   4. 2-Layer Wang-16 Auto-Tiler resolves Layer-0 ground transitions (rows 2, 3, 4, 5, 7)
 *      + Layer-1 alpha cliffs (row 6) + aligned 4-way ramps and bridges.
 *   5. WFC-Respecting Ecological Prop Placer verifies full multi-tile footprints and
 *      WFC sector/surface rules (shoreline, interior grove, plateau landmark, road flank,
 *      creep zone, choke, resource, objective) so every biome element belongs where it sits.
 */

import type { BiomeEntry, EnvObjectEntry } from './catalog'

export const TILE_PX = 8
export const MAP_TILES_W = 60
export const MAP_TILES_H = 32
export const WORLD_W = MAP_TILES_W * TILE_PX // 480
export const WORLD_H = MAP_TILES_H * TILE_PX // 256

export type EnvTileKind = 'primary' | 'secondary' | 'hazard' | 'accent' | 'cliff'
export type MapPresetId = 'wfc-frontier' | 'high-citadel' | 'twin-bridges' | 'shattered-basins'

export const MAP_PRESETS: ReadonlyArray<{ readonly id: MapPresetId; readonly label: string }> = [
  { id: 'wfc-frontier', label: 'WFC Frontier' },
  { id: 'high-citadel', label: 'High Citadel' },
  { id: 'twin-bridges', label: 'Twin Bridges' },
  { id: 'shattered-basins', label: 'Shattered Basins' },
]

export type WfcSectorKind =
  | 'GRASS'
  | 'ROAD'
  | 'PLATEAU'
  | 'WATER'
  | 'CREEP'
  | 'BRIDGE_H'
  | 'RAMP_S'
  | 'RAMP_W'

export type PropZone =
  | 'resource'
  | 'objective'
  | 'choke'
  | 'shoreline'
  | 'grove'
  | 'plateau'
  | 'creep'
  | 'road-flank'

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

export interface PropPlacement {
  readonly id: string
  readonly sheet: string
  readonly stateMode: string
  readonly cellW: number
  readonly cellH: number
  readonly frames: number
  readonly x: number
  readonly y: number
  readonly phaseOffset: number
  readonly sector: WfcSectorKind
  readonly zone: PropZone
}

export interface BaseAnchor {
  readonly faction: 'vanguard' | 'kraxen' | 'solaris'
  readonly x: number
  readonly y: number
}

export interface WfcPatchStats {
  readonly waterRegions: number
  readonly plateauRegions: number
  readonly creepRegions: number
}

export interface GeneratedBattleMap {
  readonly seed: number
  readonly preset: MapPresetId
  readonly theme: BiomeEntry['theme']
  readonly usedFallback: boolean
  readonly sectorW: number
  readonly sectorH: number
  readonly sectors: readonly WfcSectorKind[]
  readonly patchStats: WfcPatchStats
  readonly gridW: number // MAP_TILES_W + 1 = 61
  readonly gridH: number // MAP_TILES_H + 1 = 33
  readonly vertices: readonly EnvTileKind[] // length gridW * gridH
  readonly ramps: readonly RampPlacement[]
  readonly bridges: readonly BridgePlacement[]
  readonly hazardTiles: ReadonlyArray<{ readonly tx: number; readonly ty: number; readonly variant: number }>
  readonly walkable: readonly boolean[] // length MAP_TILES_W * MAP_TILES_H
  readonly props: readonly PropPlacement[]
  readonly bases: readonly BaseAnchor[]
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a |= 0
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export function hash2i(x: number, y: number, seed = 0): number {
  let h = (x * 374761393 + y * 668265263 + seed * 1442695041) | 0
  h = ((h ^ (h >>> 13)) * 1274126177) | 0
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295
}

/** Smooth continuous bilinear value noise in [-1, 1] for organic contour edges (no blocky 2x2 teeth). */
function sampleSmoothNoise(x: number, y: number, seed: number): number {
  const x0 = Math.floor(x)
  const y0 = Math.floor(y)
  const fx = x - x0
  const fy = y - y0
  const ux = fx * fx * (3 - 2 * fx)
  const uy = fy * fy * (3 - 2 * fy)
  const a = hash2i(x0, y0, seed)
  const b = hash2i(x0 + 1, y0, seed)
  const c = hash2i(x0, y0 + 1, seed)
  const d = hash2i(x0 + 1, y0 + 1, seed)
  const top = a + (b - a) * ux
  const bot = c + (d - c) * ux
  return (top + (bot - top) * uy) * 2 - 1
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

const CARDINAL_DELTAS: ReadonlyArray<readonly [number, number, CardinalDir]> = [
  [0, -1, 'N'],
  [0, 1, 'S'],
  [1, 0, 'E'],
  [-1, 0, 'W'],
]

const DIAGONAL_DELTAS: ReadonlyArray<readonly [number, number]> = [
  [-1, -1],
  [1, -1],
  [-1, 1],
  [1, 1],
]

/**
 * Strictly symmetric adjacency rule table for Macro-WFC.
 * Guarantees coherent RTS terrain grammar:
 * - Rivers flow continuously; BRIDGE_H links WATER N/S and walkable land E/W.
 * - PLATEAU connects down to ROAD/GRASS/CREEP via RAMP_S or RAMP_W.
 * - PLATEAU never drops sheer into WATER without a walkable bank.
 */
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

const PRESET_WEIGHTS: Record<MapPresetId, Record<WfcSectorKind, number>> = {
  'wfc-frontier': {
    GRASS: 42,
    ROAD: 20,
    PLATEAU: 14,
    WATER: 10,
    CREEP: 12,
    BRIDGE_H: 0.4,
    RAMP_S: 0.8,
    RAMP_W: 0.6,
  },
  'high-citadel': {
    GRASS: 34,
    ROAD: 20,
    PLATEAU: 28,
    WATER: 6,
    CREEP: 10,
    BRIDGE_H: 0.3,
    RAMP_S: 1.4,
    RAMP_W: 1.0,
  },
  'twin-bridges': {
    GRASS: 38,
    ROAD: 22,
    PLATEAU: 12,
    WATER: 16,
    CREEP: 10,
    BRIDGE_H: 0.4,
    RAMP_S: 0.8,
    RAMP_W: 0.5,
  },
  'shattered-basins': {
    GRASS: 32,
    ROAD: 18,
    PLATEAU: 16,
    WATER: 18,
    CREEP: 14,
    BRIDGE_H: 0.5,
    RAMP_S: 0.9,
    RAMP_W: 0.7,
  },
}

function getComponentsOfKind(
  sectors: readonly WfcSectorKind[],
  sectorW: number,
  sectorH: number,
  target: WfcSectorKind,
  alsoBridge?: WfcSectorKind,
): Array<Array<[number, number]>> {
  const visited = new Uint8Array(sectorW * sectorH)
  const comps: Array<Array<[number, number]>> = []
  const matches = (k: WfcSectorKind) => k === target || (alsoBridge !== undefined && k === alsoBridge)

  for (let y = 0; y < sectorH; y++) {
    for (let x = 0; x < sectorW; x++) {
      const i = y * sectorW + x
      if (visited[i] || !matches(sectors[i]!)) continue
      const comp: Array<[number, number]> = []
      const q: Array<[number, number]> = [[x, y]]
      visited[i] = 1
      while (q.length > 0) {
        const [cx, cy] = q.pop()!
        comp.push([cx, cy])
        for (const [dx, dy] of CARDINAL_DELTAS) {
          const nx = cx + dx
          const ny = cy + dy
          if (nx < 0 || nx >= sectorW || ny < 0 || ny >= sectorH) continue
          const ni = ny * sectorW + nx
          if (!visited[ni] && matches(sectors[ni]!)) {
            visited[ni] = 1
            q.push([nx, ny])
          }
        }
      }
      comps.push(comp)
    }
  }
  return comps
}

/**
 * Post-collapse WFC-legal coherence pass:
 * - Absorbs stray 1-sector WATER or PLATEAU speckles (never touching anchored bridges/ramps).
 * - Absorbs disconnected CREEP pockets so Kraxen creep forms one organic SE colony zone.
 * - Never breaks any ALLOWED_NEIGHBORS constraint.
 */
function pruneFragmentedSectors(sectors: WfcSectorKind[], sectorW: number, sectorH: number): void {
  const idx = (x: number, y: number) => y * sectorW + x

  const isLegalReplacement = (x: number, y: number, cand: WfcSectorKind): boolean => {
    for (const [dx, dy, dir] of CARDINAL_DELTAS) {
      const nx = x + dx
      const ny = y + dy
      if (nx < 0 || nx >= sectorW || ny < 0 || ny >= sectorH) continue
      const nb = sectors[idx(nx, ny)]!
      if (!ALLOWED_NEIGHBORS[cand][dir].includes(nb) || !ALLOWED_NEIGHBORS[nb][OPPOSITE[dir]].includes(cand)) {
        return false
      }
    }
    return true
  }

  const pickBestWalkableNeighbor = (x: number, y: number): WfcSectorKind | null => {
    const counts = new Map<WfcSectorKind, number>()
    for (const [dx, dy] of CARDINAL_DELTAS) {
      const nx = x + dx
      const ny = y + dy
      if (nx < 0 || nx >= sectorW || ny < 0 || ny >= sectorH) continue
      const nb = sectors[idx(nx, ny)]!
      if (nb === 'GRASS' || nb === 'ROAD') counts.set(nb, (counts.get(nb) ?? 0) + 1)
    }
    const order: WfcSectorKind[] =
      (counts.get('ROAD') ?? 0) > (counts.get('GRASS') ?? 0) ? ['ROAD', 'GRASS'] : ['GRASS', 'ROAD']
    for (const cand of order) {
      if (isLegalReplacement(x, y, cand)) return cand
    }
    return null
  }

  // 1. Absorb stray CREEP pockets not connected to Kraxen nest (13, 5)
  const creepComps = getComponentsOfKind(sectors, sectorW, sectorH, 'CREEP')
  for (const comp of creepComps) {
    const touchesNest = comp.some(([x, y]) => x >= 12 && y >= 5)
    if (!touchesNest) {
      for (const [x, y] of comp) {
        const rep = pickBestWalkableNeighbor(x, y)
        if (rep) sectors[idx(x, y)] = rep
      }
    }
  }

  // 2. Absorb tiny disconnected WATER puddles (size <= 1 and not connected to BRIDGE_H)
  const waterComps = getComponentsOfKind(sectors, sectorW, sectorH, 'WATER', 'BRIDGE_H')
  for (const comp of waterComps) {
    const hasBridge = comp.some(([x, y]) => sectors[idx(x, y)] === 'BRIDGE_H')
    if (!hasBridge && comp.length <= 2) {
      for (const [x, y] of comp) {
        const rep = pickBestWalkableNeighbor(x, y)
        if (rep) sectors[idx(x, y)] = rep
      }
    }
  }

  // 3. Absorb isolated 1-sector PLATEAU nubs (not connected to any RAMP)
  const plateauComps = getComponentsOfKind(sectors, sectorW, sectorH, 'PLATEAU')
  for (const comp of plateauComps) {
    const touchesRamp = comp.some(([x, y]) =>
      CARDINAL_DELTAS.some(([dx, dy]) => {
        const nx = x + dx
        const ny = y + dy
        if (nx < 0 || nx >= sectorW || ny < 0 || ny >= sectorH) return false
        const k = sectors[idx(nx, ny)]!
        return k === 'RAMP_S' || k === 'RAMP_W'
      }),
    )
    if (!touchesRamp && comp.length <= 2) {
      for (const [x, y] of comp) {
        const rep = pickBestWalkableNeighbor(x, y)
        if (rep) sectors[idx(x, y)] = rep
      }
    }
  }
}

function solveMacroWfc(
  sectorW: number,
  sectorH: number,
  preset: MapPresetId,
  seed: number,
): { sectors: WfcSectorKind[]; usedFallback: boolean } {
  const baseWeights = PRESET_WEIGHTS[preset]
  const riverCol = preset === 'twin-bridges' ? 7 : 6 + (seed % 3)

  for (let attempt = 0; attempt < 24; attempt++) {
    const rng = mulberry32(seed * 7919 + attempt * 104729 + 17)
    const domains: Set<WfcSectorKind>[] = Array.from({ length: sectorW * sectorH }, () => new Set(ALL_SECTORS))
    const idx = (x: number, y: number) => y * sectorW + x

    const force = (x: number, y: number, allowed: readonly WfcSectorKind[]): boolean => {
      if (x < 0 || x >= sectorW || y < 0 || y >= sectorH) return true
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

    const propagate = (queue: Array<[number, number]>): boolean => {
      while (queue.length > 0) {
        const [cx, cy] = queue.pop()!
        const srcDom = domains[idx(cx, cy)]!
        for (const [dx, dy, dir] of CARDINAL_DELTAS) {
          const nx = cx + dx
          const ny = cy + dy
          if (nx < 0 || nx >= sectorW || ny < 0 || ny >= sectorH) continue
          const dstDom = domains[idx(nx, ny)]!
          const opp = OPPOSITE[dir]
          let removed = false
          for (const candidate of [...dstDom]) {
            let supported = false
            for (const src of srcDom) {
              if (
                ALLOWED_NEIGHBORS[src][dir].includes(candidate) &&
                ALLOWED_NEIGHBORS[candidate][opp].includes(src)
              ) {
                supported = true
                break
              }
            }
            if (!supported) {
              dstDom.delete(candidate)
              removed = true
            }
          }
          if (dstDom.size === 0) return false
          if (removed) queue.push([nx, ny])
        }
      }
      return true
    }

    // Strategic anchors (Vanguard West, Solaris NE, Kraxen SE + Preset landform spines)
    let ok = true
    // Exclude ramps and bridges from map borders so they always have valid land/plateau/water neighbors on both sides
    const borderAllowed: readonly WfcSectorKind[] = ['GRASS', 'ROAD', 'WATER', 'PLATEAU', 'CREEP']
    for (let sx = 0; sx < sectorW && ok; sx++) {
      ok = ok && force(sx, 0, borderAllowed) && force(sx, sectorH - 1, borderAllowed)
    }
    for (let sy = 1; sy < sectorH - 1 && ok; sy++) {
      ok = ok && force(0, sy, borderAllowed) && force(sectorW - 1, sy, borderAllowed)
    }
    // Vanguard home pad & west road spur
    ok =
      ok &&
      force(1, 3, ['ROAD']) &&
      force(1, 4, ['ROAD']) &&
      force(2, 3, ['ROAD']) &&
      force(2, 4, ['ROAD', 'GRASS']) &&
      force(3, 3, ['ROAD', 'GRASS'])
    // Solaris home plateau (NE)
    ok =
      ok &&
      force(13, 0, ['PLATEAU']) &&
      force(14, 0, ['PLATEAU']) &&
      force(13, 1, ['PLATEAU']) &&
      force(12, 1, ['PLATEAU']) &&
      force(12, 2, ['RAMP_S'])
    // Kraxen creep colony (SE)
    ok =
      ok &&
      force(13, 5, ['CREEP']) &&
      force(12, 5, ['CREEP']) &&
      force(13, 6, ['CREEP']) &&
      force(12, 6, ['CREEP']) &&
      force(14, 6, ['CREEP'])

    if (preset === 'twin-bridges') {
      const rx = 7
      ok =
        ok &&
        force(rx, 0, ['WATER']) &&
        force(rx, 1, ['WATER']) &&
        force(rx, 2, ['BRIDGE_H']) &&
        force(rx, 3, ['WATER']) &&
        force(rx, 4, ['WATER']) &&
        force(rx, 5, ['BRIDGE_H']) &&
        force(rx, 6, ['WATER']) &&
        force(rx, 7, ['WATER']) &&
        force(3, 0, ['PLATEAU']) &&
        force(4, 0, ['PLATEAU']) &&
        force(4, 1, ['PLATEAU']) &&
        force(4, 2, ['RAMP_S'])
    } else if (preset === 'high-citadel') {
      ok =
        ok &&
        force(5, 0, ['PLATEAU']) &&
        force(6, 0, ['PLATEAU']) &&
        force(7, 0, ['PLATEAU']) &&
        force(8, 0, ['PLATEAU']) &&
        force(6, 1, ['PLATEAU']) &&
        force(7, 1, ['PLATEAU']) &&
        force(8, 1, ['PLATEAU']) &&
        force(6, 2, ['RAMP_S']) &&
        force(9, 1, ['PLATEAU']) &&
        force(9, 2, ['RAMP_S']) &&
        force(6, 6, ['WATER']) &&
        force(7, 6, ['WATER']) &&
        force(8, 6, ['WATER']) &&
        force(7, 7, ['WATER'])
    } else if (preset === 'shattered-basins') {
      ok =
        ok &&
        force(5, 1, ['WATER']) &&
        force(5, 2, ['WATER']) &&
        force(6, 1, ['WATER']) &&
        force(9, 5, ['WATER']) &&
        force(9, 6, ['WATER']) &&
        force(8, 6, ['WATER']) &&
        force(7, 3, ['ROAD']) &&
        force(7, 4, ['ROAD']) &&
        force(6, 3, ['ROAD']) &&
        force(4, 5, ['PLATEAU']) &&
        force(4, 6, ['PLATEAU']) &&
        force(5, 5, ['PLATEAU']) &&
        force(3, 5, ['RAMP_W'])
    } else {
      // wfc-frontier: cohesive central river with dual crossings + NW high terrace
      const rx = riverCol
      const b1 = 2 + (seed % 2)
      const b2 = 5
      ok =
        ok &&
        force(rx, 0, ['WATER']) &&
        force(rx, b1 - 1, ['WATER']) &&
        force(rx, b1, ['BRIDGE_H']) &&
        force(rx, b1 + 1, ['WATER']) &&
        force(rx, b2 - 1, ['WATER']) &&
        force(rx, b2, ['BRIDGE_H']) &&
        force(rx, b2 + 1, ['WATER']) &&
        force(rx, 7, ['WATER']) &&
        force(2, 0, ['PLATEAU']) &&
        force(3, 0, ['PLATEAU']) &&
        force(4, 0, ['PLATEAU']) &&
        force(3, 1, ['PLATEAU']) &&
        force(4, 1, ['RAMP_S'])
    }

    if (!ok) continue

    // Contextual weight function: strong Potts neighbor affinity + clean territorial priors
    const contextualWeight = (cx: number, cy: number, k: WfcSectorKind): number => {
      let w = baseWeights[k]

      let sameCard = 0
      let sameDiag = 0
      let adjWater = 0
      let adjPlateau = 0
      let adjRoad = 0
      let adjCreep = 0

      for (const [dx, dy] of CARDINAL_DELTAS) {
        const nx = cx + dx
        const ny = cy + dy
        if (nx < 0 || nx >= sectorW || ny < 0 || ny >= sectorH) continue
        const nd = domains[idx(nx, ny)]!
        if (nd.size === 1) {
          const nk = [...nd][0]!
          if (nk === k) sameCard++
          if (nk === 'WATER' || nk === 'BRIDGE_H') adjWater++
          if (nk === 'PLATEAU') adjPlateau++
          if (nk === 'ROAD') adjRoad++
          if (nk === 'CREEP') adjCreep++
        }
      }
      for (const [dx, dy] of DIAGONAL_DELTAS) {
        const nx = cx + dx
        const ny = cy + dy
        if (nx < 0 || nx >= sectorW || ny < 0 || ny >= sectorH) continue
        const nd = domains[idx(nx, ny)]!
        if (nd.size === 1 && [...nd][0]! === k) sameDiag++
      }

      // Strong regional cohesion — existing landmasses/rivers/creep expand smoothly instead of peppering noise
      if (k === 'GRASS' || k === 'ROAD') {
        w *= 1 + sameCard * 3.2 + sameDiag * 1.1
        if (k === 'ROAD' && (cy === 3 || cy === 4)) w *= 1.9
        if (k === 'ROAD' && adjRoad === 0 && cx > 3 && cx < 11) w *= 0.35
      } else if (k === 'WATER') {
        if (adjWater > 0) {
          w *= 1 + sameCard * 5.0 + sameDiag * 1.8
          // Keep rivers compact in width (1-2 sectors) instead of flooding half the map
          if (preset !== 'shattered-basins' && Math.abs(cx - riverCol) > 1) w *= 0.14
        } else {
          // Heavily suppress brand-new disconnected water puddles
          w *= preset === 'shattered-basins' ? 0.18 : 0.03
        }
      } else if (k === 'PLATEAU') {
        if (adjPlateau > 0) {
          w *= 1 + sameCard * 5.2 + sameDiag * 2.0
        } else {
          // Rarely seed new isolated plateaus; prefer top/bottom edge ridges over midfield clutter
          w *= cy === 0 || cy === sectorH - 1 ? 0.25 : 0.05
        }
      } else if (k === 'CREEP') {
        // Confine creep organically to SE Kraxen territory so no stray purple blotches appear on west flank
        if (cx < 9 || cy < 3) {
          w *= 0.001
        } else if (adjCreep > 0) {
          w *= 1 + sameCard * 5.5 + sameDiag * 2.0
        } else {
          w *= 0.04
        }
      } else {
        // Special connectors (BRIDGE_H, RAMP_S, RAMP_W): only appear sparingly where naturally justified
        w *= 0.22
      }

      return Math.max(0.0001, w)
    }

    // Main minimum-entropy collapse loop
    let contradiction = false
    while (true) {
      let bestIdx = -1
      let bestEntropy = Infinity
      for (let i = 0; i < domains.length; i++) {
        const size = domains[i]!.size
        if (size <= 1) continue
        // Prefer collapsing cells adjacent to already-collapsed cells so regions grow cohesively!
        const cx = i % sectorW
        const cy = Math.floor(i / sectorW)
        let collapsedNeighbors = 0
        for (const [dx, dy] of CARDINAL_DELTAS) {
          const nx = cx + dx
          const ny = cy + dy
          if (nx >= 0 && nx < sectorW && ny >= 0 && ny < sectorH && domains[idx(nx, ny)]!.size === 1) {
            collapsedNeighbors++
          }
        }
        const score = size - collapsedNeighbors * 0.28 + rng() * 0.05
        if (score < bestEntropy) {
          bestEntropy = score
          bestIdx = i
        }
      }
      if (bestIdx === -1) break

      const cx = bestIdx % sectorW
      const cy = Math.floor(bestIdx / sectorW)
      const dom = [...domains[bestIdx]!]
      const wList = dom.map((k) => contextualWeight(cx, cy, k))
      let totalW = 0
      for (const w of wList) totalW += w
      let pick = rng() * totalW
      let chosen = dom[0]!
      for (let j = 0; j < dom.length; j++) {
        pick -= wList[j]!
        if (pick <= 0) {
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
      pruneFragmentedSectors(sectors, sectorW, sectorH)
      return { sectors, usedFallback: false }
    }
  }

  // Deterministic safe fallback (guaranteed valid)
  return {
    usedFallback: true,
    sectors: Array.from({ length: sectorW * sectorH }, (_, i) => {
      const x = i % sectorW
      const y = Math.floor(i / sectorW)
      if (y <= 1 && x >= 5 && x <= 13) return 'PLATEAU'
      if (y === 2 && (x === 6 || x === 12)) return 'RAMP_S'
      if (x === 7 && (y === 4 || y === 6)) return 'WATER'
      if (x === 7 && y === 5) return 'BRIDGE_H'
      if (x >= 11 && y >= 4) return 'CREEP'
      if (y === 3 || y === 4) return 'ROAD'
      return 'GRASS'
    }),
  }
}

/**
 * Removes tiny connected islands (<= maxIslandSize vertices) of non-primary vertex kinds
 * outside locked ramp/bridge mouths so coastlines, cliff walls, and creep borders stay clean.
 */
function pruneTinyVertexIslands(
  vertices: EnvTileKind[],
  gridW: number,
  gridH: number,
  isLocked: (gx: number, gy: number) => boolean,
  maxIslandSize = 5,
): void {
  const targets: readonly EnvTileKind[] = ['hazard', 'cliff', 'accent']
  for (const kind of targets) {
    const seen = new Uint8Array(gridW * gridH)
    for (let gy = 0; gy < gridH; gy++) {
      for (let gx = 0; gx < gridW; gx++) {
        const startIdx = gy * gridW + gx
        if (seen[startIdx] || vertices[startIdx] !== kind) continue
        const comp: Array<[number, number]> = []
        const q: Array<[number, number]> = [[gx, gy]]
        seen[startIdx] = 1
        let touchesLocked = false
        while (q.length > 0) {
          const [cx, cy] = q.pop()!
          if (isLocked(cx, cy)) touchesLocked = true
          comp.push([cx, cy])
          for (const [dx, dy] of CARDINAL_DELTAS) {
            const nx = cx + dx
            const ny = cy + dy
            if (nx < 0 || nx >= gridW || ny < 0 || ny >= gridH) continue
            const ni = ny * gridW + nx
            if (!seen[ni] && vertices[ni] === kind) {
              seen[ni] = 1
              q.push([nx, ny])
            }
          }
        }
        if (!touchesLocked && comp.length <= maxIslandSize) {
          // Replace with majority surrounding non-kind vertex
          const counts = new Map<EnvTileKind, number>()
          for (const [cx, cy] of comp) {
            for (const [dx, dy] of CARDINAL_DELTAS) {
              const nx = cx + dx
              const ny = cy + dy
              if (nx < 0 || nx >= gridW || ny < 0 || ny >= gridH) continue
              const nb = vertices[ny * gridW + nx]!
              if (nb !== kind) counts.set(nb, (counts.get(nb) ?? 0) + 1)
            }
          }
          let best: EnvTileKind = 'primary'
          let bestC = -1
          for (const [k, c] of counts) {
            if (c > bestC) {
              bestC = c
              best = k
            }
          }
          for (const [cx, cy] of comp) vertices[cy * gridW + cx] = best
        }
      }
    }
  }
}

interface BiomeEcologyPools {
  readonly shoreline: readonly string[]
  readonly grove: readonly string[]
  readonly plateau: readonly string[]
  readonly creep: readonly string[]
  readonly roadFlank: readonly string[]
  readonly choke: string
}

const BIOME_ECOLOGY: Record<BiomeEntry['theme'], BiomeEcologyPools> = {
  temperate: {
    shoreline: ['brush-reeds', 'river-boulders'],
    grove: ['tree-pine', 'tree-oak', 'stump-mossy', 'fern-cluster', 'fallen-log'],
    plateau: ['rock-mossy', 'ruin-wall-moss', 'tree-pine'],
    creep: ['fallen-log', 'rock-mossy', 'stump-mossy'],
    roadFlank: ['wreck-tank', 'wreck-droppod', 'prop-crates'],
    choke: 'obstacle-rocks',
  },
  tundra: {
    shoreline: ['ice-crystal-cluster', 'ice-spire'],
    grove: ['tree-frost-pine', 'snow-drift', 'frozen-stump', 'rock-frozen'],
    plateau: ['tundra-cairn', 'ice-spire', 'ice-crystal-cluster', 'rock-frozen'],
    creep: ['rock-frozen', 'frozen-stump', 'snow-drift'],
    roadFlank: ['wreck-droppod', 'wreck-tank', 'prop-crates'],
    choke: 'obstacle-barricade',
  },
  volcanic: {
    shoreline: ['sulfur-chimney', 'lava-pool-crack', 'obsidian-spire'],
    grove: ['tree-charred', 'ash-crater', 'scorched-ribs', 'basalt-columns'],
    plateau: ['basalt-columns', 'basalt-arch', 'obsidian-spire'],
    creep: ['ash-crater', 'lava-pool-crack', 'scorched-ribs'],
    roadFlank: ['wreck-tank', 'wreck-droppod', 'prop-crates'],
    choke: 'obstacle-ribwall',
  },
  desert: {
    shoreline: ['tree-palm', 'dune-scrub'],
    grove: ['desert-cactus', 'dune-scrub', 'fossil-leviathan', 'buried-statue'],
    plateau: ['mesa-spire', 'ruin-obelisk', 'sun-brazier', 'ruin-arch'],
    creep: ['fossil-leviathan', 'buried-statue', 'dune-scrub'],
    roadFlank: ['wreck-droppod', 'prop-crates', 'wreck-tank'],
    choke: 'obstacle-pillar',
  },
}

export function generateWfcBattleMap(
  theme: BiomeEntry['theme'],
  preset: MapPresetId,
  seed: number,
  envObjects: readonly EnvObjectEntry[],
): GeneratedBattleMap {
  const sectorW = 15
  const sectorH = 8
  const { sectors, usedFallback } = solveMacroWfc(sectorW, sectorH, preset, seed)

  const patchStats: WfcPatchStats = {
    waterRegions: getComponentsOfKind(sectors, sectorW, sectorH, 'WATER', 'BRIDGE_H').length,
    plateauRegions: getComponentsOfKind(sectors, sectorW, sectorH, 'PLATEAU').length,
    creepRegions: getComponentsOfKind(sectors, sectorW, sectorH, 'CREEP').length,
  }

  const gridW = MAP_TILES_W + 1 // 61
  const gridH = MAP_TILES_H + 1 // 33
  const vertices: EnvTileKind[] = new Array(gridW * gridH).fill('primary')

  const ramps: RampPlacement[] = []
  const bridges: BridgePlacement[] = []
  const lockedZones: Array<{ x0: number; y0: number; x1: number; y1: number }> = []

  const sectorAt = (sx: number, sy: number): WfcSectorKind =>
    sectors[Math.max(0, Math.min(sectorH - 1, sy)) * sectorW + Math.max(0, Math.min(sectorW - 1, sx))]!

  // Track ramp & bridge exact tile alignments first so we flatten cliff/river edges cleanly
  for (let sy = 0; sy < sectorH; sy++) {
    for (let sx = 0; sx < sectorW; sx++) {
      const k = sectorAt(sx, sy)
      if (k === 'RAMP_S') {
        const tx = sx * 4
        const ty = sy * 4
        ramps.push({ dir: 'S', tx, ty })
        lockedZones.push({ x0: tx - 1, y0: ty - 2, x1: tx + 4, y1: ty + 3 })
      } else if (k === 'RAMP_W') {
        const tx = (sx + 1) * 4 - 1
        const ty = sy * 4
        ramps.push({ dir: 'W', tx, ty })
        lockedZones.push({ x0: tx - 2, y0: ty - 1, x1: tx + 3, y1: ty + 4 })
      } else if (k === 'BRIDGE_H') {
        const tx = sx * 4
        const ty = sy * 4 + 1
        bridges.push({ orientation: 'h', tx, ty })
        lockedZones.push({ x0: tx - 1, y0: ty - 1, x1: tx + 5, y1: ty + 3 })
      }
    }
  }

  const isLocked = (gx: number, gy: number) =>
    lockedZones.some((z) => gx >= z.x0 && gx <= z.x1 && gy >= z.y0 && gy <= z.y1)

  // Map Macro-WFC sectors -> 61x33 dual-grid vertices with smooth low-frequency contour wobble
  for (let gy = 0; gy < gridH; gy++) {
    for (let gx = 0; gx < gridW; gx++) {
      let sampleX = gx
      let sampleY = gy
      if (!isLocked(gx, gy)) {
        const jx = sampleSmoothNoise(gx / 6.5, gy / 6.5, seed + 101) * 0.92
        const jy = sampleSmoothNoise(gx / 6.5, gy / 6.5, seed + 211) * 0.92
        sampleX = Math.max(0, Math.min(MAP_TILES_W - 0.01, gx + jx))
        sampleY = Math.max(0, Math.min(MAP_TILES_H - 0.01, gy + jy))
      }
      const sx = Math.min(sectorW - 1, Math.floor(sampleX / 4))
      const sy = Math.min(sectorH - 1, Math.floor(sampleY / 4))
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

  // Enforce clean flat rims around every ramp mouth so Wang-16 cliff wall never overlaps ramp stairs
  for (const r of ramps) {
    if (r.dir === 'S') {
      for (let gx = r.tx; gx <= r.tx + 3; gx++) {
        if (gx < 0 || gx >= gridW) continue
        if (r.ty - 1 >= 0) vertices[(r.ty - 1) * gridW + gx] = 'cliff'
        if (r.ty >= 0 && r.ty < gridH) vertices[r.ty * gridW + gx] = 'cliff'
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

  // 2-pass morphological smoothing + micro-island pruning (smooth coastlines & cliff shelves)
  for (let pass = 0; pass < 2; pass++) {
    const smoothed = [...vertices]
    for (let gy = 1; gy < gridH - 1; gy++) {
      for (let gx = 1; gx < gridW - 1; gx++) {
        if (isLocked(gx, gy)) continue
        const cur = vertices[gy * gridW + gx]!
        const n = vertices[(gy - 1) * gridW + gx]!
        const s = vertices[(gy + 1) * gridW + gx]!
        const w = vertices[gy * gridW + (gx - 1)]!
        const e = vertices[gy * gridW + (gx + 1)]!
        const sameCount = [n, s, w, e].filter((k) => k === cur).length
        if (sameCount <= 1) {
          const counts = new Map<EnvTileKind, number>()
          for (const k of [n, s, w, e]) counts.set(k, (counts.get(k) ?? 0) + 1)
          let best = cur
          let bestC = 0
          for (const [k, c] of counts) {
            if (c > bestC) {
              bestC = c
              best = k
            }
          }
          smoothed[gy * gridW + gx] = best
        }
      }
    }
    for (let i = 0; i < vertices.length; i++) vertices[i] = smoothed[i]!
  }
  pruneTinyVertexIslands(vertices, gridW, gridH, isLocked, 5)

  // Compute animated interior hazard tiles + ground walkability mask
  const hazardTiles: Array<{ tx: number; ty: number; variant: number }> = []
  const walkable: boolean[] = new Array(MAP_TILES_W * MAP_TILES_H).fill(true)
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

  for (let ty = 0; ty < MAP_TILES_H; ty++) {
    for (let tx = 0; tx < MAP_TILES_W; tx++) {
      const c = [vAt(tx, ty), vAt(tx + 1, ty), vAt(tx, ty + 1), vAt(tx + 1, ty + 1)]
      const hCount = c.filter((k) => k === 'hazard').length
      const cliffCount = c.filter((k) => k === 'cliff').length
      if (hCount === 4 && !inBridge(tx, ty)) {
        const vr = hash2i(tx, ty, 811)
        const variant = vr > 0.88 ? 3 : vr > 0.62 ? 2 : vr > 0.34 ? 1 : 0
        hazardTiles.push({ tx, ty, variant })
      }
      const isWaterTile = hCount >= 2 && !inBridge(tx, ty)
      const isCliffWall = cliffCount > 0 && cliffCount < 4 && !inRamp(tx, ty)
      walkable[ty * MAP_TILES_W + tx] = !isWaterTile && !isCliffWall
    }
  }

  // Exact base anchors matching the pre-collapsed WFC home sectors
  const bases: BaseAnchor[] = [
    { faction: 'vanguard', x: 56, y: 144 },
    { faction: 'solaris', x: 420, y: 52 },
    { faction: 'kraxen', x: 422, y: 204 },
  ]

  // =========================================================================
  // WFC-RESPECTING ECOLOGICAL BIOME PROP PLACER
  // =========================================================================
  const objById = new Map(envObjects.map((o) => [o.id, o]))
  const props: PropPlacement[] = []
  const rng = mulberry32(seed * 31337 + 99)

  const tileKinds = (tx: number, ty: number): readonly EnvTileKind[] => [
    vAt(tx, ty),
    vAt(tx + 1, ty),
    vAt(tx, ty + 1),
    vAt(tx + 1, ty + 1),
  ]

  const isUniformTile = (tx: number, ty: number, kind: EnvTileKind): boolean =>
    tileKinds(tx, ty).every((k) => k === kind)

  const hasNeighborKind = (tx: number, ty: number, kind: EnvTileKind, radiusTiles: number): boolean => {
    for (let dy = -radiusTiles; dy <= radiusTiles; dy++) {
      for (let dx = -radiusTiles; dx <= radiusTiles; dx++) {
        if (dx === 0 && dy === 0) continue
        const gx = tx + dx
        const gy = ty + dy
        if (gx < 0 || gx >= gridW || gy < 0 || gy >= gridH) continue
        if (vAt(gx, gy) === kind) return true
      }
    }
    return false
  }

  /**
   * Verifies full multi-tile footprint clearance + WFC sector & surface rules.
   * Ensures NO biome prop ever straddles a cliff rim, blocks a ramp/bridge mouth,
   * floats in water, or violates its biome/WFC terrain zone.
   */
  const canPlaceProp = (
    o: EnvObjectEntry,
    rawPx: number,
    rawPy: number,
    zone: PropZone,
    minDistFromBases = 36,
    minPropSpacing = 17,
  ): boolean => {
    const px = Math.round(rawPx)
    const py = Math.round(rawPy)
    const halfW = Math.max(4, Math.floor(o.cellW / 2))
    const footH = Math.max(5, Math.min(10, Math.floor(o.cellH * 0.55)))
    const tx0 = Math.floor((px - halfW) / TILE_PX)
    const tx1 = Math.floor((px + halfW - 1) / TILE_PX)
    const ty0 = Math.floor((py - footH) / TILE_PX)
    const ty1 = Math.floor(py / TILE_PX)
    const cx = Math.floor(px / TILE_PX)
    const cy = Math.floor(py / TILE_PX)

    if (tx0 < 1 || tx1 >= MAP_TILES_W - 1 || ty0 < 1 || ty1 >= MAP_TILES_H - 1) return false

    // Check every footprint tile for walkability, zero cliff rim, zero water overlap, zero ramp/bridge apron
    let allPlateau = true
    let anyPlateau = false
    for (let ty = ty0; ty <= ty1; ty++) {
      for (let tx = tx0; tx <= tx1; tx++) {
        if (!walkable[ty * MAP_TILES_W + tx]) return false
        if (inBridge(tx, ty, 1) || inRamp(tx, ty, 1)) return false
        const ks = tileKinds(tx, ty)
        if (ks.some((k) => k === 'hazard')) return false
        const cCount = ks.filter((k) => k === 'cliff').length
        if (cCount > 0 && cCount < 4) return false // Never straddle a cliff lip!
        if (cCount === 4) anyPlateau = true
        else allPlateau = false
      }
    }
    // Never mix plateau and low ground under one prop footprint
    if (anyPlateau && !allPlateau) return false

    const sec = sectorAt(Math.floor(cx / 4), Math.floor(cy / 4))

    // Strict WFC ecological surface & sector checks
    if (zone === 'grove') {
      if (sec !== 'GRASS' || !isUniformTile(cx, cy, 'primary')) return false
    } else if (zone === 'shoreline') {
      if (allPlateau || (sec !== 'GRASS' && sec !== 'ROAD')) return false
      if (!hasNeighborKind(cx, cy, 'hazard', 2)) return false
    } else if (zone === 'plateau') {
      if (sec !== 'PLATEAU' || !allPlateau) return false
      // Keep inset from cliff rim by checking cardinal neighbors
      if (
        !isUniformTile(cx, cy, 'cliff') ||
        !isUniformTile(Math.max(0, cx - 1), cy, 'cliff') ||
        !isUniformTile(Math.min(MAP_TILES_W - 1, cx + 1), cy, 'cliff')
      ) {
        return false
      }
    } else if (zone === 'creep') {
      if (sec !== 'CREEP' || !isUniformTile(cx, cy, 'accent')) return false
    } else if (zone === 'road-flank') {
      if (allPlateau || sec === 'WATER' || sec === 'CREEP') return false
      if (!isUniformTile(cx, cy, 'primary') || !hasNeighborKind(cx, cy, 'secondary', 2)) return false
    } else if (zone === 'choke') {
      if (!isUniformTile(cx, cy, 'secondary')) return false
    }

    for (const b of bases) {
      if (Math.hypot(px - b.x, py - b.y) < minDistFromBases) return false
    }
    for (const p of props) {
      const pairMin = Math.max(minPropSpacing, Math.round((o.cellW + p.cellW) * 0.48))
      if (Math.hypot(px - p.x, py - p.y) < pairMin) return false
    }
    return true
  }

  const addProp = (id: string, rawPx: number, rawPy: number, zone: PropZone): boolean => {
    const o = objById.get(id)
    if (!o) return false
    const px = Math.round(rawPx)
    const py = Math.round(rawPy)
    const cx = Math.floor(px / TILE_PX)
    const cy = Math.floor(py / TILE_PX)
    props.push({
      id: o.id,
      sheet: o.sheet,
      stateMode: o.stateMode,
      cellW: o.cellW,
      cellH: o.cellH,
      frames: o.frames,
      x: px,
      y: py,
      phaseOffset: Math.floor(rng() * 10),
      sector: sectorAt(Math.floor(cx / 4), Math.floor(cy / 4)),
      zone,
    })
    return true
  }

  const existingPool = (ids: readonly string[]) => ids.filter((id) => objById.has(id))
  const eco = BIOME_ECOLOGY[theme]
  const shorelinePool = existingPool(eco.shoreline)
  const grovePool = existingPool(eco.grove)
  const plateauPool = existingPool(eco.plateau)
  const creepPool = existingPool(eco.creep)
  const roadFlankPool = existingPool(eco.roadFlank)

  // 1. Base Mineral Lines & Gas/Magma Vents (respecting WFC base pads)
  const minCoords: Array<[string, number, number]> = [
    ['mineral-blue', 22, 118],
    ['mineral-blue', 20, 138],
    [theme === 'volcanic' ? 'magma-vent' : 'gas-geyser', 28, 168],
    ['mineral-blue', 454, 34],
    ['mineral-blue', 456, 54],
    ['mineral-blue', 454, 186],
    ['mineral-blue', 456, 208],
    [theme === 'volcanic' ? 'magma-vent' : 'gas-geyser', 446, 232],
  ]
  for (const [id, x, y] of minCoords) {
    const o = objById.get(id)
    if (o && canPlaceProp(o, x, y, 'resource', 22, 15)) addProp(id, x, y, 'resource')
  }

  // 2. Strategic Neutral Objectives & Rich Gold Expansions
  const centerCandidates: Array<[string, number, number]> = [
    ['neutral-watchtower', 240, 128],
    ['neutral-shrine', 210, 120],
    ['mineral-gold', 196, 44],
    ['mineral-gold', 292, 212],
    ['neutral-medpad', 184, 198],
  ]
  for (const [id, x, y] of centerCandidates) {
    const o = objById.get(id)
    if (!o) continue
    for (let rad = 0; rad <= 48; rad += 8) {
      let placed = false
      for (let ang = 0; ang < 8; ang++) {
        const cx = x + Math.cos((ang * Math.PI) / 4) * rad
        const cy = y + Math.sin((ang * Math.PI) / 4) * rad
        if (canPlaceProp(o, cx, cy, 'objective', 42, 20)) {
          addProp(id, cx, cy, 'objective')
          placed = true
          break
        }
      }
      if (placed) break
    }
  }

  // 3. Destructible Choke Obstacle on midfield secondary road flank (1-2 max)
  const chokeObj = objById.get(eco.choke)
  if (chokeObj) {
    let chokes = 0
    for (let i = 0; i < 24 && chokes < 1; i++) {
      const px = 148 + rng() * 184
      const py = 44 + rng() * 168
      if (canPlaceProp(chokeObj, px, py, 'choke', 56, 24)) {
        addProp(chokeObj.id, px, py, 'choke')
        chokes++
      }
    }
  }

  // 4. WFC Shoreline Ecology (reeds, river cobbles, palms, frost crystals, sulfur chimneys hugging water/lava!)
  if (shorelinePool.length > 0) {
    const shoreCandidates: Array<[number, number]> = []
    for (let ty = 2; ty < MAP_TILES_H - 2; ty++) {
      for (let tx = 2; tx < MAP_TILES_W - 2; tx++) {
        if (walkable[ty * MAP_TILES_W + tx] && hasNeighborKind(tx, ty, 'hazard', 2)) {
          shoreCandidates.push([tx * TILE_PX + 4, ty * TILE_PX + 5])
        }
      }
    }
    let placedShore = 0
    for (let i = 0; i < 60 && placedShore < 6 && shoreCandidates.length > 0; i++) {
      const [px, py] = shoreCandidates[Math.floor(rng() * shoreCandidates.length)]!
      const id = shorelinePool[Math.floor(rng() * shorelinePool.length)]!
      const o = objById.get(id)!
      if (canPlaceProp(o, px, py, 'shoreline', 38, 15)) {
        addProp(id, px, py, 'shoreline')
        placedShore++
      }
    }
  }

  // 5. WFC Plateau Landmarks (obelisks, mesa spires, sun braziers, cairns, basalt columns strictly on interior PLATEAU!)
  if (plateauPool.length > 0) {
    const platCandidates: Array<[number, number]> = []
    for (let ty = 2; ty < MAP_TILES_H - 2; ty++) {
      for (let tx = 2; tx < MAP_TILES_W - 2; tx++) {
        if (isUniformTile(tx, ty, 'cliff')) {
          platCandidates.push([tx * TILE_PX + 4, ty * TILE_PX + 5])
        }
      }
    }
    let placedPlat = 0
    for (let i = 0; i < 60 && placedPlat < 6 && platCandidates.length > 0; i++) {
      const [px, py] = platCandidates[Math.floor(rng() * platCandidates.length)]!
      const id = plateauPool[Math.floor(rng() * plateauPool.length)]!
      const o = objById.get(id)!
      if (canPlaceProp(o, px, py, 'plateau', 40, 20)) {
        addProp(id, px, py, 'plateau')
        placedPlat++
      }
    }
  }

  // 6. WFC Clustered Groves on interior GRASS (2-3 organic flora clusters rather than random confetti!)
  if (grovePool.length > 0) {
    let grovesPlaced = 0
    for (let g = 0; g < 45 && grovesPlaced < 4 && props.length < 36; g++) {
      const anchorX = 32 + rng() * (WORLD_W - 64)
      const anchorY = 24 + rng() * (WORLD_H - 48)
      const leadId = grovePool[Math.floor(rng() * grovePool.length)]!
      const leadObj = objById.get(leadId)!
      if (!canPlaceProp(leadObj, anchorX, anchorY, 'grove', 42, 18)) continue
      addProp(leadId, anchorX, anchorY, 'grove')
      grovesPlaced++

      // Cluster 2-3 companion flora elements organically around this grove anchor
      const companions = 2 + Math.floor(rng() * 2)
      let added = 0
      for (let k = 0; k < 14 && added < companions && props.length < 38; k++) {
        const ang = rng() * Math.PI * 2
        const dist = 14 + rng() * 14
        const cx = anchorX + Math.cos(ang) * dist
        const cy = anchorY + Math.sin(ang) * dist
        const compId = grovePool[Math.floor(rng() * grovePool.length)]!
        const compObj = objById.get(compId)!
        if (canPlaceProp(compObj, cx, cy, 'grove', 38, 13)) {
          addProp(compId, cx, cy, 'grove')
          added++
        }
      }
    }
  }

  // 7. WFC Road-Flank Battlefield Wreckage (2-3 props flanking the central road without blocking it)
  if (roadFlankPool.length > 0) {
    let placedRoad = 0
    for (let i = 0; i < 45 && placedRoad < 3; i++) {
      const px = 80 + rng() * (WORLD_W - 160)
      const py = 36 + rng() * (WORLD_H - 72)
      const id = roadFlankPool[Math.floor(rng() * roadFlankPool.length)]!
      const o = objById.get(id)!
      if (canPlaceProp(o, px, py, 'road-flank', 44, 22)) {
        addProp(id, px, py, 'road-flank')
        placedRoad++
      }
    }
  }

  // 8. WFC Creep / Accent Zone Props (2-3 props strictly inside SE creep/accent region)
  if (creepPool.length > 0) {
    let placedCreep = 0
    for (let i = 0; i < 40 && placedCreep < 3; i++) {
      const px = WORLD_W * 0.6 + rng() * (WORLD_W * 0.35)
      const py = WORLD_H * 0.45 + rng() * (WORLD_H * 0.48)
      const id = creepPool[Math.floor(rng() * creepPool.length)]!
      const o = objById.get(id)!
      if (canPlaceProp(o, px, py, 'creep', 38, 18)) {
        addProp(id, px, py, 'creep')
        placedCreep++
      }
    }
  }

  return {
    seed,
    preset,
    theme,
    usedFallback,
    sectorW,
    sectorH,
    sectors,
    patchStats,
    gridW,
    gridH,
    vertices,
    ramps,
    bridges,
    hazardTiles,
    walkable,
    props,
    bases,
  }
}

/**
 * Bakes Layer-0 (Wang-16 ground transitions), Layer-1 (Alpha cliffs & plateau interior),
 * and Layer-2 (aligned 4-way ramps & steel truss bridges) onto a crisp offscreen canvas.
 */
export function bakeTerrainToCanvas(
  map: GeneratedBattleMap,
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

  const at = (gx: number, gy: number): EnvTileKind => map.vertices[gy * map.gridW + gx]!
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

      const vr = hash2i(tx, ty, 313)
      const v = vr < 0.5 ? 0 : vr < 0.72 ? 1 : vr < 0.88 ? 2 : 3
      const maskOf = (k: EnvTileKind) =>
        (nw === k ? 1 : 0) | (ne === k ? 2 : 0) | (sw === k ? 4 : 0) | (se === k ? 8 : 0)

      // Pass 1 — Layer 0: Edge-exact Wang-16 Ground Transitions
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
            const fl = hash2i(tx, ty, 77)
            if (fl > 0.91) drawAtlas(14 + (v & 1), 1, tx, ty)
            else drawAtlas(4 + v, 0, tx, ty)
          } else if (pMask > 0) {
            drawAtlas(pMask, 2, tx, ty)
          } else {
            const cr = hash2i(tx, ty, 505)
            if (cr > 0.95) drawAtlas(11 + (v % 3), 1, tx, ty)
            else drawAtlas(v, 0, tx, ty)
          }
        }
      }

      // Pass 2 — Layer 1: Alpha-Transparent High-Ground Plateaus & Cliffs (Row 6)
      const cMask =
        (raw[0] === 'cliff' ? 1 : 0) |
        (raw[1] === 'cliff' ? 2 : 0) |
        (raw[2] === 'cliff' ? 4 : 0) |
        (raw[3] === 'cliff' ? 8 : 0)
      if (cMask === 15) {
        const acc = hash2i(tx, ty, 41)
        if (acc > 0.85) drawAtlas(4 + (v & 3), 1, tx, ty)
        else drawAtlas(12 + v, 0, tx, ty)
      } else if (cMask > 0) {
        drawAtlas(cMask, 6, tx, ty)
      }
    }
  }

  // Pass 3 — Aligned 4-Way Ramps & Steel Truss Bridges
  for (const r of map.ramps) {
    const img = ramps[r.dir]
    if (img) ctx.drawImage(img, r.tx * TILE_PX, r.ty * TILE_PX)
  }
  for (const b of map.bridges) {
    if (b.orientation === 'h' && bridgeH) {
      ctx.drawImage(bridgeH, 0, 0, TILE_PX, 16, b.tx * TILE_PX, b.ty * TILE_PX, TILE_PX, 16)
      ctx.drawImage(bridgeH, TILE_PX, 0, TILE_PX, 16, (b.tx + 1) * TILE_PX, b.ty * TILE_PX, TILE_PX, 16)
      ctx.drawImage(bridgeH, TILE_PX, 0, TILE_PX, 16, (b.tx + 2) * TILE_PX, b.ty * TILE_PX, TILE_PX, 16)
      ctx.drawImage(bridgeH, TILE_PX * 2, 0, TILE_PX, 16, (b.tx + 3) * TILE_PX, b.ty * TILE_PX, TILE_PX, 16)
    } else if (b.orientation === 'v' && bridgeV) {
      ctx.drawImage(bridgeV, b.tx * TILE_PX, b.ty * TILE_PX)
    }
  }

  return canvas
}

export function isWalkableGround(map: GeneratedBattleMap, px: number, py: number): boolean {
  const tx = Math.floor(px / TILE_PX)
  const ty = Math.floor(py / TILE_PX)
  if (tx < 0 || tx >= MAP_TILES_W || ty < 0 || ty >= MAP_TILES_H) return false
  return map.walkable[ty * MAP_TILES_W + tx] ?? false
}
