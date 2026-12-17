import { memo, useEffect, useMemo, useRef } from 'react'
import {
  LEAF_2D,
  LEAF_UI,
  UI_ASSET_PATHS,
  type BiomeEntry,
  type HotfCatalog,
  type RosterUnitEntry,
} from '../catalog'
import { FOG_EXPLORED, FOG_UNEXPLORED, FOG_VISIBLE } from '../sim/fogOfWar'
import { resolveMissionQuests } from '../sim/quests'
import { isSectorWalkable, MAP_TILES_H, MAP_TILES_W, TILE_PX, WORLD_H, WORLD_W, type GeneratedSector } from '../sim/sectorGen'
import { ENEMY_FRONT_BY_THEME, isWorldPxExplored, resolveHeroThrowInfo, type HeroesFallState, type SimUnit } from '../sim/step'
import { CHASSIS_BY_ID, clampStratagemTarget, HERO_CHASSIS, STRATAGEM_BY_ID, type StratagemId } from '../sim/stratagems'
import { POI_NAMES } from '../ui/poiNames'
import {
  buildPixelCursorCss,
  drawPixelCircle,
  drawPixelDashedLine,
  drawPixelDitherDisc,
  drawPixelEllipse,
  drawPixelLine,
  drawPixelParabola,
  drawPixelReticle,
  useSpriteBatch,
} from '../spriteCache'
import {
  playBossCrackSfx,
  playExplosionSfx,
  playHeroHitSfx,
  playKillstreakSfx,
  playMarchOrderSfx,
  playStratagemCastSfx,
  playStratagemImpactSfx,
} from '../audio'
import { drawJuicyStratagemBeacon, drawPixelLightning, StratagemVfxSystem } from './stratagemVfx'
import { bakeSectorTerrain } from './terrainBaker'

export type DesktopCursorAction = 'default' | 'move' | 'attack' | 'ability' | 'terminal' | 'invalid'

export interface DragTargetPreview {
  readonly slotIndex: number | null
  readonly specialId?: string
  readonly stratagemId: StratagemId
  readonly worldX: number
  readonly worldY: number
  readonly zoneAnchor?: { readonly x: number; readonly y: number; readonly radiusPx: number; readonly label: string }
}

interface BattleCanvasProps {
  readonly catalog: HotfCatalog
  readonly biome: BiomeEntry
  readonly sector: GeneratedSector
  readonly stateRef: React.MutableRefObject<HeroesFallState>
  readonly localSeatIndex?: number
  readonly cameraRef: React.MutableRefObject<{ x: number; y: number; zoom: number; shake: number; manualUntil: number }>
  readonly dragPreview: DragTargetPreview | null
  readonly armedStratagemId?: StratagemId | null
  readonly armedZoneAnchor?: DragTargetPreview['zoneAnchor']
  readonly paused?: boolean
  readonly tutorialStep?: number | null
  readonly onTapWorld: (wx: number, wy: number) => void
  readonly onRightClickWorld?: (wx: number, wy: number) => void
  readonly onHoverWorldChange?: (pt: { x: number; y: number } | null) => void
  readonly onJoystickChange?: (dx: number, dy: number) => void
  readonly canvasRefOut: React.MutableRefObject<HTMLCanvasElement | null>
  readonly screenToWorldRef: React.MutableRefObject<(clientX: number, clientY: number) => { x: number; y: number } | null>
}

export function collectBattleAssetRefs(
  catalog: HotfCatalog,
  biome: BiomeEntry,
  sector: GeneratedSector,
): {
  readonly refs2d: ReadonlyArray<{ readonly leafId: string; readonly path: string }>
  readonly refsUi: ReadonlyArray<{ readonly leafId: string; readonly path: string }>
} {
  const paths = new Set<string>([
    biome.atlas,
    biome.hazardAnim,
    biome.bridgeH,
    biome.bridgeV,
    biome.ramps.N,
    biome.ramps.S,
    biome.ramps.E,
    biome.ramps.W,
    'vfx/fx-explosion-sm.png',
    'vfx/fx-explosion-lg.png',
    'vfx/fx-psi-burst.png',
    'vfx/fx-hitscan-spark.png',
  ])
  for (const p of sector.props) paths.add(p.sheet)
  for (const oid of ['neutral-watchtower', 'neutral-medpad', 'risen-husk', 'mineral-gold']) {
    const o = catalog.objectsById.get(oid)
    if (o) paths.add(o.sheet)
  }
  for (const bid of [
    'eldritch-monolith',
    'eldritch-obelisk',
    'eldritch-reliquary',
    'kraxen-spire',
    'kraxen-colony',
    'vanguard-refinery',
    'vanguard-turret',
  ]) {
    const b = catalog.buildingsById.get(bid)
    if (b?.stateSheet) paths.add(b.stateSheet)
  }
  const front = ENEMY_FRONT_BY_THEME[biome.theme]
  const neededUnits = [
    ...HERO_CHASSIS.map((h) => h.spriteId),
    'V02', 'V04', 'V12', 'V16', 'V17', 'S12', 'S16',
    'E01', 'E02', 'E03', 'E04', 'E05', 'E06', 'E07', 'E08', 'E09', 'E10',
    ...Object.values(front.troopSpriteMap),
    ...front.bosses,
    'K01', 'K04', 'K05', 'K10', 'K14', 'K17', 'K19', 'K20',
  ]
  for (const uid of neededUnits) {
    const u = catalog.unitsById.get(uid)
    if (!u) continue
    paths.add(u.sheet)
    if (u.hullSheet) paths.add(u.hullSheet)
    if (u.turretSheet) paths.add(u.turretSheet)
    if (u.shadowSheet) paths.add(u.shadowSheet)
  }
  return {
    refs2d: [...paths].map((path) => ({ leafId: LEAF_2D, path })),
    refsUi: UI_ASSET_PATHS.map((path) => ({ leafId: LEAF_UI, path })),
  }
}

interface RenderFx {
  kind: 'nova' | 'explosion-lg' | 'explosion-sm' | 'rail' | 'emp' | 'text'
  x: number
  y: number
  radius: number
  text?: string
  age: number
  duration: number
}

const ELDRITCH_FALLBACK: Readonly<Record<string, string>> = {
  E01: 'K01',
  E02: 'K04',
  E03: 'K05',
  E04: 'K10',
  E05: 'K20',
  E06: 'K19',
  E07: 'K14',
  E08: 'K17',
  E09: 'K25',
  E10: 'K26',
}

const BUILDING_FALLBACK: Readonly<Record<string, string>> = {
  'eldritch-monolith': 'kraxen-spire',
  'eldritch-obelisk': 'kraxen-colony',
  'eldritch-reliquary': 'kraxen-spawner',
  'eldritch-conduit': 'kraxen-cyst',
}

/** Short uppercase tag for a lethal beacon, e.g. "500kg Nova" -> "NOVA", "Tesla Coil" -> "TESLA". */
function beaconTag(shortName: string): string {
  const word = shortName.split(/\s+/).find((w) => !/\d/.test(w)) ?? shortName
  return word.toUpperCase()
}

const TAG_WIDTH_CACHE = new Map<string, number>()

/** Crisp pixel-art badge with 1px outline, centered above a beacon or range rim. */
function drawPixelTag(
  ctx: CanvasRenderingContext2D,
  cx: number,
  by: number,
  text: string,
  textColor: string,
  borderColor: string,
  bgColor = 'rgba(6, 8, 14, 0.9)',
): void {
  ctx.font = 'bold 6px monospace'
  let w = TAG_WIDTH_CACHE.get(text)
  if (w === undefined) {
    w = Math.ceil(ctx.measureText(text).width) + 6
    if (TAG_WIDTH_CACHE.size >= 128) TAG_WIDTH_CACHE.clear()
    TAG_WIDTH_CACHE.set(text, w)
  }
  const h = 9
  const x = Math.round(cx - w / 2)
  const y = Math.round(by - h)
  ctx.fillStyle = bgColor
  ctx.fillRect(x, y, w, h)
  // 1px crisp pixel frame (corner-clipped for retro chamfer)
  ctx.fillStyle = borderColor
  ctx.fillRect(x + 1, y, w - 2, 1)
  ctx.fillRect(x + 1, y + h - 1, w - 2, 1)
  ctx.fillRect(x, y + 1, 1, h - 2)
  ctx.fillRect(x + w - 1, y + 1, 1, h - 2)
  ctx.fillStyle = textColor
  ctx.textBaseline = 'middle'
  ctx.fillText(text, x + 3, y + h / 2 + 0.5)
  ctx.textBaseline = 'alphabetic'
}

/** Tiny pixel-art tag with the calldown timer, centered above a beacon. Lethal beacons add a red tag. */
function drawBeaconPill(ctx: CanvasRenderingContext2D, cx: number, by: number, ticksLeft: number, tag: string | null): void {
  const text = tag ? `${tag} ${(ticksLeft / 30).toFixed(1)}s` : `${(ticksLeft / 30).toFixed(1)}s`
  drawPixelTag(
    ctx,
    cx,
    by,
    text,
    tag ? '#ff9aa2' : '#d8f8ff',
    tag ? 'rgba(255, 77, 90, 0.92)' : 'rgba(95, 231, 255, 0.55)',
    tag ? 'rgba(48, 6, 12, 0.92)' : 'rgba(6, 8, 14, 0.85)',
  )
}

function ringTierFor(u: RosterUnitEntry): 'sel-sm' | 'sel-md' | 'sel-lg' {
  const m = Math.max(u.cellW, u.cellH)
  if (m >= 20) return 'sel-lg'
  if (m >= 15) return 'sel-md'
  return 'sel-sm'
}

export const BattleCanvas = memo(function BattleCanvas({
  catalog,
  biome,
  sector,
  stateRef,
  localSeatIndex = 0,
  cameraRef,
  dragPreview,
  armedStratagemId = null,
  armedZoneAnchor,
  paused = false,
  tutorialStep = null,
  onTapWorld,
  onRightClickWorld,
  onHoverWorldChange,
  onJoystickChange,
  canvasRefOut,
  screenToWorldRef,
}: BattleCanvasProps) {
  const localSeatRef = useRef(localSeatIndex)
  localSeatRef.current = localSeatIndex
  const localCanvasRef = useRef<HTMLCanvasElement | null>(null)
  const rightDragActiveRef = useRef(false)
  const lastRightMoveMsRef = useRef(0)
  const joyRef = useRef<{
    pointerId: number
    baseX: number
    baseY: number
    curX: number
    curY: number
    active: boolean
    movedPx: number
    startMs: number
  } | null>(null)
  const bakedTerrainRef = useRef<HTMLCanvasElement | null>(null)
  const fogCanvasRef = useRef<HTMLCanvasElement | null>(null)
  const fogImgDataRef = useRef<ImageData | null>(null)
  const fogLastBufRef = useRef<Uint8Array | null>(null)
  const damageVigCanvasRef = useRef<HTMLCanvasElement | null>(null)
  const liveIdsRef = useRef<Set<number>>(new Set())
  const renderQueueRef = useRef<
    Array<
      | { readonly y: number; readonly kind: 0; readonly prop: GeneratedSector['props'][number] }
      | { readonly y: number; readonly kind: 1; readonly husk: HeroesFallState['husks'][number] }
      | { readonly y: number; readonly kind: 2; readonly structure: HeroesFallState['structures'][number] }
      | { readonly y: number; readonly kind: 3; readonly unit: SimUnit }
      | { readonly y: number; readonly kind: 4; readonly unit: SimUnit; readonly ux: number; readonly uy: number }
    >
  >([])
  const ctx2dRef = useRef<CanvasRenderingContext2D | null>(null)
  const hudRectCacheRef = useRef<{
    ts: number
    dockR: { left: number; right: number; top: number; bottom: number } | null
    bossR: { left: number; right: number; top: number; bottom: number } | null
    questR: { left: number; right: number; top: number; bottom: number } | null
    radarR: { left: number; right: number; top: number; bottom: number } | null
  }>({ ts: 0, dockR: null, bossR: null, questR: null, radarR: null })
  const fxRef = useRef<RenderFx[]>([])
  const stratVfxRef = useRef<StratagemVfxSystem>(new StratagemVfxSystem())
  const pingsRef = useRef<Array<{ x: number; y: number; age: number }>>([])
  const lastEventFrameRef = useRef<number>(-1)
  const lastProcessedEventsRef = useRef<HeroesFallState['events'] | null>(null)
  const reducedMotionRef = useRef<boolean>(
    typeof window !== 'undefined' && Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches),
  )
  const hitStopUntilRef = useRef<number>(0)
  const camKickRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 })
  const lastDustMsRef = useRef<number>(0)
  const lastHeroDmgFrameRef = useRef<number>(-1)
  const streakRef = useRef<{
    kills: number
    expiresAt: number
    lastTotalSlain: number
    bannerText: string | null
    bannerColor: string
    bannerAge: number
    bannerDuration: number
    lastTier: number
  }>({
    kills: 0,
    expiresAt: 0,
    lastTotalSlain: 0,
    bannerText: null,
    bannerColor: '#ffd24c',
    bannerAge: 0,
    bannerDuration: 1.45,
    lastTier: 0,
  })
  const unitPoseRef = useRef<
    Map<number, { x: number; y: number; lastSimX: number; lastSimY: number; stillMs: number }>
  >(new Map())
  const dragPreviewRef = useRef(dragPreview)
  dragPreviewRef.current = dragPreview
  const armedStratagemRef = useRef<{
    readonly stratagemId: StratagemId | null
    readonly zoneAnchor?: DragTargetPreview['zoneAnchor']
  }>({ stratagemId: armedStratagemId, zoneAnchor: armedZoneAnchor })
  armedStratagemRef.current = { stratagemId: armedStratagemId, zoneAnchor: armedZoneAnchor }
  const pausedPropRef = useRef(paused)
  pausedPropRef.current = paused

  // Clear stuck virtual thumbstick whenever game pauses or window loses focus!
  useEffect(() => {
    const clearStick = () => {
      if (joyRef.current) {
        joyRef.current = null
        onJoystickChange?.(0, 0)
      }
      rightDragActiveRef.current = false
    }
    if (paused) clearStick()
    window.addEventListener('blur', clearStick)
    return () => window.removeEventListener('blur', clearStick)
  }, [paused, onJoystickChange])
  const hoverWorldRef = useRef<{ x: number; y: number } | null>(null)
  const lastCursorActionRef = useRef<DesktopCursorAction | null>(null)
  const tutorialStepRef = useRef(tutorialStep)
  tutorialStepRef.current = tutorialStep

  // Offscreen Bayer-dither pattern for crisp 16-bit Explored Fog of War (Bos Wars / Warcraft II style!)
  const ditherPatternRef = useRef<CanvasPattern | null>(null)
  useEffect(() => {
    const p = document.createElement('canvas')
    p.width = 4
    p.height = 4
    const pctx = p.getContext('2d')!
    // 50% crisp checkerboard dark indigo tint — keeps terrain crystal clear with retro crunch!
    pctx.fillStyle = 'rgba(10, 12, 26, 0.72)'
    for (let y = 0; y < 4; y++) {
      for (let x = 0; x < 4; x++) {
        if (((x + y) & 1) === 0) pctx.fillRect(x, y, 1, 1)
      }
    }
    pctx.fillStyle = 'rgba(10, 12, 26, 0.34)'
    for (let y = 0; y < 4; y++) {
      for (let x = 0; x < 4; x++) {
        if (((x + y) & 1) === 1) pctx.fillRect(x, y, 1, 1)
      }
    }
    ditherPatternRef.current = pctx.createPattern(p, 'repeat')
  }, [])

  const { refs2d: assetRefs2d, refsUi: assetRefsUi } = useMemo(
    () => collectBattleAssetRefs(catalog, biome, sector),
    [biome, sector, catalog],
  )

  const imgs2d = useSpriteBatch(assetRefs2d)
  const imgsUi = useSpriteBatch(assetRefsUi)
  const imgs2dRef = useRef(imgs2d)
  imgs2dRef.current = imgs2d
  const imgsUiRef = useRef(imgsUi)
  imgsUiRef.current = imgsUi

  useEffect(() => {
    const atlas = imgs2d.get(biome.atlas)
    if (!atlas) {
      bakedTerrainRef.current = null
      return
    }
    bakedTerrainRef.current = bakeSectorTerrain(
      sector,
      atlas,
      {
        N: imgs2d.get(biome.ramps.N),
        S: imgs2d.get(biome.ramps.S),
        E: imgs2d.get(biome.ramps.E),
        W: imgs2d.get(biome.ramps.W),
      },
      imgs2d.get(biome.bridgeH) ?? null,
      imgs2d.get(biome.bridgeV) ?? null,
    )
  }, [sector, biome, imgs2d])

  // Expose screen -> world transform for Clash Royale drag-and-drop card targeting
  useEffect(() => {
    screenToWorldRef.current = (clientX: number, clientY: number) => {
      const canvas = localCanvasRef.current
      if (!canvas) return null
      const rect = canvas.getBoundingClientRect()
      if (clientX < rect.left || clientX > rect.right || clientY < rect.top || clientY > rect.bottom) {
        return null
      }
      const cam = cameraRef.current
      const viewW = canvas.width / cam.zoom
      const viewH = canvas.height / cam.zoom
      const sx = ((clientX - rect.left) / rect.width) * canvas.width
      const sy = ((clientY - rect.top) / rect.height) * canvas.height
      const wx = Math.max(8, Math.min(WORLD_W - 8, cam.x - viewW / 2 + sx / cam.zoom))
      const wy = Math.max(8, Math.min(WORLD_H - 8, cam.y - viewH / 2 + sy / cam.zoom))
      return { x: Math.round(wx), y: Math.round(wy) }
    }
  }, [cameraRef, screenToWorldRef])

  // Track OS prefers-reduced-motion dynamically so canvas shake, kick, hit-stop, and screen flashes honor it immediately.
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)')
    reducedMotionRef.current = mq.matches
    const onChange = (ev: MediaQueryListEvent) => {
      reducedMotionRef.current = ev.matches
    }
    mq.addEventListener?.('change', onChange)
    return () => mq.removeEventListener?.('change', onChange)
  }, [])

  // Sync canvas backing size via ResizeObserver (zero synchronous clientWidth/clientHeight reflow inside rAF!)
  useEffect(() => {
    const canvas = localCanvasRef.current
    const parent = canvas?.parentElement
    if (!canvas || !parent) return
    const syncSize = () => {
      const w = Math.max(320, Math.floor(parent.clientWidth))
      const h = Math.max(240, Math.floor(parent.clientHeight))
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w
        canvas.height = h
      }
    }
    syncSize()
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(syncSize)
      ro.observe(parent)
      return () => ro.disconnect()
    }
    window.addEventListener('resize', syncSize)
    return () => window.removeEventListener('resize', syncSize)
  }, [])

  // Main 60/120 FPS Render Loop (render-only floats/interpolation/shake — never touches sim state!)
  useEffect(() => {
    let raf = 0
    let last = performance.now()

    const render = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000)
      last = now

      const canvas = localCanvasRef.current
      if (!canvas) {
        raf = requestAnimationFrame(render)
        return
      }
      canvasRefOut.current = canvas

      if (canvas.width < 320 || canvas.height < 240) {
        const parent = canvas.parentElement
        if (parent) {
          canvas.width = Math.max(320, Math.floor(parent.clientWidth))
          canvas.height = Math.max(240, Math.floor(parent.clientHeight))
        }
      }

      const st = stateRef.current
      const cam = cameraRef.current
      const m2 = imgs2dRef.current
      const mui = imgsUiRef.current

      // Clear render-only FX & smoothed unit poses when a new sector/hero session starts at frame 0
      const simAdvanced = st.frame !== lastEventFrameRef.current
      if (st.frame < lastEventFrameRef.current) {
        fxRef.current = []
        stratVfxRef.current.clear()
        pingsRef.current = []
        unitPoseRef.current.clear()
        lastEventFrameRef.current = -1
        lastProcessedEventsRef.current = null
        hitStopUntilRef.current = 0
        camKickRef.current = { x: 0, y: 0 }
        lastHeroDmgFrameRef.current = -1
        streakRef.current = {
          kills: 0,
          expiresAt: 0,
          lastTotalSlain: st.totalEldritchSlain,
          bannerText: null,
          bannerColor: '#ffd24c',
          bannerAge: 0,
          bannerDuration: 1.45,
          lastTier: 0,
        }
      }

      const reducedMotion = reducedMotionRef.current
      const inHitStop = !reducedMotion && now < hitStopUntilRef.current
      const fxDt = inHitStop ? dt * 0.12 : dt

      // Smooth render-only interpolation for units (reuses a single liveIds Set — zero per-frame Set allocation!)
      const poses = unitPoseRef.current
      const liveIds = liveIdsRef.current
      liveIds.clear()
      const smoothFactor = 1 - Math.exp(-fxDt * 24)
      for (const u of st.units) {
        liveIds.add(u.id)
        const tx = u.xFx / 256
        const ty = u.yFx / 256
        let pose = poses.get(u.id)
        if (!pose) {
          pose = { x: tx, y: ty, lastSimX: tx, lastSimY: ty, stillMs: 250 }
          poses.set(u.id, pose)
        } else {
          if (simAdvanced) {
            const smx = tx - pose.lastSimX
            const smy = ty - pose.lastSimY
            pose.lastSimX = tx
            pose.lastSimY = ty
            if (smx * smx + smy * smy > 0.0144) pose.stillMs = 0
          }
          const dxp = tx - pose.x
          const dyp = ty - pose.y
          const distSq = dxp * dxp + dyp * dyp
          if (distSq > 576 || distSq < 0.0036) {
            pose.x = tx
            pose.y = ty
          } else {
            pose.x += dxp * smoothFactor
            pose.y += dyp * smoothFactor
          }
          if (distSq < 0.0196) {
            pose.stillMs = Math.min(500, pose.stillMs + fxDt * 1000)
          }
        }
      }
      if (poses.size > liveIds.size) {
        for (const id of poses.keys()) {
          if (!liveIds.has(id)) poses.delete(id)
        }
      }

      const applyDirectionalKick = (ex: number, ey: number, strength: number) => {
        if (reducedMotion) return
        const dx = cam.x - ex
        const dy = cam.y - ey
        const len = Math.max(1, Math.hypot(dx, dy))
        camKickRef.current.x += (dx / len) * strength
        camKickRef.current.y += (dy / len) * strength
      }

      // Ingest new sim events (including rollback-added delta events on an already-rendered frame!)
      const stratVfx = stratVfxRef.current
      const hasNewEvents = st.events !== lastProcessedEventsRef.current && st.events.length > 0
      if (st.frame !== lastEventFrameRef.current || hasNewEvents) {
        lastEventFrameRef.current = st.frame
        if (hasNewEvents) {
          lastProcessedEventsRef.current = st.events
        }
        for (const ev of hasNewEvents ? st.events : []) {
          const upperText = ev.text ? ev.text.toUpperCase() : ''
          if (ev.kind === 'stratagem-cast' && ev.stratagemId) {
            stratVfx.spawnThrownOrb(ev.fromX ?? ev.x, ev.fromY ?? ev.y, ev.x, ev.y, ev.stratagemId)
            playStratagemCastSfx(ev.stratagemId)
          } else if (ev.stratagemId) {
            const shakeAmt = stratVfx.spawnImpact(ev.stratagemId, ev.x, ev.y, ev.radius ?? 32)
            cam.shake = Math.max(cam.shake, shakeAmt)
            if (ev.stratagemId === 'hellbomb-nuke' || ev.stratagemId === 'micro-nova' || ev.stratagemId === 'railcannon') {
              hitStopUntilRef.current = Math.max(hitStopUntilRef.current, now + (ev.stratagemId === 'hellbomb-nuke' ? 46 : 32))
              applyDirectionalKick(ev.x, ev.y, ev.stratagemId === 'hellbomb-nuke' ? 7 : 4.5)
            }
            playStratagemImpactSfx(ev.stratagemId)
          } else if (ev.kind === 'nova-blast') {
            cam.shake = Math.max(cam.shake, 9)
            hitStopUntilRef.current = Math.max(hitStopUntilRef.current, now + 34)
            applyDirectionalKick(ev.x, ev.y, 4.5)
            fxRef.current.push({ kind: 'nova', x: ev.x, y: ev.y, radius: ev.radius ?? 46, age: 0, duration: 0.72 })
            playExplosionSfx('lg')
          } else if (ev.kind === 'rail-beam') {
            cam.shake = Math.max(cam.shake, 6)
            hitStopUntilRef.current = Math.max(hitStopUntilRef.current, now + 28)
            applyDirectionalKick(ev.x, ev.y, 3.5)
            fxRef.current.push({ kind: 'rail', x: ev.x, y: ev.y, radius: 18, age: 0, duration: 0.45 })
          } else if (ev.kind === 'emp-ring') {
            fxRef.current.push({ kind: 'emp', x: ev.x, y: ev.y, radius: ev.radius ?? 44, age: 0, duration: 0.7 })
          } else if (ev.kind === 'monolith-down') {
            cam.shake = Math.max(cam.shake, 11)
            hitStopUntilRef.current = Math.max(hitStopUntilRef.current, now + 44)
            applyDirectionalKick(ev.x, ev.y, 6)
            stratVfx.spawnCombatBurst(ev.x, ev.y, 'monolith-down')
            fxRef.current.push({ kind: 'explosion-lg', x: ev.x, y: ev.y, radius: 22, age: 0, duration: 0.52 })
            playExplosionSfx('monolith')
          } else if (ev.kind === 'explosion-lg') {
            const isBossKill = upperText.includes('SLAIN') || upperText.includes('APEX') || upperText.includes('COLOSSAL')
            cam.shake = Math.max(cam.shake, isBossKill ? 12 : 4.5)
            if (isBossKill) {
              hitStopUntilRef.current = Math.max(hitStopUntilRef.current, now + 48)
              applyDirectionalKick(ev.x, ev.y, 6.5)
              stratVfx.spawnCombatBurst(ev.x, ev.y, 'monolith-down')
              playExplosionSfx('boss')
            } else {
              stratVfx.spawnCombatBurst(ev.x, ev.y, 'kill-lg')
              playExplosionSfx('lg')
            }
            fxRef.current.push({ kind: 'explosion-lg', x: ev.x, y: ev.y, radius: 20, age: 0, duration: 0.45 })
          } else if (ev.kind === 'explosion-sm') {
            stratVfx.spawnCombatBurst(ev.x, ev.y, 'kill-sm')
            fxRef.current.push({ kind: 'explosion-sm', x: ev.x, y: ev.y, radius: 12, age: 0, duration: 0.3 })
            playExplosionSfx('sm')
          }
          if (upperText.includes('CRACKED') || upperText.includes('SHIELD BROKEN') || upperText.includes('SHATTER')) {
            cam.shake = Math.max(cam.shake, 7)
            hitStopUntilRef.current = Math.max(hitStopUntilRef.current, now + 32)
            stratVfx.spawnCombatBurst(ev.x, ev.y, 'boss-crack')
            playBossCrackSfx()
          }
          if (ev.text) {
            const suppressRoutine =
              /^(SQUAD|MARINES|SENTRY|TESLA|TANK|TURRET|POD) DROPPED$/i.test(ev.text.trim()) ||
              /^REINFORCED$/i.test(ev.text.trim())
            if (!suppressRoutine) {
              fxRef.current.push({ kind: 'text', x: ev.x, y: ev.y - 14, radius: 0, text: ev.text, age: 0, duration: 1.55 })
            }
          }
        }

        // Render-only Killstreak Momentum detector (tracks rapid eldritch purges without touching sim!)
        const sr = streakRef.current
        const killDelta = st.totalEldritchSlain - sr.lastTotalSlain
        sr.lastTotalSlain = st.totalEldritchSlain
        if (killDelta > 0 && st.phase !== 'victory' && st.phase !== 'defeat') {
          if (now > sr.expiresAt) {
            sr.kills = killDelta
            sr.lastTier = 0
          } else {
            sr.kills += killDelta
          }
          sr.expiresAt = now + 2900
          const nextTier: 0 | 1 | 2 | 3 | 4 =
            sr.kills >= 12 ? 4 : sr.kills >= 8 ? 3 : sr.kills >= 5 ? 2 : sr.kills >= 3 ? 1 : 0
          if (nextTier > sr.lastTier && nextTier !== 0) {
            sr.lastTier = nextTier
            sr.bannerAge = 0
            sr.bannerDuration = 1.6
            if (nextTier === 1) {
              sr.bannerText = `TRIPLE PURGE · x${sr.kills}`
              sr.bannerColor = '#56f2ff'
            } else if (nextTier === 2) {
              sr.bannerText = `MULTI-PURGE · x${sr.kills}`
              sr.bannerColor = '#ffd24c'
            } else if (nextTier === 3) {
              sr.bannerText = `OBLITERATION · x${sr.kills}`
              sr.bannerColor = '#ff9642'
            } else {
              sr.bannerText = `ORBITAL DOMINANCE · x${sr.kills}`
              sr.bannerColor = '#ff5ca8'
            }
            playKillstreakSfx(nextTier)
          }
        }
      }

      // Update render-only FX, juicy Stratagem particles & pings (freeze cleanly while paused so streaks/VFX never expire!)
      if (pausedPropRef.current) {
        if (streakRef.current.kills > 0) {
          streakRef.current.expiresAt += dt * 1000
        }
      } else {
        stratVfx.update(fxDt, (s) => {
          cam.shake = Math.max(cam.shake, s)
        })
        // Zero-allocation in-place compaction for render FX & ground pings
        const fxList = fxRef.current
        let fxWrite = 0
        for (let i = 0; i < fxList.length; i++) {
          const f = fxList[i]!
          f.age += fxDt
          if (f.age < f.duration) fxList[fxWrite++] = f
        }
        fxList.length = fxWrite

        const pingList = pingsRef.current
        let pingWrite = 0
        for (let i = 0; i < pingList.length; i++) {
          const p = pingList[i]!
          p.age += dt
          if (p.age < 0.65) pingList[pingWrite++] = p
        }
        pingList.length = pingWrite
        if (streakRef.current.bannerText) {
          streakRef.current.bannerAge += dt
          if (streakRef.current.bannerAge >= streakRef.current.bannerDuration) {
            streakRef.current.bannerText = null
          }
        }
        cam.shake = Math.max(0, cam.shake - dt * 22)
        const kickDecay = Math.exp(-dt * 14)
        camKickRef.current.x *= kickDecay
        camKickRef.current.y *= kickDecay
      }

      // Smart Hero Camera tracking (tracks smoothed local Hero pose for zero camera-vs-unit shimmer!)
      const mySeatIdx = localSeatRef.current
      const p0Seat = st.seats[mySeatIdx] ?? st.seats[0]
      const p0Hero = p0Seat ? st.units.find((u) => u.id === p0Seat.heroUnitId) : null
      if (p0Hero) {
        // Trigger crisp local Hero hit sound + micro-jolt on fresh damage
        if (p0Hero.lastDamagedFrame > lastHeroDmgFrameRef.current && st.frame - p0Hero.lastDamagedFrame <= 4) {
          lastHeroDmgFrameRef.current = p0Hero.lastDamagedFrame
          cam.shake = Math.max(cam.shake, 3.2)
          playHeroHitSfx()
        }
        // Subtle grounded pixel footstep dust while Hero is marching
        const hp = poses.get(p0Hero.id)
        const heroMoving = hp ? hp.stillMs < 110 : false
        if (heroMoving && !p0Hero.isAir && now - lastDustMsRef.current >= 185) {
          lastDustMsRef.current = now
          const dustCol =
            biome.theme === 'tundra'
              ? '#c8e4f5'
              : biome.theme === 'volcanic'
                ? '#785a50'
                : biome.theme === 'desert'
                  ? '#d8be86'
                  : '#98a684'
          stratVfx.spawnFootstepDust(hp ? hp.x : p0Hero.xFx / 256, hp ? hp.y : p0Hero.yFx / 256, dustCol)
        }
      }
      if (p0Hero && now > cam.manualUntil) {
        const hp = poses.get(p0Hero.id)
        const hx = hp ? hp.x : p0Hero.xFx / 256
        const hy = hp ? hp.y : p0Hero.yFx / 256
        const camBlend = 1 - Math.exp(-dt * 6)
        cam.x += (hx - cam.x) * camBlend
        cam.y += (hy - cam.y) * camBlend
      }

      const viewW = canvas.width / cam.zoom
      const viewH = canvas.height / cam.zoom
      cam.x = Math.max(Math.min(WORLD_W / 2, viewW / 2), Math.min(Math.max(WORLD_W / 2, WORLD_W - viewW / 2), cam.x))
      cam.y = Math.max(Math.min(WORLD_H / 2, viewH / 2), Math.min(Math.max(WORLD_H / 2, WORLD_H - viewH / 2), cam.y))

      const snapPx = (v: number) => Math.round(v * cam.zoom) / cam.zoom
      const shakePower =
        !reducedMotion && cam.shake > 0.2 ? Math.min(12, cam.shake * (0.75 + Math.min(0.6, cam.shake / 14))) : 0
      const shakeX = shakePower > 0 ? snapPx((Math.sin(now * 0.095) * shakePower) / cam.zoom) : 0
      const shakeY = shakePower > 0 ? snapPx((Math.cos(now * 0.127) * shakePower) / cam.zoom) : 0
      const kickX = reducedMotion ? 0 : camKickRef.current.x / cam.zoom
      const kickY = reducedMotion ? 0 : camKickRef.current.y / cam.zoom
      const ox = snapPx(cam.x - viewW / 2 + kickX) + shakeX
      const oy = snapPx(cam.y - viewH / 2 + kickY) + shakeY

      let ctx = ctx2dRef.current
      if (!ctx || ctx.canvas !== canvas) {
        ctx = canvas.getContext('2d', { alpha: false })!
        ctx2dRef.current = ctx
      }
      ctx.imageSmoothingEnabled = false
      ctx.fillStyle = '#090b12'
      ctx.fillRect(0, 0, canvas.width, canvas.height)

      ctx.save()
      ctx.scale(cam.zoom, cam.zoom)
      ctx.translate(-ox, -oy)

      // Clamp visible world viewport slice so mobile GPU only blits on-screen pixels (saves ~80% fill-rate at zoom 2x!)
      const visX0 = Math.max(0, Math.floor(ox))
      const visY0 = Math.max(0, Math.floor(oy))
      const visX1 = Math.min(WORLD_W, Math.ceil(ox + viewW))
      const visY1 = Math.min(WORLD_H, Math.ceil(oy + viewH))
      const visW = Math.max(0, visX1 - visX0)
      const visH = Math.max(0, visY1 - visY0)

      // 1. Pre-baked WFC + Wang-16 Terrain + Bridge Shadows + Landmark Pads (visible slice only!)
      if (bakedTerrainRef.current) {
        if (visW > 0 && visH > 0) {
          ctx.drawImage(bakedTerrainRef.current, visX0, visY0, visW, visH, visX0, visY0, visW, visH)
        }
      } else {
        ctx.fillStyle = '#1f2e22'
        ctx.fillRect(visX0, visY0, visW, visH)
      }

      // 2. Animated 3-frame hazard water/lava/ice shimmer
      const hazImg = m2.get(biome.hazardAnim)
      if (hazImg) {
        const animRow = Math.floor((now / 1000) * 3.5) % 3
        for (const ht of sector.hazardTiles) {
          const xPx = ht.tx * TILE_PX
          const yPx = ht.ty * TILE_PX
          if (xPx + 8 < ox || xPx > ox + viewW || yPx + 8 < oy || yPx > oy + viewH) continue
          const fRow = (animRow + ((ht.tx + ht.ty) & 1)) % 3
          ctx.drawImage(hazImg, ht.variant * TILE_PX, fRow * TILE_PX, TILE_PX, TILE_PX, xPx, yPx, TILE_PX, TILE_PX)
        }
      }

      // 3. Persistent Battlefield Decals + Environmental Storytelling Breadcrumbs (HD2 POI & Kill-Box Telegraphing!)
      for (const sm of sector.storyMarkers) {
        if (sm.x + 12 < ox || sm.x - 12 > ox + viewW || sm.y + 12 < oy || sm.y - 12 > oy + viewH) continue
        if (sm.kind === 'fallen-trooper') {
          // Fallen Vanguard trooper silhouette + dark scorch (telegraphs Monolith kill-box ahead!)
          ctx.fillStyle = 'rgba(18, 12, 16, 0.65)'
          ctx.fillRect(sm.x - 5, sm.y - 1, 10, 4)
          ctx.fillStyle = '#48607e'
          ctx.fillRect(sm.x - 4, sm.y - 2, 6, 3)
          ctx.fillStyle = '#82b6e6'
          ctx.fillRect(sm.x - 2, sm.y - 2, 3, 2)
          ctx.fillStyle = '#d8e8ff'
          ctx.fillRect(sm.x + 2, sm.y - 1, 2, 2)
        } else if (sm.kind === 'wreck-scorch') {
          ctx.fillStyle = 'rgba(16, 12, 14, 0.72)'
          ctx.fillRect(sm.x - 7, sm.y - 4, 14, 8)
          ctx.fillStyle = '#383e4a'
          ctx.fillRect(sm.x - 4, sm.y - 2, 6, 4)
          ctx.fillStyle = 'rgba(255, 118, 42, 0.36)'
          ctx.fillRect(sm.x - 1, sm.y - 1, 3, 2)
        } else if (sm.kind === 'ichor-trail') {
          ctx.fillStyle = 'rgba(180, 77, 255, 0.38)'
          ctx.fillRect(sm.x - 4, sm.y - 2, 8, 4)
          ctx.fillStyle = 'rgba(45, 240, 184, 0.34)'
          ctx.fillRect(sm.x - 2, sm.y - 1, 4, 2)
        } else if (sm.kind === 'seaf-signpost') {
          // Amber Vanguard stencil arrow pointing toward SEAF Artillery Site!
          ctx.fillStyle = 'rgba(12, 14, 22, 0.78)'
          ctx.fillRect(sm.x - 4, sm.y - 4, 8, 7)
          ctx.fillStyle = (Math.floor(now / 450) & 1) === 0 ? '#ffd24c' : '#b8861e'
          ctx.fillRect(sm.x - 1, sm.y - 3, 2, 5)
          ctx.fillRect(sm.x - 3, sm.y - 1, 6, 1)
          ctx.fillRect(sm.x - 2, sm.y - 2, 4, 1)
        } else if (sm.kind === 'crystal-flecks') {
          ctx.fillStyle = 'rgba(255, 212, 76, 0.72)'
          ctx.fillRect(sm.x - 2, sm.y - 1, 2, 2)
          ctx.fillStyle = '#fff3b0'
          ctx.fillRect(sm.x + 1, sm.y, 1, 1)
        }
      }

      for (const d of st.decals) {
        if (d.x + 20 < ox || d.x - 20 > ox + viewW || d.y + 20 < oy || d.y - 20 > oy + viewH) continue
        if (d.kind === 'crater-lg') {
          ctx.fillStyle = 'rgba(16, 12, 14, 0.72)'
          ctx.fillRect(d.x - 10, d.y - 6, 20, 12)
          ctx.fillStyle = 'rgba(42, 28, 22, 0.58)'
          ctx.fillRect(d.x - 7, d.y - 4, 14, 8)
          ctx.fillStyle = 'rgba(255, 118, 42, 0.28)'
          ctx.fillRect(d.x - 3, d.y - 2, 6, 4)
        } else if (d.kind === 'crater-sm' || d.kind === 'scorch') {
          ctx.fillStyle = 'rgba(18, 15, 18, 0.56)'
          ctx.fillRect(d.x - 5, d.y - 3, 10, 6)
          ctx.fillStyle = 'rgba(45, 36, 30, 0.48)'
          ctx.fillRect(d.x - 3, d.y - 2, 6, 4)
        } else {
          // Eldritch ichor splatter
          ctx.fillStyle = 'rgba(45, 240, 184, 0.28)'
          ctx.fillRect(d.x - 3, d.y - 2, 6, 4)
          ctx.fillStyle = 'rgba(180, 77, 255, 0.34)'
          ctx.fillRect(d.x - 1, d.y - 1, 3, 2)
        }
      }

      // Extraction Beacon active pulse ring (crisp pixel-art dashed circle)
      if (st.phase === 'extracting') {
        const pulse = 0.5 + 0.5 * Math.sin(now * 0.008)
        const phase = Math.floor(now / 120)
        drawPixelCircle(
          ctx,
          sector.extractionPad.x,
          sector.extractionPad.y,
          44,
          `rgba(255, 210, 76, ${(0.55 + pulse * 0.4).toFixed(2)})`,
          { dashOn: 4, dashOff: 3, phase, shadowColor: 'rgba(6, 8, 14, 0.65)', cardinalTicks: true },
        )
        ctx.font = 'bold 6px monospace'
        ctx.fillStyle = st.extractionArmed ? '#5ee88d' : '#ffd24c'
        const padLabel = st.extractionArmed ? 'HOLD PAD' : POI_NAMES.extraction.toUpperCase()
        ctx.fillText(
          padLabel,
          sector.extractionPad.x - Math.round(padLabel.length * 1.8),
          sector.extractionPad.y - 18,
        )
      }

      // Ground march pings (crisp expanding pixel ripple + animated chevron marker)
      for (const p of pingsRef.current) {
        const pt = Math.min(1, p.age / 0.65)
        const fade = 1 - pt
        drawPixelCircle(
          ctx,
          p.x,
          p.y,
          Math.max(2, Math.round(3 + pt * 11)),
          `rgba(98, 242, 255, ${(fade * 0.85).toFixed(2)})`,
          { dashOn: 3, dashOff: 2 },
        )
        const pImg = mui.get('markers/order-move-ping.png')
        if (pImg) {
          const f = Math.min(3, Math.floor(pt * 4))
          ctx.drawImage(pImg, f * 10, 0, 10, 6, Math.round(p.x - 5), Math.round(p.y - 3), 10, 6)
        }
      }

      // 4. Y-Sorted World Layer: Props + Risen Husks + Structures + Units (zero per-frame closures & reused array!)
      const queue = renderQueueRef.current
      queue.length = 0

      const isVisiblePx = (px: number, py: number) => {
        const tx = Math.max(0, Math.min(MAP_TILES_W - 1, px >> 3))
        const ty = Math.max(0, Math.min(MAP_TILES_H - 1, py >> 3))
        return st.fogLive[ty * MAP_TILES_W + tx] === FOG_VISIBLE
      }
      const isExploredPx = (px: number, py: number) => {
        const tx = Math.max(0, Math.min(MAP_TILES_W - 1, px >> 3))
        const ty = Math.max(0, Math.min(MAP_TILES_H - 1, py >> 3))
        return (st.fogLive[ty * MAP_TILES_W + tx] ?? 0) >= FOG_EXPLORED
      }

      // Biome props (view-culled before enqueue)
      for (const prop of sector.props) {
        if (prop.x + 24 < ox || prop.x - 24 > ox + viewW || prop.y + 24 < oy || prop.y - 24 > oy + viewH) continue
        queue.push({ y: prop.y, kind: 0, prop })
      }

      // Risen Protocol Husks (view-culled + visible in live Fog of War!)
      const huskObj = catalog.objectsById.get('risen-husk')
      const huskImg = huskObj ? m2.get(huskObj.sheet) : undefined
      for (const h of st.husks) {
        if (h.x + 16 < ox || h.x - 16 > ox + viewW || h.y + 16 < oy || h.y - 16 > oy + viewH) continue
        if (!isVisiblePx(h.x, h.y)) continue
        queue.push({ y: h.y, kind: 1, husk: h })
      }

      // Structures (view-culled + fog-culled!)
      for (const s of st.structures) {
        if (s.x + 36 < ox || s.x - 36 > ox + viewW || s.y + 36 < oy || s.y - 36 > oy + viewH) continue
        if (s.team === 'eldritch' && !s.destroyed && !isVisiblePx(s.x, s.y)) continue
        if (s.team !== 'eldritch' && !isExploredPx(s.x, s.y)) continue
        queue.push({ y: s.y, kind: 2, structure: s })
      }

      const drawProp = (prop: GeneratedSector['props'][number]) => {
        const img = m2.get(prop.sheet)
        if (!img) return
        const col = prop.stateMode === 'animated' && prop.frames > 1 ? Math.floor((now / 280) + prop.x) % prop.frames : 0
        ctx.drawImage(
          img,
          col * prop.cellW,
          0,
          prop.cellW,
          prop.cellH,
          Math.round(prop.x - prop.cellW / 2),
          Math.round(prop.y - prop.cellH + 3),
          prop.cellW,
          prop.cellH,
        )
      }

      const drawHusk = (h: HeroesFallState['husks'][number]) => {
        if (huskImg && huskObj) {
          const col = h.ticksLeft < 60 ? 2 : h.ticksLeft < 140 ? 1 : 0
          ctx.drawImage(
            huskImg,
            col * huskObj.cellW,
            0,
            huskObj.cellW,
            huskObj.cellH,
            Math.round(h.x - huskObj.cellW / 2),
            Math.round(h.y - huskObj.cellH + 2),
            huskObj.cellW,
            huskObj.cellH,
          )
        } else {
          ctx.fillStyle = '#2df0b8'
          ctx.fillRect(h.x - 3, h.y - 2, 6, 4)
        }
        const pct = 1 - h.ticksLeft / 240
        drawPixelCircle(ctx, h.x, h.y, 6, '#c85cff', { progress: pct })
      }

      const drawStructure = (s: HeroesFallState['structures'][number]) => {
        if (s.kind === 'watchtower' || s.kind === 'medpad' || s.kind === 'resource') {
          const obj = catalog.objectsById.get(s.spriteId)
          const img = obj ? m2.get(obj.sheet) : undefined
          if (img && obj) {
            let col = 0
            if (obj.stateMode === 'animated' && obj.frames > 1) {
              col = Math.floor(now / 320) % obj.frames
            } else if (obj.stateMode === 'depletion' && obj.frames > 1) {
              const pctDone = Math.min(1, st.totalHarvested / Math.max(1, st.resourceQuota))
              col = pctDone >= 1 ? obj.frames - 1 : Math.min(obj.frames - 2, Math.floor(pctDone * (obj.frames - 1)))
            }
            ctx.drawImage(
              img,
              col * obj.cellW,
              0,
              obj.cellW,
              obj.cellH,
              Math.round(s.x - obj.cellW / 2),
              Math.round(s.y - obj.cellH + 3),
              obj.cellW,
              obj.cellH,
            )
          }
          if (s.kind === 'watchtower') {
            drawPixelCircle(
              ctx,
              s.x,
              s.y,
              12,
              s.team === 'ally' ? '#5ee88d' : '#5fe7ff',
              { progress: s.team === 'ally' ? 1 : 0.65 },
            )
            if (s.team !== 'ally') {
              drawPixelTag(ctx, s.x, s.y - 14, 'DISH [TERM]', '#9ef6ff', '#5fe7ff', 'rgba(6, 14, 24, 0.88)')
            }
          } else if (s.kind === 'medpad' && s.atkCd <= 0) {
            drawPixelTag(ctx, s.x, s.y - 12, 'MED [TERM]', '#98f5be', '#5ee88d', 'rgba(6, 20, 14, 0.88)')
          }
          return
        }

        const bDef = catalog.buildingsById.get(s.spriteId) ?? catalog.buildingsById.get(BUILDING_FALLBACK[s.spriteId] ?? '')
        const bImg = bDef?.stateSheet ? m2.get(bDef.stateSheet) : undefined
        const ringBldg = mui.get('selection-rings/sel-bldg.png')
        if (ringBldg && !s.destroyed) {
          const ringColIdx = s.team === 'ally' ? 3 : s.team === 'neutral' ? 1 : 2
          ctx.drawImage(ringBldg, ringColIdx * 36, 0, 36, 20, Math.round(s.x - 18), Math.round(s.y - 12), 36, 20)
        }
        if (bImg && bDef) {
          const cw = bDef.stateCellW ?? bDef.width
          const ch = bDef.stateCellH ?? bDef.height
          const ax = bDef.stateAnchorX ?? bDef.anchorX
          const ay = bDef.stateAnchorY ?? bDef.anchorY
          const col =
            s.destroyed
              ? 6
              : s.kind === 'seaf' && !st.seafUnlocked
                ? 5
                : s.hp < s.maxHp * 0.5
                  ? 5
                  : 3 + (Math.floor(now / 300) % 2)
          ctx.drawImage(bImg, col * cw, 0, cw, ch, Math.round(s.x - ax), Math.round(s.y - ay), cw, ch)
        }
        if (s.kind === 'seaf') {
          drawPixelCircle(
            ctx,
            s.x,
            s.y,
            16,
            st.seafUnlocked ? 'rgba(94, 232, 141, 0.78)' : 'rgba(255, 210, 76, 0.78)',
            { progress: st.seafUnlocked ? 1 : Math.max(0.12, st.seafProgress / 60), shadowColor: 'rgba(6, 8, 14, 0.6)' },
          )
          const nearHero = p0Hero && Math.hypot((p0Hero.xFx >> 8) - s.x, (p0Hero.yFx >> 8) - s.y) <= 64
          if (nearHero || !st.seafUnlocked) {
            drawPixelTag(
              ctx,
              s.x,
              s.y - 16,
              nearHero ? (st.seafUnlocked ? `${POI_NAMES.seaf.toUpperCase()} READY` : POI_NAMES.seaf.toUpperCase()) : '>_',
              st.seafUnlocked ? '#98f5be' : '#ffe88a',
              st.seafUnlocked ? '#5ee88d' : '#ffd24c',
              'rgba(8, 12, 20, 0.88)',
            )
          }
          return
        }
        if (s.kind === 'refinery') {
          if (st.campaignMission === 1) return
          const nearHero = p0Hero && Math.hypot((p0Hero.xFx >> 8) - s.x, (p0Hero.yFx >> 8) - s.y) <= 64
          const needsHack = !st.refineryOverclocked && !st.tutorialMode
          if (nearHero || needsHack) {
            drawPixelTag(
              ctx,
              s.x,
              s.y - 16,
              nearHero ? POI_NAMES.refinery.toUpperCase() : '>_',
              '#9effd8',
              '#4df5b4',
              'rgba(6, 18, 16, 0.88)',
            )
          }
          return
        }
        if (!s.destroyed) {
          if (s.hp < s.maxHp * 0.6) {
            const flick = Math.floor(now / 120) % 3
            ctx.fillStyle = '#ff6b2b'
            ctx.fillRect(s.x - 4 + flick, s.y - 16 - flick, 4, 5)
            ctx.fillStyle = '#ffe566'
            ctx.fillRect(s.x - 3 + flick, s.y - 15 - flick, 2, 3)
            ctx.fillStyle = 'rgba(28, 26, 36, 0.55)'
            ctx.fillRect(s.x - 5 + flick, s.y - 22 - flick, 5, 4)
          }
          const bw = s.kind === 'monolith' ? 28 : 16
          ctx.fillStyle = '#090c14'
          ctx.fillRect(s.x - bw / 2, s.y - 24, bw, 3)
          ctx.fillStyle = '#d45cff'
          ctx.fillRect(s.x - bw / 2, s.y - 24, Math.max(1, Math.round((bw * s.hp) / s.maxHp)), 2)
        }
      }

      // Units (Heroes, Drop Squads, Turrets, Tanks, Eldritch Horde)
      const drawUnit = (u: SimUnit) => {
        const pose = poses.get(u.id)
        const ux = snapPx(pose ? pose.x : u.xFx / 256)
        const uy = snapPx(pose ? pose.y : u.yFx / 256)
        const isMoving = pose ? pose.stillMs < 120 : false
        if (u.team === 'eldritch' && !isVisiblePx(ux | 0, uy | 0)) return
        if (ux + 24 < ox || ux - 24 > ox + viewW || uy + 24 < oy || uy - 24 > oy + viewH) return

        const def =
          catalog.unitsById.get(u.spriteId) ??
          catalog.unitsById.get(ELDRITCH_FALLBACK[u.spriteId] ?? 'V04')
        if (!def) return

        // Hero Commander Silhouette Primacy (Herzog Zwei inspired, crisp pixel ellipse)
        if (u.kind === 'hero') {
          const ch = CHASSIS_BY_ID[st.seats[u.seatIndex]!.chassis]
          const isLocal = u.seatIndex === mySeatIdx
          drawPixelEllipse(ctx, ux, uy + 1, 10, 6, isLocal ? '#62f2ff' : ch.accent)
          // Small Hero Crown/Chevron Pip above head so you never lose your Hero on 390px phone!
          ctx.fillStyle = isLocal ? '#ffe866' : ch.accent
          ctx.fillRect(snapPx(ux - 2), snapPx(uy - def.cellH - 3), 4, 2)
          ctx.fillRect(snapPx(ux - 1), snapPx(uy - def.cellH - 5), 2, 2)
        } else {
          const tier = ringTierFor(def)
          const ringImg = mui.get(`selection-rings/${tier}.png`)
          if (ringImg && u.team === 'ally') {
            const rw = tier === 'sel-lg' ? 26 : tier === 'sel-md' ? 20 : 14
            const rh = tier === 'sel-lg' ? 15 : tier === 'sel-md' ? 12 : 9
            ctx.drawImage(ringImg, 3 * rw, 0, rw, rh, snapPx(ux - rw / 2), snapPx(uy - rh / 2 + 1), rw, rh)
          }
        }

        const scale = u.kind === 'hero' ? 1.15 : 1
        const drawW = Math.round(def.cellW * scale)
        const drawH = Math.round(def.cellH * scale)
        const dx = snapPx(ux - drawW / 2)
        const dy = snapPx(uy - drawH * 0.72) - (u.isAir ? 6 : 0)

        // Elevated shadow offset for hovering/flying Void Wraiths & Liches (Warcraft II / Herzog Zwei cue!)
        if (u.isAir) {
          ctx.fillStyle = 'rgba(10, 8, 22, 0.48)'
          ctx.beginPath()
          ctx.ellipse(ux + 2, uy + 4, 5, 3, 0, 0, Math.PI * 2)
          ctx.fill()
        }

        if (def.twoLayer && def.hullSheet && def.turretSheet) {
          const hullImg = m2.get(def.hullSheet)
          const turImg = m2.get(def.turretSheet)
          const shImg = def.shadowSheet ? m2.get(def.shadowSheet) : undefined
          if (shImg) ctx.drawImage(shImg, 0, u.hullDir * def.cellH, def.cellW, def.cellH, dx, dy, drawW, drawH)
          if (hullImg) {
            const cols = Math.max(1, Math.floor(hullImg.width / def.cellW))
            const hc = isMoving ? Math.floor(now / 160) % cols : 0
            ctx.drawImage(hullImg, hc * def.cellW, u.hullDir * def.cellH, def.cellW, def.cellH, dx, dy, drawW, drawH)
          }
          if (turImg) {
            const cols = Math.max(1, Math.floor(turImg.width / def.cellW))
            const tc = u.atkAnim > 0 ? Math.min(cols - 1, 2) : 0
            ctx.drawImage(turImg, tc * def.cellW, u.turretDir * def.cellH, def.cellW, def.cellH, dx, dy, drawW, drawH)
          }
        } else {
          const img = m2.get(def.sheet)
          if (img) {
            const cols = Math.max(1, Math.floor(img.width / def.cellW))
            const col =
              u.atkAnim > 0
                ? Math.min(cols - 1, 6 + (u.atkAnim % 2))
                : isMoving
                  ? 1 + (Math.floor(now / 180 + u.id) % 4)
                  : 0
            ctx.drawImage(img, col * def.cellW, u.hullDir * def.cellH, def.cellW, def.cellH, dx, dy, drawW, drawH)
          }
        }

        // Crisp silhouette-tight 16-bit hit-flash glint (stays cleanly inside the unit's core so nearby targets remain readable!)
        if (u.hitFlash > 0) {
          const coreW = Math.max(3, Math.round(drawW * 0.56))
          const coreH = Math.max(3, Math.round(drawH * 0.56))
          const cx = Math.round(ux - coreW / 2)
          const cy = Math.round(dy + (drawH - coreH) * 0.45)
          ctx.save()
          ctx.globalCompositeOperation = 'lighter'
          ctx.fillStyle = u.team === 'ally' ? 'rgba(255, 118, 128, 0.36)' : 'rgba(255, 250, 224, 0.42)'
          ctx.fillRect(cx, cy, coreW, coreH)
          ctx.fillStyle = '#ffffff'
          ctx.fillRect(Math.round(ux - 1), cy, 2, 1)
          ctx.restore()
        }

        // Crisp 2-frame weapon muzzle flash spark along firing direction!
        if (u.atkAnim >= 3 && u.kind !== 'tesla' && u.kind !== 'harvester') {
          const dir = def.twoLayer ? u.turretDir : u.hullDir
          const dirDx = [0, 1, 1, 1, 0, -1, -1, -1][dir & 7] ?? 0
          const dirDy = [-1, -1, 0, 1, 1, 1, 0, -1][dir & 7] ?? 0
          const reach = Math.max(5, Math.round(drawW * 0.48))
          const mx = Math.round(ux + dirDx * reach)
          const my = Math.round(uy - Math.round(drawH * 0.25) + dirDy * reach * 0.72)
          ctx.fillStyle = u.team === 'ally' ? '#ffd24c' : '#ff66c4'
          ctx.fillRect(mx - 2, my - 1, 5, 3)
          ctx.fillRect(mx - 1, my - 2, 3, 5)
          ctx.fillStyle = '#ffffff'
          ctx.fillRect(mx - 1, my - 1, 3, 3)
        }

        // Solaris Tesla Arc Spire: pulsing gold/cyan plasma crown orb + crackling idle micro-arcs + high-voltage lethal ring!
        if (u.kind === 'tesla') {
          const arcPulse = (Math.floor(now / 110) % 2) === 0
          const crownY = dy + 2
          // Gold-rimmed cyan lethal danger perimeter
          drawPixelCircle(ctx, ux, uy, 38, arcPulse ? 'rgba(255, 210, 76, 0.58)' : 'rgba(77, 248, 255, 0.45)', {
            dashOn: 4,
            dashOff: 4,
            phase: Math.floor(now / 100),
          })
          // Pulsing plasma orb crowning the spire
          drawPixelDitherDisc(ctx, ux, crownY, arcPulse ? 6 : 5, 'rgba(77, 248, 255, 0.55)', 2, 1)
          ctx.fillStyle = '#ffd24c'
          ctx.fillRect(Math.round(ux - 3), Math.round(crownY - 2), 6, 4)
          ctx.fillStyle = '#4df8ff'
          ctx.fillRect(Math.round(ux - 2), Math.round(crownY - 2), 4, 4)
          ctx.fillStyle = '#ffffff'
          ctx.fillRect(Math.round(ux - 1), Math.round(crownY - 1), 2, 2)
          // Crackling idle static arcs snapping around the coil!
          const idleSeed = u.id * 37 + Math.floor(now / 85)
          const ang1 = ((idleSeed % 12) / 12) * Math.PI * 2
          drawPixelLightning(
            ctx,
            ux,
            crownY,
            ux + Math.cos(ang1) * 14,
            uy + Math.sin(ang1) * 10,
            arcPulse ? '#4df8ff' : '#ffd24c',
            idleSeed,
            { width: 1, jitter: 6, segments: 4 },
          )
        }

        // EMP Stun static shimmer or Solaris Recon Mark target diamond
        if (u.empStunTicks > 0) {
          ctx.strokeStyle = '#4df8ff'
          ctx.strokeRect(dx + 1, dy + 1, drawW - 2, drawH - 2)
        }
        if (u.markedTicks > 0) {
          ctx.fillStyle = '#ffd24c'
          ctx.fillRect(Math.round(ux - 2), dy - 5, 4, 2)
          ctx.fillStyle = '#4df8ff'
          ctx.fillRect(Math.round(ux - 1), dy - 6, 2, 4)
        }

        // Harvester cargo glow + crisp HP bar
        if (u.kind === 'harvester' && (u.carryResources ?? 0) > 0) {
          ctx.fillStyle = '#ffe066'
          ctx.fillRect(Math.round(ux - 2), dy - 6, 4, 2)
        }

        // Unalerted Wandering Patrol Leader recon chevron
        if (u.team === 'eldritch' && u.patrolRouteIdx !== undefined && !u.patrolAlerted && u.kind === 'E04') {
          ctx.fillStyle = '#ff9c42'
          ctx.fillRect(Math.round(ux - 2), dy - 6, 4, 1)
          ctx.fillRect(Math.round(ux - 1), dy - 7, 2, 1)
        }

        // Urgent Interruptible Rift Breach Sky-Flare Call-In!
        if ((u.breachCastTicks ?? 0) > 0) {
          const castTicks = u.breachCastTicks ?? 0
          const flareBlink = (Math.floor(now / 90) & 1) === 0
          ctx.fillStyle = flareBlink ? '#ff4d88' : '#c85cff'
          ctx.fillRect(Math.round(ux - 1), Math.round(uy - 210), 2, 210)
          ctx.fillStyle = '#ffffff'
          ctx.fillRect(Math.round(ux), Math.round(uy - 210), 1, 210)
          const shrinkR = Math.max(5, Math.round((castTicks / 90) * 18))
          drawPixelCircle(ctx, ux, uy, shrinkR, '#ff4d88', { dashOn: 2, dashOff: 2, shadowColor: 'rgba(6,8,14,0.85)' })
          drawPixelTag(ctx, ux, dy - 7, `BREACH ${(castTicks / 30).toFixed(1)}s!`, '#ff9ab8', '#ff4d88', 'rgba(48, 6, 20, 0.94)')
        }

        // Colossal Boss Walker special visual states: Shields, Tethers, Anchored/Overheat/Bay windows & Windups!
        if (u.isColossal) {
          // S25 Zenith Tripod: Gleaming Cyan Aegis Prism Shield dome!
          if ((u.bossShieldHp ?? 0) > 0) {
            drawPixelDitherDisc(ctx, ux, uy - 8, 22, 'rgba(77, 248, 255, 0.22)', 2, 2)
            drawPixelCircle(ctx, ux, uy - 8, 22, '#4df8ff', {
              pixelSize: 2,
              dashOn: 6,
              dashOff: 2,
              phase: Math.floor(now / 80),
            })
          }
          // S26 Astrolabe Monolith-Walker: Golden Sanctuary Tether beams to nearby Solaris troops!
          if (u.kind === 'S26' && !u.bossArmorBroken && u.empStunTicks <= 0) {
            for (const allyE of st.units) {
              if (allyE.team !== 'eldritch' || allyE.isColossal || allyE.hp <= 0) continue
              const ax = allyE.xFx / 256
              const ay = allyE.yFx / 256
              if ((ax - ux) * (ax - ux) + (ay - uy) * (ay - uy) <= 68 * 68) {
                drawPixelLine(ctx, ux, uy - 8, ax, ay - 4, 'rgba(255, 210, 76, 0.72)', 1)
              }
            }
          }
          if ((u.bossWindupTicks ?? 0) > 0) {
            const wt = u.bossWindupTicks ?? 0
            if (u.kind === 'E09') {
              const bellR = Math.max(12, Math.round((1 - wt / 36) * 96))
              drawPixelCircle(ctx, ux, uy, bellR, '#d07cff', {
                pixelSize: 2,
                dashOn: 5,
                dashOff: 3,
                phase: Math.floor(now / 70),
              })
              drawPixelTag(ctx, ux, dy - 10, `BELL TOLL ${(wt / 30).toFixed(1)}s!`, '#f2b8ff', '#c85cff', 'rgba(34, 8, 48, 0.94)')
            } else if (u.kind === 'E10') {
              const pr = 8 + Math.round((1 - wt / 30) * 14)
              drawPixelDitherDisc(ctx, ux, dy + 10, pr, 'rgba(200, 92, 255, 0.55)', 2, 1)
              drawPixelCircle(ctx, ux, dy + 10, pr, '#5cf2ff', { pixelSize: 2 })
              drawPixelTag(ctx, ux, dy - 10, `RIFT BARRAGE ${(wt / 30).toFixed(1)}s!`, '#a8f8ff', '#c85cff', 'rgba(24, 8, 44, 0.94)')
            } else {
              const warnLabel =
                u.kind === 'K25'
                  ? 'ACID SPEW!'
                  : u.kind === 'K26'
                    ? 'SPIKE BURROW!'
                    : u.kind === 'S25'
                      ? 'THERMAL BEAM!'
                      : u.kind === 'S26'
                        ? 'SUN LANCE!'
                        : u.kind === 'V25'
                          ? 'DROP-BAY!'
                          : 'ROCKET SALVO!'
              drawPixelTag(ctx, ux, dy - 10, warnLabel, '#fff2b2', '#ff6b6b', 'rgba(42, 10, 14, 0.94)')
            }
          }
          // Exposed vulnerability windows: K26 anchored throat, V26 overheat vents, V25 open belly bay, or cracked carapace!
          if ((u.bossAnchoredTicks ?? 0) > 0 || (u.bossOverheatTicks ?? 0) > 0 || (u.bossBayOpenTicks ?? 0) > 0) {
            const flashCol = (u.bossOverheatTicks ?? 0) > 0 ? '#ff9642' : (u.bossBayOpenTicks ?? 0) > 0 ? '#4db8ff' : '#ff66c4'
            drawPixelCircle(ctx, ux, uy - 4, 18, flashCol, { dashOn: 3, dashOff: 2, phase: Math.floor(now / 60) })
          }
          if (u.bossArmorBroken) {
            const sp = Math.floor(now / 90 + u.id) % 4
            ctx.fillStyle = sp % 2 === 0 ? '#ffd24c' : '#4df8ff'
            ctx.fillRect(Math.round(ux - 3 + sp), Math.round(dy + drawH * 0.45), 3, 3)
          }
        }

        // HP bar (plus cyan Shield bar for S25 Zenith Tripod!)
        if (u.kind === 'hero' || u.kind === 'harvester' || u.hp < u.maxHp || u.twoLayer || u.isColossal) {
          const bw = u.isColossal ? 34 : u.kind === 'hero' ? 16 : u.kind === 'harvester' ? 16 : u.twoLayer ? 18 : 10
          const bh = u.isColossal ? 3 : 2
          const bx = Math.round(ux - bw / 2)
          const by = dy - (u.isColossal ? 5 : 3)
          ctx.fillStyle = '#090c14'
          ctx.fillRect(bx - (u.isColossal ? 1 : 0), by - (u.isColossal ? 1 : 0), bw + (u.isColossal ? 2 : 0), bh + (u.isColossal ? 2 : 0))
          ctx.fillStyle =
            u.team === 'ally'
              ? u.kind === 'hero'
                ? '#56f2ff'
                : u.kind === 'harvester'
                  ? '#ffd24c'
                  : '#4fe085'
              : u.isColossal
                ? u.bossArmorBroken
                  ? '#ff9642'
                  : '#ff3b6b'
                : '#ff5588'
          ctx.fillRect(bx, by, Math.max(1, Math.round((bw * u.hp) / u.maxHp)), bh)
          if (u.isColossal && (u.bossMaxShieldHp ?? 0) > 0 && (u.bossShieldHp ?? 0) > 0) {
            ctx.fillStyle = '#090c14'
            ctx.fillRect(bx - 1, by - 4, bw + 2, 3)
            ctx.fillStyle = '#4df8ff'
            ctx.fillRect(bx, by - 3, Math.max(1, Math.round((bw * (u.bossShieldHp ?? 0)) / (u.bossMaxShieldHp ?? 1))), 2)
          }
        }
      }

      // Split pass-under rendering for Colossal Boss Walkers (view- & fog-culled before enqueue — zero closures!):
      for (const u of st.units) {
        const pose = poses.get(u.id)
        const ux = snapPx(pose ? pose.x : u.xFx / 256)
        const uy = snapPx(pose ? pose.y : u.yFx / 256)
        const pad = u.isColossal ? 34 : 26
        if (ux + pad < ox || ux - pad > ox + viewW || uy + pad < oy || uy - pad > oy + viewH) continue
        if (u.team === 'eldritch' && !isVisiblePx(ux | 0, uy | 0)) continue
        if (u.isColossal) {
          queue.push({ y: uy - 500, kind: 4, unit: u, ux, uy })
          queue.push({ y: uy + 260, kind: 3, unit: u })
        } else {
          queue.push({ y: uy + (u.isAir ? 400 : 0), kind: 3, unit: u })
        }
      }
      queue.sort((a, b) => a.y - b.y)
      for (let qi = 0; qi < queue.length; qi++) {
        const item = queue[qi]!
        if (item.kind === 0) drawProp(item.prop)
        else if (item.kind === 1) drawHusk(item.husk)
        else if (item.kind === 2) drawStructure(item.structure)
        else if (item.kind === 3) drawUnit(item.unit)
        else {
          drawPixelDitherDisc(ctx, item.ux, item.uy + 2, 20, 'rgba(8, 6, 18, 0.52)', 2, 1)
          drawPixelCircle(
            ctx,
            item.ux,
            item.uy + 1,
            24,
            item.unit.bossArmorBroken ? 'rgba(255, 210, 76, 0.55)' : 'rgba(255, 68, 120, 0.45)',
            { dashOn: 4, dashOff: 4, phase: Math.floor(now / 120) },
          )
        }
      }

      // 5. High-Contrast Projectiles & Contrails (Dune II inspired!)
      for (const p of st.projectiles) {
        const px = p.xFx / 256
        const py = p.yFx / 256
        const tx = p.txFx / 256
        const ty = p.tyFx / 256
        if (p.kind === 'tesla-arc') {
          // Jagged forked Solaris high-voltage chain lightning + impact spark flash!
          const seed = p.id * 97 + Math.floor(now / 45)
          drawPixelLightning(ctx, px, py - 4, tx, ty - 2, '#4df8ff', seed, {
            width: 3,
            jitter: 11,
            segments: 6,
            fork: true,
          })
          drawPixelLightning(ctx, px, py - 4, tx, ty - 2, '#ffd24c', seed + 31, {
            width: 1,
            jitter: 8,
            segments: 5,
          })
          drawPixelDitherDisc(ctx, tx, ty - 2, 6, 'rgba(77, 248, 255, 0.72)', 2, 1)
          ctx.fillStyle = '#ffffff'
          ctx.fillRect(Math.round(tx - 2), Math.round(ty - 4), 4, 4)
        } else if (p.kind === 'void-lance' || p.kind === 'beam') {
          drawPixelLine(ctx, px, py, tx, ty, p.color, p.kind === 'void-lance' ? 2 : 1)
          drawPixelLine(ctx, px, py, tx, ty, '#ffffff', 1)
        } else {
          // Smoke/energy contrail behind warhead
          const tailX = px - (p.vxFx / 256) * 0.7
          const tailY = py - (p.vyFx / 256) * 0.7
          drawPixelLine(ctx, tailX, tailY, px, py, p.color, p.kind === 'shell' ? 2 : 1)
          ctx.fillStyle = '#ffffff'
          ctx.fillRect(Math.round(px - 1), Math.round(py - 1), 2, 2)
        }
      }

      // 5b. Telegraphed Colossal Boss Spatial Hazards (Dodgeable Beams, Mortars, Acid Pools, Tentacle Spikes, Sun-Pillars, Rocket Strips!)
      for (const hz of st.bossHazards ?? []) {
        if (hz.ticksLeft > 0) {
          const pct = 1 - hz.ticksLeft / Math.max(1, hz.totalTicks)
          if (hz.kind === 'beam-sweep') {
            drawPixelLine(ctx, hz.x, hz.y, hz.tx, hz.ty, hz.color, pct > 0.72 ? 2 : 1)
            drawPixelCircle(ctx, hz.tx, hz.ty, Math.max(4, Math.round(hz.radius * (1 - pct * 0.5))), hz.color, {
              dashOn: 3,
              dashOff: 2,
            })
          } else {
            drawPixelDitherDisc(ctx, hz.x, hz.y, hz.radius, 'rgba(255, 56, 86, 0.24)', 2, 2)
            drawPixelCircle(ctx, hz.x, hz.y, hz.radius, hz.color, {
              pixelSize: 2,
              dashOn: 4,
              dashOff: 3,
              phase: Math.floor(now / 70),
            })
            const shrinkR = Math.max(3, Math.round(hz.radius * (1 - pct)))
            drawPixelCircle(ctx, hz.x, hz.y, shrinkR, '#ffffff', { dashOn: 2, dashOff: 2 })
            if (hz.kind === 'sun-pillar' && pct > 0.55) {
              ctx.fillStyle = 'rgba(255, 210, 76, 0.35)'
              ctx.fillRect(hz.x - 3, hz.y - 180, 6, 180)
            }
          }
        } else if (hz.activeTicks > 0 && hz.kind === 'acid-pool') {
          // Active bubbling Kraxen Acid-Spire corrosive pool!
          drawPixelDitherDisc(ctx, hz.x, hz.y, hz.radius, 'rgba(130, 255, 64, 0.42)', 2, 1)
          drawPixelCircle(ctx, hz.x, hz.y, hz.radius, '#9eff4a', {
            dashOn: 5,
            dashOff: 2,
            phase: Math.floor(now / 110),
          })
        }
      }

      // 6. Active Solaris Recon Flares & Rift Breach Portals
      const marchPhase = Math.floor(now / 120)
      for (const fl of st.flares) {
        const pulseR = 7 + (Math.floor(now / 180) % 4)
        drawPixelCircle(ctx, fl.x, fl.y, pulseR, 'rgba(255, 210, 76, 0.65)', { dashOn: 2, dashOff: 2 })
        ctx.fillStyle = '#4df8ff'
        ctx.fillRect(Math.round(fl.x - 1), Math.round(fl.y - 1), 2, 2)
      }

      // Active Escalated-Combat Rift Breach Portals (pulsing pixel-art vortex!)
      for (const br of st.breaches) {
        drawPixelDitherDisc(ctx, br.x, br.y, 18, 'rgba(200, 72, 255, 0.42)', 2, 1)
        drawPixelDitherDisc(ctx, br.x, br.y, 9, 'rgba(255, 64, 120, 0.65)', 2, 1)
        drawPixelCircle(ctx, br.x, br.y, 20, '#ff4d88', {
          dashOn: 4,
          dashOff: 2,
          phase: marchPhase,
          shadowColor: 'rgba(6, 8, 14, 0.85)',
        })
        drawPixelCircle(ctx, br.x, br.y, 12, '#d882ff', {
          dashOn: 3,
          dashOff: 2,
          phase: -marchPhase,
        })
        ctx.fillStyle = 'rgba(255, 77, 136, 0.75)'
        ctx.fillRect(br.x - 1, br.y - 36, 2, 36)
        ctx.fillStyle = '#ffe0f0'
        ctx.fillRect(br.x, br.y - 26, 1, 26)
        const waveDone = br.totalWaves - br.wavesRemaining + 1
        drawPixelTag(ctx, br.x, br.y - 22, `BREACH ${waveDone}/${br.totalWaves}`, '#ffb3d0', '#ff4d88', 'rgba(42, 6, 24, 0.92)')
      }

      // 7. Chunky Bayer-Dithered 3-State Fog of War Shroud (cached offscreen 384x256 texture updated at 10Hz, 1 drawImage at 60 FPS!)
      let fogCanvas = fogCanvasRef.current
      if (!fogCanvas) {
        fogCanvas = document.createElement('canvas')
        fogCanvas.width = MAP_TILES_W * 4
        fogCanvas.height = MAP_TILES_H * 4
        fogCanvasRef.current = fogCanvas
      }
      if (fogLastBufRef.current !== st.fogLive) {
        fogLastBufRef.current = st.fogLive
        const fctx = fogCanvas.getContext('2d')!
        let fImg = fogImgDataRef.current
        if (!fImg) {
          fImg = fctx.createImageData(fogCanvas.width, fogCanvas.height)
          fogImgDataRef.current = fImg
        }
        const u32 = new Uint32Array(fImg.data.buffer)
        const fw = fogCanvas.width
        const fog = st.fogLive
        // Little-endian ABGR packed colors matching `#080711` and 50% Bayer checkerboard (`rgba(10,12,26,0.72)` / `0.34`)
        const COL_UNEXP = 0xff110708 >>> 0
        const COL_EXP_A = 0xb81a0c0a >>> 0
        const COL_EXP_B = 0x571a0c0a >>> 0
        for (let ty = 0; ty < MAP_TILES_H; ty++) {
          const rowTile = ty * MAP_TILES_W
          const baseY = ty << 2
          for (let tx = 0; tx < MAP_TILES_W; tx++) {
            const fv = fog[rowTile + tx] ?? FOG_UNEXPLORED
            const baseX = tx << 2
            if (fv === FOG_VISIBLE) {
              for (let py = 0; py < 4; py++) {
                const off = (baseY + py) * fw + baseX
                u32[off] = 0
                u32[off + 1] = 0
                u32[off + 2] = 0
                u32[off + 3] = 0
              }
            } else if (fv === FOG_UNEXPLORED) {
              for (let py = 0; py < 4; py++) {
                const off = (baseY + py) * fw + baseX
                u32[off] = COL_UNEXP
                u32[off + 1] = COL_UNEXP
                u32[off + 2] = COL_UNEXP
                u32[off + 3] = COL_UNEXP
              }
            } else {
              for (let py = 0; py < 4; py++) {
                const off = (baseY + py) * fw + baseX
                const even = (py & 1) === 0
                u32[off] = even ? COL_EXP_A : COL_EXP_B
                u32[off + 1] = even ? COL_EXP_B : COL_EXP_A
                u32[off + 2] = even ? COL_EXP_A : COL_EXP_B
                u32[off + 3] = even ? COL_EXP_B : COL_EXP_A
              }
            }
          }
        }
        fctx.putImageData(fImg, 0, 0)
      }
      if (visW > 0 && visH > 0) {
        // Fog canvas is 0.5x world resolution (384x256 for 768x512 world); blit visible slice only!
        const fx0 = visX0 >> 1
        const fy0 = visY0 >> 1
        const fx1 = Math.min(fogCanvas.width, (visX1 + 1) >> 1)
        const fy1 = Math.min(fogCanvas.height, (visY1 + 1) >> 1)
        const fw = fx1 - fx0
        const fh = fy1 - fy0
        if (fw > 0 && fh > 0) {
          ctx.drawImage(fogCanvas, fx0, fy0, fw, fh, fx0 << 1, fy0 << 1, fw << 1, fh << 1)
        }
      }

      // Faint Eldritch pixel seismograph pulse in unexplored Fog of War around active Rift Monoliths (viewport-culled!)
      const seisPulse = (now % 2400) / 2400
      for (const s of st.structures) {
        if (s.kind !== 'monolith' || s.destroyed || isVisiblePx(s.x, s.y)) continue
        if (s.x + 40 < ox || s.x - 40 > ox + viewW || s.y + 40 < oy || s.y - 40 > oy + viewH) continue
        drawPixelCircle(
          ctx,
          s.x,
          s.y,
          Math.round(8 + seisPulse * 28),
          `rgba(196, 92, 255, ${((1 - seisPulse) * 0.5).toFixed(2)})`,
          { dashOn: 2, dashOff: 2 },
        )
      }

      // 8. Juicy Inbound Stratagem Beacons, Aircraft, Falling Hellpods & Signature Impact VFX!
      // De-stack countdown pills when two beacons land close together so labels never overlap.
      // World-tag budget: bot / remote ally beacons render crisp ring + beam only (no text spam!).
      const noopTag: typeof drawPixelTag = () => {}
      const placedBeaconTags: Array<{ x: number; y: number }> = []
      for (const b of st.beacons) {
        const isLocalCast = b.seatIndex === mySeatIdx || b.stratagemId === 'hellbomb-nuke'
        let offsetY = 0
        if (isLocalCast) {
          const baseY = b.y - (b.stratagemId === 'hellbomb-nuke' ? 16 : 8)
          for (let tries = 0; tries < 4; tries++) {
            const yTry = baseY - offsetY
            const collides = placedBeaconTags.some((pt) => Math.abs(pt.x - b.x) < 42 && Math.abs(pt.y - yTry) < 11)
            if (!collides) break
            offsetY += 11
          }
          placedBeaconTags.push({ x: b.x, y: baseY - offsetY })
        }
        drawJuicyStratagemBeacon(ctx, b, now, marchPhase, isLocalCast ? drawPixelTag : noopTag, offsetY)
      }
      stratVfx.drawWorld(ctx, m2, now)

      // Ambient Explosive VFX & De-Stacked Floating Callouts (always crisp on top of Fog edge)
      const pendingTags: Array<{
        x: number
        y: number
        text: string
        textCol: string
        borderCol: string
        bgCol: string
        alpha: number
      }> = []
      for (const f of fxRef.current) {
        const t = f.age / f.duration
        if (f.kind === 'nova') {
          const r = f.radius * (0.25 + 0.85 * Math.min(1, t * 2))
          drawPixelDitherDisc(ctx, f.x, f.y, r, `rgba(255, 110, 40, ${((1 - t) * 0.72).toFixed(2)})`, 2, 2)
          drawPixelDitherDisc(ctx, f.x, f.y, r * 0.55, `rgba(255, 248, 200, ${((1 - t) * 0.92).toFixed(2)})`, 2, 1)
        } else if (f.kind === 'rail') {
          ctx.fillStyle = `rgba(255, 196, 68, ${1 - t})`
          ctx.fillRect(f.x - 4, f.y - 260, 8, 260)
          ctx.fillStyle = `rgba(255, 255, 255, ${1 - t})`
          ctx.fillRect(f.x - 1, f.y - 260, 2, 260)
        } else if (f.kind === 'emp') {
          drawPixelCircle(ctx, f.x, f.y, Math.round(f.radius * (0.3 + t * 0.75)), `rgba(75, 228, 255, ${(1 - t).toFixed(2)})`, {
            pixelSize: 2,
          })
        } else if (f.kind === 'explosion-lg' || f.kind === 'explosion-sm') {
          const sheet = f.kind === 'explosion-lg' ? 'vfx/fx-explosion-lg.png' : 'vfx/fx-explosion-sm.png'
          const img = m2.get(sheet)
          const frames = f.kind === 'explosion-lg' ? 5 : 4
          if (img && img.naturalWidth > 0 && img.naturalHeight > 0) {
            const fw = Math.max(1, Math.floor(img.naturalWidth / frames))
            const fh = img.naturalHeight
            const col = Math.min(frames - 1, Math.floor(t * frames))
            const scale = f.kind === 'explosion-lg' ? 2 : 2
            const dw = fw * scale
            const dh = fh * scale
            ctx.drawImage(img, col * fw, 0, fw, fh, Math.round(f.x - dw / 2), Math.round(f.y - dh / 2), dw, dh)
          }
        } else if (f.kind === 'text' && f.text) {
          const easeRise = 1 - Math.pow(1 - Math.min(1, t), 2)
          const popBounce = !reducedMotion && t < 0.14 ? Math.sin((t / 0.14) * Math.PI) * 3 : 0
          const ty = f.y - easeRise * 16 - popBounce
          const upper = f.text.toUpperCase()
          const isDangerTxt = upper.includes('FRIENDLY') || upper.includes('DOWN') || upper.includes('BREACH OPEN')
          const isBossTxt = upper.includes('CRACKED') || upper.includes('SLAIN') || upper.includes('SHIELD') || upper.includes('MONOLITH')
          const isSysTxt = upper.includes('REARM') || upper.includes('REPAIRED') || upper.includes('CALIBRATED')
          pendingTags.push({
            x: f.x,
            y: ty,
            text: f.text,
            textCol: isDangerTxt ? '#ff9aa4' : isBossTxt ? '#f2b8ff' : isSysTxt ? '#9ef6ff' : '#ffe875',
            borderCol: isDangerTxt ? '#ff4d60' : isBossTxt ? '#d45cff' : isSysTxt ? '#56f2ff' : '#ffd24c',
            bgCol: isDangerTxt
              ? 'rgba(46, 6, 12, 0.92)'
              : isBossTxt
                ? 'rgba(34, 8, 48, 0.92)'
                : 'rgba(6, 10, 18, 0.88)',
            alpha: t > 0.72 ? Math.max(0, 1 - (t - 0.72) / 0.28) : 1,
          })
        }
      }
      // De-stack overlapping floating combat tags (budget capped at 4 simultaneous tags so screen stays calm!)
      if (pendingTags.length > 0) {
        pendingTags.sort((a, b) => b.y - a.y)
        const budgeted = pendingTags.slice(0, 4)
        const placed: Array<{ x: number; y: number }> = []
        for (const tag of budgeted) {
          let y = tag.y
          for (let tries = 0; tries < 5; tries++) {
            const collides = placed.some((p) => Math.abs(p.x - tag.x) < 52 && Math.abs(p.y - y) < 11)
            if (!collides) break
            y -= 11
          }
          placed.push({ x: tag.x, y })
          ctx.save()
          ctx.globalAlpha = tag.alpha
          drawPixelTag(ctx, tag.x, y, tag.text, tag.textCol, tag.borderCol, tag.bgCol)
          ctx.restore()
        }
      }

      // 8b. Interactive Boot Camp In-World Waypoint Beacons
      const tutStep = tutorialStepRef.current
      if (tutStep !== null && st.tutorialMode) {
        const pulse = Math.round(Math.sin(now / 220) * 2)
        if (tutStep === 0) {
          const wx = Math.min(WORLD_W - 48, sector.dropzone.x + 56)
          const wy = sector.dropzone.y
          drawPixelCircle(ctx, wx, wy, 14 + pulse, '#56f2ff', {
            dashOn: 4,
            dashOff: 2,
            phase: marchPhase,
            cardinalTicks: true,
            shadowColor: 'rgba(6, 8, 14, 0.9)',
          })
          drawPixelReticle(ctx, wx, wy, '#56f2ff', 6)
          drawPixelTag(ctx, wx, wy - 18, 'TAP HERE TO MOVE', '#d8fcff', '#56f2ff', 'rgba(6, 18, 28, 0.94)')
        } else if (tutStep === 1) {
          const tx = Math.min(WORLD_W - 60, sector.dropzone.x + 96)
          const ty = sector.dropzone.y
          drawPixelCircle(ctx, tx, ty, 24 + pulse, '#ff5c6c', {
            dashOn: 4,
            dashOff: 2,
            phase: -marchPhase,
            cardinalTicks: true,
            shadowColor: 'rgba(6, 8, 14, 0.9)',
          })
          drawPixelReticle(ctx, tx, ty, '#ff5c6c', 7)
          drawPixelTag(ctx, tx, ty - 27, 'DROP CLUSTER HERE', '#ffd0d6', '#ff5c6c', 'rgba(46, 8, 14, 0.94)')
        } else if (tutStep === 3) {
          const rx = sector.refineryPad.x
          const ry = sector.refineryPad.y
          const heroNearRef =
            p0Hero !== null &&
            p0Hero !== undefined &&
            Math.hypot((p0Hero.xFx >> 8) - rx, (p0Hero.yFx >> 8) - ry) <= 44
          drawPixelCircle(ctx, rx, ry, 22 + pulse, '#ffd24c', {
            dashOn: 4,
            dashOff: 2,
            phase: marchPhase,
            cardinalTicks: true,
            shadowColor: 'rgba(6, 8, 14, 0.9)',
          })
          drawPixelTag(
            ctx,
            rx,
            ry - 26,
            heroNearRef ? 'TAP PATCH GRID BELOW' : 'MARCH HERE -> TERMINAL',
            '#fff4c2',
            '#ffd24c',
            'rgba(36, 26, 6, 0.94)',
          )
        }
      }

      // 9. Pixel-Art Stratagem Range Markers + Live Desktop Action Cursors!
      const drag = dragPreviewRef.current
      const hoverPt = hoverWorldRef.current
      const armed = armedStratagemRef.current
      const activeAim: DragTargetPreview | null =
        drag ??
        (armed.stratagemId && hoverPt
          ? {
              slotIndex: null,
              stratagemId: armed.stratagemId,
              worldX: hoverPt.x,
              worldY: hoverPt.y,
              zoneAnchor: armed.zoneAnchor,
            }
          : null)

      let cursorAction: DesktopCursorAction = 'default'
      if (!pausedPropRef.current && st.phase !== 'victory' && st.phase !== 'defeat') {
        // Mobile touch armed preview (hoverPt is null on touch): still draw Hero throw-range & zone perimeter!
        if (!activeAim && armed.stratagemId && p0Seat) {
          const throwInfo = resolveHeroThrowInfo(st, p0Seat.seatIndex, sector, armed.stratagemId)
          const ch = CHASSIS_BY_ID[p0Seat.chassis]
          const ringColor = armed.zoneAnchor
            ? '#ffd24c'
            : throwInfo.isOrbitalLoft
              ? '#a8ff60'
              : throwInfo.onHighGround
                ? '#ffd24c'
                : ch.accent
          const auraColor = armed.zoneAnchor
            ? 'rgba(255, 210, 76, 0.22)'
            : throwInfo.isOrbitalLoft
              ? 'rgba(168, 255, 96, 0.24)'
              : throwInfo.onHighGround
                ? 'rgba(255, 210, 76, 0.24)'
                : 'rgba(95, 231, 255, 0.22)'
          if (armed.zoneAnchor) {
            drawPixelCircle(ctx, armed.zoneAnchor.x, armed.zoneAnchor.y, armed.zoneAnchor.radiusPx, '#ffd24c', {
              dashOn: 5,
              dashOff: 3,
              phase: -marchPhase,
              shadowColor: 'rgba(6, 8, 14, 0.8)',
              cardinalTicks: true,
            })
            drawPixelTag(
              ctx,
              armed.zoneAnchor.x,
              armed.zoneAnchor.y - armed.zoneAnchor.radiusPx - 4,
              armed.zoneAnchor.label,
              '#ffe875',
              '#ffd24c',
            )
          }
          drawPixelDitherDisc(ctx, throwInfo.originX, throwInfo.originY, throwInfo.rangePx, auraColor, 4, 2)
          drawPixelCircle(ctx, throwInfo.originX, throwInfo.originY, throwInfo.rangePx, ringColor, {
            dashOn: 4,
            dashOff: 4,
            phase: marchPhase,
            shadowColor: 'rgba(6, 8, 14, 0.78)',
            cardinalTicks: !armed.zoneAnchor,
          })
          drawPixelTag(
            ctx,
            throwInfo.originX,
            throwInfo.originY - throwInfo.rangePx - 4,
            armed.zoneAnchor ? 'TAP INSIDE GOLD ZONE' : 'TAP MAP TO DROP',
            ringColor,
            ringColor,
          )
        }
        if (activeAim && p0Seat) {
          const throwInfo = resolveHeroThrowInfo(st, p0Seat.seatIndex, sector, activeAim.stratagemId)
          const ch = CHASSIS_BY_ID[p0Seat.chassis]
          const ringColor = activeAim.zoneAnchor
            ? '#ffd24c'
            : throwInfo.isOrbitalLoft
              ? '#a8ff60'
              : throwInfo.onHighGround
                ? '#ffd24c'
                : ch.accent
          const auraColor = activeAim.zoneAnchor
            ? 'rgba(255, 210, 76, 0.22)'
            : throwInfo.isOrbitalLoft
              ? 'rgba(168, 255, 96, 0.24)'
              : throwInfo.onHighGround
                ? 'rgba(255, 210, 76, 0.24)'
                : 'rgba(95, 231, 255, 0.22)'
          const arcPhase = (now / 420) % 1

          // If location-specific Special Stratagem (e.g. Monolith Hellbomb), show its pixel-art location zone perimeter!
          if (activeAim.zoneAnchor) {
            drawPixelCircle(ctx, activeAim.zoneAnchor.x, activeAim.zoneAnchor.y, activeAim.zoneAnchor.radiusPx, '#ffd24c', {
              dashOn: 5,
              dashOff: 3,
              phase: -marchPhase,
              shadowColor: 'rgba(6, 8, 14, 0.8)',
              cardinalTicks: true,
            })
            drawPixelTag(
              ctx,
              activeAim.zoneAnchor.x,
              activeAim.zoneAnchor.y - activeAim.zoneAnchor.radiusPx - 4,
              activeAim.zoneAnchor.label,
              '#ffe875',
              '#ffd24c',
            )
          }

          // Subtle 4x4 pixel-stipple throw-range field around the Hero Commander
          drawPixelDitherDisc(ctx, throwInfo.originX, throwInfo.originY, throwInfo.rangePx, auraColor, 4, 2)

          // Crisp Bresenham pixel-art dashed Hero throw/summon perimeter with cardinal ticks
          drawPixelCircle(ctx, throwInfo.originX, throwInfo.originY, throwInfo.rangePx, ringColor, {
            dashOn: 4,
            dashOff: 4,
            phase: marchPhase,
            shadowColor: 'rgba(6, 8, 14, 0.78)',
            cardinalTicks: !activeAim.zoneAnchor,
          })

          // Compact pixel-boxed modifier badge on the top rim of the Hero's summon ring
          const rimTag = activeAim.zoneAnchor
            ? null
            : throwInfo.isOrbitalLoft
              ? throwInfo.onHighGround
                ? 'ORBITAL LOFT + HIGH GROUND'
                : 'ORBITAL LOFT'
              : throwInfo.onHighGround
                ? 'HIGH GROUND +32'
                : null
          if (rimTag) {
            drawPixelTag(ctx, throwInfo.originX, throwInfo.originY - throwInfo.rangePx - 4, rimTag, ringColor, ringColor)
          }

          const def = STRATAGEM_BY_ID[activeAim.stratagemId]
          const isLethal = def.friendlyFire === 'lethal'
          let clamped = clampStratagemTarget(
            throwInfo.originX,
            throwInfo.originY,
            activeAim.worldX,
            activeAim.worldY,
            throwInfo.rangePx,
            WORLD_W,
            WORLD_H,
          )
          if (activeAim.zoneAnchor) {
            const zc = clampStratagemTarget(
              activeAim.zoneAnchor.x,
              activeAim.zoneAnchor.y,
              clamped.x,
              clamped.y,
              activeAim.zoneAnchor.radiusPx,
              WORLD_W,
              WORLD_H,
            )
            clamped = { x: zc.x, y: zc.y, clamped: clamped.clamped || zc.clamped, distPx: clamped.distPx }
          }
          const targetX = clamped.x
          const targetY = clamped.y
          const targetExplored =
            isWorldPxExplored(st, activeAim.worldX, activeAim.worldY) && isWorldPxExplored(st, targetX, targetY)

          cursorAction = !targetExplored
            ? 'invalid'
            : isLethal || def.category === 'orbital'
              ? 'attack'
              : 'ability'

          // Stepped pixel-art parabolic beacon-throw arc from Hero Commander -> clamped drop point
          const midX = (throwInfo.originX + targetX) / 2
          const arcLift = Math.min(34, 10 + Math.hypot(targetX - throwInfo.originX, targetY - throwInfo.originY) * 0.16)
          const midY = (throwInfo.originY + targetY) / 2 - arcLift
          drawPixelParabola(
            ctx,
            throwInfo.originX,
            throwInfo.originY - 4,
            midX,
            midY,
            targetX,
            targetY,
            !targetExplored ? '#ff3b52' : isLethal ? '#ff606e' : ringColor,
            'rgba(6, 8, 14, 0.78)',
            arcPhase,
          )

          // Pixel-dashed overflow tether when dragging past the Hero's throw ring
          if (clamped.clamped) {
            drawPixelDashedLine(
              ctx,
              targetX,
              targetY,
              activeAim.worldX,
              activeAim.worldY,
              'rgba(255, 210, 76, 0.65)',
              2,
              3,
              marchPhase,
            )
          }

          if (!targetExplored) {
            // Unexplored Fog of War block reticle + pixel X
            drawPixelCircle(ctx, targetX, targetY, Math.min(20, def.radiusPx), '#ff3b52', {
              dashOn: 2,
              dashOff: 2,
              phase: marchPhase,
              shadowColor: 'rgba(6, 8, 14, 0.9)',
            })
            drawPixelLine(ctx, targetX - 5, targetY - 5, targetX + 5, targetY + 5, '#ff3b52', 2)
            drawPixelLine(ctx, targetX + 5, targetY - 5, targetX - 5, targetY + 5, '#ff3b52', 2)
            drawPixelTag(
              ctx,
              targetX,
              targetY - Math.min(20, def.radiusPx) - 5,
              'UNEXPLORED — SCOUT FIRST',
              '#ffb3bc',
              '#ff3b52',
              'rgba(48, 6, 14, 0.94)',
            )
          } else {
            const allyInBlast =
              st.friendlyFireEnabled &&
              isLethal &&
              st.units.some(
                (u) =>
                  u.team === 'ally' &&
                  Math.hypot(u.xFx / 256 - targetX, u.yFx / 256 - targetY) <= def.radiusPx + 4,
              )
            const blastColor = isLethal ? '#ff5464' : def.accentColor
            const blastFill = isLethal ? 'rgba(255, 70, 85, 0.34)' : 'rgba(86, 224, 255, 0.28)'

            // 2x2 pixel-dithered blast/drop zone + Bresenham dashed perimeter + pixel reticle
            drawPixelDitherDisc(ctx, targetX, targetY, def.radiusPx, blastFill, 2, 1)
            drawPixelCircle(ctx, targetX, targetY, def.radiusPx, blastColor, {
              dashOn: 3,
              dashOff: 3,
              phase: -marchPhase,
              shadowColor: 'rgba(6, 8, 14, 0.85)',
            })
            drawPixelReticle(ctx, targetX, targetY, blastColor, Math.min(6, Math.max(4, Math.round(def.radiusPx * 0.22))))

            if (allyInBlast) {
              drawPixelTag(
                ctx,
                targetX,
                targetY - def.radiusPx - 4,
                '! ALLY IN BLAST !',
                '#ff8a94',
                '#ff4d5a',
                'rgba(48, 6, 12, 0.92)',
              )
            } else if (clamped.clamped) {
              drawPixelTag(ctx, targetX, targetY - def.radiusPx - 4, 'MAX RANGE', '#ffd24c', '#ffd24c')
            }
          }
        } else if (hoverPt) {
          const hx = hoverPt.x
          const hy = hoverPt.y
          const hoverExplored = isWorldPxExplored(st, hx, hy)
          let hoverPoiLabel: string | null = null
          if (hoverExplored) {
            if (
              !st.refineryOverclocked &&
              st.campaignMission !== 1 &&
              isWorldPxExplored(st, sector.refineryPad.x, sector.refineryPad.y) &&
              Math.hypot(hx - sector.refineryPad.x, hy - sector.refineryPad.y) <= 22
            ) {
              hoverPoiLabel = POI_NAMES.refinery.toUpperCase()
            } else if (
              !st.seafUnlocked &&
              isWorldPxExplored(st, sector.seafBattery.x, sector.seafBattery.y) &&
              Math.hypot(hx - sector.seafBattery.x, hy - sector.seafBattery.y) <= 22
            ) {
              hoverPoiLabel = POI_NAMES.seaf.toUpperCase()
            } else if (
              st.phase === 'extracting' &&
              !st.extractionArmed &&
              isWorldPxExplored(st, sector.extractionPad.x, sector.extractionPad.y) &&
              Math.hypot(hx - sector.extractionPad.x, hy - sector.extractionPad.y) <= 24
            ) {
              hoverPoiLabel = POI_NAMES.extraction.toUpperCase()
            } else {
              for (const s of st.structures) {
                if (s.destroyed || !isWorldPxExplored(st, s.x, s.y)) continue
                if (s.kind === 'watchtower' && s.team !== 'ally' && Math.hypot(hx - s.x, hy - s.y) <= 18) {
                  hoverPoiLabel = POI_NAMES.watchtower.toUpperCase()
                  break
                }
                if (s.kind === 'medpad' && s.atkCd <= 0 && Math.hypot(hx - s.x, hy - s.y) <= 18) {
                  hoverPoiLabel = POI_NAMES.medpad.toUpperCase()
                  break
                }
                if (s.kind === 'monolith' && Math.hypot(hx - s.x, hy - s.y) <= 22) {
                  hoverPoiLabel = POI_NAMES.monolith.toUpperCase()
                  break
                }
              }
            }
          }

          if (hoverPoiLabel) {
            cursorAction = 'terminal'
            drawPixelTag(ctx, hx, hy - 14, hoverPoiLabel, '#fff2b2', '#ffd24c', 'rgba(28, 20, 6, 0.92)')
          } else if (hoverExplored && !p0Hero?.isAir && !isSectorWalkable(sector, hx, hy)) {
            cursorAction = 'invalid'
          } else {
            cursorAction = 'move'
          }
        } else {
          cursorAction = 'move'
        }
      }

      // Apply crisp 2x native pixel-art desktop cursor matching the live click action!
      if (lastCursorActionRef.current !== cursorAction) {
        lastCursorActionRef.current = cursorAction
        canvas.dataset.cursorAction = cursorAction
        const cursorSpec: Record<
          DesktopCursorAction,
          { readonly path: string; readonly w: number; readonly h: number; readonly hx: number; readonly hy: number; readonly fb: string }
        > = {
          default: { path: 'cursors/cursor-default.png', w: 12, h: 12, hx: 1, hy: 1, fb: 'default' },
          move: { path: 'cursors/cursor-move.png', w: 12, h: 10, hx: 6, hy: 5, fb: 'pointer' },
          attack: { path: 'cursors/cursor-attack.png', w: 12, h: 10, hx: 6, hy: 5, fb: 'crosshair' },
          ability: { path: 'cursors/cursor-ability.png', w: 12, h: 10, hx: 6, hy: 5, fb: 'crosshair' },
          terminal: { path: 'cursors/cursor-repair.png', w: 12, h: 10, hx: 6, hy: 5, fb: 'pointer' },
          invalid: { path: 'cursors/cursor-invalid.png', w: 10, h: 10, hx: 5, hy: 5, fb: 'not-allowed' },
        }
        const cs = cursorSpec[cursorAction]
        canvas.style.cursor = buildPixelCursorCss(cs.path, mui.get(cs.path), cs.w, cs.h, cs.hx, cs.hy, cs.fb, 2)
      }

      ctx.restore()
      stratVfx.drawScreenFlash(ctx, canvas.width, canvas.height, reducedMotion)

      // Off-Screen Active Objective Edge Pointer (16px gold arrow on safe screen perimeter!)
      if (st.phase !== 'victory' && st.phase !== 'defeat') {
        const activeTarget = resolveMissionQuests(st, sector).activePrimaryTarget
        if (activeTarget) {
          const sx = (activeTarget.x - ox) * cam.zoom
          const sy = (activeTarget.y - oy) * cam.zoom
          const padX = 28
          const padTop = canvas.height < 460 ? 52 : 66
          const padBottom = canvas.height < 460 ? 94 : 118
          const inView =
            sx >= padX && sx <= canvas.width - padX && sy >= padTop && sy <= canvas.height - padBottom
          if (!inView) {
            const cx = canvas.width * 0.5
            const cy = canvas.height * 0.5
            const dx = sx - cx
            const dy = sy - cy
            const angle = Math.atan2(dy, dx)
            const halfW = Math.max(24, canvas.width * 0.5 - padX)
            const halfHTop = Math.max(24, cy - padTop)
            const halfHBot = Math.max(24, canvas.height - padBottom - cy)
            const cos = Math.cos(angle)
            const sin = Math.sin(angle)
            const txScale = Math.abs(cos) > 0.001 ? halfW / Math.abs(cos) : 1e6
            const tyScale =
              Math.abs(sin) > 0.001 ? (sin < 0 ? halfHTop : halfHBot) / Math.abs(sin) : 1e6
            const tEdge = Math.min(txScale, tyScale)
            const ax = Math.max(padX, Math.min(canvas.width - padX, cx + cos * tEdge))
            const ay = Math.max(padTop, Math.min(canvas.height - padBottom, cy + sin * tEdge))
            const distM = Math.max(1, Math.round(Math.hypot(activeTarget.x - (p0Hero ? p0Hero.xFx / 256 : cam.x), activeTarget.y - (p0Hero ? p0Hero.yFx / 256 : cam.y)) / 8))
            const pulse = reducedMotion ? 1 : 0.8 + 0.2 * Math.sin(now * 0.008)
            ctx.save()
            ctx.globalAlpha = pulse
            ctx.translate(ax, ay)
            ctx.rotate(angle)
            ctx.beginPath()
            ctx.moveTo(10, 0)
            ctx.lineTo(-7, -7)
            ctx.lineTo(-4, 0)
            ctx.lineTo(-7, 7)
            ctx.closePath()
            ctx.fillStyle = '#ffd24c'
            ctx.fill()
            ctx.lineWidth = 1.5
            ctx.strokeStyle = '#070a14'
            ctx.stroke()
            ctx.restore()
            ctx.save()
            ctx.font = '700 9.5px monospace'
            ctx.textAlign = 'center'
            ctx.textBaseline = 'middle'
            const label = `${distM}m`
            const lx = Math.max(24, Math.min(canvas.width - 24, ax - cos * 18))
            const ly = Math.max(padTop, Math.min(canvas.height - padBottom, ay - sin * 16))
            ctx.fillStyle = 'rgba(7, 10, 18, 0.82)'
            ctx.fillRect(lx - 15, ly - 7, 30, 14)
            ctx.fillStyle = '#ffe588'
            ctx.fillText(label, lx, ly + 0.5)
            ctx.restore()
          }
        }
      }

      // Subtle peripheral Low-HP / Fresh-Hit crimson edge vignette (non-blocking, screen space!)
      if (p0Hero && st.phase !== 'victory' && st.phase !== 'defeat') {
        const hpRatio = p0Hero.hp / Math.max(1, p0Hero.maxHp)
        const hitPulse =
          !reducedMotion && st.frame - p0Hero.lastDamagedFrame <= 14
            ? (1 - (st.frame - p0Hero.lastDamagedFrame) / 14) * 0.22
            : 0
        const lowPulse =
          hpRatio < 0.34
            ? ((reducedMotion ? 0.14 : 0.14 + 0.08 * (0.5 + 0.5 * Math.sin(now * 0.01))) * (1 - hpRatio / 0.34))
            : 0
        const vigAlpha = Math.min(0.32, Math.max(hitPulse, lowPulse))
        if (vigAlpha > 0.015) {
          // Pre-baked 64x64 crimson edge vignette (avoids per-frame createRadialGradient + mobile 2D fill stall!)
          let vigCanvas = damageVigCanvasRef.current
          if (!vigCanvas) {
            vigCanvas = document.createElement('canvas')
            vigCanvas.width = 64
            vigCanvas.height = 64
            const vctx = vigCanvas.getContext('2d')!
            const grad = vctx.createRadialGradient(32, 32, 18, 32, 32, 42)
            grad.addColorStop(0, 'rgba(180, 16, 36, 0)')
            grad.addColorStop(1, 'rgba(220, 28, 52, 1)')
            vctx.fillStyle = grad
            vctx.fillRect(0, 0, 64, 64)
            damageVigCanvasRef.current = vigCanvas
          }
          ctx.save()
          ctx.imageSmoothingEnabled = true
          ctx.globalAlpha = vigAlpha
          ctx.drawImage(vigCanvas, 0, 0, canvas.width, canvas.height)
          ctx.restore()
        }
      }

      // Render-only Killstreak Arcade Callout Pill (measures live HUD bounds so it NEVER overlaps 1–2 Boss bars, expanded Mission Orders, Minimap, or Dock on any viewport!)
      const sr = streakRef.current
      if (sr.bannerText && st.phase !== 'victory' && st.phase !== 'defeat') {
        const bt = Math.min(1, sr.bannerAge / sr.bannerDuration)
        const enter = reducedMotion ? 1 : Math.min(1, bt / 0.14)
        const fadeOut = bt > 0.72 ? Math.max(0, 1 - (bt - 0.72) / 0.28) : 1
        ctx.save()
        ctx.font = '900 11px monospace'
        const tw = ctx.measureText(sr.bannerText).width
        const bw = Math.round(tw + 20)
        const bh = 22
        let cx = canvas.width * 0.5
        let safeTop = canvas.height < 460 ? 52 : 76
        let safeBottom = canvas.height - (canvas.height < 460 ? 96 : 140)
        if (typeof document !== 'undefined') {
          const cache = hudRectCacheRef.current
          if (now - cache.ts >= 200 || sr.bannerAge < 0.04) {
            cache.ts = now
            const cRect = canvas.getBoundingClientRect()
            const relRect = (sel: string) => {
              const el = document.querySelector(sel)
              if (!el) return null
              const r = el.getBoundingClientRect()
              if (r.width <= 0 || r.height <= 0) return null
              return {
                left: r.left - cRect.left,
                right: r.right - cRect.left,
                top: r.top - cRect.top,
                bottom: r.bottom - cRect.top,
              }
            }
            cache.dockR = relRect('.dock-stack')
            cache.bossR = relRect('.apex-boss-stack')
            cache.questR = relRect('.quest-panel')
            cache.radarR = relRect('.radar')
          }
          const { dockR, bossR, questR, radarR } = cache
          if (dockR) safeBottom = Math.min(safeBottom, dockR.top - 8)
          if (bossR) {
            if (bossR.top > canvas.height * 0.5) {
              safeBottom = Math.min(safeBottom, bossR.top - 8)
            } else {
              safeTop = Math.max(safeTop, bossR.bottom + 8)
            }
          }
          const bannerLeft = cx - bw / 2
          const bannerRight = cx + bw / 2
          const overlapsX = (r: { left: number; right: number } | null) =>
            Boolean(r && bannerLeft < r.right + 6 && bannerRight > r.left - 6)
          if (overlapsX(radarR) && radarR) {
            safeTop = Math.max(safeTop, radarR.bottom + 8)
          }
          if (overlapsX(questR) && questR) {
            if (questR.bottom + 8 + bh <= safeBottom) {
              safeTop = Math.max(safeTop, questR.bottom + 8)
            } else if (questR.right + 8 + bw <= canvas.width - 8) {
              cx = Math.round(questR.right + 8 + bw / 2)
            } else {
              // No unobstructed gap on tiny portrait with expanded Orders + Boss bar(s): suppress banner cleanly!
              safeTop = Math.max(safeTop, questR.bottom + 8)
            }
          }
        }
        // Only draw when there is strictly unobstructed vertical room between safeTop and safeBottom!
        if (safeTop + bh <= safeBottom) {
          const baseCy = Math.round(safeTop + bh / 2)
          const slideOffset = Math.round((1 - enter) * 6)
          const cy = Math.min(Math.round(safeBottom - bh / 2), baseCy + slideOffset)
          const bx = Math.max(6, Math.min(canvas.width - bw - 6, Math.round(cx - bw / 2)))
          const by = Math.round(cy - bh / 2)
          ctx.globalAlpha = fadeOut
          ctx.fillStyle = 'rgba(8, 12, 22, 0.9)'
          ctx.fillRect(bx, by, bw, bh)
          ctx.strokeStyle = sr.bannerColor
          ctx.lineWidth = 2
          ctx.strokeRect(bx, by, bw, bh)
          ctx.fillStyle = sr.bannerColor
          ctx.textAlign = 'center'
          ctx.textBaseline = 'middle'
          ctx.fillText(sr.bannerText, bx + bw / 2, cy + 0.5)
        }
        ctx.restore()
      }

      // Mobile Floating Virtual Thumbstick overlay (canvas backing store is 1:1 CSS px, so no DPR inflation!)
      const joy = joyRef.current
      if (joy && joy.active) {
        const bx = joy.baseX
        const by = joy.baseY
        const dx = joy.curX - joy.baseX
        const dy = joy.curY - joy.baseY
        const maxR = 46
        const len = Math.hypot(dx, dy)
        const clampScale = len > maxR ? maxR / len : 1
        const kx = joy.baseX + dx * clampScale
        const ky = joy.baseY + dy * clampScale
        ctx.save()
        ctx.beginPath()
        ctx.arc(bx, by, maxR, 0, Math.PI * 2)
        ctx.fillStyle = 'rgba(10, 18, 32, 0.42)'
        ctx.fill()
        ctx.lineWidth = 2
        ctx.strokeStyle = 'rgba(98, 242, 255, 0.72)'
        ctx.stroke()
        ctx.beginPath()
        ctx.arc(kx, ky, 18, 0, Math.PI * 2)
        ctx.fillStyle = 'rgba(98, 242, 255, 0.82)'
        ctx.fill()
        ctx.lineWidth = 2
        ctx.strokeStyle = '#ffffff'
        ctx.stroke()
        ctx.restore()
      }

      raf = requestAnimationFrame(render)
    }

    raf = requestAnimationFrame(render)
    return () => cancelAnimationFrame(raf)
  }, [biome, catalog, sector, stateRef, cameraRef, canvasRefOut])

  const emitJoyVector = (dx: number, dy: number) => {
    const len = Math.hypot(dx, dy)
    if (len < 8) {
      onJoystickChange?.(0, 0)
      return
    }
    const clamped = Math.min(46, len)
    const scale = Math.round((clamped / 46) * 127)
    onJoystickChange?.(Math.round((dx / len) * scale), Math.round((dy / len) * scale))
  }

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const joy = joyRef.current
    if (e.pointerType === 'touch' && joy && joy.pointerId === e.pointerId) {
      const rect = e.currentTarget.getBoundingClientRect()
      joy.curX = e.clientX - rect.left
      joy.curY = e.clientY - rect.top
      const dist = Math.hypot(joy.curX - joy.baseX, joy.curY - joy.baseY)
      if (dist > joy.movedPx) joy.movedPx = dist
      if (dist >= 10) {
        joy.active = true
      }
      if (joy.active) {
        emitJoyVector(joy.curX - joy.baseX, joy.curY - joy.baseY)
      }
      return
    }
    if (e.pointerType === 'touch') return
    const pt = screenToWorldRef.current(e.clientX, e.clientY)
    hoverWorldRef.current = pt
    onHoverWorldChange?.(pt)
    // Hold Right-Click to continuously kite / steer Hero like a PC MOBA!
    if (rightDragActiveRef.current && pt) {
      const tNow = performance.now()
      if (tNow - lastRightMoveMsRef.current >= 65) {
        lastRightMoveMsRef.current = tNow
        onRightClickWorld?.(pt.x, pt.y)
      }
    }
  }

  const handlePointerLeave = () => {
    hoverWorldRef.current = null
    onHoverWorldChange?.(null)
    rightDragActiveRef.current = false
  }

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (pausedPropRef.current) return
    const rect = e.currentTarget.getBoundingClientRect()
    const pt = screenToWorldRef.current(e.clientX, e.clientY)
    if (!pt) return

    // Desktop Right-Click (button 2): MOBA move/kite + cancel any armed Stratagem!
    if (e.pointerType !== 'touch' && e.button === 2) {
      e.preventDefault()
      rightDragActiveRef.current = true
      lastRightMoveMsRef.current = performance.now()
      pingsRef.current.push({ x: pt.x, y: pt.y, age: 0 })
      playMarchOrderSfx()
      if (onRightClickWorld) {
        onRightClickWorld(pt.x, pt.y)
      } else {
        onTapWorld(pt.x, pt.y)
      }
      return
    }

    // Touch on Left 55% of canvas (when no Stratagem is armed): arm Floating Virtual Thumbstick (quick tap still marches!)
    if (
      e.pointerType === 'touch' &&
      !armedStratagemRef.current.stratagemId &&
      e.clientX - rect.left <= rect.width * 0.58 &&
      !joyRef.current
    ) {
      try {
        e.currentTarget.setPointerCapture(e.pointerId)
      } catch {}
      joyRef.current = {
        pointerId: e.pointerId,
        baseX: e.clientX - rect.left,
        baseY: e.clientY - rect.top,
        curX: e.clientX - rect.left,
        curY: e.clientY - rect.top,
        active: false,
        movedPx: 0,
        startMs: performance.now(),
      }
      return
    }

    pingsRef.current.push({ x: pt.x, y: pt.y, age: 0 })
    if (!armedStratagemRef.current.stratagemId) playMarchOrderSfx()
    onTapWorld(pt.x, pt.y)
  }

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.button === 2) rightDragActiveRef.current = false
    const joy = joyRef.current
    if (joy && joy.pointerId === e.pointerId) {
      const wasTap = !joy.active && joy.movedPx < 10
      joyRef.current = null
      onJoystickChange?.(0, 0)
      if (wasTap && !pausedPropRef.current) {
        const pt = screenToWorldRef.current(e.clientX, e.clientY)
        if (pt) {
          pingsRef.current.push({ x: pt.x, y: pt.y, age: 0 })
          onTapWorld(pt.x, pt.y)
        }
      }
    }
  }

  const handlePointerCancel = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.button === 2) rightDragActiveRef.current = false
    const joy = joyRef.current
    if (joy && joy.pointerId === e.pointerId) {
      joyRef.current = null
      onJoystickChange?.(0, 0)
    }
  }

  return (
    <canvas
      ref={localCanvasRef}
      className="battle-canvas"
      onContextMenu={(e) => e.preventDefault()}
      onPointerMove={handlePointerMove}
      onPointerLeave={handlePointerLeave}
      onPointerDown={handlePointerDown}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerCancel}
    />
  )
})
