import { useEffect, useMemo, useState } from 'react'
import { playOutcomeFanfareSfx } from '../audio'
import { computeMissionGrade, listAffordableUnlocks } from '../meta'
import type { CareerStats, MissionPayoutBreakdown } from '../persist'
import type { SquadRoomSnapshot } from '../squadRoom'
import { getCampaignMission, type CampaignActiveMissionId } from '../sim/campaign'
import type { MissionQuests } from '../sim/quests'
import type { HeroesFallState } from '../sim/step'
import { SIM_TICK_RATE } from '../sim/stratagems'
import { HudIcon } from './Icons'
import './bridge.css'

export interface MissionDebriefProps {
  readonly state: HeroesFallState
  readonly localSeatIndex?: number
  readonly quests: MissionQuests
  readonly career: CareerStats
  readonly lastPayout: MissionPayoutBreakdown | null
  readonly preMissionWallet?: { readonly marks: number; readonly shards: number } | null
  readonly squad?: SquadRoomSnapshot
  readonly onNextSector: () => void
  readonly onRetrySector: () => void
  readonly onOpenBridge: () => void
  readonly onOpenUpgrades: () => void
  readonly onShareChallenge: () => Promise<string>
}

let lastPlayedFanfareKey = ''

function formatClock(frames: number): string {
  const total = Math.floor(frames / SIM_TICK_RATE)
  const m = Math.floor(total / 60)
  const s = total % 60
  return `${m}:${s < 10 ? '0' : ''}${s}`
}

function formatSec(totalSec: number): string {
  const m = Math.floor(totalSec / 60)
  const s = totalSec % 60
  return `${m}:${s < 10 ? '0' : ''}${s}`
}

function useCountUp(target: number, startValue = 0, durationMs = 560): number {
  const [val, setVal] = useState(startValue)
  useEffect(() => {
    if (typeof window === 'undefined' || target === startValue) {
      setVal(target)
      return
    }
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    if (reduced) {
      setVal(target)
      return
    }
    let raf = 0
    const t0 = performance.now()
    const tick = (now: number) => {
      const p = Math.min(1, (now - t0) / durationMs)
      const eased = 1 - Math.pow(1 - p, 3)
      setVal(Math.round(startValue + (target - startValue) * eased))
      if (p < 1) raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [target, startValue, durationMs])
  return val
}

const GRADE_COPY: Record<'S' | 'A' | 'B' | 'C', string> = {
  S: 'Flawless drop',
  A: 'Decorated squad',
  B: 'Mission complete',
  C: 'Barely made the lift',
}

/**
 * Calm Extraction Debrief:
 * Rank + title + 3 key stats (Time, Purged, Bonus Ops), collapsible payout details,
 * primary Next Mission / Next Sector CTA, secondary Bridge CTA, and compact overflow menu.
 */
export function MissionDebrief({
  state,
  localSeatIndex = 0,
  quests,
  career,
  lastPayout,
  preMissionWallet,
  squad,
  onNextSector,
  onRetrySector,
  onOpenBridge,
  onOpenUpgrades,
  onShareChallenge,
}: MissionDebriefProps) {
  const victory = state.phase === 'victory'
  const seat0 = state.seats[localSeatIndex] ?? state.seats[0]!
  const outcomeFrame = state.outcomeFrame ?? state.frame
  const elapsedSec = Math.floor(outcomeFrame / SIM_TICK_RATE)
  const [detailsOpen, setDetailsOpen] = useState(false)
  const [moreOpen, setMoreOpen] = useState(false)
  const [shareFeedback, setShareFeedback] = useState<string | null>(null)
  const guestBlockedRedeploy = Boolean(squad && squad.mode === 'live-room' && squad.humanCount > 1 && !squad.isHost)

  const activeCampaign = useMemo(() => getCampaignMission(state.campaignMission), [state.campaignMission])
  const nextCampaignDef =
    activeCampaign && activeCampaign.id < 5
      ? getCampaignMission((activeCampaign.id + 1) as CampaignActiveMissionId)
      : null

  const grade = useMemo(
    () =>
      computeMissionGrade({
        victory,
        primaryComplete: quests.primaryCompleteForExtraction || victory,
        secondariesCompleted: quests.secondariesCompleted,
        secondariesTotal: quests.secondaries.length,
        elapsedSec,
        friendlyFireHits: seat0.friendlyFireHits,
        bossesSlain: state.bossesSlain,
      }),
    [victory, quests, elapsedSec, seat0.friendlyFireHits, state.bossesSlain],
  )

  const affordable = useMemo(() => (lastPayout ? listAffordableUnlocks(career) : []), [lastPayout, career])
  const prevMarks = preMissionWallet
    ? preMissionWallet.marks
    : lastPayout
      ? Math.max(0, career.marks - lastPayout.marksEarned)
      : career.marks
  const prevShards = preMissionWallet
    ? preMissionWallet.shards
    : lastPayout
      ? Math.max(0, career.shards - lastPayout.shardsEarned)
      : career.shards
  const postMarks = lastPayout ? prevMarks + lastPayout.marksEarned : career.marks
  const postShards = lastPayout ? Math.max(0, prevShards + lastPayout.shardsEarned) : career.shards
  const best = career.bestSecBySeed[String(state.seed)]
  const newBest = victory && best !== undefined && best === elapsedSec

  useEffect(() => {
    const fanfareKey = `${state.seed}:${outcomeFrame}:${victory}`
    if (lastPlayedFanfareKey === fanfareKey) return
    lastPlayedFanfareKey = fanfareKey
    playOutcomeFanfareSfx(victory)
  }, [victory, state.seed, outcomeFrame])

  const animPurged = useCountUp(state.totalEldritchSlain, 0, 560)
  const animMarksEarned = useCountUp(lastPayout?.marksEarned ?? 0, 0, 620)
  const animShardsEarned = useCountUp(lastPayout?.shardsEarned ?? 0, 0, 620)

  const share = async () => {
    setMoreOpen(false)
    const msg = await onShareChallenge()
    setShareFeedback(msg)
    window.setTimeout(() => setShareFeedback(null), 3200)
  }

  const primaryNextLabel = nextCampaignDef
    ? `${nextCampaignDef.code}: ${nextCampaignDef.title}`
    : activeCampaign?.id === 5
      ? 'Enter Free Drop'
      : `Next Sector #${state.seed + 1}`

  return (
    <div className="debrief-backdrop xd-backdrop">
      <div className={`xd xd-calm ${victory ? 'victory' : 'defeat'}`} role="dialog" aria-label="Mission debrief">
        <span className="bracket tl" />
        <span className="bracket tr" />
        <span className="bracket bl" />
        <span className="bracket br" />

        <div className="xd-hero">
          {victory && grade.grade ? (
            <div className={`xd-medal grade-${grade.grade}`} aria-label={`Rank ${grade.grade}`}>
              <span className="xd-medal-ring" />
              <span className="xd-medal-letter">{grade.grade}</span>
              <span className="xd-medal-rank">RANK</span>
            </div>
          ) : (
            <div className="xd-emblem-lost">
              <HudIcon name="skull" size={28} />
            </div>
          )}
          <div className="xd-hero-copy">
            <span className="xd-kicker tnum">
              {activeCampaign
                ? `OPERATION FIRSTFALL · ${activeCampaign.code}`
                : `${quests.operationName} · SECTOR #${state.seed}`}
            </span>
            <h2 className="xd-title">{victory ? 'EXTRACTION SUCCESSFUL' : 'SQUAD LOST'}</h2>
            <p className="xd-sub">
              {victory
                ? activeCampaign?.id === 5
                  ? 'Operation Firstfall complete. All frontier operations ready.'
                  : `${grade.grade ? GRADE_COPY[grade.grade] : 'Mission complete'}.${newBest && best !== undefined ? ` New best ${formatSec(best)}.` : ''}`
                : 'Regroup on the Bridge, adjust your loadout, and drop again.'}
            </p>
          </div>
        </div>

        <div className="xd-body">
          {/* 3 Calm Summary Tiles (Time · Purged · Bonus Ops) */}
          <div className="xd-stats xd-stats-3">
            <div className="xd-stat">
              <HudIcon name="timer" size={12} />
              <span className="xd-stat-v tnum">{formatClock(outcomeFrame)}</span>
              <span className="xd-stat-k">Time</span>
            </div>
            <div className="xd-stat">
              <HudIcon name="kills" size={12} />
              <span className="xd-stat-v tnum">{animPurged}</span>
              <span className="xd-stat-k">Purged</span>
            </div>
            <div className="xd-stat">
              <HudIcon name="star" size={12} />
              <span className="xd-stat-v tnum">
                {quests.secondaries.length > 0 ? `${quests.secondariesCompleted}/${quests.secondaries.length}` : '—'}
              </span>
              <span className="xd-stat-k">Bonus Ops</span>
            </div>
          </div>

          {/* Collapsible Contract Payout Summary */}
          <div className="xd-receipt xd-receipt-calm" aria-label="Contract payout">
            <button
              type="button"
              className="xd-receipt-toggle"
              onClick={() => setDetailsOpen((o) => !o)}
              aria-expanded={detailsOpen}
            >
              <span className="xd-receipt-title">PAYOUT</span>
              {lastPayout ? (
                <span className="xd-total-vals tnum">
                  <span className="mk">+{animMarksEarned} MK</span>
                  {animShardsEarned !== 0 && <span className="sh">+{animShardsEarned} SH</span>}
                </span>
              ) : (
                <span className="xd-line dim">Calculating…</span>
              )}
              <span className="xd-receipt-caret">{detailsOpen ? 'Hide ▴' : 'Details ▾'}</span>
            </button>

            {detailsOpen && lastPayout && (
              <div className="xd-receipt-details">
                <div className="xd-receipt-lines">
                  {lastPayout.lines.map((line) => (
                    <div key={line.label} className="xd-line">
                      <span className="xd-line-label">{line.label}</span>
                      <span className="xd-line-dots" />
                      <span className="xd-line-vals tnum">
                        {line.marks !== 0 && <span className="mk">+{line.marks} MK</span>}
                        {line.shards !== 0 && (
                          <span className={line.shards > 0 ? 'sh' : 'neg'}>
                            {line.shards > 0 ? `+${line.shards}` : line.shards} SH
                          </span>
                        )}
                      </span>
                    </div>
                  ))}
                </div>
                <div className="xd-treasury">
                  <span className="xd-treasury-label">BALANCE</span>
                  <span className="xd-coin mk tnum">
                    <HudIcon name="star" size={10} />
                    <b>{postMarks}</b> MK
                  </span>
                  <span className="xd-coin sh tnum">
                    <HudIcon name="crystal" size={10} />
                    <b>{postShards}</b> SH
                  </span>
                </div>
              </div>
            )}
          </div>

          {affordable.length > 0 && (
            <button type="button" className="xd-unlock-callout" onClick={onOpenUpgrades}>
              <span className="xd-unlock-pulse" />
              <HudIcon name="star" size={13} />
              <span className="xd-unlock-copy">
                <span className="xd-unlock-title">Upgrade ready: {affordable[0]!.name}</span>
              </span>
              <HudIcon name="arrow-right" size={11} />
            </button>
          )}

          {shareFeedback && <div className="squad-feedback">{shareFeedback}</div>}
        </div>

        <div className="xd-footer">
          <div className="xd-actions xd-actions-calm">
            {victory ? (
              <button
                type="button"
                className="xd-primary"
                disabled={guestBlockedRedeploy}
                onClick={onNextSector}
              >
                <HudIcon name="drop" size={14} />
                {primaryNextLabel}
              </button>
            ) : (
              <button
                type="button"
                className="xd-primary"
                disabled={guestBlockedRedeploy}
                onClick={onRetrySector}
              >
                <HudIcon name="redeploy" size={14} />
                {activeCampaign ? `Retry ${activeCampaign.code}` : `Retry Sector #${state.seed}`}
              </button>
            )}

            <div className="xd-secondary-row">
              <button type="button" className="xd-bridge" onClick={onOpenBridge}>
                <HudIcon name="bridge" size={13} />
                Orbital Bridge
              </button>
              <div className="xd-more-wrap">
                <button
                  type="button"
                  className="secondary-btn xd-more-btn"
                  onClick={() => setMoreOpen((o) => !o)}
                  aria-expanded={moreOpen}
                  aria-label="More options"
                >
                  ⋯
                </button>
                {moreOpen && (
                  <div className="xd-more-menu" role="menu">
                    {victory ? (
                      <button
                        type="button"
                        className="qm-item"
                        role="menuitem"
                        disabled={guestBlockedRedeploy}
                        onClick={() => {
                          setMoreOpen(false)
                          onRetrySector()
                        }}
                      >
                        <HudIcon name="redeploy" size={13} />
                        <span>Retry Mission</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="qm-item"
                        role="menuitem"
                        disabled={guestBlockedRedeploy}
                        onClick={() => {
                          setMoreOpen(false)
                          onNextSector()
                        }}
                      >
                        <HudIcon name="arrow-right" size={13} />
                        <span>{primaryNextLabel}</span>
                      </button>
                    )}
                    <button type="button" className="qm-item" role="menuitem" onClick={() => void share()}>
                      <HudIcon name="share" size={13} />
                      <span>Share Challenge</span>
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
