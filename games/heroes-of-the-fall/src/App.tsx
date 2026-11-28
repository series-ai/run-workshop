import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { loadHotfCatalog, type HotfCatalog, type PlanetThemeId } from './catalog'
import { BattleCanvas, type DragTargetPreview } from './render/BattleCanvas'
import { createHotfSyncplaySession, type HotfSyncplaySession } from './sim/runtime'
import { generateSectorMap } from './sim/sectorGen'
import {
  EMPTY_INPUT,
  getSpecialStratagems,
  type HeroesFallInput,
  type HeroesFallState,
  type RedeemActionId,
} from './sim/step'
import { SIM_TICK_RATE, type HeroChassisId, type PassiveModId, type StratagemId } from './sim/stratagems'
import { HudOverlay } from './ui/HudOverlay'
import { hasSeenTutorial, markTutorialSeen, TUTORIAL_STEP_COUNT } from './ui/TutorialOverlay'

export function App() {
  const [catalog, setCatalog] = useState<HotfCatalog | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [theme, setTheme] = useState<PlanetThemeId>('temperate')
  const [chassis, setChassis] = useState<HeroChassisId>('marshal')
  const [passive, setPassive] = useState<PassiveModId>('command-aura')
  const [seed, setSeed] = useState<number>(17)
  const [paused, setPaused] = useState(false)
  const friendlyFirePrefRef = useRef<boolean>(true)
  const [zoom, setZoom] = useState<number>(() => (typeof window !== 'undefined' && window.innerWidth < 640 ? 1.5 : 2))
  const [armedSlot, setArmedSlot] = useState<number | null>(null)
  const [armedSpecialId, setArmedSpecialId] = useState<StratagemId | null>(null)
  const [dragPreview, setDragPreview] = useState<DragTargetPreview | null>(null)
  const [hudState, setHudState] = useState<HeroesFallState | null>(null)
  const [tutorialStep, setTutorialStep] = useState<number | null>(null)
  const tutorialStepRef = useRef(tutorialStep)
  tutorialStepRef.current = tutorialStep

  // Auto-open the guided briefing on the first visit (flag "hotf_tutorial_seen_v1").
  useEffect(() => {
    let live = true
    void hasSeenTutorial().then((seen) => {
      if (live && !seen) setTutorialStep((s) => (s === null ? 0 : s))
    })
    return () => {
      live = false
    }
  }, [])

  const closeTutorial = useCallback(() => {
    markTutorialSeen()
    setTutorialStep(null)
  }, [])

  const advanceTutorial = useCallback(() => {
    setTutorialStep((s) => {
      if (s === null) return null
      if (s + 1 >= TUTORIAL_STEP_COUNT) {
        markTutorialSeen()
        return null
      }
      return s + 1
    })
  }, [])

  /** Reactive step completion: advance only when the player performs the action of the current step. */
  const completeTutorialAction = useCallback((step: number) => {
    if (tutorialStepRef.current === step) advanceTutorial()
  }, [advanceTutorial])

  const sessionRef = useRef<HotfSyncplaySession | null>(null)
  const stateRef = useRef<HeroesFallState | null>(null)
  const pendingInputRef = useRef<HeroesFallInput>(EMPTY_INPUT)
  const pausedRef = useRef(paused)
  pausedRef.current = paused

  const cameraRef = useRef({ x: 84, y: 256, zoom, shake: 0, manualUntil: 0 })
  cameraRef.current.zoom = zoom

  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const screenToWorldRef = useRef<(clientX: number, clientY: number) => { x: number; y: number } | null>(() => null)

  useEffect(() => {
    loadHotfCatalog()
      .then(setCatalog)
      .catch((err) => setError(err instanceof Error ? err.message : String(err)))
  }, [])

  const biome = useMemo(
    () => catalog?.biomes.find((b) => b.theme === theme) ?? catalog?.biomes[0] ?? null,
    [catalog, theme],
  )

  const sector = useMemo(
    () => (catalog ? generateSectorMap(theme, seed, catalog.objects) : null),
    [catalog, theme, seed],
  )

  // Initialize deterministic SyncPlay session whenever sector/chassis/passive changes
  useEffect(() => {
    if (!sector) return
    pendingInputRef.current = EMPTY_INPUT
    const sess = createHotfSyncplaySession(sector, chassis, 3, passive, friendlyFirePrefRef.current)
    sessionRef.current = sess
    const init = sess.getState()
    stateRef.current = init
    setHudState(init)
    setArmedSlot(null)
    setArmedSpecialId(null)
    setDragPreview(null)
    cameraRef.current.x = sector.dropzone.x + 28
    cameraRef.current.y = sector.dropzone.y
    cameraRef.current.manualUntil = 0
  }, [sector, chassis, passive])

  // Auto-disarm any armed Special Stratagem if it disappears or becomes unavailable (e.g. leaving Monolith zone)
  useEffect(() => {
    if (armedSpecialId === null || !hudState || !sector) return
    const stillReady = getSpecialStratagems(hudState, sector).some(
      (sp) => sp.kind === 'targeted' && sp.stratagemId === armedSpecialId && sp.ready,
    )
    if (!stillReady) setArmedSpecialId(null)
  }, [armedSpecialId, hudState, sector])

  // Fixed 30 Hz SyncPlay simulation tick loop
  useEffect(() => {
    const iv = window.setInterval(() => {
      if (pausedRef.current || !sessionRef.current) return
      const inp = pendingInputRef.current
      pendingInputRef.current = EMPTY_INPUT
      const next = sessionRef.current.stepWithLocalInput(inp)
      stateRef.current = next
      if (next.frame % 3 === 0 || next.events.length > 0 || next.phase !== 'active') {
        setHudState(next)
      }
    }, Math.round(1000 / SIM_TICK_RATE))
    return () => window.clearInterval(iv)
  }, [])

  // Keyboard 1-4 loadout shortcuts + Special Stratagem hotkeys (5 = SEAF, R = Eagle Rearm, F/G = Zone Specials)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key >= '1' && e.key <= '4') {
        const idx = Number(e.key) - 1
        const loadoutLen = stateRef.current?.seats[0]?.loadout.length ?? 4
        if (idx < loadoutLen) {
          setArmedSpecialId(null)
          setArmedSlot((prev) => (prev === idx ? null : idx))
        }
      } else if (e.key === '5' || e.key === 'f' || e.key === 'F' || e.key === 'g' || e.key === 'G' || e.key === 'r' || e.key === 'R') {
        const st = stateRef.current
        if (!st || !sector) return
        const upper = e.key.toUpperCase()
        const match = getSpecialStratagems(st, sector).find((sp) => sp.hotkey === upper)
        if (!match || !match.ready) return
        if (match.kind === 'instant') {
          if (match.action.type === 'rearm') {
            pendingInputRef.current = { ...pendingInputRef.current, rearmWing: true }
          } else {
            pendingInputRef.current = { ...pendingInputRef.current, redeemAction: match.action.redeemAction }
          }
        } else {
          setArmedSlot(null)
          setArmedSpecialId((prev) => (prev === match.stratagemId ? null : match.stratagemId))
        }
      } else if (e.key === 'Escape') {
        setArmedSlot(null)
        setArmedSpecialId(null)
        setDragPreview(null)
      } else if (e.key === ' ') {
        e.preventDefault()
        setPaused((p) => !p)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [sector])

  const handleRearmWing = useCallback(() => {
    pendingInputRef.current = { ...pendingInputRef.current, rearmWing: true }
  }, [])

  const handleRedeemAction = useCallback((action: RedeemActionId) => {
    pendingInputRef.current = { ...pendingInputRef.current, redeemAction: action }
  }, [])

  const handleToggleFriendlyFire = useCallback(() => {
    friendlyFirePrefRef.current = !friendlyFirePrefRef.current
    pendingInputRef.current = {
      ...pendingInputRef.current,
      toggleFriendlyFire: !pendingInputRef.current.toggleFriendlyFire,
    }
  }, [])

  const issueCardPlay = useCallback((slotIdx: number, wx: number, wy: number) => {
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
    completeTutorialAction(1)
  }, [completeTutorialAction])

  const issueSpecialPlay = useCallback((stratagemId: StratagemId, wx: number, wy: number) => {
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
    completeTutorialAction(1)
  }, [completeTutorialAction])

  const handleTapWorld = useCallback(
    (wx: number, wy: number) => {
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

  // Drag-and-Drop directly from a Loadout Card onto the Battlefield!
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
        if (pt) {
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
          if (pt) {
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

  // Drag-and-Drop directly from a Targeted Special Stratagem (e.g. Monolith Hellbomb, SEAF Shell) onto the Battlefield!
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
        if (pt) {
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
          if (pt) {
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

  if (error) {
    return (
      <div className="loading-screen">
        <h2>Failed to load RUN Micro-RTS assets</h2>
        <p>{error}</p>
      </div>
    )
  }

  if (!catalog || !biome || !sector || !hudState || !stateRef.current) {
    return (
      <div className="loading-screen">
        <h1>HEROES OF THE FALL</h1>
        <p>Dropping orbital pods &amp; baking 96x64 WFC sector...</p>
      </div>
    )
  }

  return (
    <main className="game-shell">
      <BattleCanvas
        catalog={catalog}
        biome={biome}
        sector={sector}
        stateRef={stateRef as React.MutableRefObject<HeroesFallState>}
        cameraRef={cameraRef}
        dragPreview={dragPreview}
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
        onSelectTheme={setTheme}
        onSelectChassis={setChassis}
        onSelectPassive={setPassive}
        onTogglePause={() => setPaused((p) => !p)}
        onToggleFriendlyFire={handleToggleFriendlyFire}
        onCycleZoom={() => setZoom((z) => (z === 1.5 ? 2 : z === 2 ? 3 : 1.5))}
        onRestart={() => setSeed((s) => s + 1)}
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
        onOpenTutorial={() => setTutorialStep(0)}
        onTutorialNext={advanceTutorial}
        onTutorialBack={() => setTutorialStep((s) => (s === null ? null : Math.max(0, s - 1)))}
        onTutorialSkip={closeTutorial}
      />
    </main>
  )
}
