import { z } from 'zod'
import cyberpunk from './data/lights/cyberpunk.json'
import medieval from './data/lights/medieval.json'
import monsters from './data/lights/monsters.json'
import school from './data/lights/school.json'
import sim from './data/lights/sim.json'
import space from './data/lights/space.json'
import ww2 from './data/lights/ww2.json'
import { CONTEXT_PACK_KEYS, type ContextPackKey } from './packs'
import { PALETTE_REGIONS } from './palette'

/**
 * The light map of a pack: which props are light sources, and the soft halos that each placement of
 * such a prop gets on the Context Stage. The stage draws all halos of a layout in one instanced
 * additive draw call, so a light costs fill rate but no draw call.
 *
 * Halo kinds:
 * - `glow`: a quad that turns to face the camera. Use it for a lamp, a flame, a sign face or a crystal.
 * - `floor`: a horizontal pool of light that faces up. Put its offset 0.02 m above the floor it lights.
 * - `wall`: a vertical pool of light in the prop XY plane. It faces the prop +Z direction.
 *
 * Offsets are in prop space: meters, +Y up, before the placement rotation. `npm run lights:probe`
 * prints where each palette region of a prop is.
 */
export const HALO_KINDS = ['glow', 'floor', 'wall'] as const
export type HaloKind = (typeof HALO_KINDS)[number]

const point = z.tuple([z.number(), z.number(), z.number()])
const swatch = z.string().regex(/^#[0-9a-f]{6}$/i)

export const haloSchema = z.strictObject({
  kind: z.enum(HALO_KINDS),
  offset: point,
  /** sRGB color of the light. */
  color: swatch,
  /** Radius of the halo in meters. The light falls to zero at this radius. */
  radius: z.number().positive().max(6),
  /** Peak strength at the center, before the pack `haloGain`. */
  intensity: z.number().positive().max(3),
})
export type Halo = z.infer<typeof haloSchema>

export const emissiveSlotSchema = z.strictObject({
  region: z.enum(PALETTE_REGIONS),
  strength: z.number().positive().max(2),
})
export type EmissiveSlot = z.infer<typeof emissiveSlotSchema>

export const translucentOpticsSchema = z.strictObject({
  /** Base alpha of the translucent mesh (0.1..0.95). */
  opacity: z.number().min(0.1).max(0.95),
  /** Use additive blending (ideal for holograms, flames, energy beams). Default true. */
  additive: z.boolean().optional(),
  /** Fresnel edge glow boost (0..2, default 0.85). */
  fresnel: z.number().min(0).max(2).optional(),
})
export type TranslucentOptics = z.infer<typeof translucentOpticsSchema>

export const lightEntrySchema = z.strictObject({
  /**
   * One or two palette regions that emit light. The stage adds `strength` times the region color
   * to the lit color, and the region skips tone mapping, so a saturated sign keeps its hue.
   */
  emissive: z.union([emissiveSlotSchema, z.array(emissiveSlotSchema).min(1).max(2)]).optional(),
  /** Optional translucent/hologram rendering mode for this prop (batched into one additive chunk). */
  translucent: translucentOpticsSchema.optional(),
  halos: z.array(haloSchema).max(4),
}).refine(
  (entry) => Boolean(entry.emissive) || Boolean(entry.translucent) || entry.halos.length > 0,
  'A light-map entry needs an emissive region, translucent optics, or at least one halo.',
)
export type LightEntry = z.infer<typeof lightEntrySchema>

export const lightMapSchema = z.strictObject({
  version: z.literal(1),
  pack: z.enum(CONTEXT_PACK_KEYS),
  /**
   * Multiplies every halo intensity and emissive strength of the pack. A day pack keeps it low, so
   * halos tint the light and do not wash out a sunlit scene. A night pack keeps it near 1.
   */
  gain: z.strictObject({ halo: z.number().positive().max(2), emissive: z.number().positive().max(2) }),
  props: z.record(z.string().regex(/^(?:prop|dest)_[a-z0-9_]+$/), lightEntrySchema),
})
export type LightMap = z.infer<typeof lightMapSchema>

function parseLightMaps(sources: Record<ContextPackKey, unknown>): Record<ContextPackKey, LightMap> {
  const maps = {} as Record<ContextPackKey, LightMap>
  for (const pack of CONTEXT_PACK_KEYS) {
    const map = lightMapSchema.parse(sources[pack])
    if (map.pack !== pack) throw new Error(`The light map data/lights/${pack}.json names the pack "${map.pack}".`)
    maps[pack] = map
  }
  return maps
}

export const LIGHT_MAPS: Readonly<Record<ContextPackKey, LightMap>> = parseLightMaps({ cyberpunk, medieval, monsters, school, sim, space, ww2 })
