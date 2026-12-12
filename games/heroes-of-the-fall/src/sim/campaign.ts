import type { PlanetThemeId } from '../catalog'
import type { StratagemId } from './stratagems'

export type CampaignMissionId = 0 | 1 | 2 | 3 | 4 | 5
export type CampaignActiveMissionId = 1 | 2 | 3 | 4 | 5

export type CampaignOperationId = 'landfall' | 'harvest-convoy' | 'monolith-purge' | 'uplink-lite' | 'orbital-uplink'
export type CampaignTerminalKind = 'arrow-code' | 'wire-patch' | 'radar-align' | 'signal-diff' | 'freq-lock'

export type CommsTriggerId =
  | 'start'
  | 'contact'
  | 'refinery'
  | 'ff-warn'
  | 'primary-done'
  | 'boss-reveal'

export interface CampaignCommsLine {
  readonly trigger: CommsTriggerId
  readonly speaker: string
  readonly text: string
}

export interface CampaignSimRules {
  readonly seed: number
  readonly theme: PlanetThemeId
  readonly operation: CampaignOperationId
  readonly botAllies: 0 | 1 | 2 | 3
  /** Fixed progressive deck for M1-M4; null on M5 so the player brings their own customized 4-slot deck. */
  readonly deck: readonly StratagemId[] | null
  readonly friendlyFire: boolean
  readonly patrols: boolean
  readonly breaches: boolean
  readonly maxThreat: 1 | 2 | 3
  readonly boss: boolean
  /** 0 = no monoliths spawned; 1..3 = cap spawned monolith count cleanly. */
  readonly monolithCap: number
  readonly resourceQuota: number
  /** Extraction hold duration in seconds (35s in Free Drop; shorter in early campaign missions). */
  readonly extractDurationSec: number
  /** When false, reaching Extraction Pad arms the shuttle automatically (no freq-lock terminal yet). */
  readonly requireExtractionTerminal: boolean
  readonly terminals: readonly CampaignTerminalKind[]
  readonly spawnHarvesters: boolean
  /** M1-only: number of kills needed to clear the vanguard ridge before extraction unlocks. */
  readonly landfallKillsNeeded?: number
}

export interface CampaignHudRules {
  readonly radar: boolean
  readonly salvage: boolean
  readonly ordersSheet: boolean
  readonly dial: boolean
  readonly bossBar: boolean
  readonly refineryShop: boolean
}

export interface CampaignMissionDef {
  readonly id: CampaignActiveMissionId
  readonly code: string
  readonly title: string
  readonly subtitle: string
  readonly teachesTag: string
  readonly targetDurationLabel: string
  readonly firstClearMarks: number
  readonly firstClearShards: number
  readonly sim: CampaignSimRules
  readonly hud: CampaignHudRules
  readonly comms: readonly CampaignCommsLine[]
}

export const FREE_DROP_HUD_RULES: CampaignHudRules = {
  radar: true,
  salvage: true,
  ordersSheet: true,
  dial: true,
  bossBar: true,
  refineryShop: true,
}

export const CAMPAIGN_MISSIONS: Readonly<Record<CampaignActiveMissionId, CampaignMissionDef>> = {
  1: {
    id: 1,
    code: 'OP-01',
    title: 'Landfall',
    subtitle: 'Drop onto the Frontier ridge, break the forward packs with Cluster strikes, and hold the pad.',
    teachesTag: 'Movement · Orbital Strike · Extraction',
    targetDurationLabel: '~1 min',
    firstClearMarks: 40,
    firstClearShards: 0,
    sim: {
      seed: 101,
      theme: 'temperate',
      operation: 'landfall',
      botAllies: 0,
      deck: ['cluster-airburst'],
      friendlyFire: false,
      patrols: false,
      breaches: false,
      maxThreat: 1,
      boss: false,
      monolithCap: 0,
      resourceQuota: 0,
      extractDurationSec: 8,
      requireExtractionTerminal: false,
      terminals: [],
      spawnHarvesters: false,
      landfallKillsNeeded: 6,
    },
    hud: {
      radar: false,
      salvage: false,
      ordersSheet: false,
      dial: false,
      bossBar: false,
      refineryShop: false,
    },
    comms: [
      { trigger: 'start', speaker: 'Cmdr. Vasquez', text: 'Boots down, Marshal. Push east along the ridge and clear the landing zone.' },
      { trigger: 'contact', speaker: 'Cmdr. Vasquez', text: 'Hostile pack ahead. Drop Cluster Airburst right on top of them.' },
      { trigger: 'primary-done', speaker: 'Cmdr. Vasquez', text: 'Ridge clear! Move to the Extraction Pad and hold until the shuttle lands.' },
    ],
  },
  2: {
    id: 2,
    code: 'OP-02',
    title: 'Harvest Line',
    subtitle: 'Patch the Refinery Rotor, escort your Harvesters to 100 crystals, and deploy ground troops.',
    teachesTag: 'Terminals · Drop Squad · Harvesters & Salvage',
    targetDurationLabel: '~1.5 min',
    firstClearMarks: 60,
    firstClearShards: 0,
    sim: {
      seed: 102,
      theme: 'temperate',
      operation: 'harvest-convoy',
      botAllies: 0,
      deck: ['cluster-airburst', 'marine-pod'],
      friendlyFire: false,
      patrols: true,
      breaches: false,
      maxThreat: 1,
      boss: false,
      monolithCap: 1,
      resourceQuota: 100,
      extractDurationSec: 12,
      requireExtractionTerminal: false,
      terminals: ['wire-patch'],
      spawnHarvesters: true,
    },
    hud: {
      radar: false,
      salvage: true,
      ordersSheet: false,
      dial: false,
      bossBar: false,
      refineryShop: true,
    },
    comms: [
      { trigger: 'start', speaker: 'Cmdr. Vasquez', text: 'Refinery Rotor is offline. Step up and hack it so the Harvesters can roll.' },
      { trigger: 'refinery', speaker: 'Cmdr. Vasquez', text: 'Power restored! Drop a Marine Squad to guard the Harvesters as crystals flow.' },
      { trigger: 'primary-done', speaker: 'Cmdr. Vasquez', text: 'Quota filled. Fall back to the Extraction Pad for pickup.' },
    ],
  },
  3: {
    id: 3,
    code: 'OP-03',
    title: 'Silent Choir',
    subtitle: 'Drop with two allied Commanders into the Tundra, shatter 2 Rift Monoliths, and watch your blast rings.',
    teachesTag: 'Allied Squad · Friendly Fire · Sentry Pod · Monoliths',
    targetDurationLabel: '~1.5 min',
    firstClearMarks: 80,
    firstClearShards: 1,
    sim: {
      seed: 103,
      theme: 'tundra',
      operation: 'monolith-purge',
      botAllies: 2,
      deck: ['cluster-airburst', 'marine-pod', 'autocannon-pod'],
      friendlyFire: true,
      patrols: true,
      breaches: true,
      maxThreat: 2,
      boss: false,
      monolithCap: 2,
      resourceQuota: 300,
      extractDurationSec: 15,
      requireExtractionTerminal: false,
      terminals: ['signal-diff', 'wire-patch'],
      spawnHarvesters: true,
    },
    hud: {
      radar: true,
      salvage: true,
      ordersSheet: false,
      dial: false,
      bossBar: false,
      refineryShop: true,
    },
    comms: [
      { trigger: 'start', speaker: 'Cmdr. Vasquez', text: 'Two allied Commanders dropped with you. Live ordnance is hot — watch your blast rings.' },
      { trigger: 'contact', speaker: 'Cmdr. Vasquez', text: 'Plant a Sentry Pod to anchor the line, then push into each Rift Monolith.' },
      { trigger: 'primary-done', speaker: 'Cmdr. Vasquez', text: 'Monoliths silenced! Regroup on the Extraction Pad.' },
    ],
  },
  4: {
    id: 4,
    code: 'OP-04',
    title: 'Dishes in the Ash',
    subtitle: 'Align the Radar Dish, bring the Bastion Gun online, and sustain a full 4-Hero squad under Kraxen pressure.',
    teachesTag: 'Radar Dish · Bastion Gun · Nano-Heal · Bonus Ops',
    targetDurationLabel: '~2 min',
    firstClearMarks: 100,
    firstClearShards: 2,
    sim: {
      seed: 104,
      theme: 'volcanic',
      operation: 'uplink-lite',
      botAllies: 3,
      deck: ['cluster-airburst', 'marine-pod', 'autocannon-pod', 'nano-repair'],
      friendlyFire: true,
      patrols: true,
      breaches: true,
      maxThreat: 2,
      boss: false,
      monolithCap: 2,
      resourceQuota: 300,
      extractDurationSec: 20,
      requireExtractionTerminal: false,
      terminals: ['radar-align', 'arrow-code', 'wire-patch'],
      spawnHarvesters: true,
    },
    hud: {
      radar: true,
      salvage: true,
      ordersSheet: true,
      dial: false,
      bossBar: false,
      refineryShop: true,
    },
    comms: [
      { trigger: 'start', speaker: 'Cmdr. Vasquez', text: 'Full 4-Hero lance online. Align the Radar Dish first, then unlock the Bastion Gun.' },
      { trigger: 'contact', speaker: 'Cmdr. Vasquez', text: 'Drop Nano-Heal whenever the squad takes heavy fire. Rearm your wing between waves.' },
      { trigger: 'primary-done', speaker: 'Cmdr. Vasquez', text: 'Bastion uplink confirmed! Head to the Extraction Pad.' },
    ],
  },
  5: {
    id: 5,
    code: 'OP-05',
    title: 'Titanfall',
    subtitle: 'Full frontier strike in the Sun-Dunes: crack a Colossal Titan, lock the Extraction Beacon, and graduate to Free Drop.',
    teachesTag: 'Colossal Boss · Extraction Beacon · Full Deck',
    targetDurationLabel: '~2.5 min',
    firstClearMarks: 150,
    firstClearShards: 3,
    sim: {
      seed: 105,
      theme: 'desert',
      operation: 'orbital-uplink',
      botAllies: 3,
      deck: null,
      friendlyFire: true,
      patrols: true,
      breaches: true,
      maxThreat: 3,
      boss: true,
      monolithCap: 2,
      resourceQuota: 300,
      extractDurationSec: 30,
      requireExtractionTerminal: true,
      terminals: ['radar-align', 'arrow-code', 'signal-diff', 'wire-patch', 'freq-lock'],
      spawnHarvesters: true,
    },
    hud: {
      radar: true,
      salvage: true,
      ordersSheet: true,
      dial: true,
      bossBar: true,
      refineryShop: true,
    },
    comms: [
      { trigger: 'start', speaker: 'Cmdr. Vasquez', text: 'Final frontier test, Marshal. Full arsenal cleared — take the sector.' },
      { trigger: 'boss-reveal', speaker: 'Cmdr. Vasquez', text: 'Colossal Titan on scope! Crack its armor with heavy ordnance and target the core.' },
      { trigger: 'primary-done', speaker: 'Cmdr. Vasquez', text: 'Sector broken! Calibrate the Extraction Beacon and hold the pad until lift-off.' },
    ],
  },
}

export const CAMPAIGN_MISSION_LIST: readonly CampaignMissionDef[] = [
  CAMPAIGN_MISSIONS[1],
  CAMPAIGN_MISSIONS[2],
  CAMPAIGN_MISSIONS[3],
  CAMPAIGN_MISSIONS[4],
  CAMPAIGN_MISSIONS[5],
]

export function getCampaignMission(id: CampaignMissionId): CampaignMissionDef | null {
  if (id === 0) return null
  return CAMPAIGN_MISSIONS[id]
}

export function getCampaignHudRules(id: CampaignMissionId): CampaignHudRules {
  if (id === 0) return FREE_DROP_HUD_RULES
  return CAMPAIGN_MISSIONS[id].hud
}

export function getNextCampaignMission(campaignCleared: number): CampaignActiveMissionId {
  const clamped = Math.max(0, Math.min(4, Math.trunc(campaignCleared)))
  return (clamped + 1) as CampaignActiveMissionId
}
