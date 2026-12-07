import { z } from 'zod'
import budgetsJson from './data/budgets.json'

const classBudgetSchema = z.object({
  maxTriangles: z.number().int().positive(),
  maxMaterials: z.number().int().positive(),
  maxWeightError: z.number().positive().optional(),
  maxBytes: z.number().int().positive().optional(),
})

const propTierBudgetSchema = z.object({
  maxExtentM: z.number().positive().optional(),
  maxTriangles: z.number().int().positive(),
  maxMaterials: z.number().int().positive(),
  maxBytes: z.number().int().positive(),
})

const budgetsSchema = z.object({
  version: z.literal(1),
  targetDevice: z.string().min(1),
  mobilePolicy: z.object({
    maxDpr: z.number().positive(),
    shadowMaps: z.boolean(),
    staticShadowMapSize: z.number().int().positive().optional(),
    blobShadow: z.boolean(),
    postProcessing: z.boolean(),
    maxSimultaneousAvatars: z.number().int().positive(),
    maxDrawCallsPerAvatar: z.number().int().positive(),
    maxTrianglesPerComposedAvatar: z.number().int().positive(),
  }),
  layoutOverview: z.object({
    maxDrawCalls: z.number().int().positive(),
    maxTriangles: z.number().int().positive(),
  }),
  propTiers: z.object({
    small: propTierBudgetSchema.extend({ maxExtentM: z.number().positive() }),
    module: propTierBudgetSchema.extend({ maxExtentM: z.number().positive() }),
    hero: propTierBudgetSchema,
  }).refine(
    (tiers) =>
      tiers.small.maxExtentM < tiers.module.maxExtentM &&
      tiers.small.maxTriangles < tiers.module.maxTriangles &&
      tiers.module.maxTriangles < tiers.hero.maxTriangles &&
      tiers.small.maxBytes < tiers.module.maxBytes &&
      tiers.module.maxBytes < tiers.hero.maxBytes,
    { message: 'propTiers must increase monotonically from small -> module -> hero.' },
  ),
  classes: z.object({
    body: classBudgetSchema,
    head: classBudgetSchema,
    hair: classBudgetSchema,
    torso: classBudgetSchema,
    legs: classBudgetSchema,
    headwear: classBudgetSchema,
    back: classBudgetSchema,
    held: classBudgetSchema,
    prop: classBudgetSchema,
  }),
})

export const BUDGETS = budgetsSchema.parse(budgetsJson)
export type BudgetClass = keyof typeof BUDGETS.classes
export type PropTier = keyof typeof BUDGETS.propTiers

export interface ResolvedPropBudget {
  tier: PropTier
  maxTriangles: number
  maxMaterials: number
  maxBytes: number
}

/**
 * Classifies a world prop by its largest bounding-box extent in metres (`max(dx, dy, dz)`):
 * - `small`  (`< 2.0 m`): clutter, furniture, crates, lamps, street dressing
 * - `module` (`2.0..6.0 m`): walls, roofs, stalls, trees, standard vehicles
 * - `hero`   (`>= 6.0 m`): large structures, multi-storey buildings, keep pieces, landmarks
 */
export function propTierForBounds(size: readonly [number, number, number]): ResolvedPropBudget {
  const [dx, dy, dz] = size
  if (!Number.isFinite(dx) || !Number.isFinite(dy) || !Number.isFinite(dz) || dx < 0 || dy < 0 || dz < 0) {
    throw new Error(`Invalid prop bounds size [${size.join(', ')}]: expected non-negative finite dimensions.`)
  }
  const maxExtent = Math.max(dx, dy, dz)
  const { small, module: mod, hero } = BUDGETS.propTiers
  if (maxExtent < small.maxExtentM) return { tier: 'small', maxTriangles: small.maxTriangles, maxMaterials: small.maxMaterials, maxBytes: small.maxBytes }
  if (maxExtent < mod.maxExtentM) return { tier: 'module', maxTriangles: mod.maxTriangles, maxMaterials: mod.maxMaterials, maxBytes: mod.maxBytes }
  return { tier: 'hero', maxTriangles: hero.maxTriangles, maxMaterials: hero.maxMaterials, maxBytes: hero.maxBytes }
}
