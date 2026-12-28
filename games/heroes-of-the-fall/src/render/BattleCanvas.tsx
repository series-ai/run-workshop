import { memo, useEffect, useMemo, useRef } from 'react'
import type { AssetRef } from '../assetSource'
import type { PlanetThemeId } from '../catalog'
import { FOG_EXPLORED, FOG_UNEXPLORED, FOG_VISIBLE } from '../sim/fogOfWar'
import { resolveMissionQuests } from '../sim/quests'
import { isSectorWalkable, MAP_TILES_H, MAP_TILES_W, TILE_PX, WORLD_H, WORLD_W, type GeneratedSector } from '../sim/sectorGen'
import { ENEMY_FRONT_BY_THEME, isWorldPxExplored, resolveHeroThrowInfo, type HeroesFallState, type SimUnit } from '../sim/step'
import { CHASSIS_BY_ID, clampStratagemTarget, STRATAGEM_BY_ID, type StratagemId } from '../sim/stratagems'
import { POI_NAMES } from '../ui/poiNames'
import {
  drawPixelCircle,
  drawPixelDashedLine,
  drawPixelDitherDisc,
  drawPixelEllipse,
  drawPixelLine,
  drawPixelParabola,
  drawPixelReticle,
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
import { battleSheetRefs, clipMs, drawMissing, MISSING_SIZE, useBit8Art, type BakedGround } from './bit8/art'
import type { Bit8Sprite } from './bit8/format'
import { isLiquidAt, LIQUID_FRAMES } from './bit8/terrain'
import { CrowdSpread } from './bit8/crowd'
import { AIR_LIFT, liftOf, unitArtId, UnitAnimator } from './bit8/units'
import { drawBeam, drawBlast, drawEdgeDither, drawSkyBeam, fadeRing } from './bit8/effects'
import { drawText, measureText } from './bit8/text'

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

const STORY_MARK: Readonly<Record<GeneratedSector['storyMarkers'][number]['kind'], string>> = {
  'fallen-trooper': 'mark:fallen-trooper',
  'wreck-scorch': 'mark:scorch',
  'ichor-trail': 'mark:ichor',
  'seaf-signpost': 'mark:signpost',
  'crystal-flecks': 'mark:crystal-flecks',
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

/** Screen pixels for one font pixel. The canvas has one pixel for each CSS pixel. */
let tagUnit = 0.5

/** Badge with a 1 px frame, centered above a point. The text is always on the screen grid. */
function drawPixelTag(
  ctx: CanvasRenderingContext2D,
  cx: number,
  by: number,
  text: string,
  textColor: string,
  borderColor: string,
  bgColor = '#0a0d18',
): void {
  const u = tagUnit
  const w = measureText(text) + 8
  const h = 13
  const x = Math.round((cx - (w * u) / 2) / u) * u
  const y = Math.round((by - h * u) / u) * u
  ctx.fillStyle = '#05060c'
  ctx.fillRect(x + u, y + u, w * u, h * u)
  ctx.fillStyle = bgColor
  ctx.fillRect(x, y, w * u, h * u)
  ctx.fillStyle = borderColor
  ctx.fillRect(x + u, y, (w - 2) * u, u)
  ctx.fillRect(x + u, y + (h - 1) * u, (w - 2) * u, u)
  ctx.fillRect(x, y + u, u, (h - 2) * u)
  ctx.fillRect(x + (w - 1) * u, y + u, u, (h - 2) * u)
  drawText(ctx, text, x + 4 * u, y + 3 * u, u, textColor)
}

/** Health bar with a dark frame. `by` is its lowest row. */
function drawBar(ctx: CanvasRenderingContext2D, cx: number, by: number, w: number, h: number, part: number, color: string, light: string): void {
  const x = Math.round(cx - w / 2)
  const y = Math.round(by - h)
  ctx.fillStyle = '#0a0c1a'
  ctx.fillRect(x - 1, y - 1, w + 2, h + 2)
  ctx.fillStyle = '#3a3448'
  ctx.fillRect(x, y, w, h)
  const fill = Math.max(1, Math.round(w * Math.max(0, Math.min(1, part))))
  ctx.fillStyle = color
  ctx.fillRect(x, y, fill, h)
  if (h > 1) {
    ctx.fillStyle = light
    ctx.fillRect(x, y, fill, 1)
  }
}

/** Arrow in one of 8 directions, from 2 px blocks: no rotation, so no soft edge. */
function drawEdgeArrow(ctx: CanvasRenderingContext2D, x: number, y: number, angle: number): void {
  const octant = ((Math.round(angle / (Math.PI / 4)) % 8) + 8) % 8
  const straight = ['#......', '##.....', '####...', '######.', '#######', '######.', '####...', '##.....', '#......']
  // Shapes point to the east and to the north-east. The other six are quarter turns.
  const rows = octant % 2 === 0 ? straight : ['..######', '...#####', '....####', '...#####', '..###.##', '.###...#', '###.....', '##......']
  const turns = octant % 2 === 0 ? octant / 2 : (octant + 1) / 2
  const w = rows[0]!.length
  const h = rows.length
  for (const [color, grow] of [['#0a0c1a', 2], ['#ffd24c', 0]] as const) {
    ctx.fillStyle = color
    rows.forEach((row, r) => {
      for (let c = 0; c < w; c++) {
        if (row[c] !== '#') continue
        let px = c * 2 - w
        let py = r * 2 - h
        for (let i = 0; i < turns; i++) [px, py] = [-py - 2, px]
        ctx.fillRect(x + px - grow, y + py - grow, 2 + grow * 2, 2 + grow * 2)
      }
    })
  }
}

/** Shot sprite. An enemy bolt uses the weapon of the front, so the player can see its faction. */
function shotArt(p: Pick<HeroesFallState['projectiles'][number], 'kind' | 'team'>, theme: PlanetThemeId): string {
  if (p.kind === 'shell') return theme === 'temperate' && p.team === 'eldritch' ? 'fx:shot-bone' : 'fx:shot-shell'
  if (p.team === 'ally' || theme === 'tundra') return 'fx:shot-bullet'
  return theme === 'temperate' ? 'fx:shot-psi' : theme === 'volcanic' ? 'fx:shot-acid' : 'fx:shot-plasma'
}

export const BattleCanvas = memo(function BattleCanvas({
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
  const bakedTerrainRef = useRef<BakedGround | null>(null)
  const animatorRef = useRef(new UnitAnimator())
  const crowdRef = useRef(new CrowdSpread())
  /** Distance from the start of each shot in the state to the muzzle, and its first `ticksLeft`. */
  const shotStartsRef = useRef(new Map<number, { readonly dx: number; readonly dy: number; readonly ticks: number }>())
  /** Render clock of the fight in ms. It stops when the game is paused. */
  const fightMsRef = useRef(0)
  const fogCanvasRef = useRef<HTMLCanvasElement | null>(null)
  const fogImgDataRef = useRef<ImageData | null>(null)
  const fogLastBufRef = useRef<Uint8Array | null>(null)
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
    alertR: { left: number; right: number; top: number; bottom: number } | null
  }>({ ts: 0, dockR: null, bossR: null, questR: null, radarR: null, alertR: null })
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

  const assetRefs = useMemo(() => battleSheetRefs(sector.theme), [sector.theme])
  const bit8Refs = useMemo(() => battleSheetRefs(sector.theme), [sector.theme])
  const art = useBit8Art(bit8Refs)
  const artRef = useRef(art)
  artRef.current = art

  useEffect(() => {
    bakedTerrainRef.current = art ? art.bakeGround(sector) : null
  }, [sector, art])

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
      const art = artRef.current
      if (!art) {
        raf = requestAnimationFrame(render)
        return
      }
      tagUnit = Math.max(1, Math.floor(cam.zoom / 2)) / cam.zoom

      // Clear render-only FX & smoothed unit poses when a new sector/hero session starts at frame 0
      const simAdvanced = st.frame !== lastEventFrameRef.current
      if (st.frame < lastEventFrameRef.current) {
        fxRef.current = []
        stratVfxRef.current.clear()
        pingsRef.current = []
        unitPoseRef.current.clear()
        animatorRef.current.clear()
        crowdRef.current.clear()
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
      if (!pausedPropRef.current) fightMsRef.current += fxDt * 1000
      const ms = fightMsRef.current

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
      const artIdOf = (u: Pick<SimUnit, 'kind' | 'team' | 'spriteId'>) => unitArtId(u, art.manifest)
      const animator = animatorRef.current
      const crowd = crowdRef.current
      animator.observe(
        st.units,
        artIdOf,
        (u) => poses.get(u.id)!,
        ms,
        (x, y) => st.husks.some((h) => Math.abs(h.x - x) < 8 && Math.abs(h.y - y) < 8),
        (id) => crowd.of(id),
      )
      // After `observe`, because the body of a dead unit uses its last offset.
      crowd.update(st.units, (id) => poses.get(id)!, st.seats[localSeatRef.current]?.heroUnitId ?? null, fxDt)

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
            sector.theme === 'tundra'
              ? '#c8e4f5'
              : sector.theme === 'volcanic'
                ? '#785a50'
                : sector.theme === 'desert'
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
          const { ground, liquid } = bakedTerrainRef.current
          ctx.drawImage(ground, visX0, visY0, visW, visH, visX0, visY0, visW, visH)
          if (liquid) {
            const frame = liquid.frames[Math.floor(now / 160) % LIQUID_FRAMES]!
            const lx = Math.max(visX0, liquid.x)
            const ly = Math.max(visY0, liquid.y)
            const lw = Math.min(visX1, liquid.x + frame.width) - lx
            const lh = Math.min(visY1, liquid.y + frame.height) - ly
            if (lw > 0 && lh > 0) ctx.drawImage(frame, lx - liquid.x, ly - liquid.y, lw, lh, lx, ly, lw, lh)
          }
        }
      } else {
        ctx.fillStyle = '#1f2e22'
        ctx.fillRect(visX0, visY0, visW, visH)
      }

      // 2. Pads, ramps, bridges, and marks on the ground
      for (const p of bakedTerrainRef.current?.pieces ?? []) {
        if (p.x + 40 < ox || p.x - 40 > ox + viewW || p.y + 40 < oy || p.y - 40 > oy + viewH) continue
        const active = p.sprite === 'pad:extraction' && st.phase === 'extracting'
        art.drawObject(ctx, art.need(p.sprite), p.x, p.y, ms, false, active ? 'active' : p.clip)
      }
      const drawMark = (id: string, x: number, y: number) => {
        if (id === 'mark:fallen-trooper' || id === 'mark:signpost') art.drawObject(ctx, art.need(id), Math.round(x), Math.round(y), ms)
        else art.drawForm(ctx, id, Math.round(x) * 7 + Math.round(y), Math.round(x), Math.round(y))
      }
      for (const sm of sector.storyMarkers) {
        if (sm.x + 12 < ox || sm.x - 12 > ox + viewW || sm.y + 12 < oy || sm.y - 12 > oy + viewH) continue
        drawMark(STORY_MARK[sm.kind], sm.x, sm.y)
      }
      for (const d of st.decals) {
        if (d.x + 20 < ox || d.x - 20 > ox + viewW || d.y + 20 < oy || d.y - 20 > oy + viewH) continue
        if (!isLiquidAt(sector, d.x, d.y)) drawMark(`mark:${d.kind}`, d.x, d.y)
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
          pulse > 0.5 ? '#ffd24c' : '#c8902c',
          { dashOn: 4, dashOff: 3, phase, shadowColor: '#0a0c1a', cardinalTicks: true },
        )
        const padColor = st.extractionArmed ? '#5ee88d' : '#ffd24c'
        const padLabel = st.extractionArmed ? 'HOLD PAD' : POI_NAMES.extraction.toUpperCase()
        drawPixelTag(ctx, sector.extractionPad.x, sector.extractionPad.y - 20, padLabel, padColor, padColor)
      }

      // Ground march pings (crisp expanding pixel ripple + animated chevron marker)
      for (const p of pingsRef.current) {
        const pt = Math.min(1, p.age / 0.65)
        art.drawFx(ctx, 'fx:order-move', p.x, p.y, pt)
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

      /** True when a unit is behind a tall object. The object then draws with a checkerboard veil. */
      const hides = (rise: number, reach: number, x: number, y: number): boolean =>
        rise > 12 &&
        st.units.some((u) => {
          const p = poses.get(u.id)!
          return p.y < y && p.y > y - rise - 2 && Math.abs(p.x - x) < reach + 5 && (u.team === 'ally' || isVisiblePx(p.x | 0, p.y | 0))
        })

      const drawProp = (prop: GeneratedSector['props'][number]) => {
        const s = art.need(`prop:${prop.id}`)
        art.drawObject(ctx, s, prop.x, prop.y, ms + prop.x * 7, hides(s.rise, s.reach, prop.x, prop.y))
      }

      const drawHusk = (h: HeroesFallState['husks'][number]) => {
        // The body twitches, then it rises in the last second before it stands up.
        const s = art.need('risen-husk')
        const riseMs = clipMs(art.clip(s, 'rise'))
        const left = (h.ticksLeft * 1000) / 30
        if (left < riseMs) art.drawObject(ctx, s, h.x, h.y, riseMs - left, false, 'rise')
        else art.drawObject(ctx, s, h.x, h.y, ms)
        const pct = 1 - h.ticksLeft / 240
        drawPixelCircle(ctx, h.x, h.y, 6, '#c85cff', { progress: pct })
      }

      const drawStructure = (s: HeroesFallState['structures'][number]) => {
        const sprite = art.need(s.spriteId)
        const { rise } = sprite
        const damaged = s.kind === 'seaf' ? !st.seafUnlocked : s.hp < s.maxHp * 0.5
        const drawArt = (state: 0 | 1 | 2) => {
          const names = state === 2 ? ['destroyed', 'wreck', 'death'] : state === 1 ? ['damaged', 'locked'] : []
          const clip = names.find((n) => n in sprite.clips) ?? 'idle'
          art.drawObject(ctx, sprite, s.x, s.y, state === 2 ? 1e9 : ms, hides(sprite.rise, sprite.reach, s.x, s.y), clip)
        }
        if (s.kind === 'watchtower' || s.kind === 'medpad' || s.kind === 'resource') {
          drawArt(s.kind !== 'resource' ? 0 : st.totalHarvested >= st.resourceQuota ? 2 : st.totalHarvested >= st.resourceQuota * 0.6 ? 1 : 0)
          if (s.kind === 'watchtower') {
            drawPixelCircle(
              ctx,
              s.x,
              s.y,
              12,
              s.team === 'ally' ? '#5ee88d' : '#5fe7ff',
              s.team === 'ally' ? {} : { dashOn: 3, dashOff: 3 },
            )
            if (s.team !== 'ally') {
              drawPixelTag(ctx, s.x, s.y - rise - 3, 'DISH [TERM]', '#9ef6ff', '#5fe7ff')
            }
          } else if (s.kind === 'medpad' && s.atkCd <= 0) {
            drawPixelTag(ctx, s.x, s.y - rise - 3, 'MED [TERM]', '#98f5be', '#5ee88d')
          }
          return
        }

        if (!s.destroyed) {
          const { reach } = sprite
          const ring = s.team === 'ally' ? '#4db8ff' : s.team === 'neutral' ? '#e8ecf4' : '#e0405c'
          drawPixelEllipse(ctx, s.x, s.y + 1, reach + 4, Math.round(reach * 0.55) + 2, '#0a0c1a')
          drawPixelEllipse(ctx, s.x, s.y, reach + 4, Math.round(reach * 0.55) + 2, ring)
        }
        drawArt(s.destroyed ? 2 : damaged ? 1 : 0)
        if (s.kind === 'seaf') {
          drawPixelCircle(
            ctx,
            s.x,
            s.y,
            16,
            st.seafUnlocked ? '#5ee88d' : '#ffd24c',
            { progress: st.seafUnlocked ? 1 : Math.max(0.12, st.seafProgress / 60), shadowColor: '#0a0c1a' },
          )
          const nearHero = p0Hero && Math.hypot((p0Hero.xFx >> 8) - s.x, (p0Hero.yFx >> 8) - s.y) <= 64
          if (nearHero || !st.seafUnlocked) {
            drawPixelTag(
              ctx,
              s.x,
              s.y - rise - 3,
              nearHero ? (st.seafUnlocked ? `${POI_NAMES.seaf.toUpperCase()} READY` : POI_NAMES.seaf.toUpperCase()) : '>_',
              st.seafUnlocked ? '#98f5be' : '#ffe88a',
              st.seafUnlocked ? '#5ee88d' : '#ffd24c',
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
              s.y - rise - 3,
              nearHero ? POI_NAMES.refinery.toUpperCase() : '>_',
              '#9effd8',
              '#4df5b4',
            )
          }
          return
        }
        if (!s.destroyed) {
          if (s.hp < s.maxHp * 0.6) art.drawFxLoop(ctx, 'fx:burn', s.x + 3, s.y - Math.round(rise * 0.6), now)
          drawBar(ctx, s.x, s.y - rise - 3, s.kind === 'monolith' ? 28 : 16, 2, s.hp / s.maxHp, '#a24be0', '#e4a8ff')
        }
      }

      // Units (Heroes, Drop Squads, Turrets, Tanks, Eldritch Horde)
      const drawUnit = (u: SimUnit) => {
        const pose = poses.get(u.id)
        // The true position is for the fog and the danger rings. The unit draws at its crowd offset.
        const trueX = snapPx(pose ? pose.x : u.xFx / 256)
        const trueY = snapPx(pose ? pose.y : u.yFx / 256)
        const [shiftX, shiftY] = crowd.of(u.id)
        const ux = snapPx((pose ? pose.x : u.xFx / 256) + shiftX)
        const uy = snapPx((pose ? pose.y : u.yFx / 256) + shiftY)
        const isMoving = pose ? pose.stillMs < 120 : false
        if (u.team === 'eldritch' && !isVisiblePx(trueX | 0, trueY | 0)) return
        const artId = artIdOf(u)
        const sprite: Bit8Sprite | undefined = art.sprite(artId)
        const size = sprite ?? MISSING_SIZE
        const lift = liftOf(u.isAir, sprite)
        /** Highest row of the body. Bars, pips and tags go above it. */
        const topY = Math.round(uy - lift - size.rise)

        // Team ring on the ground. The local hero has the largest one.
        if (u.kind === 'hero') {
          const ch = CHASSIS_BY_ID[st.seats[u.seatIndex]!.chassis]
          const isLocal = u.seatIndex === mySeatIdx
          const color = isLocal ? '#62f2ff' : ch.accent
          drawPixelEllipse(ctx, ux, uy + 1, 11, 6, '#0a0c1a')
          drawPixelEllipse(ctx, ux, uy, 11, 6, color)
          if (isLocal) drawPixelEllipse(ctx, ux, uy, 9, 5, color)
        } else if (u.team === 'ally') {
          const rx = Math.min(16, Math.max(6, size.reach - 1))
          drawPixelEllipse(ctx, ux, uy + 1, rx, Math.round(rx * 0.55), '#0a0c1a')
          drawPixelEllipse(ctx, ux, uy, rx, Math.round(rx * 0.55), '#4db8ff')
        }

        if (sprite) animator.draw(ctx, art, artId, u, ux, uy, isMoving, ms)
        else {
          if (u.isAir) drawPixelDitherDisc(ctx, ux, uy + 1, 5, '#0a0c1a', 2, 1)
          drawMissing(ctx, art.manifest, artId, ux, uy - lift)
        }

        // The coil of the arc spire: its range is a danger to all units, so the ring stays exact.
        if (u.kind === 'tesla') {
          const beat = Math.floor(now / 110)
          drawPixelCircle(ctx, ux, uy, 38, beat % 2 === 0 ? '#ffd24c' : '#4df8ff', {
            dashOn: 4,
            dashOff: 4,
            phase: Math.floor(now / 100),
          })
          const arcSeed = u.id * 37 + Math.floor(now / 85)
          const angle = ((arcSeed % 12) / 12) * Math.PI * 2
          drawPixelLightning(ctx, ux, topY + 2, ux + Math.cos(angle) * 14, uy + Math.sin(angle) * 10, '#4df8ff', arcSeed, {
            width: 1,
            jitter: 6,
            segments: 4,
          })
        }

        // EMP Stun static shimmer or Solaris Recon Mark target diamond
        if (u.empStunTicks > 0) {
          art.drawFxLoop(ctx, 'fx:stun', ux, topY - 4, now)
        }
        if (u.markedTicks > 0) {
          ctx.fillStyle = '#ffd24c'
          ctx.fillRect(Math.round(ux - 2), topY - 9, 4, 2)
          ctx.fillStyle = '#4df8ff'
          ctx.fillRect(Math.round(ux - 1), topY - 10, 2, 4)
        }

        // Harvester cargo glow + crisp HP bar
        if (u.kind === 'harvester' && (u.carryResources ?? 0) > 0) {
          ctx.fillStyle = '#ffe066'
          ctx.fillRect(Math.round(ux - 2), topY - 8, 4, 2)
        }

        // Unalerted Wandering Patrol Leader recon chevron
        if (u.team === 'eldritch' && u.patrolRouteIdx !== undefined && !u.patrolAlerted && u.kind === 'E04') {
          ctx.fillStyle = '#ff9c42'
          ctx.fillRect(Math.round(ux - 2), topY - 8, 4, 1)
          ctx.fillRect(Math.round(ux - 1), topY - 9, 2, 1)
        }

        // Urgent Interruptible Rift Breach Sky-Flare Call-In!
        if ((u.breachCastTicks ?? 0) > 0) {
          const castTicks = u.breachCastTicks ?? 0
          const flareBlink = (Math.floor(now / 90) & 1) === 0
          ctx.fillStyle = flareBlink ? '#ff4d88' : '#c85cff'
          ctx.fillRect(Math.round(trueX - 1), Math.round(trueY - 210), 2, 210)
          ctx.fillStyle = '#ffffff'
          ctx.fillRect(Math.round(trueX), Math.round(trueY - 210), 1, 210)
          const shrinkR = Math.max(5, Math.round((castTicks / 90) * 18))
          drawPixelCircle(ctx, trueX, trueY, shrinkR, '#ff4d88', { dashOn: 2, dashOff: 2, shadowColor: '#0a0c1a' })
          drawPixelTag(ctx, ux, topY - 7, `BREACH ${(castTicks / 30).toFixed(1)}s!`, '#ff9ab8', '#ff4d88')
        }

        // Colossal Boss Walker special visual states: Shields, Tethers, Anchored/Overheat/Bay windows & Windups!
        if (u.isColossal) {
          const midY = Math.round(uy - size.rise / 2)
          // S25 Zenith Tripod: Gleaming Cyan Aegis Prism Shield dome!
          if ((u.bossShieldHp ?? 0) > 0) {
            // Forms 3 and 4 of the dome are closed and have sparks. Form 2 is the white one, for a hit.
            const form = animator.flashes(u.id, ms) ? 2 : 3 + (Math.floor(now / 140) & 1)
            art.drawForm(ctx, 'fx:emp', form, ux, midY)
          }
          // S26 Astrolabe Monolith-Walker: Golden Sanctuary Tether beams to nearby Solaris troops!
          if (u.kind === 'S26' && !u.bossArmorBroken && u.empStunTicks <= 0) {
            for (const allyE of st.units) {
              if (allyE.team !== 'eldritch' || allyE.isColossal || allyE.hp <= 0) continue
              const ax = allyE.xFx / 256
              const ay = allyE.yFx / 256
              if ((ax - ux) * (ax - ux) + (ay - uy) * (ay - uy) <= 68 * 68) {
                const [allyDx, allyDy] = crowd.of(allyE.id)
                drawPixelLine(ctx, ux, midY, ax + allyDx, ay + allyDy - 4, '#e0b040', 1)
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
              drawPixelTag(ctx, ux, topY - 9, `BELL TOLL ${(wt / 30).toFixed(1)}s!`, '#f2b8ff', '#c85cff')
            } else if (u.kind === 'E10') {
              const pr = 8 + Math.round((1 - wt / 30) * 14)
              drawPixelDitherDisc(ctx, ux, topY + 10, pr, '#7a3aa8', 2, 1)
              drawPixelCircle(ctx, ux, topY + 10, pr, '#5cf2ff', { pixelSize: 2 })
              drawPixelTag(ctx, ux, topY - 9, `RIFT BARRAGE ${(wt / 30).toFixed(1)}s!`, '#a8f8ff', '#c85cff')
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
              drawPixelTag(ctx, ux, topY - 9, warnLabel, '#fff2b2', '#ff6b6b')
            }
          }
          // Exposed vulnerability windows: K26 anchored throat, V26 overheat vents, V25 open belly bay, or cracked carapace!
          if ((u.bossAnchoredTicks ?? 0) > 0 || (u.bossOverheatTicks ?? 0) > 0 || (u.bossBayOpenTicks ?? 0) > 0) {
            const flashCol = (u.bossOverheatTicks ?? 0) > 0 ? '#ff9642' : (u.bossBayOpenTicks ?? 0) > 0 ? '#4db8ff' : '#ff66c4'
            drawPixelCircle(ctx, ux, midY, 18, flashCol, { dashOn: 3, dashOff: 2, phase: Math.floor(now / 60) })
          }
          if (u.bossArmorBroken) {
            const sp = Math.floor(now / 90 + u.id) % 4
            ctx.fillStyle = sp % 2 === 0 ? '#ffd24c' : '#4df8ff'
            ctx.fillRect(Math.round(ux - 3 + sp), Math.round(topY + size.rise * 0.45), 3, 3)
          }
        }

        // HP bar (plus cyan Shield bar for S25 Zenith Tripod!)
        if (u.kind === 'hero' || u.kind === 'harvester' || u.hp < u.maxHp || u.twoLayer || u.isColossal) {
          const bw = u.isColossal ? 34 : u.kind === 'hero' || u.kind === 'harvester' ? 16 : u.twoLayer ? 18 : 10
          const bh = u.isColossal ? 3 : 2
          const by = topY - 2
          const [color, light] =
            u.team === 'ally'
              ? u.kind === 'hero'
                ? ['#2fb4d8', '#8ff4ff']
                : u.kind === 'harvester'
                  ? ['#e0a030', '#ffe08a']
                  : ['#35b06a', '#8af0a8']
              : u.isColossal && u.bossArmorBroken
                ? ['#e07a28', '#ffc07a']
                : ['#d8324e', '#ff8a98']
          drawBar(ctx, ux, by, bw, bh, u.hp / u.maxHp, color, light)
          if (u.isColossal && (u.bossMaxShieldHp ?? 0) > 0 && (u.bossShieldHp ?? 0) > 0) {
            drawBar(ctx, ux, by - bh - 1, bw, 2, (u.bossShieldHp ?? 0) / (u.bossMaxShieldHp ?? 1), '#2fb4d8', '#8ff4ff')
          }
          if (u.kind === 'hero') {
            // Marker above the hero, so the player finds the commander in a crowd.
            const mark = u.seatIndex === mySeatIdx ? '#ffe866' : CHASSIS_BY_ID[st.seats[u.seatIndex]!.chassis].accent
            const my = by - bh - 6 - (u.seatIndex === mySeatIdx && !reducedMotion ? Math.floor(now / 320) % 2 : 0)
            const mx = Math.round(ux)
            ctx.fillStyle = '#0a0c1a'
            ctx.fillRect(mx - 4, my - 1, 9, 4)
            ctx.fillRect(mx - 2, my + 2, 5, 3)
            ctx.fillStyle = mark
            ctx.fillRect(mx - 3, my, 7, 1)
            ctx.fillRect(mx - 2, my + 1, 5, 1)
            ctx.fillRect(mx - 1, my + 2, 3, 1)
            ctx.fillRect(mx, my + 3, 1, 1)
          }
        }
      }

      // Split pass-under rendering for Colossal Boss Walkers (view- & fog-culled before enqueue — zero closures!):
      for (const u of st.units) {
        const pose = poses.get(u.id)
        const ux = snapPx(pose ? pose.x : u.xFx / 256)
        const uy = snapPx(pose ? pose.y : u.yFx / 256)
        const size = art.sprite(artIdOf(u)) ?? MISSING_SIZE
        // Room for the ring, the dome and the tag above the bars.
        const pad = Math.max(26, size.reach + 20)
        if (ux + pad < ox || ux - pad > ox + viewW || uy + pad < oy || uy - size.rise - AIR_LIFT - 16 > oy + viewH) continue
        if (u.team === 'eldritch' && !isVisiblePx(ux | 0, uy | 0)) continue
        if (u.isColossal) {
          queue.push({ y: uy - 500, kind: 4, unit: u, ux, uy })
          queue.push({ y: uy + 260, kind: 3, unit: u })
        } else {
          queue.push({ y: uy + crowd.of(u.id)[1] + (u.isAir ? 400 : 0), kind: 3, unit: u })
        }
      }
      animator.drawCorpses(ctx, art, ms, (x, y) => isVisiblePx(x | 0, y | 0))
      queue.sort((a, b) => a.y - b.y)
      for (let qi = 0; qi < queue.length; qi++) {
        const item = queue[qi]!
        if (item.kind === 0) drawProp(item.prop)
        else if (item.kind === 1) drawHusk(item.husk)
        else if (item.kind === 2) drawStructure(item.structure)
        else if (item.kind === 3) drawUnit(item.unit)
        else {
          // Ring on the ground around the feet. The sprite has its own shadow.
          const rx = (art.sprite(artIdOf(item.unit)) ?? MISSING_SIZE).reach + 5
          const ry = Math.round(rx * 0.55)
          drawPixelEllipse(ctx, item.ux, item.uy - 1, rx, ry, '#0a0c1a')
          drawPixelEllipse(ctx, item.ux, item.uy - 2, rx, ry, item.unit.bossArmorBroken ? '#e0b040' : '#d8324e')
        }
      }

      // 5. High-Contrast Projectiles & Contrails (Dune II inspired!)
      // The state starts each shot at the middle of the unit. The picture starts it at the muzzle and
      // brings it back to the true path before it lands.
      const shotStarts = shotStartsRef.current
      const liveShots = new Set<number>()
      for (const p of st.projectiles) {
        liveShots.add(p.id)
        let start = shotStarts.get(p.id)
        if (!start) {
          const src = st.units.find((u) => u.id === p.sourceUnitId)
          const at = src && animator.muzzleAt(art, artIdOf(src), src, src.xFx / 256, src.yFx / 256, ms)
          const [shiftX, shiftY] = src ? crowd.of(src.id) : [0, 0]
          start = at ? { dx: at[0] + shiftX - p.xFx / 256, dy: at[1] + shiftY - p.yFx / 256, ticks: p.ticksLeft } : { dx: 0, dy: 0, ticks: 1 }
          shotStarts.set(p.id, start)
        }
        const early = p.vxFx === 0 && p.vyFx === 0 ? 1 : Math.min(1, p.ticksLeft / Math.max(1, start.ticks))
        const px = p.xFx / 256 + start.dx * early
        const py = p.yFx / 256 + start.dy * early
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
          art.drawFx(ctx, 'fx:plasma', tx, ty - 2, (now % 240) / 240)
        } else if (p.kind === 'void-lance' || p.kind === 'beam') {
          drawPixelLine(ctx, px, py, tx, ty, p.color, p.kind === 'void-lance' ? 2 : 1)
          drawPixelLine(ctx, px, py, tx, ty, '#ffffff', 1)
        } else {
          // Smoke/energy contrail behind warhead
          const tailX = px - (p.vxFx / 256) * 0.7
          const tailY = py - (p.vyFx / 256) * 0.7
          if (p.kind === 'shell') drawPixelLine(ctx, tailX, tailY, px, py, '#5a6480', 1)
          art.drawAimed(ctx, shotArt(p, sector.theme), px, py, Math.atan2(p.vyFx, p.vxFx), Math.floor(now / 70))
        }
      }

      for (const id of shotStarts.keys()) if (!liveShots.has(id)) shotStarts.delete(id)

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
            drawPixelDitherDisc(ctx, hz.x, hz.y, hz.radius, '#8a2438', 2, 2)
            drawPixelCircle(ctx, hz.x, hz.y, hz.radius, hz.color, {
              pixelSize: 2,
              dashOn: 4,
              dashOff: 3,
              phase: Math.floor(now / 70),
            })
            const shrinkR = Math.max(3, Math.round(hz.radius * (1 - pct)))
            drawPixelCircle(ctx, hz.x, hz.y, shrinkR, '#ffffff', { dashOn: 2, dashOff: 2 })
            // The strike frame of the sprite is its fourth one, at the end of the countdown.
            if (hz.kind === 'sun-pillar') art.drawFx(ctx, 'fx:sun-pillar', hz.x, hz.y, pct * 0.36)
            else if (hz.kind === 'tentacle-spike') art.drawFx(ctx, 'fx:tentacle', hz.x, hz.y, pct * 0.36)
          }
        } else if (hz.activeTicks > 0 && hz.kind === 'acid-pool') {
          // Active bubbling Kraxen Acid-Spire corrosive pool!
          drawPixelDitherDisc(ctx, hz.x, hz.y, hz.radius, '#4f9a2c', 2, 1)
          art.drawFxLoop(ctx, 'fx:toxic', hz.x, hz.y, now)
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
        drawPixelCircle(ctx, fl.x, fl.y, pulseR, '#c8a040', { dashOn: 2, dashOff: 2 })
        ctx.fillStyle = '#4df8ff'
        ctx.fillRect(Math.round(fl.x - 1), Math.round(fl.y - 1), 2, 2)
      }

      // Active Escalated-Combat Rift Breach Portals (pulsing pixel-art vortex!)
      for (const br of st.breaches) {
        drawPixelDitherDisc(ctx, br.x, br.y, 18, '#5a2a9a', 2, 1)
        art.drawFxLoop(ctx, 'fx:rift', br.x, br.y, now)
        drawPixelCircle(ctx, br.x, br.y, 20, '#ff4d88', {
          dashOn: 4,
          dashOff: 2,
          phase: marchPhase,
          shadowColor: '#0a0c1a',
        })
        drawPixelCircle(ctx, br.x, br.y, 12, '#d882ff', {
          dashOn: 3,
          dashOff: 2,
          phase: -marchPhase,
        })
        drawSkyBeam(ctx, br.x, br.y, 1, 36, '#ff4d88', '#ffe0f0')
        const waveDone = br.totalWaves - br.wavesRemaining + 1
        drawPixelTag(ctx, br.x, br.y - 22, `BREACH ${waveDone}/${br.totalWaves}`, '#ffb3d0', '#ff4d88')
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
          seisPulse < 0.5 ? '#8a44b4' : '#4c2868',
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
            const collides = placedBeaconTags.some((pt) => Math.abs(pt.x - b.x) < 42 && Math.abs(pt.y - yTry) < 13)
            if (!collides) break
            offsetY += 13
          }
          placedBeaconTags.push({ x: b.x, y: baseY - offsetY })
        }
        drawJuicyStratagemBeacon(ctx, b, now, marchPhase, isLocalCast ? drawPixelTag : noopTag, offsetY, art)
      }
      stratVfx.drawWorld(ctx, art, now)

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
          drawBlast(ctx, art, 'fx:explosion', f.x, f.y, f.radius, t)
          fadeRing(ctx, f.x, f.y, f.radius * (0.25 + t), '#ffc060', t)
        } else if (f.kind === 'rail') {
          drawBeam(ctx, art, f.x, f.y, 260, t)
        } else if (f.kind === 'emp') {
          art.drawFx(ctx, 'fx:emp', f.x, f.y, t)
          fadeRing(ctx, f.x, f.y, f.radius * (0.3 + t * 0.75), '#4be4ff', t)
        } else if (f.kind === 'explosion-lg') {
          drawBlast(ctx, art, 'fx:explosion', f.x, f.y, 16, t)
        } else if (f.kind === 'explosion-sm') {
          art.drawFx(ctx, 'fx:hit', f.x, f.y - 4, t)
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
              ? '#2e060c'
              : isBossTxt
                ? '#220830'
                : '#0a0d18',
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
            const collides = placed.some((p) => Math.abs(p.x - tag.x) < 52 && Math.abs(p.y - y) < 13)
            if (!collides) break
            y -= 13
          }
          placed.push({ x: tag.x, y })
          // A tag blinks at its end. It has no transparent state.
          if (tag.alpha < 1 && Math.floor(now / 70) % 2 === 1) continue
          drawPixelTag(ctx, tag.x, y, tag.text, tag.textCol, tag.borderCol, tag.bgCol)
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
            shadowColor: '#0a0c1a',
          })
          drawPixelReticle(ctx, wx, wy, '#56f2ff', 6)
          drawPixelTag(ctx, wx, wy - 18, 'TAP HERE TO MOVE', '#d8fcff', '#56f2ff', '#06121c')
        } else if (tutStep === 1) {
          const tx = Math.min(WORLD_W - 60, sector.dropzone.x + 96)
          const ty = sector.dropzone.y
          drawPixelCircle(ctx, tx, ty, 24 + pulse, '#ff5c6c', {
            dashOn: 4,
            dashOff: 2,
            phase: -marchPhase,
            cardinalTicks: true,
            shadowColor: '#0a0c1a',
          })
          drawPixelReticle(ctx, tx, ty, '#ff5c6c', 7)
          drawPixelTag(ctx, tx, ty - 27, 'DROP CLUSTER HERE', '#ffd0d6', '#ff5c6c', '#2e080e')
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
            shadowColor: '#0a0c1a',
          })
          drawPixelTag(
            ctx,
            rx,
            ry - 26,
            heroNearRef ? 'TAP PATCH GRID BELOW' : 'MARCH HERE -> TERMINAL',
            '#fff4c2',
            '#ffd24c',
            '#241a06',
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
            ? '#8a7430'
            : throwInfo.isOrbitalLoft
              ? '#5a8a3a'
              : throwInfo.onHighGround
                ? '#8a7430'
                : '#2f7a90'
          if (armed.zoneAnchor) {
            drawPixelCircle(ctx, armed.zoneAnchor.x, armed.zoneAnchor.y, armed.zoneAnchor.radiusPx, '#ffd24c', {
              dashOn: 5,
              dashOff: 3,
              phase: -marchPhase,
              shadowColor: '#0a0c1a',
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
            shadowColor: '#0a0c1a',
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
            ? '#8a7430'
            : throwInfo.isOrbitalLoft
              ? '#5a8a3a'
              : throwInfo.onHighGround
                ? '#8a7430'
                : '#2f7a90'
          const arcPhase = (now / 420) % 1

          // If location-specific Special Stratagem (e.g. Monolith Hellbomb), show its pixel-art location zone perimeter!
          if (activeAim.zoneAnchor) {
            drawPixelCircle(ctx, activeAim.zoneAnchor.x, activeAim.zoneAnchor.y, activeAim.zoneAnchor.radiusPx, '#ffd24c', {
              dashOn: 5,
              dashOff: 3,
              phase: -marchPhase,
              shadowColor: '#0a0c1a',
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
            shadowColor: '#0a0c1a',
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
            '#0a0c1a',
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
              '#c8a040',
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
              shadowColor: '#0a0c1a',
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
              '#30060e',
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
            const blastFill = isLethal ? '#a83040' : '#2f7a98'

            // 2x2 pixel-dithered blast/drop zone + Bresenham dashed perimeter + pixel reticle
            drawPixelDitherDisc(ctx, targetX, targetY, def.radiusPx, blastFill, 2, 1)
            drawPixelCircle(ctx, targetX, targetY, def.radiusPx, '#12101c')
            drawPixelCircle(ctx, targetX, targetY, def.radiusPx, blastColor, {
              dashOn: 6,
              dashOff: 3,
              phase: -marchPhase,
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
                '#30060c',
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
            drawPixelTag(ctx, hx, hy - 14, hoverPoiLabel, '#fff2b2', '#ffd24c', '#1c1406')
          } else if (hoverExplored && !p0Hero?.isAir && !isSectorWalkable(sector, hx, hy)) {
            cursorAction = 'invalid'
          } else {
            cursorAction = 'move'
          }
        } else {
          cursorAction = 'move'
        }
      }

      if (lastCursorActionRef.current !== cursorAction) {
        lastCursorActionRef.current = cursorAction
        canvas.dataset.cursorAction = cursorAction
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
            const beat = reducedMotion || Math.floor(now / 260) % 2 === 0 ? 1 : 0
            drawEdgeArrow(ctx, Math.round(ax + cos * beat * 2), Math.round(ay + sin * beat * 2), angle)
            const label = `${distM}m`
            const w = measureText(label) * 2
            const lx = Math.round(Math.max(w / 2 + 6, Math.min(canvas.width - w / 2 - 6, ax - cos * (w / 2 + 16))) - w / 2)
            const ly = Math.round(Math.max(padTop, Math.min(canvas.height - padBottom, ay - sin * 22)) - 7)
            ctx.fillStyle = '#0a0d18'
            ctx.fillRect(lx - 4, ly - 4, w + 8, 22)
            drawText(ctx, label, lx, ly, 2, '#ffe588')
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
        const warn = Math.min(0.32, Math.max(hitPulse, lowPulse))
        if (warn > 0.015) drawEdgeDither(ctx, canvas.width, canvas.height, '#c81c38', warn * 2.6)
      }

      // Render-only Killstreak Arcade Callout Pill (measures live HUD bounds so it NEVER overlaps 1–2 Boss bars, expanded Mission Orders, Minimap, or Dock on any viewport!)
      const sr = streakRef.current
      if (sr.bannerText && st.phase !== 'victory' && st.phase !== 'defeat') {
        const bt = Math.min(1, sr.bannerAge / sr.bannerDuration)
        const enter = reducedMotion ? 1 : Math.min(1, bt / 0.14)
        const blink = bt > 0.8 && Math.floor(now / 60) % 2 === 1
        ctx.save()
        const tw = measureText(sr.bannerText) * 2
        const bw = tw + 24
        const bh = 26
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
            cache.alertR = relRect('.breach-banner, .invite-toast')
          }
          const { dockR, bossR, questR, radarR, alertR } = cache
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
          if (alertR) safeTop = Math.max(safeTop, alertR.bottom + 8)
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
        if (safeTop + bh <= safeBottom && !blink) {
          const baseCy = Math.round(safeTop + bh / 2)
          const slideOffset = Math.round((1 - enter) * 6)
          const cy = Math.min(Math.round(safeBottom - bh / 2), baseCy + slideOffset)
          const bx = Math.max(6, Math.min(canvas.width - bw - 6, Math.round(cx - bw / 2)))
          const by = Math.round(cy - bh / 2)
          ctx.fillStyle = '#0a0d18'
          ctx.fillRect(bx, by, bw, bh)
          ctx.fillStyle = sr.bannerColor
          ctx.fillRect(bx + 2, by, bw - 4, 2)
          ctx.fillRect(bx + 2, by + bh - 2, bw - 4, 2)
          ctx.fillRect(bx, by + 2, 2, bh - 4)
          ctx.fillRect(bx + bw - 2, by + 2, 2, bh - 4)
          drawText(ctx, sr.bannerText, bx + 12, by + 6, 2, sr.bannerColor)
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
        drawPixelDitherDisc(ctx, bx, by, maxR, '#101a30', 2, 1)
        drawPixelCircle(ctx, bx, by, maxR, '#62f2ff', { pixelSize: 2, shadowColor: '#0a0c1a' })
        for (let y = -16; y <= 16; y += 2) {
          const half = Math.floor(Math.sqrt(17 * 17 - y * y) / 2) * 2
          ctx.fillStyle = y < -6 ? '#c8fbff' : y > 8 ? '#2a90b0' : '#62d8ea'
          ctx.fillRect(Math.round(kx) - half, Math.round(ky) + y, half * 2, 2)
        }
        drawPixelCircle(ctx, kx, ky, 18, '#0a0c1a', { pixelSize: 2 })
      }

      raf = requestAnimationFrame(render)
    }

    raf = requestAnimationFrame(render)
    return () => cancelAnimationFrame(raf)
  }, [sector, stateRef, cameraRef, canvasRefOut])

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
