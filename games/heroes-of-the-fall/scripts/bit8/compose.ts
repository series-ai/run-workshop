import type { ArtSource, SpriteSpec } from './config.ts'
import { DIR_ORDER, type Clip, type Entity, type Offset, type Pack, type Palette, type TrackRole } from './pack.ts'

/** The 8 directions of the game. `SimUnit.hullDir` and `turretDir` are indices in this list. */
export const GAME_DIRS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'] as const

/** Shadow ink: a dark neutral at the `fallbackAlpha` of the pack style. */
const SHADOW = 0x0a0c1a59
/** Half of the work area for one frame. The origin is the anchor of the sprite. */
const HALF = 104
const SIDE = HALF * 2

export interface ComposedClip {
  readonly name: string
  readonly ticks: readonly number[]
  readonly loop: Clip['loop']
  /** Frame that has the contact event of an attack. */
  readonly contact: number
  /** Ground distance of one full walk clip, in pixels. Other clips have none. */
  readonly stride?: number
}

/** A grid of frames: one row for each direction, clips from left to right, all cells the same size. */
export interface FrameGrid {
  readonly cellW: number
  readonly cellH: number
  /** Anchor in the cell. It can be out of the cell when no pixel is near it. */
  readonly ax: number
  readonly ay: number
  readonly cols: number
  readonly rows: number
  /** `0xRRGGBBAA` for each pixel, row by row over the full grid. */
  readonly data: Uint32Array
}

export interface ComposedSprite {
  readonly clips: readonly ComposedClip[]
  readonly body: FrameGrid
  readonly shadow: FrameGrid | null
  /** Socket of the turret for `[direction][column]`, from the anchor. */
  readonly mount: readonly (readonly Offset[])[] | null
  /** Muzzle for each direction at the contact frame, from the anchor. */
  readonly muzzle: readonly Offset[] | null
}

export class MissingArtError extends Error {}

/** Without a stride the feet slide on the ground, so a walk clip must have one. */
function strideOf(parts: readonly Clip[], label: string): number {
  return parts.reduce((sum, { name, stridePx256: s }) => {
    if (s === undefined || !Number.isInteger(s) || s <= 0) throw new Error(`${label}/${name}: the walk clip has no stride`)
    return sum + s / 256
  }, 0)
}

/** Row of each game direction in a sheet. The order comes from the direction set of the entity. */
export function dirRows(entity: Pick<Entity, 'id' | 'dirs'>): readonly number[] {
  if (entity.dirs === 'd1') return [0]
  const order = DIR_ORDER[entity.dirs]
  return GAME_DIRS.map((d) => {
    const row = order.indexOf(d)
    if (row < 0) throw new Error(`${entity.id}: ${entity.dirs} has no row for ${d}`)
    return row
  })
}

function colorTable(palette: Palette, { remap, recolor }: Pick<ArtSource, 'remap' | 'recolor'>, label: string): Uint32Array {
  for (const from of Object.keys(recolor ?? {})) if (!palette.colors.includes(from)) throw new Error(`${label}: the palette has no color ${from}`)
  const rgba = Uint32Array.from(palette.colors, (hex, i) => (i === 0 ? 0 : ((parseInt((recolor?.[hex] ?? hex).slice(1), 16) << 8) | 0xff) >>> 0))
  if (!remap) return rgba
  const group = palette.remapGroups[remap.group]
  const target = group?.variants[remap.variant]
  if (!group || !target) throw new Error(`${label}: no palette variant ${remap.group}/${remap.variant}`)
  const out = rgba.slice()
  group.ramps.forEach((from, i) => {
    const a = palette.ramps[from]?.indices
    const b = palette.ramps[target[i] ?? '']?.indices
    if (!a || !b || a.length !== b.length) throw new Error(`${label}: ramp ${from} does not match ${target[i]}`)
    a.forEach((index, k) => (out[index] = rgba[b[k]!]!))
  })
  return out
}

interface Layer {
  readonly pack: Pack
  readonly entity: Entity
  readonly colors: Uint32Array
}

function layerOf(pack: Pack, asset: string, look: Pick<ArtSource, 'remap' | 'recolor'>): Layer {
  const entity = pack.entities.get(asset)
  if (!entity) throw new MissingArtError(`${pack.slug} has no ${asset}`)
  return { pack, entity, colors: colorTable(pack.palette, look, `${pack.slug}/${asset}`) }
}

function clipOf(entity: Entity, name: string, label: string): Clip {
  const clip = entity.clips.find((c) => c.name === name)
  if (!clip) throw new Error(`${label}: ${entity.id} has no clip ${name}`)
  return clip
}

function blit(out: Uint32Array, l: Layer, role: TrackRole, clip: Clip, row: number, frame: number, ox: number, oy: number): void {
  const track = l.entity.tracks.find((t) => t.role === role)
  if (!track) return
  const path = track.pages[clip.block.page]
  if (!path) throw new Error(`${l.entity.id}/${clip.name}: ${role} has no page ${clip.block.page}`)
  const img = l.pack.image(path)
  const { w, h } = l.entity.cell
  const sx = (clip.block.col + frame) * w
  const sy = (clip.block.row + row) * h
  if (sx + w > img.w || sy + h > img.h) throw new Error(`${path}: frame ${frame}, row ${row} is out of the ${img.w}x${img.h} sheet`)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const v = img.data[(sy + y) * img.w + sx + x]!
      if (v === 0) continue
      const px = HALF + ox - l.entity.anchor.x + x
      const py = HALF + oy - l.entity.anchor.y + y
      if (px < 0 || py < 0 || px >= SIDE || py >= SIDE) throw new Error(`${l.entity.id}: pixel ${px},${py} is out of the work area`)
      const color = role === 'shadow' ? SHADOW : l.colors[v]
      if (color === undefined) throw new Error(`${path}: palette has no color ${v}`)
      out[py * SIDE + px] = color
    }
  }
}

/** Cut all frames to the smallest cell that holds each of them, so one anchor is correct for all. */
export function trimGrid(frames: readonly (readonly Uint32Array[])[]): FrameGrid | null {
  let x0 = SIDE
  let y0 = SIDE
  let x1 = -1
  let y1 = -1
  for (const row of frames) {
    for (const f of row) {
      for (let i = 0; i < f.length; i++) {
        if (f[i] === 0) continue
        const x = i % SIDE
        const y = (i / SIDE) | 0
        if (x < x0) x0 = x
        if (x > x1) x1 = x
        if (y < y0) y0 = y
        if (y > y1) y1 = y
      }
    }
  }
  if (x1 < 0) return null
  const cellW = x1 - x0 + 1
  const cellH = y1 - y0 + 1
  const rows = frames.length
  const cols = frames[0]!.length
  const data = new Uint32Array(cellW * cols * cellH * rows)
  frames.forEach((row, r) =>
    row.forEach((f, c) => {
      for (let y = 0; y < cellH; y++) {
        const from = (y0 + y) * SIDE + x0
        data.set(f.subarray(from, from + cellW), (r * cellH + y) * cellW * cols + c * cellW)
      }
    }),
  )
  return { cellW, cellH, ax: HALF - x0, ay: HALF - y0, cols, rows, data }
}

function decalSprite(pack: Pack, asset: string): ComposedSprite {
  const img = pack.image(`decals/${asset}.png`)
  const colors = colorTable(pack.palette, {}, asset)
  const data = Uint32Array.from(img.data, (v) => colors[v]!)
  return {
    clips: [{ name: 'idle', ticks: [60], loop: 'loop', contact: 0 }],
    body: { cellW: img.w, cellH: img.h, ax: img.w >> 1, ay: img.h >> 1, cols: 1, rows: 1, data },
    shadow: null,
    mount: null,
    muzzle: null,
  }
}

/** Draw one sprite: outline under base, hand weapon in or behind the body, shadow in its own grid. */
export function composeSprite(
  spec: Pick<SpriteSpec, 'id' | 'needs' | 'aims'>,
  art: ArtSource,
  find: (slug: string) => Pack | null,
  mountName?: string,
): ComposedSprite {
  const packOf = (slug: string): Pack => {
    const p = find(`run-bit8-${slug}`)
    if (!p) throw new MissingArtError(`run-bit8-${slug} does not exist`)
    return p
  }
  const pack = packOf(art.pack)
  if (art.decal) return decalSprite(pack, art.asset)
  const body = layerOf(pack, art.asset, art)
  const { entity } = body
  const weapon = art.weapon ? layerOf(packOf(art.weapon.pack), art.weapon.asset, art) : null
  const mount = weapon ? entity.mounts?.weapon : null
  if (weapon) {
    if (!mount) throw new Error(`${spec.id}: ${entity.id} has no weapon mount`)
    if (weapon.entity.archetype !== 'attachment') throw new Error(`${spec.id}: ${weapon.entity.id} is not a hand weapon`)
    if (weapon.entity.dirs !== 'd16') throw new Error(`${spec.id}: ${weapon.entity.id} is not a d16 weapon`)
  }
  if (spec.needs.includes('walk') && entity.dirs === 'd1') throw new Error(`${spec.id}: ${entity.id} has no directions`)

  let rows = spec.aims === 16 ? DIR_ORDER.d16.map((_, i) => i) : dirRows(entity)
  if (spec.aims === 16 && entity.dirs !== 'd16') throw new Error(`${spec.id}: ${entity.id} has no 16 directions`)
  if (art.dir) rows = [rows[GAME_DIRS.indexOf(art.dir)]!]
  const clips = art.clips
    ? Object.entries(art.clips).map(([as, from]) => ({ as, parts: [from].flat().map((n) => clipOf(entity, n, spec.id)) }))
    : [...entity.clips].sort((a, b) => Number(b.name === 'idle') - Number(a.name === 'idle')).map((c) => ({ as: c.name, parts: [c] }))
  for (const need of spec.needs) {
    if (!clips.some((c) => c.as === need)) throw new Error(`${spec.id}: ${entity.id} has no clip ${need}`)
  }

  const bodyRows: Uint32Array[][] = rows.map(() => [])
  const shadowRows: Uint32Array[][] = rows.map(() => [])
  const mountRows: Offset[][] = rows.map(() => [])
  const muzzle: Offset[] = []
  const composed: ComposedClip[] = []
  for (const { as, parts } of clips) {
    const steps = parts.flatMap((clip) => (art.frame === undefined ? clip.ticks.map((_, f) => ({ clip, f })) : [{ clip, f: art.frame }]))
    const event = as === 'attack' ? parts[0]!.events?.[0]?.frame : 0
    if (event === undefined && spec.needs.includes('attack')) throw new Error(`${spec.id}: attack of ${entity.id} has no contact event`)
    const contact = event ?? 0
    composed.push({ name: as, ticks: steps.map(({ clip, f }) => clip.ticks[f]!), loop: parts.length > 1 ? 'loop' : parts[0]!.loop, contact, ...(as === 'walk' ? { stride: strideOf(parts, `${spec.id}: ${entity.id}`) } : {}) })
    rows.forEach((row, d) => {
      for (const { clip, f } of steps) {
        const out = new Uint32Array(SIDE * SIDE)
        if (weapon && mount) {
          const aim = d * 2
          const hand = clip.sockets?.[mount.socket ?? 'hand']?.[row]?.[f]
          if (!hand) throw new Error(`${spec.id}: ${entity.id}/${clip.name} has no weapon socket`)
          const wc = weapon.entity.clips.find((c) => c.name === clip.name) ?? clipOf(weapon.entity, 'idle', spec.id)
          const wf = Math.min(f, wc.frames - 1)
          const front = mount.zByAim[aim]! > 8
          const drawBody = (role: TrackRole) => blit(out, body, role, clip, row, f, 0, 0)
          const drawWeapon = (role: TrackRole) => blit(out, weapon, role, wc, aim, wf, hand[0], hand[1])
          drawBody('outline')
          drawWeapon('outline')
          if (!front) drawWeapon('base')
          drawBody('base')
          if (front) drawWeapon('base')
          if (as === 'attack' && f === contact) {
            const m = wc.sockets?.muzzle?.[aim]?.[wf]
            if (m) muzzle[d] = [hand[0] + m[0], hand[1] + m[1]]
          }
        } else {
          blit(out, body, 'outline', clip, row, f, 0, 0)
          blit(out, body, 'base', clip, row, f, 0, 0)
          const m = as === 'attack' && f === contact ? clip.sockets?.muzzle?.[row]?.[f] : undefined
          if (m) muzzle[d] = m
        }
        bodyRows[d]!.push(out)
        const sh = new Uint32Array(SIDE * SIDE)
        blit(sh, body, 'shadow', clip, row, f, 0, 0)
        shadowRows[d]!.push(sh)
        if (mountName) {
          const socket = clip.sockets?.[entity.mounts?.[mountName]?.socket ?? mountName]?.[row]?.[f]
          if (!socket) throw new Error(`${spec.id}: ${entity.id}/${clip.name} has no ${mountName} socket`)
          mountRows[d]!.push(socket)
        }
      }
    })
  }
  const grid = trimGrid(bodyRows)
  if (!grid) throw new Error(`${spec.id}: ${entity.id} has no pixels`)
  return {
    clips: composed,
    body: grid,
    shadow: trimGrid(shadowRows),
    mount: mountName ? mountRows : null,
    muzzle: muzzle.length === rows.length ? muzzle : null,
  }
}
