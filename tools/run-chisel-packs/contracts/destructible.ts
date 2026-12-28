import { z } from 'zod'
import { POLY_PACK_KEYS } from './packs'

export const FRAGMENT_MATERIALS = ['stone', 'wood', 'timber', 'foliage', 'metal', 'glass'] as const
export type FragmentMaterial = (typeof FRAGMENT_MATERIALS)[number]

const vec3 = z.tuple([z.number().finite(), z.number().finite(), z.number().finite()])

export const fragmentAabbSchema = z
  .object({
    min: vec3,
    max: vec3,
  })
  .refine(
    ({ min, max }) => min[0] <= max[0] && min[1] <= max[1] && min[2] <= max[2],
    'Fragment AABB min must be <= max on every axis.',
  )
export type FragmentAabb = z.infer<typeof fragmentAabbSchema>

/**
 * Single rigid-weighted fragment bone inside a BattleBit 80.lv-style single-draw-call
 * destructible SkinnedMesh.
 *
 * - `boneIndex` is the 1-based joint index in the GLB skin (joint 0 is always `root`).
 * - `pivot` is the bone's rest-pose local position in meters (matching the exported GLB
 *   joint translation): authored explicitly for hinged/asymmetric pieces (door leaves,
 *   shutters, piers) or computed as the vertex-weighted geometric centroid for masonry/foliage.
 *   Used for scale-to-zero collapse, debris detachment, or hinged shatter rotation.
 * - `supportedBy` lists `boneIndex` values of physically touching supporting fragments in
 *   the same structure; an empty array means this fragment is ground-anchored / foundation.
 * - `navmeshRegionId` names an atomic passage/cover region; paired door leaves and shutters
 *   carry distinct IDs (`*_left` / `*_right`) so consumers recompute clearance from all
 *   surviving fragments rather than toggling an opening on the first leaf destroyed.
 */
export const fragmentDefSchema = z.object({
  boneIndex: z.number().int().min(1),
  boneName: z.string().regex(/^frag_\d{2}$/),
  pivot: vec3.optional(),
  aabb: fragmentAabbSchema,
  hp: z.number().positive(),
  material: z.enum(FRAGMENT_MATERIALS),
  supportedBy: z.array(z.number().int().min(1)),
  navmeshRegionId: z.string().min(1).optional(),
})
export type FragmentDef = z.infer<typeof fragmentDefSchema>

export const fragmentedStructureDefSchema = z
  .object({
    version: z.literal(1),
    id: z.string().regex(/^dest_[a-z0-9_]+$/),
    pack: z.enum(POLY_PACK_KEYS),
    glbPath: z.string().regex(/\.glb$/),
    rootBone: z.literal('root'),
    bounds: z.object({
      min: vec3,
      max: vec3,
      size: vec3,
    }),
    fragmentCount: z.number().int().min(12).max(20),
    fragments: z.array(fragmentDefSchema).min(12).max(20),
  })
  .superRefine((def, ctx) => {
    if (def.fragments.length !== def.fragmentCount) {
      ctx.addIssue({
        code: 'custom',
        path: ['fragmentCount'],
        message: `fragmentCount (${def.fragmentCount}) does not match fragments.length (${def.fragments.length}).`,
      })
    }

    const byBoneIndex = new Map<number, FragmentDef>()
    for (let i = 0; i < def.fragments.length; i++) {
      const frag = def.fragments[i]!
      const expectedIndex = i + 1
      const expectedName = `frag_${String(i).padStart(2, '0')}`
      if (frag.boneIndex !== expectedIndex) {
        ctx.addIssue({
          code: 'custom',
          path: ['fragments', i, 'boneIndex'],
          message: `Expected sequential boneIndex ${expectedIndex}, got ${frag.boneIndex}.`,
        })
      }
      if (frag.boneName !== expectedName) {
        ctx.addIssue({
          code: 'custom',
          path: ['fragments', i, 'boneName'],
          message: `Expected boneName "${expectedName}", got "${frag.boneName}".`,
        })
      }
      byBoneIndex.set(frag.boneIndex, frag)
    }

    let anchorCount = 0
    for (let i = 0; i < def.fragments.length; i++) {
      const frag = def.fragments[i]!
      if (frag.supportedBy.length === 0) anchorCount++
      const seen = new Set<number>()
      for (const sup of frag.supportedBy) {
        if (sup === frag.boneIndex) {
          ctx.addIssue({
            code: 'custom',
            path: ['fragments', i, 'supportedBy'],
            message: `Fragment ${frag.boneName} cannot support itself.`,
          })
        } else if (!byBoneIndex.has(sup)) {
          ctx.addIssue({
            code: 'custom',
            path: ['fragments', i, 'supportedBy'],
            message: `Fragment ${frag.boneName} references unknown support boneIndex ${sup}.`,
          })
        } else if (seen.has(sup)) {
          ctx.addIssue({
            code: 'custom',
            path: ['fragments', i, 'supportedBy'],
            message: `Fragment ${frag.boneName} lists duplicate support boneIndex ${sup}.`,
          })
        }
        seen.add(sup)
      }
    }

    if (anchorCount === 0) {
      ctx.addIssue({
        code: 'custom',
        path: ['fragments'],
        message: 'Destructible structure must have at least one ground-anchored fragment (supportedBy: []).',
      })
    }

    // Verify support graph is acyclic (DAG) so cascade destruction always terminates cleanly.
    const state = new Map<number, 'visiting' | 'visited'>()
    const hasCycle = (boneIdx: number): boolean => {
      const s = state.get(boneIdx)
      if (s === 'visiting') return true
      if (s === 'visited') return false
      state.set(boneIdx, 'visiting')
      const frag = byBoneIndex.get(boneIdx)
      if (frag) {
        for (const sup of frag.supportedBy) {
          if (hasCycle(sup)) return true
        }
      }
      state.set(boneIdx, 'visited')
      return false
    }

    for (const frag of def.fragments) {
      if (hasCycle(frag.boneIndex)) {
        ctx.addIssue({
          code: 'custom',
          path: ['fragments'],
          message: `Support graph contains a cycle involving ${frag.boneName}.`,
        })
        break
      }
    }
  })

export type FragmentedStructureDef = z.infer<typeof fragmentedStructureDefSchema>
