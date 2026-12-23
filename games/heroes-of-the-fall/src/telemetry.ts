/**
 * Funnel & Drop-off Telemetry for Heroes of the Fall.
 *
 * Uses `@series-inc/rundot-game-sdk/api` (`sdk.analytics.trackFunnelStep` and
 * `sdk.analytics.recordCustomEvent`) so product/design dashboards can pinpoint
 * exactly which Boot Camp tutorial drill, POI terminal, or mission phase loses players.
 *
 * All calls are fire-and-forget, deduplicated per session/attempt, and safely no-op
 * in Node/Vitest or offline environments.
 */

type SdkApi = typeof import('@series-inc/rundot-game-sdk/api').default

export const FTUE_FUNNEL_NAME = 'ftue_bootcamp'
export const FTUE_FUNNEL_ORDER = 1

export const MISSION_FUNNEL_NAME = 'mission_loop'
export const MISSION_FUNNEL_ORDER = 2

export const FTUE_STEPS = {
  BOOT_LOADED: { num: 1, name: 'boot_loaded' },
  TUTORIAL_STARTED: { num: 2, name: 'tutorial_started' },
  STEP1_MOVED: { num: 3, name: 'tutorial_step1_moved' },
  STEP2_STRIKE_CAST: { num: 4, name: 'tutorial_step2_strike_cast' },
  STEP3_SUPPORT_OR_REARM: { num: 5, name: 'tutorial_step3_support_or_rearm' },
  STEP4_REACHED_REFINERY: { num: 6, name: 'tutorial_step4_reached_refinery' },
  STEP4_TERMINAL_OPENED: { num: 7, name: 'tutorial_step4_terminal_opened' },
  STEP4_TERMINAL_SOLVED: { num: 8, name: 'tutorial_step4_terminal_solved' },
  TUTORIAL_GRADUATED: { num: 9, name: 'tutorial_graduated' },
  LIVE_SECTOR_DEPLOYED: { num: 10, name: 'live_sector_deployed' },
} as const

export const MISSION_STEPS = {
  MISSION_STARTED: { num: 1, name: 'mission_started' },
  FIRST_STRATAGEM_CAST: { num: 2, name: 'first_stratagem_cast' },
  FIRST_TERMINAL_SOLVED: { num: 3, name: 'first_terminal_solved' },
  FIRST_BOSS_ENGAGED: { num: 4, name: 'first_boss_engaged' },
  EXTRACTION_UNLOCKED: { num: 5, name: 'extraction_unlocked' },
  EXTRACTION_CALIBRATED: { num: 6, name: 'extraction_calibrated' },
  MISSION_COMPLETED: { num: 7, name: 'mission_completed' },
} as const

export type InputModeTag = 'touch' | 'desktop'

export function detectInputMode(): InputModeTag {
  if (typeof window === 'undefined') return 'desktop'
  const coarse = typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches
  return coarse || (navigator.maxTouchPoints ?? 0) > 0 ? 'touch' : 'desktop'
}

let sdkPromise: Promise<SdkApi> | null = null
const firedFunnelKeys = new Set<string>()

function getSdk(): Promise<SdkApi> | null {
  if (typeof window === 'undefined') return null
  if (!sdkPromise) {
    sdkPromise = import('@series-inc/rundot-game-sdk/api').then((m) => m.default)
  }
  return sdkPromise
}

/** Reset deduplication keys (called on explicit Account Reset / Replay Boot Camp or new live mission). */
export function resetFunnelTracking(funnelName?: string): void {
  if (!funnelName) {
    firedFunnelKeys.clear()
    return
  }
  const prefix = `${funnelName}:`
  for (const k of [...firedFunnelKeys]) {
    if (k.startsWith(prefix)) firedFunnelKeys.delete(k)
  }
}

/** Emit a deduplicated funnel step through RUN SDK `analytics.trackFunnelStep` + matching detail event. */
export function trackFunnelStepOnce(
  funnelName: string,
  funnelOrder: number,
  step: { readonly num: number; readonly name: string },
  extra?: Record<string, string | number | boolean>,
): void {
  const dedupeKey = `${funnelName}:${step.num}:${step.name}`
  if (firedFunnelKeys.has(dedupeKey)) return
  firedFunnelKeys.add(dedupeKey)

  const p = getSdk()
  if (!p) return
  void p
    .then(async (sdk) => {
      if (sdk.analytics?.trackFunnelStep) {
        await sdk.analytics.trackFunnelStep(step.num, step.name, funnelName, funnelOrder)
      }
      if (sdk.analytics?.recordCustomEvent) {
        await sdk.analytics.recordCustomEvent(`funnel_${step.name}`, {
          funnel_name: funnelName,
          step_number: step.num,
          input_mode: detectInputMode(),
          ...extra,
        })
      }
    })
    .catch(() => {})
}

/** Emit a diagnostic custom analytics event (skips, stalls, terminal faults, control methods, mission outcomes). */
export function recordGameEvent(
  eventName: string,
  payload: Record<string, string | number | boolean | null | undefined> = {},
): void {
  const p = getSdk()
  if (!p) return
  const cleanPayload: Record<string, string | number | boolean> = {
    input_mode: detectInputMode(),
  }
  for (const [k, v] of Object.entries(payload)) {
    if (v !== undefined && v !== null) cleanPayload[k] = v
  }
  void p
    .then(async (sdk) => {
      if (sdk.analytics?.recordCustomEvent) {
        await sdk.analytics.recordCustomEvent(eventName, cleanPayload)
      }
    })
    .catch(() => {})
}

export function trackFtueStep(
  step: (typeof FTUE_STEPS)[keyof typeof FTUE_STEPS],
  extra?: Record<string, string | number | boolean>,
): void {
  trackFunnelStepOnce(FTUE_FUNNEL_NAME, FTUE_FUNNEL_ORDER, step, extra)
}

export function trackMissionStep(
  step: (typeof MISSION_STEPS)[keyof typeof MISSION_STEPS],
  extra?: Record<string, string | number | boolean>,
): void {
  trackFunnelStepOnce(MISSION_FUNNEL_NAME, MISSION_FUNNEL_ORDER, step, extra)
}
