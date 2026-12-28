import { useEffect, useState } from 'react'
import type { PlanetThemeId } from '../../catalog'
import { resolveAssetUrl, type AssetRef } from '../../assetSource'
import { loadSpriteImage, preloadSpriteBatch } from '../../spriteCache'
import type { GeneratedSector } from '../../sim/sectorGen'
import { BIT8_SCHEMA, type Bit8Clip, type Bit8Grid, type Bit8Manifest, type Bit8Sprite } from './format'
import { drawText, measureText } from './text'
import { bakeBit8Terrain, groundPieces, type GroundPiece } from './terrain'

/** Browser side of the Bit8 leaf: it loads the sheets and draws sprites at one art pixel for one world pixel. */
export const LEAF_BIT8 = 'run-bit8-hotf'

let manifestPromise: Promise<Bit8Manifest> | null = null
let loadedManifest: Bit8Manifest | null = null

export function loadBit8Manifest(): Promise<Bit8Manifest> {
  manifestPromise ??= (async () => {
    const res = await fetch(await resolveAssetUrl({ leafId: LEAF_BIT8, path: 'manifest.json' }))
    if (!res.ok) throw new Error(`HTTP ${res.status} loading ${LEAF_BIT8}/manifest.json`)
    const manifest = (await res.json()) as Bit8Manifest
    if (manifest.schema !== BIT8_SCHEMA) throw new Error(`${LEAF_BIT8}: schema is ${String(manifest.schema)}, expected ${BIT8_SCHEMA}`)
    loadedManifest = manifest
    if (manifest.missing.length > 0) console.warn(`${LEAF_BIT8}: no art for ${manifest.missing.join(', ')}`)
    return manifest
  })().catch((err: unknown) => {
    manifestPromise = null
    throw err
  })
  return manifestPromise
}

/** The manifest, after the catalog load. The boot step loads both, so a component can read it directly. */
export function bit8Manifest(): Bit8Manifest {
  if (!loadedManifest) throw new Error('The Bit8 manifest is not loaded')
  return loadedManifest
}

function sheetRef(manifest: Bit8Manifest, sheet: string): AssetRef {
  const path = manifest.sheets[sheet]
  if (!path) throw new Error(`${LEAF_BIT8}: no sheet ${sheet}`)
  return { leafId: LEAF_BIT8, path }
}

/** Sheets for one battle: common art, heroes, and the enemies, props and ground of the theme. */
export function battleSheetRefs(theme: PlanetThemeId): readonly AssetRef[] {
  const m = bit8Manifest()
  return ['common', 'heroes', `enemy-${theme}`, `props-${theme}`, `terrain-${theme}`].filter((s) => s in m.sheets).map((s) => sheetRef(m, s))
}

export function heroSheetRefs(): readonly AssetRef[] {
  const m = bit8Manifest()
  return 'heroes' in m.sheets ? [sheetRef(m, 'heroes')] : []
}

/** Frame of a clip at a time in ms. A clip that does not loop stays on its last frame. */
export function clipFrame(clip: Bit8Clip, ms: number): number {
  const total = clip.ticks.reduce((a, b) => a + b, 0)
  let t = (Math.max(0, ms) * 60) / 1000
  if (clip.loop === 'loop') t %= total
  for (let i = 0; i < clip.ticks.length; i++) {
    t -= clip.ticks[i]!
    if (t < 0) return i
  }
  return clip.ticks.length - 1
}

export function clipMs(clip: Bit8Clip): number {
  return (clip.ticks.reduce((a, b) => a + b, 0) * 1000) / 60
}

/** Time in a walk clip after a distance on the ground, so a foot on the ground does not slide. */
export function walkMs(clip: Bit8Clip, distance: number): number {
  if (!clip.stride) throw new Error('A walk clip has no stride')
  return (distance / clip.stride) * clipMs(clip)
}

/** Time in the clip at which its contact frame starts. */
export function contactMs(clip: Bit8Clip): number {
  return (clip.ticks.slice(0, clip.contact).reduce((a, b) => a + b, 0) * 1000) / 60
}

export interface BakedGround {
  readonly ground: HTMLCanvasElement
  /** Flat pieces on top of the ground and the liquid. */
  readonly pieces: readonly GroundPiece[]
  readonly liquid: { readonly x: number; readonly y: number; readonly frames: readonly HTMLCanvasElement[] } | null
}

/** Size of the marker for an id that has no art. */
export const MISSING_SIZE = { rise: 18, reach: 9 } as const

/** A loud marker for an id that has no art: a magenta and black block with the id on it. */
export function drawMissing(ctx: CanvasRenderingContext2D, manifest: Bit8Manifest, id: string, x: number, y: number): void {
  if (!manifest.missing.includes(id)) throw new Error(`${id} is not in the Bit8 manifest`)
  const { rise, reach } = MISSING_SIZE
  const side = reach * 2
  for (let i = 0; i < 9; i++) {
    ctx.fillStyle = i % 2 === 0 ? '#ff2ad4' : '#12101c'
    ctx.fillRect(x - reach + (i % 3) * (side / 3), y - rise + Math.floor(i / 3) * (rise / 3), side / 3, rise / 3)
  }
  const label = id.replace('kind:', '').split('.')[0]!
  const w = measureText(label)
  ctx.fillStyle = '#12101c'
  ctx.fillRect(x - (w >> 1) - 1, y - 13, w + 2, 9)
  drawText(ctx, label, x - (w >> 1), y - 12, 1, '#ffffff')
}

export class Bit8Art {
  private readonly variants = new Map<string, HTMLCanvasElement>()

  constructor(
    readonly manifest: Bit8Manifest,
    private readonly images: ReadonlyMap<string, HTMLImageElement>,
  ) {}

  sprite(id: string): Bit8Sprite | undefined {
    return this.manifest.sprites[id]
  }

  /** A sprite that the code needs by name. The exporter must have it. */
  need(id: string): Bit8Sprite {
    const s = this.manifest.sprites[id]
    if (!s) throw new Error(`${LEAF_BIT8}: no sprite ${id}`)
    return s
  }

  clip(s: Bit8Sprite, name: string): Bit8Clip {
    const c = s.clips[name]
    if (!c) throw new Error(`${LEAF_BIT8}: a sprite in ${s.sheet} has no clip ${name}`)
    return c
  }

  private blit(ctx: CanvasRenderingContext2D, src: CanvasImageSource, g: Bit8Grid, col: number, row: number, x: number, y: number, scale: number): void {
    ctx.drawImage(src, g.x + col * g.w, g.y + row * g.h, g.w, g.h, x - g.ax * scale, y - g.ay * scale, g.w * scale, g.h * scale)
  }

  private image(s: Bit8Sprite): HTMLImageElement {
    const img = this.images.get(s.sheet)
    if (!img) throw new Error(`${LEAF_BIT8}: sheet ${s.sheet} is not loaded`)
    return img
  }

  drawShadow(ctx: CanvasRenderingContext2D, s: Bit8Sprite, clip: Bit8Clip, frame: number, dir: number, x: number, y: number): void {
    if (s.shadow) this.blit(ctx, this.image(s), s.shadow, clip.col + frame, s.dirs === 1 ? 0 : dir, x, y, 1)
  }

  drawBody(ctx: CanvasRenderingContext2D, s: Bit8Sprite, clip: Bit8Clip, frame: number, dir: number, x: number, y: number, scale = 1): void {
    this.blit(ctx, this.image(s), s.body, clip.col + frame, s.dirs === 1 ? 0 : dir, x, y, scale)
  }

  /** A copy of a sheet that is made one time: solid white for a hit, or a checkerboard for a veil. */
  private variant(s: Bit8Sprite, kind: 'flash' | 'veil'): HTMLCanvasElement {
    const key = `${kind}:${s.sheet}`
    const hit = this.variants.get(key)
    if (hit) return hit
    const img = this.image(s)
    const { canvas, ctx } = canvasOf(img.width, img.height)
    ctx.drawImage(img, 0, 0)
    if (kind === 'flash') {
      ctx.globalCompositeOperation = 'source-in'
      ctx.fillStyle = '#fff6dc'
    } else {
      const { canvas: tile, ctx: dots } = canvasOf(2, 2)
      dots.fillRect(0, 0, 1, 1)
      dots.fillRect(1, 1, 1, 1)
      ctx.globalCompositeOperation = 'destination-out'
      const pattern = ctx.createPattern(tile, 'repeat')
      if (!pattern) throw new Error('No pattern for the veil')
      ctx.fillStyle = pattern
    }
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    this.variants.set(key, canvas)
    return canvas
  }

  drawFlash(ctx: CanvasRenderingContext2D, s: Bit8Sprite, clip: Bit8Clip, frame: number, dir: number, x: number, y: number): void {
    this.blit(ctx, this.variant(s, 'flash'), s.body, clip.col + frame, s.dirs === 1 ? 0 : dir, x, y, 1)
  }

  /** Draw a prop or a building on its anchor. A veiled one shows the unit behind it. */
  drawObject(ctx: CanvasRenderingContext2D, s: Bit8Sprite, x: number, y: number, ms: number, veil = false, clipName = 'idle'): void {
    const clip = this.clip(s, clipName)
    const frame = clipFrame(clip, ms)
    this.drawShadow(ctx, s, clip, frame, 0, x, y)
    this.blit(ctx, veil ? this.variant(s, 'veil') : this.image(s), s.body, clip.col + frame, 0, x, y, 1)
  }

  /** Draw one frame of a mark that has more than one form. */
  drawForm(ctx: CanvasRenderingContext2D, id: string, form: number, x: number, y: number): void {
    const s = this.need(id)
    const clip = this.clip(s, 'idle')
    this.drawBody(ctx, s, clip, form % clip.ticks.length, 0, x, y)
  }

  /** Draw a sprite with 16 directions at an angle in radians. East is 0 and south is a quarter turn. */
  drawAimed(ctx: CanvasRenderingContext2D, id: string, x: number, y: number, angle: number, frame: number): void {
    const s = this.need(id)
    if (s.dirs !== 16) throw new Error(`${id} has ${s.dirs} directions, expected 16`)
    const row = (((Math.round((angle / Math.PI) * 8) + 4) % 16) + 16) % 16
    const clip = this.clip(s, 'idle')
    this.drawBody(ctx, s, clip, frame % clip.ticks.length, row, Math.round(x), Math.round(y))
  }

  /** Draw an effect that plays one time. `t` goes from 0 to 1. */
  drawFx(ctx: CanvasRenderingContext2D, id: string, x: number, y: number, t: number, clipName = 'idle'): void {
    const s = this.need(id)
    const clip = this.clip(s, clipName)
    const frame = Math.min(clip.ticks.length - 1, Math.floor(Math.max(0, t) * clip.ticks.length))
    this.drawBody(ctx, s, clip, frame, 0, Math.round(x), Math.round(y))
  }

  /** Draw an effect that loops. */
  drawFxLoop(ctx: CanvasRenderingContext2D, id: string, x: number, y: number, ms: number): void {
    const s = this.need(id)
    const clip = this.clip(s, 'idle')
    this.drawBody(ctx, s, clip, clipFrame({ ...clip, loop: 'loop' }, ms), 0, Math.round(x), Math.round(y))
  }

  bakeGround(sector: GeneratedSector): BakedGround {
    const meta = this.manifest.terrain[sector.theme]
    const img = this.images.get(meta.sheet)
    if (!img) throw new Error(`${LEAF_BIT8}: sheet ${meta.sheet} is not loaded`)
    const probe = canvasOf(img.width, img.height)
    probe.ctx.drawImage(img, 0, 0)
    const rgba = probe.ctx.getImageData(0, 0, img.width, img.height).data
    const index = Uint8Array.from({ length: img.width * img.height }, (_, i) => rgba[i * 4]!)
    const baked = bakeBit8Terrain(sector, index, meta)
    const { liquid } = baked
    return {
      pieces: groundPieces(sector),
      ground: toCanvas(baked.ground.w, baked.ground.h, baked.ground.data),
      liquid: liquid && { x: liquid.x, y: liquid.y, frames: liquid.frames.map((f) => toCanvas(liquid.w, liquid.h, f)) },
    }
  }
}

function canvasOf(w: number, h: number): { readonly canvas: HTMLCanvasElement; readonly ctx: CanvasRenderingContext2D } {
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('No 2D context')
  return { canvas, ctx }
}

function toCanvas(w: number, h: number, data: Uint32Array): HTMLCanvasElement {
  const { canvas, ctx } = canvasOf(w, h)
  const img = ctx.createImageData(w, h)
  new Uint32Array(img.data.buffer).set(data)
  ctx.putImageData(img, 0, 0)
  return canvas
}

async function loadArt(refs: readonly AssetRef[]): Promise<Bit8Art> {
  const manifest = bit8Manifest()
  await preloadSpriteBatch(refs)
  const byPath = new Map(Object.entries(manifest.sheets).map(([sheet, path]) => [path, sheet]))
  const images = await Promise.all(refs.map(async (r) => [byPath.get(r.path)!, await loadSpriteImage(r)] as const))
  return new Bit8Art(manifest, new Map(images))
}

/** Load sheets for a component. A sheet that does not load throws in render, so the failure is visible. */
export function useBit8Art(refs: readonly AssetRef[]): Bit8Art | null {
  const [state, setState] = useState<{ readonly refs: readonly AssetRef[]; readonly art?: Bit8Art; readonly error?: unknown } | null>(null)
  useEffect(() => {
    let alive = true
    loadArt(refs).then(
      (art) => alive && setState({ refs, art }),
      (error: unknown) => alive && setState({ refs, error }),
    )
    return () => {
      alive = false
    }
  }, [refs])
  if (state?.error) throw state.error
  return state?.refs === refs ? (state.art ?? null) : null
}
