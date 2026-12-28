import { useEffect, useMemo, useRef, useState } from 'react'
import { isAudioMuted, playCardReadySfx, subscribeAudioMuted, toggleAudioMuted } from '../audio'
import type { PlanetThemeId } from '../catalog'
import { bit8Manifest } from '../render/bit8/art'
import { listAffordableUnlocks, type BridgeMode, type BridgeTab, type DropPlan } from '../meta'
import type { CareerStats, MissionPayoutBreakdown, SavedCheckpoint, SquadInviteParams } from '../persist'
import type { SquadRoomSnapshot } from '../squadRoom'
import {
  getCampaignHudRules,
  getCampaignMission,
  type CampaignActiveMissionId,
} from '../sim/campaign'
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
  type CruiserModuleId,
  type StratagemArrow,
  type StratagemId,
} from '../sim/stratagems'
import type { DragTargetPreview } from '../render/BattleCanvas'
import { ArrowGlyph, HudIcon, StratagemIcon, type HudIconName } from './Icons'
import { MissionDebrief } from './MissionDebrief'
import { OrbitalBridge, type ShareResult } from './OrbitalBridge'
import { TerminalOverlay, type ActiveTerminalSession } from './TerminalOverlay'
import { TutorialOverlay } from './TutorialOverlay'

export interface CommsBanner {
  readonly speaker: string
  readonly text: string
}

interface HudOverlayProps {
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
  /** Active legacy tutorial step (0-based), or null when closed. */
  readonly tutorialStep: number | null
  readonly commsLine?: CommsBanner | null
  readonly onDismissComms?: () => void
  readonly stuckHint?: 'cast' | 'action' | null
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
  readonly onLaunchCampaignMission?: (missionId: CampaignActiveMissionId) => void
  readonly onSkipCampaignToFreeDrop?: () => void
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

const COMPACT_CARD_NAME: Partial<Record<StratagemId, string>> = {
  'marine-pod': 'Squad',
  'autocannon-pod': 'Sentry',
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

type ContextualAction =
  | {
      readonly key: string
      readonly kind: 'terminal'
      readonly label: string
      readonly sub?: string
      readonly icon: HudIconName
      readonly accent: string
      readonly ready: boolean
      readonly slot: Extract<SpecialStratagemSlot, { readonly kind: 'instant' }>
    }
  | {
      readonly key: string
      readonly kind: 'targeted'
      readonly label: string
      readonly sub?: string
      readonly stratagemId: StratagemId
      readonly accent: string
      readonly ready: boolean
      readonly slot: Extract<SpecialStratagemSlot, { readonly kind: 'targeted' }>
    }
  | {
      readonly key: string
      readonly kind: 'instant'
      readonly label: string
      readonly sub?: string
      readonly icon: HudIconName
      readonly accent: string
      readonly ready: boolean
      readonly slot: Extract<SpecialStratagemSlot, { readonly kind: 'instant' }>
    }
  | {
      readonly key: string
      readonly kind: 'refinery'
      readonly label: string
      readonly sub?: string
      readonly icon: HudIconName
      readonly accent: string
      readonly ready: boolean
    }

function actionLabelForTerminal(sp: Extract<SpecialStratagemSlot, { readonly kind: 'instant' }>): string {
  if (sp.id === 'activate-extraction') return 'SHUTTLE'
  if (sp.id === 'activate-watchtower') return 'ALIGN'
  if (sp.id === 'refinery-overclock') return 'PATCH'
  if (sp.id === 'activate-seaf') return 'UPLINK'
  if (sp.id === 'activate-medpad') return 'MED-BAY'
  return 'HACK'
}

export function HudOverlay({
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
  commsLine = null,
  onDismissComms,
  stuckHint = null,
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
  onLaunchCampaignMission,
  onSkipCampaignToFreeDrop,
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
  const ordersAnchorRef = useRef<HTMLDivElement | null>(null)
  const menuAnchorRef = useRef<HTMLDivElement | null>(null)
  const refineryRef = useRef<HTMLDivElement | null>(null)

  // Precompute static minimap terrain RGB lookup once per sector
  const minimapBaseRgb = useMemo(() => {
    const count = MAP_TILES_W * MAP_TILES_H
    const rgb = new Uint8Array(count * 6)
    // The map uses the ground colors of the theme. It is darker than the ground, so each mark is clear.
    const { palette, ramps, top } = bit8Manifest().terrain[sector.theme]
    const colorOf = (ramp: readonly number[], step: number) => parseInt(palette[ramp[step]!]!.slice(1), 16)
    const ground = { primary: colorOf(ramps.primary, 2), secondary: colorOf(ramps.secondary, 1), accent: colorOf(ramps.accent, 2), hazard: colorOf(ramps.hazard, 1), cliff: colorOf(ramps.secondary, 0) }
    const plateau = parseInt(palette[top[top.length - 2]![1]]!.slice(1), 16)
    for (let ti = 0; ti < count; ti++) {
      const vertex = Math.floor(ti / MAP_TILES_W) * sector.gridW + (ti % MAP_TILES_W)
      const color = sector.walkable[ti] && sector.elevation[ti] ? plateau : ground[sector.vertices[vertex]!]
      for (let c = 0; c < 3; c++) {
        const v = (color >> (16 - c * 8)) & 0xff
        rgb[ti * 6 + c] = (v * 160) >> 8
        rgb[ti * 6 + 3 + c] = (v * 88) >> 8
      }
    }
    minimapFogRef.current = null
    return rgb
  }, [sector])

  // Make background HUD layers inert while Orbital Bridge modal is open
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

  const [ordersOpen, setOrdersOpen] = useState(false)
  const [menuOpen, setMenuOpen] = useState(false)
  const [refineryOpen, setRefineryOpen] = useState(false)
  const [actionCycleIdx, setActionCycleIdx] = useState(0)
  const [audioMuted, setAudioMuted] = useState<boolean>(() => isAudioMuted())
  const [minimapPanTick, setMinimapPanTick] = useState(0)
  const minimapDragIdRef = useRef<number | null>(null)
  const [hoverSlot, setHoverSlot] = useState<number | null>(null)
  const [justReadySlots, setJustReadySlots] = useState<Readonly<Record<number, boolean>>>({})
  const prevSlotReadyRef = useRef<boolean[]>([])
  const readyTimersRef = useRef<Map<number, number>>(new Map())

  useEffect(() => subscribeAudioMuted(setAudioMuted), [])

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

  // Close popovers on outside click / Escape
  useEffect(() => {
    if (!ordersOpen) return
    const onDown = (e: PointerEvent) => {
      if (ordersAnchorRef.current?.contains(e.target as Node)) return
      setOrdersOpen(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        setOrdersOpen(false)
      }
    }
    const autoClose = window.setTimeout(() => setOrdersOpen(false), 6500)
    window.addEventListener('pointerdown', onDown, true)
    window.addEventListener('keydown', onKey, true)
    return () => {
      window.clearTimeout(autoClose)
      window.removeEventListener('pointerdown', onDown, true)
      window.removeEventListener('keydown', onKey, true)
    }
  }, [ordersOpen])

  useEffect(() => {
    if (!menuOpen) return
    const onDown = (e: PointerEvent) => {
      if (menuAnchorRef.current?.contains(e.target as Node)) return
      setMenuOpen(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        setMenuOpen(false)
      }
    }
    window.addEventListener('pointerdown', onDown, true)
    window.addEventListener('keydown', onKey, true)
    return () => {
      window.removeEventListener('pointerdown', onDown, true)
      window.removeEventListener('keydown', onKey, true)
    }
  }, [menuOpen])

  const hudRules = useMemo(() => getCampaignHudRules(state.campaignMission), [state.campaignMission])
  const activeCampaignDef = useMemo(() => getCampaignMission(state.campaignMission), [state.campaignMission])
  const seat0 = state.seats[localSeatIndex] ?? state.seats[0]!
  const prox = getHeroProximityInfo(state, sector, localSeatIndex)
  const specials = getSpecialStratagems(state, sector, localSeatIndex)
  const quests = useMemo(() => resolveMissionQuests(state, sector), [state, sector])
  const affordableUpgrades = FIELD_UPGRADES.filter((u) => !state.upgrades[u.id] && state.salvage >= u.cost).length
  const ended = state.phase === 'victory' || state.phase === 'defeat'
  const affordableUnlocks = useMemo(() => listAffordableUnlocks(career), [career])
  const affordableArmoryCount = affordableUnlocks.length
  const preferredUnlockTab: BridgeTab = affordableUnlocks.length > 0 ? 'upgrades' : 'mission'
  const isNetworkedCoop = Boolean(squad && squad.mode === 'live-room' && squad.humanCount > 1)
  const isCoopGuest = Boolean(squad && squad.mode === 'live-room' && !squad.isHost)

  // Close popovers when modal/terminal/end opens
  useEffect(() => {
    if (bridgeOpen || activeTerminal || ended) {
      setOrdersOpen(false)
      setMenuOpen(false)
    }
  }, [bridgeOpen, activeTerminal, ended])

  useEffect(() => {
    if ((!prox.nearRefinery || !hudRules.refineryShop || bridgeOpen || Boolean(activeTerminal) || paused || ended) && refineryOpen) {
      setRefineryOpen(false)
    }
  }, [prox.nearRefinery, hudRules.refineryShop, bridgeOpen, activeTerminal, paused, ended, refineryOpen])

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

  // Detect per-slot Skycall cooldown completion -> subtle sheen pop + crystalline chime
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

  // Build prioritized contextual Action Button queue (replaces the floating .special-dock rail!)
  const contextualActions = useMemo<readonly ContextualAction[]>(() => {
    const list: ContextualAction[] = []
    // 1. Nearby POI Terminals (highest priority: HACK / ALIGN / PATCH / SHUTTLE)
    for (const sp of specials) {
      if (sp.kind === 'instant' && sp.terminalGame) {
        const subLabel = sp.costLabel && !/^HACK$/i.test(sp.costLabel.trim()) ? sp.costLabel : undefined
        list.push({
          key: sp.id,
          kind: 'terminal',
          label: actionLabelForTerminal(sp),
          sub: subLabel,
          icon: sp.id === 'activate-extraction' ? 'extract' : 'terminal',
          accent: sp.accentColor,
          ready: sp.ready,
          slot: sp,
        })
      }
    }
    // 2. Targeted Mission Specials (Bastion Gun barrage / Core Bomb)
    for (const sp of specials) {
      if (sp.kind === 'targeted') {
        const def = STRATAGEM_BY_ID[sp.stratagemId]
        list.push({
          key: sp.id,
          kind: 'targeted',
          label: sp.stratagemId === 'seaf-barrage' ? 'BASTION' : 'BOMB',
          sub: sp.usesLeft !== null ? `x${sp.usesLeft}` : undefined,
          stratagemId: sp.stratagemId,
          accent: def.accentColor,
          ready: sp.ready,
          slot: sp,
        })
      }
    }
    // 3. Nearby Refinery Upgrades (when affordable upgrades exist)
    if (prox.nearRefinery && hudRules.refineryShop && affordableUpgrades > 0) {
      list.push({
        key: 'refinery-shop',
        kind: 'refinery',
        label: 'UPGRADE',
        sub: `+${affordableUpgrades}`,
        icon: 'salvage',
        accent: '#5ee88d',
        ready: true,
      })
    }
    // 4. Other Instant Specials (Eagle Rearm / Harvester Mule)
    for (const sp of specials) {
      if (sp.kind === 'instant' && !sp.terminalGame) {
        list.push({
          key: sp.id,
          kind: 'instant',
          label: sp.id === 'eagle-rearm' ? (sp.activeTicks > 0 ? `${formatSeconds(sp.activeTicks)}s` : 'REARM') : 'MULE',
          sub: sp.costLabel,
          icon: sp.id === 'eagle-rearm' ? 'rearm' : 'harvester',
          accent: sp.accentColor,
          ready: sp.ready,
          slot: sp,
        })
      }
    }
    // 5. Nearby Refinery (browse upgrades even if 0 affordable right now)
    if (prox.nearRefinery && hudRules.refineryShop && affordableUpgrades === 0 && FIELD_UPGRADES.some((u) => !state.upgrades[u.id])) {
      list.push({
        key: 'refinery-shop',
        kind: 'refinery',
        label: 'REFINERY',
        icon: 'salvage',
        accent: '#4df5b4',
        ready: true,
      })
    }
    return list
  }, [specials, prox.nearRefinery, hudRules.refineryShop, affordableUpgrades, state.upgrades])

  const activeAction =
    contextualActions.length > 0 ? contextualActions[actionCycleIdx % contextualActions.length]! : null

  useEffect(() => {
    if (actionCycleIdx >= contextualActions.length && contextualActions.length > 0) {
      setActionCycleIdx(0)
    }
  }, [actionCycleIdx, contextualActions.length])

  // Active Rift Breach call-in or live breach portal
  const activeCaller = state.units.find((u) => u.team === 'eldritch' && (u.breachCastTicks ?? 0) > 0)
  const activeBreach = state.breaches[0] ?? null

  const extractDurationSec = activeCampaignDef ? activeCampaignDef.sim.extractDurationSec : 35
  const extractTotal = Math.max(1, extractDurationSec * SIM_TICK_RATE)
  const extractPct = Math.max(0, Math.min(100, ((extractTotal - state.extractTicksLeft) / extractTotal) * 100))

  // Render crisp Fog-of-War Minimap (only when radar is revealed)
  useEffect(() => {
    if (!hudRules.radar) return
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

    // Threat zone of each monolith: a checkerboard disc
    for (const st of state.structures) {
      if (st.destroyed || st.kind !== 'monolith') continue
      const mx = st.x >> 3
      const my = st.y >> 3
      ctx.fillStyle = '#4a2a78'
      for (let y = -6; y <= 6; y++) for (let x = (y & 1) - 6; x <= 6; x += 2) if (x * x + y * y <= 40) ctx.fillRect(mx + x, my + y, 1, 1)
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

    if (quests.activePrimaryTarget) {
      const qx = quests.activePrimaryTarget.x >> 3
      const qy = quests.activePrimaryTarget.y >> 3
      ctx.strokeStyle = pulseOn ? '#ffbe38' : '#be6d46'
      ctx.lineWidth = 1
      ctx.strokeRect(qx - 3.5, qy - 3.5, 7, 7)
    }

    for (const u of state.units) {
      const tx = (u.xFx >> 8) >> 3
      const ty = (u.yFx >> 8) >> 3
      if (u.team === 'eldritch' && u.isColossal) {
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
      const vw = Math.min(MAP_TILES_W - 1, Math.round(mainC.width / cam.zoom / 8))
      const vh = Math.min(MAP_TILES_H - 1, Math.round(mainC.height / cam.zoom / 8))
      const rx = Math.max(0, Math.min(MAP_TILES_W - 1 - vw, Math.round(cam.x / 8 - vw / 2))) + 0.5
      const ry = Math.max(0, Math.min(MAP_TILES_H - 1 - vh, Math.round(cam.y / 8 - vh / 2))) + 0.5
      ctx.strokeStyle = '#dce4f9'
      ctx.lineWidth = 1
      ctx.strokeRect(rx, ry, vw, vh)
    }
  }, [hudRules.radar, state, sector, quests, cameraRef, canvasRef, zoom, minimapPanTick, minimapBaseRgb])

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

  // Current active objective step (ONE unified source of truth!)
  const curPrimaryStep = quests.primarySteps.find((s) => s.current) ?? quests.primarySteps[quests.primarySteps.length - 1]
  const objectiveIcon: HudIconName =
    state.phase === 'extracting'
      ? 'extract'
      : quests.operationId === 'harvest-convoy'
        ? 'crystal'
        : quests.operationId === 'monolith-purge'
          ? 'monolith-eye'
          : 'comms'

  // Details strip: 1 calm line only while hovering a card with mouse or actively armed/dragging
  const focusSlot = dragPreview?.slotIndex ?? armedSlot ?? hoverSlot
  const focusId: StratagemId | undefined =
    dragPreview?.stratagemId ??
    armedSpecialId ??
    (focusSlot !== null && focusSlot !== undefined ? seat0.loadout[focusSlot] : undefined)
  const focusDef = focusId ? STRATAGEM_BY_ID[focusId] : null

  // Single prioritized mid-screen banner (never stack multiple alerts!)
  const topBanner:
    | { readonly kind: 'caller'; readonly text: string }
    | { readonly kind: 'breach'; readonly text: string }
    | { readonly kind: 'comms'; readonly speaker: string; readonly text: string }
    | { readonly kind: 'invite'; readonly text: string }
    | null = (() => {
    if (ended || paused || resumePrompt || bridgeOpen || activeTerminal) return null
    if (activeCaller) {
      return {
        kind: 'caller',
        text: `BREACH CALL-IN · ${((activeCaller.breachCastTicks ?? 0) / SIM_TICK_RATE).toFixed(1)}s — KILL OR EMP`,
      }
    }
    if (activeBreach) {
      return {
        kind: 'breach',
        text: `RIFT BREACH · WAVE ${Math.max(1, activeBreach.totalWaves - activeBreach.wavesRemaining + 1)}/${activeBreach.totalWaves}`,
      }
    }
    if (commsLine) {
      return { kind: 'comms', speaker: commsLine.speaker, text: commsLine.text }
    }
    if (inviteBanner && !refineryOpen) {
      return { kind: 'invite', text: inviteBanner }
    }
    return null
  })()

  return (
    <div ref={hudRootRef} className="hud-root">
      {/* ---------------- Calm, Simplified Top HUD ---------------- */}
      {!ended && (
        <header className="hud-top">
          <div className="hud-left">
            {/* Single Unified Objective Chip + Collapsible Orders Sheet */}
            <div className="orders-anchor" ref={ordersAnchorRef}>
              <button
                type="button"
                className={`obj-chip ${state.phase === 'extracting' ? 'extracting' : ''} ${ordersOpen ? 'open' : ''}`}
                onClick={() => {
                  if (hudRules.ordersSheet) {
                    setOrdersOpen((o) => !o)
                  } else if (curPrimaryStep?.targetX !== undefined && curPrimaryStep?.targetY !== undefined) {
                    onPeekMinimap(curPrimaryStep.targetX, curPrimaryStep.targetY)
                  }
                }}
                aria-expanded={hudRules.ordersSheet ? ordersOpen : undefined}
                title={hudRules.ordersSheet ? 'Tap to inspect Mission Orders' : 'Tap to locate objective'}
                data-testid="hud-objective-chip"
              >
                <HudIcon name={objectiveIcon} size={13} className="obj-icon" />
                {state.phase === 'extracting' ? (
                  <>
                    <span className="obj-text">
                      {state.extractionArmed ? `Hold Pad · ${formatSeconds(state.extractTicksLeft)}s` : 'Extraction Beacon'}
                    </span>
                    {state.extractionArmed && (
                      <span className="obj-progress">
                        <span style={{ width: `${extractPct}%` }} />
                      </span>
                    )}
                  </>
                ) : (
                  <>
                    <span className="obj-text">{curPrimaryStep?.label ?? quests.operationName}</span>
                    {curPrimaryStep?.progressText && (
                      <span className="obj-prog tnum">{curPrimaryStep.progressText}</span>
                    )}
                    {quests.primarySteps.length > 1 && (
                      <span className="obj-pips" aria-hidden="true">
                        {quests.primarySteps.map((s) => (
                          <span key={s.id} className={`obj-pip ${s.done ? 'done' : s.current ? 'cur' : ''}`} />
                        ))}
                      </span>
                    )}
                  </>
                )}
                {hudRules.ordersSheet && <span className="obj-caret" aria-hidden="true">{ordersOpen ? '▴' : '▾'}</span>}
              </button>

              {ordersOpen && hudRules.ordersSheet && !activeTerminal && !bridgeOpen && (
                <div className="orders-sheet" role="dialog" aria-label="Mission Orders">
                  <div className="orders-head">
                    <span className="orders-title">
                      {activeCampaignDef ? `${activeCampaignDef.code}: ${activeCampaignDef.title}` : quests.operationName}
                    </span>
                    <span className="orders-clock tnum">{formatClock(state.frame)}</span>
                  </div>
                  <div className="orders-list">
                    {quests.primarySteps.map((st, idx) => (
                      <button
                        key={st.id}
                        type="button"
                        className={`orders-row primary ${st.done ? 'done' : st.current ? 'current' : 'queued'}`}
                        onClick={() => {
                          if (st.targetX !== undefined && st.targetY !== undefined) onPeekMinimap(st.targetX, st.targetY)
                          setOrdersOpen(false)
                        }}
                      >
                        <span className="orders-mark tnum">{st.done ? '✓' : idx + 1}</span>
                        <span className="orders-label">{st.label}</span>
                        {st.progressText && <span className="orders-val tnum">{st.progressText}</span>}
                      </button>
                    ))}
                  </div>
                  {quests.secondaries.length > 0 && (
                    <>
                      <div className="orders-subhead">
                        BONUS OPS ({quests.secondariesCompleted}/{quests.secondaries.length})
                      </div>
                      <div className="orders-list">
                        {quests.secondaries.map((sq) => (
                          <button
                            key={sq.id}
                            type="button"
                            className={`orders-row secondary ${sq.done ? 'done' : ''}`}
                            onClick={() => {
                              if (sq.targetX !== undefined && sq.targetY !== undefined) onPeekMinimap(sq.targetX, sq.targetY)
                              setOrdersOpen(false)
                            }}
                          >
                            <span className="orders-mark">{sq.done ? '✓' : '·'}</span>
                            <span className="orders-label">{sq.title}</span>
                            <span className="orders-reward tnum">{sq.done ? 'Done' : sq.rewardTag}</span>
                          </button>
                        ))}
                      </div>
                    </>
                  )}
                </div>
              )}
            </div>

            {/* Single Non-Clickable Salvage Pill (distinct hex-nut icon, revealed M2+) */}
            {hudRules.salvage && (
              <div className="pill salvage-clean" title="Spendable Salvage (upgrade at Field Refinery)">
                <HudIcon name="salvage" size={12} />
                <span className="pill-value tnum">{state.salvage}</span>
              </div>
            )}

            {/* Conditional Harvesters Alert Pill: hidden in M1 and whenever all harvesters are alive! */}
            {hudRules.salvage && prox.harvestersMax > 0 && prox.harvestersAlive < prox.harvestersMax && (
              <div className="pill harvesters warn" title="Harvester down — rebuild at Dropzone Refinery">
                <HudIcon name="harvester" size={13} />
                <span className="pill-value tnum">
                  {prox.harvestersAlive}/{prox.harvestersMax}
                </span>
              </div>
            )}

            {/* Conditional Reinforce Pill: hidden unless running low (< 3 charges)! */}
            {state.reinforceCharges < 3 && (
              <div className="pill reinforce low" title="Reinforce charges remaining">
                <HudIcon name="reinforce" size={13} />
                <span className="pill-value tnum">{state.reinforceCharges}</span>
              </div>
            )}
          </div>

          <div className="hud-right">
            {/* Single 44x44 Mission Menu Button (replaces 6 cluttered top-right buttons!) */}
            <div className="menu-anchor" ref={menuAnchorRef}>
              <button
                type="button"
                className={`menu-btn ${menuOpen || bridgeOpen ? 'active' : ''}`}
                onClick={() => setMenuOpen((o) => !o)}
                title="Mission Menu"
                aria-label="Open Mission Menu"
                aria-expanded={menuOpen}
                data-testid="hud-menu-btn"
              >
                <HudIcon name="menu" size={18} />
                {affordableArmoryCount > 0 && <span className="menu-dot" aria-hidden="true" />}
              </button>

              {menuOpen && (
                <div className="quick-menu" role="menu" aria-label="Mission Menu">
                  {!isNetworkedCoop && (
                    <button
                      type="button"
                      className="qm-item"
                      role="menuitem"
                      onClick={() => {
                        setMenuOpen(false)
                        onTogglePause()
                      }}
                    >
                      <HudIcon name={paused ? 'play' : 'pause'} size={14} />
                      <span>{paused ? 'Resume Mission' : 'Pause Mission'}</span>
                    </button>
                  )}
                  <button
                    type="button"
                    className="qm-item"
                    role="menuitem"
                    onClick={() => {
                      setMenuOpen(false)
                      onOpenBridge(preferredUnlockTab)
                    }}
                  >
                    <HudIcon name="bridge" size={14} />
                    <span>Orbital Bridge</span>
                    {affordableArmoryCount > 0 && <span className="qm-badge tnum">{affordableArmoryCount} ready</span>}
                  </button>
                  <button
                    type="button"
                    className="qm-item"
                    role="menuitem"
                    onClick={() => {
                      setMenuOpen(false)
                      onOpenBridge('squad')
                    }}
                  >
                    <HudIcon name="squad" size={14} />
                    <span>Squad &amp; Invite</span>
                  </button>
                  <div className="qm-sep" />
                  <button
                    type="button"
                    className="qm-item"
                    role="menuitem"
                    onClick={() => toggleAudioMuted()}
                  >
                    <HudIcon name={audioMuted ? 'mute' : 'sound'} size={14} />
                    <span>Audio</span>
                    <span className="qm-state">{audioMuted ? 'Off' : 'On'}</span>
                  </button>
                  {(!activeCampaignDef || activeCampaignDef.id >= 3) && (
                    <button
                      type="button"
                      className="qm-item"
                      role="menuitem"
                      disabled={paused || isCoopGuest}
                      onClick={() => onToggleFriendlyFire()}
                    >
                      <HudIcon name="hazard" size={14} />
                      <span>Friendly Fire</span>
                      <span className={`qm-state ${state.friendlyFireEnabled ? 'on' : ''}`}>
                        {state.friendlyFireEnabled ? 'On' : 'Off'}
                      </span>
                    </button>
                  )}
                  <button
                    type="button"
                    className="qm-item"
                    role="menuitem"
                    onClick={() => onCycleZoom()}
                  >
                    <HudIcon name="zoom" size={14} />
                    <span>Camera Zoom</span>
                    <span className="qm-state tnum">{zoom}x</span>
                  </button>
                  <div className="qm-sep" />
                  <button
                    type="button"
                    className="qm-item"
                    role="menuitem"
                    disabled={isCoopGuest}
                    onClick={() => {
                      setMenuOpen(false)
                      onRetrySector()
                    }}
                  >
                    <HudIcon name="redeploy" size={14} />
                    <span>Restart Drop</span>
                  </button>
                  {activeCampaignDef && onSkipCampaignToFreeDrop && (
                    <button
                      type="button"
                      className="qm-item dim"
                      role="menuitem"
                      onClick={() => {
                        setMenuOpen(false)
                        onSkipCampaignToFreeDrop()
                      }}
                    >
                      <HudIcon name="arrow-right" size={14} />
                      <span>Skip to Free Drop</span>
                    </button>
                  )}
                </div>
              )}
            </div>

            {/* Radar (revealed M3+, threat-tinted frame + corner zoom toggle!) */}
            {hudRules.radar && (
              <div
                className={`radar ${state.threatLevel >= 3 ? 'threat-3' : state.threatLevel === 2 ? 'threat-2' : ''}`}
                title="Tap or drag radar to peek through explored sector"
              >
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
                <button
                  type="button"
                  className="radar-zoom tnum"
                  onClick={(e) => {
                    e.stopPropagation()
                    onCycleZoom()
                  }}
                  title={`Camera Zoom ${zoom}x`}
                  aria-label={`Camera Zoom ${zoom}x`}
                >
                  {zoom}x
                </button>
              </div>
            )}
          </div>
        </header>
      )}

      {/* ---------------- Middle Layer: Boss Bar, Single Priority Banner, Modals ---------------- */}
      <div className="hud-mid">
        {/* Colossal Apex Boss Bar (revealed M5 / Free Drop, only when visible outside fog) */}
        {!ended && !activeTerminal && hudRules.bossBar && (() => {
          const bosses = state.units.filter((u) => {
            if (u.hp <= 0 || !u.isColossal || !isColossalBossKind(u.kind)) return false
            const tx = Math.max(0, Math.min(MAP_TILES_W - 1, (u.xFx >> 8) >> 3))
            const ty = Math.max(0, Math.min(MAP_TILES_H - 1, (u.yFx >> 8) >> 3))
            return state.fogLive[ty * MAP_TILES_W + tx] === FOG_VISIBLE
          })
          if (bosses.length === 0) return null
          return (
            <div className="apex-boss-stack" role="status" aria-label="Colossal Boss Threat">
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
                    ? 'SHIELDED · USE EMP'
                    : (boss.bossAnchoredTicks ?? 0) > 0
                      ? 'CORE EXPOSED'
                      : (boss.bossOverheatTicks ?? 0) > 0
                        ? 'VENTS OPEN'
                        : (boss.bossBayOpenTicks ?? 0) > 0
                          ? 'BELLY EXPOSED'
                          : boss.bossArmorBroken
                            ? `${meta.weakpoint} CRACKED`
                            : 'ARMORED'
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

        {/* Single Prioritized Top Alert Banner: Breach > Invite Toast (Comms renders calmly above dock!) */}
        {topBanner?.kind === 'caller' && (
          <div className="breach-banner calling" role="alert">
            <HudIcon name="hazard" size={12} />
            <span className="tnum">{topBanner.text}</span>
          </div>
        )}
        {topBanner?.kind === 'breach' && (
          <div className="breach-banner active" role="status">
            <HudIcon name="threat" size={12} />
            <span className="tnum">{topBanner.text}</span>
          </div>
        )}
        {topBanner?.kind === 'invite' && (
          <button type="button" className="invite-toast" onClick={onClearInviteBanner} title="Dismiss">
            <HudIcon name={/squad|room|host|co-op|join/i.test(topBanner.text) ? 'squad' : 'check'} size={12} />
            <span>{topBanner.text}</span>
            <HudIcon name="close" size={10} />
          </button>
        )}

        {paused && !ended && !resumePrompt && !bridgeOpen && (
          <button type="button" className="paused-flag" onClick={onTogglePause}>
            <HudIcon name="play" size={12} />
            PAUSED — TAP TO RESUME
          </button>
        )}

        {/* Legacy Boot Camp overlay (only if explicitly triggered via drill replay) */}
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
                SAVED DROP · {BIOME_LABEL[resumePrompt.theme].toUpperCase()} SECTOR #{resumePrompt.seed}
              </span>
              <h2>WELCOME BACK, COMMANDER</h2>
              <p className="debrief-sub">
                Resume your active {CHASSIS_BY_ID[resumePrompt.chassis]?.shortName ?? 'Vanguard'} mission or launch a new drop.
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
                  <span className="dstat-label">Victories</span>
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
                  <button type="button" className="secondary-btn" onClick={() => onOpenBridge('squad')}>
                    <HudIcon name="squad" size={13} />
                    Play With Friends
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Calm Extraction Debrief */}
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
            onOpenUpgrades={() => onOpenBridge('upgrades')}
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

      {/* ---------------- Bottom Dock: Comms Subtitle + Clean Cards + Single Contextual Gold Action Button ---------------- */}
      {!ended && (
        <footer className="dock-stack">
          {/* Diegetic 1-Line Radio Comms Bar (positioned cleanly above dock so it never collides with Radar or Objective Chip!) */}
          {topBanner?.kind === 'comms' && !refineryOpen && !focusDef && dialBuffer.length === 0 && (
            <button
              type="button"
              className="comms-strip"
              onClick={() => onDismissComms?.()}
              role="status"
              aria-label={`${topBanner.speaker}: ${topBanner.text}`}
            >
              <span className="comms-badge">
                <HudIcon name="comms" size={11} />
                <span>{topBanner.speaker}</span>
              </span>
              <span className="comms-text">{topBanner.text}</span>
            </button>
          )}

          {/* Dial Strip: only on M5 / Free Drop when actively dialing */}
          {hudRules.dial && dialBuffer.length > 0 && !activeTerminal && (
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
                    </span>
                  )
                })}
              </span>
            </div>
          )}

          {/* Field Refinery Upgrade Popover (opened via the unified Action Button) */}
          {refineryOpen && prox.nearRefinery && hudRules.refineryShop && !ended && (
            <div className="refinery-popover dock-refinery" ref={refineryRef} role="dialog" aria-label="Field Refinery upgrades">
              <div className="rp-head">
                <HudIcon name="salvage" size={12} />
                <span>FIELD REFINERY</span>
                <span className="rp-bal tnum">{state.salvage} Salvage</span>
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

          {/* Calm 1-Line Card Tooltip (only when hovering with mouse or actively armed/dragging) */}
          {focusDef && dialBuffer.length === 0 && !refineryOpen && (
            <div
              className={`card-tip ${focusDef.friendlyFire === 'lethal' && state.friendlyFireEnabled ? 'danger' : ''}`}
              style={{ '--card-accent': focusDef.accentColor } as React.CSSProperties}
              role="status"
            >
              <StratagemIcon id={focusDef.id} size={13} className="card-tip-icon" />
              <span className="card-tip-name">{focusDef.name}</span>
              <span className="card-tip-meta tnum">{(focusDef.calldownTicks / SIM_TICK_RATE).toFixed(1)}s drop</span>
              {focusDef.friendlyFire === 'lethal' && state.friendlyFireEnabled && (
                <span className="card-tip-ff">
                  <HudIcon name="hazard" size={9} />
                  Hits allies
                </span>
              )}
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

                const counterText =
                  def.strikeWing && wingRem !== null
                    ? `${wingRem}/${def.strikeWing.maxCharges}`
                    : usesRem !== null
                      ? `x${usesRem}`
                      : null

                const highlightCard =
                  ready &&
                  ((stuckHint === 'cast' && idx === 0) ||
                    (tutorialStep === 1 && idx === 0) ||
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
                      highlightCard ? 'tut-spotlight' : '',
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
                    aria-label={`${def.name}${counterText ? `, ${counterText}` : ''}`}
                  >
                    <span className="card-sheen" />
                    <span className="card-hotkey tnum">{['Q', 'E', 'R', 'F'][idx] ?? idx + 1}</span>
                    {counterText && (
                      <span className={`card-count tnum ${isWing ? 'wing' : 'limited'}`}>{counterText}</span>
                    )}
                    <span className="card-emblem">
                      <StratagemIcon id={def.id} size={24} />
                    </span>
                    <span className="card-title">{COMPACT_CARD_NAME[def.id] ?? def.shortName}</span>
                    {(activeTimerTicks > 0 || (isWing && wingRem === 0)) && !depleted && (
                      <span className="card-cd-curtain" style={{ height: `${wingRearming || activeTimerTicks > 0 ? cdPct : 100}%` }}>
                        <span className="card-cd-text tnum">
                          {wingRearming
                            ? `${formatSeconds(seat0.wingRearmTicks)}s`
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

              {/* Single Inline Round Gold Contextual Action Button */}
              {activeAction && (
                <div className="action-btn-wrap">
                  <button
                    type="button"
                    data-terminal-btn={activeAction.kind === 'terminal' ? activeAction.slot.id : undefined}
                    data-testid="hud-action-btn"
                    className={[
                      'action-btn',
                      `kind-${activeAction.kind}`,
                      activeAction.ready ? 'ready' : 'locked',
                      activeAction.kind === 'targeted' && armedSpecialId === activeAction.stratagemId ? 'selected' : '',
                      stuckHint === 'action' && activeAction.ready ? 'tut-spotlight' : '',
                    ].join(' ')}
                    style={{ '--action-accent': activeAction.accent } as React.CSSProperties}
                    disabled={!activeAction.ready || paused}
                    onPointerDown={(e) => {
                      if (activeAction.kind === 'targeted' && activeAction.ready) {
                        onStartSpecialDrag(
                          activeAction.slot.id,
                          activeAction.stratagemId,
                          activeAction.slot.zoneAnchor,
                          e,
                        )
                      }
                    }}
                    onClick={() => {
                      if (!activeAction.ready || paused) return
                      if (activeAction.kind === 'terminal') {
                        onOpenTerminal(activeAction.slot)
                      } else if (activeAction.kind === 'targeted') {
                        onArmSpecial(armedSpecialId === activeAction.stratagemId ? null : activeAction.stratagemId)
                      } else if (activeAction.kind === 'refinery') {
                        setRefineryOpen((o) => !o)
                      } else if (activeAction.slot.action.type === 'rearm') {
                        onRearmWing()
                      } else {
                        onRedeemAction(activeAction.slot.action.redeemAction)
                      }
                    }}
                    aria-label={activeAction.label}
                  >
                    <span className="action-btn-icon">
                      {activeAction.kind === 'targeted' ? (
                        <StratagemIcon id={activeAction.stratagemId} size={20} />
                      ) : (
                        <HudIcon name={activeAction.icon} size={18} />
                      )}
                    </span>
                    <span className="action-btn-label">{activeAction.label}</span>
                    {activeAction.sub && <span className="action-btn-sub tnum">{activeAction.sub}</span>}
                  </button>
                  {contextualActions.length > 1 && (
                    <button
                      type="button"
                      className="action-cycle-pip tnum"
                      onClick={(e) => {
                        e.stopPropagation()
                        setActionCycleIdx((n) => (n + 1) % contextualActions.length)
                      }}
                      title="Switch contextual action"
                      aria-label={`Switch action (${contextualActions.length} available)`}
                    >
                      +{contextualActions.length - 1}
                    </button>
                  )}
                </div>
              )}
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

      {/* ---------------- Orbital Bridge: 4-Tab Quiet Command Hub ---------------- */}
      {bridgeOpen && (
        <OrbitalBridge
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
          onLaunchCampaignMission={onLaunchCampaignMission}
          onSkipCampaignToFreeDrop={onSkipCampaignToFreeDrop}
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
