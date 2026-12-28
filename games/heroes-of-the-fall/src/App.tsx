import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { setAudioPaused } from './audio'
import { battleSheetRefs, loadBit8Manifest } from './render/bit8/art'
import { loadHotfCatalog, type HotfCatalog, type PlanetThemeId } from './catalog'
import {
  claimBootcampGraduationBonus,
  claimCampaignMissionReward,
  clearRunCheckpoint,
  computeMissionPayout,
  consumeLaunchInvite,
  DEFAULT_CAREER,
  DEFAULT_PREFS,
  formatSquadCode,
  loadCareerStats,
  loadPlayerPrefs,
  loadRunCheckpoint,
  loadTutorialProgress,
  parseSquadCode,
  purchaseCruiserModule,
  purchaseSkycallUnlock,
  recordMissionOutcome,
  refreshCareerStatsFromServer,
  resetAccountData,
  saveCustomDeckToServer,
  savePlayerPrefs,
  saveRunCheckpoint,
  saveTutorialProgress,
  shareSquadInvite,
  type CareerStats,
  type MissionPayoutBreakdown,
  type SavedCheckpoint,
  type SquadInviteParams,
} from './persist'
import { HotfSquadCoordinator, type MissionLaunchOutcome, type SquadRoomSnapshot } from './squadRoom'
import { diffDropPlan, resolveBridgeMode, type BridgeTab, type DropPlan } from './meta'
import { BattleCanvas, type DragTargetPreview } from './render/BattleCanvas'
import { preloadSpriteBatch } from './spriteCache'
import {
  getCampaignMission,
  type CampaignActiveMissionId,
  type CampaignMissionId,
  type CommsTriggerId,
} from './sim/campaign'
import { resolveMissionQuests } from './sim/quests'
import {
  createHotfSyncplaySession,
  createNetworkedHotfSession,
  hydrateGameState,
  type HotfSessionConfig,
  type HotfSyncplaySession,
} from './sim/runtime'
import { generateSectorMap, WORLD_H, WORLD_W, type GeneratedSector } from './sim/sectorGen'
import type { StageFightOptions } from './dev/stageFight'
import {
  EMPTY_INPUT,
  ENEMY_FRONT_BY_THEME,
  getHeroProximityInfo,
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
  resolveEffectiveDeck,
  SIM_TICK_RATE,
  STRATAGEM_BY_ID,
  type CruiserModuleId,
  type HeroChassisId,
  type PassiveModId,
  type StratagemArrow,
  type StratagemId,
} from './sim/stratagems'
import {
  FTUE_FUNNEL_NAME,
  FTUE_STEPS,
  MISSION_FUNNEL_NAME,
  MISSION_STEPS,
  recordGameEvent,
  resetFunnelTracking,
  trackFtueStep,
  trackMissionStep,
} from './telemetry'
import { HudOverlay, type CommsBanner } from './ui/HudOverlay'
import { clearTerminalProgressCache, type ActiveTerminalSession } from './ui/TerminalOverlay'
import { TUTORIAL_STEP_COUNT } from './ui/TutorialOverlay'

/** A cold room server can need several seconds. */
const ROOM_START_TIMEOUT_MS = 12_000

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
  const [customDeck, setCustomDeck] = useState<readonly StratagemId[] | null>(DEFAULT_PREFS.customDeck)
  const [seed, setSeed] = useState<number>(DEFAULT_PREFS.lastSeed)
  const [campaignMission, setCampaignMission] = useState<CampaignMissionId>(0)
  const campaignMissionRef = useRef<CampaignMissionId>(0)
  campaignMissionRef.current = campaignMission
  const [commsLine, setCommsLine] = useState<CommsBanner | null>(null)
  const commsTimerRef = useRef<number | null>(null)
  const firedCommsRef = useRef<Set<CommsTriggerId>>(new Set())
  const [stuckHint, setStuckHint] = useState<'cast' | 'action' | null>(null)
  const [sessionNonce, setSessionNonce] = useState<number>(0)
  const [squadCode, setSquadCode] = useState<string | null>(null)
  const [lastPayout, setLastPayout] = useState<MissionPayoutBreakdown | null>(null)
  const [preMissionWallet, setPreMissionWallet] = useState<{ readonly marks: number; readonly shards: number } | null>(null)

  const [paused, setPaused] = useState(false)
  const [zoom, setZoom] = useState<number>(2)
  const [armedSlot, setArmedSlot] = useState<number | null>(null)
  const [armedSpecialId, setArmedSpecialId] = useState<StratagemId | null>(null)
  const [dragPreview, setDragPreview] = useState<DragTargetPreview | null>(null)
  const [hudState, setHudState] = useState<HeroesFallState | null>(null)
  const [tutorialStep, setTutorialStep] = useState<number | null>(null)
  const [career, setCareer] = useState<CareerStats>(DEFAULT_CAREER)
  const [resumePrompt, setResumePrompt] = useState<{ readonly meta: SavedCheckpoint; readonly state: HeroesFallState } | null>(null)
  // Orbital Bridge: persistent squad hub. The draft holds staged loadout edits until Launch / Apply & Redeploy.
  const [bridgeOpen, setBridgeOpen] = useState(false)
  const [bridgeTab, setBridgeTab] = useState<BridgeTab>('mission')
  const [bridgeSpotlight, setBridgeSpotlight] = useState<StratagemId | null>(null)
  const [draftDrop, setDraftDrop] = useState<DropPlan | null>(null)
  const [friendlyFirePref, setFriendlyFirePref] = useState<boolean>(DEFAULT_PREFS.friendlyFire)
  const [inviteBanner, setInviteBanner] = useState<string | null>(null)
  const [roomOpening, setRoomOpening] = useState(false)
  const [activeTerminal, setActiveTerminal] = useState<ActiveTerminalSession | null>(null)
  const [dialBuffer, setDialBuffer] = useState<readonly StratagemArrow[]>([])
  const dialTimerRef = useRef<number | null>(null)
  const activeTerminalRef = useRef<ActiveTerminalSession | null>(null)
  activeTerminalRef.current = activeTerminal

  const friendlyFirePrefRef = useRef<boolean>(DEFAULT_PREFS.friendlyFire)
  const startInTutorialRef = useRef<boolean>(false)
  const pendingResumeStateRef = useRef<HeroesFallState | null>(null)
  const recordedOutcomeFrameRef = useRef<number>(-1)
  const settledRunRef = useRef<boolean>(false)
  const settlementRefreshTokenRef = useRef<number>(0)
  const careerMutationGenRef = useRef<number>(0)
  const localKitRef = useRef<{ readonly chassis: HeroChassisId; readonly passive: PassiveModId; readonly deck: readonly StratagemId[] | null }>({
    chassis,
    passive,
    deck: customDeck,
  })
  localKitRef.current = { chassis, passive, deck: customDeck }
  const draftDropRef = useRef<DropPlan | null>(draftDrop)
  draftDropRef.current = draftDrop
  const tutorialStepRef = useRef(tutorialStep)
  tutorialStepRef.current = tutorialStep

  const sessionRef = useRef<HotfSyncplaySession | null>(null)
  const stateRef = useRef<HeroesFallState | null>(null)
  const [localSeatIndex, setLocalSeatIndex] = useState(0)
  const localSeatRef = useRef(0)
  localSeatRef.current = localSeatIndex
  const pendingNetworkLaunchRef = useRef<MissionLaunchOutcome | null>(null)
  const squadCoordRef = useRef<HotfSquadCoordinator | null>(null)
  if (!squadCoordRef.current) squadCoordRef.current = new HotfSquadCoordinator()
  const [squadSnapshot, setSquadSnapshot] = useState<SquadRoomSnapshot>(() => squadCoordRef.current!.getSnapshot())
  const squadInitDoneRef = useRef(false)
  const pendingInputRef = useRef<HeroesFallInput>(EMPTY_INPUT)
  const pendingCastQueueRef = useRef<Array<Pick<HeroesFallInput, 'playCardSlot' | 'playSpecialId' | 'targetX' | 'targetY'>>>([])
  const pendingRedeemQueueRef = useRef<RedeemActionId[]>([])
  const autosaveTimerRef = useRef<number | null>(null)
  const tutorialCastMinRef = useRef<number>(1)
  const activeDragCleanupRef = useRef<(() => void) | null>(null)
  const awaitingRoomRef = useRef(false)
  const pausedRef = useRef(false)
  pausedRef.current = paused || Boolean(resumePrompt) || bridgeOpen || !preloadState.ready

  useEffect(() => {
    setAudioPaused(paused && !sessionRef.current?.isNetworked)
  }, [paused])

  // Auto-dismiss transient system banners after 4.5s so they never camp over HUD/popovers.
  useEffect(() => {
    if (!inviteBanner) return
    const timer = window.setTimeout(() => setInviteBanner(null), 4500)
    return () => window.clearTimeout(timer)
  }, [inviteBanner])

  const triggerComms = useCallback((missionId: CampaignMissionId, trigger: CommsTriggerId) => {
    const def = getCampaignMission(missionId)
    if (!def || firedCommsRef.current.has(trigger)) return
    const line = def.comms.find((c) => c.trigger === trigger)
    if (!line) return
    firedCommsRef.current.add(trigger)
    setCommsLine({ speaker: line.speaker, text: line.text })
    if (commsTimerRef.current !== null) window.clearTimeout(commsTimerRef.current)
    commsTimerRef.current = window.setTimeout(() => {
      commsTimerRef.current = null
      setCommsLine(null)
    }, 5200)
  }, [])

  useEffect(
    () => () => {
      if (commsTimerRef.current !== null) window.clearTimeout(commsTimerRef.current)
    },
    [],
  )
  const bridgeOpenRef = useRef(bridgeOpen)
  bridgeOpenRef.current = bridgeOpen

  /** A queued autosave must not write an old snapshot over a newer save, a cleared save, or the save of a new run. */
  const cancelPendingAutosave = useCallback(() => {
    if (autosaveTimerRef.current === null) return
    window.clearTimeout(autosaveTimerRef.current)
    autosaveTimerRef.current = null
  }, [])
  const discardRunCheckpoint = useCallback(() => {
    cancelPendingAutosave()
    clearRunCheckpoint()
  }, [cancelPendingAutosave])
  const bridgeTabRef = useRef<BridgeTab>(bridgeTab)
  bridgeTabRef.current = bridgeTab

  const cameraRef = useRef({ x: 84, y: 256, zoom, shake: 0, manualUntil: 0 })
  cameraRef.current.zoom = zoom

  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const screenToWorldRef = useRef<(clientX: number, clientY: number) => { x: number; y: number } | null>(() => null)
  const hoverWorldRef = useRef<{ x: number; y: number } | null>(null)
  const wasdHeldRef = useRef({ w: false, a: false, s: false, d: false })
  const joyVecRef = useRef({ x: 0, y: 0 })
  const directMoveTicksRef = useRef(0)
  const heldCastRef = useRef<{ slotIdx: number; stratagemId: StratagemId; code: string } | null>(null)
  const lastSmartTapMsRef = useRef<number>(0)
  const tutorialStepEnteredAtRef = useRef<number>(Date.now())
  const terminalOpenedAtRef = useRef<number>(Date.now())

  // Load RUN Micro-RTS catalog with retry support
  useEffect(() => {
    let live = true
    setError(null)
    Promise.all([loadHotfCatalog(), loadBit8Manifest()])
      .then(([c]) => {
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
      setCustomDeck(prefs.customDeck)

      if (invite) {
        // Arriving via friend invite link: Co-op ALWAYS plays Free Drop!
        campaignMissionRef.current = 0
        setCampaignMission(0)
        setTheme(invite.theme)
        setSeed(invite.seed)
        setSquadCode(invite.squadCode)
        friendlyFirePrefRef.current = invite.friendlyFire
        setFriendlyFirePref(invite.friendlyFire)
        startInTutorialRef.current = false
        setTutorialStep(null)
        saveTutorialProgress({ seen: true, step: TUTORIAL_STEP_COUNT - 1 })
        setBridgeTab('mission')
        setBridgeOpen(true)
        setInviteBanner(`Joined Squad ${invite.squadCode} — Sector #${invite.seed}`)
      } else {
        const isBrandNewRecruit =
          !stats.bootcampRewardClaimed && stats.missionsCompleted === 0 && stats.campaignCleared === 0 && !saved
        if (isBrandNewRecruit) {
          // Brand-new players boot straight into Operation Firstfall OP-01 (disguised tutorial — zero Boot Camp modal!)
          const op1 = getCampaignMission(1)!
          campaignMissionRef.current = 1
          setCampaignMission(1)
          setTheme(op1.sim.theme)
          setSeed(op1.sim.seed)
          friendlyFirePrefRef.current = op1.sim.friendlyFire
          setFriendlyFirePref(op1.sim.friendlyFire)
          startInTutorialRef.current = false
          setTutorialStep(null)
          saveTutorialProgress({ seen: true, step: TUTORIAL_STEP_COUNT - 1 })
          setBridgeOpen(false)
        } else {
          campaignMissionRef.current = 0
          setCampaignMission(0)
          setTheme(prefs.theme)
          setSeed(prefs.lastSeed)
          friendlyFirePrefRef.current = prefs.friendlyFire
          setFriendlyFirePref(prefs.friendlyFire)
          startInTutorialRef.current = false
          setTutorialStep(null)
          if (saved) {
            setResumePrompt(saved)
          } else {
            // Returning commanders start on the Orbital Bridge ready to launch.
            setBridgeTab('mission')
            setBridgeOpen(true)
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
      customDeck,
    })
  }, [bootReady, chassis, passive, theme, seed, customDeck])

  // Sync 4-slot Skycall deck (or null = reset to Hero Default) into server-authoritative `active_deck` slots serially
  useEffect(() => {
    if (!bootReady) return
    if (customDeck !== null && customDeck.length !== 4) return
    void saveCustomDeckToServer(customDeck)
  }, [bootReady, customDeck])

  // Subscribe to Unified Syncplay Squad Coordinator (orbital_bridge <-> sector_mission continuity)
  useEffect(() => {
    const coord = squadCoordRef.current!
    const unsub = coord.subscribe(setSquadSnapshot)
    coord.onRemotePlan((remotePlan, remoteFf) => {
      friendlyFirePrefRef.current = remoteFf
      setFriendlyFirePref(remoteFf)
      setDraftDrop((prev) => ({
        theme: remotePlan.theme,
        seed: remotePlan.seed,
        chassis: prev?.chassis ?? localKitRef.current.chassis,
        passive: prev?.passive ?? localKitRef.current.passive,
        deck: prev?.deck ?? localKitRef.current.deck,
      }))
      setInviteBanner(`Host staged Sector #${remotePlan.seed}`)
    })
    coord.onRemoteMissionLaunch((outcome, remoteFf) => {
      const p = outcome.stampedPlan
      pendingNetworkLaunchRef.current = outcome.usedLiveRoom ? outcome : null
      discardRunCheckpoint()
      setResumePrompt(null)
      friendlyFirePrefRef.current = remoteFf
      setFriendlyFirePref(remoteFf)
      // Commit this player's staged Hero/Passive/Deck before clearing draftDrop so subsequent redeploys preserve their kit!
      const stagedLocal = draftDropRef.current
      if (stagedLocal) {
        setChassis(stagedLocal.chassis)
        setPassive(stagedLocal.passive)
        setCustomDeck(stagedLocal.deck)
      }
      setTheme(p.theme)
      setSeed(p.seed)
      setDraftDrop(null)
      setBridgeOpen(false)
      startInTutorialRef.current = false
      setTutorialStep(null)
      setPaused(false)
      setSessionNonce((n) => n + 1)
    })
    return () => {
      unsub()
      coord.dispose()
    }
  }, [])

  // Boot the persistent `orbital_bridge` room once prefs & career are hydrated
  useEffect(() => {
    if (!bootReady || squadInitDoneRef.current) return
    squadInitDoneRef.current = true
    const coord = squadCoordRef.current!
    const initialPlan: DropPlan = { theme, chassis, passive, deck: customDeck, seed }
    void coord.init(initialPlan, careerRef.current, friendlyFirePrefRef.current).then(() => {
      if (squadCode && /^[A-Z0-9]{6}$/.test(squadCode)) {
        void coord.joinLiveRoomCode(squadCode)
      }
    })
  }, [bootReady, theme, chassis, passive, customDeck, seed, squadCode])

  // Keep local kit & host drop plan synced into the live Bridge room
  useEffect(() => {
    if (!bootReady || !squadInitDoneRef.current) return
    const plan: DropPlan = draftDrop ?? { theme, chassis, passive, deck: customDeck, seed }
    squadCoordRef.current?.syncLocalState(plan, career, friendlyFirePref)
  }, [bootReady, draftDrop, theme, chassis, passive, customDeck, seed, career, friendlyFirePref])

  const TUTORIAL_STEP_NAMES = ['move', 'strike', 'support_or_rearm', 'terminal_refinery', 'graduate'] as const

  const finishDrillDrop = useCallback((skipped = false) => {
    const curStep = tutorialStepRef.current
    if (skipped && curStep !== null && curStep < TUTORIAL_STEP_COUNT - 1) {
      recordGameEvent('tutorial_step_skipped', {
        from_step_index: curStep,
        from_step_name: TUTORIAL_STEP_NAMES[curStep] ?? `step_${curStep}`,
        dwell_ms: Math.max(0, Date.now() - tutorialStepEnteredAtRef.current),
      })
    }
    trackFtueStep(FTUE_STEPS.LIVE_SECTOR_DEPLOYED, { skipped })
    saveTutorialProgress({ seen: true, step: TUTORIAL_STEP_COUNT - 1 })
    // Preserve any Hero/Deck customization staged during Boot Camp Graduation (e.g. unlocking & equipping Recon Flare!)
    const staged = draftDropRef.current
    if (staged) {
      setChassis(staged.chassis)
      setPassive(staged.passive)
      setCustomDeck(staged.deck)
      setTheme(staged.theme)
      setSeed(staged.seed)
      savePlayerPrefs({
        chassis: staged.chassis,
        passive: staged.passive,
        theme: staged.theme,
        friendlyFire: friendlyFirePrefRef.current,
        lastSeed: staged.seed,
        customDeck: staged.deck,
      })
    }
    setTutorialStep(null)
    startInTutorialRef.current = false
    setPaused(false)
    setActiveTerminal(null)
    setBridgeOpen(false)
    setDraftDrop(null)
    discardRunCheckpoint()
    setInviteBanner('Boot Camp complete — deployed to live sector!')
    setSessionNonce((n) => n + 1)
  }, [])

  const advanceTutorial = useCallback((extra?: Record<string, string | number | boolean>) => {
    setTutorialStep((s) => {
      if (s === null) return null
      const dwellMs = Math.max(0, Date.now() - tutorialStepEnteredAtRef.current)
      if (s === 0) trackFtueStep(FTUE_STEPS.STEP1_MOVED, { dwell_ms: dwellMs, ...extra })
      else if (s === 1) trackFtueStep(FTUE_STEPS.STEP2_STRIKE_CAST, { dwell_ms: dwellMs, ...extra })
      else if (s === 2) trackFtueStep(FTUE_STEPS.STEP3_SUPPORT_OR_REARM, { dwell_ms: dwellMs, ...extra })
      else if (s === 3) trackFtueStep(FTUE_STEPS.STEP4_TERMINAL_SOLVED, { dwell_ms: dwellMs, ...extra })

      if (s + 1 >= TUTORIAL_STEP_COUNT) {
        trackFtueStep(FTUE_STEPS.LIVE_SECTOR_DEPLOYED, { skipped: false })
        saveTutorialProgress({ seen: true, step: TUTORIAL_STEP_COUNT - 1 })
        startInTutorialRef.current = false
        pendingInputRef.current = { ...pendingInputRef.current, endTutorialMode: true }
        return null
      }
      const next = s + 1
      if (next === TUTORIAL_STEP_COUNT - 1) {
        trackFtueStep(FTUE_STEPS.TUTORIAL_GRADUATED)
        void claimBootcampGraduationBonus().then(({ career: nextCareer, granted }) => {
          setCareer(nextCareer)
          if (granted > 0) {
            setInviteBanner(`Boot Camp cleared! +${granted} Bounty Marks awarded for the Skycall Armory!`)
          }
        })
      }
      saveTutorialProgress({ seen: false, step: next })
      return next
    })
  }, [])

  const completeTutorialAction = useCallback(
    (step: number, extra?: Record<string, string | number | boolean>) => {
      if (tutorialStepRef.current === step) advanceTutorial(extra)
    },
    [advanceTutorial],
  )

  // Funnel Telemetry: track boot ready, tutorial step entry + 15s stall watchdog!
  useEffect(() => {
    if (!bootReady || !preloadState.ready) return
    trackFtueStep(FTUE_STEPS.BOOT_LOADED, { theme, chassis })
  }, [bootReady, preloadState.ready, theme, chassis])

  useEffect(() => {
    if (tutorialStep === null || !bootReady || !preloadState.ready) return
    // If a recruit already overclocked the Refinery during earlier steps, don't soft-lock step 4.
    if (tutorialStep === 3 && stateRef.current?.refineryOverclocked) {
      advanceTutorial({ early_refinery_solved: true })
      return
    }
    tutorialStepEnteredAtRef.current = Date.now()
    const stepName = TUTORIAL_STEP_NAMES[tutorialStep] ?? `step_${tutorialStep}`
    if (tutorialStep === 0) {
      trackFtueStep(FTUE_STEPS.TUTORIAL_STARTED)
    }
    recordGameEvent('tutorial_step_entered', { step_index: tutorialStep, step_name: stepName })
    if (tutorialStep >= TUTORIAL_STEP_COUNT - 1) return
    const stallTimer = window.setTimeout(() => {
      if (tutorialStepRef.current === tutorialStep) {
        recordGameEvent('tutorial_step_dwell_stall', {
          step_index: tutorialStep,
          step_name: stepName,
          dwell_ms: 15000,
        })
      }
    }, 15000)
    return () => window.clearTimeout(stallTimer)
  }, [tutorialStep, bootReady, preloadState.ready, advanceTutorial])

  const sector = useMemo(
    () => (catalog && bootReady ? generateSectorMap(theme, seed, catalog.objects) : null),
    [catalog, bootReady, theme, seed],
  )

  // Preload every biome tile, building, unit, VFX, and UI sprite BEFORE revealing the battlefield or starting sim ticks!
  useEffect(() => {
    if (!catalog || !sector) return
    let live = true
    const allRefs = battleSheetRefs(theme)
    setPreloadState({ loaded: 0, total: allRefs.length, ready: false })
    void preloadSpriteBatch(allRefs, (loaded, total) => {
      if (live) setPreloadState({ loaded, total, ready: loaded >= total && total > 0 })
    }).then(() => {
      if (live) setPreloadState({ loaded: allRefs.length, total: allRefs.length, ready: true })
    })
    return () => {
      live = false
    }
  }, [catalog, theme, sector])

  const careerRef = useRef<CareerStats>(career)
  careerRef.current = career

  // Initialize deterministic SyncPlay session (local OR networked multi-human rollback!) whenever sector/loadout/nonce changes
  useEffect(() => {
    if (!sector) return
    let live = true
    sessionRef.current?.dispose()
    activeDragCleanupRef.current?.()
    activeDragCleanupRef.current = null
    pendingInputRef.current = EMPTY_INPUT
    pendingCastQueueRef.current = []
    pendingRedeemQueueRef.current = []
    cancelPendingAutosave()
    recordedOutcomeFrameRef.current = -1
    settledRunRef.current = false
    setLastPayout(null)
    setPreMissionWallet(null)
    const hydrated = pendingResumeStateRef.current
    pendingResumeStateRef.current = null
    const netLaunch = pendingNetworkLaunchRef.current
    pendingNetworkLaunchRef.current = null
    const inTut = hydrated || netLaunch?.usedLiveRoom ? false : startInTutorialRef.current
    const activeCampaignId: CampaignMissionId = hydrated
      ? hydrated.campaignMission
      : netLaunch?.usedLiveRoom
        ? 0
        : campaignMissionRef.current
    const effectiveDeck = resolveEffectiveDeck(chassis, careerRef.current.unlockedSkycalls, customDeck, inTut)
    const seatConfigs = netLaunch?.usedLiveRoom ? netLaunch.sessionConfig.seats : undefined

    firedCommsRef.current = new Set()
    setCommsLine(null)
    setStuckHint(null)

    const localPreviewSess = createHotfSyncplaySession(
      sector,
      seatConfigs?.[0]?.chassis ?? chassis,
      3,
      seatConfigs?.[0]?.passive ?? passive,
      netLaunch?.usedLiveRoom ? netLaunch.sessionConfig.friendlyFireEnabled : friendlyFirePrefRef.current,
      inTut,
      hydrated ?? undefined,
      seatConfigs?.[0]?.deck ?? effectiveDeck,
      seatConfigs?.[0]?.cruiserModules ?? careerRef.current.cruiserModules,
      seatConfigs,
      activeCampaignId,
    )
    if (activeCampaignId > 0) {
      triggerComms(activeCampaignId, 'start')
    }
    sessionRef.current = localPreviewSess
    setLocalSeatIndex(0)
    localSeatRef.current = 0
    const init = localPreviewSess.getState()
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
    wasdHeldRef.current = { w: false, a: false, s: false, d: false }
    joyVecRef.current = { x: 0, y: 0 }
    heldCastRef.current = null
    directMoveTicksRef.current = 0

    let gaveUp = false
    const openRoomSession = async (): Promise<{ session: HotfSyncplaySession; banner: string } | null> => {
      if (netLaunch?.usedLiveRoom && netLaunch.missionTransport) {
        const { missionTransport, sessionConfig, missionCode } = netLaunch
        const session = await createNetworkedHotfSession(missionTransport, sector, sessionConfig, missionTransport.playerId)
        return { session, banner: `SyncPlay Co-Op live · Seat P${session.localSeatIndex + 1} · Room ${missionCode ?? ''}`.trim() }
      }
      if (activeCampaignId === 0 || hydrated) return null
      // The server settles only what a mission room confirms, so a solo campaign mission also needs a room.
      const sessionConfig: HotfSessionConfig = {
        seed: sector.seed,
        theme: sector.theme,
        friendlyFireEnabled: friendlyFirePrefRef.current,
        campaignMission: activeCampaignId,
        seats: [{ isHuman: true, chassis, passive, deck: effectiveDeck, cruiserModules: careerRef.current.cruiserModules }],
      }
      setRoomOpening(true)
      const transport = await squadCoordRef.current!.openCampaignRoom(sessionConfig, () => live && !gaveUp)
      if (!transport) return null
      const session = await createNetworkedHotfSession(transport, sector, sessionConfig, transport.playerId)
      return { session, banner: `${getCampaignMission(activeCampaignId)!.code} live` }
    }

    // The local preview stands still until the room starts. Otherwise the player loses the first seconds of play.
    awaitingRoomRef.current = true
    setRoomOpening(false)
    let roomTimer = 0
    const timeout = new Promise<never>((_, reject) => {
      roomTimer = window.setTimeout(() => reject(new Error(`No room after ${ROOM_START_TIMEOUT_MS} ms`)), ROOM_START_TIMEOUT_MS)
    })
    const opening = openRoomSession().then((opened) => {
      if (opened && (!live || gaveUp)) {
        opened.session.dispose()
        return null
      }
      return opened
    })
    void Promise.race([opening, timeout])
      .then((opened) => {
        if (!live || !opened) return
        const { session: netSess, banner } = opened
        sessionRef.current?.dispose()
        sessionRef.current = netSess
        // The local preview can be paused when the live match replaces it. A live match has no pause.
        setPaused(false)
        localSeatRef.current = netSess.localSeatIndex
        setLocalSeatIndex(netSess.localSeatIndex)
        const st = netSess.getState()
        stateRef.current = st
        setHudState(st)
        const myHero = st.units.find((u) => u.id === st.seats[netSess.localSeatIndex]?.heroUnitId)
        if (myHero) {
          cameraRef.current.x = myHero.xFx >> 8
          cameraRef.current.y = myHero.yFx >> 8
        }
        setInviteBanner(banner)
      })
      .catch((err: unknown) => {
        gaveUp = true
        if (!live) return
        console.error('[HOTF] The mission room did not start. The mission runs on this device only.', err)
        void squadCoordRef.current?.returnToBridgeWithSquad()
        setInviteBanner('Mission room failed. This run is local, and its payout is not saved.')
      })
      .finally(() => {
        window.clearTimeout(roomTimer)
        if (!live) return
        awaitingRoomRef.current = false
        setRoomOpening(false)
      })

    if (!init.tutorialMode) {
      resetFunnelTracking(MISSION_FUNNEL_NAME)
      trackMissionStep(MISSION_STEPS.MISSION_STARTED, {
        theme: sector.theme,
        enemy_front: ENEMY_FRONT_BY_THEME[sector.theme].id,
        chassis,
        seed: sector.seed,
      })
    }

    return () => {
      live = false
    }
  }, [sector, chassis, passive, customDeck, sessionNonce])

  // Auto-disarm any armed Special Stratagem if it disappears or becomes unavailable
  useEffect(() => {
    if (armedSpecialId === null || !hudState || !sector) return
    const stillReady = getSpecialStratagems(hudState, sector, localSeatIndex).some(
      (sp) => sp.kind === 'targeted' && sp.stratagemId === armedSpecialId && sp.ready,
    )
    if (!stillReady) setArmedSpecialId(null)
  }, [armedSpecialId, hudState, sector, localSeatIndex])

  // Auto-exit active POI terminal if mission ends, Hero dies, or Hero leaves the POI proximity zone
  useEffect(() => {
    if (!activeTerminal || !hudState || !sector) return
    if (hudState.phase === 'victory' || hudState.phase === 'defeat') {
      setActiveTerminal(null)
      return
    }
    const stillValid = getSpecialStratagems(hudState, sector, localSeatIndex).some(
      (sp) =>
        sp.kind === 'instant' &&
        sp.action.type === 'redeem' &&
        sp.action.redeemAction === activeTerminal.redeemAction &&
        sp.ready,
    )
    if (!stillValid) setActiveTerminal(null)
  }, [activeTerminal, hudState, sector, localSeatIndex])

  const openTerminalForSpecial = useCallback(
    (sp: Extract<SpecialStratagemSlot, { readonly kind: 'instant' }>) => {
      if (!sp.terminalGame || sp.action.type !== 'redeem') return
      if (pausedRef.current) return
      const curPhase = stateRef.current?.phase
      if (curPhase === 'victory' || curPhase === 'defeat') return
      wasdHeldRef.current = { w: false, a: false, s: false, d: false }
      joyVecRef.current = { x: 0, y: 0 }
      heldCastRef.current = null
      setArmedSlot(null)
      setArmedSpecialId(null)
      setDragPreview(null)
      setDialBuffer([])
      terminalOpenedAtRef.current = Date.now()
      if (tutorialStepRef.current === 3) {
        trackFtueStep(FTUE_STEPS.STEP4_TERMINAL_OPENED, { terminal_game: sp.terminalGame })
      }
      recordGameEvent('terminal_opened', {
        terminal_id: sp.id,
        terminal_game: sp.terminalGame,
        in_tutorial: tutorialStepRef.current !== null,
      })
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

  // Auto-pause & write checkpoint when the browser tab backgrounds (solo sessions only — never save networked co-op!).
  useEffect(() => {
    const onVis = () => {
      // A live co-op match continues in the background, and nobody can clear a pause there. Do not set one.
      if (document.hidden && !sessionRef.current?.isNetworked) {
        setPaused(true)
        if (stateRef.current) {
          cancelPendingAutosave()
          saveRunCheckpoint(stateRef.current, chassis, passive, squadCode)
        }
      }
    }
    document.addEventListener('visibilitychange', onVis)
    return () => {
      document.removeEventListener('visibilitychange', onVis)
      activeDragCleanupRef.current?.()
      activeDragCleanupRef.current = null
    }
  }, [chassis, passive, squadCode])

  // Fixed 30 Hz SyncPlay simulation tick loop via smooth rAF accumulator (zero setInterval beat jitter!)
  useEffect(() => {
    const STEP_MS = 1000 / SIM_TICK_RATE
    let raf = 0
    let last = performance.now()
    let accum = 0
    let lastHudPhase: HeroesFallState['phase'] | null = null

    const loop = (now: number) => {
      const dt = Math.min(100, Math.max(0, now - last))
      last = now

      const sess = sessionRef.current
      if (!sess) {
        accum = 0
        raf = requestAnimationFrame(loop)
        return
      }

      // Networked co-op sessions never pause locally when opening the Bridge mid-drop so peers stay synced!
      if (!sess.isNetworked && (pausedRef.current || awaitingRoomRef.current)) {
        accum = 0
        raf = requestAnimationFrame(loop)
        return
      }

      const buildInput = (): HeroesFallInput => {
        let inp = pendingInputRef.current
        pendingInputRef.current = EMPTY_INPUT
        if (inp.playCardSlot === 0 && !inp.playSpecialId && pendingCastQueueRef.current.length > 0) {
          const queuedCast = pendingCastQueueRef.current.shift()!
          inp = { ...inp, ...queuedCast }
        }
        if (!inp.redeemAction && pendingRedeemQueueRef.current.length > 0) {
          inp = { ...inp, redeemAction: pendingRedeemQueueRef.current.shift()! }
        }
        const joy = joyVecRef.current
        const keys = wasdHeldRef.current
        const wasdX = (keys.d ? 127 : 0) - (keys.a ? 127 : 0)
        const wasdY = (keys.s ? 127 : 0) - (keys.w ? 127 : 0)
        const activeJoy = joy.x !== 0 || joy.y !== 0
        const moveDirX = activeJoy ? joy.x : wasdX
        const moveDirY = activeJoy ? joy.y : wasdY
        if ((moveDirX !== 0 || moveDirY !== 0) && !activeTerminalRef.current && !bridgeOpenRef.current) {
          inp = { ...inp, moveDirX, moveDirY }
          directMoveTicksRef.current++
          if (tutorialStepRef.current === 0 && directMoveTicksRef.current >= 4) {
            completeTutorialAction(0, { control_method: activeJoy ? 'joystick' : 'wasd' })
          }
        }
        return inp
      }

      const handlePostStep = (next: HeroesFallState) => {
        const mySeatIdx = localSeatRef.current
        const sLocal = next.seats[mySeatIdx] ?? next.seats[0]
        // Advance Boot Camp Skycall drills only once the simulation actually accepts & records a fresh cast!
        if (next.tutorialMode && sLocal) {
          const dropped = sLocal.stratagemsDropped
          if (tutorialStepRef.current === 1 && dropped >= tutorialCastMinRef.current) {
            tutorialCastMinRef.current = dropped + 1
            completeTutorialAction(1, { confirmed_casts: dropped })
          } else if (tutorialStepRef.current === 2 && dropped >= tutorialCastMinRef.current) {
            tutorialCastMinRef.current = dropped + 1
            completeTutorialAction(2, { confirmed_casts: dropped })
          }
        }
        // Funnel Telemetry: Boot Camp Refinery arrival + Live Mission milestones!
        if (sector && tutorialStepRef.current === 3 && next.frame % 6 === 0) {
          if (getHeroProximityInfo(next, sector, mySeatIdx).nearRefinery) {
            trackFtueStep(FTUE_STEPS.STEP4_REACHED_REFINERY, {
              dwell_ms: Math.max(0, Date.now() - tutorialStepEnteredAtRef.current),
            })
          }
        }
        if (!next.tutorialMode && next.frame % 15 === 0) {
          if (next.phase === 'extracting') trackMissionStep(MISSION_STEPS.EXTRACTION_UNLOCKED)
          if (next.extractionArmed) trackMissionStep(MISSION_STEPS.EXTRACTION_CALIBRATED)
          if (
            next.bossesSlain > 0 ||
            next.units.some((u) => u.isColossal && (u.bossArmorBroken || u.hp < u.maxHp))
          ) {
            trackMissionStep(MISSION_STEPS.FIRST_BOSS_ENGAGED)
          }
        }

        if (!sess.isNetworked && next.frame % 300 === 0 && (next.phase === 'active' || next.phase === 'extracting')) {
          const snapToSave = next
          const chassisSnap = chassis
          const passiveSnap = passive
          const squadCodeSnap = squadCode
          cancelPendingAutosave()
          autosaveTimerRef.current = window.setTimeout(() => {
            autosaveTimerRef.current = null
            const cur = stateRef.current
            if (cur && cur.seed === snapToSave.seed && (cur.phase === 'active' || cur.phase === 'extracting')) {
              saveRunCheckpoint(snapToSave, chassisSnap, passiveSnap, squadCodeSnap)
            }
          }, 0)
        }
        const outcomeTick = next.outcomeFrame ?? next.frame
        const anchor = sess.getConfirmedSettlementAnchor(outcomeTick)
        // Frame N is produced by 0-indexed tick (N - 1), so cadence tick T === outcomeFrame - 1 already includes outcomeFrame!
        const outcomeConfirmed =
          !sess.isNetworked || (anchor !== null && anchor.confirmedTick >= Math.max(0, outcomeTick - 1))
        if ((next.phase === 'victory' || next.phase === 'defeat') && outcomeConfirmed && !settledRunRef.current) {
          settledRunRef.current = true
          recordedOutcomeFrameRef.current = outcomeTick
          setPreMissionWallet({ marks: careerRef.current.marks, shards: careerRef.current.shards })
          discardRunCheckpoint()
          const nextSeedForDraft = next.phase === 'victory' ? Math.min(999999, next.seed + 1) : next.seed
          setDraftDrop((d) => (d ? { ...d, seed: nextSeedForDraft } : d))
          const elapsedSec = Math.floor(outcomeTick / SIM_TICK_RATE)
          const s0 = next.seats[mySeatIdx] ?? next.seats[0]
          if (next.phase === 'victory') {
            trackMissionStep(MISSION_STEPS.MISSION_COMPLETED, { duration_sec: elapsedSec })
          }
          recordGameEvent('mission_outcome', {
            outcome: next.phase,
            duration_sec: elapsedSec,
            kills: next.totalEldritchSlain,
            bosses_slain: next.bossesSlain,
            stratagems_dropped: s0?.stratagemsDropped ?? 0,
            friendly_fire_hits: s0?.friendlyFireHits ?? 0,
            theme: next.theme,
            enemy_front: ENEMY_FRONT_BY_THEME[next.theme].id,
          })
          const questsNow = sector ? resolveMissionQuests(next, sector) : null
          const primaryComplete = questsNow?.primaryCompleteForExtraction ?? next.phase === 'victory'
          const secondariesCompleted = questsNow?.secondariesCompleted ?? 0
          const payoutPreview = computeMissionPayout({
            victory: next.phase === 'victory',
            primaryComplete,
            secondariesCompleted,
            bossesSlain: next.bossesSlain,
            elapsedSec,
          })
          setLastPayout(payoutPreview)
          const reportedToRoom =
            squadCoordRef.current?.reportMissionSettlement({
              runId: `${next.theme}_${next.seed}_${outcomeTick}`,
              confirmedTick: anchor?.confirmedTick ?? outcomeTick,
              stateChecksum: anchor?.stateChecksum ?? (next.runningChecksum >>> 0).toString(16).padStart(8, '0'),
              sessionDigest: anchor?.sessionDigest ?? sess.sessionDigest,
              payout: payoutPreview,
              victory: next.phase === 'victory',
              kills: next.totalEldritchSlain,
            }) ?? false
          void recordMissionOutcome(next.phase === 'victory', next.seed, elapsedSec, next.totalEldritchSlain, {
            primaryComplete,
            secondariesCompleted,
            bossesSlain: next.bossesSlain,
            settledByServerRoom: reportedToRoom,
          }).then(async ({ career: updated, payout, settlementPending }) => {
            let finalCareer = updated
            let finalPayout = payout
            if (next.phase === 'victory' && next.campaignMission >= 1 && next.campaignMission <= 5) {
              const campRes = await claimCampaignMissionReward(next.campaignMission as CampaignActiveMissionId)
              finalCareer = campRes.career
              if (campRes.marksGranted > 0 || campRes.shardsGranted > 0) {
                const campDef = getCampaignMission(next.campaignMission)
                finalPayout = {
                  ...payout,
                  marksEarned: payout.marksEarned + campRes.marksGranted,
                  shardsEarned: payout.shardsEarned + campRes.shardsGranted,
                  lines: [
                    ...payout.lines,
                    {
                      label: `${campDef?.code ?? 'Campaign'} First Clear`,
                      marks: campRes.marksGranted,
                      shards: campRes.shardsGranted,
                    },
                  ],
                }
              }
            }
            setCareer(finalCareer)
            setLastPayout(finalPayout)
            recordGameEvent('mission_payout', {
              victory: finalPayout.victory,
              marks_earned: finalPayout.marksEarned,
              shards_earned: finalPayout.shardsEarned,
              secondaries: secondariesCompleted,
              bosses_slain: next.bossesSlain,
              campaign_mission: next.campaignMission,
              server_settled: reportedToRoom,
            })
            // Co-op unanimous quorum allows up to 15s for slower teammates to submit settlement.
            // Keep refreshing career in the background across the full quorum window so the wallet never stays stale!
            if (settlementPending) {
              const token = ++settlementRefreshTokenRef.current
              // The first-clear grant is already in this career. Only the mission payout must still arrive.
              const baseline = finalCareer
              void (async () => {
                for (let i = 0; i < 7; i++) {
                  await new Promise((r) => setTimeout(r, 2500))
                  if (settlementRefreshTokenRef.current !== token) return
                  const genBefore = careerMutationGenRef.current
                  const fresh = await refreshCareerStatsFromServer()
                  if (settlementRefreshTokenRef.current !== token || careerMutationGenRef.current !== genBefore) return
                  const progressed =
                    fresh.marks !== baseline.marks ||
                    fresh.shards !== baseline.shards ||
                    fresh.totalKills !== baseline.totalKills ||
                    fresh.missionsCompleted !== baseline.missionsCompleted
                  if (progressed) {
                    setCareer(fresh)
                    return
                  }
                }
              })()
            }
          })
        }
      }

      let latest: HeroesFallState | null = null
      let hadUiCriticalEvent = false
      const isUiCritical = (ev: HeroesFallState['events'][number]): boolean =>
        ev.kind === 'stratagem-cast' || ev.kind === 'monolith-down' || ev.kind === 'pod-land'
      if (sess.isNetworked) {
        accum = 0
        const next = sess.stepWithLocalInput(buildInput(), now)
        stateRef.current = next
        latest = next
        if (next.events.some(isUiCritical)) hadUiCriticalEvent = true
        handlePostStep(next)
      } else {
        accum += dt
        let stepped = 0
        const mergedEvents: HeroesFallState['events'][number][] = []
        while (accum >= STEP_MS && stepped < 3) {
          accum -= STEP_MS
          stepped++
          const next = sess.stepWithLocalInput(buildInput(), now)
          if (next.events.length > 0) {
            if (next.events.some(isUiCritical)) hadUiCriticalEvent = true
            mergedEvents.push(...next.events)
          }
          latest = next
          handlePostStep(next)
        }
        if (latest) {
          stateRef.current =
            stepped > 1 && mergedEvents.length > latest.events.length ? { ...latest, events: mergedEvents } : latest
        }
      }
      // Keep React HUD updates cleanly paced at 10 Hz (and immediate on phase changes or UI-critical events),
      // avoiding 30 Hz React reconciliation storms during heavy explosions or the 35s Extraction phase!
      if (latest) {
        const phaseChanged = latest.phase !== lastHudPhase
        const ended = latest.phase === 'victory' || latest.phase === 'defeat'
        if (phaseChanged || hadUiCriticalEvent || latest.frame % 3 === 0 || (ended && latest.frame % 6 === 0)) {
          lastHudPhase = latest.phase
          setHudState(latest)
        }
      }
      raf = requestAnimationFrame(loop)
    }

    raf = requestAnimationFrame(loop)
    return () => cancelAnimationFrame(raf)
  }, [chassis, passive, squadCode, sector, completeTutorialAction])

  const checkTargetExplored = useCallback(
    (stratagemId: StratagemId, wx: number, wy: number): boolean => {
      const st = stateRef.current
      if (!st || !sector) return true
      const throwInfo = resolveHeroThrowInfo(st, localSeatRef.current, sector, stratagemId)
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

  /** Smart-cast target resolver for mobile quick-tap & keyboard fallback (locks onto nearest Boss/enemy in explored throw range!). */
  const resolveSmartCastTarget = useCallback(
    (stratagemId: StratagemId): { x: number; y: number } => {
      const st = stateRef.current
      if (!st || !sector) return { x: 160, y: 256 }
      const mySeatIdx = localSeatRef.current
      const throwInfo = resolveHeroThrowInfo(st, mySeatIdx, sector, stratagemId)
      const ox = throwInfo.originX
      const oy = throwInfo.originY
      const maxR = throwInfo.rangePx

      if (stratagemId === 'nano-repair') {
        return { x: ox, y: oy }
      }

      const def = STRATAGEM_BY_ID[stratagemId]
      const wantsEnemy =
        def.category === 'orbital' || stratagemId === 'recon-flare' || stratagemId === 'tesla-spire'

      if (wantsEnemy) {
        let bestPt: { x: number; y: number } | null = null
        let bestScore = -Infinity
        for (const u of st.units) {
          if (u.team !== 'eldritch' || u.hp <= 0) continue
          const ux = u.xFx >> 8
          const uy = u.yFx >> 8
          const d = Math.hypot(ux - ox, uy - oy)
          if (d > maxR || !isWorldPxExplored(st, ux, uy)) continue
          const score = (u.isColossal ? 5000 : u.hp) - d * 2
          if (score > bestScore) {
            bestScore = score
            bestPt = { x: ux, y: uy }
          }
        }
        if (bestPt) return bestPt
      }

      // Default explored spot 26px ahead of Hero (in facing direction)
      const mySeat = st.seats[mySeatIdx] ?? st.seats[0]
      const hero = st.units.find((u) => u.id === mySeat?.heroUnitId && u.hp > 0)
      const dir = hero?.hullDir ?? 2
      const dxTab = [0, 1, 1, 1, 0, -1, -1, -1]
      const dyTab = [-1, -1, 0, 1, 1, 1, 0, -1]
      const candX = Math.max(16, Math.min(WORLD_W - 16, ox + (dxTab[dir] ?? 1) * 26))
      const candY = Math.max(16, Math.min(WORLD_H - 16, oy + (dyTab[dir] ?? 0) * 26))
      return isWorldPxExplored(st, candX, candY) ? { x: candX, y: candY } : { x: ox, y: oy }
    },
    [sector],
  )

  const issueCardPlay = useCallback(
    (slotIdx: number, wx: number, wy: number, castMethod: 'quick-cast' | 'drag' | 'smart-tap' | 'click-click' | 'dial' = 'click-click') => {
      const mySeat = stateRef.current?.seats[localSeatRef.current] ?? stateRef.current?.seats[0]
      const sid = mySeat?.loadout[slotIdx]
      if (sid && !checkTargetExplored(sid, wx, wy)) {
        setDragPreview(null)
        recordGameEvent('stratagem_blocked_fog', {
          stratagem_id: sid,
          cast_method: castMethod,
          in_tutorial: tutorialStepRef.current !== null,
        })
        setInviteBanner('Unexplored space — scout the area before dropping Skycalls!')
        return
      }
      // Queue casts FIFO (1 per sim tick) so rapid consecutive casts never collapse into a single input!
      if (pendingCastQueueRef.current.length < 4) {
        pendingCastQueueRef.current.push({
          playCardSlot: (slotIdx + 1) as 1 | 2 | 3 | 4 | 5,
          playSpecialId: '',
          targetX: Math.round(wx),
          targetY: Math.round(wy),
        })
      }
      setArmedSlot(null)
      setArmedSpecialId(null)
      setDragPreview(null)
      if (stateRef.current && !stateRef.current.tutorialMode) {
        trackMissionStep(MISSION_STEPS.FIRST_STRATAGEM_CAST, { stratagem_id: sid ?? '', cast_method: castMethod })
      }
    },
    [checkTargetExplored],
  )

  const issueSpecialPlay = useCallback(
    (stratagemId: StratagemId, wx: number, wy: number, castMethod: 'quick-cast' | 'drag' | 'smart-tap' | 'click-click' = 'click-click') => {
      if (!checkTargetExplored(stratagemId, wx, wy)) {
        setDragPreview(null)
        recordGameEvent('stratagem_blocked_fog', {
          stratagem_id: stratagemId,
          cast_method: castMethod,
          in_tutorial: tutorialStepRef.current !== null,
        })
        setInviteBanner('Unexplored space — scout the area before dropping Skycalls!')
        return
      }
      if (pendingCastQueueRef.current.length < 4) {
        pendingCastQueueRef.current.push({
          playCardSlot: 0,
          playSpecialId: stratagemId,
          targetX: Math.round(wx),
          targetY: Math.round(wy),
        })
      }
      setArmedSlot(null)
      setArmedSpecialId(null)
      setDragPreview(null)
      if (stateRef.current && !stateRef.current.tutorialMode) {
        trackMissionStep(MISSION_STEPS.FIRST_STRATAGEM_CAST, { stratagem_id: stratagemId, cast_method: castMethod })
      }
    },
    [checkTargetExplored],
  )

  // Casual MOBA Desktop Controls:
  //  - WASD: Direct continuous Hero movement & Boss-hazard dodging
  //  - Q/E/R/F (or 1-4): Hold-to-Preview, Release-to-Quick-Cast at live cursor!
  //  - Space: Contextual Quick-Interact with ready POI Terminal / Recenter Camera on Hero
  //  - Arrow Keys: Optional Helldivers Stratagem Dialer (never fights WASD!)
  //  - P: Pause toggle | Esc / Right-Click: Cancel held or armed Stratagem
  useEffect(() => {
    const isSlotReady = (slotIdx: number): StratagemId | null => {
      const seat0 = stateRef.current?.seats[localSeatRef.current] ?? stateRef.current?.seats[0]
      if (!seat0) return null
      const sid = seat0.loadout[slotIdx]
      if (!sid) return null
      const def = STRATAGEM_BY_ID[sid]
      const cd = seat0.cardCooldowns[sid] ?? 0
      const uses = def.maxUses !== null ? (seat0.usesLeft[sid] ?? 0) : 1
      const wingRem = def.strikeWing ? (seat0.wingCharges[sid] ?? 0) : 1
      const wingRearming = Boolean(def.strikeWing) && seat0.wingRearmTicks > 0
      return cd <= 0 && uses > 0 && wingRem > 0 && !wingRearming ? sid : null
    }

    const pushDialArrow = (arrow: StratagemArrow) => {
      const st = stateRef.current
      if (!st || !sector) return
      const seat0 = st.seats[localSeatRef.current] ?? st.seats[0]
      if (!seat0) return

      const candidates: Array<{
        readonly code: readonly StratagemArrow[]
        readonly slotIdx: number | null
        readonly stratagemId: StratagemId
      }> = []
      seat0.loadout.forEach((sid, idx) => {
        if (isSlotReady(idx)) candidates.push({ code: STRATAGEM_BY_ID[sid].dialCode, slotIdx: idx, stratagemId: sid })
      })
      for (const sp of getSpecialStratagems(st, sector, localSeatRef.current)) {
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
          setInviteBanner(`Dialed ${STRATAGEM_BY_ID[exact.stratagemId].shortName} — click battlefield to drop!`)
          return []
        }
        return next
      })

      if (dialTimerRef.current !== null) window.clearTimeout(dialTimerRef.current)
      dialTimerRef.current = window.setTimeout(() => setDialBuffer([]), 2200)
    }

    const QUICK_SLOT_MAP: Readonly<Record<string, number>> = {
      q: 0,
      e: 1,
      r: 2,
      f: 3,
      '1': 0,
      '2': 1,
      '3': 2,
      '4': 3,
    }

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return
      if (activeTerminalRef.current) return
      const lower = e.key.toLowerCase()

      // B: toggle the Orbital Bridge while respecting the pre-drop multi-human launch lock and preserving the last active tab.
      if (lower === 'b' && !e.repeat) {
        e.preventDefault()
        if (bridgeOpenRef.current) {
          const st = stateRef.current
          const mode = st ? resolveBridgeMode(st.phase, st.frame, st.tutorialMode) : 'pre'
          const sq = squadCoordRef.current?.getSnapshot()
          const multiHuman = Boolean(sq && sq.mode === 'live-room' && sq.humanCount > 1)
          const closeBlocked = mode === 'pre' && multiHuman && (!sq?.isHost || !sq?.allHumansReady)
          if (closeBlocked) {
            setInviteBanner(sq?.isHost ? 'Waiting on all squad members to ready up!' : 'Host launches the squad from the Bridge.')
            return
          }
          openBridgeRef.current(null)
        } else {
          openBridgeRef.current(bridgeTabRef.current)
        }
        return
      }
      if (bridgeOpenRef.current) return

      // 1. Direct WASD Casual-MOBA Movement!
      if (lower === 'w' || lower === 'a' || lower === 's' || lower === 'd') {
        if (!pausedRef.current) {
          e.preventDefault()
          wasdHeldRef.current[lower] = true
        }
        return
      }

      // 2. Q/E/R/F (or 1-4): Hold-to-Preview, Release-to-Quick-Cast at live cursor!
      const quickSlot = QUICK_SLOT_MAP[lower]
      if (quickSlot !== undefined && !pausedRef.current) {
        if (e.repeat) return
        // If 'r' pressed and slot 2 isn't ready, allow Eagle Rearm fallback when available!
        const readySid = isSlotReady(quickSlot)
        if (!readySid) {
          if (lower === 'r' && stateRef.current && sector) {
            const rearmSp = getSpecialStratagems(stateRef.current, sector, localSeatRef.current).find(
              (sp) => sp.kind === 'instant' && sp.id === 'eagle-rearm' && sp.ready,
            )
            if (rearmSp) {
              pendingInputRef.current = { ...pendingInputRef.current, rearmWing: true }
              completeTutorialAction(2, { cast_method: 'hotkey' })
            }
          }
          return
        }
        e.preventDefault()
        setArmedSlot(null)
        setArmedSpecialId(null)
        setDialBuffer([])
        heldCastRef.current = { slotIdx: quickSlot, stratagemId: readySid, code: e.code }
        const pt = hoverWorldRef.current ?? resolveSmartCastTarget(readySid)
        setDragPreview({ slotIndex: quickSlot, stratagemId: readySid, worldX: pt.x, worldY: pt.y })
        return
      }

      // 3. Space: Contextual Quick-Interact (nearest POI Terminal / Special) OR Recenter Camera on Hero!
      if (e.key === ' ') {
        e.preventDefault()
        if (pausedRef.current) return
        const st = stateRef.current
        if (st && sector) {
          const specials = getSpecialStratagems(st, sector, localSeatRef.current)
          const readyTerm = specials.find((sp) => sp.kind === 'instant' && sp.ready && sp.terminalGame)
          if (readyTerm && readyTerm.kind === 'instant') {
            openTerminalForSpecial(readyTerm)
            return
          }
          const readyInstant = specials.find((sp) => sp.kind === 'instant' && sp.ready)
          if (readyInstant && readyInstant.kind === 'instant') {
            if (readyInstant.action.type === 'rearm') {
              pendingInputRef.current = { ...pendingInputRef.current, rearmWing: true }
              completeTutorialAction(2, { cast_method: 'space-interact' })
            } else {
              pendingInputRef.current = { ...pendingInputRef.current, redeemAction: readyInstant.action.redeemAction }
            }
            return
          }
        }
        // Recenter camera cleanly onto Hero Commander (classic MOBA Spacebar!)
        cameraRef.current.manualUntil = 0
        return
      }

      // 4. Special Stratagem & Terminal Hotkeys (5 / G / T / X)
      if (lower === '5' || lower === 'g' || lower === 't' || lower === 'x') {
        if (pausedRef.current) return
        const st = stateRef.current
        if (!st || !sector || st.phase === 'victory' || st.phase === 'defeat') return
        const upper = e.key.toUpperCase()
        const specials = getSpecialStratagems(st, sector, localSeatRef.current)
        const match =
          specials.find((sp) => sp.hotkey === upper) ??
          (lower === 't' ? specials.find((sp) => sp.kind === 'instant' && sp.ready && Boolean(sp.terminalGame)) : undefined)
        if (!match || !match.ready) return
        if (match.kind === 'instant') {
          if (match.action.type === 'rearm') {
            pendingInputRef.current = { ...pendingInputRef.current, rearmWing: true }
            completeTutorialAction(2, { cast_method: 'hotkey' })
          } else if (match.terminalGame) {
            openTerminalForSpecial(match)
          } else {
            pendingInputRef.current = { ...pendingInputRef.current, redeemAction: match.action.redeemAction }
          }
        } else {
          setArmedSlot(null)
          setArmedSpecialId((prev) => (prev === match.stratagemId ? null : match.stratagemId))
        }
        return
      }

      // 5. Dedicated Arrow Keys for optional Helldivers Stratagem Dialing!
      if (
        !pausedRef.current &&
        (e.key === 'ArrowUp' || e.key === 'ArrowDown' || e.key === 'ArrowLeft' || e.key === 'ArrowRight')
      ) {
        e.preventDefault()
        const arrow: StratagemArrow =
          e.key === 'ArrowUp' ? 'U' : e.key === 'ArrowDown' ? 'D' : e.key === 'ArrowLeft' ? 'L' : 'R'
        pushDialArrow(arrow)
        return
      }

      // 6. Pause (P) & Cancel (Escape)
      if (lower === 'p' && !e.repeat) {
        if (sessionRef.current?.isNetworked) {
          setInviteBanner('A live mission cannot be paused')
        } else {
          setPaused((p) => !p)
        }
      } else if (e.key === 'Escape') {
        heldCastRef.current = null
        setArmedSlot(null)
        setArmedSpecialId(null)
        setDragPreview(null)
        setDialBuffer([])
      }
    }

    const onKeyUp = (e: KeyboardEvent) => {
      const lower = e.key.toLowerCase()
      if (lower === 'w' || lower === 'a' || lower === 's' || lower === 'd') {
        wasdHeldRef.current[lower] = false
      }
      const held = heldCastRef.current
      if (held && held.code === e.code) {
        heldCastRef.current = null
        if (!pausedRef.current && !activeTerminalRef.current) {
          const pt = hoverWorldRef.current ?? resolveSmartCastTarget(held.stratagemId)
          issueCardPlay(held.slotIdx, pt.x, pt.y, 'quick-cast')
        } else {
          setDragPreview(null)
        }
      }
    }

    const onBlur = () => {
      wasdHeldRef.current = { w: false, a: false, s: false, d: false }
      joyVecRef.current = { x: 0, y: 0 }
      if (heldCastRef.current) {
        heldCastRef.current = null
        setDragPreview(null)
      }
    }

    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('keyup', onKeyUp)
    window.addEventListener('blur', onBlur)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('keyup', onKeyUp)
      window.removeEventListener('blur', onBlur)
    }
  }, [sector, completeTutorialAction, openTerminalForSpecial, resolveSmartCastTarget, issueCardPlay])

  const handleRearmWing = useCallback(() => {
    if (pausedRef.current) return
    pendingInputRef.current = { ...pendingInputRef.current, rearmWing: true }
    completeTutorialAction(2, { cast_method: 'button' })
  }, [completeTutorialAction])

  const handleRedeemAction = useCallback((action: RedeemActionId) => {
    if (pausedRef.current) return
    if (!pendingInputRef.current.redeemAction) {
      pendingInputRef.current = { ...pendingInputRef.current, redeemAction: action }
    } else if (pendingRedeemQueueRef.current.length < 6) {
      pendingRedeemQueueRef.current.push(action)
    }
  }, [])

  const handleToggleFriendlyFire = useCallback(() => {
    // The open Bridge also pauses the game, and its Mission tab has this toggle.
    if (pausedRef.current && !bridgeOpenRef.current) return
    const sq = squadCoordRef.current?.getSnapshot()
    if (sq?.mode === 'live-room' && !sq.isHost) {
      setInviteBanner('Only the squad host can toggle Friendly Fire')
      return
    }
    friendlyFirePrefRef.current = !friendlyFirePrefRef.current
    setFriendlyFirePref(friendlyFirePrefRef.current)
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
      customDeck,
    })
  }, [chassis, passive, theme, seed, customDeck])

  const handleTapWorld = useCallback(
    (wx: number, wy: number) => {
      if (pausedRef.current) return
      if (armedSpecialId !== null) {
        issueSpecialPlay(armedSpecialId, wx, wy, 'click-click')
        return
      }
      if (armedSlot !== null) {
        issueCardPlay(armedSlot, wx, wy, 'click-click')
        return
      }
      // If clicking directly on a nearby ready POI Terminal, open it immediately!
      const st = stateRef.current
      if (st && sector) {
        const readyTerms = getSpecialStratagems(st, sector, localSeatRef.current).filter(
          (sp): sp is Extract<SpecialStratagemSlot, { readonly kind: 'instant' }> =>
            sp.kind === 'instant' && sp.ready && Boolean(sp.terminalGame),
        )
        for (const sp of readyTerms) {
          const hitPoi =
            (sp.id === 'refinery-overclock' && Math.hypot(wx - sector.refineryPad.x, wy - sector.refineryPad.y) <= 26) ||
            (sp.id === 'activate-seaf' && Math.hypot(wx - sector.seafBattery.x, wy - sector.seafBattery.y) <= 26) ||
            (sp.id === 'activate-extraction' && Math.hypot(wx - sector.extractionPad.x, wy - sector.extractionPad.y) <= 28) ||
            (sp.id === 'activate-watchtower' &&
              st.structures.some((s) => s.kind === 'watchtower' && s.team !== 'ally' && Math.hypot(wx - s.x, wy - s.y) <= 22)) ||
            (sp.id === 'activate-medpad' &&
              st.structures.some((s) => s.kind === 'medpad' && Math.hypot(wx - s.x, wy - s.y) <= 22)) ||
            (sp.id === 'arm-hellbomb' &&
              st.structures.some((s) => s.kind === 'monolith' && !s.destroyed && Math.hypot(wx - s.x, wy - s.y) <= 26))
          if (hitPoi) {
            openTerminalForSpecial(sp)
            return
          }
        }
      }
      pendingInputRef.current = {
        ...pendingInputRef.current,
        moveX: Math.round(wx),
        moveY: Math.round(wy),
      }
      completeTutorialAction(0, { control_method: 'tap' })
    },
    [armedSpecialId, armedSlot, sector, issueSpecialPlay, issueCardPlay, openTerminalForSpecial, completeTutorialAction],
  )

  // Desktop Casual MOBA Right-Click: moves/kites Hero continuously AND cleanly cancels any held/armed Stratagem!
  const handleRightClickWorld = useCallback(
    (wx: number, wy: number) => {
      if (pausedRef.current) return
      if (heldCastRef.current || armedSlot !== null || armedSpecialId !== null) {
        heldCastRef.current = null
        setArmedSlot(null)
        setArmedSpecialId(null)
        setDragPreview(null)
      }
      pendingInputRef.current = {
        ...pendingInputRef.current,
        moveX: Math.round(wx),
        moveY: Math.round(wy),
      }
      completeTutorialAction(0, { control_method: 'right-click' })
    },
    [armedSlot, armedSpecialId, completeTutorialAction],
  )

  const handleHoverWorldChange = useCallback((pt: { x: number; y: number } | null) => {
    hoverWorldRef.current = pt
    const held = heldCastRef.current
    if (held && pt) {
      setDragPreview({ slotIndex: held.slotIdx, stratagemId: held.stratagemId, worldX: pt.x, worldY: pt.y })
    }
  }, [])

  const handleJoystickChange = useCallback((dx: number, dy: number) => {
    joyVecRef.current = { x: dx, y: dy }
  }, [])

  const isReleasedOverDock = (clientX: number, clientY: number): boolean => {
    const dock = document.querySelector('.dock-stack')
    if (!dock) return false
    const r = dock.getBoundingClientRect()
    return clientX >= r.left && clientX <= r.right && clientY >= r.top && clientY <= r.bottom
  }

  // Twin-Stick Casual MOBA Card Interaction:
  //  - Drag off card -> aims live AoE blast ring on battlefield (release over dock cancels cleanly!)
  //  - Quick-Tap on Touch (< 260ms, < 10px drag) -> Smart-Casts straight onto nearest Boss/enemy cluster!
  const handleStartCardDrag = useCallback(
    (slotIdx: number, stratagemId: StratagemId, startEvt: React.PointerEvent) => {
      if (pausedRef.current || stateRef.current?.phase === 'victory' || stateRef.current?.phase === 'defeat') return
      const pointerId = startEvt.pointerId
      const startX = startEvt.clientX
      const startY = startEvt.clientY
      const startMs = performance.now()
      const isTouch = startEvt.pointerType === 'touch'
      let dragged = false

      const onMove = (e: PointerEvent) => {
        if (e.pointerId !== pointerId) return
        if (!dragged && Math.hypot(e.clientX - startX, e.clientY - startY) > 8) {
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
        if (activeDragCleanupRef.current === cleanup) activeDragCleanupRef.current = null
      }

      activeDragCleanupRef.current?.()
      activeDragCleanupRef.current = cleanup

      const onCancel = (e: PointerEvent) => {
        if (e.pointerId !== pointerId) return
        cleanup()
        setDragPreview(null)
      }

      const onUp = (e: PointerEvent) => {
        if (e.pointerId !== pointerId) return
        cleanup()
        if (dragged) {
          lastSmartTapMsRef.current = performance.now()
          const pt = screenToWorldRef.current(e.clientX, e.clientY)
          if (pt && !isReleasedOverDock(e.clientX, e.clientY)) {
            issueCardPlay(slotIdx, pt.x, pt.y, 'drag')
          } else {
            setDragPreview(null)
          }
        } else if (isTouch && performance.now() - startMs < 260) {
          // Brawl-Stars / Wild-Rift Touch Smart-Cast on quick-tap!
          lastSmartTapMsRef.current = performance.now()
          const smartPt = resolveSmartCastTarget(stratagemId)
          issueCardPlay(slotIdx, smartPt.x, smartPt.y, 'smart-tap')
        }
      }

      window.addEventListener('pointermove', onMove)
      window.addEventListener('pointerup', onUp)
      window.addEventListener('pointercancel', onCancel)
    },
    [issueCardPlay, resolveSmartCastTarget],
  )

  const handleStartSpecialDrag = useCallback(
    (
      specialId: string,
      stratagemId: StratagemId,
      zoneAnchor: DragTargetPreview['zoneAnchor'],
      startEvt: React.PointerEvent,
    ) => {
      if (pausedRef.current || stateRef.current?.phase === 'victory' || stateRef.current?.phase === 'defeat') return
      const pointerId = startEvt.pointerId
      const startX = startEvt.clientX
      const startY = startEvt.clientY
      const startMs = performance.now()
      const isTouch = startEvt.pointerType === 'touch'
      let dragged = false

      const onMove = (e: PointerEvent) => {
        if (e.pointerId !== pointerId) return
        if (!dragged && Math.hypot(e.clientX - startX, e.clientY - startY) > 8) {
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
        if (activeDragCleanupRef.current === cleanup) activeDragCleanupRef.current = null
      }

      activeDragCleanupRef.current?.()
      activeDragCleanupRef.current = cleanup

      const onCancel = (e: PointerEvent) => {
        if (e.pointerId !== pointerId) return
        cleanup()
        setDragPreview(null)
      }

      const onUp = (e: PointerEvent) => {
        if (e.pointerId !== pointerId) return
        cleanup()
        if (dragged) {
          lastSmartTapMsRef.current = performance.now()
          const pt = screenToWorldRef.current(e.clientX, e.clientY)
          if (pt && !isReleasedOverDock(e.clientX, e.clientY)) {
            issueSpecialPlay(stratagemId, pt.x, pt.y, 'drag')
          } else {
            setDragPreview(null)
          }
        } else if (isTouch && performance.now() - startMs < 260) {
          lastSmartTapMsRef.current = performance.now()
          const smartPt = zoneAnchor ? { x: zoneAnchor.x, y: zoneAnchor.y } : resolveSmartCastTarget(stratagemId)
          issueSpecialPlay(stratagemId, smartPt.x, smartPt.y, 'smart-tap')
        }
      }

      window.addEventListener('pointermove', onMove)
      window.addEventListener('pointerup', onUp)
      window.addEventListener('pointercancel', onCancel)
    },
    [issueSpecialPlay, resolveSmartCastTarget],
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
    setFriendlyFirePref(state.friendlyFireEnabled)
    setResumePrompt(null)
    setDraftDrop(null)
    setBridgeOpen(false)
    setPaused(false)
    setSessionNonce((n) => n + 1)
  }, [resumePrompt])

  const handleDiscardSavedRun = useCallback(() => {
    discardRunCheckpoint()
    setResumePrompt(null)
    setPaused(false)
    setSeed((s) => s + 1)
    setDraftDrop(null)
    setBridgeTab('mission')
    setBridgeOpen(true)
  }, [])

  /**
   * Launch / Apply & Redeploy from the Orbital Bridge.
   * Applies the staged plan and starts a fresh session. The squad roster (seats) is rebuilt for the new sector.
   * During Boot Camp this is the graduation (or skip) path into a live sector.
   */
  const handleDeployDrop = useCallback(
    (plan: DropPlan) => {
      const coord = squadCoordRef.current
      const sqSnap = coord?.getSnapshot()
      const multiHuman = Boolean(sqSnap && sqSnap.mode === 'live-room' && sqSnap.humanCount > 1)
      const isDebriefRedeploy = stateRef.current?.phase === 'victory' || stateRef.current?.phase === 'defeat'
      if (multiHuman && sqSnap && !sqSnap.isHost) {
        setInviteBanner('Only the squad Host can launch or redeploy the squad!')
        return
      }
      if (multiHuman && sqSnap && !sqSnap.allHumansReady && !isDebriefRedeploy) {
        setInviteBanner('Waiting on all squad members to ready up!')
        return
      }
      const live: DropPlan = { theme, chassis, passive, deck: customDeck, seed }
      const changes = diffDropPlan(plan, live)
      recordGameEvent('bridge_deploy', {
        changes: changes.join(',') || 'none',
        mode: hudState ? resolveBridgeMode(hudState.phase, hudState.frame, hudState.tutorialMode) : 'pre',
        seed: plan.seed,
        theme: plan.theme,
        chassis: plan.chassis,
      })
      discardRunCheckpoint()
      setResumePrompt(null)
      campaignMissionRef.current = 0
      setCampaignMission(0)
      setTheme(plan.theme)
      setChassis(plan.chassis)
      setPassive(plan.passive)
      setCustomDeck(plan.deck)
      setSeed(plan.seed)
      // Only clear synthetic offline squad codes on sector change; keep live SyncPlay Bridge room codes intact.
      if (sqSnap?.mode !== 'live-room' && (plan.seed !== seed || plan.theme !== theme)) setSquadCode(null)
      setDraftDrop(null)
      setBridgeOpen(false)
      const tut = tutorialStepRef.current
      if (tut !== null) {
        const skipped = tut < TUTORIAL_STEP_COUNT - 1
        if (skipped) {
          recordGameEvent('tutorial_step_skipped', {
            from_step_index: tut,
            from_step_name: TUTORIAL_STEP_NAMES[tut] ?? `step_${tut}`,
            dwell_ms: Math.max(0, Date.now() - tutorialStepEnteredAtRef.current),
          })
        }
        trackFtueStep(FTUE_STEPS.LIVE_SECTOR_DEPLOYED, { skipped })
        saveTutorialProgress({ seen: true, step: TUTORIAL_STEP_COUNT - 1 })
        setTutorialStep(null)
        setActiveTerminal(null)
      }
      startInTutorialRef.current = false
      setPaused(false)
      if (coord && sqSnap?.mode === 'live-room') {
        setInviteBanner('Opening drop-pod airlock...')
        void coord.launchMissionWithSquad(plan, friendlyFirePrefRef.current).then((outcome) => {
          pendingNetworkLaunchRef.current = outcome.usedLiveRoom ? outcome : null
          setSessionNonce((n) => n + 1)
        })
      } else {
        setSessionNonce((n) => n + 1)
      }
    },
    [theme, chassis, passive, customDeck, seed, hudState],
  )

  const openBridge = useCallback(
    (tab: BridgeTab | null, spotlight: StratagemId | null = null) => {
      if (tab === null) {
        setBridgeOpen(false)
        return
      }
      if (stateRef.current && (stateRef.current.phase === 'victory' || stateRef.current.phase === 'defeat')) {
        sessionRef.current?.dispose()
        sessionRef.current = null
        void squadCoordRef.current?.returnToBridgeWithSquad()
      }
      // Re-hydrate career balances from server Simulation when opening the Bridge so late co-op settlements appear immediately.
      const genBefore = careerMutationGenRef.current
      void refreshCareerStatsFromServer().then((fresh) => {
        if (careerMutationGenRef.current === genBefore) setCareer(fresh)
      })
      // Never write a solo resumable checkpoint for networked multi-human matches!
      if (stateRef.current && !sessionRef.current?.isNetworked) {
        cancelPendingAutosave()
        saveRunCheckpoint(stateRef.current, chassis, passive, squadCode)
      }
      heldCastRef.current = null
      wasdHeldRef.current = { w: false, a: false, s: false, d: false }
      joyVecRef.current = { x: 0, y: 0 }
      setArmedSlot(null)
      setArmedSpecialId(null)
      setDragPreview(null)
      setDialBuffer([])
      setBridgeTab(tab)
      setBridgeSpotlight(spotlight)
      setBridgeOpen((wasOpen) => {
        if (!wasOpen) {
          const st = stateRef.current
          recordGameEvent('bridge_opened', {
            tab,
            mode: st ? resolveBridgeMode(st.phase, st.frame, st.tutorialMode) : 'pre',
          })
        }
        return true
      })
    },
    [chassis, passive, squadCode],
  )
  const openBridgeRef = useRef(openBridge)
  openBridgeRef.current = openBridge

  const handleUnlockSkycall = useCallback(async (id: StratagemId): Promise<boolean> => {
    careerMutationGenRef.current += 1
    const res = await purchaseSkycallUnlock(id)
    setCareer(res.career)
    if (res.ok && res.cost > 0) {
      recordGameEvent('skycall_unlocked', {
        skycall_id: id,
        cost_marks: res.cost,
        remaining_marks: res.career.marks,
      })
      setInviteBanner(`Unlocked ${STRATAGEM_BY_ID[id].name} for your Skycall Armory!`)
    }
    return res.ok
  }, [])

  const handleUpgradeCruiserModule = useCallback(async (id: CruiserModuleId): Promise<boolean> => {
    careerMutationGenRef.current += 1
    const res = await purchaseCruiserModule(id)
    setCareer(res.career)
    if (res.ok && res.cost > 0) {
      recordGameEvent('cruiser_module_upgraded', {
        module_id: id,
        tier: res.tier,
        cost_shards: res.cost,
        remaining_shards: res.career.shards,
      })
      setInviteBanner(`Cruiser module upgraded to Tier ${res.tier} — active on next drop!`)
    }
    return res.ok
  }, [])

  const handleLaunchCampaignMission = useCallback(
    (missionId: CampaignActiveMissionId) => {
      const def = getCampaignMission(missionId)
      if (!def) return
      discardRunCheckpoint()
      setResumePrompt(null)
      if (commsTimerRef.current !== null) {
        window.clearTimeout(commsTimerRef.current)
        commsTimerRef.current = null
      }
      firedCommsRef.current = new Set()
      setCommsLine(null)
      campaignMissionRef.current = missionId
      setCampaignMission(missionId)
      setTheme(def.sim.theme)
      setSeed(def.sim.seed)
      friendlyFirePrefRef.current = def.sim.friendlyFire
      setFriendlyFirePref(def.sim.friendlyFire)
      startInTutorialRef.current = false
      setTutorialStep(null)
      setDraftDrop(null)
      setBridgeOpen(false)
      setActiveTerminal(null)
      setPaused(false)
      setSessionNonce((n) => n + 1)
    },
    [],
  )

  const handleSkipCampaignToFreeDrop = useCallback(() => {
    campaignMissionRef.current = 0
    setCampaignMission(0)
    setSeed(DEFAULT_PREFS.lastSeed)
    setTheme(DEFAULT_PREFS.theme)
    friendlyFirePrefRef.current = true
    setFriendlyFirePref(true)
    setDraftDrop(null)
    setPaused(false)
    setBridgeTab('mission')
    setBridgeOpen(true)
  }, [])

  const handleRetrySameSector = useCallback(() => {
    const curCamp = stateRef.current?.campaignMission ?? campaignMissionRef.current
    if (curCamp >= 1 && curCamp <= 5) {
      handleLaunchCampaignMission(curCamp as CampaignActiveMissionId)
      return
    }
    // Always route through handleDeployDrop so live SyncPlay squads redeploy together (never solo!).
    const base: DropPlan = draftDropRef.current ?? { theme, chassis, passive, deck: customDeck, seed }
    handleDeployDrop({ ...base, seed })
  }, [theme, chassis, passive, customDeck, seed, handleDeployDrop, handleLaunchCampaignMission])

  const handleNextSector = useCallback(() => {
    const curCamp = stateRef.current?.campaignMission ?? campaignMissionRef.current
    if (curCamp >= 1 && curCamp <= 4) {
      handleLaunchCampaignMission((curCamp + 1) as CampaignActiveMissionId)
      return
    }
    if (curCamp === 5) {
      handleSkipCampaignToFreeDrop()
      return
    }
    const nextSeed = Math.min(999999, seed + 1)
    const base: DropPlan = draftDropRef.current ?? { theme, chassis, passive, deck: customDeck, seed }
    setInviteBanner(`Squad redeploying to Sector #${nextSeed}`)
    handleDeployDrop({ ...base, seed: nextSeed })
  }, [theme, chassis, passive, customDeck, seed, handleDeployDrop, handleLaunchCampaignMission, handleSkipCampaignToFreeDrop])

  const handleReplayTutorial = useCallback(() => {
    resetFunnelTracking(FTUE_FUNNEL_NAME)
    discardRunCheckpoint()
    setResumePrompt(null)
    startInTutorialRef.current = true
    tutorialCastMinRef.current = 1
    setTutorialStep(0)
    saveTutorialProgress({ seen: false, step: 0 })
    setPaused(false)
    setBridgeOpen(false)
    setDraftDrop(null)
    setSessionNonce((n) => n + 1)
  }, [])

  const handleResetAccount = useCallback(() => {
    careerMutationGenRef.current += 1
    settlementRefreshTokenRef.current += 1
    void resetAccountData().then(() => {
      resetFunnelTracking()
      recordGameEvent('account_reset')
      clearTerminalProgressCache()
      setResumePrompt(null)
      setBridgeOpen(false)
      setDraftDrop(null)
      setActiveTerminal(null)
      setSquadCode(null)
      setCareer(DEFAULT_CAREER)
      setLastPayout(null)
      const op1 = getCampaignMission(1)!
      campaignMissionRef.current = 1
      setCampaignMission(1)
      friendlyFirePrefRef.current = op1.sim.friendlyFire
      setFriendlyFirePref(op1.sim.friendlyFire)
      setTheme(op1.sim.theme)
      setChassis(DEFAULT_PREFS.chassis)
      setPassive(DEFAULT_PREFS.passive)
      setCustomDeck(DEFAULT_PREFS.customDeck)
      setSeed(op1.sim.seed)
      startInTutorialRef.current = false
      setTutorialStep(null)
      setPaused(false)
      setInviteBanner('Progress reset — launching Operation Firstfall OP-01')
      setSessionNonce((n) => n + 1)
    })
  }, [])

  const handleJoinSquadCode = useCallback(
    async (rawCode: string): Promise<SquadInviteParams | null> => {
      const clean = rawCode.trim().toUpperCase()
      if (/^[A-Z0-9]{6}$/.test(clean) && squadCoordRef.current) {
        const joined = await squadCoordRef.current.joinLiveRoomCode(clean)
        if (joined) {
          setSquadCode(clean)
          setInviteBanner(`Joined live Squad Bridge ${clean}`)
          return {
            squadCode: clean,
            seed,
            theme,
            friendlyFire: friendlyFirePrefRef.current,
          }
        }
      }
      const parsed = parseSquadCode(rawCode)
      if (!parsed) return null
      discardRunCheckpoint()
      setResumePrompt(null)
      startInTutorialRef.current = false
      setTutorialStep(null)
      saveTutorialProgress({ seen: true, step: TUTORIAL_STEP_COUNT - 1 })
      friendlyFirePrefRef.current = parsed.friendlyFire
      setFriendlyFirePref(parsed.friendlyFire)
      setTheme(parsed.theme)
      setSeed(parsed.seed)
      setSquadCode(parsed.squadCode)
      // Stay on the Bridge: the roster now shows the joined squad's sector, ready to launch.
      setDraftDrop(null)
      setPaused(false)
      setInviteBanner(`Dropped into Squad ${parsed.squadCode}`)
      setSessionNonce((n) => n + 1)
      return parsed
    },
    [seed, theme],
  )

  const activeSquadCode = useMemo(
    () =>
      squadSnapshot.mode === 'live-room' && squadSnapshot.bridgeCode
        ? squadSnapshot.bridgeCode
        : (squadCode ?? formatSquadCode(seed, theme, friendlyFirePref)),
    [squadSnapshot.mode, squadSnapshot.bridgeCode, squadCode, seed, theme, friendlyFirePref],
  )

  const handleShareSquad = useCallback(
    async (override?: { readonly seed: number; readonly theme: PlanetThemeId }) => {
      const staged = Boolean(override && (override.seed !== seed || override.theme !== theme))
      const shareSeed = override?.seed ?? seed
      const shareTheme = override?.theme ?? theme
      const liveRoomCode = squadSnapshot.mode === 'live-room' && squadSnapshot.bridgeCode ? squadSnapshot.bridgeCode : null
      const params: SquadInviteParams = {
        // Always keep the live 6-char Bridge room code in live invitations so friends join the same Bridge!
        squadCode: liveRoomCode ?? (staged ? formatSquadCode(shareSeed, shareTheme, friendlyFirePref) : activeSquadCode),
        seed: shareSeed,
        theme: shareTheme,
        friendlyFire: friendlyFirePref,
      }
      // Only pin the live code. A staged (next-drop) offline code becomes live on Launch.
      if (!staged || liveRoomCode) setSquadCode(params.squadCode)
      recordGameEvent('squad_invite_shared', { staged, seed: shareSeed, theme: shareTheme })
      return shareSquadInvite(params)
    },
    [squadSnapshot.mode, squadSnapshot.bridgeCode, activeSquadCode, seed, theme, friendlyFirePref],
  )

  const handleTutorialOpenArmory = useCallback(() => {
    recordGameEvent('tutorial_graduation_armory', { marks: careerRef.current.marks })
    openBridge('upgrades', 'recon-flare')
  }, [openBridge])

  const sectorRef = useRef<GeneratedSector | null>(null)
  sectorRef.current = sector
  const stageTimerRef = useRef<number | null>(null)

  // Dev-only read-only state inspector for multi-client SyncPlay verification
  useEffect(() => {
    // Vite replaces this constant, so the build drops the full inspector and the staged scenes.
    if (!import.meta.env.DEV) return
    ;(window as unknown as Record<string, unknown>).__HOTF_DEBUG__ = {
      getSnapshot: () => {
        const st = stateRef.current
        const sess = sessionRef.current
        const sq = squadCoordRef.current?.getSnapshot()
        return {
          frame: st?.frame ?? -1,
          phase: st?.phase ?? null,
          seed: st?.seed ?? null,
          runningChecksum: st?.runningChecksum ?? 0,
          localSeatIndex: localSeatRef.current,
          isNetworked: sess?.isNetworked ?? false,
          appliedThrough: sess?.networkedClient?.appliedThrough ?? -1,
          rollbacks: sess?.networkedClient?.rollbacks ?? 0,
          bridgeCode: sq?.bridgeCode ?? null,
          missionCode: sq?.missionCode ?? null,
          squadMode: sq?.mode ?? null,
          humanCount: sq?.humanCount ?? 0,
          allHumansReady: sq?.allHumansReady ?? false,
          heroes: (st?.seats ?? []).map((s) => {
            const u = st?.units.find((x) => x.id === s.heroUnitId)
            return {
              seatIndex: s.seatIndex,
              isBot: s.isBot,
              chassis: s.chassis,
              x: u ? u.xFx >> 8 : -1,
              y: u ? u.yFx >> 8 : -1,
              hp: u?.hp ?? 0,
              stratagemsDropped: s.stratagemsDropped,
            }
          }),
          beaconsCount: st?.beacons.length ?? 0,
          enemies: (st?.units ?? []).filter((u) => u.team === 'eldritch' && u.hp > 0).map((u) => ({ kind: u.kind, spriteId: u.spriteId, x: u.xFx / 256, y: u.yFx / 256 })),
        }
      },
      // Dev-only verification helper: fast-forwards current run into Victory or Defeat to verify live Debrief + rdm-settle!
      triggerDebriefTest: (outcome: 'victory' | 'defeat') => {
        const st = stateRef.current
        if (!st) return false
        const ended: HeroesFallState = {
          ...st,
          phase: outcome,
          frame: Math.max(st.frame, 1800),
          bossesSlain: Math.max(st.bossesSlain, outcome === 'victory' ? 1 : 0),
          totalEldritchSlain: Math.max(st.totalEldritchSlain, outcome === 'victory' ? 42 : 11),
          totalHarvested: outcome === 'victory' ? st.resourceQuota : st.totalHarvested,
          monolithsRemaining: outcome === 'victory' ? 0 : st.monolithsRemaining,
          extractionArmed: outcome === 'victory',
        }
        const anchor = sessionRef.current?.getConfirmedSettlementAnchor()
        const sessDigest = sessionRef.current?.sessionDigest
        sessionRef.current?.dispose()
        sessionRef.current = null
        stateRef.current = ended
        setHudState(ended)
        if (!settledRunRef.current && recordedOutcomeFrameRef.current !== ended.frame) {
          settledRunRef.current = true
          recordedOutcomeFrameRef.current = ended.frame
          setPreMissionWallet({ marks: careerRef.current.marks, shards: careerRef.current.shards })
          const elapsedSec = Math.floor(ended.frame / SIM_TICK_RATE)
          const payoutPreview = computeMissionPayout({
            victory: outcome === 'victory',
            primaryComplete: outcome === 'victory',
            secondariesCompleted: outcome === 'victory' ? 2 : 0,
            bossesSlain: ended.bossesSlain,
            elapsedSec,
          })
          setLastPayout(payoutPreview)
          const reportedToRoom =
            squadCoordRef.current?.reportMissionSettlement({
              runId: `${ended.theme}_${ended.seed}_${ended.frame}`,
              confirmedTick: anchor?.confirmedTick ?? ended.frame,
              stateChecksum: anchor?.stateChecksum ?? (ended.runningChecksum >>> 0).toString(16).padStart(8, '0'),
              sessionDigest: anchor?.sessionDigest ?? sessDigest,
              payout: payoutPreview,
              victory: outcome === 'victory',
              kills: ended.totalEldritchSlain,
            }) ?? false
          void recordMissionOutcome(outcome === 'victory', ended.seed, elapsedSec, ended.totalEldritchSlain, {
            primaryComplete: outcome === 'victory',
            secondariesCompleted: outcome === 'victory' ? 2 : 0,
            bossesSlain: ended.bossesSlain,
            settledByServerRoom: reportedToRoom,
          }).then(({ career: updated, payout }) => {
            setCareer(updated)
            setLastPayout(payout)
          })
        }
        return true
      },
      launchCampaign: (missionId: CampaignActiveMissionId) => {
        handleLaunchCampaignMission(missionId)
        return true
      },
      // Dev-only visual scene: replaces the live session with a synthetic crowded fight (render test only).
      stageFight: async (opts: StageFightOptions) => {
        const st = stateRef.current
        const sec = sectorRef.current
        if (!st || !sec) return false
        const { stageFight, stageBeacon, stageImpact } = await import('./dev/stageFight')
        sessionRef.current?.dispose()
        sessionRef.current = null
        if (stageTimerRef.current !== null) window.clearInterval(stageTimerRef.current)
        const { x, y } = opts.refinery ? { x: sec.refineryPad.x + 24, y: sec.refineryPad.y + 16 } : sec.extractionPad
        const scene = stageFight(st, sec, { x, y }, opts.boss ?? false)
        let tick = 0
        const push = () => {
          let next = scene.at(tick)
          if (opts.extracting) next = { ...next, phase: 'extracting', extractionArmed: false }
          if (opts.beacon) {
            const phase = tick % 100
            if (phase < 60) next = stageBeacon(next, opts.beacon, x + 50, y + 8, 60 - phase)
            else if (phase === 60) next = stageImpact(next, opts.beacon, x + 50, y + 8)
          }
          stateRef.current = next
          if (tick % 15 === 0) setHudState(next)
          tick++
        }
        cameraRef.current.x = x
        cameraRef.current.y = y
        push()
        stageTimerRef.current = window.setInterval(push, 1000 / SIM_TICK_RATE)
        setBridgeOpen(false)
        return true
      },
      // Dev-only: shows recorded states of the real simulation (base64 of `serializeGameState`) and holds the last one.
      showStates: (frames: readonly string[]) => {
        if (stageTimerRef.current !== null) window.clearInterval(stageTimerRef.current)
        sessionRef.current?.dispose()
        sessionRef.current = null
        let i = 0
        const push = () => {
          const next = hydrateGameState(Uint8Array.from(atob(frames[Math.min(i, frames.length - 1)]!), (c) => c.charCodeAt(0)))
          stateRef.current = next
          if (i === 0 || i === frames.length - 1) setHudState(next)
          const hero = next.units.find((u) => u.id === next.seats[localSeatRef.current]?.heroUnitId)
          if (hero) {
            cameraRef.current.x = hero.xFx >> 8
            cameraRef.current.y = hero.yFx >> 8
          }
          i++
        }
        push()
        stageTimerRef.current = window.setInterval(push, 1000 / SIM_TICK_RATE)
        setBridgeOpen(false)
        return true
      },
      // Dev-only visual scene: opens the terminal at the hero with the panel of a chosen mini-game.
      showTerminal: (kind: ActiveTerminalSession['kind']) => {
        const st = stateRef.current
        const sec = sectorRef.current
        if (!st || !sec) return false
        const slot = getSpecialStratagems(st, sec, localSeatRef.current).find((sp) => sp.kind === 'instant' && sp.terminalGame)
        if (slot?.kind !== 'instant') throw new Error('showTerminal: the hero is not at a terminal')
        openTerminalForSpecial({ ...slot, terminalGame: kind })
        return true
      },
      getTheme: () => sectorRef.current?.theme ?? null,
      openBridge: (tab: BridgeTab = 'mission') => {
        openBridge(tab)
        return true
      },
    }
    return () => {
      delete (window as unknown as Record<string, unknown>).__HOTF_DEBUG__
    }
  }, [handleLaunchCampaignMission, openBridge, openTerminalForSpecial])

  // Diegetic Operation Firstfall comms & gentle 4s stuck-player pulse (UI-only, zero sim impact)
  useEffect(() => {
    if (
      !hudState ||
      !sector ||
      hudState.campaignMission === 0 ||
      hudState.campaignMission !== campaignMissionRef.current ||
      hudState.phase === 'victory' ||
      hudState.phase === 'defeat'
    ) {
      setStuckHint(null)
      return
    }
    const mid = hudState.campaignMission
    const seat = hudState.seats[localSeatIndex] ?? hudState.seats[0]
    const hero = seat ? hudState.units.find((u) => u.id === seat.heroUnitId) : undefined
    if (hudState.phase === 'extracting') {
      triggerComms(mid, 'primary-done')
    }
    if (mid === 2 && hudState.refineryOverclocked) {
      triggerComms(mid, 'refinery')
    }
    if (hero) {
      const hx = hero.xFx >> 8
      const hy = hero.yFx >> 8
      const enemyNear = hudState.units.some(
        (u) => u.team === 'eldritch' && u.hp > 0 && Math.hypot((u.xFx >> 8) - hx, (u.yFx >> 8) - hy) <= 135,
      )
      if (enemyNear) {
        triggerComms(mid, 'contact')
      }
      if (mid === 5) {
        const bossNear = hudState.units.some(
          (u) => u.team === 'eldritch' && u.isColossal && u.hp > 0 && Math.hypot((u.xFx >> 8) - hx, (u.yFx >> 8) - hy) <= 180,
        )
        if (bossNear) triggerComms(mid, 'boss-reveal')
      }
      if (mid === 1 && hudState.frame > 180 && (seat?.stratagemsDropped ?? 0) === 0 && enemyNear) {
        setStuckHint('cast')
      } else if (mid === 2 && hudState.frame > 150 && !hudState.refineryOverclocked && getHeroProximityInfo(hudState, sector, localSeatIndex).nearRefinery) {
        setStuckHint('action')
      } else {
        setStuckHint(null)
      }
    }
  }, [hudState, sector, localSeatIndex, triggerComms])

  const handleClearInviteBanner = useCallback(() => setInviteBanner(null), [])
  const handleDeployLiveFromBootcamp = useCallback(() => finishDrillDrop(false), [finishDrillDrop])
  const handleSkipBootcamp = useCallback(() => finishDrillDrop(true), [finishDrillDrop])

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

  if (!catalog || !sector || !hudState || !stateRef.current || !bootReady || !preloadState.ready) {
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

  const myHudSeat = hudState.seats[localSeatIndex] ?? hudState.seats[0]
  const armedStratagemId: StratagemId | null =
    armedSpecialId ?? (armedSlot !== null ? (myHudSeat?.loadout[armedSlot] ?? null) : null)
  const armedZoneAnchor = armedSpecialId
    ? getSpecialStratagems(hudState, sector, localSeatIndex).find(
        (sp): sp is Extract<SpecialStratagemSlot, { readonly kind: 'targeted' }> =>
          sp.kind === 'targeted' && sp.stratagemId === armedSpecialId,
      )?.zoneAnchor
    : undefined

  return (
    <main className="game-shell">
      <BattleCanvas
        sector={sector}
        stateRef={stateRef as React.MutableRefObject<HeroesFallState>}
        localSeatIndex={localSeatIndex}
        cameraRef={cameraRef}
        dragPreview={dragPreview}
        armedStratagemId={armedStratagemId}
        armedZoneAnchor={armedZoneAnchor}
        paused={paused || Boolean(resumePrompt) || bridgeOpen}
        tutorialStep={tutorialStep}
        onTapWorld={handleTapWorld}
        onRightClickWorld={handleRightClickWorld}
        onHoverWorldChange={handleHoverWorldChange}
        onJoystickChange={handleJoystickChange}
        canvasRefOut={canvasRef}
        screenToWorldRef={screenToWorldRef}
      />
      <HudOverlay
        state={hudState}
        localSeatIndex={localSeatIndex}
        sector={sector}
        cameraRef={cameraRef}
        canvasRef={canvasRef}
        paused={paused}
        zoom={zoom}
        armedSlot={armedSlot}
        armedSpecialId={armedSpecialId}
        dragPreview={dragPreview}
        tutorialStep={tutorialStep}
        commsLine={commsLine}
        onDismissComms={() => setCommsLine(null)}
        stuckHint={stuckHint}
        career={career}
        lastPayout={lastPayout}
        preMissionWallet={preMissionWallet}
        resumePrompt={resumePrompt?.meta ?? null}
        activeSquadCode={activeSquadCode}
        squad={squadSnapshot}
        onToggleSquadReady={() => squadCoordRef.current?.toggleReady()}
        friendlyFire={friendlyFirePref}
        inviteBanner={roomOpening ? 'Opening the mission room...' : inviteBanner}
        onClearInviteBanner={handleClearInviteBanner}
        bridgeOpen={bridgeOpen}
        bridgeTab={bridgeTab}
        bridgeMode={resolveBridgeMode(hudState.phase, hudState.frame, hudState.tutorialMode)}
        bridgeSpotlight={bridgeSpotlight}
        liveDrop={{ theme, chassis, passive, deck: customDeck, seed }}
        draftDrop={draftDrop}
        onDraftDropChange={setDraftDrop}
        onOpenBridge={(tab) => openBridge(tab)}
        onCloseBridge={() => setBridgeOpen(false)}
        onBridgeTabChange={(tab) => {
          setBridgeTab(tab)
          recordGameEvent('bridge_tab_viewed', { tab })
        }}
        onDeployDrop={handleDeployDrop}
        onLaunchCampaignMission={handleLaunchCampaignMission}
        onSkipCampaignToFreeDrop={handleSkipCampaignToFreeDrop}
        onUnlockSkycall={handleUnlockSkycall}
        onUpgradeCruiserModule={handleUpgradeCruiserModule}
        onJoinSquadCode={handleJoinSquadCode}
        onShareSquad={handleShareSquad}
        onOpenTutorial={handleReplayTutorial}
        onResetAccount={handleResetAccount}
        onTogglePause={() => {
          if (sessionRef.current?.isNetworked) {
            setInviteBanner('A live mission cannot be paused')
            return
          }
          setPaused((p) => !p)
        }}
        onToggleFriendlyFire={handleToggleFriendlyFire}
        onCycleZoom={() => setZoom((z) => (z === 1 ? 2 : z === 2 ? 3 : 1))}
        onRetrySector={handleRetrySameSector}
        onNextSector={handleNextSector}
        onArmSlot={(slot) => {
          if (pausedRef.current || performance.now() - lastSmartTapMsRef.current < 350) return
          setArmedSpecialId(null)
          setArmedSlot(slot)
        }}
        onArmSpecial={(sid) => {
          if (pausedRef.current || performance.now() - lastSmartTapMsRef.current < 350) return
          setArmedSlot(null)
          setArmedSpecialId(sid)
        }}
        onStartCardDrag={handleStartCardDrag}
        onStartSpecialDrag={handleStartSpecialDrag}
        onRearmWing={handleRearmWing}
        onRedeemAction={handleRedeemAction}
        onPeekMinimap={handlePeekMinimap}
        onTutorialOpenArmory={handleTutorialOpenArmory}
        onTutorialNext={() => advanceTutorial({ manual_next: true })}
        onTutorialBack={() =>
          setTutorialStep((s) => {
            if (s === null) return null
            const prev = Math.max(0, s - 1)
            const curDropped = stateRef.current?.seats[localSeatRef.current]?.stratagemsDropped ?? 0
            tutorialCastMinRef.current = curDropped + 1
            saveTutorialProgress({ seen: false, step: prev })
            return prev
          })
        }
        onTutorialSkip={handleSkipBootcamp}
        onTutorialDeployLive={handleDeployLiveFromBootcamp}
        onContinueSavedRun={handleContinueSavedRun}
        onDiscardSavedRun={handleDiscardSavedRun}
        activeTerminal={activeTerminal}
        dialBuffer={dialBuffer}
        onOpenTerminal={openTerminalForSpecial}
        onCloseTerminal={() => {
          if (activeTerminal) {
            recordGameEvent('terminal_abandoned', {
              terminal_game: activeTerminal.kind,
              terminal_title: activeTerminal.title,
              dwell_ms: Math.max(0, Date.now() - terminalOpenedAtRef.current),
              in_tutorial: tutorialStepRef.current !== null,
            })
          }
          setActiveTerminal(null)
        }}
        onCompleteTerminal={(redeemAction) => {
          const solved = activeTerminal
          setActiveTerminal(null)
          pendingInputRef.current = { ...pendingInputRef.current, redeemAction }
          if (solved) {
            recordGameEvent('terminal_solved', {
              terminal_game: solved.kind,
              terminal_title: solved.title,
              dwell_ms: Math.max(0, Date.now() - terminalOpenedAtRef.current),
              in_tutorial: tutorialStepRef.current !== null,
            })
            if (stateRef.current && !stateRef.current.tutorialMode) {
              trackMissionStep(MISSION_STEPS.FIRST_TERMINAL_SOLVED, { terminal_game: solved.kind })
            }
          }
          completeTutorialAction(3, { terminal_game: solved?.kind ?? '' })
        }}
      />
    </main>
  )
}
