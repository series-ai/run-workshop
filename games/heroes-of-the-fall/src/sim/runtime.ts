/**
 * SyncPlay KinetixRuntime ABI v1 adapter for Heroes of the Fall.
 *
 * Uses official `createInstalledRuntimeAdapter` + `createSyncplaySession` from
 * `@series-inc/rundot-syncplay`, giving genuine rollback history, deterministic
 * replays, wire serialization, and 4-seat co-op room readiness.
 */

import {
  base64ToBytes,
  bytesToBase64,
  createSyncplaySession,
  decodeUtf8,
  encodeUtf8,
  type SyncplaySession,
} from '@series-inc/rundot-syncplay'
import {
  createInstalledRuntimeAdapter,
  kinetixRuntimeAbiVersion,
  sha256Hex,
} from '@series-inc/rundot-syncplay/core/runtime'
import type { GeneratedSector } from './sectorGen'
import {
  createInitialGameState,
  EMPTY_INPUT,
  stepHeroesFall,
  type HeroesFallInput,
  type HeroesFallState,
} from './step'
import {
  SIM_TICK_RATE,
  type CruiserModuleId,
  type HeroChassisId,
  type PassiveModId,
  type StratagemId,
} from './stratagems'

interface SerializedHeroesFallState extends Omit<HeroesFallState, 'fogExplored' | 'fogLive'> {
  readonly fogExploredB64: string
  readonly fogLiveB64: string
}

export function serializeGameState(state: HeroesFallState): Uint8Array {
  const { fogExplored, fogLive, ...rest } = state
  const wire: SerializedHeroesFallState = {
    ...rest,
    fogExploredB64: bytesToBase64(fogExplored),
    fogLiveB64: bytesToBase64(fogLive),
  }
  return encodeUtf8(JSON.stringify(wire))
}

export function hydrateGameState(bytes: Uint8Array): HeroesFallState {
  const wire = JSON.parse(decodeUtf8(bytes)) as SerializedHeroesFallState
  const { fogExploredB64, fogLiveB64, ...rest } = wire
  return {
    ...rest,
    fogExplored: base64ToBytes(fogExploredB64),
    fogLive: base64ToBytes(fogLiveB64),
  }
}

export interface HotfSyncplaySession {
  readonly session: SyncplaySession<HeroesFallState, HeroesFallInput, unknown, HeroesFallState>
  readonly sector: GeneratedSector
  stepWithLocalInput(localInput: HeroesFallInput): HeroesFallState
  getState(): HeroesFallState
}

const ENGINE_IDENTITY_HASH = sha256Hex(encodeUtf8('heroes-of-the-fall.fixedpoint-sim.v1'))

export function createHeroesFallRuntime(
  sector: GeneratedSector,
  playerChassis: HeroChassisId = 'marshal',
  coopBotCount = 3,
  playerPassive: PassiveModId = 'command-aura',
  friendlyFireEnabled = true,
  tutorialMode = false,
  initialState?: HeroesFallState,
  playerDeck?: readonly StratagemId[],
  cruiserModules?: Readonly<Partial<Record<CruiserModuleId, number>>>,
) {
  let current: HeroesFallState =
    initialState ??
    createInitialGameState(
      sector,
      playerChassis,
      coopBotCount,
      playerPassive,
      friendlyFireEnabled,
      tutorialMode,
      playerDeck,
      cruiserModules,
    )
  const frameOffset = current.frame
  const configBytes = encodeUtf8(
    JSON.stringify({
      game: 'heroes-of-the-fall',
      seed: sector.seed,
      theme: sector.theme,
      playerChassis,
      playerPassive,
      coopBotCount,
      friendlyFireEnabled,
      playerDeck: playerDeck ?? null,
      cruiserModules: cruiserModules ?? null,
    }),
  )

  return createInstalledRuntimeAdapter<HeroesFallState, HeroesFallInput, never, HeroesFallState>({
    identity: {
      abiVersion: kinetixRuntimeAbiVersion,
      tickRate: SIM_TICK_RATE as 30,
      inputSchemaId: 'heroes-of-the-fall.input.v1',
      stateSchemaId: 'heroes-of-the-fall.state.v1',
      deterministicVersion: 'hotf-sim-v1',
      engineIdentityHash: ENGINE_IDENTITY_HASH,
    },
    sessionConfigBytes: configBytes,
    stateStorage: { kind: 'detached' },
    step(inputs) {
      current = stepHeroesFall(current, inputs, sector)
    },
    captureState() {
      return current
    },
    restoreState(state) {
      current = state
    },
    frameOf(state) {
      return state.frame - frameOffset
    },
    inspectState(state) {
      return state
    },
    projectState(state) {
      return state
    },
    checksumBytes(state) {
      const buf = new Uint8Array(4)
      const v = state.runningChecksum >>> 0
      buf[0] = v & 0xff
      buf[1] = (v >>> 8) & 0xff
      buf[2] = (v >>> 16) & 0xff
      buf[3] = (v >>> 24) & 0xff
      return buf
    },
    serializeState(state) {
      return serializeGameState(state)
    },
    hydrateState(_frame, bytes) {
      return hydrateGameState(bytes)
    },
  })
}

export function createHotfSyncplaySession(
  sector: GeneratedSector,
  playerChassis: HeroChassisId = 'marshal',
  coopBotCount = 3,
  playerPassive: PassiveModId = 'command-aura',
  friendlyFireEnabled = true,
  tutorialMode = false,
  initialState?: HeroesFallState,
  playerDeck?: readonly StratagemId[],
  cruiserModules?: Readonly<Partial<Record<CruiserModuleId, number>>>,
): HotfSyncplaySession {
  const runtime = createHeroesFallRuntime(
    sector,
    playerChassis,
    coopBotCount,
    playerPassive,
    friendlyFireEnabled,
    tutorialMode,
    initialState,
    playerDeck,
    cruiserModules,
  )
  const session = createSyncplaySession<HeroesFallState, HeroesFallInput, unknown, HeroesFallState>(runtime, {
    playerCount: 1 + coopBotCount,
    defaultInput: EMPTY_INPUT,
    snapshotBufferSize: 32,
    checksumIntervalFrames: 30,
  })

  return {
    session,
    sector,
    stepWithLocalInput(localInput: HeroesFallInput): HeroesFallState {
      session.setInput(0, localInput)
      for (let i = 1; i <= coopBotCount; i++) session.setInput(i, EMPTY_INPUT)
      session.stepFrames(1)
      return session.getPresentationFrame()
    },
    getState(): HeroesFallState {
      return session.getPresentationFrame()
    },
  }
}
