import { z } from 'zod'
import { PROPORTION_DEFAULTS, type AvatarProportions } from '@chisel/contracts/catalog'
import { leafFor } from '@chisel/contracts/packs'
import type { PaletteColors } from '@chisel/contracts/palette'
import { RIG_IDS, RIG_SPECS, type RigId } from '@chisel/contracts/rig'
import { PINS } from '../pins'
import type { PolyAvatarSelection, PolyPartIndex } from './composePolyAvatar'

export const AVATAR_CONFIG_SCHEMA_VERSION = 'run-chisel-avatar/v1' as const

const hexColorSchema = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Colors must be 6-digit hex (#rrggbb).')
const rigIdSchema = z.enum(RIG_IDS)
const nullableId = z.string().min(1).nullable()

const paletteSchema = z.object({
  skin: hexColorSchema,
  hair: hexColorSchema,
  primary: hexColorSchema,
  secondary: hexColorSchema,
  accent: hexColorSchema,
  metal: hexColorSchema,
  eye: hexColorSchema.optional(),
})

const proportionsPatchSchema = z
  .object({
    height: z.number().min(0.5).max(2.0).optional(),
    build: z.number().min(-1).max(1).optional(),
    legRatio: z.number().min(0.5).max(1.8).optional(),
    shoulderWidth: z.number().min(0.5).max(2.0).optional(),
    torsoBulk: z.number().min(0.5).max(2.0).optional(),
    waistScale: z.number().min(0.5).max(2.0).optional(),
    headScale: z.number().min(0.5).max(2.0).optional(),
    neckScale: z.number().min(0.5).max(2.0).optional(),
    limbThickness: z.number().min(0.5).max(2.0).optional(),
    armLength: z.number().min(0.5).max(2.0).optional(),
    handScale: z.number().min(0.5).max(2.0).optional(),
    footScale: z.number().min(0.5).max(2.0).optional(),
    bodyLength: z.number().min(0.5).max(2.0).optional(),
    faceJaw: z.number().min(-1).max(1).optional(),
    faceNose: z.number().min(-1).max(1).optional(),
    faceBrow: z.number().min(-1).max(1).optional(),
    faceSmile: z.number().min(-1).max(1).optional(),
    faceBlink: z.number().min(0).max(1).optional(),
  })
  .strict()

const slotsSchema = z.object({
  body: z.string().min(1),
  head: nullableId.optional().default(null),
  hair: nullableId.optional().default(null),
  torso: nullableId.optional().default(null),
  legs: nullableId.optional().default(null),
  headwear: nullableId.optional().default(null),
  back: nullableId.optional().default(null),
  heldRight: nullableId.optional().default(null),
  heldLeft: nullableId.optional().default(null),
})

const structuredConfigSchema = z.object({
  schema: z.literal(AVATAR_CONFIG_SCHEMA_VERSION).optional(),
  rigId: rigIdSchema.optional(),
  presetId: nullableId.optional(),
  slots: slotsSchema,
  proportions: proportionsPatchSchema.optional(),
  palette: paletteSchema,
  animation: z
    .object({
      clip: z.string().min(1),
      holdPhase: z.number().min(0).max(1).nullable().optional(),
    })
    .optional(),
  clip: z.string().min(1).optional(),
  holdPhase: z.number().min(0).max(1).nullable().optional(),
})

const flatSelectionSchema = z.object({
  rigId: rigIdSchema.optional(),
  presetId: nullableId.optional(),
  body: z.string().min(1),
  head: nullableId.optional().default(null),
  hair: nullableId.optional().default(null),
  torso: nullableId.optional().default(null),
  legs: nullableId.optional().default(null),
  headwear: nullableId.optional().default(null),
  back: nullableId.optional().default(null),
  heldRight: nullableId.optional().default(null),
  heldLeft: nullableId.optional().default(null),
  clip: z.string().min(1).optional(),
  holdPhase: z.number().min(0).max(1).nullable().optional(),
  palette: paletteSchema,
  proportions: proportionsPatchSchema.optional(),
})

export interface AvatarConfigDocument {
  schema: typeof AVATAR_CONFIG_SCHEMA_VERSION
  rigId: RigId
  presetId: string | null
  slots: {
    body: string
    head: string | null
    hair: string | null
    torso: string | null
    legs: string | null
    headwear: string | null
    back: string | null
    heldRight: string | null
    heldLeft: string | null
  }
  proportions: AvatarProportions
  palette: PaletteColors
  animation: {
    clip: string
    holdPhase: number | null
  }
  leaves: Record<string, string>
}

function roundProp(value: number): number {
  return Math.round(value * 1000) / 1000
}

function collectUsedLeaves(selection: PolyAvatarSelection, index: PolyPartIndex): Record<string, string> {
  const leafIds = new Set<string>()
  const rigRef = index.rigRefFor(selection.rigId)
  leafIds.add(rigRef.leafId)
  const partIds = [
    selection.body,
    selection.head,
    selection.hair,
    selection.torso,
    selection.legs,
    selection.headwear,
    selection.back,
  ]
  for (const id of partIds) {
    if (!id) continue
    const part = index.partsById.get(id)
    if (part) leafIds.add(leafFor(part.pack, part.leaf).id)
  }
  for (const id of [selection.heldRight, selection.heldLeft]) {
    if (!id) continue
    const held = index.heldById.get(id)
    if (held) leafIds.add(leafFor(held.pack, held.leaf).id)
  }
  const leaves: Record<string, string> = {}
  for (const leafId of [...leafIds].sort()) {
    const pin = PINS[leafId]
    if (pin) leaves[leafId] = pin
  }
  return leaves
}

/** Build a clean, copy-pasteable JSON document capturing the complete parametric avatar configuration. */
export function buildAvatarConfigDocument(
  selection: PolyAvatarSelection,
  index: PolyPartIndex,
  options?: { presetId?: string | null; holdPhase?: number | null },
): AvatarConfigDocument {
  const p = { ...PROPORTION_DEFAULTS, ...selection.proportions }
  const proportions: AvatarProportions = {
    height: roundProp(p.height),
    build: roundProp(p.build ?? 0),
    legRatio: roundProp(p.legRatio ?? 1),
    shoulderWidth: roundProp(p.shoulderWidth),
    torsoBulk: roundProp(p.torsoBulk),
    waistScale: roundProp(p.waistScale),
    headScale: roundProp(p.headScale),
    neckScale: roundProp(p.neckScale ?? 1),
    limbThickness: roundProp(p.limbThickness),
    armLength: roundProp(p.armLength ?? 1),
    handScale: roundProp(p.handScale ?? 1),
    footScale: roundProp(p.footScale ?? 1),
    bodyLength: roundProp(p.bodyLength ?? 1),
    faceJaw: roundProp(p.faceJaw ?? 0),
    faceNose: roundProp(p.faceNose ?? 0),
    faceBrow: roundProp(p.faceBrow ?? 0),
    faceSmile: roundProp(p.faceSmile ?? 0),
    faceBlink: roundProp(p.faceBlink ?? 0),
  }
  const palette: PaletteColors = {
    skin: selection.palette.skin,
    hair: selection.palette.hair,
    eye: selection.palette.eye ?? '#1f2634',
    primary: selection.palette.primary,
    secondary: selection.palette.secondary,
    accent: selection.palette.accent,
    metal: selection.palette.metal,
  }
  return {
    schema: AVATAR_CONFIG_SCHEMA_VERSION,
    rigId: selection.rigId,
    presetId: options?.presetId ?? null,
    slots: {
      body: selection.body,
      head: selection.head,
      hair: selection.hair,
      torso: selection.torso,
      legs: selection.legs,
      headwear: selection.headwear,
      back: selection.back,
      heldRight: selection.heldRight,
      heldLeft: selection.heldLeft,
    },
    proportions,
    palette,
    animation: {
      clip: selection.clip,
      holdPhase: options?.holdPhase !== undefined && options.holdPhase !== null ? roundProp(options.holdPhase) : null,
    },
    leaves: collectUsedLeaves(selection, index),
  }
}

export function serializeAvatarConfigJson(
  selection: PolyAvatarSelection,
  index: PolyPartIndex,
  options?: { presetId?: string | null; holdPhase?: number | null },
): string {
  return JSON.stringify(buildAvatarConfigDocument(selection, index, options), null, 2)
}

export type ParseAvatarConfigResult =
  | { ok: true; selection: PolyAvatarSelection; holdPhase: number | null; presetId: string | null }
  | { ok: false; error: string }

/** Parse and validate either a `run-chisel-avatar/v1` config document or a flat `PolyAvatarSelection` JSON string. */
export function parseAvatarConfigJson(raw: string, index: PolyPartIndex): ParseAvatarConfigResult {
  let parsedJson: unknown
  try {
    parsedJson = JSON.parse(raw)
  } catch (err) {
    return { ok: false, error: `Invalid JSON syntax: ${(err as Error).message}` }
  }
  if (!parsedJson || typeof parsedJson !== 'object' || Array.isArray(parsedJson)) {
    return { ok: false, error: 'Avatar config must be a JSON object.' }
  }

  const hasSlots = 'slots' in parsedJson
  let rigId: RigId | undefined
  let presetId: string | null = null
  let slots: AvatarConfigDocument['slots']
  let palette: PaletteColors
  let proportionsPatch: Partial<AvatarProportions> | undefined
  let clip: string | undefined
  let holdPhase: number | null = null

  if (hasSlots) {
    const res = structuredConfigSchema.safeParse(parsedJson)
    if (!res.success) {
      const issue = res.error.issues[0]
      return { ok: false, error: `${issue?.path.join('.') || 'config'}: ${issue?.message ?? 'Invalid config'}` }
    }
    rigId = res.data.rigId
    presetId = res.data.presetId ?? null
    slots = res.data.slots
    palette = { ...res.data.palette, eye: res.data.palette.eye ?? '#1f2634' }
    proportionsPatch = res.data.proportions
    clip = res.data.animation?.clip ?? res.data.clip
    holdPhase = res.data.animation?.holdPhase ?? res.data.holdPhase ?? null
  } else {
    const res = flatSelectionSchema.safeParse(parsedJson)
    if (!res.success) {
      const issue = res.error.issues[0]
      return { ok: false, error: `${issue?.path.join('.') || 'config'}: ${issue?.message ?? 'Invalid config'}` }
    }
    rigId = res.data.rigId
    presetId = res.data.presetId ?? null
    slots = {
      body: res.data.body,
      head: res.data.head,
      hair: res.data.hair,
      torso: res.data.torso,
      legs: res.data.legs,
      headwear: res.data.headwear,
      back: res.data.back,
      heldRight: res.data.heldRight,
      heldLeft: res.data.heldLeft,
    }
    palette = { ...res.data.palette, eye: res.data.palette.eye ?? '#1f2634' }
    proportionsPatch = res.data.proportions
    clip = res.data.clip
    holdPhase = res.data.holdPhase ?? null
  }

  const bodyPart = index.partsById.get(slots.body)
  if (!bodyPart || bodyPart.slot !== 'body') {
    return { ok: false, error: `Unknown body part "${slots.body}".` }
  }
  const resolvedRigId: RigId = bodyPart.rigId ?? 'ual1'
  if (rigId && rigId !== resolvedRigId) {
    return { ok: false, error: `Body "${slots.body}" uses rig "${resolvedRigId}", not "${rigId}".` }
  }

  const checkPart = (slot: 'head' | 'hair' | 'torso' | 'legs' | 'headwear' | 'back', id: string | null): string | null => {
    if (!id) return null
    if (resolvedRigId !== 'ual1') return `Slot "${slot}" is only supported on the "ual1" rig.`
    const part = index.partsById.get(id)
    if (!part) return `Unknown ${slot} part "${id}".`
    if (part.slot !== slot) return `Part "${id}" belongs to slot "${part.slot}", not "${slot}".`
    if ((part.rigId ?? 'ual1') !== resolvedRigId) return `Part "${id}" uses rig "${part.rigId}", not "${resolvedRigId}".`
    return null
  }
  for (const slot of ['head', 'hair', 'torso', 'legs', 'headwear', 'back'] as const) {
    const err = checkPart(slot, slots[slot])
    if (err) return { ok: false, error: err }
  }

  const checkHeld = (hand: 'hand_r' | 'hand_l', label: string, id: string | null): string | null => {
    if (!id) return null
    if (resolvedRigId !== 'ual1') return `${label} is only supported on the "ual1" rig.`
    const held = index.heldById.get(id)
    if (!held) return `Unknown held item "${id}".`
    if (held.hand !== hand) return `Held item "${id}" mounts on "${held.hand}", not "${hand}".`
    return null
  }
  const heldRErr = checkHeld('hand_r', 'heldRight', slots.heldRight)
  if (heldRErr) return { ok: false, error: heldRErr }
  const heldLErr = checkHeld('hand_l', 'heldLeft', slots.heldLeft)
  if (heldLErr) return { ok: false, error: heldLErr }

  const rigClips = RIG_SPECS[resolvedRigId].clips
  const resolvedClip = clip ?? rigClips[0]!
  if (!rigClips.includes(resolvedClip)) {
    return { ok: false, error: `Unknown clip "${resolvedClip}" for rig "${resolvedRigId}".` }
  }

  return {
    ok: true,
    presetId,
    holdPhase,
    selection: {
      rigId: resolvedRigId,
      body: slots.body,
      head: resolvedRigId === 'ual1' ? slots.head : null,
      hair: resolvedRigId === 'ual1' ? slots.hair : null,
      torso: resolvedRigId === 'ual1' ? slots.torso : null,
      legs: resolvedRigId === 'ual1' ? slots.legs : null,
      headwear: resolvedRigId === 'ual1' ? slots.headwear : null,
      back: resolvedRigId === 'ual1' ? slots.back : null,
      heldRight: resolvedRigId === 'ual1' ? slots.heldRight : null,
      heldLeft: resolvedRigId === 'ual1' ? slots.heldLeft : null,
      clip: resolvedClip,
      palette: { ...palette, eye: palette.eye ?? '#1f2634' },
      proportions: { ...PROPORTION_DEFAULTS, ...proportionsPatch },
    },
  }
}
