import { useEffect, useMemo, useRef, useState } from 'react'
import { playUiClickSfx } from '../audio'
import { LEAF_2D, type HotfCatalog, type PlanetThemeId } from '../catalog'
import {
  cheapestLockedSkycall,
  computeHeroStatBars,
  diffDropPlan,
  listAffordableUnlocks,
  summarizeCareer,
  type BridgeMode,
  type BridgeTab,
  type DropPlan,
} from '../meta'
import { formatSquadCode, type CareerStats, type SquadInviteParams } from '../persist'
import type { SquadRoomSnapshot } from '../squadRoom'
import { getPrimaryOperationId, PRIMARY_OPERATION_INFO } from '../sim/quests'
import { COLOSSAL_BOSS_META, ENEMY_FRONT_BY_THEME, type HeroesFallState } from '../sim/step'
import {
  CHASSIS_BY_ID,
  CRUISER_MODULES,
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
  type StratagemId,
} from '../sim/stratagems'
import { useSpriteBatch } from '../spriteCache'
import { HeroSpriteThumb } from './HeroSprite'
import { ArrowGlyph, BiomeIcon, BrandMark, FactionIcon, HudIcon, PassiveIcon, StratagemIcon, type HudIconName } from './Icons'
import './bridge.css'

/**
 * Orbital Bridge: the persistent between-drop command hub.
 *
 * The squad roster bar stays mounted across every tab, so tab switches never drop the squad.
 * All loadout edits go into a staged draft (owned by App). The live drop changes only when the
 * player presses Launch / Apply & Redeploy.
 */

export interface ShareResult {
  readonly method: 'sdk' | 'clipboard' | 'code'
  readonly url: string
  readonly code: string
}

export interface OrbitalBridgeProps {
  readonly catalog: HotfCatalog
  readonly mode: BridgeMode
  readonly inTutorial: boolean
  readonly tab: BridgeTab
  readonly onTabChange: (tab: BridgeTab) => void
  /** The drop that is live now (or that just ended). */
  readonly live: DropPlan
  /** Staged edits; null means "no edits yet" (the default plan is derived from `live`). */
  readonly draft: DropPlan | null
  readonly onDraftChange: (plan: DropPlan | null) => void
  readonly lastOutcome: 'victory' | 'defeat' | null
  readonly state: HeroesFallState
  readonly career: CareerStats
  readonly friendlyFire: boolean
  readonly activeSquadCode: string
  readonly squad?: SquadRoomSnapshot
  readonly onToggleSquadReady?: () => void
  readonly spotlightSkycall: StratagemId | null
  readonly onToggleFriendlyFire: () => void
  readonly onDeploy: (plan: DropPlan) => void
  readonly onClose: () => void
  readonly onUnlockSkycall: (id: StratagemId) => Promise<boolean>
  readonly onUpgradeCruiserModule: (id: CruiserModuleId) => Promise<boolean>
  readonly onShareSquad: (override?: { readonly seed: number; readonly theme: PlanetThemeId }) => Promise<ShareResult>
  readonly onJoinSquadCode: (rawCode: string) => Promise<SquadInviteParams | null> | SquadInviteParams | null
  readonly onReplayTutorial: () => void
  readonly onResetAccount: () => void
}

const BIOMES: ReadonlyArray<{ readonly id: PlanetThemeId; readonly label: string }> = [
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

const SLOT_KEYS = ['Q', 'E', 'R', 'F'] as const

const TABS: ReadonlyArray<{ readonly id: BridgeTab; readonly label: string; readonly short: string; readonly icon: HudIconName }> = [
  { id: 'mission', label: 'Drop Table', short: 'Drop', icon: 'drop' },
  { id: 'hero', label: 'Hero & Kit', short: 'Hero', icon: 'hero' },
  { id: 'armory', label: 'Skycall Armory', short: 'Armory', icon: 'armory' },
  { id: 'cruiser', label: 'Orbital Cruiser', short: 'Cruiser', icon: 'cruiser' },
  { id: 'comms', label: 'Comms & Settings', short: 'Comms', icon: 'comms' },
]

const CHANGE_LABEL: Record<string, string> = {
  sector: 'Sector',
  biome: 'Biome',
  hero: 'Hero',
  passive: 'Passive',
  deck: 'Deck',
}

const MODULE_ICON_TIER = ['OFFLINE', 'MK I', 'MK II'] as const

function formatSec(totalSec: number): string {
  const m = Math.floor(totalSec / 60)
  const s = totalSec % 60
  return `${m}:${s < 10 ? '0' : ''}${s}`
}

function clampSeed(n: number): number {
  return Math.max(1, Math.min(999999, Math.floor(n)))
}

export function OrbitalBridge({
  catalog,
  mode,
  inTutorial,
  tab,
  onTabChange,
  live,
  draft,
  onDraftChange,
  lastOutcome,
  state,
  career,
  friendlyFire,
  activeSquadCode,
  squad,
  onToggleSquadReady,
  spotlightSkycall,
  onToggleFriendlyFire,
  onDeploy,
  onClose,
  onUnlockSkycall,
  onUpgradeCruiserModule,
  onShareSquad,
  onJoinSquadCode,
  onReplayTutorial,
  onResetAccount,
}: OrbitalBridgeProps) {
  const baseSeed = mode === 'between' && lastOutcome === 'victory' ? clampSeed(live.seed + 1) : live.seed
  const staged: DropPlan = draft ?? { ...live, seed: baseSeed }
  const changes = diffDropPlan(staged, live)
  const setStaged = (patch: Partial<DropPlan>) => onDraftChange({ ...staged, ...patch })

  const effectiveDeck = useMemo(
    () => resolveEffectiveDeck(staged.chassis, career.unlockedSkycalls, staged.deck, false),
    [staged.chassis, staged.deck, career.unlockedSkycalls],
  )
  const affordable = useMemo(() => listAffordableUnlocks(career), [career])
  const affordableMk = affordable.filter((a) => a.currency === 'MK').length
  const affordableSh = affordable.filter((a) => a.currency === 'SH').length

  const [heroFaction, setHeroFaction] = useState<HeroFactionId>(() => CHASSIS_BY_ID[staged.chassis].faction)
  const [activeSlot, setActiveSlot] = useState(0)
  const [focusSkycall, setFocusSkycall] = useState<StratagemId>(
    () => spotlightSkycall ?? cheapestLockedSkycall(career.unlockedSkycalls) ?? effectiveDeck[0],
  )
  // Hover previews a card without losing the tapped/spotlighted selection.
  const [hoverSkycall, setHoverSkycall] = useState<StratagemId | null>(null)
  const [justUnlocked, setJustUnlocked] = useState<StratagemId | null>(null)
  const [justSlotted, setJustSlotted] = useState<number | null>(null)
  const [justUpgraded, setJustUpgraded] = useState<CruiserModuleId | null>(null)
  const [busyUnlock, setBusyUnlock] = useState(false)
  const [busyUpgradeId, setBusyUpgradeId] = useState<CruiserModuleId | null>(null)
  const [notice, setNotice] = useState<{ readonly text: string; readonly tone: 'good' | 'warn' | 'info' } | null>(null)
  const [joinOpen, setJoinOpen] = useState(false)
  const [joinInput, setJoinInput] = useState('')
  const [joinError, setJoinError] = useState<string | null>(null)
  const [confirmReset, setConfirmReset] = useState(false)
  const noticeTimer = useRef<number | null>(null)
  const contentRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    if (spotlightSkycall) setFocusSkycall(spotlightSkycall)
  }, [spotlightSkycall])

  useEffect(() => {
    contentRef.current?.scrollTo({ top: 0 })
    setConfirmReset(false)
  }, [tab])

  useEffect(
    () => () => {
      if (noticeTimer.current !== null) window.clearTimeout(noticeTimer.current)
    },
    [],
  )

  const flash = (text: string, tone: 'good' | 'warn' | 'info' = 'info') => {
    setNotice({ text, tone })
    if (noticeTimer.current !== null) window.clearTimeout(noticeTimer.current)
    noticeTimer.current = window.setTimeout(() => setNotice(null), 3200)
  }

  // Sprites: 5 heroes in the faction tab, 4 squad seats, staged hero, and every Colossal Walker preview.
  const spriteIds = useMemo(() => {
    const ids = new Set<string>()
    for (const h of HEROES_BY_FACTION[heroFaction]) ids.add(h.spriteId)
    ids.add(CHASSIS_BY_ID[staged.chassis].spriteId)
    for (const s of state.seats) {
      const ch = CHASSIS_BY_ID[s.chassis]
      if (ch) ids.add(ch.spriteId)
    }
    if (squad) {
      for (const m of squad.members) {
        const ch = CHASSIS_BY_ID[m.chassis]
        if (ch) ids.add(ch.spriteId)
      }
    }
    for (const b of BIOMES) for (const boss of ENEMY_FRONT_BY_THEME[b.id].bosses) ids.add(boss)
    return Array.from(ids)
  }, [heroFaction, staged.chassis, state.seats, squad])
  const spriteRefs = useMemo(() => {
    const refs: Array<{ leafId: string; path: string }> = []
    for (const id of spriteIds) {
      const entry = catalog.unitsById.get(id)
      if (entry) refs.push({ leafId: LEAF_2D, path: entry.sheet })
    }
    return refs
  }, [spriteIds, catalog])
  const sprites = useSpriteBatch(spriteRefs)
  const spriteFor = (unitId: string) => {
    const entry = catalog.unitsById.get(unitId)
    return { entry, img: entry ? sprites.get(entry.sheet) : undefined }
  }

  /* ------------------------------ Actions ------------------------------ */

  const stagedCode =
    squad?.mode === 'live-room' && squad.bridgeCode
      ? squad.bridgeCode
      : changes.includes('sector') || changes.includes('biome')
        ? formatSquadCode(staged.seed, staged.theme, friendlyFire)
        : activeSquadCode

  const share = async () => {
    const res = await onShareSquad({ seed: staged.seed, theme: staged.theme })
    flash(
      res.method === 'sdk'
        ? `Invite sent · ${res.code}`
        : res.method === 'clipboard'
          ? `Invite link copied · ${res.code}`
          : `Share this code: ${res.code}`,
      'good',
    )
  }

  const submitJoin = async (e: React.FormEvent) => {
    e.preventDefault()
    const parsed = await onJoinSquadCode(joinInput)
    if (!parsed) {
      setJoinError('Enter a 6-char room code or sector code, e.g. FALL-42-TN')
      return
    }
    setJoinError(null)
    setJoinInput('')
    setJoinOpen(false)
    flash(`Joined Squad ${parsed.squadCode} · Sector #${parsed.seed}`, 'good')
  }

  const equip = (sid: StratagemId, extraUnlocked?: StratagemId) => {
    const targetSlot = activeSlot
    const pool = extraUnlocked ? [...career.unlockedSkycalls, extraUnlocked] : career.unlockedSkycalls
    const cur = [...resolveEffectiveDeck(staged.chassis, pool, staged.deck, false)]
    const existing = cur.indexOf(sid)
    if (existing === targetSlot && !extraUnlocked) {
      playUiClickSfx('tick')
      setActiveSlot((s) => (s + 1) % 4)
      return
    }
    if (existing >= 0) {
      if (existing !== targetSlot) {
        const tmp = cur[targetSlot]!
        cur[targetSlot] = sid
        cur[existing] = tmp
      }
    } else {
      cur[targetSlot] = sid
    }
    setStaged({ deck: cur })
    setJustSlotted(targetSlot)
    window.setTimeout(() => setJustSlotted((curIdx) => (curIdx === targetSlot ? null : curIdx)), 620)
    playUiClickSfx('equip')
    setActiveSlot((s) => (s + 1) % 4)
  }

  const clickSkycall = (sid: StratagemId) => {
    setFocusSkycall(sid)
    const def = STRATAGEM_BY_ID[sid]
    if (def.mapBonusOnly) return
    if (career.unlockedSkycalls.includes(sid)) {
      equip(sid)
      flash(`${def.shortName} slotted into ${SLOT_KEYS[activeSlot]}`, 'info')
    } else {
      playUiClickSfx('tick')
    }
  }

  const unlockFocused = async () => {
    if (busyUnlock) return
    const sid = focusSkycall
    const def = STRATAGEM_BY_ID[sid]
    const cost = SKYCALL_UNLOCK_COST[sid] ?? 0
    if (career.marks < cost) {
      playUiClickSfx('error')
      flash(`Need ${cost - career.marks} more Bounty Marks. Clear Secondaries and extract to earn them.`, 'warn')
      return
    }
    const slotKey = SLOT_KEYS[activeSlot]
    setBusyUnlock(true)
    try {
      const ok = await onUnlockSkycall(sid)
      if (ok) {
        equip(sid, sid)
        playUiClickSfx('unlock')
        setJustUnlocked(sid)
        window.setTimeout(() => setJustUnlocked((cur) => (cur === sid ? null : cur)), 1600)
        flash(`UNLOCKED · ${def.name} equipped in ${slotKey}`, 'good')
      } else {
        playUiClickSfx('error')
        flash(`Could not unlock ${def.name} right now — check connection and retry.`, 'warn')
      }
    } finally {
      setBusyUnlock(false)
    }
  }

  const upgradeModule = async (id: CruiserModuleId) => {
    if (busyUpgradeId !== null) return
    const mod = CRUISER_MODULES.find((m) => m.id === id)
    if (!mod) return
    const tier = career.cruiserModules[id] ?? 0
    if (tier >= mod.maxTier) return
    const cost = mod.costs[tier] ?? 999
    if (career.shards < cost) {
      playUiClickSfx('error')
      flash(`Need ${cost - career.shards} more Rift Shards. Slay Colossal Walkers and extract.`, 'warn')
      return
    }
    setBusyUpgradeId(id)
    try {
      const ok = await onUpgradeCruiserModule(id)
      if (ok) {
        playUiClickSfx('upgrade')
        setJustUpgraded(id)
        window.setTimeout(() => setJustUpgraded((cur) => (cur === id ? null : cur)), 1600)
        flash(`${mod.name} online at ${MODULE_ICON_TIER[tier + 1] ?? `T${tier + 1}`}`, 'good')
      } else {
        playUiClickSfx('error')
        flash(`Could not upgrade ${mod.name} right now — check connection and retry.`, 'warn')
      }
    } finally {
      setBusyUpgradeId(null)
    }
  }

  /* ------------------------------ Footer CTA ------------------------------ */

  const multiHumanLive = Boolean(squad && squad.mode === 'live-room' && squad.humanCount > 1)
  const launchBlockedReason =
    multiHumanLive && squad
      ? !squad.isHost
        ? 'Host Launches Drop'
        : !squad.allHumansReady
          ? 'Waiting on Squad Ready'
          : null
      : null
  const launchLabel =
    launchBlockedReason ?? (inTutorial ? `Deploy Live · Sector #${staged.seed}` : `Launch Drop · Sector #${staged.seed}`)
  const footer = (() => {
    if (inTutorial) {
      return (
        <>
          <button type="button" className="br-cta-secondary" onClick={onClose}>
            <HudIcon name="guide" size={12} />
            Back to Boot Camp
          </button>
          <button
            type="button"
            className="br-cta-primary launch"
            disabled={Boolean(launchBlockedReason)}
            onClick={() => onDeploy(staged)}
          >
            <HudIcon name="drop" size={14} />
            {launchLabel}
          </button>
        </>
      )
    }
    if (mode === 'mid') {
      return changes.length > 0 ? (
        <>
          <button type="button" className="br-cta-secondary" onClick={onClose} title="Resume the live drop. Staged changes stay on the Bridge.">
            <HudIcon name="play" size={12} />
            Resume Drop
          </button>
          <button
            type="button"
            className="br-cta-primary warn"
            disabled={Boolean(launchBlockedReason)}
            onClick={() => onDeploy(staged)}
            title="Restarts the sector with the new loadout"
          >
            <HudIcon name="redeploy" size={14} />
            {launchBlockedReason ?? 'Apply & Redeploy Squad'}
          </button>
        </>
      ) : (
        <button type="button" className="br-cta-primary" onClick={onClose}>
          <HudIcon name="play" size={14} />
          Resume Drop
        </button>
      )
    }
    if (mode === 'between') {
      return (
        <>
          <button type="button" className="br-cta-secondary" onClick={onClose}>
            <HudIcon name="arrow-left" size={12} />
            Debrief
          </button>
          <button
            type="button"
            className="br-cta-primary launch"
            disabled={Boolean(launchBlockedReason)}
            onClick={() => onDeploy(staged)}
          >
            <HudIcon name="drop" size={14} />
            {launchLabel}
          </button>
        </>
      )
    }
    return (
      <button
        type="button"
        className="br-cta-primary launch"
        disabled={Boolean(launchBlockedReason)}
        onClick={() => (changes.length > 0 || squad?.mode === 'live-room' ? onDeploy(staged) : onClose())}
      >
        <HudIcon name="drop" size={14} />
        {launchLabel}
      </button>
    )
  })()

  // In pre-drop mode nothing is lost, so the close button applies staged edits too —
  // EXCEPT when a multi-human live squad launch is gated (e.g. non-host waiting on host or waiting for squad ready).
  const preCloseBlocked = mode === 'pre' && Boolean(launchBlockedReason)
  const handleCloseButton = () => {
    if (preCloseBlocked) return
    if (mode === 'pre' && !inTutorial && (changes.length > 0 || squad?.mode === 'live-room')) onDeploy(staged)
    else onClose()
  }
  const closeRef = useRef(handleCloseButton)
  closeRef.current = handleCloseButton

  const shellRef = useRef<HTMLDivElement | null>(null)

  // Move focus into the Orbital Bridge dialog on open, trap Tab focus inside, and restore focus on close.
  useEffect(() => {
    const prevFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null
    const shell = shellRef.current
    if (shell) {
      const initial =
        shell.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]') ??
        shell.querySelector<HTMLElement>('button:not([disabled]), [tabindex]:not([tabindex="-1"])') ??
        shell
      initial.focus({ preventScroll: true })
    }
    const onTrapKey = (e: KeyboardEvent) => {
      if (e.key !== 'Tab' || !shellRef.current) return
      const focusables = Array.from(
        shellRef.current.querySelectorAll<HTMLElement>(
          'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [href], [tabindex]:not([tabindex="-1"])',
        ),
      ).filter((el) => el.offsetParent !== null)
      if (focusables.length === 0) return
      const first = focusables[0]!
      const last = focusables[focusables.length - 1]!
      const active = document.activeElement as HTMLElement | null
      if (e.shiftKey) {
        if (!active || active === first || !shellRef.current.contains(active)) {
          e.preventDefault()
          last.focus()
        }
      } else if (!active || active === last || !shellRef.current.contains(active)) {
        e.preventDefault()
        first.focus()
      }
    }
    window.addEventListener('keydown', onTrapKey, true)
    return () => {
      window.removeEventListener('keydown', onTrapKey, true)
      if (prevFocus && document.contains(prevFocus)) {
        // Parent HudOverlay clears `inert` in its effect right after child unmount; clear any inert ancestor
        // immediately and focus in a microtask fallback so Escape always restores focus cleanly!
        let node: HTMLElement | null = prevFocus
        while (node) {
          if (node.inert) node.inert = false
          node = node.parentElement
        }
        prevFocus.focus({ preventScroll: true })
        queueMicrotask(() => {
          if (document.contains(prevFocus) && document.activeElement === document.body) {
            prevFocus.focus({ preventScroll: true })
          }
        })
      }
    }
  }, [])

  // Esc mirrors the close button. App routes no other keys to the sim while the Bridge is open.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.preventDefault()
      e.stopPropagation()
      if (confirmReset) {
        setConfirmReset(false)
        return
      }
      if (joinOpen) {
        setJoinOpen(false)
        return
      }
      closeRef.current()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [confirmReset, joinOpen])

  const modeChip =
    mode === 'mid'
      ? { text: 'DROP LIVE · PAUSED', cls: 'mid' }
      : mode === 'between'
        ? { text: lastOutcome === 'victory' ? 'BETWEEN DROPS · EXTRACTED' : 'BETWEEN DROPS · REGROUP', cls: 'between' }
        : { text: inTutorial ? 'BOOT CAMP' : 'PRE-DROP', cls: 'pre' }

  /* ------------------------------ Render ------------------------------ */

  return (
    <div className="br-backdrop" role="presentation">
      <div ref={shellRef} tabIndex={-1} className={`br-shell mode-${mode}`} role="dialog" aria-modal="true" aria-label="Orbital Bridge">
        {/* Header */}
        <header className="br-head">
          <span className="br-brand">
            <BrandMark size={16} />
          </span>
          <div className="br-title-wrap">
            <span className="br-kicker">ORBITAL CRUISER · COMMAND DECK</span>
            <h2 className="br-title">ORBITAL BRIDGE</h2>
          </div>
          <span className={`br-mode-chip ${modeChip.cls}`}>
            <span className="br-mode-dot" />
            {modeChip.text}
          </span>
          {squad?.mode === 'live-room' && (
            <span className="br-sync-chip live" title="Connected to persistent Unified Syncplay Orbital Bridge room">
              <span className="br-mode-dot" />
              LIVE ROOM · {squad.humanCount}/4
            </span>
          )}
          {squad?.serverPersistenceActive && (
            <span className="br-sync-chip cloud" title="Server-authoritative RUN Simulation persistence active">
              CLOUD SYNC
            </span>
          )}
          <div className="br-wallet" aria-label="Treasury">
            <span className="br-coin mk" title="Bounty Marks: spend in the Skycall Armory">
              <HudIcon name="star" size={11} />
              <span className="tnum">{career.marks}</span>
              <span className="br-coin-unit">MK</span>
            </span>
            <span className="br-coin sh" title="Rift Shards: spend on Orbital Cruiser Modules">
              <HudIcon name="crystal" size={11} />
              <span className="tnum">{career.shards}</span>
              <span className="br-coin-unit">SH</span>
            </span>
          </div>
          <button
            type="button"
            className="br-close"
            disabled={preCloseBlocked}
            onClick={handleCloseButton}
            aria-label={mode === 'mid' ? 'Resume drop' : mode === 'between' ? 'Back to debrief' : 'Close bridge'}
            title={
              preCloseBlocked
                ? (launchBlockedReason ?? 'Waiting for squad')
                : mode === 'mid'
                  ? 'Resume Drop (Esc)'
                  : mode === 'between'
                    ? 'Back to Debrief (Esc)'
                    : 'Close (Esc)'
            }
          >
            <HudIcon name="close" size={12} />
          </button>
        </header>

        {/* Persistent Squad Roster Bar */}
        <section className="br-roster" aria-label="Squad roster">
          <div className="br-seats">
            {[0, 1, 2, 3].map((i) => {
              const member = squad?.members[i]
              const simSeat = state.seats[i]
              const isSelf = member ? member.isSelf : i === 0
              const isHuman = member ? member.isHuman : i === 0
              const isHostSeat = member ? member.isHost : i === 0
              const isReady = member ? member.ready : true
              const chassisId: HeroChassisId | undefined = isSelf
                ? staged.chassis
                : (member?.chassis ?? simSeat?.chassis)
              const ch = chassisId ? CHASSIS_BY_ID[chassisId] : undefined
              const deck = isSelf ? effectiveDeck : (member?.deck ?? simSeat?.loadout.slice(0, 4) ?? [])
              const sp = ch ? spriteFor(ch.spriteId) : { entry: undefined, img: undefined }
              const seatTag = isSelf
                ? isHostSeat
                  ? `P${i + 1} · HOST`
                  : `P${i + 1} · YOU`
                : isHuman
                  ? isHostSeat
                    ? `P${i + 1} · HOST`
                    : `P${i + 1} · SQUAD`
                  : `P${i + 1} · AI`
              const seatName = isHuman && !isSelf && member?.displayName
                ? `${member.displayName}`
                : (ch?.shortName ?? 'Open Seat')
              const pill = isSelf
                ? mode === 'mid'
                  ? 'IN DROP'
                  : isReady
                    ? 'YOU · READY'
                    : 'YOU · WAIT'
                : isHuman
                  ? isReady
                    ? 'READY'
                    : 'STAGING'
                  : simSeat || member
                    ? 'READY'
                    : 'OPEN'
              return (
                <div
                  key={i}
                  className={`br-seat ${isSelf ? 'you' : isHuman ? 'human' : 'ai'}`}
                  style={{ '--seat-accent': ch?.accent ?? '#5d6888' } as React.CSSProperties}
                >
                  <div className="br-seat-portrait">
                    <HeroSpriteThumb entry={sp.entry} img={sp.img} size={36} maxScale={2} className="br-seat-sprite" />
                  </div>
                  <div className="br-seat-meta">
                    <span className="br-seat-toprow">
                      <span className="br-seat-tag">{seatTag}</span>
                      {isSelf && multiHumanLive && onToggleSquadReady ? (
                        <button
                          type="button"
                          className={`br-seat-pill you clickable ${isReady ? '' : 'waiting'}`}
                          onClick={() => {
                            playUiClickSfx('ready')
                            onToggleSquadReady()
                          }}
                          title="Toggle Ready status for squad launch"
                        >
                          {pill}
                        </button>
                      ) : (
                        <span
                          className={`br-seat-pill ${isSelf ? 'you' : isHuman ? 'human' : 'ai'} ${mode === 'mid' && isSelf ? 'live' : ''} ${!isReady ? 'waiting' : ''}`}
                        >
                          {pill}
                        </span>
                      )}
                    </span>
                    <span className="br-seat-name">{seatName}</span>
                    <span className="br-seat-deck" aria-label="Equipped Skycalls">
                      {deck.map((sid, k) => (
                        <span
                          key={`${k}-${sid}`}
                          className="br-seat-chip"
                          style={{ '--card-accent': STRATAGEM_BY_ID[sid].accentColor } as React.CSSProperties}
                          title={STRATAGEM_BY_ID[sid].name}
                        >
                          <StratagemIcon id={sid} size={10} />
                        </span>
                      ))}
                    </span>
                  </div>
                  {!isHuman && (
                    <button type="button" className="br-seat-invite" onClick={() => void share()} title="Invite a friend to take this seat">
                      <HudIcon name="share" size={9} />
                      Invite
                    </button>
                  )}
                </div>
              )
            })}
          </div>

          <div className="br-code">
            <div className="br-code-meta">
              <span className="br-code-label">
                {squad?.mode === 'live-room' ? 'BRIDGE ROOM' : 'SQUAD CODE'}
                {stagedCode !== activeSquadCode && <span className="br-code-next">NEXT DROP</span>}
              </span>
              <span className="br-code-value tnum">{stagedCode}</span>
            </div>
            <div className="br-code-actions">
              <button type="button" className="br-btn accent" onClick={() => void share()}>
                <HudIcon name="link" size={11} />
                Invite / Copy Link
              </button>
              <button
                type="button"
                className={`br-btn ${joinOpen ? 'on' : ''}`}
                onClick={() => {
                  setJoinOpen((o) => !o)
                  setJoinError(null)
                }}
                aria-expanded={joinOpen}
              >
                <HudIcon name="squad" size={11} />
                Join Code
              </button>
            </div>
          </div>

          {joinOpen && (
            <form className="br-join-row" onSubmit={submitJoin}>
              <input
                type="text"
                className="br-input tnum"
                placeholder="Squad Code, e.g. FALL-42-TN"
                value={joinInput}
                autoFocus
                onChange={(e) => {
                  setJoinInput(e.target.value.toUpperCase())
                  if (joinError) setJoinError(null)
                }}
                aria-label="Join Squad Code"
              />
              <button type="submit" className="br-btn accent">
                Join Squad
              </button>
              {joinError && <span className="br-join-error">{joinError}</span>}
            </form>
          )}
        </section>

        {/* Tabs */}
        <nav
          className="br-tabs"
          role="tablist"
          aria-label="Bridge sections"
          onKeyDown={(e) => {
            const idx = TABS.findIndex((t) => t.id === tab)
            if (idx < 0) return
            let nextIdx = -1
            if (e.key === 'ArrowRight') nextIdx = (idx + 1) % TABS.length
            else if (e.key === 'ArrowLeft') nextIdx = (idx - 1 + TABS.length) % TABS.length
            else if (e.key === 'Home') nextIdx = 0
            else if (e.key === 'End') nextIdx = TABS.length - 1
            if (nextIdx >= 0) {
              e.preventDefault()
              const nextTab = TABS[nextIdx]!
              onTabChange(nextTab.id)
              const el = e.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]')[nextIdx]
              el?.focus()
            }
          }}
        >
          {TABS.map((t) => {
            const badge = t.id === 'armory' ? affordableMk : t.id === 'cruiser' ? affordableSh : 0
            return (
              <button
                key={t.id}
                type="button"
                role="tab"
                tabIndex={tab === t.id ? 0 : -1}
                aria-selected={tab === t.id}
                className={`br-tab ${tab === t.id ? 'active' : ''}`}
                onClick={() => {
                  if (tab !== t.id) playUiClickSfx('tab')
                  onTabChange(t.id)
                }}
              >
                <HudIcon name={t.icon} size={13} />
                <span className="br-tab-label">{t.label}</span>
                <span className="br-tab-short">{t.short}</span>
                {badge > 0 && <span className={`br-tab-badge ${t.id === 'cruiser' ? 'sh' : 'mk'}`}>{badge}</span>}
              </button>
            )
          })}
        </nav>

        {notice && (
          <div className={`br-notice ${notice.tone}`} role="status">
            <HudIcon name={notice.tone === 'good' ? 'check' : notice.tone === 'warn' ? 'hazard' : 'star'} size={11} />
            <span>{notice.text}</span>
          </div>
        )}

        {/* Content */}
        <div className="br-content" ref={contentRef} role="tabpanel">
          {tab === 'mission' && (
            <MissionTab
              staged={staged}
              live={live}
              mode={mode}
              friendlyFire={friendlyFire}
              guestLocked={Boolean(multiHumanLive && squad && !squad.isHost)}
              spriteFor={spriteFor}
              onPickTheme={(t) => setStaged({ theme: t })}
              onPickSeed={(s) => setStaged({ seed: clampSeed(s) })}
              onToggleFriendlyFire={onToggleFriendlyFire}
            />
          )}

          {tab === 'hero' && (
            <div className="br-hero-layout">
              <div className="br-panel">
                <div className="br-panel-head">
                  <span className="br-panel-title">Faction Heroes</span>
                  <span className="br-panel-sub">5 factions · 5 Heroes each</span>
                </div>
                <div className="br-faction-tabs" role="tablist" aria-label="Hero faction">
                  {HERO_FACTIONS.map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      role="tab"
                      aria-selected={heroFaction === f.id}
                      className={`br-ftab ${heroFaction === f.id ? 'active' : ''}`}
                      style={{ '--faction-accent': f.accent } as React.CSSProperties}
                      onClick={() => setHeroFaction(f.id)}
                    >
                      <FactionIcon id={f.id} size={12} />
                      <span>{f.shortLabel}</span>
                    </button>
                  ))}
                </div>
                <div className="br-hero-grid">
                  {HEROES_BY_FACTION[heroFaction].map((h) => {
                    const sp = spriteFor(h.spriteId)
                    const selected = staged.chassis === h.id
                    return (
                      <button
                        key={h.id}
                        type="button"
                        className={`br-hero-card ${selected ? 'selected' : ''} ${live.chassis === h.id ? 'live' : ''}`}
                        style={{ '--chassis-accent': h.accent } as React.CSSProperties}
                        onClick={() => setStaged({ chassis: h.id })}
                        aria-pressed={selected}
                        title={`${h.name} · ${h.weaponName}`}
                      >
                        <span className="br-hero-portrait">
                          <HeroSpriteThumb entry={sp.entry} img={sp.img} size={48} maxScale={2} className="br-hero-sprite" />
                        </span>
                        <span className="br-hero-name">{h.shortName}</span>
                        <span className="br-hero-role">{h.roleTag}</span>
                        {selected && (
                          <span className="br-hero-check">
                            <HudIcon name="check" size={9} />
                          </span>
                        )}
                      </button>
                    )
                  })}
                </div>
              </div>

              <HeroDetail
                chassisId={staged.chassis}
                passiveId={staged.passive}
                cruiserModules={career.cruiserModules}
                spriteFor={spriteFor}
              />

              <div className="br-panel">
                <div className="br-panel-head">
                  <span className="br-panel-title">Universal Passive</span>
                  <span className="br-panel-sub">Fits any Hero</span>
                </div>
                <div className="br-passive-grid">
                  {PASSIVE_MODS.map((pm) => (
                    <button
                      key={pm.id}
                      type="button"
                      className={`br-passive ${staged.passive === pm.id ? 'selected' : ''}`}
                      style={{ '--chassis-accent': pm.accent } as React.CSSProperties}
                      onClick={() => setStaged({ passive: pm.id as PassiveModId })}
                      aria-pressed={staged.passive === pm.id}
                    >
                      <span className="br-passive-icon">
                        <PassiveIcon id={pm.id} size={14} />
                      </span>
                      <span className="br-passive-copy">
                        <span className="br-passive-name">{pm.name}</span>
                        <span className="br-passive-sum">{pm.summary}</span>
                      </span>
                    </button>
                  ))}
                </div>
              </div>

              <div className="br-panel">
                <div className="br-panel-head">
                  <span className="br-panel-title">Equipped Skycall Deck</span>
                  <button type="button" className="br-link" onClick={() => onTabChange('armory')}>
                    Edit in Armory
                    <HudIcon name="arrow-right" size={9} />
                  </button>
                </div>
                <div className="br-deck-mini">
                  {effectiveDeck.map((sid, idx) => {
                    const def = STRATAGEM_BY_ID[sid]
                    return (
                      <div key={`${idx}-${sid}`} className="br-deck-mini-slot" style={{ '--card-accent': def.accentColor } as React.CSSProperties}>
                        <span className="br-slot-key">{SLOT_KEYS[idx]}</span>
                        <StratagemIcon id={sid} size={16} />
                        <span className="br-deck-mini-name">{def.shortName}</span>
                      </div>
                    )
                  })}
                </div>
              </div>
            </div>
          )}

          {tab === 'armory' && (
            <div className="br-armory">
              <div className="br-panel br-deck-panel">
                <div className="br-panel-head">
                  <span className="br-panel-title">4-Slot Skycall Deck</span>
                  <span className="br-panel-sub">Pick a slot, then tap an unlocked Skycall</span>
                  {staged.deck !== null && (
                    <button type="button" className="br-link" onClick={() => setStaged({ deck: null })}>
                      <HudIcon name="redeploy" size={9} />
                      Hero Default
                    </button>
                  )}
                </div>
                <div className="br-deck-bar" role="group" aria-label="Skycall deck slots">
                  {effectiveDeck.map((sid, idx) => {
                    const def = STRATAGEM_BY_ID[sid]
                    return (
                      <button
                        key={`${idx}-${sid}`}
                        type="button"
                        className={`br-deck-slot ${activeSlot === idx ? 'targeted' : ''} ${justUnlocked === sid || justSlotted === idx ? 'pop' : ''}`}
                        style={{ '--card-accent': def.accentColor } as React.CSSProperties}
                        onClick={() => {
                          setActiveSlot(idx)
                          setFocusSkycall(sid)
                        }}
                        aria-pressed={activeSlot === idx}
                        title={`Slot ${SLOT_KEYS[idx]}: ${def.name}`}
                      >
                        <span className="br-slot-key big">{SLOT_KEYS[idx]}</span>
                        <span className="br-deck-slot-icon">
                          <StratagemIcon id={sid} size={22} />
                        </span>
                        <span className="br-deck-slot-name">{def.shortName}</span>
                        {activeSlot === idx && <span className="br-deck-slot-target">TARGET</span>}
                      </button>
                    )
                  })}
                </div>
                <div className="br-armory-meta">
                  <span className="br-coin mk">
                    <HudIcon name="star" size={11} />
                    <span className="tnum">{career.marks}</span>
                    <span className="br-coin-unit">MK</span>
                  </span>
                  <span className="br-armory-count tnum">
                    {summarizeCareer(career).unlockedSkycalls}/{summarizeCareer(career).totalSkycalls} Skycalls unlocked
                  </span>
                  {mode === 'mid' && <span className="br-armory-note">New unlocks join your deck on the next drop.</span>}
                </div>
              </div>

              <SkycallDetail
                sid={hoverSkycall ?? focusSkycall}
                previewing={hoverSkycall !== null && hoverSkycall !== focusSkycall}
                career={career}
                activeSlot={activeSlot}
                effectiveDeck={effectiveDeck}
                friendlyFire={friendlyFire}
                onEquip={() => {
                  equip(focusSkycall)
                  flash(`${STRATAGEM_BY_ID[focusSkycall].shortName} slotted into ${SLOT_KEYS[activeSlot]}`, 'info')
                }}
                onUnlock={() => void unlockFocused()}
              />

              <div className="br-doctrine-grid">
                {STRATAGEM_DOCTRINES.map((doc) => (
                  <div key={doc.id} className="br-doctrine" style={{ '--doc-accent': doc.accent } as React.CSSProperties}>
                    <div className="br-doctrine-head">
                      <FactionIcon id={doc.id} size={12} />
                      <span className="br-doctrine-name">{doc.label}</span>
                      <span className="br-doctrine-tech">{doc.techTag}</span>
                    </div>
                    <div className="br-doctrine-cards">
                      {doc.stratagemIds.map((sid) => {
                        const def = STRATAGEM_BY_ID[sid]
                        const deckIdx = effectiveDeck.indexOf(sid)
                        const isSpecial = Boolean(def.mapBonusOnly)
                        const unlocked = isSpecial || career.unlockedSkycalls.includes(sid)
                        const cost = SKYCALL_UNLOCK_COST[sid] ?? 0
                        const canBuy = !unlocked && career.marks >= cost
                        const stateCls = isSpecial ? 'special' : deckIdx >= 0 ? 'equipped' : unlocked ? 'unlocked' : canBuy ? 'buyable' : 'locked'
                        return (
                          <button
                            key={sid}
                            type="button"
                            className={`br-sky-card ${stateCls} ${focusSkycall === sid ? 'focused' : ''} ${justUnlocked === sid ? 'celebrate' : ''}`}
                            style={{ '--card-accent': def.accentColor } as React.CSSProperties}
                            onClick={() => clickSkycall(sid)}
                            onPointerEnter={(e) => {
                              if (e.pointerType === 'mouse') setHoverSkycall(sid)
                            }}
                            onPointerLeave={() => setHoverSkycall((h) => (h === sid ? null : h))}
                            title={def.summary}
                          >
                            <span className="br-sky-icon">
                              <StratagemIcon id={sid} size={20} />
                              {!unlocked && (
                                <span className="br-sky-lock">
                                  <HudIcon name="lock" size={9} />
                                </span>
                              )}
                            </span>
                            <span className="br-sky-name">{def.shortName}</span>
                            <span className={`br-sky-state ${stateCls}`}>
                              {isSpecial
                                ? 'SECTOR POI'
                                : deckIdx >= 0
                                  ? `EQUIPPED · ${SLOT_KEYS[deckIdx]}`
                                  : unlocked
                                    ? 'UNLOCKED'
                                    : `${cost} MK`}
                            </span>
                          </button>
                        )
                      })}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {tab === 'cruiser' && (
            <div className="br-cruiser">
              <div className="br-cruiser-top">
                <span className="br-coin sh big">
                  <HudIcon name="crystal" size={13} />
                  <span className="tnum">{career.shards}</span>
                  <span className="br-coin-unit">RIFT SHARDS</span>
                </span>
                <span className="br-cruiser-total tnum">
                  Cruiser Tier {summarizeCareer(career).cruiserTier}/{summarizeCareer(career).cruiserTierMax}
                </span>
                <span className="br-cruiser-hint">Permanent. Active on every future drop.</span>
              </div>
              <div className="br-bay-grid">
                {CRUISER_MODULES.map((mod, idx) => {
                  const tier = career.cruiserModules[mod.id] ?? 0
                  const maxed = tier >= mod.maxTier
                  const cost = maxed ? 0 : (mod.costs[tier] ?? 999)
                  const canBuy = !maxed && career.shards >= cost
                  return (
                    <div
                      key={mod.id}
                      className={`br-bay ${maxed ? 'maxed' : ''} ${canBuy ? 'buyable' : ''} ${justUpgraded === mod.id ? 'flash' : ''}`}
                      style={{ '--mod-accent': mod.accent } as React.CSSProperties}
                    >
                      <div className="br-bay-head">
                        <span className="br-bay-id tnum">BAY {String(idx + 1).padStart(2, '0')}</span>
                        <span className="br-bay-tier">{MODULE_ICON_TIER[tier] ?? `T${tier}`}</span>
                      </div>
                      <div className="br-bay-title">
                        <span className="br-bay-icon">
                          <HudIcon name="cruiser" size={18} />
                        </span>
                        <span className="br-bay-name">{mod.name}</span>
                      </div>
                      <p className="br-bay-sum">{mod.summary}</p>
                      <div className="br-bay-bar" aria-label={`Tier ${tier} of ${mod.maxTier}`}>
                        {Array.from({ length: mod.maxTier }, (_, i) => (
                          <span key={i} className={`br-bay-seg ${i < tier ? 'lit' : ''} ${i === tier && canBuy ? 'next' : ''}`} />
                        ))}
                      </div>
                      <div className="br-bay-compare">
                        <div className="br-bay-cell">
                          <span className="br-bay-k">NOW</span>
                          <span className="br-bay-v">{tier > 0 ? mod.tierLabels[tier - 1] : 'Offline'}</span>
                        </div>
                        <HudIcon name="arrow-right" size={10} className="br-bay-arrow" />
                        <div className="br-bay-cell next">
                          <span className="br-bay-k">NEXT</span>
                          <span className="br-bay-v">{maxed ? 'Max tier' : mod.tierLabels[tier]}</span>
                        </div>
                      </div>
                      <button
                        type="button"
                        className={`br-bay-btn ${maxed ? 'maxed' : canBuy ? 'buy' : 'short'}`}
                        disabled={maxed || busyUpgradeId !== null}
                        onClick={() => void upgradeModule(mod.id)}
                      >
                        {maxed ? (
                          <>
                            <HudIcon name="check" size={11} />
                            Max Tier
                          </>
                        ) : canBuy ? (
                          <>
                            <HudIcon name="arrow-up" size={11} />
                            Upgrade · {cost} SH
                          </>
                        ) : (
                          <>
                            <HudIcon name="lock" size={10} />
                            Need {cost - career.shards} more SH
                          </>
                        )}
                      </button>
                    </div>
                  )
                })}
              </div>
            </div>
          )}

          {tab === 'comms' && (
            <CommsTab
              career={career}
              stagedCode={stagedCode}
              confirmReset={confirmReset}
              onShare={() => void share()}
              onJoinSubmit={submitJoin}
              joinInput={joinInput}
              joinError={joinError}
              onJoinInput={(v) => {
                setJoinInput(v)
                if (joinError) setJoinError(null)
              }}
              onReplayTutorial={onReplayTutorial}
              onAskReset={() => setConfirmReset(true)}
              onCancelReset={() => setConfirmReset(false)}
              onConfirmReset={() => {
                setConfirmReset(false)
                onResetAccount()
              }}
            />
          )}
        </div>

        {/* Footer CTA */}
        <footer className="br-foot">
          <div className="br-foot-status">
            {changes.length > 0 && !(mode === 'between' && changes.length === 1 && changes[0] === 'sector') ? (
              <>
                <span className="br-foot-label">{mode === 'mid' ? 'STAGED FOR REDEPLOY' : 'NEXT DROP'}</span>
                <span className="br-change-chips">
                  {changes.map((c) => (
                    <span key={c} className="br-change-chip">
                      {CHANGE_LABEL[c]}
                    </span>
                  ))}
                </span>
                <button type="button" className="br-link dim" onClick={() => onDraftChange(null)}>
                  Discard
                </button>
              </>
            ) : (
              <span className="br-foot-label">
                {mode === 'mid'
                  ? `LIVE · ${BIOME_LABEL[live.theme].toUpperCase()} #${live.seed} · ${formatSec(Math.floor(state.frame / SIM_TICK_RATE))}`
                  : `${BIOME_LABEL[staged.theme].toUpperCase()} · SECTOR #${staged.seed} · 4 SEATS READY`}
              </span>
            )}
          </div>
          <div className="br-foot-ctas">{footer}</div>
        </footer>
      </div>
    </div>
  )
}

/* ====================================================================== */
/* Mission / Drop Table tab                                               */
/* ====================================================================== */

type SpriteLookup = (unitId: string) => {
  readonly entry: ReturnType<HotfCatalog['unitsById']['get']>
  readonly img: HTMLImageElement | undefined
}

function MissionTab({
  staged,
  live,
  mode,
  friendlyFire,
  guestLocked = false,
  spriteFor,
  onPickTheme,
  onPickSeed,
  onToggleFriendlyFire,
}: {
  readonly staged: DropPlan
  readonly live: DropPlan
  readonly mode: BridgeMode
  readonly friendlyFire: boolean
  readonly guestLocked?: boolean
  readonly spriteFor: SpriteLookup
  readonly onPickTheme: (t: PlanetThemeId) => void
  readonly onPickSeed: (s: number) => void
  readonly onToggleFriendlyFire: () => void
}) {
  const op = PRIMARY_OPERATION_INFO[getPrimaryOperationId(staged.seed)]
  const front = ENEMY_FRONT_BY_THEME[staged.theme]
  return (
    <div className="br-mission">
      <section className="br-op-card" style={{ '--front-accent': front.accent } as React.CSSProperties}>
        <div className="br-op-left">
          <span className="br-op-kicker tnum">
            SECTOR #{staged.seed} · {BIOME_LABEL[staged.theme].toUpperCase()}
            {staged.seed === live.seed && mode === 'mid' ? ' · LIVE NOW' : ''}
          </span>
          <h3 className="br-op-name">{op.name}</h3>
          <p className="br-op-brief">{op.brief}</p>
          <div className="br-op-tags">
            <span className="br-op-tag front">
              <HudIcon name="threat" size={10} />
              Enemy Front: {front.label}
            </span>
            <span className="br-op-tag">
              <HudIcon name="monolith-eye" size={10} />
              Rift Monoliths
            </span>
            <span className="br-op-tag">
              <HudIcon name="extract" size={10} />
              Extraction Pad
            </span>
          </div>
        </div>
        <div className="br-op-bosses" aria-label="Colossal Walkers in this front">
          {front.bosses.map((b) => {
            const meta = COLOSSAL_BOSS_META[b]
            const sp = spriteFor(b)
            return (
              <div key={b} className="br-boss" style={{ '--boss-accent': meta.accent } as React.CSSProperties}>
                <span className="br-boss-portrait">
                  <HeroSpriteThumb entry={sp.entry} img={sp.img} size={56} maxScale={1} className="br-boss-sprite" />
                </span>
                <span className="br-boss-tag">COLOSSAL</span>
                <span className="br-boss-name">{meta.name}</span>
                <span className="br-boss-weak">Weak point: {meta.weakpoint}</span>
              </div>
            )
          })}
        </div>
      </section>

      <div className="br-section-label">
        Biome &amp; Enemy Front{guestLocked ? ' · Host Controls Drop' : ''}
      </div>
      <div className="br-biome-grid">
        {BIOMES.map((b) => {
          const f = ENEMY_FRONT_BY_THEME[b.id]
          const selected = staged.theme === b.id
          return (
            <button
              key={b.id}
              type="button"
              className={`br-biome biome-${b.id} ${selected ? 'selected' : ''}`}
              style={{ '--front-accent': f.accent } as React.CSSProperties}
              disabled={guestLocked}
              onClick={() => onPickTheme(b.id)}
              aria-pressed={selected}
            >
              <span className="br-biome-top">
                <BiomeIcon theme={b.id} size={16} />
                <span className="br-biome-name">{b.label}</span>
                {live.theme === b.id && <span className="br-biome-live">CURRENT</span>}
              </span>
              <span className="br-biome-front">{f.label}</span>
              <span className="br-biome-bosses">
                {f.bosses.map((boss) => (
                  <span key={boss}>{COLOSSAL_BOSS_META[boss].name}</span>
                ))}
              </span>
              {selected && (
                <span className="br-biome-check">
                  <HudIcon name="check" size={10} />
                </span>
              )}
            </button>
          )
        })}
      </div>

      <div className="br-mission-controls">
        <div className="br-panel br-seed-panel">
          <div className="br-panel-head">
            <span className="br-panel-title">Sector Seed</span>
            <span className="br-panel-sub">Same seed = same map for the whole squad</span>
          </div>
          <div className="br-seed-row">
            <button type="button" className="br-step" disabled={guestLocked} onClick={() => onPickSeed(staged.seed - 1)} aria-label="Previous sector">
              <HudIcon name="arrow-left" size={11} />
            </button>
            <span className="br-seed-value tnum">#{staged.seed}</span>
            <button type="button" className="br-step" disabled={guestLocked} onClick={() => onPickSeed(staged.seed + 1)} aria-label="Next sector seed">
              <HudIcon name="arrow-right" size={11} />
            </button>
          </div>
          <div className="br-seed-quick">
            <button
              type="button"
              className={`br-btn ${staged.seed === live.seed + 1 ? 'on' : ''}`}
              disabled={guestLocked}
              onClick={() => onPickSeed(live.seed + 1)}
            >
              <HudIcon name="redeploy" size={10} />
              Next Sector #{live.seed + 1}
            </button>
            <button
              type="button"
              className={`br-btn ${staged.seed === live.seed ? 'on' : ''}`}
              disabled={guestLocked}
              onClick={() => onPickSeed(live.seed)}
            >
              <HudIcon name="play" size={10} />
              {mode === 'between' ? 'Retry' : 'Current'} #{live.seed}
            </button>
          </div>
        </div>

        <div className="br-panel br-ff-panel">
          <div className="br-panel-head">
            <span className="br-panel-title">Friendly Fire</span>
            <span className="br-panel-sub">{guestLocked ? 'Host controls Friendly Fire' : 'Live ordnance can hit your squad'}</span>
          </div>
          <button
            type="button"
            className={`br-toggle ${friendlyFire ? 'on' : 'off'}`}
            disabled={guestLocked}
            onClick={onToggleFriendlyFire}
            aria-pressed={friendlyFire}
          >
            <span className="br-toggle-track">
              <span className="br-toggle-knob" />
            </span>
            <HudIcon name="hazard" size={12} />
            <span>{friendlyFire ? 'ON · LIVE ORDNANCE' : 'OFF · SAFE DROP'}</span>
          </button>
        </div>
      </div>
    </div>
  )
}

/* ====================================================================== */
/* Hero detail                                                            */
/* ====================================================================== */

function HeroDetail({
  chassisId,
  passiveId,
  cruiserModules,
  spriteFor,
}: {
  readonly chassisId: HeroChassisId
  readonly passiveId: PassiveModId
  readonly cruiserModules: Readonly<Record<CruiserModuleId, number>>
  readonly spriteFor: SpriteLookup
}) {
  const h = CHASSIS_BY_ID[chassisId]
  const p = PASSIVE_BY_ID[passiveId]
  const bars = computeHeroStatBars(chassisId, passiveId, cruiserModules)
  const sp = spriteFor(h.spriteId)
  const faction = HERO_FACTIONS.find((f) => f.id === h.faction)
  return (
    <div className="br-panel br-hero-detail" style={{ '--chassis-accent': h.accent } as React.CSSProperties}>
      <div className="br-hero-hero">
        <span className="br-hero-big">
          <HeroSpriteThumb entry={sp.entry} img={sp.img} size={72} maxScale={4} className="br-hero-big-sprite" />
        </span>
        <div className="br-hero-id">
          <span className="br-hero-faction" style={{ color: faction?.accent }}>
            <FactionIcon id={h.faction} size={11} />
            {h.factionName} · {h.roleTag}
          </span>
          <span className="br-hero-fullname">{h.name}</span>
          <span className="br-hero-weapon">{h.weaponName}</span>
          <span className="br-hero-perk">{h.perk}</span>
        </div>
      </div>
      <div className="br-stat-bars">
        {bars.map((b) => (
          <div key={b.key} className={`br-stat stat-${b.key}`}>
            <span className="br-stat-k">{b.label}</span>
            <span className="br-stat-track">
              <span className="br-stat-fill" style={{ width: `${b.pct}%` }} />
              {b.bonusPct > 0 && <span className="br-stat-bonus" style={{ left: `${b.pct}%`, width: `${b.bonusPct}%` }} />}
            </span>
            <span className="br-stat-v tnum">{b.value}</span>
          </div>
        ))}
      </div>
      <p className="br-hero-passive-line">
        <PassiveIcon id={passiveId} size={11} />
        <b>{p.name}</b> · {p.summary}
      </p>
    </div>
  )
}

/* ====================================================================== */
/* Skycall detail strip                                                   */
/* ====================================================================== */

function SkycallDetail({
  sid,
  previewing,
  career,
  activeSlot,
  effectiveDeck,
  friendlyFire,
  onEquip,
  onUnlock,
}: {
  readonly sid: StratagemId
  readonly previewing: boolean
  readonly career: CareerStats
  readonly activeSlot: number
  readonly effectiveDeck: readonly StratagemId[]
  readonly friendlyFire: boolean
  readonly onEquip: () => void
  readonly onUnlock: () => void
}) {
  const def = STRATAGEM_BY_ID[sid]
  const doc = STRATAGEM_DOCTRINE_BY_ID[def.faction]
  const isSpecial = Boolean(def.mapBonusOnly)
  const unlocked = isSpecial || career.unlockedSkycalls.includes(sid)
  const cost = SKYCALL_UNLOCK_COST[sid] ?? 0
  const deckIdx = effectiveDeck.indexOf(sid)
  const usesText = def.strikeWing
    ? `${def.strikeWing.maxCharges} sorties / rearm`
    : def.maxUses !== null
      ? `${def.maxUses} uses / drop`
      : 'Unlimited'
  const cdSec = def.strikeWing ? def.strikeWing.betweenUseTicks : def.cooldownTicks
  return (
    <div className={`br-detail ${def.friendlyFire === 'lethal' ? 'danger' : ''} ${previewing ? 'previewing' : ''}`} style={{ '--card-accent': def.accentColor } as React.CSSProperties}>
      <div className="br-detail-icon">
        <StratagemIcon id={sid} size={30} />
      </div>
      <div className="br-detail-body">
        <div className="br-detail-top">
          <span className="br-detail-faction" style={{ color: doc.accent }}>
            <FactionIcon id={def.faction} size={10} />
            {doc.label} · {doc.techTag}
          </span>
          <span className="br-detail-code" title="Directional dial code (Arrow Keys)">
            {def.dialCode.map((d, i) => (
              <ArrowGlyph key={i} dir={d} size={10} />
            ))}
          </span>
        </div>
        <span className="br-detail-name">{def.name}</span>
        <p className="br-detail-sum">{def.summary}</p>
        <div className="br-detail-stats">
          <span className="br-detail-stat tnum">
            <HudIcon name="timer" size={9} />
            {(def.calldownTicks / SIM_TICK_RATE).toFixed(1)}s drop
          </span>
          <span className="br-detail-stat tnum">
            <HudIcon name="rearm" size={9} />
            {Math.round(cdSec / SIM_TICK_RATE)}s cooldown
          </span>
          <span className="br-detail-stat tnum">
            <HudIcon name="kills" size={9} />
            {def.radiusPx}px blast
          </span>
          <span className="br-detail-stat">
            <HudIcon name="drop" size={9} />
            {usesText}
          </span>
          {def.friendlyFire === 'lethal' ? (
            <span className={`br-detail-stat ff ${friendlyFire ? 'live' : ''}`}>
              <HudIcon name="hazard" size={9} />
              {friendlyFire ? 'Hits allies' : 'FF off'}
            </span>
          ) : (
            <span className="br-detail-stat safe">
              <HudIcon name="check" size={9} />
              Ally-safe
            </span>
          )}
          {def.occupiesPassiveSlot && (
            <span className="br-detail-stat">
              <HudIcon name="rig" size={9} />
              Uses Passive Slot
            </span>
          )}
        </div>
      </div>
      <div className="br-detail-action">
        {isSpecial ? (
          <span className="br-detail-note">Found in sectors at its field terminal</span>
        ) : deckIdx >= 0 && deckIdx === activeSlot ? (
          <span className="br-detail-note ok">
            <HudIcon name="check" size={10} />
            Equipped in {SLOT_KEYS[deckIdx]}
          </span>
        ) : unlocked ? (
          <button type="button" className="br-btn accent big" onClick={onEquip}>
            <HudIcon name="armory" size={11} />
            {deckIdx >= 0 ? `Move to ${SLOT_KEYS[activeSlot]}` : `Equip in ${SLOT_KEYS[activeSlot]}`}
          </button>
        ) : career.marks >= cost ? (
          <button type="button" className="br-btn buy big" onClick={onUnlock}>
            <HudIcon name="star" size={11} />
            Unlock &amp; Equip · {cost} MK
          </button>
        ) : (
          <span className="br-detail-note warn">
            <HudIcon name="lock" size={10} />
            {cost} MK · need {cost - career.marks} more
          </span>
        )}
      </div>
    </div>
  )
}

/* ====================================================================== */
/* Comms / Settings tab                                                   */
/* ====================================================================== */

function CommsTab({
  career,
  stagedCode,
  confirmReset,
  onShare,
  onJoinSubmit,
  joinInput,
  joinError,
  onJoinInput,
  onReplayTutorial,
  onAskReset,
  onCancelReset,
  onConfirmReset,
}: {
  readonly career: CareerStats
  readonly stagedCode: string
  readonly confirmReset: boolean
  readonly onShare: () => void
  readonly onJoinSubmit: (e: React.FormEvent) => void
  readonly joinInput: string
  readonly joinError: string | null
  readonly onJoinInput: (v: string) => void
  readonly onReplayTutorial: () => void
  readonly onAskReset: () => void
  readonly onCancelReset: () => void
  readonly onConfirmReset: () => void
}) {
  const sum = summarizeCareer(career)
  const record: ReadonlyArray<{ readonly k: string; readonly v: string; readonly icon: HudIconName }> = [
    { k: 'Missions Cleared', v: String(sum.missionsCleared), icon: 'extract' },
    { k: 'Total Purged', v: String(sum.totalPurged), icon: 'kills' },
    {
      k: 'Best Sector Time',
      v: sum.bestSectorSec !== null ? `${formatSec(sum.bestSectorSec)} · #${sum.bestSectorSeed}` : '—',
      icon: 'timer',
    },
    { k: 'Unlocked Skycalls', v: `${sum.unlockedSkycalls}/${sum.totalSkycalls}`, icon: 'armory' },
    { k: 'Cruiser Tier', v: `${sum.cruiserTier}/${sum.cruiserTierMax}`, icon: 'cruiser' },
  ]
  return (
    <div className="br-comms">
      <div className="br-panel br-comms-squad">
        <div className="br-panel-head">
          <span className="br-panel-title">Squad Comms</span>
          <span className="br-panel-sub">Friends with this code drop into the same sector</span>
        </div>
        <div className="br-comms-code">
          <span className="br-code-value big tnum">{stagedCode}</span>
          <button type="button" className="br-btn accent big" onClick={onShare}>
            <HudIcon name="share" size={11} />
            Invite / Copy Link
          </button>
        </div>
        <form className="br-join-row inline" onSubmit={onJoinSubmit}>
          <input
            type="text"
            className="br-input tnum"
            placeholder="Friend's Squad Code"
            value={joinInput}
            onChange={(e) => onJoinInput(e.target.value.toUpperCase())}
            aria-label="Join Squad Code"
          />
          <button type="submit" className="br-btn">
            Join Squad
          </button>
          {joinError && <span className="br-join-error">{joinError}</span>}
        </form>
      </div>

      <div className="br-panel">
        <div className="br-panel-head">
          <span className="br-panel-title">Career Record</span>
        </div>
        <div className="br-record-grid">
          {record.map((r) => (
            <div key={r.k} className="br-record">
              <HudIcon name={r.icon} size={13} />
              <span className="br-record-v tnum">{r.v}</span>
              <span className="br-record-k">{r.k}</span>
            </div>
          ))}
        </div>
      </div>

      <div className="br-panel">
        <div className="br-panel-head">
          <span className="br-panel-title">Controls</span>
        </div>
        <div className="br-controls">
          <div className="br-controls-col">
            <span className="br-controls-title">Desktop · Casual MOBA</span>
            <dl>
              <dt>WASD</dt>
              <dd>Move Hero</dd>
              <dt>Right-Click</dt>
              <dd>Move · cancel aim</dd>
              <dt>Hold Q E R F</dt>
              <dd>Aim Skycall · release to drop</dd>
              <dt>Arrow Keys</dt>
              <dd>Directional Skycall dial</dd>
              <dt>Space</dt>
              <dd>Use terminal · recenter camera</dd>
              <dt>G T X 5</dt>
              <dd>Special Skycalls &amp; terminals</dd>
              <dt>P · Esc</dt>
              <dd>Pause · cancel / Bridge</dd>
            </dl>
          </div>
          <div className="br-controls-col">
            <span className="br-controls-title">Mobile · Twin-Stick</span>
            <dl>
              <dt>Left thumb</dt>
              <dd>Virtual stick movement</dd>
              <dt>Tap ground</dt>
              <dd>Move to point</dd>
              <dt>Tap card</dt>
              <dd>Smart-cast on nearest threat</dd>
              <dt>Drag card</dt>
              <dd>Manual aim · drop on deck to cancel</dd>
              <dt>Tap radar</dt>
              <dd>Peek the explored map</dd>
            </dl>
          </div>
        </div>
      </div>

      <div className="br-panel">
        <div className="br-panel-head">
          <span className="br-panel-title">Account</span>
        </div>
        <div className="br-account">
          <button type="button" className="br-btn big" onClick={onReplayTutorial}>
            <HudIcon name="guide" size={11} />
            Replay Boot Camp Tutorial
          </button>
          {!confirmReset ? (
            <button type="button" className="br-btn danger big" onClick={onAskReset}>
              <HudIcon name="hazard" size={11} />
              Reset Account &amp; Progress
            </button>
          ) : (
            <div className="br-reset-confirm" role="alertdialog" aria-label="Confirm account reset">
              <p>
                This wipes Bounty Marks, Rift Shards, unlocked Skycalls, Cruiser Modules, career stats, saved loadout and checkpoint.
                You restart Boot Camp as a new recruit.
              </p>
              <div className="br-reset-row">
                <button type="button" className="br-btn danger-solid big" onClick={onConfirmReset}>
                  Confirm Reset
                </button>
                <button type="button" className="br-btn big" onClick={onCancelReset}>
                  Cancel
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
