import { useEffect, useMemo, useRef, useState } from 'react'
import { LEAF_2D, type HotfCatalog, type PlanetThemeId, type RosterUnitEntry } from '../catalog'
import { FOG_EXPLORED, FOG_VISIBLE } from '../sim/fogOfWar'
import { MAP_TILES_H, MAP_TILES_W, WORLD_H, WORLD_W, type GeneratedSector } from '../sim/sectorGen'
import type { HeroesFallState } from '../sim/step'
import {
  CHASSIS_BY_ID,
  HERO_FACTIONS,
  HEROES_BY_FACTION,
  MAX_CHARGE,
  PASSIVE_BY_ID,
  PASSIVE_MODS,
  SIM_TICK_RATE,
  STRATAGEM_BY_ID,
  type HeroChassisId,
  type HeroFactionId,
  type PassiveModId,
  type StratagemId,
} from '../sim/stratagems'
import type { DragTargetPreview } from '../render/BattleCanvas'
import { useSpriteBatch } from '../spriteCache'
import { BiomeIcon, BrandMark, FactionIcon, HudIcon, PassiveIcon, StratagemIcon } from './Icons'
import { TutorialOverlay } from './TutorialOverlay'

/** Crisp nearest-neighbor 2x pixel-art preview of a Hero Commander's SE idle frame. */
function HeroSpriteThumb({ entry, img }: { readonly entry: RosterUnitEntry | undefined; readonly img: HTMLImageElement | undefined }) {
  const ref = useRef<HTMLCanvasElement | null>(null)
  useEffect(() => {
    const c = ref.current
    if (!c) return
    const ctx = c.getContext('2d')
    if (!ctx) return
    ctx.clearRect(0, 0, c.width, c.height)
    if (!entry || !img) return
    ctx.imageSmoothingEnabled = false
    const sx = 0
    const sy = 3 * entry.cellH // Row 3 = SE iconic 3/4 hero angle
    const scale = Math.max(1, Math.min(2, Math.floor(Math.min(c.width / entry.cellW, c.height / entry.cellH))))
    const dw = entry.cellW * scale
    const dh = entry.cellH * scale
    ctx.drawImage(img, sx, sy, entry.cellW, entry.cellH, Math.floor((c.width - dw) / 2), Math.floor((c.height - dh) / 2), dw, dh)
  }, [entry, img])
  return <canvas ref={ref} width={32} height={32} className="md-hero-sprite" aria-hidden="true" />
}

interface HudOverlayProps {
  readonly catalog: HotfCatalog
  readonly state: HeroesFallState
  readonly sector: GeneratedSector
  readonly cameraRef: React.MutableRefObject<{ x: number; y: number; zoom: number; shake: number; manualUntil: number }>
  readonly canvasRef: React.MutableRefObject<HTMLCanvasElement | null>
  readonly theme: PlanetThemeId
  readonly chassis: HeroChassisId
  readonly passive: PassiveModId
  readonly paused: boolean
  readonly zoom: number
  readonly armedSlot: number | null
  readonly dragPreview: DragTargetPreview | null
  /** Active tutorial step (0-based), or null when the guide is closed. */
  readonly tutorialStep: number | null
  readonly onSelectTheme: (t: PlanetThemeId) => void
  readonly onSelectChassis: (c: HeroChassisId) => void
  readonly onSelectPassive: (p: PassiveModId) => void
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
  catalog,
  state,
  sector,
  cameraRef,
  canvasRef,
  theme,
  chassis,
  passive,
  paused,
  zoom,
  armedSlot,
  dragPreview,
  tutorialStep,
  onSelectTheme,
  onSelectChassis,
  onSelectPassive,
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
  const menuRef = useRef<HTMLDivElement | null>(null)
  const menuBtnRef = useRef<HTMLButtonElement | null>(null)
  const [menuOpen, setMenuOpen] = useState(false)
  const [hoverSlot, setHoverSlot] = useState<number | null>(null)
  const [heroFactionTab, setHeroFactionTab] = useState<HeroFactionId>(() => CHASSIS_BY_ID[chassis].faction)

  useEffect(() => {
    setHeroFactionTab(CHASSIS_BY_ID[chassis].faction)
  }, [chassis])

  // Load crisp pixel-art sprite sheets for the 5 Heroes in the active faction tab (only while drawer is open)
  const tabHeroes = HEROES_BY_FACTION[heroFactionTab]
  const thumbRefs = useMemo(() => {
    if (!menuOpen) return []
    const refs: Array<{ leafId: string; path: string }> = []
    for (const h of tabHeroes) {
      const entry = catalog.unitsById.get(h.spriteId)
      if (entry) refs.push({ leafId: LEAF_2D, path: entry.sheet })
    }
    return refs
  }, [menuOpen, tabHeroes, catalog])
  const thumbImgs = useSpriteBatch(thumbRefs)

  // Close the Mission Menu on an outside press or Escape.
  useEffect(() => {
    if (!menuOpen) return
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node
      if (menuRef.current?.contains(t) || menuBtnRef.current?.contains(t)) return
      setMenuOpen(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpen(false)
    }
    window.addEventListener('pointerdown', onDown, true)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('pointerdown', onDown, true)
      window.removeEventListener('keydown', onKey)
    }
  }, [menuOpen])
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
        <div className="pill objective extracting" title="Hold the golden Extraction Pad">
          <HudIcon name="extract" size={13} className="obj-icon" />
          <span className="pill-value tnum">{formatSeconds(state.extractTicksLeft)}s</span>
          <span className="obj-progress">
            <span style={{ width: `${extractPct}%` }} />
          </span>
        </div>
      )
    }
    if (ended) {
      return (
        <div className={`pill objective ${state.phase}`}>
          <HudIcon name={state.phase === 'victory' ? 'check' : 'skull'} size={13} className="obj-icon" />
          <span className="obj-label">{state.phase === 'victory' ? 'EXTRACTED' : 'SQUAD LOST'}</span>
        </div>
      )
    }
    return (
      <div className="pill objective" title="Purge 3 Rift Monoliths">
        <HudIcon name="monolith-eye" size={13} className="obj-icon" />
        <span className="obj-pips" aria-hidden="true">
          {[0, 1, 2].map((i) => (
            <span key={i} className={`obj-pip ${i < purged ? 'on' : ''}`} />
          ))}
        </span>
        <span className="pill-value tnum">{purged}/3</span>
      </div>
    )
  })()

  // Details strip: shows the full Stratagem data only while a card is hovered or armed.
  const focusSlot = dragPreview?.slotIndex ?? armedSlot ?? hoverSlot
  const focusId = focusSlot !== null && focusSlot !== undefined ? seat0.hand[focusSlot] : undefined
  const focusDef = focusId ? STRATAGEM_BY_ID[focusId] : null

  return (
    <div className="hud-root">
      {/* ---------------- Floating Minimal Top HUD ---------------- */}
      <header className="hud-top">
        <div className="hud-left">
          {objective}
          <div className="pill reinforce" title="Reinforce charges">
            <HudIcon name="reinforce" size={13} />
            <span className="pill-value tnum">{state.reinforceCharges}</span>
          </div>
          {state.threatLevel >= 2 && !ended && (
            <div className={`pill threat t${state.threatLevel}`} title={`Threat level ${state.threatLevel}`}>
              <HudIcon name="threat" size={12} />
              <span className="pill-value tnum">{state.threatLevel}</span>
            </div>
          )}
        </div>

        <div className="hud-right">
          <div className="icon-row">
            <button type="button" className="icon-btn" onClick={onCycleZoom} title={`Zoom ${zoom}x (tap to cycle)`} aria-label={`Zoom ${zoom}x`}>
              <HudIcon name="zoom" size={15} />
              <span className="icon-btn-badge tnum">{zoom}x</span>
            </button>
            <button
              type="button"
              className={`icon-btn ${paused ? 'active' : ''}`}
              onClick={onTogglePause}
              title={paused ? 'Resume (Space)' : 'Pause (Space)'}
              aria-label={paused ? 'Resume' : 'Pause'}
            >
              <HudIcon name={paused ? 'play' : 'pause'} size={14} />
            </button>
            <button
              ref={menuBtnRef}
              type="button"
              className={`icon-btn ${menuOpen ? 'active' : ''}`}
              onClick={() => setMenuOpen((o) => !o)}
              title="Mission menu"
              aria-label="Mission menu"
              aria-expanded={menuOpen}
            >
              <HudIcon name="menu" size={15} />
            </button>
          </div>

          <div className="radar" title="Tap radar to peek through explored sector">
            <canvas
              ref={minimapRef}
              width={MAP_TILES_W}
              height={MAP_TILES_H}
              className="minimap-canvas"
              onPointerDown={handleMinimapClick}
            />
            <span className="radar-clock tnum">{formatClock(state.frame)}</span>
          </div>

          {menuOpen && (
            <div ref={menuRef} className="mission-drawer" role="dialog" aria-label="Mission menu">
              <div className="md-head">
                <span className="md-mark">
                  <BrandMark size={14} />
                </span>
                <span className="md-title">HEROES OF THE FALL</span>
                <span className="md-seed tnum">#{state.seed}</span>
              </div>

              <div className="md-stats">
                <div className="md-stat" title="Eldritch purged">
                  <HudIcon name="kills" size={12} />
                  <span className="tnum">{state.totalEldritchSlain}</span>
                  <span className="md-stat-label">Kills</span>
                </div>
                <div className={`md-stat threat t${state.threatLevel}`} title="Threat level">
                  <HudIcon name="threat" size={12} />
                  <span className="tnum">{state.threatLevel}</span>
                  <span className="md-stat-label">Threat</span>
                </div>
                <div className="md-stat" title="Mission time">
                  <HudIcon name="timer" size={12} />
                  <span className="tnum">{formatClock(state.frame)}</span>
                  <span className="md-stat-label">Time</span>
                </div>
              </div>

              <span className="md-label">Biome</span>
              <div className="md-grid">
                {BIOME_BUTTONS.map((b) => (
                  <button
                    key={b.id}
                    type="button"
                    className={`md-opt ${theme === b.id ? 'active' : ''}`}
                    onClick={() => onSelectTheme(b.id)}
                    aria-pressed={theme === b.id}
                  >
                    <BiomeIcon theme={b.id} size={13} />
                    {b.label}
                  </button>
                ))}
              </div>

              <span className="md-label">Faction heroes (5 per faction)</span>
              <div className="md-faction-tabs" role="tablist" aria-label="Hero faction">
                {HERO_FACTIONS.map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    role="tab"
                    aria-selected={heroFactionTab === f.id}
                    className={`md-ftab ${heroFactionTab === f.id ? 'active' : ''}`}
                    style={{ '--faction-accent': f.accent } as React.CSSProperties}
                    onClick={() => setHeroFactionTab(f.id)}
                    title={`${f.label} — 5 unique Heroes`}
                  >
                    <FactionIcon id={f.id} size={12} />
                    <span>{f.shortLabel}</span>
                  </button>
                ))}
              </div>

              <div className="md-hero-list">
                {tabHeroes.map((ch) => {
                  const unitEntry = catalog.unitsById.get(ch.spriteId)
                  const img = unitEntry ? thumbImgs.get(unitEntry.sheet) : undefined
                  return (
                    <button
                      key={ch.id}
                      type="button"
                      className={`md-opt md-hero-row ${chassis === ch.id ? 'active' : ''}`}
                      style={{ '--chassis-accent': ch.accent } as React.CSSProperties}
                      onClick={() => onSelectChassis(ch.id)}
                      title={`${ch.name} · ${ch.weaponName} (${ch.damage} dmg) · ${ch.maxHp} HP · ${ch.armor.toUpperCase()} armor`}
                      aria-pressed={chassis === ch.id}
                    >
                      <HeroSpriteThumb entry={unitEntry} img={img} />
                      <span className="md-hero-meta">
                        <span className="md-hero-name">{ch.shortName}</span>
                        <span className="md-hero-faction">{ch.weaponName}</span>
                      </span>
                      <span className="md-hero-range tnum">{ch.maxHp}hp</span>
                    </button>
                  )
                })}
              </div>

              {(() => {
                const activeHero = CHASSIS_BY_ID[chassis]
                const activePassive = PASSIVE_BY_ID[passive]
                const effDmg = Math.trunc((activeHero.damage * activePassive.damagePct) / 100)
                const effHp = activeHero.maxHp + activePassive.bonusHp
                return (
                  <>
                    <div className="md-hero-kit">
                      <div className="md-kit-cell">
                        <span className="md-kit-k">Attack</span>
                        <span className="md-kit-v tnum">{effDmg} dmg</span>
                      </div>
                      <div className="md-kit-cell">
                        <span className="md-kit-k">HP</span>
                        <span className="md-kit-v tnum">{effHp}</span>
                      </div>
                      <div className="md-kit-cell">
                        <span className="md-kit-k">Armor</span>
                        <span className="md-kit-v">{activeHero.armor.toUpperCase()}</span>
                      </div>
                    </div>

                    <span className="md-label">Passive slot (universal)</span>
                    <div className="md-grid passive-grid">
                      {PASSIVE_MODS.map((pm) => (
                        <button
                          key={pm.id}
                          type="button"
                          className={`md-opt md-passive ${passive === pm.id ? 'active' : ''}`}
                          style={{ '--chassis-accent': pm.accent } as React.CSSProperties}
                          onClick={() => onSelectPassive(pm.id)}
                          title={`${pm.name}: ${pm.summary}`}
                          aria-pressed={passive === pm.id}
                        >
                          <PassiveIcon id={pm.id} size={12} />
                          <span>{pm.shortName}</span>
                        </button>
                      ))}
                    </div>
                    <p className="md-hero-perk">
                      <b>{activePassive.name}</b> · {activePassive.summary}
                    </p>
                  </>
                )
              })()}

              <div className="md-actions">
                <button
                  type="button"
                  className="md-btn"
                  onClick={() => {
                    setMenuOpen(false)
                    onOpenTutorial()
                  }}
                >
                  <HudIcon name="guide" size={13} />
                  Replay Tutorial
                </button>
                <button
                  type="button"
                  className="md-btn redeploy"
                  onClick={() => {
                    setMenuOpen(false)
                    onRestart()
                  }}
                >
                  <HudIcon name="redeploy" size={13} />
                  Redeploy New Sector
                </button>
              </div>
            </div>
          )}
        </div>
      </header>

      {/* ---------------- Middle Layer: Minimap + Briefing ---------------- */}
      <div className="hud-mid">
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
        {focusDef && tutorialStep === null && (
          <div
            className={`card-tip ${focusDef.friendlyFire === 'lethal' ? 'danger' : ''}`}
            style={{ '--card-accent': focusDef.accentColor } as React.CSSProperties}
            role="status"
          >
            <StratagemIcon id={focusDef.id} size={13} className="card-tip-icon" />
            <span className="card-tip-name">{focusDef.name}</span>
            <span className="card-tip-meta tnum">
              <HudIcon name="timer" size={9} />
              {(focusDef.calldownTicks / SIM_TICK_RATE).toFixed(1)}s
            </span>
            <span className="card-tip-meta">{cleanBadge(focusDef.badge) || ROLE_LABEL[focusDef.category]}</span>
            {focusDef.friendlyFire === 'lethal' && (
              <span className="card-tip-ff">
                <HudIcon name="hazard" size={9} />
                Hits allies
              </span>
            )}
          </div>
        )}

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
                onPointerEnter={(e) => {
                  if (e.pointerType === 'mouse') setHoverSlot(idx)
                }}
                onPointerLeave={() => setHoverSlot((h) => (h === idx ? null : h))}
                title={`${def.name}: ${def.summary}`}
                aria-label={`${def.name}, cost ${def.chargeCost}${lethal ? ', friendly fire hazard' : ''}`}
              >
                <span className="card-sheen" />
                <span className="card-hotkey tnum">{idx + 1}</span>
                <span className="card-cost tnum">{def.chargeCost}</span>
                {lethal && (
                  <span className="card-ff" title="Friendly fire: lethal to allies">
                    <HudIcon name="hazard" size={10} />
                  </span>
                )}
                <span className="card-emblem">
                  <StratagemIcon id={def.id} size={24} />
                </span>
                <span className="card-title">{def.shortName}</span>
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
        </div>
      </footer>
    </div>
  )
}
