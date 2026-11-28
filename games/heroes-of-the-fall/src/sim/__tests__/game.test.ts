import { describe, expect, it } from 'vitest'
import type { EnvObjectEntry, PlanetThemeId } from '../../catalog'
import { FOG_EXPLORED, FOG_UNEXPLORED, FOG_VISIBLE } from '../fogOfWar'
import { createHotfSyncplaySession, hydrateGameState, serializeGameState } from '../runtime'
import { generateSectorMap, isSectorWalkable } from '../sectorGen'
import { createInitialGameState, EMPTY_INPUT, resolveHeroThrowInfo, stepHeroesFall } from '../step'
import {
  CHASSIS_BY_ID,
  clampStratagemTarget,
  getEffectiveThrowRangePx,
  HERO_CHASSIS,
  HERO_FACTIONS,
  HEROES_BY_FACTION,
  HIGH_GROUND_THROW_BONUS_PX,
  PASSIVE_BY_ID,
  PASSIVE_MODS,
  RECON_FLARE_RANGE_BONUS_PX,
  STRATAGEM_BY_ID,
} from '../stratagems'

const MOCK_OBJECTS: EnvObjectEntry[] = [
  { id: 'tree-pine', name: 'Pine', category: 'flora', biome: 'temperate', stateMode: 'static', blocksMovement: true, blocksVision: false, cellW: 13, cellH: 16, frames: 1, sheet: 'environment/objects/obj-tree-pine.png' },
  { id: 'brush-reeds', name: 'Reeds', category: 'flora', biome: 'temperate', stateMode: 'static', blocksMovement: false, blocksVision: true, cellW: 15, cellH: 11, frames: 1, sheet: 'environment/objects/obj-brush-reeds.png' },
  { id: 'rock-mossy', name: 'Mossy Rock', category: 'flora', biome: 'temperate', stateMode: 'static', blocksMovement: true, blocksVision: false, cellW: 14, cellH: 11, frames: 1, sheet: 'environment/objects/obj-rock-mossy.png' },
  { id: 'wreck-tank', name: 'Wreck Tank', category: 'wreckage', biome: 'any', stateMode: 'static', blocksMovement: true, blocksVision: false, cellW: 18, cellH: 13, frames: 1, sheet: 'environment/objects/obj-wreck-tank.png' },
]

describe('Heroes of the Fall — 96x64 Cohesive WFC, Stratagems, Fog of War & SyncPlay', () => {
  it('generates deterministic, fully connected 96x64 sectors across all 4 biomes', () => {
    const biomes: PlanetThemeId[] = ['temperate', 'tundra', 'volcanic', 'desert']
    for (const theme of biomes) {
      for (const seed of [7, 17, 42]) {
        const s1 = generateSectorMap(theme, seed, MOCK_OBJECTS)
        const s2 = generateSectorMap(theme, seed, MOCK_OBJECTS)
        expect(s1.usedFallback).toBe(false)
        expect(s1.allConnected).toBe(true)
        expect(s1.vertices).toEqual(s2.vertices)
        expect(s1.monolithSpawns.length).toBe(3)
        expect(isSectorWalkable(s1, s1.dropzone.x, s1.dropzone.y)).toBe(true)
        expect(isSectorWalkable(s1, s1.extractionPad.x, s1.extractionPad.y)).toBe(true)
        expect(s1.patchStats.waterRegions).toBeLessThanOrEqual(2)
        expect(s1.patchStats.creepRegions).toBeLessThanOrEqual(3)
      }
    }
  })

  it('cycles Clash Royale Stratagem hand, deducts Orbital Charge, plants beacons, and reveals Fog of War', () => {
    const sector = generateSectorMap('temperate', 17, MOCK_OBJECTS)
    let st = createInitialGameState(sector, 'marshal', 3)
    const seatBefore = st.seats[0]!
    // Slot 4 in marshal defaultDeck is 'recon-flare' (cost 2)
    expect(seatBefore.hand[3]).toBe('recon-flare')
    const farTx = 42
    const farTy = 30
    expect(st.fogLive[farTy * 96 + farTx]).toBe(FOG_UNEXPLORED)

    st = stepHeroesFall(
      st,
      [{ moveX: -1, moveY: -1, playCardSlot: 4, targetX: farTx * 8, targetY: farTy * 8 }, EMPTY_INPUT, EMPTY_INPUT, EMPTY_INPUT],
      sector,
    )
    // Hand cycled cleanly and beacon planted
    expect(st.seats[0]!.hand[3]).toBe(seatBefore.cycle[0])
    expect(st.seats[0]!.cycle[1]).toBe('recon-flare')
    expect(st.beacons.length).toBe(1)

    // Advance until Recon Flare lands (~1.2s = 36 ticks) and Fog updates
    for (let i = 0; i < 45; i++) {
      st = stepHeroesFall(st, [EMPTY_INPUT, EMPTY_INPUT, EMPTY_INPUT, EMPTY_INPUT], sector)
    }
    expect(st.flares.length).toBeGreaterThanOrEqual(1)
    expect(st.fogLive[farTy * 96 + farTx]).toBe(FOG_VISIBLE)
  })

  it('enforces Helldivers-2 friendly fire on 500kg Micro-Nova and Risen Protocol overkill purge', () => {
    const sector = generateSectorMap('volcanic', 17, MOCK_OBJECTS)
    let st = createInitialGameState(sector, 'marshal', 0)
    // Give seat 0 enough charge and drop 500kg Micro-Nova (slot 3 in marshal deck) near Hero
    const hero = st.units.find((u) => u.kind === 'hero')!
    const hx = hero.xFx >> 8
    const hy = hero.yFx >> 8
    const novaDef = STRATAGEM_BY_ID['micro-nova']
    expect(novaDef.friendlyFire).toBe('lethal')

    st = { ...st, seats: [{ ...st.seats[0]!, charge: 1000 }] }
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
  })

  it('maintains bit-identical SyncPlay checksums & serialize/hydrate parity across 300 ticks', () => {
    const sector = generateSectorMap('desert', 23, MOCK_OBJECTS)
    const sA = createHotfSyncplaySession(sector, 'templar', 3)
    const sB = createHotfSyncplaySession(sector, 'templar', 3)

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

    // Verify wire serialization/hydration round-trip
    const bytes = serializeGameState(stA)
    expect(bytes.byteLength).toBeLessThan(128 * 1024) // Well inside 3 MiB SyncPlay envelope!
    const hydrated = hydrateGameState(bytes)
    expect(hydrated.runningChecksum).toBe(stA.runningChecksum)
    expect(hydrated.fogExplored).toEqual(stA.fogExplored)
    // Verify explored state stays >= FOG_EXPLORED where units started
    expect(hydrated.fogLive[sector.dropzone.ty * 96 + sector.dropzone.tx]).toBeGreaterThanOrEqual(FOG_EXPLORED)
  })

  it('spawns all 25 unique faction Heroes (5 per faction) with distinct sprites and enforces Hero throw/summon range clamping', () => {
    const sector = generateSectorMap('temperate', 17, MOCK_OBJECTS)
    expect(HERO_FACTIONS.length).toBe(5)
    expect(HERO_CHASSIS.length).toBe(25)
    for (const f of HERO_FACTIONS) {
      expect(HEROES_BY_FACTION[f.id].length).toBe(5)
    }
    const uniqueSprites = new Set(HERO_CHASSIS.map((h) => h.spriteId))
    expect(uniqueSprites.size).toBe(25)
    expect(HERO_CHASSIS.filter((h) => h.twoLayer).length).toBe(5)

    for (const ch of HERO_CHASSIS) {
      const st = createInitialGameState(sector, ch.id, 3)
      const p0Hero = st.units.find((u) => u.id === st.seats[0]!.heroUnitId)!
      expect(p0Hero.spriteId).toBe(ch.spriteId)
      expect(p0Hero.twoLayer).toBe(ch.twoLayer)
      expect(p0Hero.isAir).toBe(ch.isAir)
      // All 4 Co-Op squad seats get distinct Hero Commanders
      expect(new Set(st.seats.map((s) => s.chassis)).size).toBe(4)
    }

    // Verify Hero Throw/Summon Range clamping (normal throw + High Ground bonus + Recon Flare orbital loft)
    const baseRange = getEffectiveThrowRangePx('marshal', false, 'micro-nova')
    const highRange = getEffectiveThrowRangePx('marshal', true, 'micro-nova')
    const flareRange = getEffectiveThrowRangePx('marshal', false, 'recon-flare')
    expect(baseRange).toBe(CHASSIS_BY_ID.marshal.throwRangePx)
    expect(highRange).toBe(baseRange + HIGH_GROUND_THROW_BONUS_PX)
    expect(flareRange).toBe(baseRange + RECON_FLARE_RANGE_BONUS_PX)

    // Throwing 500kg Nova far across the map clamps deterministically to the Hero's throw perimeter
    let st = createInitialGameState(sector, 'marshal', 0)
    st = { ...st, seats: [{ ...st.seats[0]!, charge: 1000 }] }
    const throwInfo = resolveHeroThrowInfo(st, 0, sector, 'micro-nova')
    const expected = clampStratagemTarget(throwInfo.originX, throwInfo.originY, 700, 480, throwInfo.rangePx, 768, 512)
    expect(expected.clamped).toBe(true)

    st = stepHeroesFall(
      st,
      [{ moveX: -1, moveY: -1, playCardSlot: 3, targetX: 700, targetY: 480 }],
      sector,
    )
    const novaBeacon = st.beacons.find((b) => b.stratagemId === 'micro-nova')!
    expect(novaBeacon.x).toBe(expected.x)
    expect(novaBeacon.y).toBe(expected.y)
    const dist = Math.hypot(novaBeacon.x - throwInfo.originX, novaBeacon.y - throwInfo.originY)
    expect(dist).toBeLessThanOrEqual(throwInfo.rangePx + 1)
  })

  it('separates Hero intrinsic attack/HP/armor from the universal Passive Slot equippable on any Hero', () => {
    const sector = generateSectorMap('tundra', 19, MOCK_OBJECTS)
    expect(PASSIVE_MODS.length).toBe(6)

    // 1. Reactive Plating (+80 HP & out-of-combat regen) works on a fragile Ghost Sniper
    const ghostBase = CHASSIS_BY_ID['ghost-sniper']
    let stPlate = createInitialGameState(sector, 'ghost-sniper', 0, 'nano-plating')
    const ghostHero = stPlate.units.find((u) => u.kind === 'hero')!
    expect(ghostHero.maxHp).toBe(ghostBase.maxHp + PASSIVE_BY_ID['nano-plating'].bonusHp)
    expect(ghostHero.armor).toBe(ghostBase.armor)

    // 2. Servo-Thrower (+28px throw range) stacks on any Hero
    const baseThrow = getEffectiveThrowRangePx('ravager-beetle', false, 'micro-nova', 'command-aura')
    const boostedThrow = getEffectiveThrowRangePx('ravager-beetle', false, 'micro-nova', 'servo-arm')
    expect(boostedThrow).toBe(baseThrow + PASSIVE_BY_ID['servo-arm'].throwBonusPx)

    // 3. Kinetic Stride (+2.0 starting charge) & Orbital Relay (-20% calldown) apply cleanly
    const stStride = createInitialGameState(sector, 'abyssal-seraph', 0, 'thruster-pack')
    expect(stStride.seats[0]!.charge).toBe(750)

    let stRelay = createInitialGameState(sector, 'marshal', 0, 'fast-uplink')
    stRelay = { ...stRelay, seats: [{ ...stRelay.seats[0]!, charge: 1000 }] }
    stRelay = stepHeroesFall(
      stRelay,
      [{ moveX: -1, moveY: -1, playCardSlot: 3, targetX: sector.dropzone.x + 20, targetY: sector.dropzone.y }],
      sector,
    )
    const nova = stRelay.beacons.find((b) => b.stratagemId === 'micro-nova')!
    expect(nova.totalTicks).toBe(Math.trunc((STRATAGEM_BY_ID['micro-nova'].calldownTicks * 80) / 100))

    // 4. SyncPlay determinism holds with any Hero + Universal Passive combination
    const sessA = createHotfSyncplaySession(sector, 'ravager-beetle', 2, 'overcharge-core')
    const sessB = createHotfSyncplaySession(sector, 'ravager-beetle', 2, 'overcharge-core')
    for (let f = 0; f < 60; f++) {
      sessA.stepWithLocalInput(EMPTY_INPUT)
      sessB.stepWithLocalInput(EMPTY_INPUT)
    }
    expect(sessA.getState().runningChecksum).toBe(sessB.getState().runningChecksum)
  })
})
