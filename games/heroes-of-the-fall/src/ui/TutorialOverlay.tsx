import type { ReactNode } from 'react'
import { HudIcon, StratagemIcon } from './Icons'

export const TUTORIAL_STEP_COUNT = 4

interface TutorialStep {
  readonly key: string
  readonly badge: string
  readonly icon: ReactNode
  readonly tone: 'cyan' | 'lime' | 'red' | 'violet'
  readonly text: ReactNode
}

const STEPS: readonly TutorialStep[] = [
  {
    key: 'boom',
    badge: 'DRILL 1/4 · SAFE ZONE',
    icon: <StratagemIcon id="cluster-airburst" size={14} />,
    tone: 'lime',
    text: (
      <>
        <b>Drag Cluster</b> onto the Eldritch pack ahead — zero mana, just cooldowns &amp; Eagle Rearm.
      </>
    ),
  },
  {
    key: 'march',
    badge: 'DRILL 2/4 · MOVE HERO',
    icon: <HudIcon name="hero" size={14} />,
    tone: 'cyan',
    text: (
      <>
        <b>Tap the map</b> to march your Hero. Your drop range moves with you.
      </>
    ),
  },
  {
    key: 'special',
    badge: 'DRILL 3/4 · SPECIAL RAIL',
    icon: <HudIcon name="rearm" size={14} />,
    tone: 'violet',
    text: (
      <>
        Tap <b>Rearm (R)</b> in the gold SPECIAL rail above your cards. SEAF &amp; Monolith Nukes appear there too.
      </>
    ),
  },
  {
    key: 'deploy',
    badge: 'DRILL 4/4 · LIVE DROP',
    icon: <HudIcon name="crystal" size={14} />,
    tone: 'red',
    text: (
      <>
        Gather <b>300 Resources</b> (or purge 3 Monoliths), interrupt <b>Breach Callers</b>, then hold Extraction!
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
 * Compact interactive Drill Drop briefing card. The surface passes clicks through to
 * the battlefield so players can perform each drill directly; only buttons capture clicks.
 */
export function TutorialOverlay({ step, onNext, onBack, onSkip }: TutorialOverlayProps) {
  const idx = Math.max(0, Math.min(TUTORIAL_STEP_COUNT - 1, step))
  const cur = STEPS[idx]!
  const last = idx === TUTORIAL_STEP_COUNT - 1

  return (
    <section
      className={`tutorial-card tone-${cur.tone}`}
      aria-live="polite"
      aria-label={`Drill Drop ${idx + 1} of ${TUTORIAL_STEP_COUNT}`}
    >
      <div className="tut-head">
        <span className="tut-badge">{cur.badge}</span>
        <button type="button" className="tut-skip" onClick={onSkip} aria-label="Skip drill" title="Skip drill and deploy live">
          <HudIcon name="close" size={11} />
        </button>
      </div>
      <div className="tut-row">
        <span className="tut-icon">{cur.icon}</span>
        <p className="tut-text">{cur.text}</p>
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
            {last ? 'Deploy Live' : 'Next'}
            <HudIcon name={last ? 'check' : 'arrow-right'} size={9} />
          </button>
        </div>
      </div>
    </section>
  )
}
