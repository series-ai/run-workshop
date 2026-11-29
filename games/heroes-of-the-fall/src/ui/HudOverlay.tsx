import { useEffect, useMemo, useRef, useState } from 'react'
import { LEAF_2D, type HotfCatalog, type PlanetThemeId, type RosterUnitEntry } from '../catalog'
import type { CareerStats, MissionPayoutBreakdown, SavedCheckpoint, SquadInviteParams } from '../persist'
import { FOG_EXPLORED, FOG_VISIBLE } from '../sim/fogOfWar'
import { resolveMissionQuests } from '../sim/quests'
import { MAP_TILES_H, MAP_TILES_W, WORLD_H, WORLD_W, type GeneratedSector } from '../sim/sectorGen'
import {
  COLOSSAL_BOSS_META,
  ENEMY_FRONT_BY_THEME,
  getHeroProximityInfo,
  getSpecialStratagems,
  isColossalBossKind,
  isPassiveSlotOccupied,
  type HeroesFallState,
  type RedeemActionId,
  type SpecialStratagemSlot,
} from '../sim/step'
import {
  CHASSIS_BY_ID,
  CRUISER_MODULES,
  FIELD_UPGRADES,
  HERO_FACTIONS,
  HEROES_BY_FACTION,
  PASSIVE_BY_ID,
  PASSIVE_MODS,
  resolveEffectiveDeck,
  SIM_TICK_RATE,
  SKYCALL_UNLOCK_COST,
  STRATAGEM_BY_ID,
  STRATAGEM_DOCTRINE_BY_ID,
  STRATAGEM_DOCTRINES,
  type CruiserModuleId,
  type HeroChassisId,
  type HeroFactionId,
  type PassiveModId,
  type StratagemArrow,
  type StratagemId,
} from '../sim/stratagems'
import type { DragTargetPreview } from '../render/BattleCanvas'
import { useSpriteBatch } from '../spriteCache'
import { ArrowGlyph, BiomeIcon, BrandMark, FactionIcon, HudIcon, PassiveIcon, StratagemIcon } from './Icons'
import { TerminalOverlay, type ActiveTerminalSession } from './TerminalOverlay'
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
  readonly customDeck: readonly StratagemId[] | null
  readonly paused: boolean
  readonly zoom: number
  readonly armedSlot: number | null
  readonly armedSpecialId: StratagemId | null
  readonly dragPreview: DragTargetPreview | null
  /** Active tutorial step (0-based), or null when the guide is closed. */
  readonly tutorialStep: number | null
  readonly career: CareerStats
  readonly lastPayout: MissionPayoutBreakdown | null
  readonly resumePrompt: SavedCheckpoint | null
  readonly squadModalOpen: boolean
  readonly activeSquadCode: string
  readonly inviteBanner: string | null
  readonly onClearInviteBanner: () => void
  readonly onApplyLoadout: (
    t: PlanetThemeId,
    c: HeroChassisId,
    p: PassiveModId,
    deck?: readonly StratagemId[] | null,
  ) => void
  readonly onUnlockSkycall: (id: StratagemId) => Promise<boolean>
  readonly onUpgradeCruiserModule: (id: CruiserModuleId) => Promise<boolean>
  readonly onTogglePause: () => void
  readonly onMenuOpenChange: (open: boolean) => void
  readonly onToggleFriendlyFire: () => void
  readonly onCycleZoom: () => void
  readonly onRetrySector: () => void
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
  readonly onResetAccount: () => void
  readonly onTutorialNext: () => void
  readonly onTutorialBack: () => void
  readonly onTutorialSkip: () => void
  readonly onContinueSavedRun: () => void
  readonly onDiscardSavedRun: () => void
  readonly onOpenSquadModal: () => void
  readonly onCloseSquadModal: () => void
  readonly onJoinSquadCode: (rawCode: string) => SquadInviteParams | null
  readonly onShareSquad: () => Promise<{ readonly method: 'sdk' | 'clipboard' | 'code'; readonly url: string; readonly code: string }>
  readonly activeTerminal: ActiveTerminalSession | null
  readonly dialBuffer: readonly StratagemArrow[]
  readonly onOpenTerminal: (sp: Extract<SpecialStratagemSlot, { readonly kind: 'instant' }>) => void
  readonly onCloseTerminal: () => void
  readonly onCompleteTerminal: (action: RedeemActionId) => void
}

const BIOME_BUTTONS: ReadonlyArray<{ readonly id: PlanetThemeId; readonly label: string }> = [
  { id: 'temperate', label: 'Frontier' },
  { id: 'tundra', label: 'Tundra' },
  { id: 'volcanic', label: 'Ashlands' },
  { id: 'desert', label: 'Sun-Dunes' },
]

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

function formatSecClock(totalSec: number): string {
  const m = Math.floor(totalSec / 60)
  const s = totalSec % 60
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
  customDeck,
  paused,
  zoom,
  armedSlot,
  armedSpecialId,
  dragPreview,
  tutorialStep,
  career,
  lastPayout,
  resumePrompt,
  squadModalOpen,
  activeSquadCode,
  inviteBanner,
  onClearInviteBanner,
  onApplyLoadout,
  onUnlockSkycall,
  onUpgradeCruiserModule,
  onTogglePause,
  onMenuOpenChange,
  onToggleFriendlyFire,
  onCycleZoom,
  onRetrySector,
  onRestart,
  onArmSlot,
  onArmSpecial,
  onStartCardDrag,
  onStartSpecialDrag,
  onRearmWing,
  onRedeemAction,
  onPeekMinimap,
  onOpenTutorial,
  onResetAccount,
  onTutorialNext,
  onTutorialBack,
  onTutorialSkip,
  onContinueSavedRun,
  onDiscardSavedRun,
  onOpenSquadModal,
  onCloseSquadModal,
  onJoinSquadCode,
  onShareSquad,
  activeTerminal,
  dialBuffer,
  onOpenTerminal,
  onCloseTerminal,
  onCompleteTerminal,
}: HudOverlayProps) {
  const minimapRef = useRef<HTMLCanvasElement | null>(null)
  const menuRef = useRef<HTMLDivElement | null>(null)
  const menuBtnRef = useRef<HTMLButtonElement | null>(null)
  const refineryRef = useRef<HTMLDivElement | null>(null)
  const [menuOpen, setMenuOpen] = useState(false)
  const [confirmResetOpen, setConfirmResetOpen] = useState(false)
  const [refineryOpen, setRefineryOpen] = useState(false)
  const [questsExpanded, setQuestsExpanded] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 768 : true,
  )
  const [hoverSlot, setHoverSlot] = useState<number | null>(null)
  const [hoverSpecialId, setHoverSpecialId] = useState<StratagemId | null>(null)
  const [heroFactionTab, setHeroFactionTab] = useState<HeroFactionId>(() => CHASSIS_BY_ID[chassis].faction)

  // Staged loadout choices in Mission Menu so switching Hero/Biome/Deck mid-run never destroys progress unasked
  const [pendingTheme, setPendingTheme] = useState<PlanetThemeId>(theme)
  const [pendingChassis, setPendingChassis] = useState<HeroChassisId>(chassis)
  const [pendingPassive, setPendingPassive] = useState<PassiveModId>(passive)
  const [pendingDeck, setPendingDeck] = useState<readonly StratagemId[] | null>(customDeck)
  const [activeDeckSlot, setActiveDeckSlot] = useState<number>(0)
  const [armoryNotice, setArmoryNotice] = useState<string | null>(null)

  // Squad Briefing invite & join-by-code feedback state
  const [joinInput, setJoinInput] = useState('')
  const [joinError, setJoinError] = useState<string | null>(null)
  const [shareFeedback, setShareFeedback] = useState<string | null>(null)
  const [debriefShareFeedback, setDebriefShareFeedback] = useState<string | null>(null)

  useEffect(() => {
    setPendingTheme(theme)
    setPendingChassis(chassis)
    setPendingPassive(passive)
    setPendingDeck(customDeck)
    setHeroFactionTab(CHASSIS_BY_ID[chassis].faction)
  }, [theme, chassis, passive, customDeck])

  // Notify parent when Mission Menu opens/closes so solo simulation pauses & checkpoints cleanly
  useEffect(() => {
    onMenuOpenChange(menuOpen)
    if (menuOpen) {
      setConfirmResetOpen(false)
      setArmoryNotice(null)
      setPendingTheme(theme)
      setPendingChassis(chassis)
      setPendingPassive(passive)
      setPendingDeck(customDeck)
      setHeroFactionTab(CHASSIS_BY_ID[chassis].faction)
    }
  }, [menuOpen, onMenuOpenChange, theme, chassis, passive, customDeck])

  // Auto-dismiss invite toast after 4.5s
  useEffect(() => {
    if (!inviteBanner) return
    const t = window.setTimeout(() => onClearInviteBanner(), 4500)
    return () => window.clearTimeout(t)
  }, [inviteBanner, onClearInviteBanner])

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
  const quests = useMemo(() => resolveMissionQuests(state, sector), [state, sector])
  const rigOccupied = isPassiveSlotOccupied(state, 0)
  const affordableUpgrades = FIELD_UPGRADES.filter((u) => !state.upgrades[u.id] && state.salvage >= u.cost).length
  const purged = 3 - state.monolithsRemaining
  const ended = state.phase === 'victory' || state.phase === 'defeat'
  const isMidRun = state.frame > 90 && !ended && !state.tutorialMode
  const deckChanged = JSON.stringify(pendingDeck) !== JSON.stringify(customDeck)
  const hasPendingLoadout = pendingTheme !== theme || pendingChassis !== chassis || pendingPassive !== passive || deckChanged
  const affordableArmoryCount =
    Object.entries(SKYCALL_UNLOCK_COST).filter(
      ([sid, cost]) => cost > 0 && !career.unlockedSkycalls.includes(sid as StratagemId) && career.marks >= cost,
    ).length +
    CRUISER_MODULES.filter((m) => {
      const t = career.cruiserModules[m.id] ?? 0
      return t < m.maxTier && career.shards >= (m.costs[t] ?? 999)
    }).length

  // Active Rift Breach call-in or live breach portal for top-center warning banner
  const activeCaller = state.units.find((u) => u.team === 'eldritch' && (u.breachCastTicks ?? 0) > 0)
  const activeBreach = state.breaches[0] ?? null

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

  // Render crisp Fog-of-War Minimap + Radar Monolith Heat Blooms + Breach Blips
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
      const vw = mainC.width / cam.zoom / 8
      const vh = mainC.height / cam.zoom / 8
      ctx.strokeStyle = 'rgba(255,255,255,0.85)'
      ctx.lineWidth = 1
      ctx.strokeRect(cam.x / 8 - vw / 2 + 0.5, cam.y / 8 - vh / 2 + 0.5, vw, vh)
    }
  }, [state, sector, quests, cameraRef, canvasRef])

  const handleMinimapClick = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect()
    const wx = ((e.clientX - rect.left) / rect.width) * WORLD_W
    const wy = ((e.clientY - rect.top) / rect.height) * WORLD_H
    onPeekMinimap(wx, wy)
  }

  const handleStageOrApplyTheme = (nextTheme: PlanetThemeId) => {
    if (!isMidRun) {
      onApplyLoadout(nextTheme, chassis, passive, customDeck)
    } else {
      setPendingTheme(nextTheme)
    }
  }

  const handleStageOrApplyChassis = (nextChassis: HeroChassisId) => {
    if (!isMidRun) {
      onApplyLoadout(theme, nextChassis, passive, customDeck)
    } else {
      setPendingChassis(nextChassis)
    }
  }

  const handleStageOrApplyPassive = (nextPassive: PassiveModId) => {
    if (!isMidRun) {
      onApplyLoadout(theme, chassis, nextPassive, customDeck)
    } else {
      setPendingPassive(nextPassive)
    }
  }

  const flashArmoryNotice = (msg: string) => {
    setArmoryNotice(msg)
    window.setTimeout(() => setArmoryNotice((cur) => (cur === msg ? null : cur)), 2800)
  }

  const handleEquipDeckCard = (sid: StratagemId, extraUnlocked?: StratagemId) => {
    const unlockedPool = extraUnlocked ? [...career.unlockedSkycalls, extraUnlocked] : career.unlockedSkycalls
    const cur = [...resolveEffectiveDeck(pendingChassis, unlockedPool, pendingDeck, false)]
    const existingIdx = cur.indexOf(sid)
    if (existingIdx >= 0) {
      if (existingIdx !== activeDeckSlot) {
        const tmp = cur[activeDeckSlot]!
        cur[activeDeckSlot] = sid
        cur[existingIdx] = tmp
      }
    } else {
      cur[activeDeckSlot] = sid
    }
    setActiveDeckSlot((s) => (s + 1) % 4)
    if (!isMidRun) {
      setPendingDeck(cur)
      onApplyLoadout(pendingTheme, pendingChassis, pendingPassive, cur)
    } else {
      setPendingDeck(cur)
    }
  }

  const handleResetDeckToHeroDefault = () => {
    if (!isMidRun) {
      setPendingDeck(null)
      onApplyLoadout(pendingTheme, pendingChassis, pendingPassive, null)
    } else {
      setPendingDeck(null)
    }
  }

  const handleClickArmorySkycall = async (sid: StratagemId) => {
    const def = STRATAGEM_BY_ID[sid]
    if (def.mapBonusOnly) {
      flashArmoryNotice(`${def.name} is unlocked inside sectors via its field terminal!`)
      return
    }
    const unlocked = career.unlockedSkycalls.includes(sid)
    if (unlocked) {
      handleEquipDeckCard(sid)
      return
    }
    const cost = SKYCALL_UNLOCK_COST[sid] ?? 0
    if (career.marks < cost) {
      flashArmoryNotice(`Need ${cost - career.marks} more Marks — complete missions & Secondaries!`)
      return
    }
    const ok = await onUnlockSkycall(sid)
    if (ok) {
      flashArmoryNotice(`Unlocked ${def.shortName} & slotted into ${['Q', 'E', 'R', 'F'][activeDeckSlot]}!`)
      handleEquipDeckCard(sid, sid)
    }
  }

  const handleClickCruiserModule = async (id: CruiserModuleId) => {
    const mod = CRUISER_MODULES.find((m) => m.id === id)
    if (!mod) return
    const curTier = career.cruiserModules[id] ?? 0
    if (curTier >= mod.maxTier) return
    const cost = mod.costs[curTier] ?? 999
    if (career.shards < cost) {
      flashArmoryNotice(`Need ${cost - career.shards} more Rift Shards — slay Colossal Bosses & extract!`)
      return
    }
    const ok = await onUpgradeCruiserModule(id)
    if (ok) {
      flashArmoryNotice(`${mod.shortName} upgraded to Tier ${curTier + 1}!`)
    }
  }

  const handleTriggerShare = async (target: 'squad' | 'debrief') => {
    const res = await onShareSquad()
    const msg =
      res.method === 'sdk'
        ? `Invite sent (${res.code})`
        : res.method === 'clipboard'
          ? `Link copied! Code: ${res.code}`
          : `Share Code: ${res.code}`
    if (target === 'squad') {
      setShareFeedback(msg)
      window.setTimeout(() => setShareFeedback(null), 3200)
    } else {
      setDebriefShareFeedback(msg)
      window.setTimeout(() => setDebriefShareFeedback(null), 3200)
    }
  }

  const handleSubmitJoinCode = (e: React.FormEvent) => {
    e.preventDefault()
    const parsed = onJoinSquadCode(joinInput)
    if (!parsed) {
      setJoinError('Enter a valid code (e.g. FALL-42-TN)')
      return
    }
    setJoinError(null)
    setJoinInput('')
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
              className={`icon-btn squad-btn ${squadModalOpen ? 'active' : ''}`}
              onClick={onOpenSquadModal}
              title="Play With Friends — Invite link or join Squad Code"
              aria-label="Play With Friends"
            >
              <HudIcon name="squad" size={15} />
              <span className="icon-btn-badge">COOP</span>
            </button>
            <button
              type="button"
              className={`icon-btn ff-toggle ${state.friendlyFireEnabled ? 'on' : 'off'}`}
              onClick={onToggleFriendlyFire}
              title={
                state.friendlyFireEnabled
                  ? 'Friendly Fire ON (Live Ordnance: bombs, pods, sentries & arc spires hit allies) — click to disable'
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
              title={paused ? 'Resume (P)' : 'Pause (P)'}
              aria-label={paused ? 'Resume' : 'Pause'}
            >
              <HudIcon name={paused ? 'play' : 'pause'} size={14} />
            </button>
            <button
              ref={menuBtnRef}
              type="button"
              className={`icon-btn ${menuOpen ? 'active' : ''} ${affordableArmoryCount > 0 ? 'has-unlock' : ''}`}
              onClick={() => setMenuOpen((o) => !o)}
              title={
                affordableArmoryCount > 0
                  ? `Skycall Armory & Loadout (${affordableArmoryCount} upgrade${affordableArmoryCount > 1 ? 's' : ''} affordable!)`
                  : 'Mission menu & Skycall Armory'
              }
              aria-label="Mission menu and Skycall Armory"
              aria-expanded={menuOpen}
            >
              <HudIcon name="menu" size={15} />
              {affordableArmoryCount > 0 && <span className="icon-btn-badge unlock-dot">{affordableArmoryCount}</span>}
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
                <div className="md-stat currency-marks" title="Bounty Marks — earned from victories & objectives, spent to unlock Skycalls">
                  <HudIcon name="star" size={12} />
                  <span className="tnum">{career.marks}</span>
                  <span className="md-stat-label">Marks</span>
                </div>
                <div className="md-stat currency-shards" title="Rift Shards — earned from Colossal Bosses & Secondaries, spent on Orbital Cruiser Modules">
                  <HudIcon name="crystal" size={12} />
                  <span className="tnum">{career.shards}</span>
                  <span className="md-stat-label">Shards</span>
                </div>
                <div className="md-stat" title="Total career victories">
                  <HudIcon name="extract" size={12} />
                  <span className="tnum">{career.missionsCompleted}</span>
                  <span className="md-stat-label">Wins</span>
                </div>
              </div>

              <span className="md-label">Biome &amp; Enemy Front</span>
              <div className="md-grid">
                {BIOME_BUTTONS.map((b) => {
                  const front = ENEMY_FRONT_BY_THEME[b.id]
                  return (
                    <button
                      key={b.id}
                      type="button"
                      className={`md-opt md-biome-opt ${pendingTheme === b.id ? 'active' : ''}`}
                      onClick={() => handleStageOrApplyTheme(b.id)}
                      aria-pressed={pendingTheme === b.id}
                      title={`${b.label} — Enemy Front: ${front.label} (Bosses: ${COLOSSAL_BOSS_META[front.bosses[0]].name} & ${COLOSSAL_BOSS_META[front.bosses[1]].name})`}
                    >
                      <BiomeIcon theme={b.id} size={13} />
                      <span className="md-biome-text">
                        <span>{b.label}</span>
                        <span className="md-biome-front" style={{ color: front.accent }}>{front.shortLabel}</span>
                      </span>
                    </button>
                  )
                })}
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
                      className={`md-opt md-hero-row ${pendingChassis === ch.id ? 'active' : ''}`}
                      style={{ '--chassis-accent': ch.accent } as React.CSSProperties}
                      onClick={() => handleStageOrApplyChassis(ch.id)}
                      title={`${ch.name} · ${ch.weaponName} (${ch.damage} dmg) · ${ch.maxHp} HP · ${ch.armor.toUpperCase()} armor`}
                      aria-pressed={pendingChassis === ch.id}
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
                const activeHero = CHASSIS_BY_ID[pendingChassis]
                const activePassive = PASSIVE_BY_ID[pendingPassive]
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
                          className={`md-opt md-passive ${pendingPassive === pm.id ? 'active' : ''}`}
                          style={{ '--chassis-accent': pm.accent } as React.CSSProperties}
                          onClick={() => handleStageOrApplyPassive(pm.id)}
                          title={`${pm.name}: ${pm.summary}`}
                          aria-pressed={pendingPassive === pm.id}
                        >
                          <PassiveIcon id={pm.id} size={12} />
                          <span>{pm.shortName}</span>
                        </button>
                      ))}
                    </div>
                    <p className="md-hero-perk">
                      <b>{activePassive.name}</b> · {activePassive.summary}
                    </p>

                    {(() => {
                      const effectiveDeck = resolveEffectiveDeck(
                        pendingChassis,
                        career.unlockedSkycalls,
                        pendingDeck,
                        false,
                      )
                      const slotKeys = ['Q', 'E', 'R', 'F'] as const
                      return (
                        <>
                          <div className="md-label-row">
                            <span className="md-label">Skycall deck &amp; armory</span>
                            {pendingDeck !== null && (
                              <button
                                type="button"
                                className="md-mini-link"
                                onClick={handleResetDeckToHeroDefault}
                                title="Reset to this Hero's default unlocked Skycalls"
                              >
                                Hero Default
                              </button>
                            )}
                          </div>

                          <div className="md-deck-slots" role="group" aria-label="Equipped 4-slot Skycall deck">
                            {effectiveDeck.map((sid, idx) => {
                              const sdef = STRATAGEM_BY_ID[sid]
                              return (
                                <button
                                  key={`${idx}-${sid}`}
                                  type="button"
                                  className={`md-deck-slot ${activeDeckSlot === idx ? 'selected' : ''}`}
                                  style={{ '--card-accent': sdef.accentColor } as React.CSSProperties}
                                  onClick={() => setActiveDeckSlot(idx)}
                                  title={`Slot ${slotKeys[idx]}: ${sdef.name} — click then pick any unlocked Skycall below to swap`}
                                >
                                  <span className="md-slot-key">{slotKeys[idx]}</span>
                                  <StratagemIcon id={sid} size={13} />
                                  <span className="md-slot-name">{sdef.shortName}</span>
                                </button>
                              )
                            })}
                          </div>

                          {armoryNotice && <div className="md-armory-notice">{armoryNotice}</div>}

                          <div className="md-doctrine-list">
                            {STRATAGEM_DOCTRINES.map((doc) => (
                              <div
                                key={doc.id}
                                className="md-doctrine-group"
                                style={{ '--doc-accent': doc.accent } as React.CSSProperties}
                              >
                                <div className="md-doctrine-head">
                                  <FactionIcon id={doc.id} size={11} />
                                  <span className="md-doctrine-name">{doc.label}</span>
                                  <span className="md-doctrine-tech">{doc.techTag}</span>
                                </div>
                                <div className="md-doctrine-chips">
                                  {doc.stratagemIds.map((sid) => {
                                    const sdef = STRATAGEM_BY_ID[sid]
                                    const deckIdx = effectiveDeck.indexOf(sid)
                                    const inDeck = deckIdx >= 0
                                    const isSpecial = Boolean(sdef.mapBonusOnly)
                                    const unlocked = isSpecial || career.unlockedSkycalls.includes(sid)
                                    const cost = SKYCALL_UNLOCK_COST[sid] ?? 0
                                    const canBuy = !unlocked && career.marks >= cost
                                    return (
                                      <button
                                        key={sid}
                                        type="button"
                                        className={[
                                          'md-doctrine-chip',
                                          inDeck ? 'equipped' : '',
                                          isSpecial ? 'special' : '',
                                          !unlocked ? 'locked' : '',
                                          canBuy ? 'can-buy' : '',
                                        ].join(' ')}
                                        onClick={() => void handleClickArmorySkycall(sid)}
                                        title={
                                          isSpecial
                                            ? `${doc.label} · ${sdef.name} (Sector Special): ${sdef.summary}`
                                            : unlocked
                                              ? `${doc.label} · ${sdef.name} — Click to equip into slot ${slotKeys[activeDeckSlot]}: ${sdef.summary}`
                                              : `Unlock ${sdef.name} for ${cost} Bounty Marks: ${sdef.summary}`
                                        }
                                      >
                                        <StratagemIcon id={sid} size={11} />
                                        <span>{sdef.shortName}</span>
                                        {inDeck && <span className="md-chip-key">{slotKeys[deckIdx]}</span>}
                                        {isSpecial && <span className="md-chip-tag">POI</span>}
                                        {!unlocked && (
                                          <span className="md-chip-price tnum">{cost} MK</span>
                                        )}
                                      </button>
                                    )
                                  })}
                                </div>
                              </div>
                            ))}
                          </div>

                          <span className="md-label">Orbital cruiser modules (Rift Shards)</span>
                          <div className="md-cruiser-grid">
                            {CRUISER_MODULES.map((mod) => {
                              const tier = career.cruiserModules[mod.id] ?? 0
                              const maxed = tier >= mod.maxTier
                              const nextCost = maxed ? 0 : (mod.costs[tier] ?? 999)
                              const canBuy = !maxed && career.shards >= nextCost
                              return (
                                <button
                                  key={mod.id}
                                  type="button"
                                  className={`md-cruiser-card ${maxed ? 'maxed' : ''} ${canBuy ? 'can-buy' : ''}`}
                                  style={{ '--mod-accent': mod.accent } as React.CSSProperties}
                                  onClick={() => void handleClickCruiserModule(mod.id)}
                                  title={`${mod.name}: ${mod.summary}`}
                                >
                                  <div className="md-cruiser-top">
                                    <span className="md-cruiser-name">{mod.shortName}</span>
                                    <span className="md-cruiser-pips" aria-label={`Tier ${tier} of ${mod.maxTier}`}>
                                      {Array.from({ length: mod.maxTier }, (_, i) => (
                                        <span key={i} className={`md-pip ${i < tier ? 'lit' : ''}`} />
                                      ))}
                                    </span>
                                  </div>
                                  <span className="md-cruiser-stat">
                                    {tier > 0 ? mod.tierLabels[tier - 1] : mod.tierLabels[0]}
                                  </span>
                                  <span className="md-cruiser-cost tnum">
                                    {maxed ? 'MAXED' : `${nextCost} SHARDS`}
                                  </span>
                                </button>
                              )
                            })}
                          </div>
                        </>
                      )
                    })()}
                  </>
                )
              })()}

              {hasPendingLoadout && isMidRun && (
                <div className="md-apply-bar">
                  <button
                    type="button"
                    className="md-btn apply-primary"
                    onClick={() => {
                      setMenuOpen(false)
                      onApplyLoadout(pendingTheme, pendingChassis, pendingPassive, pendingDeck)
                    }}
                  >
                    <HudIcon name="redeploy" size={13} />
                    Apply &amp; Redeploy
                  </button>
                  <button
                    type="button"
                    className="md-btn"
                    onClick={() => {
                      setPendingTheme(theme)
                      setPendingChassis(chassis)
                      setPendingPassive(passive)
                      setPendingDeck(customDeck)
                    }}
                  >
                    Cancel
                  </button>
                </div>
              )}

              <div className="md-actions">
                <button
                  type="button"
                  className="md-btn squad-action"
                  onClick={() => {
                    setMenuOpen(false)
                    onOpenSquadModal()
                  }}
                >
                  <HudIcon name="squad" size={13} />
                  Play With Friends ({activeSquadCode})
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
                  Deploy New Sector
                </button>
              </div>

              <span className="md-label">Settings &amp; Account</span>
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
                  Replay Boot Camp Tutorial
                </button>

                {!confirmResetOpen ? (
                  <button
                    type="button"
                    className="md-btn danger-reset"
                    onClick={() => setConfirmResetOpen(true)}
                  >
                    <HudIcon name="hazard" size={13} />
                    Reset Account &amp; Progress
                  </button>
                ) : (
                  <div className="md-reset-confirm" role="alertdialog" aria-label="Confirm account reset">
                    <p className="md-reset-copy">
                      Wipe career stats, saved loadout, checkpoint &amp; start fresh as a new recruit?
                    </p>
                    <div className="md-apply-bar">
                      <button
                        type="button"
                        className="md-btn danger-confirm"
                        onClick={() => {
                          setConfirmResetOpen(false)
                          setMenuOpen(false)
                          onResetAccount()
                        }}
                      >
                        Confirm Reset
                      </button>
                      <button
                        type="button"
                        className="md-btn"
                        onClick={() => setConfirmResetOpen(false)}
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </header>

      {/* ---------------- Middle Layer: Mission Orders, Apex Boss Bar, Alerts, Tutorial, Return & Squad Modals ---------------- */}
      <div className="hud-mid">
        {/* Colossal Apex Boss Walker Threat Bar (all 8 bosses across all 4 Enemy Fronts + Shield & Weakpoint states!) */}
        {!ended && !activeTerminal && (() => {
          const bosses = state.units.filter((u) => u.hp > 0 && u.isColossal && isColossalBossKind(u.kind))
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
        {!ended && !activeTerminal && !resumePrompt && !squadModalOpen && (tutorialStep === null || tutorialStep >= 4) && (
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

        {inviteBanner && (
          <button type="button" className="invite-toast" onClick={onClearInviteBanner} title="Dismiss">
            <HudIcon name="squad" size={12} />
            <span>{inviteBanner}</span>
            <HudIcon name="close" size={10} />
          </button>
        )}

        {!ended && !paused && !resumePrompt && !squadModalOpen && !menuOpen && activeCaller && (
          <div className="breach-banner calling" role="alert">
            <HudIcon name="hazard" size={12} />
            <span className="tnum">
              BREACH CALL-IN · {((activeCaller.breachCastTicks ?? 0) / SIM_TICK_RATE).toFixed(1)}s — KILL OR EMP!
            </span>
          </div>
        )}

        {!ended && !paused && !resumePrompt && !squadModalOpen && !menuOpen && !activeCaller && activeBreach && (
          <div className="breach-banner active" role="status">
            <HudIcon name="threat" size={12} />
            <span className="tnum">
              RIFT BREACH ACTIVE · WAVE {Math.max(1, activeBreach.totalWaves - activeBreach.wavesRemaining + 1)}/{activeBreach.totalWaves}
            </span>
          </div>
        )}

        {paused && !ended && !resumePrompt && !squadModalOpen && !menuOpen && (
          <button type="button" className="paused-flag" onClick={onTogglePause}>
            <HudIcon name="play" size={12} />
            PAUSED — TAP TO RESUME
          </button>
        )}

        {tutorialStep !== null && !ended && !resumePrompt && !squadModalOpen && !activeTerminal && (
          <TutorialOverlay
            step={tutorialStep}
            heroNearRefinery={prox.nearRefinery}
            onNext={onTutorialNext}
            onBack={onTutorialBack}
            onSkip={onTutorialSkip}
            onDeployLive={onTutorialSkip}
          />
        )}

        {/* Returning Player: Continue Saved Run Modal */}
        {resumePrompt && !squadModalOpen && !ended && (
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
                    onClick={() => {
                      onOpenSquadModal()
                    }}
                  >
                    <HudIcon name="squad" size={13} />
                    Play With Friends
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Play With Friends: Squad Briefing Modal */}
        {squadModalOpen && !ended && (
          <div className="debrief-backdrop">
            <div className="debrief squad-modal" role="dialog" aria-label="Squad Briefing">
              <span className="bracket tl" />
              <span className="bracket tr" />
              <span className="bracket bl" />
              <span className="bracket br" />
              <span className="debrief-kicker">
                4-PLAYER CO-OP BRIEFING · {BIOME_LABEL[theme].toUpperCase()} SECTOR #{state.seed}
              </span>
              <h2>SQUAD DROP PODS</h2>
              <p className="debrief-sub">
                Share your invite link or Squad Code so friends drop into this exact seed &amp; biome with you.
              </p>

              <div className="squad-seats">
                <div className="squad-seat you">
                  <span className="seat-tag">P1 · YOU</span>
                  <span className="seat-hero">{CHASSIS_BY_ID[chassis].shortName}</span>
                  <span className="seat-sub">{PASSIVE_BY_ID[passive].shortName}</span>
                </div>
                {[2, 3, 4].map((slot) => (
                  <div key={slot} className="squad-seat bot">
                    <span className="seat-tag">P{slot} · OPEN</span>
                    <span className="seat-hero">Squad Bot</span>
                    <span className="seat-sub">Invite friend</span>
                  </div>
                ))}
              </div>

              <div className="squad-code-box">
                <div className="squad-code-meta">
                  <span className="squad-code-label">ACTIVE SQUAD CODE</span>
                  <span className="squad-code-value tnum">{activeSquadCode}</span>
                </div>
                <button
                  type="button"
                  className="deploy-btn compact"
                  onClick={() => void handleTriggerShare('squad')}
                >
                  <HudIcon name="share" size={13} />
                  Invite Friends
                </button>
              </div>
              {shareFeedback && <div className="squad-feedback">{shareFeedback}</div>}

              <form className="squad-join-form" onSubmit={handleSubmitJoinCode}>
                <input
                  type="text"
                  className="squad-input tnum"
                  placeholder="Enter Squad Code (e.g. FALL-42-TN)"
                  value={joinInput}
                  onChange={(e) => {
                    setJoinInput(e.target.value.toUpperCase())
                    if (joinError) setJoinError(null)
                  }}
                  aria-label="Join Squad Code"
                />
                <button type="submit" className="secondary-btn join-btn">
                  Join
                </button>
              </form>
              {joinError && <div className="squad-error">{joinError}</div>}

              <div className="modal-sub-row">
                <button type="button" className="deploy-btn" onClick={onCloseSquadModal}>
                  <HudIcon name="play" size={13} />
                  Drop In
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Mission Debrief Modal */}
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
              <span className="debrief-kicker">
                {quests.operationName} / SECTOR #{state.seed}
                {career.bestSecBySeed[String(state.seed)] !== undefined
                  ? ` · BEST ${formatSecClock(career.bestSecBySeed[String(state.seed)]!)}`
                  : ''}
              </span>
              <h2>{state.phase === 'victory' ? 'EXTRACTION SUCCESSFUL' : 'SQUAD LOST IN THE FALL'}</h2>
              <p className="debrief-sub">
                {state.phase === 'victory'
                  ? 'The Hollow Choir falls silent. Your squad lifts off the golden pad.'
                  : 'The Rift claims the sector. Adjust your kit, retry the seed, or rally friends.'}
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
                  <span className="dstat-label">Skycalls</span>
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
                  <span className="dstat-value tnum">
                    {quests.secondariesCompleted}/{quests.secondaries.length}
                  </span>
                  <span className="dstat-label">Secondaries</span>
                </div>
              </div>
              {lastPayout && (lastPayout.marksEarned > 0 || lastPayout.shardsEarned > 0) && (
                <div className="debrief-payout" aria-label="Contract payout">
                  <div className="payout-head">
                    <span className="payout-title">CONTRACT PAYOUT</span>
                    <span className="payout-totals tnum">
                      <span className="payout-marks">+{lastPayout.marksEarned} MK</span>
                      {lastPayout.shardsEarned > 0 && (
                        <span className="payout-shards">+{lastPayout.shardsEarned} SHARDS</span>
                      )}
                    </span>
                  </div>
                  <div className="payout-lines">
                    {lastPayout.lines.map((line) => (
                      <div key={line.label} className="payout-line">
                        <span>{line.label}</span>
                        <span className="payout-line-vals tnum">
                          {line.marks !== 0 && <span className="payout-marks">+{line.marks} MK</span>}
                          {line.shards !== 0 && (
                            <span className="payout-shards">
                              {line.shards > 0 ? `+${line.shards}` : line.shards} SH
                            </span>
                          )}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
              {debriefShareFeedback && <div className="squad-feedback">{debriefShareFeedback}</div>}
              <div className="debrief-actions">
                <button type="button" className="deploy-btn" onClick={onRestart}>
                  <HudIcon name="redeploy" size={14} />
                  Next Sector #{state.seed + 1}
                </button>
                <div className="debrief-sub-actions">
                  <button type="button" className="secondary-btn" onClick={onRetrySector}>
                    <HudIcon name="play" size={12} />
                    Retry #{state.seed}
                  </button>
                  <button
                    type="button"
                    className="secondary-btn"
                    onClick={() => setMenuOpen(true)}
                  >
                    <HudIcon name="menu" size={12} />
                    Armory{affordableArmoryCount > 0 ? ` (${affordableArmoryCount})` : ''}
                  </button>
                  <button
                    type="button"
                    className="secondary-btn"
                    onClick={() => void handleTriggerShare('debrief')}
                  >
                    <HudIcon name="share" size={12} />
                    Challenge
                  </button>
                </div>
              </div>
            </div>
          </div>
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
                {seat0.loadout
                  .filter((sid) => dialBuffer.every((a, i) => STRATAGEM_BY_ID[sid].dialCode[i] === a))
                  .map((sid) => {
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
                      disabled={!sp.ready}
                      onClick={() => {
                        if (!sp.ready) return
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
          onComplete={onCompleteTerminal}
          onExit={onCloseTerminal}
        />
      )}
    </div>
  )
}
