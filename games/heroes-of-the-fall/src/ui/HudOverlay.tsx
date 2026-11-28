import { useEffect, useRef } from 'react'
import type { PlanetThemeId } from '../catalog'
import { FOG_EXPLORED, FOG_VISIBLE } from '../sim/fogOfWar'
import { MAP_TILES_H, MAP_TILES_W, WORLD_H, WORLD_W, type GeneratedSector } from '../sim/sectorGen'
import type { HeroesFallState } from '../sim/step'
import {
  HERO_CHASSIS,
  MAX_CHARGE,
  SIM_TICK_RATE,
  STRATAGEM_BY_ID,
  type HeroChassisId,
  type StratagemId,
} from '../sim/stratagems'
import type { DragTargetPreview } from '../render/BattleCanvas'
import { BiomeIcon, BrandMark, ChassisIcon, HudIcon, StratagemIcon } from './Icons'
import { TutorialOverlay } from './TutorialOverlay'

interface HudOverlayProps {
  readonly state: HeroesFallState
  readonly sector: GeneratedSector
  readonly cameraRef: React.MutableRefObject<{ x: number; y: number; zoom: number; shake: number; manualUntil: number }>
  readonly canvasRef: React.MutableRefObject<HTMLCanvasElement | null>
  readonly theme: PlanetThemeId
  readonly chassis: HeroChassisId
  readonly paused: boolean
  readonly zoom: number
  readonly armedSlot: number | null
  readonly dragPreview: DragTargetPreview | null
  /** Active tutorial step (0-based), or null when the guide is closed. */
  readonly tutorialStep: number | null
  readonly onSelectTheme: (t: PlanetThemeId) => void
  readonly onSelectChassis: (c: HeroChassisId) => void
  readonly onTogglePause: () => void
  readonly onCycleZoom: () => void
  readonly onRestart: () => void
  readonly onArmSlot: (slot: number | null) => void
  readonly onStartCardDrag: (slot: number, stratagemId: StratagemId, e: React.PointerEvent) => void
  readonly onPeekMinimap: (wx: number, wy: number) => void
  readonly onOpenTutorial: () => void
  readonly onTutorialNext: () => void
  readonly onTutorialBack: () => void
  readonly onTutorialSkip: () => void
}

const BIOME_BUTTONS: ReadonlyArray<{ readonly id: PlanetThemeId; readonly label: string }> = [
  { id: 'temperate', label: 'Frontier' },
  { id: 'tundra', label: 'Tundra' },
  { id: 'volcanic', label: 'Ashlands' },
  { id: 'desert', label: 'Sun-Dunes' },
]

const ROLE_LABEL: Record<string, string> = {
  orbital: 'ORBITAL',
  defense: 'DEFENSE',
  reinforce: 'REINFORCE',
  tactical: 'TACTICAL',
}

/** Strip the textual friendly-fire suffix. The card shows a custom hazard icon instead. */
function cleanBadge(badge: string): string {
  return badge.replace(/\s*\u00b7\s*FF!?/i, '').trim()
}

function formatSeconds(ticks: number): string {
  return (ticks / SIM_TICK_RATE).toFixed(0)
}

function formatClock(frames: number): string {
  const total = Math.floor(frames / SIM_TICK_RATE)
  const m = Math.floor(total / 60)
  const s = total % 60
  return `${m}:${s < 10 ? '0' : ''}${s}`
}

export function HudOverlay({
  state,
  sector,
  cameraRef,
  canvasRef,
  theme,
  chassis,
  paused,
  zoom,
  armedSlot,
  dragPreview,
  tutorialStep,
  onSelectTheme,
  onSelectChassis,
  onTogglePause,
  onCycleZoom,
  onRestart,
  onArmSlot,
  onStartCardDrag,
  onPeekMinimap,
  onOpenTutorial,
  onTutorialNext,
  onTutorialBack,
  onTutorialSkip,
}: HudOverlayProps) {
  const minimapRef = useRef<HTMLCanvasElement | null>(null)
  const seat0 = state.seats[0]!
  const chargeUnits = seat0.charge / 100
  const chargeWhole = Math.floor(chargeUnits)
  const nextDef = STRATAGEM_BY_ID[seat0.cycle[0]]
  const purged = 3 - state.monolithsRemaining
  const extractTotal = 45 * SIM_TICK_RATE
  const extractPct = Math.max(0, Math.min(100, ((extractTotal - state.extractTicksLeft) / extractTotal) * 100))
  const ended = state.phase === 'victory' || state.phase === 'defeat'

  // Render crisp Fog-of-War Minimap (Warcraft II / Dune II inspired)
  useEffect(() => {
    const c = minimapRef.current
    if (!c) return
    const ctx = c.getContext('2d')
    if (!ctx) return
    ctx.imageSmoothingEnabled = false

    const imgData = ctx.createImageData(MAP_TILES_W, MAP_TILES_H)
    const d = imgData.data
    for (let ty = 0; ty < MAP_TILES_H; ty++) {
      for (let tx = 0; tx < MAP_TILES_W; tx++) {
        const ti = ty * MAP_TILES_W + tx
        const fv = state.fogLive[ti] ?? 0
        const pi = ti * 4
        if (fv === 0) {
          d[pi] = 7
          d[pi + 1] = 7
          d[pi + 2] = 15
          d[pi + 3] = 255
        } else {
          const walkable = sector.walkable[ti]
          const elev = sector.elevation[ti]
          const dim = fv === FOG_EXPLORED ? 0.46 : 1.0
          const r = walkable ? (elev ? 128 : 56) : 34
          const g = walkable ? (elev ? 108 : 96) : 78
          const b = walkable ? (elev ? 82 : 62) : 124
          d[pi] = Math.round(r * dim)
          d[pi + 1] = Math.round(g * dim)
          d[pi + 2] = Math.round(b * dim)
          d[pi + 3] = 255
        }
      }
    }
    ctx.putImageData(imgData, 0, 0)

    for (const st of state.structures) {
      if (st.destroyed) continue
      if (st.kind === 'monolith') {
        ctx.fillStyle = '#e066ff'
        ctx.fillRect((st.x >> 3) - 1, (st.y >> 3) - 1, 3, 3)
      } else if (st.kind === 'watchtower') {
        ctx.fillStyle = st.team === 'ally' ? '#5ee88d' : '#cfd8e8'
        ctx.fillRect((st.x >> 3) - 1, (st.y >> 3) - 1, 2, 2)
      }
    }
    ctx.fillStyle = '#ffd24c'
    ctx.fillRect((sector.extractionPad.x >> 3) - 1, (sector.extractionPad.y >> 3) - 1, 3, 3)

    for (const u of state.units) {
      const tx = (u.xFx >> 8) >> 3
      const ty = (u.yFx >> 8) >> 3
      if (u.team === 'eldritch' && state.fogLive[ty * MAP_TILES_W + tx] !== FOG_VISIBLE) continue
      ctx.fillStyle = u.team === 'ally' ? (u.kind === 'hero' ? '#62f2ff' : '#4fe085') : '#ff4d6d'
      ctx.fillRect(tx, ty, u.kind === 'hero' || u.twoLayer ? 2 : 1, u.kind === 'hero' || u.twoLayer ? 2 : 1)
    }

    const cam = cameraRef.current
    const mainC = canvasRef.current
    if (mainC) {
      const vw = mainC.width / cam.zoom / 8
      const vh = mainC.height / cam.zoom / 8
      ctx.strokeStyle = 'rgba(255,255,255,0.85)'
      ctx.lineWidth = 1
      ctx.strokeRect(cam.x / 8 - vw / 2 + 0.5, cam.y / 8 - vh / 2 + 0.5, vw, vh)
    }
  }, [state, sector, cameraRef, canvasRef])

  const handleMinimapClick = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect()
    const wx = ((e.clientX - rect.left) / rect.width) * WORLD_W
    const wy = ((e.clientY - rect.top) / rect.height) * WORLD_H
    onPeekMinimap(wx, wy)
  }

  const objective = (() => {
    if (state.phase === 'extracting') {
      return (
        <div className="objective extracting" title="Hold the golden Extraction Pad">
          <HudIcon name="extract" size={14} className="obj-icon" />
          <span className="obj-label">EXTRACT</span>
          <span className="obj-value tnum">{formatSeconds(state.extractTicksLeft)}s</span>
          <span className="obj-progress">
            <span style={{ width: `${extractPct}%` }} />
          </span>
        </div>
      )
    }
    if (ended) {
      return (
        <div className={`objective ${state.phase}`}>
          <HudIcon name={state.phase === 'victory' ? 'check' : 'skull'} size={14} className="obj-icon" />
          <span className="obj-label">{state.phase === 'victory' ? 'EXTRACTED' : 'SQUAD LOST'}</span>
        </div>
      )
    }
    return (
      <div className="objective" title="Purge 3 Rift Monoliths">
        <HudIcon name="monolith-eye" size={14} className="obj-icon" />
        <span className="obj-label hide-xs">MONOLITHS</span>
        <span className="obj-pips" aria-hidden="true">
          {[0, 1, 2].map((i) => (
            <span key={i} className={`obj-pip ${i < purged ? 'on' : ''}`} />
          ))}
        </span>
        <span className="obj-value tnum">{purged}/3</span>
      </div>
    )
  })()

  return (
    <div className="hud-root">
      {/* ---------------- Top Tactical Strip ---------------- */}
      <header className="hud-top">
        <div className="hud-left">
          <div className="brand" title="Heroes of the Fall">
            <span className="brand-mark">
              <BrandMark size={18} />
            </span>
            <span className="brand-text">
              <span className="brand-name">HEROES OF THE FALL</span>
              <span className="brand-sub">RIFT SECTOR #{state.seed}</span>
            </span>
          </div>
          {objective}
          <div className={`stat threat t${state.threatLevel}`} title={`Threat level ${state.threatLevel}`}>
            <HudIcon name="threat" size={12} />
            <span className="stat-label hide-sm">THREAT</span>
            <span className="stat-value tnum">{state.threatLevel}</span>
          </div>
          <div className="stat reinforce" title="Reinforce charges">
            <HudIcon name="reinforce" size={12} />
            <span className="stat-label hide-sm">REINF</span>
            <span className="stat-value tnum">{state.reinforceCharges}</span>
          </div>
          <div className="stat kills" title="Eldritch purged">
            <HudIcon name="kills" size={12} />
            <span className="stat-label hide-sm">KILLS</span>
            <span className="stat-value tnum">{state.totalEldritchSlain}</span>
          </div>
        </div>

        <div className="hud-controls">
          <div className="seg" role="group" aria-label="Biome">
            {BIOME_BUTTONS.map((b) => (
              <button
                key={b.id}
                type="button"
                className={`seg-btn ${theme === b.id ? 'active' : ''}`}
                onClick={() => onSelectTheme(b.id)}
                title={`Biome: ${b.label}`}
                aria-pressed={theme === b.id}
              >
                <BiomeIcon theme={b.id} size={14} />
                {theme === b.id && <span className="seg-label">{b.label}</span>}
              </button>
            ))}
          </div>
          <div className="seg" role="group" aria-label="Hero chassis">
            {HERO_CHASSIS.map((ch) => (
              <button
                key={ch.id}
                type="button"
                className={`seg-btn ${chassis === ch.id ? 'active' : ''}`}
                style={{ '--chassis-accent': ch.accent } as React.CSSProperties}
                onClick={() => onSelectChassis(ch.id)}
                title={`${ch.name}: ${ch.perk}`}
                aria-pressed={chassis === ch.id}
              >
                <ChassisIcon id={ch.id} size={14} />
                {chassis === ch.id && <span className="seg-label">{ch.name.split(' ')[1]}</span>}
              </button>
            ))}
          </div>
          <div className="ctl-group">
            <button type="button" className="ctl-btn" onClick={onCycleZoom} title="Cycle zoom">
              <HudIcon name="zoom" size={14} />
              <span className="tnum ctl-zoom">{zoom}x</span>
            </button>
            <button
              type="button"
              className={`ctl-btn ${paused ? 'active' : ''}`}
              onClick={onTogglePause}
              title={paused ? 'Resume (Space)' : 'Pause (Space)'}
              aria-label={paused ? 'Resume' : 'Pause'}
            >
              <HudIcon name={paused ? 'play' : 'pause'} size={14} />
            </button>
            <button
              type="button"
              className={`ctl-btn ${tutorialStep !== null ? 'active' : ''}`}
              onClick={onOpenTutorial}
              title="Replay tactical guide"
            >
              <HudIcon name="guide" size={14} />
              <span className="ctl-text">Guide</span>
            </button>
            <button type="button" className="ctl-btn redeploy" onClick={onRestart} title="Redeploy to a new sector">
              <HudIcon name="redeploy" size={14} />
              <span className="ctl-text">Redeploy</span>
            </button>
          </div>
        </div>
      </header>

      {/* ---------------- Middle Layer: Minimap + Briefing ---------------- */}
      <div className="hud-mid">
        <div className="minimap-wrap" title="Tap minimap to peek through explored sector">
          <span className="bracket tl" />
          <span className="bracket tr" />
          <span className="bracket bl" />
          <span className="bracket br" />
          <div className="minimap-head">
            <span>SECTOR RADAR</span>
            <span className="tnum">{formatClock(state.frame)}</span>
          </div>
          <canvas
            ref={minimapRef}
            width={MAP_TILES_W}
            height={MAP_TILES_H}
            className="minimap-canvas"
            onPointerDown={handleMinimapClick}
          />
          <div className="minimap-legend">
            <span className="legend-item">
              <i className="pip hero" />
              Hero
            </span>
            <span className="legend-item">
              <i className="pip monolith" />
              Monolith
            </span>
            <span className="legend-item">
              <i className="pip extract" />
              Extract
            </span>
          </div>
        </div>

        {paused && !ended && (
          <div className="paused-flag">
            <HudIcon name="pause" size={12} />
            PAUSED
          </div>
        )}

        {tutorialStep !== null && !ended && (
          <TutorialOverlay step={tutorialStep} onNext={onTutorialNext} onBack={onTutorialBack} onSkip={onTutorialSkip} />
        )}

        {ended && (
          <div className="debrief-backdrop">
            <div className={`debrief ${state.phase}`} role="dialog" aria-label="Mission debrief">
              <span className="bracket tl" />
              <span className="bracket tr" />
              <span className="bracket bl" />
              <span className="bracket br" />
              <div className="debrief-emblem">
                <HudIcon name={state.phase === 'victory' ? 'extract' : 'skull'} size={30} />
              </div>
              <span className="debrief-kicker">MISSION DEBRIEF / SECTOR #{state.seed}</span>
              <h2>{state.phase === 'victory' ? 'EXTRACTION SUCCESSFUL' : 'SQUAD LOST IN THE FALL'}</h2>
              <p className="debrief-sub">
                {state.phase === 'victory'
                  ? 'The Hollow Choir falls silent. Your squad lifts off the golden pad.'
                  : 'The Rift claims the sector. Recall the fleet and drop again.'}
              </p>
              <div className="debrief-stats">
                <div className="dstat">
                  <HudIcon name="monolith-eye" size={14} />
                  <span className="dstat-value tnum">{purged}/3</span>
                  <span className="dstat-label">Monoliths</span>
                </div>
                <div className="dstat">
                  <HudIcon name="kills" size={14} />
                  <span className="dstat-value tnum">{state.totalEldritchSlain}</span>
                  <span className="dstat-label">Purged</span>
                </div>
                <div className="dstat">
                  <HudIcon name="drop" size={14} />
                  <span className="dstat-value tnum">{seat0.stratagemsDropped}</span>
                  <span className="dstat-label">Stratagems</span>
                </div>
                <div className={`dstat ${seat0.friendlyFireHits > 0 ? 'warn' : ''}`}>
                  <HudIcon name="hazard" size={14} />
                  <span className="dstat-value tnum">{seat0.friendlyFireHits}</span>
                  <span className="dstat-label">Friendly Fire</span>
                </div>
                <div className="dstat">
                  <HudIcon name="timer" size={14} />
                  <span className="dstat-value tnum">{formatClock(state.frame)}</span>
                  <span className="dstat-label">Mission Time</span>
                </div>
                <div className="dstat">
                  <HudIcon name="threat" size={14} />
                  <span className="dstat-value tnum">T{state.threatLevel}</span>
                  <span className="dstat-label">Final Threat</span>
                </div>
              </div>
              <button type="button" className="deploy-btn" onClick={onRestart}>
                <HudIcon name="redeploy" size={14} />
                Redeploy New Sector
              </button>
            </div>
          </div>
        )}
      </div>

      {/* ---------------- Bottom Stratagem Card Dock ---------------- */}
      <footer className="clash-dock">
        <span className="bracket tl" />
        <span className="bracket tr" />
        <div className="dock-hint">
          <span>Tap map to march</span>
          <span className="dock-sep" />
          <span>Drag a card onto the field</span>
          <span className="dock-sep hide-xs" />
          <span className="hide-xs">Keys 1-4</span>
        </div>

        <div className="card-row">
          <div
            className="next-card"
            style={{ '--card-accent': nextDef.accentColor } as React.CSSProperties}
            title={`Next in deck: ${nextDef.name}`}
          >
            <span className="next-label">NEXT</span>
            <StratagemIcon id={nextDef.id} size={18} className="next-emblem" />
            <span className="next-cost tnum">{nextDef.chargeCost}</span>
          </div>

          {seat0.hand.map((sid, idx) => {
            const def = STRATAGEM_BY_ID[sid]
            const cdTicks = seat0.cardCooldowns[sid] ?? 0
            const cdPct = cdTicks > 0 ? Math.min(100, (cdTicks / def.cooldownTicks) * 100) : 0
            const canAfford = seat0.charge >= def.chargeCost * 100
            const onCooldown = cdTicks > 0
            const ready = !onCooldown && canAfford
            const isDragging = dragPreview?.slotIndex === idx
            const isSelected = armedSlot === idx || isDragging
            const lethal = def.friendlyFire === 'lethal'

            return (
              <button
                key={`${idx}-${sid}`}
                type="button"
                className={[
                  'strat-card',
                  ready ? 'ready' : 'locked',
                  !canAfford && !onCooldown ? 'poor' : '',
                  isSelected ? 'selected' : '',
                  isDragging ? 'dragging' : '',
                  lethal ? 'danger-ff' : '',
                ].join(' ')}
                style={{ '--card-accent': def.accentColor } as React.CSSProperties}
                onPointerDown={(e) => {
                  if (!ready) return
                  onStartCardDrag(idx, sid, e)
                }}
                onClick={() => {
                  if (!ready) return
                  onArmSlot(armedSlot === idx ? null : idx)
                }}
                title={`${def.name}: ${def.summary}`}
                aria-label={`${def.name}, cost ${def.chargeCost}${lethal ? ', friendly fire hazard' : ''}`}
              >
                <span className="card-sheen" />
                <span className="card-hotkey tnum">{idx + 1}</span>
                <span className="card-cost tnum">{def.chargeCost}</span>
                {lethal && (
                  <span className="card-ff" title="Friendly fire: lethal to allies">
                    <HudIcon name="hazard" size={11} />
                  </span>
                )}
                <span className="card-emblem">
                  <StratagemIcon id={def.id} size={24} />
                </span>
                <span className="card-title">{def.shortName}</span>
                <span className="card-meta">
                  <span className="card-badge">{cleanBadge(def.badge) || ROLE_LABEL[def.category]}</span>
                </span>
                <span className="card-delay tnum">
                  <HudIcon name="timer" size={9} />
                  {(def.calldownTicks / SIM_TICK_RATE).toFixed(1)}s
                </span>
                {onCooldown && (
                  <span className="card-cd-curtain" style={{ height: `${cdPct}%` }}>
                    <span className="card-cd-text tnum">{formatSeconds(cdTicks)}s</span>
                  </span>
                )}
              </button>
            )
          })}
        </div>

        <div className="charge-bar-wrap" title="Orbital Charge">
          <div className="charge-orb">
            <HudIcon name="charge" size={10} className="charge-orb-bolt" />
            <span className="tnum">{chargeWhole}</span>
          </div>
          <div className="charge-track" aria-label={`Orbital charge ${chargeWhole} of 10`}>
            {Array.from({ length: MAX_CHARGE / 100 }, (_, i) => {
              const fill = Math.max(0, Math.min(1, chargeUnits - i))
              return (
                <span key={i} className={`charge-seg ${fill >= 1 ? 'full' : ''}`}>
                  <span className="charge-seg-fill" style={{ width: `${fill * 100}%` }} />
                </span>
              )
            })}
          </div>
          <span className="charge-label hide-xs">
            <span className="tnum">{chargeWhole}/10</span> CHARGE
          </span>
        </div>
      </footer>
    </div>
  )
}
