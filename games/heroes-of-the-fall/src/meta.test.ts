import { describe, expect, it } from 'vitest'
import {
  cheapestLockedSkycall,
  computeHeroStatBars,
  computeMissionGrade,
  diffDropPlan,
  listAffordableUnlocks,
  resolveBridgeMode,
  summarizeCareer,
  type DropPlan,
} from './meta'
import { DEFAULT_CAREER, DEFAULT_CRUISER_MODULES, type CareerStats } from './persist'
import { getPrimaryOperationId, PRIMARY_OPERATION_INFO } from './sim/quests'
import { HERO_CHASSIS, LOADOUT_SKYCALL_IDS, PASSIVE_MODS } from './sim/stratagems'

const LIVE: DropPlan = { theme: 'temperate', chassis: 'marshal', passive: 'command-aura', deck: null, seed: 17 }

describe('Orbital Bridge meta helpers', () => {
  it('resolves pre / mid / between Bridge modes', () => {
    expect(resolveBridgeMode('active', 10, false)).toBe('pre')
    expect(resolveBridgeMode('active', 500, false)).toBe('mid')
    expect(resolveBridgeMode('extracting', 500, false)).toBe('mid')
    expect(resolveBridgeMode('active', 5000, true)).toBe('pre')
    expect(resolveBridgeMode('victory', 5000, false)).toBe('between')
    expect(resolveBridgeMode('defeat', 5000, false)).toBe('between')
  })

  it('diffs staged drop plans field by field (deck compared by value)', () => {
    expect(diffDropPlan(LIVE, LIVE)).toEqual([])
    expect(diffDropPlan({ ...LIVE, deck: null }, { ...LIVE, deck: null })).toEqual([])
    const deck = ['cluster-airburst', 'marine-pod', 'autocannon-pod', 'nano-repair'] as const
    expect(diffDropPlan({ ...LIVE, deck: [...deck] }, { ...LIVE, deck: [...deck] })).toEqual([])
    expect(diffDropPlan({ ...LIVE, seed: 18, theme: 'tundra', chassis: 'templar', passive: 'fast-uplink', deck: [...deck] }, LIVE)).toEqual([
      'sector',
      'biome',
      'hero',
      'passive',
      'deck',
    ])
  })

  it('lists affordable Skycall unlocks and Cruiser tiers in cost order', () => {
    expect(listAffordableUnlocks(DEFAULT_CAREER)).toEqual([])
    const grad: CareerStats = { ...DEFAULT_CAREER, marks: 100 }
    const afford = listAffordableUnlocks(grad)
    expect(afford).toHaveLength(1)
    expect(afford[0]).toMatchObject({ kind: 'skycall', id: 'recon-flare', cost: 100, currency: 'MK' })

    const rich: CareerStats = { ...DEFAULT_CAREER, marks: 200, shards: 4 }
    const list = listAffordableUnlocks(rich)
    expect(list.map((a) => a.id)).toEqual(['recon-flare', 'emp-dome', 'micro-nova', 'rearm-catapult', 'beacon-relay', 'hull-plating', 'ordnance-bay'])
    const maxed: CareerStats = { ...rich, cruiserModules: { 'rearm-catapult': 2, 'beacon-relay': 2, 'hull-plating': 2, 'ordnance-bay': 2 } }
    expect(listAffordableUnlocks(maxed).some((a) => a.kind === 'module')).toBe(false)
  })

  it('spotlights the cheapest locked Skycall', () => {
    expect(cheapestLockedSkycall(DEFAULT_CAREER.unlockedSkycalls)).toBe('recon-flare')
    expect(cheapestLockedSkycall([...LOADOUT_SKYCALL_IDS])).toBeNull()
  })

  it('summarizes the career record (X/10 Skycalls, X/8 Cruiser tier, best sector)', () => {
    const sum = summarizeCareer({
      ...DEFAULT_CAREER,
      missionsCompleted: 3,
      totalKills: 412,
      bestSecBySeed: { '17': 260, '18': 199, '22': 305 },
      unlockedSkycalls: [...DEFAULT_CAREER.unlockedSkycalls, 'recon-flare'],
      cruiserModules: { ...DEFAULT_CRUISER_MODULES, 'rearm-catapult': 2, 'hull-plating': 1 },
    })
    expect(sum).toMatchObject({
      missionsCleared: 3,
      totalPurged: 412,
      bestSectorSec: 199,
      bestSectorSeed: 18,
      unlockedSkycalls: 5,
      totalSkycalls: 10,
      cruiserTier: 3,
      cruiserTierMax: 8,
    })
    expect(summarizeCareer(DEFAULT_CAREER).bestSectorSec).toBeNull()
  })

  it('grades missions S/A/B/C deterministically and gives no medal on defeat', () => {
    const perfect = computeMissionGrade({
      victory: true,
      primaryComplete: true,
      secondariesCompleted: 3,
      secondariesTotal: 3,
      elapsedSec: 200,
      friendlyFireHits: 0,
      bossesSlain: 2,
    })
    expect(perfect.grade).toBe('S')
    expect(perfect.score).toBe(perfect.maxScore)

    const slowSloppy = computeMissionGrade({
      victory: true,
      primaryComplete: true,
      secondariesCompleted: 0,
      secondariesTotal: 3,
      elapsedSec: 900,
      friendlyFireHits: 6,
      bossesSlain: 0,
    })
    expect(slowSloppy.grade).toBe('C')

    const solid = computeMissionGrade({
      victory: true,
      primaryComplete: true,
      secondariesCompleted: 2,
      secondariesTotal: 3,
      elapsedSec: 300,
      friendlyFireHits: 1,
      bossesSlain: 0,
    })
    expect(solid.grade).toBe('A')

    const lost = computeMissionGrade({
      victory: false,
      primaryComplete: false,
      secondariesCompleted: 3,
      secondariesTotal: 3,
      elapsedSec: 100,
      friendlyFireHits: 0,
      bossesSlain: 1,
    })
    expect(lost.grade).toBeNull()
    for (const f of [...perfect.factors, ...lost.factors]) {
      expect(Number.isInteger(f.points)).toBe(true)
      expect(f.points).toBeLessThanOrEqual(f.max)
    }
  })

  it('computes bounded hero stat bars for every Hero x Passive with Cruiser bonuses', () => {
    const mods = { 'rearm-catapult': 2, 'beacon-relay': 2, 'hull-plating': 2, 'ordnance-bay': 2 } as const
    for (const h of HERO_CHASSIS) {
      for (const p of PASSIVE_MODS) {
        const bars = computeHeroStatBars(h.id, p.id, mods)
        expect(bars.map((b) => b.key)).toEqual(['attack', 'hp', 'armor', 'throw'])
        for (const b of bars) {
          expect(b.pct + b.bonusPct).toBeLessThanOrEqual(100)
          expect(b.pct).toBeGreaterThan(0)
          expect(Number.isInteger(b.pct) && Number.isInteger(b.bonusPct)).toBe(true)
        }
      }
    }
    const plain = computeHeroStatBars('marshal', 'command-aura', DEFAULT_CRUISER_MODULES)
    const boosted = computeHeroStatBars('marshal', 'nano-plating', { ...DEFAULT_CRUISER_MODULES, 'hull-plating': 2 })
    expect(plain[1]!.bonusPct).toBe(0)
    expect(boosted[1]!.bonusPct).toBeGreaterThan(0)
    expect(boosted[1]!.value).toBe(String(325 + 80 + 80))
  })

  it('exposes the same Operation brief that the live quest tracker uses', () => {
    for (const seed of [1, 2, 3, 17, 42]) {
      const info = PRIMARY_OPERATION_INFO[getPrimaryOperationId(seed)]
      expect(info.name.startsWith('OP: ')).toBe(true)
      expect(info.brief.length).toBeGreaterThan(10)
    }
  })

  it('keeps player-facing meta copy free of borrowed franchise names', () => {
    const copy = JSON.stringify([PRIMARY_OPERATION_INFO, listAffordableUnlocks({ ...DEFAULT_CAREER, marks: 9999, shards: 99 })])
    expect(copy).not.toMatch(/stratagem|eagle|500kg|seaf|hellbomb|helldiver/i)
  })
})
