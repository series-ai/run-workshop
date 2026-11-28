import { useEffect, useRef } from 'react'
import type { PlanetThemeId } from '../catalog'
import { FOG_EXPLORED, FOG_VISIBLE } from '../sim/fogOfWar'
import { MAP_TILES_H, MAP_TILES_W, WORLD_H, WORLD_W, type GeneratedSector } from '../sim/sectorGen'
import type { HeroesFallState } from '../sim/step'
import {
  HERO_CHASSIS,
  MAX_CHARGE,
  STRATAGEM_BY_ID,
  type HeroChassisId,
  type StratagemId,
} from '../sim/stratagems'
import type { DragTargetPreview } from '../render/BattleCanvas'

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
  readonly onSelectTheme: (t: PlanetThemeId) => void
  readonly onSelectChassis: (c: HeroChassisId) => void
  readonly onTogglePause: () => void
  readonly onCycleZoom: () => void
  readonly onRestart: () => void
  readonly onArmSlot: (slot: number | null) => void
  readonly onStartCardDrag: (slot: number, stratagemId: StratagemId, e: React.PointerEvent) => void
  readonly onPeekMinimap: (wx: number, wy: number) => void
}

const BIOME_BUTTONS: ReadonlyArray<{ readonly id: PlanetThemeId; readonly label: string }> = [
  { id: 'temperate', label: 'Frontier' },
  { id: 'tundra', label: 'Tundra' },
  { id: 'volcanic', label: 'Ashlands' },
  { id: 'desert', label: 'Sun-Dunes' },
]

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
  onSelectTheme,
  onSelectChassis,
  onTogglePause,
  onCycleZoom,
  onRestart,
  onArmSlot,
  onStartCardDrag,
  onPeekMinimap,
}: HudOverlayProps) {
  const minimapRef = useRef<HTMLCanvasElement | null>(null)
  const seat0 = state.seats[0]!
  const chargeWhole = Math.floor(seat0.charge / 100)
  const chargePct = (seat0.charge / MAX_CHARGE) * 100
  const nextDef = STRATAGEM_BY_ID[seat0.cycle[0]]

  // Render crisp Fog-of-War Minimap (Warcraft II / Dune II inspired!)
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
          d[pi] = 8
          d[pi + 1] = 8
          d[pi + 2] = 18
          d[pi + 3] = 255
        } else {
          const walkable = sector.walkable[ti]
          const elev = sector.elevation[ti]
          const dim = fv === FOG_EXPLORED ? 0.48 : 1.0
          let r = walkable ? (elev ? 128 : 56) : 34
          let g = walkable ? (elev ? 108 : 96) : 78
          let b = walkable ? (elev ? 82 : 62) : 124
          d[pi] = Math.round(r * dim)
          d[pi + 1] = Math.round(g * dim)
          d[pi + 2] = Math.round(b * dim)
          d[pi + 3] = 255
        }
      }
    }
    ctx.putImageData(imgData, 0, 0)

    // Monoliths (pulsing magenta squares) & Extraction Pad (gold)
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

    // Units (visible Eldritch red/teal, allies cyan/gold)
    for (const u of state.units) {
      const tx = (u.xFx >> 8) >> 3
      const ty = (u.yFx >> 8) >> 3
      if (u.team === 'eldritch' && state.fogLive[ty * MAP_TILES_W + tx] !== FOG_VISIBLE) continue
      ctx.fillStyle = u.team === 'ally' ? (u.kind === 'hero' ? '#62f2ff' : '#4fe085') : '#ff4d6d'
      ctx.fillRect(tx, ty, u.kind === 'hero' || u.twoLayer ? 2 : 1, u.kind === 'hero' || u.twoLayer ? 2 : 1)
    }

    // Current viewport box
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

  return (
    <div className="hud-root">
      {/* Top Compact Tactical Strip */}
      <header className="hud-top">
        <div className="hud-brand">
          <span className="brand-badge">HEROES OF THE FALL</span>
          <span className="objective-pill">
            {state.phase === 'extracting'
              ? `EXTRACT ${(state.extractTicksLeft / 30).toFixed(0)}s`
              : state.phase === 'victory'
                ? 'EXTRACTION COMPLETE'
                : state.phase === 'defeat'
                  ? 'SQUAD WIPED'
                  : `MONOLITHS ${3 - state.monolithsRemaining}/3`}
          </span>
          <span className="stat-chip">T{state.threatLevel}</span>
          <span className="stat-chip">REF {state.reinforceCharges}</span>
          <span className="stat-chip">KILLS {state.totalEldritchSlain}</span>
        </div>

        <div className="hud-controls">
          <div className="pill-group hide-sm">
            {BIOME_BUTTONS.map((b) => (
              <button
                key={b.id}
                className={`mini-btn ${theme === b.id ? 'active' : ''}`}
                onClick={() => onSelectTheme(b.id)}
              >
                {b.label}
              </button>
            ))}
          </div>
          <div className="pill-group hide-md">
            {HERO_CHASSIS.map((ch) => (
              <button
                key={ch.id}
                className={`mini-btn ${chassis === ch.id ? 'active' : ''}`}
                onClick={() => onSelectChassis(ch.id)}
              >
                {ch.name.split(' ')[1]}
              </button>
            ))}
          </div>
          <button className="mini-btn" onClick={onCycleZoom}>
            {zoom}×
          </button>
          <button className="mini-btn" onClick={onTogglePause}>
            {paused ? 'Resume' : 'Pause'}
          </button>
          <button className="mini-btn" onClick={onRestart}>
            Drop New
          </button>
        </div>
      </header>

      {/* Top-Right Fog-of-War Minimap */}
      <div className="minimap-wrap" title="Tap minimap to peek through explored sector">
        <canvas
          ref={minimapRef}
          width={MAP_TILES_W}
          height={MAP_TILES_H}
          className="minimap-canvas"
          onPointerDown={handleMinimapClick}
        />
        <div className="minimap-footer">
          <span>4P CO-OP SYNCPLAY</span>
          <span>#{state.seed}</span>
        </div>
      </div>

      {/* Victory / Defeat Banner */}
      {(state.phase === 'victory' || state.phase === 'defeat') && (
        <div className="end-banner">
          <h2>{state.phase === 'victory' ? 'EXTRACTION SUCCESSFUL' : 'SQUAD LOST IN THE FALL'}</h2>
          <p>
            Eldritch Purged: <strong>{state.totalEldritchSlain}</strong> · Stratagems Dropped:{' '}
            <strong>{seat0.stratagemsDropped}</strong> · Friendly Fire: <strong>{seat0.friendlyFireHits}</strong>
          </p>
          <button className="deploy-btn" onClick={onRestart}>
            Redeploy New Sector
          </button>
        </div>
      )}

      {/* Bottom Clash Royale-Style Stratagem Card Hand + Orbital Charge Bar */}
      <footer className="clash-dock">
        <div className="dock-hint">
          Tap map to march Hero · Drag a Stratagem card onto the battlefield (or keys 1–4)
        </div>

        <div className="card-row">
          {/* Next Card Preview */}
          <div className="next-card" title={`Next in deck: ${nextDef.name}`}>
            <span className="next-label">NEXT</span>
            <span className="next-cost">{nextDef.chargeCost}</span>
            <span className="next-name">{nextDef.shortName}</span>
          </div>

          {/* 4 Active Playable Clash Royale Stratagem Cards */}
          {seat0.hand.map((sid, idx) => {
            const def = STRATAGEM_BY_ID[sid]
            const cdTicks = seat0.cardCooldowns[sid] ?? 0
            const cdPct = cdTicks > 0 ? Math.min(100, (cdTicks / def.cooldownTicks) * 100) : 0
            const canAfford = seat0.charge >= def.chargeCost * 100
            const ready = cdTicks <= 0 && canAfford
            const isSelected = armedSlot === idx || dragPreview?.slotIndex === idx

            return (
              <button
                key={`${idx}-${sid}`}
                type="button"
                className={`strat-card ${ready ? 'ready' : 'locked'} ${isSelected ? 'selected' : ''} ${def.friendlyFire === 'lethal' ? 'danger-ff' : ''}`}
                style={{ '--card-accent': def.accentColor } as React.CSSProperties}
                onPointerDown={(e) => {
                  if (!ready) return
                  onStartCardDrag(idx, sid, e)
                }}
                onClick={() => {
                  if (!ready) return
                  onArmSlot(armedSlot === idx ? null : idx)
                }}
                title={`${def.name} — ${def.summary}`}
              >
                <span className="card-hotkey">{idx + 1}</span>
                <span className="card-cost">{def.chargeCost}</span>
                <span className="card-title">{def.shortName}</span>
                <span className="card-badge">{def.badge}</span>
                <span className="card-delay">{(def.calldownTicks / 30).toFixed(1)}s drop</span>
                {cdTicks > 0 && (
                  <div className="card-cd-curtain" style={{ height: `${cdPct}%` }}>
                    <span>{(cdTicks / 30).toFixed(0)}s</span>
                  </div>
                )}
              </button>
            )
          })}
        </div>

        {/* Elixir-style Segmented 0-10 Orbital Charge Bar */}
        <div className="charge-bar-wrap">
          <div className="charge-orb">{chargeWhole}</div>
          <div className="charge-track">
            <div className="charge-fill" style={{ width: `${chargePct}%` }} />
            <div className="charge-ticks">
              {Array.from({ length: 10 }, (_, i) => (
                <span key={i} className="charge-seg" />
              ))}
            </div>
          </div>
          <span className="charge-label">ORBITAL CHARGE</span>
        </div>
      </footer>
    </div>
  )
}
