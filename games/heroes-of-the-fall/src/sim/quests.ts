import type { GeneratedSector } from './sectorGen'
import type { HeroesFallState, TerminalMiniGameKind } from './step'

export type PrimaryOperationId = 'harvest-convoy' | 'monolith-purge' | 'orbital-uplink'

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
  'harvest-convoy': {
    name: 'OP: CRYSTAL EXTRACTION',
    brief: 'Patch Refinery rotor bus, refine 300 crystals, and calibrate the Extraction Shuttle.',
  },
  'monolith-purge': {
    name: 'OP: SILENCE THE CHOIR',
    brief: 'Breach each Monolith kill-box, purge ROM parity to arm Rift Breachers, and extract.',
  },
  'orbital-uplink': {
    name: 'OP: ORBITAL TRIANGULATION',
    brief: 'Align a Radar Scope, unlock the Bastion Cipher, shatter 2 Monoliths, and extract.',
  },
}

export function getPrimaryOperationId(seed: number): PrimaryOperationId {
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
  readonly bossesSlain?: number
  readonly units?: HeroesFallState['units']
}

/** Pure deterministic check: have all pre-extraction Primary Objective steps been completed? */
export function isPrimaryReadyForExtraction(state: QuestStateSlice, sector: GeneratedSector): boolean {
  const op = getPrimaryOperationId(state.seed)
  const totalMonoliths = sector.monolithSpawns.length
  const purged = totalMonoliths - state.monolithsRemaining
  const watchtowersOnline = state.structures.filter((s) => s.kind === 'watchtower' && s.team === 'ally').length

  if (op === 'harvest-convoy') {
    const quotaMet = state.totalHarvested >= state.resourceQuota || state.monolithsRemaining === 0
    return state.refineryOverclocked && quotaMet
  }
  if (op === 'monolith-purge') {
    return state.monolithsRemaining === 0
  }
  // orbital-uplink: align >= 1 Watchtower, bring SEAF Battery online, and purge >= 2 Monoliths (or fill resource quota)
  const strikeTargetMet = purged >= Math.min(2, totalMonoliths) || state.totalHarvested >= state.resourceQuota
  return watchtowersOnline >= 1 && state.seafUnlocked && strikeTargetMet
}

/**
 * Pure deterministic Mission Quest resolver:
 * Every mission generates 1 Multi-Step Primary Operation + a cluster of 3 Secondary Objectives
 * directly bound to map POIs and their 5 diegetic full-screen terminal mini-games.
 */
export function resolveMissionQuests(state: QuestStateSlice, sector: GeneratedSector): MissionQuests {
  const op = getPrimaryOperationId(state.seed)
  const totalMonoliths = sector.monolithSpawns.length
  const purged = totalMonoliths - state.monolithsRemaining
  const watchtowers = state.structures.filter((s) => s.kind === 'watchtower')
  const watchtowersOnline = watchtowers.filter((s) => s.team === 'ally').length
  const nextNeutralWatchtower = watchtowers.find((s) => s.team !== 'ally')
  const nextLiveMonolith = state.structures.find((s) => s.kind === 'monolith' && !s.destroyed)
  const firstMedpad = state.structures.find((s) => s.kind === 'medpad')

  const primaryCompleteForExtraction = isPrimaryReadyForExtraction(state, sector)
  const extracted = state.phase === 'victory'

  type RawStep = Omit<QuestStep, 'current'>
  const rawSteps: RawStep[] = []
  let operationName = ''
  let operationBrief = ''

  if (op === 'harvest-convoy') {
    operationName = PRIMARY_OPERATION_INFO['harvest-convoy'].name
    operationBrief = PRIMARY_OPERATION_INFO['harvest-convoy'].brief
    rawSteps.push({
      id: 'patch-refinery',
      label: 'Patch Refinery Rotary Bus',
      done: state.refineryOverclocked,
      terminalGame: 'wire-patch',
      terminalTag: TERMINAL_TAG['wire-patch'],
      progressText: state.refineryOverclocked ? '1/1' : '0/1',
      targetX: sector.refineryPad.x,
      targetY: sector.refineryPad.y,
    })
    const quotaMet = state.totalHarvested >= state.resourceQuota || state.monolithsRemaining === 0
    rawSteps.push({
      id: 'refine-quota',
      label: `Refine ${state.resourceQuota} Crystal Quota`,
      done: quotaMet,
      progressText: `${Math.min(state.totalHarvested, state.resourceQuota)}/${state.resourceQuota}`,
      targetX: sector.resourceNodes[0]?.x ?? sector.refineryPad.x,
      targetY: sector.resourceNodes[0]?.y ?? sector.refineryPad.y,
    })
  } else if (op === 'monolith-purge') {
    operationName = PRIMARY_OPERATION_INFO['monolith-purge'].name
    operationBrief = PRIMARY_OPERATION_INFO['monolith-purge'].brief
    rawSteps.push({
      id: 'purge-all-monoliths',
      label: `Destroy All ${totalMonoliths} Rift Monoliths`,
      done: state.monolithsRemaining === 0,
      terminalGame: 'signal-diff',
      terminalTag: TERMINAL_TAG['signal-diff'],
      progressText: `${purged}/${totalMonoliths}`,
      targetX: nextLiveMonolith?.x ?? sector.monolithSpawns[0]?.x,
      targetY: nextLiveMonolith?.y ?? sector.monolithSpawns[0]?.y,
    })
  } else {
    operationName = PRIMARY_OPERATION_INFO['orbital-uplink'].name
    operationBrief = PRIMARY_OPERATION_INFO['orbital-uplink'].brief
    rawSteps.push({
      id: 'align-radar',
      label: 'Align Radar Watchtower Scope',
      done: watchtowersOnline >= 1,
      terminalGame: 'radar-align',
      terminalTag: TERMINAL_TAG['radar-align'],
      progressText: `${Math.min(1, watchtowersOnline)}/1`,
      targetX: nextNeutralWatchtower?.x ?? watchtowers[0]?.x,
      targetY: nextNeutralWatchtower?.y ?? watchtowers[0]?.y,
    })
    rawSteps.push({
      id: 'unlock-seaf',
      label: 'Bring Bastion Artillery Online',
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

  // Final Primary Step on EVERY mission: Calibrate Extraction Beacon (freq-lock) & Hold Pad
  rawSteps.push({
    id: 'calibrate-extraction',
    label: state.extractionArmed ? 'Hold Extraction Pad' : 'Calibrate Extraction Beacon',
    done: extracted,
    terminalGame: state.extractionArmed ? undefined : 'freq-lock',
    terminalTag: state.extractionArmed ? 'HOLD' : TERMINAL_TAG['freq-lock'],
    progressText: extracted ? 'DONE' : state.extractionArmed ? 'LIVE' : 'LOCKED',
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

  // Build a cluster of 3 Secondary Objectives that complement (never duplicate) the Primary Operation!
  const secondaries: SecondaryQuest[] = []

  if (op !== 'orbital-uplink') {
    secondaries.push({
      id: 'sec-seaf',
      title: 'Activate Bastion Artillery',
      done: state.seafUnlocked,
      rewardTag: '5x SHELL',
      terminalGame: 'arrow-code',
      terminalTag: TERMINAL_TAG['arrow-code'],
      progressText: state.seafUnlocked ? '1/1' : '0/1',
      targetX: sector.seafBattery.x,
      targetY: sector.seafBattery.y,
    })
  }

  if (op !== 'harvest-convoy') {
    secondaries.push({
      id: 'sec-refinery',
      title: 'Overclock Refinery Bus',
      done: state.refineryOverclocked,
      rewardTag: '+40 SALV',
      terminalGame: 'wire-patch',
      terminalTag: TERMINAL_TAG['wire-patch'],
      progressText: state.refineryOverclocked ? '1/1' : '0/1',
      targetX: sector.refineryPad.x,
      targetY: sector.refineryPad.y,
    })
  }

  if (watchtowers.length > 0) {
    const wtDone = watchtowersOnline >= watchtowers.length
    secondaries.push({
      id: 'sec-radars',
      title: watchtowers.length > 1 ? `Align All ${watchtowers.length} Radar Dishes` : 'Align Radar Dish',
      done: wtDone,
      rewardTag: '+25/DISH',
      terminalGame: 'radar-align',
      terminalTag: TERMINAL_TAG['radar-align'],
      progressText: `${watchtowersOnline}/${watchtowers.length}`,
      targetX: nextNeutralWatchtower?.x ?? watchtowers[0]?.x,
      targetY: nextNeutralWatchtower?.y ?? watchtowers[0]?.y,
    })
  }

  const liveBoss = state.units?.find((u) => u.hp > 0 && u.isColossal)
  if (op === 'monolith-purge' && (liveBoss || (state.bossesSlain ?? 0) > 0)) {
    secondaries.splice(2, 0, {
      id: 'sec-apex',
      title: 'Eliminate Colossal Apex Walker',
      done: (state.bossesSlain ?? 0) >= 1,
      rewardTag: '+50 SALV',
      progressText: `${Math.min(1, state.bossesSlain ?? 0)}/1`,
      targetX: liveBoss ? liveBoss.xFx >> 8 : nextLiveMonolith?.x ?? sector.monolithSpawns[0]?.x,
      targetY: liveBoss ? liveBoss.yFx >> 8 : nextLiveMonolith?.y ?? sector.monolithSpawns[0]?.y,
    })
  }

  if (firstMedpad && secondaries.length < 3) {
    secondaries.push({
      id: 'sec-medbay',
      title: 'Calibrate Field Med-Bay',
      done: state.medpadCalibrated,
      rewardTag: '+1 REINF',
      terminalGame: 'freq-lock',
      terminalTag: TERMINAL_TAG['freq-lock'],
      progressText: state.medpadCalibrated ? '1/1' : '0/1',
      targetX: firstMedpad.x,
      targetY: firstMedpad.y,
    })
  }

  if (secondaries.length < 3) {
    secondaries.push({
      id: 'sec-breach',
      title: 'Interrupt or Seal a Breach',
      done: state.breachesCountered >= 1,
      rewardTag: '+35 SALV',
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
