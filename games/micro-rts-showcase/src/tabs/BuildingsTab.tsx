import { useEffect, useMemo, useState } from 'react'
import { FactionCrest, Icon } from '../components/Icons'
import { SpriteCellCanvas } from '../components/SpriteCanvas'
import { FACTION_ORDER, factionLabel, type BuildingEntry, type FactionId, type MicroRtsCatalog } from '../catalog'
import { LEAF_2D } from '../pins'

const STATES = ['build_1', 'build_2', 'idle', 'active_0', 'active_1', 'damaged', 'rubble'] as const

const STATE_LABEL: Record<(typeof STATES)[number], string> = {
  build_1: 'Build 1',
  build_2: 'Build 2',
  idle: 'Idle',
  active_0: 'Active A',
  active_1: 'Active B',
  damaged: 'Damaged',
  rubble: 'Rubble',
}

export function BuildingsTab({ catalog }: { catalog: MicroRtsCatalog }) {
  const [faction, setFaction] = useState<'all' | FactionId>('all')
  const [stateIdx, setStateIdx] = useState<number>(2) // idle
  const [animateActive, setAnimateActive] = useState(true)
  const [zoom, setZoom] = useState<1 | 3 | 4>(3)
  const [selectedId, setSelectedId] = useState<string>('vanguard-bastion')
  const [pulse, setPulse] = useState(0)

  useEffect(() => {
    if (!animateActive) return
    const iv = window.setInterval(() => setPulse((p) => (p + 1) % 2), 340)
    return () => window.clearInterval(iv)
  }, [animateActive])

  const all = catalog.buildings.buildings

  const counts = useMemo(() => {
    const m = new Map<string, number>()
    for (const b of all) m.set(b.faction, (m.get(b.faction) ?? 0) + 1)
    return m
  }, [all])

  const factions = useMemo(() => FACTION_ORDER.filter((f) => (counts.get(f) ?? 0) > 0), [counts])

  const buildings = useMemo(() => all.filter((b) => faction === 'all' || b.faction === faction), [all, faction])

  const selected: BuildingEntry = useMemo(() => all.find((b) => b.id === selectedId) ?? all[0]!, [all, selectedId])

  const factionStructures = all.filter((b) => b.faction !== 'neutral').length
  const props = all.length - factionStructures
  const effectiveCol = animateActive && (stateIdx === 3 || stateIdx === 4) ? 3 + pulse : stateIdx

  return (
    <div className="page-pad stack">
      <div className="card toolbar-card">
        <div className="toolbar-row">
          <div className="pill-row">
            {(['all', ...factions] as const).map((f) => (
              <button key={f} className={`pill faction-pill ${f} ${faction === f ? 'active' : ''}`} onClick={() => setFaction(f)}>
                <FactionCrest faction={f} size={12} />
                {f === 'all' ? 'All' : factionLabel(f)}
                <span className="pill-count">{f === 'all' ? all.length : (counts.get(f) ?? 0)}</span>
              </button>
            ))}
          </div>
          <div className="pill-row">
            <span className="tag">
              <Icon name="stat-buildings" size={11} />
              {factionStructures} structures + {props} props
            </span>
          </div>
        </div>

        <div className="toolbar-row">
          <div className="segmented scroll-x">
            {STATES.map((s, idx) => (
              <button key={s} className={`seg-btn ${stateIdx === idx ? 'active' : ''}`} onClick={() => setStateIdx(idx)}>
                <span className="seg-index">{idx + 1}</span>
                {STATE_LABEL[s]}
              </button>
            ))}
          </div>

          <div className="toolbar-cluster">
            <div className="segmented">
              {([1, 3, 4] as const).map((z) => (
                <button key={z} className={`seg-btn ${zoom === z ? 'active' : ''}`} onClick={() => setZoom(z)}>
                  {z === 1 && <Icon name="zoom" size={12} />}
                  {z}×
                </button>
              ))}
            </div>
            <button className={`pill ${animateActive ? 'active' : ''}`} onClick={() => setAnimateActive((a) => !a)}>
              <Icon name="loop" size={12} />
              Active Loop
            </button>
          </div>
        </div>
      </div>

      {selected.stateSheet && (
        <div className="card">
          <div className="card-head">
            <div className="inspector-title">
              <FactionCrest faction={selected.faction as FactionId} size={18} />
              <div>
                <h2 className="inspector-name">
                  {selected.name} <span className="muted mono small">{selected.id}</span>
                </h2>
              </div>
            </div>
            <div className="pill-row tight">
              <span className={`tag faction-tag ${selected.faction}`}>{factionLabel(selected.faction)}</span>
              <span className="tag">{selected.role}</span>
              <span className="tag mono">
                core {selected.coreWidth}×{selected.coreHeight}
              </span>
              <span className="tag mono">
                cell {selected.stateCellW}×{selected.stateCellH}
              </span>
              <span className="tag accent mono">
                anchor {selected.stateAnchorX ?? selected.anchorX},{selected.stateAnchorY ?? selected.anchorY}
              </span>
            </div>
          </div>

          <div className="frame-strip">
            {STATES.map((st, idx) => (
              <button key={st} className={`frame-cell ${idx === stateIdx ? 'active' : ''}`} onClick={() => setStateIdx(idx)}>
                <SpriteCellCanvas
                  leafId={LEAF_2D}
                  path={selected.stateSheet!}
                  cellW={selected.stateCellW ?? selected.width}
                  cellH={selected.stateCellH ?? selected.height}
                  col={idx}
                  scale={3}
                />
                <span className="unit-id">
                  <span className="seg-index">{idx + 1}</span>
                  {STATE_LABEL[st]}
                </span>
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="tile-grid lg">
        {buildings.map((b) => {
          const hasStates = Boolean(b.stateSheet)
          return (
            <button
              key={b.id}
              className={`unit-card f-${b.faction} ${b.id === selected.id ? 'selected' : ''}`}
              onClick={() => setSelectedId(b.id)}
            >
              <div className="checker-stage tile-stage" style={{ height: 112 }}>
                <SpriteCellCanvas
                  leafId={LEAF_2D}
                  path={hasStates ? b.stateSheet! : b.idleSheet}
                  cellW={hasStates ? (b.stateCellW ?? b.width) : b.width}
                  cellH={hasStates ? (b.stateCellH ?? b.height) : b.height}
                  col={hasStates ? effectiveCol : 0}
                  scale={zoom}
                />
              </div>
              <span className="unit-name">{b.name}</span>
              <span className="unit-id">
                <span className={`faction-dot ${b.faction}`} />
                {factionLabel(b.faction)} / {b.role}
              </span>
            </button>
          )
        })}
      </div>
    </div>
  )
}
