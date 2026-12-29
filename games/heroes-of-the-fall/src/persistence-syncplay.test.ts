import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it, vi } from 'vitest'
import {
  createDeterministicAuthorityRoom,
  parseSyncplayRuntimeRoomMetadata,
  validateSyncplayUnifiedRoomConfig,
} from '@series-inc/rundot-syncplay/node'
import type { NetworkedClientTransport } from '@series-inc/rundot-syncplay'
import { detectDeployedCdnLocation } from './assetSource'
import {
  ACTIVE_DECK_CONTAINER_ID,
  computeMissionPayout,
  CRUISER_ENTITY_BY_ID,
  CRUISER_UPGRADE_RECIPE_BY_ID,
  DEFAULT_CAREER,
  normalizeSectorSeed,
  parseAdmissionProfileSnapshot,
  parseServerDeckSlots,
  parseSimulationPersonalState,
  SKYCALL_ENTITY_BY_ID,
  SKYCALL_UNLOCK_RECIPE_BY_ID,
} from './persist'
import { buildAiCompanionSeats, buildSyncplayRuntimeMetadata, HotfSquadCoordinator } from './squadRoom'
import {
  createHeroesFallRuntime,
  createNetworkedHotfSession,
  decodeHotfInput,
  encodeHotfInput,
  encodeHotfSessionConfig,
  HOTF_RUNTIME_IDENTITY,
  HOTF_SYNCPLAY_INPUT_OWNERSHIP,
  hydrateGameState,
  serializeGameState,
  type HotfSessionConfig,
} from './sim/runtime'
import { getCampaignMission, type CampaignActiveMissionId } from './sim/campaign'
import { generateSectorMap, isSectorWalkable } from './sim/sectorGen'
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
    // A fast OP-01 run ends after about 16 s and must still pay. The hourly limit stops farming.
    expect(mission.deterministic?.verification?.soloPolicy?.minDurationSeconds).toBeLessThanOrEqual(15)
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

  it('advances SyncPlay runtime frames cleanly past natural victory and defeat without KINETIX_RUNTIME_FRAME_MISMATCH', () => {
    const sector = generateSectorMap('temperate', 17, [])
    for (const outcome of ['victory', 'defeat'] as const) {
      const base = createInitialGameState(sector, 'marshal', 3)
      const nearEnd =
        outcome === 'victory'
          ? {
              ...base,
              phase: 'extracting' as const,
              extractionArmed: true,
              extractTicksLeft: 1,
              units: base.units.map((u) =>
                u.id === base.seats[0]!.heroUnitId
                  ? { ...u, xFx: sector.extractionPad.x << 8, yFx: sector.extractionPad.y << 8 }
                  : u,
              ),
            }
          : {
              ...base,
              reinforceCharges: 0,
              units: base.units.filter((u) => u.kind !== 'hero'),
            }
      const rt = createHeroesFallRuntime(sector, 'marshal', 3, 'command-aura', true, false, nearEnd)
      const inputs = [EMPTY_INPUT, EMPTY_INPUT, EMPTY_INPUT, EMPTY_INPUT]
      // Advance 4 ticks past the outcome transition — must never throw KINETIX_RUNTIME_FRAME_MISMATCH!
      const res = rt.advance([
        { frame: 1, inputs, commands: [], checksum: true },
        { frame: 2, inputs, commands: [], checksum: true },
        { frame: 3, inputs, commands: [], checksum: true },
        { frame: 4, inputs, commands: [], checksum: true },
      ])
      expect(res.length).toBe(4)
      const st1 = rt.inspect(res[0]!.checkpoint)
      const st4 = rt.inspect(res[3]!.checkpoint)
      expect(st1.phase).toBe(outcome)
      expect(st1.outcomeFrame).toBe(1)
      expect(st4.phase).toBe(outcome)
      expect(st4.frame).toBe(4)
      expect(st4.outcomeFrame).toBe(1)
    }
  })

  it('hands departed human seats to deterministic AI and restores human control on reconnect', () => {
    const sector = generateSectorMap('temperate', 17, [])
    const seatConfigs: SeatSpawnConfig[] = [
      { isHuman: true, chassis: 'marshal', passive: 'command-aura', deck: [...STARTER_SKYCALL_IDS] },
      { isHuman: true, chassis: 'templar', passive: 'fast-uplink', deck: [...STARTER_SKYCALL_IDS] },
      { isHuman: false, chassis: 'brood-alpha', passive: 'command-aura', deck: [...STARTER_SKYCALL_IDS] },
      { isHuman: false, chassis: 'marshal', passive: 'command-aura', deck: [...STARTER_SKYCALL_IDS] },
    ]
    const st0 = createInitialGameState(sector, 'marshal', 3, 'command-aura', true, false, undefined, undefined, seatConfigs)
    expect(st0.seats[1]!.isBot).toBe(false)

    // Seat 1 departs -> authority marks seat 1 as bot/disconnected
    const stBot = stepHeroesFall(st0, [EMPTY_INPUT, EMPTY_INPUT, EMPTY_INPUT, EMPTY_INPUT], sector, {
      seats: [
        { slot: 0, kind: 'human', connection: 'connected', substituted: false },
        { slot: 1, kind: 'bot', connection: 'disconnected', substituted: true },
        { slot: 2, kind: 'bot', connection: 'disconnected', substituted: false },
        { slot: 3, kind: 'bot', connection: 'disconnected', substituted: false },
      ],
    })
    expect(stBot.seats[0]!.isBot).toBe(false)
    expect(stBot.seats[1]!.isBot).toBe(true)

    // Seat 1 reconnects -> human control restored
    const stHuman = stepHeroesFall(stBot, [EMPTY_INPUT, EMPTY_INPUT, EMPTY_INPUT, EMPTY_INPUT], sector, {
      seats: [
        { slot: 0, kind: 'human', connection: 'connected', substituted: false },
        { slot: 1, kind: 'human', connection: 'connected', substituted: false },
        { slot: 2, kind: 'bot', connection: 'disconnected', substituted: false },
        { slot: 3, kind: 'bot', connection: 'disconnected', substituted: false },
      ],
    })
    expect(stHuman.seats[1]!.isBot).toBe(false)
  })

  it('spawns all initial ground units on walkable tiles, migrates legacy checkpoints, and clamps extreme seeds', () => {
    for (const theme of ['temperate', 'volcanic', 'desert', 'tundra'] as const) {
      for (const s of [1, 3, 17, 42]) {
        const sec = generateSectorMap(theme, s, [])
        const st = createInitialGameState(sec, 'marshal', 3)
        for (const u of st.units) {
          if (u.isAir || u.isColossal) continue
          expect(isSectorWalkable(sec, u.xFx >> 8, u.yFx >> 8), `${theme}#${s} ${u.kind} at ${u.xFx >> 8},${u.yFx >> 8}`).toBe(true)
        }
      }
    }

    // Legacy checkpoint missing `breaches` & `bossHazards` hydrates and steps cleanly
    const sec = generateSectorMap('temperate', 17, [])
    const st = createInitialGameState(sec, 'marshal', 3)
    const rawObj = JSON.parse(new TextDecoder().decode(serializeGameState(st))) as Record<string, unknown>
    delete rawObj.breaches
    delete rawObj.bossHazards
    delete rawObj.medpadCalibrated
    delete rawObj.breachesCountered
    const hydrated = hydrateGameState(new TextEncoder().encode(JSON.stringify(rawObj)))
    expect(Array.isArray(hydrated.breaches)).toBe(true)
    expect(() => stepHeroesFall(hydrated, [EMPTY_INPUT, EMPTY_INPUT, EMPTY_INPUT, EMPTY_INPUT], sec)).not.toThrow()

    // Corrupt checkpoints (invalid phase, invalid theme, fractional frame, truncated fog, malformed seat loadout) throw cleanly
    expect(() => hydrateGameState(new TextEncoder().encode('{"bad":true}'))).toThrow()
    const baseObj = JSON.parse(new TextDecoder().decode(serializeGameState(st))) as Record<string, unknown>
    expect(() => hydrateGameState(new TextEncoder().encode(JSON.stringify({ ...baseObj, phase: 'garbage' })))).toThrow()
    expect(() => hydrateGameState(new TextEncoder().encode(JSON.stringify({ ...baseObj, theme: 'mars' })))).toThrow()
    expect(() => hydrateGameState(new TextEncoder().encode(JSON.stringify({ ...baseObj, frame: 1.5 })))).toThrow()
    expect(() => hydrateGameState(new TextEncoder().encode(JSON.stringify({ ...baseObj, fogLiveB64: 'AA==' })))).toThrow()
    expect(() =>
      hydrateGameState(
        new TextEncoder().encode(
          JSON.stringify({
            ...baseObj,
            seats: (baseObj.seats as Record<string, unknown>[]).map((s, i) => (i === 0 ? { ...s, loadout: null } : s)),
          }),
        ),
      ),
    ).toThrow()
    expect(() =>
      hydrateGameState(
        new TextEncoder().encode(
          JSON.stringify({
            ...baseObj,
            seats: (baseObj.seats as Record<string, unknown>[]).map((s, i) =>
              i === 0 ? { ...s, loadout: ['constructor'] } : s,
            ),
          }),
        ),
      ),
    ).toThrow()
    expect(() =>
      hydrateGameState(
        new TextEncoder().encode(
          JSON.stringify({
            ...baseObj,
            units: [{ id: 1, hp: 100, maxHp: 100, xFx: 2560, yFx: 2560, kind: 'bogus-unit', team: 'eldritch' }],
          }),
        ),
      ),
    ).toThrow()
    expect(() =>
      hydrateGameState(
        new TextEncoder().encode(
          JSON.stringify({
            ...baseObj,
            seats: (baseObj.seats as Record<string, unknown>[]).map((s, i) =>
              i === 0 ? { ...s, cardCooldowns: [] } : s,
            ),
          }),
        ),
      ),
    ).toThrow()
    expect(() =>
      hydrateGameState(
        new TextEncoder().encode(
          JSON.stringify({
            ...baseObj,
            units: [null],
          }),
        ),
      ),
    ).toThrow()

    // Checksum distinguishes seafProgress & field upgrades (zero collisions)
    const stepA = stepHeroesFall(st, [EMPTY_INPUT, EMPTY_INPUT, EMPTY_INPUT, EMPTY_INPUT], sec)
    const stepSeaf = stepHeroesFall({ ...st, seafProgress: 1 }, [EMPTY_INPUT, EMPTY_INPUT, EMPTY_INPUT, EMPTY_INPUT], sec)
    const stepOverdrive = stepHeroesFall(
      { ...st, upgrades: { ...st.upgrades, 'hero-overdrive': true } },
      [EMPTY_INPUT, EMPTY_INPUT, EMPTY_INPUT, EMPTY_INPUT],
      sec,
    )
    expect(stepSeaf.runningChecksum).not.toBe(stepA.runningChecksum)
    expect(stepOverdrive.runningChecksum).not.toBe(stepA.runningChecksum)

    // Late profile-snapshot updates deck, applies hull tier to live Hero maxHp/hp, and applies ordnance tier to replaced Railcannon uses!
    const lateBase = stepHeroesFall(stepHeroesFall(stepHeroesFall(st, [EMPTY_INPUT, EMPTY_INPUT, EMPTY_INPUT, EMPTY_INPUT], sec), [EMPTY_INPUT, EMPTY_INPUT, EMPTY_INPUT, EMPTY_INPUT], sec), [EMPTY_INPUT, EMPTY_INPUT, EMPTY_INPUT, EMPTY_INPUT], sec)
    const heroBefore = lateBase.units.find((u) => u.id === lateBase.seats[0]!.heroUnitId)!
    const afterSnap = stepHeroesFall(lateBase, [EMPTY_INPUT, EMPTY_INPUT, EMPTY_INPUT, EMPTY_INPUT], sec, {
      commands: [
        {
          kind: 'profile-snapshot',
          slot: 0,
          profileSnapshot: {
            entities: { cruiser_drop_pod_hull: '2', cruiser_ordnance_bay: '2' },
            slots: {
              active_deck: {
                slot_q: 'skycall_railcannon',
                slot_e: 'skycall_marine_pod',
                slot_r: 'skycall_autocannon_pod',
                slot_f: 'skycall_nano_repair',
              },
            },
          },
        },
      ],
    })
    const heroAfter = afterSnap.units.find((u) => u.id === afterSnap.seats[0]!.heroUnitId)!
    expect(afterSnap.seats[0]!.loadout[0]).toBe('railcannon')
    expect(afterSnap.seats[0]!.usesLeft['railcannon']).toBe(5) // 3 base + 2 ordnance tier!
    expect(heroAfter.maxHp).toBe(heroBefore.maxHp + 50)

    // Extreme / non-finite invite seeds normalize safely
    expect(normalizeSectorSeed('999999999999999999999999999')).toBe(17)
    expect(normalizeSectorSeed(Infinity)).toBe(17)
    expect(normalizeSectorSeed(12345678)).toBe(999999)
    expect(normalizeSectorSeed('42')).toBe(42)
  })

  it('parses campaign_progress entity from server state and detects deployed CDN URLs cleanly', () => {
    const parsedWithCamp = parseSimulationPersonalState({
      campaign_progress: 3,
      currency_marks: 140,
    })
    expect(parsedWithCamp.campaignCleared).toBe(3)
    expect(parsedWithCamp.marks).toBe(140)

    const parsedLegacy = parseSimulationPersonalState({
      currency_marks: 50,
    })
    expect(parsedLegacy.campaignCleared).toBe(0)

    // Deployed CDN fallback detects per-app subdomain & legacy bucket URLs, returns null for localhost
    expect(detectDeployedCdnLocation('https://biwvnsjyal2ufjjvpdrp.h5-apps.getreel.com/1.21.0/index.html')).toEqual({
      cdnAssetsBaseUrl: 'https://biwvnsjyal2ufjjvpdrp.h5-apps.getreel.com/cdn-assets',
      version: '1.21.0',
    })
    expect(detectDeployedCdnLocation('https://olns36zeiajwrvkynb1r.h5-apps.development.getreel.com/1.8.0/')).toEqual({
      cdnAssetsBaseUrl: 'https://olns36zeiajwrvkynb1r.h5-apps.development.getreel.com/cdn-assets',
      version: '1.8.0',
    })
    expect(detectDeployedCdnLocation('https://h5-apps.getreel.com/production/biwvnsjyal2ufjjvpdrp/1.21.0/index.html')).toEqual({
      cdnAssetsBaseUrl: 'https://h5-apps.getreel.com/production/biwvnsjyal2ufjjvpdrp/cdn-assets',
      version: '1.21.0',
    })
    expect(detectDeployedCdnLocation('http://localhost:5199/')).toBeNull()
  })

  it('completes SyncPlay authority-to-client handshake with matching inputOwnership and advances confirmed ticks', async () => {
    const sector = generateSectorMap('temperate', 17, [])
    const cfg: HotfSessionConfig = {
      seed: 17,
      theme: 'temperate',
      friendlyFireEnabled: false,
      seats: [
        {
          isHuman: true,
          chassis: 'marshal',
          passive: 'command-aura',
          deck: [...STARTER_SKYCALL_IDS],
          cruiserModules: {},
        },
        ...buildAiCompanionSeats('marshal', 17, 1).map((m) => ({
          isHuman: false,
          chassis: m.chassis,
          passive: m.passive,
          deck: [...m.deck],
          cruiserModules: m.cruiserModules,
        })),
      ],
    }
    const { bytes } = encodeHotfSessionConfig(cfg)
    const metadata = buildSyncplayRuntimeMetadata(HOTF_RUNTIME_IDENTITY, bytes)
    const resolved = parseSyncplayRuntimeRoomMetadata(metadata.syncplayRuntime, { missingSchema: 'json-only' })
    expect(resolved.inputOwnership).toBe(HOTF_SYNCPLAY_INPUT_OWNERSHIP)

    let messageHandler: ((text: string) => void) | undefined
    const pendingMessages: string[] = []
    const deliver = (payload: string) => {
      if (messageHandler) messageHandler(payload)
      else pendingMessages.push(payload)
    }

    const authority = createDeterministicAuthorityRoom(
      {
        broadcast: (_msgType, payload) => deliver(payload),
        sendTo: (_playerId, _msgType, payload) => deliver(payload),
      },
      {
        playerCount: 4,
        seed: 17,
        hardToleranceTicks: 2,
        tickRateHz: 30,
        redundancyWindowTicks: 8,
        inputOwnership: resolved.inputOwnership ?? 'copy',
        runtimeIdentity: resolved.runtimeIdentity,
        sessionConfigBytes: resolved.sessionConfigBytes,
        sessionConfigDigest: resolved.sessionConfigDigest,
        neutralInput: null,
      },
    )

    const transport: NetworkedClientTransport = {
      playerId: 'p1',
      send(text) {
        authority.onPlayerMessage('p1', text)
      },
      onMessage(handler) {
        messageHandler = handler
        while (pendingMessages.length > 0) handler(pendingMessages.shift()!)
      },
    }

    const sessionPromise = createNetworkedHotfSession(transport, sector, cfg, 'p1')
    const joinRes = authority.onPlayerJoin('p1', { capabilities: ['syncplay-input-adopt-v1'] })
    expect(joinRes.accepted).toBe(true)
    const session = await sessionPromise
    try {
      expect(session.isNetworked).toBe(true)
      expect(session.localSeatIndex).toBe(0)
      for (let i = 0; i < 6; i++) {
        session.stepWithLocalInput(EMPTY_INPUT, i * 34)
        authority.onTick()
      }
      expect(session.networkedClient?.appliedThrough ?? -1).toBeGreaterThanOrEqual(3)
    } finally {
      session.dispose()
    }
  })

  /** One player in a real authority room that runs a campaign mission. */
  async function openCampaignSession(mission: CampaignActiveMissionId) {
    const rules = getCampaignMission(mission)!.sim
    const sector = generateSectorMap(rules.theme, rules.seed, [])
    const cfg: HotfSessionConfig = {
      seed: rules.seed,
      theme: rules.theme,
      friendlyFireEnabled: rules.friendlyFire,
      campaignMission: mission,
      seats: [{ isHuman: true, chassis: 'marshal', passive: 'command-aura', deck: [...STARTER_SKYCALL_IDS], cruiserModules: {} }],
    }
    const metadata = buildSyncplayRuntimeMetadata(HOTF_RUNTIME_IDENTITY, encodeHotfSessionConfig(cfg).bytes)
    const resolved = parseSyncplayRuntimeRoomMetadata(metadata.syncplayRuntime, { missingSchema: 'json-only' })
    let messageHandler: ((text: string) => void) | undefined
    const pending: string[] = []
    const deliver = (payload: string) => {
      if (messageHandler) messageHandler(payload)
      else pending.push(payload)
    }
    const authority = createDeterministicAuthorityRoom(
      { broadcast: (_type, payload) => deliver(payload), sendTo: (_player, _type, payload) => deliver(payload) },
      {
        playerCount: 4,
        seed: rules.seed,
        hardToleranceTicks: 2,
        tickRateHz: 30,
        redundancyWindowTicks: 8,
        inputOwnership: resolved.inputOwnership ?? 'copy',
        runtimeIdentity: resolved.runtimeIdentity,
        sessionConfigBytes: resolved.sessionConfigBytes,
        sessionConfigDigest: resolved.sessionConfigDigest,
        neutralInput: null,
      },
    )
    const opening = createNetworkedHotfSession(
      {
        playerId: 'p1',
        send: (text) => void authority.onPlayerMessage('p1', text),
        onMessage: (handler) => {
          messageHandler = handler
          while (pending.length > 0) handler(pending.shift()!)
        },
      },
      sector,
      cfg,
      'p1',
    )
    expect(authority.onPlayerJoin('p1', { capabilities: ['syncplay-input-adopt-v1'] }).accepted).toBe(true)
    return { rules, sector, authority, session: await opening }
  }

  it('runs a solo campaign mission in a room exactly like the local mission', async () => {
    const { rules, sector, authority, session } = await openCampaignSession(3)
    try {
      let local = createInitialGameState(sector, 'marshal', 3, 'command-aura', true, false, STARTER_SKYCALL_IDS, {}, undefined, 3)
      expect(session.getState()).toEqual(local)
      expect(local.seats).toHaveLength(1 + rules.botAllies)
      let shown = session.getState()
      for (let i = 0; i < 6; i++) {
        shown = session.stepWithLocalInput(EMPTY_INPUT, i * 34)
        authority.onTick()
      }
      expect(shown.frame).toBeGreaterThan(0)
      while (local.frame < shown.frame) local = stepHeroesFall(local, [EMPTY_INPUT], sector)
      expect(shown.runningChecksum).toBe(local.runningChecksum)
    } finally {
      session.dispose()
    }
  })

  it('wins OP-01 in a room and reports a confirmed settlement', async () => {
    const { sector, authority, session } = await openCampaignSession(1)
    // Distance in tiles to the extraction pad. The hero walks to the nearest lower number.
    const width = 96
    const pad = sector.extractionPad.ty * width + sector.extractionPad.tx
    const distance = new Map([[pad, 0]])
    for (const tile of distance.keys()) {
      for (const next of [tile + 1, tile - 1, tile + width, tile - width]) {
        const walkable = isSectorWalkable(sector, (next % width) * 8 + 4, Math.floor(next / width) * 8 + 4)
        if (walkable && !distance.has(next)) distance.set(next, distance.get(tile)! + 1)
      }
    }
    const walk = (x: number, y: number): Partial<HeroesFallInput> => {
      let best = Infinity
      let dx = 0
      let dy = 0
      for (const oy of [-1, 0, 1]) {
        for (const ox of [-1, 0, 1]) {
          const d = distance.get(((y >> 3) + oy) * width + (x >> 3) + ox) ?? Infinity
          if (d >= best) continue
          best = d
          dx = ((x >> 3) + ox) * 8 + 4 - x
          dy = ((y >> 3) + oy) * 8 + 4 - y
        }
      }
      const longest = Math.max(1, Math.abs(dx), Math.abs(dy))
      return best === 0 ? {} : { moveDirX: Math.trunc((dx * 127) / longest), moveDirY: Math.trunc((dy * 127) / longest) }
    }
    try {
      let shown = session.getState()
      let anchor = null
      for (let i = 0; i < 1800 && !anchor; i++) {
        const hero = shown.units.find((u) => u.id === shown.seats[0]!.heroUnitId)
        shown = session.stepWithLocalInput({ ...EMPTY_INPUT, ...(hero ? walk(hero.xFx >> 8, hero.yFx >> 8) : {}) }, i * (1000 / 30))
        authority.onTick()
        if (shown.phase === 'victory') anchor = session.getConfirmedSettlementAnchor(shown.outcomeFrame ?? shown.frame)
      }
      expect(shown.phase).toBe('victory')
      expect(shown.campaignMission).toBe(1)
      expect(anchor!.confirmedTick).toBeGreaterThanOrEqual((shown.outcomeFrame ?? shown.frame) - 1)

      const reportSettlement = vi.fn()
      const coord = new HotfSquadCoordinator()
      Object.assign(coord, { missionRoom: { playerId: 'p1', players: [{ id: 'p1' }], leave: () => {} }, missionTransport: { reportSettlement, close: () => {} } })
      const payout = computeMissionPayout({ victory: true, primaryComplete: true, secondariesCompleted: 0, bossesSlain: 0, elapsedSec: 16 })
      expect(coord.reportMissionSettlement({ runId: 'r', ...anchor!, payout, victory: true, kills: 8 })).toBe(true)
      expect(reportSettlement.mock.calls[0]![0].playerInputs.p1).toMatchObject({ marks: payout.marksEarned, shards: payout.shardsEarned })
      coord.dispose()
    } finally {
      session.dispose()
    }
  })
})
