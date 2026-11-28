import { z } from 'zod'
import rawAtmosphere from './data/stage-atmosphere.json'
import { CONTEXT_PACK_KEYS, type ContextPackKey } from './packs'

/**
 * Canonical per-route atmosphere contract (`data/stage-atmosphere.json`) shared between
 * `run-chisel-packs` validation, `games/run-chisel-showcase`, and downstream RUN games.
 *
 * Volumetric mist columns are strictly `Points`-based (`count <= 64`, `opacity <= 0.2`) so they
 * never pollute `GTAOPass`'s override depth pass.
 */

const vec3 = z.tuple([z.number(), z.number(), z.number()])
const vec2 = z.tuple([z.number().positive(), z.number().positive()])
const hex = z.string().regex(/^#[0-9a-f]{6}$/i, 'Use a #rrggbb color.')
const routeKeyPattern = new RegExp(`^(${CONTEXT_PACK_KEYS.join('|')})/[a-z0-9_-]+$`)

export const routePointLightSchema = z.strictObject({
  position: vec3,
  color: hex,
  intensity: z.number().positive().max(40),
  distance: z.number().positive().max(40),
})
export type RoutePointLightSpec = z.infer<typeof routePointLightSchema>

export const routeParticleSchema = z.strictObject({
  center: vec3,
  spread: vec3,
  count: z.number().int().min(1).max(200),
  color: hex,
  size: z.number().positive().max(64),
  opacity: z.number().positive().max(1),
  riseSpeed: z.number().nonnegative().max(4),
  additive: z.boolean(),
})
export type RouteParticleSpec = z.infer<typeof routeParticleSchema>

export const routeVolumetricSchema = z.strictObject({
  center: vec3,
  spread: vec3,
  count: z.number().int().min(1).max(64),
  color: hex,
  baseSize: z.number().positive().max(140),
  opacity: z.number().positive().max(0.2),
})
export type RouteVolumetricSpec = z.infer<typeof routeVolumetricSchema>

export const routeSunbeamSchema = z.strictObject({
  center: vec3,
  spread: vec3,
  count: z.number().int().min(1).max(16),
  color: hex,
  baseSize: z.number().positive().max(260),
  opacity: z.number().positive().max(0.18),
  angleDeg: z.number().min(-75).max(75),
})
export type RouteSunbeamSpec = z.infer<typeof routeSunbeamSchema>

export const DECAL_STYLES = [
  'sign',
  'holo-map',
  'neon-kanji',
  'ad-sneaker',
  'ad-soda',
  'ad-ramen',
  'ad-blaster',
  'ad-phone',
  'vending-cat',
  'blade-vertical',
  'holo-koi',
  'poster-cyber',
] as const
export type DecalStyle = (typeof DECAL_STYLES)[number]

export const routeDecalSchema = z.strictObject({
  id: z.string().min(1),
  position: vec3,
  rotationY: z.number(),
  size: vec2,
  bg: hex,
  border: hex,
  text: z.string().min(1),
  subtext: z.string().min(1).optional(),
  fg: hex,
  emissive: z.boolean().optional(),
  style: z.enum(DECAL_STYLES).optional(),
})
export type RouteDecalSpec = z.infer<typeof routeDecalSchema>

export const routeAtmosphereEntrySchema = z.strictObject({
  lights: z.array(routePointLightSchema).max(12).optional(),
  particles: routeParticleSchema.optional(),
  volumetrics: routeVolumetricSchema.optional(),
  sunbeams: routeSunbeamSchema.optional(),
  decals: z.array(routeDecalSchema).max(24).optional(),
})
export type RouteAtmosphereEntry = z.infer<typeof routeAtmosphereEntrySchema>

export const stageAtmosphereSchema = z.strictObject({
  version: z.literal(1),
  routes: z.record(z.string().regex(routeKeyPattern, 'Route key must be "<pack>/<layoutId>".'), routeAtmosphereEntrySchema),
})
export type StageAtmosphereContract = z.infer<typeof stageAtmosphereSchema>

export const STAGE_ATMOSPHERE: StageAtmosphereContract = stageAtmosphereSchema.parse(rawAtmosphere)

export function stageAtmosphereFor(context: ContextPackKey, layoutId?: string): RouteAtmosphereEntry | undefined {
  if (!layoutId) return undefined
  return STAGE_ATMOSPHERE.routes[`${context}/${layoutId}`]
}

export function stageRouteLightsFor(context: ContextPackKey, layoutId?: string): readonly RoutePointLightSpec[] {
  return stageAtmosphereFor(context, layoutId)?.lights ?? []
}

export function stageRouteParticlesFor(context: ContextPackKey, layoutId?: string): RouteParticleSpec | undefined {
  return stageAtmosphereFor(context, layoutId)?.particles
}

export function stageRouteVolumetricsFor(context: ContextPackKey, layoutId?: string): RouteVolumetricSpec | undefined {
  return stageAtmosphereFor(context, layoutId)?.volumetrics
}

export function stageRouteSunbeamsFor(context: ContextPackKey, layoutId?: string): RouteSunbeamSpec | undefined {
  return stageAtmosphereFor(context, layoutId)?.sunbeams
}

export function stageRouteDecalsFor(context: ContextPackKey, layoutId?: string): readonly RouteDecalSpec[] {
  return stageAtmosphereFor(context, layoutId)?.decals ?? []
}
