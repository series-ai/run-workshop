import { useEffect, useMemo, useRef, useState } from 'react'
import { isAudioMuted, playCardReadySfx, subscribeAudioMuted, toggleAudioMuted } from '../audio'
import type { HotfCatalog, PlanetThemeId } from '../catalog'
import { listAffordableUnlocks, type BridgeMode, type BridgeTab, type DropPlan } from '../meta'
import type { CareerStats, MissionPayoutBreakdown, SavedCheckpoint, SquadInviteParams } from '../persist'
import type { SquadRoomSnapshot } from '../squadRoom'
import { FOG_EXPLORED, FOG_VISIBLE } from '../sim/fogOfWar'
import { resolveMissionQuests } from '../sim/quests'
import { MAP_TILES_H, MAP_TILES_W, WORLD_H, WORLD_W, type GeneratedSector } from '../sim/sectorGen'
import {
  COLOSSAL_BOSS_META,
  getHeroProximityInfo,
  getSpecialStratagems,
  isColossalBossKind,
  type HeroesFallState,
  type RedeemActionId,
  type SpecialStratagemSlot,
} from '../sim/step'
import {
  CHASSIS_BY_ID,
  FIELD_UPGRADES,
  SIM_TICK_RATE,
  STRATAGEM_BY_ID,
  STRATAGEM_DOCTRINE_BY_ID,
  type CruiserModuleId,
  type StratagemArrow,
  type StratagemId,
} from '../sim/stratagems'
import type { DragTargetPreview } from '../render/BattleCanvas'
import { ArrowGlyph, FactionIcon, HudIcon, StratagemIcon } from './Icons'
import { MissionDebrief } from './MissionDebrief'
import { OrbitalBridge, type ShareResult } from './OrbitalBridge'
import { TerminalOverlay, type ActiveTerminalSession } from './TerminalOverlay'
import { TutorialOverlay } from './TutorialOverlay'

interface HudOverlayProps {
  readonly catalog: HotfCatalog
  readonly state: HeroesFallState
  readonly localSeatIndex?: number
  readonly sector: GeneratedSector
  readonly cameraRef: React.MutableRefObject<{ x: number; y: number; zoom: number; shake: number; manualUntil: number }>
  readonly canvasRef: React.MutableRefObject<HTMLCanvasElement | null>
  readonly paused: boolean
  readonly zoom: number
  readonly armedSlot: number | null
  readonly armedSpecialId: StratagemId | null
  readonly dragPreview: DragTargetPreview | null
  /** Active tutorial step (0-based), or null when the guide is closed. */
  readonly tutorialStep: number | null
  readonly career: CareerStats
  readonly lastPayout: MissionPayoutBreakdown | null
  readonly preMissionWallet?: { readonly marks: number; readonly shards: number } | null
  readonly resumePrompt: SavedCheckpoint | null
  readonly activeSquadCode: string
  readonly squad?: SquadRoomSnapshot
  readonly onToggleSquadReady?: () => void
  readonly friendlyFire: boolean
  readonly inviteBanner: string | null
  readonly onClearInviteBanner: () => void

  /* ---- Orbital Bridge (persistent squad hub) ---- */
  readonly bridgeOpen: boolean
  readonly bridgeTab: BridgeTab
  readonly bridgeMode: BridgeMode
  readonly bridgeSpotlight: StratagemId | null
  readonly liveDrop: DropPlan
  readonly draftDrop: DropPlan | null
  readonly onDraftDropChange: (plan: DropPlan | null) => void
  readonly onOpenBridge: (tab: BridgeTab) => void
  readonly onCloseBridge: () => void
  readonly onBridgeTabChange: (tab: BridgeTab) => void
  readonly onDeployDrop: (plan: DropPlan) => void
  readonly onUnlockSkycall: (id: StratagemId) => Promise<boolean>
  readonly onUpgradeCruiserModule: (id: CruiserModuleId) => Promise<boolean>
  readonly onJoinSquadCode: (rawCode: string) => Promise<SquadInviteParams | null> | SquadInviteParams | null
  readonly onShareSquad: (override?: { readonly seed: number; readonly theme: PlanetThemeId }) => Promise<ShareResult>
  readonly onOpenTutorial: () => void
  readonly onResetAccount: () => void

  readonly onTogglePause: () => void
  readonly onToggleFriendlyFire: () => void
  readonly onCycleZoom: () => void
  readonly onRetrySector: () => void
  readonly onNextSector: () => void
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
  readonly onTutorialNext: () => void
  readonly onTutorialBack: () => void
  readonly onTutorialSkip: () => void
  readonly onTutorialDeployLive: () => void
  readonly onTutorialOpenArmory: () => void
  readonly onContinueSavedRun: () => void
  readonly onDiscardSavedRun: () => void
  readonly activeTerminal: ActiveTerminalSession | null
  readonly dialBuffer: readonly StratagemArrow[]
  readonly onOpenTerminal: (sp: Extract<SpecialStratagemSlot, { readonly kind: 'instant' }>) => void
  readonly onCloseTerminal: () => void
  readonly onCompleteTerminal: (action: RedeemActionId) => void
}

const BIOME_LABEL: Record<PlanetThemeId, string> = {
  temperate: 'Frontier',
  tundra: 'Tundra',
  volcanic: 'Ashlands',
  desert: 'Sun-Dunes',
}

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
  localSeatIndex = 0,
  sector,
  cameraRef,
  canvasRef,
  paused,
  zoom,
  armedSlot,
  armedSpecialId,
  dragPreview,
  tutorialStep,
  career,
  lastPayout,
  preMissionWallet,
  resumePrompt,
  activeSquadCode,
  squad,
  onToggleSquadReady,
  friendlyFire,
  inviteBanner,
  onClearInviteBanner,
  bridgeOpen,
  bridgeTab,
  bridgeMode,
  bridgeSpotlight,
  liveDrop,
  draftDrop,
  onDraftDropChange,
  onOpenBridge,
  onCloseBridge,
  onBridgeTabChange,
  onDeployDrop,
  onUnlockSkycall,
  onUpgradeCruiserModule,
  onJoinSquadCode,
  onShareSquad,
  onOpenTutorial,
  onResetAccount,
  onTogglePause,
  onToggleFriendlyFire,
  onCycleZoom,
  onRetrySector,
  onNextSector,
  onArmSlot,
  onArmSpecial,
  onStartCardDrag,
  onStartSpecialDrag,
  onRearmWing,
  onRedeemAction,
  onPeekMinimap,
  onTutorialNext,
  onTutorialBack,
  onTutorialSkip,
  onTutorialDeployLive,
  onTutorialOpenArmory,
  onContinueSavedRun,
  onDiscardSavedRun,
  activeTerminal,
  dialBuffer,
  onOpenTerminal,
  onCloseTerminal,
  onCompleteTerminal,
}: HudOverlayProps) {
  const hudRootRef = useRef<HTMLDivElement | null>(null)
  const minimapRef = useRef<HTMLCanvasElement | null>(null)
  const minimapImgDataRef = useRef<ImageData | null>(null)
  const minimapFogRef = useRef<Uint8Array | null>(null)
  const minimapTerrainCanvasRef = useRef<HTMLCanvasElement | null>(null)
  const refineryRef = useRef<HTMLDivElement | null>(null)

  // Precompute static minimap terrain RGB lookup once per sector (eliminates 6,144 branch + Math.round ops per redraw)
  const minimapBaseRgb = useMemo(() => {
    const count = MAP_TILES_W * MAP_TILES_H
    const rgb = new Uint8Array(count * 6) // [visR, visG, visB, expR, expG, expB] per tile
    for (let ti = 0; ti < count; ti++) {
      const walkable = sector.walkable[ti]
      const elev = sector.elevation[ti]
      const r = walkable ? (elev ? 128 : 56) : 34
      const g = walkable ? (elev ? 108 : 96) : 78
      const b = walkable ? (elev ? 82 : 62) : 124
      const off = ti * 6
      rgb[off] = r
      rgb[off + 1] = g
      rgb[off + 2] = b
      rgb[off + 3] = (r * 118) >> 8
      rgb[off + 4] = (g * 118) >> 8
      rgb[off + 5] = (b * 118) >> 8
    }
    minimapFogRef.current = null
    return rgb
  }, [sector])

  // Make background HUD layers inert while Orbital Bridge modal is open so Tab/focus cannot reach behind it.
  useEffect(() => {
    const root = hudRootRef.current
    if (!root) return
    for (const child of Array.from(root.children)) {
      const el = child as HTMLElement
      el.inert = bridgeOpen && !el.classList.contains('br-backdrop')
    }
    return () => {
      for (const child of Array.from(root.children)) {
        ;(child as HTMLElement).inert = false
      }
    }
  }, [bridgeOpen])
  const [refineryOpen, setRefineryOpen] = useState(false)
  const [audioMuted, setAudioMuted] = useState<boolean>(() => isAudioMuted())
  const [minimapPanTick, setMinimapPanTick] = useState(0)
  const minimapDragIdRef = useRef<number | null>(null)
  const [questsExpanded, setQuestsExpanded] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 768 && window.innerHeight >= 520 : true,
  )

  useEffect(() => subscribeAudioMuted(setAudioMuted), [])
  const [hoverSlot, setHoverSlot] = useState<number | null>(null)
  const [hoverSpecialId, setHoverSpecialId] = useState<StratagemId | null>(null)
  const [justReadySlots, setJustReadySlots] = useState<Readonly<Record<number, boolean>>>({})
  const prevSlotReadyRef = useRef<boolean[]>([])
  const readyTimersRef = useRef<Map<number, number>>(new Map())

  useEffect(() => {
    return () => {
      for (const id of readyTimersRef.current.values()) window.clearTimeout(id)
      readyTimersRef.current.clear()
    }
  }, [])

  // Auto-dismiss invite toast after 4.5s
  useEffect(() => {
    if (!inviteBanner) return
    const t = window.setTimeout(() => onClearInviteBanner(), 4500)
    return () => window.clearTimeout(t)
  }, [inviteBanner, onClearInviteBanner])

  const seat0 = state.seats[localSeatIndex] ?? state.seats[0]!
  const prox = getHeroProximityInfo(state, sector, localSeatIndex)
  const specials = getSpecialStratagems(state, sector, localSeatIndex)
  const quests = useMemo(() => resolveMissionQuests(state, sector), [state, sector])
  const affordableUpgrades = FIELD_UPGRADES.filter((u) => !state.upgrades[u.id] && state.salvage >= u.cost).length
  const ended = state.phase === 'victory' || state.phase === 'defeat'
  const affordableUnlocks = useMemo(() => listAffordableUnlocks(career), [career])
  const affordableArmoryCount = affordableUnlocks.length
  const preferredUnlockTab: BridgeTab = useMemo(() => {
    if (affordableUnlocks.length === 0) return 'mission'
    const hasMk = affordableUnlocks.some((a) => a.currency === 'MK')
    return hasMk ? 'armory' : 'cruiser'
  }, [affordableUnlocks])
  const isNetworkedCoop = Boolean(squad && squad.mode === 'live-room' && squad.humanCount > 1)
  const isCoopGuest = Boolean(squad && squad.mode === 'live-room' && !squad.isHost)

  // Detect per-slot Skycall cooldown completion -> trigger crisp sheen pop + crystalline chime!
  const slotReadyKey = seat0.loadout
    .map((sid) => {
      const def = STRATAGEM_BY_ID[sid]
      const cdTicks = seat0.cardCooldowns[sid] ?? 0
      const wingRearming = Boolean(def.strikeWing) && seat0.wingRearmTicks > 0
      const usesRem = def.maxUses !== null ? (seat0.usesLeft[sid] ?? 0) : null
      const wingRem = def.strikeWing ? (seat0.wingCharges[sid] ?? 0) : null
      const depleted = usesRem !== null && usesRem <= 0
      const activeTimer = wingRearming ? seat0.wingRearmTicks : cdTicks
      return !depleted && activeTimer <= 0 && (wingRem === null || wingRem > 0) ? '1' : '0'
    })
    .join('')

  useEffect(() => {
    const cur = slotReadyKey.split('').map((c) => c === '1')
    const prev = prevSlotReadyRef.current
    if (prev.length === cur.length && state.frame > 8 && !ended) {
      let anyFresh = false
      for (let i = 0; i < cur.length; i++) {
        if (!prev[i] && cur[i]) {
          anyFresh = true
          setJustReadySlots((m) => ({ ...m, [i]: true }))
          const oldTimer = readyTimersRef.current.get(i)
          if (oldTimer !== undefined) window.clearTimeout(oldTimer)
          const tid = window.setTimeout(() => {
            readyTimersRef.current.delete(i)
            setJustReadySlots((m) => {
              if (!m[i]) return m
              const copy = { ...m }
              delete copy[i]
              return copy
            })
          }, 680)
          readyTimersRef.current.set(i, tid)
        }
      }
      if (anyFresh && !bridgeOpen) {
        playCardReadySfx()
      }
    }
    prevSlotReadyRef.current = cur
  }, [slotReadyKey, state.frame, ended, bridgeOpen])

  // Active Rift Breach call-in or live breach portal for top-center warning banner
  const activeCaller = state.units.find((u) => u.team === 'eldritch' && (u.breachCastTicks ?? 0) > 0)
  const activeBreach = state.breaches[0] ?? null

  useEffect(() => {
    if ((!prox.nearRefinery || bridgeOpen || Boolean(activeTerminal) || paused || ended) && refineryOpen) {
      setRefineryOpen(false)
    }
  }, [prox.nearRefinery, bridgeOpen, activeTerminal, paused, ended, refineryOpen])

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
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        setRefineryOpen(false)
      }
    }
    window.addEventListener('pointerdown', onDown, true)
    window.addEventListener('keydown', onKey, true)
    return () => {
      window.removeEventListener('pointerdown', onDown, true)
      window.removeEventListener('keydown', onKey, true)
    }
  }, [refineryOpen])

  const harvestPct = Math.max(0, Math.min(100, (state.totalHarvested / Math.max(1, state.resourceQuota)) * 100))
  const extractTotal = 35 * SIM_TICK_RATE
  const extractPct = Math.max(0, Math.min(100, ((extractTotal - state.extractTicksLeft) / extractTotal) * 100))

  // Render crisp Fog-of-War Minimap + Radar Monolith Heat Blooms + Breach Blips (cached offscreen terrain+fog buffer!)
  useEffect(() => {
    const c = minimapRef.current
    if (!c) return
    const ctx = c.getContext('2d')
    if (!ctx) return
    ctx.imageSmoothingEnabled = false

    let bgCanvas = minimapTerrainCanvasRef.current
    if (!bgCanvas) {
      bgCanvas = document.createElement('canvas')
      bgCanvas.width = MAP_TILES_W
      bgCanvas.height = MAP_TILES_H
      minimapTerrainCanvasRef.current = bgCanvas
    }
    if (minimapFogRef.current !== state.fogLive) {
      minimapFogRef.current = state.fogLive
      const bgCtx = bgCanvas.getContext('2d')!
      let imgData = minimapImgDataRef.current
      if (!imgData) {
        imgData = bgCtx.createImageData(MAP_TILES_W, MAP_TILES_H)
        minimapImgDataRef.current = imgData
      }
      const d = imgData.data
      const fog = state.fogLive
      const count = MAP_TILES_W * MAP_TILES_H
      for (let ti = 0; ti < count; ti++) {
        const fv = fog[ti] ?? 0
        const pi = ti << 2
        if (fv === 0) {
          d[pi] = 7
          d[pi + 1] = 7
          d[pi + 2] = 15
          d[pi + 3] = 255
        } else {
          const off = ti * 6 + (fv === FOG_EXPLORED ? 3 : 0)
          d[pi] = minimapBaseRgb[off]!
          d[pi + 1] = minimapBaseRgb[off + 1]!
          d[pi + 2] = minimapBaseRgb[off + 2]!
          d[pi + 3] = 255
        }
      }
      bgCtx.putImageData(imgData, 0, 0)
    }
    ctx.drawImage(bgCanvas, 0, 0)

    // Helldivers-style Radar Heat Blooms around live Monolith kill-boxes
    for (const st of state.structures) {
      if (st.destroyed || st.kind !== 'monolith') continue
      const mx = st.x >> 3
      const my = st.y >> 3
      ctx.fillStyle = 'rgba(255, 64, 128, 0.16)'
      ctx.fillRect(mx - 6, my - 6, 13, 13)
      ctx.fillStyle = 'rgba(218, 86, 255, 0.24)'
      ctx.fillRect(mx - 3, my - 3, 7, 7)
    }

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

    // Active Rift Breach portals on radar
    const pulseOn = (state.frame >> 3) % 2 === 0
    for (const br of state.breaches) {
      const bx = br.x >> 3
      const by = br.y >> 3
      ctx.fillStyle = pulseOn ? '#ff4d88' : '#ffb84a'
      ctx.fillRect(bx - 2, by - 2, 5, 5)
      ctx.fillStyle = '#fff5ff'
      ctx.fillRect(bx, by, 1, 1)
    }

    ctx.fillStyle = '#ffd24c'
    ctx.fillRect((sector.extractionPad.x >> 3) - 1, (sector.extractionPad.y >> 3) - 1, 3, 3)

    // Pulsing gold waypoint box on radar for the current active Primary Objective POI!
    if (quests.activePrimaryTarget) {
      const qx = quests.activePrimaryTarget.x >> 3
      const qy = quests.activePrimaryTarget.y >> 3
      ctx.strokeStyle = pulseOn ? '#ffd24c' : 'rgba(255, 210, 76, 0.45)'
      ctx.lineWidth = 1
      ctx.strokeRect(qx - 3.5, qy - 3.5, 7, 7)
    }

    for (const u of state.units) {
      const tx = (u.xFx >> 8) >> 3
      const ty = (u.yFx >> 8) >> 3
      if (u.team === 'eldritch' && u.isColossal) {
        // Colossal Boss Walkers pulse as seismic crimson/gold radar signatures even on explored ground!
        ctx.fillStyle = pulseOn ? '#ff2e63' : '#ffd24c'
        ctx.fillRect(tx - 1, ty - 2, 3, 5)
        ctx.fillRect(tx - 2, ty - 1, 5, 3)
        continue
      }
      if (u.team === 'eldritch' && (u.breachCastTicks ?? 0) > 0) {
        ctx.fillStyle = pulseOn ? '#ffe066' : '#ff4d88'
        ctx.fillRect(tx - 1, ty - 1, 3, 3)
        continue
      }
      if (u.team === 'eldritch' && state.fogLive[ty * MAP_TILES_W + tx] !== FOG_VISIBLE) continue
      ctx.fillStyle = u.team === 'ally' ? (u.kind === 'hero' ? '#62f2ff' : '#4fe085') : '#ff4d6d'
      ctx.fillRect(tx, ty, u.kind === 'hero' || u.twoLayer ? 2 : 1, u.kind === 'hero' || u.twoLayer ? 2 : 1)
    }

    const cam = cameraRef.current
    const mainC = canvasRef.current
    if (mainC) {
      const vw = Math.min(MAP_TILES_W - 1, mainC.width / cam.zoom / 8)
      const vh = Math.min(MAP_TILES_H - 1, mainC.height / cam.zoom / 8)
      const rx = Math.max(0.5, Math.min(MAP_TILES_W - 0.5 - vw, cam.x / 8 - vw / 2 + 0.5))
      const ry = Math.max(0.5, Math.min(MAP_TILES_H - 0.5 - vh, cam.y / 8 - vh / 2 + 0.5))
      ctx.strokeStyle = 'rgba(255,255,255,0.85)'
      ctx.lineWidth = 1
      ctx.strokeRect(rx, ry, vw, vh)
    }
  }, [state, sector, quests, cameraRef, canvasRef, zoom, minimapPanTick])

  const panMinimapToEvent = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect()
    const wx = Math.max(0, Math.min(WORLD_W, ((e.clientX - rect.left) / Math.max(1, rect.width)) * WORLD_W))
    const wy = Math.max(0, Math.min(WORLD_H, ((e.clientY - rect.top) / Math.max(1, rect.height)) * WORLD_H))
    onPeekMinimap(wx, wy)
    setMinimapPanTick((n) => n + 1)
  }

  const handleMinimapDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    minimapDragIdRef.current = e.pointerId
    try {
      e.currentTarget.setPointerCapture(e.pointerId)
    } catch {}
    panMinimapToEvent(e)
  }

  const handleMinimapMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (minimapDragIdRef.current !== e.pointerId) return
    panMinimapToEvent(e)
  }

  const handleMinimapUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (minimapDragIdRef.current === e.pointerId) minimapDragIdRef.current = null
  }

  const objective = (() => {
    if (state.phase === 'extracting') {
      return (
        <div
          className="pill objective extracting"
          title={state.extractionArmed ? 'Hold the golden Extraction Pad' : 'Reach Extraction Pad and calibrate the Beacon Terminal'}
        >
          <HudIcon name="extract" size={13} className="obj-icon" />
          <span className="pill-value tnum">
            {state.extractionArmed ? `${formatSeconds(state.extractTicksLeft)}s` : 'BEACON'}
          </span>
          {state.extractionArmed && (
            <span className="obj-progress">
              <span style={{ width: `${extractPct}%` }} />
            </span>
          )}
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

  // Details strip: shows full Stratagem balance levers while a Loadout or Special card is hovered/dragged/armed.
  const focusSlot = dragPreview?.slotIndex ?? armedSlot ?? hoverSlot
  const focusId: StratagemId | undefined =
    dragPreview?.stratagemId ??
    armedSpecialId ??
    hoverSpecialId ??
    (focusSlot !== null && focusSlot !== undefined ? seat0.loadout[focusSlot] : undefined)
  const focusDef = focusId ? STRATAGEM_BY_ID[focusId] : null

  return (
    <div ref={hudRootRef} className="hud-root">
      {/* ---------------- Floating Minimal Top HUD (hidden when Debrief modal is up so chrome never bleeds over it) ---------------- */}
      {!ended && (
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
                      disabled={owned || paused || state.salvage < u.cost}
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
              className={`icon-btn squad-btn ${bridgeOpen && bridgeTab === 'comms' ? 'active' : ''}`}
              onClick={() => onOpenBridge('comms')}
              title="Squad Comms: invite friends or join a Squad Code"
              aria-label="Squad Comms"
            >
              <HudIcon name="squad" size={15} />
              <span className="icon-btn-badge">SQUAD</span>
            </button>
            <button
              type="button"
              className={`icon-btn ff-toggle ${state.friendlyFireEnabled ? 'on' : 'off'}`}
              disabled={paused || isCoopGuest}
              onClick={onToggleFriendlyFire}
              title={
                isCoopGuest
                  ? 'Only the squad host can toggle Friendly Fire'
                  : state.friendlyFireEnabled
                    ? 'Friendly Fire ON (Live Ordnance: bombs, pods, sentries & arc spires hit allies) — click to disable'
                    : 'Friendly Fire OFF (allies immune to friendly ordnance & turrets) — click to enable'
              }
              aria-label={`Friendly Fire ${state.friendlyFireEnabled ? 'On' : 'Off'}`}
              aria-pressed={state.friendlyFireEnabled}
            >
              <HudIcon name="hazard" size={14} />
              <span className="icon-btn-badge">{state.friendlyFireEnabled ? 'FF' : 'SAFE'}</span>
            </button>
            <button
              type="button"
              className={`icon-btn ${audioMuted ? 'active' : ''}`}
              onClick={() => toggleAudioMuted()}
              title={audioMuted ? 'Unmute audio' : 'Mute audio'}
              aria-label={audioMuted ? 'Unmute audio' : 'Mute audio'}
              aria-pressed={audioMuted}
            >
              <HudIcon name={audioMuted ? 'mute' : 'sound'} size={14} />
            </button>
            <button type="button" className="icon-btn" onClick={onCycleZoom} title={`Zoom ${zoom}x (tap to cycle)`} aria-label={`Zoom ${zoom}x`}>
              <HudIcon name="zoom" size={15} />
              <span className="icon-btn-badge tnum">{zoom}x</span>
            </button>
            {!isNetworkedCoop && (
              <button
                type="button"
                className={`icon-btn ${paused ? 'active' : ''}`}
                onClick={onTogglePause}
                title={paused ? 'Resume (P)' : 'Pause (P)'}
                aria-label={paused ? 'Resume' : 'Pause'}
              >
                <HudIcon name={paused ? 'play' : 'pause'} size={14} />
              </button>
            )}
            <button
              type="button"
              className={`icon-btn bridge-btn ${bridgeOpen ? 'active' : ''} ${affordableArmoryCount > 0 ? 'has-unlock' : ''}`}
              onClick={() => (bridgeOpen ? onCloseBridge() : onOpenBridge(preferredUnlockTab))}
              title={
                affordableArmoryCount > 0
                  ? `Orbital Bridge (${affordableArmoryCount} upgrade${affordableArmoryCount > 1 ? 's' : ''} ready)`
                  : 'Orbital Bridge: drop table, Hero, Skycall Armory, Cruiser, Comms'
              }
              aria-label="Open Orbital Bridge"
              aria-expanded={bridgeOpen}
            >
              <HudIcon name="bridge" size={15} />
              <span className="icon-btn-badge">BRIDGE</span>
              {affordableArmoryCount > 0 && <span className="icon-btn-badge unlock-dot">{affordableArmoryCount}</span>}
            </button>
          </div>

          <div className="radar" title="Tap or drag radar to peek through explored sector">
            <canvas
              ref={minimapRef}
              width={MAP_TILES_W}
              height={MAP_TILES_H}
              className="minimap-canvas"
              onPointerDown={handleMinimapDown}
              onPointerMove={handleMinimapMove}
              onPointerUp={handleMinimapUp}
              onPointerCancel={handleMinimapUp}
            />
            <span className="radar-clock tnum">{formatClock(state.frame)}</span>
          </div>

        </div>
      </header>
      )}

      {/* ---------------- Middle Layer: Mission Orders, Apex Boss Bar, Alerts, Tutorial, Return & Squad Modals ---------------- */}
      <div className="hud-mid">
        {/* Colossal Apex Boss Walker Threat Bar (only shows bosses visible outside Fog of War!) */}
        {!ended && !activeTerminal && (() => {
          const bosses = state.units.filter((u) => {
            if (u.hp <= 0 || !u.isColossal || !isColossalBossKind(u.kind)) return false
            const tx = Math.max(0, Math.min(MAP_TILES_W - 1, (u.xFx >> 8) >> 3))
            const ty = Math.max(0, Math.min(MAP_TILES_H - 1, (u.yFx >> 8) >> 3))
            return state.fogLive[ty * MAP_TILES_W + tx] === FOG_VISIBLE
          })
          if (bosses.length === 0) return null
          return (
            <div className={`apex-boss-stack ${questsExpanded ? 'quests-open' : ''}`} role="status" aria-label="Colossal Boss Threat">
              {bosses.map((boss) => {
                if (!isColossalBossKind(boss.kind)) return null
                const meta = COLOSSAL_BOSS_META[boss.kind]
                const hpPct = Math.max(0, Math.min(100, (boss.hp / Math.max(1, boss.maxHp)) * 100))
                const shMax = boss.bossMaxShieldHp ?? 0
                const shHp = boss.bossShieldHp ?? 0
                const shPct = shMax > 0 ? Math.max(0, Math.min(100, (shHp / shMax) * 100)) : 0
                const isExposed =
                  boss.bossArmorBroken ||
                  (boss.bossAnchoredTicks ?? 0) > 0 ||
                  (boss.bossOverheatTicks ?? 0) > 0 ||
                  (boss.bossBayOpenTicks ?? 0) > 0
                const statusText =
                  shHp > 0
                    ? `SHIELD ${shHp} · USE EMP`
                    : (boss.bossAnchoredTicks ?? 0) > 0
                      ? 'ANCHORED · THROAT EXPOSED!'
                      : (boss.bossOverheatTicks ?? 0) > 0
                        ? 'OVERHEAT VENTS OPEN!'
                        : (boss.bossBayOpenTicks ?? 0) > 0
                          ? 'DROP-BAY OPEN · HIT BELLY!'
                          : boss.bossArmorBroken
                            ? `${meta.weakpoint} CRACKED`
                            : boss.kind === 'S26'
                              ? 'SANCTUARY AURA · FLANK UNDER'
                              : 'SIEGE ARMOR · FLANK UNDER'
                return (
                  <div key={boss.id} className={`apex-boss-bar ${isExposed ? 'cracked' : ''}`}>
                    <div className="apex-boss-top">
                      <span className="apex-boss-badge">APEX</span>
                      <span className="apex-boss-name">{meta.name}</span>
                      <span className="apex-boss-state">{statusText}</span>
                      <span className="apex-boss-hp tnum">
                        {boss.hp}/{boss.maxHp}
                      </span>
                    </div>
                    {shMax > 0 && shHp > 0 && (
                      <div className="apex-boss-shield-track">
                        <div className="apex-boss-shield-fill" style={{ width: `${shPct}%` }} />
                      </div>
                    )}
                    <div className="apex-boss-track">
                      <div className="apex-boss-fill" style={{ width: `${hpPct}%` }} />
                    </div>
                  </div>
                )
              })}
            </div>
          )
        })()}

        {/* Compact Helldivers Mission Orders Tracker: tucked during Boot Camp drills 0-3, revealed & spotlighted at graduation */}
        {!ended && !activeTerminal && !resumePrompt && !bridgeOpen && (tutorialStep === null || tutorialStep >= 4) && (
          <aside
            className={`quest-panel ${questsExpanded ? 'open' : 'compact'} ${tutorialStep === 4 ? 'tut-spotlight' : ''}`}
            aria-label="Mission Orders"
          >
            <button
              type="button"
              className="quest-head"
              onClick={() => setQuestsExpanded((o) => !o)}
              aria-expanded={questsExpanded}
            >
              <span className="quest-op-dot" />
              <span className="quest-op-name">{quests.operationName}</span>
              <span className="quest-sec-pill tnum">
                SEC {quests.secondariesCompleted}/{quests.secondaries.length}
              </span>
            </button>

            {questsExpanded ? (
              <div className="quest-body">
                <div className="quest-section-lbl">PRIMARY OBJECTIVE</div>
                <div className="quest-list">
                  {quests.primarySteps.map((st, idx) => (
                    <button
                      key={st.id}
                      type="button"
                      className={`quest-item primary ${st.done ? 'done' : st.current ? 'current' : 'queued'}`}
                      onClick={() => {
                        if (st.targetX !== undefined && st.targetY !== undefined) onPeekMinimap(st.targetX, st.targetY)
                      }}
                      title="Tap to locate POI on map"
                    >
                      <span className="quest-check tnum">{st.done ? 'OK' : `${idx + 1}`}</span>
                      <span className="quest-label">{st.label}</span>
                      {st.terminalTag && !st.done && <span className="quest-term-tag">{st.terminalTag}</span>}
                      {st.progressText && <span className="quest-prog tnum">{st.progressText}</span>}
                    </button>
                  ))}
                </div>

                <div className="quest-section-lbl sec">
                  SECONDARY OBJECTIVES ({quests.secondariesCompleted}/{quests.secondaries.length})
                </div>
                <div className="quest-list">
                  {quests.secondaries.map((sq) => (
                    <button
                      key={sq.id}
                      type="button"
                      className={`quest-item secondary ${sq.done ? 'done' : ''}`}
                      onClick={() => {
                        if (sq.targetX !== undefined && sq.targetY !== undefined) onPeekMinimap(sq.targetX, sq.targetY)
                      }}
                      title={`Tap to locate POI · Reward: ${sq.rewardTag}`}
                    >
                      <span className="quest-check">{sq.done ? 'OK' : '·'}</span>
                      <span className="quest-label">{sq.title}</span>
                      <span className="quest-reward tnum">{sq.done ? 'DONE' : sq.rewardTag}</span>
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              quests.primarySteps.find((s) => s.current) && (
                <button
                  type="button"
                  className="quest-compact-cur"
                  onClick={() => {
                    const cur = quests.primarySteps.find((s) => s.current)
                    if (cur?.targetX !== undefined && cur?.targetY !== undefined) onPeekMinimap(cur.targetX, cur.targetY)
                  }}
                >
                  <span className="quest-label">{quests.primarySteps.find((s) => s.current)!.label}</span>
                  <span className="quest-prog tnum">{quests.primarySteps.find((s) => s.current)!.progressText}</span>
                </button>
              )
            )}
          </aside>
        )}

        {inviteBanner && !ended && !bridgeOpen && !refineryOpen && !activeTerminal && (
          <button type="button" className="invite-toast" onClick={onClearInviteBanner} title="Dismiss">
            <HudIcon name={/squad|room|host|co-op|join/i.test(inviteBanner) ? 'squad' : 'check'} size={12} />
            <span>{inviteBanner}</span>
            <HudIcon name="close" size={10} />
          </button>
        )}

        {!ended && !paused && !resumePrompt && !bridgeOpen && activeCaller && (
          <div className="breach-banner calling" role="alert">
            <HudIcon name="hazard" size={12} />
            <span className="tnum">
              BREACH CALL-IN · {((activeCaller.breachCastTicks ?? 0) / SIM_TICK_RATE).toFixed(1)}s — KILL OR EMP!
            </span>
          </div>
        )}

        {!ended && !paused && !resumePrompt && !bridgeOpen && !activeCaller && activeBreach && (
          <div className="breach-banner active" role="status">
            <HudIcon name="threat" size={12} />
            <span className="tnum">
              RIFT BREACH ACTIVE · WAVE {Math.max(1, activeBreach.totalWaves - activeBreach.wavesRemaining + 1)}/{activeBreach.totalWaves}
            </span>
          </div>
        )}

        {paused && !ended && !resumePrompt && !bridgeOpen && (
          <button type="button" className="paused-flag" onClick={onTogglePause}>
            <HudIcon name="play" size={12} />
            PAUSED — TAP TO RESUME
          </button>
        )}

        {tutorialStep !== null && !ended && !resumePrompt && !bridgeOpen && !activeTerminal && (
          <TutorialOverlay
            step={tutorialStep}
            heroNearRefinery={prox.nearRefinery}
            onNext={onTutorialNext}
            onBack={onTutorialBack}
            onSkip={onTutorialSkip}
            onDeployLive={onTutorialDeployLive}
            onOpenArmory={onTutorialOpenArmory}
            marks={career.marks}
          />
        )}

        {/* Returning Player: Continue Saved Run Modal */}
        {resumePrompt && !bridgeOpen && !ended && (
          <div className="debrief-backdrop">
            <div className="debrief resume-modal" role="dialog" aria-label="Continue saved mission">
              <span className="bracket tl" />
              <span className="bracket tr" />
              <span className="bracket bl" />
              <span className="bracket br" />
              <span className="debrief-kicker">
                SAVED DROP DETECTED · {BIOME_LABEL[resumePrompt.theme].toUpperCase()} SECTOR #{resumePrompt.seed}
              </span>
              <h2>WELCOME BACK, COMMANDER</h2>
              <p className="debrief-sub">
                Resume your active {CHASSIS_BY_ID[resumePrompt.chassis]?.shortName ?? 'Vanguard'} mission right where you left off, or drop into a fresh sector.
              </p>
              <div className="debrief-stats">
                <div className="dstat">
                  <HudIcon name="crystal" size={14} />
                  <span className="dstat-value tnum">
                    {resumePrompt.harvested}/{resumePrompt.quota}
                  </span>
                  <span className="dstat-label">Resources</span>
                </div>
                <div className="dstat">
                  <HudIcon name="timer" size={14} />
                  <span className="dstat-value tnum">{formatClock(resumePrompt.frame)}</span>
                  <span className="dstat-label">Elapsed</span>
                </div>
                <div className="dstat">
                  <HudIcon name="kills" size={14} />
                  <span className="dstat-value tnum">{career.missionsCompleted}</span>
                  <span className="dstat-label">Career Wins</span>
                </div>
              </div>
              <div className="modal-btn-row">
                <button type="button" className="deploy-btn" onClick={onContinueSavedRun}>
                  <HudIcon name="play" size={14} />
                  Continue Sector #{resumePrompt.seed}
                </button>
                <div className="modal-sub-row">
                  <button type="button" className="secondary-btn" onClick={onDiscardSavedRun}>
                    <HudIcon name="redeploy" size={13} />
                    New Sector
                  </button>
                  <button
                    type="button"
                    className="secondary-btn"
                    onClick={() => onOpenBridge('comms')}
                  >
                    <HudIcon name="squad" size={13} />
                    Play With Friends
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Extraction Debrief (never splits the squad) */}
        {ended && !bridgeOpen && (
          <MissionDebrief
            state={state}
            localSeatIndex={localSeatIndex}
            quests={quests}
            career={career}
            lastPayout={lastPayout}
            preMissionWallet={preMissionWallet}
            squad={squad}
            onNextSector={onNextSector}
            onRetrySector={onRetrySector}
            onOpenBridge={() => onOpenBridge('mission')}
            onOpenArmory={() => onOpenBridge('armory')}
            onOpenCruiser={() => onOpenBridge('cruiser')}
            onShareChallenge={async () => {
              const res = await onShareSquad()
              return res.method === 'sdk'
                ? `Challenge sent (${res.code})`
                : res.method === 'clipboard'
                  ? `Challenge link copied! Code: ${res.code}`
                  : `Challenge Code: ${res.code}`
            }}
          />
        )}
      </div>

      {/* ---------------- Bottom Loadout Dock + Dynamic Special Stratagems Rail ---------------- */}
      {!ended && (
        <footer className="dock-stack">
          {dialBuffer.length > 0 && !activeTerminal && (
            <div className="dial-strip" role="status" aria-label="Skycall directional dial">
              <span className="dial-label">DIAL</span>
              <span className="dial-arrows">
                {dialBuffer.map((dir, i) => (
                  <span key={i} className="dial-arrow-pip">
                    <ArrowGlyph dir={dir} size={11} />
                  </span>
                ))}
              </span>
              <span className="dial-matches">
                {[
                  ...seat0.loadout.filter((sid) => {
                    const def = STRATAGEM_BY_ID[sid]
                    const cd = seat0.cardCooldowns[sid] ?? 0
                    const depleted = def.maxUses !== null && (seat0.usesLeft[sid] ?? 0) <= 0
                    const wingBlocked = Boolean(def.strikeWing) && (seat0.wingRearmTicks > 0 || (seat0.wingCharges[sid] ?? 0) <= 0)
                    return cd <= 0 && !depleted && !wingBlocked && dialBuffer.every((a, i) => def.dialCode[i] === a)
                  }),
                  ...specials
                    .filter(
                      (sp): sp is Extract<SpecialStratagemSlot, { readonly kind: 'targeted' }> =>
                        sp.kind === 'targeted' &&
                        sp.ready &&
                        dialBuffer.every((a, i) => STRATAGEM_BY_ID[sp.stratagemId].dialCode[i] === a),
                    )
                    .map((sp) => sp.stratagemId),
                ].map((sid) => {
                  const d = STRATAGEM_BY_ID[sid]
                  return (
                    <span key={sid} className="dial-match-chip" style={{ '--card-accent': d.accentColor } as React.CSSProperties}>
                      <span>{d.shortName}</span>
                      <span className="dial-chip-code">
                        {d.dialCode.map((dir, idx) => (
                          <span key={idx} className={idx < dialBuffer.length ? 'hit' : ''}>
                            <ArrowGlyph dir={dir} size={9} />
                          </span>
                        ))}
                      </span>
                    </span>
                  )
                })}
              </span>
            </div>
          )}

          {focusDef && dialBuffer.length === 0 && (
            <div
              className={`card-tip ${focusDef.friendlyFire === 'lethal' ? 'danger' : ''}`}
              style={{ '--card-accent': focusDef.accentColor } as React.CSSProperties}
              role="status"
            >
              <StratagemIcon id={focusDef.id} size={13} className="card-tip-icon" />
              <span className="card-tip-faction" title={`${STRATAGEM_DOCTRINE_BY_ID[focusDef.faction].label} — ${STRATAGEM_DOCTRINE_BY_ID[focusDef.faction].techTag}`}>
                <FactionIcon id={focusDef.faction} size={10} />
                {STRATAGEM_DOCTRINE_BY_ID[focusDef.faction].label}
              </span>
              <span className="card-tip-name">{focusDef.name}</span>
              <span className="card-tip-code" title="Optional directional Skycall dial code (Arrow Keys)">
                {focusDef.dialCode.map((dir, i) => (
                  <ArrowGlyph key={i} dir={dir} size={9} />
                ))}
              </span>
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
          {specials.length > 0 && (
            <div className="special-dock" role="region" aria-label="Special Skycalls">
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

                  // Instant Special Stratagem or Full-Screen POI Terminal (Eagle Rearm, SEAF Uplink, Watchtower Dish, Refinery Patch, Hellbomb Terminal, Extraction Beacon, Med-Bay, Harvester Relay)
                  const activePct = sp.activeTicks > 0 ? Math.min(100, (sp.activeTicks / Math.max(1, sp.activeTotal)) * 100) : 0
                  const iconName = sp.terminalGame
                    ? 'terminal'
                    : sp.id === 'eagle-rearm'
                      ? 'rearm'
                      : sp.id === 'activate-seaf'
                        ? 'seaf'
                        : 'harvester'
                  const tutHighlightSpecial =
                    (tutorialStep === 2 && sp.id === 'eagle-rearm' && sp.ready) ||
                    (tutorialStep === 3 && Boolean(sp.terminalGame) && sp.ready)
                  return (
                    <button
                      key={sp.id}
                      type="button"
                      data-terminal-btn={sp.terminalGame ? sp.id : undefined}
                      className={[
                        'special-card',
                        'instant',
                        `src-${sp.source}`,
                        sp.terminalGame ? 'is-terminal' : '',
                        sp.ready ? 'ready' : sp.activeTicks > 0 ? 'rearming' : 'locked',
                        tutHighlightSpecial ? 'tut-spotlight' : '',
                      ].join(' ')}
                      style={{ '--card-accent': sp.accentColor } as React.CSSProperties}
                      disabled={!sp.ready || paused}
                      onClick={() => {
                        if (!sp.ready || paused) return
                        if (sp.action.type === 'rearm') onRearmWing()
                        else if (sp.terminalGame) onOpenTerminal(sp)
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

                const tutHighlightCard =
                  ready &&
                  ((tutorialStep === 1 && idx === 0) ||
                    (tutorialStep === 2 && idx > 0))

                return (
                  <button
                    key={`${idx}-${sid}`}
                    type="button"
                    className={[
                      'strat-card',
                      ready ? 'ready' : 'locked',
                      justReadySlots[idx] ? 'just-ready' : '',
                      depleted ? 'depleted' : '',
                      isSelected ? 'selected' : '',
                      isDragging ? 'dragging' : '',
                      lethal ? 'danger-ff' : '',
                      tutHighlightCard ? 'tut-spotlight' : '',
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
                    title={`${def.name}: ${def.summary} — Hold ${(['Q', 'E', 'R', 'F'][idx] ?? String(idx + 1))} (or ${idx + 1}) to aim & release, or drag onto battlefield`}
                    aria-label={`${def.name}${counterText ? `, ${counterText}` : ''}${lethal ? ', friendly fire hazard' : ''}`}
                  >
                    <span className="card-sheen" />
                    <span className="card-hotkey tnum">{['Q', 'E', 'R', 'F'][idx] ?? idx + 1}</span>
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
      )}

      {/* ---------------- Full-Screen Tactical POI Terminal (Battle Continues Live!) ---------------- */}
      {activeTerminal && !ended && (
        <TerminalOverlay
          session={activeTerminal}
          state={state}
          localSeatIndex={localSeatIndex}
          onComplete={onCompleteTerminal}
          onExit={onCloseTerminal}
        />
      )}

      {/* ---------------- Orbital Bridge: persistent squad hub (pre / mid / between drops) ---------------- */}
      {bridgeOpen && (
        <OrbitalBridge
          catalog={catalog}
          mode={bridgeMode}
          inTutorial={state.tutorialMode}
          tab={bridgeTab}
          onTabChange={onBridgeTabChange}
          live={liveDrop}
          draft={draftDrop}
          onDraftChange={onDraftDropChange}
          lastOutcome={state.phase === 'victory' ? 'victory' : state.phase === 'defeat' ? 'defeat' : null}
          state={state}
          career={career}
          friendlyFire={friendlyFire}
          activeSquadCode={activeSquadCode}
          squad={squad}
          onToggleSquadReady={onToggleSquadReady}
          spotlightSkycall={bridgeSpotlight}
          onToggleFriendlyFire={onToggleFriendlyFire}
          onDeploy={onDeployDrop}
          onClose={onCloseBridge}
          onUnlockSkycall={onUnlockSkycall}
          onUpgradeCruiserModule={onUpgradeCruiserModule}
          onShareSquad={onShareSquad}
          onJoinSquadCode={onJoinSquadCode}
          onReplayTutorial={onOpenTutorial}
          onResetAccount={onResetAccount}
        />
      )}
    </div>
  )
}
