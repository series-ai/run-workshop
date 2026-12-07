import { z } from 'zod'
import {
  HUMANOID_PROPORTION_DEFAULTS,
  PROPORTION_DEFAULTS,
  type AvatarProportions,
} from '@voxchar/contracts/catalog'
import { leafFor } from '@voxchar/contracts/packs'
import { resolvePaletteColors, type PaletteColors } from '@voxchar/contracts/palette'
import { RIG_IDS, RIG_SPECS, type RigId } from '@voxchar/contracts/rig'
import { PINS } from '../pins'
import type { PolyAvatarSelection, PolyPartIndex } from './composePolyAvatar'

export const AVATAR_CONFIG_SCHEMA_VERSION = 'run-cubix-avatar/v1' as const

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
  trim: hexColorSchema.optional(),
  leather: hexColorSchema.optional(),
  visor: hexColorSchema.optional(),
  detail: hexColorSchema.optional(),
})

const proportionsPatchSchema = z
  .object({
    height: z.number().min(0.65).max(1.55).optional(),
    build: z.number().min(-1).max(1).optional(),
    legRatio: z.number().min(0.7).max(1.4).optional(),
    shoulderWidth: z.number().min(0.7).max(1.75).optional(),
    torsoBulk: z.number().min(0.7).max(1.75).optional(),
    waistScale: z.number().min(0.7).max(1.65).optional(),
    headScale: z.number().min(0.75).max(1.5).optional(),
    neckScale: z.number().min(0.7).max(1.5).optional(),
    limbThickness: z.number().min(0.7).max(1.75).optional(),
    armLength: z.number().min(0.75).max(1.55).optional(),
    handScale: z.number().min(0.7).max(1.5).optional(),
    footScale: z.number().min(0.75).max(1.45).optional(),
    bodyLength: z.number().min(0.7).max(1.45).optional(),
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
  leaves: z.record(z.string(), z.string()).optional(),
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
  leaves: z.record(z.string(), z.string()).optional(),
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
  palette: Required<PaletteColors>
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
  leafIds.add(index.rigRefFor(selection.rigId).leafId)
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

/** Build a clean, copy-pasteable JSON document capturing the complete Cubix parametric avatar configuration. */
export function buildAvatarConfigDocument(
  selection: PolyAvatarSelection,
  index: PolyPartIndex,
  options?: { presetId?: string | null; holdPhase?: number | null },
): AvatarConfigDocument {
  const base = selection.rigId === 'ual1' ? HUMANOID_PROPORTION_DEFAULTS : PROPORTION_DEFAULTS
  const p = { ...base, ...selection.proportions }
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
  }
  const resolved = resolvePaletteColors(selection.palette)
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
    palette: { ...resolved },
    animation: {
      clip: selection.clip,
      holdPhase:
        options?.holdPhase !== undefined && options.holdPhase !== null ? roundProp(options.holdPhase) : null,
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

/**
 * Copy text to clipboard with an iframe-safe hidden-textarea fallback
 * (cross-origin hosts like RUN.world may block `navigator.clipboard.writeText`).
 */
export async function copyTextToClipboard(text: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text)
      return true
    } catch {
      // Fall through to execCommand('copy') for cross-origin iframes.
    }
  }
  if (typeof document !== 'undefined') {
    try {
      const el = document.createElement('textarea')
      el.value = text
      el.setAttribute('readonly', '')
      el.style.position = 'fixed'
      el.style.top = '0'
      el.style.left = '-9999px'
      el.style.opacity = '0'
      document.body.appendChild(el)
      el.focus()
      el.select()
      const ok = document.execCommand('copy')
      document.body.removeChild(el)
      return ok
    } catch {
      return false
    }
  }
  return false
}

/** Trigger a client-side `.json` file download for an exported avatar configuration. */
export function downloadAvatarConfigJson(jsonText: string, baseName = 'cubix-avatar'): void {
  if (typeof document === 'undefined' || typeof URL === 'undefined') return
  const safeName = baseName.toLowerCase().replace(/[^a-z0-9_-]+/g, '-').replace(/^-|-$/g, '') || 'cubix-avatar'
  const blob = new Blob([jsonText + '\n'], { type: 'application/json;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = `${safeName}.cubix-avatar.json`
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export type ParseAvatarConfigResult =
  | { ok: true; selection: PolyAvatarSelection; presetId: string | null; holdPhase: number | null; warnings: string[] }
  | { ok: false; error: string }

/** Parse and validate an avatar JSON config (structured `run-cubix-avatar/v1` or flat selection) against the catalog. */
export function parseAvatarConfigJson(rawText: string, index: PolyPartIndex): ParseAvatarConfigResult {
  let parsedJson: unknown
  try {
    parsedJson = JSON.parse(rawText)
  } catch (err) {
    return { ok: false, error: `Invalid JSON: ${err instanceof Error ? err.message : String(err)}` }
  }
  if (!parsedJson || typeof parsedJson !== 'object' || Array.isArray(parsedJson)) {
    return { ok: false, error: 'Avatar config must be a JSON object.' }
  }

  const hasStructuredSlots = 'slots' in parsedJson
  const result = hasStructuredSlots
    ? structuredConfigSchema.safeParse(parsedJson)
    : flatSelectionSchema.safeParse(parsedJson)

  if (!result.success) {
    const first = result.error.issues[0]
    const path = first && first.path.length > 0 ? `${first.path.join('.')}: ` : ''
    return { ok: false, error: `${path}${first?.message ?? 'Invalid avatar config.'}` }
  }

  const data = result.data
  const slots = 'slots' in data ? data.slots : data
  const bodyPart = index.partsById.get(slots.body)
  if (!bodyPart || bodyPart.slot !== 'body') {
    return { ok: false, error: `Unknown body part "${slots.body}".` }
  }
  const rigId: RigId = data.rigId ?? bodyPart.rigId
  if (bodyPart.rigId !== rigId) {
    return { ok: false, error: `Body "${slots.body}" belongs to rig "${bodyPart.rigId}", not "${rigId}".` }
  }

  const optionalSlots = [
    ['head', slots.head],
    ['hair', slots.hair],
    ['torso', slots.torso],
    ['legs', slots.legs],
    ['headwear', slots.headwear],
    ['back', slots.back],
  ] as const

  for (const [slotName, partId] of optionalSlots) {
    if (!partId) continue
    if (rigId !== 'ual1') return { ok: false, error: `Slot "${slotName}" requires rig "ual1", not "${rigId}".` }
    const part = index.partsById.get(partId)
    if (!part) return { ok: false, error: `Unknown ${slotName} part "${partId}".` }
    if (part.slot !== slotName) return { ok: false, error: `Part "${partId}" is a "${part.slot}", not "${slotName}".` }
    if (part.rigId !== rigId) return { ok: false, error: `Part "${partId}" belongs to rig "${part.rigId}", not "${rigId}".` }
  }

  for (const [hand, heldId] of [
    ['hand_r', slots.heldRight],
    ['hand_l', slots.heldLeft],
  ] as const) {
    if (!heldId) continue
    if (rigId !== 'ual1') return { ok: false, error: `Held items require rig "ual1", not "${rigId}".` }
    const held = index.heldById.get(heldId)
    if (!held) return { ok: false, error: `Unknown held item "${heldId}".` }
    if (held.hand !== hand) return { ok: false, error: `Held item "${heldId}" mounts on "${held.hand}", not "${hand}".` }
  }

  const validClips: readonly string[] = RIG_SPECS[rigId].clips
  const rawClip = ('animation' in data ? data.animation?.clip : undefined) ?? data.clip ?? validClips[0] ?? 'Idle_Loop'
  if (!validClips.includes(rawClip)) {
    return { ok: false, error: `Unknown clip "${rawClip}" for rig "${rigId}".` }
  }
  const clip = rawClip
  const holdPhase = ('animation' in data ? data.animation?.holdPhase : undefined) ?? data.holdPhase ?? null
  const baseProps = rigId === 'ual1' ? HUMANOID_PROPORTION_DEFAULTS : PROPORTION_DEFAULTS

  const warnings: string[] = []
  if (data.leaves) {
    for (const [leafId, importedHash] of Object.entries(data.leaves)) {
      const activeHash = PINS[leafId]
      if (!activeHash) {
        warnings.push(`Leaf "${leafId}" is not pinned in this build.`)
      } else if (activeHash !== importedHash) {
        warnings.push(
          `Leaf "${leafId}" version differs (${importedHash.slice(0, 8)} vs active ${activeHash.slice(0, 8)}).`,
        )
      }
    }
  }

  return {
    ok: true,
    presetId: data.presetId ?? null,
    holdPhase,
    warnings,
    selection: {
      rigId,
      body: slots.body,
      head: slots.head ?? null,
      hair: slots.hair ?? null,
      torso: slots.torso ?? null,
      legs: slots.legs ?? null,
      headwear: slots.headwear ?? null,
      back: slots.back ?? null,
      heldRight: rigId === 'ual1' ? (slots.heldRight ?? null) : null,
      heldLeft: rigId === 'ual1' ? (slots.heldLeft ?? null) : null,
      clip,
      palette: { ...resolvePaletteColors(data.palette) },
      proportions: { ...baseProps, ...data.proportions },
    },
  }
}
