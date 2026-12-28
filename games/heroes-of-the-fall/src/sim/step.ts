/**
 * Pure Immutable Fixed-Point Deterministic Simulation Step for Heroes of the Fall.
 *
 * SyncPlay Invariants:
 * - Zero Math.sin / Math.cos / Math.sqrt / Math.random in simulation code.
 * - All world coordinates stored as integer 1/256 sub-pixels (FX = 256).
 * - Never mutates input state; returns a fresh immutable HeroesFallState with an
 *   incremental 32-bit runningChecksum for O(1) recorded SyncPlay checksums.
 */

import type { PlanetThemeId } from '../catalog'
import { computeCoopFog, FOG_UNEXPLORED, FOG_VISIBLE, type VisionEmitter } from './fogOfWar'
import { isPrimaryReadyForExtraction } from './quests'
import { getCampaignMission, type CampaignMissionId } from './campaign'
import { POI_NAMES } from '../ui/poiNames'
import {
  isSectorWalkable,
  MAP_TILES_H,
  MAP_TILES_W,
  TILE_PX,
  WORLD_H,
  WORLD_W,
  type GeneratedSector,
} from './sectorGen'
import {
  armorDamagePercent,
  CHASSIS_BY_ID,
  clampStratagemTarget,
  EAGLE_REARM_TICKS,
  getEffectiveThrowRangePx,
  HARVESTER_REBUILD_COST,
  HERO_FACTIONS,
  HEROES_BY_FACTION,
  isqrtInt,
  MISSION_RESOURCE_QUOTA,
  PASSIVE_BY_ID,
  PASSIVE_MODS,
  SIM_TICK_RATE,
  stepUpArmorPen,
  STRATAGEM_BY_ID,
  UPGRADE_BY_ID,
  type ArmorTier,
  type CruiserModuleId,
  type FieldUpgradeId,
  type HeroChassisId,
  type PassiveModId,
  type StratagemId,
} from './stratagems'

export const FX = 256
const MAX_UNITS = 150
const MAX_DECALS = 96

export type MatchPhase = 'active' | 'extracting' | 'victory' | 'defeat'

export type TerminalMiniGameKind = 'arrow-code' | 'wire-patch' | 'radar-align' | 'signal-diff' | 'freq-lock'

export type RedeemActionId =
  | ''
  | 'activate-seaf'
  | 'activate-watchtower'
  | 'refinery-overclock'
  | 'arm-hellbomb'
  | 'activate-extraction'
  | 'activate-medpad'
  | 'rebuild-harvester'
  | 'upgrade-harvester'
  | 'upgrade-rearm'
  | 'upgrade-overdrive'

export interface HeroesFallInput {
  /** Tap/Right-click-to-march Hero Commander destination in world px (-1 = no new order) */
  readonly moveX: number
  readonly moveY: number
  /** Direct casual-MOBA continuous movement vector in [-127..127] (WASD / mobile floating thumbstick; integer fixed-point!) */
  readonly moveDirX?: number
  readonly moveDirY?: number
  /** Loadout Stratagem slot played this frame (0 = none, 1..4 = loadout, 5 = legacy SEAF alias) */
  readonly playCardSlot: 0 | 1 | 2 | 3 | 4 | 5
  /** Targeted Special Stratagem played this frame (mission-granted or location-specific, e.g. seaf-barrage, hellbomb-nuke) */
  readonly playSpecialId?: StratagemId | ''
  readonly targetX: number
  readonly targetY: number
  /** Trigger manual Strike Wing (Eagle) Rearm early during a lull */
  readonly rearmWing?: boolean
  /** Contextual map-site redemption or Field Refinery upgrade */
  readonly redeemAction?: RedeemActionId
  /** Toggle Helldivers-2 friendly fire chaos mid-match (deterministic SyncPlay input) */
  readonly toggleFriendlyFire?: boolean
  /** Exit the safe Drill Drop FTUE and unleash live combat, bots & patrols */
  readonly endTutorialMode?: boolean
}

export const EMPTY_INPUT: HeroesFallInput = {
  moveX: -1,
  moveY: -1,
  moveDirX: 0,
  moveDirY: 0,
  playCardSlot: 0,
  playSpecialId: '',
  targetX: 0,
  targetY: 0,
  rearmWing: false,
  redeemAction: '',
  toggleFriendlyFire: false,
  endTutorialMode: false,
}

export interface SeatState {
  readonly seatIndex: number
  readonly isBot: boolean
  readonly chassis: HeroChassisId
  /** Universal passive slot equippable on ANY Hero (suppressed while a Rig-Slot Stratagem is deployed) */
  readonly passive: PassiveModId
  readonly heroUnitId: number
  readonly respawnTicks: number
  /** Fixed 4-slot Helldivers Stratagem loadout (+ optional 5th SEAF map-bonus slot when unlocked) */
  readonly loadout: readonly StratagemId[]
  /** Per-stratagem cooldown or Eagle between-use recharge ticks */
  readonly cardCooldowns: Readonly<Record<string, number>>
  /** Remaining limited mission uses for capped stratagems (e.g. Railcannon 3, Siege Tank 2, SEAF 5) */
  readonly usesLeft: Readonly<Record<string, number>>
  /** Remaining Strike Wing (Eagle) sorties before Rearm */
  readonly wingCharges: Readonly<Record<string, number>>
  /** >0 while Eagle Strike Wing is flying back to reload all sorties */
  readonly wingRearmTicks: number
  readonly wingRearmTotal: number
  readonly kills: number
  readonly stratagemsDropped: number
  readonly friendlyFireHits: number
  readonly rallyX: number
  readonly rallyY: number
  /** Orbital Cruiser Module integer bonuses (applied deterministically in sim). */
  readonly cruiserCooldownPct?: number
  readonly cruiserThrowBonusPx?: number
  readonly cruiserBonusHp?: number
}

export type ColossalBossId = 'E09' | 'E10' | 'K25' | 'K26' | 'S25' | 'S26' | 'V25' | 'V26'
export type BaseEnemyKind = 'E01' | 'E02' | 'E03' | 'E04' | 'E05' | 'E06' | 'E07' | 'E08'
export type EldritchUnitKind = BaseEnemyKind | ColossalBossId

export type EnemyFrontId = 'eldritch' | 'kraxen' | 'solaris' | 'vanguard'

export interface EnemyFrontDef {
  readonly id: EnemyFrontId
  readonly label: string
  readonly shortLabel: string
  readonly accent: string
  readonly reanimates: boolean
  readonly troopSpriteMap: Readonly<Record<BaseEnemyKind, string>>
  readonly bosses: readonly [ColossalBossId, ColossalBossId]
}

export const ENEMY_FRONT_BY_THEME: Readonly<Record<PlanetThemeId, EnemyFrontDef>> = {
  temperate: {
    id: 'eldritch',
    label: 'Hollow Choir',
    shortLabel: 'Hollow',
    accent: '#c87dff',
    reanimates: true,
    troopSpriteMap: { E01: 'E01', E02: 'E02', E03: 'E03', E04: 'E04', E05: 'E05', E06: 'E06', E07: 'E07', E08: 'E08' },
    bosses: ['E09', 'E10'],
  },
  volcanic: {
    id: 'kraxen',
    label: 'Kraxen Brood',
    shortLabel: 'Kraxen',
    accent: '#ff66c4',
    reanimates: false,
    troopSpriteMap: { E01: 'K04', E02: 'K05', E03: 'K07', E04: 'K08', E05: 'K19', E06: 'K11', E07: 'K17', E08: 'K16' },
    bosses: ['K25', 'K26'],
  },
  desert: {
    id: 'solaris',
    label: 'Solaris Conclave',
    shortLabel: 'Solaris',
    accent: '#ffd24c',
    reanimates: false,
    troopSpriteMap: { E01: 'S04', E02: 'S05', E03: 'S07', E04: 'S08', E05: 'S19', E06: 'S10', E07: 'S17', E08: 'S16' },
    bosses: ['S25', 'S26'],
  },
  tundra: {
    id: 'vanguard',
    label: 'Rogue Vanguard',
    shortLabel: 'Rogue Vang.',
    accent: '#4db8ff',
    reanimates: false,
    troopSpriteMap: { E01: 'V04', E02: 'V05', E03: 'V07', E04: 'V08', E05: 'V19', E06: 'V11', E07: 'V17', E08: 'V16' },
    bosses: ['V25', 'V26'],
  },
}

export function isColossalBossKind(kind: UnitKind): kind is ColossalBossId {
  return (
    kind === 'E09' ||
    kind === 'E10' ||
    kind === 'K25' ||
    kind === 'K26' ||
    kind === 'S25' ||
    kind === 'S26' ||
    kind === 'V25' ||
    kind === 'V26'
  )
}

export type UnitKind =
  | 'hero'
  | 'harvester'
  | 'trooper'
  | 'tank'
  | 'turret'
  | 'tesla'
  | EldritchUnitKind

export interface SimUnit {
  readonly id: number
  readonly team: 'ally' | 'eldritch'
  readonly seatIndex: number // 0..3 for ally, -1 for eldritch
  readonly kind: UnitKind
  readonly spriteId: string
  readonly twoLayer: boolean
  readonly isAir: boolean
  /** Colossal pass-under Boss Walker (steps over cliffs/rivers, lets infantry weave underneath!) */
  readonly isColossal?: boolean
  readonly armor: ArmorTier
  readonly xFx: number
  readonly yFx: number
  readonly hp: number
  readonly maxHp: number
  readonly hullDir: number // 0..7
  readonly turretDir: number // 0..7
  readonly atkCd: number
  readonly atkAnim: number
  readonly hitFlash: number
  readonly lastDamagedFrame: number
  readonly empStunTicks: number
  readonly markedTicks: number
  readonly lifespanTicks: number // -1 = permanent
  readonly orderXFx: number
  readonly orderYFx: number
  /** Harvester fields (undefined for combat units) */
  readonly homeNodeIndex?: number
  readonly carryResources?: number
  readonly miningTicks?: number
  /** Helldivers-2 Wandering Patrol & Interruptible Rift Breach Call-In fields */
  readonly patrolRouteIdx?: number
  readonly patrolWpIdx?: number
  readonly patrolAlerted?: boolean
  /** >0 while an Eldritch unit is channeling a 3.0s sky-flare Rift Breach call-in (kill or EMP to interrupt!) */
  readonly breachCastTicks?: number
  /** Colossal Boss Walker special ability cooldown, telegraphed windup ticks & subsystem states */
  readonly bossAbilityCd?: number
  readonly bossWindupTicks?: number
  readonly bossArmorBroken?: boolean
  /** S25 Zenith Tripod regenerating Aegis Prism Shield (shattered instantly by EMP!) */
  readonly bossShieldHp?: number
  readonly bossMaxShieldHp?: number
  readonly bossShieldRegenDelay?: number
  /** K26 Brood-Mother Impaler rooted subterranean spike stance (exposes soft throat!) */
  readonly bossAnchoredTicks?: number
  /** V26 Colossus Siege-Mech post-salvo overheat vent window (takes bonus critical damage!) */
  readonly bossOverheatTicks?: number
  /** V25 Aegis AT-Strider open belly drop-bay window (exposes light underbelly reactor!) */
  readonly bossBayOpenTicks?: number
}

export interface ActiveBreach {
  readonly id: number
  readonly x: number
  readonly y: number
  readonly wavesRemaining: number
  readonly totalWaves: number
  readonly nextWaveTicks: number
}

export interface SimStructure {
  readonly id: number
  readonly kind: 'monolith' | 'reliquary' | 'obelisk' | 'watchtower' | 'medpad' | 'resource' | 'seaf' | 'refinery'
  readonly team: 'ally' | 'eldritch' | 'neutral'
  readonly spriteId: string
  readonly x: number
  readonly y: number
  readonly hp: number
  readonly maxHp: number
  readonly armor: ArmorTier
  readonly captureProgress: number // 0..60 for watchtowers & SEAF activation
  readonly spawnCd: number
  readonly atkCd: number
  readonly destroyed: boolean
}

export interface RisenHusk {
  readonly id: number
  readonly kind: 'E01' | 'E03' | 'E04'
  readonly x: number
  readonly y: number
  readonly ticksLeft: number // counts down from 240 (8s) -> 0 = reanimate!
  readonly hp: number
}

export interface StratagemBeacon {
  readonly id: number
  readonly seatIndex: number
  readonly stratagemId: StratagemId
  readonly x: number
  readonly y: number
  readonly ticksLeft: number
  readonly totalTicks: number
  readonly radiusPx: number
}

export interface ReconFlare {
  readonly id: number
  readonly x: number
  readonly y: number
  readonly ticksLeft: number
}

export interface SimProjectile {
  readonly id: number
  readonly team: 'ally' | 'eldritch'
  readonly kind: 'bullet' | 'shell' | 'eldritch-bolt' | 'void-lance' | 'beam' | 'tesla-arc'
  readonly xFx: number
  readonly yFx: number
  readonly txFx: number
  readonly tyFx: number
  readonly vxFx: number
  readonly vyFx: number
  readonly ticksLeft: number
  readonly damage: number
  readonly armorPen: ArmorTier
  readonly color: string
  readonly overkillsHusk: boolean
  /** True for sentry line-of-fire bursts & heavy shells that can hit allies when friendlyFireEnabled is ON */
  readonly canHitAllies?: boolean
  readonly sourceUnitId?: number
  readonly sourceSeat?: number
}

export type BossHazardKind =
  | 'beam-sweep'
  | 'mortar-ring'
  | 'acid-pool'
  | 'tentacle-spike'
  | 'sun-pillar'
  | 'rocket-strip'

export interface BossHazard {
  readonly id: number
  readonly kind: BossHazardKind
  readonly sourceUnitId: number
  readonly x: number
  readonly y: number
  readonly tx: number
  readonly ty: number
  readonly radius: number
  readonly ticksLeft: number
  readonly totalTicks: number
  readonly activeTicks: number
  readonly damage: number
  readonly color: string
}

export interface BattlefieldDecal {
  readonly id: number
  readonly kind: 'crater-sm' | 'crater-lg' | 'ichor' | 'scorch'
  readonly x: number
  readonly y: number
}

export interface SimEvent {
  readonly kind:
    | 'explosion-sm'
    | 'explosion-lg'
    | 'nova-blast'
    | 'rail-beam'
    | 'emp-ring'
    | 'pod-land'
    | 'flare-pop'
    | 'stratagem-cast'
    | 'reanimate'
    | 'monolith-down'
    | 'ff-warn'
  readonly x: number
  readonly y: number
  readonly fromX?: number
  readonly fromY?: number
  readonly stratagemId?: StratagemId
  readonly radius?: number
  readonly text?: string
}

export interface HeroesFallState {
  readonly frame: number
  /** Frame at which the mission first reached `victory` or `defeat` (stays fixed while terminal ticks keep advancing SyncPlay's clock). */
  readonly outcomeFrame?: number
  readonly seed: number
  readonly theme: PlanetThemeId
  readonly rngState: number
  readonly nextEntityId: number
  readonly phase: MatchPhase
  readonly threatLevel: 1 | 2 | 3
  readonly extractTicksLeft: number
  readonly reinforceCharges: number
  /** Helldivers-2 Friendly Fire Chaos toggle (enabled by default: bombs, pods, turrets, tank shells & Tesla hit allies!) */
  readonly friendlyFireEnabled: boolean
  /** Safe FTUE Drill Drop mode: holds bot chaos, FF & monolith waves while player learns drag-to-drop & march */
  readonly tutorialMode: boolean
  /** 0 = Free Drop / Co-Op; 1..5 = Operation Firstfall singleplayer campaign missions. */
  readonly campaignMission: CampaignMissionId
  /** Primary Mission Objective: Gather resourceQuota (300) resources via protected Harvesters */
  readonly resourceQuota: number
  readonly totalHarvested: number
  /** Spendable harvested salvage for Field Upgrades & rebuilding downed Harvesters */
  readonly salvage: number
  /** True once the mid-map SEAF Artillery Battery has been activated for the level */
  readonly seafUnlocked: boolean
  readonly seafProgress: number
  /** True once the Field Refinery Surge terminal has been patched for the sector */
  readonly refineryOverclocked: boolean
  /** True once the Extraction Beacon terminal has been calibrated to call the shuttle */
  readonly extractionArmed: boolean
  /** True once a Field Med-Bay terminal has been calibrated (Secondary Quest reward: +1 Reinforce) */
  readonly medpadCalibrated: boolean
  /** Count of Rift Breaches interrupted or sealed (Secondary Quest reward: +35 Salvage on 1st) */
  readonly breachesCountered: number
  readonly upgrades: Readonly<Record<FieldUpgradeId, boolean>>
  readonly monolithsRemaining: number
  readonly totalEldritchSlain: number
  /** Count of Colossal Apex Boss Walkers eliminated in this sector */
  readonly bossesSlain: number
  readonly seats: readonly SeatState[]
  readonly units: readonly SimUnit[]
  readonly structures: readonly SimStructure[]
  readonly husks: readonly RisenHusk[]
  readonly beacons: readonly StratagemBeacon[]
  readonly flares: readonly ReconFlare[]
  /** Active escalated-combat Rift Breaches pouring reinforcement waves */
  readonly breaches: readonly ActiveBreach[]
  /** Telegraphed Colossal Boss ground hazards, beams, acid pools, spikes & sun-pillars */
  readonly bossHazards: readonly BossHazard[]
  readonly breachCooldownTicks: number
  readonly nextPatrolFrame: number
  readonly projectiles: readonly SimProjectile[]
  readonly decals: readonly BattlefieldDecal[]
  readonly fogExplored: Uint8Array
  readonly fogLive: Uint8Array
  readonly events: readonly SimEvent[]
  readonly runningChecksum: number
}

// Pure integer square root (no Math.sqrt!)
export function isqrt(n: number): number {
  return isqrtInt(n)
}

export interface HeroThrowInfo {
  readonly originX: number
  readonly originY: number
  readonly rangePx: number
  readonly onHighGround: boolean
  readonly isOrbitalLoft: boolean
  readonly heroAlive: boolean
}

/**
 * Shared deterministic Hero Stratagem throw-range origin & effective radius.
 * Used identically by both the 30 Hz SyncPlay sim and BattleCanvas targeting preview.
 */
/** True when a seat has an active Rig-Slot Stratagem deployed (occupying its Hero Passive Slot). */
export function isPassiveSlotOccupied(
  state: Pick<HeroesFallState, 'units' | 'beacons'>,
  seatIndex: number,
): boolean {
  for (const u of state.units) {
    if (
      u.seatIndex === seatIndex &&
      u.hp > 0 &&
      (u.kind === 'tank' || u.kind === 'turret' || u.kind === 'tesla')
    ) {
      return true
    }
  }
  for (const b of state.beacons) {
    if (b.seatIndex === seatIndex && STRATAGEM_BY_ID[b.stratagemId].occupiesPassiveSlot) {
      return true
    }
  }
  return false
}

export interface HeroProximityInfo {
  readonly nearSeaf: boolean
  readonly nearRefinery: boolean
  readonly nearDownedNode: boolean
  readonly nearWatchtower: { readonly id: number; readonly x: number; readonly y: number } | null
  readonly nearMedpad: { readonly id: number; readonly x: number; readonly y: number; readonly ready: boolean } | null
  readonly nearExtractionPad: boolean
  readonly nearMonolith: { readonly id: number; readonly x: number; readonly y: number; readonly radiusPx: number } | null
  readonly harvestersAlive: number
  readonly harvestersMax: number
}

export function getHeroProximityInfo(
  state: Pick<HeroesFallState, 'seats' | 'units' | 'structures' | 'seafUnlocked' | 'phase' | 'extractionArmed'>,
  sector: GeneratedSector,
  seatIndex = 0,
): HeroProximityInfo {
  const seat = state.seats[seatIndex] ?? state.seats[0]
  const hero = seat ? state.units.find((u) => u.id === seat.heroUnitId && u.hp > 0) : undefined
  const harvesters = state.units.filter((u) => u.kind === 'harvester' && u.hp > 0)
  const harvestersMax = sector.resourceNodes.length
  if (!hero) {
    return {
      nearSeaf: false,
      nearRefinery: false,
      nearDownedNode: false,
      nearWatchtower: null,
      nearMedpad: null,
      nearExtractionPad: false,
      nearMonolith: null,
      harvestersAlive: harvesters.length,
      harvestersMax,
    }
  }
  const hx = hero.xFx >> 8
  const hy = hero.yFx >> 8
  const nearPt = (x: number, y: number, r: number) => (hx - x) * (hx - x) + (hy - y) * (hy - y) <= r * r
  const nearSeaf = !state.seafUnlocked && nearPt(sector.seafBattery.x, sector.seafBattery.y, 46)
  const nearRefinery = nearPt(sector.refineryPad.x, sector.refineryPad.y, 52) || nearPt(sector.dropzone.x, sector.dropzone.y, 52)
  const nearDownedNode = sector.resourceNodes.some((node, idx) => {
    const hasHarv = harvesters.some((h) => h.homeNodeIndex === idx)
    return !hasHarv && nearPt(node.x, node.y, 48)
  })
  let nearWatchtower: HeroProximityInfo['nearWatchtower'] = null
  let bestWtDist = 44 * 44 + 1
  let nearMedpad: HeroProximityInfo['nearMedpad'] = null
  let bestMedDist = 40 * 40 + 1
  for (const st of state.structures) {
    if (st.destroyed) continue
    const d2 = (hx - st.x) * (hx - st.x) + (hy - st.y) * (hy - st.y)
    if (st.kind === 'watchtower' && st.team !== 'ally' && d2 <= 44 * 44 && d2 < bestWtDist) {
      bestWtDist = d2
      nearWatchtower = { id: st.id, x: st.x, y: st.y }
    } else if (st.kind === 'medpad' && d2 <= 40 * 40 && d2 < bestMedDist) {
      bestMedDist = d2
      nearMedpad = { id: st.id, x: st.x, y: st.y, ready: st.atkCd <= 0 }
    }
  }
  const nearExtractionPad =
    state.phase === 'extracting' && !state.extractionArmed && nearPt(sector.extractionPad.x, sector.extractionPad.y, 54)
  const hellbombZoneR = STRATAGEM_BY_ID['hellbomb-nuke'].locationRadiusPx ?? 72
  let nearMonolith: HeroProximityInfo['nearMonolith'] = null
  let bestMonoDist = hellbombZoneR * hellbombZoneR + 1
  for (const st of state.structures) {
    if (st.kind !== 'monolith' || st.destroyed) continue
    const d2 = (hx - st.x) * (hx - st.x) + (hy - st.y) * (hy - st.y)
    if (d2 <= hellbombZoneR * hellbombZoneR && d2 < bestMonoDist) {
      bestMonoDist = d2
      nearMonolith = { id: st.id, x: st.x, y: st.y, radiusPx: hellbombZoneR }
    }
  }
  return {
    nearSeaf,
    nearRefinery,
    nearDownedNode,
    nearWatchtower,
    nearMedpad,
    nearExtractionPad,
    nearMonolith,
    harvestersAlive: harvesters.length,
    harvestersMax,
  }
}

export type SpecialStratagemSource = 'stratagem' | 'mission' | 'location'

export type SpecialStratagemSlot =
  | {
      readonly id: string
      readonly kind: 'targeted'
      readonly stratagemId: StratagemId
      readonly source: SpecialStratagemSource
      readonly sourceTag: string
      readonly hotkey: string
      readonly ready: boolean
      readonly cooldownTicks: number
      readonly cooldownTotal: number
      readonly usesLeft: number | null
      readonly zoneAnchor?: { readonly x: number; readonly y: number; readonly radiusPx: number; readonly label: string }
    }
  | {
      readonly id:
        | 'eagle-rearm'
        | 'activate-seaf'
        | 'activate-watchtower'
        | 'refinery-overclock'
        | 'arm-hellbomb'
        | 'activate-extraction'
        | 'activate-medpad'
        | 'rebuild-harvester'
      readonly kind: 'instant'
      readonly source: SpecialStratagemSource
      readonly sourceTag: string
      readonly title: string
      readonly shortName: string
      readonly summary: string
      readonly accentColor: string
      readonly hotkey: string
      readonly ready: boolean
      readonly activeTicks: number
      readonly activeTotal: number
      readonly costLabel?: string
      /** Full-screen tactical terminal mini-game required to activate this POI (battle continues live!). */
      readonly terminalGame?: TerminalMiniGameKind
      readonly terminalSubtitle?: string
      readonly terminalTargetId?: number
      readonly action: { readonly type: 'rearm' } | { readonly type: 'redeem'; readonly redeemAction: RedeemActionId }
    }

/**
 * Resolves all active non-loadout Special Stratagems & POI Terminals for Player 1:
 * - Location-specific POI Terminals (SEAF Uplink, Watchtower Radar, Refinery Circuit Patch, Monolith Hellbomb Terminal, Extraction Beacon, Med-Pad, Harvester Relay)
 * - Mission-granted (e.g. SEAF Heavy Barrage unlocked for the level)
 * - Stratagem-granted (e.g. Eagle Rearm added when an Eagle Strike Wing card has spent sorties or is rearming)
 */
export function getSpecialStratagems(
  state: Pick<
    HeroesFallState,
    'seats' | 'units' | 'structures' | 'seafUnlocked' | 'salvage' | 'phase' | 'refineryOverclocked' | 'extractionArmed' | 'tutorialMode'
  > & { readonly campaignMission?: CampaignMissionId },
  sector: GeneratedSector,
  seatIndex = 0,
): readonly SpecialStratagemSlot[] {
  const seat0 = state.seats[seatIndex] ?? state.seats[0]
  if (!seat0) return []
  const cm = getCampaignMission(state.campaignMission ?? 0)
  const termAllowed = (k: TerminalMiniGameKind) => !cm || cm.sim.terminals.includes(k)
  const prox = getHeroProximityInfo(state, sector, seatIndex)
  const specials: SpecialStratagemSlot[] = []

  // 1. Extraction Shuttle Beacon Terminal (freq-lock mini-game while standing on Extraction Pad)
  if (prox.nearExtractionPad && (!cm || cm.sim.requireExtractionTerminal)) {
    specials.push({
      id: 'activate-extraction',
      kind: 'instant',
      source: 'location',
      sourceTag: 'TERMINAL',
      title: POI_NAMES.extraction,
      shortName: 'Call Shuttle',
      summary: 'Calibrate all 4 ignition channels to call in the Extraction Shuttle (battle continues live!).',
      accentColor: '#ffd24c',
      hotkey: 'SPC',
      ready: true,
      activeTicks: 0,
      activeTotal: 1,
      costLabel: 'CALL',
      terminalGame: 'freq-lock',
      terminalSubtitle: 'CALIBRATE ALL 4 TURBINE IGNITION CHANNELS TO CALL THE SHUTTLE',
      terminalTargetId: 901,
      action: { type: 'redeem', redeemAction: 'activate-extraction' },
    })
  }

  // 2. Location-specific: Monolith Hellbomb (drag card OR full-screen signal-diff arming terminal!)
  if (prox.nearMonolith && termAllowed('signal-diff')) {
    const def = STRATAGEM_BY_ID['hellbomb-nuke']
    const cd = seat0.cardCooldowns['hellbomb-nuke'] ?? 0
    specials.push({
      id: 'arm-hellbomb',
      kind: 'instant',
      source: 'location',
      sourceTag: 'TERMINAL',
      title: 'Arm Breacher',
      shortName: 'Arm Charge',
      summary: 'Purge 4 corrupted 5x5 ROM cells to arm a fast-fuse Rift Breacher directly on this Monolith.',
      accentColor: '#ff7a59',
      hotkey: 'SPC',
      ready: cd <= 0,
      activeTicks: cd,
      activeTotal: def.cooldownTicks,
      costLabel: 'SCAN',
      terminalGame: 'signal-diff',
      terminalSubtitle: 'PURGE 4 SUBTLE CORRUPTED GLYPHS TO ARM THE RIFT BREACHER',
      terminalTargetId: prox.nearMonolith.id,
      action: { type: 'redeem', redeemAction: 'arm-hellbomb' },
    })
    specials.push({
      id: 'special-hellbomb',
      kind: 'targeted',
      stratagemId: 'hellbomb-nuke',
      source: 'location',
      sourceTag: 'ZONE',
      hotkey: 'X',
      ready: cd <= 0,
      cooldownTicks: cd,
      cooldownTotal: def.cooldownTicks,
      usesLeft: null,
      zoneAnchor: {
        x: prox.nearMonolith.x,
        y: prox.nearMonolith.y,
        radiusPx: prox.nearMonolith.radiusPx,
        label: 'MONOLITH ZONE',
      },
    })
  }

  // 3. Location-specific: Bastion Gun Uplink (directional arrow-code terminal!)
  if (prox.nearSeaf && termAllowed('arrow-code')) {
    specials.push({
      id: 'activate-seaf',
      kind: 'instant',
      source: 'location',
      sourceTag: 'TERMINAL',
      title: POI_NAMES.seaf,
      shortName: 'Unlock Gun',
      summary: 'Enter the directional uplink code to bring the Bastion Gun online (grants 5 siege shells).',
      accentColor: '#ffe066',
      hotkey: 'SPC',
      ready: true,
      activeTicks: 0,
      activeTotal: 1,
      costLabel: 'HACK',
      terminalGame: 'arrow-code',
      terminalSubtitle: 'INPUT DIRECTIONAL UPLINK SEQUENCE TO ACTIVATE BASTION GUN',
      terminalTargetId: 701,
      action: { type: 'redeem', redeemAction: 'activate-seaf' },
    })
  }

  // 4. Location-specific: Radar Dish Alignment (radar-align terminal!)
  if (prox.nearWatchtower && termAllowed('radar-align')) {
    specials.push({
      id: 'activate-watchtower',
      kind: 'instant',
      source: 'location',
      sourceTag: 'TERMINAL',
      title: POI_NAMES.watchtower,
      shortName: 'Align Dish',
      summary: 'Rotate the radar dish to >=95% signal lock to permanently reveal this quadrant (+25 Salvage).',
      accentColor: '#5fe7ff',
      hotkey: 'SPC',
      ready: true,
      activeTicks: 0,
      activeTotal: 1,
      costLabel: 'HACK',
      terminalGame: 'radar-align',
      terminalSubtitle: 'TUNE AZIMUTH & ELEVATION UNTIL BOTH AXES LOCK GREEN',
      terminalTargetId: prox.nearWatchtower.id,
      action: { type: 'redeem', redeemAction: 'activate-watchtower' },
    })
  }

  // 5. Location-specific: Refinery Rotor Surge (wire-patch terminal right at Dropzone — instant +40 Salvage & +30 Res!)
  if (prox.nearRefinery && !state.refineryOverclocked && termAllowed('wire-patch')) {
    specials.push({
      id: 'refinery-overclock',
      kind: 'instant',
      source: 'location',
      sourceTag: 'TERMINAL',
      title: POI_NAMES.refinery,
      shortName: 'Patch Rotor',
      summary: 'Patch all 6 Refinery Rotor wires for an immediate +40 Salvage & +30 Crystal surge.',
      accentColor: '#4df5b4',
      hotkey: 'SPC',
      ready: true,
      activeTicks: 0,
      activeTotal: 1,
      costLabel: 'HACK',
      terminalGame: 'wire-patch',
      terminalSubtitle: 'MATCH ALL 6 MONOCHROME BRASS SHAPES — ROTOR BUS SHIFTS EVERY 5s',
      terminalTargetId: 501,
      action: { type: 'redeem', redeemAction: 'refinery-overclock' },
    })
  }

  // 6. Location-specific: Med-Bay Overcharge (freq-lock terminal for full-squad Nano-Heal burst!)
  if (prox.nearMedpad && prox.nearMedpad.ready && termAllowed('freq-lock')) {
    specials.push({
      id: 'activate-medpad',
      kind: 'instant',
      source: 'location',
      sourceTag: 'TERMINAL',
      title: POI_NAMES.medpad,
      shortName: 'Med-Bay',
      summary: 'Lock 4 turbine frequency channels to trigger an instant +120 HP squad-wide heal burst.',
      accentColor: '#5ee88d',
      hotkey: 'SPC',
      ready: true,
      activeTicks: 0,
      activeTotal: 1,
      costLabel: 'HEAL',
      terminalGame: 'freq-lock',
      terminalSubtitle: 'CALIBRATE ALL 4 NANO-BAY CHANNELS FOR FULL-SQUAD HEAL BURST',
      terminalTargetId: prox.nearMedpad.id,
      action: { type: 'redeem', redeemAction: 'activate-medpad' },
    })
  }

  // 7. Location-specific: Call Replacement Harvester (wire-patch relay at empty deposit)
  if (prox.nearDownedNode && termAllowed('wire-patch')) {
    specials.push({
      id: 'rebuild-harvester',
      kind: 'instant',
      source: 'location',
      sourceTag: 'TERMINAL',
      title: 'Harvester Relay',
      shortName: 'Harvester',
      summary: `Patch the deposit relay to drop a replacement Hover-Mule Harvester (${HARVESTER_REBUILD_COST} Salvage).`,
      accentColor: '#8eeeff',
      hotkey: 'SPC',
      ready: state.salvage >= HARVESTER_REBUILD_COST,
      activeTicks: 0,
      activeTotal: 1,
      costLabel: `${HARVESTER_REBUILD_COST}`,
      terminalGame: 'wire-patch',
      terminalSubtitle: 'PATCH HARVESTER BEACON CIRCUITS TO CALL REPLACEMENT MULE',
      terminalTargetId: 601,
      action: { type: 'redeem', redeemAction: 'rebuild-harvester' },
    })
  }

  // 4. Mission-granted: SEAF Heavy Barrage (persists for the level once SEAF site is activated!)
  if (state.seafUnlocked) {
    const def = STRATAGEM_BY_ID['seaf-barrage']
    const uses = seat0.usesLeft['seaf-barrage'] ?? 0
    if (uses > 0) {
      const cd = seat0.cardCooldowns['seaf-barrage'] ?? 0
      specials.push({
        id: 'special-seaf',
        kind: 'targeted',
        stratagemId: 'seaf-barrage',
        source: 'mission',
        sourceTag: 'MISSION',
        hotkey: '5',
        ready: cd <= 0 && uses > 0,
        cooldownTicks: cd,
        cooldownTotal: def.cooldownTicks,
        usesLeft: uses,
      })
    }
  }

  // 5. Skycall-granted: Valkyrie Rearm (appears ONLY when a Valkyrie Wing Skycall has spent charges or is rearming!)
  const hasWing = seat0.loadout.some((sid) => Boolean(STRATAGEM_BY_ID[sid].strikeWing))
  const canRearm = canManualRearmWing(seat0)
  if (hasWing && (canRearm || seat0.wingRearmTicks > 0)) {
    specials.push({
      id: 'eagle-rearm',
      kind: 'instant',
      source: 'stratagem',
      sourceTag: 'VALKYRIE',
      title: 'Valkyrie Rearm',
      shortName: 'Rearm',
      summary: 'Recall Valkyrie Wing early to refill all strike sorties.',
      accentColor: '#ffd24c',
      hotkey: 'G',
      ready: canRearm,
      activeTicks: seat0.wingRearmTicks,
      activeTotal: Math.max(1, seat0.wingRearmTotal),
      action: { type: 'rearm' },
    })
  }

  return specials
}

export function canManualRearmWing(seat: SeatState): boolean {
  if (seat.wingRearmTicks > 0) return false
  return seat.loadout.some((sid) => {
    const sw = STRATAGEM_BY_ID[sid].strikeWing
    if (!sw) return false
    const left = seat.wingCharges[sid] ?? sw.maxCharges
    return left < sw.maxCharges
  })
}

/** Returns true when world coordinate (wx, wy) has been scouted/explored (not hidden under unexplored Fog of War). */
export function isWorldPxExplored(state: Pick<HeroesFallState, 'fogExplored'>, wx: number, wy: number): boolean {
  const tx = Math.max(0, Math.min(MAP_TILES_W - 1, Math.trunc(wx / TILE_PX)))
  const ty = Math.max(0, Math.min(MAP_TILES_H - 1, Math.trunc(wy / TILE_PX)))
  const ti = ty * MAP_TILES_W + tx
  return ((state.fogExplored[ti >> 3] ?? 0) & (1 << (ti & 7))) !== 0
}

export function resolveHeroThrowInfo(
  state: Pick<HeroesFallState, 'seats' | 'units' | 'beacons'>,
  seatIndex: number,
  sector: GeneratedSector,
  stratagemId: StratagemId,
): HeroThrowInfo {
  const seat = state.seats[seatIndex]
  const chassisId: HeroChassisId = seat?.chassis ?? 'marshal'
  const rigOccupied = isPassiveSlotOccupied(state, seatIndex)
  const passiveId: PassiveModId = rigOccupied ? 'command-aura' : (seat?.passive ?? 'command-aura')
  const ownHero = seat ? state.units.find((u) => u.id === seat.heroUnitId && u.hp > 0) : undefined
  const fallbackHero = ownHero ?? state.units.find((u) => u.team === 'ally' && u.kind === 'hero' && u.hp > 0)
  const originX = fallbackHero ? fallbackHero.xFx >> 8 : (seat?.rallyX ?? sector.dropzone.x)
  const originY = fallbackHero ? fallbackHero.yFx >> 8 : (seat?.rallyY ?? sector.dropzone.y)
  const tx = Math.max(0, Math.min(MAP_TILES_W - 1, originX >> 3))
  const ty = Math.max(0, Math.min(MAP_TILES_H - 1, originY >> 3))
  const onHighGround = (sector.elevation[ty * MAP_TILES_W + tx] ?? 0) > 0
  return {
    originX,
    originY,
    rangePx:
      getEffectiveThrowRangePx(chassisId, onHighGround, stratagemId, passiveId) +
      (stratagemId === 'hellbomb-nuke' ? 0 : (seat?.cruiserThrowBonusPx ?? 0)),
    onHighGround,
    isOrbitalLoft: stratagemId === 'recon-flare',
    heroAlive: Boolean(ownHero),
  }
}

// Pure integer 8-way compass direction (0=N, 1=NE, 2=E, 3=SE, 4=S, 5=SW, 6=W, 7=NW)
export function dir8FromDelta(dx: number, dy: number): number {
  if (dx === 0 && dy === 0) return 2
  const ax = Math.abs(dx)
  const ay = Math.abs(dy)
  // tan(22.5 deg) approx 414 / 1000
  if (ax * 1000 > ay * 2414) return dx > 0 ? 2 : 6
  if (ay * 1000 > ax * 2414) return dy > 0 ? 4 : 0
  if (dx > 0 && dy < 0) return 1
  if (dx > 0 && dy > 0) return 3
  if (dx < 0 && dy > 0) return 5
  return 7
}

function nextRand(state: number): [number, number] {
  const s = (Math.imul(state, 1664525) + 1013904223) >>> 0
  return [s, s]
}

/** Deterministically snaps a ground-unit spawn coordinate to the nearest walkable tile (pure integer math). */
export function snapWalkableSpawn(
  sector: GeneratedSector,
  x: number,
  y: number,
  fallbackX?: number,
  fallbackY?: number,
): { readonly x: number; readonly y: number } {
  const cx = Math.max(20, Math.min(WORLD_W - 20, x | 0))
  const cy = Math.max(20, Math.min(WORLD_H - 20, y | 0))
  if (isSectorWalkable(sector, cx, cy)) return { x: cx, y: cy }
  for (const r of [8, 16, 24, 32, 40, 48, 64]) {
    for (const [ox, oy] of [
      [r, 0],
      [-r, 0],
      [0, r],
      [0, -r],
      [r, r],
      [-r, r],
      [r, -r],
      [-r, -r],
    ] as const) {
      const nx = Math.max(20, Math.min(WORLD_W - 20, cx + ox))
      const ny = Math.max(20, Math.min(WORLD_H - 20, cy + oy))
      if (isSectorWalkable(sector, nx, ny)) return { x: nx, y: ny }
    }
  }
  if (fallbackX !== undefined && fallbackY !== undefined) {
    const fx = Math.max(20, Math.min(WORLD_W - 20, fallbackX | 0))
    const fy = Math.max(20, Math.min(WORLD_H - 20, fallbackY | 0))
    if (isSectorWalkable(sector, fx, fy)) return { x: fx, y: fy }
  }
  return { x: sector.dropzone.x, y: sector.dropzone.y }
}

function hashAscii(h: number, text: string): number {
  let acc = h >>> 0
  for (let i = 0; i < text.length; i++) {
    acc = Math.imul(acc ^ text.charCodeAt(i), 0x01000193) >>> 0
  }
  return acc
}

function computeStateChecksum(state: Omit<HeroesFallState, 'runningChecksum'>): number {
  const phaseCode = state.phase === 'active' ? 1 : state.phase === 'extracting' ? 2 : state.phase === 'victory' ? 3 : 4
  let h = (0x811c9dc5 ^ state.frame ^ (phaseCode << 24) ^ ((state.outcomeFrame ?? 0) << 3) ^ ((state.campaignMission ?? 0) << 26)) >>> 0
  h = Math.imul(h ^ state.rngState, 0x01000193) >>> 0
  h = Math.imul(
    h ^ state.monolithsRemaining ^ (state.extractTicksLeft << 4) ^ (state.totalHarvested << 12) ^ (state.salvage << 20),
    0x01000193,
  ) >>> 0
  h = Math.imul(
    h ^
      state.units.length ^
      (state.husks.length << 8) ^
      (state.beacons.length << 12) ^
      (state.breaches.length << 16) ^
      (state.projectiles.length << 20) ^
      (state.seafUnlocked ? 0x55 : 0) ^
      (state.refineryOverclocked ? 0x110 : 0) ^
      (state.extractionArmed ? 0x220 : 0) ^
      (state.medpadCalibrated ? 0x440 : 0) ^
      (state.breachesCountered << 22) ^
      (state.friendlyFireEnabled ? 0xaa00 : 0),
    0x01000193,
  ) >>> 0
  const upgradeBits =
    (state.upgrades['harvester-mk2'] ? 1 : 0) |
    (state.upgrades['rearm-bay'] ? 2 : 0) |
    (state.upgrades['hero-overdrive'] ? 4 : 0)
  h = Math.imul(
    h ^
      state.totalEldritchSlain ^
      (state.bossesSlain << 12) ^
      (state.reinforceCharges << 20) ^
      (state.seafProgress << 6) ^
      (upgradeBits << 28),
    0x01000193,
  ) >>> 0
  for (const s of state.seats) {
    const pIdx = PASSIVE_MODS.findIndex((p) => p.id === s.passive)
    h = Math.imul(
      h ^
        s.wingRearmTicks ^
        (s.kills << 10) ^
        s.heroUnitId ^
        ((pIdx + 1) << 20) ^
        (s.isBot ? 0x10000 : 0) ^
        (s.respawnTicks << 5) ^
        (s.stratagemsDropped << 14) ^
        (s.friendlyFireHits << 22),
      0x01000193,
    ) >>> 0
    h = Math.imul(
      h ^ (s.cruiserCooldownPct ?? 100) ^ ((s.cruiserThrowBonusPx ?? 0) << 10) ^ ((s.cruiserBonusHp ?? 0) << 18),
      0x01000193,
    ) >>> 0
    for (const sid of s.loadout) {
      h = hashAscii(h, sid)
      h = Math.imul(
        h ^ ((s.cardCooldowns[sid] ?? 0) << 1) ^ ((s.usesLeft[sid] ?? 0) << 14) ^ ((s.wingCharges[sid] ?? 0) << 22),
        0x01000193,
      ) >>> 0
    }
  }
  for (const u of state.units) {
    h = Math.imul(
      h ^ u.id ^ (u.xFx >> 4) ^ (u.yFx >> 4) ^ (u.hp << 1) ^ (u.bossArmorBroken ? 0x33 : 0) ^ ((u.bossShieldHp ?? 0) << 6),
      0x01000193,
    ) >>> 0
  }
  for (const b of state.beacons) {
    h = Math.imul(h ^ b.id ^ (b.x << 3) ^ (b.y << 13) ^ (b.ticksLeft << 23), 0x01000193) >>> 0
  }
  for (const p of state.projectiles) {
    h = Math.imul(h ^ p.id ^ (p.xFx >> 4) ^ (p.yFx >> 4) ^ (p.ticksLeft << 20) ^ (p.damage << 8), 0x01000193) >>> 0
  }
  for (const hz of state.bossHazards) {
    h = Math.imul(h ^ hz.id ^ (hz.x << 3) ^ (hz.y << 11) ^ (hz.ticksLeft << 19), 0x01000193) >>> 0
  }
  for (const st of state.structures) {
    h = Math.imul(h ^ st.id ^ st.hp ^ st.captureProgress, 0x01000193) >>> 0
  }
  return h >>> 0
}

export const COLOSSAL_BOSS_META: Readonly<
  Record<
    ColossalBossId,
    {
      readonly name: string
      readonly subtitle: string
      readonly weakpoint: string
      readonly faction: EnemyFrontId
      readonly accent: string
      readonly shieldHp: number
    }
  >
> = {
  E09: {
    name: 'OSSUARY STILTER',
    subtitle: 'Bone Cathedral Walker',
    weakpoint: 'LANTERN BELLY',
    faction: 'eldritch',
    accent: '#c87dff',
    shieldHp: 0,
  },
  E10: {
    name: 'DREDGE-MOTHER',
    subtitle: 'Walking Rift Breach',
    weakpoint: 'DORSAL PORTAL',
    faction: 'eldritch',
    accent: '#c87dff',
    shieldHp: 0,
  },
  K25: {
    name: 'ACID-SPIRE STRIDER',
    subtitle: 'Bile Titan Stalker',
    weakpoint: 'ACID BELLY SAC',
    faction: 'kraxen',
    accent: '#a8ff60',
    shieldHp: 0,
  },
  K26: {
    name: 'BROOD IMPALER',
    subtitle: 'Burrowing Siege Crab',
    weakpoint: 'EXPOSED THROAT',
    faction: 'kraxen',
    accent: '#ff66c4',
    shieldHp: 0,
  },
  S25: {
    name: 'ZENITH TRIPOD',
    subtitle: 'Shielded Prism Harvester',
    weakpoint: 'HIP PYLON CORE',
    faction: 'solaris',
    accent: '#4df8ff',
    shieldHp: 280,
  },
  S26: {
    name: 'ASTROLABE TITAN',
    subtitle: 'Sanctuary Arch Walker',
    weakpoint: 'FLOATING SUN-CORE',
    faction: 'solaris',
    accent: '#ffd24c',
    shieldHp: 0,
  },
  V25: {
    name: 'AEGIS AT-STRIDER',
    subtitle: 'Armored Command Walker',
    weakpoint: 'BELLY DROP-BAY',
    faction: 'vanguard',
    accent: '#4db8ff',
    shieldHp: 0,
  },
  V26: {
    name: 'COLOSSUS MECH',
    subtitle: 'Siege Dreadnought',
    weakpoint: 'OVERHEAT VENTS',
    faction: 'vanguard',
    accent: '#ff9642',
    shieldHp: 0,
  },
}

const ELDRITCH_SPECS: Record<
  EldritchUnitKind,
  {
    readonly hp: number
    readonly speedFx: number
    readonly rangePx: number
    readonly damage: number
    readonly atkPeriod: number
    readonly armor: ArmorTier
    readonly twoLayer: boolean
    readonly isAir: boolean
    readonly isColossal?: boolean
    readonly reanimates: boolean
  }
> = {
  E01: { hp: 46, speedFx: 350, rangePx: 14, damage: 9, atkPeriod: 20, armor: 'light', twoLayer: false, isAir: false, reanimates: true },
  E02: { hp: 38, speedFx: 490, rangePx: 14, damage: 11, atkPeriod: 16, armor: 'light', twoLayer: false, isAir: false, reanimates: false },
  E03: { hp: 88, speedFx: 310, rangePx: 60, damage: 13, atkPeriod: 26, armor: 'medium', twoLayer: false, isAir: false, reanimates: true },
  E04: { hp: 72, speedFx: 320, rangePx: 68, damage: 16, atkPeriod: 32, armor: 'light', twoLayer: false, isAir: false, reanimates: true },
  E05: { hp: 96, speedFx: 440, rangePx: 50, damage: 15, atkPeriod: 22, armor: 'medium', twoLayer: false, isAir: true, reanimates: false },
  E06: { hp: 135, speedFx: 280, rangePx: 74, damage: 19, atkPeriod: 30, armor: 'medium', twoLayer: false, isAir: true, reanimates: false },
  E07: { hp: 280, speedFx: 220, rangePx: 70, damage: 26, atkPeriod: 34, armor: 'heavy', twoLayer: true, isAir: false, reanimates: false },
  E08: { hp: 560, speedFx: 175, rangePx: 92, damage: 42, atkPeriod: 42, armor: 'siege', twoLayer: true, isAir: false, reanimates: false },
  // All 8 Colossal Boss Walkers (2 per faction) — pass-under legs, cliff-striding, telegraphed spatial specials!
  E09: { hp: 1550, speedFx: 112, rangePx: 112, damage: 34, atkPeriod: 52, armor: 'siege', twoLayer: true, isAir: false, isColossal: true, reanimates: false },
  E10: { hp: 1850, speedFx: 96, rangePx: 120, damage: 38, atkPeriod: 60, armor: 'siege', twoLayer: true, isAir: false, isColossal: true, reanimates: false },
  K25: { hp: 1600, speedFx: 122, rangePx: 108, damage: 36, atkPeriod: 50, armor: 'siege', twoLayer: true, isAir: false, isColossal: true, reanimates: false },
  K26: { hp: 1900, speedFx: 92, rangePx: 132, damage: 32, atkPeriod: 58, armor: 'siege', twoLayer: true, isAir: false, isColossal: true, reanimates: false },
  S25: { hp: 1450, speedFx: 116, rangePx: 118, damage: 36, atkPeriod: 50, armor: 'siege', twoLayer: true, isAir: false, isColossal: true, reanimates: false },
  S26: { hp: 1750, speedFx: 98, rangePx: 122, damage: 32, atkPeriod: 56, armor: 'siege', twoLayer: true, isAir: false, isColossal: true, reanimates: false },
  V25: { hp: 1950, speedFx: 90, rangePx: 124, damage: 36, atkPeriod: 54, armor: 'siege', twoLayer: true, isAir: false, isColossal: true, reanimates: false },
  V26: { hp: 1680, speedFx: 108, rangePx: 116, damage: 40, atkPeriod: 48, armor: 'siege', twoLayer: true, isAir: false, isColossal: true, reanimates: false },
}

export interface SeatSpawnConfig {
  readonly isHuman: boolean
  readonly chassis: HeroChassisId
  readonly passive: PassiveModId
  readonly deck: readonly StratagemId[]
  readonly cruiserModules?: Readonly<Partial<Record<CruiserModuleId, number>>>
}

export function createInitialGameState(
  sector: GeneratedSector,
  playerChassis: HeroChassisId = 'marshal',
  coopBotCount = 3,
  playerPassive: PassiveModId = 'command-aura',
  friendlyFireEnabled = true,
  tutorialMode = false,
  playerDeck?: readonly StratagemId[],
  cruiserModules?: Readonly<Partial<Record<CruiserModuleId, number>>>,
  seatConfigs?: readonly SeatSpawnConfig[],
  campaignMission: CampaignMissionId = 0,
): HeroesFallState {
  let nextId = 1
  const cm = getCampaignMission(campaignMission)
  const effectiveBotCount = cm ? cm.sim.botAllies : coopBotCount
  const effectiveFF = cm ? cm.sim.friendlyFire : friendlyFireEnabled
  const hostMods = seatConfigs?.[0]?.cruiserModules ?? cruiserModules
  const modHullTier = Math.max(0, Math.min(2, Math.trunc(hostMods?.['hull-plating'] ?? 0)))
  const modOrdnanceTier = Math.max(0, Math.min(2, Math.trunc(hostMods?.['ordnance-bay'] ?? 0)))

  // Pick 3 Co-Op bot allies from other factions using deterministic seed rotation so squads stay diverse!
  const p0Chassis = seatConfigs?.[0]?.chassis ?? playerChassis
  const p0Def = CHASSIS_BY_ID[p0Chassis]
  const otherFactions = HERO_FACTIONS.map((f) => f.id).filter((f) => f !== p0Def.faction)
  const botChassis: HeroChassisId[] = otherFactions.slice(0, 3).map((fid, i) => {
    const pool = HEROES_BY_FACTION[fid]
    return pool[(sector.seed + i) % pool.length]!.id
  })
  const chassisOrder: HeroChassisId[] = [p0Chassis, ...botChassis]
  const seatCount = seatConfigs && seatConfigs.length > 0 ? Math.max(1, Math.min(4, seatConfigs.length)) : Math.max(1, Math.min(4, 1 + effectiveBotCount))

  const seats: SeatState[] = []
  const units: SimUnit[] = []
  const decals: BattlefieldDecal[] = []

  // Spawn 1..4 Co-Op Hero Commanders + 2 escort troopers each at Dropzone
  const dz = sector.dropzone
  for (let s = 0; s < seatCount; s++) {
    const cfg = seatConfigs?.[s]
    const ch = CHASSIS_BY_ID[cfg?.chassis ?? chassisOrder[s]!]
    const passiveId: PassiveModId =
      cfg?.passive ?? (s === 0 ? playerPassive : PASSIVE_MODS[(sector.seed + s) % PASSIVE_MODS.length]!.id)
    const passive = PASSIVE_BY_ID[passiveId]
    const seatMods = cfg ? cfg.cruiserModules : s === 0 ? cruiserModules : undefined
    const sRearmTier = Math.max(0, Math.min(2, Math.trunc(seatMods?.['rearm-catapult'] ?? 0)))
    const sBeaconTier = Math.max(0, Math.min(2, Math.trunc(seatMods?.['beacon-relay'] ?? 0)))
    const sHullTier = Math.max(0, Math.min(2, Math.trunc(seatMods?.['hull-plating'] ?? 0)))
    const sOrdTier = Math.max(0, Math.min(2, Math.trunc(seatMods?.['ordnance-bay'] ?? 0)))
    const seatCdPct = 100 - sRearmTier * 10
    const seatThrowPx = sBeaconTier * 18
    const seatBonusHp = sHullTier * 40
    const ox = (s % 2) * 20 - 10
    const oy = ((s >> 1) * 20) - 10
    const hx = dz.x + ox
    const hy = dz.y + oy
    const heroId = nextId++
    const heroMaxHp = ch.maxHp + passive.bonusHp + seatBonusHp

    const rawDeck = s === 0 && cm?.sim.deck ? cm.sim.deck : (cfg?.deck ?? (s === 0 ? playerDeck : undefined))
    const loadout: readonly StratagemId[] =
      s === 0 && cm?.sim.deck
        ? [...cm.sim.deck]
        : rawDeck && rawDeck.length === 4
          ? [rawDeck[0]!, rawDeck[1]!, rawDeck[2]!, rawDeck[3]!]
          : [ch.defaultDeck[0], ch.defaultDeck[1], ch.defaultDeck[2], ch.defaultDeck[3]]
    const usesLeft: Record<string, number> = {}
    const wingCharges: Record<string, number> = {}
    for (const sid of loadout) {
      const sdef = STRATAGEM_BY_ID[sid]
      if (sdef.maxUses !== null) usesLeft[sid] = sdef.maxUses + sOrdTier
      if (sdef.strikeWing) wingCharges[sid] = sdef.strikeWing.maxCharges
    }

    seats.push({
      seatIndex: s,
      isBot: cfg ? !cfg.isHuman : s > 0,
      chassis: ch.id,
      passive: passiveId,
      heroUnitId: heroId,
      respawnTicks: 0,
      loadout,
      cardCooldowns: {},
      usesLeft,
      wingCharges,
      wingRearmTicks: 0,
      wingRearmTotal: EAGLE_REARM_TICKS,
      kills: 0,
      stratagemsDropped: 0,
      friendlyFireHits: 0,
      rallyX: hx + 28,
      rallyY: hy,
      ...(sRearmTier > 0 || sBeaconTier > 0 || sHullTier > 0
        ? { cruiserCooldownPct: seatCdPct, cruiserThrowBonusPx: seatThrowPx, cruiserBonusHp: seatBonusHp }
        : {}),
    })

    const heroPt = ch.isAir ? { x: hx, y: hy } : snapWalkableSpawn(sector, hx, hy, sector.dropzone.x, sector.dropzone.y)
    units.push({
      id: heroId,
      team: 'ally',
      seatIndex: s,
      kind: 'hero',
      spriteId: ch.spriteId,
      twoLayer: ch.twoLayer,
      isAir: ch.isAir,
      armor: ch.armor,
      xFx: heroPt.x * FX,
      yFx: heroPt.y * FX,
      hp: heroMaxHp,
      maxHp: heroMaxHp,
      hullDir: 2,
      turretDir: 2,
      atkCd: 5,
      atkAnim: 0,
      hitFlash: 0,
      lastDamagedFrame: -999,
      empStunTicks: 0,
      markedTicks: 0,
      lifespanTicks: -1,
      orderXFx: (heroPt.x + 18) * FX,
      orderYFx: heroPt.y * FX,
    })

    // Drop-pod landing crater decal!
    decals.push({ id: nextId++, kind: 'crater-sm', x: heroPt.x, y: heroPt.y })

    // 2 starting Vanguard drop troopers per seat
    for (let t = 0; t < 2; t++) {
      const trPt = snapWalkableSpawn(sector, heroPt.x + 14 + t * 8, heroPt.y + (t === 0 ? -8 : 8), heroPt.x, heroPt.y)
      units.push({
        id: nextId++,
        team: 'ally',
        seatIndex: s,
        kind: 'trooper',
        spriteId: 'V04',
        twoLayer: false,
        isAir: false,
        armor: 'light',
        xFx: trPt.x * FX,
        yFx: trPt.y * FX,
        hp: 75,
        maxHp: 75,
        hullDir: 2,
        turretDir: 2,
        atkCd: 6 + t * 3,
        atkAnim: 0,
        hitFlash: 0,
        lastDamagedFrame: -999,
        empStunTicks: 0,
        markedTicks: 0,
        lifespanTicks: -1,
        orderXFx: -1,
        orderYFx: -1,
      })
    }
  }

  const front = ENEMY_FRONT_BY_THEME[sector.theme]
  const enemySpriteFor = (k: EldritchUnitKind): string =>
    isColossalBossKind(k) ? k : front.troopSpriteMap[k]

  // Spawn Awakening Rift Monoliths (capped by campaign mission when active) + Gaze Obelisk guards
  const structures: SimStructure[] = []
  const monoCount = cm ? Math.min(cm.sim.monolithCap, sector.monolithSpawns.length) : sector.monolithSpawns.length
  for (let m = 0; m < monoCount; m++) {
    const mp = sector.monolithSpawns[m]!
    structures.push({
      id: nextId++,
      kind: 'monolith',
      team: 'eldritch',
      spriteId: 'eldritch-monolith',
      x: mp.x,
      y: mp.y,
      hp: 850,
      maxHp: 850,
      armor: 'siege',
      captureProgress: 0,
      spawnCd: 45 + m * 35,
      atkCd: 0,
      destroyed: false,
    })
    // Guarding Gaze Obelisk beside each Monolith
    structures.push({
      id: nextId++,
      kind: 'obelisk',
      team: 'eldritch',
      spriteId: 'eldritch-obelisk',
      x: mp.x - 28,
      y: mp.y + (m === 0 ? 14 : -14),
      hp: 260,
      maxHp: 260,
      armor: 'heavy',
      captureProgress: 0,
      spawnCd: 0,
      atkCd: 20,
      destroyed: false,
    })

    // Initial enemy garrison around each Monolith (themed to the sector's Enemy Front!)
    const initialGarrison: ReadonlyArray<'E01' | 'E02' | 'E03' | 'E04' | 'E07'> =
      m === 0 ? ['E01', 'E01', 'E03', 'E04'] : m === 1 ? ['E01', 'E02', 'E03', 'E07'] : ['E01', 'E01', 'E02', 'E04']
    for (let g = 0; g < initialGarrison.length; g++) {
      const k = initialGarrison[g]!
      const spec = ELDRITCH_SPECS[k]
      const gRawX = mp.x - 22 + (g % 2) * 18
      const gRawY = mp.y + 18 + (g >> 1) * 14
      const gPt = spec.isAir ? { x: gRawX, y: gRawY } : snapWalkableSpawn(sector, gRawX, gRawY, mp.x, mp.y)
      units.push({
        id: nextId++,
        team: 'eldritch',
        seatIndex: -1,
        kind: k,
        spriteId: enemySpriteFor(k),
        twoLayer: spec.twoLayer,
        isAir: spec.isAir,
        armor: spec.armor,
        xFx: gPt.x * FX,
        yFx: gPt.y * FX,
        hp: spec.hp,
        maxHp: spec.hp,
        hullDir: 6,
        turretDir: 6,
        atkCd: 15,
        atkAnim: 0,
        hitFlash: 0,
        lastDamagedFrame: -999,
        empStunTicks: 0,
        markedTicks: 0,
        lifespanTicks: -1,
        orderXFx: -1,
        orderYFx: -1,
      })
    }
  }

  // Forward scouting pack near midfield bridges + 1 Wandering Midfield Patrol + Outer Monolith Picket Callers!
  const scoutCoords: ReadonlyArray<readonly ['E01' | 'E02' | 'E03', number, number]> = [
    ['E01', 210, 240],
    ['E01', 222, 256],
    ['E02', 235, 224],
    ['E03', 248, 252],
    ['E01', 260, 140],
    ['E02', 274, 370],
  ]
  for (const [k, sx, sy] of scoutCoords) {
    const spec = ELDRITCH_SPECS[k]
    const sp = spec.isAir ? { x: sx, y: sy } : snapWalkableSpawn(sector, sx, sy)
    units.push({
      id: nextId++,
      team: 'eldritch',
      seatIndex: -1,
      kind: k,
      spriteId: enemySpriteFor(k),
      twoLayer: spec.twoLayer,
      isAir: spec.isAir,
      armor: spec.armor,
      xFx: sp.x * FX,
      yFx: sp.y * FX,
      hp: spec.hp,
      maxHp: spec.hp,
      hullDir: 6,
      turretDir: 6,
      atkCd: 12,
      atkAnim: 0,
      hitFlash: 0,
      lastDamagedFrame: -999,
      empStunTicks: 0,
      markedTicks: 0,
      lifespanTicks: -1,
      orderXFx: -1,
      orderYFx: -1,
    })
  }

  // Outer Monolith Picket Callers (telegraphing each Monolith kill-box approach!)
  for (let m = 0; m < sector.monolithSpawns.length; m++) {
    const mp = sector.monolithSpawns[m]!
    const px = Math.max(40, mp.x - 62)
    const py = mp.y + (m === 1 ? -12 : 12)
    const k: 'E04' | 'E02' = m % 2 === 0 ? 'E04' : 'E02'
    const spec = ELDRITCH_SPECS[k]
    const pPt = spec.isAir ? { x: px, y: py } : snapWalkableSpawn(sector, px, py, mp.x, mp.y)
    units.push({
      id: nextId++,
      team: 'eldritch',
      seatIndex: -1,
      kind: k,
      spriteId: enemySpriteFor(k),
      twoLayer: spec.twoLayer,
      isAir: spec.isAir,
      armor: spec.armor,
      xFx: pPt.x * FX,
      yFx: pPt.y * FX,
      hp: spec.hp,
      maxHp: spec.hp,
      hullDir: 6,
      turretDir: 6,
      atkCd: 12,
      atkAnim: 0,
      hitFlash: 0,
      lastDamagedFrame: -999,
      empStunTicks: 0,
      markedTicks: 0,
      lifespanTicks: -1,
      orderXFx: -1,
      orderYFx: -1,
    })
  }

  // Initial Wandering Midfield Patrol (Herald Caller + 2 escorts sweeping Route 1)
  const initRoute = sector.patrolRoutes[1] ?? sector.patrolRoutes[0]
  if ((!cm || cm.sim.patrols) && initRoute && initRoute.length > 0) {
    const wp0 = initRoute[0]!
    const patrolPack: ReadonlyArray<readonly ['E04' | 'E01' | 'E02', number, number]> = [
      ['E04', 0, 0],
      ['E01', -10, 8],
      ['E02', 10, -8],
    ]
    for (const [k, ox, oy] of patrolPack) {
      const spec = ELDRITCH_SPECS[k]
      const pt = spec.isAir ? { x: wp0.x + ox, y: wp0.y + oy } : snapWalkableSpawn(sector, wp0.x + ox, wp0.y + oy, wp0.x, wp0.y)
      units.push({
        id: nextId++,
        team: 'eldritch',
        seatIndex: -1,
        kind: k,
        spriteId: enemySpriteFor(k),
        twoLayer: spec.twoLayer,
        isAir: spec.isAir,
        armor: spec.armor,
        xFx: pt.x * FX,
        yFx: pt.y * FX,
        hp: spec.hp,
        maxHp: spec.hp,
        hullDir: 6,
        turretDir: 6,
        atkCd: 14,
        atkAnim: 0,
        hitFlash: 0,
        lastDamagedFrame: -999,
        empStunTicks: 0,
        markedTicks: 0,
        lifespanTicks: -1,
        orderXFx: -1,
        orderYFx: -1,
        patrolRouteIdx: 1,
        patrolWpIdx: 1 % initRoute.length,
        patrolAlerted: false,
      })
    }
  }

  // Place 1 Roaming Sector Apex Boss Walker guarding the far Monolith approach on live missions!
  if (!tutorialMode && (!cm || cm.sim.boss) && monoCount > 0) {
    const anchorMono = sector.monolithSpawns[monoCount - 1]!
    const bossKind = front.bosses[Math.abs(sector.seed) & 1]
    const bSpec = ELDRITCH_SPECS[bossKind]
    const bMeta = COLOSSAL_BOSS_META[bossKind]
    units.push({
      id: nextId++,
      team: 'eldritch',
      seatIndex: -1,
      kind: bossKind,
      spriteId: bossKind,
      twoLayer: true,
      isAir: false,
      isColossal: true,
      armor: bSpec.armor,
      xFx: Math.max(40, anchorMono.x - 36) * FX,
      yFx: Math.max(36, Math.min(WORLD_H - 36, anchorMono.y)) * FX,
      hp: bSpec.hp,
      maxHp: bSpec.hp,
      hullDir: 6,
      turretDir: 6,
      atkCd: 20,
      atkAnim: 0,
      hitFlash: 0,
      lastDamagedFrame: -999,
      empStunTicks: 0,
      markedTicks: 0,
      lifespanTicks: -1,
      orderXFx: -1,
      orderYFx: -1,
      patrolRouteIdx: sector.patrolRoutes.length > 0 ? 0 : undefined,
      patrolWpIdx: 0,
      patrolAlerted: false,
      bossAbilityCd: 165,
      bossWindupTicks: 0,
      bossArmorBroken: false,
      ...(bMeta.shieldHp > 0
        ? { bossShieldHp: bMeta.shieldHp, bossMaxShieldHp: bMeta.shieldHp, bossShieldRegenDelay: 0 }
        : {}),
    })
  }

  // In Campaign M1 (Landfall), place 2 crisp vanguard packs along the east ridge so the player immediately practices Cluster Airburst!
  if (cm && cm.sim.operation === 'landfall') {
    const ridgePacks: ReadonlyArray<readonly ['E01' | 'E02' | 'E03', number, number]> = [
      ['E01', dz.x + 88, dz.y - 10],
      ['E01', dz.x + 96, dz.y + 8],
      ['E02', dz.x + 104, dz.y - 2],
      ['E01', dz.x + 148, dz.y - 14],
      ['E03', dz.x + 158, dz.y + 6],
      ['E02', dz.x + 166, dz.y - 6],
    ]
    for (const [k, rx, ry] of ridgePacks) {
      const spec = ELDRITCH_SPECS[k]
      const rp = snapWalkableSpawn(sector, Math.min(WORLD_W - 40, rx), ry, dz.x + 80, dz.y)
      units.push({
        id: nextId++,
        team: 'eldritch',
        seatIndex: -1,
        kind: k,
        spriteId: enemySpriteFor(k),
        twoLayer: spec.twoLayer,
        isAir: spec.isAir,
        armor: spec.armor,
        xFx: rp.x * FX,
        yFx: rp.y * FX,
        hp: spec.hp,
        maxHp: spec.hp,
        hullDir: 6,
        turretDir: 6,
        atkCd: 18,
        atkAnim: 0,
        hitFlash: 0,
        lastDamagedFrame: -999,
        empStunTicks: 0,
        markedTicks: 0,
        lifespanTicks: -1,
        orderXFx: -1,
        orderYFx: -1,
      })
    }
  }

  // In Boot Camp tutorialMode, place a crisp Eldritch target pack outside rifle auto-fire range (70px)
  // yet right inside the Hero's 118px Stratagem throw range so players wipe them with Cluster Airburst!
  if (tutorialMode) {
    const drillTargetX = Math.min(WORLD_W - 60, dz.x + 96)
    const drillTargetY = dz.y
    for (const [k, ox, oy] of [
      ['E01', 0, -6],
      ['E01', 6, 6],
      ['E02', -6, 6],
    ] as const) {
      const spec = ELDRITCH_SPECS[k]
      units.push({
        id: nextId++,
        team: 'eldritch',
        seatIndex: -1,
        kind: k,
        spriteId: k,
        twoLayer: spec.twoLayer,
        isAir: spec.isAir,
        armor: spec.armor,
        xFx: (drillTargetX + ox) * FX,
        yFx: (drillTargetY + oy) * FX,
        hp: spec.hp,
        maxHp: spec.hp,
        hullDir: 6,
        turretDir: 6,
        atkCd: 30,
        atkAnim: 0,
        hitFlash: 0,
        lastDamagedFrame: -999,
        empStunTicks: 0,
        markedTicks: 0,
        lifespanTicks: -1,
        orderXFx: -1,
        orderYFx: -1,
      })
    }
  }

  // Dropzone Field Refinery / Armory + Mid-Map SEAF Artillery Battery + Crystal Resource Deposits & Harvesters!
  structures.push({
    id: nextId++,
    kind: 'refinery',
    team: 'ally',
    spriteId: 'vanguard-refinery',
    x: sector.refineryPad.x,
    y: sector.refineryPad.y,
    hp: 900,
    maxHp: 900,
    armor: 'siege',
    captureProgress: 60,
    spawnCd: 0,
    atkCd: 0,
    destroyed: false,
  })
  structures.push({
    id: nextId++,
    kind: 'seaf',
    team: 'neutral',
    spriteId: 'vanguard-turret',
    x: sector.seafBattery.x,
    y: sector.seafBattery.y,
    hp: 600,
    maxHp: 600,
    armor: 'heavy',
    captureProgress: 0,
    spawnCd: 0,
    atkCd: 0,
    destroyed: false,
  })
  for (let nIdx = 0; nIdx < sector.resourceNodes.length; nIdx++) {
    const rn = sector.resourceNodes[nIdx]!
    structures.push({
      id: nextId++,
      kind: 'resource',
      team: 'neutral',
      spriteId: 'mineral-gold',
      x: rn.x,
      y: rn.y,
      hp: 9999,
      maxHp: 9999,
      armor: 'siege',
      captureProgress: 0,
      spawnCd: 0,
      atkCd: 0,
      destroyed: false,
    })
    // Spawn 1 allied Automated Hover-Mule Harvester per Resource Deposit (skipped in Campaign M1 Landfall)!
    if (!cm || cm.sim.spawnHarvesters) {
      const harvPt = snapWalkableSpawn(sector, rn.x - 10, rn.y + 8, rn.x, rn.y)
      units.push({
        id: nextId++,
        team: 'ally',
        seatIndex: 0,
        kind: 'harvester',
        spriteId: 'V02',
        twoLayer: false,
        isAir: false,
        armor: 'medium',
        xFx: harvPt.x * FX,
        yFx: harvPt.y * FX,
        hp: 260,
        maxHp: 260,
        hullDir: 2,
        turretDir: 2,
        atkCd: 0,
        atkAnim: 0,
        hitFlash: 0,
        lastDamagedFrame: -999,
        empStunTicks: 0,
        markedTicks: 0,
        lifespanTicks: -1,
        orderXFx: -1,
        orderYFx: -1,
        homeNodeIndex: nIdx,
        carryResources: 0,
        miningTicks: 0,
      })
    }
  }

  for (const wt of sector.watchtowers) {
    structures.push({
      id: nextId++,
      kind: 'watchtower',
      team: 'neutral',
      spriteId: 'neutral-watchtower',
      x: wt.x,
      y: wt.y,
      hp: 400,
      maxHp: 400,
      armor: 'heavy',
      captureProgress: 0,
      spawnCd: 0,
      atkCd: 0,
      destroyed: false,
    })
  }
  for (const mp of sector.medpads) {
    structures.push({
      id: nextId++,
      kind: 'medpad',
      team: 'neutral',
      spriteId: 'neutral-medpad',
      x: mp.x,
      y: mp.y,
      hp: 400,
      maxHp: 400,
      armor: 'heavy',
      captureProgress: 0,
      spawnCd: 0,
      atkCd: 0,
      destroyed: false,
    })
  }

  const emitters: VisionEmitter[] = units
    .filter((u) => u.team === 'ally')
    .map((u) => ({
      tx: (u.xFx >> 8) >> 3,
      ty: (u.yFx >> 8) >> 3,
      radiusTiles:
        u.kind === 'hero'
          ? CHASSIS_BY_ID[seats[u.seatIndex]!.chassis].sightTiles + PASSIVE_BY_ID[seats[u.seatIndex]!.passive].sightBonusTiles
          : 7,
    }))
  if (tutorialMode) {
    // Keep Boot Camp firing range around the scripted target pack lit so players can practice dropping Cluster immediately
    emitters.push({
      tx: Math.min(MAP_TILES_W - 2, (dz.x + 84) >> 3),
      ty: dz.y >> 3,
      radiusTiles: 7,
      ignoresOcclusion: true,
    })
  }
  const initFog = computeCoopFog(sector, new Uint8Array((MAP_TILES_W * MAP_TILES_H) >> 3), emitters)

  const partial: Omit<HeroesFallState, 'runningChecksum'> = {
    frame: 0,
    seed: sector.seed,
    theme: sector.theme,
    rngState: (sector.seed * 2654435761 + 17) >>> 0,
    nextEntityId: nextId,
    phase: 'active',
    threatLevel: 1,
    extractTicksLeft: (cm ? cm.sim.extractDurationSec : 35) * SIM_TICK_RATE,
    reinforceCharges: 6 + modHullTier,
    friendlyFireEnabled: effectiveFF,
    tutorialMode,
    campaignMission,
    resourceQuota: cm && cm.sim.resourceQuota > 0 ? cm.sim.resourceQuota : MISSION_RESOURCE_QUOTA,
    totalHarvested: 0,
    salvage: 20 + modOrdnanceTier * 35,
    seafUnlocked: false,
    seafProgress: 0,
    refineryOverclocked: false,
    extractionArmed: false,
    medpadCalibrated: false,
    breachesCountered: 0,
    upgrades: {
      'harvester-mk2': false,
      'rearm-bay': false,
      'hero-overdrive': false,
    },
    monolithsRemaining: monoCount,
    totalEldritchSlain: 0,
    bossesSlain: 0,
    seats,
    units,
    structures,
    husks: [],
    beacons: [],
    flares: [],
    breaches: [],
    bossHazards: [],
    breachCooldownTicks: 15 * SIM_TICK_RATE,
    nextPatrolFrame: 22 * SIM_TICK_RATE,
    projectiles: [],
    decals,
    fogExplored: initFog.explored,
    fogLive: initFog.fog,
    events: [{ kind: 'pod-land', x: dz.x, y: dz.y, text: 'SQUAD DROPPED' }],
  }
  return { ...partial, runningChecksum: computeStateChecksum(partial) }
}

/** Deterministic AI Commander bot logic for Co-Op backfill seats (seats 1..3). */
function computeBotInput(
  state: HeroesFallState,
  seat: SeatState,
  sector: GeneratedSector,
): HeroesFallInput {
  const hero = state.units.find((u) => u.id === seat.heroUnitId)
  if (!hero) return EMPTY_INPUT

  const hx = hero.xFx >> 8
  const hy = hero.yFx >> 8
  const p0Hero = state.units.find((u) => u.seatIndex === 0 && u.kind === 'hero')

  // Find nearest active monolith or extraction pad
  const activeMonoliths = state.structures.filter((s) => s.kind === 'monolith' && !s.destroyed)
  let goalX = sector.extractionPad.x
  let goalY = sector.extractionPad.y
  if (activeMonoliths.length > 0) {
    let bestD = 0x7fffffff
    for (const m of activeMonoliths) {
      const d = (m.x - hx) * (m.x - hx) + (m.y - hy) * (m.y - hy)
      if (d < bestD) {
        bestD = d
        goalX = m.x
        goalY = m.y
      }
    }
  }
  // Stick loosely near Player 1 hero when exploring so Co-Op feels like a real squad!
  if (p0Hero && state.phase === 'active') {
    const p0x = p0Hero.xFx >> 8
    const p0y = p0Hero.yFx >> 8
    const dP0 = (p0x - hx) * (p0x - hx) + (p0y - hy) * (p0y - hy)
    if (dP0 > 130 * 130) {
      goalX = p0x + (seat.seatIndex === 1 ? -18 : seat.seatIndex === 2 ? 18 : 0)
      goalY = p0y + (seat.seatIndex === 1 ? -22 : seat.seatIndex === 2 ? 22 : -18)
    }
  }

  // Bot casts Stratagem when off cooldown / charges available and a valid threat exists
  let playCardSlot: 0 | 1 | 2 | 3 | 4 | 5 = 0
  let targetX = goalX
  let targetY = goalY

  if ((state.frame + seat.seatIndex * 19) % 55 === 0) {
    // Look for nearest visible enemy cluster
    let bestEnemy: SimUnit | null = null
    let bestEd = 170 * 170
    for (const e of state.units) {
      if (e.team !== 'eldritch') continue
      const ex = e.xFx >> 8
      const ey = e.yFx >> 8
      const d = (ex - hx) * (ex - hx) + (ey - hy) * (ey - hy)
      if (d < bestEd) {
        bestEd = d
        bestEnemy = e
      }
    }
    for (let slot = 0; slot < seat.loadout.length; slot++) {
      const sid = seat.loadout[slot]!
      const def = STRATAGEM_BY_ID[sid]
      const cd = seat.cardCooldowns[sid] ?? 0
      const uses = def.maxUses !== null ? (seat.usesLeft[sid] ?? 0) : 1
      const wingLeft = def.strikeWing ? (seat.wingCharges[sid] ?? 0) : 1
      if (cd > 0 || uses <= 0 || wingLeft <= 0 || (def.strikeWing && seat.wingRearmTicks > 0)) continue
      if (def.category === 'tactical' && sid === 'recon-flare') {
        playCardSlot = (slot + 1) as 1 | 2 | 3 | 4 | 5
        targetX = Math.min(WORLD_W - 24, hx + 64)
        targetY = hy
        break
      }
      if (def.category === 'reinforce' || def.category === 'defense') {
        if (bestEnemy && def.friendlyFire !== 'lethal') {
          const dropX = Math.max(24, Math.min(WORLD_W - 24, hx + 44))
          const dropY = hy
          const podSafe =
            !state.friendlyFireEnabled ||
            !state.units.some(
              (u) =>
                u.team === 'ally' &&
                ((u.xFx >> 8) - dropX) * ((u.xFx >> 8) - dropX) + ((u.yFx >> 8) - dropY) * ((u.yFx >> 8) - dropY) <=
                  20 * 20,
            )
          if (podSafe) {
            playCardSlot = (slot + 1) as 1 | 2 | 3 | 4 | 5
            targetX = dropX
            targetY = dropY
            break
          }
        }
      }
      if (def.category === 'orbital' && bestEnemy) {
        const ex = bestEnemy.xFx >> 8
        const ey = bestEnemy.yFx >> 8
        const throwInfo = resolveHeroThrowInfo(state, seat.seatIndex, sector, sid)
        const clamped = clampStratagemTarget(throwInfo.originX, throwInfo.originY, ex, ey, throwInfo.rangePx, WORLD_W, WORLD_H)
        const cx = clamped.x
        const cy = clamped.y
        const hitsTarget = (ex - cx) * (ex - cx) + (ey - cy) * (ey - cy) <= def.radiusPx * def.radiusPx
        // Bot respects friendly fire at the ACTUAL clamped drop point — never drop lethal ordnance onto allies!
        const unsafe =
          state.friendlyFireEnabled &&
          def.friendlyFire === 'lethal' &&
          state.units.some(
            (u) =>
              u.team === 'ally' &&
              ((u.xFx >> 8) - cx) * ((u.xFx >> 8) - cx) + ((u.yFx >> 8) - cy) * ((u.yFx >> 8) - cy) <
                (def.radiusPx + 14) * (def.radiusPx + 14),
          )
        if (hitsTarget && !unsafe) {
          playCardSlot = (slot + 1) as 1 | 2 | 3 | 4 | 5
          targetX = cx
          targetY = cy
          break
        }
      }
    }
  }

  return {
    moveX: (state.frame + seat.seatIndex * 11) % 24 === 0 ? goalX : -1,
    moveY: (state.frame + seat.seatIndex * 11) % 24 === 0 ? goalY : -1,
    playCardSlot,
    targetX,
    targetY,
    rearmWing: false,
    redeemAction: '',
  }
}

export interface SimStepSeatOwnership {
  readonly slot: number
  readonly kind: 'empty' | 'human' | 'bot'
  readonly connection: 'connected' | 'disconnected'
  readonly substituted: boolean
}

export interface SimStepProfileCommand {
  readonly kind: 'profile-snapshot'
  readonly slot: number
  readonly profileSnapshot: Readonly<Record<string, unknown>>
}

export interface SimStepMeta {
  readonly seats?: readonly SimStepSeatOwnership[]
  readonly commands?: readonly SimStepProfileCommand[]
}

const SNAPSHOT_SKYCALL_BY_ENTITY: Readonly<Record<string, StratagemId>> = {
  skycall_micro_nova: 'micro-nova',
  skycall_cluster_airburst: 'cluster-airburst',
  skycall_railcannon: 'railcannon',
  skycall_emp_dome: 'emp-dome',
  skycall_marine_pod: 'marine-pod',
  skycall_autocannon_pod: 'autocannon-pod',
  skycall_tesla_spire: 'tesla-spire',
  skycall_tank_airlift: 'tank-airlift',
  skycall_recon_flare: 'recon-flare',
  skycall_nano_repair: 'nano-repair',
}

export function stepHeroesFall(
  prev: HeroesFallState,
  inputsBySeat: readonly HeroesFallInput[],
  sector: GeneratedSector,
  stepMeta?: SimStepMeta,
): HeroesFallState {
  if (prev.phase === 'victory' || prev.phase === 'defeat') {
    // Advance the SyncPlay simulation clock monotonically on terminal ticks while freezing `outcomeFrame`
    // for payout duration, run ID, and confirmed settlement verification.
    const partial: Omit<HeroesFallState, 'runningChecksum'> = {
      ...prev,
      frame: prev.frame + 1,
      outcomeFrame: prev.outcomeFrame ?? prev.frame,
      events: [],
    }
    return {
      ...partial,
      runningChecksum: computeStateChecksum(partial),
    }
  }

  let rng = prev.rngState
  let nextId = prev.nextEntityId
  const rand = (): number => {
    const [next, val] = nextRand(rng)
    rng = next
    return val
  }

  const events: SimEvent[] = []
  const seats = prev.seats.map((s) => ({
    ...s,
    loadout: [...s.loadout],
    cardCooldowns: { ...s.cardCooldowns },
    usesLeft: { ...s.usesLeft },
    wingCharges: { ...s.wingCharges },
  }))
  // Sync deterministic seat-ownership transitions from SyncPlay (departed/disconnected humans hand over to AI; reconnects restore human control).
  if (stepMeta?.seats && stepMeta.seats.length > 0) {
    for (const ks of stepMeta.seats) {
      const targetSeat = seats[ks.slot]
      if (!targetSeat) continue
      targetSeat.isBot = ks.kind !== 'human' || ks.connection === 'disconnected' || ks.substituted
    }
  }
  const units = prev.units.map((u) => ({ ...u }))
  // Apply server-stamped `profile-snapshot` platform commands deterministically to matching mission seats.
  if (stepMeta?.commands && stepMeta.commands.length > 0) {
    for (const cmd of stepMeta.commands) {
      if (cmd.kind !== 'profile-snapshot') continue
      const targetSeat = seats[cmd.slot]
      if (!targetSeat) continue
      const snap = cmd.profileSnapshot
      const rawEntities =
        snap.entities && typeof snap.entities === 'object' && !Array.isArray(snap.entities)
          ? (snap.entities as Record<string, unknown>)
          : null
      let ordTier = 0
      if (rawEntities) {
        const numTier = (key: string, maxTier: number): number => {
          const v = Number(rawEntities[key] ?? 0)
          return Number.isFinite(v) ? Math.max(0, Math.min(maxTier, Math.trunc(v))) : 0
        }
        const rearmTier = numTier('cruiser_rearm_bay', 2)
        const beaconTier = numTier('cruiser_beacon_array', 2)
        const hullTier = numTier('cruiser_drop_pod_hull', 2)
        ordTier = numTier('cruiser_ordnance_bay', 2)
        const prevBonusHp = targetSeat.cruiserBonusHp ?? 0
        const nextBonusHp = hullTier * 25
        targetSeat.cruiserCooldownPct = 100 - rearmTier * 6
        targetSeat.cruiserThrowBonusPx = beaconTier * 10
        targetSeat.cruiserBonusHp = nextBonusHp
        if (nextBonusHp !== prevBonusHp) {
          const hero = units.find((u) => u.id === targetSeat.heroUnitId)
          if (hero) {
            const delta = nextBonusHp - prevBonusHp
            hero.maxHp = Math.max(1, hero.maxHp + delta)
            hero.hp = Math.max(1, Math.min(hero.maxHp, hero.hp + delta))
          }
        }
      }
      const rawSlots =
        snap.slots && typeof snap.slots === 'object' && !Array.isArray(snap.slots)
          ? (snap.slots as Record<string, unknown>)
          : null
      const activeDeck =
        rawSlots?.active_deck && typeof rawSlots.active_deck === 'object' && !Array.isArray(rawSlots.active_deck)
          ? (rawSlots.active_deck as Record<string, unknown>)
          : null
      // A campaign mission with a fixed deck teaches that deck. The player's own deck must not replace it.
      const hasFixedDeck = cmd.slot === 0 && Boolean(getCampaignMission(prev.campaignMission)?.sim.deck)
      if (activeDeck && !hasFixedDeck && targetSeat.stratagemsDropped === 0) {
        const slotKeys = ['slot_q', 'slot_e', 'slot_r', 'slot_f'] as const
        const nextDeck: StratagemId[] = []
        for (const sk of slotKeys) {
          const ent = activeDeck[sk]
          const sid = typeof ent === 'string' ? SNAPSHOT_SKYCALL_BY_ENTITY[ent] : undefined
          if (sid && !nextDeck.includes(sid)) nextDeck.push(sid)
        }
        if (nextDeck.length === 4) {
          targetSeat.loadout = nextDeck
          for (const sid of nextDeck) {
            const sdef = STRATAGEM_BY_ID[sid]
            if (sdef.maxUses !== null) {
              targetSeat.usesLeft[sid] = sdef.maxUses + ordTier
            }
            if (sdef.strikeWing && targetSeat.wingCharges[sid] === undefined) {
              targetSeat.wingCharges[sid] = sdef.strikeWing.maxCharges
            }
          }
        }
      } else if (rawEntities && targetSeat.stratagemsDropped === 0) {
        for (const sid of targetSeat.loadout) {
          const sdef = STRATAGEM_BY_ID[sid]
          if (sdef.maxUses !== null) {
            targetSeat.usesLeft[sid] = sdef.maxUses + ordTier
          }
        }
      }
    }
  }
  const structures = prev.structures.map((st) => ({ ...st }))
  const husks = prev.husks.map((h) => ({ ...h }))
  const beacons = prev.beacons.map((b) => ({ ...b }))
  const flares = prev.flares.map((f) => ({ ...f }))
  const front = ENEMY_FRONT_BY_THEME[prev.theme]
  const enemySpriteFor = (k: EldritchUnitKind): string =>
    isColossalBossKind(k) ? k : front.troopSpriteMap[k]
  const breaches = prev.breaches.map((br) => ({ ...br }))
  const bossHazards = (prev.bossHazards ?? []).map((hz) => ({ ...hz }))
  const projectiles = prev.projectiles.map((p) => ({ ...p }))
  const decals = prev.decals.map((d) => ({ ...d }))
  const upgrades: Record<FieldUpgradeId, boolean> = { ...prev.upgrades }
  let reinforceCharges = prev.reinforceCharges
  let totalEldritchSlain = prev.totalEldritchSlain
  let bossesSlain = prev.bossesSlain ?? 0
  let totalHarvested = prev.totalHarvested
  let salvage = prev.salvage
  let seafUnlocked = prev.seafUnlocked
  let seafProgress = prev.seafProgress
  let refineryOverclocked = prev.refineryOverclocked
  let extractionArmed = prev.extractionArmed
  let medpadCalibrated = Boolean(prev.medpadCalibrated)
  let breachesCountered = prev.breachesCountered ?? 0
  let friendlyFireEnabled = prev.friendlyFireEnabled
  let tutorialMode = prev.tutorialMode
  let breachCooldownTicks = Math.max(0, prev.breachCooldownTicks - 1)
  let nextPatrolFrame = prev.nextPatrolFrame

  if (inputsBySeat[0]?.endTutorialMode && tutorialMode) {
    tutorialMode = false
    const h0 = units.find((u) => u.id === seats[0]?.heroUnitId)
    events.push({
      kind: 'pod-land',
      x: h0 ? h0.xFx >> 8 : sector.dropzone.x,
      y: h0 ? (h0.yFx >> 8) - 10 : sector.dropzone.y,
      text: 'LIVE DROP ENGAGED!',
    })
  }
  const campaignMission: CampaignMissionId = prev.campaignMission ?? 0
  const cm = getCampaignMission(campaignMission)
  const effectiveFriendlyFire = friendlyFireEnabled && !tutorialMode && (!cm || cm.sim.friendlyFire)

  if (inputsBySeat[0]?.toggleFriendlyFire) {
    friendlyFireEnabled = !friendlyFireEnabled
    const h0 = units.find((u) => u.id === seats[0]?.heroUnitId)
    events.push({
      kind: friendlyFireEnabled ? 'ff-warn' : 'pod-land',
      x: h0 ? h0.xFx >> 8 : sector.dropzone.x,
      y: h0 ? (h0.yFx >> 8) - 10 : sector.dropzone.y,
      text: friendlyFireEnabled ? 'FRIENDLY FIRE: ON' : 'FRIENDLY FIRE: OFF',
    })
  }

  const grantSeafToSquad = () => {
    if (seafUnlocked) return
    seafUnlocked = true
    seafProgress = 60
    const seafDef = STRATAGEM_BY_ID['seaf-barrage']
    for (const s of seats) {
      if (seafDef.maxUses !== null) s.usesLeft['seaf-barrage'] = seafDef.maxUses
    }
    const seafSt = structures.find((st) => st.kind === 'seaf')
    if (seafSt) {
      seafSt.team = 'ally'
      seafSt.captureProgress = 60
    }
    events.push({ kind: 'pod-land', x: sector.seafBattery.x, y: sector.seafBattery.y, text: 'BASTION ARTILLERY ONLINE!' })
  }

  const pushDecal = (kind: BattlefieldDecal['kind'], x: number, y: number) => {
    decals.push({ id: nextId++, kind, x, y })
    if (decals.length > MAX_DECALS) decals.shift()
  }

  const spawnEldritch = (kind: EldritchUnitKind, x: number, y: number) => {
    if (units.length >= MAX_UNITS) return
    const spec = ELDRITCH_SPECS[kind]
    let cx = Math.max(20, Math.min(WORLD_W - 20, x | 0))
    let cy = Math.max(20, Math.min(WORLD_H - 20, y | 0))
    if (!spec.isAir && !spec.isColossal) {
      const pt = snapWalkableSpawn(sector, cx, cy)
      cx = pt.x
      cy = pt.y
    }
    const isBoss = isColossalBossKind(kind)
    const bMeta = isBoss ? COLOSSAL_BOSS_META[kind] : null
    units.push({
      id: nextId++,
      team: 'eldritch',
      seatIndex: -1,
      kind,
      spriteId: enemySpriteFor(kind),
      twoLayer: spec.twoLayer,
      isAir: spec.isAir,
      isColossal: Boolean(spec.isColossal),
      armor: spec.armor,
      xFx: cx * FX,
      yFx: cy * FX,
      hp: spec.hp,
      maxHp: spec.hp,
      hullDir: 6,
      turretDir: 6,
      atkCd: 10,
      atkAnim: 0,
      hitFlash: 0,
      lastDamagedFrame: -999,
      empStunTicks: 0,
      markedTicks: 0,
      lifespanTicks: -1,
      orderXFx: -1,
      orderYFx: -1,
      ...(isBoss && bMeta
        ? {
            bossAbilityCd: 150,
            bossWindupTicks: 0,
            bossArmorBroken: false,
            ...(bMeta.shieldHp > 0
              ? { bossShieldHp: bMeta.shieldHp, bossMaxShieldHp: bMeta.shieldHp, bossShieldRegenDelay: 0 }
              : {}),
          }
        : {}),
    })
    if (isBoss && bMeta) {
      events.push({
        kind: 'explosion-lg',
        x: cx,
        y: cy,
        text: `APEX: ${bMeta.name}!`,
      })
    }
  }

  const countColossalBosses = () => units.reduce((acc, u) => acc + (u.hp > 0 && u.isColossal ? 1 : 0), 0)

  const trySpawnColossalBoss = (x: number, y: number, preferred?: ColossalBossId) => {
    if (cm && !cm.sim.boss) return false
    const cap = prev.threatLevel >= 3 ? 2 : 1
    if (countColossalBosses() >= cap) return false
    const [bA, bB] = front.bosses
    const hasA = units.some((u) => u.hp > 0 && u.kind === bA)
    const hasB = units.some((u) => u.hp > 0 && u.kind === bB)
    const kind: ColossalBossId =
      preferred ?? (hasA && !hasB ? bB : hasB && !hasA ? bA : ((rand() & 1) === 0 ? bA : bB))
    spawnEldritch(kind, x, y)
    return true
  }

  /** Apply damage to a unit, routing through S25 Aegis Prism Shield & S26 Sanctuary Tether first! */
  const applyUnitDamage = (target: (typeof units)[number], rawDmg: number, isEmp = false): number => {
    let dmg = Math.max(1, rawDmg)
    // S26 Astrolabe Monolith-Walker Sanctuary Tether: -35% damage taken to nearby non-colossal allies!
    if (target.team === 'eldritch' && !target.isColossal) {
      const tx = target.xFx >> 8
      const ty = target.yFx >> 8
      const tethered = units.some(
        (b) =>
          b.kind === 'S26' &&
          b.hp > 0 &&
          !b.bossArmorBroken &&
          b.empStunTicks <= 0 &&
          ((b.xFx >> 8) - tx) * ((b.xFx >> 8) - tx) + ((b.yFx >> 8) - ty) * ((b.yFx >> 8) - ty) <= 68 * 68,
      )
      if (tethered) dmg = Math.max(1, Math.floor((dmg * 65) / 100))
    }
    // S25 Zenith Tripod Aegis Prism Shield absorbs hits (EMP instantly shatters 100% of the shield!)
    // Continuous hull hits also reset shield regen delay so the tripod cannot regenerate mid-barrage.
    if (target.kind === 'S25') {
      target.bossShieldRegenDelay = 95
    }
    if ((target.bossShieldHp ?? 0) > 0) {
      if (isEmp) {
        target.bossShieldHp = 0
        events.push({ kind: 'emp-ring', x: target.xFx >> 8, y: (target.yFx >> 8) - 14, text: 'SHIELD SHATTERED!' })
      } else {
        const sh = target.bossShieldHp ?? 0
        if (sh >= dmg) {
          target.bossShieldHp = sh - dmg
          return 0
        }
        target.bossShieldHp = 0
        dmg -= sh
        events.push({ kind: 'emp-ring', x: target.xFx >> 8, y: (target.yFx >> 8) - 14, text: 'SHIELD DOWN!' })
      }
    }
    target.hp -= dmg
    return dmg
  }

  // 1. Process Seat Cooldowns, Eagle Strike Wing Rearms, Respawns, Proximity Redemptions & Stratagem Inputs!
  const rearmUpgradePct = upgrades['rearm-bay'] ? 75 : 100
  const overdriveHpBonus = upgrades['hero-overdrive'] ? 60 : 0
  const seatDirectMove: Array<readonly [number, number] | null> = seats.map(() => null)

  for (let sIdx = 0; sIdx < seats.length; sIdx++) {
    const seat = seats[sIdx]!
    const rigOccupied = isPassiveSlotOccupied({ units, beacons }, sIdx)
    const seatPassive = rigOccupied ? null : PASSIVE_BY_ID[seat.passive]
    const effectiveCdPct = Math.trunc(
      (((seatPassive?.cooldownPct ?? 100) * rearmUpgradePct * (seat.cruiserCooldownPct ?? 100)) / 10000),
    )
    const effectiveCalldownPct = seatPassive?.calldownPct ?? 100
    const effectiveBetweenPct = seatPassive?.betweenUsePct ?? 100

    for (const key of Object.keys(seat.cardCooldowns)) {
      const rem = (seat.cardCooldowns[key] ?? 0) - 1
      if (rem <= 0) delete seat.cardCooldowns[key]
      else seat.cardCooldowns[key] = rem
    }

    // Strike Wing (Eagle) Rearm countdown -> refills ALL Eagle Stratagem charges on completion!
    if (seat.wingRearmTicks > 0) {
      seat.wingRearmTicks--
      if (seat.wingRearmTicks === 0) {
        for (const sid of seat.loadout) {
          const sw = STRATAGEM_BY_ID[sid].strikeWing
          if (sw) {
            seat.wingCharges[sid] = sw.maxCharges
            delete seat.cardCooldowns[sid]
          }
        }
        if (!seat.isBot) {
          const h0 = units.find((u) => u.id === seat.heroUnitId)
          if (h0) events.push({ kind: 'pod-land', x: h0.xFx >> 8, y: h0.yFx >> 8, text: 'VALKYRIE WING REARMED' })
        }
      }
    }

    // Hero respawn via Reinforce pod
    const heroAlive = units.some((u) => u.id === seat.heroUnitId && u.hp > 0)
    if (!heroAlive) {
      if (seat.respawnTicks > 0) {
        seat.respawnTicks--
      } else if (reinforceCharges > 0) {
        reinforceCharges--
        const ch = CHASSIS_BY_ID[seat.chassis]
        const heroMaxHp = ch.maxHp + PASSIVE_BY_ID[seat.passive].bonusHp + overdriveHpBonus + (seat.cruiserBonusHp ?? 0)
        const anchor = ch.isAir
          ? units.find((u) => u.team === 'ally' && u.kind === 'hero' && u.hp > 0)
          : units.find((u) => u.team === 'ally' && u.kind === 'hero' && u.hp > 0 && !u.isAir)
        const rawRx = anchor ? (anchor.xFx >> 8) - 16 : sector.dropzone.x
        const rawRy = anchor ? (anchor.yFx >> 8) : sector.dropzone.y
        const respawnPt = ch.isAir
          ? { x: Math.max(20, Math.min(WORLD_W - 20, rawRx)), y: Math.max(20, Math.min(WORLD_H - 20, rawRy)) }
          : snapWalkableSpawn(sector, rawRx, rawRy, anchor ? anchor.xFx >> 8 : sector.dropzone.x, anchor ? anchor.yFx >> 8 : sector.dropzone.y)
        const rx = respawnPt.x
        const ry = respawnPt.y
        const hid = nextId++
        seat.heroUnitId = hid
        units.push({
          id: hid,
          team: 'ally',
          seatIndex: sIdx,
          kind: 'hero',
          spriteId: ch.spriteId,
          twoLayer: ch.twoLayer,
          isAir: ch.isAir,
          armor: ch.armor,
          xFx: Math.max(20, Math.min(WORLD_W - 20, rx)) * FX,
          yFx: Math.max(20, Math.min(WORLD_H - 20, ry)) * FX,
          hp: heroMaxHp,
          maxHp: heroMaxHp,
          hullDir: 2,
          turretDir: 2,
          atkCd: 6,
          atkAnim: 0,
          hitFlash: 0,
          lastDamagedFrame: prev.frame,
          empStunTicks: 0,
          markedTicks: 0,
          lifespanTicks: -1,
          orderXFx: -1,
          orderYFx: -1,
        })
        pushDecal('crater-sm', rx, ry)
        events.push({ kind: 'pod-land', x: rx, y: ry, text: 'REINFORCED' })
      }
    }

    const inp = seat.isBot
      ? tutorialMode
        ? EMPTY_INPUT
        : computeBotInput(prev, seat, sector)
      : (inputsBySeat[sIdx] ?? EMPTY_INPUT)

    // Manual Strike Wing (Eagle) Rearm during a quiet moment!
    if (inp.rearmWing && canManualRearmWing(seat)) {
      const rearmLen = Math.max(90, Math.trunc((EAGLE_REARM_TICKS * effectiveCdPct) / 100))
      seat.wingRearmTicks = rearmLen
      seat.wingRearmTotal = rearmLen
      for (const sid of seat.loadout) {
        if (STRATAGEM_BY_ID[sid].strikeWing) seat.wingCharges[sid] = 0
      }
      const h0 = units.find((u) => u.id === seat.heroUnitId)
      if (h0 && !seat.isBot) events.push({ kind: 'pod-land', x: h0.xFx >> 8, y: h0.yFx >> 8, text: 'VALKYRIE REARMING...' })
    }

    // Contextual Map Redemption, POI Terminals & Field Refinery Upgrades (any human seat!)
    if (!seat.isBot && inp.redeemAction) {
      const prox = getHeroProximityInfo(
        { seats, units, structures, seafUnlocked, phase: prev.phase, extractionArmed },
        sector,
        sIdx,
      )
      if (inp.redeemAction === 'activate-seaf' && prox.nearSeaf) {
        grantSeafToSquad()
      } else if (inp.redeemAction === 'activate-watchtower' && prox.nearWatchtower) {
        const wt = structures.find((st) => st.id === prox.nearWatchtower!.id)
        if (wt && wt.team !== 'ally') {
          wt.team = 'ally'
          wt.captureProgress = 60
          salvage += 25
          events.push({ kind: 'pod-land', x: wt.x, y: wt.y, text: 'WATCHTOWER ONLINE (+25)' })
        }
      } else if (inp.redeemAction === 'refinery-overclock' && prox.nearRefinery && !refineryOverclocked) {
        refineryOverclocked = true
        salvage += 40
        totalHarvested += 30
        events.push({ kind: 'pod-land', x: sector.refineryPad.x, y: sector.refineryPad.y, text: 'REFINERY SURGE +40!' })
      } else if (inp.redeemAction === 'arm-hellbomb' && prox.nearMonolith) {
        const hbDef = STRATAGEM_BY_ID['hellbomb-nuke']
        if ((seat.cardCooldowns['hellbomb-nuke'] ?? 0) <= 0) {
          seat.cardCooldowns['hellbomb-nuke'] = Math.max(90, Math.trunc((hbDef.cooldownTicks * effectiveCdPct) / 100))
          seat.stratagemsDropped++
          const fastFuse = 75
          beacons.push({
            id: nextId++,
            seatIndex: sIdx,
            stratagemId: 'hellbomb-nuke',
            x: prox.nearMonolith.x,
            y: prox.nearMonolith.y,
            ticksLeft: fastFuse,
            totalTicks: fastFuse,
            radiusPx: hbDef.radiusPx,
          })
          events.push({
            kind: 'ff-warn',
            x: prox.nearMonolith.x,
            y: prox.nearMonolith.y - 10,
            text: 'BREACHER ARMED — CLEAR OUT!',
          })
        }
      } else if (inp.redeemAction === 'activate-extraction' && prox.nearExtractionPad) {
        extractionArmed = true
        events.push({ kind: 'pod-land', x: sector.extractionPad.x, y: sector.extractionPad.y, text: 'SHUTTLE INBOUND — HOLD PAD!' })
      } else if (inp.redeemAction === 'activate-medpad' && prox.nearMedpad && prox.nearMedpad.ready) {
        const mp = structures.find((st) => st.id === prox.nearMedpad!.id)
        if (mp) {
          mp.atkCd = 450
          const firstTime = !medpadCalibrated
          if (firstTime) {
            medpadCalibrated = true
            reinforceCharges += 1
          }
          for (const u of units) {
            if (u.team !== 'ally' || u.hp <= 0) continue
            const dx = (u.xFx >> 8) - mp.x
            const dy = (u.yFx >> 8) - mp.y
            if (dx * dx + dy * dy <= 96 * 96) u.hp = Math.min(u.maxHp, u.hp + 120)
          }
          events.push({ kind: 'pod-land', x: mp.x, y: mp.y, text: firstTime ? 'MED-BAY ONLINE (+1 REINF)!' : 'NANO-HEAL SURGE!' })
        }
      } else if (inp.redeemAction === 'rebuild-harvester' && prox.nearDownedNode && salvage >= HARVESTER_REBUILD_COST) {
        const hero0 = units.find((u) => u.id === seat.heroUnitId && u.hp > 0)
        const h0x = hero0 ? hero0.xFx >> 8 : sector.dropzone.x
        const h0y = hero0 ? hero0.yFx >> 8 : sector.dropzone.y
        const missingIdx = sector.resourceNodes.findIndex(
          (node, idx) =>
            !units.some((u) => u.kind === 'harvester' && u.hp > 0 && u.homeNodeIndex === idx) &&
            (h0x - node.x) * (h0x - node.x) + (h0y - node.y) * (h0y - node.y) <= 48 * 48,
        )
        if (missingIdx >= 0) {
          salvage -= HARVESTER_REBUILD_COST
          const rn = sector.resourceNodes[missingIdx]!
          const harvHp = upgrades['harvester-mk2'] ? 360 : 260
          const harvPt = snapWalkableSpawn(sector, rn.x - 10, rn.y + 8, rn.x, rn.y)
          units.push({
            id: nextId++,
            team: 'ally',
            seatIndex: 0,
            kind: 'harvester',
            spriteId: 'V02',
            twoLayer: false,
            isAir: false,
            armor: 'medium',
            xFx: harvPt.x * FX,
            yFx: harvPt.y * FX,
            hp: harvHp,
            maxHp: harvHp,
            hullDir: 2,
            turretDir: 2,
            atkCd: 0,
            atkAnim: 0,
            hitFlash: 0,
            lastDamagedFrame: -999,
            empStunTicks: 0,
            markedTicks: 0,
            lifespanTicks: -1,
            orderXFx: -1,
            orderYFx: -1,
            homeNodeIndex: missingIdx,
            carryResources: 0,
            miningTicks: 0,
          })
          events.push({ kind: 'pod-land', x: rn.x, y: rn.y, text: 'HARVESTER DEPLOYED' })
        }
      } else if (prox.nearRefinery) {
        const upgMap: Partial<Record<RedeemActionId, FieldUpgradeId>> = {
          'upgrade-harvester': 'harvester-mk2',
          'upgrade-rearm': 'rearm-bay',
          'upgrade-overdrive': 'hero-overdrive',
        }
        const upgId = upgMap[inp.redeemAction]
        if (upgId && !upgrades[upgId]) {
          const uDef = UPGRADE_BY_ID[upgId]
          if (salvage >= uDef.cost) {
            salvage -= uDef.cost
            upgrades[upgId] = true
            if (upgId === 'harvester-mk2') {
              for (const u of units) {
                if (u.kind === 'harvester' && u.hp > 0) {
                  u.maxHp = 360
                  u.hp = 360
                }
              }
            } else if (upgId === 'hero-overdrive') {
              for (const u of units) {
                if (u.kind === 'hero' && u.hp > 0) {
                  u.maxHp += 60
                  u.hp = Math.min(u.maxHp, u.hp + 60)
                }
              }
            }
            events.push({ kind: 'pod-land', x: sector.refineryPad.x, y: sector.refineryPad.y, text: `${uDef.name.toUpperCase()}!` })
          }
        }
      }
    }

    // Direct Casual-MOBA Movement (WASD / Mobile Virtual Thumbstick — integer vector [-127..127])
    const mdx = Math.max(-127, Math.min(127, (inp.moveDirX ?? 0) | 0))
    const mdy = Math.max(-127, Math.min(127, (inp.moveDirY ?? 0) | 0))
    if (mdx !== 0 || mdy !== 0) {
      seatDirectMove[sIdx] = [mdx, mdy]
      const hero = units.find((u) => u.id === seat.heroUnitId)
      if (hero) {
        // Direct steering overrides any stale click-move waypoint immediately!
        hero.orderXFx = -1
        hero.orderYFx = -1
        seat.rallyX = hero.xFx >> 8
        seat.rallyY = hero.yFx >> 8
      }
    } else if (inp.moveX >= 0 && inp.moveY >= 0) {
      // Tap / Right-Click MOBA March Hero Commander
      const mx = Math.max(16, Math.min(WORLD_W - 16, inp.moveX | 0))
      const my = Math.max(16, Math.min(WORLD_H - 16, inp.moveY | 0))
      seat.rallyX = mx
      seat.rallyY = my
      const hero = units.find((u) => u.id === seat.heroUnitId)
      if (hero) {
        hero.orderXFx = mx * FX
        hero.orderYFx = my * FX
      }
    }

    // Helldivers Stratagem Beacon Throw (Loadout 1..4 OR Special Mission/Location Stratagem via playSpecialId / slot 5!)
    const specialSid: StratagemId | null =
      inp.playSpecialId && inp.playSpecialId.length > 0
        ? inp.playSpecialId
        : inp.playCardSlot === 5 && seafUnlocked
          ? 'seaf-barrage'
          : null
    const loadoutSid: StratagemId | null =
      !specialSid && inp.playCardSlot >= 1 && inp.playCardSlot <= seat.loadout.length
        ? (seat.loadout[inp.playCardSlot - 1] ?? null)
        : null
    const castSid = specialSid ?? loadoutSid

    if (castSid) {
      const def = STRATAGEM_BY_ID[castSid]
      if (!def) continue
      const cd = seat.cardCooldowns[castSid] ?? 0
      const uses = def.maxUses !== null ? (seat.usesLeft[castSid] ?? 0) : 1
      const wingLeft = def.strikeWing ? (seat.wingCharges[castSid] ?? 0) : 1
      const wingBusy = Boolean(def.strikeWing && seat.wingRearmTicks > 0)

      // Strict allowlist for non-loadout Special Stratagems (prevents arbitrary playSpecialId casts!)
      let specialAllowed = !specialSid
      let locationZone: { readonly x: number; readonly y: number; readonly radiusPx: number } | null = null
      if (specialSid === 'seaf-barrage') {
        specialAllowed = seafUnlocked
      } else if (specialSid === 'hellbomb-nuke') {
        const prox = !seat.isBot
          ? getHeroProximityInfo({ seats, units, structures, seafUnlocked, phase: prev.phase, extractionArmed }, sector, sIdx)
          : null
        locationZone = prox?.nearMonolith ?? null
        specialAllowed = locationZone !== null
      }

      if (specialAllowed && cd <= 0 && uses > 0 && wingLeft > 0 && !wingBusy) {
        // Clamp target deterministically inside Hero Commander's live Stratagem throw/summon range (and location zone if applicable)!
        const throwInfo = resolveHeroThrowInfo({ seats, units, beacons }, sIdx, sector, castSid)
        let clamped = clampStratagemTarget(
          throwInfo.originX,
          throwInfo.originY,
          inp.targetX,
          inp.targetY,
          throwInfo.rangePx,
          WORLD_W,
          WORLD_H,
        )
        if (locationZone) {
          clamped = clampStratagemTarget(
            locationZone.x,
            locationZone.y,
            clamped.x,
            clamped.y,
            locationZone.radiusPx,
            WORLD_W,
            WORLD_H,
          )
        }
        const tx = clamped.x
        const ty = clamped.y

        // Reject casts targeting unexplored Fog of War (raw aim OR clamped landing) without spending charges/cooldowns!
        if (!isWorldPxExplored(prev, inp.targetX, inp.targetY) || !isWorldPxExplored(prev, tx, ty)) {
          if (sIdx === 0) {
            events.push({ kind: 'ff-warn', x: tx, y: ty - 8, text: 'UNEXPLORED — SCOUT FIRST!' })
          }
          continue
        }

        seat.stratagemsDropped++
        if (def.maxUses !== null) {
          seat.usesLeft[castSid] = Math.max(0, uses - 1)
        }
        if (def.strikeWing) {
          const remCharges = Math.max(0, wingLeft - 1)
          seat.wingCharges[castSid] = remCharges
          seat.cardCooldowns[castSid] = Math.max(
            30,
            Math.trunc((def.strikeWing.betweenUseTicks * effectiveBetweenPct) / 100),
          )
          // Auto-trigger Strike Wing Rearm when ALL Eagle stratagems in this loadout hit 0 charges!
          const anyWingLeft = seat.loadout.some((id) => {
            const sw = STRATAGEM_BY_ID[id].strikeWing
            return sw ? (seat.wingCharges[id] ?? 0) > 0 : false
          })
          if (!anyWingLeft) {
            const rearmLen = Math.max(90, Math.trunc((def.strikeWing.rearmTicks * effectiveCdPct) / 100))
            seat.wingRearmTicks = rearmLen
            seat.wingRearmTotal = rearmLen
          }
        } else {
          seat.cardCooldowns[castSid] = Math.max(60, Math.trunc((def.cooldownTicks * effectiveCdPct) / 100))
        }

        const calldown = Math.max(15, Math.trunc((def.calldownTicks * effectiveCalldownPct) / 100))
        beacons.push({
          id: nextId++,
          seatIndex: sIdx,
          stratagemId: castSid,
          x: tx,
          y: ty,
          ticksLeft: calldown,
          totalTicks: calldown,
          radiusPx: def.radiusPx,
        })
        events.push({
          kind: 'stratagem-cast',
          stratagemId: castSid,
          x: tx,
          y: ty,
          fromX: throwInfo.originX,
          fromY: throwInfo.originY,
        })
        if (castSid === 'hellbomb-nuke') {
          events.push({ kind: 'ff-warn', x: tx, y: ty - 12, text: 'BREACHER ARMED — CLEAR!' })
        }
      }
    }
  }

  // 2. Resolve Orbital Stratagem Beacons!
  const remainingBeacons: StratagemBeacon[] = []
  for (const b of beacons) {
    const left = b.ticksLeft - 1
    if (left > 0) {
      remainingBeacons.push({ ...b, ticksLeft: left })
      continue
    }
    const def = STRATAGEM_BY_ID[b.stratagemId]
    const seat = seats[b.seatIndex]

    if (
      b.stratagemId === 'micro-nova' ||
      b.stratagemId === 'cluster-airburst' ||
      b.stratagemId === 'seaf-barrage' ||
      b.stratagemId === 'hellbomb-nuke'
    ) {
      const r2 = def.radiusPx * def.radiusPx
      pushDecal(b.stratagemId === 'cluster-airburst' ? 'crater-sm' : 'crater-lg', b.x, b.y)
      events.push({
        kind: b.stratagemId === 'cluster-airburst' ? 'explosion-lg' : 'nova-blast',
        stratagemId: b.stratagemId,
        x: b.x,
        y: b.y,
        radius: def.radiusPx,
        ...(b.stratagemId === 'hellbomb-nuke' ? { text: 'BREACHER DETONATED!' } : {}),
      })

      for (const u of units) {
        if (u.hp <= 0) continue
        const dx = (u.xFx >> 8) - b.x
        const dy = (u.yFx >> 8) - b.y
        if (dx * dx + dy * dy > r2) continue
        const mult = armorDamagePercent(def.armorPen, u.armor)
        const dmg = Math.floor((def.damage * mult) / 100)
        if (u.team === 'ally') {
          if (effectiveFriendlyFire && def.friendlyFire === 'lethal') {
            u.hp -= Math.floor((dmg * 65) / 100)
            u.hitFlash = 8
            u.lastDamagedFrame = prev.frame
            if (seat) seat.friendlyFireHits++
            events.push({ kind: 'ff-warn', x: u.xFx >> 8, y: (u.yFx >> 8) - 10, text: 'FRIENDLY FIRE!' })
          }
        } else {
          const markBoost = u.markedTicks > 0 ? 125 : 100
          const dealt = applyUnitDamage(u, Math.floor((dmg * markBoost) / 100))
          u.hitFlash = 8
          // Heavy siege ordnance cracks Colossal Boss carapace (once any energy shield is down!)
          if (u.isColossal && !u.bossArmorBroken && def.armorPen === 'siege' && (u.bossShieldHp ?? 0) <= 0 && dealt > 0) {
            u.bossArmorBroken = true
            u.armor = 'medium'
            u.bossWindupTicks = 0
            events.push({ kind: 'explosion-sm', x: u.xFx >> 8, y: (u.yFx >> 8) - 16, text: 'CARAPACE CRACKED!' })
          }
          if (u.hp <= 0 && seat) seat.kills++
        }
      }
      for (const st of structures) {
        if (st.destroyed || st.team !== 'eldritch') continue
        const dx = st.x - b.x
        const dy = st.y - b.y
        if (dx * dx + dy * dy <= (def.radiusPx + 14) * (def.radiusPx + 14)) {
          st.hp -= Math.floor((def.damage * armorDamagePercent(def.armorPen, st.armor)) / 100)
        }
      }
      // Overkill purges Risen Protocol husks!
      for (const h of husks) {
        const dx = h.x - b.x
        const dy = h.y - b.y
        if (dx * dx + dy * dy <= r2) h.hp = 0
      }
    } else if (b.stratagemId === 'railcannon') {
      // Pinpoint auto-lock prioritizing Colossal Boss Walkers & heaviest armored targets within 72px!
      let bestU: (typeof units)[number] | null = null
      let bestSt: (typeof structures)[number] | null = null
      let bestScore = 0
      for (const u of units) {
        if (u.team !== 'eldritch' || u.hp <= 0) continue
        const dx = (u.xFx >> 8) - b.x
        const dy = (u.yFx >> 8) - b.y
        const lockR = u.isColossal ? 72 : 56
        const score = u.hp + (u.isColossal ? 4000 : 0)
        if (dx * dx + dy * dy <= lockR * lockR && score > bestScore) {
          bestScore = score
          bestU = u
        }
      }
      for (const st of structures) {
        if (st.team !== 'eldritch' || st.destroyed) continue
        const dx = st.x - b.x
        const dy = st.y - b.y
        if (dx * dx + dy * dy <= 56 * 56 && st.hp > bestScore) {
          bestScore = st.hp
          bestU = null
          bestSt = st
        }
      }
      const lx = bestU ? bestU.xFx >> 8 : bestSt ? bestSt.x : b.x
      const ly = bestU ? bestU.yFx >> 8 : bestSt ? bestSt.y : b.y
      if (bestU) {
        const bonus = bestU.isColossal ? Math.floor((def.damage * 135) / 100) : def.damage
        const dealt = applyUnitDamage(bestU, bonus)
        bestU.hitFlash = 10
        if (bestU.isColossal && !bestU.bossArmorBroken && (bestU.bossShieldHp ?? 0) <= 0 && dealt > 0) {
          bestU.bossArmorBroken = true
          bestU.armor = 'medium'
          bestU.bossWindupTicks = 0
          events.push({ kind: 'explosion-sm', x: lx, y: ly - 16, text: 'WEAKPOINT EXPOSED!' })
        }
        if (bestU.hp <= 0 && seat) seat.kills++
      } else if (bestSt) {
        bestSt.hp -= def.damage
      }
      pushDecal('scorch', lx, ly)
      events.push({ kind: 'rail-beam', stratagemId: 'railcannon', x: lx, y: ly, radius: def.radiusPx })
    } else if (b.stratagemId === 'emp-dome') {
      const r2 = def.radiusPx * def.radiusPx
      events.push({ kind: 'emp-ring', stratagemId: 'emp-dome', x: b.x, y: b.y, radius: def.radiusPx })
      for (const u of units) {
        const dx = (u.xFx >> 8) - b.x
        const dy = (u.yFx >> 8) - b.y
        if (dx * dx + dy * dy <= r2 && u.team === 'eldritch') {
          u.empStunTicks = Math.max(u.empStunTicks, 6 * SIM_TICK_RATE)
          applyUnitDamage(u, def.damage, true)
          u.hitFlash = 6
        }
      }
      for (const h of husks) {
        const dx = h.x - b.x
        const dy = h.y - b.y
        if (dx * dx + dy * dy <= r2) h.ticksLeft += 6 * SIM_TICK_RATE
      }
    } else if (b.stratagemId === 'autocannon-pod' || b.stratagemId === 'tesla-spire') {
      pushDecal('crater-sm', b.x, b.y)
      events.push({ kind: 'pod-land', stratagemId: b.stratagemId, x: b.x, y: b.y, radius: def.radiusPx })
      // Drop-pod crush damage directly underneath (crushes allies too when Friendly Fire is ON!)
      for (const u of units) {
        if (u.hp <= 0) continue
        if (u.team === 'ally' && !effectiveFriendlyFire) continue
        const dx = (u.xFx >> 8) - b.x
        const dy = (u.yFx >> 8) - b.y
        if (dx * dx + dy * dy <= 12 * 12) {
          applyUnitDamage(u, u.team === 'ally' ? 95 : def.damage)
          u.hitFlash = 8
          u.lastDamagedFrame = prev.frame
          if (u.team === 'ally') {
            if (seat) seat.friendlyFireHits++
            events.push({ kind: 'ff-warn', x: u.xFx >> 8, y: (u.yFx >> 8) - 10, text: 'POD CRUSH!' })
          }
        }
      }
      const podPt = snapWalkableSpawn(sector, b.x, b.y)
      units.push({
        id: nextId++,
        team: 'ally',
        seatIndex: b.seatIndex,
        kind: b.stratagemId === 'tesla-spire' ? 'tesla' : 'turret',
        spriteId: b.stratagemId === 'tesla-spire' ? 'S16' : 'V16',
        twoLayer: b.stratagemId === 'autocannon-pod',
        isAir: false,
        armor: 'medium',
        xFx: podPt.x * FX,
        yFx: podPt.y * FX,
        hp: 210,
        maxHp: 210,
        hullDir: 2,
        turretDir: 2,
        atkCd: 6,
        atkAnim: 0,
        hitFlash: 0,
        lastDamagedFrame: -999,
        empStunTicks: 0,
        markedTicks: 0,
        lifespanTicks: 35 * SIM_TICK_RATE,
        orderXFx: -1,
        orderYFx: -1,
      })
    } else if (b.stratagemId === 'marine-pod') {
      pushDecal('crater-sm', b.x, b.y)
      events.push({ kind: 'pod-land', stratagemId: 'marine-pod', x: b.x, y: b.y, radius: def.radiusPx, text: '+3 TROOPERS' })
      // Incoming drop pod crushes anyone standing directly on the beacon!
      for (const u of units) {
        if (u.hp <= 0) continue
        if (u.team === 'ally' && !effectiveFriendlyFire) continue
        const dx = (u.xFx >> 8) - b.x
        const dy = (u.yFx >> 8) - b.y
        if (dx * dx + dy * dy <= 11 * 11) {
          applyUnitDamage(u, 85)
          u.hitFlash = 8
          u.lastDamagedFrame = prev.frame
          if (u.team === 'ally') {
            if (seat) seat.friendlyFireHits++
            events.push({ kind: 'ff-warn', x: u.xFx >> 8, y: (u.yFx >> 8) - 10, text: 'POD CRUSH!' })
          }
        }
      }
      for (const [ox, oy] of [[-8, -6], [8, -6], [0, 8]] as const) {
        if (units.length < MAX_UNITS) {
          const trPt = snapWalkableSpawn(sector, b.x + ox, b.y + oy, b.x, b.y)
          units.push({
            id: nextId++,
            team: 'ally',
            seatIndex: b.seatIndex,
            kind: 'trooper',
            spriteId: 'V04',
            twoLayer: false,
            isAir: false,
            armor: 'light',
            xFx: trPt.x * FX,
            yFx: trPt.y * FX,
            hp: 80,
            maxHp: 80,
            hullDir: 2,
            turretDir: 2,
            atkCd: 5,
            atkAnim: 0,
            hitFlash: 0,
            lastDamagedFrame: -999,
            empStunTicks: 0,
            markedTicks: 0,
            lifespanTicks: -1,
            orderXFx: -1,
            orderYFx: -1,
          })
        }
      }
    } else if (b.stratagemId === 'tank-airlift') {
      pushDecal('crater-sm', b.x, b.y)
      events.push({ kind: 'pod-land', stratagemId: 'tank-airlift', x: b.x, y: b.y, radius: def.radiusPx, text: 'SIEGE TANK' })
      const tankPt = snapWalkableSpawn(sector, b.x, b.y)
      units.push({
        id: nextId++,
        team: 'ally',
        seatIndex: b.seatIndex,
        kind: 'tank',
        spriteId: 'V16',
        twoLayer: true,
        isAir: false,
        armor: 'heavy',
        xFx: tankPt.x * FX,
        yFx: tankPt.y * FX,
        hp: 360,
        maxHp: 360,
        hullDir: 2,
        turretDir: 2,
        atkCd: 8,
        atkAnim: 0,
        hitFlash: 0,
        lastDamagedFrame: -999,
        empStunTicks: 0,
        markedTicks: 0,
        lifespanTicks: 45 * SIM_TICK_RATE,
        orderXFx: -1,
        orderYFx: -1,
      })
    } else if (b.stratagemId === 'recon-flare') {
      flares.push({ id: nextId++, x: b.x, y: b.y, ticksLeft: 18 * SIM_TICK_RATE })
      events.push({ kind: 'flare-pop', stratagemId: 'recon-flare', x: b.x, y: b.y, radius: def.radiusPx, text: 'RECON FLARE!' })
      for (const u of units) {
        if (u.team !== 'eldritch') continue
        const dx = (u.xFx >> 8) - b.x
        const dy = (u.yFx >> 8) - b.y
        if (dx * dx + dy * dy <= 115 * 115) u.markedTicks = 18 * SIM_TICK_RATE
      }
    } else if (b.stratagemId === 'nano-repair') {
      reinforceCharges = Math.min(8, reinforceCharges + 1)
      events.push({ kind: 'pod-land', stratagemId: 'nano-repair', x: b.x, y: b.y, radius: def.radiusPx, text: 'HEALED +1 REF' })
      const r2 = def.radiusPx * def.radiusPx
      for (const u of units) {
        if (u.team !== 'ally') continue
        const dx = (u.xFx >> 8) - b.x
        const dy = (u.yFx >> 8) - b.y
        if (dx * dx + dy * dy <= r2) u.hp = Math.min(u.maxHp, u.hp + 140)
      }
    }
  }

  // 3. Structures: Watchtower capture, Medpad heal, Obelisk defense, Monolith Eldritch spawning!
  let monolithsAlive = 0
  for (const st of structures) {
    if (st.destroyed) continue
    if (st.hp <= 0) {
      st.destroyed = true
      pushDecal('crater-lg', st.x, st.y)
      if (st.kind === 'monolith') {
        totalHarvested += 45
        salvage += 45
      }
      events.push({
        kind: st.kind === 'monolith' ? 'monolith-down' : 'explosion-lg',
        x: st.x,
        y: st.y,
        text: st.kind === 'monolith' ? 'MONOLITH PURGED +45 RES!' : undefined,
      })
      if (st.kind === 'monolith' && !tutorialMode) {
        trySpawnColossalBoss(st.x + 24, st.y)
      }
      continue
    }

    if (st.kind === 'monolith') {
      monolithsAlive++
      if (tutorialMode) continue
      st.spawnCd--
      if (st.spawnCd <= 0) {
        const threat = prev.threatLevel
        st.spawnCd = threat === 3 ? 135 : threat === 2 ? 175 : 220
        // Spawn a themed Eldritch + Undead wave around this Monolith
        const packSize = threat === 3 ? 4 : 3
        for (let i = 0; i < packSize; i++) {
          const r = rand() % 100
          const kind: 'E01' | 'E02' | 'E03' | 'E04' | 'E05' | 'E06' | 'E07' | 'E08' =
            threat === 3 && i === 0 && r < 35
              ? 'E08'
              : threat >= 2 && i === 0 && r < 45
                ? 'E07'
                : r < 32
                  ? 'E01'
                  : r < 52
                    ? 'E02'
                    : r < 70
                      ? 'E03'
                      : r < 82
                        ? 'E04'
                        : r < 92
                          ? 'E05'
                          : 'E06'
          const ox = ((rand() % 40) | 0) - 20
          const oy = ((rand() % 32) | 0) - 16
          spawnEldritch(kind, st.x + ox, st.y + oy)
        }
      }
    } else if (st.kind === 'obelisk') {
      st.atkCd = Math.max(0, st.atkCd - 1)
      if (st.atkCd <= 0) {
        const target = units.find(
          (u) =>
            u.team === 'ally' &&
            u.hp > 0 &&
            ((u.xFx >> 8) - st.x) * ((u.xFx >> 8) - st.x) + ((u.yFx >> 8) - st.y) * ((u.yFx >> 8) - st.y) <= 95 * 95,
        )
        if (target) {
          st.atkCd = 36
          target.hp -= 16
          target.hitFlash = 6
          target.lastDamagedFrame = prev.frame
          projectiles.push({
            id: nextId++,
            team: 'eldritch',
            kind: 'void-lance',
            xFx: st.x * FX,
            yFx: (st.y - 10) * FX,
            txFx: target.xFx,
            tyFx: target.yFx,
            vxFx: 0,
            vyFx: 0,
            ticksLeft: 6,
            damage: 0,
            armorPen: 'medium',
            color: '#2df0b8',
            overkillsHusk: false,
          })
        }
      }
    } else if (st.kind === 'medpad') {
      if (st.atkCd > 0) st.atkCd--
      if (prev.frame % 15 === 0) {
        for (const u of units) {
          if (u.team !== 'ally' || u.hp <= 0) continue
          const dx = (u.xFx >> 8) - st.x
          const dy = (u.yFx >> 8) - st.y
          if (dx * dx + dy * dy <= 28 * 28) u.hp = Math.min(u.maxHp, u.hp + 12)
        }
      }
    }
  }

  // Threat level escalates as Resources are gathered or Monoliths fall (1 -> 2 -> 3), clamped by campaign mission
  const totalMonos = structures.filter((s) => s.kind === 'monolith').length || sector.monolithSpawns.length
  const purged = Math.max(0, totalMonos - monolithsAlive)
  const rawThreat: 1 | 2 | 3 =
    purged >= 2 || totalHarvested >= 200 ? 3 : purged === 1 || totalHarvested >= 100 ? 2 : 1
  const threatLevel: 1 | 2 | 3 = cm ? (Math.min(rawThreat, cm.sim.maxThreat) as 1 | 2 | 3) : rawThreat

  // 3b. Wandering Midfield Patrols & Active Rift Breach Showdown Waves!
  if (!tutorialMode && (!cm || cm.sim.patrols) && prev.phase === 'active' && monolithsAlive > 0 && prev.frame >= nextPatrolFrame && sector.patrolRoutes.length > 0) {
    const patrolInterval = threatLevel === 3 ? 16 * SIM_TICK_RATE : threatLevel === 2 ? 20 * SIM_TICK_RATE : 24 * SIM_TICK_RATE
    nextPatrolFrame = prev.frame + patrolInterval
    const livePatrolUnits = units.filter((u) => u.team === 'eldritch' && u.hp > 0 && u.patrolRouteIdx !== undefined).length
    if (livePatrolUnits < 6 && units.length < MAX_UNITS - 6) {
      const routeIdx = (Math.floor(prev.frame / 180) + (rand() % sector.patrolRoutes.length)) % sector.patrolRoutes.length
      const route = sector.patrolRoutes[routeIdx]!
      const wp0 = route[0]!
      const comp: ReadonlyArray<'E04' | 'E01' | 'E02' | 'E03'> =
        threatLevel >= 2 ? ['E04', 'E03', 'E01', 'E02'] : ['E04', 'E01', 'E02']
      for (let pi = 0; pi < comp.length; pi++) {
        const k = comp[pi]!
        const spec = ELDRITCH_SPECS[k]
        const ox = ((pi % 2) * 14) - 7
        const oy = (pi >> 1) * 12 - 6
        const patPt = spec.isAir
          ? { x: Math.max(20, Math.min(WORLD_W - 20, wp0.x + ox)), y: Math.max(20, Math.min(WORLD_H - 20, wp0.y + oy)) }
          : snapWalkableSpawn(sector, wp0.x + ox, wp0.y + oy, wp0.x, wp0.y)
        units.push({
          id: nextId++,
          team: 'eldritch',
          seatIndex: -1,
          kind: k,
          spriteId: enemySpriteFor(k),
          twoLayer: spec.twoLayer,
          isAir: spec.isAir,
          armor: spec.armor,
          xFx: patPt.x * FX,
          yFx: patPt.y * FX,
          hp: spec.hp,
          maxHp: spec.hp,
          hullDir: 6,
          turretDir: 6,
          atkCd: 14,
          atkAnim: 0,
          hitFlash: 0,
          lastDamagedFrame: -999,
          empStunTicks: 0,
          markedTicks: 0,
          lifespanTicks: -1,
          orderXFx: -1,
          orderYFx: -1,
          patrolRouteIdx: routeIdx,
          patrolWpIdx: 1 % route.length,
          patrolAlerted: false,
        })
      }
    }
  }

  // Step active Rift Breaches (escalated combat showdown waves!)
  const remainingBreaches: ActiveBreach[] = []
  for (const br of breaches) {
    const nextT = br.nextWaveTicks - 1
    if (nextT > 0) {
      remainingBreaches.push({ ...br, nextWaveTicks: nextT })
      continue
    }
    const waveNum = br.totalWaves - br.wavesRemaining + 1
    const waveKinds: ReadonlyArray<'E01' | 'E02' | 'E03' | 'E04' | 'E05' | 'E07' | 'E08'> =
      waveNum === 1
        ? ['E01', 'E01', 'E02', 'E02']
        : waveNum === 2
          ? threatLevel >= 2
            ? ['E03', 'E03', 'E04', 'E05']
            : ['E01', 'E03', 'E03', 'E02']
          : threatLevel === 3
            ? ['E08', 'E03', 'E01']
            : ['E07', 'E01', 'E02']
    for (let wi = 0; wi < waveKinds.length; wi++) {
      const ox = ((rand() % 28) | 0) - 14
      const oy = ((rand() % 24) | 0) - 12
      spawnEldritch(waveKinds[wi]!, br.x + ox, br.y + oy)
    }
    // Final wave of a Threat 2-3 Rift Breach can summon a Colossal Boss Walker!
    if (waveNum >= br.totalWaves && threatLevel >= 2) {
      trySpawnColossalBoss(br.x, br.y)
    }
    events.push({ kind: 'explosion-lg', x: br.x, y: br.y })
    const leftWaves = br.wavesRemaining - 1
    if (leftWaves > 0) {
      remainingBreaches.push({ ...br, wavesRemaining: leftWaves, nextWaveTicks: 4 * SIM_TICK_RATE })
    } else {
      breachesCountered++
      if (breachesCountered === 1) salvage += 35
      events.push({ kind: 'pod-land', x: br.x, y: br.y, text: breachesCountered === 1 ? 'BREACH SEALED (+35)!' : 'BREACH SEALED!' })
    }
  }

  // Extraction phase unlocks once the mission's Primary Objective steps are complete!
  let phase: MatchPhase = prev.phase
  let extractTicksLeft = prev.extractTicksLeft
  if (
    !tutorialMode &&
    phase === 'active' &&
    isPrimaryReadyForExtraction(
      {
        seed: prev.seed,
        phase,
        campaignMission,
        totalEldritchSlain,
        totalHarvested,
        resourceQuota: prev.resourceQuota,
        monolithsRemaining: monolithsAlive,
        seafUnlocked,
        refineryOverclocked,
        extractionArmed,
        medpadCalibrated,
        breachesCountered,
        structures,
        units,
      },
      sector,
    )
  ) {
    phase = 'extracting'
    if (cm && !cm.sim.requireExtractionTerminal) {
      extractionArmed = true
      events.push({ kind: 'pod-land', x: sector.extractionPad.x, y: sector.extractionPad.y, text: 'HOLD EXTRACTION PAD!' })
    } else {
      events.push({ kind: 'pod-land', x: sector.extractionPad.x, y: sector.extractionPad.y, text: 'CALL EXTRACTION SHUTTLE!' })
    }
  }
  if (phase === 'extracting') {
    const heroOnPad = units.some(
      (u) =>
        u.team === 'ally' &&
        u.kind === 'hero' &&
        u.hp > 0 &&
        ((u.xFx >> 8) - sector.extractionPad.x) * ((u.xFx >> 8) - sector.extractionPad.x) +
          ((u.yFx >> 8) - sector.extractionPad.y) * ((u.yFx >> 8) - sector.extractionPad.y) <=
          48 * 48,
    )
    if (extractionArmed && heroOnPad) {
      extractTicksLeft = Math.max(0, extractTicksLeft - 1)
      if (extractTicksLeft === 0) {
        phase = 'victory'
      }
    }
    // Extraction counter-assault waves from map edges (+ 1 Colossal Boss Walker climax!)
    if (extractionArmed && prev.frame % 110 === 0) {
      spawnEldritch('E01', sector.extractionPad.x + 110, sector.extractionPad.y - 40)
      spawnEldritch('E03', sector.extractionPad.x + 110, sector.extractionPad.y + 40)
      if (prev.frame % 330 === 0) {
        if (!trySpawnColossalBoss(sector.extractionPad.x + 130, sector.extractionPad.y)) {
          spawnEldritch('E08', sector.extractionPad.x + 120, sector.extractionPad.y)
        }
      } else {
        spawnEldritch(prev.frame % 220 === 0 ? 'E08' : 'E05', sector.extractionPad.x + 120, sector.extractionPad.y)
      }
    }
  }

  // 4. Units: Movement, Tethering, Targeting, Combat, Tesla Friendly Fire!
  for (const u of units) {
    if (u.hp <= 0) continue
    if (u.atkCd > 0) u.atkCd--
    if (u.atkAnim > 0) u.atkAnim--
    if (u.hitFlash > 0) u.hitFlash--
    if (u.markedTicks > 0) u.markedTicks--
    if (u.lifespanTicks > 0) {
      u.lifespanTicks--
      if (u.lifespanTicks === 0) {
        u.hp = 0
        continue
      }
    }
    if (u.empStunTicks > 0) {
      if ((u.breachCastTicks ?? 0) > 0) {
        u.breachCastTicks = 0
        breachCooldownTicks = Math.max(breachCooldownTicks, 10 * SIM_TICK_RATE)
        breachesCountered++
        if (breachesCountered === 1) salvage += 35
        events.push({
          kind: 'pod-land',
          x: u.xFx >> 8,
          y: (u.yFx >> 8) - 10,
          text: breachesCountered === 1 ? 'BREACH INTERRUPTED (+35)!' : 'BREACH INTERRUPTED!',
        })
      }
      if ((u.bossWindupTicks ?? 0) > 0) {
        u.bossWindupTicks = 0
        events.push({ kind: 'emp-ring', x: u.xFx >> 8, y: (u.yFx >> 8) - 12, text: 'APEX DISRUPTED!' })
      }
      u.empStunTicks--
      continue
    }

    const ux = u.xFx >> 8
    const uy = u.yFx >> 8

    // Colossal Boss Walker timers & signature telegraphed spatial specials across ALL 8 Bosses!
    if (u.isColossal) {
      if ((u.bossAnchoredTicks ?? 0) > 0) u.bossAnchoredTicks = (u.bossAnchoredTicks ?? 1) - 1
      if ((u.bossOverheatTicks ?? 0) > 0) u.bossOverheatTicks = (u.bossOverheatTicks ?? 1) - 1
      if ((u.bossBayOpenTicks ?? 0) > 0) u.bossBayOpenTicks = (u.bossBayOpenTicks ?? 1) - 1
      // S25 Zenith Tripod Aegis Prism Shield regeneration after calm window
      if ((u.bossMaxShieldHp ?? 0) > 0 && !u.bossArmorBroken) {
        if ((u.bossShieldRegenDelay ?? 0) > 0) {
          u.bossShieldRegenDelay = (u.bossShieldRegenDelay ?? 1) - 1
        } else if ((u.bossShieldHp ?? 0) < (u.bossMaxShieldHp ?? 0)) {
          u.bossShieldHp = Math.min(u.bossMaxShieldHp ?? 0, (u.bossShieldHp ?? 0) + 2)
        }
      }
    }

    if (u.isColossal && !tutorialMode) {
      const findNearestAllyIn = (maxR: number) => {
        let best: (typeof units)[number] | null = null
        let bestD2 = maxR * maxR
        for (const a of units) {
          if (a.team !== 'ally' || a.hp <= 0) continue
          const adx = (a.xFx >> 8) - ux
          const ady = (a.yFx >> 8) - uy
          const d2 = adx * adx + ady * ady
          if (d2 <= bestD2) {
            bestD2 = d2
            best = a
          }
        }
        return best
      }

      if ((u.bossWindupTicks ?? 0) > 0) {
        u.bossWindupTicks = (u.bossWindupTicks ?? 1) - 1
        if (u.bossWindupTicks === 0) {
          const tgt = findNearestAllyIn(185)
          const tx0 = tgt ? tgt.xFx >> 8 : ux - 48
          const ty0 = tgt ? tgt.yFx >> 8 : uy
          if (u.kind === 'E09') {
            // Ossuary Stilter: Bell Toll reanimates nearby husks + Rift-Gaze beam telegraph!
            if (!u.bossArmorBroken) {
              let risen = 0
              for (const h of husks) {
                if (h.hp <= 0 || risen >= 4) continue
                const hdx = h.x - ux
                const hdy = h.y - uy
                if (hdx * hdx + hdy * hdy <= 115 * 115) {
                  h.ticksLeft = 1
                  risen++
                }
              }
              if (risen > 0) events.push({ kind: 'reanimate', x: ux, y: uy, radius: 110, text: `BELL TOLL (+${risen} RISEN)!` })
            }
            bossHazards.push({
              id: nextId++,
              kind: 'beam-sweep',
              sourceUnitId: u.id,
              x: ux,
              y: uy - 10,
              tx: tx0,
              ty: ty0,
              radius: 12,
              ticksLeft: 28,
              totalTicks: 28,
              activeTicks: 0,
              damage: 52,
              color: '#5cf2ff',
            })
            u.bossAbilityCd = 210
          } else if (u.kind === 'E10') {
            // Abyssal Dredge-Mother: Walking Rift Breach + 3-ring Ash-Mortar Barrage!
            if (!u.bossArmorBroken) {
              spawnEldritch('E01', ux - 14, uy + 10)
              spawnEldritch('E02', ux + 14, uy + 10)
              events.push({ kind: 'explosion-sm', x: ux, y: uy - 10, text: 'RIFT SPAWN!' })
            }
            for (const [ox, oy, dt] of [[0, 0, 34], [-22, 12, 42], [20, -14, 50]] as const) {
              bossHazards.push({
                id: nextId++,
                kind: 'mortar-ring',
                sourceUnitId: u.id,
                x: Math.max(18, Math.min(WORLD_W - 18, tx0 + ox)),
                y: Math.max(18, Math.min(WORLD_H - 18, ty0 + oy)),
                tx: tx0 + ox,
                ty: ty0 + oy,
                radius: 22,
                ticksLeft: dt,
                totalTicks: dt,
                activeTicks: 0,
                damage: 46,
                color: '#d07cff',
              })
            }
            u.bossAbilityCd = 210
          } else if (u.kind === 'K25') {
            // Acid-Spire Strider (Bile Titan): Corrosive Acid Torrent puddles!
            if (!u.bossArmorBroken) {
              for (const [ox, oy] of [[0, 0], [-16, 10], [16, -8]] as const) {
                bossHazards.push({
                  id: nextId++,
                  kind: 'acid-pool',
                  sourceUnitId: u.id,
                  x: Math.max(18, Math.min(WORLD_W - 18, tx0 + ox)),
                  y: Math.max(18, Math.min(WORLD_H - 18, ty0 + oy)),
                  tx: tx0 + ox,
                  ty: ty0 + oy,
                  radius: 20,
                  ticksLeft: 26,
                  totalTicks: 26,
                  activeTicks: 105,
                  damage: 14,
                  color: '#9eff4a',
                })
              }
              events.push({ kind: 'explosion-sm', x: tx0, y: ty0, text: 'BILE TORRENT!' })
            }
            u.bossAbilityCd = 195
          } else if (u.kind === 'K26') {
            // Brood-Mother Impaler: Roots tusks into the earth (exposing light throat!) + erupts 3 Tentacle Spikes!
            u.bossAnchoredTicks = 120
            events.push({ kind: 'explosion-sm', x: ux, y: uy - 12, text: 'IMPALER ANCHORED — THROAT EXPOSED!' })
            for (const [ox, oy, dt] of [[0, 0, 30], [-20, -14, 42], [18, 16, 54]] as const) {
              bossHazards.push({
                id: nextId++,
                kind: 'tentacle-spike',
                sourceUnitId: u.id,
                x: Math.max(18, Math.min(WORLD_W - 18, tx0 + ox)),
                y: Math.max(18, Math.min(WORLD_H - 18, ty0 + oy)),
                tx: tx0 + ox,
                ty: ty0 + oy,
                radius: 19,
                ticksLeft: dt,
                totalTicks: dt,
                activeTicks: 0,
                damage: 54,
                color: '#ff66c4',
              })
            }
            u.bossAbilityCd = 225
          } else if (u.kind === 'S25') {
            // Zenith Tripod: Telegraphed Solaris Thermal Sweep Beam!
            bossHazards.push({
              id: nextId++,
              kind: 'beam-sweep',
              sourceUnitId: u.id,
              x: ux,
              y: uy - 12,
              tx: tx0,
              ty: ty0,
              radius: 13,
              ticksLeft: 32,
              totalTicks: 32,
              activeTicks: 0,
              damage: 58,
              color: '#4df8ff',
            })
            u.bossAbilityCd = 185
          } else if (u.kind === 'S26') {
            // Astrolabe Monolith-Walker: Drops 3 golden Sun-Lance Sky Pillars!
            for (const [ox, oy, dt] of [[0, 0, 42], [-24, 14, 50], [24, -12, 58]] as const) {
              bossHazards.push({
                id: nextId++,
                kind: 'sun-pillar',
                sourceUnitId: u.id,
                x: Math.max(18, Math.min(WORLD_W - 18, tx0 + ox)),
                y: Math.max(18, Math.min(WORLD_H - 18, ty0 + oy)),
                tx: tx0 + ox,
                ty: ty0 + oy,
                radius: 20,
                ticksLeft: dt,
                totalTicks: dt,
                activeTicks: 0,
                damage: 52,
                color: '#ffd24c',
              })
            }
            u.bossAbilityCd = 205
          } else if (u.kind === 'V25') {
            // Aegis AT-Strider (Factory Strider): Opens glowing Belly Drop-Bay + rappels Troopers + Dorsal Siege Shell!
            if (!u.bossArmorBroken) {
              u.bossBayOpenTicks = 75
              spawnEldritch('E01', ux - 10, uy + 8)
              spawnEldritch('E03', ux + 10, uy + 8)
              events.push({ kind: 'pod-land', x: ux, y: uy, text: 'DROP-BAY OPEN — STRIKE BELLY!' })
            }
            bossHazards.push({
              id: nextId++,
              kind: 'mortar-ring',
              sourceUnitId: u.id,
              x: tx0,
              y: ty0,
              tx: tx0,
              ty: ty0,
              radius: 26,
              ticksLeft: 36,
              totalTicks: 36,
              activeTicks: 0,
              damage: 56,
              color: '#4db8ff',
            })
            u.bossAbilityCd = 215
          } else if (u.kind === 'V26') {
            // Colossus Siege-Mech: Fires 3-ring Shoulder Rocket Strip, then vents Overheat Core (3.0s critical window)!
            for (let i = -1; i <= 1; i++) {
              const rx = Math.max(18, Math.min(WORLD_W - 18, tx0 + i * 22))
              const ry = Math.max(18, Math.min(WORLD_H - 18, ty0 + i * 6))
              const dt = 30 + (i + 1) * 9
              bossHazards.push({
                id: nextId++,
                kind: 'rocket-strip',
                sourceUnitId: u.id,
                x: rx,
                y: ry,
                tx: rx,
                ty: ry,
                radius: 20,
                ticksLeft: dt,
                totalTicks: dt,
                activeTicks: 0,
                damage: 48,
                color: '#ff9642',
              })
            }
            u.bossOverheatTicks = 90
            events.push({ kind: 'explosion-sm', x: ux, y: uy - 12, text: 'OVERHEAT VENTS OPEN!' })
            u.bossAbilityCd = 200
          }
        }
      } else {
        const nextCd = (u.bossAbilityCd ?? 160) - 1
        if (nextCd <= 0) {
          if (u.kind === 'K25' && u.bossArmorBroken) {
            // Acid sac ruptured — no bile spew telegraph or cast.
            u.bossAbilityCd = 90
          } else {
            const tgt = findNearestAllyIn(185)
            if (tgt) {
              u.bossWindupTicks = 30
            } else {
              u.bossAbilityCd = 45
            }
          }
        } else {
          u.bossAbilityCd = nextCd
        }
      }
    }

    // Interruptible 3.0s Rift Breach Sky-Flare Call-In!
    if ((u.breachCastTicks ?? 0) > 0) {
      u.breachCastTicks = (u.breachCastTicks ?? 0) - 1
      if (u.breachCastTicks <= 0) {
        const totalWaves = threatLevel >= 2 ? 3 : 2
        remainingBreaches.push({
          id: nextId++,
          x: ux,
          y: uy,
          wavesRemaining: totalWaves,
          totalWaves,
          nextWaveTicks: 10,
        })
        breachCooldownTicks = (threatLevel === 3 ? 18 : threatLevel === 2 ? 22 : 28) * SIM_TICK_RATE
        events.push({ kind: 'monolith-down', x: ux, y: uy, text: 'RIFT BREACH DETECTED!' })
      }
      continue
    }
    if (u.kind === 'harvester') {
      if (tutorialMode) continue
      // Automated Hover-Mule Harvester: mines assigned Crystal Deposit -> ferries to Refinery!
      const node = sector.resourceNodes[u.homeNodeIndex ?? 0] ?? sector.resourceNodes[0]!
      const ref = sector.refineryPad
      const carrying = u.carryResources ?? 0
      const goalX = carrying > 0 ? ref.x : node.x
      const goalY = carrying > 0 ? ref.y : node.y
      const dx = goalX - ux
      const dy = goalY - uy
      const d2 = dx * dx + dy * dy
      if (d2 <= 18 * 18) {
        if (carrying > 0) {
          totalHarvested += carrying
          salvage += carrying
          u.carryResources = 0
          events.push({ kind: 'pod-land', x: ref.x, y: ref.y, text: `+${carrying} RES` })
        } else {
          u.miningTicks = (u.miningTicks ?? 0) + 1
          const mineDuration = upgrades['harvester-mk2'] ? 55 : 75
          if (u.miningTicks >= mineDuration) {
            u.miningTicks = 0
            u.carryResources = upgrades['harvester-mk2'] ? 22 : 15
          }
        }
      } else {
        const dist = isqrt(d2) || 1
        const hSpeed = upgrades['harvester-mk2'] ? 330 : 275
        const vxFx = Math.trunc((dx * hSpeed) / dist)
        const vyFx = Math.trunc((dy * hSpeed) / dist)
        const nxFx = Math.max(12 * FX, Math.min((WORLD_W - 12) * FX, u.xFx + vxFx))
        const nyFx = Math.max(12 * FX, Math.min((WORLD_H - 12) * FX, u.yFx + vyFx))
        if (isSectorWalkable(sector, nxFx >> 8, nyFx >> 8)) {
          u.xFx = nxFx
          u.yFx = nyFx
        } else if (isSectorWalkable(sector, nxFx >> 8, uy)) {
          u.xFx = nxFx
        } else if (isSectorWalkable(sector, ux, nyFx >> 8)) {
          u.yFx = nyFx
        } else {
          // Hover-Mule skims over tiny terrain snags
          u.xFx = nxFx
          u.yFx = nyFx
        }
        u.hullDir = dir8FromDelta(vxFx, vyFx)
        u.turretDir = u.hullDir
      }
      continue
    }

    const isStatic = u.kind === 'turret' || u.kind === 'tesla'

    // Find nearest enemy unit or structure (unalerted wandering patrols use tight 68px stealth sight!)
    let targetU: (typeof units)[number] | null = null
    let targetSt: (typeof structures)[number] | null = null
    const isUnalertedPatrol = u.team === 'eldritch' && u.patrolRouteIdx !== undefined && !u.patrolAlerted
    const isTutorialHold = tutorialMode && (u.team === 'eldritch' || (u.team === 'ally' && u.seatIndex > 0))
    let bestD2 = isTutorialHold
      ? 52 * 52
      : u.team === 'ally'
        ? 145 * 145
        : isUnalertedPatrol
          ? 68 * 68
          : 220 * 220

    for (const other of units) {
      if (other.hp <= 0 || other.team === u.team) continue
      const ox = other.xFx >> 8
      const oy = other.yFx >> 8
      const d2 = (ox - ux) * (ox - ux) + (oy - uy) * (oy - uy)
      if (d2 < bestD2) {
        bestD2 = d2
        targetU = other
      }
    }

    // Alert entire patrol squad if any member spots an ally or takes fire!
    if (isUnalertedPatrol && (targetU !== null || u.hitFlash > 0)) {
      const rIdx = u.patrolRouteIdx
      for (const mate of units) {
        if (mate.team === 'eldritch' && mate.patrolRouteIdx === rIdx) {
          mate.patrolAlerted = true
        }
      }
    }

    // Trigger interruptible Rift Breach call-in when an Eldritch caller engages allies!
    if (
      !tutorialMode &&
      (!cm || cm.sim.breaches) &&
      u.team === 'eldritch' &&
      phase === 'active' &&
      targetU !== null &&
      bestD2 <= 108 * 108 &&
      breachCooldownTicks <= 0 &&
      remainingBreaches.length === 0 &&
      (u.kind === 'E04' || u.kind === 'E01' || u.kind === 'E03') &&
      !units.some((other) => other.hp > 0 && (other.breachCastTicks ?? 0) > 0)
    ) {
      u.breachCastTicks = 90 // 3.0s telegraph window to focus-fire or EMP!
      events.push({ kind: 'ff-warn', x: ux, y: uy - 12, text: 'CALLING BREACH!' })
      continue
    }
    if (u.team === 'ally') {
      for (const st of structures) {
        if (st.destroyed || st.team !== 'eldritch') continue
        const d2 = (st.x - ux) * (st.x - ux) + (st.y - uy) * (st.y - uy)
        if (d2 < bestD2) {
          bestD2 = d2
          targetU = null
          targetSt = st
        }
      }
    }

    // Also allow allies to finish off nearby Risen Husks when no live enemy is closer!
    let targetHusk: (typeof husks)[number] | null = null
    if (u.team === 'ally' && !targetU && !targetSt) {
      let hBest = 75 * 75
      for (const h of husks) {
        if (h.hp <= 0) continue
        const d2 = (h.x - ux) * (h.x - ux) + (h.y - uy) * (h.y - uy)
        if (d2 < hBest) {
          hBest = d2
          targetHusk = h
        }
      }
    }

    // Combat stats
    let rangePx = 62
    let speedFx = 360
    let damage = 14
    let atkPeriod = 22
    let armorPen: ArmorTier = 'light'

    if (u.kind === 'hero') {
      const seat = seats[u.seatIndex]!
      const ch = CHASSIS_BY_ID[seat.chassis]
      const rigOccupied = isPassiveSlotOccupied({ units, beacons }, u.seatIndex)
      const passive = rigOccupied ? null : PASSIVE_BY_ID[seat.passive]
      const overdrivePct = upgrades['hero-overdrive'] ? 130 : 100
      rangePx = ch.rangePx
      speedFx = Math.trunc((ch.speedFx * (passive?.speedPct ?? 100)) / 100)
      damage = Math.trunc((ch.damage * (passive?.damagePct ?? 100) * overdrivePct) / 10000)
      atkPeriod = ch.atkPeriod
      armorPen = passive?.penStepUp ? stepUpArmorPen(ch.armorPen) : ch.armorPen
      // Reactive Plating universal passive: +6 HP/s out of combat (suppressed if Rig Slot is occupied)
      if (
        passive &&
        passive.regenPerHalfSec > 0 &&
        prev.frame % 15 === 0 &&
        u.hp < u.maxHp &&
        prev.frame - u.lastDamagedFrame >= 90
      ) {
        u.hp = Math.min(u.maxHp, u.hp + passive.regenPerHalfSec)
      }
    } else if (u.kind === 'trooper') {
      rangePx = 58
      speedFx = 390
      damage = 11
      // Tactical Cadence universal passive: +25% fire rate for nearby allied troopers (when Passive Slot is active)
      const nearCommander =
        u.seatIndex >= 0 &&
        !isPassiveSlotOccupied({ units, beacons }, u.seatIndex) &&
        PASSIVE_BY_ID[seats[u.seatIndex]!.passive].squadAura &&
        units.some(
          (h) =>
            h.id === seats[u.seatIndex]!.heroUnitId &&
            h.hp > 0 &&
            ((h.xFx >> 8) - ux) * ((h.xFx >> 8) - ux) + ((h.yFx >> 8) - uy) * ((h.yFx >> 8) - uy) <= 68 * 68,
        )
      atkPeriod = nearCommander ? 14 : 19
      armorPen = 'light'
    } else if (u.kind === 'tank') {
      rangePx = 88
      speedFx = 270
      damage = 38
      atkPeriod = 34
      armorPen = 'heavy'
    } else if (u.kind === 'turret') {
      rangePx = 86
      speedFx = 0
      damage = 18
      atkPeriod = 14
      armorPen = 'medium'
    } else if (u.kind === 'tesla') {
      rangePx = 42
      speedFx = 0
      damage = 28
      atkPeriod = 24
      armorPen = 'medium'
    } else {
      const es = ELDRITCH_SPECS[u.kind]
      rangePx = es.rangePx
      speedFx = (u.bossAnchoredTicks ?? 0) > 0 ? 0 : es.speedFx
      damage = es.damage
      atkPeriod = es.atkPeriod
      armorPen = u.kind === 'E08' || u.isColossal ? 'siege' : u.kind === 'E07' ? 'heavy' : 'light'
    }

    // Movement destination (with direct MOBA steering, calm formation offsets & stopping hysteresis)
    let destX = -1
    let destY = -1
    let directVec: readonly [number, number] | null = null
    if (!isStatic) {
      if (u.kind === 'hero' && u.seatIndex >= 0 && seatDirectMove[u.seatIndex]) {
        directVec = seatDirectMove[u.seatIndex]!
      } else if (u.kind === 'hero' && u.orderXFx >= 0) {
        const ox = u.orderXFx >> 8
        const oy = u.orderYFx >> 8
        if ((ox - ux) * (ox - ux) + (oy - uy) * (oy - uy) <= 6 * 6) {
          u.orderXFx = -1
          u.orderYFx = -1
        } else {
          destX = ox
          destY = oy
        }
      } else if ((u.kind === 'trooper' || u.kind === 'tank') && u.seatIndex >= 0) {
        const myHero = units.find((h) => h.id === seats[u.seatIndex]!.heroUnitId && h.hp > 0)
        if (myHero) {
          // Deterministic perimeter slot around Hero so squad mates stand calmly instead of stacking & jittering
          const slot = u.id % 6
          const slotDx = slot === 0 ? -18 : slot === 1 ? 18 : slot === 2 ? -14 : slot === 3 ? 14 : slot === 4 ? 0 : 0
          const slotDy = slot === 0 ? -10 : slot === 1 ? -10 : slot === 2 ? 14 : slot === 3 ? 14 : slot === 4 ? -20 : 20
          const gx = Math.max(16, Math.min(WORLD_W - 16, (myHero.xFx >> 8) + slotDx))
          const gy = Math.max(16, Math.min(WORLD_H - 16, (myHero.yFx >> 8) + slotDy))
          const distSlot2 = (gx - ux) * (gx - ux) + (gy - uy) * (gy - uy)
          if (distSlot2 > 20 * 20) {
            destX = gx
            destY = gy
          } else if (targetU && bestD2 > (rangePx - 6) * (rangePx - 6)) {
            destX = targetU.xFx >> 8
            destY = targetU.yFx >> 8
          }
        }
      } else if (u.team === 'eldritch') {
        if (tutorialMode) {
          // Hold Boot Camp perimeter until player engages within close range so training pack stays in the strike zone
          if (targetU && bestD2 > (rangePx - 6) * (rangePx - 6)) {
            destX = targetU.xFx >> 8
            destY = targetU.yFx >> 8
          }
        } else if (targetU) {
          if (bestD2 > (rangePx - 6) * (rangePx - 6)) {
            destX = targetU.xFx >> 8
            destY = targetU.yFx >> 8
          }
        } else if (u.patrolRouteIdx !== undefined && !u.patrolAlerted && phase === 'active') {
          const route = sector.patrolRoutes[u.patrolRouteIdx]
          if (route && route.length > 0) {
            const wpIdx = (u.patrolWpIdx ?? 0) % route.length
            const wp = route[wpIdx]!
            if ((wp.x - ux) * (wp.x - ux) + (wp.y - uy) * (wp.y - uy) <= 18 * 18) {
              u.patrolWpIdx = (wpIdx + 1) % route.length
            }
            const nextWp = route[(u.patrolWpIdx ?? wpIdx) % route.length]!
            destX = nextWp.x
            destY = nextWp.y
          }
        } else {
          // Patrol toward nearest Hero or Extraction Pad during extraction
          const pTarget =
            phase === 'extracting'
              ? sector.extractionPad
              : units.find((a) => a.team === 'ally' && a.kind === 'hero' && a.hp > 0)
          if (pTarget) {
            destX = 'xFx' in pTarget ? pTarget.xFx >> 8 : pTarget.x
            destY = 'yFx' in pTarget ? pTarget.yFx >> 8 : pTarget.y
          }
        }
      }
    }

    if (directVec !== null || (destX >= 0 && destY >= 0)) {
      const dx = directVec !== null ? directVec[0] : destX - ux
      const dy = directVec !== null ? directVec[1] : destY - uy
      const dist = isqrt(dx * dx + dy * dy) || 1
      const goalVxFx = Math.trunc((dx * speedFx) / dist)
      const goalVyFx = Math.trunc((dy * speedFx) / dist)

      // Smooth inverse-distance crowd separation (Colossal Walkers NEVER block ground units — pass right under their legs!)
      const MIN_SEP = 10
      let sepXFx = 0
      let sepYFx = 0
      if (!u.isColossal) {
        for (const o of units) {
          if (o.id === u.id || o.hp <= 0 || o.isAir !== u.isAir || o.isColossal) continue
          const sdx = ux - (o.xFx >> 8)
          const sdy = uy - (o.yFx >> 8)
          const sd2 = sdx * sdx + sdy * sdy
          if (sd2 < MIN_SEP * MIN_SEP) {
            const sd = isqrt(sd2)
            if (sd > 0) {
              const push = (MIN_SEP - sd) * 16
              sepXFx += Math.trunc((sdx * push) / sd)
              sepYFx += Math.trunc((sdy * push) / sd)
            } else {
              sepXFx += (u.id & 1 ? 1 : -1) * 40
              sepYFx += (u.id & 2 ? 1 : -1) * 40
            }
          }
        }
      }
      const maxSep = Math.max(44, speedFx >> 1)
      const sepMag = isqrt(sepXFx * sepXFx + sepYFx * sepYFx)
      if (sepMag > maxSep) {
        sepXFx = Math.trunc((sepXFx * maxSep) / sepMag)
        sepYFx = Math.trunc((sepYFx * maxSep) / sepMag)
      }

      const vxFx = goalVxFx + sepXFx
      const vyFx = goalVyFx + sepYFx
      const nxFx = Math.max(12 * FX, Math.min((WORLD_W - 12) * FX, u.xFx + vxFx))
      const nyFx = Math.max(12 * FX, Math.min((WORLD_H - 12) * FX, u.yFx + vyFx))
      // Colossal Walkers stride straight over cliffs, ledges, and shallow rivers like SC2 Colossi / Bile Titans!
      if (u.isAir || u.isColossal || isSectorWalkable(sector, nxFx >> 8, nyFx >> 8)) {
        u.xFx = nxFx
        u.yFx = nyFx
      } else if (isSectorWalkable(sector, nxFx >> 8, uy)) {
        u.xFx = nxFx
      } else if (isSectorWalkable(sector, ux, nyFx >> 8)) {
        u.yFx = nyFx
      }
      // Face along desired travel direction (ignoring micro separation nudges) so sprites never flicker facing
      if (directVec !== null || dist >= 4) {
        u.hullDir = dir8FromDelta(goalVxFx, goalVyFx)
        if (!u.twoLayer) u.turretDir = u.hullDir
      }
    }

    // Attack resolution!
    const tx = targetU ? targetU.xFx >> 8 : targetSt ? targetSt.x : targetHusk ? targetHusk.x : -1
    const ty = targetU ? targetU.yFx >> 8 : targetSt ? targetSt.y : targetHusk ? targetHusk.y : -1
    if (tx >= 0 && ty >= 0) {
      const adx = tx - ux
      const ady = ty - uy
      const ad2 = adx * adx + ady * ady
      if (ad2 <= rangePx * rangePx) {
        const aim = dir8FromDelta(adx, ady)
        u.turretDir = aim
        if (!u.twoLayer && destX < 0) u.hullDir = aim

        if (u.atkCd <= 0) {
          u.atkCd = atkPeriod
          u.atkAnim = 8

          if (u.kind === 'tesla') {
            // Chains to up to 3 nearby targets — INCLUDING careless allies when Friendly Fire is ON!
            let arcs = 0
            for (const cand of units) {
              if (cand.id === u.id || cand.hp <= 0 || arcs >= 3) continue
              if (cand.team === 'ally' && !effectiveFriendlyFire) continue
              const cx = cand.xFx >> 8
              const cy = cand.yFx >> 8
              if ((cx - ux) * (cx - ux) + (cy - uy) * (cy - uy) <= rangePx * rangePx) {
                arcs++
                applyUnitDamage(cand, cand.team === 'ally' ? 16 : damage)
                cand.hitFlash = 6
                cand.lastDamagedFrame = prev.frame
                if (cand.team === 'ally') {
                  if (u.seatIndex >= 0) seats[u.seatIndex]!.friendlyFireHits++
                  events.push({ kind: 'ff-warn', x: cx, y: cy - 10, text: 'TESLA ZAP!' })
                }
                projectiles.push({
                  id: nextId++,
                  team: 'ally',
                  kind: 'tesla-arc',
                  xFx: u.xFx,
                  yFx: u.yFx - 6 * FX,
                  txFx: cand.xFx,
                  tyFx: cand.yFx - 4 * FX,
                  vxFx: 0,
                  vyFx: 0,
                  ticksLeft: 5,
                  damage: 0,
                  armorPen: 'medium',
                  color: '#66f0ff',
                  overkillsHusk: true,
                })
              }
            }
          } else if (rangePx <= 16 && targetU) {
            applyUnitDamage(targetU, damage)
            targetU.hitFlash = 6
            targetU.lastDamagedFrame = prev.frame
          } else if (targetHusk) {
            targetHusk.hp -= damage
            projectiles.push({
              id: nextId++,
              team: 'ally',
              kind: 'bullet',
              xFx: u.xFx,
              yFx: u.yFx - 4 * FX,
              txFx: targetHusk.x * FX,
              tyFx: targetHusk.y * FX,
              vxFx: 0,
              vyFx: 0,
              ticksLeft: 4,
              damage: 0,
              armorPen: 'light',
              color: '#ffcf5c',
              overkillsHusk: true,
            })
          } else {
            const d = isqrt(ad2) || 1
            const heroDef = u.kind === 'hero' && u.seatIndex >= 0 ? CHASSIS_BY_ID[seats[u.seatIndex]!.chassis] : null
            const projKind: SimProjectile['kind'] =
              u.team === 'eldritch'
                ? u.kind === 'E08' || u.kind === 'E09' || u.kind === 'S25' || u.kind === 'S26'
                  ? 'void-lance'
                  : u.kind === 'E10' || u.kind === 'V25' || u.kind === 'V26'
                    ? 'shell'
                    : 'eldritch-bolt'
                : heroDef
                  ? heroDef.projectileKind
                  : u.kind === 'tank'
                    ? 'shell'
                    : 'bullet'
            const pSpdFx = projKind === 'shell' ? 1100 : 1450
            const flight = Math.max(3, Math.min(18, Math.trunc((d * FX) / pSpdFx)))
            const projColor =
              u.team === 'eldritch'
                ? u.kind === 'E04' || u.kind === 'E06'
                  ? '#d470ff'
                  : '#2df0b8'
                : heroDef
                  ? heroDef.projectileColor
                  : u.kind === 'tank'
                    ? '#ff9d3b'
                    : '#ffe17a'
            const heroPassive =
              u.kind === 'hero' && u.seatIndex >= 0 && !isPassiveSlotOccupied({ units, beacons }, u.seatIndex)
                ? PASSIVE_BY_ID[seats[u.seatIndex]!.passive]
                : null
            const isInstantBeam = projKind === 'void-lance' || projKind === 'tesla-arc'
            projectiles.push({
              id: nextId++,
              team: u.team,
              kind: projKind,
              xFx: u.xFx,
              yFx: u.yFx - 5 * FX,
              txFx: tx * FX,
              tyFx: ty * FX,
              vxFx: Math.trunc(((tx * FX) - u.xFx) / flight),
              vyFx: Math.trunc(((ty * FX) - u.yFx) / flight),
              ticksLeft: isInstantBeam && u.team === 'ally' ? 5 : flight,
              damage,
              armorPen,
              color: projColor,
              overkillsHusk: u.kind === 'tank' || Boolean(heroDef?.overkillsHusk) || Boolean(heroPassive?.overkillsHusk),
              canHitAllies: u.team === 'ally' && (u.kind === 'turret' || u.kind === 'tank'),
              sourceUnitId: u.id,
              sourceSeat: u.seatIndex,
            })
          }
        }
      }
    }
  }

  // 5. Projectiles Step & Impact
  const liveProj: SimProjectile[] = []
  for (const p of projectiles) {
    p.ticksLeft--
    if (p.kind !== 'beam' && p.kind !== 'tesla-arc' && p.kind !== 'void-lance') {
      p.xFx += p.vxFx
      p.yFx += p.vyFx
    }
    if (p.ticksLeft > 0) {
      // Classic Helldivers-2 Autocannon Sentry line-of-fire friendly fire!
      let interceptedAlly = false
      if (effectiveFriendlyFire && p.canHitAllies && p.kind === 'bullet' && p.damage > 0) {
        const bx = p.xFx >> 8
        const by = p.yFx >> 8
        for (const u of units) {
          if (u.hp <= 0 || u.team !== 'ally' || u.id === p.sourceUnitId) continue
          const dx = (u.xFx >> 8) - bx
          const dy = (u.yFx >> 8) - by
          if (dx * dx + dy * dy <= 7 * 7) {
            u.hp -= Math.max(4, Math.floor((p.damage * 60) / 100))
            u.hitFlash = 6
            u.lastDamagedFrame = prev.frame
            if (p.sourceSeat !== undefined && p.sourceSeat >= 0) seats[p.sourceSeat]!.friendlyFireHits++
            events.push({ kind: 'ff-warn', x: u.xFx >> 8, y: (u.yFx >> 8) - 10, text: 'SENTRY FF!' })
            interceptedAlly = true
            break
          }
        }
      }
      if (!interceptedAlly) liveProj.push(p)
      continue
    }
    if (p.damage <= 0) continue
    const px = (p.kind === 'void-lance' || p.kind === 'tesla-arc' ? p.txFx : p.xFx) >> 8
    const py = (p.kind === 'void-lance' || p.kind === 'tesla-arc' ? p.tyFx : p.yFx) >> 8

    let hitEnemy = false
    for (const u of units) {
      if (u.hp <= 0) continue
      const isFriendlyShellSplash =
        effectiveFriendlyFire && p.canHitAllies && p.kind === 'shell' && u.team === p.team && u.id !== p.sourceUnitId
      if (u.team === p.team && !isFriendlyShellSplash) continue
      const dx = (u.xFx >> 8) - px
      const dy = (u.yFx >> 8) - py
      const hitR = (p.kind === 'shell' ? 18 : 13) + (u.isColossal ? 7 : 0)
      if (dx * dx + dy * dy <= hitR * hitR) {
        // Walking underneath a Colossal Walker's legs (<= 28px) OR hitting an exposed window (Impaler anchored, Mech overheat, AT-Strider bay open!)
        let underBellyHit = false
        if (u.isColossal && p.team === 'ally' && p.sourceUnitId !== undefined) {
          const src = units.find((s) => s.id === p.sourceUnitId)
          if (src) {
            const sdx = (src.xFx >> 8) - (u.xFx >> 8)
            const sdy = (src.yFx >> 8) - (u.yFx >> 8)
            if (sdx * sdx + sdy * sdy <= 28 * 28) underBellyHit = true
          }
        }
        const exposedWindow =
          (u.bossAnchoredTicks ?? 0) > 0 || (u.bossOverheatTicks ?? 0) > 0 || (u.bossBayOpenTicks ?? 0) > 0
        const effArmor: ArmorTier = exposedWindow ? 'light' : underBellyHit ? 'medium' : u.armor
        const mult = armorDamagePercent(p.armorPen, effArmor)
        const markBoost = u.markedTicks > 0 ? 125 : 100
        const weakBoost = exposedWindow ? 150 : underBellyHit || u.bossArmorBroken ? 140 : 100
        const rawDmg = Math.max(2, Math.floor((p.damage * mult * markBoost * weakBoost) / 1000000))
        applyUnitDamage(u, isFriendlyShellSplash ? Math.max(4, Math.floor((rawDmg * 55) / 100)) : rawDmg)
        if (!isFriendlyShellSplash && p.overkillsHusk && u.hp <= 0) {
          u.hp = Math.min(u.hp, -60) // Vaporizes Risen Protocol husk!
        }
        u.hitFlash = 5
        u.lastDamagedFrame = prev.frame
        if (isFriendlyShellSplash) {
          if (p.sourceSeat !== undefined && p.sourceSeat >= 0) seats[p.sourceSeat]!.friendlyFireHits++
          events.push({ kind: 'ff-warn', x: u.xFx >> 8, y: (u.yFx >> 8) - 10, text: 'FRIENDLY FIRE!' })
        } else {
          hitEnemy = true
        }
        if (p.kind !== 'shell') break
      }
    }
    if ((!hitEnemy || p.kind === 'shell') && p.team === 'ally') {
      for (const st of structures) {
        if (st.destroyed || st.team !== 'eldritch') continue
        const dx = st.x - px
        const dy = st.y - py
        if (dx * dx + dy * dy <= 20 * 20) {
          st.hp -= Math.max(2, Math.floor((p.damage * armorDamagePercent(p.armorPen, st.armor)) / 100))
          break
        }
      }
    }
    if (p.kind === 'shell') {
      pushDecal('scorch', px, py)
      events.push({ kind: 'explosion-sm', x: px, y: py })
    }
  }

  // 5b. Step Telegraphed Colossal Boss Spatial Hazards (Beams, Mortars, Acid Pools, Tentacle Spikes, Sun-Pillars, Rocket Strips!)
  const liveHazards: BossHazard[] = []
  for (const hz of bossHazards) {
    if (hz.ticksLeft > 0) {
      const left = hz.ticksLeft - 1
      if (left > 0) {
        liveHazards.push({ ...hz, ticksLeft: left })
        continue
      }
      // Telegraph expired -> resolve impact!
      if (hz.kind === 'beam-sweep') {
        const vx = hz.tx - hz.x
        const vy = hz.ty - hz.y
        const len2 = vx * vx + vy * vy || 1
        for (const u of units) {
          if (u.team !== 'ally' || u.hp <= 0) continue
          const px = (u.xFx >> 8) - hz.x
          const py = (u.yFx >> 8) - hz.y
          const proj = Math.max(0, Math.min(len2, px * vx + py * vy))
          const cx = hz.x + Math.trunc((vx * proj) / len2)
          const cy = hz.y + Math.trunc((vy * proj) / len2)
          const ddx = (u.xFx >> 8) - cx
          const ddy = (u.yFx >> 8) - cy
          if (ddx * ddx + ddy * ddy <= hz.radius * hz.radius) {
            u.hp -= hz.damage
            u.hitFlash = 7
            u.lastDamagedFrame = prev.frame
          }
        }
        liveProj.push({
          id: nextId++,
          team: 'eldritch',
          kind: 'void-lance',
          xFx: hz.x * FX,
          yFx: hz.y * FX,
          txFx: hz.tx * FX,
          tyFx: hz.ty * FX,
          vxFx: 0,
          vyFx: 0,
          ticksLeft: 8,
          damage: 0,
          armorPen: 'siege',
          color: hz.color,
          overkillsHusk: false,
        })
        events.push({ kind: 'explosion-sm', x: hz.tx, y: hz.ty })
      } else if (hz.kind === 'acid-pool') {
        // Transitions into a lingering burning acid puddle!
        liveHazards.push({ ...hz, ticksLeft: 0 })
        pushDecal('ichor', hz.x, hz.y)
      } else {
        const r2 = hz.radius * hz.radius
        for (const u of units) {
          if (u.team !== 'ally' || u.hp <= 0) continue
          const ddx = (u.xFx >> 8) - hz.x
          const ddy = (u.yFx >> 8) - hz.y
          if (ddx * ddx + ddy * ddy <= r2) {
            u.hp -= hz.damage
            u.hitFlash = 7
            u.lastDamagedFrame = prev.frame
          }
        }
        pushDecal('scorch', hz.x, hz.y)
        events.push({ kind: hz.kind === 'sun-pillar' ? 'rail-beam' : 'explosion-sm', x: hz.x, y: hz.y, radius: hz.radius })
      }
    } else if (hz.activeTicks > 0) {
      const rem = hz.activeTicks - 1
      if (rem % 15 === 0) {
        const r2 = hz.radius * hz.radius
        for (const u of units) {
          if (u.team !== 'ally' || u.hp <= 0) continue
          const ddx = (u.xFx >> 8) - hz.x
          const ddy = (u.yFx >> 8) - hz.y
          if (ddx * ddx + ddy * ddy <= r2) {
            u.hp -= hz.damage
            u.hitFlash = 4
            u.lastDamagedFrame = prev.frame
          }
        }
      }
      if (rem > 0) liveHazards.push({ ...hz, activeTicks: rem })
    }
  }

  // 6. Unit Deaths -> Pre-pass Colossal Boss Collapse Crush so units earlier in `units` die in the same tick!
  const collapsedBossIds = new Set<number>()
  let resolvedNewCollapse = true
  while (resolvedNewCollapse) {
    resolvedNewCollapse = false
    for (const u of units) {
      if (u.hp > 0 || u.team !== 'eldritch' || !u.isColossal || collapsedBossIds.has(u.id)) continue
      collapsedBossIds.add(u.id)
      resolvedNewCollapse = true
      const ux = u.xFx >> 8
      const uy = u.yFx >> 8
      for (const other of units) {
        if (other.id === u.id || other.hp <= 0) continue
        if (other.team === 'ally' && !effectiveFriendlyFire) continue
        const cdx = (other.xFx >> 8) - ux
        const cdy = (other.yFx >> 8) - uy
        if (cdx * cdx + cdy * cdy <= 34 * 34) {
          applyUnitDamage(other, other.team === 'ally' ? 55 : 90)
          other.hitFlash = 8
          other.lastDamagedFrame = prev.frame
          if (other.team === 'ally') {
            events.push({ kind: 'ff-warn', x: other.xFx >> 8, y: (other.yFx >> 8) - 10, text: 'CRUSHED!' })
          }
        }
      }
    }
  }

  // 6b. Filter Alive Units -> Risen Protocol Husks + Ichor Decals + Hero Respawn Timer
  const aliveUnits: SimUnit[] = []
  for (const u of units) {
    if (u.hp > 0) {
      aliveUnits.push(u)
      continue
    }
    const ux = u.xFx >> 8
    const uy = u.yFx >> 8
    if (u.kind === 'hero' && u.seatIndex >= 0) {
      seats[u.seatIndex]!.respawnTicks = 8 * SIM_TICK_RATE
      events.push({ kind: 'explosion-lg', x: ux, y: uy, text: 'HERO DOWN!' })
    } else if (u.team === 'eldritch') {
      totalEldritchSlain++
      pushDecal(u.isColossal ? 'crater-lg' : 'ichor', ux, uy)
      if (u.isColossal) {
        // Lethal Boss Collapse pays +50 salvage (crush damage already applied above).
        bossesSlain++
        salvage += 50
        events.push({ kind: 'nova-blast', x: ux, y: uy, radius: 40, text: 'COLOSSAL DOWN +50!' })
      } else if ((u.breachCastTicks ?? 0) > 0) {
        breachCooldownTicks = Math.max(breachCooldownTicks, 10 * SIM_TICK_RATE)
        breachesCountered++
        if (breachesCountered === 1) salvage += 35
        events.push({
          kind: 'explosion-lg',
          x: ux,
          y: uy,
          text: breachesCountered === 1 ? 'BREACH INTERRUPTED (+35)!' : 'BREACH INTERRUPTED!',
        })
      } else {
        events.push({ kind: u.twoLayer ? 'explosion-lg' : 'explosion-sm', x: ux, y: uy })
      }
      // Risen Protocol for Hollow Choir undead infantry unless overkilled below -45 HP!
      if (front.reanimates && (u.kind === 'E01' || u.kind === 'E03' || u.kind === 'E04') && u.hp > -45 && husks.length < 28) {
        husks.push({
          id: nextId++,
          kind: u.kind,
          x: ux,
          y: uy,
          ticksLeft: 8 * SIM_TICK_RATE,
          hp: 28,
        })
      }
    } else {
      events.push({ kind: 'explosion-sm', x: ux, y: uy })
    }
  }

  // 7. Risen Protocol Husks (Ossuary Lich speeds up nearby resurrections 2x!)
  const liveHusks: RisenHusk[] = []
  for (const h of husks) {
    if (h.hp <= 0) continue
    const lichNear = aliveUnits.some(
      (u) => u.kind === 'E06' && ((u.xFx >> 8) - h.x) * ((u.xFx >> 8) - h.x) + ((u.yFx >> 8) - h.y) * ((u.yFx >> 8) - h.y) <= 64 * 64,
    )
    h.ticksLeft -= lichNear ? 2 : 1
    if (h.ticksLeft <= 0) {
      const spec = ELDRITCH_SPECS[h.kind]
      if (aliveUnits.length < MAX_UNITS) {
        const risenPt = snapWalkableSpawn(sector, h.x, h.y)
        aliveUnits.push({
          id: nextId++,
          team: 'eldritch',
          seatIndex: -1,
          kind: h.kind,
          spriteId: enemySpriteFor(h.kind),
          twoLayer: false,
          isAir: false,
          armor: spec.armor,
          xFx: risenPt.x * FX,
          yFx: risenPt.y * FX,
          hp: Math.floor((spec.hp * 60) / 100),
          maxHp: spec.hp,
          hullDir: 6,
          turretDir: 6,
          atkCd: 15,
          atkAnim: 0,
          hitFlash: 8,
          lastDamagedFrame: prev.frame,
          empStunTicks: 0,
          markedTicks: 0,
          lifespanTicks: -1,
          orderXFx: -1,
          orderYFx: -1,
        })
        events.push({ kind: 'reanimate', x: h.x, y: h.y, text: 'RISEN!' })
      }
    } else {
      liveHusks.push(h)
    }
  }

  // 8. Check Squad Wipe Defeat
  const anyHeroAlive = aliveUnits.some((u) => u.team === 'ally' && u.kind === 'hero')
  if (!anyHeroAlive && reinforceCharges <= 0) {
    phase = 'defeat'
  }

  // 9. Flares & 3-State Co-Op Fog of War (recomputed cleanly every 3 ticks = 10 Hz)
  const liveFlares = flares
    .map((f) => ({ ...f, ticksLeft: f.ticksLeft - 1 }))
    .filter((f) => f.ticksLeft > 0)

  let fogExplored = prev.fogExplored
  let fogLive = prev.fogLive
  if ((prev.frame + 1) % 3 === 0 || events.some((e) => e.kind === 'pod-land')) {
    const emitters: VisionEmitter[] = []
    for (const u of aliveUnits) {
      if (u.team !== 'ally') continue
      emitters.push({
        tx: (u.xFx >> 8) >> 3,
        ty: (u.yFx >> 8) >> 3,
        radiusTiles:
        u.kind === 'hero'
          ? CHASSIS_BY_ID[seats[u.seatIndex]!.chassis].sightTiles +
            (isPassiveSlotOccupied({ units: aliveUnits, beacons: remainingBeacons }, u.seatIndex)
              ? 0
              : PASSIVE_BY_ID[seats[u.seatIndex]!.passive].sightBonusTiles)
          : 7,
      })
    }
    for (const st of structures) {
      if (st.kind === 'watchtower' && st.team === 'ally') {
        emitters.push({ tx: st.x >> 3, ty: st.y >> 3, radiusTiles: 16, ignoresOcclusion: true })
      }
    }
    for (const fl of liveFlares) {
      emitters.push({ tx: fl.x >> 3, ty: fl.y >> 3, radiusTiles: 18, ignoresOcclusion: true })
    }
    if (tutorialMode) {
      emitters.push({
        tx: Math.min(MAP_TILES_W - 2, (sector.dropzone.x + 84) >> 3),
        ty: sector.dropzone.y >> 3,
        radiusTiles: 7,
        ignoresOcclusion: true,
      })
    }
    const nextFog = computeCoopFog(sector, prev.fogExplored, emitters)
    fogExplored = nextFog.explored
    fogLive = nextFog.fog
  }

  const nextFrame = prev.frame + 1
  const partial: Omit<HeroesFallState, 'runningChecksum'> = {
    frame: nextFrame,
    outcomeFrame: phase === 'victory' || phase === 'defeat' ? (prev.outcomeFrame ?? nextFrame) : prev.outcomeFrame,
    seed: prev.seed,
    theme: prev.theme,
    rngState: rng,
    nextEntityId: nextId,
    phase,
    threatLevel,
    extractTicksLeft,
    reinforceCharges,
    friendlyFireEnabled,
    tutorialMode,
    campaignMission,
    resourceQuota: prev.resourceQuota,
    totalHarvested,
    salvage,
    seafUnlocked,
    seafProgress,
    refineryOverclocked,
    extractionArmed,
    medpadCalibrated,
    breachesCountered,
    upgrades,
    monolithsRemaining: monolithsAlive,
    totalEldritchSlain,
    bossesSlain,
    seats,
    units: aliveUnits,
    structures,
    husks: liveHusks,
    beacons: remainingBeacons,
    flares: liveFlares,
    breaches: remainingBreaches,
    bossHazards: liveHazards,
    breachCooldownTicks,
    nextPatrolFrame,
    projectiles: liveProj,
    decals,
    fogExplored,
    fogLive,
    events,
  }

  return {
    ...partial,
    runningChecksum: computeStateChecksum(partial),
  }
}

export { FOG_VISIBLE }
