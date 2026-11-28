import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { HeroesFallState, RedeemActionId, TerminalMiniGameKind } from '../sim/step'
import { SIM_TICK_RATE, type StratagemArrow } from '../sim/stratagems'
import { ArrowGlyph, HudIcon } from './Icons'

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
  readonly onComplete: (redeemAction: RedeemActionId) => void
  readonly onExit: () => void
}

/** Deterministic small PRNG for puzzle generation (UI-only, pure integer LCG). */
function makePuzzleRng(seed: number): () => number {
  let s = (seed * 2654435761 + 1013904223) >>> 0
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0
    return s
  }
}

const ARROWS: readonly StratagemArrow[] = ['U', 'D', 'L', 'R']

const WIRE_SPECS = [
  { id: 0, label: 'BUS-A', color: '#ffd24c', shape: 'tri' },
  { id: 1, label: 'BUS-B', color: '#5fe7ff', shape: 'dia' },
  { id: 2, label: 'BUS-C', color: '#5ee88d', shape: 'cir' },
  { id: 3, label: 'BUS-D', color: '#e066ff', shape: 'sqr' },
] as const

const GAME_META: Record<TerminalMiniGameKind, { readonly tag: string; readonly hint: string }> = {
  'arrow-code': {
    tag: 'UPLINK SEQUENCE',
    hint: 'Use Arrow Keys / WASD or tap the D-Pad below. Battle continues live!',
  },
  'wire-patch': {
    tag: 'CIRCUIT PATCH',
    hint: 'Tap a left terminal pin, then tap its matching color & symbol pin on the right.',
  },
  'radar-align': {
    tag: 'DISH ALIGNMENT',
    hint: 'Steer dish with A/D, Arrow Keys, or buttons until Signal reaches 100%, then LOCK.',
  },
  'signal-diff': {
    tag: 'CORRUPTION SCAN',
    hint: 'Compare REFERENCE vs LIVE FEED and tap the 3 corrupted cells on the right.',
  },
  'freq-lock': {
    tag: 'FREQUENCY LOCK',
    hint: 'Press SPACE or tap LOCK CHANNEL when the glowing cursor passes through the green band.',
  },
}

function formatClock(frames: number): string {
  const total = Math.floor(frames / SIM_TICK_RATE)
  const m = Math.floor(total / 60)
  const s = total % 60
  return `${m}:${s < 10 ? '0' : ''}${s}`
}

/** Crisp SVG geometric symbol so Circuit Patch wires are 100% colorblind-accessible. */
function WireShapeGlyph({ shape }: { readonly shape: 'tri' | 'dia' | 'cir' | 'sqr' }) {
  return (
    <svg width={12} height={12} viewBox="0 0 12 12" aria-hidden="true">
      {shape === 'tri' && <path d="M6 1.5 10.5 10H1.5z" fill="currentColor" />}
      {shape === 'dia' && <path d="M6 1 11 6 6 11 1 6z" fill="currentColor" />}
      {shape === 'cir' && <circle cx="6" cy="6" r="4.2" fill="currentColor" />}
      {shape === 'sqr' && <rect x="2" y="2" width="8" height="8" rx="1" fill="currentColor" />}
    </svg>
  )
}

/** Crisp 4x4 pixel-art telemetry glyph for the Corruption Scan (Spot the Difference) grid. */
function TelemetryCellGlyph({ code }: { readonly code: number }) {
  return (
    <svg width={24} height={24} viewBox="0 0 16 16" aria-hidden="true">
      {code === 0 && (
        <>
          <rect x="3" y="3" width="4" height="4" fill="currentColor" />
          <rect x="9" y="9" width="4" height="4" fill="currentColor" />
        </>
      )}
      {code === 1 && (
        <>
          <rect x="2" y="7" width="12" height="2" fill="currentColor" />
          <rect x="7" y="2" width="2" height="12" fill="currentColor" />
        </>
      )}
      {code === 2 && <path d="M8 2 14 8 8 14 2 8z" fill="none" stroke="currentColor" strokeWidth="2" />}
      {code === 3 && (
        <>
          <rect x="3" y="3" width="10" height="2" fill="currentColor" />
          <rect x="3" y="7" width="6" height="2" fill="currentColor" />
          <rect x="3" y="11" width="10" height="2" fill="currentColor" />
        </>
      )}
      {code === 4 && (
        <>
          <circle cx="8" cy="8" r="4.5" fill="none" stroke="currentColor" strokeWidth="2" />
          <rect x="7" y="7" width="2" height="2" fill="currentColor" />
        </>
      )}
      {code === 5 && <path d="M3 12 8 3l5 9z" fill="none" stroke="currentColor" strokeWidth="2" />}
    </svg>
  )
}

/** Session-scoped partial progress cache so ducking out to fight enemies keeps your progress! */
const progressCache = new Map<string, unknown>()

export function clearTerminalProgressCache(): void {
  progressCache.clear()
}

export function TerminalOverlay({ session, state, onComplete, onExit }: TerminalOverlayProps) {
  const [granted, setGranted] = useState(false)
  const [errorFlash, setErrorFlash] = useState(false)
  const completedRef = useRef(false)

  // Live Battle Telemetry while inside the full-screen terminal!
  const seat0 = state.seats[0]
  const hero = seat0 ? state.units.find((u) => u.id === seat0.heroUnitId && u.hp > 0) : undefined
  const heroHpPct = hero ? Math.max(0, Math.min(100, Math.round((hero.hp / Math.max(1, hero.maxHp)) * 100))) : 0
  const underFire = hero ? state.frame - hero.lastDamagedFrame <= 45 : true
  const activeCaller = state.units.find((u) => u.team === 'eldritch' && (u.breachCastTicks ?? 0) > 0)
  const activeBreach = state.breaches[0] ?? null

  const triggerError = useCallback(() => {
    setErrorFlash(true)
    window.setTimeout(() => setErrorFlash(false), 260)
  }, [])

  const finishSuccess = useCallback(() => {
    if (completedRef.current) return
    completedRef.current = true
    progressCache.delete(session.key)
    setGranted(true)
    window.setTimeout(() => {
      onComplete(session.redeemAction)
    }, 380)
  }, [onComplete, session.key, session.redeemAction])

  // Escape always exits immediately so players never feel trapped while under fire!
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        onExit()
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [onExit])

  const meta = GAME_META[session.kind]

  return (
    <div
      className={`terminal-backdrop ${underFire ? 'under-fire' : ''} ${granted ? 'granted' : ''}`}
      role="dialog"
      aria-modal="true"
      aria-label={`${session.title} tactical terminal`}
    >
      {/* Live Battle Telemetry Strip (Battle continues live underneath!) */}
      <div className="term-live-bar">
        <div className="term-live-left">
          <span className="term-live-pill">
            <span className="term-live-dot" />
            LIVE BATTLE
          </span>
          <span className="term-clock tnum">{formatClock(state.frame)}</span>
          <div className={`term-hp-meter ${underFire ? 'warn' : ''}`} title="Your Hero HP (battle continues live!)">
            <HudIcon name="hero" size={12} />
            <span className="term-hp-track">
              <span style={{ width: `${heroHpPct}%` }} />
            </span>
            <span className="term-hp-val tnum">{hero ? `${hero.hp}/${hero.maxHp}` : 'DOWN'}</span>
          </div>
          {underFire && <span className="term-alert-badge">UNDER FIRE!</span>}
          {activeCaller && <span className="term-alert-badge breach">BREACH CALL-IN!</span>}
          {!activeCaller && activeBreach && <span className="term-alert-badge breach">BREACH ACTIVE</span>}
        </div>
        <button
          type="button"
          className={`term-exit-btn ${underFire ? 'urgent' : ''}`}
          onClick={onExit}
        >
          <HudIcon name="close" size={13} />
          <span>{underFire ? 'UNDER FIRE — EXIT [ESC]' : 'EXIT TERMINAL [ESC]'}</span>
        </button>
      </div>

      {/* Main Tactical CRT Console */}
      <div
        className={`term-console ${errorFlash ? 'shake' : ''} ${granted ? 'granted' : ''}`}
        style={{ '--term-accent': session.accentColor } as React.CSSProperties}
      >
        <span className="bracket tl" />
        <span className="bracket tr" />
        <span className="bracket bl" />
        <span className="bracket br" />

        <div className="term-header">
          <span className="term-kicker">
            <HudIcon name="terminal" size={12} />
            {meta.tag} · SECTOR #{state.seed}
          </span>
          <h2 className="term-title">{session.title}</h2>
          <p className="term-sub">{session.subtitle}</p>
        </div>

        <div className="term-body">
          {granted ? (
            <div className="term-granted-banner">
              <HudIcon name="check" size={34} />
              <span>UPLINK CONFIRMED — ACTIVATING POI</span>
            </div>
          ) : session.kind === 'arrow-code' ? (
            <ArrowCodeGame
              seed={session.seed}
              onError={triggerError}
              onWin={finishSuccess}
            />
          ) : session.kind === 'wire-patch' ? (
            <WirePatchGame
              cacheKey={session.key}
              seed={session.seed}
              onError={triggerError}
              onWin={finishSuccess}
            />
          ) : session.kind === 'radar-align' ? (
            <RadarAlignGame
              cacheKey={session.key}
              seed={session.seed}
              onError={triggerError}
              onWin={finishSuccess}
            />
          ) : session.kind === 'signal-diff' ? (
            <SignalDiffGame
              cacheKey={session.key}
              seed={session.seed}
              onError={triggerError}
              onWin={finishSuccess}
            />
          ) : (
            <FreqLockGame
              cacheKey={session.key}
              seed={session.seed}
              onError={triggerError}
              onWin={finishSuccess}
            />
          )}
        </div>

        <div className="term-footer">
          <span>{meta.hint}</span>
        </div>
      </div>
    </div>
  )
}

/* ============================================================================
   MINI-GAME 1: STRATAGEM UPLINK (Helldivers Directional Arrow Sequence)
   ============================================================================ */
function ArrowCodeGame({
  seed,
  onError,
  onWin,
}: {
  readonly seed: number
  readonly onError: () => void
  readonly onWin: () => void
}) {
  const sequence = useMemo<readonly StratagemArrow[]>(() => {
    const rng = makePuzzleRng(seed + 101)
    const seq: StratagemArrow[] = []
    for (let i = 0; i < 6; i++) {
      seq.push(ARROWS[rng() % 4]!)
    }
    return seq
  }, [seed])

  const [cursor, setCursor] = useState(0)

  const pressDir = useCallback(
    (dir: StratagemArrow) => {
      if (sequence[cursor] === dir) {
        const next = cursor + 1
        setCursor(next)
        if (next >= sequence.length) onWin()
      } else {
        setCursor(0)
        onError()
      }
    },
    [cursor, sequence, onError, onWin],
  )

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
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
    <div className="mg-arrow-wrap">
      <div className="mg-arrow-seq" aria-label="Directional uplink code">
        {sequence.map((dir, i) => (
          <div
            key={i}
            className={`mg-arrow-slot ${i < cursor ? 'done' : i === cursor ? 'active' : ''}`}
          >
            <ArrowGlyph dir={dir} size={24} />
          </div>
        ))}
      </div>

      <div className="mg-dpad" role="group" aria-label="Directional pad">
        <span />
        <button type="button" className="mg-dpad-btn" onClick={() => pressDir('U')} aria-label="Up">
          <ArrowGlyph dir="U" size={22} />
        </button>
        <span />
        <button type="button" className="mg-dpad-btn" onClick={() => pressDir('L')} aria-label="Left">
          <ArrowGlyph dir="L" size={22} />
        </button>
        <button type="button" className="mg-dpad-btn" onClick={() => pressDir('D')} aria-label="Down">
          <ArrowGlyph dir="D" size={22} />
        </button>
        <button type="button" className="mg-dpad-btn" onClick={() => pressDir('R')} aria-label="Right">
          <ArrowGlyph dir="R" size={22} />
        </button>
      </div>
    </div>
  )
}

/* ============================================================================
   MINI-GAME 2: CIRCUIT PATCH (Connect 4 Color + Symbol Coded Wires)
   ============================================================================ */
function WirePatchGame({
  cacheKey,
  seed,
  onError,
  onWin,
}: {
  readonly cacheKey: string
  readonly seed: number
  readonly onError: () => void
  readonly onWin: () => void
}) {
  const rightOrder = useMemo<readonly number[]>(() => {
    const rng = makePuzzleRng(seed + 202)
    const arr = [0, 1, 2, 3]
    for (let i = arr.length - 1; i > 0; i--) {
      const j = rng() % (i + 1)
      const tmp = arr[i]!
      arr[i] = arr[j]!
      arr[j] = tmp
    }
    // Guarantee non-trivial routing (not all straight across)
    if (arr.every((v, idx) => v === idx)) {
      const tmp = arr[0]!
      arr[0] = arr[2]!
      arr[2] = tmp
    }
    return arr
  }, [seed])

  const [matched, setMatched] = useState<number[]>(() => {
    const saved = progressCache.get(cacheKey)
    return Array.isArray(saved) ? (saved as number[]) : []
  })
  const [selectedLeft, setSelectedLeft] = useState<number | null>(null)

  useEffect(() => {
    progressCache.set(cacheKey, matched)
  }, [cacheKey, matched])

  const handleRightTap = (wireId: number) => {
    if (selectedLeft === null || matched.includes(wireId)) return
    if (selectedLeft === wireId) {
      const next = [...matched, wireId]
      setMatched(next)
      setSelectedLeft(null)
      if (next.length >= WIRE_SPECS.length) onWin()
    } else {
      setSelectedLeft(null)
      onError()
    }
  }

  const rowY = (idx: number) => 28 + idx * 54

  return (
    <div className="mg-wire-board">
      <div className="mg-wire-col">
        {WIRE_SPECS.map((w, idx) => {
          const isDone = matched.includes(w.id)
          const isSel = selectedLeft === w.id
          return (
            <button
              key={w.id}
              type="button"
              data-wire-left={w.id}
              className={`mg-wire-pin ${isDone ? 'done' : ''} ${isSel ? 'selected' : ''}`}
              style={{ '--wire-color': w.color } as React.CSSProperties}
              disabled={isDone}
              onClick={() => setSelectedLeft(isSel ? null : w.id)}
              aria-label={`Left ${w.label} pin ${idx + 1}`}
            >
              <WireShapeGlyph shape={w.shape} />
              <span className="tnum">{w.label}</span>
            </button>
          )
        })}
      </div>

      <svg className="mg-wire-svg" viewBox="0 0 220 220" preserveAspectRatio="none" aria-hidden="true">
        {matched.map((wireId) => {
          const leftIdx = wireId
          const rightIdx = rightOrder.indexOf(wireId)
          const y1 = rowY(leftIdx)
          const y2 = rowY(rightIdx)
          const color = WIRE_SPECS[wireId]!.color
          return (
            <g key={wireId}>
              <path
                d={`M 4 ${y1} C 85 ${y1}, 135 ${y2}, 216 ${y2}`}
                fill="none"
                stroke={color}
                strokeWidth="7"
                strokeLinecap="round"
                opacity="0.28"
              />
              <path
                d={`M 4 ${y1} C 85 ${y1}, 135 ${y2}, 216 ${y2}`}
                fill="none"
                stroke={color}
                strokeWidth="3.5"
                strokeLinecap="round"
              />
            </g>
          )
        })}
      </svg>

      <div className="mg-wire-col">
        {rightOrder.map((wireId, idx) => {
          const w = WIRE_SPECS[wireId]!
          const isDone = matched.includes(w.id)
          return (
            <button
              key={w.id}
              type="button"
              data-wire-right={w.id}
              className={`mg-wire-pin right ${isDone ? 'done' : ''} ${selectedLeft !== null && !isDone ? 'primed' : ''}`}
              style={{ '--wire-color': w.color } as React.CSSProperties}
              disabled={isDone}
              onClick={() => handleRightTap(w.id)}
              aria-label={`Right ${w.label} pin ${idx + 1}`}
            >
              <span className="tnum">{w.label}</span>
              <WireShapeGlyph shape={w.shape} />
            </button>
          )
        })}
      </div>
    </div>
  )
}

/* ============================================================================
   MINI-GAME 3: DISH ALIGNMENT (Helldivers Radar Tower Compass Dial)
   ============================================================================ */
function RadarAlignGame({
  cacheKey,
  seed,
  onError,
  onWin,
}: {
  readonly cacheKey: string
  readonly seed: number
  readonly onError: () => void
  readonly onWin: () => void
}) {
  const targetDeg = useMemo(() => {
    const rng = makePuzzleRng(seed + 303)
    return ((rng() % 20) + 2) * 15 // 30°..315° in 15° steps (never starts already locked at 0°)
  }, [seed])

  const [angle, setAngle] = useState<number>(() => {
    const saved = progressCache.get(cacheKey)
    return typeof saved === 'number' ? saved : 0
  })

  useEffect(() => {
    progressCache.set(cacheKey, angle)
  }, [cacheKey, angle])

  const diff = Math.min(Math.abs(angle - targetDeg), 360 - Math.abs(angle - targetDeg))
  const signalPct = Math.max(8, Math.round(100 - (diff / 180) * 100))
  const isLocked = diff <= 15

  const steer = useCallback((delta: number) => {
    setAngle((a) => (a + delta + 360) % 360)
  }, [])

  const tryLock = useCallback(() => {
    if (isLocked) onWin()
    else onError()
  }, [isLocked, onWin, onError])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') {
        e.preventDefault()
        e.stopPropagation()
        steer(-15)
      } else if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') {
        e.preventDefault()
        e.stopPropagation()
        steer(15)
      } else if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault()
        e.stopPropagation()
        tryLock()
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [steer, tryLock])

  const rad = ((angle - 90) * Math.PI) / 180
  const beamX = 80 + Math.cos(rad) * 62
  const beamY = 80 + Math.sin(rad) * 62

  return (
    <div className="mg-radar-wrap">
      <div className="mg-radar-dial">
        <svg width={160} height={160} viewBox="0 0 160 160" aria-label={`Radar bearing ${angle} degrees`}>
          <circle cx="80" cy="80" r="68" fill="rgba(6, 14, 24, 0.9)" stroke="rgba(95, 231, 255, 0.28)" strokeWidth="2" />
          <circle cx="80" cy="80" r="44" fill="none" stroke="rgba(95, 231, 255, 0.14)" strokeWidth="1" strokeDasharray="3 4" />
          <line x1="80" y1="12" x2="80" y2="148" stroke="rgba(95, 231, 255, 0.12)" strokeWidth="1" />
          <line x1="12" y1="80" x2="148" y2="80" stroke="rgba(95, 231, 255, 0.12)" strokeWidth="1" />
          <line
            x1="80"
            y1="80"
            x2={beamX}
            y2={beamY}
            stroke={isLocked ? '#5ee88d' : '#5fe7ff'}
            strokeWidth="4"
            strokeLinecap="round"
          />
          <circle cx={beamX} cy={beamY} r="5.5" fill={isLocked ? '#5ee88d' : '#ffd24c'} />
          <circle cx="80" cy="80" r="6" fill="#0d1826" stroke={isLocked ? '#5ee88d' : '#5fe7ff'} strokeWidth="2" />
        </svg>
        <span className="mg-radar-deg tnum">{angle}°</span>
      </div>

      <div className="mg-radar-meter">
        <div className="mg-radar-meter-head">
          <span>SIGNAL STRENGTH</span>
          <span className={`tnum ${isLocked ? 'ok' : ''}`}>
            {signalPct}% {isLocked ? '· LOCKED' : ''}
          </span>
        </div>
        <div className="mg-radar-bar">
          <span className={isLocked ? 'ok' : ''} style={{ width: `${signalPct}%` }} />
        </div>
      </div>

      <div className="mg-radar-controls">
        <button type="button" className="mg-ctrl-btn" onClick={() => steer(-15)} aria-label="Rotate left 15 degrees">
          <ArrowGlyph dir="L" size={14} />
          -15°
        </button>
        <button
          type="button"
          className={`mg-lock-btn ${isLocked ? 'ready' : ''}`}
          onClick={tryLock}
        >
          <HudIcon name="check" size={14} />
          LOCK SIGNAL
        </button>
        <button type="button" className="mg-ctrl-btn" onClick={() => steer(15)} aria-label="Rotate right 15 degrees">
          +15°
          <ArrowGlyph dir="R" size={14} />
        </button>
      </div>
    </div>
  )
}

/* ============================================================================
   MINI-GAME 4: CORRUPTION SCAN (Spot the 3 Differences in 4x4 Pixel Telemetry)
   ============================================================================ */
function SignalDiffGame({
  cacheKey,
  seed,
  onError,
  onWin,
}: {
  readonly cacheKey: string
  readonly seed: number
  readonly onError: () => void
  readonly onWin: () => void
}) {
  const puzzle = useMemo(() => {
    const rng = makePuzzleRng(seed + 404)
    const refGrid: number[] = []
    for (let i = 0; i < 16; i++) refGrid.push(rng() % 6)
    const diffIndices: number[] = []
    while (diffIndices.length < 3) {
      const idx = rng() % 16
      if (!diffIndices.includes(idx)) diffIndices.push(idx)
    }
    const liveGrid = refGrid.map((v, idx) => (diffIndices.includes(idx) ? (v + 1 + (rng() % 4)) % 6 : v))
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
      onError()
    }
  }

  return (
    <div className="mg-diff-wrap">
      <div className="mg-diff-status tnum">
        ANOMALIES PURGED: <b>{found.length} / {puzzle.diffIndices.length}</b>
      </div>
      <div className="mg-diff-boards">
        <div className="mg-diff-panel">
          <span className="mg-diff-label">REFERENCE</span>
          <div className="mg-diff-grid ref">
            {puzzle.refGrid.map((code, idx) => (
              <div key={idx} className={`mg-diff-cell ${found.includes(idx) ? 'purged' : ''}`}>
                <TelemetryCellGlyph code={code} />
              </div>
            ))}
          </div>
        </div>

        <div className="mg-diff-panel">
          <span className="mg-diff-label live">LIVE FEED (TAP 3 DIFFS)</span>
          <div className="mg-diff-grid live">
            {puzzle.liveGrid.map((code, idx) => {
              const isPurged = found.includes(idx)
              const isCorrupt = puzzle.diffIndices.includes(idx)
              return (
                <button
                  key={idx}
                  type="button"
                  data-diff-cell={idx}
                  data-diff-anomaly={isCorrupt ? '1' : '0'}
                  className={`mg-diff-cell btn ${isPurged ? 'purged' : ''}`}
                  onClick={() => tapCell(idx)}
                  aria-label={`Live cell ${idx + 1}`}
                >
                  <TelemetryCellGlyph code={isPurged ? puzzle.refGrid[idx]! : code} />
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
   MINI-GAME 5: FREQUENCY LOCK (3-Channel Oscillating Timing Calibration)
   ============================================================================ */
function FreqLockGame({
  cacheKey,
  seed,
  onError,
  onWin,
}: {
  readonly cacheKey: string
  readonly seed: number
  readonly onError: () => void
  readonly onWin: () => void
}) {
  const channels = useMemo(() => {
    const rng = makePuzzleRng(seed + 505)
    return [0, 1, 2].map((i) => {
      const start = 18 + (rng() % 52) // 18..69%
      const width = 22 - i * 2 // 22%, 20%, 18%
      const speed = 0.72 + i * 0.18
      return { id: i, start, end: start + width, speed }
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
      // Smooth triangle wave between 4% and 96%
      const phase = (elapsed * ch.speed) % 2
      const norm = phase <= 1 ? phase : 2 - phase
      const pct = 4 + norm * 92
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
    if (pos >= ch.start - 2 && pos <= ch.end + 2) {
      const next = lockedCount + 1
      setLockedCount(next)
      if (next >= channels.length) onWin()
    } else {
      onError()
    }
  }, [lockedCount, channels, onWin, onError])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === ' ' || e.key === 'Enter') {
        e.preventDefault()
        e.stopPropagation()
        attemptLock()
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [attemptLock])

  return (
    <div className="mg-freq-wrap">
      <div className="mg-freq-list">
        {channels.map((ch, idx) => {
          const isDone = idx < lockedCount
          const isCur = idx === lockedCount
          const lockedMid = (ch.start + ch.end) / 2
          const pos = isDone ? lockedMid : isCur ? cursorPct : 8
          const inBand = isCur && pos >= ch.start - 2 && pos <= ch.end + 2
          return (
            <div key={ch.id} className={`mg-freq-row ${isDone ? 'done' : isCur ? 'active' : ''}`}>
              <span className="mg-freq-id tnum">CH-0{idx + 1}</span>
              <div className="mg-freq-track">
                <span
                  className={`mg-freq-band ${inBand ? 'hot' : ''}`}
                  style={{ left: `${ch.start}%`, width: `${ch.end - ch.start}%` }}
                />
                <span
                  className={`mg-freq-cursor ${isDone ? 'done' : inBand ? 'hot' : ''}`}
                  style={{ left: `${pos}%` }}
                />
              </div>
              <span className="mg-freq-state tnum">{isDone ? 'LOCK' : isCur ? 'LIVE' : 'WAIT'}</span>
            </div>
          )
        })}
      </div>

      <button type="button" className="mg-lock-btn ready" onClick={attemptLock}>
        <HudIcon name="check" size={15} />
        LOCK CHANNEL [SPACE]
      </button>
    </div>
  )
}
