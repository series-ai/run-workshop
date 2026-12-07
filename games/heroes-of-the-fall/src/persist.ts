import { CAMPAIGN_MISSIONS, type CampaignActiveMissionId } from './sim/campaign'
import type { PlanetThemeId } from './catalog'
import { hydrateGameState, serializeGameState } from './sim/runtime'
import type { HeroesFallState } from './sim/step'
import {
  CHASSIS_BY_ID,
  CRUISER_MODULE_BY_ID,
  CRUISER_MODULES,
  PASSIVE_BY_ID,
  SKYCALL_UNLOCK_COST,
  STARTER_SKYCALL_IDS,
  STRATAGEM_BY_ID,
  type CruiserModuleId,
  type HeroChassisId,
  type PassiveModId,
  type StratagemId,
} from './sim/stratagems'

/**
 * Persistence, Return-Flow Checkpoints & Squad Invite Links for Heroes of the Fall.
 *
 * Uses `@series-inc/rundot-game-sdk/api` (`appStorage` + `deviceCache` + `social`)
 * instead of direct `localStorage`, which the RUN sandbox blocks.
 */

export const PREFS_KEY = 'hotf_prefs_v1'
export const TUTORIAL_KEY = 'hotf_tutorial_v2'
export const CAREER_KEY = 'hotf_career_v1'
export const CHECKPOINT_KEY = 'hotf_checkpoint_v1'

export interface PlayerPrefs {
  readonly chassis: HeroChassisId
  readonly passive: PassiveModId
  readonly theme: PlanetThemeId
  readonly friendlyFire: boolean
  readonly lastSeed: number
  /** Optional custom 4-slot Skycall deck (null = Hero's unlocked default deck). */
  readonly customDeck: readonly StratagemId[] | null
}

export interface TutorialProgress {
  readonly seen: boolean
  readonly step: number
}

export interface MissionPayoutLine {
  readonly label: string
  readonly marks: number
  readonly shards: number
}

export interface MissionPayoutBreakdown {
  readonly victory: boolean
  readonly marksEarned: number
  readonly shardsEarned: number
  readonly lines: readonly MissionPayoutLine[]
}

export interface CareerStats {
  readonly missionsCompleted: number
  readonly totalKills: number
  readonly bestSecBySeed: Readonly<Record<string, number>>
  /** Persistent win/contract currency spent in the Skycall Armory. */
  readonly marks: number
  /** Rare orbital currency harvested from Colossal Bosses & Field Terminals for Cruiser Modules. */
  readonly shards: number
  /** Permanently unlocked Skycall IDs (always includes the 4 starter Skycalls). */
  readonly unlockedSkycalls: readonly StratagemId[]
  /** Permanent Orbital Cruiser Module tiers (0..2). */
  readonly cruiserModules: Readonly<Record<CruiserModuleId, number>>
  /** True once the one-time +100 Bounty Marks Boot Camp graduation grant has been claimed. */
  readonly bootcampRewardClaimed: boolean
  /** Highest Operation Firstfall singleplayer campaign mission cleared (0..5). */
  readonly campaignCleared: number
}

export interface SavedCheckpoint {
  readonly seed: number
  readonly theme: PlanetThemeId
  readonly chassis: HeroChassisId
  readonly passive: PassiveModId
  readonly frame: number
  readonly harvested: number
  readonly quota: number
  readonly squadCode: string | null
  readonly stateB64: string
}

export interface SquadInviteParams {
  readonly squadCode: string
  readonly seed: number
  readonly theme: PlanetThemeId
  readonly friendlyFire: boolean
}

const VALID_THEMES: readonly PlanetThemeId[] = ['temperate', 'tundra', 'volcanic', 'desert']
const THEME_TO_CODE: Record<PlanetThemeId, string> = {
  temperate: 'FR',
  tundra: 'TN',
  volcanic: 'AS',
  desert: 'SD',
}
const CODE_TO_THEME: Record<string, PlanetThemeId> = {
  FR: 'temperate',
  TN: 'tundra',
  AS: 'volcanic',
  SD: 'desert',
}

export const DEFAULT_PREFS: PlayerPrefs = {
  chassis: 'marshal',
  passive: 'command-aura',
  theme: 'temperate',
  friendlyFire: true,
  lastSeed: 17,
  customDeck: null,
}

export const DEFAULT_CRUISER_MODULES: Readonly<Record<CruiserModuleId, number>> = {
  'rearm-catapult': 0,
  'beacon-relay': 0,
  'hull-plating': 0,
  'ordnance-bay': 0,
}

export const DEFAULT_CAREER: CareerStats = {
  missionsCompleted: 0,
  totalKills: 0,
  bestSecBySeed: {},
  marks: 0,
  shards: 0,
  unlockedSkycalls: [...STARTER_SKYCALL_IDS],
  cruiserModules: { ...DEFAULT_CRUISER_MODULES },
  bootcampRewardClaimed: false,
  campaignCleared: 0,
}

export const BOOTCAMP_GRADUATION_MARKS = 100

/** Canonical server-authoritative entity IDs matching `rundot/simulation/entities.json`. */
export const SKYCALL_ENTITY_BY_ID: Readonly<Partial<Record<StratagemId, string>>> = {
  'cluster-airburst': 'skycall_cluster_airburst',
  'marine-pod': 'skycall_marine_pod',
  'autocannon-pod': 'skycall_autocannon_pod',
  'nano-repair': 'skycall_nano_repair',
  'recon-flare': 'skycall_recon_flare',
  'emp-dome': 'skycall_emp_dome',
  'micro-nova': 'skycall_micro_nova',
  'tesla-spire': 'skycall_tesla_spire',
  railcannon: 'skycall_railcannon',
  'tank-airlift': 'skycall_tank_airlift',
}

export const SKYCALL_ID_BY_ENTITY: Readonly<Record<string, StratagemId>> = Object.fromEntries(
  Object.entries(SKYCALL_ENTITY_BY_ID).map(([sid, ent]) => [ent, sid]),
) as Record<string, StratagemId>

export const SKYCALL_UNLOCK_RECIPE_BY_ID: Readonly<Partial<Record<StratagemId, string>>> = {
  'recon-flare': 'unlock_skycall_recon_flare',
  'emp-dome': 'unlock_skycall_emp_dome',
  'micro-nova': 'unlock_skycall_micro_nova',
  'tesla-spire': 'unlock_skycall_tesla_spire',
  railcannon: 'unlock_skycall_railcannon',
  'tank-airlift': 'unlock_skycall_tank_airlift',
}

export const CRUISER_ENTITY_BY_ID: Readonly<Record<CruiserModuleId, string>> = {
  'rearm-catapult': 'cruiser_rearm_catapult',
  'beacon-relay': 'cruiser_beacon_relay',
  'hull-plating': 'cruiser_hull_plating',
  'ordnance-bay': 'cruiser_ordnance_bay',
}

export const CRUISER_UPGRADE_RECIPE_BY_ID: Readonly<Record<CruiserModuleId, string>> = {
  'rearm-catapult': 'upgrade_cruiser_rearm_catapult',
  'beacon-relay': 'upgrade_cruiser_beacon_relay',
  'hull-plating': 'upgrade_cruiser_hull_plating',
  'ordnance-bay': 'upgrade_cruiser_ordnance_bay',
}

export const ACTIVE_DECK_CONTAINER_ID = 'active_deck'
export const DECK_SLOT_IDS = ['slot_q', 'slot_e', 'slot_r', 'slot_f'] as const

function parseSimQty(v: unknown): number {
  if (typeof v === 'number' && Number.isFinite(v)) return Math.max(0, Math.floor(v))
  if (typeof v === 'string') {
    const cleaned = v.startsWith('BE:') ? v.slice(3) : v
    const n = Number(cleaned)
    if (Number.isFinite(n)) return Math.max(0, Math.floor(n))
  }
  return 0
}

/**
 * Pure parser projecting server-authoritative `SimulationPersonalState.entities`
 * into our `CareerStats` model.
 */
export function parseSimulationPersonalState(
  entities: Readonly<Record<string, unknown>>,
  bestSecBySeed: Readonly<Record<string, number>> = {},
): CareerStats {
  const unlockedSet = new Set<StratagemId>(STARTER_SKYCALL_IDS)
  for (const [entId, sid] of Object.entries(SKYCALL_ID_BY_ENTITY)) {
    if (parseSimQty(entities[entId]) >= 1) unlockedSet.add(sid)
  }
  const cruiserModules: Record<CruiserModuleId, number> = { ...DEFAULT_CRUISER_MODULES }
  for (const mod of CRUISER_MODULES) {
    const entId = CRUISER_ENTITY_BY_ID[mod.id]
    cruiserModules[mod.id] = Math.min(mod.maxTier, parseSimQty(entities[entId]))
  }
  return {
    missionsCompleted: parseSimQty(entities['career_missions_cleared']),
    totalKills: parseSimQty(entities['career_total_kills']),
    bestSecBySeed,
    marks: parseSimQty(entities['currency_marks']),
    shards: parseSimQty(entities['currency_shards']),
    unlockedSkycalls: Array.from(unlockedSet),
    cruiserModules,
    bootcampRewardClaimed: parseSimQty(entities['bootcamp_grant_claimed']) >= 1,
    campaignCleared: Math.max(0, Math.min(5, parseSimQty(entities['campaign_progress']))),
  }
}

/**
 * Pure parser reading server-stamped `active_deck` slot assignments into a 4-card deck.
 */
export function parseServerDeckSlots(
  assignments: ReadonlyArray<{ readonly slotId: string; readonly itemId: string | null }>,
): readonly StratagemId[] | null {
  const bySlot = new Map<string, StratagemId>()
  for (const a of assignments) {
    if (!a.itemId) continue
    const sid = SKYCALL_ID_BY_ENTITY[a.itemId]
    if (sid) bySlot.set(a.slotId, sid)
  }
  const out: StratagemId[] = []
  for (const slotId of DECK_SLOT_IDS) {
    const sid = bySlot.get(slotId)
    if (!sid || out.includes(sid)) return null
    out.push(sid)
  }
  return out.length === 4 ? out : null
}

/**
 * Pure deterministic parser for server-stamped Syncplay `admissionSnapshot`
 * (`deterministic.admissionSnapshot` -> `profileSnapshot`).
 */
export function parseAdmissionProfileSnapshot(snapshot: {
  readonly entities?: Readonly<Record<string, string | number>>
  readonly slots?: Readonly<Record<string, Readonly<Record<string, string>>>>
}): {
  readonly unlockedSkycalls: readonly StratagemId[]
  readonly cruiserModules: Readonly<Record<CruiserModuleId, number>>
  readonly deck: readonly StratagemId[] | null
} {
  const career = parseSimulationPersonalState(snapshot.entities ?? {})
  const activeDeckSlots = snapshot.slots?.[ACTIVE_DECK_CONTAINER_ID]
  let deck: readonly StratagemId[] | null = null
  if (activeDeckSlots) {
    const list = Object.entries(activeDeckSlots).map(([slotId, itemId]) => ({ slotId, itemId }))
    deck = parseServerDeckSlots(list)
  }
  return {
    unlockedSkycalls: career.unlockedSkycalls,
    cruiserModules: career.cruiserModules,
    deck,
  }
}

type SdkApi = typeof import('@series-inc/rundot-game-sdk/api').default
let sdkPromise: Promise<SdkApi> | null = null

function getSdk(): Promise<SdkApi> {
  if (!sdkPromise) {
    sdkPromise = import('@series-inc/rundot-game-sdk/api').then((m) => m.default)
  }
  return sdkPromise
}

/** Normalize any external/saved sector seed into a safe deterministic integer in [1, 999999]. */
export function normalizeSectorSeed(raw: unknown, fallback = 17): number {
  const n = typeof raw === 'number' ? raw : typeof raw === 'string' && /^\d+$/.test(raw.trim()) ? Number(raw.trim()) : NaN
  if (!Number.isFinite(n) || !Number.isSafeInteger(Math.floor(n)) || n < 1) return fallback
  return Math.max(1, Math.min(999999, Math.floor(n)))
}

function canUseServerSimulation(sdk: SdkApi): boolean {
  return Boolean(
    !sdk.isMock() &&
      sdk.isAvailable() &&
      sdk.simulation &&
      typeof sdk.simulation.isEnabled === 'function' &&
      sdk.simulation.isEnabled(),
  )
}

/** True when running inside a real RUN host with server-authoritative `simulation` enabled (never in mock/Vite dev). */
export async function isServerSimulationActive(): Promise<boolean> {
  if (typeof window === 'undefined') return false
  try {
    const sdk = await getSdk()
    return canUseServerSimulation(sdk)
  } catch {
    return false
  }
}

async function readServerCareerStats(fallbackBestSec: Readonly<Record<string, number>> = {}): Promise<CareerStats | null> {
  try {
    const sdk = await getSdk()
    if (!canUseServerSimulation(sdk)) return null
    const st = await sdk.simulation.getStateAsync()
    if (!st || !('entities' in st) || !st.entities) return null
    return parseSimulationPersonalState(st.entities as Record<string, unknown>, fallbackBestSec)
  } catch {
    return null
  }
}

let deckSyncQueue: Promise<void> = Promise.resolve()

/** Persist (or reset to default) the 4-slot Skycall deck to server `active_deck` slots serially. */
export function saveCustomDeckToServer(deck: readonly StratagemId[] | null): Promise<void> {
  const run = async (): Promise<void> => {
    try {
      const sdk = await getSdk()
      if (!canUseServerSimulation(sdk)) return
      if (!deck || deck.length !== 4) {
        const simAny = sdk.simulation as unknown as {
          removeItemFromSlotAsync?: (containerId: string, slotId: string) => Promise<unknown>
          unassignSlotAsync?: (containerId: string, slotId: string) => Promise<unknown>
          clearSlotAsync?: (containerId: string, slotId: string) => Promise<unknown>
        }
        for (let i = 0; i < 4; i++) {
          const slotId = DECK_SLOT_IDS[i]!
          try {
            if (typeof simAny.removeItemFromSlotAsync === 'function') {
              await simAny.removeItemFromSlotAsync(ACTIVE_DECK_CONTAINER_ID, slotId)
            } else if (typeof simAny.unassignSlotAsync === 'function') {
              await simAny.unassignSlotAsync(ACTIVE_DECK_CONTAINER_ID, slotId)
            } else if (typeof simAny.clearSlotAsync === 'function') {
              await simAny.clearSlotAsync(ACTIVE_DECK_CONTAINER_ID, slotId)
            }
          } catch (err) {
            console.warn(`[HOTF] Failed to clear active_deck slot ${slotId}:`, err)
          }
        }
        return
      }
      for (let i = 0; i < 4; i++) {
        const slotId = DECK_SLOT_IDS[i]!
        const entId = SKYCALL_ENTITY_BY_ID[deck[i]!]
        if (entId) {
          try {
            await sdk.simulation.assignItemToSlotAsync(ACTIVE_DECK_CONTAINER_ID, slotId, entId)
          } catch (err) {
            console.warn(`[HOTF] Failed to assign active_deck slot ${slotId}:`, err)
          }
        }
      }
    } catch {
      // Non-fatal in offline/local preview
    }
  }
  const next = deckSyncQueue.then(run, run)
  deckSyncQueue = next.catch(() => {})
  return next
}

async function readStore(key: string, preferDevice = false): Promise<string | null> {
  try {
    const sdk = await getSdk()
    if (!preferDevice && sdk.appStorage) {
      try {
        const v = await sdk.appStorage.getItem(key as never)
        if (v !== null) return v
      } catch {
        // Fall through to deviceCache when appStorage rejects
      }
    }
    if (sdk.deviceCache) {
      return await sdk.deviceCache.getItem(key)
    }
  } catch {
    // Fallback gracefully in restricted contexts
  }
  return null
}

let careerMutationQueue: Promise<unknown> = Promise.resolve()
function serializeCareerMutation<T>(fn: () => Promise<T>): Promise<T> {
  const next = careerMutationQueue.then(fn, fn)
  careerMutationQueue = next.catch(() => {})
  return next
}

async function writeStore(key: string, value: string, deviceOnly = false): Promise<void> {
  try {
    const sdk = await getSdk()
    if (!deviceOnly && sdk.appStorage) {
      await sdk.appStorage.setItem(key as never, value).catch(() => {})
    }
    if (sdk.deviceCache) {
      await sdk.deviceCache.setItem(key, value).catch(() => {})
    }
  } catch {
    // Non-fatal
  }
}

async function removeDeviceStore(key: string): Promise<void> {
  try {
    const sdk = await getSdk()
    if (sdk.deviceCache) await sdk.deviceCache.removeItem(key)
  } catch {
    // Non-fatal
  }
}

async function removeStore(key: string): Promise<void> {
  try {
    const sdk = await getSdk()
    if (sdk.appStorage) {
      await sdk.appStorage.removeItem(key as never).catch(() => {})
    }
    if (sdk.deviceCache) {
      await sdk.deviceCache.removeItem(key).catch(() => {})
    }
  } catch {
    // Non-fatal
  }
}

/**
 * Completely wipe all persisted preferences, career stats, saved checkpoints,
 * and tutorial completion flags so the player can experience the game from scratch
 * as a brand-new recruit.
 */
export async function resetAccountData(): Promise<void> {
  try {
    const sdk = await getSdk()
    if (sdk.simulation?.isEnabled?.()) {
      await sdk.simulation.resetStateAsync({ initializeRecipe: 'init_recruit_kit' }).catch(() => {})
    }
  } catch {
    // Non-fatal offline
  }
  await Promise.all([
    removeStore(PREFS_KEY),
    removeStore(TUTORIAL_KEY),
    removeStore('hotf_tutorial_seen_v1'),
    removeStore(CAREER_KEY),
    removeStore(CHECKPOINT_KEY),
  ])
}

export async function loadPlayerPrefs(): Promise<PlayerPrefs> {
  let chassis: HeroChassisId = DEFAULT_PREFS.chassis
  let passive: PassiveModId = DEFAULT_PREFS.passive
  let theme: PlanetThemeId = DEFAULT_PREFS.theme
  let friendlyFire: boolean = DEFAULT_PREFS.friendlyFire
  let lastSeed: number = DEFAULT_PREFS.lastSeed
  let customDeck: readonly StratagemId[] | null = null

  const raw = await readStore(PREFS_KEY)
  if (raw) {
    try {
      const parsed = JSON.parse(raw) as Partial<PlayerPrefs>
      if (parsed.chassis && parsed.chassis in CHASSIS_BY_ID) chassis = parsed.chassis
      if (parsed.passive && parsed.passive in PASSIVE_BY_ID) passive = parsed.passive
      if (parsed.theme && VALID_THEMES.includes(parsed.theme)) theme = parsed.theme
      if (typeof parsed.friendlyFire === 'boolean') friendlyFire = parsed.friendlyFire
      if (typeof parsed.lastSeed === 'number' && Number.isFinite(parsed.lastSeed) && parsed.lastSeed > 0) {
        lastSeed = normalizeSectorSeed(parsed.lastSeed, DEFAULT_PREFS.lastSeed)
      }
      if (Array.isArray(parsed.customDeck)) {
        const valid = parsed.customDeck.filter(
          (id): id is StratagemId => typeof id === 'string' && id in STRATAGEM_BY_ID && !STRATAGEM_BY_ID[id as StratagemId].mapBonusOnly,
        )
        const uniq = Array.from(new Set(valid)).slice(0, 4)
        if (uniq.length === 4) customDeck = uniq
      }
    } catch {
      // Fall through to defaults + server deck lookup
    }
  }

  // Always hydrate server-stamped active_deck slot container when real simulation backend is active (even on fresh device!)
  try {
    const sdk = await getSdk()
    if (canUseServerSimulation(sdk)) {
      const slots = await sdk.simulation.getSlotAssignmentsAsync(ACTIVE_DECK_CONTAINER_ID)
      const serverDeck = parseServerDeckSlots(slots)
      if (serverDeck) customDeck = serverDeck
    }
  } catch {
    // Fall back to local pref
  }
  return { chassis, passive, theme, friendlyFire, lastSeed, customDeck }
}

export function savePlayerPrefs(prefs: PlayerPrefs): void {
  void writeStore(PREFS_KEY, JSON.stringify({ ...prefs, lastSeed: normalizeSectorSeed(prefs.lastSeed) }))
}

export async function loadTutorialProgress(): Promise<TutorialProgress> {
  const raw = await readStore(TUTORIAL_KEY)
  if (raw) {
    try {
      const p = JSON.parse(raw) as Partial<TutorialProgress>
      return {
        seen: Boolean(p.seen),
        step: typeof p.step === 'number' && p.step >= 0 ? Math.floor(p.step) : 0,
      }
    } catch {
      // fall through
    }
  }
  // Backward compat with legacy v1 tutorial flag
  const legacy = await readStore('hotf_tutorial_seen_v1', true)
  if (legacy === '1') return { seen: true, step: 0 }
  return { seen: false, step: 0 }
}

export function saveTutorialProgress(progress: TutorialProgress): void {
  void writeStore(TUTORIAL_KEY, JSON.stringify(progress))
  if (progress.seen) {
    void writeStore('hotf_tutorial_seen_v1', '1', true)
  } else {
    void removeStore('hotf_tutorial_seen_v1')
  }
}

async function loadLocalCareerStats(): Promise<CareerStats> {
  const raw = await readStore(CAREER_KEY)
  if (!raw) return DEFAULT_CAREER
  try {
    const p = JSON.parse(raw) as Partial<CareerStats>
    const rawUnlocked = Array.isArray(p.unlockedSkycalls)
      ? p.unlockedSkycalls.filter((id): id is StratagemId => typeof id === 'string' && id in STRATAGEM_BY_ID)
      : []
    const unlockedSkycalls = Array.from(new Set<StratagemId>([...STARTER_SKYCALL_IDS, ...rawUnlocked]))
    const cruiserModules: Record<CruiserModuleId, number> = { ...DEFAULT_CRUISER_MODULES }
    if (p.cruiserModules && typeof p.cruiserModules === 'object') {
      for (const mod of CRUISER_MODULES) {
        const tier = p.cruiserModules[mod.id]
        if (typeof tier === 'number' && Number.isFinite(tier)) {
          cruiserModules[mod.id] = Math.max(0, Math.min(mod.maxTier, Math.floor(tier)))
        }
      }
    }
    return {
      missionsCompleted: typeof p.missionsCompleted === 'number' ? Math.max(0, Math.floor(p.missionsCompleted)) : 0,
      totalKills: typeof p.totalKills === 'number' ? Math.max(0, Math.floor(p.totalKills)) : 0,
      bestSecBySeed: p.bestSecBySeed && typeof p.bestSecBySeed === 'object' ? p.bestSecBySeed : {},
      marks: typeof p.marks === 'number' && Number.isFinite(p.marks) ? Math.max(0, Math.floor(p.marks)) : 0,
      shards: typeof p.shards === 'number' && Number.isFinite(p.shards) ? Math.max(0, Math.floor(p.shards)) : 0,
      unlockedSkycalls,
      cruiserModules,
      bootcampRewardClaimed: Boolean(p.bootcampRewardClaimed),
      campaignCleared:
        typeof p.campaignCleared === 'number' && Number.isFinite(p.campaignCleared)
          ? Math.max(0, Math.min(5, Math.floor(p.campaignCleared)))
          : 0,
    }
  } catch {
    return DEFAULT_CAREER
  }
}

export async function loadCareerStats(): Promise<CareerStats> {
  const local = await loadLocalCareerStats()
  const server = await readServerCareerStats(local.bestSecBySeed)
  return server ?? local
}

/**
 * Serialized server-to-cache career refresh used after co-op settlement or when opening
 * the Orbital Bridge so it never races with in-flight Armory/Cruiser purchases.
 */
export function refreshCareerStatsFromServer(): Promise<CareerStats> {
  return serializeCareerMutation(async () => {
    const local = await loadLocalCareerStats()
    const server = await readServerCareerStats(local.bestSecBySeed)
    if (server) {
      await writeStore(CAREER_KEY, JSON.stringify(server))
      return server
    }
    return local
  })
}

export interface MissionPayoutInput {
  readonly victory: boolean
  readonly primaryComplete: boolean
  readonly secondariesCompleted: number
  readonly bossesSlain: number
  readonly elapsedSec: number
}

/**
 * Pure deterministic contract payout calculator for mission debriefs.
 * Awards Bounty Marks (Skycall Armory) and Rift Shards (Orbital Cruiser upgrades).
 */
export function computeMissionPayout(input: MissionPayoutInput): MissionPayoutBreakdown {
  const lines: MissionPayoutLine[] = []
  let marks = 0
  let rawShards = 0

  if (input.victory) {
    lines.push({ label: 'Extraction Victory', marks: 120, shards: 2 })
    marks += 120
    rawShards += 2
  } else if (input.elapsedSec >= 45) {
    lines.push({ label: 'Field Combat Hazard Pay', marks: 35, shards: 0 })
    marks += 35
  }

  if (input.primaryComplete) {
    lines.push({ label: 'Primary Operation Complete', marks: 60, shards: 0 })
    marks += 60
  }

  if (input.secondariesCompleted > 0) {
    const m = input.secondariesCompleted * 35
    const s = input.secondariesCompleted
    lines.push({ label: `Secondary Ops (${input.secondariesCompleted})`, marks: m, shards: s })
    marks += m
    rawShards += s
  }

  if (input.bossesSlain > 0) {
    const m = input.bossesSlain * 50
    const s = input.bossesSlain * 2
    lines.push({ label: `Colossal Bounty (${input.bossesSlain})`, marks: m, shards: s })
    marks += m
    rawShards += s
  }

  if (input.victory && input.elapsedSec > 0 && input.elapsedSec <= 240) {
    lines.push({ label: 'Rapid Drop Bonus (< 4m)', marks: 40, shards: 0 })
    marks += 40
  }

  // On defeat, emergency pod salvage recovers 50% of earned Rift Shards (rounded down)
  const shardsEarned = input.victory ? rawShards : Math.floor(rawShards / 2)
  if (!input.victory && rawShards > 0 && shardsEarned < rawShards) {
    lines.push({ label: 'Emergency Pod Recovery (50% Shards)', marks: 0, shards: -(rawShards - shardsEarned) })
  }

  return {
    victory: input.victory,
    marksEarned: marks,
    shardsEarned,
    lines,
  }
}

export function recordMissionOutcome(
  victory: boolean,
  seed: number,
  elapsedSec: number,
  kills: number,
  extra?: {
    readonly primaryComplete?: boolean
    readonly secondariesCompleted?: number
    readonly bossesSlain?: number
    /** True when a live Syncplay room already settled `settle_mission_contract` server-side. */
    readonly settledByServerRoom?: boolean
  },
): Promise<{ readonly career: CareerStats; readonly payout: MissionPayoutBreakdown; readonly settlementPending?: boolean }> {
  return serializeCareerMutation(async () => {
    const prev = await loadCareerStats()
    const payout = computeMissionPayout({
      victory,
      primaryComplete: extra?.primaryComplete ?? victory,
      secondariesCompleted: extra?.secondariesCompleted ?? 0,
      bossesSlain: extra?.bossesSlain ?? 0,
      elapsedSec,
    })
    const nextBest = { ...prev.bestSecBySeed }
    if (victory) {
      const k = String(seed)
      const cur = nextBest[k]
      if (cur === undefined || elapsedSec < cur) nextBest[k] = elapsedSec
    }
    if (extra?.settledByServerRoom) {
      // Poll briefly for server settlement quorum/soloPolicy to commit into Simulation state.
      // Trust the authoritative server snapshot verbatim once reachable (never fabricate phantom local payouts if voided).
      let refreshed: CareerStats | null = null
      let progressed = false
      for (let attempt = 0; attempt < 6; attempt++) {
        if (attempt > 0) await new Promise((r) => setTimeout(r, 300))
        refreshed = await readServerCareerStats(nextBest)
        if (!refreshed) break
        progressed =
          refreshed.marks > prev.marks ||
          refreshed.shards > prev.shards ||
          refreshed.totalKills > prev.totalKills ||
          refreshed.missionsCompleted > prev.missionsCompleted ||
          (payout.marksEarned === 0 && payout.shardsEarned === 0 && kills === 0 && !victory)
        if (progressed) break
      }
      if (refreshed) {
        const resolvedCareer: CareerStats = { ...refreshed, bestSecBySeed: nextBest }
        await writeStore(CAREER_KEY, JSON.stringify(resolvedCareer))
        return { career: resolvedCareer, payout, settlementPending: !progressed }
      }
      // On hosted RUN where server simulation is authoritative, never fabricate a phantom local payout
      // if the initial server state read transiently failed; return pending so background polling refreshes it!
      if (await isServerSimulationActive()) {
        const preserved: CareerStats = { ...prev, bestSecBySeed: nextBest }
        await writeStore(CAREER_KEY, JSON.stringify(preserved))
        return { career: preserved, payout, settlementPending: true }
      }
    }
    const next: CareerStats = {
      ...prev,
      missionsCompleted: prev.missionsCompleted + (victory ? 1 : 0),
      totalKills: prev.totalKills + kills,
      bestSecBySeed: nextBest,
      marks: prev.marks + payout.marksEarned,
      shards: prev.shards + payout.shardsEarned,
    }
    await writeStore(CAREER_KEY, JSON.stringify(next))
    return { career: next, payout, settlementPending: false }
  })
}

/** One-time first-clear grant for Operation Firstfall campaign missions (M1..M5). */
export function claimCampaignMissionReward(
  missionId: CampaignActiveMissionId,
): Promise<{ readonly career: CareerStats; readonly marksGranted: number; readonly shardsGranted: number }> {
  return serializeCareerMutation(async () => {
    const prev = await loadCareerStats()
    const def = CAMPAIGN_MISSIONS[missionId]
    if (prev.campaignCleared >= missionId) {
      return { career: prev, marksGranted: 0, shardsGranted: 0 }
    }
    try {
      const sdk = await getSdk()
      if (canUseServerSimulation(sdk)) {
        const res = await sdk.simulation.executeRecipeAsync(`claim_campaign_m${missionId}`)
        const refreshed = await readServerCareerStats(prev.bestSecBySeed)
        if (refreshed) {
          const merged: CareerStats = {
            ...refreshed,
            campaignCleared: Math.max(refreshed.campaignCleared, missionId),
          }
          await writeStore(CAREER_KEY, JSON.stringify(merged))
          return {
            career: merged,
            marksGranted: res.success ? def.firstClearMarks : 0,
            shardsGranted: res.success ? def.firstClearShards : 0,
          }
        }
      }
    } catch {
      // Fall back gracefully when offline
    }
    const next: CareerStats = {
      ...prev,
      marks: prev.marks + def.firstClearMarks,
      shards: prev.shards + def.firstClearShards,
      campaignCleared: Math.max(prev.campaignCleared, missionId),
    }
    await writeStore(CAREER_KEY, JSON.stringify(next))
    return {
      career: next,
      marksGranted: def.firstClearMarks,
      shardsGranted: def.firstClearShards,
    }
  })
}

/** One-time +100 Bounty Marks commissioning grant upon completing Boot Camp. */
export function claimBootcampGraduationBonus(): Promise<{ readonly career: CareerStats; readonly granted: number }> {
  return serializeCareerMutation(async () => {
    const prev = await loadCareerStats()
    if (prev.bootcampRewardClaimed) return { career: prev, granted: 0 }
    try {
      const sdk = await getSdk()
      if (canUseServerSimulation(sdk)) {
        const res = await sdk.simulation.executeRecipeAsync('claim_bootcamp_bonus')
        const refreshed = await readServerCareerStats(prev.bestSecBySeed)
        if (refreshed) {
          await writeStore(CAREER_KEY, JSON.stringify(refreshed))
          return { career: refreshed, granted: res.success ? BOOTCAMP_GRADUATION_MARKS : 0 }
        }
      }
    } catch {
      // Fall back gracefully when offline
    }
    const next: CareerStats = {
      ...prev,
      marks: prev.marks + BOOTCAMP_GRADUATION_MARKS,
      bootcampRewardClaimed: true,
    }
    await writeStore(CAREER_KEY, JSON.stringify(next))
    return { career: next, granted: BOOTCAMP_GRADUATION_MARKS }
  })
}

/** Permanently unlock a Skycall using Bounty Marks (server-authoritative recipe when online). */
export function purchaseSkycallUnlock(
  id: StratagemId,
): Promise<{ readonly ok: boolean; readonly career: CareerStats; readonly cost: number }> {
  return serializeCareerMutation(async () => {
    const prev = await loadCareerStats()
    const cost = SKYCALL_UNLOCK_COST[id] ?? 0
    if (prev.unlockedSkycalls.includes(id)) return { ok: true, career: prev, cost: 0 }
    if (prev.marks < cost) return { ok: false, career: prev, cost }
    const recipeId = SKYCALL_UNLOCK_RECIPE_BY_ID[id]
    if (recipeId) {
      try {
        const sdk = await getSdk()
        if (canUseServerSimulation(sdk)) {
          const res = await sdk.simulation.executeRecipeAsync(recipeId)
          const refreshed = await readServerCareerStats(prev.bestSecBySeed)
          const finalCareer = refreshed ?? prev
          if (refreshed) await writeStore(CAREER_KEY, JSON.stringify(finalCareer))
          return { ok: Boolean(res.success), career: finalCareer, cost: res.success ? cost : 0 }
        }
      } catch {
        return { ok: false, career: prev, cost }
      }
    }
    const next: CareerStats = {
      ...prev,
      marks: prev.marks - cost,
      unlockedSkycalls: [...prev.unlockedSkycalls, id],
    }
    await writeStore(CAREER_KEY, JSON.stringify(next))
    return { ok: true, career: next, cost }
  })
}

/** Permanently upgrade an Orbital Cruiser Module tier using Rift Shards (server-authoritative recipe when online). */
export function purchaseCruiserModule(
  id: CruiserModuleId,
): Promise<{ readonly ok: boolean; readonly career: CareerStats; readonly tier: number; readonly cost: number }> {
  return serializeCareerMutation(async () => {
    const prev = await loadCareerStats()
    const def = CRUISER_MODULE_BY_ID[id]
    const curTier = prev.cruiserModules[id] ?? 0
    if (!def || curTier >= def.maxTier) return { ok: false, career: prev, tier: curTier, cost: 0 }
    const cost = def.costs[curTier] ?? 999
    if (prev.shards < cost) return { ok: false, career: prev, tier: curTier, cost }
    const recipeId = CRUISER_UPGRADE_RECIPE_BY_ID[id]
    try {
      const sdk = await getSdk()
      if (canUseServerSimulation(sdk)) {
        const res = await sdk.simulation.executeRecipeAsync(recipeId)
        const refreshed = await readServerCareerStats(prev.bestSecBySeed)
        const finalCareer = refreshed ?? prev
        if (refreshed) await writeStore(CAREER_KEY, JSON.stringify(finalCareer))
        return {
          ok: Boolean(res.success),
          career: finalCareer,
          tier: finalCareer.cruiserModules[id] ?? curTier,
          cost: res.success ? cost : 0,
        }
      }
    } catch {
      return { ok: false, career: prev, tier: curTier, cost }
    }
    const nextTier = curTier + 1
    const next: CareerStats = {
      ...prev,
      shards: prev.shards - cost,
      cruiserModules: {
        ...prev.cruiserModules,
        [id]: nextTier,
      },
    }
    await writeStore(CAREER_KEY, JSON.stringify(next))
    return { ok: true, career: next, tier: nextTier, cost }
  })
}

function bytesToB64(bytes: Uint8Array): string {
  let bin = ''
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]!)
  return btoa(bin)
}

function b64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64)
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out
}

export function saveRunCheckpoint(
  state: HeroesFallState,
  chassis: HeroChassisId,
  passive: PassiveModId,
  squadCode: string | null,
): void {
  if (state.phase !== 'active' && state.phase !== 'extracting') return
  if (state.tutorialMode || state.frame < 45) return
  try {
    const bytes = serializeGameState(state)
    const payload: SavedCheckpoint = {
      seed: state.seed,
      theme: state.theme,
      chassis,
      passive,
      frame: state.frame,
      harvested: state.totalHarvested,
      quota: state.resourceQuota,
      squadCode,
      stateB64: bytesToB64(bytes),
    }
    void writeStore(CHECKPOINT_KEY, JSON.stringify(payload), true)
  } catch {
    // Non-fatal
  }
}

export async function loadRunCheckpoint(): Promise<{ readonly meta: SavedCheckpoint; readonly state: HeroesFallState } | null> {
  const raw = await readStore(CHECKPOINT_KEY, true)
  if (!raw) return null
  try {
    const meta = JSON.parse(raw) as SavedCheckpoint
    if (!meta.stateB64 || !VALID_THEMES.includes(meta.theme)) return null
    const state = hydrateGameState(b64ToBytes(meta.stateB64))
    if (state.phase !== 'active' && state.phase !== 'extracting') return null
    return { meta, state }
  } catch {
    return null
  }
}

export function clearRunCheckpoint(): void {
  void removeDeviceStore(CHECKPOINT_KEY)
}

/** Format a human-friendly Squad Drop Code encoding seed, biome, and FF flag: e.g. FALL-17-FR-FF */
export function formatSquadCode(seed: number, theme: PlanetThemeId, friendlyFire: boolean): string {
  const cleanSeed = Math.max(1, Math.floor(seed))
  const tCode = THEME_TO_CODE[theme]
  return `FALL-${cleanSeed}-${tCode}${friendlyFire ? '' : '-SAFE'}`
}

/** Parse either a Squad Drop Code (`FALL-42-TN` / `FALL-42-TN-SAFE`) or bare seed number (`42`). */
export function parseSquadCode(raw: string): SquadInviteParams | null {
  const s = raw.trim().toUpperCase()
  if (!s) return null
  const m = s.match(/^(?:FALL-)?(\d+)(?:-([A-Z]{2}))?(?:-(SAFE|FF))?$/)
  if (!m) return null
  const seed = Math.max(1, Math.min(999999, Number(m[1])))
  const theme: PlanetThemeId = (m[2] && CODE_TO_THEME[m[2]]) || 'temperate'
  const friendlyFire = m[3] !== 'SAFE'
  return {
    squadCode: formatSquadCode(seed, theme, friendlyFire),
    seed,
    theme,
    friendlyFire,
  }
}

let cachedLaunchInvitePromise: Promise<SquadInviteParams | null> | null = null

/** Read launch invite params from RUN SDK launchContext or URL search params, then clean the URL bar. */
export function consumeLaunchInvite(): Promise<SquadInviteParams | null> {
  if (!cachedLaunchInvitePromise) {
    cachedLaunchInvitePromise = consumeLaunchInviteOnce()
  }
  return cachedLaunchInvitePromise
}

async function consumeLaunchInviteOnce(): Promise<SquadInviteParams | null> {
  let rawSquad: string | null = null
  let rawSeed: string | null = null
  let rawTheme: string | null = null
  let rawFf: string | null = null

  try {
    const sdk = await getSdk()
    const lc = (sdk as unknown as { launchContext?: { shareParams?: Record<string, string>; params?: Record<string, string> } }).launchContext
    const sp = lc?.shareParams ?? lc?.params
    if (sp) {
      rawSquad = sp.squad ?? null
      rawSeed = sp.seed ?? null
      rawTheme = sp.theme ?? null
      rawFf = sp.ff ?? null
    }
  } catch {
    // Ignore SDK launchContext errors
  }

  if (typeof window !== 'undefined' && window.location.search) {
    const qs = new URLSearchParams(window.location.search)
    rawSquad = rawSquad ?? qs.get('squad')
    rawSeed = rawSeed ?? qs.get('seed')
    rawTheme = rawTheme ?? qs.get('theme')
    rawFf = rawFf ?? qs.get('ff')

    if (qs.has('squad') || qs.has('seed') || qs.has('theme') || qs.has('ff')) {
      qs.delete('squad')
      qs.delete('seed')
      qs.delete('theme')
      qs.delete('ff')
      const nextSearch = qs.toString()
      const nextUrl = `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ''}${window.location.hash}`
      try {
        window.history.replaceState(null, '', nextUrl)
      } catch {
        // Sandboxed iframe may disallow replaceState
      }
    }
  }

  if (!rawSquad && !rawSeed && !rawTheme && !rawFf) return null

  const fromCode = rawSquad ? parseSquadCode(rawSquad) : null
  const seed = rawSeed ? normalizeSectorSeed(rawSeed, fromCode?.seed ?? 17) : (fromCode?.seed ?? 17)
  const theme: PlanetThemeId =
    rawTheme && VALID_THEMES.includes(rawTheme as PlanetThemeId)
      ? (rawTheme as PlanetThemeId)
      : (fromCode?.theme ?? 'temperate')
  const friendlyFire =
    rawFf === '0' || rawFf === 'false'
      ? false
      : rawFf === '1' || rawFf === 'true'
        ? true
        : (fromCode?.friendlyFire ?? true)

  const cleanRawSquad = rawSquad ? rawSquad.trim().toUpperCase() : null
  const isLiveRoomCode = Boolean(cleanRawSquad && /^[A-Z0-9]{6}$/.test(cleanRawSquad))

  return {
    squadCode: isLiveRoomCode ? cleanRawSquad! : formatSquadCode(seed, theme, friendlyFire),
    seed,
    theme,
    friendlyFire,
  }
}

export function buildSquadInviteUrl(params: SquadInviteParams): string {
  const qs = new URLSearchParams({
    squad: params.squadCode,
    seed: String(params.seed),
    theme: params.theme,
    ff: params.friendlyFire ? '1' : '0',
  })
  if (typeof window !== 'undefined' && window.location.origin && window.location.origin !== 'null') {
    return `${window.location.origin}${window.location.pathname}?${qs.toString()}`
  }
  return `?${qs.toString()}`
}

/** Share a Squad Drop invite link via RUN native share sheet when available, with clipboard fallback. */
export async function shareSquadInvite(
  params: SquadInviteParams,
): Promise<{ readonly url: string; readonly method: 'sdk' | 'clipboard' | 'code'; readonly code: string }> {
  const fallbackUrl = buildSquadInviteUrl(params)
  try {
    const sdk = await getSdk()
    if (sdk.social?.shareLinkAsync && !sdk.isMock()) {
      await sdk.social.shareLinkAsync({
        shareParams: {
          squad: params.squadCode,
          seed: String(params.seed),
          theme: params.theme,
          ff: params.friendlyFire ? '1' : '0',
        },
        slug: `squad-${params.seed}`,
        metadata: {
          title: `Drop into Sector #${params.seed} — Heroes of the Fall`,
          description: `Join my Co-Op Squad (${params.squadCode}) for an orbital strike drop!`,
        },
      })
      return { url: fallbackUrl, method: 'sdk', code: params.squadCode }
    }
  } catch {
    // Fall back to clipboard copy
  }

  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(fallbackUrl)
      return { url: fallbackUrl, method: 'clipboard', code: params.squadCode }
    }
  } catch {
    // Fall back to displaying code
  }

  return { url: fallbackUrl, method: 'code', code: params.squadCode }
}
