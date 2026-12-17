import type { ReactNode } from 'react'
import { detectInputMode } from '../telemetry'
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
  /** Graduation handoff: open the Orbital Bridge on the Skycall Armory tab. */
  readonly onOpenArmory?: () => void
  /** Current Bounty Marks balance (shown on the graduation card). */
  readonly marks?: number
}

const COMPLETED_CHECKLIST = [
  'Hero Movement & Drop Range',
  'Orbital Skycall Strike',
  'Squad Support & Valkyrie Rearm',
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
  onOpenArmory,
  marks,
}: TutorialOverlayProps) {
  const idx = Math.max(0, Math.min(TUTORIAL_STEP_COUNT - 1, step))
  const last = idx === TUTORIAL_STEP_COUNT - 1
  const isTouch = detectInputMode() === 'touch'

  const steps: readonly TutorialStepSpec[] = [
    {
      key: 'move',
      badge: 'BOOT CAMP 1/5 · MOVEMENT',
      title: 'Move Your Hero',
      icon: <HudIcon name="hero" size={14} />,
      tone: 'cyan',
      objectiveLabel: isTouch
        ? 'DRAG LEFT THUMBSTICK (OR TAP CYAN BEACON)'
        : 'MOVE WITH WASD OR RIGHT-CLICK TO CYAN BEACON',
      text: isTouch ? (
        <>
          <b>Drag on the left side</b> for the virtual thumbstick — or <b>tap the cyan beacon</b>. Your Skycall throw range moves with you.
        </>
      ) : (
        <>
          Steer directly with <b>WASD</b> or <b>Right-Click</b> (click/hold) toward the cyan beacon. Your Skycall throw range moves with you.
        </>
      ),
    },
    {
      key: 'strike',
      badge: 'BOOT CAMP 2/5 · ORBITAL STRIKE',
      title: 'Drop Cluster Airburst',
      icon: <StratagemIcon id="cluster-airburst" size={14} />,
      tone: 'red',
      objectiveLabel: isTouch
        ? 'TAP TO SMART-CAST OR DRAG CLUSTER -> RED RING'
        : 'HOLD Q (OR 1) TO AIM -> RELEASE ON RED RING',
      text: isTouch ? (
        <>
          <b>Tap Cluster Airburst</b> to Smart-Cast onto the nearest pack — or <b>drag it</b> onto the red ring for manual AoE aim.
        </>
      ) : (
        <>
          <b>Hold Q</b> (or <b>1</b>) to preview the blast ring and <b>release</b> on the Eldritch pack — or drag the card. Right-Click cancels!
        </>
      ),
    },
    {
      key: 'support',
      badge: 'BOOT CAMP 3/5 · SUPPORT & REARM',
      title: 'Call Squad or Rearm',
      icon: <HudIcon name="rearm" size={14} />,
      tone: 'lime',
      objectiveLabel: isTouch
        ? 'TAP/DRAG SUPPORT CARDS OR TAP REARM'
        : 'HOLD E / R / F TO DROP SUPPORT, OR PRESS G (REARM)',
      text: isTouch ? (
        <>
          <b>Tap or drag</b> a Squad / Turret card to deploy allies — or tap <b>Rearm</b> in the gold SPECIAL rail above your deck.
        </>
      ) : (
        <>
          Hold <b>E / R / F</b> to drop a Squad or Turret beside you — or press <b>G</b> (or click <b>Rearm</b>) in the gold SPECIAL rail.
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
        ? isTouch
          ? 'STEP 2/2 · TAP PATCH GRID BELOW & SOLVE'
          : 'STEP 2/2 · PRESS SPACE (OR CLICK PATCH GRID) & SOLVE'
        : isTouch
          ? 'STEP 1/2 · MOVE TO GOLD REFINERY PAD'
          : 'STEP 1/2 · MARCH TO GOLD REFINERY PAD (WASD / RIGHT-CLICK)',
      text: heroNearRefinery ? (
        isTouch ? (
          <>
            Signal locked! Tap <b>Patch Grid</b> in the gold SPECIAL rail above your deck and complete the field circuit puzzle.
          </>
        ) : (
          <>
            Signal locked! Press <b>Space</b> (or click <b>Patch Grid</b> / the Refinery pad) to open and solve the field circuit puzzle.
          </>
        )
      ) : (
        <>
          POIs use live field terminals. Move into the <b>glowing gold Refinery Pad</b> to unlock its terminal.
        </>
      ),
    },
    {
      key: 'graduate',
      badge: 'BOOT CAMP 5/5 · CLEARED FOR DROP',
      title: 'Ready for Live Sector (+100 Marks!)',
      icon: <HudIcon name="check" size={14} />,
      tone: 'cyan',
      objectiveLabel: 'ALL DRILLS COMPLETE — +100 BOUNTY MARKS EARNED',
      text: (
        <>
          Commissioning grant unlocked! Spend <b>Bounty Marks</b> in the <b>Skycall Armory</b> to unlock new Skycalls, or deploy straight to a live sector!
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

      {last && (
        <div className="tut-grad-reward" aria-label="Graduation reward">
          <span className="tut-grad-coin">
            <HudIcon name="star" size={12} />
            <span className="tnum">+100 MK</span>
          </span>
          <span className="tut-grad-copy">
            Balance <b className="tnum">{marks ?? 0} MK</b> · enough for <b>Recon Flare</b> (100 MK)
          </span>
        </div>
      )}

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

      <div className={`tut-foot ${last ? 'last' : ''}`}>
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
            <>
              {onOpenArmory && (
                <button type="button" className="tut-btn armory" onClick={onOpenArmory}>
                  <HudIcon name="armory" size={10} />
                  Open Skycall Armory
                </button>
              )}
              <button type="button" className="tut-btn primary" onClick={onDeployLive}>
                Deploy Live
                <HudIcon name="arrow-right" size={10} />
              </button>
            </>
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
