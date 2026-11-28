import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { loadHotfCatalog, type HotfCatalog, type PlanetThemeId } from './catalog'
import { BattleCanvas, type DragTargetPreview } from './render/BattleCanvas'
import { createHotfSyncplaySession, type HotfSyncplaySession } from './sim/runtime'
import { generateSectorMap } from './sim/sectorGen'
import { EMPTY_INPUT, type HeroesFallInput, type HeroesFallState } from './sim/step'
import { SIM_TICK_RATE, type HeroChassisId, type StratagemId } from './sim/stratagems'
import { HudOverlay } from './ui/HudOverlay'

export function App() {
  const [catalog, setCatalog] = useState<HotfCatalog | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [theme, setTheme] = useState<PlanetThemeId>('temperate')
  const [chassis, setChassis] = useState<HeroChassisId>('marshal')
  const [seed, setSeed] = useState<number>(17)
  const [paused, setPaused] = useState(false)
  const [zoom, setZoom] = useState<number>(() => (typeof window !== 'undefined' && window.innerWidth < 640 ? 1.5 : 2))
  const [armedSlot, setArmedSlot] = useState<number | null>(null)
  const [dragPreview, setDragPreview] = useState<DragTargetPreview | null>(null)
  const [hudState, setHudState] = useState<HeroesFallState | null>(null)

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

  // Initialize deterministic SyncPlay session whenever sector/chassis changes
  useEffect(() => {
    if (!sector) return
    const sess = createHotfSyncplaySession(sector, chassis, 3)
    sessionRef.current = sess
    const init = sess.getState()
    stateRef.current = init
    setHudState(init)
    setArmedSlot(null)
    setDragPreview(null)
    cameraRef.current.x = sector.dropzone.x + 28
    cameraRef.current.y = sector.dropzone.y
    cameraRef.current.manualUntil = 0
  }, [sector, chassis])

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

  // Keyboard 1-4 shortcuts for Clash Royale Stratagem cards on desktop
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key >= '1' && e.key <= '4') {
        const idx = Number(e.key) - 1
        setArmedSlot((prev) => (prev === idx ? null : idx))
      } else if (e.key === 'Escape') {
        setArmedSlot(null)
        setDragPreview(null)
      } else if (e.key === ' ') {
        e.preventDefault()
        setPaused((p) => !p)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  const issueCardPlay = useCallback((slotIdx: number, wx: number, wy: number) => {
    pendingInputRef.current = {
      ...pendingInputRef.current,
      playCardSlot: (slotIdx + 1) as 1 | 2 | 3 | 4,
      targetX: Math.round(wx),
      targetY: Math.round(wy),
    }
    setArmedSlot(null)
    setDragPreview(null)
  }, [])

  const handleTapWorld = useCallback(
    (wx: number, wy: number) => {
      if (armedSlot !== null) {
        issueCardPlay(armedSlot, wx, wy)
        return
      }
      pendingInputRef.current = {
        ...pendingInputRef.current,
        moveX: Math.round(wx),
        moveY: Math.round(wy),
      }
    },
    [armedSlot, issueCardPlay],
  )

  // Clash Royale-style Drag-and-Drop directly from a Stratagem Card onto the Battlefield!
  const handleStartCardDrag = useCallback(
    (slotIdx: number, stratagemId: StratagemId, startEvt: React.PointerEvent) => {
      const startX = startEvt.clientX
      const startY = startEvt.clientY
      let dragged = false

      const onMove = (e: PointerEvent) => {
        if (!dragged && Math.hypot(e.clientX - startX, e.clientY - startY) > 10) {
          dragged = true
        }
        if (!dragged) return
        const pt = screenToWorldRef.current(e.clientX, e.clientY)
        if (pt) {
          setDragPreview({ slotIndex: slotIdx, stratagemId, worldX: pt.x, worldY: pt.y })
        } else {
          setDragPreview(null)
        }
      }

      const onUp = (e: PointerEvent) => {
        window.removeEventListener('pointermove', onMove)
        window.removeEventListener('pointerup', onUp)
        window.removeEventListener('pointercancel', onUp)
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
      window.addEventListener('pointercancel', onUp)
    },
    [issueCardPlay],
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
        <p>Dropping orbital pods &amp; baking 96×64 WFC sector...</p>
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
        armedSlot={armedSlot}
        onTapWorld={handleTapWorld}
        canvasRefOut={canvasRef}
        screenToWorldRef={screenToWorldRef}
      />
      <HudOverlay
        state={hudState}
        sector={sector}
        cameraRef={cameraRef}
        canvasRef={canvasRef}
        theme={theme}
        chassis={chassis}
        paused={paused}
        zoom={zoom}
        armedSlot={armedSlot}
        dragPreview={dragPreview}
        onSelectTheme={setTheme}
        onSelectChassis={setChassis}
        onTogglePause={() => setPaused((p) => !p)}
        onCycleZoom={() => setZoom((z) => (z === 1.5 ? 2 : z === 2 ? 3 : 1.5))}
        onRestart={() => setSeed((s) => s + 1)}
        onArmSlot={setArmedSlot}
        onStartCardDrag={handleStartCardDrag}
        onPeekMinimap={handlePeekMinimap}
      />
    </main>
  )
}
