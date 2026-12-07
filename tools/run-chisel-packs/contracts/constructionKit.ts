import { z } from 'zod'
import { CONTEXT_PACK_KEYS } from './packs'

const point = z.tuple([z.number(), z.number(), z.number()])
const id = z.string().regex(/^[a-z0-9_-]+$/)
const route = z.array(point).min(2)
const placement = z.strictObject({
  id: z.string().regex(/^(?:prop|dest)_[a-z0-9_]+$/),
  position: point,
  rotationY: z.number().optional(),
  hideWithRoof: z.literal(true).optional(),
  /** Distant skyline/perimeter prop: excluded from overview framing and hidden in overview, shown in route views without casting shadows. */
  backdrop: z.literal(true).optional(),
})

const interiorVolume = z.strictObject({
  min: point,
  max: point,
  /** Ambient/sun attenuation factor inside this room (0.2..1.0, default 0.48). Emissives and halos stay full strength. */
  shade: z.number().min(0.2).max(1).optional(),
}).refine(
  ({ min, max }) => min[0] < max[0] && min[1] < max[1] && min[2] < max[2],
  'Interior volume min must be strictly less than max on all axes.',
)
export type InteriorVolume = z.infer<typeof interiorVolume>

const constructionLayoutSchema = z.strictObject({
  id,
  title: z.string().trim().min(1),
  width: z.number().positive(),
  depth: z.number().positive(),
  props: z.array(placement).min(1),
  route,
  alternateRoutes: z.record(id, route).optional(),
  routeEndTargets: z.strictObject({
    main: point.optional(),
    alternates: z.record(id, point).optional(),
  }).optional(),
  interiorVolumes: z.array(interiorVolume).max(8).optional(),
  view: point.refine(([x, y, z]) => y > 0 && (x !== 0 || z !== 0), 'Use an oblique camera direction above the layout'),
})
export type ConstructionLayout = z.infer<typeof constructionLayoutSchema>

export const constructionKitSchema = z.strictObject({
  pack: z.enum(CONTEXT_PACK_KEYS),
  layouts: z.array(constructionLayoutSchema).min(2).superRefine((layouts, ctx) => {
    const ids = new Set<string>()
    for (const [index, layout] of layouts.entries()) {
      if (ids.has(layout.id)) {
        ctx.addIssue({ code: 'custom', path: [index, 'id'], message: `Duplicate layout ID "${layout.id}"` })
      }
      ids.add(layout.id)
    }
  }),
})
