import { mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  BIT8_SCHEMA,
  TERRAIN_ROWS,
  TERRAIN_SHEET_W,
  type Bit8Grid,
  type Bit8Manifest,
  type Bit8Sprite,
  type Bit8TerrainMeta,
} from '../../src/render/bit8/format.ts'
import { ICON_SHEETS, SPRITES, TERRAINS, UI_PARTS, type ArtSource, type SpriteSpec, type TerrainSpec } from './config.ts'
import { composeSprite, MissingArtError, type ComposedSprite, type FrameGrid } from './compose.ts'
import { buildFont, encodeTtf } from './font.ts'
import { type Pack, type TerrainBiome } from './pack.ts'
import { encodePng, type RgbaImage } from './png.ts'

type FindPack = (slug: string) => Pack | null

export interface ExportResult {
  readonly manifest: Bit8Manifest
  /** Files of the CDN leaf. */
  readonly files: ReadonlyMap<string, Uint8Array>
  /** Files that the style sheets import. */
  readonly uiFiles: ReadonlyMap<string, Uint8Array>
  readonly missing: readonly { readonly id: string; readonly wants: string }[]
  /** Ids that use Bit8 art, but not their first choice. */
  readonly interim: readonly { readonly id: string; readonly wants: string; readonly uses: string }[]
}

const refOf = (a: ArtSource) => `run-bit8-${a.pack}/${a.asset}`

/** True when the pack holds the asset and its weapon. A pack that exists but is not valid is an error. */
function exists(art: ArtSource, find: FindPack): boolean {
  const pack = find(`run-bit8-${art.pack}`)
  if (!pack) return false
  return art.decal === true || pack.entities.has(art.asset)
}

export function pickArt(spec: SpriteSpec, find: FindPack): ArtSource | null {
  return spec.art.find((a) => exists(a, find)) ?? null
}

/** Second layer of a vehicle. `art` is null until the pack holds it. */
export function turretOf(spec: SpriteSpec, hull: ArtSource, find: FindPack): { readonly id: string; readonly wants: string; readonly art: ArtSource | null } | null {
  if (!spec.turret) return null
  const art = { ...hull, asset: spec.turret }
  return { id: `${spec.id}#turret`, wants: refOf(art), art: exists(art, find) ? art : null }
}

const MAX_SHEET_W = 1024

interface Placed {
  readonly grid: FrameGrid
  x: number
  y: number
}

/** Shelf packing with one empty pixel between the grids. */
export function packSheet(grids: readonly FrameGrid[]): { readonly image: RgbaImage; readonly at: ReadonlyMap<FrameGrid, Placed> } {
  const placed = grids.map((grid): Placed => ({ grid, x: 0, y: 0 }))
  const widest = Math.max(MAX_SHEET_W, ...grids.map((g) => g.cellW * g.cols + 1))
  const byHeight = [...placed].sort((a, b) => b.grid.cellH * b.grid.rows - a.grid.cellH * a.grid.rows)
  let x = 0
  let y = 0
  let shelf = 0
  let w = 0
  for (const p of byHeight) {
    const gw = p.grid.cellW * p.grid.cols
    const gh = p.grid.cellH * p.grid.rows
    if (x + gw > widest) {
      x = 0
      y += shelf + 1
      shelf = 0
    }
    p.x = x
    p.y = y
    x += gw + 1
    w = Math.max(w, x)
    shelf = Math.max(shelf, gh)
  }
  const h = y + shelf
  const data = new Uint32Array(w * h)
  for (const p of placed) {
    const gw = p.grid.cellW * p.grid.cols
    const gh = p.grid.cellH * p.grid.rows
    for (let row = 0; row < gh; row++) data.set(p.grid.data.subarray(row * gw, (row + 1) * gw), (p.y + row) * w + p.x)
  }
  return { image: { w, h, data }, at: new Map(placed.map((p) => [p.grid, p])) }
}

export function idleExtent(s: ComposedSprite): { rise: number; reach: number; hover: number } {
  const { body, clips } = s
  const first = clips[0]!
  if (first.name !== 'idle') throw new Error(`First clip is ${first.name}, expected idle`)
  let rise = 0
  let reach = 0
  const frames = first.ticks.length
  /** Lowest pixel of each frame. A unit that floats moves up and down, so the average is its height. */
  const gaps = new Array<number>(frames * body.rows).fill(Infinity)
  const w = body.cellW * body.cols
  for (let y = 0; y < body.cellH * body.rows; y++) {
    for (let x = 0; x < body.cellW * frames; x++) {
      if (body.data[y * w + x] === 0) continue
      rise = Math.max(rise, body.ay - (y % body.cellH))
      const cell = ((y / body.cellH) | 0) * frames + ((x / body.cellW) | 0)
      gaps[cell] = Math.min(gaps[cell]!, body.ay - (y % body.cellH))
      reach = Math.max(reach, Math.abs((x % body.cellW) - body.ax))
    }
  }
  const seen = gaps.filter(Number.isFinite)
  return { rise, reach, hover: Math.max(0, Math.round(seen.reduce((a, b) => a + b, 0) / seen.length)) }
}

/** Highest pixel of a hull with its turret, in any idle direction and with any aim. */
export function hullRise(hull: ComposedSprite, turret: ComposedSprite): number {
  if (!hull.mount) throw new Error('A hull with a turret needs a socket table')
  const idle = hull.clips[0]!.ticks.length
  const lift = Math.max(...hull.mount.flatMap((row) => row.slice(0, idle).map(([, y]) => -y)))
  return Math.max(idleExtent(hull).rise, lift + idleExtent(turret).rise)
}

function spriteMeta(sheet: string, s: ComposedSprite, turret: ComposedSprite | null, at: ReadonlyMap<FrameGrid, Placed>): Bit8Sprite {
  const grid = (g: FrameGrid): Bit8Grid => {
    const p = at.get(g)!
    return { x: p.x, y: p.y, w: g.cellW, h: g.cellH, ax: g.ax, ay: g.ay }
  }
  let col = 0
  const clips: Record<string, Bit8Sprite['clips'][string]> = {}
  for (const c of s.clips) {
    clips[c.name] = { col, ticks: c.ticks, loop: c.loop, contact: c.contact, ...(c.stride === undefined ? {} : { stride: c.stride }) }
    col += c.ticks.length
  }
  const rows = s.body.rows
  if (rows !== 1 && rows !== 8 && rows !== 16) throw new Error(`${sheet}: a sprite has ${rows} directions`)
  return {
    sheet,
    dirs: rows,
    body: grid(s.body),
    shadow: s.shadow ? grid(s.shadow) : null,
    clips,
    ...idleExtent(s),
    ...(turret ? { rise: hullRise(s, turret) } : {}),
    muzzle: s.muzzle,
    mount: s.mount,
  }
}

type GroundRole = keyof Bit8TerrainMeta['order']

export interface GroundLayer {
  readonly pack: Pack
  readonly biome: TerrainBiome
  readonly material: string
  readonly order: number
}

/**
 * Ground layers of one theme, from the stack that the field pack publishes. The accent comes from the
 * field pack, the liquid is the material that no unit can walk on, and the base ground is the lowest layer.
 */
export function groundLayers(field: Pack, id: string, find: FindPack): Readonly<Record<GroundRole, GroundLayer>> {
  const stack = field.terrain.flatMap((t) => t.stacks ?? []).find((s) => s.id === id)
  if (!stack) throw new Error(`${field.slug}: no ground stack ${id}`)
  const roles: Partial<Record<GroundRole, GroundLayer>> = {}
  const layers = [...stack.layers].sort((a, b) => a.order - b.order)
  if (new Set(layers.map((l) => l.order)).size !== 4 || layers.length !== 4) throw new Error(`Ground stack ${id}: expected 4 layers with 4 different orders`)
  layers.forEach(({ pack: slug, terrainSet, material, order }, i) => {
    const pack = find(slug)
    const biome = pack?.terrain.find((t) => t.id === terrainSet)
    const found = biome?.materials.find((m) => m.id === material)
    if (!pack || !biome || !found) throw new Error(`Ground stack ${id}: ${slug}/${terrainSet} has no ${material}`)
    const role: GroundRole = slug === field.slug ? 'accent' : !found.walk ? 'hazard' : i === 0 ? 'primary' : 'secondary'
    if (roles[role]) throw new Error(`Ground stack ${id}: ${roles[role].material} and ${material} are both ${role}`)
    roles[role] = { pack, biome, material, order }
  })
  const { primary, secondary, accent, hazard } = roles
  if (!primary || !secondary || !accent || !hazard) throw new Error(`Ground stack ${id}: expected a base ground, a road, an accent and a liquid`)
  // Units cannot walk on the full shape of the liquid, so no other ground can cover it.
  if (layers.at(-1)!.material !== hazard.material) throw new Error(`Ground stack ${id}: ${hazard.material} is not the highest layer`)
  return { primary, secondary, accent, hazard }
}

interface RimPixel {
  readonly mask: number
  /** From the top left of the tile. A face goes below the tile. */
  readonly x: number
  readonly y: number
  readonly color: number
}

/** Pixels of the plateau edge for each corner mask from 1 to 14. Frame 0 is mask 1. */
export function rimPixels(pack: Pack, asset: string, clipName: 'mask' | 'alt', role: 'base' | 'shadow'): readonly RimPixel[] {
  const entity = pack.entities.get(asset)
  if (!entity) throw new MissingArtError(`${pack.slug} has no ${asset}`)
  const clip = entity.clips.find((c) => c.name === clipName)
  if (clip?.frames !== 14) throw new Error(`${asset}/${clipName}: expected 14 frames, got ${clip?.frames ?? 'no clip'}`)
  const path = entity.tracks.find((t) => t.role === role)?.pages[clip.block.page]
  if (!path) throw new Error(`${asset}/${clipName}: no ${role} page`)
  const img = pack.image(path)
  const { cell, anchor } = entity
  const out: RimPixel[] = []
  for (let f = 0; f < 14; f++) {
    for (let y = 0; y < cell.h; y++) {
      for (let x = 0; x < cell.w; x++) {
        const color = img.data[(clip.block.row * cell.h + y) * img.w + (clip.block.col + f) * cell.w + x]!
        if (color !== 0) out.push({ mask: f + 1, x: x - anchor.x, y: y - anchor.y, color })
      }
    }
  }
  return out
}

/** Put all ground of one theme in one index sheet. The red channel of the PNG is the palette index. */
export function exportTerrain(spec: TerrainSpec, find: FindPack): { readonly image: RgbaImage; readonly meta: Omit<Bit8TerrainMeta, 'sheet'> } {
  const base = find(`run-bit8-${spec.base}`)
  if (!base) throw new Error(`run-bit8-${spec.base} does not exist`)
  const field = find('run-bit8-rts-field')
  if (!field) throw new Error('run-bit8-rts-field does not exist')
  const layers = groundLayers(field, spec.base, find)
  if (layers.primary.pack !== base) throw new Error(`${spec.theme}: the base ground is not from ${base.slug}`)

  const palette: string[] = [...base.palette.colors]
  const offsets = new Map<Pack, number>([[base, 0]])
  const offsetOf = (p: Pack): number => {
    let o = offsets.get(p)
    if (o === undefined) {
      o = palette.length - 1
      offsets.set(p, o)
      palette.push(...p.palette.colors.slice(1))
      if (palette.length > 256) throw new Error(`${spec.theme}: more than 256 terrain colors`)
    }
    return o
  }
  const w = TERRAIN_SHEET_W
  const h = TERRAIN_ROWS.end * 8
  const index = new Uint8Array(w * h)
  const put = (p: Pack, path: string, ty: number, owner: boolean, maxH: number) => {
    const img = p.image(path)
    const o = offsetOf(p)
    if (img.w > w || img.h !== maxH) throw new Error(`${p.slug}/${path}: sheet is ${img.w}x${img.h}, expected a height of ${maxH}`)
    for (let y = 0; y < img.h; y++) {
      for (let x = 0; x < img.w; x++) {
        const v = img.data[y * img.w + x]!
        index[(ty * 8 + y) * w + x] = v === 0 ? 0 : owner ? 1 : v + o
      }
    }
  }
  const ground = ({ pack: p, biome: b, material }: GroundLayer, row: number): readonly number[] => {
    const layer = b.layers.find((l) => l.material === material)
    const mat = b.materials.find((m) => m.id === material)
    const ramp = mat && p.palette.ramps[mat.ramp]
    if (!layer || !ramp) throw new Error(`${p.slug}: material ${material} is not complete`)
    if (layer.variants !== 4) throw new Error(`${p.slug}/${material}: ${layer.variants} variants, expected 4`)
    put(p, layer.sheet, row, false, 16)
    put(p, layer.ownership, TERRAIN_ROWS.owner + row, true, 16)
    return ramp.indices.map((i) => i + offsetOf(p))
  }
  const ramps = {
    primary: ground(layers.primary, TERRAIN_ROWS.primary),
    secondary: ground(layers.secondary, TERRAIN_ROWS.secondary),
    hazard: ground(layers.hazard, TERRAIN_ROWS.hazard),
    accent: ground(layers.accent, TERRAIN_ROWS.accent),
  }
  const order = { primary: layers.primary.order, secondary: layers.secondary.order, accent: layers.accent.order, hazard: layers.hazard.order }
  const rimPack = find(`run-bit8-${spec.rim.pack}`)
  if (!rimPack) throw new Error(`run-bit8-${spec.rim.pack} does not exist`)
  const rimOffset = offsetOf(rimPack)
  for (const [clip, role, row, maxH] of [
    ['mask', 'base', TERRAIN_ROWS.rim, 12],
    ['alt', 'base', TERRAIN_ROWS.rimAlt, 12],
    ['mask', 'shadow', TERRAIN_ROWS.rimShadow, 16],
  ] as const) {
    for (const p of rimPixels(rimPack, spec.rim.asset, clip, role)) {
      if (p.x < 0 || p.x >= 8 || p.y < 0 || p.y >= maxH) throw new Error(`${spec.rim.asset}/${clip}: ${role} of mask ${p.mask} has a pixel at ${p.x},${p.y}`)
      index[(row * 8 + p.y) * w + p.mask * 8 + p.x] = role === 'shadow' ? 1 : p.color + rimOffset
    }
  }

  // The plateau top has its own solid colors. Each color of a full ground tile must have one.
  const top = Object.entries(spec.top).map(([from, to]): readonly [number, number] => {
    const at = base.palette.colors.indexOf(from)
    if (at < 1) throw new Error(`${spec.theme}: ${from} is not a color of ${base.slug}`)
    if (!palette.includes(to)) palette.push(to)
    return [at, palette.indexOf(to)]
  })
  if (palette.length > 256) throw new Error(`${spec.theme}: more than 256 terrain colors`)
  const mapped = new Set(top.map(([from]) => from))
  for (let i = 0; i < 4 * 64; i++) {
    const v = index[((TERRAIN_ROWS.primary + 1) * 8 + (i >> 5)) * w + (i & 31)]!
    if (!mapped.has(v)) throw new Error(`${spec.theme}: ground color ${palette[v]} has no plateau color`)
  }
  return {
    image: { w, h, data: Uint32Array.from(index, (v) => ((v << 24) | 0xff) >>> 0) },
    meta: { palette, liquid: spec.liquid, top, order, ramps },
  }
}

/** Copy an image at an integer scale. A CSS cursor has no scale of its own. */
function upscale(img: RgbaImage, k: number): RgbaImage {
  const data = new Uint32Array(img.w * k * img.h * k)
  for (let y = 0; y < img.h * k; y++) for (let x = 0; x < img.w * k; x++) data[y * img.w * k + x] = img.data[((y / k) | 0) * img.w + ((x / k) | 0)]!
  return { w: img.w * k, h: img.h * k, data }
}

/** Interface parts and one icon strip that the style sheets import. The bundler puts such small files in the CSS. */
function exportUi(find: FindPack): Map<string, Uint8Array> {
  const field = find('run-bit8-rts-field')
  if (!field) throw new Error('run-bit8-rts-field does not exist')
  const files = new Map<string, Uint8Array>()
  for (const [name, asset, clip] of UI_PARTS) {
    const { body } = composeSprite({ id: `ui:${name}`, needs: ['idle'] }, { pack: 'rts-field', asset, clips: { idle: clip } }, () => field)
    const img = { w: body.cellW, h: body.cellH, data: body.data }
    files.set(`${name}.png`, encodePng(name.startsWith('cursor-') ? upscale(img, 2) : img))
  }
  // Icons: one row, one square cell for each icon, with the anchor of the icon in the center.
  const names: string[] = []
  const cells = ICON_SHEETS.flatMap((asset) => {
    const { clips, body } = composeSprite({ id: `ui:${asset}`, needs: [] }, { pack: 'rts-field', asset }, () => field)
    return clips.map(({ name }, col) => {
      names.push(`${asset.slice('icon-'.length)}/${name}`)
      return { body, col }
    })
  })
  const width = cells.length * ICON_CELL
  const strip = new Uint32Array(width * ICON_CELL)
  cells.forEach(({ body, col }, i) => {
    for (let y = 0; y < body.cellH; y++) {
      for (let x = 0; x < body.cellW; x++) {
        const v = body.data[y * body.cellW * body.cols + col * body.cellW + x]!
        const px = ICON_CELL / 2 - body.ax + x
        const py = ICON_CELL / 2 - body.ay + y
        if (v === 0) continue
        if (px < 0 || py < 0 || px >= ICON_CELL || py >= ICON_CELL) throw new Error(`Icon ${names[i]} is larger than ${ICON_CELL} px`)
        strip[py * width + i * ICON_CELL + px] = v
      }
    }
  })
  files.set('icons.png', encodePng({ w: width, h: ICON_CELL, data: strip }))
  const brand = names.indexOf('faction/brand')
  if (brand < 0) throw new Error('No icon faction/brand for the browser tab')
  const tab = Uint32Array.from({ length: ICON_CELL * ICON_CELL }, (_, i) => strip[((i / ICON_CELL) | 0) * width + brand * ICON_CELL + (i % ICON_CELL)]!)
  files.set('favicon.png', encodePng(upscale({ w: ICON_CELL, h: ICON_CELL, data: tab }, 2)))
  files.set('icons.json', Buffer.from(`${JSON.stringify(names)}\n`))
  return files
}

const ICON_CELL = 16

export function buildExport(find: FindPack): ExportResult {
  const missing: { id: string; wants: string }[] = []
  const interim: { id: string; wants: string; uses: string }[] = []
  const sheets = new Map<string, { id: string; sprite: ComposedSprite }[]>()
  const add = (sheet: string, id: string, sprite: ComposedSprite) => {
    const list = sheets.get(sheet) ?? []
    list.push({ id, sprite })
    sheets.set(sheet, list)
  }
  const seen = new Set<string>()
  for (const spec of SPRITES) {
    if (seen.has(spec.id)) throw new Error(`${spec.id} is in the table two times`)
    seen.add(spec.id)
    const wants = spec.art.map(refOf)
    const art = pickArt(spec, find)
    if (!art) {
      missing.push({ id: spec.id, wants: wants[0]! })
      continue
    }
    if (art !== spec.art[0]) interim.push({ id: spec.id, wants: wants[0]!, uses: refOf(art) })
    const turret = turretOf(spec, art, find)
    add(spec.sheet, spec.id, composeSprite(spec, art, find, turret?.art ? 'turret' : undefined))
    if (turret?.art) add(spec.sheet, turret.id, composeSprite({ id: turret.id, needs: ['idle', 'attack', 'death'], aims: 16 }, turret.art, find))
    else if (turret) missing.push({ id: turret.id, wants: turret.wants })
  }

  const files = new Map<string, Uint8Array>()
  const sprites: Record<string, Bit8Sprite> = {}
  const sheetFiles: Record<string, string> = {}
  for (const [sheet, list] of sheets) {
    const grids = list.flatMap(({ sprite }) => (sprite.shadow ? [sprite.body, sprite.shadow] : [sprite.body]))
    const { image, at } = packSheet(grids)
    sheetFiles[sheet] = `${sheet}.png`
    files.set(`${sheet}.png`, encodePng(image))
    for (const { id, sprite } of list) {
      const turret = list.find((other) => other.id === `${id}#turret`)?.sprite ?? null
      sprites[id] = spriteMeta(sheet, sprite, turret, at)
    }
  }
  const terrain: Partial<Record<TerrainSpec['theme'], Bit8TerrainMeta>> = {}
  for (const spec of TERRAINS) {
    const t = exportTerrain(spec, find)
    const sheet = `terrain-${spec.theme}`
    sheetFiles[sheet] = `${sheet}.png`
    files.set(`${sheet}.png`, encodePng(t.image))
    terrain[spec.theme] = { sheet, ...t.meta }
  }
  const uiPack = find('run-bit8-ui')
  if (!uiPack) throw new Error('run-bit8-ui does not exist')
  const font = buildFont(uiPack)
  const uiFiles = exportUi(find)
  uiFiles.set('run-bit8.ttf', encodeTtf(font))
  const manifest: Bit8Manifest = {
    schema: BIT8_SCHEMA,
    sheets: sheetFiles,
    sprites,
    terrain: terrain as Bit8Manifest['terrain'],
    font,
    missing: missing.map((m) => m.id),
  }
  files.set('manifest.json', Buffer.from(JSON.stringify(manifest)))
  return { manifest, files, uiFiles, missing, interim }
}

/** Strict mode: the final build must not have an id without Bit8 art. */
export function assertComplete(result: Pick<ExportResult, 'missing'>): void {
  if (result.missing.length === 0) return
  const lines = result.missing.map((m) => `  ${m.id} needs ${m.wants}`)
  throw new MissingArtError(`${result.missing.length} ids have no Bit8 art:\n${lines.join('\n')}`)
}

/** Write one folder. A file from an earlier export that is not in this one is removed. */
export function writeFiles(files: ReadonlyMap<string, Uint8Array>, dir: string): void {
  mkdirSync(dir, { recursive: true })
  for (const name of readdirSync(dir)) if (/\.(png|json|ttf)$/.test(name) && !files.has(name)) rmSync(join(dir, name))
  for (const [name, bytes] of files) writeFileSync(join(dir, name), bytes)
}
