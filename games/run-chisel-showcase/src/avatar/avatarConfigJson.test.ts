import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { packCatalogSchema, type PackCatalog } from '@chisel/contracts/catalog'
import { POLY_PACK_KEYS } from '@chisel/contracts/packs'
import { PolyPartIndex, selectionFromPreset } from './composePolyAvatar'
import {
  AVATAR_CONFIG_SCHEMA_VERSION,
  buildAvatarConfigDocument,
  parseAvatarConfigJson,
  serializeAvatarConfigJson,
} from './avatarConfigJson'

function loadAllCatalogs(): PackCatalog[] {
  const catalogDir = resolve(import.meta.dirname, '../../public/catalog')
  return POLY_PACK_KEYS.map((pack) =>
    packCatalogSchema.parse(JSON.parse(readFileSync(resolve(catalogDir, pack, 'catalog.json'), 'utf8'))),
  )
}

describe('avatarConfigJson', () => {
  const catalogs = loadAllCatalogs()
  const index = new PolyPartIndex(catalogs)
  const presets = catalogs.flatMap((c) => c.presets)

  it('round-trips a modified UAL1 avatar with slots, proportions, palette, holdPhase, and pinned leaves', () => {
    const base = selectionFromPreset(presets.find((p) => p.id === 'cyber_neon_hacker')!)
    const modified = {
      ...base,
      proportions: { ...base.proportions, height: 1.15, shoulderWidth: 1.24, faceSmile: 0.65 },
      palette: { ...base.palette, primary: '#ff3388', accent: '#22eeff' },
    }
    const json = serializeAvatarConfigJson(modified, index, { presetId: null, holdPhase: 0.42 })
    const doc = JSON.parse(json)
    expect(doc.schema).toBe(AVATAR_CONFIG_SCHEMA_VERSION)
    expect(doc.leaves['run-chisel-core/3D/characters']).toBeTruthy()
    expect(doc.leaves['run-chisel-cyberpunk/3D/characters']).toBeTruthy()

    const parsed = parseAvatarConfigJson(json, index)
    expect(parsed.ok).toBe(true)
    if (!parsed.ok) return
    expect(parsed.holdPhase).toBe(0.42)
    expect(parsed.selection.body).toBe(modified.body)
    expect(parsed.selection.torso).toBe(modified.torso)
    expect(parsed.selection.proportions.height).toBe(1.15)
    expect(parsed.selection.proportions.faceSmile).toBe(0.65)
    expect(parsed.selection.palette.primary).toBe('#ff3388')
    expect(parsed.selection.palette.accent).toBe('#22eeff')
  })

  it('round-trips a non-UAL1 creature rig preset', () => {
    const dragonPreset = presets.find((p) => p.rigId === 'dragon')!
    const sel = selectionFromPreset(dragonPreset)
    const doc = buildAvatarConfigDocument(sel, index, { presetId: dragonPreset.id, holdPhase: null })
    expect(doc.rigId).toBe('dragon')
    expect(doc.leaves['run-chisel-monsters/3D/characters']).toBeTruthy()

    const parsed = parseAvatarConfigJson(JSON.stringify(doc), index)
    expect(parsed.ok).toBe(true)
    if (!parsed.ok) return
    expect(parsed.selection.rigId).toBe('dragon')
    expect(parsed.selection.body).toBe(dragonPreset.body)
    expect(parsed.presetId).toBe(dragonPreset.id)
  })

  it('also accepts a flat PolyAvatarSelection JSON payload', () => {
    const sel = selectionFromPreset(presets.find((p) => p.id === 'medieval_knight')!)
    const parsed = parseAvatarConfigJson(JSON.stringify(sel), index)
    expect(parsed.ok).toBe(true)
    if (!parsed.ok) return
    expect(parsed.selection.torso).toBe(sel.torso)
    expect(parsed.selection.heldRight).toBe(sel.heldRight)
  })

  it('rejects unknown part ids, bad hex colors, and mismatched clips clearly', () => {
    const sel = selectionFromPreset(presets.find((p) => p.id === 'medieval_knight')!)
    const baseDoc = buildAvatarConfigDocument(sel, index)

    const badPart = parseAvatarConfigJson(JSON.stringify({ ...baseDoc, slots: { ...baseDoc.slots, torso: 'torso_nonexistent' } }), index)
    expect(badPart.ok).toBe(false)

    const badColor = parseAvatarConfigJson(JSON.stringify({ ...baseDoc, palette: { ...baseDoc.palette, primary: 'red' } }), index)
    expect(badColor.ok).toBe(false)

    const badClip = parseAvatarConfigJson(JSON.stringify({ ...baseDoc, animation: { clip: 'Fake_Clip', holdPhase: null } }), index)
    expect(badClip.ok).toBe(false)
  })
})
