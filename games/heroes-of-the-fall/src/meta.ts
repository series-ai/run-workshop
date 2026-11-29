import type { PlanetThemeId } from './catalog'
import type { CareerStats } from './persist'
import {
  CHASSIS_BY_ID,
  CRUISER_MODULES,
  HERO_CHASSIS,
  LOADOUT_SKYCALL_IDS,
  PASSIVE_BY_ID,
  PASSIVE_MODS,
  SKYCALL_UNLOCK_COST,
  STRATAGEM_BY_ID,
  type ArmorTier,
  type CruiserModuleId,
  type HeroChassisId,
  type PassiveModId,
  type StratagemId,
} from './sim/stratagems'

/**
 * Pure, UI-side meta helpers for the Orbital Bridge hub and the Extraction Debrief.
 * Nothing here feeds the deterministic SyncPlay sim. All math stays in integers.
 */

export type BridgeTab = 'mission' | 'hero' | 'armory' | 'cruiser' | 'comms'

/**
 * - `pre`: a fresh drop that has not started yet (frame <= 90) or Boot Camp.
 * - `mid`: a live drop is in progress. The Bridge pauses solo play and stages changes.
 * - `between`: the last drop ended (victory or defeat). The squad waits on the Bridge.
 */
export type BridgeMode = 'pre' | 'mid' | 'between'

/** Everything needed to (re)deploy the squad into a sector. */
export interface DropPlan {
  readonly theme: PlanetThemeId
  readonly chassis: HeroChassisId
  readonly passive: PassiveModId
  readonly deck: readonly StratagemId[] | null
  readonly seed: number
}

export const MID_RUN_FRAME_THRESHOLD = 90

export function resolveBridgeMode(phase: string, frame: number, tutorialMode: boolean): BridgeMode {
  if (phase === 'victory' || phase === 'defeat') return 'between'
  if (tutorialMode) return 'pre'
  return frame > MID_RUN_FRAME_THRESHOLD ? 'mid' : 'pre'
}

function sameDeck(a: readonly StratagemId[] | null, b: readonly StratagemId[] | null): boolean {
  if (a === b) return true
  if (!a || !b || a.length !== b.length) return false
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false
  return true
}

/** Which staged fields differ from the live drop. Used for the "Apply & Redeploy" gate and change chips. */
export function diffDropPlan(staged: DropPlan, live: DropPlan): readonly ('sector' | 'biome' | 'hero' | 'passive' | 'deck')[] {
  const out: ('sector' | 'biome' | 'hero' | 'passive' | 'deck')[] = []
  if (staged.seed !== live.seed) out.push('sector')
  if (staged.theme !== live.theme) out.push('biome')
  if (staged.chassis !== live.chassis) out.push('hero')
  if (staged.passive !== live.passive) out.push('passive')
  if (!sameDeck(staged.deck, live.deck)) out.push('deck')
  return out
}

/* ------------------------------------------------------------------ */
/* Armory & Cruiser affordability                                      */
/* ------------------------------------------------------------------ */

export interface AffordableUnlock {
  readonly kind: 'skycall' | 'module'
  readonly id: StratagemId | CruiserModuleId
  readonly name: string
  readonly cost: number
  readonly currency: 'MK' | 'SH'
}

/** Every Skycall unlock and Cruiser tier the player can buy right now (cheapest first per currency). */
export function listAffordableUnlocks(career: Pick<CareerStats, 'marks' | 'shards' | 'unlockedSkycalls' | 'cruiserModules'>): readonly AffordableUnlock[] {
  const skycalls: AffordableUnlock[] = []
  for (const sid of LOADOUT_SKYCALL_IDS) {
    const cost = SKYCALL_UNLOCK_COST[sid] ?? 0
    if (cost <= 0 || career.unlockedSkycalls.includes(sid) || career.marks < cost) continue
    skycalls.push({ kind: 'skycall', id: sid, name: STRATAGEM_BY_ID[sid].name, cost, currency: 'MK' })
  }
  skycalls.sort((a, b) => a.cost - b.cost)
  const modules: AffordableUnlock[] = []
  for (const mod of CRUISER_MODULES) {
    const tier = career.cruiserModules[mod.id] ?? 0
    if (tier >= mod.maxTier) continue
    const cost = mod.costs[tier] ?? 999
    if (career.shards < cost) continue
    modules.push({ kind: 'module', id: mod.id, name: `${mod.name} T${tier + 1}`, cost, currency: 'SH' })
  }
  modules.sort((a, b) => a.cost - b.cost)
  return [...skycalls, ...modules]
}

/** Cheapest still-locked Skycall (affordable or not). Used to pick the default Armory spotlight. */
export function cheapestLockedSkycall(unlocked: readonly StratagemId[]): StratagemId | null {
  let best: StratagemId | null = null
  let bestCost = Number.MAX_SAFE_INTEGER
  for (const sid of LOADOUT_SKYCALL_IDS) {
    const cost = SKYCALL_UNLOCK_COST[sid] ?? 0
    if (cost <= 0 || unlocked.includes(sid)) continue
    if (cost < bestCost) {
      bestCost = cost
      best = sid
    }
  }
  return best
}

/* ------------------------------------------------------------------ */
/* Career record                                                       */
/* ------------------------------------------------------------------ */

export interface CareerSummary {
  readonly missionsCleared: number
  readonly totalPurged: number
  readonly bestSectorSec: number | null
  readonly bestSectorSeed: number | null
  readonly unlockedSkycalls: number
  readonly totalSkycalls: number
  readonly cruiserTier: number
  readonly cruiserTierMax: number
}

export function summarizeCareer(career: CareerStats): CareerSummary {
  let bestSec: number | null = null
  let bestSeed: number | null = null
  for (const [seedKey, sec] of Object.entries(career.bestSecBySeed)) {
    if (typeof sec !== 'number') continue
    if (bestSec === null || sec < bestSec) {
      bestSec = sec
      bestSeed = Number(seedKey)
    }
  }
  const unlocked = LOADOUT_SKYCALL_IDS.filter((sid) => career.unlockedSkycalls.includes(sid)).length
  let tier = 0
  let tierMax = 0
  for (const mod of CRUISER_MODULES) {
    tier += Math.min(mod.maxTier, career.cruiserModules[mod.id] ?? 0)
    tierMax += mod.maxTier
  }
  return {
    missionsCleared: career.missionsCompleted,
    totalPurged: career.totalKills,
    bestSectorSec: bestSec,
    bestSectorSeed: bestSeed,
    unlockedSkycalls: unlocked,
    totalSkycalls: LOADOUT_SKYCALL_IDS.length,
    cruiserTier: tier,
    cruiserTierMax: tierMax,
  }
}

/* ------------------------------------------------------------------ */
/* Mission grade (S / A / B / C)                                       */
/* ------------------------------------------------------------------ */

export type MissionGrade = 'S' | 'A' | 'B' | 'C'

export interface MissionGradeInput {
  readonly victory: boolean
  readonly primaryComplete: boolean
  readonly secondariesCompleted: number
  readonly secondariesTotal: number
  readonly elapsedSec: number
  readonly friendlyFireHits: number
  readonly bossesSlain: number
}

export interface MissionGradeResult {
  /** null on defeat: a lost squad gets no medal. */
  readonly grade: MissionGrade | null
  readonly score: number
  readonly maxScore: number
  readonly factors: readonly { readonly label: string; readonly points: number; readonly max: number }[]
}

/** Deterministic integer grade for the Extraction Debrief medal. */
export function computeMissionGrade(input: MissionGradeInput): MissionGradeResult {
  const secMax = Math.max(1, input.secondariesTotal) * 10
  const factors = [
    { label: 'Extraction', points: input.victory ? 40 : 0, max: 40 },
    { label: 'Primary Op', points: input.primaryComplete ? 20 : 0, max: 20 },
    {
      label: 'Secondaries',
      points: Math.min(secMax, Math.max(0, input.secondariesCompleted) * 10),
      max: secMax,
    },
    {
      label: 'Speed',
      points: input.victory ? (input.elapsedSec <= 240 ? 15 : input.elapsedSec <= 420 ? 8 : 0) : 0,
      max: 15,
    },
    {
      label: 'Fire Discipline',
      points: input.friendlyFireHits <= 0 ? 10 : input.friendlyFireHits <= 2 ? 5 : 0,
      max: 10,
    },
    { label: 'Colossal Bounty', points: Math.min(10, Math.max(0, input.bossesSlain) * 5), max: 10 },
  ]
  let score = 0
  let maxScore = 0
  for (const f of factors) {
    score += f.points
    maxScore += f.max
  }
  let grade: MissionGrade | null = null
  if (input.victory) {
    // Percent of max, in integers, so the thresholds hold when secondariesTotal changes.
    const pct = Math.floor((score * 100) / Math.max(1, maxScore))
    grade = pct >= 85 ? 'S' : pct >= 68 ? 'A' : pct >= 50 ? 'B' : 'C'
  }
  return { grade, score, maxScore, factors }
}

/* ------------------------------------------------------------------ */
/* Hero stat bars                                                      */
/* ------------------------------------------------------------------ */

const ARMOR_RANK: Record<ArmorTier, number> = { light: 1, medium: 2, heavy: 3, siege: 4 }

export interface HeroStatBar {
  readonly key: 'attack' | 'hp' | 'armor' | 'throw'
  readonly label: string
  readonly value: string
  /** 0..100 fill. */
  readonly pct: number
  /** 0..100 fill of the bonus part from the passive and cruiser modules. */
  readonly bonusPct: number
}

function dps(damage: number, atkPeriod: number): number {
  // Damage per second, x10 for one decimal of integer precision.
  return Math.floor((damage * 300) / Math.max(1, atkPeriod))
}

const ROSTER_MAX = (() => {
  let maxDps = 1
  let maxHp = 1
  let maxThrow = 1
  const bestPassiveDmg = PASSIVE_MODS.reduce((m, p) => Math.max(m, p.damagePct), 100)
  const bestPassiveHp = PASSIVE_MODS.reduce((m, p) => Math.max(m, p.bonusHp), 0)
  const bestPassiveThrow = PASSIVE_MODS.reduce((m, p) => Math.max(m, p.throwBonusPx), 0)
  for (const h of HERO_CHASSIS) {
    maxDps = Math.max(maxDps, Math.floor((dps(h.damage, h.atkPeriod) * bestPassiveDmg) / 100))
    maxHp = Math.max(maxHp, h.maxHp + bestPassiveHp + 80)
    maxThrow = Math.max(maxThrow, h.throwRangePx + bestPassiveThrow + 36)
  }
  return { maxDps, maxHp, maxThrow }
})()

function pctOf(v: number, max: number): number {
  return Math.max(0, Math.min(100, Math.floor((v * 100) / Math.max(1, max))))
}

/** Live Attack / HP / Armor / Throw Range bars, including passive and Cruiser Module bonuses. */
export function computeHeroStatBars(
  chassisId: HeroChassisId,
  passiveId: PassiveModId,
  cruiserModules: Readonly<Record<CruiserModuleId, number>>,
): readonly HeroStatBar[] {
  const h = CHASSIS_BY_ID[chassisId]
  const p = PASSIVE_BY_ID[passiveId]
  const baseDps = dps(h.damage, h.atkPeriod)
  const effDps = Math.floor((baseDps * p.damagePct) / 100)
  const hullBonus = (cruiserModules['hull-plating'] ?? 0) * 40
  const beaconBonus = (cruiserModules['beacon-relay'] ?? 0) * 18
  const effHp = h.maxHp + p.bonusHp + hullBonus
  const effThrow = h.throwRangePx + p.throwBonusPx + beaconBonus
  const armorRank = ARMOR_RANK[h.armor]
  return [
    {
      key: 'attack',
      label: 'Attack',
      value: `${Math.floor(effDps / 10)}.${effDps % 10} DPS`,
      pct: pctOf(baseDps, ROSTER_MAX.maxDps),
      bonusPct: pctOf(effDps - baseDps, ROSTER_MAX.maxDps),
    },
    {
      key: 'hp',
      label: 'HP',
      value: `${effHp}`,
      pct: pctOf(h.maxHp, ROSTER_MAX.maxHp),
      bonusPct: pctOf(effHp - h.maxHp, ROSTER_MAX.maxHp),
    },
    {
      key: 'armor',
      label: 'Armor',
      value: h.armor.toUpperCase(),
      pct: armorRank * 25,
      bonusPct: 0,
    },
    {
      key: 'throw',
      label: 'Throw Range',
      value: `${effThrow}px`,
      pct: pctOf(h.throwRangePx, ROSTER_MAX.maxThrow),
      bonusPct: pctOf(effThrow - h.throwRangePx, ROSTER_MAX.maxThrow),
    },
  ]
}
