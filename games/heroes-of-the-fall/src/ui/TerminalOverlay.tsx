import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { playTerminalSfx } from '../audio'
import type { HeroesFallState, RedeemActionId, TerminalMiniGameKind } from '../sim/step'
import { SIM_TICK_RATE, type StratagemArrow } from '../sim/stratagems'
import { recordGameEvent } from '../telemetry'
import { ArrowGlyph } from './Icons'
import './terminal.css'

export interface ActiveTerminalSession {
  readonly key: string
  readonly kind: TerminalMiniGameKind
  readonly title: string
  readonly subtitle: string
  readonly accentColor: string
  readonly redeemAction: RedeemActionId
  readonly seed: number
}

interface TerminalOverlayProps {
  readonly session: ActiveTerminalSession
  readonly state: HeroesFallState
  readonly localSeatIndex?: number
  readonly onComplete: (redeemAction: RedeemActionId) => void
  readonly onExit: () => void
}

/** Pure integer LCG for deterministic puzzle layouts (UI-only). */
function makePuzzleRng(seed: number): () => number {
  let s = (seed * 2654435761 + 1013904223) >>> 0
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0
    return s
  }
}

const ARROWS: readonly StratagemArrow[] = ['U', 'D', 'L', 'R']

/** 6 monochrome industrial brass cables — identified strictly by milled connector shape (zero color hints!). */
const CABLE_SPECS = [
  { id: 0, shape: 'tri' },
  { id: 1, shape: 'dia' },
  { id: 2, shape: 'cir' },
  { id: 3, shape: 'sqr' },
  { id: 4, shape: 'hex' },
  { id: 5, shape: 'crs' },
] as const

const CONSOLE_STENCIL: Record<TerminalMiniGameKind, { readonly model: string; readonly brief: string }> = {
  'arrow-code': {
    model: 'UPLINK CIPHER // MK-IV',
    brief: '2-STAGE SEQUENCE · ANY MISTAKE RESETS & RESHUFFLES CIPHER',
  },
  'wire-patch': {
    model: 'ROTARY JUNCTION BOX // 6-PIN',
    brief: 'MATCH SHAPES · BUS SHIFTS EVERY 5s · SHORT RESETS & RESHUFFLES ALL',
  },
  'radar-align': {
    model: 'DUAL-AXIS SCOPE // AN/TPQ-9',
    brief: 'TUNE AZ (A/D) + EL (W/S) TO LOCK · BAD LOCK RESETS & RESHUFFLES TARGET',
  },
  'signal-diff': {
    model: 'ROM PARITY SCOPE // 5x5',
    brief: 'PURGE 4 CORRUPTED GLYPHS · FALSE HIT RESETS & RESHUFFLES MATRIX',
  },
  'freq-lock': {
    model: 'TURBINE IGNITION // 4-CH',
    brief: 'LOCK ALL 4 BANDS [SPACE] · MISS RESETS & RESHUFFLES ALL CHANNELS',
  },
}

function formatLedClock(frames: number): string {
  const total = Math.floor(frames / SIM_TICK_RATE)
  const m = Math.floor(total / 60)
  const s = total % 60
  return `${m < 10 ? '0' : ''}${m}:${s < 10 ? '0' : ''}${s}`
}

/** Physical brass terminal plug shapes (colorblind-safe, unlabeled). */
function SocketShapeGlyph({ shape }: { readonly shape: (typeof CABLE_SPECS)[number]['shape'] }) {
  return (
    <svg width={15} height={15} viewBox="0 0 16 16" aria-hidden="true">
      {shape === 'tri' && <path d="M8 2 14 13H2z" fill="currentColor" />}
      {shape === 'dia' && <path d="M8 1.5 14.5 8 8 14.5 1.5 8z" fill="currentColor" />}
      {shape === 'cir' && (
        <>
          <circle cx="8" cy="8" r="5.5" fill="none" stroke="currentColor" strokeWidth="2.5" />
          <circle cx="8" cy="8" r="2" fill="currentColor" />
        </>
      )}
      {shape === 'sqr' && <rect x="3" y="3" width="10" height="10" fill="currentColor" />}
      {shape === 'hex' && <path d="M5 2h6l3 6-3 6H5L2 8z" fill="currentColor" />}
      {shape === 'crs' && <path d="M6.2 2h3.6v4.2H14v3.6H9.8V14H6.2V9.8H2V6.2h4.2z" fill="currentColor" />}
    </svg>
  )
}

/** 8 subtle 16x16 pixel-art oscilloscope/ROM glyphs for the 5x5 Corruption Matrix. */
function RomGlyph({ code }: { readonly code: number }) {
  return (
    <svg width={22} height={22} viewBox="0 0 16 16" aria-hidden="true">
      {code === 0 && (
        <>
          <rect x="2" y="2" width="5" height="5" fill="currentColor" />
          <rect x="9" y="9" width="5" height="5" fill="currentColor" />
          <rect x="9" y="2" width="2" height="2" fill="currentColor" />
        </>
      )}
      {code === 1 && (
        <>
          <rect x="2" y="9" width="5" height="5" fill="currentColor" />
          <rect x="9" y="2" width="5" height="5" fill="currentColor" />
          <rect x="2" y="2" width="2" height="2" fill="currentColor" />
        </>
      )}
      {code === 2 && (
        <>
          <rect x="2" y="7" width="12" height="2" fill="currentColor" />
          <rect x="7" y="2" width="2" height="12" fill="currentColor" />
          <rect x="2" y="2" width="3" height="3" fill="currentColor" />
        </>
      )}
      {code === 3 && (
        <>
          <rect x="2" y="7" width="12" height="2" fill="currentColor" />
          <rect x="7" y="2" width="2" height="12" fill="currentColor" />
          <rect x="11" y="11" width="3" height="3" fill="currentColor" />
        </>
      )}
      {code === 4 && (
        <>
          <rect x="2" y="2" width="12" height="2" fill="currentColor" />
          <rect x="2" y="7" width="8" height="2" fill="currentColor" />
          <rect x="2" y="12" width="12" height="2" fill="currentColor" />
        </>
      )}
      {code === 5 && (
        <>
          <rect x="2" y="2" width="12" height="2" fill="currentColor" />
          <rect x="6" y="7" width="8" height="2" fill="currentColor" />
          <rect x="2" y="12" width="12" height="2" fill="currentColor" />
        </>
      )}
      {code === 6 && (
        <>
          <path d="M8 2 14 8 8 14 2 8z" fill="none" stroke="currentColor" strokeWidth="2" />
          <rect x="7" y="5" width="2" height="4" fill="currentColor" />
        </>
      )}
      {code === 7 && (
        <>
          <path d="M8 2 14 8 8 14 2 8z" fill="none" stroke="currentColor" strokeWidth="2" />
          <rect x="5" y="7" width="4" height="2" fill="currentColor" />
        </>
      )}
    </svg>
  )
}

/** Session-scoped partial progress cache so ducking out to fight keeps progress! */
const progressCache = new Map<string, unknown>()
const faultCountCache = new Map<string, number>()

export function clearTerminalProgressCache(): void {
  progressCache.clear()
  faultCountCache.clear()
}

export function TerminalOverlay({ session, state, localSeatIndex = 0, onComplete, onExit }: TerminalOverlayProps) {
  const [granted, setGranted] = useState(false)
  const [faultFlash, setFaultFlash] = useState(false)
  const [faultCount, setFaultCount] = useState<number>(() => faultCountCache.get(session.key) ?? 0)
  const chassisRef = useRef<HTMLDivElement | null>(null)
  const completedRef = useRef(false)
  const deliveredRef = useRef(false)
  const onCompleteRef = useRef(onComplete)
  onCompleteRef.current = onComplete
  const redeemActionRef = useRef(session.redeemAction)
  redeemActionRef.current = session.redeemAction
  const completeTimerRef = useRef<number | null>(null)
  const faultTimerRef = useRef<number | null>(null)

  // Move keyboard focus into the terminal dialog so Space/Enter never clicks background HUD buttons.
  useEffect(() => {
    chassisRef.current?.focus()
  }, [])

  useEffect(() => {
    return () => {
      if (completeTimerRef.current !== null) {
        window.clearTimeout(completeTimerRef.current)
        completeTimerRef.current = null
      }
      if (faultTimerRef.current !== null) {
        window.clearTimeout(faultTimerRef.current)
        faultTimerRef.current = null
      }
      // If unmounted during the 420ms post-win celebration (e.g. pushed out of POI range), still grant the reward!
      if (completedRef.current && !deliveredRef.current) {
        deliveredRef.current = true
        onCompleteRef.current(redeemActionRef.current)
      }
    }
  }, [])

  // Live Battle Telemetry embedded directly into the physical metal console bezel!
  const seat0 = state.seats[localSeatIndex] ?? state.seats[0]
  const hero = seat0 ? state.units.find((u) => u.id === seat0.heroUnitId && u.hp > 0) : undefined
  const heroHpPct = hero ? Math.max(0, Math.min(100, Math.round((hero.hp / Math.max(1, hero.maxHp)) * 100))) : 0
  const underFire = hero ? state.frame - hero.lastDamagedFrame <= 45 : true
  const activeCaller = state.units.find((u) => u.team === 'eldritch' && (u.breachCastTicks ?? 0) > 0)
  const activeBreach = state.breaches[0] ?? null
  const hpBarsLit = Math.ceil((heroHpPct / 100) * 10)

  // Any mistake in ANY mini-game wipes progress, triggers CRT static fault, and reshuffles the puzzle!
  const triggerFault = useCallback(() => {
    playTerminalSfx('fault')
    progressCache.delete(session.key)
    setFaultCount((n) => {
      const next = n + 1
      faultCountCache.set(session.key, next)
      recordGameEvent('terminal_fault', {
        terminal_game: session.kind,
        terminal_title: session.title,
        fault_count: next,
      })
      return next
    })
    setFaultFlash(true)
    if (faultTimerRef.current !== null) window.clearTimeout(faultTimerRef.current)
    faultTimerRef.current = window.setTimeout(() => {
      faultTimerRef.current = null
      setFaultFlash(false)
    }, 450)
  }, [session.key, session.kind, session.title])

  const cancelPendingTimers = useCallback(() => {
    if (completeTimerRef.current !== null) {
      window.clearTimeout(completeTimerRef.current)
      completeTimerRef.current = null
    }
    if (faultTimerRef.current !== null) {
      window.clearTimeout(faultTimerRef.current)
      faultTimerRef.current = null
    }
  }, [])

  const handleExit = useCallback(() => {
    cancelPendingTimers()
    if (completedRef.current && !deliveredRef.current) {
      deliveredRef.current = true
      onComplete(session.redeemAction)
      return
    }
    onExit()
  }, [cancelPendingTimers, onComplete, onExit, session.redeemAction])

  const finishSuccess = useCallback(() => {
    if (completedRef.current) return
    completedRef.current = true
    playTerminalSfx('grant')
    progressCache.delete(session.key)
    faultCountCache.delete(session.key)
    setGranted(true)
    completeTimerRef.current = window.setTimeout(() => {
      completeTimerRef.current = null
      if (!deliveredRef.current) {
        deliveredRef.current = true
        onComplete(session.redeemAction)
      }
    }, 420)
  }, [onComplete, session.key, session.redeemAction])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        handleExit()
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [handleExit])

  const stencil = CONSOLE_STENCIL[session.kind]

  return (
    <div
      className={`terminal-backdrop ${underFire ? 'under-fire' : ''} ${granted ? 'granted' : ''}`}
      role="dialog"
      aria-modal="true"
      aria-label={`${session.title} field console`}
    >
      {/* Diegetic Bolted Gunmetal Military Field Console Chassis */}
      <div
        ref={chassisRef}
        tabIndex={-1}
        className={`hw-chassis ${faultFlash ? 'fault' : ''} ${underFire ? 'damage-jolt' : ''} ${granted ? 'granted' : ''}`}
        style={{ '--term-accent': session.accentColor, outline: 'none' } as React.CSSProperties}
      >
        {/* Physical Corner Hex Bolts */}
        <span className="hw-bolt tl" aria-hidden="true" />
        <span className="hw-bolt tr" aria-hidden="true" />
        <span className="hw-bolt bl" aria-hidden="true" />
        <span className="hw-bolt br" aria-hidden="true" />

        {/* Top Hazard Caution Seam + Embedded Live Telemetry Bezel */}
        <div className="hw-top-bezel">
          <div className="hw-bezel-group">
            <div className="hw-lamp-housing">
              <span className={`hw-led ${underFire ? 'red blink' : 'green on'}`} />
              <span className="hw-stencil-sm">{underFire ? 'HULL HIT' : 'LIVE LINK'}</span>
            </div>

            <div className="hw-led-clock term-clock tnum" title="Live mission clock — battle continues!">
              {formatLedClock(state.frame)}
            </div>

            {/* Segmented Physical LED Bio-Monitor */}
            <div className={`hw-bio-gauge ${underFire ? 'crit' : ''}`} title="Hero vital telemetry (live)">
              <span className="hw-stencil-xs">VITALS</span>
              <div className="hw-seg-bar">
                {Array.from({ length: 10 }, (_, idx) => (
                  <span
                    key={idx}
                    className={`hw-seg ${idx < hpBarsLit ? (hpBarsLit <= 3 || underFire ? 'red' : hpBarsLit <= 6 ? 'amber' : 'green') : ''}`}
                  />
                ))}
              </div>
              <span className="hw-bio-num tnum">{hero ? hero.hp : 0}</span>
            </div>

            {(activeCaller || activeBreach) && (
              <div className="hw-lamp-housing breach-lamp">
                <span className="hw-led red blink" />
                <span className="hw-stencil-sm">{activeCaller ? 'BREACH FLARE!' : 'BREACH OPEN'}</span>
              </div>
            )}
          </div>

          {/* Physical Red Guarded Disconnect Lever */}
          <button
            type="button"
            className={`hw-abort-switch ${underFire ? 'urgent' : ''}`}
            onClick={handleExit}
            aria-label="Exit terminal"
          >
            <span className="hw-switch-guard" aria-hidden="true" />
            <span className="hw-switch-label">{underFire ? 'DISENGAGE [ESC]' : 'PULL PLUG [ESC]'}</span>
          </button>
        </div>

        <div className="hw-hazard-strip" aria-hidden="true" />

        {/* Recessed Phosphor CRT Monitor Frame */}
        <div className="hw-crt-well">
          <div className={`hw-crt-glass ${faultFlash ? 'static-burst' : ''}`}>
            <div className="hw-crt-scanlines" aria-hidden="true" />
            <div className="hw-crt-vignette" aria-hidden="true" />

            <div className="hw-crt-head">
              <span className="hw-crt-serial tnum">
                {stencil.model} // SEC-{state.seed}
              </span>
              <h2 className="hw-crt-title">{session.title}</h2>
              <p className="hw-crt-sub">{session.subtitle}</p>
            </div>

            <div className="hw-crt-stage" data-fault-count={faultCount}>
              {granted ? (
                <div className="term-granted-banner">
                  <span className="hw-granted-box">ACCESS GRANTED</span>
                  <span className="hw-granted-sub">RELAY LOCKED · RETURNING TO FIELD</span>
                </div>
              ) : session.kind === 'arrow-code' ? (
                <ArrowCipherHardware
                  key={`${session.key}-${faultCount}`}
                  seed={session.seed + faultCount * 131}
                  onFault={triggerFault}
                  onWin={finishSuccess}
                />
              ) : session.kind === 'wire-patch' ? (
                <JunctionBoxHardware
                  key={`${session.key}-${faultCount}`}
                  cacheKey={session.key}
                  seed={session.seed + faultCount * 131}
                  onFault={triggerFault}
                  onWin={finishSuccess}
                />
              ) : session.kind === 'radar-align' ? (
                <DualAxisScopeHardware
                  key={`${session.key}-${faultCount}`}
                  cacheKey={session.key}
                  seed={session.seed + faultCount * 131}
                  onFault={triggerFault}
                  onWin={finishSuccess}
                />
              ) : session.kind === 'signal-diff' ? (
                <RomParityHardware
                  key={`${session.key}-${faultCount}`}
                  cacheKey={session.key}
                  seed={session.seed + faultCount * 131}
                  onFault={triggerFault}
                  onWin={finishSuccess}
                />
              ) : (
                <TurbineSyncHardware
                  key={`${session.key}-${faultCount}`}
                  cacheKey={session.key}
                  seed={session.seed + faultCount * 131}
                  onFault={triggerFault}
                  onWin={finishSuccess}
                />
              )}
            </div>

            <div className={`hw-crt-foot tnum ${faultFlash ? 'fault' : ''}`}>
              {faultFlash ? 'FAULT DETECTED — TERMINAL RESET & RESHUFFLED' : stencil.brief}
            </div>
          </div>
        </div>

        {/* Bottom Metal Chassis Plate: Louvers & Stamped Serial */}
        <div className="hw-bottom-bezel" aria-hidden="true">
          <div className="hw-louvers">
            <span />
            <span />
            <span />
            <span />
            <span />
          </div>
          <span className="hw-stamped-id tnum">VANGUARD ORDNANCE CORPS · FIELD TERMINAL UNIT</span>
          <div className="hw-louvers">
            <span />
            <span />
            <span />
            <span />
            <span />
          </div>
        </div>
      </div>
    </div>
  )
}

/* ============================================================================
   1. STRATAGEM UPLINK CIPHER (2-Stage Directional Sequence: 5 + 7 Arrows)
   ============================================================================ */
function ArrowCipherHardware({
  seed,
  onFault,
  onWin,
}: {
  readonly seed: number
  readonly onFault: () => void
  readonly onWin: () => void
}) {
  const stages = useMemo<readonly (readonly StratagemArrow[])[]>(() => {
    const rng = makePuzzleRng(seed + 101)
    const mk = (len: number) => {
      const out: StratagemArrow[] = []
      for (let i = 0; i < len; i++) {
        // Avoid boring 3x repeats in a row
        let next = ARROWS[rng() % 4]!
        if (i >= 2 && out[i - 1] === next && out[i - 2] === next) {
          next = ARROWS[(ARROWS.indexOf(next) + 1) % 4]!
        }
        out.push(next)
      }
      return out
    }
    return [mk(5), mk(7)]
  }, [seed])

  const [stageIdx, setStageIdx] = useState(0)
  const [cursor, setCursor] = useState(0)
  const seq = stages[stageIdx]!

  const pressDir = useCallback(
    (dir: StratagemArrow) => {
      if (seq[cursor] === dir) {
        const next = cursor + 1
        if (next >= seq.length) {
          if (stageIdx + 1 >= stages.length) {
            setCursor(next)
            onWin()
          } else {
            setStageIdx(stageIdx + 1)
            setCursor(0)
          }
        } else {
          setCursor(next)
        }
      } else {
        onFault()
      }
    },
    [cursor, seq, stageIdx, stages.length, onFault, onWin],
  )

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat) return
      let dir: StratagemArrow | null = null
      if (e.key === 'ArrowUp' || e.key === 'w' || e.key === 'W') dir = 'U'
      else if (e.key === 'ArrowDown' || e.key === 's' || e.key === 'S') dir = 'D'
      else if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') dir = 'L'
      else if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') dir = 'R'
      if (!dir) return
      e.preventDefault()
      e.stopPropagation()
      pressDir(dir)
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [pressDir])

  return (
    <div className="hw-arrow-stage">
      <div className="hw-stage-strip tnum">
        <span className={stageIdx >= 0 ? 'lit' : ''}>CIPHER BLOCK 1/2 {stageIdx > 0 ? '[OK]' : ''}</span>
        <span className={stageIdx >= 1 ? 'lit' : ''}>CIPHER BLOCK 2/2</span>
      </div>

      <div className="hw-arrow-readout" aria-label="Cipher directional sequence">
        {seq.map((dir, i) => (
          <div key={`${stageIdx}-${i}`} className={`hw-arrow-cell ${i < cursor ? 'ok' : i === cursor ? 'cur' : ''}`}>
            <ArrowGlyph dir={dir} size={22} />
          </div>
        ))}
      </div>

      <div className="hw-mech-dpad" role="group" aria-label="Mechanical directional keypad">
        <span />
        <button type="button" className="hw-keycap" onClick={() => pressDir('U')} aria-label="Up">
          <ArrowGlyph dir="U" size={20} />
        </button>
        <span />
        <button type="button" className="hw-keycap" onClick={() => pressDir('L')} aria-label="Left">
          <ArrowGlyph dir="L" size={20} />
        </button>
        <button type="button" className="hw-keycap" onClick={() => pressDir('D')} aria-label="Down">
          <ArrowGlyph dir="D" size={20} />
        </button>
        <button type="button" className="hw-keycap" onClick={() => pressDir('R')} aria-label="Right">
          <ArrowGlyph dir="R" size={20} />
        </button>
      </div>
    </div>
  )
}

/* ============================================================================
   2. ROTARY 6-PIN JUNCTION BOX (Monochrome Brass Shapes + 5s Bus Shift + Short Penalty)
   ============================================================================ */
const BUS_SHIFT_MS = 5000

function shuffleSix(seed: number, prevOrder?: readonly number[]): readonly number[] {
  const rng = makePuzzleRng(seed)
  const arr = [0, 1, 2, 3, 4, 5]
  for (let i = arr.length - 1; i > 0; i--) {
    const j = rng() % (i + 1)
    const tmp = arr[i]!
    arr[i] = arr[j]!
    arr[j] = tmp
  }
  if (arr.filter((v, idx) => v === idx).length > 1) {
    const first = arr.shift()!
    arr.push(first)
  }
  // Ensure the rotor actually changes order from the previous shift
  if (prevOrder && arr.every((v, idx) => v === prevOrder[idx])) {
    const first = arr.shift()!
    arr.push(first)
  }
  return arr
}

function JunctionBoxHardware({
  cacheKey,
  seed,
  onFault,
  onWin,
}: {
  readonly cacheKey: string
  readonly seed: number
  readonly onFault: () => void
  readonly onWin: () => void
}) {
  const leftOrder = useMemo<readonly number[]>(() => shuffleSix(seed + 137), [seed])
  const [shiftCount, setShiftCount] = useState(0)
  const [shiftMsLeft, setShiftMsLeft] = useState(BUS_SHIFT_MS)
  const [shiftPulse, setShiftPulse] = useState(false)
  const [rightOrder, setRightOrder] = useState<readonly number[]>(() => shuffleSix(seed + 202, leftOrder))

  const [matched, setMatched] = useState<number[]>(() => {
    const saved = progressCache.get(cacheKey)
    return Array.isArray(saved) ? (saved as number[]) : []
  })
  const [selected, setSelected] = useState<{ readonly side: 'left' | 'right'; readonly id: number } | null>(null)
  const [sparkAt, setSparkAt] = useState<number | null>(null)

  useEffect(() => {
    progressCache.set(cacheKey, matched)
  }, [cacheKey, matched])

  // Mechanical rotor bus shifts all right-side sockets every 5 seconds!
  useEffect(() => {
    let cycleStart = performance.now()
    let shiftStep = 0
    const iv = window.setInterval(() => {
      const elapsed = performance.now() - cycleStart
      if (elapsed >= BUS_SHIFT_MS) {
        cycleStart = performance.now()
        shiftStep += 1
        const nextShift = shiftStep
        setShiftMsLeft(BUS_SHIFT_MS)
        setShiftCount(nextShift)
        setRightOrder((prev) => shuffleSix(seed + 202 + nextShift * 97, prev))
        setShiftPulse(true)
        window.setTimeout(() => setShiftPulse(false), 260)
      } else {
        setShiftMsLeft(Math.max(0, BUS_SHIFT_MS - elapsed))
      }
    }, 80)
    return () => window.clearInterval(iv)
  }, [seed])

  const handlePlugClick = (side: 'left' | 'right', wireId: number) => {
    if (matched.includes(wireId)) return
    if (selected === null) {
      setSelected({ side, id: wireId })
      return
    }
    if (selected.side === side) {
      setSelected(selected.id === wireId ? null : { side, id: wireId })
      return
    }
    if (selected.id === wireId) {
      const next = [...matched, wireId]
      setMatched(next)
      setSelected(null)
      if (next.length >= CABLE_SPECS.length) onWin()
    } else {
      // Short circuit! Full reset & reshuffle of the entire junction box!
      setSparkAt(wireId)
      setSelected(null)
      setMatched([])
      onFault()
    }
  }

  const rowY = (idx: number) => 20 + idx * 42
  const shiftPct = Math.max(0, Math.min(100, (shiftMsLeft / BUS_SHIFT_MS) * 100))
  const shiftSoon = shiftMsLeft <= 1250

  return (
    <div className="hw-jbox-wrap">
      <div className={`hw-rotor-bar ${shiftSoon ? 'warn' : ''} ${shiftPulse ? 'clunk' : ''}`} data-shift-count={shiftCount}>
        <span className="hw-rotor-lbl tnum">
          {shiftPulse ? 'ROTOR SHIFTING!' : `ROTOR SHIFT ${(shiftMsLeft / 1000).toFixed(1)}s`}
        </span>
        <span className="hw-rotor-track">
          <span style={{ width: `${shiftPct}%` }} />
        </span>
        <span className="hw-rotor-count tnum">{matched.length}/6</span>
      </div>

      <div className={`hw-jbox ${shiftPulse ? 'clunk' : ''}`}>
        <div className="hw-jbox-rail left">
          {leftOrder.map((wireId, idx) => {
            const c = CABLE_SPECS[wireId]!
            const isDone = matched.includes(c.id)
            const isSel = selected?.side === 'left' && selected.id === c.id
            const isTargetable = selected?.side === 'right' && !isDone
            return (
              <button
                key={c.id}
                type="button"
                data-wire-left={c.id}
                className={`hw-plug ${isDone ? 'patched' : ''} ${isSel ? 'armed' : ''} ${isTargetable ? 'targetable' : ''}`}
                disabled={isDone}
                onClick={() => handlePlugClick('left', c.id)}
                aria-label={`Source cable ${idx + 1} (${c.shape})`}
              >
                <span className="hw-cable-sheath" aria-hidden="true" />
                <span className="hw-brass-jack">
                  <SocketShapeGlyph shape={c.shape} />
                </span>
              </button>
            )
          })}
        </div>

        {/* Exposed PCB Cavity with Uniform Braided Copper Conduits */}
        <div className="hw-jbox-cavity">
          <svg className="hw-cable-svg" viewBox="0 0 240 252" preserveAspectRatio="none" aria-hidden="true">
            <path d="M 10 30 H 70 L 90 50 H 230" stroke="rgba(99, 240, 138, 0.08)" strokeWidth="2" fill="none" />
            <path d="M 10 120 H 110 L 130 140 H 230" stroke="rgba(99, 240, 138, 0.08)" strokeWidth="2" fill="none" />
            <path d="M 10 210 H 60 L 84 186 H 230" stroke="rgba(99, 240, 138, 0.08)" strokeWidth="2" fill="none" />
            <circle cx="90" cy="50" r="3" fill="rgba(99, 240, 138, 0.14)" />
            <circle cx="130" cy="140" r="3" fill="rgba(99, 240, 138, 0.14)" />
            <circle cx="84" cy="186" r="3" fill="rgba(99, 240, 138, 0.14)" />

            {matched.map((wireId) => {
              const leftIdx = leftOrder.indexOf(wireId)
              const rightIdx = rightOrder.indexOf(wireId)
              const y1 = rowY(leftIdx)
              const y2 = rowY(rightIdx)
              const sag = 10 + (wireId % 3) * 8
              const d = `M 2 ${y1} C 82 ${y1 + sag}, 158 ${y2 + sag}, 238 ${y2}`
              return (
                <g key={wireId}>
                  <path d={d} fill="none" stroke="rgba(0,0,0,0.72)" strokeWidth="10" strokeLinecap="round" transform="translate(0, 3)" />
                  <path d={d} fill="none" stroke="#a68952" strokeWidth="7" strokeLinecap="round" />
                  <path d={d} fill="none" stroke="#302614" strokeWidth="3" strokeDasharray="5 5" strokeLinecap="round" />
                </g>
              )
            })}

            {selected !== null && (
              <line
                x1={selected.side === 'left' ? 4 : 236}
                y1={rowY(
                  selected.side === 'left' ? leftOrder.indexOf(selected.id) : rightOrder.indexOf(selected.id),
                )}
                x2="120"
                y2={rowY(
                  selected.side === 'left' ? leftOrder.indexOf(selected.id) : rightOrder.indexOf(selected.id),
                )}
                stroke="#e8cf94"
                strokeWidth="3.5"
                strokeDasharray="4 4"
              />
            )}
          </svg>
        </div>

        <div className="hw-jbox-rail right">
          {rightOrder.map((wireId, idx) => {
            const c = CABLE_SPECS[wireId]!
            const isDone = matched.includes(c.id)
            const isSel = selected?.side === 'right' && selected.id === c.id
            const isTargetable = selected?.side === 'left' && !isDone
            const sparking = sparkAt === c.id
            return (
              <button
                key={c.id}
                type="button"
                data-wire-right={c.id}
                data-wire-pos={idx}
                className={`hw-plug right ${isDone ? 'patched' : ''} ${isSel ? 'armed' : ''} ${isTargetable ? 'targetable' : ''} ${sparking ? 'spark' : ''}`}
                disabled={isDone}
                onClick={() => handlePlugClick('right', c.id)}
                aria-label={`Target socket ${idx + 1} (${c.shape})`}
              >
                <span className="hw-brass-jack">
                  <SocketShapeGlyph shape={c.shape} />
                </span>
                <span className="hw-cable-sheath" aria-hidden="true" />
              </button>
            )
          })}
        </div>
      </div>
    </div>
  )
}

/* ============================================================================
   3. DUAL-AXIS RADAR OSCILLOSCOPE (Azimuth 5° + Elevation 5° Harmonic Lock)
   ============================================================================ */
function DualAxisScopeHardware({
  cacheKey,
  seed,
  onFault,
  onWin,
}: {
  readonly cacheKey: string
  readonly seed: number
  readonly onFault: () => void
  readonly onWin: () => void
}) {
  const target = useMemo(() => {
    const rng = makePuzzleRng(seed + 303)
    const az = ((rng() % 64) + 4) * 5 // 20°..335° in 5° steps
    const el = ((rng() % 14) + 2) * 5 // 10°..75° in 5° steps
    return { az, el }
  }, [seed])

  const [stateVal, setStateVal] = useState<{ az: number; el: number }>(() => {
    const saved = progressCache.get(cacheKey)
    if (saved && typeof saved === 'object' && 'az' in saved && 'el' in saved) {
      return saved as { az: number; el: number }
    }
    return { az: 0, el: 45 }
  })

  useEffect(() => {
    progressCache.set(cacheKey, stateVal)
  }, [cacheKey, stateVal])

  const azDiff = Math.min(Math.abs(stateVal.az - target.az), 360 - Math.abs(stateVal.az - target.az))
  const elDiff = Math.abs(stateVal.el - target.el)
  const azScore = Math.max(0, 100 - (azDiff / 180) * 100)
  const elScore = Math.max(0, 100 - (elDiff / 90) * 100)
  const signalPct = Math.round(azScore * 0.65 + elScore * 0.35)
  const azOk = azDiff <= 5
  const elOk = elDiff <= 5
  const locked = (azOk && elOk) || signalPct >= 96

  const adjustAz = useCallback((d: number) => {
    setStateVal((v) => ({ ...v, az: (v.az + d + 360) % 360 }))
  }, [])

  const adjustEl = useCallback((d: number) => {
    setStateVal((v) => ({ ...v, el: Math.max(0, Math.min(90, v.el + d)) }))
  }, [])

  const tryLock = useCallback(() => {
    if (locked) onWin()
    else onFault()
  }, [locked, onWin, onFault])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') {
        e.preventDefault()
        e.stopPropagation()
        adjustAz(-5)
      } else if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') {
        e.preventDefault()
        e.stopPropagation()
        adjustAz(5)
      } else if (e.key === 'ArrowUp' || e.key === 'w' || e.key === 'W') {
        e.preventDefault()
        e.stopPropagation()
        adjustEl(5)
      } else if (e.key === 'ArrowDown' || e.key === 's' || e.key === 'S') {
        e.preventDefault()
        e.stopPropagation()
        adjustEl(-5)
      } else if ((e.key === 'Enter' || e.key === ' ') && !e.repeat) {
        e.preventDefault()
        e.stopPropagation()
        tryLock()
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [adjustAz, adjustEl, tryLock])

  const rad = ((stateVal.az - 90) * Math.PI) / 180
  const beamX = 72 + Math.cos(rad) * 56
  const beamY = 72 + Math.sin(rad) * 56
  const targetRad = ((target.az - 90) * Math.PI) / 180
  const echoX = 72 + Math.cos(targetRad) * 44
  const echoY = 72 + Math.sin(targetRad) * 44
  // Faint phosphor signal blip appears on the scope when sweeping near the target bearing (stronger as you close in!)
  const echoOpacity = azDiff <= 50 ? Math.max(0.22, 1 - azDiff / 58) : 0.12

  // Live phosphor waveform points: jitter shrinks to zero as signal approaches 100%
  const wavePath = useMemo(() => {
    const noiseAmp = Math.max(0, (100 - signalPct) * 0.22)
    let d = 'M 0 24'
    for (let x = 0; x <= 180; x += 6) {
      const base = Math.sin((x / 180) * Math.PI * 4 + stateVal.az * 0.08) * (6 + (signalPct / 100) * 12)
      const jitter = Math.sin(x * 1.7 + stateVal.el) * noiseAmp
      d += ` L ${x} ${(24 + base + jitter).toFixed(1)}`
    }
    return d
  }, [signalPct, stateVal.az, stateVal.el])

  return (
    <div className="hw-radar-rig">
      <div className="hw-radar-top">
        <div className="hw-ppi-wrap">
          <svg width={144} height={144} viewBox="0 0 144 144" aria-label={`Radar Azimuth ${stateVal.az} degrees`}>
            <circle cx="72" cy="72" r="64" fill="#04110b" stroke="#226845" strokeWidth="2" />
            <circle cx="72" cy="72" r="42" fill="none" stroke="#184730" strokeWidth="1" strokeDasharray="2 3" />
            <circle cx="72" cy="72" r="20" fill="none" stroke="#184730" strokeWidth="1" />
            <line x1="72" y1="8" x2="72" y2="136" stroke="#184730" strokeWidth="1" />
            <line x1="8" y1="72" x2="136" y2="72" stroke="#184730" strokeWidth="1" />
            <circle cx={echoX} cy={echoY} r={azOk ? 7 : 5} fill="none" stroke="#63f08a" strokeWidth="1.5" opacity={echoOpacity} />
            <circle cx={echoX} cy={echoY} r="2.2" fill="#63f08a" opacity={echoOpacity} />
            <line x1="72" y1="72" x2={beamX} y2={beamY} stroke={azOk ? '#63f08a' : '#ffb838'} strokeWidth="3" />
            <circle cx={beamX} cy={beamY} r="4.5" fill={azOk ? '#63f08a' : '#ffb838'} />
          </svg>
          <span className="hw-scope-tag tnum">AZ {stateVal.az}°</span>
        </div>

        <div className="hw-osc-col">
          <div className="hw-osc-screen">
            <svg width="100%" height="48" viewBox="0 0 180 48" preserveAspectRatio="none" aria-hidden="true">
              <line x1="0" y1="24" x2="180" y2="24" stroke="#173e2b" strokeWidth="1" />
              <path d={wavePath} fill="none" stroke={locked ? '#63f08a' : '#4de8ff'} strokeWidth="2" />
            </svg>
            <div className="hw-osc-readout tnum">
              <span className={azOk ? 'ok' : ''}>AZ {Math.round(azScore)}%</span>
              <span>GAIN {signalPct}%</span>
              <span className={elOk ? 'ok' : ''}>EL {Math.round(elScore)}% ({stateVal.el}°)</span>
            </div>
          </div>

          <div className="hw-axis-controls">
            <div className="hw-axis-row">
              <span className={`hw-axis-lbl ${azOk ? 'ok' : ''}`}>AZ</span>
              <button type="button" className="hw-knurl-btn" onClick={() => adjustAz(-15)}>-15</button>
              <button type="button" className="hw-knurl-btn" onClick={() => adjustAz(-5)}>-5</button>
              <button type="button" className="hw-knurl-btn" onClick={() => adjustAz(5)}>+5</button>
              <button type="button" className="hw-knurl-btn" onClick={() => adjustAz(15)}>+15</button>
            </div>
            <div className="hw-axis-row">
              <span className={`hw-axis-lbl ${elOk ? 'ok' : ''}`}>EL</span>
              <button type="button" className="hw-knurl-btn" onClick={() => adjustEl(-10)}>-10</button>
              <button type="button" className="hw-knurl-btn" onClick={() => adjustEl(-5)}>-5</button>
              <button type="button" className="hw-knurl-btn" onClick={() => adjustEl(5)}>+5</button>
              <button type="button" className="hw-knurl-btn" onClick={() => adjustEl(10)}>+10</button>
            </div>
          </div>
        </div>
      </div>

      <button type="button" className={`hw-engage-btn ${locked ? 'armed' : ''}`} onClick={tryLock}>
        {locked ? 'ENGAGE DISH LOCK [SPACE]' : `ALIGN AZ & EL (${signalPct}%)`}
      </button>
    </div>
  )
}

/* ============================================================================
   4. ROM PARITY MATRIX (5x5 Subtle Pixel Corruption Scan — 4 Anomalies + Revert)
   ============================================================================ */
function RomParityHardware({
  cacheKey,
  seed,
  onFault,
  onWin,
}: {
  readonly cacheKey: string
  readonly seed: number
  readonly onFault: () => void
  readonly onWin: () => void
}) {
  const puzzle = useMemo(() => {
    const rng = makePuzzleRng(seed + 404)
    const refGrid: number[] = []
    for (let i = 0; i < 25; i++) refGrid.push(rng() % 8)
    const diffIndices: number[] = []
    while (diffIndices.length < 4) {
      const idx = rng() % 25
      if (!diffIndices.includes(idx)) diffIndices.push(idx)
    }
    // Flip each corrupted cell to its mirror-pair glyph (0<->1, 2<->3, 4<->5, 6<->7) for subtle optical challenge!
    const liveGrid = refGrid.map((v, idx) => (diffIndices.includes(idx) ? v ^ 1 : v))
    return { refGrid, liveGrid, diffIndices }
  }, [seed])

  const [found, setFound] = useState<number[]>(() => {
    const saved = progressCache.get(cacheKey)
    return Array.isArray(saved) ? (saved as number[]) : []
  })

  useEffect(() => {
    progressCache.set(cacheKey, found)
  }, [cacheKey, found])

  const tapCell = (idx: number) => {
    if (found.includes(idx)) return
    if (puzzle.diffIndices.includes(idx)) {
      const next = [...found, idx]
      setFound(next)
      if (next.length >= puzzle.diffIndices.length) onWin()
    } else {
      onFault()
    }
  }

  return (
    <div className="hw-rom-wrap">
      <div className="hw-stage-strip tnum">
        <span className="lit">PARITY FAULTS PURGED: {found.length} / {puzzle.diffIndices.length}</span>
      </div>
      <div className="hw-rom-pair">
        <div className="hw-rom-bank">
          <span className="hw-rom-lbl">CLEAN ROM</span>
          <div className="hw-rom-grid">
            {puzzle.refGrid.map((code, idx) => (
              <div key={idx} className={`hw-rom-cell ${found.includes(idx) ? 'ok' : ''}`}>
                <RomGlyph code={code} />
              </div>
            ))}
          </div>
        </div>
        <div className="hw-rom-bank">
          <span className="hw-rom-lbl hot">LIVE BUS (PURGE 4)</span>
          <div className="hw-rom-grid">
            {puzzle.liveGrid.map((code, idx) => {
              const isOk = found.includes(idx)
              const isCorrupt = puzzle.diffIndices.includes(idx)
              return (
                <button
                  key={idx}
                  type="button"
                  data-diff-cell={idx}
                  data-diff-anomaly={isCorrupt ? '1' : '0'}
                  className={`hw-rom-cell tap ${isOk ? 'ok' : ''}`}
                  onClick={() => tapCell(idx)}
                  aria-label={`Live bus cell ${idx + 1}`}
                >
                  <RomGlyph code={isOk ? puzzle.refGrid[idx]! : code} />
                </button>
              )
            })}
          </div>
        </div>
      </div>
    </div>
  )
}

/* ============================================================================
   5. TURBINE IGNITION SYNC (4 Accelerating Narrowing Channels + Slip-Back Penalty)
   ============================================================================ */
function TurbineSyncHardware({
  cacheKey,
  seed,
  onFault,
  onWin,
}: {
  readonly cacheKey: string
  readonly seed: number
  readonly onFault: () => void
  readonly onWin: () => void
}) {
  const channels = useMemo(() => {
    const rng = makePuzzleRng(seed + 505)
    const widths = [18, 14, 11, 9]
    const speeds = [0.95, 1.2, 1.48, 1.75]
    return [0, 1, 2, 3].map((i) => {
      const w = widths[i]!
      const start = 14 + (rng() % (72 - w))
      return { id: i, start, end: start + w, speed: speeds[i]! }
    })
  }, [seed])

  const [lockedCount, setLockedCount] = useState<number>(() => {
    const saved = progressCache.get(cacheKey)
    return typeof saved === 'number' ? saved : 0
  })
  const [cursorPct, setCursorPct] = useState(50)
  const cursorRef = useRef(50)

  useEffect(() => {
    progressCache.set(cacheKey, lockedCount)
  }, [cacheKey, lockedCount])

  useEffect(() => {
    if (lockedCount >= channels.length) return
    let raf = 0
    const ch = channels[lockedCount]!
    const t0 = performance.now()
    const tick = (now: number) => {
      const elapsed = (now - t0) / 1000
      const phase = (elapsed * ch.speed) % 2
      const norm = phase <= 1 ? phase : 2 - phase
      const pct = 3 + norm * 94
      cursorRef.current = pct
      setCursorPct(pct)
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [lockedCount, channels])

  const attemptLock = useCallback(() => {
    if (lockedCount >= channels.length) return
    const ch = channels[lockedCount]!
    const pos = cursorRef.current
    if (pos >= ch.start - 1.5 && pos <= ch.end + 1.5) {
      const next = lockedCount + 1
      setLockedCount(next)
      if (next >= channels.length) onWin()
    } else {
      onFault()
    }
  }, [lockedCount, channels, onWin, onFault])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat) return
      if (e.key === ' ' || e.key === 'Enter') {
        e.preventDefault()
        e.stopPropagation()
        attemptLock()
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [attemptLock])

  const curChannel = lockedCount < channels.length ? channels[lockedCount]! : null
  const curHot = curChannel !== null && cursorPct >= curChannel.start - 1.5 && cursorPct <= curChannel.end + 1.5

  return (
    <div className="hw-sync-wrap">
      <div className="hw-sync-rack">
        {channels.map((ch, idx) => {
          const isDone = idx < lockedCount
          const isCur = idx === lockedCount
          const pos = isDone ? (ch.start + ch.end) / 2 : isCur ? cursorPct : 6
          const hot = isCur && pos >= ch.start - 1.5 && pos <= ch.end + 1.5
          return (
            <div key={ch.id} className={`hw-sync-ch ${isDone ? 'ok' : isCur ? 'cur' : ''}`}>
              <span className="hw-sync-id tnum">T-0{idx + 1}</span>
              <div className="hw-sync-slot">
                <span className={`hw-sync-window ${hot ? 'hot' : ''}`} style={{ left: `${ch.start}%`, width: `${ch.end - ch.start}%` }} />
                <span className={`hw-sync-needle ${isDone ? 'ok' : hot ? 'hot' : ''}`} style={{ left: `${pos}%` }} />
              </div>
              <span className="hw-sync-led-txt tnum">{isDone ? 'LOCK' : isCur ? 'SYNC' : 'IDLE'}</span>
            </div>
          )
        })}
      </div>

      <button type="button" className={`hw-engage-btn ${curHot ? 'armed' : ''}`} onClick={attemptLock}>
        {curHot ? 'SLAM IGNITION LOCK [SPACE]' : `WAIT FOR GREEN BAND (CH ${Math.min(4, lockedCount + 1)}/4)`}
      </button>
    </div>
  )
}
