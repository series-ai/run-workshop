import { useEffect, useMemo, useRef } from 'react'
import {
  LEAF_2D,
  LEAF_UI,
  UI_ASSET_PATHS,
  type BiomeEntry,
  type HotfCatalog,
  type RosterUnitEntry,
} from '../catalog'
import { FOG_EXPLORED, FOG_UNEXPLORED, FOG_VISIBLE } from '../sim/fogOfWar'
import { MAP_TILES_H, MAP_TILES_W, TILE_PX, WORLD_H, WORLD_W, type GeneratedSector } from '../sim/sectorGen'
import { resolveHeroThrowInfo, type HeroesFallState, type SimUnit } from '../sim/step'
import { CHASSIS_BY_ID, clampStratagemTarget, HERO_CHASSIS, STRATAGEM_BY_ID, type StratagemId } from '../sim/stratagems'
import { drawPixelLine, useSpriteBatch } from '../spriteCache'
import { bakeSectorTerrain } from './terrainBaker'

export interface DragTargetPreview {
  readonly slotIndex: number
  readonly stratagemId: StratagemId
  readonly worldX: number
  readonly worldY: number
}

interface BattleCanvasProps {
  readonly catalog: HotfCatalog
  readonly biome: BiomeEntry
  readonly sector: GeneratedSector
  readonly stateRef: React.MutableRefObject<HeroesFallState>
  readonly cameraRef: React.MutableRefObject<{ x: number; y: number; zoom: number; shake: number; manualUntil: number }>
  readonly dragPreview: DragTargetPreview | null
  readonly armedSlot: number | null
  readonly onTapWorld: (wx: number, wy: number) => void
  readonly canvasRefOut: React.MutableRefObject<HTMLCanvasElement | null>
  readonly screenToWorldRef: React.MutableRefObject<(clientX: number, clientY: number) => { x: number; y: number } | null>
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

/** Tiny dark pill with the calldown timer, centered above a beacon. Lethal beacons add a red tag. */
function drawBeaconPill(ctx: CanvasRenderingContext2D, cx: number, by: number, ticksLeft: number, tag: string | null): void {
  const text = tag ? `${tag} ${(ticksLeft / 30).toFixed(1)}s` : `${(ticksLeft / 30).toFixed(1)}s`
  ctx.font = 'bold 6px monospace'
  const w = Math.ceil(ctx.measureText(text).width) + 6
  const h = 9
  const x = Math.round(cx - w / 2)
  const y = Math.round(by - h)
  ctx.fillStyle = tag ? 'rgba(48, 6, 12, 0.88)' : 'rgba(6, 8, 14, 0.78)'
  ctx.beginPath()
  ctx.roundRect(x, y, w, h, 3)
  ctx.fill()
  if (tag) {
    ctx.strokeStyle = 'rgba(255, 77, 90, 0.9)'
    ctx.lineWidth = 1
    ctx.beginPath()
    ctx.roundRect(x + 0.5, y + 0.5, w - 1, h - 1, 3)
    ctx.stroke()
  }
  ctx.fillStyle = tag ? '#ff9aa2' : '#d8f8ff'
  ctx.textBaseline = 'middle'
  ctx.fillText(text, x + 3, y + h / 2 + 0.5)
  ctx.textBaseline = 'alphabetic'
}

function ringTierFor(u: RosterUnitEntry): 'sel-sm' | 'sel-md' | 'sel-lg' {
  const m = Math.max(u.cellW, u.cellH)
  if (m >= 20) return 'sel-lg'
  if (m >= 15) return 'sel-md'
  return 'sel-sm'
}

export function BattleCanvas({
  catalog,
  biome,
  sector,
  stateRef,
  cameraRef,
  dragPreview,
  armedSlot,
  onTapWorld,
  canvasRefOut,
  screenToWorldRef,
}: BattleCanvasProps) {
  const localCanvasRef = useRef<HTMLCanvasElement | null>(null)
  const bakedTerrainRef = useRef<HTMLCanvasElement | null>(null)
  const fxRef = useRef<RenderFx[]>([])
  const pingsRef = useRef<Array<{ x: number; y: number; age: number }>>([])
  const lastEventFrameRef = useRef<number>(-1)
  const hoverWorldRef = useRef<{ x: number; y: number } | null>(null)
  const dragPreviewRef = useRef(dragPreview)
  dragPreviewRef.current = dragPreview
  const armedSlotRef = useRef(armedSlot)
  armedSlotRef.current = armedSlot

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

  const assetRefs2d = useMemo(() => {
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
    const neededUnits = [
      ...HERO_CHASSIS.map((h) => h.spriteId),
      'V02', 'V04', 'V12', 'V16', 'V17', 'S12', 'S16',
      'E01', 'E02', 'E03', 'E04', 'E05', 'E06', 'E07', 'E08',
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
    return [...paths].map((path) => ({ leafId: LEAF_2D, path }))
  }, [biome, sector, catalog])

  const assetRefsUi = useMemo(
    () => UI_ASSET_PATHS.map((path) => ({ leafId: LEAF_UI, path })),
    [],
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

  // Main 60 FPS Render Loop (render-only floats/interpolation/shake — never touches sim state!)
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

      const parent = canvas.parentElement
      if (parent) {
        const w = Math.max(320, Math.floor(parent.clientWidth))
        const h = Math.max(240, Math.floor(parent.clientHeight))
        if (canvas.width !== w || canvas.height !== h) {
          canvas.width = w
          canvas.height = h
        }
      }

      const st = stateRef.current
      const cam = cameraRef.current
      const m2 = imgs2dRef.current
      const mui = imgsUiRef.current

      // Clear render-only FX when a new sector/hero session starts at frame 0
      if (st.frame < lastEventFrameRef.current) {
        fxRef.current = []
        pingsRef.current = []
        lastEventFrameRef.current = -1
      }

      // Ingest new sim events for explosions, screen shake, and floating callouts
      if (st.frame !== lastEventFrameRef.current) {
        lastEventFrameRef.current = st.frame
        for (const ev of st.events) {
          if (ev.kind === 'nova-blast') {
            cam.shake = Math.max(cam.shake, 9)
            fxRef.current.push({ kind: 'nova', x: ev.x, y: ev.y, radius: ev.radius ?? 46, age: 0, duration: 0.72 })
          } else if (ev.kind === 'rail-beam') {
            cam.shake = Math.max(cam.shake, 6)
            fxRef.current.push({ kind: 'rail', x: ev.x, y: ev.y, radius: 18, age: 0, duration: 0.45 })
          } else if (ev.kind === 'emp-ring') {
            fxRef.current.push({ kind: 'emp', x: ev.x, y: ev.y, radius: ev.radius ?? 44, age: 0, duration: 0.7 })
          } else if (ev.kind === 'explosion-lg' || ev.kind === 'monolith-down') {
            cam.shake = Math.max(cam.shake, ev.kind === 'monolith-down' ? 10 : 4)
            fxRef.current.push({ kind: 'explosion-lg', x: ev.x, y: ev.y, radius: 20, age: 0, duration: 0.45 })
          } else if (ev.kind === 'explosion-sm') {
            fxRef.current.push({ kind: 'explosion-sm', x: ev.x, y: ev.y, radius: 12, age: 0, duration: 0.3 })
          }
          if (ev.text) {
            fxRef.current.push({ kind: 'text', x: ev.x, y: ev.y - 14, radius: 0, text: ev.text, age: 0, duration: 1.5 })
          }
        }
      }

      // Update render-only FX & pings
      for (const f of fxRef.current) f.age += dt
      fxRef.current = fxRef.current.filter((f) => f.age < f.duration)
      for (const p of pingsRef.current) p.age += dt
      pingsRef.current = pingsRef.current.filter((p) => p.age < 0.65)
      cam.shake = Math.max(0, cam.shake - dt * 22)

      // Smart Hero Camera tracking (unless user tapped minimap recently)
      const p0Seat = st.seats[0]
      const p0Hero = p0Seat ? st.units.find((u) => u.id === p0Seat.heroUnitId) : null
      if (p0Hero && now > cam.manualUntil) {
        const hx = p0Hero.xFx / 256
        const hy = p0Hero.yFx / 256
        cam.x += (hx - cam.x) * Math.min(1, dt * 4.5)
        cam.y += (hy - cam.y) * Math.min(1, dt * 4.5)
      }

      const viewW = canvas.width / cam.zoom
      const viewH = canvas.height / cam.zoom
      cam.x = Math.max(Math.min(WORLD_W / 2, viewW / 2), Math.min(Math.max(WORLD_W / 2, WORLD_W - viewW / 2), cam.x))
      cam.y = Math.max(Math.min(WORLD_H / 2, viewH / 2), Math.min(Math.max(WORLD_H / 2, WORLD_H - viewH / 2), cam.y))

      const shakeX = cam.shake > 0.2 ? Math.round((Math.sin(now * 0.08) * cam.shake) / cam.zoom) : 0
      const shakeY = cam.shake > 0.2 ? Math.round((Math.cos(now * 0.11) * cam.shake) / cam.zoom) : 0
      const ox = Math.round(cam.x - viewW / 2) + shakeX
      const oy = Math.round(cam.y - viewH / 2) + shakeY

      const ctx = canvas.getContext('2d')!
      ctx.imageSmoothingEnabled = false
      ctx.fillStyle = '#090b12'
      ctx.fillRect(0, 0, canvas.width, canvas.height)

      ctx.save()
      ctx.scale(cam.zoom, cam.zoom)
      ctx.translate(-ox, -oy)

      // 1. Pre-baked WFC + Wang-16 Terrain + Bridge Shadows + Landmark Pads
      if (bakedTerrainRef.current) {
        ctx.drawImage(bakedTerrainRef.current, 0, 0)
      } else {
        ctx.fillStyle = '#1f2e22'
        ctx.fillRect(0, 0, WORLD_W, WORLD_H)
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

      // 3. Persistent Battlefield Decals (Dune II scorch craters & Eldritch ichor!)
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

      // Extraction Beacon active pulse ring!
      if (st.phase === 'extracting') {
        const pulse = 0.5 + 0.5 * Math.sin(now * 0.008)
        ctx.strokeStyle = `rgba(255, 210, 76, ${0.5 + pulse * 0.45})`
        ctx.lineWidth = 1.5
        ctx.beginPath()
        ctx.arc(sector.extractionPad.x, sector.extractionPad.y, 44, 0, Math.PI * 2)
        ctx.stroke()
      }

      // Ground march pings
      for (const p of pingsRef.current) {
        const pImg = mui.get('markers/order-move-ping.png')
        if (pImg) {
          const f = Math.min(3, Math.floor((p.age / 0.65) * 4))
          ctx.drawImage(pImg, f * 10, 0, 10, 6, Math.round(p.x - 5), Math.round(p.y - 3), 10, 6)
        }
      }

      // 4. Y-Sorted World Layer: Props + Risen Husks + Structures + Units
      type DrawCmd = { y: number; draw: () => void }
      const queue: DrawCmd[] = []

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

      // Biome props
      for (const prop of sector.props) {
        if (prop.x + 24 < ox || prop.x - 24 > ox + viewW || prop.y + 24 < oy || prop.y - 24 > oy + viewH) continue
        queue.push({
          y: prop.y,
          draw: () => {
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
          },
        })
      }

      // Risen Protocol Husks (visible in live Fog of War!)
      const huskObj = catalog.objectsById.get('risen-husk')
      const huskImg = huskObj ? m2.get(huskObj.sheet) : undefined
      for (const h of st.husks) {
        if (!isVisiblePx(h.x, h.y)) continue
        queue.push({
          y: h.y,
          draw: () => {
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
            // Pulsing necrotic reanimation ring
            const pct = 1 - h.ticksLeft / 240
            ctx.strokeStyle = '#c85cff'
            ctx.lineWidth = 1
            ctx.beginPath()
            ctx.arc(h.x, h.y, 6, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * pct)
            ctx.stroke()
          },
        })
      }

      // Structures (Monoliths, Gaze Obelisks, Watchtowers, Medpads)
      for (const s of st.structures) {
        if (s.team === 'eldritch' && !s.destroyed && !isVisiblePx(s.x, s.y)) continue
        if (s.team !== 'eldritch' && !isExploredPx(s.x, s.y)) continue
        queue.push({
          y: s.y,
          draw: () => {
            if (s.kind === 'watchtower' || s.kind === 'medpad' || s.kind === 'resource') {
              const obj = catalog.objectsById.get(s.spriteId)
              const img = obj ? m2.get(obj.sheet) : undefined
              if (s.kind === 'resource') {
                ctx.strokeStyle = 'rgba(255, 212, 76, 0.42)'
                ctx.lineWidth = 1
                ctx.setLineDash([3, 3])
                ctx.beginPath()
                ctx.arc(s.x, s.y, 13, 0, Math.PI * 2)
                ctx.stroke()
                ctx.setLineDash([])
              }
              if (img && obj) {
                const col = Math.floor(now / 320) % obj.frames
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
                ctx.strokeStyle = s.team === 'ally' ? '#5ee88d' : 'rgba(255,255,255,0.45)'
                ctx.lineWidth = 1
                ctx.beginPath()
                ctx.arc(s.x, s.y, 12, 0, Math.PI * 2 * (s.team === 'ally' ? 1 : Math.max(0.15, s.captureProgress / 60)))
                ctx.stroke()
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
              ctx.strokeStyle = st.seafUnlocked ? 'rgba(94, 232, 141, 0.7)' : 'rgba(255, 210, 76, 0.7)'
              ctx.lineWidth = 1.2
              ctx.beginPath()
              ctx.arc(s.x, s.y, 16, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * (st.seafUnlocked ? 1 : Math.max(0.12, st.seafProgress / 60)))
              ctx.stroke()
              ctx.font = 'bold 6px monospace'
              ctx.fillStyle = st.seafUnlocked ? '#5ee88d' : '#ffd24c'
              ctx.fillText(st.seafUnlocked ? 'SEAF READY' : 'SEAF SITE', s.x - 18, s.y - 18)
              return
            }
            if (s.kind === 'refinery') {
              ctx.font = 'bold 6px monospace'
              ctx.fillStyle = '#4df5b4'
              ctx.fillText('REFINERY', s.x - 16, s.y - 18)
              return
            }
            if (!s.destroyed) {
              // Classic Warcraft II / Dune II burning damage flame & smoke!
              if (s.hp < s.maxHp * 0.6) {
                const flick = Math.floor(now / 120) % 3
                ctx.fillStyle = '#ff6b2b'
                ctx.fillRect(s.x - 4 + flick, s.y - 16 - flick, 4, 5)
                ctx.fillStyle = '#ffe566'
                ctx.fillRect(s.x - 3 + flick, s.y - 15 - flick, 2, 3)
                ctx.fillStyle = 'rgba(28, 26, 36, 0.55)'
                ctx.fillRect(s.x - 5 + flick, s.y - 22 - flick, 5, 4)
              }
              // Crisp HP bar
              const bw = s.kind === 'monolith' ? 28 : 16
              ctx.fillStyle = '#090c14'
              ctx.fillRect(s.x - bw / 2, s.y - 24, bw, 3)
              ctx.fillStyle = '#d45cff'
              ctx.fillRect(s.x - bw / 2, s.y - 24, Math.max(1, Math.round((bw * s.hp) / s.maxHp)), 2)
            }
          },
        })
      }

      // Units (Heroes, Drop Squads, Turrets, Tanks, Eldritch Horde)
      const drawUnit = (u: SimUnit) => {
        const ux = u.xFx / 256
        const uy = u.yFx / 256
        if (u.team === 'eldritch' && !isVisiblePx(ux | 0, uy | 0)) return
        if (ux + 24 < ox || ux - 24 > ox + viewW || uy + 24 < oy || uy - 24 > oy + viewH) return

        const def =
          catalog.unitsById.get(u.spriteId) ??
          catalog.unitsById.get(ELDRITCH_FALLBACK[u.spriteId] ?? 'V04')
        if (!def) return

        // Hero Commander Silhouette Primacy (Herzog Zwei inspired!)
        if (u.kind === 'hero') {
          const ch = CHASSIS_BY_ID[st.seats[u.seatIndex]!.chassis]
          const isLocal = u.seatIndex === 0
          ctx.strokeStyle = isLocal ? '#62f2ff' : ch.accent
          ctx.lineWidth = isLocal ? 1.5 : 1
          ctx.beginPath()
          ctx.ellipse(ux, uy + 1, 10, 6, 0, 0, Math.PI * 2)
          ctx.stroke()
          // Small Hero Crown/Chevron Pip above head so you never lose your Hero on 390px phone!
          ctx.fillStyle = isLocal ? '#ffe866' : ch.accent
          ctx.fillRect(Math.round(ux - 2), Math.round(uy - def.cellH - 3), 4, 2)
          ctx.fillRect(Math.round(ux - 1), Math.round(uy - def.cellH - 5), 2, 2)
        } else {
          const tier = ringTierFor(def)
          const ringImg = mui.get(`selection-rings/${tier}.png`)
          if (ringImg && u.team === 'ally') {
            const rw = tier === 'sel-lg' ? 26 : tier === 'sel-md' ? 20 : 14
            const rh = tier === 'sel-lg' ? 15 : tier === 'sel-md' ? 12 : 9
            ctx.drawImage(ringImg, 3 * rw, 0, rw, rh, Math.round(ux - rw / 2), Math.round(uy - rh / 2 + 1), rw, rh)
          }
        }

        // Tesla Arc Spire yellow friendly-fire hazard ring!
        if (u.kind === 'tesla') {
          ctx.strokeStyle = 'rgba(255, 224, 72, 0.34)'
          ctx.lineWidth = 1
          ctx.setLineDash([3, 3])
          ctx.beginPath()
          ctx.arc(ux, uy, 38, 0, Math.PI * 2)
          ctx.stroke()
          ctx.setLineDash([])
        }

        const scale = u.kind === 'hero' ? 1.15 : 1
        const drawW = Math.round(def.cellW * scale)
        const drawH = Math.round(def.cellH * scale)
        const dx = Math.round(ux - drawW / 2)
        const dy = Math.round(uy - drawH * 0.72) - (u.isAir ? 6 : 0)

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
            const hc = Math.floor(now / 160) % cols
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
            const col = u.atkAnim > 0 ? Math.min(cols - 1, 6 + (u.atkAnim % 2)) : 1 + (Math.floor(now / 180 + u.id) % 4)
            ctx.drawImage(img, col * def.cellW, u.hullDir * def.cellH, def.cellW, def.cellH, dx, dy, drawW, drawH)
          }
        }

        // EMP Stun static shimmer or Recon Mark target diamond
        if (u.empStunTicks > 0) {
          ctx.strokeStyle = '#5eeeff'
          ctx.strokeRect(dx + 1, dy + 1, drawW - 2, drawH - 2)
        }
        if (u.markedTicks > 0) {
          ctx.fillStyle = '#a8ff60'
          ctx.fillRect(Math.round(ux - 1), dy - 4, 2, 2)
        }

        // Harvester cargo glow + crisp HP bar
        if (u.kind === 'harvester' && (u.carryResources ?? 0) > 0) {
          ctx.fillStyle = '#ffe066'
          ctx.fillRect(Math.round(ux - 2), dy - 6, 4, 2)
        }

        // HP bar for Heroes, Harvesters, damaged units, and bosses
        if (u.kind === 'hero' || u.kind === 'harvester' || u.hp < u.maxHp || u.twoLayer) {
          const bw = u.kind === 'hero' ? 16 : u.kind === 'harvester' ? 16 : u.twoLayer ? 18 : 10
          const bx = Math.round(ux - bw / 2)
          const by = dy - 3
          ctx.fillStyle = '#090c14'
          ctx.fillRect(bx, by, bw, 2)
          ctx.fillStyle =
            u.team === 'ally'
              ? u.kind === 'hero'
                ? '#56f2ff'
                : u.kind === 'harvester'
                  ? '#ffd24c'
                  : '#4fe085'
              : '#ff5588'
          ctx.fillRect(bx, by, Math.max(1, Math.round((bw * u.hp) / u.maxHp)), 2)
        }
      }

      for (const u of st.units) {
        queue.push({ y: u.yFx / 256 + (u.isAir ? 400 : 0), draw: () => drawUnit(u) })
      }
      queue.sort((a, b) => a.y - b.y)
      for (const item of queue) item.draw()

      // 5. High-Contrast Projectiles & Contrails (Dune II inspired!)
      for (const p of st.projectiles) {
        const px = p.xFx / 256
        const py = p.yFx / 256
        if (p.kind === 'tesla-arc' || p.kind === 'void-lance' || p.kind === 'beam') {
          drawPixelLine(ctx, px, py, p.txFx / 256, p.tyFx / 256, p.color, p.kind === 'void-lance' ? 2 : 1)
          drawPixelLine(ctx, px, py, p.txFx / 256, p.tyFx / 256, '#ffffff', 1)
        } else {
          // Smoke/energy contrail behind warhead
          const tailX = px - (p.vxFx / 256) * 0.7
          const tailY = py - (p.vyFx / 256) * 0.7
          drawPixelLine(ctx, tailX, tailY, px, py, p.color, p.kind === 'shell' ? 2 : 1)
          ctx.fillStyle = '#ffffff'
          ctx.fillRect(Math.round(px - 1), Math.round(py - 1), 2, 2)
        }
      }

      // 6. Active Orbital Stratagem Beacons & Sky-to-Ground Calldown Lasers!
      for (const b of st.beacons) {
        const def = STRATAGEM_BY_ID[b.stratagemId]
        const pct = 1 - b.ticksLeft / Math.max(1, b.totalTicks)
        const isDanger = def.friendlyFire === 'lethal'
        const ringCol = isDanger ? '#ff4d5a' : def.accentColor

        // Ground blast / drop ring
        ctx.strokeStyle = ringCol
        ctx.lineWidth = isDanger ? 1.5 : 1
        ctx.setLineDash([4, 3])
        ctx.beginPath()
        ctx.arc(b.x, b.y, b.radiusPx, 0, Math.PI * 2)
        ctx.stroke()
        ctx.setLineDash([])

        // Shrinking orbital impact shadow (classic depth cue!)
        const dropShadowR = Math.max(2, Math.round((1 - pct) * 18))
        ctx.fillStyle = isDanger ? 'rgba(255, 65, 80, 0.25)' : 'rgba(90, 230, 255, 0.22)'
        ctx.beginPath()
        ctx.arc(b.x, b.y, dropShadowR, 0, Math.PI * 2)
        ctx.fill()

        // Vertical orbital laser beam piercing into sky
        ctx.fillStyle = ringCol
        ctx.fillRect(b.x - 1, b.y - 240, 2, 240)
        ctx.fillStyle = '#ffffff'
        ctx.fillRect(b.x, b.y - 240, 1, 240)

        // Compact countdown pill: timer only, plus a short name on lethal friendly-fire drops.
        drawBeaconPill(ctx, b.x, b.y - 6, b.ticksLeft, isDanger ? beaconTag(def.shortName) : null)
      }

      // Active Recon Flare glow rings
      for (const fl of st.flares) {
        ctx.strokeStyle = 'rgba(168, 255, 96, 0.45)'
        ctx.lineWidth = 1
        ctx.beginPath()
        ctx.arc(fl.x, fl.y, 10 + (Math.sin(now * 0.01) * 3), 0, Math.PI * 2)
        ctx.stroke()
      }

      // 7. Chunky Bayer-Dithered 3-State Fog of War Shroud (Bos Wars / Warcraft II!)
      const startTx = Math.max(0, Math.floor(ox / TILE_PX))
      const endTx = Math.min(MAP_TILES_W - 1, Math.ceil((ox + viewW) / TILE_PX))
      const startTy = Math.max(0, Math.floor(oy / TILE_PX))
      const endTy = Math.min(MAP_TILES_H - 1, Math.ceil((oy + viewH) / TILE_PX))

      for (let ty = startTy; ty <= endTy; ty++) {
        for (let tx = startTx; tx <= endTx; tx++) {
          const fv = st.fogLive[ty * MAP_TILES_W + tx] ?? FOG_UNEXPLORED
          if (fv === FOG_VISIBLE) continue
          if (fv === FOG_EXPLORED) {
            ctx.fillStyle = ditherPatternRef.current ?? 'rgba(10, 12, 26, 0.56)'
            ctx.fillRect(tx * TILE_PX, ty * TILE_PX, TILE_PX, TILE_PX)
          } else {
            ctx.fillStyle = '#080711'
            ctx.fillRect(tx * TILE_PX, ty * TILE_PX, TILE_PX, TILE_PX)
          }
        }
      }

      // Faint Eldritch seismograph pulse in unexplored Fog of War around active Rift Monoliths!
      const seisPulse = (now % 2400) / 2400
      for (const s of st.structures) {
        if (s.kind !== 'monolith' || s.destroyed || isVisiblePx(s.x, s.y)) continue
        ctx.strokeStyle = `rgba(196, 92, 255, ${(1 - seisPulse) * 0.48})`
        ctx.lineWidth = 1
        ctx.beginPath()
        ctx.arc(s.x, s.y, 8 + seisPulse * 28, 0, Math.PI * 2)
        ctx.stroke()
      }

      // 8. Explosive VFX & Floating Callouts (always crisp on top of Fog edge)
      for (const f of fxRef.current) {
        const t = f.age / f.duration
        if (f.kind === 'nova') {
          const r = f.radius * (0.25 + 0.85 * Math.min(1, t * 2))
          ctx.fillStyle = `rgba(255, 110, 40, ${(1 - t) * 0.55})`
          ctx.beginPath()
          ctx.arc(f.x, f.y, r, 0, Math.PI * 2)
          ctx.fill()
          ctx.fillStyle = `rgba(255, 248, 200, ${(1 - t) * 0.85})`
          ctx.beginPath()
          ctx.arc(f.x, f.y, r * 0.55, 0, Math.PI * 2)
          ctx.fill()
        } else if (f.kind === 'rail') {
          ctx.fillStyle = `rgba(255, 196, 68, ${1 - t})`
          ctx.fillRect(f.x - 4, f.y - 260, 8, 260)
          ctx.fillStyle = `rgba(255, 255, 255, ${1 - t})`
          ctx.fillRect(f.x - 1, f.y - 260, 2, 260)
        } else if (f.kind === 'emp') {
          ctx.strokeStyle = `rgba(75, 228, 255, ${1 - t})`
          ctx.lineWidth = 2
          ctx.beginPath()
          ctx.arc(f.x, f.y, f.radius * (0.3 + t * 0.75), 0, Math.PI * 2)
          ctx.stroke()
        } else if (f.kind === 'explosion-lg' || f.kind === 'explosion-sm') {
          const sheet = f.kind === 'explosion-lg' ? 'vfx/fx-explosion-lg.png' : 'vfx/fx-explosion-sm.png'
          const img = m2.get(sheet)
          const cw = f.kind === 'explosion-lg' ? 20 : 14
          const frames = f.kind === 'explosion-lg' ? 5 : 4
          if (img) {
            const col = Math.min(frames - 1, Math.floor(t * frames))
            ctx.drawImage(img, col * cw, 0, cw, cw, Math.round(f.x - cw / 2), Math.round(f.y - cw / 2), cw, cw)
          }
        } else if (f.kind === 'text' && f.text) {
          ctx.font = 'bold 7px monospace'
          ctx.fillStyle = '#090c14'
          ctx.fillText(f.text, f.x - f.text.length * 2 + 1, f.y - t * 14 + 1)
          ctx.fillStyle = f.text.includes('FRIENDLY') || f.text.includes('DOWN') ? '#ff6b7a' : '#ffe875'
          ctx.fillText(f.text, f.x - f.text.length * 2, f.y - t * 14)
        }
      }

      // 9. Hero Commander Summon/Throw Range Ring + Clamped Stratagem Drag-Arc Preview!
      const activeSlot = dragPreviewRef.current?.slotIndex ?? armedSlotRef.current
      const activeStratId: StratagemId | null =
        dragPreviewRef.current?.stratagemId ??
        (activeSlot !== null && p0Seat ? p0Seat.loadout[activeSlot] ?? null : null)

      const preview =
        dragPreviewRef.current ??
        (armedSlotRef.current !== null && hoverWorldRef.current && p0Seat && activeStratId
          ? {
              slotIndex: armedSlotRef.current,
              stratagemId: activeStratId,
              worldX: hoverWorldRef.current.x,
              worldY: hoverWorldRef.current.y,
            }
          : null)

      if (activeStratId && p0Seat) {
        const throwInfo = resolveHeroThrowInfo(st, 0, sector, activeStratId)
        const ch = CHASSIS_BY_ID[p0Seat.chassis]
        const ringColor = throwInfo.isOrbitalLoft
          ? '#a8ff60'
          : throwInfo.onHighGround
            ? '#ffd24c'
            : ch.accent

        // Subtle filled throw-range aura around the Hero Commander
        ctx.fillStyle = throwInfo.isOrbitalLoft
          ? 'rgba(168, 255, 96, 0.045)'
          : throwInfo.onHighGround
            ? 'rgba(255, 210, 76, 0.055)'
            : 'rgba(95, 231, 255, 0.045)'
        ctx.beginPath()
        ctx.arc(throwInfo.originX, throwInfo.originY, throwInfo.rangePx, 0, Math.PI * 2)
        ctx.fill()

        // Crisp dashed Hero throw/summon perimeter ring
        ctx.strokeStyle = ringColor
        ctx.globalAlpha = 0.72
        ctx.lineWidth = 1.25
        ctx.setLineDash([5, 4])
        ctx.beginPath()
        ctx.arc(throwInfo.originX, throwInfo.originY, throwInfo.rangePx, 0, Math.PI * 2)
        ctx.stroke()
        ctx.setLineDash([])
        ctx.globalAlpha = 1

        // Compact range modifier tag along top rim of Hero's summon ring
        const rimTag = throwInfo.isOrbitalLoft
          ? throwInfo.onHighGround
            ? 'ORBITAL LOFT + HIGH GROUND'
            : 'ORBITAL LOFT'
          : throwInfo.onHighGround
            ? 'HIGH GROUND +32'
            : null
        if (rimTag) {
          ctx.font = 'bold 6px monospace'
          const tw = Math.ceil(ctx.measureText(rimTag).width) + 6
          const tx = Math.round(throwInfo.originX - tw / 2)
          const ty = Math.round(throwInfo.originY - throwInfo.rangePx - 11)
          ctx.fillStyle = 'rgba(6, 8, 14, 0.84)'
          ctx.beginPath()
          ctx.roundRect(tx, ty, tw, 9, 3)
          ctx.fill()
          ctx.fillStyle = ringColor
          ctx.textBaseline = 'middle'
          ctx.fillText(rimTag, tx + 3, ty + 5)
          ctx.textBaseline = 'alphabetic'
        }

        if (preview) {
          const def = STRATAGEM_BY_ID[preview.stratagemId]
          const isLethal = def.friendlyFire === 'lethal'
          const clamped = clampStratagemTarget(
            throwInfo.originX,
            throwInfo.originY,
            preview.worldX,
            preview.worldY,
            throwInfo.rangePx,
            WORLD_W,
            WORLD_H,
          )
          const targetX = clamped.x
          const targetY = clamped.y

          // Parabolic beacon-throw arc from Hero Commander -> Clamped drop point
          const midX = (throwInfo.originX + targetX) / 2
          const arcLift = Math.min(34, 10 + Math.hypot(targetX - throwInfo.originX, targetY - throwInfo.originY) * 0.16)
          const midY = (throwInfo.originY + targetY) / 2 - arcLift
          ctx.strokeStyle = isLethal ? 'rgba(255, 96, 110, 0.82)' : ringColor
          ctx.lineWidth = 1.25
          ctx.setLineDash([3, 3])
          ctx.beginPath()
          ctx.moveTo(throwInfo.originX, throwInfo.originY - 4)
          ctx.quadraticCurveTo(midX, midY, targetX, targetY)
          ctx.stroke()
          ctx.setLineDash([])

          // Faint overflow tether when dragging past the Hero's throw ring
          if (clamped.clamped) {
            ctx.strokeStyle = 'rgba(255, 196, 86, 0.45)'
            ctx.lineWidth = 1
            ctx.setLineDash([2, 3])
            ctx.beginPath()
            ctx.moveTo(targetX, targetY)
            ctx.lineTo(preview.worldX, preview.worldY)
            ctx.stroke()
            ctx.setLineDash([])
          }

          const allyInBlast =
            isLethal &&
            st.units.some(
              (u) =>
                u.team === 'ally' &&
                Math.hypot(u.xFx / 256 - targetX, u.yFx / 256 - targetY) <= def.radiusPx + 4,
            )
          ctx.fillStyle = isLethal ? 'rgba(255, 70, 85, 0.22)' : 'rgba(86, 224, 255, 0.18)'
          ctx.beginPath()
          ctx.arc(targetX, targetY, def.radiusPx, 0, Math.PI * 2)
          ctx.fill()
          ctx.strokeStyle = isLethal ? '#ff5464' : def.accentColor
          ctx.lineWidth = 1.5
          ctx.setLineDash([4, 3])
          ctx.beginPath()
          ctx.arc(targetX, targetY, def.radiusPx, 0, Math.PI * 2)
          ctx.stroke()
          ctx.setLineDash([])
          // Center reticle
          ctx.fillStyle = '#ffffff'
          ctx.fillRect(targetX - 3, targetY, 7, 1)
          ctx.fillRect(targetX, targetY - 3, 1, 7)

          if (allyInBlast) {
            ctx.font = 'bold 7px monospace'
            ctx.fillStyle = '#ff606e'
            ctx.fillText('! ALLY IN BLAST !', targetX - 32, targetY - def.radiusPx - 4)
          } else if (clamped.clamped) {
            ctx.font = 'bold 6px monospace'
            ctx.fillStyle = '#ffd24c'
            ctx.fillText('MAX RANGE', targetX - 18, targetY - def.radiusPx - 4)
          }
        }
      }

      ctx.restore()
      raf = requestAnimationFrame(render)
    }

    raf = requestAnimationFrame(render)
    return () => cancelAnimationFrame(raf)
  }, [biome, catalog, sector, stateRef, cameraRef, canvasRefOut])

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const pt = screenToWorldRef.current(e.clientX, e.clientY)
    hoverWorldRef.current = pt
  }

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const pt = screenToWorldRef.current(e.clientX, e.clientY)
    if (!pt) return
    pingsRef.current.push({ x: pt.x, y: pt.y, age: 0 })
    onTapWorld(pt.x, pt.y)
  }

  return (
    <canvas
      ref={localCanvasRef}
      className="battle-canvas"
      onPointerMove={handlePointerMove}
      onPointerDown={handlePointerDown}
    />
  )
}
