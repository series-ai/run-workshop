import { z } from 'zod'
import factionPalettesData from './data/faction-palettes.json'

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

export interface MedievalFactionTeamColors {
  readonly primary: string
  readonly secondary: string
  readonly accent: string
  readonly metal: string
  readonly eye: string
}

export interface MedievalFactionPalettePreset {
  readonly id: 'azure_silver' | 'crimson_gold'
  readonly label: string
  readonly emblem: string
  readonly bannerPropId: string
  readonly avatarTeam: MedievalFactionTeamColors
  readonly avatar: PaletteColors
  readonly banner: PaletteColors
}

/**
 * Apply a faction's team cloth/trim/metal palette onto any character without
 * overwriting the player's individual skin/hair choices.
 */
export function applyFactionTeamPalette(
  base: Pick<PaletteColors, 'skin' | 'hair'>,
  faction: MedievalFactionPalettePreset,
): PaletteColors {
  return {
    skin: base.skin,
    hair: base.hair,
    ...faction.avatarTeam,
  }
}

export interface MonsterFactionLivery {
  readonly primary: string
  readonly accent: string
}

/**
 * Apply a faction's cloth/livery colors onto any monster race while keeping
 * race-locked biology (`skin`, `hair`, `eye`) and material-locked gear (`secondary`, `metal`) untouched.
 */
export function applyMonsterFactionPalette(
  base: PaletteColors,
  livery: MonsterFactionLivery,
): PaletteColors {
  return {
    ...base,
    primary: livery.primary,
    accent: livery.accent,
  }
}

/**
 * 2-Faction medieval team palette presets loaded from the single shared JSON
 * source (`contracts/data/faction-palettes.json`) used by both TS & Python:
 * - Avatars/armor: `primary` drives surcoat/cloak/shield field, `accent` drives
 *   heraldic trim/crest (bright silver `#edf3fa` separated from darker steel `#7c8999`
 *   on Azure; rich gold `#ebb63b` reserved for emblem/trim on Crimson).
 * - `prop_war_banner_azure` / `prop_war_banner_crimson` (and legacy `prop_war_banner`):
 *   `accent` drives the waving banner cloth, `metal` drives the double-sided
 *   distinct heraldic emblem & fringe, while `primary` (oak pole) and `skin` (stone plinth) stay grounded.
 */
export const MEDIEVAL_FACTION_PALETTES: readonly MedievalFactionPalettePreset[] =
  factionPalettesData.factions.map((f) => ({
    id: f.id as 'azure_silver' | 'crimson_gold',
    label: f.label,
    emblem: f.emblem,
    bannerPropId: f.bannerPropId,
    avatarTeam: f.avatarTeam,
    avatar: {
      ...f.defaultAvatarIdentity,
      ...f.avatarTeam,
    },
    banner: f.banner,
  }))
