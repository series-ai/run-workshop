import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { playTerminalSfx } from '../audio'
import type { HeroesFallState, RedeemActionId, TerminalMiniGameKind } from '../sim/step'
import { SIM_TICK_RATE, type StratagemArrow } from '../sim/stratagems'
import { recordGameEvent } from '../telemetry'
import { ArrowGlyph } from './Icons'
import { PixelPlot, type Plot } from './PixelPlot'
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

/** One glyph on an 8 x 8 grid. One glyph pixel is `unit` CSS pixels. */
function PixelGlyph({ rows, unit = 2 }: { readonly rows: readonly string[]; readonly unit?: number }) {
  const d = rows.flatMap((row, y) => [...row].flatMap((c, x) => (c === '#' ? [`M${x} ${y}h1v1h-1z`] : []))).join('')
  return (
    <svg width={8 * unit} height={8 * unit} viewBox="0 0 8 8" shapeRendering="crispEdges" aria-hidden="true">
      <path d={d} fill="currentColor" />
    </svg>
  )
}

/** Brass plug shapes. The shape alone identifies the plug, so color vision is not necessary. */
const SOCKET_ROWS: Record<(typeof CABLE_SPECS)[number]['shape'], readonly string[]> = {
  tri: ['...##...', '...##...', '..####..', '..####..', '.######.', '.######.', '########', '########'],
  dia: ['...##...', '..####..', '.######.', '########', '########', '.######.', '..####..', '...##...'],
  cir: ['..####..', '.######.', '##....##', '##.##.##', '##.##.##', '##....##', '.######.', '..####..'],
  sqr: ['........', '.######.', '.######.', '.######.', '.######.', '.######.', '.######.', '........'],
  hex: ['..####..', '.######.', '.######.', '########', '########', '.######.', '.######.', '..####..'],
  crs: ['..####..', '..####..', '########', '########', '########', '########', '..####..', '..####..'],
}

function SocketShapeGlyph({ shape }: { readonly shape: (typeof CABLE_SPECS)[number]['shape'] }) {
  return <PixelGlyph rows={SOCKET_ROWS[shape]} />
}

/** The eight glyphs of the 5x5 ROM matrix. They come in four pairs that look almost the same. */
const ROM_ROWS: readonly (readonly string[])[] = [
  ['###..#..', '###.....', '###.....', '........', '........', '.....###', '.....###', '.....###'],
  ['#....###', '.....###', '.....###', '........', '........', '###.....', '###.....', '###.....'],
  ['##.#....', '##.#....', '...#....', '########', '...#....', '...#....', '...#....', '........'],
  ['...#....', '...#....', '...#....', '########', '...#....', '...#.##.', '...#.##.', '........'],
  ['########', '........', '........', '#####...', '........', '........', '########', '........'],
  ['########', '........', '........', '...#####', '........', '........', '########', '........'],
  ['...#....', '..#.#...', '.#.#.#..', '#..#..#.', '.#...#..', '..#.#...', '...#....', '........'],
  ['...#....', '..#.#...', '.#...#..', '#.##..#.', '.#...#..', '..#.#...', '...#....', '........'],
]

function RomGlyph({ code }: { readonly code: number }) {
  const rows = ROM_ROWS[code]
  if (!rows) throw new Error(`The ROM matrix has no glyph ${code}`)
  return <PixelGlyph rows={rows} unit={3} />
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

  const drawCables = useCallback(
    (plot: Plot) => {
      const { w, h } = plot
      const rowY = (idx: number) => ((idx + 0.5) * h) / CABLE_SPECS.length
      for (const [from, to, bend] of [[0.12, 0.2, 0.35], [0.48, 0.56, 0.5], [0.83, 0.74, 0.3]] as const) {
        const x = w * bend
        plot.line(4, h * from, x, h * from, 1, '#23502f')
        plot.line(x, h * from, x, h * to, 1, '#23502f')
        plot.line(x, h * to, w - 4, h * to, 1, '#23502f')
        plot.dot(x, h * to, 3, '#23502f')
      }
      for (const wireId of matched) {
        const y0 = rowY(leftOrder.indexOf(wireId))
        const y1 = rowY(rightOrder.indexOf(wireId))
        const sag = 4 + (wireId % 3) * 4
        const at = (x: number): number => {
          const t = x / w
          return y0 + (y1 - y0) * t * t * (3 - 2 * t) + Math.sin(t * Math.PI) * sag
        }
        for (let x = 0; x < w; x++) plot.dot(x, at(x), 5, '#12101c')
        for (let x = 0; x < w; x++) plot.dot(x, at(x), 3, (x >> 2) % 2 === 0 ? '#be6d46' : '#4a382a')
      }
      if (selected) {
        const y = rowY((selected.side === 'left' ? leftOrder : rightOrder).indexOf(selected.id))
        const x = selected.side === 'left' ? 0 : w - 1
        plot.line(x, y, w / 2, y, 2, '#ffbe38', 3)
      }
    },
    [matched, leftOrder, rightOrder, selected],
  )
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
          <PixelPlot className="hw-cable-svg" draw={drawCables} />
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

  const drawScope = useCallback(
    (plot: Plot) => {
      const c = 36
      const polar = (az: number, r: number): readonly [number, number] => {
        const a = ((az - 90) * Math.PI) / 180
        return [c + Math.cos(a) * r, c + Math.sin(a) * r]
      }
      plot.disc(c, c, 32, '#12101c')
      plot.ring(c, c, 10, '#23502f')
      plot.ring(c, c, 21, '#23502f', 16)
      plot.line(c, 4, c, 68, 1, '#23502f')
      plot.line(4, c, 68, c, 1, '#23502f')
      plot.ring(c, c, 32, '#45934a')
      // The echo becomes brighter when the beam comes near the bearing of the target.
      const [ex, ey] = polar(target.az, 22)
      const echo = azOk ? '#8ecb48' : azDiff <= 50 ? '#45934a' : '#23502f'
      plot.ring(ex, ey, azOk ? 4 : 3, echo)
      plot.dot(ex, ey, 1, echo)
      const [bx, by] = polar(stateVal.az, 28)
      const beam = azOk ? '#8ecb48' : '#ffbe38'
      plot.line(c, c, bx, by, 2, beam)
      plot.disc(bx, by, 2, beam)
    },
    [stateVal.az, target.az, azOk, azDiff],
  )

  // The noise on the wave goes to zero when the signal comes to 100%.
  const drawWave = useCallback(
    (plot: Plot) => {
      const mid = plot.h / 2
      const noise = Math.max(0, (100 - signalPct) * 0.11)
      const at = (i: number): number =>
        mid + Math.sin((i / 30) * Math.PI * 4 + stateVal.az * 0.08) * (3 + (signalPct / 100) * 6) + Math.sin(i * 10.2 + stateVal.el) * noise
      plot.line(0, mid, plot.w, mid, 1, '#23502f')
      for (let i = 0; i < 30; i++) plot.line((i * plot.w) / 30, at(i), ((i + 1) * plot.w) / 30, at(i + 1), 1, locked ? '#8ecb48' : '#62c4ff')
    },
    [signalPct, stateVal.az, stateVal.el, locked],
  )

  return (
    <div className="hw-radar-rig">
      <div className="hw-radar-top">
        <div className="hw-ppi-wrap">
          <PixelPlot className="hw-ppi" label={`Radar Azimuth ${stateVal.az} degrees`} draw={drawScope} />
          <span className="hw-scope-tag tnum">AZ {stateVal.az}°</span>
        </div>

        <div className="hw-osc-col">
          <div className="hw-osc-screen">
            <PixelPlot className="hw-wave" draw={drawWave} />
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
