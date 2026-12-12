import { describe, expect, it } from 'vitest'
import type { EnvObjectEntry, PlanetThemeId } from '../../catalog'
import { computeMissionPayout, formatSquadCode, parseSquadCode } from '../../persist'
import { FTUE_STEPS, MISSION_STEPS } from '../../telemetry'
import { FOG_EXPLORED, FOG_UNEXPLORED, FOG_VISIBLE } from '../fogOfWar'
import { getPrimaryOperationId, resolveMissionQuests } from '../quests'
import { createHotfSyncplaySession, hydrateGameState, serializeGameState } from '../runtime'
import { generateSectorMap, isSectorWalkable } from '../sectorGen'
import {
  canManualRearmWing,
  createInitialGameState,
  EMPTY_INPUT,
  ENEMY_FRONT_BY_THEME,
  getSpecialStratagems,
  isColossalBossKind,
  isPassiveSlotOccupied,
  resolveHeroThrowInfo,
  stepHeroesFall,
} from '../step'
import {
  CHASSIS_BY_ID,
  clampStratagemTarget,
  CRUISER_MODULES,
  FIELD_UPGRADES,
  getEffectiveThrowRangePx,
  HERO_CHASSIS,
  HERO_FACTIONS,
  HEROES_BY_FACTION,
  HIGH_GROUND_THROW_BONUS_PX,
  MISSION_RESOURCE_QUOTA,
  PASSIVE_BY_ID,
  PASSIVE_MODS,
  RECON_FLARE_RANGE_BONUS_PX,
  resolveEffectiveDeck,
  SKYCALL_UNLOCK_COST,
  STARTER_SKYCALL_IDS,
  STRATAGEM_BY_ID,
  STRATAGEM_DOCTRINES,
  STRATAGEMS,
} from '../stratagems'

const MOCK_OBJECTS: EnvObjectEntry[] = [
  { id: 'tree-pine', name: 'Pine', category: 'flora', biome: 'temperate', stateMode: 'static', blocksMovement: true, blocksVision: false, cellW: 13, cellH: 16, frames: 1, sheet: 'environment/objects/obj-tree-pine.png' },
  { id: 'brush-reeds', name: 'Reeds', category: 'flora', biome: 'temperate', stateMode: 'static', blocksMovement: false, blocksVision: true, cellW: 15, cellH: 11, frames: 1, sheet: 'environment/objects/obj-brush-reeds.png' },
  { id: 'rock-mossy', name: 'Mossy Rock', category: 'flora', biome: 'temperate', stateMode: 'static', blocksMovement: true, blocksVision: false, cellW: 14, cellH: 11, frames: 1, sheet: 'environment/objects/obj-rock-mossy.png' },
  { id: 'wreck-tank', name: 'Wreck Tank', category: 'wreckage', biome: 'any', stateMode: 'static', blocksMovement: true, blocksVision: false, cellW: 18, cellH: 13, frames: 1, sheet: 'environment/objects/obj-wreck-tank.png' },
]

describe('Heroes of the Fall — Zero-Mana Helldivers Stratagems, Harvesters, SEAF & SyncPlay', () => {
  it('generates deterministic, fully connected 96x64 sectors with Resource Nodes, Refinery & SEAF Battery', () => {
    const biomes: PlanetThemeId[] = ['temperate', 'tundra', 'volcanic', 'desert']
    for (const theme of biomes) {
      for (const seed of [7, 17, 42]) {
        const s1 = generateSectorMap(theme, seed, MOCK_OBJECTS)
        const s2 = generateSectorMap(theme, seed, MOCK_OBJECTS)
        expect(s1.usedFallback).toBe(false)
        expect(s1.allConnected).toBe(true)
        expect(s1.vertices).toEqual(s2.vertices)
        expect(s1.monolithSpawns.length).toBe(3)
        expect(s1.resourceNodes.length).toBe(2)
        expect(s1.seafBattery.kind).toBe('seaf')
        expect(s1.refineryPad.kind).toBe('refinery')
        expect(isSectorWalkable(s1, s1.dropzone.x, s1.dropzone.y)).toBe(true)
        expect(isSectorWalkable(s1, s1.extractionPad.x, s1.extractionPad.y)).toBe(true)
      }
    }
  })

  it('balances Stratagems without mana: cooldown, calldown, Passive/Rig Slot lock, limited uses & Eagle Rearm', () => {
    const sector = generateSectorMap('temperate', 17, MOCK_OBJECTS)
    // Marshal loadout: [cluster-airburst (Eagle x3), marine-pod, micro-nova (Eagle x2), recon-flare]
    let st = createInitialGameState(sector, 'marshal', 0, 'fast-uplink')
    const seat0 = st.seats[0]!
    expect(seat0.loadout.length).toBe(4)
    expect(seat0.wingCharges['cluster-airburst']).toBe(3)
    expect(seat0.wingCharges['micro-nova']).toBe(2)
    expect(canManualRearmWing(seat0)).toBe(false)

    // 1. Cast Eagle Cluster Airburst (slot 1): spends 1 Eagle sortie, enters short between-use delay, unlocks manual Rearm!
    st = stepHeroesFall(
      st,
      [{ moveX: -1, moveY: -1, playCardSlot: 1, targetX: sector.dropzone.x + 60, targetY: sector.dropzone.y }],
      sector,
    )
    expect(st.seats[0]!.wingCharges['cluster-airburst']).toBe(2)
    expect(st.seats[0]!.cardCooldowns['cluster-airburst']).toBeGreaterThan(0)
    expect(canManualRearmWing(st.seats[0]!)).toBe(true)

    // 2. Trigger voluntary Eagle Rearm early -> refills all Eagle charges after rearm duration!
    st = stepHeroesFall(
      st,
      [{ ...EMPTY_INPUT, rearmWing: true }],
      sector,
    )
    expect(st.seats[0]!.wingRearmTicks).toBeGreaterThan(0)
    const waitTicks = st.seats[0]!.wingRearmTicks + 2
    for (let i = 0; i < waitTicks; i++) {
      st = stepHeroesFall(st, [EMPTY_INPUT], sector)
    }
    expect(st.seats[0]!.wingRearmTicks).toBe(0)
    expect(st.seats[0]!.wingCharges['cluster-airburst']).toBe(3)

    // 3. Rig-Slot Stratagem (Siege Tank Airlift, limited to 2 uses) occupies Hero Passive Slot while active!
    let stRig = createInitialGameState(sector, 'siege-tech', 0, 'servo-arm')
    expect(isPassiveSlotOccupied(stRig, 0)).toBe(false)
    expect(stRig.seats[0]!.usesLeft['tank-airlift']).toBe(2)
    // Slot 2 in siege-tech loadout is tank-airlift
    stRig = stepHeroesFall(
      stRig,
      [{ moveX: -1, moveY: -1, playCardSlot: 2, targetX: sector.dropzone.x + 20, targetY: sector.dropzone.y }],
      sector,
    )
    expect(stRig.seats[0]!.usesLeft['tank-airlift']).toBe(1)
    expect(isPassiveSlotOccupied(stRig, 0)).toBe(true)
    // While Rig Slot is occupied, Servo-Thrower's +28px bonus is suppressed!
    const suppressedThrow = resolveHeroThrowInfo(stRig, 0, sector, 'micro-nova').rangePx
    expect(suppressedThrow).toBe(CHASSIS_BY_ID['siege-tech'].throwRangePx)
  })

  it('runs Harvester resource objective, SEAF Artillery map redemption (5th Stratagem) & Refinery upgrades', () => {
    const sector = generateSectorMap('temperate', 17, MOCK_OBJECTS)
    let st = createInitialGameState(sector, 'marshal', 0, 'command-aura')
    expect(st.resourceQuota).toBe(MISSION_RESOURCE_QUOTA)
    expect(st.seafUnlocked).toBe(false)
    expect(st.units.filter((u) => u.kind === 'harvester').length).toBe(2)

    // Advance simulation so Harvesters mine a load & deliver crystals to the Refinery!
    for (let i = 0; i < 320; i++) {
      st = stepHeroesFall(st, [EMPTY_INPUT], sector)
    }
    expect(st.totalHarvested).toBeGreaterThan(0)
    expect(st.salvage).toBeGreaterThan(20)

    // Walk Hero to SEAF Battery & redeem SEAF Artillery -> unlocks Mission Special Stratagem ('seaf-barrage', 5 uses) without mutating the 4-card loadout!
    const heroIdx = st.units.findIndex((u) => u.kind === 'hero')
    const movedUnits = st.units.map((u, idx) =>
      idx === heroIdx ? { ...u, xFx: sector.seafBattery.x * 256, yFx: sector.seafBattery.y * 256 } : u,
    )
    st = { ...st, units: movedUnits }
    expect(getSpecialStratagems(st, sector).some((sp) => sp.id === 'activate-seaf' && sp.source === 'location')).toBe(true)
    st = stepHeroesFall(st, [{ ...EMPTY_INPUT, redeemAction: 'activate-seaf' }], sector)
    expect(st.seafUnlocked).toBe(true)
    expect(st.seats[0]!.loadout.length).toBe(4)
    expect(st.seats[0]!.usesLeft['seaf-barrage']).toBe(5)
    expect(getSpecialStratagems(st, sector).some((sp) => sp.kind === 'targeted' && sp.stratagemId === 'seaf-barrage' && sp.source === 'mission')).toBe(true)

    // Location-specific Monolith Hellbomb: unavailable at SEAF site, appears ONLY when Hero stands inside an active Monolith zone!
    expect(getSpecialStratagems(st, sector).some((sp) => sp.kind === 'targeted' && sp.stratagemId === 'hellbomb-nuke')).toBe(false)
    const mono = st.structures.find((s) => s.kind === 'monolith' && !s.destroyed)!
    st = {
      ...st,
      units: st.units.map((u, idx) => (idx === heroIdx ? { ...u, xFx: (mono.x - 18) * 256, yFx: mono.y * 256 } : u)),
    }
    // Step 3 ticks so Fog of War updates around the Hero's new position before deploying the Hellbomb
    for (let i = 0; i < 3; i++) st = stepHeroesFall(st, [EMPTY_INPUT], sector)
    const monoSpecials = getSpecialStratagems(st, sector)
    expect(monoSpecials.some((sp) => sp.kind === 'targeted' && sp.stratagemId === 'hellbomb-nuke' && sp.source === 'location')).toBe(true)
    st = stepHeroesFall(
      st,
      [{ ...EMPTY_INPUT, playSpecialId: 'hellbomb-nuke', targetX: mono.x, targetY: mono.y }],
      sector,
    )
    expect(st.beacons.some((b) => b.stratagemId === 'hellbomb-nuke')).toBe(true)
    // Sprint clear of the Hellbomb blast radius (classic HD2!) before detonation
    st = {
      ...st,
      units: st.units.map((u, idx) =>
        idx === heroIdx ? { ...u, xFx: sector.refineryPad.x * 256, yFx: sector.refineryPad.y * 256 } : u,
      ),
    }
    const hbTicks = STRATAGEM_BY_ID['hellbomb-nuke'].calldownTicks + 2
    for (let i = 0; i < hbTicks; i++) st = stepHeroesFall(st, [EMPTY_INPUT], sector)
    expect(st.structures.find((s) => s.id === mono.id)?.destroyed).toBe(true)

    // Purchase Harvester Mk.II Field Upgrade near the Dropzone Refinery!
    const heroIdxAfter = st.units.findIndex((u) => u.kind === 'hero')
    expect(heroIdxAfter).toBeGreaterThanOrEqual(0)
    const refUnits = st.units.map((u, idx) =>
      idx === heroIdxAfter ? { ...u, xFx: sector.refineryPad.x * 256, yFx: sector.refineryPad.y * 256 } : u,
    )
    st = { ...st, units: refUnits, salvage: 120 }
    st = stepHeroesFall(st, [{ ...EMPTY_INPUT, redeemAction: 'upgrade-harvester' }], sector)
    expect(st.upgrades['harvester-mk2']).toBe(true)
    expect(st.salvage).toBe(60)
  })

  it('enforces Helldivers-2 friendly fire by default & respects the live Friendly Fire toggle', () => {
    const sector = generateSectorMap('volcanic', 17, MOCK_OBJECTS)
    let st = createInitialGameState(sector, 'marshal', 0)
    expect(st.friendlyFireEnabled).toBe(true)
    const hero = st.units.find((u) => u.kind === 'hero')!
    const hx = hero.xFx >> 8
    const hy = hero.yFx >> 8
    const novaDef = STRATAGEM_BY_ID['micro-nova']
    expect(novaDef.friendlyFire).toBe('lethal')

    // With FF ON (default): 500kg Micro-Nova blasts own squad!
    st = stepHeroesFall(
      st,
      [{ moveX: -1, moveY: -1, playCardSlot: 3, targetX: hx + 6, targetY: hy }],
      sector,
    )
    expect(st.beacons.some((b) => b.stratagemId === 'micro-nova')).toBe(true)

    for (let i = 0; i < novaDef.calldownTicks + 2; i++) {
      st = stepHeroesFall(st, [EMPTY_INPUT], sector)
    }
    expect(st.seats[0]!.friendlyFireHits).toBeGreaterThanOrEqual(1)
    expect(st.decals.some((d) => d.kind === 'crater-lg')).toBe(true)

    // Toggle Friendly Fire OFF live -> 500kg Micro-Nova deals ZERO friendly fire!
    let stSafe = createInitialGameState(sector, 'marshal', 0)
    stSafe = stepHeroesFall(stSafe, [{ ...EMPTY_INPUT, toggleFriendlyFire: true }], sector)
    expect(stSafe.friendlyFireEnabled).toBe(false)
    const safeHero = stSafe.units.find((u) => u.kind === 'hero')!
    stSafe = stepHeroesFall(
      stSafe,
      [{ ...EMPTY_INPUT, playCardSlot: 3, targetX: (safeHero.xFx >> 8) + 4, targetY: safeHero.yFx >> 8 }],
      sector,
    )
    for (let i = 0; i < novaDef.calldownTicks + 2; i++) {
      stSafe = stepHeroesFall(stSafe, [EMPTY_INPUT], sector)
    }
    expect(stSafe.seats[0]!.friendlyFireHits).toBe(0)
  })

  it('maintains bit-identical SyncPlay checksums & serialize/hydrate parity across 300 ticks', () => {
    const sector = generateSectorMap('desert', 23, MOCK_OBJECTS)
    const sA = createHotfSyncplaySession(sector, 'templar', 3, 'servo-arm')
    const sB = createHotfSyncplaySession(sector, 'templar', 3, 'servo-arm')

    for (let f = 0; f < 300; f++) {
      const inp =
        f === 10
          ? { moveX: 260, moveY: 250, playCardSlot: 0 as const, targetX: 0, targetY: 0 }
          : f === 30
            ? { moveX: -1, moveY: -1, playCardSlot: 4 as const, targetX: 300, targetY: 240 }
            : EMPTY_INPUT
      sA.stepWithLocalInput(inp)
      sB.stepWithLocalInput(inp)
    }

    const stA = sA.getState()
    const stB = sB.getState()
    expect(stA.runningChecksum).toBe(stB.runningChecksum)
    expect(stA.frame).toBe(300)
    expect(stA.units.length).toBe(stB.units.length)

    const bytes = serializeGameState(stA)
    expect(bytes.byteLength).toBeLessThan(128 * 1024)
    const hydrated = hydrateGameState(bytes)
    expect(hydrated.runningChecksum).toBe(stA.runningChecksum)
    expect(hydrated.fogExplored).toEqual(stA.fogExplored)
    expect(hydrated.fogLive[sector.dropzone.ty * 96 + sector.dropzone.tx]).toBeGreaterThanOrEqual(FOG_EXPLORED)
  })

  it('spawns all 25 unique faction Heroes (5 per faction), Universal Passives & Hero throw range clamping', () => {
    const sector = generateSectorMap('temperate', 17, MOCK_OBJECTS)
    expect(HERO_FACTIONS.length).toBe(5)
    expect(HERO_CHASSIS.length).toBe(25)
    expect(PASSIVE_MODS.length).toBe(6)
    for (const f of HERO_FACTIONS) {
      expect(HEROES_BY_FACTION[f.id].length).toBe(5)
    }
    expect(new Set(HERO_CHASSIS.map((h) => h.spriteId)).size).toBe(25)
    expect(HERO_CHASSIS.filter((h) => h.twoLayer).length).toBe(5)

    // Verify Hero Throw/Summon Range clamping + High Ground + Recon Flare + Servo-Thrower
    const baseRange = getEffectiveThrowRangePx('marshal', false, 'micro-nova', 'command-aura')
    const servoRange = getEffectiveThrowRangePx('marshal', false, 'micro-nova', 'servo-arm')
    const highRange = getEffectiveThrowRangePx('marshal', true, 'micro-nova', 'command-aura')
    const flareRange = getEffectiveThrowRangePx('marshal', false, 'recon-flare', 'command-aura')
    expect(servoRange).toBe(baseRange + PASSIVE_BY_ID['servo-arm'].throwBonusPx)
    expect(highRange).toBe(baseRange + HIGH_GROUND_THROW_BONUS_PX)
    expect(flareRange).toBe(baseRange + RECON_FLARE_RANGE_BONUS_PX)

    let st = createInitialGameState(sector, 'marshal', 0)
    const throwInfo = resolveHeroThrowInfo(st, 0, sector, 'micro-nova')
    const expected = clampStratagemTarget(throwInfo.originX, throwInfo.originY, 700, 480, throwInfo.rangePx, 768, 512)
    expect(expected.clamped).toBe(true)

    // Pre-explore map for the range-clamping check (unexplored fog blocking is verified in its own dedicated test)
    const exploredAll = new Uint8Array(st.fogExplored.length).fill(0xff)
    const stScouted = stepHeroesFall(
      { ...st, fogExplored: exploredAll },
      [{ moveX: -1, moveY: -1, playCardSlot: 3, targetX: 700, targetY: 480 }],
      sector,
    )
    const novaBeacon = stScouted.beacons.find((b) => b.stratagemId === 'micro-nova')!
    expect(novaBeacon.x).toBe(expected.x)
    expect(novaBeacon.y).toBe(expected.y)

    // Verify Recon Flare thrown at the edge of explored space reveals deep unexplored Fog of War!
    const farTx = 26
    const farTy = 30
    expect(st.fogLive[farTy * 96 + farTx]).toBe(FOG_UNEXPLORED)
    st = stepHeroesFall(
      st,
      [{ moveX: -1, moveY: -1, playCardSlot: 4, targetX: throwInfo.originX + 64, targetY: throwInfo.originY }],
      sector,
    )
    for (let i = 0; i < 45; i++) st = stepHeroesFall(st, [EMPTY_INPUT], sector)
    expect(st.fogLive[farTy * 96 + farTx]).toBe(FOG_VISIBLE)
  })

  it('telegraphs POIs/kill-boxes, dispatches wandering patrols, and runs interruptible Rift Breach call-ins', () => {
    const sector = generateSectorMap('temperate', 17, MOCK_OBJECTS)
    expect(sector.storyMarkers.some((m) => m.kind === 'fallen-trooper')).toBe(true)
    expect(sector.storyMarkers.some((m) => m.kind === 'seaf-signpost')).toBe(true)
    expect(sector.storyMarkers.some((m) => m.kind === 'crystal-flecks')).toBe(true)
    expect(sector.patrolRoutes.length).toBe(3)

    let st = createInitialGameState(sector, 'marshal', 0)
    // Initial wandering midfield patrol spawns unalerted
    const patrolUnits = st.units.filter((u) => u.patrolRouteIdx !== undefined)
    expect(patrolUnits.length).toBeGreaterThanOrEqual(3)
    expect(patrolUnits.every((u) => u.patrolAlerted === false)).toBe(true)

    // Place an enemy caller right next to our Hero with breachCooldownTicks = 0 -> triggers interruptible 3.0s call-in!
    const hero = st.units.find((u) => u.kind === 'hero')!
    const callerIdx = st.units.findIndex((u) => u.team === 'eldritch' && u.kind === 'E04')
    expect(callerIdx).toBeGreaterThanOrEqual(0)
    st = {
      ...st,
      breachCooldownTicks: 0,
      units: st.units.map((u, idx) =>
        idx === callerIdx
          ? { ...u, xFx: hero.xFx + 52 * 256, yFx: hero.yFx, hp: 999, maxHp: 999, patrolAlerted: true }
          : u,
      ),
    }
    st = stepHeroesFall(st, [EMPTY_INPUT], sector)
    const callingUnit = st.units.find((u) => (u.breachCastTicks ?? 0) > 0)
    expect(callingUnit).toBeDefined()

    // Let the 3.0s sky-flare finish -> opens an ActiveBreach showdown & spawns reinforcement wave!
    const unitsBefore = st.units.length
    for (let i = 0; i < 105; i++) {
      st = stepHeroesFall(st, [EMPTY_INPUT], sector)
    }
    expect(st.breaches.length).toBeGreaterThanOrEqual(1)
    expect(st.units.length).toBeGreaterThan(unitsBefore)
  })

  it('protects fresh players during Drill Drop tutorialMode and round-trips Squad Codes', () => {
    const sector = generateSectorMap('temperate', 17, MOCK_OBJECTS)
    let st = createInitialGameState(sector, 'marshal', 3, 'command-aura', true, true)
    expect(st.tutorialMode).toBe(true)

    // Drill target pack spawns right inside Hero throw range
    const hero = st.units.find((u) => u.id === st.seats[0]!.heroUnitId)!
    const nearbyEldritch = st.units.filter(
      (u) => u.team === 'eldritch' && Math.hypot((u.xFx - hero.xFx) >> 8, (u.yFx - hero.yFx) >> 8) < 120,
    )
    expect(nearbyEldritch.length).toBeGreaterThanOrEqual(3)

    // Simulate 15 seconds idle in tutorialMode -> Harvesters held, no defeat, zero friendly fire deaths
    for (let i = 0; i < 450; i++) {
      st = stepHeroesFall(st, [EMPTY_INPUT], sector)
    }
    expect(st.phase).toBe('active')
    expect(st.totalHarvested).toBe(0)
    expect(st.breaches.length).toBe(0)

    // Exit Drill Drop via endTutorialMode -> resumes normal live sector
    st = stepHeroesFall(st, [{ ...EMPTY_INPUT, endTutorialMode: true }], sector)
    expect(st.tutorialMode).toBe(false)

    // Squad Code format & parse round-trip
    const c1 = formatSquadCode(17, 'temperate', true)
    expect(c1).toBe('FALL-17-FR')
    expect(parseSquadCode(c1)).toEqual({ squadCode: 'FALL-17-FR', seed: 17, theme: 'temperate', friendlyFire: true })

    const c2 = formatSquadCode(42, 'tundra', false)
    expect(c2).toBe('FALL-42-TN-SAFE')
    expect(parseSquadCode(' fall-42-tn-safe ')).toEqual({
      squadCode: 'FALL-42-TN-SAFE',
      seed: 42,
      theme: 'tundra',
      friendlyFire: false,
    })
    expect(parseSquadCode('INVALID-CODE')).toBeNull()

    // Checkpoint resume via createHotfSyncplaySession with non-zero initialState.frame
    const hydrated = hydrateGameState(serializeGameState(st))
    expect(hydrated.frame).toBeGreaterThan(400)
    const resumed = createHotfSyncplaySession(sector, 'marshal', 3, 'command-aura', true, false, hydrated)
    expect(resumed.getState().frame).toBe(hydrated.frame)
    const nextTick = resumed.stepWithLocalInput(EMPTY_INPUT)
    expect(nextTick.frame).toBe(hydrated.frame + 1)
  })

  it('requires Terminal mini-game activation across all 5 POI types and provides prefix-free Stratagem dial codes', () => {
    // 1. All 12 Stratagems have unique, prefix-free Helldivers directional dial codes
    const codeStrings = STRATAGEMS.map((s) => s.dialCode.join(''))
    for (let i = 0; i < codeStrings.length; i++) {
      expect(codeStrings[i]!.length).toBeGreaterThanOrEqual(3)
      for (let j = 0; j < codeStrings.length; j++) {
        if (i !== j) expect(codeStrings[j]!.startsWith(codeStrings[i]!)).toBe(false)
      }
    }

    const sector = generateSectorMap('temperate', 17, MOCK_OBJECTS)
    let st = createInitialGameState(sector, 'marshal', 0)
    const moveHero = (x: number, y: number) => {
      const hi = st.units.findIndex((u) => u.id === st.seats[0]!.heroUnitId)
      st = {
        ...st,
        units: st.units.map((u, idx) =>
          idx === hi ? { ...u, xFx: x * 256, yFx: y * 256, orderXFx: x * 256, orderYFx: y * 256, hp: 999, maxHp: 999 } : u,
        ),
      }
    }

    // 2. Refinery Surge (wire-patch) available right at Dropzone
    const refSlots = getSpecialStratagems(st, sector)
    expect(refSlots.some((sp) => sp.kind === 'instant' && sp.id === 'refinery-overclock' && sp.terminalGame === 'wire-patch')).toBe(true)
    const salv0 = st.salvage
    st = stepHeroesFall(st, [{ ...EMPTY_INPUT, redeemAction: 'refinery-overclock' }], sector)
    expect(st.refineryOverclocked).toBe(true)
    expect(st.salvage).toBe(salv0 + 40)

    // 3. SEAF Battery does NOT passively auto-capture; exposes arrow-code terminal until activated
    moveHero(sector.seafBattery.x, sector.seafBattery.y)
    for (let i = 0; i < 80; i++) st = stepHeroesFall(st, [EMPTY_INPUT], sector)
    expect(st.seafUnlocked).toBe(false)
    expect(getSpecialStratagems(st, sector).some((sp) => sp.kind === 'instant' && sp.id === 'activate-seaf' && sp.terminalGame === 'arrow-code')).toBe(true)

    // 4. Radar Watchtower does NOT passively auto-capture; exposes radar-align terminal & grants +25 Salvage
    const wt = st.structures.find((s) => s.kind === 'watchtower' && s.team !== 'ally')!
    moveHero(wt.x, wt.y)
    for (let i = 0; i < 80; i++) st = stepHeroesFall(st, [EMPTY_INPUT], sector)
    expect(st.structures.find((s) => s.id === wt.id)?.team).not.toBe('ally')
    expect(getSpecialStratagems(st, sector).some((sp) => sp.kind === 'instant' && sp.id === 'activate-watchtower' && sp.terminalGame === 'radar-align')).toBe(true)
    const salvBeforeWt = st.salvage
    st = stepHeroesFall(st, [{ ...EMPTY_INPUT, redeemAction: 'activate-watchtower' }], sector)
    expect(st.structures.find((s) => s.id === wt.id)?.team).toBe('ally')
    expect(st.salvage).toBeGreaterThanOrEqual(salvBeforeWt + 25)

    // 5. Monolith Hellbomb Terminal exposes signal-diff & arms fast-fuse nuke
    const mono = st.structures.find((s) => s.kind === 'monolith' && !s.destroyed)!
    moveHero(mono.x - 18, mono.y)
    expect(getSpecialStratagems(st, sector).some((sp) => sp.kind === 'instant' && sp.id === 'arm-hellbomb' && sp.terminalGame === 'signal-diff')).toBe(true)
    st = stepHeroesFall(st, [{ ...EMPTY_INPUT, redeemAction: 'arm-hellbomb' }], sector)
    expect(st.beacons.some((b) => b.stratagemId === 'hellbomb-nuke')).toBe(true)

    // 6. Extraction Beacon exposes freq-lock & holds countdown until armed!
    st = { ...st, phase: 'extracting', extractionArmed: false }
    moveHero(sector.extractionPad.x, sector.extractionPad.y)
    const ticksBefore = st.extractTicksLeft
    st = stepHeroesFall(st, [EMPTY_INPUT], sector)
    expect(st.extractTicksLeft).toBe(ticksBefore)
    expect(getSpecialStratagems(st, sector).some((sp) => sp.kind === 'instant' && sp.id === 'activate-extraction' && sp.terminalGame === 'freq-lock')).toBe(true)
    st = stepHeroesFall(st, [{ ...EMPTY_INPUT, redeemAction: 'activate-extraction' }], sector)
    expect(st.extractionArmed).toBe(true)
    st = stepHeroesFall(st, [EMPTY_INPUT], sector)
    expect(st.extractTicksLeft).toBeLessThan(ticksBefore)
  })

  it('generates 1 multi-step Primary Operation + 3 Secondary Objectives tied to POI terminals across all 3 operation types', () => {
    // 1. Seed 18 -> OP: CRYSTAL EXTRACTION (Patch Refinery -> Refine 300 -> Calibrate Extraction)
    const sec18 = generateSectorMap('temperate', 18, MOCK_OBJECTS)
    let st18 = createInitialGameState(sec18, 'marshal', 0)
    expect(getPrimaryOperationId(18)).toBe('harvest-convoy')
    let q18 = resolveMissionQuests(st18, sec18)
    expect(q18.primarySteps.length).toBe(3)
    expect(q18.secondaries.length).toBe(3)
    expect(q18.primarySteps[0]!.terminalGame).toBe('wire-patch')
    // Completing quota alone does NOT unlock extraction until Refinery Rotor Bus is patched!
    st18 = { ...st18, totalHarvested: 300 }
    st18 = stepHeroesFall(st18, [EMPTY_INPUT], sec18)
    expect(st18.phase).toBe('active')
    st18 = stepHeroesFall(st18, [{ ...EMPTY_INPUT, redeemAction: 'refinery-overclock' }], sec18)
    expect(st18.phase).toBe('extracting')

    // 2. Seed 17 -> OP: ORBITAL TRIANGULATION (Radar Scope -> SEAF Cipher -> Purge 2 Monoliths -> Extraction)
    const sec17 = generateSectorMap('temperate', 17, MOCK_OBJECTS)
    let st17 = createInitialGameState(sec17, 'marshal', 0)
    expect(getPrimaryOperationId(17)).toBe('orbital-uplink')
    const q17 = resolveMissionQuests(st17, sec17)
    expect(q17.primarySteps.length).toBe(4)
    expect(q17.secondaries.length).toBe(3)
    expect(q17.primarySteps[0]!.terminalGame).toBe('radar-align')
    expect(q17.primarySteps[1]!.terminalGame).toBe('arrow-code')
    expect(q17.primarySteps[2]!.terminalGame).toBe('signal-diff')
    expect(q17.primarySteps[3]!.terminalGame).toBe('freq-lock')

    // Complete Med-Bay Secondary -> grants +1 Reinforce
    const mp = st17.structures.find((s) => s.kind === 'medpad')!
    const hi = st17.units.findIndex((u) => u.id === st17.seats[0]!.heroUnitId)
    st17 = {
      ...st17,
      units: st17.units.map((u, idx) => (idx === hi ? { ...u, xFx: mp.x * 256, yFx: mp.y * 256, hp: 500, maxHp: 500 } : u)),
    }
    const reinfBefore = st17.reinforceCharges
    st17 = stepHeroesFall(st17, [{ ...EMPTY_INPUT, redeemAction: 'activate-medpad' }], sec17)
    expect(st17.medpadCalibrated).toBe(true)
    expect(st17.reinforceCharges).toBe(reinfBefore + 1)

    // 3. Seed 19 -> OP: SILENCE THE CHOIR (Monolith Purge)
    const sec19 = generateSectorMap('volcanic', 19, MOCK_OBJECTS)
    const st19 = createInitialGameState(sec19, 'marshal', 0)
    expect(getPrimaryOperationId(19)).toBe('monolith-purge')
    const q19 = resolveMissionQuests(st19, sec19)
    expect(q19.primarySteps.length).toBe(2)
    expect(q19.secondaries.length).toBe(3)
  })

  it('keeps units jitter-free in calm perimeter formation and exposes Boot Camp Refinery terminal', () => {
    const sector = generateSectorMap('temperate', 17, MOCK_OBJECTS)
    let st = createInitialGameState(sector, 'marshal', 0, 'command-aura', true, true)

    // Boot Camp Eldritch target pack holds perimeter rather than rushing Dropzone
    const dz = sector.dropzone
    const startPack = st.units
      .filter((u) => u.team === 'eldritch' && Math.hypot((u.xFx >> 8) - dz.x, (u.yFx >> 8) - dz.y) < 130)
      .map((u) => ({ id: u.id, x: u.xFx, y: u.yFx }))
    expect(startPack.length).toBeGreaterThanOrEqual(3)
    for (let i = 0; i < 60; i++) st = stepHeroesFall(st, [EMPTY_INPUT], sector)
    for (const before of startPack) {
      const after = st.units.find((u) => u.id === before.id)
      expect(after).toBeDefined()
      expect(Math.abs((after!.xFx - before.x) >> 8)).toBeLessThanOrEqual(1)
      expect(Math.abs((after!.yFx - before.y) >> 8)).toBeLessThanOrEqual(1)
    }

    // Boot Camp Refinery Terminal is available right near Dropzone when Hero marches onto Refinery Pad
    const heroIdx = st.units.findIndex((u) => u.id === st.seats[0]!.heroUnitId)
    const ref = sector.refineryPad
    st = {
      ...st,
      units: st.units.map((u, i) => (i === heroIdx ? { ...u, xFx: ref.x * 256, yFx: ref.y * 256 } : u)),
    }
    const tutSpecials = getSpecialStratagems(st, sector)
    expect(tutSpecials.some((sp) => sp.kind === 'instant' && sp.id === 'refinery-overclock' && sp.terminalGame === 'wire-patch')).toBe(true)

    // Spawn allied troopers via Marine Pod (with enemies cleared) and confirm zero oscillation/jitter once settled
    st = { ...st, units: st.units.filter((u) => u.team === 'ally') }
    const squadSlot = st.seats[0]!.loadout.indexOf('marine-pod')
    expect(squadSlot).toBeGreaterThanOrEqual(0)
    st = stepHeroesFall(
      st,
      [{ ...EMPTY_INPUT, playCardSlot: (squadSlot + 1) as 1 | 2 | 3 | 4 | 5, targetX: ref.x + 12, targetY: ref.y }],
      sector,
    )
    for (let i = 0; i < 150; i++) st = stepHeroesFall(st, [EMPTY_INPUT], sector)
    const troopers = st.units.filter((u) => u.kind === 'trooper')
    expect(troopers.length).toBeGreaterThan(0)

    // Over 30 ticks with Hero stationary and no threats, settled troopers should have 0px drift and 0 facing flips
    const prevPos = new Map(troopers.map((t) => [t.id, { x: t.xFx, y: t.yFx, dir: t.hullDir }]))
    let maxDriftPx = 0
    let dirFlips = 0
    for (let i = 0; i < 30; i++) {
      st = stepHeroesFall(st, [EMPTY_INPUT], sector)
      for (const t of st.units.filter((u) => u.kind === 'trooper')) {
        const p = prevPos.get(t.id)
        if (!p) continue
        const d = Math.hypot((t.xFx - p.x) / 256, (t.yFx - p.y) / 256)
        if (d > maxDriftPx) maxDriftPx = d
        if (t.hullDir !== p.dir) dirFlips++
      }
    }
    expect(maxDriftPx).toBe(0)
    expect(dirFlips).toBe(0)
  })

  it('blocks Stratagem casting in unexplored Fog of War without spending charges or cooldowns', () => {
    const sector = generateSectorMap('temperate', 17, MOCK_OBJECTS)
    const st0 = createInitialGameState(sector, 'marshal', 0)
    const hero = st0.units.find((u) => u.id === st0.seats[0]!.heroUnitId)!
    const hx = hero.xFx >> 8
    const hy = hero.yFx >> 8

    // Find a coordinate inside throw range (118px) that is still unexplored Fog of War (sight is 80px)
    const unx = Math.min(760, hx + 112)
    const uny = hy
    const chargesBefore = st0.seats[0]!.wingCharges['cluster-airburst'] ?? 0

    // Attempt to cast Cluster Airburst (slot 1) into unexplored space -> must be rejected with 0 charges spent!
    const stBlocked = stepHeroesFall(
      st0,
      [{ ...EMPTY_INPUT, playCardSlot: 1, targetX: unx, targetY: uny }],
      sector,
    )
    expect(stBlocked.beacons.length).toBe(0)
    expect(stBlocked.seats[0]!.wingCharges['cluster-airburst']).toBe(chargesBefore)
    expect(stBlocked.seats[0]!.cardCooldowns['cluster-airburst']).toBeUndefined()
    expect(stBlocked.events.some((e) => e.text?.includes('UNEXPLORED'))).toBe(true)

    // Cast onto explored ground right near Hero -> must succeed and spawn beacon!
    const stAllowed = stepHeroesFall(
      stBlocked,
      [{ ...EMPTY_INPUT, playCardSlot: 1, targetX: hx + 28, targetY: hy }],
      sector,
    )
    expect(stAllowed.beacons.length).toBe(1)
    expect(stAllowed.seats[0]!.wingCharges['cluster-airburst']).toBe(chargesBefore - 1)
  })

  it('clusters all 12 Stratagems by faction doctrine and runs Colossal Boss Walkers (pass-under, carapace crack & collapse)', () => {
    // 1. All 12 Stratagems map cleanly 4/4/4 across Vanguard, Frontier, Solaris with matching faction color
    const docIds = STRATAGEM_DOCTRINES.flatMap((d) => d.stratagemIds)
    expect(docIds.length).toBe(STRATAGEMS.length)
    for (const doc of STRATAGEM_DOCTRINES) {
      expect(doc.stratagemIds.length).toBe(4)
      for (const sid of doc.stratagemIds) {
        expect(STRATAGEM_BY_ID[sid].faction).toBe(doc.id)
        expect(STRATAGEM_BY_ID[sid].accentColor).toBe(doc.accent)
      }
    }

    // 2. Every Biome spawns its dedicated Enemy Front & Roaming Colossal Boss Walker (all 4 fronts / 8 bosses)
    for (const [biomeTheme, expectedBosses] of [
      ['temperate', ['E09', 'E10']],
      ['volcanic', ['K25', 'K26']],
      ['desert', ['S25', 'S26']],
      ['tundra', ['V25', 'V26']],
    ] as const) {
      const bSec = generateSectorMap(biomeTheme, 17, MOCK_OBJECTS)
      const bState = createInitialGameState(bSec, 'marshal', 0)
      const front = ENEMY_FRONT_BY_THEME[biomeTheme]
      expect(front.bosses).toEqual(expectedBosses)
      const roamingBoss = bState.units.find((u) => u.isColossal && isColossalBossKind(u.kind))
      expect(roamingBoss).toBeDefined()
      expect(expectedBosses).toContain(roamingBoss!.kind)
    }

    // 3. Solaris S25 Zenith Tripod starts with a 280 HP Aegis Shield that EMP Static Dome shatters instantly!
    const desertSec = generateSectorMap('desert', 18, MOCK_OBJECTS)
    let dst = createInitialGameState(desertSec, 'marshal', 0)
    const s25 = dst.units.find((u) => u.kind === 'S25')!
    expect(s25).toBeDefined()
    expect(s25.bossShieldHp).toBe(280)
    dst = {
      ...dst,
      beacons: [
        {
          id: 99888,
          seatIndex: 0,
          stratagemId: 'emp-dome',
          x: s25.xFx >> 8,
          y: s25.yFx >> 8,
          ticksLeft: 1,
          totalTicks: 42,
          radiusPx: 44,
        },
      ],
    }
    dst = stepHeroesFall(dst, [EMPTY_INPUT], desertSec)
    const s25After = dst.units.find((u) => u.id === s25.id)!
    expect(s25After.bossShieldHp).toBe(0)
    expect(dst.events.some((e) => e.text?.includes('SHIELD SHATTERED'))).toBe(true)

    // 4. Purging a Monolith provokes a Colossal Boss Walker (when under cap), Railcannon cracks carapace, death awards +50 salvage & increments bossesSlain
    const sector = generateSectorMap('temperate', 17, MOCK_OBJECTS)
    let st = createInitialGameState(sector, 'marshal', 0)
    // Remove initial roaming boss so Monolith purge spawns a fresh retaliation boss cleanly
    st = { ...st, units: st.units.filter((u) => !u.isColossal) }
    const mono = st.structures.find((s) => s.kind === 'monolith' && !s.destroyed)!
    st = {
      ...st,
      structures: st.structures.map((s) => (s.id === mono.id ? { ...s, hp: 0 } : s)),
    }
    st = stepHeroesFall(st, [EMPTY_INPUT], sector)
    const boss = st.units.find((u) => u.isColossal && (u.kind === 'E09' || u.kind === 'E10'))
    expect(boss).toBeDefined()
    expect(boss!.armor).toBe('siege')
    expect(boss!.bossArmorBroken).toBe(false)

    // 5. Orbital Railcannon locks onto the Colossal Boss, cracks its Siege carapace to medium, and deals bonus damage
    const bx = boss!.xFx >> 8
    const by = boss!.yFx >> 8
    const heroIdx = st.units.findIndex((u) => u.id === st.seats[0]!.heroUnitId)
    st = {
      ...st,
      units: st.units.map((u, idx) =>
        idx === heroIdx ? { ...u, xFx: Math.max(24, bx - 40) * 256, yFx: by * 256, hp: 600, maxHp: 600 } : u,
      ),
      beacons: [
        {
          id: 99999,
          seatIndex: 0,
          stratagemId: 'railcannon',
          x: bx,
          y: by,
          ticksLeft: 1,
          totalTicks: 45,
          radiusPx: 26,
        },
      ],
    }
    const hpBefore = boss!.hp
    st = stepHeroesFall(st, [EMPTY_INPUT], sector)
    const crackedBoss = st.units.find((u) => u.id === boss!.id)!
    expect(crackedBoss.hp).toBeLessThan(hpBefore - 500)
    expect(crackedBoss.bossArmorBroken).toBe(true)
    expect(crackedBoss.armor).toBe('medium')

    // 6. Killing the Colossal Boss triggers lethal collapse, increments bossesSlain & awards +50 salvage
    const salvageBefore = st.salvage
    st = {
      ...st,
      units: st.units.map((u) => (u.id === boss!.id ? { ...u, hp: 0 } : u)),
    }
    st = stepHeroesFall(st, [EMPTY_INPUT], sector)
    expect(st.salvage).toBeGreaterThanOrEqual(salvageBefore + 50)
    expect(st.bossesSlain).toBe(1)
    expect(st.events.some((e) => e.text?.includes('COLOSSAL DOWN'))).toBe(true)
  })

  it('supports deterministic direct MOBA movement (WASD / thumbstick) and conflict-free funnel & hotkey maps', () => {
    const sector = generateSectorMap('temperate', 17, MOCK_OBJECTS)
    let stA = createInitialGameState(sector, 'marshal', 0)
    let stB = createInitialGameState(sector, 'marshal', 0)

    const hero0 = stA.units.find((u) => u.id === stA.seats[0]!.heroUnitId)!
    const startX = hero0.xFx >> 8
    const startY = hero0.yFx >> 8

    // Give a click waypoint north first, then override immediately with direct east MOBA steering
    stA = stepHeroesFall(stA, [{ ...EMPTY_INPUT, moveX: startX, moveY: Math.max(16, startY - 60) }], sector)
    stB = stepHeroesFall(stB, [{ ...EMPTY_INPUT, moveX: startX, moveY: Math.max(16, startY - 60) }], sector)
    for (let i = 0; i < 15; i++) {
      stA = stepHeroesFall(stA, [{ ...EMPTY_INPUT, moveDirX: 127, moveDirY: 0 }], sector)
      stB = stepHeroesFall(stB, [{ ...EMPTY_INPUT, moveDirX: 127, moveDirY: 0 }], sector)
    }

    const heroMoved = stA.units.find((u) => u.id === stA.seats[0]!.heroUnitId)!
    expect(heroMoved.xFx >> 8).toBeGreaterThan(startX + 6)
    expect(heroMoved.orderXFx).toBe(-1)
    expect(heroMoved.orderYFx).toBe(-1)
    expect(stA.runningChecksum).toBe(stB.runningChecksum)

    // Releasing stick/WASD stops cleanly on the next tick without drifting back to old waypoint
    const stoppedX = heroMoved.xFx
    const stoppedY = heroMoved.yFx
    stA = stepHeroesFall(stA, [EMPTY_INPUT], sector)
    const heroStopped = stA.units.find((u) => u.id === stA.seats[0]!.heroUnitId)!
    expect(heroStopped.xFx).toBe(stoppedX)
    expect(heroStopped.yFx).toBe(stoppedY)

    // Special Stratagem hotkeys never collide with Q / E / R / F quick-cast row
    const forbidden = new Set(['Q', 'E', 'R', 'F'])
    for (const sp of getSpecialStratagems(stA, sector)) {
      expect(forbidden.has(sp.hotkey)).toBe(false)
    }

    // Funnel telemetry steps are strictly sequential and uniquely named
    const ftueList = Object.values(FTUE_STEPS)
    expect(ftueList.map((s) => s.num)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10])
    expect(new Set(ftueList.map((s) => s.name)).size).toBe(10)

    const missionList = Object.values(MISSION_STEPS)
    expect(missionList.map((s) => s.num)).toEqual([1, 2, 3, 4, 5, 6, 7])
    expect(new Set(missionList.map((s) => s.name)).size).toBe(7)
  })

  it('uses original Skycall vocabulary, computes Bounty Marks & Rift Shard payouts, and applies custom decks & Cruiser Modules deterministically', () => {
    // 1. Zero Helldivers-specific names in any player-facing Skycall, Field Upgrade, or Cruiser Module copy
    const forbiddenNames = /\b(stratagem|eagle|seaf|hellbomb|500kg|helldiver)\b/i
    for (const s of STRATAGEMS) {
      expect(s.name).not.toMatch(forbiddenNames)
      expect(s.shortName).not.toMatch(forbiddenNames)
      expect(s.badge).not.toMatch(forbiddenNames)
      expect(s.summary).not.toMatch(forbiddenNames)
    }
    for (const u of FIELD_UPGRADES) {
      expect(u.name).not.toMatch(forbiddenNames)
      expect(u.summary).not.toMatch(forbiddenNames)
    }
    for (const m of CRUISER_MODULES) {
      expect(m.name).not.toMatch(forbiddenNames)
      expect(m.summary).not.toMatch(forbiddenNames)
    }

    // 2. Deck resolution respects unlocked Skycalls & tutorialMode starter lock
    const freshDeck = resolveEffectiveDeck('marshal', [...STARTER_SKYCALL_IDS], ['railcannon', 'tank-airlift', 'micro-nova', 'emp-dome'], false)
    expect(freshDeck).toEqual(STARTER_SKYCALL_IDS)
    const unlockedAll = Object.keys(SKYCALL_UNLOCK_COST) as Array<keyof typeof SKYCALL_UNLOCK_COST>
    const customDeck = resolveEffectiveDeck('marshal', unlockedAll, ['railcannon', 'tesla-spire', 'micro-nova', 'tank-airlift'], false)
    expect(customDeck).toEqual(['railcannon', 'tesla-spire', 'micro-nova', 'tank-airlift'])
    const tutDeck = resolveEffectiveDeck('marshal', unlockedAll, ['railcannon', 'tesla-spire', 'micro-nova', 'tank-airlift'], true)
    expect(tutDeck).toEqual(STARTER_SKYCALL_IDS)

    // 3. Mission payout awards Bounty Marks & Rift Shards on victory, and 50% shard salvage on defeat
    const winPayout = computeMissionPayout({
      victory: true,
      primaryComplete: true,
      secondariesCompleted: 2,
      bossesSlain: 1,
      elapsedSec: 185,
    })
    // 120 victory + 60 primary + 70 secondaries + 50 boss + 40 speed = 340 Marks; 2 + 2 + 2 = 6 Shards
    expect(winPayout.marksEarned).toBe(340)
    expect(winPayout.shardsEarned).toBe(6)

    const lossPayout = computeMissionPayout({
      victory: false,
      primaryComplete: false,
      secondariesCompleted: 1,
      bossesSlain: 1,
      elapsedSec: 90,
    })
    // 35 hazard + 35 sec + 50 boss = 120 Marks; raw 3 Shards -> floor(3/2) = 1 Shard recovered
    expect(lossPayout.marksEarned).toBe(120)
    expect(lossPayout.shardsEarned).toBe(1)

    // 4. Custom deck + Orbital Cruiser Modules apply deterministically in createInitialGameState
    const sector = generateSectorMap('temperate', 17, MOCK_OBJECTS)
    const baseSt = createInitialGameState(sector, 'marshal', 0, 'command-aura', true, false, customDeck)
    const upgSt = createInitialGameState(sector, 'marshal', 0, 'command-aura', true, false, customDeck, {
      'rearm-catapult': 2,
      'beacon-relay': 2,
      'hull-plating': 2,
      'ordnance-bay': 2,
    })
    expect(upgSt.seats[0]!.loadout).toEqual(customDeck)
    expect(upgSt.reinforceCharges).toBe(baseSt.reinforceCharges + 2)
    expect(upgSt.salvage).toBe(baseSt.salvage + 70)
    expect(upgSt.seats[0]!.usesLeft['railcannon']).toBe((baseSt.seats[0]!.usesLeft['railcannon'] ?? 0) + 2)
    const baseHero = baseSt.units.find((u) => u.id === baseSt.seats[0]!.heroUnitId)!
    const upgHero = upgSt.units.find((u) => u.id === upgSt.seats[0]!.heroUnitId)!
    expect(upgHero.maxHp).toBe(baseHero.maxHp + 80)
    const baseThrow = resolveHeroThrowInfo(baseSt, 0, sector, 'railcannon')
    const upgThrow = resolveHeroThrowInfo(upgSt, 0, sector, 'railcannon')
    expect(upgThrow.rangePx).toBe(baseThrow.rangePx + 36)
  })

  it('runs Operation Firstfall campaign M1-M5 with progressive gates, scripted M1 victory & M3 checksum parity', () => {
    // M1: 1-card deck, 0 bot allies, FF off, 0 monoliths, 0 harvesters, auto-armed 8s extraction after clearing vanguard
    const sec1 = generateSectorMap('temperate', 101, MOCK_OBJECTS)
    let st1 = createInitialGameState(sec1, 'marshal', 3, 'command-aura', true, false, undefined, undefined, undefined, 1)
    expect(st1.campaignMission).toBe(1)
    expect(st1.seats).toHaveLength(1)
    expect(st1.seats[0]!.loadout).toEqual(['cluster-airburst'])
    expect(st1.friendlyFireEnabled).toBe(false)
    expect(st1.monolithsRemaining).toBe(0)
    expect(st1.units.filter((u) => u.kind === 'harvester')).toHaveLength(0)

    // Scripted M1 victory: clear vanguard enemies -> auto-arm extraction -> reach pad -> victory in 8s!
    st1 = { ...st1, totalEldritchSlain: 6, units: st1.units.filter((u) => u.team === 'ally') }
    st1 = stepHeroesFall(st1, [EMPTY_INPUT], sec1)
    expect(st1.phase).toBe('extracting')
    expect(st1.extractionArmed).toBe(true)
    const pad = sec1.extractionPad
    st1 = {
      ...st1,
      units: st1.units.map((u) => (u.kind === 'hero' ? { ...u, xFx: pad.x * 256, yFx: pad.y * 256 } : u)),
    }
    for (let i = 0; i < 260 && st1.phase !== 'victory'; i++) {
      st1 = stepHeroesFall(st1, [{ ...EMPTY_INPUT, moveX: pad.x, moveY: pad.y }], sec1)
    }
    expect(st1.phase).toBe('victory')

    // M2: 2-card deck, 0 bots, FF off, 1 monolith, harvesters present, quota 100
    const sec2 = generateSectorMap('temperate', 102, MOCK_OBJECTS)
    const st2 = createInitialGameState(sec2, 'marshal', 3, 'command-aura', true, false, undefined, undefined, undefined, 2)
    expect(st2.seats).toHaveLength(1)
    expect(st2.seats[0]!.loadout).toEqual(['cluster-airburst', 'marine-pod'])
    expect(st2.friendlyFireEnabled).toBe(false)
    expect(st2.monolithsRemaining).toBe(1)
    expect(st2.resourceQuota).toBe(100)
    expect(st2.units.some((u) => u.kind === 'harvester')).toBe(true)

    // M3: 3-card deck, 2 bot allies (3 seats total), FF on, 2 monoliths, 300-tick serialize/hydrate parity!
    const sec3 = generateSectorMap('tundra', 103, MOCK_OBJECTS)
    const sessA = createHotfSyncplaySession(sec3, 'marshal', 3, 'command-aura', true, false, undefined, undefined, undefined, undefined, 3)
    let cur3 = sessA.getState()
    expect(cur3.campaignMission).toBe(3)
    expect(cur3.seats).toHaveLength(3)
    expect(cur3.seats[0]!.loadout).toEqual(['cluster-airburst', 'marine-pod', 'autocannon-pod'])
    expect(cur3.friendlyFireEnabled).toBe(true)
    expect(cur3.monolithsRemaining).toBe(2)

    for (let i = 0; i < 150; i++) cur3 = sessA.stepWithLocalInput(EMPTY_INPUT)
    const bytes = serializeGameState(cur3)
    const hydrated = hydrateGameState(bytes)
    expect(hydrated.campaignMission).toBe(3)
    const sessB = createHotfSyncplaySession(sec3, 'marshal', 3, 'command-aura', true, false, hydrated, undefined, undefined, undefined, 3)
    for (let i = 0; i < 150; i++) {
      const a = sessA.stepWithLocalInput(EMPTY_INPUT)
      const b = sessB.stepWithLocalInput(EMPTY_INPUT)
      expect(b.runningChecksum).toBe(a.runningChecksum)
    }

    // M4 & M5: 4-seat full lance, M4 has 4-card fixed deck & no boss, M5 allows custom deck & boss!
    const sec4 = generateSectorMap('volcanic', 104, MOCK_OBJECTS)
    const st4 = createInitialGameState(sec4, 'marshal', 3, 'command-aura', true, false, undefined, undefined, undefined, 4)
    expect(st4.seats).toHaveLength(4)
    expect(st4.seats[0]!.loadout).toHaveLength(4)
    expect(st4.units.some((u) => u.isColossal)).toBe(false)

    const m5Deck = ['railcannon', 'marine-pod', 'tesla-spire', 'nano-repair'] as const
    const sec5 = generateSectorMap('desert', 105, MOCK_OBJECTS)
    const st5 = createInitialGameState(sec5, 'marshal', 3, 'command-aura', true, false, m5Deck, undefined, undefined, 5)
    expect(st5.seats).toHaveLength(4)
    expect(st5.seats[0]!.loadout).toEqual(m5Deck)
  })
})
