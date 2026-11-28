import { useEffect, useMemo, useRef, useState } from 'react'
import { LEAF_2D, type HotfCatalog, type PlanetThemeId, type RosterUnitEntry } from '../catalog'
import { FOG_EXPLORED, FOG_VISIBLE } from '../sim/fogOfWar'
import { MAP_TILES_H, MAP_TILES_W, WORLD_H, WORLD_W, type GeneratedSector } from '../sim/sectorGen'
import {
  getHeroProximityInfo,
  getSpecialStratagems,
  isPassiveSlotOccupied,
  type HeroesFallState,
  type RedeemActionId,
  type SpecialStratagemSlot,
} from '../sim/step'
import {
  CHASSIS_BY_ID,
  FIELD_UPGRADES,
  HERO_FACTIONS,
  HEROES_BY_FACTION,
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
  readonly armedSpecialId: StratagemId | null
  readonly dragPreview: DragTargetPreview | null
  /** Active tutorial step (0-based), or null when the guide is closed. */
  readonly tutorialStep: number | null
  readonly onSelectTheme: (t: PlanetThemeId) => void
  readonly onSelectChassis: (c: HeroChassisId) => void
  readonly onSelectPassive: (p: PassiveModId) => void
  readonly onTogglePause: () => void
  readonly onToggleFriendlyFire: () => void
  readonly onCycleZoom: () => void
  readonly onRestart: () => void
  readonly onArmSlot: (slot: number | null) => void
  readonly onArmSpecial: (stratagemId: StratagemId | null) => void
  readonly onStartCardDrag: (slot: number, stratagemId: StratagemId, e: React.PointerEvent) => void
  readonly onStartSpecialDrag: (
    specialId: string,
    stratagemId: StratagemId,
    zoneAnchor: DragTargetPreview['zoneAnchor'],
    e: React.PointerEvent,
  ) => void
  readonly onRearmWing: () => void
  readonly onRedeemAction: (action: RedeemActionId) => void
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
  armedSpecialId,
  dragPreview,
  tutorialStep,
  onSelectTheme,
  onSelectChassis,
  onSelectPassive,
  onTogglePause,
  onToggleFriendlyFire,
  onCycleZoom,
  onRestart,
  onArmSlot,
  onArmSpecial,
  onStartCardDrag,
  onStartSpecialDrag,
  onRearmWing,
  onRedeemAction,
  onPeekMinimap,
  onOpenTutorial,
  onTutorialNext,
  onTutorialBack,
  onTutorialSkip,
}: HudOverlayProps) {
  const minimapRef = useRef<HTMLCanvasElement | null>(null)
  const menuRef = useRef<HTMLDivElement | null>(null)
  const menuBtnRef = useRef<HTMLButtonElement | null>(null)
  const refineryRef = useRef<HTMLDivElement | null>(null)
  const [menuOpen, setMenuOpen] = useState(false)
  const [refineryOpen, setRefineryOpen] = useState(false)
  const [hoverSlot, setHoverSlot] = useState<number | null>(null)
  const [hoverSpecialId, setHoverSpecialId] = useState<StratagemId | null>(null)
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
  const prox = getHeroProximityInfo(state, sector)
  const specials = getSpecialStratagems(state, sector)
  const rigOccupied = isPassiveSlotOccupied(state, 0)
  const affordableUpgrades = FIELD_UPGRADES.filter((u) => !state.upgrades[u.id] && state.salvage >= u.cost).length
  const purged = 3 - state.monolithsRemaining
  const ended = state.phase === 'victory' || state.phase === 'defeat'

  useEffect(() => {
    if (!prox.nearRefinery && refineryOpen) setRefineryOpen(false)
  }, [prox.nearRefinery, refineryOpen])

  useEffect(() => {
    if (hoverSpecialId === null) return
    if (ended || !specials.some((sp) => sp.kind === 'targeted' && sp.stratagemId === hoverSpecialId)) {
      setHoverSpecialId(null)
    }
  }, [hoverSpecialId, ended, specials])

  useEffect(() => {
    if (!refineryOpen) return
    const onDown = (e: PointerEvent) => {
      if (refineryRef.current?.contains(e.target as Node)) return
      setRefineryOpen(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setRefineryOpen(false)
    }
    window.addEventListener('pointerdown', onDown, true)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('pointerdown', onDown, true)
      window.removeEventListener('keydown', onKey)
    }
  }, [refineryOpen])
  const harvestPct = Math.max(0, Math.min(100, (state.totalHarvested / Math.max(1, state.resourceQuota)) * 100))
  const extractTotal = 35 * SIM_TICK_RATE
  const extractPct = Math.max(0, Math.min(100, ((extractTotal - state.extractTicksLeft) / extractTotal) * 100))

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
      } else if (st.kind === 'resource') {
        ctx.fillStyle = '#ffd24c'
        ctx.fillRect((st.x >> 3) - 1, (st.y >> 3) - 1, 2, 2)
      } else if (st.kind === 'seaf') {
        ctx.fillStyle = state.seafUnlocked ? '#5ee88d' : '#ffaa3b'
        ctx.fillRect((st.x >> 3) - 1, (st.y >> 3) - 1, 3, 3)
      } else if (st.kind === 'refinery') {
        ctx.fillStyle = '#4df5b4'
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
      <div className="pill objective harvest" title="Protect Harvesters & gather 300 Resources (or purge 3 Monoliths)">
        <HudIcon name="crystal" size={13} className="obj-icon" />
        <span className="pill-value tnum">
          {Math.min(state.totalHarvested, state.resourceQuota)}/{state.resourceQuota}
        </span>
        <span className="obj-progress harvest-bar">
          <span style={{ width: `${harvestPct}%` }} />
        </span>
      </div>
    )
  })()

  // Details strip: shows the full Stratagem balance levers while a Loadout or Special card is hovered/dragged/armed.
  const focusSlot = dragPreview?.slotIndex ?? armedSlot ?? hoverSlot
  const focusId: StratagemId | undefined =
    dragPreview?.stratagemId ??
    armedSpecialId ??
    hoverSpecialId ??
    (focusSlot !== null && focusSlot !== undefined ? seat0.loadout[focusSlot] : undefined)
  const focusDef = focusId ? STRATAGEM_BY_ID[focusId] : null

  return (
    <div className="hud-root">
      {/* ---------------- Floating Minimal Top HUD ---------------- */}
      <header className="hud-top">
        <div className="hud-left">
          {objective}
          <div className="refinery-anchor" ref={refineryRef}>
            {prox.nearRefinery && !ended ? (
              <button
                type="button"
                className={`pill salvage refinery-toggle ${affordableUpgrades > 0 ? 'can-buy' : ''} ${refineryOpen ? 'open' : ''}`}
                onClick={() => setRefineryOpen((o) => !o)}
                title="Field Refinery nearby — click to spend Salvage on Upgrades"
                aria-expanded={refineryOpen}
              >
                <HudIcon name="crystal" size={12} />
                <span className="pill-value tnum">{state.salvage}</span>
                <span className="refinery-pip">{affordableUpgrades > 0 ? `+${affordableUpgrades}` : 'UPG'}</span>
              </button>
            ) : (
              <div className="pill salvage" title="Spendable Salvage (return to Dropzone Refinery to buy Upgrades)">
                <HudIcon name="crystal" size={12} />
                <span className="pill-value tnum">{state.salvage}</span>
              </div>
            )}
            {refineryOpen && prox.nearRefinery && !ended && (
              <div className="refinery-popover" role="dialog" aria-label="Field Refinery upgrades">
                <div className="rp-head">
                  <HudIcon name="crystal" size={11} />
                  <span>FIELD REFINERY</span>
                  <span className="rp-bal tnum">{state.salvage}</span>
                </div>
                {FIELD_UPGRADES.map((u) => {
                  const owned = state.upgrades[u.id]
                  const actionId: RedeemActionId =
                    u.id === 'harvester-mk2'
                      ? 'upgrade-harvester'
                      : u.id === 'rearm-bay'
                        ? 'upgrade-rearm'
                        : 'upgrade-overdrive'
                  return (
                    <button
                      key={u.id}
                      type="button"
                      className={`rp-item ${owned ? 'owned' : ''}`}
                      disabled={owned || state.salvage < u.cost}
                      onClick={() => onRedeemAction(actionId)}
                      title={u.summary}
                    >
                      <span className="rp-meta">
                        <span className="rp-name">{u.name}</span>
                        <span className="rp-desc">{u.summary}</span>
                      </span>
                      <span className="redeem-tag tnum">{owned ? 'OWNED' : `${u.cost}`}</span>
                    </button>
                  )
                })}
              </div>
            )}
          </div>
          <div
            className={`pill harvesters ${prox.harvestersAlive < prox.harvestersMax ? 'warn' : ''}`}
            title="Active Harvesters mining crystal deposits"
          >
            <HudIcon name="harvester" size={13} />
            <span className="pill-value tnum">
              {prox.harvestersAlive}/{prox.harvestersMax}
            </span>
          </div>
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
            <button
              type="button"
              className={`icon-btn ff-toggle ${state.friendlyFireEnabled ? 'on' : 'off'}`}
              onClick={onToggleFriendlyFire}
              title={
                state.friendlyFireEnabled
                  ? 'Friendly Fire ON (Helldivers Chaos: bombs, pods, sentries & Tesla hit allies) — click to disable'
                  : 'Friendly Fire OFF (allies immune to friendly ordnance & turrets) — click to enable'
              }
              aria-label={`Friendly Fire ${state.friendlyFireEnabled ? 'On' : 'Off'}`}
              aria-pressed={state.friendlyFireEnabled}
            >
              <HudIcon name="hazard" size={14} />
              <span className="icon-btn-badge">{state.friendlyFireEnabled ? 'FF' : 'SAFE'}</span>
            </button>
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

                    <span className="md-label">
                      Passive slot (universal){rigOccupied ? ' · RIG LINKED' : ''}
                    </span>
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

      {/* ---------------- Bottom Loadout Dock + Dynamic Special Stratagems Rail ---------------- */}
      <footer className="dock-stack">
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
              {(focusDef.calldownTicks / SIM_TICK_RATE).toFixed(1)}s drop
            </span>
            <span className="card-tip-meta">{cleanBadge(focusDef.badge) || ROLE_LABEL[focusDef.category]}</span>
            {focusDef.occupiesPassiveSlot && (
              <span className="card-tip-rig">
                <HudIcon name="rig" size={9} />
                Uses Passive Slot
              </span>
            )}
            {focusDef.friendlyFire === 'lethal' && state.friendlyFireEnabled && (
              <span className="card-tip-ff">
                <HudIcon name="hazard" size={9} />
                Hits allies
              </span>
            )}
          </div>
        )}

        {/* Dedicated Special Stratagems Rail: Mission-granted, Location-only & Stratagem-added calldowns! */}
        {!ended && specials.length > 0 && (
          <div className="special-dock" role="region" aria-label="Special Stratagems">
            <span className="special-rail-label">SPECIAL</span>
            <div className="special-row">
              {specials.map((sp: SpecialStratagemSlot) => {
                if (sp.kind === 'targeted') {
                  const def = STRATAGEM_BY_ID[sp.stratagemId]
                  const isDragging = dragPreview?.specialId === sp.id
                  const isSelected = armedSpecialId === sp.stratagemId || isDragging
                  const lethal = def.friendlyFire === 'lethal'
                  const cdPct = sp.cooldownTicks > 0 ? Math.min(100, (sp.cooldownTicks / Math.max(1, sp.cooldownTotal)) * 100) : 0
                  return (
                    <button
                      key={sp.id}
                      type="button"
                      className={[
                        'special-card',
                        `src-${sp.source}`,
                        sp.ready ? 'ready' : 'locked',
                        isSelected ? 'selected' : '',
                        isDragging ? 'dragging' : '',
                        lethal ? 'danger-ff' : '',
                      ].join(' ')}
                      style={{ '--card-accent': def.accentColor } as React.CSSProperties}
                      onPointerDown={(e) => {
                        if (!sp.ready) return
                        onStartSpecialDrag(sp.id, sp.stratagemId, sp.zoneAnchor, e)
                      }}
                      onClick={() => {
                        if (!sp.ready) return
                        onArmSpecial(armedSpecialId === sp.stratagemId ? null : sp.stratagemId)
                      }}
                      onPointerEnter={(e) => {
                        if (e.pointerType === 'mouse') setHoverSpecialId(sp.stratagemId)
                      }}
                      onPointerLeave={() => setHoverSpecialId((h) => (h === sp.stratagemId ? null : h))}
                      title={`${def.name}: ${def.summary}`}
                    >
                      <span className="special-icon">
                        <StratagemIcon id={sp.stratagemId} size={18} />
                      </span>
                      <span className="special-body">
                        <span className="special-top">
                          <span className="special-src">{sp.sourceTag}</span>
                          {sp.usesLeft !== null && <span className="special-count tnum">x{sp.usesLeft}</span>}
                          {lethal && state.friendlyFireEnabled && <HudIcon name="hazard" size={9} className="special-ff" />}
                        </span>
                        <span className="special-name">{def.shortName}</span>
                      </span>
                      <span className="special-key tnum">{sp.hotkey}</span>
                      {sp.cooldownTicks > 0 && (
                        <span className="card-cd-curtain" style={{ height: `${cdPct}%` }}>
                          <span className="card-cd-text tnum">{formatSeconds(sp.cooldownTicks)}s</span>
                        </span>
                      )}
                    </button>
                  )
                }

                // Instant Special Stratagem (Eagle Rearm, SEAF Uplink, Call Harvester)
                const activePct = sp.activeTicks > 0 ? Math.min(100, (sp.activeTicks / Math.max(1, sp.activeTotal)) * 100) : 0
                const iconName = sp.id === 'eagle-rearm' ? 'rearm' : sp.id === 'activate-seaf' ? 'seaf' : 'harvester'
                return (
                  <button
                    key={sp.id}
                    type="button"
                    className={[
                      'special-card',
                      'instant',
                      `src-${sp.source}`,
                      sp.ready ? 'ready' : sp.activeTicks > 0 ? 'rearming' : 'locked',
                    ].join(' ')}
                    style={{ '--card-accent': sp.accentColor } as React.CSSProperties}
                    disabled={!sp.ready}
                    onClick={() => {
                      if (!sp.ready) return
                      if (sp.action.type === 'rearm') onRearmWing()
                      else onRedeemAction(sp.action.redeemAction)
                    }}
                    title={`${sp.title}: ${sp.summary}`}
                  >
                    <span className="special-icon">
                      <HudIcon name={iconName} size={16} />
                    </span>
                    <span className="special-body">
                      <span className="special-top">
                        <span className="special-src">{sp.sourceTag}</span>
                        {sp.costLabel && <span className="special-count tnum">{sp.costLabel}</span>}
                      </span>
                      <span className="special-name">
                        {sp.activeTicks > 0 ? `${formatSeconds(sp.activeTicks)}s` : sp.shortName}
                      </span>
                    </span>
                    <span className="special-key tnum">{sp.hotkey}</span>
                    {sp.activeTicks > 0 && (
                      <span className="card-cd-curtain" style={{ height: `${activePct}%` }} />
                    )}
                  </button>
                )
              })}
            </div>
          </div>
        )}

        <div className="clash-dock">
          <div className="card-row">
            {seat0.loadout.map((sid, idx) => {
              const def = STRATAGEM_BY_ID[sid]
              const cdTicks = seat0.cardCooldowns[sid] ?? 0
              const isWing = Boolean(def.strikeWing)
              const wingRearming = isWing && seat0.wingRearmTicks > 0
              const usesRem = def.maxUses !== null ? (seat0.usesLeft[sid] ?? 0) : null
              const wingRem = def.strikeWing ? (seat0.wingCharges[sid] ?? 0) : null
              const depleted = usesRem !== null && usesRem <= 0
              const activeTimerTicks = wingRearming ? seat0.wingRearmTicks : cdTicks
              const activeTimerTotal = wingRearming
                ? Math.max(1, seat0.wingRearmTotal)
                : isWing && def.strikeWing
                  ? def.strikeWing.betweenUseTicks
                  : def.cooldownTicks
              const cdPct = activeTimerTicks > 0 ? Math.min(100, (activeTimerTicks / activeTimerTotal) * 100) : 0
              const ready = !depleted && activeTimerTicks <= 0 && (wingRem === null || wingRem > 0)
              const isDragging = dragPreview?.slotIndex === idx
              const isSelected = armedSlot === idx || isDragging
              const lethal = def.friendlyFire === 'lethal'

              const counterText =
                def.strikeWing && wingRem !== null
                  ? `${wingRem}/${def.strikeWing.maxCharges}`
                  : usesRem !== null
                    ? `x${usesRem}`
                    : null

              return (
                <button
                  key={`${idx}-${sid}`}
                  type="button"
                  className={[
                    'strat-card',
                    ready ? 'ready' : 'locked',
                    depleted ? 'depleted' : '',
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
                  aria-label={`${def.name}${counterText ? `, ${counterText}` : ''}${lethal ? ', friendly fire hazard' : ''}`}
                >
                  <span className="card-sheen" />
                  <span className="card-hotkey tnum">{idx + 1}</span>
                  {counterText && (
                    <span className={`card-count tnum ${isWing ? 'wing' : 'limited'}`}>{counterText}</span>
                  )}
                  {lethal && state.friendlyFireEnabled && (
                    <span className="card-ff" title="Friendly fire: lethal to allies">
                      <HudIcon name="hazard" size={10} />
                    </span>
                  )}
                  {def.occupiesPassiveSlot && (
                    <span className="card-rig" title="Occupies Hero Passive Slot while deployed">
                      <HudIcon name="rig" size={9} />
                      RIG
                    </span>
                  )}
                  <span className="card-emblem">
                    <StratagemIcon id={def.id} size={24} />
                  </span>
                  <span className="card-title">{def.shortName}</span>
                  {(activeTimerTicks > 0 || (isWing && wingRem === 0)) && !depleted && (
                    <span className="card-cd-curtain" style={{ height: `${wingRearming || activeTimerTicks > 0 ? cdPct : 100}%` }}>
                      <span className="card-cd-text tnum">
                        {wingRearming
                          ? `R ${formatSeconds(seat0.wingRearmTicks)}s`
                          : activeTimerTicks > 0
                            ? `${formatSeconds(activeTimerTicks)}s`
                            : 'REARM'}
                      </span>
                    </span>
                  )}
                  {depleted && (
                    <span className="card-cd-curtain depleted-curtain" style={{ height: '100%' }}>
                      <span className="card-cd-text">OUT</span>
                    </span>
                  )}
                </button>
              )
            })}
          </div>
        </div>
      </footer>
    </div>
  )
}
