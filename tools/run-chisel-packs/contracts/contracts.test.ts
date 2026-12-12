import { describe, expect, it } from 'vitest'
import { BUDGETS, propTierForBounds } from './budgets'
import { AVATAR_SLOTS, REQUIRED_SLOTS } from './catalog'
import { authoredPaletteSchema } from './colorDirection'
import { fragmentedStructureDefSchema } from './destructible'
import { leavesFor, POLY_PACK_KEYS } from './packs'
import {
  applyFactionTeamPalette,
  applyMonsterFactionPalette,
  MEDIEVAL_FACTION_PALETTES,
  PALETTE_REGIONS,
  PALETTE_REGION_U,
} from './palette'
import {
  AQUATIC_RIG,
  ARACHNID_RIG,
  AVIAN_RIG,
  DRAGON_RIG,
  KAIJU_RIG,
  QUADRUPED_RIG,
  RIG_IDS,
  RIG_SPECS,
  SERPENT_RIG,
  UAL1_CLIPS,
  UAL1_JOINTS,
  UAL1_RIG,
} from './rig'

describe('run-chisel-packs contracts', () => {
  it('defines the canonical 53-joint Quaternius UAL1 skeleton, creature rigs, and clips', () => {
    expect(RIG_IDS).toEqual(['ual1', 'quadruped', 'arachnid', 'avian', 'dragon', 'kaiju', 'serpent', 'aquatic'])
    expect(UAL1_RIG.jointCount).toBe(53)
    expect(UAL1_JOINTS).toHaveLength(53)
    expect(UAL1_JOINTS[0]).toBe('root')
    expect(UAL1_JOINTS).toContain('Head')
    expect(UAL1_JOINTS).toContain('hand_r')
    expect(UAL1_JOINTS).toContain('hand_l')
    expect(UAL1_CLIPS).toHaveLength(95)
    expect(UAL1_CLIPS).toContain('Idle_Loop')
    expect(UAL1_CLIPS).toContain('Sword_Attack')
    expect(UAL1_CLIPS).toContain('Pistol_Shoot')
    expect(UAL1_CLIPS).toContain('Dance_Loop')
    expect(UAL1_CLIPS).toContain('Sword_Regular_Combo')
    expect(UAL1_CLIPS).toContain('Zombie_Walk_Fwd_Loop')
    expect(UAL1_CLIPS).toContain('Idle_TalkingPhone_Loop')
    expect(UAL1_CLIPS).toContain('Ranged_2H_Aiming')
    expect(UAL1_CLIPS).toContain('Ranged_2H_Shooting')
    expect(UAL1_CLIPS).toContain('Ranged_2H_Reload')
    expect(UAL1_CLIPS).toContain('Prone_Idle_Loop')
    expect(UAL1_CLIPS).toContain('Prone_Crawl_Fwd')
    expect(UAL1_CLIPS).toContain('Downed_Idle_Loop')
    expect(UAL1_CLIPS).toContain('Drag_Ally_Loop')
    expect(UAL1_CLIPS).toContain('Bow_Draw_Hold')
    expect(UAL1_CLIPS).toContain('Bow_Shoot')

    expect(QUADRUPED_RIG.joints).toHaveLength(23)
    expect(ARACHNID_RIG.joints).toHaveLength(28)
    expect(AVIAN_RIG.joints).toHaveLength(21)
    expect(DRAGON_RIG.joints).toHaveLength(28)
    expect(KAIJU_RIG.joints).toHaveLength(22)
    expect(SERPENT_RIG.joints).toHaveLength(12)
    expect(AQUATIC_RIG.joints).toHaveLength(13)

    expect(RIG_SPECS.quadruped.clips).toEqual([
      'Idle',
      'Walk',
      'Run',
      'Attack',
      'Death',
      'Howl',
      'Trot',
      'Jump',
      'Sit',
      'Sleep',
      'Sneak',
      'Bite',
      'Swim',
      'Eating',
      'Rear',
      'Kick',
    ])
    expect(RIG_SPECS.arachnid.clips).toEqual(['Idle', 'Walk', 'Run', 'Attack', 'Death', 'Threat', 'Jump', 'Bite', 'Eating'])
    expect(RIG_SPECS.avian.clips).toEqual(['Idle', 'Walk', 'Hop', 'Take_Off', 'Flap', 'Glide', 'Land', 'Death'])
    expect(RIG_SPECS.dragon.clips).toEqual([
      'Idle',
      'Walk',
      'Attack',
      'Fire_Breath',
      'Roar',
      'Take_Off',
      'Fly_Flap',
      'Fly_Glide',
      'Land',
      'Hurt',
      'Death',
    ])
    expect(RIG_SPECS.kaiju.clips).toEqual(['Idle', 'Walk', 'Attack', 'Tail_Attack', 'Roar', 'Hit', 'Swim', 'Death'])
    expect(RIG_SPECS.serpent.clips).toEqual(['Idle', 'Coiled', 'Sidewinding', 'Bite', 'Dance', 'Hit', 'Death'])
    expect(RIG_SPECS.aquatic.clips).toEqual(['Idle', 'Swim_Horizontal', 'Swim_Vertical', 'Bite', 'Hit', 'Dead_Floating'])
  })

  it('keeps composed character triangles within S23 Ultra budget', () => {
    const worstCase =
      BUDGETS.classes.body.maxTriangles +
      BUDGETS.classes.head.maxTriangles +
      BUDGETS.classes.torso.maxTriangles +
      BUDGETS.classes.legs.maxTriangles
    expect(worstCase).toBeLessThanOrEqual(2600)
    expect(BUDGETS.mobilePolicy.maxTrianglesPerComposedAvatar).toBe(2200)
    expect(BUDGETS.mobilePolicy.shadowMaps).toBe(true)
    expect(BUDGETS.mobilePolicy.staticShadowMapSize).toBeLessThanOrEqual(1024)
    expect(BUDGETS.mobilePolicy.maxDpr).toBeLessThanOrEqual(1.5)
  })

  it('defines measured layout overview budgets and tiered world-prop caps', () => {
    expect(BUDGETS.layoutOverview.maxDrawCalls).toBe(60)
    expect(BUDGETS.layoutOverview.maxTriangles).toBe(450_000)

    expect(propTierForBounds([0.8, 0.73, 0.8])).toEqual({
      tier: 'small',
      maxTriangles: 1000,
      maxMaterials: 1,
      maxBytes: 131_072,
    })
    expect(propTierForBounds([1.99, 1.5, 1.2])).toMatchObject({ tier: 'small', maxTriangles: 1000 })
    expect(propTierForBounds([2.0, 1.0, 0.5])).toEqual({
      tier: 'module',
      maxTriangles: 2500,
      maxMaterials: 1,
      maxBytes: 327_680,
    })
    expect(propTierForBounds([4.4, 1.4, 4.0])).toMatchObject({ tier: 'module', maxTriangles: 2500 })
    expect(propTierForBounds([5.99, 2.4, 4.0])).toMatchObject({ tier: 'module', maxTriangles: 2500 })
    expect(propTierForBounds([4.63, 8.8, 4.63])).toEqual({
      tier: 'hero',
      maxTriangles: 4500,
      maxMaterials: 1,
      maxBytes: 589_824,
    })
    expect(propTierForBounds([6.0, 2.5, 4.0])).toMatchObject({ tier: 'hero', maxTriangles: 4500 })

    expect(() => propTierForBounds([-1, 1, 1])).toThrow(/Invalid prop bounds/)
    expect(() => propTierForBounds([Number.NaN, 1, 1])).toThrow(/Invalid prop bounds/)
  })

  it('defines distinct non-overlapping UV palette bands for all 7 regions', () => {
    const us = PALETTE_REGIONS.map((r) => PALETTE_REGION_U[r])
    expect(new Set(us).size).toBe(7)
    for (let i = 1; i < us.length; i++) {
      expect(us[i]!).toBeGreaterThan(us[i - 1]! + 0.1)
    }
  })

  it('maps every pack to valid jam-ready-assets leaves', () => {
    for (const pack of POLY_PACK_KEYS) {
      const leaves = leavesFor(pack)
      expect(leaves.length).toBeGreaterThanOrEqual(1)
      expect(leaves[0]!.id).toMatch(/^run-chisel-[a-z0-9-]+\/3D\/[a-z0-9-]+$/)
    }
    expect(REQUIRED_SLOTS.every((s) => AVATAR_SLOTS.includes(s))).toBe(true)
  })

  it('validates 2-faction medieval team palette presets against authored palette rules', () => {
    expect(MEDIEVAL_FACTION_PALETTES).toHaveLength(2)
    const ids = MEDIEVAL_FACTION_PALETTES.map((p) => p.id)
    expect(ids).toEqual(['azure_silver', 'crimson_gold'])
    for (const preset of MEDIEVAL_FACTION_PALETTES) {
      expect(() => authoredPaletteSchema.parse(preset.avatar)).not.toThrow()
      expect(() => authoredPaletteSchema.parse(preset.banner)).not.toThrow()
    }
    expect(MEDIEVAL_FACTION_PALETTES[0]!.avatar.primary).not.toBe(MEDIEVAL_FACTION_PALETTES[1]!.avatar.primary)
    expect(MEDIEVAL_FACTION_PALETTES[0]!.banner.accent).toBe(MEDIEVAL_FACTION_PALETTES[0]!.avatar.primary)
    expect(MEDIEVAL_FACTION_PALETTES[1]!.banner.accent).toBe(MEDIEVAL_FACTION_PALETTES[1]!.avatar.primary)
    // Player skin/hair stay independent when applying team colors
    const custom = applyFactionTeamPalette({ skin: '#5c3825', hair: '#cfa563' }, MEDIEVAL_FACTION_PALETTES[0]!)
    expect(custom.skin).toBe('#5c3825')
    expect(custom.hair).toBe('#cfa563')
    expect(custom.primary).toBe(MEDIEVAL_FACTION_PALETTES[0]!.avatarTeam.primary)

    const orcBase = {
      skin: '#4f6b3a',
      hair: '#1d1c20',
      primary: '#963d35',
      secondary: '#4a3a2f',
      accent: '#e7d5af',
      metal: '#68727c',
      eye: '#e85a2c',
    }
    const recoloredA = applyMonsterFactionPalette(orcBase, { primary: '#374a59', accent: '#e3ce89' })
    const recoloredB = applyMonsterFactionPalette(orcBase, { primary: '#49385e', accent: '#b3dcc1' })
    for (const r of [recoloredA, recoloredB]) {
      expect(r.skin).toBe(orcBase.skin)
      expect(r.hair).toBe(orcBase.hair)
      expect(r.secondary).toBe(orcBase.secondary)
      expect(r.metal).toBe(orcBase.metal)
      expect(r.eye).toBe(orcBase.eye)
    }
    expect(recoloredA.primary).toBe('#374a59')
    expect(recoloredA.accent).toBe('#e3ce89')
    expect(recoloredB.primary).toBe('#49385e')
    expect(recoloredB.accent).toBe('#b3dcc1')
  })

  it('validates FragmentedStructureDef DAG invariants and rejects cyclic or unanchored graphs', () => {
    const makeFragments = (count: number) =>
      Array.from({ length: count }, (_, i) => ({
        boneIndex: i + 1,
        boneName: `frag_${String(i).padStart(2, '0')}`,
        pivot: [0, (i + 0.5) * 0.2, 0] as [number, number, number],
        aabb: { min: [-1, i * 0.2, -0.5] as [number, number, number], max: [1, (i + 1) * 0.2, 0.5] as [number, number, number] },
        hp: 100,
        material: 'stone' as const,
        supportedBy: i < 4 ? [] : [i - 3],
      }))

    const valid = {
      version: 1 as const,
      id: 'dest_test_wall',
      pack: 'medieval' as const,
      glbPath: 'props/dest_test_wall.glb',
      rootBone: 'root' as const,
      bounds: { min: [-1, 0, -0.5] as [number, number, number], max: [1, 2.4, 0.5] as [number, number, number], size: [2, 2.4, 1] as [number, number, number] },
      fragmentCount: 12,
      fragments: makeFragments(12),
    }
    expect(() => fragmentedStructureDefSchema.parse(valid)).not.toThrow()

    const cyclicFrags = makeFragments(12)
    cyclicFrags[4]!.supportedBy = [6]
    cyclicFrags[5]!.supportedBy = [5]
    expect(() => fragmentedStructureDefSchema.parse({ ...valid, fragments: cyclicFrags })).toThrow(/cycle/i)

    const unanchoredFrags = makeFragments(12).map((f, i) => ({ ...f, supportedBy: [i === 0 ? 2 : 1] }))
    expect(() => fragmentedStructureDefSchema.parse({ ...valid, fragments: unanchoredFrags })).toThrow(/ground-anchored|cycle/i)
  })
})
