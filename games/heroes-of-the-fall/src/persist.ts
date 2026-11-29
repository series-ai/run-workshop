import type { PlanetThemeId } from './catalog'
import { hydrateGameState, serializeGameState } from './sim/runtime'
import type { HeroesFallState } from './sim/step'
import { CHASSIS_BY_ID, PASSIVE_BY_ID, type HeroChassisId, type PassiveModId } from './sim/stratagems'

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
}

export interface TutorialProgress {
  readonly seen: boolean
  readonly step: number
}

export interface CareerStats {
  readonly missionsCompleted: number
  readonly totalKills: number
  readonly bestSecBySeed: Readonly<Record<string, number>>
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
}

export const DEFAULT_CAREER: CareerStats = {
  missionsCompleted: 0,
  totalKills: 0,
  bestSecBySeed: {},
}

type SdkApi = typeof import('@series-inc/rundot-game-sdk/api').default
let sdkPromise: Promise<SdkApi> | null = null

function getSdk(): Promise<SdkApi> {
  if (!sdkPromise) {
    sdkPromise = import('@series-inc/rundot-game-sdk/api').then((m) => m.default)
  }
  return sdkPromise
}

async function readStore(key: string, preferDevice = false): Promise<string | null> {
  try {
    const sdk = await getSdk()
    if (!preferDevice && sdk.appStorage) {
      const v = await sdk.appStorage.getItem(key as never)
      if (v !== null) return v
    }
    if (sdk.deviceCache) {
      return await sdk.deviceCache.getItem(key)
    }
  } catch {
    // Fallback gracefully in restricted contexts
  }
  return null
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
  await Promise.all([
    removeStore(PREFS_KEY),
    removeStore(TUTORIAL_KEY),
    removeStore('hotf_tutorial_seen_v1'),
    removeStore(CAREER_KEY),
    removeStore(CHECKPOINT_KEY),
  ])
}

export async function loadPlayerPrefs(): Promise<PlayerPrefs> {
  const raw = await readStore(PREFS_KEY)
  if (!raw) return DEFAULT_PREFS
  try {
    const parsed = JSON.parse(raw) as Partial<PlayerPrefs>
    const chassis = parsed.chassis && parsed.chassis in CHASSIS_BY_ID ? parsed.chassis : DEFAULT_PREFS.chassis
    const passive = parsed.passive && parsed.passive in PASSIVE_BY_ID ? parsed.passive : DEFAULT_PREFS.passive
    const theme = parsed.theme && VALID_THEMES.includes(parsed.theme) ? parsed.theme : DEFAULT_PREFS.theme
    const friendlyFire = typeof parsed.friendlyFire === 'boolean' ? parsed.friendlyFire : DEFAULT_PREFS.friendlyFire
    const lastSeed = typeof parsed.lastSeed === 'number' && Number.isFinite(parsed.lastSeed) && parsed.lastSeed > 0 ? Math.floor(parsed.lastSeed) : DEFAULT_PREFS.lastSeed
    return { chassis, passive, theme, friendlyFire, lastSeed }
  } catch {
    return DEFAULT_PREFS
  }
}

export function savePlayerPrefs(prefs: PlayerPrefs): void {
  void writeStore(PREFS_KEY, JSON.stringify(prefs))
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

export async function loadCareerStats(): Promise<CareerStats> {
  const raw = await readStore(CAREER_KEY)
  if (!raw) return DEFAULT_CAREER
  try {
    const p = JSON.parse(raw) as Partial<CareerStats>
    return {
      missionsCompleted: typeof p.missionsCompleted === 'number' ? p.missionsCompleted : 0,
      totalKills: typeof p.totalKills === 'number' ? p.totalKills : 0,
      bestSecBySeed: p.bestSecBySeed && typeof p.bestSecBySeed === 'object' ? p.bestSecBySeed : {},
    }
  } catch {
    return DEFAULT_CAREER
  }
}

export async function recordMissionOutcome(
  victory: boolean,
  seed: number,
  elapsedSec: number,
  kills: number,
): Promise<CareerStats> {
  const prev = await loadCareerStats()
  const nextBest = { ...prev.bestSecBySeed }
  if (victory) {
    const k = String(seed)
    const cur = nextBest[k]
    if (cur === undefined || elapsedSec < cur) nextBest[k] = elapsedSec
  }
  const next: CareerStats = {
    missionsCompleted: prev.missionsCompleted + (victory ? 1 : 0),
    totalKills: prev.totalKills + kills,
    bestSecBySeed: nextBest,
  }
  void writeStore(CAREER_KEY, JSON.stringify(next))
  return next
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
  const seed = rawSeed && /^\d+$/.test(rawSeed) ? Math.max(1, Number(rawSeed)) : (fromCode?.seed ?? 17)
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

  return {
    squadCode: formatSquadCode(seed, theme, friendlyFire),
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
