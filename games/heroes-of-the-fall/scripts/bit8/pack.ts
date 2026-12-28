import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { decodeIndexedPng, type IndexedImage } from './png.ts'

/** Reader for a `run-pixel-pack/1` folder. It parses and checks the metadata at the boundary. */
export type DirName =
  | 'N' | 'NNE' | 'NE' | 'ENE' | 'E' | 'ESE' | 'SE' | 'SSE'
  | 'S' | 'SSW' | 'SW' | 'WSW' | 'W' | 'WNW' | 'NW' | 'NNW'
export type DirSet = 'd1' | 'd8' | 'd16'

/** Row order that the `run-pixel-pack/1` schema gives to each `dirs` value. */
export const DIR_ORDER: Readonly<Record<DirSet, readonly DirName[]>> = {
  d1: ['S'],
  d8: ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'],
  d16: ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'],
}

export type Offset = readonly [number, number]

export interface Clip {
  readonly name: string
  readonly frames: number
  readonly loop: 'loop' | 'once' | 'hold'
  readonly ticks: readonly number[]
  /** Ground distance of one full walk clip, in 1/256 px. */
  readonly stridePx256?: number
  readonly block: { readonly page: number; readonly col: number; readonly row: number }
  readonly events?: readonly { readonly frame: number; readonly name: string }[]
  readonly sockets?: Readonly<Record<string, readonly (readonly Offset[])[]>>
}

export interface Mount {
  readonly accepts: string
  readonly socket?: string
  readonly bodyDirForAim: readonly number[]
  readonly zByAim: readonly number[]
}

export type TrackRole = 'base' | 'outline' | 'shadow' | 'emissive'

export interface Entity {
  readonly id: string
  readonly archetype: string
  readonly dirs: DirSet
  readonly cell: { readonly w: number; readonly h: number }
  readonly anchor: { readonly x: number; readonly y: number }
  readonly clips: readonly Clip[]
  readonly mounts?: Readonly<Record<string, Mount>>
  readonly tracks: readonly { readonly role: TrackRole; readonly pages: readonly string[] }[]
}

export interface Ramp {
  readonly indices: readonly number[]
  readonly class: { readonly receivesShadow: boolean }
}

export interface Palette {
  readonly colors: readonly string[]
  readonly ramps: Readonly<Record<string, Ramp>>
  readonly remapGroups: Readonly<
    Record<string, { readonly ramps: readonly string[]; readonly variants: Readonly<Record<string, readonly string[]>> }>
  >
}

/** One ground layer of a stack. Its `order` is correct for the full stack; the `order` of a material is not. */
export interface StackLayer {
  readonly pack: string
  readonly terrainSet: string
  readonly material: string
  readonly order: number
}

export interface TerrainBiome {
  readonly id: string
  readonly materials: readonly {
    readonly id: string
    readonly materialCode: number
    readonly order: number
    readonly ramp: string
    readonly walk: boolean
  }[]
  readonly layers: readonly { readonly material: string; readonly sheet: string; readonly ownership: string; readonly variants: number }[]
  readonly stacks?: readonly { readonly id: string; readonly layers: readonly StackLayer[] }[]
  readonly cliffs?: { readonly faceSheet: string; readonly rampSheet: string; readonly shadowSheet: string }
}

export interface Pack {
  readonly slug: string
  readonly entities: ReadonlyMap<string, Entity>
  readonly palette: Palette
  readonly paletteVariants: Readonly<Record<string, Palette>>
  readonly terrain: readonly TerrainBiome[]
  readonly image: (path: string) => IndexedImage
}

const SCHEMA = 'run-pixel-pack/1'

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

function readJson(path: string): Record<string, unknown> {
  const raw: unknown = JSON.parse(readFileSync(path, 'utf8'))
  if (!isRecord(raw) || raw.schema !== SCHEMA) throw new Error(`${path}: schema is not ${SCHEMA}`)
  return raw
}

/** Check one entity. A wrong frame count, anchor, socket table or direction set is an error. */
export function checkEntity(raw: unknown, label: string): Entity {
  if (!isRecord(raw)) throw new Error(`${label}: entity is not an object`)
  const e: Entity = raw as unknown as Entity
  const at = `${label}/${e.id}`
  if (!(e.dirs in DIR_ORDER)) throw new Error(`${at}: unknown direction set ${String(e.dirs)}`)
  const rows = DIR_ORDER[e.dirs].length
  const { anchor, cell } = e
  if (!Number.isInteger(anchor?.x) || !Number.isInteger(anchor?.y)) throw new Error(`${at}: anchor is not an integer point`)
  if (anchor.x < 0 || anchor.y < 0 || anchor.x >= cell.w || anchor.y >= cell.h) {
    throw new Error(`${at}: anchor ${anchor.x},${anchor.y} is out of the ${cell.w}x${cell.h} cell`)
  }
  if (!Array.isArray(e.clips) || e.clips.length === 0) throw new Error(`${at}: no clips`)
  for (const c of e.clips) {
    if (c.ticks.length !== c.frames) throw new Error(`${at}/${c.name}: ${c.frames} frames but ${c.ticks.length} tick values`)
    for (const ev of c.events ?? []) {
      if (ev.frame < 0 || ev.frame >= c.frames) throw new Error(`${at}/${c.name}: event ${ev.name} is at frame ${ev.frame} of ${c.frames}`)
    }
    for (const [name, table] of Object.entries<readonly (readonly Offset[])[]>(c.sockets ?? {})) {
      if (table.length !== rows || table.some((r) => r.length !== c.frames)) {
        throw new Error(`${at}/${c.name}: socket ${name} is not a ${rows}x${c.frames} table`)
      }
    }
  }
  return e
}

/** Folder with `meta/pack.json`: the folder itself in a fresh bake, or `2D/<name>` in the asset repository. */
function packRoot(dir: string): string | null {
  if (existsSync(join(dir, 'meta/pack.json'))) return dir
  if (!existsSync(join(dir, '2D'))) return null
  const inner = readdirSync(join(dir, '2D')).filter((n) => existsSync(join(dir, '2D', n, 'meta/pack.json')))
  if (inner.length > 1) throw new Error(`${dir}: expected one 2D pack folder, found ${inner.length}`)
  return inner[0] ? join(dir, '2D', inner[0]) : null
}

export function loadPack(dir: string, slug: string): Pack {
  const root = packRoot(dir)
  if (!root) throw new Error(`${dir}: no pack folder`)
  const meta = readJson(join(root, 'meta/pack.json')) as unknown as { palette: Palette; paletteVariants?: Record<string, Palette> }
  const list = readJson(join(root, 'meta/entities.json')).entities
  const terrain = readJson(join(root, 'meta/terrain.json')).terrain
  if (!Array.isArray(list) || !Array.isArray(terrain)) throw new Error(`${root}: entities or terrain is not a list`)
  const entities = new Map<string, Entity>()
  for (const raw of list) {
    const e = checkEntity(raw, slug)
    entities.set(e.id, e)
  }
  const images = new Map<string, IndexedImage>()
  return {
    slug,
    entities,
    palette: meta.palette,
    paletteVariants: meta.paletteVariants ?? {},
    terrain: terrain as TerrainBiome[],
    image: (path) => {
      let img = images.get(path)
      if (!img) {
        img = decodeIndexedPng(readFileSync(join(root, path)), `${slug}/${path}`)
        images.set(path, img)
      }
      return img
    },
  }
}

/** Find a pack in the given roots. The first root that holds the pack wins. */
export function packLibrary(roots: readonly string[]): (slug: string) => Pack | null {
  const cache = new Map<string, Pack | null>()
  return (slug) => {
    let hit = cache.get(slug)
    if (hit === undefined) {
      const dir = roots.map((r) => join(r, slug)).find((d) => packRoot(d) !== null)
      hit = dir ? loadPack(dir, slug) : null
      cache.set(slug, hit)
    }
    return hit
  }
}
