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
  readonly title: string
  readonly icon: ReactNode
  readonly tone: 'cyan' | 'lime' | 'red' | 'violet'
  /** Full briefing text (desktop). */
  readonly body: ReactNode
  /** Compact briefing text (mobile portrait). */
  readonly brief: ReactNode
  /** Live objective line that tells the player which action advances the step. */
  readonly task: string
}

const STEPS: readonly TutorialStep[] = [
  {
    title: 'March Your Hero',
    icon: <HudIcon name="hero" size={18} />,
    tone: 'cyan',
    body: (
      <>
        Tap or click the battlefield to move your <b>Hero Commander</b>. Your drop-squad auto-escorts and fights.
      </>
    ),
    brief: (
      <>
        Tap the battlefield to move your <b>Hero</b>. The squad escorts and fights.
      </>
    ),
    task: 'Tap the map to march',
  },
  {
    title: 'Pierce the Fog of War',
    icon: <StratagemIcon id="recon-flare" size={18} />,
    tone: 'lime',
    body: (
      <>
        Drag or tap your <b>Recon Flare</b> card (or any card) onto the map. It reveals dark territory and marks
        Hollow Choir targets for <b>+25% dmg</b>.
      </>
    ),
    brief: (
      <>
        Drag a card (try <b>Recon Flare</b>) onto the map to reveal the fog and mark targets.
      </>
    ),
    task: 'Play any Stratagem card',
  },
  {
    title: 'Orbital Fire & Friendly Fire',
    icon: <HudIcon name="hazard" size={18} />,
    tone: 'red',
    body: (
      <>
        Cards cost <b>Orbital Charge</b> (0-10) and take seconds to land. <b>Red hazard rings</b> (500kg Nova,
        Cluster, Tesla) can hit allies. Keep Heroes clear.
      </>
    ),
    brief: (
      <>
        Cards cost <b>Charge</b> and land after a delay. <b>Red hazard</b> cards hit allies too.
      </>
    ),
    task: 'Read, then press Next',
  },
  {
    title: 'Purge 3 Rift Monoliths & Extract',
    icon: <HudIcon name="monolith-eye" size={18} />,
    tone: 'violet',
    body: (
      <>
        Follow purple seismograph pulses in the Fog. Destroy all 3 <b>Hollow Choir Monoliths</b> (finish Risen husks
        before they reanimate), then hold the golden <b>Extraction Pad</b> for 45s.
      </>
    ),
    brief: (
      <>
        Destroy 3 <b>Monoliths</b>, then hold the gold <b>Extraction Pad</b> for 45s.
      </>
    ),
    task: 'Begin the mission',
  },
]

interface TutorialOverlayProps {
  readonly step: number
  readonly onNext: () => void
  readonly onBack: () => void
  readonly onSkip: () => void
}

/**
 * Floating tactical briefing card. The card surface has pointer-events: none, so taps on it
 * fall through to the battlefield. Only its buttons capture input.
 */
export function TutorialOverlay({ step, onNext, onBack, onSkip }: TutorialOverlayProps) {
  const idx = Math.max(0, Math.min(TUTORIAL_STEP_COUNT - 1, step))
  const cur = STEPS[idx]!
  const last = idx === TUTORIAL_STEP_COUNT - 1

  return (
    <section className={`tutorial-card tone-${cur.tone}`} aria-live="polite" aria-label="Tactical briefing">
      <span className="bracket tl" />
      <span className="bracket tr" />
      <span className="bracket bl" />
      <span className="bracket br" />

      <header className="tut-head">
        <span className="tut-icon">{cur.icon}</span>
        <div className="tut-heading">
          <span className="tut-kicker">
            BRIEFING <span className="tut-count">{idx + 1}/{TUTORIAL_STEP_COUNT}</span>
          </span>
          <h3 className="tut-title">{cur.title}</h3>
        </div>
        <button type="button" className="tut-skip" onClick={onSkip} aria-label="Skip guide" title="Skip guide">
          <HudIcon name="close" size={12} />
        </button>
      </header>

      <p className="tut-body tut-body-full">{cur.body}</p>
      <p className="tut-body tut-body-brief">{cur.brief}</p>

      <footer className="tut-foot">
        <div className="tut-progress" aria-hidden="true">
          {STEPS.map((s, i) => (
            <span key={s.title} className={`tut-pip ${i < idx ? 'done' : i === idx ? 'current' : ''}`}>
              {i < idx ? <HudIcon name="check" size={8} /> : null}
            </span>
          ))}
        </div>
        <span className="tut-task">
          <HudIcon name="arrow-right" size={10} />
          {cur.task}
        </span>
        <div className="tut-actions">
          {idx > 0 && (
            <button type="button" className="tut-btn ghost" onClick={onBack}>
              Back
            </button>
          )}
          <button type="button" className="tut-btn primary" onClick={onNext}>
            {last ? 'Deploy' : 'Next'}
            <HudIcon name={last ? 'check' : 'arrow-right'} size={10} />
          </button>
        </div>
      </footer>
    </section>
  )
}
