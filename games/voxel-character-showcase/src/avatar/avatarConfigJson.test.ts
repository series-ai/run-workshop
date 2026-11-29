import { describe, expect, it } from 'vitest'
import { HUMANOID_PROPORTION_DEFAULTS, type PackCatalog } from '@voxchar/contracts/catalog'
import { CONTEXT_DEFAULT_PALETTES } from '@voxchar/contracts/palette'
import { PolyPartIndex, type PolyAvatarSelection } from './composePolyAvatar'
import { AVATAR_CONFIG_SCHEMA_VERSION, parseAvatarConfigJson, serializeAvatarConfigJson } from './avatarConfigJson'

function makeTestIndex(): PolyPartIndex {
  const core: PackCatalog = {
    version: 1,
    pack: 'core',
    label: 'Core',
    license: 'CC0-1.0',
    rigModelPath: 'core-rig.glb',
    clips: ['Idle_Loop', 'Ranged_2H_Aiming', 'Zombie_Idle_Loop'],
    parts: [
      {
        id: 'body_athletic',
        pack: 'core',
        leaf: 'characters',
        relativePath: 'core-rig.glb',
        nodeName: 'body_athletic',
        slot: 'body',
        label: 'Athletic',
        triangles: 400,
        rigId: 'ual1',
        rules: { hidesHair: false, hidesLegsUpper: false },
      },
      {
        id: 'head_rugged_hero',
        pack: 'core',
        leaf: 'characters',
        relativePath: 'core-rig.glb',
        nodeName: 'head_rugged_hero',
        slot: 'head',
        label: 'Rugged Hero',
        triangles: 120,
        rigId: 'ual1',
        rules: { hidesHair: false, hidesLegsUpper: false },
      },
    ],
    heldItems: [],
    props: [],
    levelKitProps: [],
    presets: [],
  }
  const apoc: PackCatalog = {
    version: 1,
    pack: 'apocalypse',
    label: 'Apocalypse',
    license: 'LicenseRef-RUN-Repository-Supplemental-1.0',
    clips: [],
    parts: [
      {
        id: 'torso_apoc_scavenger_coat',
        pack: 'apocalypse',
        leaf: 'characters',
        relativePath: 'apocalypse-pack.glb',
        nodeName: 'torso_apoc_scavenger_coat',
        slot: 'torso',
        label: 'Scavenger Coat',
        triangles: 260,
        rigId: 'ual1',
        rules: { hidesHair: false, hidesLegsUpper: false },
      },
      {
        id: 'legs_apoc_cargo_boots',
        pack: 'apocalypse',
        leaf: 'characters',
        relativePath: 'apocalypse-pack.glb',
        nodeName: 'legs_apoc_cargo_boots',
        slot: 'legs',
        label: 'Cargo Boots',
        triangles: 220,
        rigId: 'ual1',
        rules: { hidesHair: false, hidesLegsUpper: false },
      },
    ],
    heldItems: [
      {
        id: 'held_apoc_pump_shotgun',
        pack: 'apocalypse',
        leaf: 'characters',
        relativePath: 'held_apoc_pump_shotgun.glb',
        nodeName: 'held_apoc_pump_shotgun',
        label: 'Pump Shotgun',
        hand: 'hand_r',
        gripStyle: 'handle',
        triangles: 140,
      },
    ],
    props: [],
    levelKitProps: [],
    presets: [],
  }
  return new PolyPartIndex([core, apoc])
}

describe('Cubix avatarConfigJson', () => {
  it('round-trips a structured avatar config with new proportion controls and 10-region palette', () => {
    const index = makeTestIndex()
    const selection: PolyAvatarSelection = {
      rigId: 'ual1',
      body: 'body_athletic',
      head: 'head_rugged_hero',
      hair: null,
      torso: 'torso_apoc_scavenger_coat',
      legs: 'legs_apoc_cargo_boots',
      headwear: null,
      back: null,
      heldRight: 'held_apoc_pump_shotgun',
      heldLeft: null,
      clip: 'Ranged_2H_Aiming',
      palette: { ...CONTEXT_DEFAULT_PALETTES.apocalypse },
      proportions: {
        ...HUMANOID_PROPORTION_DEFAULTS,
        neckScale: 1.15,
        handScale: 1.1,
        footScale: 1.05,
      },
    }

    const raw = serializeAvatarConfigJson(selection, index, { presetId: 'apoc_scavenger', holdPhase: 0.25 })
    const doc = JSON.parse(raw)
    expect(doc.schema).toBe(AVATAR_CONFIG_SCHEMA_VERSION)
    expect(doc.proportions.neckScale).toBe(1.15)
    expect(doc.proportions.handScale).toBe(1.1)
    expect(doc.proportions.footScale).toBe(1.05)

    const parsed = parseAvatarConfigJson(raw, index)
    expect(parsed.ok).toBe(true)
    if (!parsed.ok) return
    expect(parsed.presetId).toBe('apoc_scavenger')
    expect(parsed.holdPhase).toBe(0.25)
    expect(parsed.selection.heldRight).toBe('held_apoc_pump_shotgun')
    expect(parsed.selection.proportions.neckScale).toBe(1.15)
    expect(parsed.selection.proportions.handScale).toBe(1.1)
    expect(parsed.selection.proportions.footScale).toBe(1.05)
    expect(parsed.selection.palette).toEqual(CONTEXT_DEFAULT_PALETTES.apocalypse)
    expect(parsed.warnings).toEqual([])
  })

  it('surfaces non-blocking version mismatch warnings when imported leaf hashes differ from active pins', () => {
    const index = makeTestIndex()
    const parsed = parseAvatarConfigJson(
      JSON.stringify({
        schema: AVATAR_CONFIG_SCHEMA_VERSION,
        slots: { body: 'body_athletic' },
        palette: CONTEXT_DEFAULT_PALETTES.apocalypse,
        leaves: {
          'run-cubix-core/3D/characters': '000000000000',
          'run-cubix-unknown/3D/missing': 'deadbeef1234',
        },
      }),
      index,
    )
    expect(parsed.ok).toBe(true)
    if (!parsed.ok) return
    expect(parsed.warnings.length).toBe(2)
    expect(parsed.warnings[0]).toContain('run-cubix-core/3D/characters')
    expect(parsed.warnings[1]).toContain('run-cubix-unknown/3D/missing')
  })

  it('rejects unknown part IDs and wrong-hand held items cleanly', () => {
    const index = makeTestIndex()
    const badSlot = parseAvatarConfigJson(
      JSON.stringify({
        slots: { body: 'body_athletic', torso: 'torso_nonexistent' },
        palette: CONTEXT_DEFAULT_PALETTES.apocalypse,
      }),
      index,
    )
    expect(badSlot.ok).toBe(false)

    const badHand = parseAvatarConfigJson(
      JSON.stringify({
        slots: { body: 'body_athletic', heldLeft: 'held_apoc_pump_shotgun' },
        palette: CONTEXT_DEFAULT_PALETTES.apocalypse,
      }),
      index,
    )
    expect(badHand.ok).toBe(false)

    const badClip = parseAvatarConfigJson(
      JSON.stringify({
        slots: { body: 'body_athletic' },
        palette: CONTEXT_DEFAULT_PALETTES.apocalypse,
        animation: { clip: 'Not_A_Real_Clip' },
      }),
      index,
    )
    expect(badClip.ok).toBe(false)
  })
})
