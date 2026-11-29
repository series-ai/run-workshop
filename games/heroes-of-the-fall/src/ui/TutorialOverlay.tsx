import type { ReactNode } from 'react'
import { HudIcon, StratagemIcon } from './Icons'

export const TUTORIAL_STEP_COUNT = 5

interface TutorialStepSpec {
  readonly key: string
  readonly badge: string
  readonly title: string
  readonly icon: ReactNode
  readonly tone: 'cyan' | 'lime' | 'red' | 'violet'
  readonly objectiveLabel: string
  readonly text: ReactNode
}

interface TutorialOverlayProps {
  readonly step: number
  readonly heroNearRefinery: boolean
  readonly onNext: () => void
  readonly onBack: () => void
  readonly onSkip: () => void
  readonly onDeployLive: () => void
}

const COMPLETED_CHECKLIST = [
  'Hero Movement & Drop Range',
  'Orbital Stratagem Strike',
  'Squad Support & Eagle Rearm',
  'Diegetic Field Terminal Hack',
] as const

/**
 * Interactive 5-stage Boot Camp HUD.
 * Passes pointer events through the card surface to the battlefield so players
 * perform each real action directly (move, strike, support/rearm, terminal hack)
 * while highlighting the live objective and exact controls.
 */
export function TutorialOverlay({
  step,
  heroNearRefinery,
  onNext,
  onBack,
  onSkip,
  onDeployLive,
}: TutorialOverlayProps) {
  const idx = Math.max(0, Math.min(TUTORIAL_STEP_COUNT - 1, step))
  const last = idx === TUTORIAL_STEP_COUNT - 1

  const steps: readonly TutorialStepSpec[] = [
    {
      key: 'move',
      badge: 'BOOT CAMP 1/5 · MOVEMENT',
      title: 'March Your Hero',
      icon: <HudIcon name="hero" size={14} />,
      tone: 'cyan',
      objectiveLabel: 'TAP THE CYAN WAYPOINT ON THE MAP',
      text: (
        <>
          <b>Tap the glowing cyan beacon</b> on the battlefield to move your Hero Commander. Your Stratagem throw range moves with you.
        </>
      ),
    },
    {
      key: 'strike',
      badge: 'BOOT CAMP 2/5 · ORBITAL STRIKE',
      title: 'Drop Cluster Airburst',
      icon: <StratagemIcon id="cluster-airburst" size={14} />,
      tone: 'red',
      objectiveLabel: 'DRAG OR TAP CLUSTER -> RED TARGET ZONE',
      text: (
        <>
          <b>Drag Cluster Airburst</b> (slot 1) onto the Eldritch pack — or tap the card, then tap the red ring. Zero mana, just cooldowns &amp; WASD/Arrow dials!
        </>
      ),
    },
    {
      key: 'support',
      badge: 'BOOT CAMP 3/5 · SUPPORT & REARM',
      title: 'Call Squad or Rearm',
      icon: <HudIcon name="rearm" size={14} />,
      tone: 'lime',
      objectiveLabel: 'DEPLOY SLOTS 2-4 OR TAP REARM (R)',
      text: (
        <>
          Drop a <b>Squad / Turret</b> from your deck to fight beside you — or tap <b>Rearm (R)</b> in the gold SPECIAL rail above your cards.
        </>
      ),
    },
    {
      key: 'terminal',
      badge: 'BOOT CAMP 4/5 · FIELD TERMINAL',
      title: heroNearRefinery ? 'Hack Refinery Terminal' : 'Approach Refinery Pad',
      icon: <HudIcon name="crystal" size={14} />,
      tone: 'violet',
      objectiveLabel: heroNearRefinery
        ? 'STEP 2/2 · TAP PATCH GRID BELOW & SOLVE'
        : 'STEP 1/2 · MARCH HERO TO GOLD REFINERY PAD',
      text: heroNearRefinery ? (
        <>
          Signal locked! Tap <b>Patch Grid (T)</b> in the gold SPECIAL rail above your deck and complete the field circuit puzzle.
        </>
      ) : (
        <>
          POIs require live field terminals. <b>Tap the glowing gold Refinery Pad</b> to march into range and unlock its terminal.
        </>
      ),
    },
    {
      key: 'graduate',
      badge: 'BOOT CAMP 5/5 · CLEARED FOR DROP',
      title: 'Ready for Live Sector',
      icon: <HudIcon name="check" size={14} />,
      tone: 'cyan',
      objectiveLabel: 'ALL DRILLS COMPLETE — DEPLOY LIVE',
      text: (
        <>
          Follow <b>Mission Orders</b> (top-left) for your Primary Operation &amp; Secondaries, stop <b>Breach Callers</b>, then hold Extraction!
        </>
      ),
    },
  ]

  const cur = steps[idx]!

  return (
    <section
      className={`tutorial-card tone-${cur.tone}`}
      aria-live="polite"
      aria-label={`Boot Camp ${idx + 1} of ${TUTORIAL_STEP_COUNT}: ${cur.title}`}
    >
      <div className="tut-head">
        <span className="tut-badge">{cur.badge}</span>
        <button
          type="button"
          className="tut-skip-label"
          onClick={onSkip}
          aria-label="Skip Boot Camp"
          title="Skip Boot Camp and deploy directly to a live sector"
        >
          <span>Skip</span>
          <HudIcon name="close" size={10} />
        </button>
      </div>

      <div className="tut-row">
        <span className="tut-icon">{cur.icon}</span>
        <div className="tut-copy">
          <div className="tut-title">{cur.title}</div>
          <p className="tut-text">{cur.text}</p>
        </div>
      </div>

      {last ? (
        <div className="tut-checklist" aria-label="Completed drills">
          {COMPLETED_CHECKLIST.map((label) => (
            <span key={label} className="tut-check-item">
              <HudIcon name="check" size={10} />
              {label}
            </span>
          ))}
        </div>
      ) : (
        <div className="tut-live-pill">
          <span className="tut-live-dot" />
          <span>{cur.objectiveLabel}</span>
        </div>
      )}

      <div className="tut-foot">
        <div className="tut-progress" aria-hidden="true">
          {steps.map((s, i) => (
            <span key={s.key} className={`tut-dot ${i < idx ? 'done' : i === idx ? 'current' : ''}`} />
          ))}
        </div>
        <div className="tut-actions">
          {idx > 0 && !last && (
            <button type="button" className="tut-btn ghost" onClick={onBack}>
              Back
            </button>
          )}
          {last ? (
            <button type="button" className="tut-btn primary" onClick={onDeployLive}>
              Deploy Live
              <HudIcon name="arrow-right" size={10} />
            </button>
          ) : (
            <button type="button" className="tut-btn ghost" onClick={onNext}>
              Skip Step
              <HudIcon name="arrow-right" size={9} />
            </button>
          )}
        </div>
      </div>
    </section>
  )
}
