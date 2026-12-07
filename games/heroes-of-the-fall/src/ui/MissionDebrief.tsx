import { useEffect, useMemo, useState } from 'react'
import { playOutcomeFanfareSfx } from '../audio'
import { computeMissionGrade, listAffordableUnlocks } from '../meta'
import type { CareerStats, MissionPayoutBreakdown } from '../persist'
import type { SquadRoomSnapshot } from '../squadRoom'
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
  readonly onOpenArmory: () => void
  readonly onOpenCruiser?: () => void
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

/** Smooth ease-out cubic integer count-up for satisfying Debrief telemetry & payout roll-in. */
function useCountUp(target: number, startValue = 0, durationMs = 640): number {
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
 * End-of-mission Extraction Debrief.
 * Victory: golden/cyan lift-off with an S/A/B/C medal. Defeat: tense red "Squad Lost" treatment.
 * Every action keeps the squad together. Nothing here leaves the squad room.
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
  onOpenArmory,
  onOpenCruiser,
  onShareChallenge,
}: MissionDebriefProps) {
  const victory = state.phase === 'victory'
  const seat0 = state.seats[localSeatIndex] ?? state.seats[0]!
  const outcomeFrame = state.outcomeFrame ?? state.frame
  const elapsedSec = Math.floor(outcomeFrame / SIM_TICK_RATE)
  const [shareFeedback, setShareFeedback] = useState<string | null>(null)
  const guestBlockedRedeploy = Boolean(squad && squad.mode === 'live-room' && squad.humanCount > 1 && !squad.isHost)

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

  // The payout arrives asynchronously after the persisted write. Until then, show a "calculating" receipt.
  const affordable = useMemo(() => (lastPayout ? listAffordableUnlocks(career) : []), [lastPayout, career])
  const affordableMk = affordable.filter((a) => a.currency === 'MK')
  const affordableSh = affordable.filter((a) => a.currency === 'SH')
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
  // Freeze the receipt's post-payout balance so visiting the Bridge and spending currency never rolls Treasury backwards!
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

  const animPurged = useCountUp(state.totalEldritchSlain, 0, 620)
  const animSkycalls = useCountUp(seat0.stratagemsDropped, 0, 540)
  const animMarksEarned = useCountUp(lastPayout?.marksEarned ?? 0, 0, 680)
  const animShardsEarned = useCountUp(lastPayout?.shardsEarned ?? 0, 0, 680)
  const animTreasuryMarks = useCountUp(postMarks, prevMarks, 760)
  const animTreasuryShards = useCountUp(postShards, prevShards, 760)
  const cruiserOnlyUnlock = affordableMk.length === 0 && affordableSh.length > 0
  const openUnlockTarget = cruiserOnlyUnlock && onOpenCruiser ? onOpenCruiser : onOpenArmory

  const share = async () => {
    const msg = await onShareChallenge()
    setShareFeedback(msg)
    window.setTimeout(() => setShareFeedback(null), 3200)
  }

  const purged = 3 - state.monolithsRemaining
  const stats: ReadonlyArray<{ readonly k: string; readonly v: string; readonly icon: Parameters<typeof HudIcon>[0]['name']; readonly warn?: boolean }> = [
    { k: 'Purged', v: String(animPurged), icon: 'kills' },
    { k: 'Monoliths', v: `${purged}/3`, icon: 'monolith-eye' },
    { k: 'Secondaries', v: `${quests.secondariesCompleted}/${quests.secondaries.length}`, icon: 'threat' },
    { k: 'Skycalls', v: String(animSkycalls), icon: 'drop' },
    { k: 'Friendly Fire', v: String(seat0.friendlyFireHits), icon: 'hazard', warn: seat0.friendlyFireHits > 0 },
    { k: 'Mission Time', v: formatClock(outcomeFrame), icon: 'timer' },
  ]

  return (
    <div className="debrief-backdrop xd-backdrop">
      <div className={`xd ${victory ? 'victory' : 'defeat'}`} role="dialog" aria-label="Mission debrief">
        <span className="bracket tl" />
        <span className="bracket tr" />
        <span className="bracket bl" />
        <span className="bracket br" />
        <div className="xd-sky" aria-hidden="true">
          {victory ? (
            <>
              <span className="xd-beam" />
              <span className="xd-shuttle" />
              <span className="xd-spark s1" />
              <span className="xd-spark s2" />
              <span className="xd-spark s3" />
            </>
          ) : (
            <span className="xd-static" />
          )}
        </div>

        <div className="xd-hero">
          {victory && grade.grade ? (
            <div className={`xd-medal grade-${grade.grade}`} aria-label={`Rank ${grade.grade}`}>
              <span className="xd-medal-ring" />
              <span className="xd-medal-letter">{grade.grade}</span>
              <span className="xd-medal-rank">RANK</span>
            </div>
          ) : (
            <div className="xd-emblem-lost">
              <HudIcon name="skull" size={30} />
            </div>
          )}
          <div className="xd-hero-copy">
            <span className="xd-kicker tnum">
              {quests.operationName} · SECTOR #{state.seed}
            </span>
            <h2 className="xd-title">{victory ? 'EXTRACTION SUCCESSFUL' : 'SQUAD LOST IN THE FALL'}</h2>
            <p className="xd-sub">
              {victory
                ? `${grade.grade ? GRADE_COPY[grade.grade] : 'Mission complete'}. The squad lifts off the golden pad together.`
                : lastPayout && lastPayout.lines.some((l) => l.shards < 0)
                  ? 'The Rift claims the sector. Escape pods recovered half your Rift Shards. Regroup on the Bridge.'
                  : 'The Rift claims the sector. Regroup on the Bridge, adjust your kit, and drop again together.'}
            </p>
            <div className="xd-badges">
              {victory && best !== undefined && (
                <span className={`xd-badge ${newBest ? 'gold' : ''}`}>
                  <HudIcon name="timer" size={9} />
                  {newBest ? 'NEW BEST ' : 'BEST '}
                  {formatSec(best)}
                </span>
              )}
              {victory && grade.grade && (
                <span className="xd-badge">
                  <HudIcon name="medal" size={9} />
                  <span className="tnum">
                    {grade.score}/{grade.maxScore} pts
                  </span>
                </span>
              )}
              {state.bossesSlain > 0 && (
                <span className="xd-badge rift">
                  <HudIcon name="skull" size={9} />
                  {state.bossesSlain} Colossal down
                </span>
              )}
            </div>
          </div>
        </div>

        <div className="xd-body">
          <div className="xd-stats">
            {stats.map((s) => (
              <div key={s.k} className={`xd-stat ${s.warn ? 'warn' : ''}`}>
                <HudIcon name={s.icon} size={12} />
                <span className="xd-stat-v tnum">{s.v}</span>
                <span className="xd-stat-k">{s.k}</span>
              </div>
            ))}
          </div>

          <div className="xd-receipt" aria-label="Contract payout receipt">
            <div className="xd-receipt-head">
              <span>CONTRACT PAYOUT</span>
              <span className="xd-receipt-id tnum">RCPT-{state.seed}-{elapsedSec}</span>
            </div>
            {lastPayout ? (
              <>
                <div className="xd-receipt-lines">
                  {lastPayout.lines.length === 0 && <div className="xd-line dim">No contract lines earned this drop.</div>}
                  {lastPayout.lines.map((line, i) => (
                    <div key={line.label} className="xd-line" style={{ animationDelay: `${120 + i * 90}ms` }}>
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
                <div className="xd-total">
                  <span>TOTAL</span>
                  <span className="xd-total-vals tnum">
                    <span className="mk">+{animMarksEarned} MK</span>
                    <span className="sh">+{animShardsEarned} SH</span>
                  </span>
                </div>
                <div className="xd-treasury">
                  <span className="xd-treasury-label">TREASURY</span>
                  <span className="xd-coin mk tnum">
                    <HudIcon name="star" size={10} />
                    {prevMarks} <HudIcon name="arrow-right" size={8} /> <b>{animTreasuryMarks}</b> MK
                  </span>
                  <span className="xd-coin sh tnum">
                    <HudIcon name="crystal" size={10} />
                    {prevShards} <HudIcon name="arrow-right" size={8} /> <b>{animTreasuryShards}</b> SH
                  </span>
                </div>
              </>
            ) : (
              <div className="xd-line dim calculating">Calculating contract payout…</div>
            )}
          </div>

          {affordable.length > 0 && (
            <button type="button" className="xd-unlock-callout" onClick={openUnlockTarget}>
              <span className="xd-unlock-pulse" />
              <HudIcon name="star" size={13} />
              <span className="xd-unlock-copy">
                <span className="xd-unlock-title">
                  {cruiserOnlyUnlock ? 'NEW UPGRADE READY IN CRUISER!' : 'NEW UNLOCK READY IN ARMORY!'}
                </span>
                <span className="xd-unlock-sub">
                  {affordableMk[0] ? `${affordableMk[0].name} · ${affordableMk[0].cost} MK` : ''}
                  {affordableMk[0] && affordableSh[0] ? ' · ' : ''}
                  {affordableSh[0] ? `${affordableSh[0].name} · ${affordableSh[0].cost} SH` : ''}
                </span>
              </span>
              <HudIcon name="arrow-right" size={11} />
            </button>
          )}

          {shareFeedback && <div className="squad-feedback">{shareFeedback}</div>}
        </div>

        <div className="xd-footer">
          <div className="xd-actions">
            {victory ? (
              <>
                <button
                  type="button"
                  className="xd-primary"
                  disabled={guestBlockedRedeploy}
                  title={guestBlockedRedeploy ? 'Only the squad Host can redeploy the squad' : undefined}
                  onClick={onNextSector}
                >
                  <HudIcon name="drop" size={14} />
                  Next Sector #{state.seed + 1}
                  <span className="xd-primary-sub">{guestBlockedRedeploy ? 'Host Redeploys' : 'Keep Squad'}</span>
                </button>
                <button type="button" className="xd-bridge" onClick={onOpenBridge}>
                  <HudIcon name="bridge" size={13} />
                  Return to Orbital Bridge
                  <span className="xd-primary-sub">With Squad</span>
                </button>
              </>
            ) : (
              <>
                <button type="button" className="xd-primary regroup" onClick={onOpenBridge}>
                  <HudIcon name="bridge" size={14} />
                  Return to Orbital Bridge
                  <span className="xd-primary-sub">With Squad</span>
                </button>
                <button
                  type="button"
                  className="xd-bridge"
                  disabled={guestBlockedRedeploy}
                  title={guestBlockedRedeploy ? 'Only the squad Host can redeploy the squad' : undefined}
                  onClick={onRetrySector}
                >
                  <HudIcon name="redeploy" size={13} />
                  Retry Sector #{state.seed}
                  <span className="xd-primary-sub">{guestBlockedRedeploy ? 'Host Redeploys' : 'Keep Squad'}</span>
                </button>
              </>
            )}
            <div className="xd-sub-actions">
              <button type="button" className="secondary-btn" onClick={openUnlockTarget}>
                <HudIcon name="armory" size={12} />
                {cruiserOnlyUnlock ? 'Cruiser' : 'Armory'}
                {affordable.length > 0 ? ` (${affordable.length} ready)` : ''}
              </button>
              {victory ? (
                <button type="button" className="secondary-btn" disabled={guestBlockedRedeploy} onClick={onRetrySector}>
                  <HudIcon name="redeploy" size={12} />
                  Retry #{state.seed}
                </button>
              ) : (
                <button type="button" className="secondary-btn" disabled={guestBlockedRedeploy} onClick={onNextSector}>
                  <HudIcon name="arrow-right" size={12} />
                  Skip to #{state.seed + 1}
                </button>
              )}
              <button type="button" className="secondary-btn" onClick={() => void share()}>
                <HudIcon name="share" size={12} />
                Share Challenge
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
