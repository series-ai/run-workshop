import { useEffect, useMemo, useRef, useState } from 'react'
import { BIOME_EMBLEM, Icon } from '../components/Icons'
import { SpriteCellCanvas } from '../components/SpriteCanvas'
import type { BiomeEntry, EnvObjectEntry, MicroRtsCatalog } from '../catalog'
import { LEAF_2D } from '../pins'
import { useSpriteBatch, useSpriteImage } from '../spriteCache'
import { bakeTerrainToCanvas, generateWfcBattleMap, TILE_PX, WORLD_H, WORLD_W } from '../terrainGen'

export function EnvironmentTab({ catalog }: { catalog: MicroRtsCatalog }) {
  const [biomeTheme, setBiomeTheme] = useState<BiomeEntry['theme']>('temperate')
  const [cat, setCat] = useState<'all' | EnvObjectEntry['category']>('all')
  const [seed, setSeed] = useState(11)
  const [tick, setTick] = useState(0)

  useEffect(() => {
    const iv = window.setInterval(() => setTick((t) => t + 1), 360)
    return () => window.clearInterval(iv)
  }, [])

  const biome = useMemo(
    () => catalog.environment.biomes.find((b) => b.theme === biomeTheme) ?? catalog.environment.biomes[0]!,
    [catalog, biomeTheme],
  )

  const previewMap = useMemo(
    () => generateWfcBattleMap(biomeTheme, 'wfc-frontier', seed, catalog.environment.objects),
    [biomeTheme, seed, catalog.environment.objects],
  )

  const dioramaRefs = useMemo(() => {
    const set = new Set<string>([
      biome.atlas,
      biome.hazardAnim,
      biome.bridgeH,
      biome.bridgeV,
      biome.ramps.S,
      biome.ramps.N,
      biome.ramps.E,
      biome.ramps.W,
    ])
    for (const p of previewMap.props) set.add(p.sheet)
    return [...set].map((path) => ({ leafId: LEAF_2D, path }))
  }, [biome, previewMap.props])

  const batch = useSpriteBatch(dioramaRefs)
  const atlasImg = useSpriteImage({ leafId: LEAF_2D, path: biome.atlas })
  const hazardImg = useSpriteImage({ leafId: LEAF_2D, path: biome.hazardAnim })
  const bridgeHImg = useSpriteImage({ leafId: LEAF_2D, path: biome.bridgeH })
  const bridgeVImg = useSpriteImage({ leafId: LEAF_2D, path: biome.bridgeV })
  const rampSImg = useSpriteImage({ leafId: LEAF_2D, path: biome.ramps.S })
  const rampNImg = useSpriteImage({ leafId: LEAF_2D, path: biome.ramps.N })
  const rampEImg = useSpriteImage({ leafId: LEAF_2D, path: biome.ramps.E })
  const rampWImg = useSpriteImage({ leafId: LEAF_2D, path: biome.ramps.W })

  const atlasCanvasRef = useRef<HTMLCanvasElement | null>(null)
  const dioramaCanvasRef = useRef<HTMLCanvasElement | null>(null)

  useEffect(() => {
    const c = atlasCanvasRef.current
    if (!c || !atlasImg) return
    const ctx = c.getContext('2d')
    if (!ctx) return
    ctx.imageSmoothingEnabled = false
    ctx.clearRect(0, 0, c.width, c.height)
    ctx.drawImage(atlasImg, 0, 0, atlasImg.width, atlasImg.height, 0, 0, atlasImg.width * 3, atlasImg.height * 3)
  }, [atlasImg])

  const bakedDiorama = useMemo(() => {
    const atlas = batch.get(biome.atlas)
    if (!atlas) return null
    return bakeTerrainToCanvas(
      previewMap,
      atlas,
      {
        N: batch.get(biome.ramps.N),
        S: batch.get(biome.ramps.S),
        E: batch.get(biome.ramps.E),
        W: batch.get(biome.ramps.W),
      },
      batch.get(biome.bridgeH) ?? null,
      batch.get(biome.bridgeV) ?? null,
    )
  }, [batch, biome, previewMap])

  const sortedPreviewProps = useMemo(
    () => [...previewMap.props].sort((a, b) => a.y - b.y),
    [previewMap.props],
  )

  useEffect(() => {
    const c = dioramaCanvasRef.current
    if (!c || !bakedDiorama) return
    const ctx = c.getContext('2d')
    if (!ctx) return
    ctx.imageSmoothingEnabled = false
    ctx.drawImage(bakedDiorama, 0, 0)
    const haz = batch.get(biome.hazardAnim)
    if (haz) {
      const f = tick % 3
      for (const ht of previewMap.hazardTiles) {
        ctx.drawImage(haz, ht.variant * TILE_PX, ((f + ((ht.tx + ht.ty) & 1)) % 3) * TILE_PX, TILE_PX, TILE_PX, ht.tx * TILE_PX, ht.ty * TILE_PX, TILE_PX, TILE_PX)
      }
    }
    for (const p of sortedPreviewProps) {
      const img = batch.get(p.sheet)
      if (!img) continue
      const isAnim = p.stateMode === 'animated'
      const col = isAnim && p.frames > 1 ? (tick + p.phaseOffset) % p.frames : 0
      ctx.drawImage(img, col * p.cellW, 0, p.cellW, p.cellH, Math.round(p.x - p.cellW / 2), Math.round(p.y - p.cellH + 3), p.cellW, p.cellH)
    }
  }, [bakedDiorama, batch, biome, previewMap, sortedPreviewProps, tick])

  const filteredObjects = useMemo(
    () => catalog.environment.objects.filter((o) => cat === 'all' || o.category === cat),
    [catalog, cat],
  )

  const catCounts = useMemo(() => {
    const m = new Map<string, number>()
    for (const o of catalog.environment.objects) m.set(o.category, (m.get(o.category) ?? 0) + 1)
    return m
  }, [catalog])

  const rampCells: readonly [string, string, HTMLImageElement | null][] = [
    ['Ramp S', biome.ramps.S, rampSImg],
    ['Ramp N', biome.ramps.N, rampNImg],
    ['Ramp E', biome.ramps.E, rampEImg],
    ['Ramp W', biome.ramps.W, rampWImg],
  ]

  return (
    <div className="page-pad stack">
      <div className="card card-head">
        <div className="inspector-title">
          <span className="emblem">
            <Icon name={BIOME_EMBLEM[biome.theme]} size={18} />
          </span>
          <div>
            <h2 className="inspector-name">
              {catalog.environment.biomes.length} Planet Biomes / 8×8 Wang-16 + WFC Auto-Tile
            </h2>
            <p className="lede">
              Edge-exact dual-grid transitions, Layer-1 alpha cliffs, 3-frame animated hazards, 4-way ramps, and H/V bridges.
            </p>
          </div>
        </div>
        <div className="toolbar-cluster">
          <div className="segmented">
            {catalog.environment.biomes.map((b) => (
              <button
                key={b.theme}
                className={`seg-btn ${biomeTheme === b.theme ? 'active' : ''}`}
                onClick={() => setBiomeTheme(b.theme)}
                title={b.label}
              >
                <Icon name={BIOME_EMBLEM[b.theme]} size={12} />
                <span className="seg-label">{b.label}</span>
              </button>
            ))}
          </div>
          <button className="pill" onClick={() => setSeed((s) => s + 1)} title="Roll a new WFC seed">
            <Icon name="dice" size={12} />
            Seed <span className="pill-count">#{seed}</span>
          </button>
        </div>
      </div>

      <div className="card">
        <h3 className="section-title">
          <Icon name="tab-biomes" size={12} />
          {biome.label}: Live WFC Diorama
          <span className="count-chip">
            {previewMap.ramps.length} ramps / {previewMap.bridges.length} bridges / {previewMap.props.length} props
          </span>
        </h3>
        <div className="checker-stage scroll-stage">
          <canvas
            ref={dioramaCanvasRef}
            width={WORLD_W}
            height={WORLD_H}
            className="pixel-canvas"
            style={{ width: WORLD_W * 2, height: WORLD_H * 2, maxWidth: '100%' }}
          />
        </div>
      </div>

      <div className="env-columns">
        <div className="card">
          <h3 className="section-title">
            {biome.label}: Wang-16 Atlas <span className="count-chip">3×</span>
          </h3>
          <div className="checker-stage scroll-stage">
            <canvas
              ref={atlasCanvasRef}
              width={(atlasImg?.width ?? 128) * 3}
              height={(atlasImg?.height ?? 64) * 3}
              className="pixel-canvas"
            />
          </div>
        </div>

        <div className="card stack-sm">
          <h3 className="section-title">
            Hazard, Bridges &amp; 4-Way Ramps <span className="count-chip">2-4×</span>
          </h3>
          <div className="pill-row gap-md">
            <div className="spec-cell">
              <SpriteCellCanvas leafId={LEAF_2D} path={biome.hazardAnim} cellW={8} cellH={8} col={0} row={tick % 3} scale={4} />
              <span className="unit-id">Hazard {hazardImg ? `${hazardImg.width}×${hazardImg.height}` : '3f'}</span>
            </div>
            {bridgeHImg && (
              <div className="spec-cell">
                <SpriteCellCanvas leafId={LEAF_2D} path={biome.bridgeH} cellW={bridgeHImg.width} cellH={bridgeHImg.height} scale={2} />
                <span className="unit-id">Bridge H</span>
              </div>
            )}
            {bridgeVImg && (
              <div className="spec-cell">
                <SpriteCellCanvas leafId={LEAF_2D} path={biome.bridgeV} cellW={bridgeVImg.width} cellH={bridgeVImg.height} scale={2} />
                <span className="unit-id">Bridge V</span>
              </div>
            )}
          </div>
          <div className="pill-row gap-md">
            {rampCells.map(([label, path, img]) =>
              img ? (
                <div key={label} className="spec-cell">
                  <SpriteCellCanvas leafId={LEAF_2D} path={path} cellW={img.width} cellH={img.height} scale={2} />
                  <span className="unit-id">{label}</span>
                </div>
              ) : null,
            )}
          </div>
        </div>
      </div>

      <div className="card">
        <div className="card-head">
          <h3 className="section-title" style={{ margin: 0 }}>
            <Icon name="stat-objects" size={12} />
            Terrain Objects
            <span className="count-chip">
              {filteredObjects.length}/{catalog.environment.objects.length}
            </span>
          </h3>
          <div className="pill-row">
            {(['all', 'resource', 'obstacle', 'objective', 'flora', 'wreckage'] as const).map((c) => (
              <button key={c} className={`pill ${cat === c ? 'active' : ''}`} onClick={() => setCat(c)}>
                {c === 'obstacle' ? 'Chokes' : c[0]!.toUpperCase() + c.slice(1)}
                <span className="pill-count">{c === 'all' ? catalog.environment.objects.length : (catCounts.get(c) ?? 0)}</span>
              </button>
            ))}
          </div>
        </div>

        <div className="tile-grid">
          {filteredObjects.map((o) => {
            const frame = o.frames > 1 ? tick % o.frames : 0
            const stateLabel = o.stateLabels?.[frame] ?? (o.frames > 1 ? `f${frame}` : 'static')
            return (
              <div key={o.id} className="unit-card static">
                <div className="checker-stage tile-stage" style={{ height: 76 }}>
                  <SpriteCellCanvas
                    leafId={LEAF_2D}
                    path={o.sheet}
                    cellW={o.cellW}
                    cellH={o.cellH}
                    col={frame}
                    scale={Math.max(2, Math.min(3, Math.floor(64 / Math.max(o.cellW, o.cellH))))}
                  />
                  {o.frames > 1 && <span className="thumb-badge">{o.frames}f</span>}
                </div>
                <span className="unit-name">{o.name}</span>
                <span className="unit-id">
                  {o.category} / {o.biome} / {stateLabel}
                </span>
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}
