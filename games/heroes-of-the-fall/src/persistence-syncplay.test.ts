import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { validateSyncplayUnifiedRoomConfig } from '@series-inc/rundot-syncplay/node'
import {
  ACTIVE_DECK_CONTAINER_ID,
  CRUISER_ENTITY_BY_ID,
  CRUISER_UPGRADE_RECIPE_BY_ID,
  DEFAULT_CAREER,
  parseAdmissionProfileSnapshot,
  parseServerDeckSlots,
  parseSimulationPersonalState,
  SKYCALL_ENTITY_BY_ID,
  SKYCALL_UNLOCK_RECIPE_BY_ID,
} from './persist'
import { buildAiCompanionSeats, HotfSquadCoordinator } from './squadRoom'
import { decodeHotfInput, encodeHotfInput, encodeHotfSessionConfig } from './sim/runtime'
import { generateSectorMap } from './sim/sectorGen'
import { createInitialGameState, EMPTY_INPUT, stepHeroesFall, type HeroesFallInput, type SeatSpawnConfig } from './sim/step'
import { CHASSIS_BY_ID, CRUISER_MODULES, LOADOUT_SKYCALL_IDS, STARTER_SKYCALL_IDS } from './sim/stratagems'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

function readJson<T>(relPath: string): T {
  return JSON.parse(fs.readFileSync(path.join(ROOT, relPath), 'utf8')) as T
}

describe('Unified Syncplay rooms.config.json', () => {
  it('validates orbital_bridge and sector_mission cleanly with removedKeys: refuse', () => {
    const raw = readJson<{
      rooms: Array<{
        type: string
        config: { tickRateHz: number; maxPlayers: number; playerCount: number }
        fillPolicy?: { transitions?: { allowRoomTransfer?: boolean; preserveSquad?: boolean } }
        deterministic?: {
          simulationHooks?: { settleRecipeId?: string; settlementTarget?: string }
          verification?: { soloPolicy?: { minDurationSeconds?: number; maxSettlementsPerWindow?: number } }
          admissionSnapshot?: { entityTags?: string[]; slotContainers?: string[] }
        }
      }>
    }>('rundot/rooms.config.json')

    expect(raw.rooms.map((r) => r.type).sort()).toEqual(['orbital_bridge', 'sector_mission'])

    for (const room of raw.rooms) {
      const parsed = validateSyncplayUnifiedRoomConfig({
        room: room as unknown as Parameters<typeof validateSyncplayUnifiedRoomConfig>[0]['room'],
        tickRateHz: room.config.tickRateHz,
        removedKeys: 'refuse',
      })
      expect(parsed, `${room.type} parsed config`).toBeDefined()
    }

    const bridge = raw.rooms.find((r) => r.type === 'orbital_bridge')!
    expect(bridge.fillPolicy?.transitions).toEqual({
      allowRoomTransfer: true,
      preserveSquad: true,
    })

    const mission = raw.rooms.find((r) => r.type === 'sector_mission')!
    expect(mission.deterministic?.simulationHooks?.settleRecipeId).toBe('settle_mission_contract')
    expect(mission.deterministic?.simulationHooks?.settlementTarget).toBe('players')
    expect(mission.deterministic?.verification?.soloPolicy?.minDurationSeconds).toBeGreaterThanOrEqual(30)
    expect(mission.deterministic?.admissionSnapshot?.entityTags).toEqual(['skycall_unlock', 'cruiser_upgrade'])
    expect(mission.deterministic?.admissionSnapshot?.slotContainers).toEqual([ACTIVE_DECK_CONTAINER_ID])
  })
})

describe('Server-authoritative Simulation config (rundot/simulation/*.json)', () => {
  it('defines display names, unlock recipes, cruiser upgrades, active_deck slots, and serverOnly settlement', () => {
    const entitiesDoc = readJson<{
      entities: Record<
        string,
        {
          metadata?: { displayName?: string }
          tags?: string[]
          initialValue?: number
          slots?: Record<string, { allowedTags?: string[]; maxItems?: number }>
        }
      >
    }>('rundot/simulation/entities.json')
    const recipesDoc = readJson<{
      recipes: Record<string, { serverOnly?: boolean; inputs?: Record<string, unknown>; outputs?: Record<string, unknown> }>
    }>('rundot/simulation/recipes.json')
    const lifecycleDoc = readJson<{ lifecycle: { onStart?: string; onReset?: string } }>('rundot/simulation/lifecycle.json')

    expect(lifecycleDoc.lifecycle.onStart).toBe('init_recruit_kit')
    expect(lifecycleDoc.lifecycle.onReset).toBe('init_recruit_kit')
    expect(recipesDoc.recipes.init_recruit_kit).toBeDefined()
    expect(recipesDoc.recipes.claim_bootcamp_bonus).toBeDefined()
    expect(recipesDoc.recipes.settle_mission_contract?.serverOnly).toBe(true)

    for (const [entityId, def] of Object.entries(entitiesDoc.entities)) {
      expect(def.metadata?.displayName, `${entityId} missing metadata.displayName`).toBeTruthy()
    }

    for (const sid of LOADOUT_SKYCALL_IDS) {
      const entityId = SKYCALL_ENTITY_BY_ID[sid]!
      expect(entityId, `Missing entity mapping for ${sid}`).toBeTruthy()
      expect(entitiesDoc.entities[entityId], `Missing entity ${entityId}`).toBeDefined()
      expect(entitiesDoc.entities[entityId]?.tags).toContain('skycall_unlock')
      if (!STARTER_SKYCALL_IDS.includes(sid)) {
        const recipeId = SKYCALL_UNLOCK_RECIPE_BY_ID[sid]
        expect(recipeId, `Missing unlock recipe mapping for ${sid}`).toBeTruthy()
        expect(recipesDoc.recipes[recipeId!], `Missing recipe ${recipeId} in recipes.json`).toBeDefined()
      }
    }

    for (const mod of CRUISER_MODULES) {
      const entityId = CRUISER_ENTITY_BY_ID[mod.id]
      const recipeId = CRUISER_UPGRADE_RECIPE_BY_ID[mod.id]
      expect(entitiesDoc.entities[entityId]).toBeDefined()
      expect(entitiesDoc.entities[entityId]?.tags).toContain('cruiser_upgrade')
      expect(recipesDoc.recipes[recipeId]).toBeDefined()
    }

    const deckSlots = entitiesDoc.entities[ACTIVE_DECK_CONTAINER_ID]?.slots
    expect(deckSlots && Object.keys(deckSlots)).toEqual(['slot_q', 'slot_e', 'slot_r', 'slot_f'])
  })
})

describe('Server persistence & admissionSnapshot parsers', () => {
  it('hydrates CareerStats cleanly from Simulation PersonalState', () => {
    const hydrated = parseSimulationPersonalState(
      {
        currency_marks: 245,
        currency_shards: 7,
        career_missions_cleared: 4,
        career_total_kills: 512,
        bootcamp_grant_claimed: 1,
        skycall_cluster_airburst: 1,
        skycall_recon_flare: 1,
        skycall_emp_dome: 1,
        cruiser_rearm_catapult: 2,
        cruiser_hull_plating: 1,
      },
      { '17': 210 },
    )

    expect(hydrated.marks).toBe(245)
    expect(hydrated.shards).toBe(7)
    expect(hydrated.missionsCompleted).toBe(4)
    expect(hydrated.totalKills).toBe(512)
    expect(hydrated.bootcampRewardClaimed).toBe(true)
    expect(hydrated.bestSecBySeed).toEqual({ '17': 210 })
    expect(hydrated.unlockedSkycalls).toContain('recon-flare')
    expect(hydrated.unlockedSkycalls).toContain('emp-dome')
    expect(hydrated.cruiserModules['rearm-catapult']).toBe(2)
    expect(hydrated.cruiserModules['hull-plating']).toBe(1)
    expect(hydrated.cruiserModules['beacon-relay']).toBe(0)
  })

  it('parses server active_deck slots and frozen admissionSnapshot payloads', () => {
    const deck = parseServerDeckSlots([
      { slotId: 'slot_q', itemId: 'skycall_micro_nova' },
      { slotId: 'slot_e', itemId: 'skycall_emp_dome' },
      { slotId: 'slot_r', itemId: 'skycall_tesla_spire' },
      { slotId: 'slot_f', itemId: 'skycall_tank_airlift' },
    ])
    expect(deck).toEqual(['micro-nova', 'emp-dome', 'tesla-spire', 'tank-airlift'])

    const snap = parseAdmissionProfileSnapshot({
      entities: {
        skycall_micro_nova: '1',
        skycall_emp_dome: 1,
        cruiser_ordnance_bay: 2,
      },
      slots: {
        active_deck: {
          slot_q: 'skycall_micro_nova',
          slot_e: 'skycall_emp_dome',
          slot_r: 'skycall_marine_pod',
          slot_f: 'skycall_nano_repair',
        },
      },
    })
    expect(snap.unlockedSkycalls).toContain('micro-nova')
    expect(snap.unlockedSkycalls).toContain('emp-dome')
    expect(snap.cruiserModules['ordnance-bay']).toBe(2)
    expect(snap.deck).toEqual(['micro-nova', 'emp-dome', 'marine-pod', 'nano-repair'])
  })
})

describe('HotfSquadCoordinator (local fallback & roster assembly)', () => {
  it('fills 3 AI companions from distinct non-host factions and supports offline Bridge -> Mission -> Bridge flow', async () => {
    const ai = buildAiCompanionSeats('marshal', 17, 1)
    expect(ai).toHaveLength(3)
    const hostFaction = CHASSIS_BY_ID.marshal.faction
    for (const bot of ai) {
      expect(bot.isHuman).toBe(false)
      expect(CHASSIS_BY_ID[bot.chassis].faction).not.toBe(hostFaction)
    }

    const coord = new HotfSquadCoordinator()
    const plan = { theme: 'temperate' as const, chassis: 'marshal' as const, passive: 'command-aura' as const, deck: null, seed: 17 }
    const initSnap = await coord.init(plan, DEFAULT_CAREER, true)
    expect(initSnap.mode).toBe('local-squad')
    expect(initSnap.members).toHaveLength(4)
    expect(initSnap.humanCount).toBe(1)
    expect(initSnap.allHumansReady).toBe(true)

    const launch = await coord.launchMissionWithSquad(plan, true)
    expect(launch.usedLiveRoom).toBe(false)
    expect(coord.getSnapshot().phase).toBe('in-mission')

    await coord.returnToBridgeWithSquad()
    expect(coord.getSnapshot().phase).toBe('bridge')
    coord.dispose()
  })

  it('round-trips wire inputs cleanly and simulates 2 independent human seats deterministically', () => {
    expect(encodeHotfInput(EMPTY_INPUT)).toBeNull()
    expect(decodeHotfInput(null)).toEqual(EMPTY_INPUT)

    const sample: HeroesFallInput = {
      playCardSlot: 2,
      playSpecialId: '',
      targetX: 144,
      targetY: 220,
      moveX: -1,
      moveY: -1,
      moveDirX: 127,
      moveDirY: -64,
    }
    expect(decodeHotfInput(encodeHotfInput(sample))).toEqual(sample)

    const sector = generateSectorMap('temperate', 17, [])
    const seatConfigs: readonly SeatSpawnConfig[] = [
      {
        isHuman: true,
        chassis: 'marshal',
        passive: 'command-aura',
        deck: ['cluster-airburst', 'marine-pod', 'autocannon-pod', 'nano-repair'],
        cruiserModules: { 'hull-plating': 2 },
      },
      {
        isHuman: true,
        chassis: 'templar',
        passive: 'fast-uplink',
        deck: ['micro-nova', 'emp-dome', 'tesla-spire', 'nano-repair'],
        cruiserModules: { 'beacon-relay': 2 },
      },
      {
        isHuman: false,
        chassis: 'brood-alpha',
        passive: 'command-aura',
        deck: ['cluster-airburst', 'marine-pod', 'autocannon-pod', 'nano-repair'],
      },
      {
        isHuman: false,
        chassis: 'marshal',
        passive: 'command-aura',
        deck: ['cluster-airburst', 'marine-pod', 'autocannon-pod', 'nano-repair'],
      },
    ]

    const { bytes, digest } = encodeHotfSessionConfig({
      seed: 17,
      theme: 'temperate',
      friendlyFireEnabled: true,
      seats: seatConfigs,
    })
    expect(bytes.byteLength).toBeGreaterThan(20)
    expect(digest).toMatch(/^[a-f0-9]{64}$/)

    let st = createInitialGameState(sector, 'marshal', 3, 'command-aura', true, false, undefined, undefined, seatConfigs)
    expect(st.seats[0]!.isBot).toBe(false)
    expect(st.seats[1]!.isBot).toBe(false)
    expect(st.seats[2]!.isBot).toBe(true)
    expect(st.seats[1]!.chassis).toBe('templar')
    expect(st.seats[1]!.loadout[0]).toBe('micro-nova')
    expect(st.seats[1]!.cruiserThrowBonusPx).toBe(36)

    const h0Start = st.units.find((u) => u.id === st.seats[0]!.heroUnitId)!
    const h1Start = st.units.find((u) => u.id === st.seats[1]!.heroUnitId)!
    // Move P1 East (+X) and P2 South (+Y) simultaneously for 15 ticks
    for (let t = 0; t < 15; t++) {
      st = stepHeroesFall(
        st,
        [
          { ...EMPTY_INPUT, moveDirX: 127, moveDirY: 0 },
          { ...EMPTY_INPUT, moveDirX: 0, moveDirY: 127 },
          EMPTY_INPUT,
          EMPTY_INPUT,
        ],
        sector,
      )
    }
    const h0End = st.units.find((u) => u.id === st.seats[0]!.heroUnitId)!
    const h1End = st.units.find((u) => u.id === st.seats[1]!.heroUnitId)!
    expect(h0End.xFx).toBeGreaterThan(h0Start.xFx)
    expect(h1End.yFx).toBeGreaterThan(h1Start.yFx)
  })
})
