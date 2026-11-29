import { z } from 'zod'

/**
 * 7-region UV palette encoding used by both Blender (`polykit.py`) and
 * Three.js (`polyMaterial.ts`):
 *   u in [0..1] selects the semantic material region (7 horizontal bands)
 *   v in [0..1] supplies a baked shading/AO ramp (0.15 dark underside -> 0.85 bright highlight)
 */
export const PALETTE_REGIONS = ['skin', 'hair', 'primary', 'secondary', 'accent', 'metal', 'eye'] as const
export type PaletteRegion = (typeof PALETTE_REGIONS)[number]

export const PALETTE_REGION_U: Readonly<Record<PaletteRegion, number>> = {
  skin: 0.0714,
  hair: 0.2143,
  primary: 0.3571,
  secondary: 0.5,
  accent: 0.6429,
  metal: 0.7857,
  eye: 0.9286,
}

export const paletteColorsSchema = z.object({
  skin: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  hair: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  primary: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  secondary: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  accent: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  metal: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  eye: z.string().regex(/^#[0-9a-fA-F]{6}$/).default('#1f2634'),
})
export type PaletteColors = z.infer<typeof paletteColorsSchema>

export const SKIN_PRESETS = [
  { name: 'Porcelain', hex: '#ecc8aa' },
  { name: 'Warm Sand', hex: '#d8a67e' },
  { name: 'Olive Tan', hex: '#bc8358' },
  { name: 'Amber', hex: '#945d3b' },
  { name: 'Deep Espresso', hex: '#5c3825' },
  { name: 'Sage Goblin', hex: '#7c9665' },
] as const

export const HAIR_PRESETS = [
  { name: 'Chestnut', hex: '#4a2e1f' },
  { name: 'Raven', hex: '#25262b' },
  { name: 'Wheat Blonde', hex: '#cfa563' },
  { name: 'Copper', hex: '#a84f2b' },
  { name: 'Silver', hex: '#b8bec7' },
  { name: 'Indigo', hex: '#384b7a' },
] as const

export const EYE_PRESETS = [
  { name: 'Charcoal', hex: '#1f2634' },
  { name: 'Steel Blue', hex: '#2e5d8c' },
  { name: 'Emerald', hex: '#346b4c' },
  { name: 'Hazel', hex: '#63462c' },
  { name: 'Amber', hex: '#8a5628' },
  { name: 'Violet', hex: '#5a4673' },
] as const

export interface MedievalFactionPalettePreset {
  readonly id: 'azure_silver' | 'crimson_gold'
  readonly label: string
  readonly avatar: PaletteColors
  readonly banner: PaletteColors
}

/**
 * 2-Faction medieval team palette presets built strictly on Chisel's 7 semantic UV regions:
 * - Avatars/armor: `primary` drives surcoat/cloak/shield field, `accent` drives heraldic trim/crest,
 *   `metal` drives forged steel plate, `secondary` drives leather belts/boots.
 * - `prop_war_banner`: `accent` drives the waving banner cloth, `metal` drives the heraldic emblem
 *   & fringe, while `primary` (oak pole) and `skin` (stone plinth) stay grounded.
 */
export const MEDIEVAL_FACTION_PALETTES: readonly MedievalFactionPalettePreset[] = [
  {
    id: 'azure_silver',
    label: 'Azure Vanguard (Azure / Silver)',
    avatar: {
      skin: '#d8a67e',
      hair: '#3e2d24',
      primary: '#265394',
      secondary: '#3c4554',
      accent: '#d4dde8',
      metal: '#a8b4c2',
      eye: '#2e5d8c',
    },
    banner: {
      skin: '#a39c8c',
      hair: '#63733b',
      primary: '#785432',
      secondary: '#4a3628',
      accent: '#265394',
      metal: '#d4dde8',
      eye: '#1f2634',
    },
  },
  {
    id: 'crimson_gold',
    label: 'Crimson Order (Crimson / Gold)',
    avatar: {
      skin: '#d8a67e',
      hair: '#2b2422',
      primary: '#9e262b',
      secondary: '#4e3422',
      accent: '#e0ad38',
      metal: '#949ca6',
      eye: '#63462c',
    },
    banner: {
      skin: '#a39c8c',
      hair: '#63733b',
      primary: '#785432',
      secondary: '#4a3628',
      accent: '#9e262b',
      metal: '#e0ad38',
      eye: '#1f2634',
    },
  },
] as const
