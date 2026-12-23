import { useEffect, useState } from 'react'
import { Icon, type IconName } from './components/Icons'
import { loadMicroRtsCatalog, type MicroRtsCatalog } from './catalog'
import { BuildingsTab } from './tabs/BuildingsTab'
import { EnvironmentTab } from './tabs/EnvironmentTab'
import { RosterTab } from './tabs/RosterTab'
import { SkirmishTab } from './tabs/SkirmishTab'
import { UiSpecTab } from './tabs/UiSpecTab'
import { VfxTab } from './tabs/VfxTab'

export type TabId = 'skirmish' | 'roster' | 'buildings' | 'environment' | 'vfx' | 'ui'

interface TabDef {
  readonly id: TabId
  readonly icon: IconName
  readonly label: string
  readonly count?: (c: MicroRtsCatalog) => number
}

const TABS: readonly TabDef[] = [
  { id: 'skirmish', icon: 'tab-skirmish', label: 'Skirmish' },
  { id: 'roster', icon: 'tab-roster', label: 'Roster', count: (c) => c.allUnits.length },
  { id: 'buildings', icon: 'tab-buildings', label: 'Buildings', count: (c) => c.buildings.buildings.length },
  { id: 'environment', icon: 'tab-biomes', label: 'Biomes', count: (c) => c.environment.objects.length },
  { id: 'vfx', icon: 'tab-vfx', label: 'VFX', count: (c) => c.vfx.length },
  { id: 'ui', icon: 'tab-ui', label: 'UI Spec' },
]

export function App() {
  const [tab, setTab] = useState<TabId>('skirmish')
  const [catalog, setCatalog] = useState<MicroRtsCatalog | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    loadMicroRtsCatalog()
      .then(setCatalog)
      .catch((err: unknown) => setError(err instanceof Error ? err.message : String(err)))
  }, [])

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="brand">
          <span className="brand-mark" aria-hidden>
            <Icon name="tab-skirmish" size={16} />
          </span>
          <div className="brand-text">
            <span className="brand-badge">RUN Micro-RTS</span>
            <h1>
              8×8 Pixel-Art RTS Workshop
              {catalog && <span className="brand-version">v{catalog.pack.version}</span>}
            </h1>
          </div>
        </div>
        <nav className="tabs" role="tablist" aria-label="Micro-RTS showcase sections">
          {TABS.map((t) => (
            <button
              key={t.id}
              role="tab"
              aria-selected={tab === t.id}
              className={`tab-btn ${tab === t.id ? 'active' : ''}`}
              onClick={() => setTab(t.id)}
            >
              <Icon name={t.icon} size={14} />
              <span className="tab-label">{t.label}</span>
              {catalog && t.count && <span className="tab-count">{t.count(catalog)}</span>}
            </button>
          ))}
        </nav>
      </header>

      <main className="main-area">
        {error && (
          <div className="state-panel bad">
            <Icon name="alert" size={18} />
            <div>
              <strong>Failed to load RUN Micro-RTS manifests.</strong> {error}
              <p>
                In local dev, stage <code>run-micro-rts</code> into <code>~/dev/jam-ready-assets</code>: run{' '}
                <code>npm run build:all &amp;&amp; npm run stage -- --target ~/dev/jam-ready-assets</code> inside{' '}
                <code>tools/micro-rts</code>.
              </p>
            </div>
          </div>
        )}
        {!error && !catalog && (
          <div className="state-panel">
            <span className="spinner" aria-hidden />
            Loading RUN Micro-RTS asset manifests...
          </div>
        )}
        {catalog && (
          <>
            {tab === 'skirmish' && <SkirmishTab catalog={catalog} />}
            {tab === 'roster' && <RosterTab catalog={catalog} />}
            {tab === 'buildings' && <BuildingsTab catalog={catalog} />}
            {tab === 'environment' && <EnvironmentTab catalog={catalog} />}
            {tab === 'vfx' && <VfxTab catalog={catalog} />}
            {tab === 'ui' && <UiSpecTab catalog={catalog} />}
          </>
        )}
      </main>
    </div>
  )
}
