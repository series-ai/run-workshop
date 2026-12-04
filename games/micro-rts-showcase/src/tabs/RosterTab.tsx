import { useEffect, useMemo, useState } from 'react'
import { FactionCrest, Icon } from '../components/Icons'
import { SpriteCellCanvas } from '../components/SpriteCanvas'
import {
  DIRS_8,
  FACTION_ORDER,
  factionLabel,
  type FactionId,
  type MicroRtsCatalog,
  type RosterUnitEntry,
} from '../catalog'
import { LEAF_2D } from '../pins'

type AnimClip = 'idle' | 'move' | 'attack' | 'death'

const CLIP_RANGES: Record<AnimClip, readonly [number, number]> = {
  idle: [0, 1],
  move: [1, 4],
  attack: [5, 4],
  death: [9, 3],
}

const COMPASS = [7, 0, 1, 6, -1, 2, 5, 4, 3] as const

function cap(s: string): string {
  return s[0]!.toUpperCase() + s.slice(1)
}

function DirPad({
  value,
  onChange,
  accent,
  idPrefix,
}: {
  value: number
  onChange: (d: number) => void
  accent?: boolean
  idPrefix: string
}) {
  return (
    <div className={`dir-grid ${accent ? 'accent' : ''}`}>
      {COMPASS.map((d) =>
        d === -1 ? (
          <div key={`${idPrefix}-c`} className="dir-center">
            {DIRS_8[value]}
          </div>
        ) : (
          <button key={`${idPrefix}-${d}`} className={`dir-btn ${value === d ? 'active' : ''}`} onClick={() => onChange(d)}>
            {DIRS_8[d]}
          </button>
        ),
      )}
    </div>
  )
}

export function RosterTab({ catalog }: { catalog: MicroRtsCatalog }) {
  const [faction, setFaction] = useState<'all' | FactionId>('all')
  const [layer, setLayer] = useState<'all' | 'ground' | 'air'>('all')
  const [twoLayerOnly, setTwoLayerOnly] = useState(false)
  const [query, setQuery] = useState('')
  const [selectedId, setSelectedId] = useState<string>('V16')

  const [clip, setClip] = useState<AnimClip>('move')
  const [hullDir, setHullDir] = useState<number>(3) // SE
  const [turretDir, setTurretDir] = useState<number>(2) // E
  const [autoRotate, setAutoRotate] = useState(false)
  const [playing, setPlaying] = useState(true)
  const [showMuzzle, setShowMuzzle] = useState(true)
  const [tick, setTick] = useState(0)

  const factionCounts = useMemo(() => {
    const m = new Map<string, number>()
    for (const u of catalog.allUnits) m.set(u.faction, (m.get(u.faction) ?? 0) + 1)
    return m
  }, [catalog])

  const factions = useMemo(
    () => FACTION_ORDER.filter((f) => (factionCounts.get(f) ?? 0) > 0),
    [factionCounts],
  )

  const twoLayerCount = useMemo(
    () => catalog.allUnits.filter((u) => u.twoLayer && (faction === 'all' || u.faction === faction)).length,
    [catalog, faction],
  )

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    return catalog.allUnits.filter((u) => {
      if (faction !== 'all' && u.faction !== faction) return false
      if (layer !== 'all' && u.layer !== layer) return false
      if (twoLayerOnly && !u.twoLayer) return false
      if (q && !`${u.id} ${u.name} ${u.role} ${u.faction} ${factionLabel(u.faction)}`.toLowerCase().includes(q)) return false
      return true
    })
  }, [catalog, faction, layer, twoLayerOnly, query])

  const selected: RosterUnitEntry = useMemo(
    () => catalog.allUnits.find((u) => u.id === selectedId) ?? catalog.allUnits[0]!,
    [catalog, selectedId],
  )

  const attack = catalog.attackByUnitId.get(selected.id)

  useEffect(() => {
    if (!playing) return
    const iv = window.setInterval(() => setTick((t) => t + 1), 150)
    return () => window.clearInterval(iv)
  }, [playing])

  useEffect(() => {
    if (!autoRotate) return
    const iv = window.setInterval(() => {
      setHullDir((d) => (d + 1) % 8)
      setTurretDir((d) => (d + 7) % 8)
    }, 650)
    return () => window.clearInterval(iv)
  }, [autoRotate])

  const [clipStart, clipLen] = CLIP_RANGES[clip]
  const frameCol = clipStart + (tick % clipLen)
  const activeAimDir = DIRS_8[selected.twoLayer ? turretDir : hullDir]!
  const muzzlePt = showMuzzle ? (selected.muzzleCell8?.[activeAimDir] ?? null) : null
  const baseSheet = selected.twoLayer && selected.hullSheet ? selected.hullSheet : selected.sheet
  const bodyCol = selected.twoLayer ? (clip === 'move' ? tick % 4 : 0) : frameCol

  return (
    <div className="split-view">
      <aside className="sidebar">
        <div className="sidebar-head">
          <h2 className="section-title">
            <Icon name="tab-roster" size={12} />
            8-Way Unit Roster
            <span className="count-chip">
              {filtered.length}/{catalog.allUnits.length}
            </span>
          </h2>
          <label className="search-field">
            <Icon name="search" size={13} />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search ID, name, role (V16, tank, lich)"
            />
          </label>
        </div>

        <div className="pill-row">
          {(['all', ...factions] as const).map((f) => (
            <button key={f} className={`pill faction-pill ${f} ${faction === f ? 'active' : ''}`} onClick={() => setFaction(f)}>
              <FactionCrest faction={f} size={12} />
              {f === 'all' ? 'All' : factionLabel(f)}
              <span className="pill-count">{f === 'all' ? catalog.allUnits.length : (factionCounts.get(f) ?? 0)}</span>
            </button>
          ))}
        </div>

        <div className="pill-row">
          <div className="segmented">
            {(['all', 'ground', 'air'] as const).map((l) => (
              <button key={l} className={`seg-btn ${layer === l ? 'active' : ''}`} onClick={() => setLayer(l)}>
                {l !== 'all' && <Icon name={l} size={12} />}
                {cap(l)}
              </button>
            ))}
          </div>
          <button className={`pill ${twoLayerOnly ? 'active gold' : ''}`} onClick={() => setTwoLayerOnly((v) => !v)}>
            <Icon name="stat-twolayer" size={12} />
            2-Layer
            <span className="pill-count">{twoLayerCount}</span>
          </button>
        </div>

        <div className="unit-grid">
          {filtered.map((u) => (
            <button
              key={u.id}
              className={`unit-card f-${u.faction} ${u.id === selected.id ? 'selected' : ''}`}
              onClick={() => setSelectedId(u.id)}
            >
              <div className="unit-thumb">
                <SpriteCellCanvas
                  leafId={LEAF_2D}
                  path={u.sheet}
                  cellW={u.cellW}
                  cellH={u.cellH}
                  col={0}
                  row={3}
                  scale={Math.max(2, Math.min(3, Math.floor(54 / Math.max(u.cellW, u.cellH))))}
                />
                {u.twoLayer && <span className="thumb-badge">2L</span>}
              </div>
              <span className="unit-id">
                <span className={`faction-dot ${u.faction}`} />
                {u.id}
              </span>
              <span className="unit-name">{u.name}</span>
            </button>
          ))}
          {filtered.length === 0 && <div className="empty-note">No units match these filters.</div>}
        </div>
      </aside>

      <section className="stage-pane">
        <div className="card inspector-head">
          <div className="inspector-title">
            <FactionCrest faction={selected.faction} size={18} />
            <div>
              <div className="pill-row tight">
                <span className="tag accent mono">{selected.id}</span>
                <span className={`tag faction-tag ${selected.faction}`}>{factionLabel(selected.faction)}</span>
                <span className="tag">{selected.role}</span>
                <span className="tag">
                  <Icon name={selected.layer} size={11} />
                  {cap(selected.layer)}
                </span>
                <span className="tag mono">
                  {selected.cellW}×{selected.cellH}px
                </span>
                {selected.twoLayer && (
                  <span className="tag gold">
                    <Icon name="stat-twolayer" size={11} />
                    2-Layer Turret
                  </span>
                )}
                {attack && (
                  <span className="tag good">
                    <Icon name="stat-attacks" size={11} />
                    {attack.archetype} / {attack.colorTheme}
                  </span>
                )}
              </div>
              <h2 className="inspector-name">{selected.name}</h2>
            </div>
          </div>

          <div className="toolbar-cluster">
            <div className="segmented">
              {(['idle', 'move', 'attack', 'death'] as const).map((c) => (
                <button key={c} className={`seg-btn ${clip === c ? 'active' : ''}`} onClick={() => setClip(c)}>
                  {cap(c)}
                  <span className="seg-sub">{CLIP_RANGES[c][1]}f</span>
                </button>
              ))}
            </div>
            <div className="btn-group">
              <button
                className={`icon-btn ${playing ? 'active' : ''}`}
                onClick={() => setPlaying((p) => !p)}
                title={playing ? 'Pause' : 'Play'}
                aria-label={playing ? 'Pause' : 'Play'}
              >
                <Icon name={playing ? 'pause' : 'play'} size={13} />
              </button>
              <button
                className={`icon-btn ${autoRotate ? 'active' : ''}`}
                onClick={() => setAutoRotate((r) => !r)}
                title="Turntable"
                aria-label="Turntable"
              >
                <Icon name="turntable" size={14} />
              </button>
              <button
                className={`icon-btn ${showMuzzle ? 'active' : ''}`}
                onClick={() => setShowMuzzle((m) => !m)}
                title="Muzzle pin"
                aria-label="Muzzle pin"
              >
                <Icon name="muzzle" size={14} />
              </button>
            </div>
          </div>
        </div>

        <div className="inspector-grid">
          <div className="checker-stage stage-lg">
            <SpriteCellCanvas
              leafId={LEAF_2D}
              path={baseSheet}
              shadowPath={selected.twoLayer ? selected.shadowSheet : undefined}
              turretPath={selected.twoLayer ? selected.turretSheet : undefined}
              overlayPath={selected.overlaySheet}
              cellW={selected.cellW}
              cellH={selected.cellH}
              col={bodyCol}
              row={hullDir}
              shadowRow={hullDir}
              turretCol={clip === 'attack' ? tick % 4 : 0}
              turretRow={turretDir}
              overlayCol={tick % 4}
              overlayRow={hullDir}
              scale={Math.max(5, Math.min(8, Math.floor(170 / Math.max(selected.cellW, selected.cellH))))}
              muzzlePoint={muzzlePt}
            />

            <div className="stage-footer">
              <div className="native-chip">
                <span className="micro-label">1× Native</span>
                <SpriteCellCanvas
                  leafId={LEAF_2D}
                  path={baseSheet}
                  shadowPath={selected.twoLayer ? selected.shadowSheet : undefined}
                  turretPath={selected.twoLayer ? selected.turretSheet : undefined}
                  cellW={selected.cellW}
                  cellH={selected.cellH}
                  col={bodyCol}
                  row={hullDir}
                  shadowRow={hullDir}
                  turretCol={clip === 'attack' ? tick % 4 : 0}
                  turretRow={turretDir}
                  scale={1}
                />
              </div>
              {muzzlePt && (
                <span className="tag mono">
                  <Icon name="muzzle" size={11} />
                  muzzleCell8[{activeAimDir}] = [{muzzlePt[0]}, {muzzlePt[1]}]
                </span>
              )}
            </div>
          </div>

          <div className="card heading-card">
            <div>
              <h3 className="section-title">{selected.twoLayer ? 'Hull Heading' : '8-Way Heading'}</h3>
              <DirPad value={hullDir} onChange={setHullDir} idPrefix="hull" />
            </div>
            {selected.twoLayer && (
              <div>
                <h3 className="section-title">Independent Turret Aim</h3>
                <DirPad value={turretDir} onChange={setTurretDir} idPrefix="turret" accent />
              </div>
            )}
          </div>
        </div>

        <div className="card">
          <h3 className="section-title">
            All 8 Headings
            <span className="count-chip">
              {clip.toUpperCase()} f{tick % clipLen}
            </span>
          </h3>
          <div className="frame-strip">
            {DIRS_8.map((d, idx) => (
              <button key={d} className={`frame-cell ${idx === hullDir ? 'active' : ''}`} onClick={() => setHullDir(idx)}>
                <SpriteCellCanvas
                  leafId={LEAF_2D}
                  path={selected.sheet}
                  cellW={selected.cellW}
                  cellH={selected.cellH}
                  col={frameCol}
                  row={idx}
                  scale={3}
                />
                <span className="unit-id">{d}</span>
              </button>
            ))}
          </div>
        </div>
      </section>
    </div>
  )
}
