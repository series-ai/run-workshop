import { useEffect, useMemo, useRef, useState } from 'react'
import { playUiClickSfx } from '../audio'
import { LEAF_2D, type HotfCatalog, type PlanetThemeId } from '../catalog'
import {
  cheapestLockedSkycall,
  computeHeroStatBars,
  diffDropPlan,
  listAffordableUnlocks,
  summarizeCareer,
  type BridgeMode,
  type BridgeTab,
  type DropPlan,
} from '../meta'
import { formatSquadCode, type CareerStats, type SquadInviteParams } from '../persist'
import type { SquadRoomSnapshot } from '../squadRoom'
import {
  CAMPAIGN_MISSION_LIST,
  getNextCampaignMission,
  type CampaignActiveMissionId,
} from '../sim/campaign'
import { getPrimaryOperationId, PRIMARY_OPERATION_INFO } from '../sim/quests'
import { COLOSSAL_BOSS_META, ENEMY_FRONT_BY_THEME, type HeroesFallState } from '../sim/step'
import {
  CHASSIS_BY_ID,
  CRUISER_MODULES,
  HERO_FACTIONS,
  HEROES_BY_FACTION,
  LOADOUT_SKYCALL_IDS,
  PASSIVE_BY_ID,
  PASSIVE_MODS,
  resolveEffectiveDeck,
  SIM_TICK_RATE,
  SKYCALL_UNLOCK_COST,
  STRATAGEM_BY_ID,
  type CruiserModuleId,
  type HeroChassisId,
  type HeroFactionId,
  type StratagemId,
} from '../sim/stratagems'
import { useSpriteBatch } from '../spriteCache'
import { HeroSpriteThumb } from './HeroSprite'
import { BiomeIcon, BrandMark, FactionIcon, HudIcon, PassiveIcon, StratagemIcon, type HudIconName } from './Icons'
import './bridge.css'

export interface ShareResult {
  readonly method: 'sdk' | 'clipboard' | 'code'
  readonly url: string
  readonly code: string
}

export interface OrbitalBridgeProps {
  readonly catalog: HotfCatalog
  readonly mode: BridgeMode
  readonly inTutorial: boolean
  readonly tab: BridgeTab
  readonly onTabChange: (tab: BridgeTab) => void
  readonly live: DropPlan
  readonly draft: DropPlan | null
  readonly onDraftChange: (plan: DropPlan | null) => void
  readonly lastOutcome: 'victory' | 'defeat' | null
  readonly state: HeroesFallState
  readonly career: CareerStats
  readonly friendlyFire: boolean
  readonly activeSquadCode: string
  readonly squad?: SquadRoomSnapshot
  readonly onToggleSquadReady?: () => void
  readonly spotlightSkycall: StratagemId | null
  readonly onToggleFriendlyFire: () => void
  readonly onDeploy: (plan: DropPlan) => void
  readonly onLaunchCampaignMission?: (missionId: CampaignActiveMissionId) => void
  readonly onSkipCampaignToFreeDrop?: () => void
  readonly onClose: () => void
  readonly onUnlockSkycall: (id: StratagemId) => Promise<boolean>
  readonly onUpgradeCruiserModule: (id: CruiserModuleId) => Promise<boolean>
  readonly onShareSquad: (override?: { readonly seed: number; readonly theme: PlanetThemeId }) => Promise<ShareResult>
  readonly onJoinSquadCode: (rawCode: string) => Promise<SquadInviteParams | null> | SquadInviteParams | null
  readonly onReplayTutorial: () => void
  readonly onResetAccount: () => void
}

const BIOMES: ReadonlyArray<{ readonly id: PlanetThemeId; readonly label: string }> = [
  { id: 'temperate', label: 'Frontier' },
  { id: 'tundra', label: 'Tundra' },
  { id: 'volcanic', label: 'Ashlands' },
  { id: 'desert', label: 'Sun-Dunes' },
]

const BIOME_LABEL: Record<PlanetThemeId, string> = {
  temperate: 'Frontier',
  tundra: 'Tundra',
  volcanic: 'Ashlands',
  desert: 'Sun-Dunes',
}

const SLOT_KEYS = ['Q', 'E', 'R', 'F'] as const

const TABS: ReadonlyArray<{ readonly id: BridgeTab; readonly label: string; readonly icon: HudIconName }> = [
  { id: 'mission', label: 'Missions', icon: 'drop' },
  { id: 'loadout', label: 'Loadout', icon: 'hero' },
  { id: 'upgrades', label: 'Upgrades', icon: 'armory' },
  { id: 'squad', label: 'Squad', icon: 'squad' },
]

const MODULE_TIER_LABEL = ['OFFLINE', 'MK I', 'MK II'] as const

function formatSec(totalSec: number): string {
  const m = Math.floor(totalSec / 60)
  const s = totalSec % 60
  return `${m}:${s < 10 ? '0' : ''}${s}`
}

function clampSeed(n: number): number {
  return Math.max(1, Math.min(999999, Math.floor(n)))
}

export function OrbitalBridge({
  catalog,
  mode,
  tab,
  onTabChange,
  live,
  draft,
  onDraftChange,
  lastOutcome,
  state,
  career,
  friendlyFire,
  activeSquadCode,
  squad,
  onToggleSquadReady,
  spotlightSkycall,
  onToggleFriendlyFire,
  onDeploy,
  onLaunchCampaignMission,
  onSkipCampaignToFreeDrop,
  onClose,
  onUnlockSkycall,
  onUpgradeCruiserModule,
  onShareSquad,
  onJoinSquadCode,
  onReplayTutorial,
  onResetAccount,
}: OrbitalBridgeProps) {
  const baseSeed = mode === 'between' && lastOutcome === 'victory' ? clampSeed(live.seed + 1) : live.seed
  const staged: DropPlan = draft ?? { ...live, seed: baseSeed }
  const changes = diffDropPlan(staged, live)
  const setStaged = (patch: Partial<DropPlan>) => onDraftChange({ ...staged, ...patch })

  const isLiveCoop = Boolean(squad && squad.mode === 'live-room' && squad.humanCount > 1)
  const isCoopGuest = Boolean(squad && squad.mode === 'live-room' && !squad.isHost)

  const [missionSubMode, setMissionSubMode] = useState<'campaign' | 'freedrop'>(() =>
    !isLiveCoop && (state.campaignMission > 0 || career.campaignCleared < 5) ? 'campaign' : 'freedrop',
  )
  const [selectedCampaignId, setSelectedCampaignId] = useState<CampaignActiveMissionId>(() =>
    state.campaignMission > 0
      ? (state.campaignMission as CampaignActiveMissionId)
      : getNextCampaignMission(career.campaignCleared),
  )
  const [customDropOpen, setCustomDropOpen] = useState(false)

  useEffect(() => {
    if (isLiveCoop && missionSubMode === 'campaign') {
      setMissionSubMode('freedrop')
    }
  }, [isLiveCoop, missionSubMode])

  const effectiveDeck = useMemo(
    () => resolveEffectiveDeck(staged.chassis, career.unlockedSkycalls, staged.deck, false),
    [staged.chassis, staged.deck, career.unlockedSkycalls],
  )
  const affordable = useMemo(() => listAffordableUnlocks(career), [career])
  const [heroFaction, setHeroFaction] = useState<HeroFactionId>(() => CHASSIS_BY_ID[staged.chassis].faction)
  const [activeSlot, setActiveSlot] = useState(0)
  const [busyUnlockId, setBusyUnlockId] = useState<StratagemId | null>(null)
  const [busyUpgradeId, setBusyUpgradeId] = useState<CruiserModuleId | null>(null)
  const [notice, setNotice] = useState<{ readonly text: string; readonly tone: 'good' | 'warn' | 'info' } | null>(null)
  const [joinInput, setJoinInput] = useState('')
  const [joinError, setJoinError] = useState<string | null>(null)
  const [confirmReset, setConfirmReset] = useState(false)
  const noticeTimer = useRef<number | null>(null)
  const contentRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    contentRef.current?.scrollTo({ top: 0 })
    setConfirmReset(false)
  }, [tab])

  useEffect(
    () => () => {
      if (noticeTimer.current !== null) window.clearTimeout(noticeTimer.current)
    },
    [],
  )

  const flash = (text: string, tone: 'good' | 'warn' | 'info' = 'info') => {
    setNotice({ text, tone })
    if (noticeTimer.current !== null) window.clearTimeout(noticeTimer.current)
    noticeTimer.current = window.setTimeout(() => setNotice(null), 3200)
  }

  // Preload sprite sheets for Hero selector & 4 squad avatars
  const spriteIds = useMemo(() => {
    const ids = new Set<string>()
    for (const h of HEROES_BY_FACTION[heroFaction]) ids.add(h.spriteId)
    ids.add(CHASSIS_BY_ID[staged.chassis].spriteId)
    for (const s of state.seats) {
      const ch = CHASSIS_BY_ID[s.chassis]
      if (ch) ids.add(ch.spriteId)
    }
    if (squad) {
      for (const m of squad.members) {
        const ch = CHASSIS_BY_ID[m.chassis]
        if (ch) ids.add(ch.spriteId)
      }
    }
    return Array.from(ids)
  }, [heroFaction, staged.chassis, state.seats, squad])

  const spriteRefs = useMemo(() => {
    const refs: Array<{ leafId: string; path: string }> = []
    for (const id of spriteIds) {
      const entry = catalog.unitsById.get(id)
      if (entry) refs.push({ leafId: LEAF_2D, path: entry.sheet })
    }
    return refs
  }, [spriteIds, catalog])
  const sprites = useSpriteBatch(spriteRefs)
  const spriteFor = (unitId: string) => {
    const entry = catalog.unitsById.get(unitId)
    return { entry, img: entry ? sprites.get(entry.sheet) : undefined }
  }

  const stagedCode =
    squad?.mode === 'live-room' && squad.bridgeCode
      ? squad.bridgeCode
      : changes.includes('sector') || changes.includes('biome')
        ? formatSquadCode(staged.seed, staged.theme, friendlyFire)
        : activeSquadCode

  const handleEquipSlot = (slotIdx: number, sid: StratagemId) => {
    if (!career.unlockedSkycalls.includes(sid)) return
    const next = [...effectiveDeck]
    const existing = next.indexOf(sid)
    if (existing >= 0 && existing !== slotIdx) {
      const prev = next[slotIdx]!
      next[slotIdx] = sid
      next[existing] = prev
    } else {
      next[slotIdx] = sid
    }
    playUiClickSfx()
    setStaged({ deck: next })
  }

  const handleUnlock = async (sid: StratagemId) => {
    if (busyUnlockId) return
    setBusyUnlockId(sid)
    try {
      const ok = await onUnlockSkycall(sid)
      if (ok) {
        flash(`Unlocked ${STRATAGEM_BY_ID[sid].name}`, 'good')
      } else {
        flash('Need more Bounty Marks', 'warn')
      }
    } finally {
      setBusyUnlockId(null)
    }
  }

  const handleUpgrade = async (id: CruiserModuleId) => {
    if (busyUpgradeId) return
    setBusyUpgradeId(id)
    try {
      const ok = await onUpgradeCruiserModule(id)
      if (ok) {
        const mod = CRUISER_MODULES.find((m) => m.id === id)
        flash(`${mod?.name ?? 'Module'} upgraded!`, 'good')
      } else {
        flash('Need more Rift Shards', 'warn')
      }
    } finally {
      setBusyUpgradeId(null)
    }
  }

  const handleShare = async () => {
    const res = await onShareSquad({ seed: staged.seed, theme: staged.theme })
    flash(
      res.method === 'sdk'
        ? `Invite sent (${res.code})`
        : res.method === 'clipboard'
          ? `Link copied (${res.code})`
          : `Squad Code: ${res.code}`,
      'good',
    )
  }

  const handleJoinSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    const parsed = await onJoinSquadCode(joinInput)
    if (!parsed) {
      setJoinError('Invalid Squad Code')
      return
    }
    setJoinError(null)
    setJoinInput('')
    setStaged({ seed: parsed.seed, theme: parsed.theme })
    flash(`Joined Squad · Sector #${parsed.seed}`, 'good')
  }

  // Compact 4-avatar seats for the 48px squad strip
  const squadSeats = useMemo(() => {
    if (squad && squad.mode === 'live-room' && squad.members.length > 0) {
      return [0, 1, 2, 3].map((i) => {
        const m = squad.members[i]
        return {
          key: m ? `${m.seatIndex}-${m.profileId ?? m.displayName}` : `bot-${i}`,
          chassis: (m?.chassis ?? state.seats[i]?.chassis ?? 'marshal') as HeroChassisId,
          human: Boolean(m),
          ready: m ? m.ready || m.isHost : true,
          label: m ? m.displayName : 'AI',
        }
      })
    }
    return [0, 1, 2, 3].map((i) => {
      const ch = i === 0 ? staged.chassis : (state.seats[i]?.chassis ?? 'marshal')
      return {
        key: `seat-${i}`,
        chassis: ch,
        human: i === 0,
        ready: true,
        label: i === 0 ? 'You' : 'AI',
      }
    })
  }, [squad, staged.chassis, state.seats])

  const opId = getPrimaryOperationId(staged.seed, 0)
  const opInfo = PRIMARY_OPERATION_INFO[opId]
  const frontInfo = ENEMY_FRONT_BY_THEME[staged.theme]
  const bossNames = frontInfo.bosses.map((id) => COLOSSAL_BOSS_META[id].name).join(' · ')
  const heroBars = computeHeroStatBars(staged.chassis, staged.passive, career.cruiserModules).filter((b) => b.key !== 'armor')
  const cheapestLocked = cheapestLockedSkycall(career.unlockedSkycalls)
  const careerSum = summarizeCareer(career)

  const isCampaignUnlocked = (id: CampaignActiveMissionId): boolean =>
    id === 1 || career.campaignCleared >= id - 1 || career.missionsCompleted > 0 || state.campaignMission === id

  const effectiveSelectedCampaign: CampaignActiveMissionId = isCampaignUnlocked(selectedCampaignId)
    ? selectedCampaignId
    : getNextCampaignMission(career.campaignCleared)

  const resumingCurrentCampaign =
    !isLiveCoop &&
    missionSubMode === 'campaign' &&
    mode === 'mid' &&
    state.campaignMission > 0 &&
    effectiveSelectedCampaign === state.campaignMission &&
    changes.length === 0

  const launchPrimaryAction = () => {
    if (missionSubMode === 'campaign' && !isLiveCoop && onLaunchCampaignMission) {
      onLaunchCampaignMission(effectiveSelectedCampaign)
      return
    }
    onDeploy(staged)
  }

  const selfMember = squad?.members.find((m) => m.isSelf)
  const primaryCtaLabel = (() => {
    if (isLiveCoop) {
      if (isCoopGuest) return selfMember?.ready ? 'Waiting for Host…' : 'Ready Up on Squad Tab'
      if (!squad?.allHumansReady) return 'Waiting for Squad Ready…'
      return `Launch Co-Op · Sector #${staged.seed}`
    }
    if (resumingCurrentCampaign) {
      const def = CAMPAIGN_MISSION_LIST.find((m) => m.id === effectiveSelectedCampaign)
      return def ? `Resume ${def.code}: ${def.title}` : 'Resume Mission'
    }
    if (missionSubMode === 'campaign') {
      const def = CAMPAIGN_MISSION_LIST.find((m) => m.id === effectiveSelectedCampaign)
      return def ? `Launch ${def.code}: ${def.title}` : 'Launch Campaign'
    }
    if (mode === 'mid' && changes.length > 0) return 'Apply & Redeploy'
    if (mode === 'mid') return 'Resume Drop'
    return `Launch Sector #${staged.seed}`
  })()

  return (
    <div className="br-backdrop" role="dialog" aria-modal="true" aria-label="Orbital Bridge">
      <div className="br-shell br-calm">
        {/* Compact Header */}
        <header className="br-head">
          <div className="br-brand">
            <BrandMark size={20} />
            <span className="br-title">ORBITAL BRIDGE</span>
          </div>
          <div className="br-wallet">
            <span className="br-coin mk tnum" title="Bounty Marks">
              <HudIcon name="star" size={11} />
              {career.marks} MK
            </span>
            <span className="br-coin sh tnum" title="Rift Shards">
              <HudIcon name="crystal" size={11} />
              {career.shards} SH
            </span>
            <button type="button" className="br-close" onClick={onClose} aria-label="Close Orbital Bridge">
              <HudIcon name="close" size={15} />
            </button>
          </div>
        </header>

        {/* Collapsed 48px Squad Avatar Row (tap to open Squad tab) */}
        <button
          type="button"
          className="br-squad-mini"
          onClick={() => onTabChange('squad')}
          aria-label="Open Squad & Invite"
        >
          <div className="br-squad-avatars">
            {squadSeats.map((s) => {
              const ch = CHASSIS_BY_ID[s.chassis]
              const sp = spriteFor(ch.spriteId)
              return (
                <span key={s.key} className={`br-mini-pip ${s.human ? 'human' : 'bot'}`} title={s.label}>
                  <HeroSpriteThumb img={sp.img} entry={sp.entry} size={24} />
                  <span className={`br-mini-dot ${s.ready ? 'ready' : ''}`} />
                </span>
              )
            })}
          </div>
          <span className="br-squad-mini-meta">
            <span className="br-squad-mini-count tnum">
              {isLiveCoop ? `${squad!.humanCount}/4 LIVE` : 'SOLO + AI'}
            </span>
            <span className="br-squad-mini-cta">Invite ▸</span>
          </span>
        </button>

        {/* 4 Quiet Primary Tabs */}
        <nav className="br-tabs br-tabs-4" role="tablist" aria-label="Bridge sections">
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={tab === t.id}
              className={`br-tab ${tab === t.id ? 'active' : ''}`}
              onClick={() => {
                playUiClickSfx()
                onTabChange(t.id)
              }}
            >
              <HudIcon name={t.icon} size={13} />
              <span>{t.label}</span>
              {t.id === 'upgrades' && affordable.length > 0 && <span className="br-tab-dot" aria-hidden="true" />}
            </button>
          ))}
        </nav>

        {notice && (
          <div className={`br-notice tone-${notice.tone}`} role="status">
            {notice.text}
          </div>
        )}

        <div className="br-body" ref={contentRef}>
          {/* ==================== TAB 1: MISSIONS ==================== */}
          {tab === 'mission' && (
            <div className="br-missions-pane">
              <div className="br-seg" role="tablist" aria-label="Mission mode">
                <button
                  type="button"
                  role="tab"
                  aria-selected={missionSubMode === 'campaign'}
                  disabled={isLiveCoop}
                  className={`br-seg-btn ${missionSubMode === 'campaign' ? 'active' : ''}`}
                  onClick={() => setMissionSubMode('campaign')}
                >
                  Campaign ({Math.min(5, career.campaignCleared)}/5)
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={missionSubMode === 'freedrop'}
                  className={`br-seg-btn ${missionSubMode === 'freedrop' ? 'active' : ''}`}
                  onClick={() => setMissionSubMode('freedrop')}
                >
                  Free Drop
                </button>
              </div>

              {isLiveCoop && (
                <div className="br-info-pill">
                  <HudIcon name="squad" size={12} />
                  <span>Co-op plays Free Drop sectors together.</span>
                </div>
              )}

              {missionSubMode === 'campaign' && !isLiveCoop ? (
                <div className="br-campaign-wrap">
                  <div className="br-campaign-head">
                    <div>
                      <div className="br-kicker">SINGLEPLAYER CAMPAIGN</div>
                      <h3 className="br-h3">Operation Firstfall</h3>
                    </div>
                  </div>

                  <div className="br-campaign-list">
                    {CAMPAIGN_MISSION_LIST.map((m) => {
                      const cleared = career.campaignCleared >= m.id
                      const unlocked = isCampaignUnlocked(m.id)
                      const selected = effectiveSelectedCampaign === m.id
                      return (
                        <button
                          key={m.id}
                          type="button"
                          disabled={!unlocked}
                          className={`br-camp-node ${selected ? 'selected' : ''} ${cleared ? 'cleared' : ''} ${!unlocked ? 'locked' : ''}`}
                          onClick={() => setSelectedCampaignId(m.id)}
                        >
                          <span className="br-camp-badge tnum">
                            {cleared ? '✓' : unlocked ? m.id : <HudIcon name="lock" size={11} />}
                          </span>
                          <span className="br-camp-main">
                            <span className="br-camp-top">
                              <span className="br-camp-code">{m.code}</span>
                              <span className="br-camp-title">{m.title}</span>
                              <span className="br-camp-dur tnum">{m.targetDurationLabel}</span>
                            </span>
                            <span className="br-camp-sub">{m.subtitle}</span>
                            <span className="br-camp-foot">
                              <span className="br-camp-teach">{m.teachesTag}</span>
                              {!cleared && (
                                <span className="br-camp-rew tnum">
                                  +{m.firstClearMarks} MK{m.firstClearShards > 0 ? ` · +${m.firstClearShards} SH` : ''}
                                </span>
                              )}
                            </span>
                          </span>
                        </button>
                      )
                    })}
                  </div>
                </div>
              ) : (
                <div className="br-freedrop-wrap">
                  <div className="br-op-card">
                    <div className="br-op-top">
                      <span className="br-op-biome">
                        <BiomeIcon theme={staged.theme} size={13} />
                        {BIOME_LABEL[staged.theme]} · Sector #{staged.seed}
                      </span>
                      <button
                        type="button"
                        className="br-btn small"
                        disabled={isCoopGuest || (isLiveCoop && !squad?.allHumansReady)}
                        onClick={() => setStaged({ seed: clampSeed(staged.seed + 1) })}
                      >
                        Next Sector
                      </button>
                    </div>
                    <h3 className="br-h3">{opInfo.name.replace(/^OP:\s*/i, '')}</h3>
                    <p className="br-op-brief">{opInfo.brief}</p>
                    <div className="br-op-boss-line">
                      <HudIcon name="skull" size={11} />
                      <span>Colossal threat: {bossNames}</span>
                    </div>
                  </div>

                  {/* Collapsed Custom Drop Drawer (Biome · Seed · Friendly Fire) */}
                  <div className="br-custom-drawer">
                    <button
                      type="button"
                      className="br-drawer-toggle"
                      onClick={() => setCustomDropOpen((o) => !o)}
                      aria-expanded={customDropOpen}
                    >
                      <span>Custom Drop</span>
                      <span className="br-drawer-meta">
                        {BIOME_LABEL[staged.theme]} · #{staged.seed} · FF {friendlyFire ? 'On' : 'Off'} {customDropOpen ? '▴' : '▾'}
                      </span>
                    </button>

                    {customDropOpen && (
                      <div className="br-drawer-body">
                        <div className="br-biome-row">
                          {BIOMES.map((b) => (
                            <button
                              key={b.id}
                              type="button"
                              disabled={isCoopGuest || (isLiveCoop && !squad?.allHumansReady)}
                              className={`br-biome-pill ${staged.theme === b.id ? 'active' : ''}`}
                              onClick={() => setStaged({ theme: b.id })}
                            >
                              <BiomeIcon theme={b.id} size={13} />
                              <span>{b.label}</span>
                            </button>
                          ))}
                        </div>
                        <div className="br-seed-row">
                          <label className="br-seed-label" htmlFor="br-seed-input">
                            Sector Seed
                          </label>
                          <input
                            id="br-seed-input"
                            type="number"
                            min={1}
                            max={999999}
                            disabled={isCoopGuest || (isLiveCoop && !squad?.allHumansReady)}
                            className="br-input tnum"
                            value={staged.seed}
                            onChange={(e) => {
                              const n = Number(e.target.value)
                              if (Number.isFinite(n) && n >= 1) setStaged({ seed: clampSeed(n) })
                            }}
                          />
                          <button
                            type="button"
                            className="br-btn small"
                            disabled={isCoopGuest || (isLiveCoop && !squad?.allHumansReady)}
                            onClick={() => setStaged({ seed: clampSeed(((staged.seed * 1103515245 + 12345) >>> 16) % 9999 + 1) })}
                          >
                            Random
                          </button>
                        </div>
                        <div className="br-ff-row">
                          <span>Live Ordnance Friendly Fire</span>
                          <button
                            type="button"
                            disabled={isCoopGuest || (isLiveCoop && !squad?.allHumansReady)}
                            className={`br-btn small ${friendlyFire ? 'danger' : ''}`}
                            onClick={onToggleFriendlyFire}
                          >
                            {friendlyFire ? 'On' : 'Off'}
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* ==================== TAB 2: LOADOUT (Hero + 4-Slot Deck) ==================== */}
          {tab === 'loadout' && (
            <div className="br-loadout-pane">
              <section className="br-section">
                <div className="br-section-head">
                  <span className="br-section-title">Commander</span>
                  <div className="br-faction-pills">
                    {HERO_FACTIONS.map((f) => (
                      <button
                        key={f.id}
                        type="button"
                        className={`br-faction-pill ${heroFaction === f.id ? 'active' : ''}`}
                        onClick={() => setHeroFaction(f.id)}
                      >
                        <FactionIcon id={f.id} size={11} />
                        <span>{f.label}</span>
                      </button>
                    ))}
                  </div>
                </div>

                <div className="br-hero-grid-calm">
                  {HEROES_BY_FACTION[heroFaction].map((h) => {
                    const sp = spriteFor(h.spriteId)
                    const active = staged.chassis === h.id
                    return (
                      <button
                        key={h.id}
                        type="button"
                        className={`br-hero-tile ${active ? 'active' : ''}`}
                        onClick={() => {
                          playUiClickSfx()
                          setStaged({ chassis: h.id })
                        }}
                      >
                        <HeroSpriteThumb img={sp.img} entry={sp.entry} size={36} />
                        <span className="br-hero-tile-name">{h.shortName}</span>
                      </button>
                    )
                  })}
                </div>

                <div className="br-hero-summary">
                  <div className="br-hero-summary-top">
                    <b>{CHASSIS_BY_ID[staged.chassis].name}</b>
                    <span className="br-hero-role">{CHASSIS_BY_ID[staged.chassis].roleTag}</span>
                  </div>
                  <div className="br-stat-bars">
                    {heroBars.map((b) => (
                      <div key={b.key} className="br-stat-row">
                        <span className="br-stat-k">{b.label}</span>
                        <span className="br-stat-track">
                          <span className="br-stat-fill" style={{ width: `${b.pct}%` }} />
                          {b.bonusPct > 0 && (
                            <span className="br-stat-bonus" style={{ left: `${b.pct}%`, width: `${b.bonusPct}%` }} />
                          )}
                        </span>
                        <span className="br-stat-v tnum">{b.value}</span>
                      </div>
                    ))}
                  </div>
                  <div className="br-passive-row">
                    {PASSIVE_MODS.map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        className={`br-passive-chip ${staged.passive === p.id ? 'active' : ''}`}
                        onClick={() => setStaged({ passive: p.id })}
                        title={p.summary}
                      >
                        <PassiveIcon id={p.id} size={11} />
                        <span>{p.name}</span>
                      </button>
                    ))}
                  </div>
                  <p className="br-passive-desc">{PASSIVE_BY_ID[staged.passive].summary}</p>
                </div>
              </section>

              <section className="br-section">
                <div className="br-section-head">
                  <span className="br-section-title">Skycall Deck</span>
                  <span className="br-section-hint">Select slot, then pick a Skycall</span>
                </div>
                <div className="br-deck-slots">
                  {effectiveDeck.map((sid, idx) => {
                    const def = STRATAGEM_BY_ID[sid]
                    return (
                      <button
                        key={`${idx}-${sid}`}
                        type="button"
                        className={`br-deck-slot ${activeSlot === idx ? 'active' : ''}`}
                        style={{ '--card-accent': def.accentColor } as React.CSSProperties}
                        onClick={() => setActiveSlot(idx)}
                      >
                        <span className="br-slot-key tnum">{SLOT_KEYS[idx]}</span>
                        <StratagemIcon id={sid} size={20} />
                        <span className="br-slot-name">{def.shortName}</span>
                      </button>
                    )
                  })}
                </div>
                <div className="br-deck-picker">
                  {LOADOUT_SKYCALL_IDS.filter((sid) => career.unlockedSkycalls.includes(sid)).map((sid) => {
                    const def = STRATAGEM_BY_ID[sid]
                    const equippedAt = effectiveDeck.indexOf(sid)
                    return (
                      <button
                        key={sid}
                        type="button"
                        className={`br-pick-chip ${equippedAt >= 0 ? 'equipped' : ''}`}
                        style={{ '--card-accent': def.accentColor } as React.CSSProperties}
                        onClick={() => handleEquipSlot(activeSlot, sid)}
                      >
                        <StratagemIcon id={sid} size={15} />
                        <span>{def.shortName}</span>
                        {equippedAt >= 0 && <span className="br-pick-slot tnum">{SLOT_KEYS[equippedAt]}</span>}
                      </button>
                    )
                  })}
                </div>
              </section>
            </div>
          )}

          {/* ==================== TAB 3: UPGRADES (Armory + Cruiser) ==================== */}
          {tab === 'upgrades' && (
            <div className="br-upgrades-pane">
              <section className="br-section">
                <div className="br-section-head">
                  <span className="br-section-title">Skycall Armory</span>
                  <span className="br-section-hint tnum">
                    {careerSum.unlockedSkycalls}/{careerSum.totalSkycalls} Unlocked
                  </span>
                </div>
                <div className="br-armory-list">
                  {LOADOUT_SKYCALL_IDS.map((sid) => {
                    const def = STRATAGEM_BY_ID[sid]
                    const unlocked = career.unlockedSkycalls.includes(sid)
                    const cost = SKYCALL_UNLOCK_COST[sid] ?? 0
                    const cdSec = Math.round((def.strikeWing ? def.strikeWing.betweenUseTicks : def.cooldownTicks) / SIM_TICK_RATE)
                    const isSpot = sid === (spotlightSkycall ?? cheapestLocked)
                    return (
                      <div
                        key={sid}
                        className={`br-armory-row ${unlocked ? 'unlocked' : 'locked'} ${isSpot ? 'spotlight' : ''}`}
                        style={{ '--card-accent': def.accentColor } as React.CSSProperties}
                      >
                        <span className="br-armory-icon">
                          <StratagemIcon id={sid} size={22} />
                        </span>
                        <span className="br-armory-info">
                          <span className="br-armory-name">{def.name}</span>
                          <span className="br-armory-sum">{def.summary}</span>
                          <span className="br-armory-chips">
                            <span className="br-chip tnum">{cdSec}s CD</span>
                            <span className={`br-chip ${def.friendlyFire === 'lethal' ? 'danger' : 'safe'}`}>
                              {def.friendlyFire === 'lethal' ? 'Hits allies' : 'Ally-safe'}
                            </span>
                          </span>
                        </span>
                        <span className="br-armory-cta">
                          {unlocked ? (
                            <span className="br-owned-tag">Owned</span>
                          ) : (
                            <button
                              type="button"
                              className="br-btn buy small"
                              disabled={career.marks < cost || busyUnlockId === sid}
                              onClick={() => void handleUnlock(sid)}
                            >
                              {cost} MK
                            </button>
                          )}
                        </span>
                      </div>
                    )
                  })}
                </div>
              </section>

              <section className="br-section">
                <div className="br-section-head">
                  <span className="br-section-title">Cruiser Modules</span>
                  <span className="br-section-hint tnum">
                    Tier {careerSum.cruiserTier}/{careerSum.cruiserTierMax}
                  </span>
                </div>
                <div className="br-cruiser-list">
                  {CRUISER_MODULES.map((mod) => {
                    const tier = career.cruiserModules[mod.id] ?? 0
                    const maxed = tier >= mod.maxTier
                    const cost = mod.costs[tier] ?? 999
                    return (
                      <div key={mod.id} className="br-cruiser-row">
                        <div className="br-cruiser-info">
                          <div className="br-cruiser-top">
                            <span className="br-armory-name">{mod.name}</span>
                            <span className="br-chip tnum">{MODULE_TIER_LABEL[tier] ?? `MK ${tier}`}</span>
                          </div>
                          <span className="br-armory-sum">
                            {tier < mod.tierLabels.length ? mod.tierLabels[tier] : mod.summary}
                          </span>
                        </div>
                        <span className="br-armory-cta">
                          {maxed ? (
                            <span className="br-owned-tag">Max</span>
                          ) : (
                            <button
                              type="button"
                              className="br-btn buy small"
                              disabled={career.shards < cost || busyUpgradeId === mod.id}
                              onClick={() => void handleUpgrade(mod.id)}
                            >
                              {cost} SH
                            </button>
                          )}
                        </span>
                      </div>
                    )
                  })}
                </div>
              </section>
            </div>
          )}

          {/* ==================== TAB 4: SQUAD & SETTINGS ==================== */}
          {tab === 'squad' && (
            <div className="br-squad-pane">
              <section className="br-section">
                <div className="br-section-head">
                  <span className="br-section-title">Co-Op Squad</span>
                  <span className="br-section-hint tnum">Code: {stagedCode}</span>
                </div>
                <div className="br-squad-actions-row">
                  <button type="button" className="br-btn accent big" onClick={() => void handleShare()}>
                    <HudIcon name="share" size={12} />
                    Invite / Copy Link
                  </button>
                  {isLiveCoop && onToggleSquadReady && (
                    <button type="button" className="br-btn big" onClick={onToggleSquadReady}>
                      {selfMember?.ready ? 'Ready ✓' : 'Ready Up'}
                    </button>
                  )}
                </div>
                <form className="br-join-row inline" onSubmit={(e) => void handleJoinSubmit(e)}>
                  <input
                    type="text"
                    className="br-input tnum"
                    placeholder="Enter Friend's Squad Code"
                    value={joinInput}
                    onChange={(e) => setJoinInput(e.target.value.toUpperCase())}
                    aria-label="Join Squad Code"
                  />
                  <button type="submit" className="br-btn">
                    Join
                  </button>
                </form>
                {joinError && <span className="br-join-error">{joinError}</span>}
              </section>

              <section className="br-section">
                <div className="br-section-head">
                  <span className="br-section-title">Career Record</span>
                </div>
                <div className="br-record-grid">
                  <div className="br-record">
                    <span className="br-record-v tnum">{careerSum.missionsCleared}</span>
                    <span className="br-record-k">Victories</span>
                  </div>
                  <div className="br-record">
                    <span className="br-record-v tnum">{careerSum.totalPurged}</span>
                    <span className="br-record-k">Purged</span>
                  </div>
                  <div className="br-record">
                    <span className="br-record-v tnum">
                      {careerSum.bestSectorSec !== null ? formatSec(careerSum.bestSectorSec) : '—'}
                    </span>
                    <span className="br-record-k">Best Time</span>
                  </div>
                </div>
              </section>

              <section className="br-section">
                <div className="br-section-head">
                  <span className="br-section-title">Campaign &amp; Account</span>
                </div>
                <div className="br-account">
                  <button
                    type="button"
                    className="br-btn big"
                    onClick={() => {
                      if (onLaunchCampaignMission && !isLiveCoop) {
                        onLaunchCampaignMission(1)
                      } else {
                        onReplayTutorial()
                      }
                    }}
                  >
                    <HudIcon name="guide" size={12} />
                    Replay Operation Firstfall (OP-01)
                  </button>
                  {!confirmReset ? (
                    <button type="button" className="br-btn danger big" onClick={() => setConfirmReset(true)}>
                      <HudIcon name="hazard" size={12} />
                      Reset Progress
                    </button>
                  ) : (
                    <div className="br-reset-confirm" role="alertdialog" aria-label="Confirm account reset">
                      <p>Reset all Marks, Shards, unlocks, Cruiser tiers, and Campaign progress?</p>
                      <div className="br-reset-row">
                        <button
                          type="button"
                          className="br-btn danger-solid big"
                          onClick={() => {
                            setConfirmReset(false)
                            onResetAccount()
                          }}
                        >
                          Confirm Reset
                        </button>
                        <button type="button" className="br-btn big" onClick={() => setConfirmReset(false)}>
                          Cancel
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </section>
            </div>
          )}
        </div>

        {/* Clean Sticky Launch Footer */}
        <footer className="br-footer">
          <button
            type="button"
            className="br-launch-btn"
            disabled={
              isCoopGuest ||
              (isLiveCoop && !squad?.allHumansReady) ||
              (!isLiveCoop && missionSubMode === 'campaign' && !isCampaignUnlocked(effectiveSelectedCampaign))
            }
            onClick={() => {
              if (resumingCurrentCampaign || (!isLiveCoop && missionSubMode === 'freedrop' && mode === 'mid' && changes.length === 0)) {
                onClose()
              } else {
                launchPrimaryAction()
              }
            }}
          >
            <HudIcon name="drop" size={14} />
            {primaryCtaLabel}
          </button>
        </footer>
      </div>
    </div>
  )
}
