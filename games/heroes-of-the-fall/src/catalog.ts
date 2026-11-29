import { resolveAssetUrl } from './assetSource'
import { LEAF_2D, LEAF_UI } from './pins'

export type Dir8 = 'N' | 'NE' | 'E' | 'SE' | 'S' | 'SW' | 'W' | 'NW'
export const DIRS_8: readonly Dir8[] = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW']

export type FactionId = 'vanguard' | 'kraxen' | 'solaris' | 'eldritch' | 'neutral'
export type PlanetThemeId = 'temperate' | 'tundra' | 'volcanic' | 'desert'

export interface RosterUnitEntry {
  readonly id: string
  readonly name: string
  readonly faction: FactionId
  readonly role: string
  readonly layer: 'ground' | 'air'
  readonly twoLayer: boolean
  readonly cellW: number
  readonly cellH: number
  readonly cols: number
  readonly sheet: string
  readonly hullSheet?: string
  readonly turretSheet?: string
  readonly shadowSheet?: string
  readonly muzzleCell8?: Record<Dir8, readonly [number, number]>
}

export interface BuildingEntry {
  readonly id: string
  readonly name: string
  readonly faction: string
  readonly role: string
  readonly width: number
  readonly height: number
  readonly anchorX: number
  readonly anchorY: number
  readonly idleSheet: string
  readonly stateSheet?: string
  readonly stateCellW?: number
  readonly stateCellH?: number
  readonly stateAnchorX?: number
  readonly stateAnchorY?: number
}

export interface BiomeEntry {
  readonly theme: PlanetThemeId
  readonly label: string
  readonly atlas: string
  readonly hazardAnim: string
  readonly bridgeH: string
  readonly bridgeV: string
  readonly ramps: Record<'N' | 'S' | 'E' | 'W', string>
}

export interface EnvObjectEntry {
  readonly id: string
  readonly name: string
  readonly category: 'resource' | 'obstacle' | 'objective' | 'flora' | 'wreckage'
  readonly biome: string
  readonly stateMode: string
  readonly blocksMovement: boolean
  readonly blocksVision: boolean
  readonly cellW: number
  readonly cellH: number
  readonly frames: number
  readonly sheet: string
}

export interface HotfCatalog {
  readonly unitsById: ReadonlyMap<string, RosterUnitEntry>
  readonly buildingsById: ReadonlyMap<string, BuildingEntry>
  readonly biomes: readonly BiomeEntry[]
  readonly objects: readonly EnvObjectEntry[]
  readonly objectsById: ReadonlyMap<string, EnvObjectEntry>
  readonly hasEldritchPack: boolean
}

async function fetchJson<T>(leafId: string, path: string): Promise<T> {
  const url = await resolveAssetUrl({ leafId, path })
  const res = await fetch(url)
  if (!res.ok) throw new Error(`HTTP ${res.status} loading ${leafId}/${path}`)
  return (await res.json()) as T
}

export async function loadHotfCatalog(): Promise<HotfCatalog> {
  const [rawUnits, rawBuildings, rawEnv] = await Promise.all([
    fetchJson<RosterUnitEntry[]>(LEAF_2D, 'units/roster-manifest.json'),
    fetchJson<{ buildings: BuildingEntry[] }>(LEAF_2D, 'buildings/buildings-manifest.json'),
    fetchJson<{ biomes: BiomeEntry[]; objects: EnvObjectEntry[]; neutrals: RosterUnitEntry[] }>(
      LEAF_2D,
      'environment/env-manifest.json',
    ),
  ])

  const unitsById = new Map<string, RosterUnitEntry>()
  for (const u of rawUnits) {
    unitsById.set(u.id, {
      ...u,
      sheet: u.sheet.startsWith('units/') ? u.sheet : `units/${u.sheet}`,
      hullSheet: u.hullSheet ? (u.hullSheet.startsWith('units/') ? u.hullSheet : `units/${u.hullSheet}`) : undefined,
      turretSheet: u.turretSheet ? (u.turretSheet.startsWith('units/') ? u.turretSheet : `units/${u.turretSheet}`) : undefined,
      shadowSheet: u.shadowSheet ? (u.shadowSheet.startsWith('units/') ? u.shadowSheet : `units/${u.shadowSheet}`) : undefined,
    })
  }
  for (const n of rawEnv.neutrals) {
    unitsById.set(n.id, {
      ...n,
      faction: 'neutral',
      sheet: `environment/${n.sheet}`,
      hullSheet: n.hullSheet ? `environment/${n.hullSheet}` : undefined,
      turretSheet: n.turretSheet ? `environment/${n.turretSheet}` : undefined,
      shadowSheet: n.shadowSheet ? `environment/${n.shadowSheet}` : undefined,
    })
  }

  const buildingsById = new Map<string, BuildingEntry>()
  for (const b of rawBuildings.buildings) {
    buildingsById.set(b.id, {
      ...b,
      idleSheet: `buildings/${b.idleSheet}`,
      stateSheet: b.stateSheet ? `buildings/${b.stateSheet}` : undefined,
    })
  }

  const biomes: BiomeEntry[] = rawEnv.biomes.map((b) => ({
    ...b,
    atlas: `environment/${b.atlas}`,
    hazardAnim: `environment/${b.hazardAnim}`,
    bridgeH: `environment/${b.bridgeH}`,
    bridgeV: `environment/${b.bridgeV}`,
    ramps: {
      N: `environment/${b.ramps.N}`,
      S: `environment/${b.ramps.S}`,
      E: `environment/${b.ramps.E}`,
      W: `environment/${b.ramps.W}`,
    },
  }))

  const objects: EnvObjectEntry[] = rawEnv.objects.map((o) => ({
    ...o,
    sheet: `environment/${o.sheet}`,
  }))
  const objectsById = new Map(objects.map((o) => [o.id, o]))

  return {
    unitsById,
    buildingsById,
    biomes,
    objects,
    objectsById,
    hasEldritchPack: unitsById.has('E01') && buildingsById.has('eldritch-monolith'),
  }
}

export const UI_ASSET_PATHS = [
  'selection-rings/sel-sm.png',
  'selection-rings/sel-md.png',
  'selection-rings/sel-lg.png',
  'selection-rings/sel-bldg.png',
  'markers/order-move-ping.png',
  'markers/order-attack-ping.png',
  'markers/rally-flag.png',
  'cursors/cursor-default.png',
  'cursors/cursor-move.png',
  'cursors/cursor-attack.png',
  'cursors/cursor-ability.png',
  'cursors/cursor-repair.png',
  'cursors/cursor-invalid.png',
] as const

export { LEAF_2D, LEAF_UI }
