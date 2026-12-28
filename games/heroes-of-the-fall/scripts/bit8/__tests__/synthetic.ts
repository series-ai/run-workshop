import type { Clip, DirSet, Entity, Offset, Pack } from '../pack.ts'
import { DIR_ORDER } from '../pack.ts'

/** Small packs in memory. Each frame has its own color, so a test can see which frame the exporter used. */
export const CELL = 8
export const ANCHOR = { x: 3, y: 6 } as const

/** Palette index of a frame. Index 0 is empty. */
export const inkOf = (row: number, col: number): number => 1 + row * 8 + col

export const colorOf = (index: number): number => (((index << 24) | (index << 16) | (index << 8) | 0xff) >>> 0)

const COLORS = Array.from({ length: 256 }, (_, i) => `#${i.toString(16).padStart(2, '0').repeat(3)}`)

interface ClipSpec {
  readonly name: string
  readonly frames: number
  readonly contact?: number
  readonly stride?: number
  readonly sockets?: Readonly<Record<string, (row: number, frame: number) => Offset>>
}

export function entity(id: string, dirs: DirSet, specs: readonly ClipSpec[], extra: Partial<Entity> = {}): Entity {
  let col = 0
  const rows = DIR_ORDER[dirs].length
  const clips = specs.map((s): Clip => {
    const clip: Clip = {
      name: s.name,
      frames: s.frames,
      loop: s.name === 'death' ? 'hold' : 'loop',
      ticks: Array.from({ length: s.frames }, () => 6),
      block: { page: 0, col, row: 0 },
      ...(s.stride === undefined ? {} : { stridePx256: s.stride }),
      ...(s.contact === undefined ? {} : { events: [{ frame: s.contact, name: 'contact' }] }),
      sockets: Object.fromEntries(
        Object.entries(s.sockets ?? {}).map(([name, at]) => [
          name,
          Array.from({ length: rows }, (_, r) => Array.from({ length: s.frames }, (_, f) => at(r, f))),
        ]),
      ),
    }
    col += s.frames
    return clip
  })
  return {
    id,
    archetype: 'unit',
    dirs,
    cell: { w: CELL, h: CELL },
    anchor: ANCHOR,
    clips,
    tracks: [{ role: 'base', pages: [`${id}.png`] }],
    ...extra,
  }
}

/** Each frame is one 2x2 block with its bottom left pixel on the anchor. */
export function pack(slug: string, entities: readonly Entity[]): Pack {
  const byId = new Map(entities.map((e) => [e.id, e]))
  return {
    slug,
    entities: byId,
    palette: { colors: COLORS, ramps: {}, remapGroups: {} },
    paletteVariants: {},
    terrain: [],
    image: (path) => {
      const e = byId.get(path.replace('.png', ''))
      if (!e) throw new Error(`No image ${path}`)
      const cols = e.clips.reduce((n, c) => n + c.frames, 0)
      const rows = DIR_ORDER[e.dirs].length
      const w = cols * CELL
      const data = new Uint8Array(w * rows * CELL)
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          for (const [dx, dy] of [[0, 0], [1, 0], [0, -1], [1, -1]] as const) {
            data[(r * CELL + ANCHOR.y + dy) * w + c * CELL + ANCHOR.x + dx] = inkOf(r, c)
          }
        }
      }
      return { w, h: rows * CELL, data }
    },
  }
}
