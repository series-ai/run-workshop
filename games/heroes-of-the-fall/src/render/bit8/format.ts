import type { PlanetThemeId } from '../../catalog'

/** Shape of `run-bit8-hotf/manifest.json`. The exporter writes it and the renderer reads it. */
export const BIT8_SCHEMA = 'hotf-bit8/1'

export type Offset = readonly [x: number, y: number]

export interface Bit8Grid {
  /** Top left of the grid in the sheet. */
  readonly x: number
  readonly y: number
  readonly w: number
  readonly h: number
  /** Anchor in the cell. */
  readonly ax: number
  readonly ay: number
}

export interface Bit8Clip {
  /** First column in the grid. */
  readonly col: number
  /** Length of each frame, in 1/60 s. */
  readonly ticks: readonly number[]
  readonly loop: 'loop' | 'once' | 'hold'
  readonly contact: number
}

export interface Bit8Sprite {
  readonly sheet: string
  readonly dirs: 1 | 8 | 16
  readonly body: Bit8Grid
  readonly shadow: Bit8Grid | null
  readonly clips: Readonly<Record<string, Bit8Clip>>
  /** Highest pixel of the idle clip above the anchor, with the turret. Bars and tags go above it. */
  readonly rise: number
  /** Average height of the idle clip above the ground. A sprite that floats has more than 0. */
  readonly hover: number
  /** Widest idle pixel from the anchor. */
  readonly reach: number
  readonly muzzle: readonly Offset[] | null
  readonly mount: readonly (readonly Offset[])[] | null
}

export interface Bit8TerrainMeta {
  readonly sheet: string
  /** `#rrggbb` for each index. Index 0 is empty. */
  readonly palette: readonly string[]
  readonly liquid: 'water' | 'lava'
  /** Color index of the low ground -> color index of the plateau top. */
  readonly top: readonly (readonly [from: number, to: number])[]
  readonly ramps: {
    readonly primary: readonly number[]
    readonly secondary: readonly number[]
    readonly hazard: readonly number[]
    readonly accent: readonly number[]
  }
}

export interface Bit8Font {
  readonly rows: number
  /** Width, then one bit field for each row. Bit 0 is the left pixel. */
  readonly glyphs: Readonly<Record<string, readonly number[]>>
}

export interface Bit8Manifest {
  readonly schema: typeof BIT8_SCHEMA
  readonly sheets: Readonly<Record<string, string>>
  readonly sprites: Readonly<Record<string, Bit8Sprite>>
  readonly terrain: Readonly<Record<PlanetThemeId, Bit8TerrainMeta>>
  readonly font: Bit8Font
  /** Ids that have no Bit8 art yet. The renderer draws a marker for them, and a release build fails. */
  readonly missing: readonly string[]
}

/** Rows of a terrain index sheet, in tiles. Ground rows come in pairs: 16 Wang masks, then 4 full tiles and 3 more tiles for each straight edge. Rim rows come in pairs too: one column for each mask, 12 px high, and the shadow is up to 16 px high. */
export const TERRAIN_ROWS = { primary: 0, secondary: 2, hazard: 4, accent: 6, owner: 8, rim: 16, rimAlt: 18, rimShadow: 20, end: 22 } as const
export const TERRAIN_SHEET_W = 128

/**
 * Ground materials from the lowest to the highest: base ground, road, accent, liquid. This is the only
 * place for the sequence. The `order` that the field pack gives to its accent grounds is wrong, so do not
 * read it. Replace this list when the pack publishes the correct one.
 */
export const GROUND_ORDER = ['primary', 'secondary', 'accent', 'hazard'] as const
