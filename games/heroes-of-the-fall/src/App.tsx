import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { loadHotfCatalog, type HotfCatalog, type PlanetThemeId } from './catalog'
import {
  clearRunCheckpoint,
  consumeLaunchInvite,
  DEFAULT_CAREER,
  DEFAULT_PREFS,
  formatSquadCode,
  loadCareerStats,
  loadPlayerPrefs,
  loadRunCheckpoint,
  loadTutorialProgress,
  parseSquadCode,
  recordMissionOutcome,
  resetAccountData,
  savePlayerPrefs,
  saveRunCheckpoint,
  saveTutorialProgress,
  shareSquadInvite,
  type CareerStats,
  type SavedCheckpoint,
  type SquadInviteParams,
} from './persist'
import { BattleCanvas, collectBattleAssetRefs, type DragTargetPreview } from './render/BattleCanvas'
import { preloadSpriteBatch } from './spriteCache'
import { createHotfSyncplaySession, type HotfSyncplaySession } from './sim/runtime'
import { generateSectorMap, WORLD_H, WORLD_W } from './sim/sectorGen'
import {
  EMPTY_INPUT,
  getSpecialStratagems,
  isWorldPxExplored,
  resolveHeroThrowInfo,
  type HeroesFallInput,
  type HeroesFallState,
  type RedeemActionId,
  type SpecialStratagemSlot,
} from './sim/step'
import {
  clampStratagemTarget,
  SIM_TICK_RATE,
  STRATAGEM_BY_ID,
  type HeroChassisId,
  type PassiveModId,
  type StratagemArrow,
  type StratagemId,
} from './sim/stratagems'
import { HudOverlay } from './ui/HudOverlay'
import { clearTerminalProgressCache, type ActiveTerminalSession } from './ui/TerminalOverlay'
import { TUTORIAL_STEP_COUNT } from './ui/TutorialOverlay'

export function App() {
  const [catalog, setCatalog] = useState<HotfCatalog | null>(null)
  const [catalogAttempt, setCatalogAttempt] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const [bootReady, setBootReady] = useState(false)
  const [preloadState, setPreloadState] = useState<{ loaded: number; total: number; ready: boolean }>({
    loaded: 0,
    total: 0,
    ready: false,
  })

  const [theme, setTheme] = useState<PlanetThemeId>(DEFAULT_PREFS.theme)
  const [chassis, setChassis] = useState<HeroChassisId>(DEFAULT_PREFS.chassis)
  const [passive, setPassive] = useState<PassiveModId>(DEFAULT_PREFS.passive)
  const [seed, setSeed] = useState<number>(DEFAULT_PREFS.lastSeed)
  const [sessionNonce, setSessionNonce] = useState<number>(0)
  const [squadCode, setSquadCode] = useState<string | null>(null)

  const [paused, setPaused] = useState(false)
  const [overlayPaused, setOverlayPaused] = useState(false)
  const [zoom, setZoom] = useState<number>(() => (typeof window !== 'undefined' && window.innerWidth < 640 ? 1.5 : 2))
  const [armedSlot, setArmedSlot] = useState<number | null>(null)
  const [armedSpecialId, setArmedSpecialId] = useState<StratagemId | null>(null)
  const [dragPreview, setDragPreview] = useState<DragTargetPreview | null>(null)
  const [hudState, setHudState] = useState<HeroesFallState | null>(null)
  const [tutorialStep, setTutorialStep] = useState<number | null>(null)
  const [career, setCareer] = useState<CareerStats>(DEFAULT_CAREER)
  const [resumePrompt, setResumePrompt] = useState<{ readonly meta: SavedCheckpoint; readonly state: HeroesFallState } | null>(null)
  const [squadModalOpen, setSquadModalOpen] = useState(false)
  const [inviteBanner, setInviteBanner] = useState<string | null>(null)
  const [activeTerminal, setActiveTerminal] = useState<ActiveTerminalSession | null>(null)
  const [dialBuffer, setDialBuffer] = useState<readonly StratagemArrow[]>([])
  const dialTimerRef = useRef<number | null>(null)
  const activeTerminalRef = useRef<ActiveTerminalSession | null>(null)
  activeTerminalRef.current = activeTerminal

  const friendlyFirePrefRef = useRef<boolean>(DEFAULT_PREFS.friendlyFire)
  const startInTutorialRef = useRef<boolean>(false)
  const pendingResumeStateRef = useRef<HeroesFallState | null>(null)
  const recordedOutcomeFrameRef = useRef<number>(-1)
  const tutorialStepRef = useRef(tutorialStep)
  tutorialStepRef.current = tutorialStep

  const sessionRef = useRef<HotfSyncplaySession | null>(null)
  const stateRef = useRef<HeroesFallState | null>(null)
  const pendingInputRef = useRef<HeroesFallInput>(EMPTY_INPUT)
  const pausedRef = useRef(false)
  pausedRef.current = paused || overlayPaused || Boolean(resumePrompt) || squadModalOpen || !preloadState.ready

  const cameraRef = useRef({ x: 84, y: 256, zoom, shake: 0, manualUntil: 0 })
  cameraRef.current.zoom = zoom

  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const screenToWorldRef = useRef<(clientX: number, clientY: number) => { x: number; y: number } | null>(() => null)

  // Load RUN Micro-RTS catalog with retry support
  useEffect(() => {
    let live = true
    setError(null)
    loadHotfCatalog()
      .then((c) => {
        if (live) setCatalog(c)
      })
      .catch((err) => {
        if (live) setError(err instanceof Error ? err.message : String(err))
      })
    return () => {
      live = false
    }
  }, [catalogAttempt])

  // Hydrate persistent prefs, tutorial step, career stats, resumable checkpoint, and friend invite intent!
  useEffect(() => {
    let live = true
    void Promise.all([
      consumeLaunchInvite(),
      loadPlayerPrefs(),
      loadTutorialProgress(),
      loadCareerStats(),
      loadRunCheckpoint(),
    ]).then(([invite, prefs, tut, stats, saved]) => {
      if (!live) return
      setCareer(stats)
      setChassis(prefs.chassis)
      setPassive(prefs.passive)

      if (invite) {
        // Arriving via friend invite link: jump straight to their exact sector & open Squad Briefing!
        setTheme(invite.theme)
        setSeed(invite.seed)
        setSquadCode(invite.squadCode)
        friendlyFirePrefRef.current = invite.friendlyFire
        startInTutorialRef.current = false
        setTutorialStep(null)
        saveTutorialProgress({ seen: true, step: TUTORIAL_STEP_COUNT - 1 })
        setSquadModalOpen(true)
        setInviteBanner(`Joined Squad ${invite.squadCode} — Sector #${invite.seed}`)
      } else {
        setTheme(prefs.theme)
        setSeed(prefs.lastSeed)
        friendlyFirePrefRef.current = prefs.friendlyFire
        if (!tut.seen) {
          startInTutorialRef.current = true
          setTutorialStep(Math.min(TUTORIAL_STEP_COUNT - 1, tut.step))
        } else {
          startInTutorialRef.current = false
          setTutorialStep(null)
          if (saved) {
            setResumePrompt(saved)
          }
        }
      }
      setBootReady(true)
    })
    return () => {
      live = false
    }
  }, [])

  // Persist player preferences whenever loadout/biome/seed changes after boot
  useEffect(() => {
    if (!bootReady) return
    savePlayerPrefs({
      chassis,
      passive,
      theme,
      friendlyFire: friendlyFirePrefRef.current,
      lastSeed: seed,
    })
  }, [bootReady, chassis, passive, theme, seed])

  const finishDrillDrop = useCallback(() => {
    saveTutorialProgress({ seen: true, step: TUTORIAL_STEP_COUNT - 1 })
    setTutorialStep(null)
    startInTutorialRef.current = false
    setPaused(false)
    setActiveTerminal(null)
    clearRunCheckpoint()
    setInviteBanner('Boot Camp complete — deployed to live sector!')
    setSessionNonce((n) => n + 1)
  }, [])

  const advanceTutorial = useCallback(() => {
    setTutorialStep((s) => {
      if (s === null) return null
      if (s + 1 >= TUTORIAL_STEP_COUNT) {
        saveTutorialProgress({ seen: true, step: TUTORIAL_STEP_COUNT - 1 })
        startInTutorialRef.current = false
        pendingInputRef.current = { ...pendingInputRef.current, endTutorialMode: true }
        return null
      }
      const next = s + 1
      saveTutorialProgress({ seen: false, step: next })
      return next
    })
  }, [])

  const completeTutorialAction = useCallback(
    (step: number) => {
      if (tutorialStepRef.current === step) advanceTutorial()
    },
    [advanceTutorial],
  )

  const biome = useMemo(
    () => catalog?.biomes.find((b) => b.theme === theme) ?? catalog?.biomes[0] ?? null,
    [catalog, theme],
  )

  const sector = useMemo(
    () => (catalog && bootReady ? generateSectorMap(theme, seed, catalog.objects) : null),
    [catalog, bootReady, theme, seed],
  )

  // Preload every biome tile, building, unit, VFX, and UI sprite BEFORE revealing the battlefield or starting sim ticks!
  useEffect(() => {
    if (!catalog || !biome || !sector) return
    let live = true
    const { refs2d, refsUi } = collectBattleAssetRefs(catalog, biome, sector)
    const allRefs = [...refs2d, ...refsUi]
    setPreloadState({ loaded: 0, total: allRefs.length, ready: false })
    void preloadSpriteBatch(allRefs, (loaded, total) => {
      if (live) setPreloadState({ loaded, total, ready: loaded >= total && total > 0 })
    }).then(() => {
      if (live) setPreloadState({ loaded: allRefs.length, total: allRefs.length, ready: true })
    })
    return () => {
      live = false
    }
  }, [catalog, biome, sector])

  // Initialize deterministic SyncPlay session whenever sector/chassis/passive/nonce changes
  useEffect(() => {
    if (!sector) return
    pendingInputRef.current = EMPTY_INPUT
    recordedOutcomeFrameRef.current = -1
    const hydrated = pendingResumeStateRef.current
    pendingResumeStateRef.current = null
    const sess = createHotfSyncplaySession(
      sector,
      chassis,
      3,
      passive,
      friendlyFirePrefRef.current,
      hydrated ? false : startInTutorialRef.current,
      hydrated ?? undefined,
    )
    sessionRef.current = sess
    const init = sess.getState()
    stateRef.current = init
    setHudState(init)
    setArmedSlot(null)
    setArmedSpecialId(null)
    setDragPreview(null)
    setActiveTerminal(null)
    setDialBuffer([])
    clearTerminalProgressCache()
    const p0Hero = init.units.find((u) => u.id === init.seats[0]?.heroUnitId)
    cameraRef.current.x = p0Hero ? p0Hero.xFx >> 8 : sector.dropzone.x + 28
    cameraRef.current.y = p0Hero ? p0Hero.yFx >> 8 : sector.dropzone.y
    cameraRef.current.manualUntil = 0
  }, [sector, chassis, passive, sessionNonce])

  // Auto-disarm any armed Special Stratagem if it disappears or becomes unavailable
  useEffect(() => {
    if (armedSpecialId === null || !hudState || !sector) return
    const stillReady = getSpecialStratagems(hudState, sector).some(
      (sp) => sp.kind === 'targeted' && sp.stratagemId === armedSpecialId && sp.ready,
    )
    if (!stillReady) setArmedSpecialId(null)
  }, [armedSpecialId, hudState, sector])

  // Auto-exit active POI terminal if mission ends, Hero dies, or Hero leaves the POI proximity zone
  useEffect(() => {
    if (!activeTerminal || !hudState || !sector) return
    if (hudState.phase === 'victory' || hudState.phase === 'defeat') {
      setActiveTerminal(null)
      return
    }
    const stillValid = getSpecialStratagems(hudState, sector).some(
      (sp) =>
        sp.kind === 'instant' &&
        sp.action.type === 'redeem' &&
        sp.action.redeemAction === activeTerminal.redeemAction &&
        sp.ready,
    )
    if (!stillValid) setActiveTerminal(null)
  }, [activeTerminal, hudState, sector])

  const openTerminalForSpecial = useCallback(
    (sp: Extract<SpecialStratagemSlot, { readonly kind: 'instant' }>) => {
      if (!sp.terminalGame || sp.action.type !== 'redeem') return
      setArmedSlot(null)
      setArmedSpecialId(null)
      setDragPreview(null)
      setDialBuffer([])
      setActiveTerminal({
        key: `${seed}-${sp.id}-${sp.terminalTargetId ?? 0}`,
        kind: sp.terminalGame,
        title: sp.title,
        subtitle: sp.terminalSubtitle ?? sp.summary,
        accentColor: sp.accentColor,
        redeemAction: sp.action.redeemAction,
        seed: seed * 31 + (sp.terminalTargetId ?? 17),
      })
    },
    [seed],
  )

  // Auto-pause & write checkpoint when the browser tab backgrounds!
  useEffect(() => {
    const onVis = () => {
      if (document.hidden) {
        setPaused(true)
        if (stateRef.current) {
          saveRunCheckpoint(stateRef.current, chassis, passive, squadCode)
        }
      }
    }
    document.addEventListener('visibilitychange', onVis)
    return () => document.removeEventListener('visibilitychange', onVis)
  }, [chassis, passive, squadCode])

  // Fixed 30 Hz SyncPlay simulation tick loop via smooth rAF accumulator (zero setInterval beat jitter!)
  useEffect(() => {
    const STEP_MS = 1000 / SIM_TICK_RATE
    let raf = 0
    let last = performance.now()
    let accum = 0

    const loop = (now: number) => {
      const dt = Math.min(100, Math.max(0, now - last))
      last = now

      if (pausedRef.current || !sessionRef.current) {
        accum = 0
        raf = requestAnimationFrame(loop)
        return
      }

      accum += dt
      let stepped = 0
      let latest: HeroesFallState | null = null
      let hadEvents = false
      while (accum >= STEP_MS && stepped < 3) {
        accum -= STEP_MS
        stepped++
        const inp = pendingInputRef.current
        pendingInputRef.current = EMPTY_INPUT
        const next = sessionRef.current.stepWithLocalInput(inp)
        stateRef.current = next
        latest = next
        if (next.events.length > 0) hadEvents = true
        if (next.frame % 150 === 0 && (next.phase === 'active' || next.phase === 'extracting')) {
          saveRunCheckpoint(next, chassis, passive, squadCode)
        }
        if ((next.phase === 'victory' || next.phase === 'defeat') && recordedOutcomeFrameRef.current !== next.frame) {
          recordedOutcomeFrameRef.current = next.frame
          clearRunCheckpoint()
          const elapsedSec = Math.floor(next.frame / SIM_TICK_RATE)
          void recordMissionOutcome(next.phase === 'victory', next.seed, elapsedSec, next.totalEldritchSlain).then(setCareer)
        }
      }
      if (latest && (latest.frame % 3 === 0 || hadEvents || latest.phase !== 'active')) {
        setHudState(latest)
      }
      raf = requestAnimationFrame(loop)
    }

    raf = requestAnimationFrame(loop)
    return () => cancelAnimationFrame(raf)
  }, [chassis, passive, squadCode])

  // Keyboard shortcuts: 1-4 loadout, 5/F/G/T/R Special & POI Terminals, WASD/Arrows Helldivers Stratagem Dial, Escape, Space
  useEffect(() => {
    const pushDialArrow = (arrow: StratagemArrow) => {
      const st = stateRef.current
      if (!st || !sector) return
      const seat0 = st.seats[0]
      if (!seat0) return

      // Gather all ready loadout + targeted special stratagems that can be dialed
      const candidates: Array<{
        readonly code: readonly StratagemArrow[]
        readonly slotIdx: number | null
        readonly stratagemId: StratagemId
      }> = []
      seat0.loadout.forEach((sid, idx) => {
        const def = STRATAGEM_BY_ID[sid]
        const cd = seat0.cardCooldowns[sid] ?? 0
        const uses = def.maxUses !== null ? (seat0.usesLeft[sid] ?? 0) : 1
        const wingRem = def.strikeWing ? (seat0.wingCharges[sid] ?? 0) : 1
        const wingRearming = Boolean(def.strikeWing) && seat0.wingRearmTicks > 0
        if (cd <= 0 && uses > 0 && wingRem > 0 && !wingRearming) {
          candidates.push({ code: def.dialCode, slotIdx: idx, stratagemId: sid })
        }
      })
      for (const sp of getSpecialStratagems(st, sector)) {
        if (sp.kind === 'targeted' && sp.ready) {
          candidates.push({ code: STRATAGEM_BY_ID[sp.stratagemId].dialCode, slotIdx: null, stratagemId: sp.stratagemId })
        }
      }

      const matchesPrefix = (buf: readonly StratagemArrow[]) =>
        candidates.filter((c) => buf.every((a, i) => c.code[i] === a))

      setDialBuffer((prev) => {
        let next: readonly StratagemArrow[] = [...prev, arrow]
        let matching = matchesPrefix(next)
        if (matching.length === 0) {
          // If mistyped, check if the newly pressed arrow starts a fresh code
          const fresh = [arrow]
          const freshMatch = matchesPrefix(fresh)
          next = freshMatch.length > 0 ? fresh : []
          matching = freshMatch
        }

        const exact = matching.find((c) => c.code.length === next.length)
        if (exact) {
          if (exact.slotIdx !== null) {
            setArmedSpecialId(null)
            setArmedSlot(exact.slotIdx)
          } else {
            setArmedSlot(null)
            setArmedSpecialId(exact.stratagemId)
          }
          setInviteBanner(`Dialed ${STRATAGEM_BY_ID[exact.stratagemId].shortName} — tap battlefield to drop!`)
          return []
        }
        return next
      })

      if (dialTimerRef.current !== null) window.clearTimeout(dialTimerRef.current)
      dialTimerRef.current = window.setTimeout(() => setDialBuffer([]), 2200)
    }

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return
      // When inside a full-screen POI terminal, TerminalOverlay handles Arrow/WASD/Space/Esc directly!
      if (activeTerminalRef.current) return

      if (e.key >= '1' && e.key <= '4') {
        const idx = Number(e.key) - 1
        const loadoutLen = stateRef.current?.seats[0]?.loadout.length ?? 4
        if (idx < loadoutLen) {
          setArmedSpecialId(null)
          setArmedSlot((prev) => (prev === idx ? null : idx))
          setDialBuffer([])
        }
      } else if (
        e.key === '5' ||
        e.key === 'f' ||
        e.key === 'F' ||
        e.key === 'g' ||
        e.key === 'G' ||
        e.key === 't' ||
        e.key === 'T' ||
        e.key === 'r' ||
        e.key === 'R'
      ) {
        const st = stateRef.current
        if (!st || !sector) return
        const upper = e.key.toUpperCase()
        const match = getSpecialStratagems(st, sector).find((sp) => sp.hotkey === upper)
        if (!match || !match.ready) return
        if (match.kind === 'instant') {
          if (match.action.type === 'rearm') {
            pendingInputRef.current = { ...pendingInputRef.current, rearmWing: true }
            completeTutorialAction(2)
          } else if (match.terminalGame) {
            openTerminalForSpecial(match)
          } else {
            pendingInputRef.current = { ...pendingInputRef.current, redeemAction: match.action.redeemAction }
          }
        } else {
          setArmedSlot(null)
          setArmedSpecialId((prev) => (prev === match.stratagemId ? null : match.stratagemId))
        }
      } else if (
        !pausedRef.current &&
        (e.key === 'ArrowUp' ||
          e.key === 'ArrowDown' ||
          e.key === 'ArrowLeft' ||
          e.key === 'ArrowRight' ||
          e.key === 'w' ||
          e.key === 'W' ||
          e.key === 'a' ||
          e.key === 'A' ||
          e.key === 's' ||
          e.key === 'S' ||
          e.key === 'd' ||
          e.key === 'D')
      ) {
        e.preventDefault()
        const arrow: StratagemArrow =
          e.key === 'ArrowUp' || e.key === 'w' || e.key === 'W'
            ? 'U'
            : e.key === 'ArrowDown' || e.key === 's' || e.key === 'S'
              ? 'D'
              : e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A'
                ? 'L'
                : 'R'
        pushDialArrow(arrow)
      } else if (e.key === 'Escape') {
        setArmedSlot(null)
        setArmedSpecialId(null)
        setDragPreview(null)
        setDialBuffer([])
        setSquadModalOpen(false)
      } else if (e.key === ' ') {
        e.preventDefault()
        setPaused((p) => !p)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [sector, completeTutorialAction, openTerminalForSpecial])

  const handleRearmWing = useCallback(() => {
    pendingInputRef.current = { ...pendingInputRef.current, rearmWing: true }
    completeTutorialAction(2)
  }, [completeTutorialAction])

  const handleRedeemAction = useCallback((action: RedeemActionId) => {
    pendingInputRef.current = { ...pendingInputRef.current, redeemAction: action }
  }, [])

  const handleToggleFriendlyFire = useCallback(() => {
    friendlyFirePrefRef.current = !friendlyFirePrefRef.current
    pendingInputRef.current = {
      ...pendingInputRef.current,
      toggleFriendlyFire: !pendingInputRef.current.toggleFriendlyFire,
    }
    savePlayerPrefs({
      chassis,
      passive,
      theme,
      friendlyFire: friendlyFirePrefRef.current,
      lastSeed: seed,
    })
  }, [chassis, passive, theme, seed])

  const checkTargetExplored = useCallback(
    (stratagemId: StratagemId, wx: number, wy: number): boolean => {
      const st = stateRef.current
      if (!st || !sector) return true
      const throwInfo = resolveHeroThrowInfo(st, 0, sector, stratagemId)
      const clamped = clampStratagemTarget(
        throwInfo.originX,
        throwInfo.originY,
        wx,
        wy,
        throwInfo.rangePx,
        WORLD_W,
        WORLD_H,
      )
      return isWorldPxExplored(st, wx, wy) && isWorldPxExplored(st, clamped.x, clamped.y)
    },
    [sector],
  )

  const issueCardPlay = useCallback(
    (slotIdx: number, wx: number, wy: number) => {
      const sid = stateRef.current?.seats[0]?.loadout[slotIdx]
      if (sid && !checkTargetExplored(sid, wx, wy)) {
        setDragPreview(null)
        setInviteBanner('Unexplored space — scout the area before dropping Stratagems!')
        return
      }
      pendingInputRef.current = {
        ...pendingInputRef.current,
        playCardSlot: (slotIdx + 1) as 1 | 2 | 3 | 4 | 5,
        playSpecialId: '',
        targetX: Math.round(wx),
        targetY: Math.round(wy),
      }
      setArmedSlot(null)
      setArmedSpecialId(null)
      setDragPreview(null)
      if (tutorialStepRef.current === 1) {
        completeTutorialAction(1)
      } else if (tutorialStepRef.current === 2) {
        completeTutorialAction(2)
      }
    },
    [checkTargetExplored, completeTutorialAction],
  )

  const issueSpecialPlay = useCallback(
    (stratagemId: StratagemId, wx: number, wy: number) => {
      if (!checkTargetExplored(stratagemId, wx, wy)) {
        setDragPreview(null)
        setInviteBanner('Unexplored space — scout the area before dropping Stratagems!')
        return
      }
      pendingInputRef.current = {
        ...pendingInputRef.current,
        playCardSlot: 0,
        playSpecialId: stratagemId,
        targetX: Math.round(wx),
        targetY: Math.round(wy),
      }
      setArmedSlot(null)
      setArmedSpecialId(null)
      setDragPreview(null)
      if (tutorialStepRef.current === 1) {
        completeTutorialAction(1)
      } else if (tutorialStepRef.current === 2) {
        completeTutorialAction(2)
      }
    },
    [checkTargetExplored, completeTutorialAction],
  )

  const handleTapWorld = useCallback(
    (wx: number, wy: number) => {
      if (pausedRef.current) return
      if (armedSpecialId !== null) {
        issueSpecialPlay(armedSpecialId, wx, wy)
        return
      }
      if (armedSlot !== null) {
        issueCardPlay(armedSlot, wx, wy)
        return
      }
      pendingInputRef.current = {
        ...pendingInputRef.current,
        moveX: Math.round(wx),
        moveY: Math.round(wy),
      }
      completeTutorialAction(0)
    },
    [armedSpecialId, armedSlot, issueSpecialPlay, issueCardPlay, completeTutorialAction],
  )

  const isReleasedOverDock = (clientX: number, clientY: number): boolean => {
    const dock = document.querySelector('.dock-stack')
    if (!dock) return false
    const r = dock.getBoundingClientRect()
    return clientX >= r.left && clientX <= r.right && clientY >= r.top && clientY <= r.bottom
  }

  // Drag-and-Drop directly from a Loadout Card onto the Battlefield (cancels cleanly if released over dock!)
  const handleStartCardDrag = useCallback(
    (slotIdx: number, stratagemId: StratagemId, startEvt: React.PointerEvent) => {
      const startX = startEvt.clientX
      const startY = startEvt.clientY
      let dragged = false

      const onMove = (e: PointerEvent) => {
        if (!dragged && Math.hypot(e.clientX - startX, e.clientY - startY) > 6) {
          dragged = true
          setArmedSlot(null)
          setArmedSpecialId(null)
        }
        if (!dragged) return
        const pt = screenToWorldRef.current(e.clientX, e.clientY)
        if (pt && !isReleasedOverDock(e.clientX, e.clientY)) {
          setDragPreview({ slotIndex: slotIdx, stratagemId, worldX: pt.x, worldY: pt.y })
        } else {
          setDragPreview(null)
        }
      }

      const cleanup = () => {
        window.removeEventListener('pointermove', onMove)
        window.removeEventListener('pointerup', onUp)
        window.removeEventListener('pointercancel', onCancel)
      }

      const onCancel = () => {
        cleanup()
        setDragPreview(null)
      }

      const onUp = (e: PointerEvent) => {
        cleanup()
        if (dragged) {
          const pt = screenToWorldRef.current(e.clientX, e.clientY)
          if (pt && !isReleasedOverDock(e.clientX, e.clientY)) {
            issueCardPlay(slotIdx, pt.x, pt.y)
          } else {
            setDragPreview(null)
          }
        }
      }

      window.addEventListener('pointermove', onMove)
      window.addEventListener('pointerup', onUp)
      window.addEventListener('pointercancel', onCancel)
    },
    [issueCardPlay],
  )

  const handleStartSpecialDrag = useCallback(
    (
      specialId: string,
      stratagemId: StratagemId,
      zoneAnchor: DragTargetPreview['zoneAnchor'],
      startEvt: React.PointerEvent,
    ) => {
      const startX = startEvt.clientX
      const startY = startEvt.clientY
      let dragged = false

      const onMove = (e: PointerEvent) => {
        if (!dragged && Math.hypot(e.clientX - startX, e.clientY - startY) > 6) {
          dragged = true
          setArmedSlot(null)
          setArmedSpecialId(null)
        }
        if (!dragged) return
        const pt = screenToWorldRef.current(e.clientX, e.clientY)
        if (pt && !isReleasedOverDock(e.clientX, e.clientY)) {
          setDragPreview({ slotIndex: null, specialId, stratagemId, worldX: pt.x, worldY: pt.y, zoneAnchor })
        } else {
          setDragPreview(null)
        }
      }

      const cleanup = () => {
        window.removeEventListener('pointermove', onMove)
        window.removeEventListener('pointerup', onUp)
        window.removeEventListener('pointercancel', onCancel)
      }

      const onCancel = () => {
        cleanup()
        setDragPreview(null)
      }

      const onUp = (e: PointerEvent) => {
        cleanup()
        if (dragged) {
          const pt = screenToWorldRef.current(e.clientX, e.clientY)
          if (pt && !isReleasedOverDock(e.clientX, e.clientY)) {
            issueSpecialPlay(stratagemId, pt.x, pt.y)
          } else {
            setDragPreview(null)
          }
        }
      }

      window.addEventListener('pointermove', onMove)
      window.addEventListener('pointerup', onUp)
      window.addEventListener('pointercancel', onCancel)
    },
    [issueSpecialPlay],
  )

  const handlePeekMinimap = useCallback((wx: number, wy: number) => {
    cameraRef.current.x = wx
    cameraRef.current.y = wy
    cameraRef.current.manualUntil = performance.now() + 3500
  }, [])

  const handleContinueSavedRun = useCallback(() => {
    if (!resumePrompt) return
    const { meta, state } = resumePrompt
    pendingResumeStateRef.current = state
    startInTutorialRef.current = false
    setTutorialStep(null)
    setTheme(meta.theme)
    setSeed(meta.seed)
    setChassis(meta.chassis)
    setPassive(meta.passive)
    setSquadCode(meta.squadCode)
    friendlyFirePrefRef.current = state.friendlyFireEnabled
    setResumePrompt(null)
    setPaused(false)
    setSessionNonce((n) => n + 1)
  }, [resumePrompt])

  const handleDiscardSavedRun = useCallback(() => {
    clearRunCheckpoint()
    setResumePrompt(null)
    setPaused(false)
    setSeed((s) => s + 1)
  }, [])

  const handleApplyLoadoutAndDeploy = useCallback(
    (nextTheme: PlanetThemeId, nextChassis: HeroChassisId, nextPassive: PassiveModId) => {
      clearRunCheckpoint()
      setResumePrompt(null)
      setTheme(nextTheme)
      setChassis(nextChassis)
      setPassive(nextPassive)
      setPaused(false)
      setSessionNonce((n) => n + 1)
    },
    [],
  )

  const handleRetrySameSector = useCallback(() => {
    clearRunCheckpoint()
    startInTutorialRef.current = false
    setPaused(false)
    setSessionNonce((n) => n + 1)
  }, [])

  const handleNextSector = useCallback(() => {
    clearRunCheckpoint()
    startInTutorialRef.current = false
    setSquadCode(null)
    setPaused(false)
    setSeed((s) => s + 1)
  }, [])

  const handleReplayTutorial = useCallback(() => {
    clearRunCheckpoint()
    setResumePrompt(null)
    startInTutorialRef.current = true
    setTutorialStep(0)
    saveTutorialProgress({ seen: false, step: 0 })
    setPaused(false)
    setSessionNonce((n) => n + 1)
  }, [])

  const handleResetAccount = useCallback(() => {
    void resetAccountData().then(() => {
      clearTerminalProgressCache()
      setResumePrompt(null)
      setSquadModalOpen(false)
      setActiveTerminal(null)
      setSquadCode(null)
      setCareer(DEFAULT_CAREER)
      friendlyFirePrefRef.current = DEFAULT_PREFS.friendlyFire
      setTheme(DEFAULT_PREFS.theme)
      setChassis(DEFAULT_PREFS.chassis)
      setPassive(DEFAULT_PREFS.passive)
      setSeed(DEFAULT_PREFS.lastSeed)
      startInTutorialRef.current = true
      setTutorialStep(0)
      setPaused(false)
      setInviteBanner('Account reset — starting Boot Camp as a new recruit')
      setSessionNonce((n) => n + 1)
    })
  }, [])

  const handleJoinSquadCode = useCallback((rawCode: string): SquadInviteParams | null => {
    const parsed = parseSquadCode(rawCode)
    if (!parsed) return null
    clearRunCheckpoint()
    setResumePrompt(null)
    startInTutorialRef.current = false
    setTutorialStep(null)
    saveTutorialProgress({ seen: true, step: TUTORIAL_STEP_COUNT - 1 })
    friendlyFirePrefRef.current = parsed.friendlyFire
    setTheme(parsed.theme)
    setSeed(parsed.seed)
    setSquadCode(parsed.squadCode)
    setSquadModalOpen(false)
    setPaused(false)
    setInviteBanner(`Dropped into Squad ${parsed.squadCode}`)
    setSessionNonce((n) => n + 1)
    return parsed
  }, [])

  const activeSquadCode = useMemo(
    () => squadCode ?? formatSquadCode(seed, theme, hudState?.friendlyFireEnabled ?? friendlyFirePrefRef.current),
    [squadCode, seed, theme, hudState?.friendlyFireEnabled],
  )

  const handleShareSquad = useCallback(async () => {
    const params: SquadInviteParams = {
      squadCode: activeSquadCode,
      seed,
      theme,
      friendlyFire: hudState?.friendlyFireEnabled ?? friendlyFirePrefRef.current,
    }
    setSquadCode(params.squadCode)
    return shareSquadInvite(params)
  }, [activeSquadCode, seed, theme, hudState?.friendlyFireEnabled])

  if (error) {
    return (
      <div className="loading-screen">
        <h2>Drop Pod Link Interrupted</h2>
        <p>{error}</p>
        <button type="button" className="deploy-btn" onClick={() => setCatalogAttempt((n) => n + 1)}>
          Retry Drop
        </button>
      </div>
    )
  }

  if (!catalog || !biome || !sector || !hudState || !stateRef.current || !bootReady || !preloadState.ready) {
    const pct =
      preloadState.total > 0 ? Math.min(100, Math.round((preloadState.loaded / preloadState.total) * 100)) : 0
    const statusLabel = !catalog
      ? 'Connecting to orbital manifest...'
      : preloadState.total > 0
        ? `Loading sector sprites (${preloadState.loaded}/${preloadState.total})...`
        : 'Preparing drop pods & scanning sector...'
    return (
      <div className="loading-screen" role="status" aria-live="polite">
        <div className="loading-card">
          <span className="loading-kicker">ORBITAL DROP UPLINK</span>
          <h1>HEROES OF THE FALL</h1>
          <div className="loading-bar-track" aria-hidden="true">
            <div className="loading-bar-fill" style={{ width: `${Math.max(8, pct)}%` }} />
          </div>
          <p className="tnum">{statusLabel}</p>
        </div>
      </div>
    )
  }

  const armedStratagemId: StratagemId | null =
    armedSpecialId ?? (armedSlot !== null ? (hudState.seats[0]?.loadout[armedSlot] ?? null) : null)
  const armedZoneAnchor = armedSpecialId
    ? getSpecialStratagems(hudState, sector).find(
        (sp): sp is Extract<SpecialStratagemSlot, { readonly kind: 'targeted' }> =>
          sp.kind === 'targeted' && sp.stratagemId === armedSpecialId,
      )?.zoneAnchor
    : undefined

  return (
    <main className="game-shell">
      <BattleCanvas
        catalog={catalog}
        biome={biome}
        sector={sector}
        stateRef={stateRef as React.MutableRefObject<HeroesFallState>}
        cameraRef={cameraRef}
        dragPreview={dragPreview}
        armedStratagemId={armedStratagemId}
        armedZoneAnchor={armedZoneAnchor}
        paused={paused || overlayPaused || Boolean(resumePrompt) || squadModalOpen}
        tutorialStep={tutorialStep}
        onTapWorld={handleTapWorld}
        canvasRefOut={canvasRef}
        screenToWorldRef={screenToWorldRef}
      />
      <HudOverlay
        catalog={catalog}
        state={hudState}
        sector={sector}
        cameraRef={cameraRef}
        canvasRef={canvasRef}
        theme={theme}
        chassis={chassis}
        passive={passive}
        paused={paused}
        zoom={zoom}
        armedSlot={armedSlot}
        armedSpecialId={armedSpecialId}
        dragPreview={dragPreview}
        tutorialStep={tutorialStep}
        career={career}
        resumePrompt={resumePrompt?.meta ?? null}
        squadModalOpen={squadModalOpen}
        activeSquadCode={activeSquadCode}
        inviteBanner={inviteBanner}
        onClearInviteBanner={() => setInviteBanner(null)}
        onApplyLoadout={handleApplyLoadoutAndDeploy}
        onTogglePause={() => setPaused((p) => !p)}
        onMenuOpenChange={(open) => {
          setOverlayPaused(open)
          if (open && stateRef.current) saveRunCheckpoint(stateRef.current, chassis, passive, squadCode)
        }}
        onToggleFriendlyFire={handleToggleFriendlyFire}
        onCycleZoom={() => setZoom((z) => (z === 1.5 ? 2 : z === 2 ? 3 : 1.5))}
        onRetrySector={handleRetrySameSector}
        onRestart={handleNextSector}
        onArmSlot={(slot) => {
          setArmedSpecialId(null)
          setArmedSlot(slot)
        }}
        onArmSpecial={(sid) => {
          setArmedSlot(null)
          setArmedSpecialId(sid)
        }}
        onStartCardDrag={handleStartCardDrag}
        onStartSpecialDrag={handleStartSpecialDrag}
        onRearmWing={handleRearmWing}
        onRedeemAction={handleRedeemAction}
        onPeekMinimap={handlePeekMinimap}
        onOpenTutorial={handleReplayTutorial}
        onResetAccount={handleResetAccount}
        onTutorialNext={advanceTutorial}
        onTutorialBack={() =>
          setTutorialStep((s) => {
            if (s === null) return null
            const prev = Math.max(0, s - 1)
            saveTutorialProgress({ seen: false, step: prev })
            return prev
          })
        }
        onTutorialSkip={finishDrillDrop}
        onContinueSavedRun={handleContinueSavedRun}
        onDiscardSavedRun={handleDiscardSavedRun}
        onOpenSquadModal={() => {
          if (stateRef.current) saveRunCheckpoint(stateRef.current, chassis, passive, squadCode)
          setSquadModalOpen(true)
        }}
        onCloseSquadModal={() => setSquadModalOpen(false)}
        onJoinSquadCode={handleJoinSquadCode}
        onShareSquad={handleShareSquad}
        activeTerminal={activeTerminal}
        dialBuffer={dialBuffer}
        onOpenTerminal={openTerminalForSpecial}
        onCloseTerminal={() => setActiveTerminal(null)}
        onCompleteTerminal={(redeemAction) => {
          setActiveTerminal(null)
          pendingInputRef.current = { ...pendingInputRef.current, redeemAction }
          completeTutorialAction(3)
        }}
      />
    </main>
  )
}
