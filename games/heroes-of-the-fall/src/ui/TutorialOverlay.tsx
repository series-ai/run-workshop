import type { ReactNode } from 'react'
import { HudIcon, StratagemIcon } from './Icons'

export const TUTORIAL_STORAGE_KEY = 'hotf_tutorial_seen_v1'
export const TUTORIAL_STEP_COUNT = 4

type DeviceCache = { getItem(key: string): Promise<string | null>; setItem(key: string, value: string): Promise<void> }

let cachePromise: Promise<DeviceCache> | null = null

/**
 * The RUN sandbox blocks direct browser storage. Persist the flag through the SDK device cache,
 * which is the recommended store for device-local data that the game can lose.
 */
function deviceCache(): Promise<DeviceCache> {
  if (!cachePromise) {
    cachePromise = import('@series-inc/rundot-game-sdk/api').then(({ default: api }) => api.deviceCache)
  }
  return cachePromise
}

/** Resolves true when the player has already seen or dismissed the guide. */
export async function hasSeenTutorial(): Promise<boolean> {
  try {
    const cache = await deviceCache()
    return (await cache.getItem(TUTORIAL_STORAGE_KEY)) === '1'
  } catch {
    return false
  }
}

export function markTutorialSeen(): void {
  deviceCache()
    .then((cache) => cache.setItem(TUTORIAL_STORAGE_KEY, '1'))
    .catch(() => {
      // Storage can be blocked in private or embedded contexts. The guide still works for this session.
    })
}

interface TutorialStep {
  readonly key: string
  readonly icon: ReactNode
  readonly tone: 'cyan' | 'lime' | 'red' | 'violet'
  /** One short sentence. The step names the action that advances it. */
  readonly text: ReactNode
}

const STEPS: readonly TutorialStep[] = [
  {
    key: 'march',
    icon: <HudIcon name="hero" size={14} />,
    tone: 'cyan',
    text: (
      <>
        <b>Tap the map</b> to march your Hero &amp; guard your Harvesters.
      </>
    ),
  },
  {
    key: 'card',
    icon: <StratagemIcon id="cluster-airburst" size={14} />,
    tone: 'lime',
    text: (
      <>
        <b>Drag a Stratagem</b> inside your Hero&apos;s summon ring (no mana — cooldowns, uses &amp; Rearm!).
      </>
    ),
  },
  {
    key: 'seaf',
    icon: <HudIcon name="seaf" size={14} />,
    tone: 'violet',
    text: (
      <>
        Stand near the <b>SEAF Site</b> to unlock a 5th Barrage, or the <b>Refinery</b> to buy upgrades.
      </>
    ),
  },
  {
    key: 'goal',
    icon: <HudIcon name="crystal" size={14} />,
    tone: 'red',
    text: (
      <>
        Gather <b>300 Resources</b> (or purge 3 Monoliths), then hold the gold Extraction pad.
      </>
    ),
  },
]

interface TutorialOverlayProps {
  readonly step: number
  readonly onNext: () => void
  readonly onBack: () => void
  readonly onSkip: () => void
}

/**
 * Compact floating briefing toast. The surface has pointer-events: none, so taps on it
 * fall through to the battlefield. Only its buttons capture input.
 */
export function TutorialOverlay({ step, onNext, onBack, onSkip }: TutorialOverlayProps) {
  const idx = Math.max(0, Math.min(TUTORIAL_STEP_COUNT - 1, step))
  const cur = STEPS[idx]!
  const last = idx === TUTORIAL_STEP_COUNT - 1

  return (
    <section
      className={`tutorial-card tone-${cur.tone}`}
      aria-live="polite"
      aria-label={`Briefing ${idx + 1} of ${TUTORIAL_STEP_COUNT}`}
    >
      <div className="tut-row">
        <span className="tut-icon">{cur.icon}</span>
        <p className="tut-text">{cur.text}</p>
        <button type="button" className="tut-skip" onClick={onSkip} aria-label="Skip guide" title="Skip guide">
          <HudIcon name="close" size={11} />
        </button>
      </div>
      <div className="tut-foot">
        <div className="tut-progress" aria-hidden="true">
          {STEPS.map((s, i) => (
            <span key={s.key} className={`tut-dot ${i < idx ? 'done' : i === idx ? 'current' : ''}`} />
          ))}
        </div>
        <div className="tut-actions">
          {idx > 0 && (
            <button type="button" className="tut-btn ghost" onClick={onBack}>
              Back
            </button>
          )}
          <button type="button" className="tut-btn primary" onClick={onNext}>
            {last ? 'Deploy' : 'Next'}
            <HudIcon name={last ? 'check' : 'arrow-right'} size={9} />
          </button>
        </div>
      </div>
    </section>
  )
}
