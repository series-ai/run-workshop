import type { GeneratedSector } from './sectorGen'
import type { HeroesFallState, TerminalMiniGameKind } from './step'
import { getCampaignMission, type CampaignMissionId } from './campaign'
import { POI_NAMES } from '../ui/poiNames'

export type PrimaryOperationId = 'landfall' | 'harvest-convoy' | 'monolith-purge' | 'uplink-lite' | 'orbital-uplink'

export interface QuestStep {
  readonly id: string
  readonly label: string
  readonly done: boolean
  readonly current: boolean
  readonly terminalGame?: TerminalMiniGameKind
  readonly terminalTag?: string
  readonly progressText?: string
  readonly targetX?: number
  readonly targetY?: number
}

export interface SecondaryQuest {
  readonly id: string
  readonly title: string
  readonly done: boolean
  readonly rewardTag: string
  readonly terminalGame?: TerminalMiniGameKind
  readonly terminalTag?: string
  readonly progressText?: string
  readonly targetX?: number
  readonly targetY?: number
}

export interface MissionQuests {
  readonly operationId: PrimaryOperationId
  readonly operationName: string
  readonly operationBrief: string
  readonly primarySteps: readonly QuestStep[]
  readonly activePrimaryTarget: { readonly x: number; readonly y: number; readonly label: string } | null
  readonly secondaries: readonly SecondaryQuest[]
  readonly secondariesCompleted: number
  readonly primaryCompleteForExtraction: boolean
}

const TERMINAL_TAG: Record<TerminalMiniGameKind, string> = {
  'arrow-code': 'CIPHER',
  'wire-patch': 'ROTOR',
  'radar-align': 'SCOPE',
  'signal-diff': 'ROM',
  'freq-lock': 'SYNC',
}

/** Static name + brief for each Primary Operation (shared by the live tracker and the Orbital Bridge preview). */
export const PRIMARY_OPERATION_INFO: Readonly<Record<PrimaryOperationId, { readonly name: string; readonly brief: string }>> = {
  landfall: {
    name: 'OP-01: LANDFALL',
    brief: 'Push east along the ridge, clear the vanguard packs with Cluster strikes, and hold the Extraction Pad.',
  },
  'harvest-convoy': {
    name: 'OP: CRYSTAL EXTRACTION',
    brief: `Patch the ${POI_NAMES.refinery}, refine crystals, and extract.`,
  },
  'monolith-purge': {
    name: 'OP: SILENCE THE CHOIR',
    brief: 'Shatter every Rift Monolith in the sector and extract.',
  },
  'uplink-lite': {
    name: 'OP-04: DISHES IN THE ASH',
    brief: `Align the ${POI_NAMES.watchtower}, unlock the ${POI_NAMES.seaf}, and extract.`,
  },
  'orbital-uplink': {
    name: 'OP: ORBITAL TRIANGULATION',
    brief: `Align a ${POI_NAMES.watchtower}, unlock the ${POI_NAMES.seaf}, shatter 2 Monoliths, and extract.`,
  },
}

export function getPrimaryOperationId(seed: number, campaignMission: CampaignMissionId = 0): PrimaryOperationId {
  const cm = getCampaignMission(campaignMission)
  if (cm) return cm.sim.operation
  const m = Math.abs(seed) % 3
  if (m === 0) return 'harvest-convoy'
  if (m === 1) return 'monolith-purge'
  return 'orbital-uplink'
}

export type QuestStateSlice = Pick<
  HeroesFallState,
  | 'seed'
  | 'phase'
  | 'totalHarvested'
  | 'resourceQuota'
  | 'monolithsRemaining'
  | 'seafUnlocked'
  | 'refineryOverclocked'
  | 'extractionArmed'
  | 'medpadCalibrated'
  | 'breachesCountered'
  | 'structures'
> & {
  readonly campaignMission?: CampaignMissionId
  readonly totalEldritchSlain?: number
  readonly bossesSlain?: number
  readonly units?: HeroesFallState['units']
}

/**
 * The harvest step is done at the crystal quota. A sector with no live monolith also completes it.
 * A campaign mission teaches the harvester escort, so there the monolith route opens only when no harvester lives:
 * salvage is finite, and a player who cannot pay for a new harvester must still be able to finish.
 */
function isHarvestQuotaMet(state: QuestStateSlice, totalMonoliths: number): boolean {
  if (state.totalHarvested >= state.resourceQuota) return true
  if (totalMonoliths === 0 || state.monolithsRemaining > 0) return false
  if (!getCampaignMission(state.campaignMission ?? 0)) return true
  if (!state.units) throw new Error('A campaign harvest check needs the units of the state.')
  return !state.units.some((u) => u.kind === 'harvester' && u.hp > 0)
}

/** Pure deterministic check: have all pre-extraction Primary Objective steps been completed? */
export function isPrimaryReadyForExtraction(state: QuestStateSlice, sector: GeneratedSector): boolean {
  const cm = getCampaignMission(state.campaignMission ?? 0)
  const op = getPrimaryOperationId(state.seed, state.campaignMission ?? 0)
  const totalMonoliths = state.structures.filter((s) => s.kind === 'monolith').length || sector.monolithSpawns.length
  const purged = Math.max(0, totalMonoliths - state.monolithsRemaining)
  const watchtowersOnline = state.structures.filter((s) => s.kind === 'watchtower' && s.team === 'ally').length

  if (op === 'landfall') {
    const needed = cm?.sim.landfallKillsNeeded ?? 6
    return (state.totalEldritchSlain ?? 0) >= needed
  }
  if (op === 'harvest-convoy') {
    const quotaMet = isHarvestQuotaMet(state, totalMonoliths)
    return state.refineryOverclocked && quotaMet
  }
  if (op === 'monolith-purge') {
    return state.monolithsRemaining === 0
  }
  if (op === 'uplink-lite') {
    return watchtowersOnline >= 1 && state.seafUnlocked
  }
  // orbital-uplink: align >= 1 Watchtower, bring SEAF Battery online, and purge >= 2 Monoliths (or fill resource quota)
  const strikeTargetMet = purged >= Math.min(2, totalMonoliths) || state.totalHarvested >= state.resourceQuota
  return watchtowersOnline >= 1 && state.seafUnlocked && strikeTargetMet
}

/**
 * Pure deterministic Mission Quest resolver:
 * Every mission generates 1 Multi-Step Primary Operation + contextual Secondary Objectives
 * using the single canonical POI naming table.
 */
export function resolveMissionQuests(state: QuestStateSlice, sector: GeneratedSector): MissionQuests {
  const cm = getCampaignMission(state.campaignMission ?? 0)
  const op = getPrimaryOperationId(state.seed, state.campaignMission ?? 0)
  const totalMonoliths = state.structures.filter((s) => s.kind === 'monolith').length || sector.monolithSpawns.length
  const purged = Math.max(0, totalMonoliths - state.monolithsRemaining)
  const watchtowers = state.structures.filter((s) => s.kind === 'watchtower')
  const watchtowersOnline = watchtowers.filter((s) => s.team === 'ally').length
  const nextNeutralWatchtower = watchtowers.find((s) => s.team !== 'ally')
  const nextLiveMonolith = state.structures.find((s) => s.kind === 'monolith' && !s.destroyed)
  const firstMedpad = state.structures.find((s) => s.kind === 'medpad')

  const primaryCompleteForExtraction = isPrimaryReadyForExtraction(state, sector)
  const extracted = state.phase === 'victory'

  type RawStep = Omit<QuestStep, 'current'>
  const rawSteps: RawStep[] = []
  let operationName = cm ? `${cm.code}: ${cm.title.toUpperCase()}` : PRIMARY_OPERATION_INFO[op].name
  let operationBrief = cm ? cm.subtitle : PRIMARY_OPERATION_INFO[op].brief

  if (op === 'landfall') {
    const needed = cm?.sim.landfallKillsNeeded ?? 6
    const slain = state.totalEldritchSlain ?? 0
    const firstEnemy = state.units?.find((u) => u.team === 'eldritch' && u.hp > 0)
    rawSteps.push({
      id: 'clear-ridge',
      label: `Clear Hostile Packs`,
      done: slain >= needed,
      progressText: `${Math.min(slain, needed)}/${needed}`,
      targetX: firstEnemy ? firstEnemy.xFx >> 8 : Math.min(sector.extractionPad.x, sector.dropzone.x + 120),
      targetY: firstEnemy ? firstEnemy.yFx >> 8 : sector.dropzone.y,
    })
  } else if (op === 'harvest-convoy') {
    rawSteps.push({
      id: 'patch-refinery',
      label: `Patch ${POI_NAMES.refinery}`,
      done: state.refineryOverclocked,
      terminalGame: 'wire-patch',
      terminalTag: TERMINAL_TAG['wire-patch'],
      progressText: state.refineryOverclocked ? '1/1' : '0/1',
      targetX: sector.refineryPad.x,
      targetY: sector.refineryPad.y,
    })
    const quotaMet = isHarvestQuotaMet(state, totalMonoliths)
    rawSteps.push({
      id: 'refine-quota',
      label: `Refine ${state.resourceQuota} Crystals`,
      done: quotaMet,
      progressText: `${Math.min(state.totalHarvested, state.resourceQuota)}/${state.resourceQuota}`,
      targetX: sector.resourceNodes[0]?.x ?? sector.refineryPad.x,
      targetY: sector.resourceNodes[0]?.y ?? sector.refineryPad.y,
    })
  } else if (op === 'monolith-purge') {
    rawSteps.push({
      id: 'purge-all-monoliths',
      label: `Purge ${totalMonoliths} Rift Monoliths`,
      done: state.monolithsRemaining === 0,
      terminalGame: 'signal-diff',
      terminalTag: TERMINAL_TAG['signal-diff'],
      progressText: `${purged}/${totalMonoliths}`,
      targetX: nextLiveMonolith?.x ?? sector.monolithSpawns[0]?.x,
      targetY: nextLiveMonolith?.y ?? sector.monolithSpawns[0]?.y,
    })
  } else if (op === 'uplink-lite') {
    rawSteps.push({
      id: 'align-radar',
      label: `Align ${POI_NAMES.watchtower}`,
      done: watchtowersOnline >= 1,
      terminalGame: 'radar-align',
      terminalTag: TERMINAL_TAG['radar-align'],
      progressText: `${Math.min(1, watchtowersOnline)}/1`,
      targetX: nextNeutralWatchtower?.x ?? watchtowers[0]?.x,
      targetY: nextNeutralWatchtower?.y ?? watchtowers[0]?.y,
    })
    rawSteps.push({
      id: 'unlock-seaf',
      label: `Unlock ${POI_NAMES.seaf}`,
      done: state.seafUnlocked,
      terminalGame: 'arrow-code',
      terminalTag: TERMINAL_TAG['arrow-code'],
      progressText: state.seafUnlocked ? '1/1' : '0/1',
      targetX: sector.seafBattery.x,
      targetY: sector.seafBattery.y,
    })
  } else {
    rawSteps.push({
      id: 'align-radar',
      label: `Align ${POI_NAMES.watchtower}`,
      done: watchtowersOnline >= 1,
      terminalGame: 'radar-align',
      terminalTag: TERMINAL_TAG['radar-align'],
      progressText: `${Math.min(1, watchtowersOnline)}/1`,
      targetX: nextNeutralWatchtower?.x ?? watchtowers[0]?.x,
      targetY: nextNeutralWatchtower?.y ?? watchtowers[0]?.y,
    })
    rawSteps.push({
      id: 'unlock-seaf',
      label: `Unlock ${POI_NAMES.seaf}`,
      done: state.seafUnlocked,
      terminalGame: 'arrow-code',
      terminalTag: TERMINAL_TAG['arrow-code'],
      progressText: state.seafUnlocked ? '1/1' : '0/1',
      targetX: sector.seafBattery.x,
      targetY: sector.seafBattery.y,
    })
    const goalMono = Math.min(2, totalMonoliths)
    const strikeDone = purged >= goalMono || state.totalHarvested >= state.resourceQuota
    rawSteps.push({
      id: 'shatter-monoliths',
      label: `Purge ${goalMono} Rift Monoliths`,
      done: strikeDone,
      terminalGame: 'signal-diff',
      terminalTag: TERMINAL_TAG['signal-diff'],
      progressText: `${Math.min(goalMono, purged)}/${goalMono}`,
      targetX: nextLiveMonolith?.x ?? sector.monolithSpawns[0]?.x,
      targetY: nextLiveMonolith?.y ?? sector.monolithSpawns[0]?.y,
    })
  }

  // Final Primary Step on EVERY mission: Extract!
  const needsTerminal = cm ? cm.sim.requireExtractionTerminal : true
  rawSteps.push({
    id: 'calibrate-extraction',
    label: state.extractionArmed || !needsTerminal ? 'Hold Extraction Pad' : `Call ${POI_NAMES.extraction}`,
    done: extracted,
    terminalGame: state.extractionArmed || !needsTerminal ? undefined : 'freq-lock',
    terminalTag: state.extractionArmed || !needsTerminal ? 'HOLD' : TERMINAL_TAG['freq-lock'],
    progressText: extracted
      ? 'DONE'
      : state.phase === 'extracting'
        ? state.extractionArmed
          ? 'LIVE'
          : 'NOW'
        : undefined,
    targetX: sector.extractionPad.x,
    targetY: sector.extractionPad.y,
  })

  // Mark the first incomplete step as `current`
  let foundCurrent = false
  const primarySteps: QuestStep[] = rawSteps.map((s) => {
    const isCur = !s.done && !foundCurrent
    if (isCur) foundCurrent = true
    return { ...s, current: isCur }
  })

  const curStep = primarySteps.find((s) => s.current)
  const activePrimaryTarget =
    curStep && curStep.targetX !== undefined && curStep.targetY !== undefined
      ? { x: curStep.targetX, y: curStep.targetY, label: curStep.label }
      : null

  // Build contextual Secondary Objectives (plain-English rewards; filtered by campaign mission terminals!)
  const secondaries: SecondaryQuest[] = []
  const allowedTerms = cm ? cm.sim.terminals : null
  const termAllowed = (k: TerminalMiniGameKind) => !allowedTerms || allowedTerms.includes(k)

  if (op !== 'orbital-uplink' && op !== 'uplink-lite' && op !== 'landfall' && termAllowed('arrow-code')) {
    secondaries.push({
      id: 'sec-seaf',
      title: `Unlock ${POI_NAMES.seaf}`,
      done: state.seafUnlocked,
      rewardTag: '5 Shells',
      terminalGame: 'arrow-code',
      terminalTag: TERMINAL_TAG['arrow-code'],
      progressText: state.seafUnlocked ? '1/1' : '0/1',
      targetX: sector.seafBattery.x,
      targetY: sector.seafBattery.y,
    })
  }

  if (op !== 'harvest-convoy' && op !== 'landfall' && termAllowed('wire-patch')) {
    secondaries.push({
      id: 'sec-refinery',
      title: `Patch ${POI_NAMES.refinery}`,
      done: state.refineryOverclocked,
      rewardTag: '+40 Salvage',
      terminalGame: 'wire-patch',
      terminalTag: TERMINAL_TAG['wire-patch'],
      progressText: state.refineryOverclocked ? '1/1' : '0/1',
      targetX: sector.refineryPad.x,
      targetY: sector.refineryPad.y,
    })
  }

  if (watchtowers.length > 0 && op !== 'landfall' && termAllowed('radar-align')) {
    const wtDone = watchtowersOnline >= watchtowers.length
    secondaries.push({
      id: 'sec-radars',
      title: watchtowers.length > 1 ? `Align All ${watchtowers.length} Radar Dishes` : `Align ${POI_NAMES.watchtower}`,
      done: wtDone,
      rewardTag: '+25 Salvage',
      terminalGame: 'radar-align',
      terminalTag: TERMINAL_TAG['radar-align'],
      progressText: `${watchtowersOnline}/${watchtowers.length}`,
      targetX: nextNeutralWatchtower?.x ?? watchtowers[0]?.x,
      targetY: nextNeutralWatchtower?.y ?? watchtowers[0]?.y,
    })
  }

  const liveBoss = state.units?.find((u) => u.hp > 0 && u.isColossal)
  if (op === 'monolith-purge' && (!cm || cm.sim.boss) && (liveBoss || (state.bossesSlain ?? 0) > 0)) {
    secondaries.splice(2, 0, {
      id: 'sec-apex',
      title: 'Slay Colossal Titan',
      done: (state.bossesSlain ?? 0) >= 1,
      rewardTag: '+50 Salvage',
      progressText: `${Math.min(1, state.bossesSlain ?? 0)}/1`,
      targetX: liveBoss ? liveBoss.xFx >> 8 : nextLiveMonolith?.x ?? sector.monolithSpawns[0]?.x,
      targetY: liveBoss ? liveBoss.yFx >> 8 : nextLiveMonolith?.y ?? sector.monolithSpawns[0]?.y,
    })
  }

  if (firstMedpad && op !== 'landfall' && termAllowed('freq-lock') && secondaries.length < 3) {
    secondaries.push({
      id: 'sec-medbay',
      title: `Calibrate ${POI_NAMES.medpad}`,
      done: state.medpadCalibrated,
      rewardTag: '+1 Reinforce',
      terminalGame: 'freq-lock',
      terminalTag: TERMINAL_TAG['freq-lock'],
      progressText: state.medpadCalibrated ? '1/1' : '0/1',
      targetX: firstMedpad.x,
      targetY: firstMedpad.y,
    })
  }

  if ((!cm || cm.sim.breaches) && op !== 'landfall' && secondaries.length < 3) {
    secondaries.push({
      id: 'sec-breach',
      title: 'Interrupt a Rift Breach',
      done: state.breachesCountered >= 1,
      rewardTag: '+35 Salvage',
      progressText: `${Math.min(1, state.breachesCountered)}/1`,
      targetX: nextLiveMonolith?.x ?? sector.seafBattery.x,
      targetY: nextLiveMonolith?.y ?? sector.seafBattery.y,
    })
  }

  const trimmedSecondaries = secondaries.slice(0, 3)
  const secondariesCompleted = trimmedSecondaries.filter((q) => q.done).length

  return {
    operationId: op,
    operationName,
    operationBrief,
    primarySteps,
    activePrimaryTarget,
    secondaries: trimmedSecondaries,
    secondariesCompleted,
    primaryCompleteForExtraction,
  }
}
