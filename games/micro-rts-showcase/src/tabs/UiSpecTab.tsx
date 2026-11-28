import { useEffect, useMemo, useState } from 'react'
import { FactionCrest, Icon, type IconName } from '../components/Icons'
import { SpriteCellCanvas } from '../components/SpriteCanvas'
import { FACTION_ORDER, factionLabel, type MicroRtsCatalog } from '../catalog'
import { LEAF_2D, LEAF_UI, PINS } from '../pins'

interface Stat {
  readonly icon: IconName
  readonly value: number
  readonly label: string
  readonly sub?: string
}

export function UiSpecTab({ catalog }: { catalog: MicroRtsCatalog }) {
  const [tick, setTick] = useState(0)

  useEffect(() => {
    const iv = window.setInterval(() => setTick((t) => t + 1), 240)
    return () => window.clearInterval(iv)
  }, [])

  const cursors = catalog.ui.sprites.filter((s) => s.category === 'cursor')
  const markers = catalog.ui.sprites.filter((s) => s.category === 'marker')
  const icons = catalog.ui.sprites.filter((s) => s.category === 'icon')

  const stats = useMemo<Stat[]>(() => {
    const units = catalog.units
    const neutrals = catalog.environment.neutrals
    const buildings = catalog.buildings.buildings
    const factionBuildings = buildings.filter((b) => b.faction !== 'neutral').length
    const unitTwoLayer = units.filter((u) => u.twoLayer).length
    const neutralTwoLayer = neutrals.filter((u) => u.twoLayer).length
    const uiTotal = catalog.ui.sprites.length + catalog.ui.selectionRings.reduce((n, r) => n + r.states.length, 0)
    return [
      { icon: 'stat-units', value: units.length, label: '8-Way Faction Units', sub: `${unitTwoLayer} two-layer` },
      { icon: 'stat-twolayer', value: unitTwoLayer + neutralTwoLayer, label: 'Split Hull + Turret', sub: `${unitTwoLayer} faction / ${neutralTwoLayer} neutral` },
      { icon: 'stat-buildings', value: buildings.length, label: 'Buildings x 7 States', sub: `${factionBuildings} structures + ${buildings.length - factionBuildings} props` },
      { icon: 'biome-temperate', value: catalog.environment.biomes.length, label: 'Planet Biomes', sub: '8×8 Wang-16 tilesets' },
      { icon: 'stat-objects', value: catalog.environment.objects.length, label: 'Terrain Objects', sub: 'resources, flora, wreckage' },
      { icon: 'stat-neutral', value: neutrals.length, label: 'Neutral Units', sub: `${neutralTwoLayer} two-layer` },
      { icon: 'stat-vfx', value: catalog.vfx.length, label: 'Combat VFX Strips', sub: 'projectiles + impacts' },
      { icon: 'stat-attacks', value: catalog.attacks.length, label: 'Attack Profiles', sub: 'unit-attacks.json' },
      { icon: 'stat-ui', value: uiTotal, label: 'UI Chrome Cells', sub: 'rings, cursors, pings, icons' },
    ]
  }, [catalog])

  const factionBreakdown = useMemo(
    () =>
      FACTION_ORDER.map((f) => ({
        id: f,
        units: catalog.allUnits.filter((u) => u.faction === f).length,
        twoLayer: catalog.allUnits.filter((u) => u.faction === f && u.twoLayer).length,
        buildings: catalog.buildings.buildings.filter((b) => b.faction === f).length,
        aiOnly: catalog.pack.factionInfo?.[f]?.aiOnly ?? false,
      })).filter((r) => r.units + r.buildings > 0),
    [catalog],
  )

  return (
    <div className="page-pad stack">
      <div className="stat-grid">
        {stats.map((s) => (
          <div key={s.label} className="stat-box">
            <div className="stat-top">
              <span className="stat-icon">
                <Icon name={s.icon} size={14} />
              </span>
              <span className="stat-val">{s.value}</span>
            </div>
            <div className="stat-lbl">{s.label}</div>
            {s.sub && <div className="stat-sub">{s.sub}</div>}
          </div>
        ))}
      </div>

      <div className="card">
        <h3 className="section-title">
          <Icon name="crest-all" size={12} />
          Faction Breakdown
          <span className="count-chip">{catalog.pack.factions.length} factions</span>
        </h3>
        <div className="faction-table">
          {factionBreakdown.map((r) => (
            <div key={r.id} className={`faction-row f-${r.id}`}>
              <FactionCrest faction={r.id} size={16} />
              <span className="faction-row-name">
                {factionLabel(r.id)}
                {r.aiOnly && <span className="tag small-tag">AI only</span>}
              </span>
              <span className="faction-metric">
                <b>{r.units}</b> units
              </span>
              <span className="faction-metric">
                <b>{r.twoLayer}</b> 2-layer
              </span>
              <span className="faction-metric">
                <b>{r.buildings}</b> {r.id === 'neutral' ? 'props' : 'buildings'}
              </span>
            </div>
          ))}
        </div>
      </div>

      <div className="card">
        <h3 className="section-title">
          <Icon name="stat-ui" size={12} />
          Perspective Selection Rings
          <span className="count-chip">{catalog.ui.selectionRings.length} tiers</span>
        </h3>
        <div className="ring-rows">
          {catalog.ui.selectionRings.map((ring) => (
            <div key={ring.id} className="ring-row">
              <span className="unit-id ring-label">
                {ring.id} <span className="muted">{ring.cellW}×{ring.cellH}</span>
              </span>
              <div className="pill-row">
                {ring.states.map((st, idx) => (
                  <div key={st} className="spec-cell">
                    <SpriteCellCanvas leafId={LEAF_UI} path={ring.sheet} cellW={ring.cellW} cellH={ring.cellH} col={idx} scale={3} />
                    <span className="unit-id">{st}</span>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>

      <div className="spec-columns">
        <div className="card">
          <h3 className="section-title">
            Tactical Cursors <span className="count-chip">{cursors.length}</span>
          </h3>
          <div className="spec-grid cols-4">
            {cursors.map((c) => (
              <div key={c.id} className="spec-cell">
                <SpriteCellCanvas leafId={LEAF_UI} path={c.sheet} cellW={c.cellW} cellH={c.cellH} col={tick % c.frames} scale={3} />
                <span className="unit-id">{c.name}</span>
              </div>
            ))}
          </div>
        </div>

        <div className="card">
          <h3 className="section-title">
            Order &amp; Placement Markers <span className="count-chip">{markers.length}</span>
          </h3>
          <div className="spec-grid cols-3">
            {markers.map((m) => (
              <div key={m.id} className="spec-cell">
                <SpriteCellCanvas leafId={LEAF_UI} path={m.sheet} cellW={m.cellW} cellH={m.cellH} col={tick % m.frames} scale={3} />
                <span className="unit-id">{m.name}</span>
              </div>
            ))}
          </div>
        </div>

        <div className="card">
          <h3 className="section-title">
            HUD Resource &amp; Command Icons <span className="count-chip">{icons.length}</span>
          </h3>
          <div className="spec-grid cols-4">
            {icons.map((ic) => (
              <div key={ic.id} className="spec-cell">
                <SpriteCellCanvas leafId={LEAF_UI} path={ic.sheet} cellW={ic.cellW} cellH={ic.cellH} col={0} scale={3} />
                <span className="unit-id">{ic.name}</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="card">
        <h3 className="section-title">jam-ready-assets Pinned Loading (@series-inc/rundot-game-sdk)</h3>
        <div className="pill-row" style={{ marginBottom: 10 }}>
          <span className="tag accent mono">
            {LEAF_2D} @ {PINS[LEAF_2D]}
          </span>
          <span className="tag gold mono">
            {LEAF_UI} @ {PINS[LEAF_UI]}
          </span>
          <span className="tag">LicenseRef-RUN-Repository-Supplemental-1.0</span>
        </div>
        <pre className="code-block">{`import RundotGameAPI from '@series-inc/rundot-game-sdk/api'

const base2d = await RundotGameAPI.assetLibrary.getPackBaseUrl('${LEAF_2D}', '${PINS[LEAF_2D]}')
const baseUi = await RundotGameAPI.assetLibrary.getPackBaseUrl('${LEAF_UI}', '${PINS[LEAF_UI]}')

const roster = await fetch(\`\${base2d}/units/roster-manifest.json\`).then((r) => r.json())
// Draw with ctx.imageSmoothingEnabled = false for crisp 1x..4x pixel edges`}</pre>
      </div>
    </div>
  )
}
